"use client";

import {
  isVenueOpenNow,
  PAYMENT_METHODS,
  pickLocalizedText,
  type PaymentMethod,
} from "@asr/shared";
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  PriceTag,
} from "@asr/ui";
import { useQuery } from "@tanstack/react-query";
import {
  CalendarCheck,
  Car,
  Clock,
  ExternalLink,
  MoonStar,
  PartyPopper,
  Phone,
  UtensilsCrossed,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import Image from "next/image";
import { MediaPlaceholder } from "@/components/shared/media-placeholder";
import {
  EmptyStatePanel,
  ErrorStatePanel,
  LoadingPanel,
} from "@/components/shared/state-panels";
import { Link } from "@/i18n/navigation";
import { fetchParkingAreas, fetchVenueSettings } from "@/lib/api-client";

function isKnownPayment(val: string): val is PaymentMethod {
  return (PAYMENT_METHODS as readonly string[]).includes(val);
}

export default function TmaHomePage() {
  const locale = useLocale();
  const t = useTranslations("tmaFlow");
  const tPublic = useTranslations("public");

  const venueQuery = useQuery({
    queryKey: ["venue-settings"],
    queryFn: fetchVenueSettings,
  });

  const parkingQuery = useQuery({
    queryKey: ["parking-areas"],
    queryFn: fetchParkingAreas,
  });

  if (venueQuery.isLoading) {
    return <LoadingPanel />;
  }

  if (venueQuery.isError) {
    return (
      <ErrorStatePanel
        message={
          venueQuery.error instanceof Error
            ? venueQuery.error.message
            : undefined
        }
        onRetry={() => void venueQuery.refetch()}
      />
    );
  }

  const venue = venueQuery.data;
  if (!venue) {
    return <EmptyStatePanel />;
  }

  const isOpen = isVenueOpenNow(venue.work_start, venue.work_end, venue.timezone);
  const slogan = pickLocalizedText(locale, {
    uz: venue.slogan_uz,
    ru: venue.slogan_ru,
    en: venue.slogan_en,
  });
  const address = pickLocalizedText(locale, {
    uz: venue.address_uz,
    ru: venue.address_ru,
  });

  return (
    <div className="space-y-4">
      {/* Ramadan Banner (only when ramadan_mode is active) */}
      {venue.ramadan_mode ? (
        <Card className="border-accent/50 bg-accent/10">
          <CardContent className="flex items-center gap-3 pt-4">
            <MoonStar className="h-6 w-6 shrink-0 text-accent" aria-hidden="true" />
            <div>
              <p className="font-display text-sm font-bold text-foreground">
                {t("ramadanBannerTitle")}
              </p>
              <p className="text-xs text-muted-foreground">
                {t("ramadanBannerHint")}
              </p>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Hero & Open/Closed status */}
      <Card className="bg-milliy-pattern overflow-hidden">
        <CardHeader className="space-y-2 pb-3">
          <div className="flex items-center justify-between gap-2">
            <Badge variant={isOpen ? "default" : "secondary"}>
              <Clock className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
              {isOpen ? t("statusOpen") : t("statusClosed")} ({venue.work_start}–{venue.work_end})
            </Badge>
            <Badge variant="outline">{tPublic("noDepositBadge")}</Badge>
          </div>
          <div className="flex items-center gap-3">
            {venue.logo_url ? (
              <Image
                src={venue.logo_url}
                alt={venue.name}
                width={44}
                height={44}
                className="h-11 w-11 rounded-xl border border-border object-cover"
              />
            ) : null}
            <CardTitle className="text-2xl">{venue.name}</CardTitle>
          </div>
          {slogan ? (
            <p className="text-xs text-muted-foreground">{slogan}</p>
          ) : null}
          {address ? (
            <p className="text-xs font-medium text-muted-foreground">{address}</p>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-4">
          <MediaPlaceholder className="h-36 min-h-0" />

          {/* 2 Primary CTA buttons */}
          <div className="grid grid-cols-2 gap-3">
            <Link
              href="/tma/spaces"
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-lg bg-primary px-3 py-3 text-center text-sm font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90"
            >
              <CalendarCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t("ctaBookRoom")}</span>
            </Link>
            <Link
              href="/tma/menu"
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-lg border border-primary bg-card px-3 py-3 text-center text-sm font-semibold text-primary shadow-sm transition-colors hover:bg-muted"
            >
              <UtensilsCrossed className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{t("ctaMenu")}</span>
            </Link>
          </div>

          <Link
            href="/tma/events"
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-muted"
          >
            <PartyPopper className="h-4 w-4 text-accent" aria-hidden="true" />
            {t("ctaEventRequest")}
          </Link>
        </CardContent>
      </Card>

      {/* Phone call buttons (all configured phones via tel:) */}
      {venue.phones.length > 0 ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">{tPublic("phoneLabel")}</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {venue.phones.map((phone) => (
              <a
                key={phone}
                href={`tel:${phone.replace(/\s+/g, "")}`}
                className="flex min-h-[44px] items-center justify-center gap-2 rounded-md border border-border bg-background px-3 text-sm font-semibold tabular-nums text-foreground hover:bg-muted"
              >
                <Phone className="h-4 w-4 text-primary" aria-hidden="true" />
                <span>{phone}</span>
              </a>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {/* Parking card */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Car className="h-4 w-4 text-primary" aria-hidden="true" />
            {t("parkingTitle")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {parkingQuery.isLoading ? (
            <LoadingPanel />
          ) : parkingQuery.data && parkingQuery.data.length > 0 ? (
            parkingQuery.data.map((area) => {
              const loc = pickLocalizedText(locale, {
                uz: area.location_uz,
                ru: area.location_ru,
                en: area.location_en,
              });
              return (
                <div
                  key={area.id}
                  className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted/40 px-3 py-2.5 text-xs"
                >
                  <div>
                    <p className="font-semibold text-foreground">
                      {area.type === "paid" ? t("parkingPaid") : t("parkingFree")} ·{" "}
                      {area.capacity} {t("parkingSpots")}
                    </p>
                    {loc ? (
                      <p className="text-muted-foreground">{loc}</p>
                    ) : null}
                  </div>
                  {area.type === "paid" && area.price_per_hour_tiyin > 0 ? (
                    <PriceTag
                      tiyin={area.price_per_hour_tiyin}
                      className="text-xs"
                    />
                  ) : (
                    <Badge variant="secondary">{t("parkingFreeBadge")}</Badge>
                  )}
                </div>
              );
            })
          ) : (
            <p className="text-xs text-muted-foreground">{tPublic("notProvided")}</p>
          )}
        </CardContent>
      </Card>

      {/* Payment methods + Social links */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">{tPublic("depositTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">
            {tPublic("inVenuePaymentOnly")}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {venue.payment_methods.map((method) => (
              <Badge key={method} variant="outline">
                {isKnownPayment(method)
                  ? tPublic(`paymentMethods.${method}`)
                  : method}
              </Badge>
            ))}
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            {venue.telegram.map((tgHandle) => {
              const url = tgHandle.startsWith("http")
                ? tgHandle
                : `https://t.me/${tgHandle.replace(/^@/, "")}`;
              return (
                <a
                  key={tgHandle}
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-border bg-background px-3 text-xs font-medium hover:bg-muted"
                >
                  <ExternalLink className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  Telegram
                </a>
              );
            })}
            {venue.instagram ? (
              <a
                href={
                  venue.instagram.startsWith("http")
                    ? venue.instagram
                    : `https://instagram.com/${venue.instagram.replace(/^@/, "")}`
                }
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-md border border-border bg-background px-3 text-xs font-medium hover:bg-muted"
              >
                <ExternalLink className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                Instagram
              </a>
            ) : null}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
