"use client";

import {
  pickLocalizedText,
  type AdminSpace,
  type BookingRead,
} from "@asr/shared";
import {
  Badge,
  BottomSheet,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  DatePicker,
  GuestCounter,
  StatusBadge,
  useToast,
} from "@asr/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Footprints,
  Phone,
  PhoneCall,
  Plus,
  Search,
  UserX,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { ErrorStatePanel, LoadingPanel } from "@/components/shared/state-panels";
import {
  detectScheduleConflict,
  filterCalendarSpaces,
  formatTashkentTime,
  todayTashkentIso,
} from "@/lib/admin-utils";
import {
  confirmBooking,
  fetchAdminSpaces,
  fetchStaffBookings,
  fetchVenueSettings,
  rejectBooking,
  staffCompleteBooking,
  staffCreatePhoneBooking,
  staffCreateWalkIn,
  staffMarkNoShow,
  staffRescheduleBooking,
} from "@/lib/api-client";
import { downloadCsvFile } from "@/lib/csv-export";
import { useAuth } from "@/providers/auth-provider";

const HOURS = Array.from({ length: 16 }, (_, idx) => idx + 7); // 07:00 .. 22:00 (up to 23:00)

const STATUS_CELL_CLASSES: Record<string, string> = {
  pending: "border-amber-400 bg-amber-100/90 text-amber-950 dark:bg-amber-900/50 dark:text-amber-100",
  confirmed: "border-emerald-500 bg-emerald-100/90 text-emerald-950 dark:bg-emerald-900/50 dark:text-emerald-100",
  seated: "border-sky-500 bg-sky-100/90 text-sky-950 dark:bg-sky-900/50 dark:text-sky-100",
  completed: "border-slate-300 bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  no_show: "border-rose-400 bg-rose-100/80 text-rose-900 dark:bg-rose-900/40 dark:text-rose-200",
  cancelled: "border-border bg-muted/60 text-muted-foreground line-through",
};

function buildTashkentIso(dateIso: string, hour: number): string {
  const hh = String(hour).padStart(2, "0");
  return `${dateIso}T${hh}:00:00+05:00`;
}

export default function AdminCalendarPage() {
  const t = useTranslations("ops");
  const locale = useLocale();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const { accessToken } = useAuth();

  const [selectedDate, setSelectedDate] = useState(todayTashkentIso);
  const [search, setSearch] = useState("");
  const [dragBooking, setDragBooking] = useState<BookingRead | null>(null);
  const [conflictAlert, setConflictAlert] = useState<string | null>(null);
  const [activeBooking, setActiveBooking] = useState<BookingRead | null>(null);

  // Modals for Phone booking and Walk-in
  const [phoneModalOpen, setPhoneModalOpen] = useState(false);
  const [walkInSpace, setWalkInSpace] = useState<AdminSpace | null>(null);
  const [formSpaceId, setFormSpaceId] = useState<number>(0);
  const [formGuestName, setFormGuestName] = useState("");
  const [formGuestPhone, setFormGuestPhone] = useState("+998");
  const [formStartHour, setFormStartHour] = useState(12);
  const [formGuests, setFormGuests] = useState(4);
  const [submitting, setSubmitting] = useState(false);

  const venueQuery = useQuery({
    queryKey: ["venue-settings"],
    queryFn: fetchVenueSettings,
  });

  const spacesQuery = useQuery({
    queryKey: ["admin-spaces"],
    enabled: Boolean(accessToken),
    queryFn: () => fetchAdminSpaces(accessToken!),
  });

  const bookingsQuery = useQuery({
    queryKey: ["admin-bookings", selectedDate],
    enabled: Boolean(accessToken),
    queryFn: () => fetchStaffBookings({ date: selectedDate }, accessToken!),
  });

  const activeSpaces = useMemo(
    () => filterCalendarSpaces(spacesQuery.data ?? []),
    [spacesQuery.data],
  );

  const filteredBookings = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (bookingsQuery.data ?? []).filter((b) => {
      if (!q) return true;
      return (
        b.guest_name.toLowerCase().includes(q) ||
        b.guest_phone.toLowerCase().includes(q)
      );
    });
  }, [bookingsQuery.data, search]);

  const poolOccupancyFor = (space: AdminSpace, hour: number): number => {
    const slotStart = new Date(buildTashkentIso(selectedDate, hour)).getTime();
    const slotEnd = slotStart + 60 * 60_000;
    return filteredBookings
      .filter((b) => {
        if (b.space_id !== space.id) return false;
        if (!["pending", "confirmed", "seated"].includes(b.status)) return false;
        const bs = new Date(b.start_at).getTime();
        const be = new Date(b.end_at).getTime();
        return bs < slotEnd && be > slotStart;
      })
      .reduce((sum, b) => sum + (b.units_needed ?? 1), 0);
  };

  const handleDropOnCell = async (targetSpace: AdminSpace, targetHour: number) => {
    if (!dragBooking || !accessToken) return;
    setConflictAlert(null);

    const oldDurationMs = Math.max(
      30 * 60_000,
      new Date(dragBooking.end_at).getTime() - new Date(dragBooking.start_at).getTime(),
    );
    const newStartIso = buildTashkentIso(selectedDate, targetHour);
    const newStartMs = new Date(newStartIso).getTime();
    const newEndMs = newStartMs + oldDurationMs;

    const preflight = detectScheduleConflict({
      bookings: bookingsQuery.data ?? [],
      targetSpaceId: targetSpace.id,
      startMs: newStartMs,
      endMs: newEndMs,
      excludeBookingId: dragBooking.id,
      bookingMode: targetSpace.booking_mode,
      poolUnits: targetSpace.pool_units,
      unitsNeeded: dragBooking.units_needed,
      bufferMinutes: venueQuery.data?.buffer_minutes ?? 0,
    });

    if (preflight.conflict) {
      const msg =
        preflight.reason === "event_only"
          ? t("conflictEventOnly")
          : preflight.reason === "pool_full"
            ? t("conflictPoolFull")
            : t("conflictOverlap");
      setConflictAlert(msg);
      pushToast({ title: msg, variant: "error" });
      setDragBooking(null);
      return;
    }

    try {
      await staffRescheduleBooking(
        dragBooking.id,
        {
          space_id: targetSpace.id,
          start_at: newStartIso,
          end_at: new Date(newEndMs).toISOString(),
        },
        accessToken,
      );
      pushToast({ title: t("bookingMovedToast"), variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["admin-bookings"] });
    } catch (err) {
      const msg = err instanceof Error ? err.message : t("conflictOverlap");
      setConflictAlert(msg);
      pushToast({ title: msg, variant: "error" });
    } finally {
      setDragBooking(null);
    }
  };

  const handlePhoneBookingSubmit = async () => {
    if (!accessToken) return;
    const spaceId = formSpaceId || activeSpaces[0]?.id;
    if (!spaceId || !formGuestName.trim()) return;
    setSubmitting(true);
    try {
      await staffCreatePhoneBooking(
        {
          space_id: spaceId,
          guest_name: formGuestName.trim(),
          guest_phone: formGuestPhone.trim(),
          start_at: buildTashkentIso(selectedDate, formStartHour),
          guests_count: formGuests,
          purpose: "regular",
        },
        accessToken,
      );
      pushToast({ title: t("phoneBookingCreated"), variant: "success" });
      setPhoneModalOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["admin-bookings"] });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : t("actionFailed"),
        variant: "error",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleWalkInSubmit = async () => {
    if (!accessToken || !walkInSpace) return;
    setSubmitting(true);
    try {
      await staffCreateWalkIn(
        {
          space_id: walkInSpace.id,
          guests_count: formGuests,
          guest_name: formGuestName.trim() || "Walk-in",
          guest_phone: formGuestPhone.trim() || "-",
        },
        accessToken,
      );
      pushToast({ title: t("walkInCreated"), variant: "success" });
      setWalkInSpace(null);
      await queryClient.invalidateQueries({ queryKey: ["admin-bookings"] });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : t("actionFailed"),
        variant: "error",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleBookingAction = async (
    action: "confirm" | "reject" | "no_show" | "complete" | "extend_60",
  ) => {
    if (!activeBooking || !accessToken) return;
    setSubmitting(true);
    try {
      if (action === "confirm") await confirmBooking(activeBooking.id, accessToken);
      else if (action === "reject") await rejectBooking(activeBooking.id, null, accessToken);
      else if (action === "no_show") await staffMarkNoShow(activeBooking.id, accessToken);
      else if (action === "complete") await staffCompleteBooking(activeBooking.id, accessToken);
      else {
        await staffRescheduleBooking(
          activeBooking.id,
          { extend_minutes: 60 },
          accessToken,
        );
      }
      pushToast({ title: t("savedSuccess"), variant: "success" });
      setActiveBooking(null);
      await queryClient.invalidateQueries({ queryKey: ["admin-bookings"] });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : t("actionFailed"),
        variant: "error",
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (spacesQuery.isLoading || bookingsQuery.isLoading) {
    return <LoadingPanel />;
  }
  if (spacesQuery.isError || bookingsQuery.isError) {
    return <ErrorStatePanel onRetry={() => void bookingsQuery.refetch()} />;
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <Card>
        <CardContent className="flex flex-col gap-3 p-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex flex-wrap items-end gap-3">
            <DatePicker
              value={selectedDate}
              onChange={setSelectedDate}
              label={t("calendarDateLabel")}
            />
            <div className="relative w-56">
              <Search className="pointer-events-none absolute left-2.5 top-3 h-4 w-4 text-muted-foreground" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("searchPlaceholder")}
                className="min-h-[44px] w-full rounded-md border border-border bg-background pl-8 pr-3 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              onClick={() => {
                setFormSpaceId(activeSpaces[0]?.id ?? 0);
                setPhoneModalOpen(true);
              }}
            >
              <Plus className="mr-1 h-4 w-4" />
              {t("addPhoneBookingBtn")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                downloadCsvFile(
                  `shaxmatka-${selectedDate}.csv`,
                  ["ID", "SpaceID", "Guest", "Phone", "Guests", "Units", "Start", "End", "Status"],
                  filteredBookings.map((b) => [
                    b.id,
                    b.space_id,
                    b.guest_name,
                    b.guest_phone,
                    b.guests_count,
                    b.units_needed ?? 1,
                    formatTashkentTime(b.start_at),
                    formatTashkentTime(b.end_at),
                    b.status,
                  ]),
                )
              }
            >
              <Download className="mr-1.5 h-3.5 w-3.5" />
              {t("exportCsv")}
            </Button>
          </div>
        </CardContent>
      </Card>

      {conflictAlert ? (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{conflictAlert}</span>
        </div>
      ) : null}

      {/* Shaxmatka Grid (07:00 - 23:00) */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">{t("shaxmatkaTitle")}</CardTitle>
            <p className="text-xs text-muted-foreground">{t("dragDropHint")}</p>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] border-collapse text-xs">
              <thead>
                <tr className="border-y border-border bg-muted/40">
                  <th className="sticky left-0 z-10 w-44 bg-card px-3 py-2.5 text-left font-semibold">
                    {t("spaceColumn")}
                  </th>
                  {HOURS.map((hour) => (
                    <th key={hour} className="min-w-[68px] border-l border-border px-1.5 py-2 text-center font-medium">
                      {String(hour).padStart(2, "0")}:00
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {activeSpaces.map((sp) => {
                  const spName =
                    pickLocalizedText(locale, {
                      uz: sp.name_uz,
                      ru: sp.name_ru,
                      en: sp.name_en,
                    }) ?? sp.name_uz;

                  return (
                    <tr key={sp.id} className="border-b border-border hover:bg-muted/20">
                      <td className="sticky left-0 z-10 bg-card px-3 py-2 align-top">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-semibold">{spName}</span>
                          {sp.booking_mode !== "event_request" &&
                          sp.booking_mode !== "info_only" ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 px-1.5 text-[11px]"
                              title={t("walkInBtn")}
                              onClick={() => {
                                setFormGuests(sp.capacity_min ?? 4);
                                setWalkInSpace(sp);
                              }}
                            >
                              <Footprints className="h-3.5 w-3.5" />
                            </Button>
                          ) : null}
                        </div>
                        {sp.booking_mode === "pool" && sp.pool_units ? (
                          <p className="text-[11px] text-muted-foreground">
                            {sp.pool_units} {t("tablesUnit")}
                          </p>
                        ) : null}
                      </td>

                      {HOURS.map((hour) => {
                        const cellIso = buildTashkentIso(selectedDate, hour);
                        const cellStartMs = new Date(cellIso).getTime();
                        const cellEndMs = cellStartMs + 60 * 60_000;

                        const cellBookings = filteredBookings.filter((b) => {
                          if (b.space_id !== sp.id) return false;
                          const bs = new Date(b.start_at).getTime();
                          const be = new Date(b.end_at).getTime();
                          return bs < cellEndMs && be > cellStartMs;
                        });
                        const poolUsed =
                          sp.booking_mode === "pool" ? poolOccupancyFor(sp, hour) : 0;

                        return (
                          <td
                            key={hour}
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={() => void handleDropOnCell(sp, hour)}
                            className="border-l border-border p-1 align-top"
                          >
                            {sp.booking_mode === "pool" && sp.pool_units ? (
                              <div className="mb-1 text-center text-[10px] font-medium text-muted-foreground">
                                {poolUsed}/{sp.pool_units}
                              </div>
                            ) : null}
                            <div className="space-y-1">
                              {cellBookings.map((b) => (
                                <button
                                  key={b.id}
                                  type="button"
                                  draggable={b.status !== "cancelled" && b.status !== "completed"}
                                  onDragStart={() => setDragBooking(b)}
                                  onClick={() => setActiveBooking(b)}
                                  className={`block w-full truncate rounded border px-1.5 py-1 text-left text-[11px] font-medium shadow-xs ${
                                    STATUS_CELL_CLASSES[b.status] ?? "border-border bg-muted"
                                  }`}
                                >
                                  #{b.id} {b.guest_name} ({b.guests_count})
                                </button>
                              ))}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Phone booking BottomSheet */}
      <BottomSheet
        open={phoneModalOpen}
        onClose={() => setPhoneModalOpen(false)}
        title={t("addPhoneBookingBtn")}
      >
        <div className="space-y-3">
          <div className="space-y-1">
            <label className="text-xs font-medium">{t("spaceColumn")}</label>
            <select
              value={formSpaceId}
              onChange={(e) => setFormSpaceId(Number(e.target.value))}
              className="min-h-[44px] w-full rounded-md border border-border bg-background px-3 text-sm"
            >
              {activeSpaces
                .filter(
                  (s) =>
                    s.booking_mode !== "event_request" &&
                    s.booking_mode !== "info_only",
                )
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name_uz}
                  </option>
                ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">{t("startHourLabel")}</label>
            <select
              value={formStartHour}
              onChange={(e) => setFormStartHour(Number(e.target.value))}
              className="min-h-[44px] w-full rounded-md border border-border bg-background px-3 text-sm"
            >
              {HOURS.map((h) => (
                <option key={h} value={h}>
                  {String(h).padStart(2, "0")}:00
                </option>
              ))}
            </select>
          </div>
          <GuestCounter
            value={formGuests}
            onChange={setFormGuests}
            min={1}
            max={60}
            label={t("guestsShort")}
          />
          <input
            type="text"
            value={formGuestName}
            onChange={(e) => setFormGuestName(e.target.value)}
            placeholder={t("guestNamePlaceholder")}
            className="min-h-[44px] w-full rounded-md border border-border bg-background px-3 text-sm"
          />
          <input
            type="tel"
            value={formGuestPhone}
            onChange={(e) => setFormGuestPhone(e.target.value)}
            placeholder="+998901234567"
            className="min-h-[44px] w-full rounded-md border border-border bg-background px-3 text-sm"
          />
          <Button
            className="w-full"
            disabled={submitting}
            onClick={() => void handlePhoneBookingSubmit()}
          >
            <PhoneCall className="mr-1.5 h-4 w-4" />
            {t("saveBtn")}
          </Button>
        </div>
      </BottomSheet>

      {/* Walk-in BottomSheet */}
      <BottomSheet
        open={Boolean(walkInSpace)}
        onClose={() => setWalkInSpace(null)}
        title={`${t("walkInBtn")}: ${walkInSpace?.name_uz ?? ""}`}
      >
        <div className="space-y-3">
          <GuestCounter
            value={formGuests}
            onChange={setFormGuests}
            min={1}
            max={40}
            label={t("guestsShort")}
          />
          <input
            type="text"
            value={formGuestName}
            onChange={(e) => setFormGuestName(e.target.value)}
            placeholder="Walk-in"
            className="min-h-[44px] w-full rounded-md border border-border bg-background px-3 text-sm"
          />
          <Button
            className="w-full"
            disabled={submitting}
            onClick={() => void handleWalkInSubmit()}
          >
            <Footprints className="mr-1.5 h-4 w-4" />
            {t("walkInSeatNowBtn")}
          </Button>
        </div>
      </BottomSheet>

      {/* Selected Booking Detail & Actions BottomSheet */}
      <BottomSheet
        open={Boolean(activeBooking)}
        onClose={() => setActiveBooking(null)}
        title={activeBooking ? `#${activeBooking.id} — ${activeBooking.guest_name}` : ""}
      >
        {activeBooking ? (
          <div className="space-y-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={activeBooking.status} />
              <Badge variant="outline">
                {formatTashkentTime(activeBooking.start_at)} –{" "}
                {formatTashkentTime(activeBooking.end_at)}
              </Badge>
              <Badge variant="secondary">
                {activeBooking.guests_count} {t("guestsShort")}
              </Badge>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-2">
              <a
                href={`tel:${activeBooking.guest_phone}`}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-md border border-border px-3 font-medium hover:bg-muted"
              >
                <Phone className="h-4 w-4" />
                {t("callGuestBtn")}
              </a>
              <Button
                variant="outline"
                disabled={submitting}
                onClick={() => void handleBookingAction("extend_60")}
              >
                +60 min
              </Button>
              {activeBooking.status === "pending" ? (
                <>
                  <Button
                    disabled={submitting}
                    onClick={() => void handleBookingAction("confirm")}
                  >
                    {t("confirmBtn")}
                  </Button>
                  <Button
                    variant="outline"
                    disabled={submitting}
                    onClick={() => void handleBookingAction("reject")}
                  >
                    {t("rejectBtn")}
                  </Button>
                </>
              ) : null}
              <Button
                variant="secondary"
                disabled={submitting}
                onClick={() => void handleBookingAction("complete")}
              >
                <CheckCircle2 className="mr-1.5 h-4 w-4" />
                {t("completeBookingBtn")}
              </Button>
              <Button
                variant="outline"
                disabled={submitting}
                onClick={() => void handleBookingAction("no_show")}
              >
                <UserX className="mr-1.5 h-4 w-4" />
                {t("noShowBtn")}
              </Button>
            </div>
          </div>
        ) : null}
      </BottomSheet>
    </div>
  );
}
