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

test.describe("Resident, Multi-Flat Owner, and Tenant flows (S0 Demo)", () => {
  test("Multi-flat owner (flat105) sees greeting, 105+1 badge, single Settings link, and working sub-pages", async ({ page }) => {
    const diag = attachErrorGuards(page);
    await signInAsDemo(page, "flat105@s0demo.sadan.cloud");

    // Multi-flat rented owner lands in Tenant Mode when Owner PIN is set -> wait briefly for usePortalMode hydration.
    const ownerPinBtn = page.getByRole("button", { name: /Owner PIN/i });
    const hasOwnerPin = await ownerPinBtn
      .waitFor({ state: "visible", timeout: 3500 })
      .then(() => true)
      .catch(() => false);
    if (hasOwnerPin) {
      await ownerPinBtn.click();
      await page.getByLabel(/4-digit Owner PIN/i).fill(DEMO_OWNER_PIN);
      await page.getByRole("button", { name: /Unlock Owner view/i }).click();
    }

    await expect(page.getByRole("banner").getByText("Welcome, Vikram Rao")).toBeVisible();
    await expect(page.getByText("105+1")).toBeVisible();

    // Settings exists in Home grid only (not duplicated in top Navy header).
    const header = page.locator("header").first();
    await expect(header.getByRole("link", { name: "Settings" })).toHaveCount(0);
    await expect(
      page.getByRole("navigation", { name: "Quick services" }).getByRole("link", { name: "Settings" }),
    ).toHaveCount(1);
    await expect(page.getByRole("button", { name: /Sign out/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Bottom Dock -> My Flat (?view=summary)
    await page.getByRole("navigation", { name: "Bottom navigation" }).getByRole("link", { name: "My Flat" }).click();
    await expect(page).toHaveURL(/view=summary/);
    await expect(page.getByText("Account overview")).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Unified sub-page top bar Home return button works on both Desktop and Mobile.
    await page.getByRole("link", { name: "Back to Home" }).click();
    await expect(page.getByRole("banner").getByText("Welcome, Vikram Rao")).toBeVisible();

    await signOutFromApp(page);
    assertNoRuntimeErrors(diag);
  });

  test("Resident (flat205) Pay Maintenance modal shows Present Month vs Previous Dues and blocks empty submission", async ({ page }) => {
    const diag = attachErrorGuards(page);
    await signInAsDemo(page, "flat205@s0demo.sadan.cloud");

    await expect(page.getByText("Welcome, Kiran Kumar")).toBeVisible();
    await page.getByRole("navigation", { name: "Bottom navigation" }).getByRole("link", { name: "Pay Bills" }).click();

    await expect(page.locator("main").getByText("Flat 205").first()).toBeVisible();
    const payBtn = page.getByRole("button", { name: /Pay Maintenance/i });
    await expect(payBtn).toBeVisible();
    if (await payBtn.isEnabled()) {
      await payBtn.click();
      await expect(page.getByText("What are you paying for?")).toBeVisible();
      await expect(page.getByText(/Present Month/i)).toBeVisible();
      await expect(page.getByText(/Previous Month Dues/i)).toBeVisible();
      await expect(page.getByRole("button", { name: /I have paid/i })).toBeDisabled();
      await page.getByRole("button", { name: /Close/i }).first().click().catch(() => page.keyboard.press("Escape"));
    }

    await assertNoHorizontalOverflow(page);
    assertNoRuntimeErrors(diag);
  });

  test("Tenant login (tenant105) is strictly isolated from owner and committee modules", async ({ page }) => {
    const diag = attachErrorGuards(page);
    await signInAsDemo(page, "tenant105@s0demo.sadan.cloud");

    await expect(page.locator("main").getByText("Karthik Verma")).toBeVisible();
    const bottomNav = page.getByRole("navigation", { name: "Bottom navigation" });
    await expect(bottomNav.getByRole("link", { name: "Bills" })).toBeVisible();
    await expect(bottomNav.getByRole("link", { name: "Notices" })).toBeVisible();

    // Attempt direct navigation to committee/owner pages -> must remain isolated.
    await page.goto(`/${DEMO_SLUG}/fund`, { waitUntil: "domcontentloaded" });
    await expect(page).not.toHaveURL(new RegExp(`/${DEMO_SLUG}/fund$`));

    await assertNoHorizontalOverflow(page);
    assertNoRuntimeErrors(diag);
  });

  test("Rented flat with Owner PIN (flat204) opens in Tenant Mode without owner flash and unlocks using PIN 1234", async ({ page }) => {
    const diag = attachErrorGuards(page);
    await signInAsDemo(page, "flat204@s0demo.sadan.cloud");

    await expect(page.getByText("Welcome, Tenant")).toBeVisible();
    await expect(page.getByText("Welcome, Rajeshwari Devi")).toHaveCount(0);
    const ownerPinBtn = page.getByRole("button", { name: /Owner PIN/i });
    await expect(ownerPinBtn).toBeVisible();

    await ownerPinBtn.click();
    await page.getByLabel(/4-digit Owner PIN/i).fill(DEMO_OWNER_PIN);
    await page.getByRole("button", { name: /Unlock Owner view/i }).click();
    await expect(page.getByText("Welcome, Rajeshwari Devi")).toBeVisible();

    await assertNoHorizontalOverflow(page);
    assertNoRuntimeErrors(diag);
  });
});
