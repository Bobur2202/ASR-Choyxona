import { formatUzsFromTiyin, pickLocalizedText } from "@asr/shared";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@asr/ui";
import { Car, MapPin } from "lucide-react";
import type { Metadata } from "next";
import Image from "next/image";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { VenueMapEmbed } from "@/components/public/venue-map-embed";
import { JsonLd } from "@/components/shared/json-ld";
import { getParkingAreasServer, getPublicVenueServer } from "@/lib/public-data";
import { buildBreadcrumbJsonLd, buildPageMetadata } from "@/lib/seo";

export const revalidate = 120;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "web" });
  return buildPageMetadata({
    locale,
    pathname: "/parkovka",
    title: `${t("navParking")} — ASR Choyxonasi`,
    description: t("seoParkingDesc"),
  });
}

function getParkingMedia(area: { type: string; capacity: number }) {
  if (area.type === "paid") {
    return {
      src: "/media/parking/paid-40.jpg",
      descUz:
        "Keng, yoritilgan va tartibli pullik avtoturargoh. Bir vaqtning o'zida 40 tagacha yengil avtomobil joylashishi mumkin.",
    };
  }
  if (area.capacity <= 20) {
    return {
      src: "/media/parking/free-15.jpg",
      descUz:
        "Choyxonaning bevosita old qismidagi 15 tagacha yengil avtomobil sig'adigan bepul avtoturargoh.",
    };
  }
  return {
    src: "/media/parking/free-30.jpg",
    descUz:
      "Savdo majmuasi tomonida joylashgan 30 tagacha yengil avtomobil sig'adigan keng bepul avtoturargoh.",
  };
}

export default async function PublicParkingPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const [tWeb, tTmaFlow, venue, areas] = await Promise.all([
    getTranslations({ locale, namespace: "web" }),
    getTranslations({ locale, namespace: "tmaFlow" }),
    getPublicVenueServer(),
    getParkingAreasServer(),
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
          { name: tWeb("navParking"), pathname: "/parkovka" },
        ])}
      />
      <div className="space-y-1">
        <h1 className="font-display text-3xl font-bold text-primary">
          {tTmaFlow("parkingTitle")}
        </h1>
        <p className="text-sm text-muted-foreground">{tWeb("seoParkingDesc")}</p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {areas.map((area) => {
          const loc =
            pickLocalizedText(locale, {
              uz: area.location_uz,
              ru: area.location_ru,
              en: area.location_en,
            }) ?? area.location_uz;

          const media = getParkingMedia(area);

          return (
            <Card key={area.id} className="overflow-hidden">
              <div className="relative h-44 w-full bg-muted">
                <Image
                  src={media.src}
                  alt={loc}
                  fill
                  sizes="(max-width: 768px) 100vw, 33vw"
                  className="object-cover"
                />
              </div>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant={area.type === "paid" ? "accent" : "secondary"}>
                    {area.type === "paid"
                      ? tTmaFlow("parkingPaid")
                      : tTmaFlow("parkingFreeBadge")}
                  </Badge>
                  <span className="inline-flex items-center gap-1 text-sm font-bold">
                    <Car className="h-4 w-4 text-primary" aria-hidden="true" />
                    {area.capacity} {tTmaFlow("parkingSpots")}
                  </span>
                </div>
                <CardTitle className="pt-2 text-base">{loc}</CardTitle>
              </CardHeader>
              <CardContent className="text-sm">
                <p className="font-semibold text-primary">
                  {area.type === "paid"
                    ? `${formatUzsFromTiyin(area.price_per_hour_tiyin)} / soat`
                    : tTmaFlow("parkingFreeBadge")}
                </p>
                <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                  <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                  {loc}
                </p>
                {locale === "uz" ? (
                  <p className="mt-2 text-xs text-muted-foreground">{media.descUz}</p>
                ) : null}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <VenueMapEmbed
        lat={venue?.lat}
        lng={venue?.lng}
        venueName={venue?.name || "ASR Choyxonasi"}
        address={address}
        title={tTmaFlow("parkingTitle")}
      />
    </div>
  );
}
