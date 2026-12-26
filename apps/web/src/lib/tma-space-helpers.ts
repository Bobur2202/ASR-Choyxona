import type { SpaceAvailability } from "@asr/shared";

/**
 * Determine if a space can be selected in the Mini-App 3-step booking flow.
 * Excludes event_request and info_only halls (plus bookable === false from API).
 */
export function isSpaceBookable(
  space: Pick<SpaceAvailability, "booking_mode" | "bookable">,
): boolean {
  if (space.bookable === false) return false;
  return (
    space.booking_mode !== "event_request" &&
    space.booking_mode !== "info_only"
  );
}

export function filterBookableSpaces<
  T extends Pick<SpaceAvailability, "booking_mode" | "bookable">,
>(spaces: readonly T[]): T[] {
  return spaces.filter(isSpaceBookable);
}

/**
 * Build hourly time filter options from venue operating hours (default 07:00–22:00).
 */
export function buildOperatingTimeOptions(
  workStart?: string | null,
  workEnd?: string | null,
): string[] {
  const startH = Number((workStart || "07:00").split(":")[0]);
  const endH = Number((workEnd || "23:00").split(":")[0]);
  const minH = Number.isFinite(startH) && startH >= 0 && startH < 24 ? startH : 7;
  const maxH = Number.isFinite(endH) && endH > minH && endH <= 24 ? endH : 23;
  const list: string[] = [""];
  for (let h = minH; h < maxH; h += 1) {
    list.push(`${String(h).padStart(2, "0")}:00`);
  }
  return list;
}
