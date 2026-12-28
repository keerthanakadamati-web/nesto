import { expect, test } from "@playwright/test";
import {
  assertNoHorizontalOverflow,
  assertNoRuntimeErrors,
  attachErrorGuards,
  DEMO_OWNER_PIN,
  DEMO_SLUG,
  signInAsDemo,
  signOutFromApp,
} from "./helpers";

test.describe("Agent 5: Multi-Flat Owner (flat105 - Vikram Rao) QA (S0 Demo)", () => {
  test("Vikram Rao unlocks Owner view, verifies Home badges/links, My Flat summary, Flat 105/202 switcher, My Daily Expenses, Back to Home, and Sign out", async ({
    page,
  }) => {
    const diag = attachErrorGuards(page);
    await signInAsDemo(page, "flat105@s0demo.sadan.cloud");

    // Multi-flat rented owner lands in Tenant Mode when Owner PIN is set -> wait briefly for usePortalMode hydration.
    const ownerPinBtn = page.getByRole("button", { name: /Owner PIN/i });
    const hasOwnerPin = await ownerPinBtn
      .waitFor({ state: "visible", timeout: 4000 })
      .then(() => true)
      .catch(() => false);
    if (hasOwnerPin) {
      await ownerPinBtn.click();
      await page.getByLabel(/4-digit Owner PIN/i).fill(DEMO_OWNER_PIN);
      await page.getByRole("button", { name: /Unlock Owner view/i }).click();
    }

    // Home banner: Welcome, Vikram Rao + 105+1 badge
    const banner = page.getByRole("banner");
    await expect(banner.getByText("Welcome, Vikram Rao")).toBeVisible();
    await expect(banner.getByText("105+1")).toBeVisible();

    // Single Settings link in Quick services (0 in header) + Sign out visible
    const header = page.locator("header").first();
    await expect(header.getByRole("link", { name: "Settings" })).toHaveCount(0);
    await expect(
      page.getByRole("navigation", { name: "Quick services" }).getByRole("link", { name: "Settings" }),
    ).toHaveCount(1);
    await expect(header.getByRole("button", { name: /Sign out/i })).toHaveCount(0);
    await assertNoHorizontalOverflow(page);

    // Bottom Nav -> My Flat (?view=summary) -> Flat Identity Strip & Per-Flat Status Cards (no repeated Welcome)
    const bottomNav = page.getByRole("navigation", { name: "Bottom navigation" });
    await bottomNav.getByRole("link", { name: "My Flat" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/my-flat.*view=summary`));
    await expect(page.getByText(/My Flats Overview/i)).toBeVisible();
    await expect(page.locator("main").getByText("Welcome, Vikram Rao")).toHaveCount(0);
    await expect(page.getByText("Total flats: 2")).toBeVisible();
    await expect(page.locator("main").getByText("Flat 105", { exact: true })).toBeVisible();
    await expect(page.locator("main").getByText("Flat 202", { exact: true })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Bottom Nav -> Pay Bills -> Compact Flat 105 / 202 pill switcher without "My flats" box or Screenshot/Receipt buttons
    await bottomNav.getByRole("link", { name: "Pay Bills" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/my-maintenance`));
    await expect(page.getByText("My flats", { exact: true })).toHaveCount(0);
    await expect(page.getByText("House Tax Reminders", { exact: true })).toHaveCount(0);

    const flat105Btn = page.getByRole("button", { name: "Flat 105", exact: true });
    const flat202Btn = page.getByRole("button", { name: "Flat 202", exact: true });
    await expect(flat105Btn).toBeVisible();
    await expect(flat202Btn).toBeVisible();

    const activeFlatTitle = page.locator("main section p.text-3xl");
    await flat202Btn.click();
    await expect(activeFlatTitle).toHaveText("Flat 202");
    await flat105Btn.click();
    await expect(activeFlatTitle).toHaveText("Flat 105");
    await assertNoHorizontalOverflow(page);

    // Back to Home from sub-page header
    await page.getByRole("link", { name: "Back to Home" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/my-flat`));
    await expect(page.getByRole("banner").getByText("Welcome, Vikram Rao")).toBeVisible();

    // Quick services -> My Daily Expenses (/sadan-demo/daily-expenses)
    await page
      .getByRole("navigation", { name: "Quick services" })
      .getByRole("link", { name: "My Daily Expenses" })
      .click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/daily-expenses`));
    await expect(page.getByRole("heading", { name: "My Daily Expenses" })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Back to Home -> verify Multi-Flat Tenant Mode flat picker (Flat 105 / Flat 202) -> unlock via Owner PIN
    await page.getByRole("link", { name: "Back to Home" }).click();
    await expect(page.getByRole("banner").getByText("Welcome, Vikram Rao")).toBeVisible();

    await page.getByRole("button", { name: /Tenant View/i }).click();
    await expect(page.getByRole("heading", { name: /Choose flat for Tenant Mode/i })).toBeVisible();
    await page.getByRole("button", { name: /Flat 202/i }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/my-maintenance$`));
    await expect(page.getByText("Welcome, Tenant")).toBeVisible();
    await expect(page.locator("main").getByText("Flat 202", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Flat 105", exact: true })).toHaveCount(0);

    await page.getByRole("button", { name: /Owner PIN/i }).click();
    await page.getByLabel(/4-digit Owner PIN/i).fill(DEMO_OWNER_PIN);
    await page.getByRole("button", { name: /Unlock Owner view/i }).click();
    await expect(page.getByRole("banner").getByText("Welcome, Vikram Rao")).toBeVisible();

    await signOutFromApp(page);
    assertNoRuntimeErrors(diag);
  });
});
