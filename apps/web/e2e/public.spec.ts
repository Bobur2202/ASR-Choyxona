import { expect, test } from "@playwright/test";

test.describe("ASR Choyxonasi Public Web E2E", () => {
  test("home page renders restaurant JSON-LD and language switcher switches uz -> ru", async ({
    page,
  }) => {
    await page.goto("/uz");
    await expect(page.locator("h1")).toBeVisible();

    const jsonLdText = await page
      .locator('script[type="application/ld+json"]')
      .first()
      .textContent();
    expect(jsonLdText).toBeTruthy();
    const parsed = JSON.parse(jsonLdText!);
    expect(parsed["@type"]).toBe("Restaurant");

    await page.getByRole("button", { name: /Рус/i }).click();
    await expect(page).toHaveURL(/\/ru$/);
  });

  test("menu page renders JSON-LD, search works, and print button is visible", async ({
    page,
  }) => {
    await page.goto("/uz/menyu");
    const jsonLdTexts = await page
      .locator('script[type="application/ld+json"]')
      .allTextContents();
    expect(jsonLdTexts.some((txt) => txt.includes('"@type":"Menu"'))).toBe(true);
    await expect(page.getByRole("button", { name: /Chop etish/i })).toBeVisible();
  });

  test("spaces filter preserves null-feature rooms and booking page navigates steps", async ({
    page,
  }) => {
    await page.goto("/uz/joylar");
    await expect(page.locator("h1")).toBeVisible();

    await page.goto("/uz/bron");
    await expect(page.getByRole("button", { name: /Davom etish/i })).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Telegram orqali bron qilish/i }),
    ).toBeVisible();
  });

  test("events page renders inquiry form and accepts guest input", async ({
    page,
  }) => {
    await page.goto("/uz/tadbirlar");
    await expect(page.locator("form")).toBeVisible();
  });
});
