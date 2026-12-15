import { APP_LOCALES, DEFAULT_LOCALE, type AppLocale } from "@asr/shared";
import { defineRouting } from "next-intl/routing";

export const routing = defineRouting({
  locales: [...APP_LOCALES],
  defaultLocale: DEFAULT_LOCALE,
  localePrefix: "always",
});

export type { AppLocale };
