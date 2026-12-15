"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type ThemeMode = "light" | "dark";

interface TelegramThemeParams {
  bg_color?: string;
  text_color?: string;
  hint_color?: string;
  button_color?: string;
  button_text_color?: string;
  secondary_bg_color?: string;
}

interface TelegramSafeAreaInset {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
}

interface TelegramWebAppInstance {
  initData?: string;
  colorScheme?: ThemeMode;
  themeParams?: TelegramThemeParams;
  safeAreaInset?: TelegramSafeAreaInset;
  contentSafeAreaInset?: TelegramSafeAreaInset;
  ready?: () => void;
  expand?: () => void;
  onEvent?: (eventType: string, cb: () => void) => void;
  offEvent?: (eventType: string, cb: () => void) => void;
  HapticFeedback?: {
    impactOccurred?: (style: "light" | "medium" | "heavy" | "rigid" | "soft") => void;
    notificationOccurred?: (type: "error" | "success" | "warning") => void;
    selectionChanged?: () => void;
  };
  requestContact?: (
    callback?: (shared: boolean, event?: { responseUnsafe?: { contact?: { phone_number?: string } } }) => void,
  ) => void;
  BackButton?: {
    show: () => void;
    hide: () => void;
    onClick: (cb: () => void) => void;
    offClick: (cb: () => void) => void;
  };
  MainButton?: {
    setText: (text: string) => void;
    show: () => void;
    hide: () => void;
    enable: () => void;
    disable: () => void;
    showProgress: (leaveActive?: boolean) => void;
    hideProgress: () => void;
    onClick: (cb: () => void) => void;
    offClick: (cb: () => void) => void;
  };
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebAppInstance;
    };
  }
}

interface TelegramContextValue {
  isTelegram: boolean;
  theme: ThemeMode;
  setTheme: (next: ThemeMode) => void;
  toggleTheme: () => void;
  initData: string;
  hapticImpact: (style?: "light" | "medium" | "heavy") => void;
  hapticNotify: (type: "success" | "warning" | "error") => void;
  hapticSelection: () => void;
  requestTelegramContact: () => Promise<string | null>;
}

const TelegramContext = createContext<TelegramContextValue>({
  isTelegram: false,
  theme: "light",
  setTheme: () => undefined,
  toggleTheme: () => undefined,
  initData: "",
  hapticImpact: () => undefined,
  hapticNotify: () => undefined,
  hapticSelection: () => undefined,
  requestTelegramContact: async () => null,
});

function applySafeAreaCssVars(webApp: TelegramWebAppInstance) {
  const root = document.documentElement;
  const top =
    (webApp.safeAreaInset?.top ?? 0) + (webApp.contentSafeAreaInset?.top ?? 0);
  const bottom =
    (webApp.safeAreaInset?.bottom ?? 0) +
    (webApp.contentSafeAreaInset?.bottom ?? 0);
  if (top > 0) {
    root.style.setProperty("--tg-safe-top", `${top}px`);
  }
  if (bottom > 0) {
    root.style.setProperty("--tg-safe-bottom", `${bottom}px`);
  }
}

function applyTelegramThemeParams(webApp: TelegramWebAppInstance) {
  const root = document.documentElement;
  const params = webApp.themeParams;
  if (!params) {
    return;
  }
  if (params.bg_color) {
    root.style.setProperty("--tg-theme-bg-color", params.bg_color);
  }
  if (params.button_color) {
    root.style.setProperty("--tg-theme-button-color", params.button_color);
  }
}

export function TelegramProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>("light");
  const [isTelegram, setIsTelegram] = useState(false);
  const [initData, setInitData] = useState("");

  const applyDomTheme = useCallback((nextTheme: ThemeMode) => {
    setThemeState(nextTheme);
    if (typeof document !== "undefined") {
      document.documentElement.setAttribute("data-theme", nextTheme);
      document.documentElement.classList.toggle("dark", nextTheme === "dark");
    }
  }, []);

  useEffect(() => {
    const webApp = window.Telegram?.WebApp;
    if (!webApp) {
      return;
    }

    setIsTelegram(Boolean(webApp.initData || webApp.themeParams));
    setInitData(webApp.initData ?? "");
    webApp.ready?.();
    webApp.expand?.();

    if (webApp.colorScheme === "dark" || webApp.colorScheme === "light") {
      applyDomTheme(webApp.colorScheme);
    }
    applyTelegramThemeParams(webApp);
    applySafeAreaCssVars(webApp);

    const handleThemeChange = () => {
      if (webApp.colorScheme === "dark" || webApp.colorScheme === "light") {
        applyDomTheme(webApp.colorScheme);
      }
      applyTelegramThemeParams(webApp);
    };

    webApp.onEvent?.("themeChanged", handleThemeChange);
    return () => {
      webApp.offEvent?.("themeChanged", handleThemeChange);
    };
  }, [applyDomTheme]);

  const hapticImpact = useCallback(
    (style: "light" | "medium" | "heavy" = "light") => {
      window.Telegram?.WebApp?.HapticFeedback?.impactOccurred?.(style);
    },
    [],
  );

  const hapticNotify = useCallback(
    (type: "success" | "warning" | "error") => {
      window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.(type);
    },
    [],
  );

  const hapticSelection = useCallback(() => {
    window.Telegram?.WebApp?.HapticFeedback?.selectionChanged?.();
  }, []);

  const requestTelegramContact = useCallback((): Promise<string | null> => {
    const webApp = window.Telegram?.WebApp;
    if (!webApp?.requestContact) {
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      webApp.requestContact?.((shared, event) => {
        if (!shared) {
          resolve(null);
          return;
        }
        resolve(event?.responseUnsafe?.contact?.phone_number ?? null);
      });
    });
  }, []);

  const toggleTheme = useCallback(() => {
    hapticSelection();
    applyDomTheme(theme === "light" ? "dark" : "light");
  }, [applyDomTheme, hapticSelection, theme]);

  const value = useMemo<TelegramContextValue>(
    () => ({
      isTelegram,
      theme,
      setTheme: applyDomTheme,
      toggleTheme,
      initData,
      hapticImpact,
      hapticNotify,
      hapticSelection,
      requestTelegramContact,
    }),
    [
      applyDomTheme,
      hapticImpact,
      hapticNotify,
      hapticSelection,
      initData,
      isTelegram,
      requestTelegramContact,
      theme,
      toggleTheme,
    ],
  );

  return (
    <TelegramContext.Provider value={value}>{children}</TelegramContext.Provider>
  );
}

export function useTelegram() {
  return useContext(TelegramContext);
}

export function useTelegramBackButton(visible: boolean, onBack: () => void) {
  useEffect(() => {
    const backBtn = window.Telegram?.WebApp?.BackButton;
    if (!backBtn) {
      return;
    }
    if (!visible) {
      backBtn.hide();
      return;
    }
    backBtn.show();
    backBtn.onClick(onBack);
    return () => {
      backBtn.offClick(onBack);
      backBtn.hide();
    };
  }, [visible, onBack]);
}

export function useTelegramMainButton(options: {
  text: string;
  visible: boolean;
  disabled?: boolean;
  loading?: boolean;
  onClick: () => void;
}) {
  const { text, visible, disabled = false, loading = false, onClick } = options;

  useEffect(() => {
    const mainBtn = window.Telegram?.WebApp?.MainButton;
    if (!mainBtn) {
      return;
    }
    if (!visible) {
      mainBtn.hide();
      return;
    }
    mainBtn.setText(text);
    if (disabled) {
      mainBtn.disable();
    } else {
      mainBtn.enable();
    }
    if (loading) {
      mainBtn.showProgress(false);
    } else {
      mainBtn.hideProgress();
    }
    mainBtn.show();
    mainBtn.onClick(onClick);
    return () => {
      mainBtn.offClick(onClick);
      mainBtn.hide();
    };
  }, [text, visible, disabled, loading, onClick]);
}
