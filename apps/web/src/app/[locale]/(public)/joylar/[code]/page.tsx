import { pickLocalizedText } from "@asr/shared";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PublicSpaceDetail } from "@/components/public/public-space-detail";
import { JsonLd } from "@/components/shared/json-ld";
import { getPublicSpacesServer, getPublicVenueServer } from "@/lib/public-data";
import { buildBreadcrumbJsonLd, buildPageMetadata } from "@/lib/seo";

export const revalidate = 60;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; code: string }>;
}): Promise<Metadata> {
  const { locale, code } = await params;
  const spaces = await getPublicSpacesServer();
  const space = spaces.find((s) => s.code === code);
  const name = space
    ? (pickLocalizedText(locale, {
        uz: space.name_uz,
        ru: space.name_ru,
        en: space.name_en,
      }) ?? space.name_uz)
    : code;
  const notes = space
    ? (pickLocalizedText(locale, {
        uz: space.notes_uz,
        ru: space.notes_ru,
        en: space.notes_en,
      }) ?? `${name} — ASR Choyxonasi`)
    : `${name} — ASR Choyxonasi`;

  return buildPageMetadata({
    locale,
    pathname: `/joylar/${code}`,
    title: `${name} — ASR Choyxonasi`,
    description: notes,
    ogImage: space?.media?.[0]?.url ?? null,
  });
}

export default async function PublicSpaceDetailPage({
  params,
}: {
  params: Promise<{ locale: string; code: string }>;
}) {
  const { locale, code } = await params;
  setRequestLocale(locale);

  const [tWeb, spaces, venue] = await Promise.all([
    getTranslations({ locale, namespace: "web" }),
    getPublicSpacesServer(),
    getPublicVenueServer(),
  ]);
  const space = spaces.find((s) => s.code === code);
  if (!space) {
    notFound();
  }

  const name =
    pickLocalizedText(locale, {
      uz: space.name_uz,
      ru: space.name_ru,
      en: space.name_en,
    }) ?? space.name_uz;

  return (
    <div className="space-y-4">
      <JsonLd
        data={buildBreadcrumbJsonLd(locale, [
          { name: tWeb("breadcrumbHome"), pathname: "/" },
          { name: tWeb("navSpaces"), pathname: "/joylar" },
          { name, pathname: `/joylar/${space.code}` },
        ])}
      />
      <PublicSpaceDetail space={space} initialVenue={venue} />
    </div>
  );
}
