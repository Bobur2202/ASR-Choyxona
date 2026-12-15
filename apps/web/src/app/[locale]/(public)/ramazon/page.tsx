import { Card, CardContent } from "@asr/ui";
import { MoonStar, Phone } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PublicBookingFlow } from "@/components/public/public-booking-flow";
import { JsonLd } from "@/components/shared/json-ld";
import { Link } from "@/i18n/navigation";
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
    pathname: "/ramazon",
    title: `${t("navRamadan")} — ASR Choyxonasi`,
    description: t("seoRamadanDesc"),
  });
}

export default async function PublicRamadanPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const [tWeb, tFlow, venue] = await Promise.all([
    getTranslations({ locale, namespace: "web" }),
    getTranslations({ locale, namespace: "tmaFlow" }),
    getPublicVenueServer(),
  ]);

  if (!venue?.ramadan_mode) {
    return (
      <div className="space-y-6">
        <JsonLd
          data={buildBreadcrumbJsonLd(locale, [
            { name: tWeb("breadcrumbHome"), pathname: "/" },
            { name: tWeb("navRamadan"), pathname: "/ramazon" },
          ])}
        />
        <Card>
          <CardContent className="space-y-4 py-10 text-center">
            <MoonStar className="mx-auto h-10 w-10 text-accent" aria-hidden="true" />
            <h1 className="font-display text-2xl font-bold text-primary">
              {tWeb("navRamadan")}
            </h1>
            <p className="mx-auto max-w-md text-sm text-muted-foreground">
              {tWeb("ramadanInactiveNotice")}
            </p>
            <Link
              href="/bron"
              className="inline-flex min-h-[44px] items-center rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground"
            >
              {tFlow("ctaBookRoom")}
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <JsonLd
        data={buildBreadcrumbJsonLd(locale, [
          { name: tWeb("breadcrumbHome"), pathname: "/" },
          { name: tWeb("navRamadan"), pathname: "/ramazon" },
        ])}
      />
      <Card className="border-accent/50 bg-accent/10">
        <CardContent className="space-y-3 p-6">
          <div className="flex items-center gap-2 text-accent">
            <MoonStar className="h-6 w-6" aria-hidden="true" />
            <span className="text-xs font-semibold uppercase tracking-wider">
              {venue.ramadan_start && venue.ramadan_end
                ? `${venue.ramadan_start} – ${venue.ramadan_end}`
                : tWeb("navRamadan")}
            </span>
          </div>
          <h1 className="font-display text-3xl font-bold text-primary">
            {tFlow("ramadanBannerTitle")}
          </h1>
          <p className="text-sm text-muted-foreground">{tWeb("seoRamadanDesc")}</p>
          <div className="flex flex-wrap gap-2 pt-1">
            {(venue.phones ?? []).map((ph) => (
              <a
                key={ph}
                href={`tel:${ph}`}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-border bg-card px-3 text-xs font-semibold"
              >
                <Phone className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                {ph}
              </a>
            ))}
          </div>
        </CardContent>
      </Card>

      <PublicBookingFlow venue={venue} defaultPurpose="iftar" />
    </div>
  );
}
