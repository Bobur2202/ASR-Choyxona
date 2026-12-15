import type { SpaceAvailability } from "@asr/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { updateAdminSpace } from "../src/lib/api-client";
import {
  DEFAULT_FLOOR_VIEWBOX,
  getDefaultFloorDecor,
  getDefaultSpaceShape,
  parseSpaceShape,
  resolveMapSpaceStatus,
  resolveSpaceFloor,
} from "../src/lib/floor-map";

function makeSpace(overrides: Partial<SpaceAvailability> = {}): SpaceAvailability {
  return {
    id: 1,
    code: "room-1",
    type: "private_room",
    name_uz: "1-xona",
    name_ru: null,
    name_en: null,
    capacity_min: 8,
    capacity_max: 12,
    seating: ["xontaxta"],
    tv_inch: 43,
    smart_tv: true,
    air_conditioning: true,
    call_button: true,
    price_tiyin: 20000000,
    min_order_tiyin: null,
    booking_mode: "exclusive",
    pool_units: null,
    unit_seats: null,
    alcohol_allowed: true,
    floor: 2,
    available: true,
    bookable: true,
    requires_event_request: false,
    is_closed: false,
    slots: [],
    ...overrides,
  };
}

describe("Interactive SVG floor map geometry, status, performance & responsive viewBox", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("maps 1-qavat and 2-qavat draft coordinates within responsive viewBox bounds", () => {
    expect(DEFAULT_FLOOR_VIEWBOX).toBe("0 0 1200 720");

    const floor1Codes = ["banquet-hall", "main-hall", "sori-hall"];
    for (const [idx, code] of floor1Codes.entries()) {
      expect(resolveSpaceFloor({ code, floor: null })).toBe(1);
      const shape = getDefaultSpaceShape(code, 1, idx);
      expect(shape.x).toBeGreaterThanOrEqual(0);
      expect(shape.y).toBeGreaterThanOrEqual(0);
      expect(shape.x + shape.width).toBeLessThanOrEqual(1200);
      expect(shape.y + shape.height).toBeLessThanOrEqual(720);
    }

    for (let i = 1; i <= 25; i++) {
      const code = `room-${i}`;
      expect(resolveSpaceFloor({ code, floor: null })).toBe(2);
      const shape = getDefaultSpaceShape(code, 2, i - 1);
      expect(shape.x + shape.width).toBeLessThanOrEqual(1200);
      expect(shape.y + shape.height).toBeLessThanOrEqual(720);
    }

    expect(getDefaultFloorDecor(1).some((d) => d.kind === "entrance")).toBe(true);
    expect(getDefaultFloorDecor(2).some((d) => d.kind === "stairs")).toBe(true);
  });

  it("computes available (green), occupied (red), and ineligible (gray) statuses accurately", () => {
    const freeVip = makeSpace({
      code: "room-9",
      type: "vip",
      capacity_min: 8,
      capacity_max: 10,
      available: true,
    });
    expect(resolveMapSpaceStatus(freeVip, { guests: 8, vip: true })).toBe("available");

    const bookedRoom = makeSpace({ available: false });
    expect(resolveMapSpaceStatus(bookedRoom, { guests: 6 })).toBe("occupied");

    const closedRoom = makeSpace({ available: true, is_closed: true });
    expect(resolveMapSpaceStatus(closedRoom, { guests: 6 })).toBe("occupied");

    const tooSmall = makeSpace({ capacity_max: 10, available: true });
    expect(resolveMapSpaceStatus(tooSmall, { guests: 14 })).toBe("ineligible");

    const noTvWhenFiltered = makeSpace({ tv_inch: null, available: true });
    expect(resolveMapSpaceStatus(noTvWhenFiltered, { tv: true })).toBe("ineligible");
    // Null attribute remains eligible when filter does not require it
    expect(resolveMapSpaceStatus(noTvWhenFiltered, { guests: 4 })).toBe("available");
  });

  it("renders and resolves status for 35+ spaces in under 50ms", () => {
    const manySpaces: SpaceAvailability[] = Array.from({ length: 36 }, (_, idx) =>
      makeSpace({
        id: idx + 1,
        code: idx < 4 ? `hall-${idx + 1}` : `room-${idx - 3}`,
        floor: idx < 4 ? 1 : 2,
        available: idx % 3 !== 0,
        capacity_max: 12,
      }),
    );

    const start = performance.now();
    const resolved = manySpaces.map((sp, idx) => {
      const floor = resolveSpaceFloor(sp);
      const shape = parseSpaceShape(
        { x: 40 + (idx % 5) * 200, y: 40 + Math.floor(idx / 5) * 100, width: 180, height: 90, rotation: 15 },
        sp.code,
        floor,
        idx,
      );
      const status = resolveMapSpaceStatus(sp, { guests: 6 });
      return { id: sp.id, floor, shape, status };
    });
    const elapsedMs = performance.now() - start;

    expect(resolved).toHaveLength(36);
    expect(elapsedMs).toBeLessThan(50);
  });

  it("persists updated svg_shape coordinates via updateAdminSpace", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 5,
          code: "room-5",
          floor: 2,
          svg_shape: { x: 120, y: 80, width: 200, height: 110, rotation: 15 },
          is_active: true,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const saved = await updateAdminSpace(
      5,
      { svg_shape: { x: 120, y: 80, width: 200, height: 110, rotation: 15 } },
      "admin-jwt",
    );
    expect(saved.svg_shape).toEqual({
      x: 120,
      y: 80,
      width: 200,
      height: 110,
      rotation: 15,
    });
  });
});
