import { pickLocalizedText } from "@asr/shared";
import { Card, CardContent, CardHeader, CardTitle } from "@asr/ui";
import { Clock, Instagram, MapPin, Phone, Send } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { FeedbackForm } from "@/components/public/feedback-form";
import { VenueMapEmbed } from "@/components/public/venue-map-embed";
import { JsonLd } from "@/components/shared/json-ld";
import { getPublicVenueServer } from "@/lib/public-data";
import { buildBreadcrumbJsonLd, buildPageMetadata } from "@/lib/seo";

export const revalidate = 60;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "web" });
  return buildPageMetadata({
    locale,
    pathname: "/aloqa",
    title: `${t("navContact")} — ASR Choyxonasi`,
    description: t("seoContactDesc"),
  });
}

export default async function PublicContactPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const [tWeb, tPublic, venue] = await Promise.all([
    getTranslations({ locale, namespace: "web" }),
    getTranslations({ locale, namespace: "public" }),
    getPublicVenueServer(),
  ]);

  const address = pickLocalizedText(locale, {
    uz: venue?.address_uz,
    ru: venue?.address_ru,
    en: venue?.address_uz,
  });

  return (
    <div className="space-y-8">
      <JsonLd
        data={buildBreadcrumbJsonLd(locale, [
          { name: tWeb("breadcrumbHome"), pathname: "/" },
          { name: tWeb("navContact"), pathname: "/aloqa" },
        ])}
      />

      <div className="space-y-1">
        <h1 className="font-display text-3xl font-bold text-primary">
          {tPublic("contactTitle")}
        </h1>
        <p className="text-sm text-muted-foreground">{tWeb("seoContactDesc")}</p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Phone className="h-4 w-4 text-primary" aria-hidden="true" />
              {tPublic("phoneLabel")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {(venue?.phones ?? []).map((ph) => (
              <a
                key={ph}
                href={`tel:${ph}`}
                className="flex min-h-[40px] items-center text-sm font-semibold hover:text-primary"
              >
                {ph}
              </a>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Clock className="h-4 w-4 text-primary" aria-hidden="true" />
              {tPublic("workingHoursLabel")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {venue ? (
              <>
                <p className="font-semibold">
                  {tPublic("workingHoursValue", {
                    open: venue.work_start,
                    close: venue.work_end,
                  })}
                </p>
                <p className="text-xs text-muted-foreground">
                  {tPublic("timezoneNotice", { timezone: venue.timezone })}
                </p>
              </>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <MapPin className="h-4 w-4 text-primary" aria-hidden="true" />
              {tPublic("addressLabel")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {address ? <p>{address}</p> : null}
            <div className="flex flex-wrap gap-2">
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
                  className="inline-flex min-h-[40px] items-center gap-1 rounded border border-border px-3 text-xs font-medium hover:bg-muted"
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
                  className="inline-flex min-h-[40px] items-center gap-1 rounded border border-border px-3 text-xs font-medium hover:bg-muted"
                >
                  <Instagram className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                  Instagram
                </a>
              ) : null}
            </div>
          </CardContent>
        </Card>
      </div>

      <VenueMapEmbed
        lat={venue?.lat}
        lng={venue?.lng}
        venueName={venue?.name || "ASR Choyxonasi"}
        address={address}
        title={tPublic("addressLabel")}
      />

      <FeedbackForm />
    </div>
  );
}
