"use client";

import Script from "next/script";
import { useCallback, type ReactNode } from "react";
import { usePathname, useRouter } from "@/i18n/navigation";
import { AuthProvider } from "@/providers/auth-provider";
import { CartProvider } from "@/providers/cart-provider";
import { useTelegramBackButton } from "@/providers/telegram-provider";

function TmaBackButtonController() {
  const pathname = usePathname();
  const router = useRouter();
  const showBack = pathname !== "/tma";

  const handleBack = useCallback(() => {
    router.back();
  }, [router]);

  useTelegramBackButton(showBack, handleBack);
  return null;
}

export default function TmaGroupLayout({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <CartProvider>
        <Script
          src="https://telegram.org/js/telegram-web-app.js"
          strategy="afterInteractive"
        />
        <TmaBackButtonController />
        <div className="mx-auto min-h-screen max-w-md bg-background">
          {children}
        </div>
      </CartProvider>
    </AuthProvider>
  );
}
