"use client";

import type { UserRole } from "@asr/shared";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from "@asr/ui";
import { LogOut, ShieldAlert, ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { PhoneVerifyCard } from "@/components/shared/phone-verify-card";
import { LoadingPanel } from "@/components/shared/state-panels";
import { hasRequiredRole } from "@/lib/admin-utils";
import { useAuth } from "@/providers/auth-provider";

export function StaffAuthGuard({
  allowedRoles,
  panelTitle,
  children,
}: {
  allowedRoles: readonly UserRole[];
  panelTitle: string;
  children: ReactNode;
}) {
  const t = useTranslations("ops");
  const { user, isLoading, clearSession } = useAuth();

  if (isLoading) {
    return (
      <div className="mx-auto max-w-md py-12">
        <LoadingPanel />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-md space-y-4 py-8">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-primary" aria-hidden="true" />
              <CardTitle>{panelTitle}</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {t("loginRequiredHint")}
          </CardContent>
        </Card>
        <PhoneVerifyCard />
      </div>
    );
  }

  if (!hasRequiredRole(user.role, allowedRoles)) {
    return (
      <div className="mx-auto max-w-md py-10">
        <Card className="border-destructive/40">
          <CardHeader>
            <div className="flex items-center gap-2 text-destructive">
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
              <CardTitle>{t("accessDeniedTitle")}</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p className="text-muted-foreground">{t("accessDeniedHint")}</p>
            <div className="flex items-center justify-between rounded-md bg-muted/60 px-3 py-2">
              <span>{user.full_name}</span>
              <Badge variant="outline">{user.role}</Badge>
            </div>
            <Button
              variant="outline"
              className="w-full"
              onClick={() => clearSession()}
            >
              <LogOut className="mr-1.5 h-4 w-4" />
              {t("switchAccountBtn")}
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return <>{children}</>;
}
