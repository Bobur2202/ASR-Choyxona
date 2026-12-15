"use client";

import { formatUzsFromTiyin, pickLocalizedText, type BookingRead } from "@asr/shared";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, StatusBadge, useToast } from "@asr/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LogOut, Phone, User } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";
import { LanguageSwitcher } from "@/components/shared/language-switcher";
import { PhoneVerifyCard } from "@/components/shared/phone-verify-card";
import { EmptyStatePanel, LoadingPanel } from "@/components/shared/state-panels";
import { formatTashkentDateTime } from "@/lib/admin-utils";
import {
  cancelMyBooking,
  fetchMyBookings,
  fetchMyOrders,
  fetchPublicSpaces,
} from "@/lib/api-client";
import { useAuth } from "@/providers/auth-provider";

export default function PublicProfilePage() {
  const locale = useLocale();
  const queryClient = useQueryClient();
  const t = useTranslations("tmaFlow");
  const { pushToast } = useToast();
  const { accessToken, user, isLoading, clearSession } = useAuth();

  const bookingsQuery = useQuery({
    queryKey: ["web-my-bookings", accessToken],
    enabled: Boolean(accessToken),
    queryFn: () => fetchMyBookings(accessToken!),
  });

  const ordersQuery = useQuery({
    queryKey: ["web-my-orders", accessToken],
    enabled: Boolean(accessToken),
    queryFn: () => fetchMyOrders(accessToken!),
  });

  const spacesQuery = useQuery({
    queryKey: ["public-spaces"],
    queryFn: fetchPublicSpaces,
  });

  const spaceMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const sp of spacesQuery.data ?? []) {
      map.set(
        sp.id,
        pickLocalizedText(locale, {
          uz: sp.name_uz,
          ru: sp.name_ru,
          en: sp.name_en,
        }) ?? sp.name_uz,
      );
    }
    return map;
  }, [locale, spacesQuery.data]);

  const activeBookings: BookingRead[] = [];
  const pastBookings: BookingRead[] = [];
  for (const b of bookingsQuery.data ?? []) {
    if (b.status === "pending" || b.status === "confirmed" || b.status === "seated") {
      activeBookings.push(b);
    } else {
      pastBookings.push(b);
    }
  }

  const handleCancel = async (id: number) => {
    if (!accessToken) return;
    try {
      await cancelMyBooking(id, accessToken);
      pushToast({ title: t("bookingCancelledSuccess"), variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["web-my-bookings"] });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : t("submitError"),
        variant: "error",
      });
    }
  };

  if (isLoading) return <LoadingPanel />;

  if (!user) {
    return (
      <div className="mx-auto max-w-md space-y-4">
        <PhoneVerifyCard />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
              <User className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold">{user.full_name}</h1>
              {user.phone ? (
                <p className="flex items-center gap-1 text-sm text-muted-foreground">
                  <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                  {user.phone}
                </p>
              ) : null}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {user.phone_verified ? (
              <Badge variant="accent">{t("verifiedBadge")}</Badge>
            ) : null}
            <LanguageSwitcher />
            <Button variant="outline" size="sm" onClick={() => clearSession()}>
              <LogOut className="mr-1 h-3.5 w-3.5" />
              {user.role}
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("activeBookingsTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {bookingsQuery.isLoading ? (
              <LoadingPanel />
            ) : activeBookings.length === 0 ? (
              <EmptyStatePanel title={t("noActiveBookingsTitle")} />
            ) : (
              activeBookings.map((b) => (
                <div
                  key={b.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3 text-sm"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold">
                        {spaceMap.get(b.space_id) ?? `#${b.space_id}`}
                      </span>
                      <StatusBadge status={b.status} />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {formatTashkentDateTime(b.start_at)} · {b.guests_count}{" "}
                      {t("guestsUnit")}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void handleCancel(b.id)}
                  >
                    {t("cancelBookingBtn")}
                  </Button>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("myOrdersTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {ordersQuery.isLoading ? (
              <LoadingPanel />
            ) : (ordersQuery.data ?? []).length === 0 ? (
              <EmptyStatePanel />
            ) : (
              (ordersQuery.data ?? []).map((o) => (
                <div
                  key={o.id}
                  className="flex items-center justify-between rounded-lg border border-border p-3 text-sm"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold">#{o.id}</span>
                      <StatusBadge status={o.status} />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {formatTashkentDateTime(o.created_at)}
                    </p>
                  </div>
                  <span className="font-semibold">
                    {formatUzsFromTiyin(o.total_tiyin)}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {pastBookings.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("bookingHistoryTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {pastBookings.map((b) => (
              <div
                key={b.id}
                className="flex items-center justify-between rounded border border-border/60 px-3 py-2"
              >
                <span>
                  {spaceMap.get(b.space_id) ?? `#${b.space_id}`} ·{" "}
                  {formatTashkentDateTime(b.start_at)}
                </span>
                <StatusBadge status={b.status} />
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
