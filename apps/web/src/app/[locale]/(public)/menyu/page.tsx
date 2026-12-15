import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PublicMenuView } from "@/components/public/public-menu-view";
import { JsonLd } from "@/components/shared/json-ld";
import {
  getPublicMenuServer,
  getPublicVenueServer,
} from "@/lib/public-data";
import {
  buildBreadcrumbJsonLd,
  buildMenuJsonLd,
  buildPageMetadata,
} from "@/lib/seo";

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
    pathname: "/menyu",
    title: `${t("navMenu")} — ASR Choyxonasi`,
    description: t("seoMenuDesc"),
  });
}

export default async function PublicMenuPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const [tWeb, venue, categories] = await Promise.all([
    getTranslations({ locale, namespace: "web" }),
    getPublicVenueServer(),
    getPublicMenuServer(),
  ]);

  return (
    <div className="space-y-6">
      <JsonLd
        data={buildMenuJsonLd(categories, locale, venue?.name || "ASR Choyxonasi")}
      />
      <JsonLd
        data={buildBreadcrumbJsonLd(locale, [
          { name: tWeb("breadcrumbHome"), pathname: "/" },
          { name: tWeb("navMenu"), pathname: "/menyu" },
        ])}
      />
      <div className="space-y-1">
        <h1 className="font-display text-3xl font-bold text-primary">
          {tWeb("navMenu")}
        </h1>
        <p className="text-sm text-muted-foreground">{tWeb("seoMenuDesc")}</p>
      </div>
      <PublicMenuView categories={categories} phones={venue?.phones ?? []} />
    </div>
  );
}
