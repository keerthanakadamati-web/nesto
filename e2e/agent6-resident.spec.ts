import { expect, test } from "@playwright/test";
import {
  assertNoHorizontalOverflow,
  assertNoRuntimeErrors,
  attachErrorGuards,
  DEMO_SLUG,
  signInAsDemo,
  signOutFromApp,
} from "./helpers";

const RESIDENT_EMAIL = "flat205@s0demo.sadan.cloud";

test.describe("Agent 6 — Resident Role QA (flat205 / Kiran Kumar)", () => {
  test("Home, Pay Bills -> Maintenance & Receipts, and Pay Maintenance modal", async ({ page }) => {
    const diag = attachErrorGuards(page);
    await signInAsDemo(page, RESIDENT_EMAIL);

    // Home greeting & resident-only quick services
    await expect(page.getByRole("banner").getByText("Welcome, Kiran Kumar")).toBeVisible();
    await expect(page.locator("header").first().getByRole("button", { name: /Sign out/i })).toHaveCount(0);

    const quickNav = page.getByRole("navigation", { name: "Quick services" });
    await expect(quickNav.getByRole("link", { name: "House Tax" })).toBeVisible();
    await expect(quickNav.getByRole("link", { name: "Managing Committee" })).toBeVisible();
    await expect(quickNav.getByRole("link", { name: "Society Care" })).toBeVisible();
    await expect(quickNav.getByRole("link", { name: "Equipment & AMC" })).toBeVisible();
    await expect(quickNav.getByRole("link", { name: "My Daily Expenses" })).toBeVisible();
    await expect(quickNav.getByRole("link", { name: "Complaints" })).toBeVisible();
    await expect(quickNav.getByRole("link", { name: "Polls & Voting" })).toBeVisible();
    await expect(quickNav.getByRole("link", { name: "Settings" })).toBeVisible();
    await expect(quickNav.getByRole("link", { name: "Finances" })).toHaveCount(0);
    await expect(quickNav.getByRole("link", { name: "Flats & Residents" })).toHaveCount(0);
    await assertNoHorizontalOverflow(page);

    // Bottom Dock -> Pay Bills -> Maintenance & Receipts (Flat 205)
    await page
      .getByRole("navigation", { name: "Bottom navigation" })
      .getByRole("link", { name: "Pay Bills" })
      .click();

    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/my-maintenance`));
    await expect(page.getByRole("heading", { name: "Maintenance & Receipts" })).toBeVisible();
    await expect(page.locator("main").getByText("Flat 205").first()).toBeVisible();
    await expect(page.getByText("Payment history")).toBeVisible();
    await expect(page.getByText("My flats", { exact: true })).toHaveCount(0);
    await expect(page.getByText("House Tax Reminders", { exact: true })).toHaveCount(0);
    await expect(page.locator("main").getByRole("button", { name: "Screenshot", exact: true })).toHaveCount(0);
    await expect(page.locator("main").getByRole("button", { name: "Receipt", exact: true })).toHaveCount(0);
    await assertNoHorizontalOverflow(page);

    // Pay Maintenance modal validation (Present Month, Previous Month Dues, disabled submit when empty)
    const payBtn = page.getByRole("button", { name: /Pay Maintenance/i });
    const waitNotice = page.getByText(/Nothing due right now|Waiting for committee confirmation/i);
    await expect(payBtn.or(waitNotice).first()).toBeVisible();

    if (await payBtn.isVisible().catch(() => false)) {
      await expect(payBtn).toBeEnabled();
      await payBtn.click();

      await expect(page.getByRole("heading", { name: /Pay maintenance/i })).toBeVisible();
      await expect(page.getByText("What are you paying for?")).toBeVisible();
      await expect(page.getByText(/Present Month/i)).toBeVisible();
      await expect(page.getByText(/Previous Month Dues/i)).toBeVisible();

      const submitBtn = page.getByRole("button", { name: /I have paid/i });
      await expect(submitBtn).toBeVisible();
      await expect(submitBtn).toBeDisabled();

      // Close modal cleanly
      const closeBtn = page.getByRole("button", { name: /Close/i }).first();
      if (await closeBtn.isVisible().catch(() => false)) {
        await closeBtn.click();
      } else {
        await page.keyboard.press("Escape");
      }
      await expect(page.getByText("What are you paying for?")).toHaveCount(0);
    }

    await page.getByRole("link", { name: "Back to Home" }).click();
    await expect(page.getByRole("banner").getByText("Welcome, Kiran Kumar")).toBeVisible();

    await signOutFromApp(page);
    assertNoRuntimeErrors(diag);
  });

  test("My Daily Expenses, Complaints, Polls, and Settings sub-pages load cleanly", async ({ page }) => {
    const diag = attachErrorGuards(page);
    await signInAsDemo(page, RESIDENT_EMAIL);
    await expect(page.getByRole("banner").getByText("Welcome, Kiran Kumar")).toBeVisible();

    const quickNav = page.getByRole("navigation", { name: "Quick services" });

    // 0. My Flat summary (?view=summary) stays focused with Flat Identity card (no repeated Welcome, no CommitteeBoard)
    await page
      .getByRole("navigation", { name: "Bottom navigation" })
      .getByRole("link", { name: "My Flat" })
      .click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/my-flat.*view=summary`));
    await expect(page.getByText(/My Residence/i)).toBeVisible();
    await expect(page.locator("main").getByText("Welcome, Kiran Kumar")).toHaveCount(0);
    await expect(page.locator("main").getByText("My Daily Expenses")).toHaveCount(0);
    await expect(page.locator("main").getByText("Latest announcement")).toHaveCount(0);
    await expect(page.locator("main").getByText("House Tax Tracker")).toHaveCount(0);
    await expect(page.locator("main").getByText("Elected Managing Committee")).toHaveCount(0);
    await page.getByRole("link", { name: "Back to Home" }).click();
    await expect(page.getByRole("banner").getByText("Welcome, Kiran Kumar")).toBeVisible();

    // 0b. House Tax (/sadan-demo/house-tax) opens cleanly via its own tile
    await quickNav.getByRole("link", { name: "House Tax" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/house-tax`));
    await expect(page.getByRole("heading", { name: "House Tax", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "House Tax Reminders", exact: true })).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await page.getByRole("link", { name: "Back to Home" }).click();
    await expect(page.getByRole("banner").getByText("Welcome, Kiran Kumar")).toBeVisible();

    // 0c. Receipts (/sadan-demo/my-payments) shows Monthly Receipts cleanly without Pay Maintenance card
    await quickNav.getByRole("link", { name: "My Payments" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/my-payments`));
    await expect(page.getByText("Monthly Receipts", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /Pay Maintenance/i })).toHaveCount(0);
    await assertNoHorizontalOverflow(page);
    await page.getByRole("link", { name: "Back to Home" }).click();
    await expect(page.getByRole("banner").getByText("Welcome, Kiran Kumar")).toBeVisible();

    // 0d. Managing Committee (/sadan-demo/committee) opens via Design 1 Home tile
    await quickNav.getByRole("link", { name: "Managing Committee" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/committee`));
    await expect(page.getByRole("heading", { name: "Managing Committee", exact: true })).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await page.getByRole("link", { name: "Back to Home" }).click();
    await expect(page.getByRole("banner").getByText("Welcome, Kiran Kumar")).toBeVisible();

    // 0e. Care (/directory) and Equipment (/equipment) load as separate views without combined HelpTabs bar
    await quickNav.getByRole("link", { name: "Equipment & AMC" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/equipment`));
    await expect(page.getByRole("navigation", { name: "Society Care" })).toHaveCount(0);
    await assertNoHorizontalOverflow(page);
    await page.getByRole("link", { name: "Back to Home" }).click();
    await expect(page.getByRole("banner").getByText("Welcome, Kiran Kumar")).toBeVisible();

    // 1. My Daily Expenses (/sadan-demo/daily-expenses)
    await quickNav.getByRole("link", { name: "My Daily Expenses" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/daily-expenses`));
    await expect(page.getByRole("heading", { name: "My Daily Expenses" })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Quick add daily expense/i })).toBeVisible();
    await expect(page.getByText("Monthly budget", { exact: true })).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await page.getByRole("link", { name: "Back to Home" }).click();
    await expect(page.getByRole("banner").getByText("Welcome, Kiran Kumar")).toBeVisible();

    // 2. Complaints (/sadan-demo/complaints)
    await quickNav.getByRole("link", { name: "Complaints" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/complaints`));
    await expect(page.getByRole("heading", { name: "Complaints" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Submit complaint/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await page.getByRole("link", { name: "Back to Home" }).click();
    await expect(page.getByRole("banner").getByText("Welcome, Kiran Kumar")).toBeVisible();

    // 3. Polls (/sadan-demo/polls)
    await quickNav.getByRole("link", { name: "Polls & Voting" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/polls`));
    await expect(page.getByRole("heading", { name: "Polls & Voting" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Open polls" })).toBeVisible();
    await expect(page.getByRole("button", { name: /New poll/i })).toHaveCount(0);
    await assertNoHorizontalOverflow(page);
    await page.getByRole("link", { name: "Back to Home" }).click();
    await expect(page.getByRole("banner").getByText("Welcome, Kiran Kumar")).toBeVisible();

    // 4. Settings (/sadan-demo/profile)
    await quickNav.getByRole("link", { name: "Settings" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/profile`));
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await expect(page.getByText("My profile")).toBeVisible();
    await expect(page.locator("main").getByText("Kiran Kumar").first()).toBeVisible();
    await expect(page.locator("main").getByText(RESIDENT_EMAIL)).toBeVisible();
    await expect(page.locator("main").getByText("205").first()).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await page.getByRole("link", { name: "Back to Home" }).click();
    await expect(page.getByRole("banner").getByText("Welcome, Kiran Kumar")).toBeVisible();

    await signOutFromApp(page);
    assertNoRuntimeErrors(diag);
  });

  test("Resident is blocked and isolated from committee-only routes", async ({ page }) => {
    const diag = attachErrorGuards(page);
    await signInAsDemo(page, RESIDENT_EMAIL);
    await expect(page.getByRole("banner").getByText("Welcome, Kiran Kumar")).toBeVisible();

    // Direct navigation to /fund must redirect away and never show Corpus Fund data
    await page.goto(`/${DEMO_SLUG}/fund`, { waitUntil: "domcontentloaded" });
    await expect(page).not.toHaveURL(new RegExp(`/${DEMO_SLUG}/fund$`));
    await expect(page.getByRole("heading", { name: "Corpus Fund" })).toHaveCount(0);
    await assertNoHorizontalOverflow(page);

    // Direct navigation to /expenses must redirect away
    await page.goto(`/${DEMO_SLUG}/expenses`, { waitUntil: "domcontentloaded" });
    await expect(page).not.toHaveURL(new RegExp(`/${DEMO_SLUG}/expenses$`));
    await assertNoHorizontalOverflow(page);

    // Direct navigation to /settings (committee settings) must redirect away
    await page.goto(`/${DEMO_SLUG}/settings`, { waitUntil: "domcontentloaded" });
    await expect(page).not.toHaveURL(new RegExp(`/${DEMO_SLUG}/settings$`));
    await assertNoHorizontalOverflow(page);

    // Direct navigation to /approvals must block access
    await page.goto(`/${DEMO_SLUG}/approvals`, { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/Administrative access is required/i)).toBeVisible();
    await assertNoHorizontalOverflow(page);

    assertNoRuntimeErrors(diag);
  });
});
