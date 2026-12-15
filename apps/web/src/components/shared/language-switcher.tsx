"use client";

import type { AppLocale } from "@asr/shared";
import { LanguageSwitch } from "@asr/ui";
import { useLocale, useTranslations } from "next-intl";
import { usePathname, useRouter } from "@/i18n/navigation";

export function LanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const t = useTranslations("common");

  const handleChange = (nextLocale: AppLocale) => {
    if (nextLocale !== locale) {
      router.replace(pathname, { locale: nextLocale });
    }
  };

  return (
    <LanguageSwitch
      locale={locale}
      compact={compact}
      onChange={handleChange}
      labels={{
        uz: t("languageUz"),
        ru: t("languageRu"),
        en: t("languageEn"),
      }}
    />
  );
}
