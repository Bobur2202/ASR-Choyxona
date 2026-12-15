"use client";

import type { AppLocale } from "@asr/shared";
import { cn } from "../lib/utils";
import { Button } from "./button";

export function LanguageSwitch({
  locale,
  onChange,
  labels = { uz: "O'zbekcha", ru: "Русский", en: "English" },
  compact = false,
  className,
}: {
  locale: string;
  onChange: (nextLocale: AppLocale) => void;
  labels?: Record<AppLocale, string>;
  compact?: boolean;
  className?: string;
}) {
  const locales: AppLocale[] = ["uz", "ru", "en"];

  return (
    <div
      role="group"
      aria-label="Language"
      className={cn(
        "inline-flex shrink-0 items-center rounded-lg border border-border bg-card",
        compact ? "gap-0.5 p-0.5" : "gap-1 p-1",
        className,
      )}
    >
      {locales.map((code) => (
        <Button
          key={code}
          size="default"
          variant={locale === code ? "default" : "ghost"}
          onClick={() => onChange(code)}
          aria-pressed={locale === code}
          className={
            compact
              ? "h-8 min-h-0 rounded-md px-2.5 text-xs font-semibold"
              : undefined
          }
        >
          {compact ? code.toUpperCase() : labels[code]}
        </Button>
      ))}
    </div>
  );
}
