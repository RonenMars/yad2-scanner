import { expect, test } from "@playwright/test";

/**
 * E2E tests for /admin/settings.
 *
 * Prerequisites:
 *   - DATABASE_URL set in env (Neon connection string)
 *   - Dev server running: `npm run dev`
 *
 * Run: npx playwright test e2e/admin-settings.spec.ts
 */

test.describe("/admin/settings", () => {
  test("page loads and shows all fields", async ({ page }) => {
    await page.goto("/admin/settings");

    await expect(page.getByText("הגדרות סריקה")).toBeVisible();
    await expect(page.getByText("טווח מחיר")).toBeVisible();
    await expect(page.getByText("חדרים")).toBeVisible();
    await expect(page.getByText("קוד אזור")).toBeVisible();
    await expect(page.getByText("שעות שקט")).toBeVisible();
    await expect(page.getByText("מרווח סריקה")).toBeVisible();
    await expect(page.getByRole("button", { name: "שמירה" })).toBeVisible();
  });

  test("form has rtl direction", async ({ page }) => {
    await page.goto("/admin/settings");

    // The root html element has dir="rtl" (set in RootLayout)
    const dir = await page.locator("html").getAttribute("dir");
    expect(dir).toBe("rtl");
  });

  test("saves and shows confirmation", async ({ page }) => {
    await page.goto("/admin/settings");

    // Find the priceMax input — it's the second number input in the price row.
    // Both inputs are dir="ltr" number type; identify by current value vicinity.
    const priceMaxInput = page.locator('input[type="number"]').nth(1);
    await priceMaxInput.fill("10000");

    await page.getByRole("button", { name: "שמירה" }).click();

    await expect(page.getByRole("button", { name: "נשמר ✓" })).toBeVisible({
      timeout: 5000,
    });
  });

  test("saved value persists after reload", async ({ page }) => {
    await page.goto("/admin/settings");

    const priceMaxInput = page.locator('input[type="number"]').nth(1);
    await priceMaxInput.fill("10500");
    await page.getByRole("button", { name: "שמירה" }).click();
    await expect(page.getByRole("button", { name: "נשמר ✓" })).toBeVisible({
      timeout: 5000,
    });

    await page.reload();

    await expect(page.locator('input[type="number"]').nth(1)).toHaveValue("10500");
  });

  test("nav הגדרות link points to /admin/settings", async ({ page }) => {
    await page.goto("/listings");

    const link = page.getByRole("link", { name: "הגדרות" });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", "/admin/settings");
  });
});
