import { Card, CardContent, CardHeader, CardTitle } from "@asr/ui";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { JsonLd } from "@/components/shared/json-ld";
import { buildBreadcrumbJsonLd, buildPageMetadata } from "@/lib/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "web" });
  return buildPageMetadata({
    locale,
    pathname: "/maxfiylik",
    title: `${t("privacyLink")} — ASR Choyxonasi`,
    description: t("privacySummary"),
  });
}

export default async function PublicPrivacyPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "web" });

  return (
    <div className="space-y-6">
      <JsonLd
        data={buildBreadcrumbJsonLd(locale, [
          { name: t("breadcrumbHome"), pathname: "/" },
          { name: t("privacyLink"), pathname: "/maxfiylik" },
        ])}
      />
      <Card>
        <CardHeader>
          <CardTitle className="font-display text-2xl">{t("privacyLink")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm leading-relaxed text-muted-foreground">
          <p>{t("privacySummary")}</p>
          <p>{t("privacyBody1")}</p>
          <p>{t("privacyBody2")}</p>
        </CardContent>
      </Card>
    </div>
  );
}
