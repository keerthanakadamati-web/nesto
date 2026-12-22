import { expect, test } from "@playwright/test";
import {
  assertNoHorizontalOverflow,
  assertNoRuntimeErrors,
  attachErrorGuards,
  DEMO_SLUG,
  signInAsDemo,
} from "./helpers";

test.describe("Agent 4 — Treasurer Role QA (S0 Demo: Suresh Reddy / flat103)", () => {
  test("Home, Dashboard (?view=summary), Approvals, Finances (Corpus Fund / Money In / Money Out), Documents, and Back to Home", async ({
    page,
  }) => {
    const diag = attachErrorGuards(page);

    // 1. Sign in as Treasurer (flat103) and verify Home
    await signInAsDemo(page, "flat103@s0demo.sadan.cloud");
    await expect(page.getByText("Welcome, Suresh Reddy")).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // 2. Dashboard (?view=summary) -> Monthly Summary WITHOUT Payments to Confirm
    const bottomNav = page.getByRole("navigation", { name: "Bottom navigation" });
    await bottomNav.getByRole("link", { name: "Dashboard" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/dashboard\\?view=summary`));
    await expect(page.getByRole("heading", { name: "Monthly Summary" })).toBeVisible();
    await expect(page.getByText(/Payments to Confirm/i)).toHaveCount(0);
    await assertNoHorizontalOverflow(page);

    // 3. Approvals tab (/sadan-demo/approvals) -> Pending Approvals / payment confirmations
    await bottomNav.getByRole("link", { name: "Approvals" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/approvals`));
    await expect(page.getByRole("heading", { name: /Pending Approvals/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // 4. Back to Home -> Finances (/sadan-demo/fund) -> Corpus Fund, Money In, Money Out tabs
    await page.getByRole("link", { name: "Back to Home" }).click();
    await expect(page.getByText("Welcome, Suresh Reddy")).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await page.getByRole("link", { name: "Finances" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/fund`));
    await expect(page.getByText(/Corpus Fund/i).first()).toBeVisible();

    const financeTabs = page.getByRole("navigation", { name: "Finances" });
    await expect(financeTabs).toBeVisible();
    await expect(financeTabs.getByRole("link", { name: /Fund & Balance/i })).toBeVisible();
    await expect(financeTabs.getByRole("link", { name: /Money In/i })).toBeVisible();
    await expect(financeTabs.getByRole("link", { name: /Money Out/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Switch to Money In (/sadan-demo/payments)
    await financeTabs.getByRole("link", { name: /Money In/i }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/payments`));
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Switch to Money Out (/sadan-demo/expenses)
    await financeTabs.getByRole("link", { name: /Money Out/i }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/expenses`));
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // 5. Back to Home -> Documents (/sadan-demo/documents) -> Back to Home
    await page.getByRole("link", { name: "Back to Home" }).click();
    await expect(page.getByText("Welcome, Suresh Reddy")).toBeVisible();

    await page.getByRole("link", { name: "Documents" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/documents`));
    await expect(page.getByRole("heading", { name: "Documents", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Society & service documents/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Return to Home via Back to Home
    await page.getByRole("link", { name: "Back to Home" }).click();
    await expect(page.getByText("Welcome, Suresh Reddy")).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // 6. Reports route (/sadan-demo/reports) renders Monthly Summary & CA Audit & Monthly Reports cleanly
    await page.goto(`/${DEMO_SLUG}/reports`, { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/reports`));
    await expect(page.getByRole("heading", { name: "Monthly Summary" })).toBeVisible();
    const caAuditBtn = page.getByRole("button", { name: /CA Audit & Monthly Reports/i });
    await expect(caAuditBtn).toBeVisible();
    await caAuditBtn.click();
    await assertNoHorizontalOverflow(page);

    // Final Back to Home check
    await page.getByRole("link", { name: "Back to Home" }).click();
    await expect(page.getByText("Welcome, Suresh Reddy")).toBeVisible();
    await assertNoHorizontalOverflow(page);

    assertNoRuntimeErrors(diag);
  });
});
