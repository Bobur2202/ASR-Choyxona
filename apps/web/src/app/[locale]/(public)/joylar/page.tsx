import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PublicSpacesExplorer } from "@/components/public/public-spaces-explorer";
import { JsonLd } from "@/components/shared/json-ld";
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
    pathname: "/joylar",
    title: `${t("navSpaces")} — ASR Choyxonasi`,
    description: t("seoSpacesDesc"),
  });
}

export default async function PublicSpacesPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const [tWeb, tTmaFlow, spaces] = await Promise.all([
    getTranslations({ locale, namespace: "web" }),
    getTranslations({ locale, namespace: "tmaFlow" }),
    getPublicSpacesServer(),
  ]);

  return (
    <div className="space-y-6">
      <JsonLd
        data={buildBreadcrumbJsonLd(locale, [
          { name: tWeb("breadcrumbHome"), pathname: "/" },
          { name: tWeb("navSpaces"), pathname: "/joylar" },
        ])}
      />
      <div className="space-y-1">
        <h1 className="font-display text-3xl font-bold text-primary">
          {tTmaFlow("title")}
        </h1>
        <p className="text-sm text-muted-foreground">{tTmaFlow("subtitle")}</p>
      </div>
      <PublicSpacesExplorer initialSpaces={spaces} />
    </div>
  );
}
