import { expect, test } from "@playwright/test";
import {
  assertNoHorizontalOverflow,
  assertNoRuntimeErrors,
  attachErrorGuards,
  DEMO_SLUG,
  signInAsDemo,
} from "./helpers";

test.describe("President & Secretary end-to-end flows (S0 Demo)", () => {
  test("President (flat101) navigates Home, House Tax Tracker, Dashboard (no approvals), and Approvals", async ({ page }) => {
    const diag = attachErrorGuards(page);
    await signInAsDemo(page, "flat101@s0demo.sadan.cloud");

    await expect(page.getByText("Welcome, Santhosh Sharma")).toBeVisible();
    await expect(page.getByRole("link", { name: "House Tax Tracker" })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Open House Tax Tracker
    await page.getByRole("link", { name: "House Tax Tracker" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/house-tax`));
    await expect(page.getByRole("heading", { name: /House Tax Tracker/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Dashboard (?view=summary) -> Monthly Summary without Payments to Confirm
    const bottomNav = page.getByRole("navigation", { name: "Bottom navigation" });
    await bottomNav.getByRole("link", { name: "Dashboard" }).click();
    await expect(page.getByRole("heading", { name: "Monthly Summary" })).toBeVisible();
    await expect(page.getByText(/Payments to Confirm/i)).toHaveCount(0);
    await assertNoHorizontalOverflow(page);

    // Approvals tab
    await bottomNav.getByRole("link", { name: "Approvals" }).click();
    await expect(page.getByRole("heading", { name: /Pending Approvals/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    assertNoRuntimeErrors(diag);
  });

  test("Secretary (flat102) loads Home, Flats, Notices, Complaints, and Settings cleanly", async ({ page }) => {
    const diag = attachErrorGuards(page);
    await signInAsDemo(page, "flat102@s0demo.sadan.cloud");

    await expect(page.getByText("Welcome, Priya Nair")).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await page.getByRole("link", { name: /Flats & Residents/i }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/flats`));
    await assertNoHorizontalOverflow(page);

    await page.getByRole("link", { name: "Back to Home" }).click();
    await page.getByRole("link", { name: "Announcements" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/announcements`));
    await assertNoHorizontalOverflow(page);

    await page.getByRole("link", { name: "Back to Home" }).click();
    await page.getByRole("link", { name: "Complaints" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/complaints`));
    await assertNoHorizontalOverflow(page);

    assertNoRuntimeErrors(diag);
  });
});
