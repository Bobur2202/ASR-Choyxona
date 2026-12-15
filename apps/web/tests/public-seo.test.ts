import type { PublicCategory, VenueSettings } from "@asr/shared";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { InfoOnlyHallCard } from "../src/components/shared/info-only-hall-card";
import { filterBookableSpaces } from "../src/lib/tma-space-helpers";
import {
  buildBreadcrumbJsonLd,
  buildMenuJsonLd,
  buildPageMetadata,
  buildRestaurantJsonLd,
} from "../src/lib/seo";

describe("Public web SEO metadata, JSON-LD schemas, and null/fallback behavior", () => {
  it("generates valid Restaurant JSON-LD omitting null geo/logo safely", () => {
    const venue = {
      name: "ASR Choyxonasi",
      timezone: "Asia/Tashkent",
      work_start: "07:00",
      work_end: "23:00",
      phones: ["+998901234567"],
      payment_methods: ["cash", "card_terminal", "click_pass"],
      lat: "41.311081",
      lng: "69.240562",
      address_uz: "Toshkent, Chilonzor",
      address_ru: null,
      logo_url: null,
    } as unknown as VenueSettings;

    const ruJsonLd = buildRestaurantJsonLd(venue, "ru");
    expect(ruJsonLd["@context"]).toBe("https://schema.org");
    expect(ruJsonLd["@type"]).toBe("Restaurant");
    expect(ruJsonLd.openingHours).toEqual(["Mo-Su 07:00-23:00"]);
    expect(ruJsonLd.acceptsReservations).toBe(true);
    // address_ru is null -> falls back to address_uz
    expect((ruJsonLd.address as { streetAddress: string }).streetAddress).toBe(
      "Toshkent, Chilonzor",
    );
    expect(ruJsonLd.geo).toEqual({
      "@type": "GeoCoordinates",
      latitude: 41.311081,
      longitude: 69.240562,
    });
    expect("image" in ruJsonLd).toBe(false);
  });

  it("generates valid Menu/MenuItem JSON-LD hiding out-of-stock items and omitting null offers", () => {
    const categories: PublicCategory[] = [
      {
        id: 1,
        code: "soups",
        name_uz: "Sho'rvalar",
        name_ru: null,
        name_en: null,
        items: [
          {
            id: 10,
            code: "mastava",
            name_uz: "Mastava",
            name_ru: null,
            name_en: null,
            unit: "portion",
            unit_label: null,
            price_tiyin: 2_800_000,
            price_on_request: false,
            price_display_label: null,
            requires_preorder: false,
            in_stock: true,
            is_popular: true,
            variants: [],
          },
          {
            id: 11,
            code: "stopped_dish",
            name_uz: "Stop taom",
            name_ru: null,
            name_en: null,
            unit: "portion",
            unit_label: null,
            price_tiyin: 1_000_000,
            price_on_request: false,
            price_display_label: null,
            requires_preorder: false,
            in_stock: false,
            is_popular: false,
            variants: [],
          },
          {
            id: 12,
            code: "assorti",
            name_uz: "Zakaz assorti",
            name_ru: null,
            name_en: null,
            unit: "portion",
            unit_label: null,
            price_tiyin: null,
            price_on_request: true,
            price_display_label: "Narxi so'rov bo'yicha",
            requires_preorder: true,
            in_stock: true,
            is_popular: false,
            variants: [],
          },
        ],
      },
    ];

    const menuLd = buildMenuJsonLd(categories, "en");
    expect(menuLd["@type"]).toBe("Menu");
    const sections = menuLd.hasMenuSection as {
      name: string;
      hasMenuItem: { name: string; offers?: { price: number; priceCurrency: string } }[];
    }[];
    // Missing en translation falls back to Uzbek
    expect(sections[0]?.name).toBe("Sho'rvalar");
    // Out-of-stock item excluded
    expect(sections[0]?.hasMenuItem).toHaveLength(2);
    expect(sections[0]?.hasMenuItem[0]?.offers).toEqual({
      "@type": "Offer",
      price: 28000,
      priceCurrency: "UZS",
    });
    expect(sections[0]?.hasMenuItem[1]?.offers).toBeUndefined();
  });

  it("generates BreadcrumbList JSON-LD and hreflang metadata alternates", () => {
    const meta = buildPageMetadata({
      locale: "ru",
      pathname: "/menyu",
      title: "Меню — ASR Choyxonasi",
      description: "Desc",
    });
    expect(meta.alternates?.languages).toMatchObject({
      uz: "http://localhost:3000/uz/menyu",
      ru: "http://localhost:3000/ru/menyu",
      en: "http://localhost:3000/en/menyu",
      "x-default": "http://localhost:3000/uz/menyu",
    });

    const bc = buildBreadcrumbJsonLd("uz", [
      { name: "Bosh sahifa", pathname: "/" },
      { name: "Menyu", pathname: "/menyu" },
    ]);
    expect(bc["@type"]).toBe("BreadcrumbList");
    expect((bc.itemListElement as unknown[]).length).toBe(2);
  });

  it("renders info_only hall card on public web without booking button and excludes it from /bron", () => {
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
    expect(html).toContain("tel:+998901234567");
    expect(html).not.toContain("Bron qilish");

    const bookable = filterBookableSpaces([
      { id: 1, booking_mode: "exclusive" as const, bookable: true },
      { id: 2, booking_mode: "info_only" as const, bookable: false },
    ]);
    expect(bookable.map((s) => s.id)).toEqual([1]);
  });
});
