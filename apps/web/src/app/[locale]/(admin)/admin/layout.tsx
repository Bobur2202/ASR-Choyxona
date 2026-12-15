"use client";

import { Badge, Button } from "@asr/ui";
import {
  CalendarDays,
  ChefHat,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Settings,
  UtensilsCrossed,
  Wifi,
  WifiOff,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";
import { LanguageSwitcher } from "@/components/shared/language-switcher";
import { StaffAuthGuard } from "@/components/shared/staff-auth-guard";
import { Link, usePathname } from "@/i18n/navigation";
import { ADMIN_ALLOWED_ROLES } from "@/lib/admin-utils";
import { getApiBaseUrl } from "@/lib/api-client";
import { subscribeProtectedSse } from "@/lib/sse-client";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";
import { useQueryClient } from "@tanstack/react-query";

export default function AdminLayout({ children }: { children: ReactNode }) {
  const tAdmin = useTranslations("admin");
  const tOps = useTranslations("ops");
  const tNav = useTranslations("nav");
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { user, accessToken, clearSession } = useAuth();
  const [sseConnected, setSseConnected] = useState(false);

  useEffect(() => {
    if (!accessToken || !user || !ADMIN_ALLOWED_ROLES.includes(user.role)) return;
    const baseUrl = getApiBaseUrl().replace(/\/+$/, "");
    return subscribeProtectedSse({
      url: `${baseUrl}/api/v1/stream/admin`,
      token: accessToken,
      onStatusChange: setSseConnected,
      onEvent: () => {
        void queryClient.invalidateQueries({ queryKey: ["admin-bookings"] });
        void queryClient.invalidateQueries({ queryKey: ["admin-events"] });
        void queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
        void queryClient.invalidateQueries({ queryKey: ["admin-calls"] });
        void queryClient.invalidateQueries({ queryKey: ["admin-menu"] });
        void queryClient.invalidateQueries({ queryKey: ["admin-spaces"] });
        void queryClient.invalidateQueries({ queryKey: ["admin-audit"] });
      },
    });
  }, [accessToken, queryClient, user]);

  const navItems = [
    { href: "/admin", label: tOps("navDashboard"), icon: LayoutDashboard },
    { href: "/admin/calendar", label: tOps("navCalendar"), icon: CalendarDays },
    { href: "/admin/orders", label: tOps("navOrders"), icon: UtensilsCrossed },
    { href: "/admin/content", label: tOps("navContent"), icon: ChefHat },
    { href: "/admin/settings", label: tOps("navSettings"), icon: Settings },
    { href: "/admin/audit", label: tOps("navAudit"), icon: ClipboardList },
  ] as const;

  return (
    <div className="min-h-screen bg-background pb-20 md:pb-0">
      <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-base font-bold text-primary">
                {tAdmin("title")}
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
              {tAdmin("subtitle")}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/staff"
              className="hidden min-h-[44px] items-center rounded-md px-2.5 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground sm:inline-flex"
            >
              {tNav("staff")}
            </Link>
            <LanguageSwitcher />
            {user ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => clearSession()}
                title={user.full_name}
              >
                <LogOut className="mr-1 h-3.5 w-3.5" />
                <span className="hidden sm:inline">{user.role}</span>
              </Button>
            ) : null}
          </div>
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-5 sm:px-6 md:flex-row">
        {/* Desktop & Tablet sidebar navigation */}
        <aside className="hidden w-56 shrink-0 md:block">
          <nav className="sticky top-20 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "flex min-h-[44px] items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                    active
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-foreground/80 hover:bg-muted",
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </aside>

        <main className="min-w-0 flex-1">
          <StaffAuthGuard
            allowedRoles={ADMIN_ALLOWED_ROLES}
            panelTitle={tAdmin("title")}
          >
            {children}
          </StaffAuthGuard>
        </main>
      </div>

      {/* Mobile bottom tab bar */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-border bg-card/95 px-1 py-1 backdrop-blur md:hidden">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex min-h-[44px] min-w-[44px] flex-col items-center justify-center rounded-md px-2 text-[10px] font-medium",
                active ? "text-primary" : "text-muted-foreground",
              )}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span className="mt-0.5 truncate max-w-[56px]">{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
