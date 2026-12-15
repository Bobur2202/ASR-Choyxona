"use client";

import type { TokenResponse, UserRead } from "@asr/shared";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { authenticateTma, refreshAuthToken } from "@/lib/api-client";
import { useTelegram } from "./telegram-provider";

interface AuthContextValue {
  accessToken: string | null;
  user: UserRead | null;
  isLoading: boolean;
  setSession: (session: TokenResponse) => void;
  clearSession: () => void;
}

const AuthContext = createContext<AuthContextValue>({
  accessToken: null,
  user: null,
  isLoading: true,
  setSession: () => undefined,
  clearSession: () => undefined,
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const { initData } = useTelegram();
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserRead | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const setSession = useCallback((session: TokenResponse) => {
    setAccessToken(session.access_token);
    setUser(session.user);
  }, []);

  const clearSession = useCallback(() => {
    setAccessToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    let active = true;

    async function bootstrap() {
      try {
        if (initData) {
          const res = await authenticateTma({ init_data: initData });
          if (active) {
            setSession(res);
          }
          return;
        }
        const refreshed = await refreshAuthToken();
        if (active) {
          setSession(refreshed);
        }
      } catch {
        // Guest mode: silently stay unauthenticated until verification is required
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    }

    void bootstrap();
    return () => {
      active = false;
    };
  }, [initData, setSession]);

  const value = useMemo(
    () => ({ accessToken, user, isLoading, setSession, clearSession }),
    [accessToken, clearSession, isLoading, setSession, user],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}
