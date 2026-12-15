import type { BookingRead, KitchenPreorder } from "@asr/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ADMIN_ALLOWED_ROLES,
  detectScheduleConflict,
  filterCalendarSpaces,
  hasRequiredRole,
  sortKitchenPreorders,
  STAFF_ALLOWED_ROLES,
} from "../src/lib/admin-utils";
import { toggleMenuItemStock, updateAdminSpace, updateSpaceUnit } from "../src/lib/api-client";
import { buildCsvContent } from "../src/lib/csv-export";
import { subscribeProtectedSse } from "../src/lib/sse-client";

describe("Admin & Staff RBAC, Shaxmatka conflicts, live stop-list, details_pending, CSV", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("enforces panel role restrictions cleanly", () => {
    expect(hasRequiredRole("client", STAFF_ALLOWED_ROLES)).toBe(false);
    expect(hasRequiredRole("client", ADMIN_ALLOWED_ROLES)).toBe(false);
    expect(hasRequiredRole("waiter", STAFF_ALLOWED_ROLES)).toBe(true);
    expect(hasRequiredRole("waiter", ADMIN_ALLOWED_ROLES)).toBe(false);
    expect(hasRequiredRole("kitchen", STAFF_ALLOWED_ROLES)).toBe(true);
    expect(hasRequiredRole("kitchen", ADMIN_ALLOWED_ROLES)).toBe(false);
    expect(hasRequiredRole("manager", ADMIN_ALLOWED_ROLES)).toBe(true);
    expect(hasRequiredRole("owner", ADMIN_ALLOWED_ROLES)).toBe(true);
  });

  it("detects drag-and-drop schedule conflicts (exclusive overlap + buffer & pool table limits)", () => {
    const existing: BookingRead[] = [
      {
        id: 10,
        space_id: 2,
        user_id: 1,
        guest_name: "Ali",
        guest_phone: "+998901234567",
        start_at: "2026-12-08T13:00:00Z", // 18:00 Tashkent
        end_at: "2026-12-08T15:00:00Z",
        guests_count: 8,
        units_needed: 1,
        status: "confirmed",
        source: "phone",
        purpose: "regular",
        is_exclusive: true,
        comment: null,
        created_by_staff_id: 1,
        created_at: "2026-12-07T10:00:00Z",
      },
      {
        id: 11,
        space_id: 9,
        user_id: 2,
        guest_name: "Pool Group",
        guest_phone: "+998901234568",
        start_at: "2026-12-08T13:00:00Z",
        end_at: "2026-12-08T15:00:00Z",
        guests_count: 40,
        units_needed: 16,
        status: "seated",
        source: "walk_in",
        purpose: "regular",
        is_exclusive: false,
        comment: null,
        created_by_staff_id: 1,
        created_at: "2026-12-07T10:00:00Z",
      },
    ];

    // Exclusive buffer overlap
    const overlap = detectScheduleConflict({
      bookings: existing,
      targetSpaceId: 2,
      startMs: new Date("2026-12-08T15:10:00Z").getTime(),
      endMs: new Date("2026-12-08T17:10:00Z").getTime(),
      excludeBookingId: 99,
      bookingMode: "exclusive",
      bufferMinutes: 15,
    });
    expect(overlap).toEqual({ conflict: true, reason: "overlap" });

    // Banquet cannot be dropped onto regular Shaxmatka
    const banquet = detectScheduleConflict({
      bookings: existing,
      targetSpaceId: 12,
      startMs: new Date("2026-12-08T15:00:00Z").getTime(),
      endMs: new Date("2026-12-08T17:00:00Z").getTime(),
      bookingMode: "event_request",
    });
    expect(banquet).toEqual({ conflict: true, reason: "event_only" });

    // Pool capacity overflow (16 + 3 > 18) vs fit (16 + 2 <= 18)
    expect(
      detectScheduleConflict({
        bookings: existing,
        targetSpaceId: 9,
        startMs: new Date("2026-12-08T13:30:00Z").getTime(),
        endMs: new Date("2026-12-08T14:30:00Z").getTime(),
        bookingMode: "pool",
        poolUnits: 18,
        unitsNeeded: 3,
      }),
    ).toEqual({ conflict: true, reason: "pool_full" });

    expect(
      detectScheduleConflict({
        bookings: existing,
        targetSpaceId: 9,
        startMs: new Date("2026-12-08T13:30:00Z").getTime(),
        endMs: new Date("2026-12-08T14:30:00Z").getTime(),
        bookingMode: "pool",
        poolUnits: 18,
        unitsNeeded: 2,
      }),
    ).toEqual({ conflict: false, reason: null });
  });

  it("receives live stop-list SSE events and toggles stock & details_pending activation", async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'event: menu.stock_updated\ndata: {"item_id":5,"in_stock":false}\n\n',
          ),
        );
        controller.close();
      },
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ id: 5, in_stock: false, name_uz: "Mastava" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 6,
            code: "room_6",
            is_active: true,
            details_pending: false,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(stream, {
          status: 200,
          headers: { "Content-Type": "text/event-stream" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const toggled = await toggleMenuItemStock(5, false, "staff-jwt");
    expect(toggled.in_stock).toBe(false);

    const activated = await updateAdminSpace(
      6,
      { capacity_min: 8, capacity_max: 12, details_pending: false, is_active: true },
      "mgr-jwt",
    );
    expect(activated.details_pending).toBe(false);
    expect(activated.is_active).toBe(true);

    const received: { event: string; data: Record<string, unknown> }[] = [];
    const unsubscribe = subscribeProtectedSse({
      url: "http://localhost:8000/api/v1/stream/admin",
      token: "mgr-jwt",
      onEvent: (msg) => {
        received.push(msg);
        unsubscribe();
      },
    });

    await new Promise((r) => setTimeout(r, 30));
    expect(received[0]).toEqual({
      event: "menu.stock_updated",
      data: { item_id: 5, in_stock: false },
    });
  });

  it("sorts KDS preorders chronologically and escapes CSV with UTF-8 BOM", () => {
    const sorted = sortKitchenPreorders([
      { order_id: 2, arrival_at_utc: "2026-12-08T14:00:00Z" } as KitchenPreorder,
      { order_id: 1, arrival_at_utc: "2026-12-08T12:00:00Z" } as KitchenPreorder,
    ]);
    expect(sorted.map((p) => p.order_id)).toEqual([1, 2]);

    const csv = buildCsvContent(
      ["Name", "Note"],
      [['VIP "1-xona"', "Osh, 0.5 kg"]],
    );
    expect(csv.startsWith("\uFEFFName,Note")).toBe(true);
    expect(csv).toContain('"VIP ""1-xona""","Osh, 0.5 kg"');
  });

  it("saves floor and space_unit active toggle, and excludes info_only from Shaxmatka calendar", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 6,
            code: "room_6",
            floor: 2,
            booking_mode: "pool",
            is_active: true,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 11,
            space_id: 6,
            label: "Stol 1",
            seats: 6,
            is_active: true,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const updatedSpace = await updateAdminSpace(
      6,
      { floor: 2, booking_mode: "pool" },
      "mgr-jwt",
    );
    expect(updatedSpace.floor).toBe(2);
    expect(updatedSpace.booking_mode).toBe("pool");

    const updatedUnit = await updateSpaceUnit(6, 11, { is_active: true }, "mgr-jwt");
    expect(updatedUnit.is_active).toBe(true);

    const visibleInCalendar = filterCalendarSpaces([
      { id: 1, code: "room-1", is_active: true, booking_mode: "exclusive" as const },
      { id: 2, code: "main-hall", is_active: true, booking_mode: "info_only" as const },
      { id: 3, code: "room-5", is_active: false, booking_mode: "exclusive" as const },
    ]);
    expect(visibleInCalendar.map((s) => s.code)).toEqual(["room-1"]);
  });
});
