import {
  APP_LOCALES,
  pickLocalizedText,
  TIYIN_PER_UZS,
  type PublicCategory,
  type VenueSettings,
} from "@asr/shared";
import type { Metadata } from "next";

export function getSiteUrl(): string {
  return (
    process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"
  ).replace(/\/+$/, "");
}

export function buildLocaleUrl(locale: string, pathname: string): string {
  const cleanPath =
    pathname === "/" ? "" : pathname.startsWith("/") ? pathname : `/${pathname}`;
  return `${getSiteUrl()}/${locale}${cleanPath}`;
}

export function buildPageMetadata(params: {
  locale: string;
  pathname: string;
  title: string;
  description: string;
  ogImage?: string | null;
}): Metadata {
  const canonical = buildLocaleUrl(params.locale, params.pathname);
  const languages: Record<string, string> = {};
  for (const loc of APP_LOCALES) {
    languages[loc] = buildLocaleUrl(loc, params.pathname);
  }
  languages["x-default"] = buildLocaleUrl("uz", params.pathname);

  return {
    title: params.title,
    description: params.description,
    alternates: {
      canonical,
      languages,
    },
    openGraph: {
      title: params.title,
      description: params.description,
      url: canonical,
      locale: params.locale,
      type: "website",
      ...(params.ogImage ? { images: [{ url: params.ogImage }] } : {}),
    },
  };
}

export function buildRestaurantJsonLd(
  venue: VenueSettings | null,
  locale: string,
): Record<string, unknown> {
  const name = venue?.name || "ASR Choyxonasi";
  const address =
    pickLocalizedText(locale, {
      uz: venue?.address_uz,
      ru: venue?.address_ru,
      en: venue?.address_uz,
    }) ?? undefined;

  const paymentAcceptedMap: Record<string, string> = {
    cash: "Cash",
    card_terminal: "Credit Card",
    click_pass: "Click Pass",
    card_transfer: "Card Transfer",
  };
  const paymentAccepted = (venue?.payment_methods ?? []).map(
    (m) => paymentAcceptedMap[m] ?? m,
  );

  const openTime = venue?.work_start ?? "07:00";
  const closeTime = venue?.work_end ?? "23:00";

  return {
    "@context": "https://schema.org",
    "@type": "Restaurant",
    name,
    url: buildLocaleUrl(locale, "/"),
    telephone: venue?.phones ?? [],
    openingHours: [`Mo-Su ${openTime}-${closeTime}`],
    servesCuisine: "Uzbek",
    priceRange: "$$",
    acceptsReservations: true,
    ...(paymentAccepted.length > 0
      ? { paymentAccepted: paymentAccepted.join(", ") }
      : {}),
    ...(address
      ? {
          address: {
            "@type": "PostalAddress",
            streetAddress: address,
            addressCountry: "UZ",
          },
        }
      : {}),
    ...(venue?.lat !== null &&
    venue?.lat !== undefined &&
    venue?.lng !== null &&
    venue?.lng !== undefined
      ? {
          geo: {
            "@type": "GeoCoordinates",
            latitude: Number(venue.lat),
            longitude: Number(venue.lng),
          },
        }
      : {}),
    ...(venue?.logo_url ? { image: venue.logo_url } : {}),
  };
}

export function buildMenuJsonLd(
  categories: readonly PublicCategory[],
  locale: string,
  venueName = "ASR Choyxonasi",
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "Menu",
    name: `${venueName} — Menu`,
    url: buildLocaleUrl(locale, "/menyu"),
    hasMenuSection: categories.map((cat) => ({
      "@type": "MenuSection",
      name:
        pickLocalizedText(locale, {
          uz: cat.name_uz,
          ru: cat.name_ru,
          en: cat.name_en,
        }) ?? cat.name_uz,
      hasMenuItem: cat.items
        .filter((it) => it.in_stock)
        .map((item) => {
          const itemName =
            pickLocalizedText(locale, {
              uz: item.name_uz,
              ru: item.name_ru,
              en: item.name_en,
            }) ?? item.name_uz;
          const basePriceUzs =
            !item.price_on_request && item.price_tiyin !== null
              ? Math.trunc(item.price_tiyin / TIYIN_PER_UZS)
              : null;

          return {
            "@type": "MenuItem",
            name: itemName,
            ...(basePriceUzs !== null
              ? {
                  offers: {
                    "@type": "Offer",
                    price: basePriceUzs,
                    priceCurrency: "UZS",
                  },
                }
              : {}),
          };
        }),
    })),
  };
}

export function buildBreadcrumbJsonLd(
  locale: string,
  items: readonly { name: string; pathname: string }[],
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: buildLocaleUrl(locale, item.pathname),
    })),
  };
}
