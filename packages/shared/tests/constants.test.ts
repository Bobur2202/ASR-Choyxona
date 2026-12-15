import { describe, expect, it } from "vitest";
import {
  APP_LOCALES,
  APP_TIMEZONE,
  formatUzsFromTiyin,
  isVenueOpenNow,
  normalizeUzPhone,
  pickLocalizedText,
} from "../src/constants";

describe("@asr/shared constants", () => {
  it("formats tiyin integers into spaced so'm display", () => {
    expect(formatUzsFromTiyin(2_400_000)).toBe("24 000 so'm");
    expect(formatUzsFromTiyin(0)).toBe("0 so'm");
    expect(formatUzsFromTiyin(null)).toBeNull();
  });

  it("exposes supported locales and Tashkent timezone", () => {
    expect(APP_LOCALES).toEqual(["uz", "ru", "en"]);
    expect(APP_TIMEZONE).toBe("Asia/Tashkent");
  });

  it("falls back missing translations to uz", () => {
    expect(
      pickLocalizedText("ru", { uz: "Osh", ru: null, en: "Plov" }),
    ).toBe("Osh");
    expect(
      pickLocalizedText("en", { uz: "Osh", ru: "Плов", en: "Plov" }),
    ).toBe("Plov");
  });

  it("normalizes +998 phone numbers and validates hours", () => {
    expect(normalizeUzPhone("90 123-45-67")).toBe("+998901234567");
    expect(normalizeUzPhone("+998 91 555 00 11")).toBe("+998915550011");
    expect(normalizeUzPhone("+123456")).toBeNull();
    // 10:00 UTC is 15:00 Asia/Tashkent (inside 07:00-23:00)
    expect(
      isVenueOpenNow("07:00", "23:00", "Asia/Tashkent", new Date("2026-12-10T10:00:00Z")),
    ).toBe(true);
    // 20:00 UTC is 01:00 Asia/Tashkent (closed)
    expect(
      isVenueOpenNow("07:00", "23:00", "Asia/Tashkent", new Date("2026-12-10T20:00:00Z")),
    ).toBe(false);
  });
});
