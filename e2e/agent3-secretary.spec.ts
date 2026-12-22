import { expect, test, type Page } from "@playwright/test";
import {
  assertNoHorizontalOverflow,
  assertNoRuntimeErrors,
  attachErrorGuards,
  DEMO_SLUG,
  signInAsDemo,
} from "./helpers";

async function expectHome(page: Page) {
  await expect(page.getByRole("banner").getByText("Welcome, Priya Nair")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Quick services" })).toBeVisible();
}

async function returnHome(page: Page) {
  await page.getByRole("link", { name: "Back to Home" }).click();
  await expectHome(page);
  await assertNoHorizontalOverflow(page);
}

test.describe("Agent 3: Secretary Role QA (Priya Nair - flat102)", () => {
  test("Priya Nair navigates Home, all Quick Services, Dashboard (?view=summary), Approvals, and Back to Home cleanly", async ({
    page,
  }) => {
    const diag = attachErrorGuards(page);
    await signInAsDemo(page, "flat102@s0demo.sadan.cloud");

    // 1. Home verification: greeting + single Settings link (Quick services only, not duplicated in top header)
    await expectHome(page);
    const header = page.locator("header").first();
    await expect(header.getByRole("link", { name: "Settings" })).toHaveCount(0);
    const quickServices = page.getByRole("navigation", { name: "Quick services" });
    await expect(quickServices.getByRole("link", { name: "Settings" })).toHaveCount(1);
    await assertNoHorizontalOverflow(page);

    // 2. Flats & Residents (/sadan-demo/flats) -> flat list visible
    await quickServices.getByRole("link", { name: /Flats & Residents/i }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/flats`));
    await expect(page.getByRole("heading", { name: /Flats & Residents/i })).toBeVisible();
    await expect(page.locator("main").getByText(/\b101\b/).first()).toBeVisible();
    await expect(page.locator("main").getByText(/\b102\b/).first()).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await returnHome(page);

    // 3. Notices (/sadan-demo/announcements)
    await quickServices.getByRole("link", { name: /Announcements/i }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/announcements`));
    await expect(page.getByRole("heading", { name: /^Announcements$/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await returnHome(page);

    // 4. Complaints (/sadan-demo/complaints)
    await quickServices.getByRole("link", { name: /Complaints/i }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/complaints`));
    await expect(page.getByRole("heading", { name: /^Complaints$/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await returnHome(page);

    // 5. Documents (/sadan-demo/documents)
    await quickServices.getByRole("link", { name: /Documents/i }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/documents`));
    await expect(page.getByRole("heading", { name: /^Documents$/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await returnHome(page);

    // 6. Society Care (/sadan-demo/directory)
    await quickServices.getByRole("link", { name: /Society Care/i }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/directory`));
    await expect(page.locator("main").getByText(/Society Care/i).first()).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /Emergency & Vendor Directory/i }),
    ).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await returnHome(page);

    // 7. Polls (/sadan-demo/polls)
    await quickServices.getByRole("link", { name: /Polls & Voting/i }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/polls`));
    await expect(page.getByRole("heading", { name: /Polls & Voting/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await returnHome(page);

    // 8. Dashboard (?view=summary) -> Monthly Summary WITHOUT Payments to Confirm
    const bottomNav = page.getByRole("navigation", { name: "Bottom navigation" });
    await bottomNav.getByRole("link", { name: "Dashboard" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/dashboard\\?view=summary`));
    await expect(page.getByRole("heading", { name: "Monthly Summary" })).toBeVisible();
    await expect(page.getByText(/Payments to Confirm/i)).toHaveCount(0);
    await assertNoHorizontalOverflow(page);

    // 9. Approvals tab (/sadan-demo/approvals) -> My proposed changes + Back to Home
    await bottomNav.getByRole("link", { name: "Approvals" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/approvals`));
    await expect(page.getByRole("heading", { name: /My proposed changes/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Propose a change/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);
    await returnHome(page);

    assertNoRuntimeErrors(diag);
  });
});
