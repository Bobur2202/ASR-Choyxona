import {
  formatUzsFromTiyin,
  isVenueOpenNow,
  pickLocalizedText,
  type PublicMenuItem,
} from "@asr/shared";
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@asr/ui";
import {
  CalendarPlus,
  Car,
  CreditCard,
  Instagram,
  MoonStar,
  Phone,
  Send,
  Sparkles,
  UtensilsCrossed,
} from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Image from "next/image";
import { VenueMapEmbed } from "@/components/public/venue-map-embed";
import { JsonLd } from "@/components/shared/json-ld";
import { MediaPlaceholder } from "@/components/shared/media-placeholder";
import { Link } from "@/i18n/navigation";
import {
  getParkingAreasServer,
  getPublicMenuServer,
  getPublicSpacesServer,
  getPublicVenueServer,
} from "@/lib/public-data";
import {
  buildBreadcrumbJsonLd,
  buildPageMetadata,
  buildRestaurantJsonLd,
} from "@/lib/seo";

export const revalidate = 60;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "web" });
  const venue = await getPublicVenueServer();
  const title = venue?.name
    ? `${venue.name} — ${t("seoHomeTitleSuffix")}`
    : t("seoHomeTitleFallback");
  const desc =
    pickLocalizedText(locale, {
      uz: venue?.slogan_uz,
      ru: venue?.slogan_ru,
      en: venue?.slogan_en,
    }) ?? t("seoHomeDesc");

  return buildPageMetadata({
    locale,
    pathname: "/",
    title,
    description: desc,
    ogImage: venue?.logo_url,
  });
}

export default async function PublicHomePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const [tWeb, tPublic, tTmaFlow, venue, spaces, menu, parking] =
    await Promise.all([
      getTranslations({ locale, namespace: "web" }),
      getTranslations({ locale, namespace: "public" }),
      getTranslations({ locale, namespace: "tmaFlow" }),
      getPublicVenueServer(),
      getPublicSpacesServer(),
      getPublicMenuServer(),
      getParkingAreasServer(),
    ]);

  const venueName = venue?.name || tPublic("heroTitleFallback");
  const slogan =
    pickLocalizedText(locale, {
      uz: venue?.slogan_uz,
      ru: venue?.slogan_ru,
      en: venue?.slogan_en,
    }) ?? tPublic("heroSubtitle");
  const address = pickLocalizedText(locale, {
    uz: venue?.address_uz,
    ru: venue?.address_ru,
    en: venue?.address_uz,
  });

  const isOpen = venue
    ? isVenueOpenNow(venue.work_start, venue.work_end, venue.timezone)
    : false;

  const popularDishes: PublicMenuItem[] = [];
  for (const cat of menu) {
    for (const item of cat.items) {
      if (item.in_stock && item.is_popular) popularDishes.push(item);
    }
  }

  const paidParking = parking.find((p) => p.type === "paid");
  const freeParkingCount = parking
    .filter((p) => p.type === "free")
    .reduce((acc, p) => acc + p.capacity, 0);

  return (
    <div className="space-y-12">
      <JsonLd data={buildRestaurantJsonLd(venue, locale)} />
      <JsonLd
        data={buildBreadcrumbJsonLd(locale, [{ name: venueName, pathname: "/" }])}
      />

      {/* Hero Section: Poster/gradient on mobile, video-ready container on desktop */}
      <section className="relative overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        <div className="bg-milliy-pattern absolute inset-0 opacity-70" />
        <div className="relative grid gap-8 p-6 sm:p-10 lg:grid-cols-12 lg:items-center">
          <div className="space-y-5 lg:col-span-7">
            <div className="flex flex-wrap items-center gap-2">
              {venue ? (
                <Badge variant={isOpen ? "accent" : "outline"}>
                  {isOpen ? tTmaFlow("statusOpen") : tTmaFlow("statusClosed")} ·{" "}
                  {venue.work_start}–{venue.work_end}
                </Badge>
              ) : null}
              <Badge variant="secondary">{tPublic("noDepositBadge")}</Badge>
            </div>

            <h1 className="font-display text-3xl font-bold tracking-tight text-primary sm:text-5xl">
              {venueName}
            </h1>
            <p className="max-w-xl text-base text-muted-foreground sm:text-lg">
              {slogan}
            </p>

            <div className="flex flex-wrap gap-3 pt-1">
              <Link
                href="/bron"
                className="inline-flex min-h-[48px] items-center gap-2 rounded-lg bg-primary px-6 text-sm font-semibold text-primary-foreground shadow-md hover:opacity-95"
              >
                <CalendarPlus className="h-4 w-4" aria-hidden="true" />
                {tTmaFlow("ctaBookRoom")}
              </Link>
              <Link
                href="/menyu"
                className="inline-flex min-h-[48px] items-center gap-2 rounded-lg border border-border bg-card px-5 text-sm font-semibold hover:bg-muted"
              >
                <UtensilsCrossed className="h-4 w-4 text-primary" aria-hidden="true" />
                {tTmaFlow("ctaMenu")}
              </Link>
              {(venue?.phones ?? []).map((phone) => (
                <a
                  key={phone}
                  href={`tel:${phone}`}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-medium hover:bg-muted"
                >
                  <Phone className="h-4 w-4 text-primary" aria-hidden="true" />
                  {phone}
                </a>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5">
            {/* Poster-first media block (easy swap to ambient <video> later on desktop) */}
            <MediaPlaceholder className="h-64 w-full rounded-xl" />
          </div>
        </div>
      </section>

      {/* Ramadan Banner when ramadan_mode=true */}
      {venue?.ramadan_mode ? (
        <Link
          href="/ramazon"
          className="flex flex-col justify-between gap-4 rounded-xl border border-accent/50 bg-accent/15 p-5 transition-colors hover:bg-accent/20 sm:flex-row sm:items-center"
        >
          <div className="flex items-start gap-3">
            <MoonStar className="mt-0.5 h-6 w-6 shrink-0 text-accent" aria-hidden="true" />
            <div>
              <p className="font-display text-lg font-bold text-foreground">
                {tTmaFlow("ramadanBannerTitle")}
              </p>
              <p className="text-sm text-muted-foreground">
                {tTmaFlow("ramadanBannerHint")}
              </p>
            </div>
          </div>
          <span className="inline-flex min-h-[44px] items-center rounded-lg bg-accent px-4 text-sm font-semibold text-accent-foreground">
            {tWeb("ramadanCta")}
          </span>
        </Link>
      ) : null}

      {/* Spaces Showcase */}
      {spaces.length > 0 ? (
        <section className="space-y-4">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-primary">
                {tWeb("spacesSectionTitle")}
              </h2>
              <p className="text-sm text-muted-foreground">
                {tWeb("spacesSectionSubtitle")}
              </p>
            </div>
            <Link
              href="/joylar"
              className="inline-flex min-h-[44px] items-center text-sm font-semibold text-primary hover:underline"
            >
              {tWeb("viewAllBtn")}
            </Link>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {spaces.slice(0, 6).map((sp, idx) => {
              const spName =
                pickLocalizedText(locale, {
                  uz: sp.name_uz,
                  ru: sp.name_ru,
                  en: sp.name_en,
                }) ?? sp.name_uz;
              const cover = sp.media?.[0]?.url ?? null;
              return (
                <Card key={sp.id} className="flex flex-col overflow-hidden">
                  <div className="p-3 pb-0">
                    {cover ? (
                      <div className="relative h-44 w-full overflow-hidden rounded-md">
                        <Image
                          src={cover}
                          alt={spName}
                          fill
                          priority={idx === 0}
                          sizes="(max-width: 768px) 100vw, 33vw"
                          className="object-cover"
                        />
                      </div>
                    ) : (
                      <MediaPlaceholder className="h-44 min-h-0" />
                    )}
                  </div>
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="accent">{tTmaFlow(`spaceTypes.${sp.type}`)}</Badge>
                      {sp.capacity_max ? (
                        <span className="text-xs text-muted-foreground">
                          {sp.capacity_min ? `${sp.capacity_min}–` : ""}
                          {sp.capacity_max} {tTmaFlow("guestsUnit")}
                        </span>
                      ) : null}
                    </div>
                    <CardTitle className="pt-1 text-lg">{spName}</CardTitle>
                  </CardHeader>
                  <CardContent className="mt-auto flex items-center justify-between border-t border-border/60 pt-3">
                    <span className="text-sm font-semibold">
                      {sp.price_tiyin !== null
                        ? formatUzsFromTiyin(sp.price_tiyin)
                        : sp.booking_mode === "event_request"
                          ? tTmaFlow("priceNegotiable")
                          : sp.booking_mode === "info_only"
                            ? tTmaFlow("noAlcoholBadge")
                            : ""}
                    </span>
                    {sp.booking_mode === "info_only" && venue?.phones?.[0] ? (
                      <a
                        href={`tel:${venue.phones[0]}`}
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-md bg-secondary px-3 text-xs font-semibold text-secondary-foreground hover:opacity-90"
                      >
                        <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                        {tTmaFlow("callToConfirmBtn")}
                      </a>
                    ) : (
                      <Link
                        href={`/joylar/${sp.code}`}
                        className="inline-flex min-h-[40px] items-center rounded-md bg-secondary px-3 text-xs font-semibold text-secondary-foreground hover:opacity-90"
                      >
                        {tTmaFlow("viewAndBook")}
                      </Link>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Popular Dishes Showcase */}
      {popularDishes.length > 0 ? (
        <section className="space-y-4">
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-bold text-primary">
                {tWeb("popularDishesTitle")}
              </h2>
              <p className="text-sm text-muted-foreground">
                {tWeb("popularDishesSubtitle")}
              </p>
            </div>
            <Link
              href="/menyu"
              className="inline-flex min-h-[44px] items-center text-sm font-semibold text-primary hover:underline"
            >
              {tWeb("viewAllBtn")}
            </Link>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {popularDishes.slice(0, 8).map((item) => {
              const itemName =
                pickLocalizedText(locale, {
                  uz: item.name_uz,
                  ru: item.name_ru,
                  en: item.name_en,
                }) ?? item.name_uz;
              return (
                <Card key={item.id} className="flex flex-col justify-between overflow-hidden p-4">
                  <div className="space-y-1.5">
                    {item.image_url ? (
                      <div className="relative mb-2 h-32 w-full overflow-hidden rounded-md bg-muted">
                        <Image
                          src={item.image_url}
                          alt={itemName}
                          fill
                          sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
                          className="object-cover"
                        />
                      </div>
                    ) : null}
                    <div className="flex items-center justify-between gap-1">
                      <Badge variant="accent" className="gap-1">
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                        TOP
                      </Badge>
                      {item.requires_preorder ? (
                        <Badge variant="outline">{tTmaFlow("requiresPreorderBadge")}</Badge>
                      ) : null}
                    </div>
                    <h3 className="font-semibold text-foreground">{itemName}</h3>
                  </div>
                  <p className="mt-3 text-sm font-bold text-primary">
                    {item.price_on_request
                      ? tTmaFlow("priceOnRequestText")
                      : item.price_tiyin !== null
                        ? formatUzsFromTiyin(item.price_tiyin)
                        : item.variants.length > 0
                          ? `${formatUzsFromTiyin(
                              Math.min(...item.variants.map((v) => v.price_tiyin)),
                            )}+`
                          : tTmaFlow("priceOnRequestText")}
                  </p>
                </Card>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Parking + Payment Methods + Socials */}
      <section className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Car className="h-5 w-5 text-primary" aria-hidden="true" />
              {tTmaFlow("parkingTitle")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {paidParking ? (
              <p>
                <span className="font-semibold">{tTmaFlow("parkingPaid")}:</span>{" "}
                {paidParking.capacity} {tTmaFlow("parkingSpots")} ·{" "}
                {formatUzsFromTiyin(paidParking.price_per_hour_tiyin)}/soat
              </p>
            ) : null}
            {freeParkingCount > 0 ? (
              <p>
                <span className="font-semibold">{tTmaFlow("parkingFree")}:</span>{" "}
                {freeParkingCount} {tTmaFlow("parkingSpots")}
              </p>
            ) : null}
            <Link
              href="/parkovka"
              className="inline-flex min-h-[40px] items-center text-xs font-semibold text-primary hover:underline"
            >
              {tWeb("parkingDetailsLink")}
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <CreditCard className="h-5 w-5 text-primary" aria-hidden="true" />
              {tPublic("depositTitle")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-muted-foreground">{tPublic("inVenuePaymentOnly")}</p>
            <div className="flex flex-wrap gap-2">
              {(venue?.payment_methods ?? []).map((method) => (
                <Badge key={method} variant="secondary">
                  {tPublic(`paymentMethods.${method}`)}
                </Badge>
              ))}
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              {(venue?.telegram ?? []).map((tg) => (
                <a
                  key={tg}
                  href={
                    tg.startsWith("http")
                      ? tg
                      : `https://t.me/${tg.replace(/^@/, "")}`
                  }
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium hover:bg-muted"
                >
                  <Send className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  Telegram
                </a>
              ))}
              {venue?.instagram ? (
                <a
                  href={
                    venue.instagram.startsWith("http")
                      ? venue.instagram
                      : `https://instagram.com/${venue.instagram.replace(/^@/, "")}`
                  }
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium hover:bg-muted"
                >
                  <Instagram className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                  Instagram
                </a>
              ) : null}
            </div>
          </CardContent>
        </Card>
      </section>

      {/* Embedded Map from DB lat/lng */}
      <VenueMapEmbed
        lat={venue?.lat}
        lng={venue?.lng}
        venueName={venueName}
        address={address}
        title={tPublic("contactTitle")}
      />
    </div>
  );
}
