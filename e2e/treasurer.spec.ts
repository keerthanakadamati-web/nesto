import { expect, test } from "@playwright/test";
import {
  assertNoHorizontalOverflow,
  assertNoRuntimeErrors,
  attachErrorGuards,
  DEMO_SLUG,
  signInAsDemo,
} from "./helpers";

test.describe("Treasurer end-to-end flows (S0 Demo)", () => {
  test("Treasurer (flat103) Dashboard hides approval cards and Approvals hosts payment confirmation queue", async ({ page }) => {
    const diag = attachErrorGuards(page);
    await signInAsDemo(page, "flat103@s0demo.sadan.cloud");

    await expect(page.getByText("Welcome, Suresh Reddy")).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Open Dashboard (?view=summary) -> Monthly Summary renders cleanly WITHOUT Payments to Confirm.
    const bottomNav = page.getByRole("navigation", { name: "Bottom navigation" });
    await bottomNav.getByRole("link", { name: "Dashboard" }).click();
    await expect(page).toHaveURL(/view=summary/);
    await expect(page.getByRole("heading", { name: "Monthly Summary" })).toBeVisible();
    await expect(page.getByText(/Payments to Confirm/i)).toHaveCount(0);
    await assertNoHorizontalOverflow(page);

    // Open Approvals -> Payments waiting for confirmation live here.
    await bottomNav.getByRole("link", { name: "Approvals" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/approvals`));
    await expect(page.getByRole("heading", { name: /Pending Approvals/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Open Finances -> Corpus Fund card renders cleanly.
    await page.getByRole("link", { name: "Back to Home" }).click();
    await page.getByRole("link", { name: "Finances" }).click();
    await expect(page.getByText(/Corpus Fund/i).first()).toBeVisible();
    await assertNoHorizontalOverflow(page);

    assertNoRuntimeErrors(diag);
  });
});
