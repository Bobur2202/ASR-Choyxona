"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

export default function LocaleNotFoundPage() {
  const t = useTranslations("web");

  return (
    <div className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center px-4 text-center">
      <p className="text-sm font-semibold uppercase tracking-widest text-accent">404</p>
      <h1 className="mt-2 font-display text-3xl font-bold text-primary">
        {t("notFoundTitle")}
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">{t("notFoundDesc")}</p>
      <Link
        href="/"
        className="mt-6 inline-flex min-h-[44px] items-center rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground hover:opacity-95"
      >
        {t("backHomeBtn")}
      </Link>
    </div>
  );
}
