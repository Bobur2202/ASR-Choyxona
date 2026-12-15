import type { AdminSpace, BookingRead, KitchenPreorder, UserRole } from "@asr/shared";

export const ADMIN_ALLOWED_ROLES: readonly UserRole[] = ["manager", "owner"];
export const STAFF_ALLOWED_ROLES: readonly UserRole[] = [
  "waiter",
  "kitchen",
  "manager",
  "owner",
];

export function hasRequiredRole(
  role: UserRole | null | undefined,
  allowedRoles: readonly UserRole[],
): boolean {
  if (!role) return false;
  return allowedRoles.includes(role);
}

/**
 * Filter active spaces for the admin Shaxmatka calendar grid.
 * info_only halls (e.g. main-hall) are walk-in/info-only and must not appear in Shaxmatka.
 */
export function filterCalendarSpaces<
  T extends Pick<AdminSpace, "is_active" | "booking_mode">,
>(spaces: readonly T[]): T[] {
  return spaces.filter((s) => s.is_active && s.booking_mode !== "info_only");
}

const ACTIVE_BOOKING_STATUSES = new Set(["pending", "confirmed", "seated"]);

/**
 * Client-side preflight conflict detection for drag-and-drop scheduling on the Shaxmatka grid.
 * Server remains the authoritative guard (PostgreSQL GIST exclusion & advisory locks).
 */
export function detectScheduleConflict(params: {
  bookings: readonly BookingRead[];
  targetSpaceId: number;
  startMs: number;
  endMs: number;
  excludeBookingId?: number;
  bookingMode: "exclusive" | "pool" | "event_request" | "info_only";
  poolUnits?: number | null;
  unitsNeeded?: number | null;
  bufferMinutes?: number | null;
}): { conflict: boolean; reason: "overlap" | "pool_full" | "event_only" | null } {
  if (params.bookingMode === "event_request" || params.bookingMode === "info_only") {
    return { conflict: true, reason: "event_only" };
  }
  const bufferMs = (params.bufferMinutes ?? 0) * 60_000;
  const overlapping = params.bookings.filter((b) => {
    if (b.id === params.excludeBookingId) return false;
    if (b.space_id !== params.targetSpaceId) return false;
    if (!ACTIVE_BOOKING_STATUSES.has(b.status)) return false;
    const bStart = new Date(b.start_at).getTime() - bufferMs;
    const bEnd = new Date(b.end_at).getTime() + bufferMs;
    return params.startMs < bEnd && params.endMs > bStart;
  });

  if (params.bookingMode === "exclusive") {
    return overlapping.length > 0
      ? { conflict: true, reason: "overlap" }
      : { conflict: false, reason: null };
  }

  // Pool hall (Umumiy zal): check table units capacity
  const usedUnits = overlapping.reduce((acc, b) => acc + (b.units_needed ?? 1), 0);
  const maxUnits = params.poolUnits ?? 18;
  const needed = params.unitsNeeded ?? 1;
  return usedUnits + needed > maxUnits
    ? { conflict: true, reason: "pool_full" }
    : { conflict: false, reason: null };
}

export function sortKitchenPreorders(
  preorders: readonly KitchenPreorder[],
): KitchenPreorder[] {
  return [...preorders].sort(
    (a, b) =>
      new Date(a.arrival_at_utc).getTime() - new Date(b.arrival_at_utc).getTime(),
  );
}

export function formatTashkentTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", {
    timeZone: "Asia/Tashkent",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatTashkentDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", {
    timeZone: "Asia/Tashkent",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function todayTashkentIso(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tashkent",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/**
 * Play a two-tone Web Audio chime for new KDS orders / waiter calls.
 */
export function playAlertChime(): void {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const tones = [660, 880];
    tones.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.24);
    });
  } catch {
    // Ignore autoplay errors if browser audio is blocked before interaction
  }
}
