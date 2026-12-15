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
