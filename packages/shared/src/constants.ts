export const APP_LOCALES = ["uz", "ru", "en"] as const;
export type AppLocale = (typeof APP_LOCALES)[number];
export const DEFAULT_LOCALE: AppLocale = "uz";

export const APP_TIMEZONE = "Asia/Tashkent";
export const TIYIN_PER_UZS = 100;

export const SEATING_STYLES = ["xontaxta", "divan", "stol_stul"] as const;
export type SeatingStyle = (typeof SEATING_STYLES)[number];

export const PAYMENT_METHODS = [
  "cash",
  "card_terminal",
  "click_pass",
  "card_transfer",
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const UZ_PHONE_REGEX = /^\+998\d{9}$/;

/**
 * Format integer tiyin amount (1 so'm = 100 tiyin) as "24 000 so'm" without floats.
 */
export function formatUzsFromTiyin(
  tiyin: number | null | undefined,
  suffix = "so'm",
): string | null {
  if (tiyin === null || tiyin === undefined) {
    return null;
  }
  const integerTiyin = Math.trunc(tiyin);
  const sign = integerTiyin < 0 ? "-" : "";
  const wholeSum = Math.trunc(Math.abs(integerTiyin) / TIYIN_PER_UZS);
  const grouped = wholeSum
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  return `${sign}${grouped} ${suffix}`;
}

/**
 * Pick localized text across uz / ru / en with automatic fallback to uz.
 */
export function pickLocalizedText(
  locale: string,
  values: {
    uz: string | null | undefined;
    ru?: string | null | undefined;
    en?: string | null | undefined;
  },
): string | null {
  if (locale === "ru" && values.ru) {
    return values.ru;
  }
  if (locale === "en" && values.en) {
    return values.en;
  }
  return values.uz ?? null;
}

/**
 * Normalize and validate Uzbekistan (+998XXXXXXXXX) phone number.
 */
export function normalizeUzPhone(rawPhone: string): string | null {
  let cleaned = rawPhone.trim().replace(/[\s\-()]+/g, "");
  if (cleaned.startsWith("998") && cleaned.length === 12) {
    cleaned = `+${cleaned}`;
  } else if (/^\d{9}$/.test(cleaned)) {
    cleaned = `+998${cleaned}`;
  }
  return UZ_PHONE_REGEX.test(cleaned) ? cleaned : null;
}

/**
 * Check whether venue is currently open based on HH:MM open/close in target timezone.
 */
export function isVenueOpenNow(
  workStart: string,
  workEnd: string,
  timezone = APP_TIMEZONE,
  now = new Date(),
): boolean {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const currentHm = formatter.format(now);
  return currentHm >= workStart && currentHm < workEnd;
}
