"use client";

import {
  formatUzsFromTiyin,
  TIYIN_PER_UZS,
  type BookingConfirmationMode,
  type UserRole,
} from "@asr/shared";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  useToast,
} from "@asr/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Plus, Save, Search, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { ErrorStatePanel, LoadingPanel } from "@/components/shared/state-panels";
import { todayTashkentIso } from "@/lib/admin-utils";
import {
  createWorkingHoursException,
  deleteWorkingHoursException,
  fetchAdminUsers,
  fetchParkingAreas,
  fetchVenueSettings,
  fetchWorkingHoursExceptions,
  updateAdminParkingArea,
  updateAdminUserRole,
  updateAdminVenueSettings,
} from "@/lib/api-client";
import { downloadCsvFile } from "@/lib/csv-export";
import { useAuth } from "@/providers/auth-provider";

const ROLES: readonly UserRole[] = ["client", "waiter", "kitchen", "manager", "owner"];

export default function AdminSettingsPage() {
  const t = useTranslations("ops");
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
  const { accessToken, user } = useAuth();

  const venueQuery = useQuery({ queryKey: ["venue-settings"], queryFn: fetchVenueSettings });
  const parkingQuery = useQuery({ queryKey: ["parking-areas"], queryFn: fetchParkingAreas });
  const exceptionsQuery = useQuery({
    queryKey: ["admin-exceptions"],
    enabled: Boolean(accessToken),
    queryFn: () => fetchWorkingHoursExceptions(accessToken!),
  });
  const usersQuery = useQuery({
    queryKey: ["admin-users"],
    enabled: Boolean(accessToken),
    queryFn: () => fetchAdminUsers(accessToken!),
  });

  // Venue fields
  const [workStart, setWorkStart] = useState("07:00");
  const [workEnd, setWorkEnd] = useState("23:00");
  const [bufferMinutes, setBufferMinutes] = useState("0");
  const [defaultDuration, setDefaultDuration] = useState("120");
  const [pendingReminder, setPendingReminder] = useState("10");
  const [preorderLead, setPreorderLead] = useState("");
  const [confirmMode, setConfirmMode] = useState<BookingConfirmationMode>("manual");
  const [cancellationPolicy, setCancellationPolicy] = useState("");
  const [ramadanMode, setRamadanMode] = useState(false);
  const [ramadanStart, setRamadanStart] = useState("");
  const [ramadanEnd, setRamadanEnd] = useState("");

  // Working hours exception form
  const [exDate, setExDate] = useState(todayTashkentIso);
  const [exClosed, setExClosed] = useState(true);
  const [exReason, setExReason] = useState("");

  // Users search/filter
  const [userSearch, setUserSearch] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const v = venueQuery.data;
    if (!v) return;
    setWorkStart(v.work_start);
    setWorkEnd(v.work_end);
    setBufferMinutes(v.buffer_minutes !== null ? String(v.buffer_minutes) : "");
    setDefaultDuration(String(v.default_booking_duration_minutes));
    setPendingReminder(String(v.pending_reminder_minutes));
    setPreorderLead(
      v.preorder_lead_minutes !== null ? String(v.preorder_lead_minutes) : "",
    );
    setConfirmMode(v.booking_confirmation_mode);
    setCancellationPolicy(v.cancellation_policy ?? "");
    setRamadanMode(v.ramadan_mode);
    setRamadanStart(v.ramadan_start ?? "");
    setRamadanEnd(v.ramadan_end ?? "");
  }, [venueQuery.data]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return (usersQuery.data ?? []).filter((u) => {
      if (!q) return true;
      return (
        u.full_name.toLowerCase().includes(q) ||
        (u.phone ?? "").toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
      );
    });
  }, [userSearch, usersQuery.data]);

  const handleSaveSettings = async () => {
    if (!accessToken) return;
    setSaving(true);
    try {
      await updateAdminVenueSettings(
        {
          work_start: workStart,
          work_end: workEnd,
          buffer_minutes: bufferMinutes ? Number(bufferMinutes) : null,
          default_booking_duration_minutes: Number(defaultDuration) || 120,
          pending_reminder_minutes: Number(pendingReminder) || 10,
          preorder_lead_minutes: preorderLead ? Number(preorderLead) : null,
          booking_confirmation_mode: confirmMode,
          cancellation_policy: cancellationPolicy.trim() || null,
          ramadan_mode: ramadanMode,
          ramadan_start: ramadanStart || null,
          ramadan_end: ramadanEnd || null,
        },
        accessToken,
      );
      pushToast({ title: t("savedSuccess"), variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["venue-settings"] });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : t("actionFailed"),
        variant: "error",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleAddException = async () => {
    if (!accessToken || !exDate) return;
    try {
      await createWorkingHoursException(
        { date: exDate, is_closed: exClosed, reason_uz: exReason.trim() || null },
        accessToken,
      );
      setExReason("");
      pushToast({ title: t("savedSuccess"), variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["admin-exceptions"] });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : t("actionFailed"),
        variant: "error",
      });
    }
  };

  const handleUpdateParking = async (areaId: number, priceSumStr: string) => {
    if (!accessToken) return;
    const sum = Number(priceSumStr);
    if (!Number.isFinite(sum) || sum < 0) return;
    try {
      await updateAdminParkingArea(
        areaId,
        { price_per_hour_tiyin: Math.round(sum * TIYIN_PER_UZS) },
        accessToken,
      );
      pushToast({ title: t("savedSuccess"), variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["parking-areas"] });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : t("actionFailed"),
        variant: "error",
      });
    }
  };

  const handleRoleChange = async (userId: number, role: UserRole) => {
    if (!accessToken) return;
    try {
      await updateAdminUserRole(userId, role, accessToken);
      pushToast({ title: t("savedSuccess"), variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["admin-users"] });
    } catch (err) {
      pushToast({
        title: err instanceof Error ? err.message : t("actionFailed"),
        variant: "error",
      });
    }
  };

  if (venueQuery.isLoading || usersQuery.isLoading) return <LoadingPanel />;
  if (venueQuery.isError) {
    return <ErrorStatePanel onRetry={() => void venueQuery.refetch()} />;
  }

  const isOwner = user?.role === "owner";

  return (
    <div className="space-y-6">
      {/* Venue Core Settings */}
      <Card>
        <CardHeader>
          <CardTitle>{t("venueSettingsTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="space-y-1">
              <span className="text-xs font-medium">{t("workStartLabel")}</span>
              <input
                type="time"
                value={workStart}
                onChange={(e) => setWorkStart(e.target.value)}
                className="min-h-[44px] w-full rounded-md border border-border bg-background px-3"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium">{t("workEndLabel")}</span>
              <input
                type="time"
                value={workEnd}
                onChange={(e) => setWorkEnd(e.target.value)}
                className="min-h-[44px] w-full rounded-md border border-border bg-background px-3"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium">buffer_minutes</span>
              <input
                type="number"
                value={bufferMinutes}
                onChange={(e) => setBufferMinutes(e.target.value)}
                className="min-h-[44px] w-full rounded-md border border-border bg-background px-3"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium">default_booking_duration_minutes</span>
              <input
                type="number"
                value={defaultDuration}
                onChange={(e) => setDefaultDuration(e.target.value)}
                className="min-h-[44px] w-full rounded-md border border-border bg-background px-3"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium">preorder_lead_minutes</span>
              <input
                type="number"
                value={preorderLead}
                onChange={(e) => setPreorderLead(e.target.value)}
                placeholder="null"
                className="min-h-[44px] w-full rounded-md border border-border bg-background px-3"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-medium">{t("confirmModeLabel")}</span>
              <select
                value={confirmMode}
                onChange={(e) => setConfirmMode(e.target.value as BookingConfirmationMode)}
                className="min-h-[44px] w-full rounded-md border border-border bg-background px-3"
              >
                <option value="manual">manual</option>
                <option value="auto">auto</option>
              </select>
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="flex items-center gap-2 pt-2 text-xs font-semibold">
              <input
                type="checkbox"
                checked={ramadanMode}
                onChange={(e) => setRamadanMode(e.target.checked)}
              />
              ramadan_mode
            </label>
            <input
              type="date"
              value={ramadanStart}
              onChange={(e) => setRamadanStart(e.target.value)}
              className="min-h-[44px] w-full rounded-md border border-border bg-background px-3"
            />
            <input
              type="date"
              value={ramadanEnd}
              onChange={(e) => setRamadanEnd(e.target.value)}
              className="min-h-[44px] w-full rounded-md border border-border bg-background px-3"
            />
          </div>

          <textarea
            value={cancellationPolicy}
            onChange={(e) => setCancellationPolicy(e.target.value)}
            rows={2}
            placeholder="cancellation_policy (null bo'lsa cheklov yo'q)"
            className="w-full rounded-md border border-border bg-background p-2.5 text-sm"
          />

          <Button disabled={saving} onClick={() => void handleSaveSettings()}>
            <Save className="mr-1.5 h-4 w-4" />
            {t("saveBtn")}
          </Button>
        </CardContent>
      </Card>

      {/* Holidays & Working Hours Exceptions */}
      <Card>
        <CardHeader>
          <CardTitle>{t("holidaysTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={exDate}
              onChange={(e) => setExDate(e.target.value)}
              className="min-h-[44px] rounded-md border border-border bg-background px-3"
            />
            <label className="inline-flex items-center gap-1.5 text-xs">
              <input
                type="checkbox"
                checked={exClosed}
                onChange={(e) => setExClosed(e.target.checked)}
              />
              {t("closedDayLabel")}
            </label>
            <input
              type="text"
              value={exReason}
              onChange={(e) => setExReason(e.target.value)}
              placeholder={t("reasonPlaceholder")}
              className="min-h-[44px] flex-1 rounded-md border border-border bg-background px-3"
            />
            <Button size="sm" onClick={() => void handleAddException()}>
              <Plus className="mr-1 h-4 w-4" />
              {t("addBtn")}
            </Button>
          </div>
          <div className="space-y-2">
            {(exceptionsQuery.data ?? []).map((ex) => (
              <div
                key={ex.id}
                className="flex items-center justify-between rounded-md border border-border px-3 py-2"
              >
                <div>
                  <span className="font-semibold">{ex.date}</span>{" "}
                  <Badge variant={ex.is_closed ? "outline" : "secondary"}>
                    {ex.is_closed ? t("closedDayLabel") : `${ex.work_start}-${ex.work_end}`}
                  </Badge>{" "}
                  <span className="text-xs text-muted-foreground">{ex.reason_uz}</span>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    accessToken &&
                    void deleteWorkingHoursException(ex.id, accessToken).then(() =>
                      queryClient.invalidateQueries({ queryKey: ["admin-exceptions"] }),
                    )
                  }
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Parking Pricing */}
      <Card>
        <CardHeader>
          <CardTitle>{t("parkingSettingsTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {(parkingQuery.data ?? []).map((p) => (
            <div
              key={p.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2.5"
            >
              <div>
                <span className="font-medium">{p.location_uz}</span>
                <p className="text-xs text-muted-foreground">
                  {p.capacity} {t("spotsUnit")} ·{" "}
                  {formatUzsFromTiyin(p.price_per_hour_tiyin) ?? "0 so'm"}
                </p>
              </div>
              {p.type === "paid" ? (
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    defaultValue={Math.trunc(p.price_per_hour_tiyin / TIYIN_PER_UZS)}
                    onBlur={(e) => void handleUpdateParking(p.id, e.target.value)}
                    className="min-h-[40px] w-32 rounded border border-border bg-background px-2 text-right"
                  />
                  <span className="text-xs text-muted-foreground">so&apos;m/soat</span>
                </div>
              ) : (
                <Badge variant="secondary">Bepul</Badge>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Users & Roles (owner edits roles) */}
      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>{t("usersAndRolesTitle")}</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-52">
              <Search className="pointer-events-none absolute left-2.5 top-3 h-4 w-4 text-muted-foreground" />
              <input
                type="search"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder={t("searchPlaceholder")}
                className="min-h-[40px] w-full rounded-md border border-border bg-background pl-8 pr-3 text-sm"
              />
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                downloadCsvFile(
                  `users-${todayTashkentIso()}.csv`,
                  ["ID", "Name", "Phone", "Role", "Verified"],
                  filteredUsers.map((u) => [
                    u.id,
                    u.full_name,
                    u.phone ?? "",
                    u.role,
                    u.phone_verified ? "yes" : "no",
                  ]),
                )
              }
            >
              <Download className="mr-1.5 h-3.5 w-3.5" />
              {t("exportCsv")}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {filteredUsers.map((u) => (
            <div
              key={u.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2.5"
            >
              <div>
                <p className="font-medium">{u.full_name}</p>
                <p className="text-xs text-muted-foreground">{u.phone ?? `#${u.id}`}</p>
              </div>
              {isOwner ? (
                <select
                  aria-label={`Role for ${u.full_name}`}
                  value={u.role}
                  onChange={(e) => void handleRoleChange(u.id, e.target.value as UserRole)}
                  className="min-h-[40px] rounded border border-border bg-background px-2.5 text-xs font-medium"
                >
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              ) : (
                <Badge variant="outline">{u.role}</Badge>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
