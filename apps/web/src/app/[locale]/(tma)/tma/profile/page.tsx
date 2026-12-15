"use client";

import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  PriceTag,
  StatusBadge,
  useToast,
} from "@asr/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { UserCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { LanguageSwitcher } from "@/components/shared/language-switcher";
import { PhoneVerifyCard } from "@/components/shared/phone-verify-card";
import {
  EmptyStatePanel,
  ErrorStatePanel,
  LoadingPanel,
} from "@/components/shared/state-panels";
import {
  cancelMyBooking,
  fetchMyBookings,
  fetchMyOrders,
} from "@/lib/api-client";
import { useAuth } from "@/providers/auth-provider";
import { useTelegram } from "@/providers/telegram-provider";

export default function TmaProfilePage() {
  const t = useTranslations("tmaFlow");
  const { accessToken, user } = useAuth();
  const { hapticNotify } = useTelegram();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const [cancellingId, setCancellingId] = useState<number | null>(null);

  const bookingsQuery = useQuery({
    queryKey: ["my-bookings", accessToken],
    queryFn: () => fetchMyBookings(accessToken!),
    enabled: Boolean(accessToken),
    refetchInterval: 15_000, // Live pending -> confirmed status updates
  });

  const ordersQuery = useQuery({
    queryKey: ["my-orders", accessToken],
    queryFn: () => fetchMyOrders(accessToken!),
    enabled: Boolean(accessToken),
  });

  const handleCancel = async (bookingId: number) => {
    if (!accessToken) return;
    setCancellingId(bookingId);
    try {
      await cancelMyBooking(bookingId, accessToken);
      hapticNotify("success");
      pushToast({ title: t("bookingCancelledSuccess"), variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["my-bookings"] });
    } catch (err) {
      hapticNotify("error");
      pushToast({
        title: err instanceof Error ? err.message : t("submitError"),
        variant: "error",
      });
    } finally {
      setCancellingId(null);
    }
  };

  const allBookings = bookingsQuery.data ?? [];
  const activeBookings = allBookings.filter(
    (b) => b.status === "pending" || b.status === "confirmed" || b.status === "seated",
  );
  const historyBookings = allBookings.filter(
    (b) => b.status === "completed" || b.status === "cancelled" || b.status === "no_show",
  );

  return (
    <div className="space-y-4">
      {/* User & Language */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <UserCheck className="h-5 w-5 text-primary" aria-hidden="true" />
            {user?.full_name ?? t("guestProfileTitle")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {user?.phone ? (
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold tabular-nums">{user.phone}</span>
              {user.phone_verified ? (
                <Badge variant="default">{t("verifiedBadge")}</Badge>
              ) : null}
            </div>
          ) : null}
          <LanguageSwitcher />
        </CardContent>
      </Card>

      {!accessToken || !user?.phone_verified ? <PhoneVerifyCard /> : null}

      {/* Active Bookings */}
      {accessToken ? (
        <section className="space-y-2">
          <h2 className="font-display text-base font-bold">
            {t("activeBookingsTitle")}
          </h2>
          {bookingsQuery.isLoading ? (
            <LoadingPanel />
          ) : bookingsQuery.isError ? (
            <ErrorStatePanel onRetry={() => void bookingsQuery.refetch()} />
          ) : activeBookings.length === 0 ? (
            <EmptyStatePanel title={t("noActiveBookingsTitle")} />
          ) : (
            activeBookings.map((b) => (
              <Card key={b.id}>
                <CardContent className="space-y-3 pt-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-sm font-bold">
                      #{b.id} · {b.guests_count} {t("guestsUnit")}
                    </span>
                    <StatusBadge status={b.status} />
                  </div>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {new Date(b.start_at).toLocaleString("en-GB", {
                      timeZone: "Asia/Tashkent",
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={cancellingId === b.id}
                    onClick={() => void handleCancel(b.id)}
                  >
                    {t("cancelBookingBtn")}
                  </Button>
                </CardContent>
              </Card>
            ))
          )}
        </section>
      ) : null}

      {/* History Bookings */}
      {accessToken && historyBookings.length > 0 ? (
        <section className="space-y-2">
          <h2 className="font-display text-base font-bold">
            {t("bookingHistoryTitle")}
          </h2>
          {historyBookings.map((b) => (
            <Card key={b.id}>
              <CardContent className="flex items-center justify-between gap-2 pt-4">
                <div>
                  <p className="text-sm font-semibold">
                    #{b.id} · {b.guests_count} {t("guestsUnit")}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {new Date(b.start_at).toLocaleDateString("en-CA", {
                      timeZone: "Asia/Tashkent",
                    })}
                  </p>
                </div>
                <StatusBadge status={b.status} />
              </CardContent>
            </Card>
          ))}
        </section>
      ) : null}

      {/* My Orders */}
      {accessToken && ordersQuery.data && ordersQuery.data.length > 0 ? (
        <section className="space-y-2">
          <h2 className="font-display text-base font-bold">
            {t("myOrdersTitle")}
          </h2>
          {ordersQuery.data.map((o) => (
            <Card key={o.id}>
              <CardContent className="flex items-center justify-between gap-2 pt-4">
                <div>
                  <p className="text-sm font-semibold">
                    #{o.id} · {o.type}
                  </p>
                  <PriceTag tiyin={o.total_tiyin} className="text-xs" />
                </div>
                <StatusBadge status={o.status} />
              </CardContent>
            </Card>
          ))}
        </section>
      ) : null}
    </div>
  );
}
