"use client";

import {
  formatUzsFromTiyin,
  pickLocalizedText,
  type BookingRead,
  type EventRequestRead,
} from "@asr/shared";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Chip,
  StatusBadge,
  useToast,
} from "@asr/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BellRing,
  CalendarCheck,
  Check,
  Clock,
  Download,
  PartyPopper,
  Phone,
  Search,
  Users,
  X,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import {
  EmptyStatePanel,
  ErrorStatePanel,
  LoadingPanel,
} from "@/components/shared/state-panels";
import {
  formatTashkentDateTime,
  formatTashkentTime,
  todayTashkentIso,
} from "@/lib/admin-utils";
import {
  confirmBooking,
  fetchAdminEventRequests,
  fetchAdminSpaces,
  fetchStaffBookings,
  fetchStaffWaiterCalls,
  rejectBooking,
  updateAdminEventRequest,
} from "@/lib/api-client";
import { downloadCsvFile } from "@/lib/csv-export";
import { useAuth } from "@/providers/auth-provider";

export default function AdminDashboardPage() {
  const t = useTranslations("ops");
  const locale = useLocale();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const { accessToken } = useAuth();
  const today = todayTashkentIso();

  const [bookingSearch, setBookingSearch] = useState("");
  const [bookingStatusFilter, setBookingStatusFilter] = useState<string>("pending");
  const [eventSearch, setEventSearch] = useState("");
  const [eventStatusFilter, setEventStatusFilter] = useState<string>("all");
  const [busyId, setBusyId] = useState<string | null>(null);

  const bookingsQuery = useQuery({
    queryKey: ["admin-bookings", "all"],
    enabled: Boolean(accessToken),
    queryFn: () => fetchStaffBookings({}, accessToken!),
  });

  const spacesQuery = useQuery({
    queryKey: ["admin-spaces"],
    enabled: Boolean(accessToken),
    queryFn: () => fetchAdminSpaces(accessToken!),
  });

  const eventsQuery = useQuery({
    queryKey: ["admin-events"],
    enabled: Boolean(accessToken),
    queryFn: () => fetchAdminEventRequests(accessToken!),
  });

  const callsQuery = useQuery({
    queryKey: ["admin-calls"],
    enabled: Boolean(accessToken),
    queryFn: () => fetchStaffWaiterCalls(undefined, accessToken!),
  });

  const spaceNameMap = useMemo(() => {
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

  const kpis = useMemo(() => {
    const bookings = bookingsQuery.data ?? [];
    const todays = bookings.filter((b) => {
      const localDay = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Tashkent",
      }).format(new Date(b.start_at));
      return localDay === today && b.status !== "cancelled";
    });
    const pending = bookings.filter((b) => b.status === "pending");
    const expectedGuests = todays
      .filter((b) => b.status === "pending" || b.status === "confirmed")
      .reduce((sum, b) => sum + b.guests_count, 0);
    const openCalls = (callsQuery.data ?? []).filter(
      (c) => c.status !== "resolved",
    );
    const newEvents = (eventsQuery.data ?? []).filter((e) => e.status === "new");
    return {
      todayCount: todays.length,
      pendingCount: pending.length,
      expectedGuests,
      openCallsCount: openCalls.length,
      newEventsCount: newEvents.length,
    };
  }, [bookingsQuery.data, callsQuery.data, eventsQuery.data, today]);

  const filteredBookings = useMemo(() => {
    const q = bookingSearch.trim().toLowerCase();
    return (bookingsQuery.data ?? []).filter((b) => {
      if (bookingStatusFilter !== "all" && b.status !== bookingStatusFilter) {
        return false;
      }
      if (!q) return true;
      const spName = spaceNameMap.get(b.space_id) ?? "";
      return (
        b.guest_name.toLowerCase().includes(q) ||
        b.guest_phone.toLowerCase().includes(q) ||
        spName.toLowerCase().includes(q)
      );
    });
  }, [bookingSearch, bookingStatusFilter, bookingsQuery.data, spaceNameMap]);

  const filteredEvents = useMemo(() => {
    const q = eventSearch.trim().toLowerCase();
    return (eventsQuery.data ?? []).filter((ev) => {
      if (eventStatusFilter !== "all" && ev.status !== eventStatusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        ev.name.toLowerCase().includes(q) ||
        ev.phone.toLowerCase().includes(q) ||
        ev.event_type.toLowerCase().includes(q)
      );
    });
  }, [eventSearch, eventStatusFilter, eventsQuery.data]);

  const handleBookingDecision = async (
    booking: BookingRead,
    action: "confirm" | "reject",
  ) => {
    if (!accessToken) return;
    setBusyId(`b:${booking.id}`);
    try {
      if (action === "confirm") {
        await confirmBooking(booking.id, accessToken);
        pushToast({ title: t("bookingConfirmedToast"), variant: "success" });
      } else {
        await rejectBooking(booking.id, null, accessToken);
        pushToast({ title: t("bookingRejectedToast"), variant: "info" });
      }
      await queryClient.invalidateQueries({ queryKey: ["admin-bookings"] });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : t("actionFailed"),
        variant: "error",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleEventStatus = async (
    ev: EventRequestRead,
    nextStatus: EventRequestRead["status"],
  ) => {
    if (!accessToken) return;
    setBusyId(`e:${ev.id}`);
    try {
      await updateAdminEventRequest(ev.id, { status: nextStatus }, accessToken);
      pushToast({ title: t("savedSuccess"), variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["admin-events"] });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : t("actionFailed"),
        variant: "error",
      });
    } finally {
      setBusyId(null);
    }
  };

  if (bookingsQuery.isLoading || eventsQuery.isLoading) {
    return <LoadingPanel />;
  }
  if (bookingsQuery.isError) {
    return <ErrorStatePanel onRetry={() => void bookingsQuery.refetch()} />;
  }

  return (
    <div className="space-y-6">
      {/* 5 Dashboard KPI cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Card>
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs text-muted-foreground">{t("kpiTodayBookings")}</p>
              <p className="text-2xl font-bold">{kpis.todayCount}</p>
            </div>
            <CalendarCheck className="h-6 w-6 text-primary" aria-hidden="true" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs text-muted-foreground">{t("kpiPendingBookings")}</p>
              <p className="text-2xl font-bold text-amber-600 dark:text-amber-400">
                {kpis.pendingCount}
              </p>
            </div>
            <Clock className="h-6 w-6 text-amber-500" aria-hidden="true" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs text-muted-foreground">{t("kpiExpectedGuests")}</p>
              <p className="text-2xl font-bold">{kpis.expectedGuests}</p>
            </div>
            <Users className="h-6 w-6 text-primary" aria-hidden="true" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs text-muted-foreground">{t("kpiOpenCalls")}</p>
              <p className="text-2xl font-bold text-destructive">
                {kpis.openCallsCount}
              </p>
            </div>
            <BellRing className="h-6 w-6 text-destructive" aria-hidden="true" />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between p-4">
            <div>
              <p className="text-xs text-muted-foreground">{t("kpiNewEvents")}</p>
              <p className="text-2xl font-bold">{kpis.newEventsCount}</p>
            </div>
            <PartyPopper className="h-6 w-6 text-accent" aria-hidden="true" />
          </CardContent>
        </Card>
      </div>

      {/* Pending & Recent Bookings Section */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>{t("pendingBookingsTitle")}</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-56">
              <Search className="pointer-events-none absolute left-2.5 top-3 h-4 w-4 text-muted-foreground" />
              <input
                type="search"
                value={bookingSearch}
                onChange={(e) => setBookingSearch(e.target.value)}
                placeholder={t("searchPlaceholder")}
                className="min-h-[40px] w-full rounded-md border border-border bg-background pl-8 pr-3 text-sm"
              />
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                downloadCsvFile(
                  `bookings-${today}.csv`,
                  ["ID", "Space", "Guest", "Phone", "Guests", "Start", "Status", "Purpose"],
                  filteredBookings.map((b) => [
                    b.id,
                    spaceNameMap.get(b.space_id) ?? b.space_id,
                    b.guest_name,
                    b.guest_phone,
                    b.guests_count,
                    formatTashkentDateTime(b.start_at),
                    b.status,
                    b.purpose,
                  ]),
                )
              }
            >
              <Download className="mr-1.5 h-3.5 w-3.5" />
              {t("exportCsv")}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(["pending", "confirmed", "seated", "all"] as const).map((st) => (
              <Chip
                key={st}
                selected={bookingStatusFilter === st}
                onClick={() => setBookingStatusFilter(st)}
              >
                {st}
              </Chip>
            ))}
          </div>

          {filteredBookings.length === 0 ? (
            <EmptyStatePanel title={t("noBookingsMatch")} />
          ) : (
            <div className="space-y-2.5">
              {filteredBookings.map((b) => (
                <div
                  key={b.id}
                  className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-background/60 p-3.5 sm:flex-row sm:items-center"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">#{b.id}</span>
                      <span className="font-medium">
                        {spaceNameMap.get(b.space_id) ?? `#${b.space_id}`}
                      </span>
                      <StatusBadge status={b.status} />
                      {b.purpose === "iftar" ? (
                        <Badge variant="accent">Iftor</Badge>
                      ) : null}
                    </div>
                    <p className="text-sm text-foreground">
                      {b.guest_name} · {b.guests_count} {t("guestsShort")}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatTashkentDateTime(b.start_at)} – {formatTashkentTime(b.end_at)} ·{" "}
                      {b.guest_phone}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={`tel:${b.guest_phone}`}
                      className="inline-flex min-h-[44px] items-center gap-1 rounded-md border border-border px-3 text-xs font-medium hover:bg-muted"
                    >
                      <Phone className="h-3.5 w-3.5" />
                      {t("callGuestBtn")}
                    </a>
                    {b.status === "pending" ? (
                      <>
                        <Button
                          size="sm"
                          disabled={busyId === `b:${b.id}`}
                          onClick={() => void handleBookingDecision(b, "confirm")}
                        >
                          <Check className="mr-1 h-4 w-4" />
                          {t("confirmBtn")}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busyId === `b:${b.id}`}
                          onClick={() => void handleBookingDecision(b, "reject")}
                        >
                          <X className="mr-1 h-4 w-4" />
                          {t("rejectBtn")}
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Event Requests Section */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>{t("eventRequestsTitle")}</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-56">
              <Search className="pointer-events-none absolute left-2.5 top-3 h-4 w-4 text-muted-foreground" />
              <input
                type="search"
                value={eventSearch}
                onChange={(e) => setEventSearch(e.target.value)}
                placeholder={t("searchPlaceholder")}
                className="min-h-[40px] w-full rounded-md border border-border bg-background pl-8 pr-3 text-sm"
              />
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                downloadCsvFile(
                  `event-requests-${today}.csv`,
                  ["ID", "Date", "Type", "Name", "Phone", "Guests", "Status", "QuoteUZS"],
                  filteredEvents.map((ev) => [
                    ev.id,
                    ev.event_date,
                    ev.event_type,
                    ev.name,
                    ev.phone,
                    ev.guests_count,
                    ev.status,
                    ev.quote_tiyin ? formatUzsFromTiyin(ev.quote_tiyin) : "",
                  ]),
                )
              }
            >
              <Download className="mr-1.5 h-3.5 w-3.5" />
              {t("exportCsv")}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(["all", "new", "contacted", "confirmed", "rejected"] as const).map((st) => (
              <Chip
                key={st}
                selected={eventStatusFilter === st}
                onClick={() => setEventStatusFilter(st)}
              >
                {st}
              </Chip>
            ))}
          </div>

          {filteredEvents.length === 0 ? (
            <EmptyStatePanel title={t("noEventsMatch")} />
          ) : (
            <div className="space-y-2.5">
              {filteredEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-background/60 p-3.5 sm:flex-row sm:items-center"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">#{ev.id}</span>
                      <span className="font-medium">{ev.event_type}</span>
                      <Badge variant="outline">{ev.status}</Badge>
                    </div>
                    <p className="text-sm">
                      {ev.name} · {ev.guests_count} {t("guestsShort")} · {ev.event_date}
                    </p>
                    {ev.comment ? (
                      <p className="text-xs text-muted-foreground">{ev.comment}</p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={`tel:${ev.phone}`}
                      className="inline-flex min-h-[44px] items-center gap-1 rounded-md border border-border px-3 text-xs font-medium hover:bg-muted"
                    >
                      <Phone className="h-3.5 w-3.5" />
                      {t("callGuestBtn")}
                    </a>
                    {ev.status !== "confirmed" ? (
                      <Button
                        size="sm"
                        disabled={busyId === `e:${ev.id}`}
                        onClick={() => void handleEventStatus(ev, "confirmed")}
                      >
                        <Check className="mr-1 h-4 w-4" />
                        {t("confirmBtn")}
                      </Button>
                    ) : null}
                    {ev.status !== "rejected" ? (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busyId === `e:${ev.id}`}
                        onClick={() => void handleEventStatus(ev, "rejected")}
                      >
                        <X className="mr-1 h-4 w-4" />
                        {t("rejectBtn")}
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
