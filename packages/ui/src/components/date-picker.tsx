"use client";

import { Calendar } from "lucide-react";
import { useMemo } from "react";
import { cn } from "../lib/utils";

export interface DatePickerProps {
  value: string; // YYYY-MM-DD
  onChange: (nextDate: string) => void;
  minDate?: string;
  label?: string;
  locale?: string;
  quickDaysCount?: number;
  className?: string;
}

function addDaysIso(baseIso: string, delta: number): string {
  const [y, m, d] = baseIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + delta));
  return dt.toISOString().slice(0, 10);
}

const MONTHS_SHORT: Record<string, readonly string[]> = {
  uz: ["yan", "fev", "mar", "apr", "may", "iyn", "iyl", "avg", "sen", "okt", "noy", "dek"],
  ru: ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"],
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
};

const WEEKDAYS_SHORT: Record<string, readonly string[]> = {
  uz: ["Yak", "Dush", "Sesh", "Chor", "Pay", "Jum", "Shan"],
  ru: ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"],
  en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
};

function formatQuickDateLabel(iso: string, locale: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
  const lang = locale === "ru" ? "ru" : locale === "en" ? "en" : "uz";
  const monthName = MONTHS_SHORT[lang]?.[dt.getUTCMonth()] ?? "";
  const weekdayName = WEEKDAYS_SHORT[lang]?.[dt.getUTCDay()] ?? "";
  return `${dt.getUTCDate()} ${monthName}, ${weekdayName}`;
}

export function DatePicker({
  value,
  onChange,
  minDate,
  label = "Sana",
  locale = "uz",
  quickDaysCount = 5,
  className,
}: DatePickerProps) {
  const baseDate = minDate || value;
  const quickDates = useMemo(() => {
    return Array.from({ length: quickDaysCount }, (_, idx) => {
      const iso = addDaysIso(baseDate, idx);
      return { iso, display: formatQuickDateLabel(iso, locale) };
    });
  }, [baseDate, locale, quickDaysCount]);

  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-foreground">{label}</span>
        <label className="relative inline-flex min-h-[44px] items-center gap-2 rounded-md border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-muted">
          <Calendar className="h-4 w-4 text-primary" aria-hidden="true" />
          <input
            type="date"
            aria-label={label}
            value={value}
            min={minDate}
            onChange={(e) => onChange(e.target.value)}
            className="bg-transparent text-xs outline-none"
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {quickDates.map((item) => {
          const active = item.iso === value;
          return (
            <button
              key={item.iso}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(item.iso)}
              className={cn(
                "min-h-[44px] rounded-md border px-3 py-2 text-center text-xs font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
                active
                  ? "border-primary bg-primary text-primary-foreground shadow-sm"
                  : "border-border bg-card text-foreground hover:bg-muted",
              )}
            >
              {item.display}
            </button>
          );
        })}
      </div>
    </div>
  );
}
