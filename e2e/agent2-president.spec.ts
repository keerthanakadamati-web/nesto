import { expect, test } from "@playwright/test";
import {
  assertNoHorizontalOverflow,
  assertNoRuntimeErrors,
  attachErrorGuards,
  DEMO_SLUG,
  signInAsDemo,
  signOutFromApp,
} from "./helpers";

test.describe("Agent 2 — President (flat101) QA flows (S0 Demo)", () => {
  test("President (flat101) verifies Home, House Tax Tracker, Dashboard, Approvals, Finances, Maintenance, Settings, and Sign out", async ({
    page,
  }) => {
    const diag = attachErrorGuards(page);
    await signInAsDemo(page, "flat101@s0demo.sadan.cloud");

    // 1. Home: greeting, single Settings link in Home grid (not header), notifications bell & Sign out
    const header = page.locator("header").first();
    await expect(header.getByText("Welcome, Santhosh Sharma")).toBeVisible();
    await expect(header.getByRole("link", { name: /Settings/i })).toHaveCount(0);
    await expect(header.getByRole("button", { name: /Settings/i })).toHaveCount(0);

    const quickServices = page.getByRole("navigation", { name: "Quick services" });
    await expect(quickServices.getByRole("link", { name: "My House Tax" })).toBeVisible();
    await expect(quickServices.getByRole("link", { name: "My Receipts" })).toBeVisible();
    await expect(quickServices.getByRole("link", { name: "Society Care" })).toBeVisible();
    await expect(quickServices.getByRole("link", { name: "Equipment & AMC" })).toBeVisible();
    await expect(quickServices.getByRole("link", { name: /^Settings$/i })).toHaveCount(1);
    await expect(quickServices.getByRole("link", { name: /^Settings$/i })).toBeVisible();

    const bellBtn = header.getByRole("button", { name: /^Notifications/i });
    await expect(bellBtn).toBeVisible();
    await bellBtn.click();
    await expect(page.getByText("Notifications", { exact: true })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByText("Notifications", { exact: true })).toHaveCount(0);

    await expect(header.getByRole("button", { name: /Sign out/i })).toHaveCount(0);
    await assertNoHorizontalOverflow(page);

    // 2. House Tax Tracker (/sadan-demo/house-tax): filters All / Not Paid / Paid + Export CSV
    await quickServices.getByRole("link", { name: "House Tax Tracker" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/house-tax`));
    await expect(page.getByRole("heading", { name: /House Tax Tracker/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /House Tax Status/i })).toBeVisible();

    const filterGroup = page.getByRole("group", { name: "Filter house tax status" });
    const allFilter = filterGroup.getByRole("button", { name: /^All\s*\(/i });
    const notPaidFilter = filterGroup.getByRole("button", { name: /^Not Paid\s*\(/i });
    const paidFilter = filterGroup.getByRole("button", { name: /^Paid\s*\(/i });
    await expect(allFilter).toBeVisible();
    await expect(notPaidFilter).toBeVisible();
    await expect(paidFilter).toBeVisible();

    await notPaidFilter.click();
    await paidFilter.click();
    await allFilter.click();

    const exportCsvBtn = page.getByRole("button", { name: /Export CSV/i });
    await expect(exportCsvBtn).toBeVisible();
    const downloadPromise = page.waitForEvent("download");
    await exportCsvBtn.click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^House-Tax-Status-.*\.csv$/i);
    await assertNoHorizontalOverflow(page);

    // 3. Dashboard (?view=summary): Monthly Summary, NO Payments to Confirm
    const bottomNav = page.getByRole("navigation", { name: "Bottom navigation" });
    await bottomNav.getByRole("link", { name: "Dashboard" }).click();
    await expect(page).toHaveURL(/view=summary/);
    await expect(page.getByRole("heading", { name: "Monthly Summary" })).toBeVisible();
    await expect(page.getByText(/Payments to Confirm/i)).toHaveCount(0);
    await assertNoHorizontalOverflow(page);

    // 4. Approvals tab: Pending Approvals
    await bottomNav.getByRole("link", { name: "Approvals" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/approvals`));
    await expect(page.getByRole("heading", { name: /Pending Approvals/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // 5. Finances (/sadan-demo/fund): Corpus Fund
    await page.getByRole("link", { name: "Back to Home" }).click();
    await expect(page.locator("header").first().getByText("Welcome, Santhosh Sharma")).toBeVisible();
    await quickServices.getByRole("link", { name: "Finances" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/fund`));
    await expect(page.getByRole("heading", { name: "Corpus Fund" })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // 6. Maintenance (/sadan-demo/maintenance)
    await bottomNav.getByRole("link", { name: "Maintenance" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/maintenance`));
    await expect(page.getByRole("heading", { name: /^Maintenance$/i })).toBeVisible();
    await expect(page.getByText("Monthly bills")).toBeVisible();
    await expect(page.getByRole("paragraph").filter({ hasText: /^Outstanding$/ })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // 7. Settings (/sadan-demo/settings)
    await page.getByRole("link", { name: "Back to Home" }).click();
    await expect(page.locator("header").first().getByText("Welcome, Santhosh Sharma")).toBeVisible();
    await quickServices.getByRole("link", { name: /^Settings$/i }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/settings`));
    await expect(page.getByRole("heading", { name: /^Settings$/i })).toBeVisible();
    await expect(page.getByRole("heading", { name: /My profile/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // 8. Back to Home + clean Sign out
    await page.getByRole("link", { name: "Back to Home" }).click();
    await expect(page.locator("header").first().getByText("Welcome, Santhosh Sharma")).toBeVisible();
    await signOutFromApp(page);

    assertNoRuntimeErrors(diag);
  });
});
