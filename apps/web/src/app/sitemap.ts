import { APP_LOCALES } from "@asr/shared";
import type { MetadataRoute } from "next";
import { getPublicSpacesServer, getPublicVenueServer } from "@/lib/public-data";
import { buildLocaleUrl } from "@/lib/seo";

export const revalidate = 300;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [venue, spaces] = await Promise.all([
    getPublicVenueServer(),
    getPublicSpacesServer(),
  ]);

  const staticRoutes = [
    "/",
    "/joylar",
    "/menyu",
    "/tadbirlar",
    "/parkovka",
    "/aloqa",
    "/bron",
    "/maxfiylik",
    ...(venue?.ramadan_mode ? ["/ramazon"] : []),
  ];

  const entries: MetadataRoute.Sitemap = [];
  const now = new Date();

  for (const routePath of staticRoutes) {
    for (const locale of APP_LOCALES) {
      entries.push({
        url: buildLocaleUrl(locale, routePath),
        lastModified: now,
        changeFrequency: routePath === "/" ? "daily" : "weekly",
        priority: routePath === "/" ? 1.0 : 0.8,
      });
    }
  }

  for (const space of spaces) {
    for (const locale of APP_LOCALES) {
      entries.push({
        url: buildLocaleUrl(locale, `/joylar/${space.code}`),
        lastModified: now,
        changeFrequency: "weekly",
        priority: 0.7,
      });
    }
  }

  return entries;
}
