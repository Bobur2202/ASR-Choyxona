import type { AdminSpace, PublicSpace, SpaceAvailability } from "@asr/shared";

export type MapSpaceStatus = "available" | "occupied" | "ineligible";

export interface SpaceSvgShape {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

export type FloorDecorKind = "entrance" | "courtyard" | "fountain" | "stairs";

export interface FloorDecorElement {
  id: string;
  kind: FloorDecorKind;
  label_uz: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
}

export const DEFAULT_FLOOR_VIEWBOX = "0 0 1200 720";

export interface MapFilterCriteria {
  guests?: number;
  seating?: string;
  vip?: boolean;
  tv?: boolean;
  ac?: boolean;
}

/**
 * Determine which floor (1 or 2) a space belongs to.
 * Uses explicit spaces.floor when set (1 or 2), otherwise falls back to the
 * Choyxona draft layout (1st floor: banquet/main-hall/sori; 2nd floor: rooms 1..25).
 */
export function resolveSpaceFloor(
  space: Pick<PublicSpace | AdminSpace | SpaceAvailability, "code" | "floor">,
): 1 | 2 {
  if (space.floor === 1 || space.floor === 2) {
    return space.floor;
  }
  const code = space.code.toLowerCase();
  if (
    code.includes("banquet") ||
    code.includes("banket") ||
    code.includes("main-hall") ||
    code.includes("main_hall") ||
    code.includes("umumiy") ||
    code.includes("sori")
  ) {
    return 1;
  }
  return 2;
}

function extractRoomNumber(code: string): number | null {
  const match = code.match(/(\d+)/);
  if (!match) return null;
  const parsed = Number(match[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Initial draft coordinates matching the uploaded 1-qavat and 2-qavat floor plans.
 * Admin editor can drag, resize, rotate, and persist exact coordinates to spaces.svg_shape.
 */
export function getDefaultSpaceShape(
  code: string,
  floor: 1 | 2,
  fallbackIndex = 0,
): SpaceSvgShape {
  const lower = code.toLowerCase();
  if (floor === 1) {
    if (lower.includes("banquet") || lower.includes("banket")) {
      return { x: 60, y: 60, width: 420, height: 245, rotation: 0 };
    }
    if (lower.includes("main-hall") || lower.includes("main_hall") || lower.includes("umumiy")) {
      return { x: 60, y: 335, width: 420, height: 245, rotation: 0 };
    }
    if (lower.includes("sori")) {
      return { x: 520, y: 60, width: 220, height: 520, rotation: 0 };
    }
    const col = fallbackIndex % 2;
    const row = Math.floor(fallbackIndex / 2);
    return {
      x: 780 + col * 190,
      y: 70 + row * 120,
      width: 170,
      height: 100,
      rotation: 0,
    };
  }

  // Floor 2: 5x5 draft grid for rooms 1..25 (or additional spaces)
  const roomNum = extractRoomNumber(code);
  const idx = roomNum !== null ? roomNum - 1 : fallbackIndex;
  const col = idx % 5;
  const row = Math.floor(idx / 5);
  return {
    x: 55 + col * 222,
    y: 60 + row * 124,
    width: 198,
    height: 104,
    rotation: 0,
  };
}

export function parseSpaceShape(
  svgShape: Record<string, unknown> | null | undefined,
  code: string,
  floor: 1 | 2,
  fallbackIndex = 0,
): SpaceSvgShape {
  if (svgShape && typeof svgShape === "object") {
    const x = Number(svgShape.x);
    const y = Number(svgShape.y);
    const width = Number(svgShape.width);
    const height = Number(svgShape.height);
    const rotation = Number(svgShape.rotation ?? 0);
    if (
      Number.isFinite(x) &&
      Number.isFinite(y) &&
      Number.isFinite(width) &&
      width > 10 &&
      Number.isFinite(height) &&
      height > 10
    ) {
      return {
        x,
        y,
        width,
        height,
        rotation: Number.isFinite(rotation) ? rotation : 0,
      };
    }
  }
  return getDefaultSpaceShape(code, floor, fallbackIndex);
}

export function getDefaultFloorDecor(floor: 1 | 2): FloorDecorElement[] {
  if (floor === 1) {
    return [
      {
        id: "decor-entrance-1",
        kind: "entrance",
        label_uz: "Kirish",
        x: 540,
        y: 620,
        width: 180,
        height: 58,
        rotation: 0,
      },
      {
        id: "decor-stairs-1",
        kind: "stairs",
        label_uz: "Zina",
        x: 840,
        y: 440,
        width: 220,
        height: 110,
        rotation: 0,
      },
    ];
  }
  return [
    {
      id: "decor-stairs-2",
      kind: "stairs",
      label_uz: "Zina",
      x: 55,
      y: 660,
      width: 160,
      height: 44,
      rotation: 0,
    },
  ];
}

export function loadFloorDecor(floor: 1 | 2): FloorDecorElement[] {
  if (typeof window === "undefined") return getDefaultFloorDecor(floor);
  try {
    const raw = window.localStorage.getItem(`asr-floor-decor-${floor}`);
    if (!raw) return getDefaultFloorDecor(floor);
    const parsed = JSON.parse(raw) as FloorDecorElement[];
    return Array.isArray(parsed) ? parsed : getDefaultFloorDecor(floor);
  } catch {
    return getDefaultFloorDecor(floor);
  }
}

export function saveFloorDecor(floor: 1 | 2, items: FloorDecorElement[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`asr-floor-decor-${floor}`, JSON.stringify(items));
  } catch {
    // Ignore storage quota issues
  }
}

/**
 * Determine whether a space satisfies client filter criteria.
 * If a filter is NOT requested, spaces with null properties remain eligible.
 */
export function isSpaceEligibleForFilters(
  space: Pick<
    SpaceAvailability,
    "capacity_min" | "capacity_max" | "seating" | "type" | "tv_inch" | "air_conditioning"
  >,
  filters: MapFilterCriteria,
): boolean {
  if (
    filters.guests &&
    filters.guests > 0 &&
    space.capacity_max !== null &&
    space.capacity_max !== undefined &&
    filters.guests > space.capacity_max
  ) {
    return false;
  }
  if (filters.seating && filters.seating !== "all") {
    const list = space.seating ?? [];
    if (!list.includes(filters.seating)) return false;
  }
  if (filters.vip && space.type !== "vip") {
    return false;
  }
  if (filters.tv && !(space.tv_inch && space.tv_inch > 0)) {
    return false;
  }
  if (filters.ac && space.air_conditioning !== true) {
    return false;
  }
  return true;
}

/**
 * Compute map visual status for a space:
 * - ineligible (gray): does not match capacity/attribute filters
 * - occupied (red): unavailable for the selected date/time
 * - available (green): free and eligible
 */
export function resolveMapSpaceStatus(
  space: Pick<
    SpaceAvailability,
    | "available"
    | "is_closed"
    | "capacity_min"
    | "capacity_max"
    | "seating"
    | "type"
    | "tv_inch"
    | "air_conditioning"
  >,
  filters: MapFilterCriteria,
): MapSpaceStatus {
  if (!isSpaceEligibleForFilters(space, filters)) {
    return "ineligible";
  }
  if (space.is_closed || !space.available) {
    return "occupied";
  }
  return "available";
}

export const MAP_STATUS_COLORS: Record<
  MapSpaceStatus,
  { fill: string; stroke: string; text: string }
> = {
  available: {
    fill: "rgba(16, 185, 129, 0.22)",
    stroke: "#059669",
    text: "#065f46",
  },
  occupied: {
    fill: "rgba(239, 68, 68, 0.22)",
    stroke: "#dc2626",
    text: "#991b1b",
  },
  ineligible: {
    fill: "rgba(148, 163, 184, 0.22)",
    stroke: "#94a3b8",
    text: "#475569",
  },
};
