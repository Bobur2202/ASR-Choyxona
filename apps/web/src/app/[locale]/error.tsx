"use client";

import { Button } from "@asr/ui";
import { useTranslations } from "next-intl";

export default function LocaleErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("web");

  return (
    <div className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center px-4 text-center">
      <p className="text-sm font-semibold uppercase tracking-widest text-destructive">
        500
      </p>
      <h1 className="mt-2 font-display text-3xl font-bold text-primary">
        {t("errorPageTitle")}
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">{t("errorPageDesc")}</p>
      <Button className="mt-6" onClick={() => reset()}>
        {t("retryBtn")}
      </Button>
    </div>
  );
}
