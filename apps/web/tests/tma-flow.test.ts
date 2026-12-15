import {
  formatUzsFromTiyin,
  pickLocalizedText,
  type PublicSpace,
  type SpaceAvailability,
} from "@asr/shared";
import { MenuItemCard, PriceTag, SpaceCard } from "@asr/ui";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  authenticateTma,
  createBooking,
  createOrder,
  createQrSessionOrder,
  createQrWaiterCall,
  fetchQrSessionBill,
  fetchSpacesAvailability,
  scanQrToken,
} from "../src/lib/api-client";
import { filterBookableSpaces } from "../src/lib/tma-space-helpers";
import { InfoOnlyHallCard } from "../src/components/shared/info-only-hall-card";
import { computeCartTotalTiyin, makeCartKey } from "../src/providers/cart-provider";

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("TMA filters, null properties, menu cards, fallback, and booking E2E", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("builds space availability filter query and keeps null-property spaces when unfiltered", async () => {
    const spacesFromApi: SpaceAvailability[] = [
      {
        id: 1,
        code: "room_1",
        type: "private_room",
        booking_mode: "exclusive",
        name_uz: "1-xona",
        name_ru: null,
        name_en: null,
        description_uz: null,
        description_ru: null,
        description_en: null,
        capacity_min: 6,
        capacity_max: 10,
        seating: ["xontaxta"],
        tv_inch: null,
        smart_tv: false,
        air_conditioning: null,
        call_button: null,
        alcohol_allowed: false,
        price_tiyin: null,
        pool_units: null,
        unit_seats: null,
        slots: [
          {
            start_at: "2026-12-08T12:00:00+05:00",
            end_at: "2026-12-08T14:00:00+05:00",
            available: true,
          },
        ],
      } as unknown as SpaceAvailability,
    ];

    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(spacesFromApi));
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchSpacesAvailability({
      date: "2026-12-08",
      guests: 6,
      seating: "xontaxta",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const calledUrl = String(fetchMock.mock.calls[0]?.[0] ?? "");
    expect(calledUrl).toContain("/api/v1/spaces/availability?");
    expect(calledUrl).toContain("date=2026-12-08");
    expect(calledUrl).toContain("guests=6");
    expect(calledUrl).toContain("seating=xontaxta");
    expect(calledUrl).not.toContain("tv=true");
    expect(calledUrl).not.toContain("ac=true");
    expect(result).toHaveLength(1);
    expect(result[0]?.tv_inch).toBeNull();
    expect(result[0]?.price_tiyin).toBeNull();
  });

  it("renders price_on_request dish, fixed price dish, requires_preorder badge, and hides null space price", () => {
    const requestPriceHtml = renderToStaticMarkup(
      createElement(PriceTag, {
        tiyin: null,
        priceOnRequest: true,
        onRequestLabel: "Narxi so'rov bo'yicha",
      }),
    );
    expect(requestPriceHtml).toContain("Narxi so&#x27;rov bo&#x27;yicha");

    const dishHtml = renderToStaticMarkup(
      createElement(MenuItemCard, {
        item: {
          name: "Tandir qo'y go'shti",
          priceTiyin: null,
          priceOnRequest: true,
          requiresPreorder: true,
          unit: "kg",
        },
        preorderLabel: "Oldindan buyurtma bilan",
        onRequestLabel: "Narxi so'rov bo'yicha",
      }),
    );
    expect(dishHtml).toContain("Oldindan buyurtma bilan");
    expect(dishHtml).toContain("Narxi so&#x27;rov bo&#x27;yicha");

    const nullSpaceHtml = renderToStaticMarkup(
      createElement(SpaceCard, {
        space: {
          name: "1-xona",
          typeLabel: "Yopiq xona",
          capacityMin: 8,
          capacityMax: 12,
          priceTiyin: null,
        },
        onRequestLabel: "",
      }),
    );
    expect(nullSpaceHtml).not.toContain("kelishiladi");
    expect(nullSpaceHtml).not.toContain("so'm");
    expect(nullSpaceHtml).toContain("8–12 kishi");
  });

  it("computes variant dish & 0.5 kg step cart totals with exact integer tiyin", () => {
    const totalTiyin = computeCartTotalTiyin([
      {
        key: makeCartKey(10, 101), // Osh 0.5 kg variant
        itemId: 10,
        variantId: 101,
        name: "Bayram oshi",
        variantLabel: "0.5 kg",
        unit: "kg",
        unitPriceTiyin: 5_500_000, // 55 000 so'm / kg
        quantity: 0.5,
        requiresPreorder: false,
      },
      {
        key: makeCartKey(12, 202), // Pepsi 1.5 l variant
        itemId: 12,
        variantId: 202,
        name: "Pepsi",
        variantLabel: "1.5 l",
        unit: "piece",
        unitPriceTiyin: 1_800_000, // 18 000 so'm
        quantity: 2,
        requiresPreorder: false,
      },
    ]);

    expect(totalTiyin).toBe(2_750_000 + 3_600_000);
    expect(formatUzsFromTiyin(totalTiyin)).toBe("63 500 so'm");
  });

  it("falls back to Uzbek text when ru or en translation is missing", () => {
    expect(
      pickLocalizedText("ru", {
        uz: "Tandir somsa",
        ru: null,
        en: "Tandoor samsa",
      }),
    ).toBe("Tandir somsa");

    expect(
      pickLocalizedText("en", {
        uz: "Mastava",
        ru: "Мастава",
        en: "",
      }),
    ).toBe("Mastava");

    expect(
      pickLocalizedText("ru", {
        uz: "Mastava",
        ru: "Мастава",
        en: "Mastava soup",
      }),
    ).toBe("Мастава");
  });

  it("runs mocked E2E TMA auth -> booking creation -> pre-order -> QR table flow", async () => {
    const fetchMock = vi
      .fn()
      // 1. authenticateTma
      .mockResolvedValueOnce(
        jsonResponse({
          access_token: "jwt-access-1",
          token_type: "bearer",
          expires_in: 900,
          user: {
            id: 7,
            full_name: "Sardorbek",
            phone: "+998901234567",
            role: "client",
            language: "uz",
            phone_verified: true,
          },
        }),
      )
      // 2. createBooking
      .mockResolvedValueOnce(
        jsonResponse(
          {
            id: 42,
            space_id: 1,
            user_id: 7,
            status: "pending",
            source: "tma",
            purpose: "iftar",
            guests_count: 6,
            start_at: "2026-12-08T18:00:00+05:00",
            end_at: "2026-12-08T20:00:00+05:00",
          },
          201,
        ),
      )
      // 3. createOrder (linked pre-order)
      .mockResolvedValueOnce(
        jsonResponse(
          {
            id: 88,
            booking_id: 42,
            type: "preorder",
            status: "new",
            total_tiyin: 2_750_000,
            items: [],
          },
          201,
        ),
      )
      // 4. scanQrToken
      .mockResolvedValueOnce(
        jsonResponse({
          id: 15,
          space_id: 1,
          space_name_uz: "1-xona" satisfies PublicSpace["name_uz"],
          session_token: "sess-xyz",
          status: "active",
        }),
      )
      // 5. createQrWaiterCall
      .mockResolvedValueOnce(
        jsonResponse({ id: 5, type: "waiter", status: "pending" }, 201),
      )
      // 6. createQrSessionOrder
      .mockResolvedValueOnce(
        jsonResponse({ id: 91, type: "dine_in", status: "new" }, 201),
      )
      // 7. fetchQrSessionBill
      .mockResolvedValueOnce(
        jsonResponse({
          table_session_id: 15,
          space_name_uz: "1-xona",
          total_tiyin: 2_750_000,
          display_only: true,
          orders: [],
        }),
      );

    vi.stubGlobal("fetch", fetchMock);

    const tokenRes = await authenticateTma({ init_data: "mock-init-data" });
    expect(tokenRes.user.phone_verified).toBe(true);

    const booking = await createBooking(
      {
        space_id: 1,
        guests_count: 6,
        start_at: "2026-12-08T18:00:00+05:00",
        purpose: "iftar",
      },
      tokenRes.access_token,
    );
    expect(booking.id).toBe(42);
    expect(booking.status).toBe("pending");

    const preorder = await createOrder(
      {
        type: "preorder",
        booking_id: booking.id,
        items: [{ item_id: 10, variant_id: 101, quantity: 0.5 }],
      },
      tokenRes.access_token,
    );
    expect(preorder.booking_id).toBe(42);
    expect(preorder.type).toBe("preorder");

    const session = await scanQrToken("signed-qr-token");
    expect(session.session_token).toBe("sess-xyz");

    const waiterCall = await createQrWaiterCall(session.id, session.session_token, {
      type: "waiter",
    });
    expect(waiterCall.type).toBe("waiter");

    const dineInOrder = await createQrSessionOrder(
      session.id,
      session.session_token,
      { items: [{ item_id: 10, variant_id: 101, quantity: 0.5 }] },
    );
    expect(dineInOrder.type).toBe("dine_in");

    const bill = await fetchQrSessionBill(session.id, session.session_token);
    expect(bill.display_only).toBe(true);
    expect(bill.total_tiyin).toBe(2_750_000);
  });

  it("renders info_only hall card without booking button/slots and excludes it from booking flow selection", () => {
    const html = renderToStaticMarkup(
      createElement(InfoOnlyHallCard, {
        name: "Umumiy ovqatlanish zali",
        typeLabel: "Umumiy zal",
        noAlcoholLabel: "Spirtli ichimliklar taqiqlangan",
        infoTitle: "Umumiy zal — tez ovqatlanish",
        infoDescription:
          "4, 6 va 8 kishilik stollar, tez ovqatlanish uchun. Oldindan bron qilinmaydi.",
        phone: "+998901234567",
        callLabel: "Telefon orqali aniqlang",
        capacityLabel: "72 kishi",
      }),
    );

    expect(html).toContain("Spirtli ichimliklar taqiqlangan");
    expect(html).toContain("4, 6 va 8 kishilik stollar");
    expect(html).toContain("Telefon orqali aniqlang");
    expect(html).toContain("tel:+998901234567");
    expect(html).not.toContain("Bron qilish");
    expect(html).not.toContain("Shu joyni bron qilish");

    const filtered = filterBookableSpaces([
      { id: 1, booking_mode: "exclusive" as const, bookable: true },
      { id: 2, booking_mode: "info_only" as const, bookable: false },
      { id: 3, booking_mode: "event_request" as const, bookable: false },
      { id: 4, booking_mode: "pool" as const, bookable: true },
    ]);
    expect(filtered.map((s) => s.id)).toEqual([1, 4]);
  });
});
