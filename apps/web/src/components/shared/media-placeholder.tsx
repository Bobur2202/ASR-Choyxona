"use client";

import { MediaPlaceholder as UiMediaPlaceholder } from "@asr/ui";
import { useTranslations } from "next-intl";

export function MediaPlaceholder({ className }: { className?: string }) {
  const t = useTranslations("common");

  return (
    <UiMediaPlaceholder
      title={t("mediaPlaceholderTitle")}
      hint={t("mediaPlaceholderHint")}
      className={className}
    />
  );
}
