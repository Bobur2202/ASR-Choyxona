import { pickLocalizedText } from "@asr/shared";
import {
  Badge,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  MediaPlaceholder,
} from "@asr/ui";
import { Users } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Image from "next/image";
import { EventRequestForm } from "@/components/shared/event-request-form";
import { JsonLd } from "@/components/shared/json-ld";
import { Link } from "@/i18n/navigation";
import { getPublicSpacesServer } from "@/lib/public-data";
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
    pathname: "/tadbirlar",
    title: `${t("navEvents")} — ASR Choyxonasi`,
    description: t("seoEventsDesc"),
  });
}

export default async function PublicEventsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const [tWeb, tTmaFlow, tCommon, spaces] = await Promise.all([
    getTranslations({ locale, namespace: "web" }),
    getTranslations({ locale, namespace: "tmaFlow" }),
    getTranslations({ locale, namespace: "common" }),
    getPublicSpacesServer(),
  ]);

  const largeSpaces = spaces.filter(
    (s) =>
      s.booking_mode === "event_request" ||
      (s.capacity_max !== null && s.capacity_max >= 14),
  );

  return (
    <div className="space-y-8">
      <JsonLd
        data={buildBreadcrumbJsonLd(locale, [
          { name: tWeb("breadcrumbHome"), pathname: "/" },
          { name: tWeb("navEvents"), pathname: "/tadbirlar" },
        ])}
      />

      <div className="space-y-1">
        <h1 className="font-display text-3xl font-bold text-primary">
          {tTmaFlow("eventFormTitle")}
        </h1>
        <p className="text-sm text-muted-foreground">
          {tTmaFlow("eventFormSubtitle")}
        </p>
      </div>

      {largeSpaces.length > 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {largeSpaces.map((sp) => {
            const name =
              pickLocalizedText(locale, {
                uz: sp.name_uz,
                ru: sp.name_ru,
                en: sp.name_en,
              }) ?? sp.name_uz;
            const imageUrl = sp.media?.[0]?.url ?? null;
            return (
              <Card key={sp.id} className="overflow-hidden">
                <div className="p-3 pb-0">
                  {imageUrl ? (
                    <div className="relative h-44 w-full overflow-hidden rounded-md bg-muted">
                      <Image
                        src={imageUrl}
                        alt={name}
                        fill
                        sizes="(max-width: 768px) 100vw, 33vw"
                        className="object-cover"
                      />
                    </div>
                  ) : (
                    <MediaPlaceholder
                      title={tCommon("mediaPlaceholderTitle")}
                      hint={tCommon("mediaPlaceholderHint")}
                      className="h-44 min-h-0"
                    />
                  )}
                </div>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <Badge variant="accent">
                      {tTmaFlow(`spaceTypes.${sp.type}`)}
                    </Badge>
                    {sp.capacity_max ? (
                      <Badge variant="secondary">
                        <Users className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                        {sp.capacity_min ? `${sp.capacity_min}–` : ""}
                        {sp.capacity_max} {tTmaFlow("guestsUnit")}
                      </Badge>
                    ) : null}
                  </div>
                  <CardTitle className="pt-1 text-lg">{name}</CardTitle>
                </CardHeader>
                <CardContent className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">
                    {tTmaFlow("priceNegotiable")}
                  </span>
                  <Link
                    href={`/joylar/${sp.code}`}
                    className="font-semibold text-primary hover:underline"
                  >
                    {tTmaFlow("viewAndBook")}
                  </Link>
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : null}

      <EventRequestForm />
    </div>
  );
}
