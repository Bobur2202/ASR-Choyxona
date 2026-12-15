"use client";

import { Badge, Button } from "@asr/ui";
import { LogOut, Wifi, WifiOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";
import { LanguageSwitcher } from "@/components/shared/language-switcher";
import { StaffAuthGuard } from "@/components/shared/staff-auth-guard";
import { Link } from "@/i18n/navigation";
import { playAlertChime, STAFF_ALLOWED_ROLES } from "@/lib/admin-utils";
import { getApiBaseUrl } from "@/lib/api-client";
import { subscribeProtectedSse } from "@/lib/sse-client";
import { useAuth } from "@/providers/auth-provider";
import { useQueryClient } from "@tanstack/react-query";

export default function StaffLayout({ children }: { children: ReactNode }) {
  const tStaff = useTranslations("staff");
  const tOps = useTranslations("ops");
  const tNav = useTranslations("nav");
  const queryClient = useQueryClient();
  const { user, accessToken, clearSession } = useAuth();
  const [sseConnected, setSseConnected] = useState(false);

  useEffect(() => {
    if (!accessToken || !user || !STAFF_ALLOWED_ROLES.includes(user.role)) return;
    const baseUrl = getApiBaseUrl().replace(/\/+$/, "");
    const disposers: (() => void)[] = [];

    const invalidateAll = (event: string) => {
      if (event === "order.created" || event === "waiter.called") {
        playAlertChime();
      }
      void queryClient.invalidateQueries({ queryKey: ["staff-orders"] });
      void queryClient.invalidateQueries({ queryKey: ["kitchen-preorders"] });
      void queryClient.invalidateQueries({ queryKey: ["staff-sessions"] });
      void queryClient.invalidateQueries({ queryKey: ["staff-calls"] });
      void queryClient.invalidateQueries({ queryKey: ["admin-menu"] });
    };

    if (
      user.role === "kitchen" ||
      user.role === "manager" ||
      user.role === "owner"
    ) {
      disposers.push(
        subscribeProtectedSse({
          url: `${baseUrl}/api/v1/stream/kitchen`,
          token: accessToken,
          onStatusChange: setSseConnected,
          onEvent: (msg) => invalidateAll(msg.event),
        }),
      );
    }

    if (
      user.role === "waiter" ||
      user.role === "manager" ||
      user.role === "owner"
    ) {
      disposers.push(
        subscribeProtectedSse({
          url: `${baseUrl}/api/v1/stream/waiters`,
          token: accessToken,
          onStatusChange: setSseConnected,
          onEvent: (msg) => invalidateAll(msg.event),
        }),
      );
    }

    return () => {
      for (const dispose of disposers) dispose();
    };
  }, [accessToken, queryClient, user]);

  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-base font-bold text-primary">
                {tStaff("title")}
              </h1>
              {user ? (
                <Badge variant={sseConnected ? "accent" : "outline"} className="gap-1">
                  {sseConnected ? (
                    <Wifi className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <WifiOff className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span className="hidden sm:inline">
                    {sseConnected ? tOps("sseLive") : tOps("sseReconnecting")}
                  </span>
                </Badge>
              ) : null}
            </div>
            <p className="truncate text-xs text-muted-foreground">
              {tStaff("subtitle")}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {user && (user.role === "manager" || user.role === "owner") ? (
              <Link
                href="/admin"
                className="inline-flex min-h-[44px] items-center rounded-md px-2.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                {tNav("admin")}
              </Link>
            ) : null}
            <LanguageSwitcher />
            {user ? (
              <Button variant="outline" size="sm" onClick={() => clearSession()}>
                <LogOut className="mr-1 h-3.5 w-3.5" />
                <span className="hidden sm:inline">{user.role}</span>
              </Button>
            ) : null}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-5 sm:px-6">
        <StaffAuthGuard
          allowedRoles={STAFF_ALLOWED_ROLES}
          panelTitle={tStaff("title")}
        >
          {children}
        </StaffAuthGuard>
      </main>
    </div>
  );
}
