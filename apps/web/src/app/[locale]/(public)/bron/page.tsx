import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PublicBookingFlow } from "@/components/public/public-booking-flow";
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
    pathname: "/bron",
    title: `${t("ctaBook")} — ASR Choyxonasi`,
    description: t("seoBookDesc"),
  });
}

export default async function PublicBookingPage({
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

  return (
    <div className="space-y-6">
      <JsonLd
        data={buildBreadcrumbJsonLd(locale, [
          { name: tWeb("breadcrumbHome"), pathname: "/" },
          { name: tWeb("ctaBook"), pathname: "/bron" },
        ])}
      />
      <div className="space-y-1">
        <h1 className="font-display text-3xl font-bold text-primary">
          {tFlow("ctaBookRoom")}
        </h1>
        <p className="text-sm text-muted-foreground">{tWeb("seoBookDesc")}</p>
      </div>
      <PublicBookingFlow venue={venue} />
    </div>
  );
}
