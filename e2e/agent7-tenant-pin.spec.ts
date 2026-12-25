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

test.describe("Agent 7: Tenant Isolation & Rented Owner-PIN Flows (S0 Demo)", () => {
  test("tenant105 sees only Tenant view, restricted Bottom Nav, no owner/committee links, and stays isolated on direct committee routes", async ({
    page,
  }) => {
    const diag = attachErrorGuards(page);
    await signInAsDemo(page, "tenant105@s0demo.sadan.cloud");

    // Strictly Tenant view: Tenant greeting + Karthik Verma visible, no Owner PIN switcher, no owner greeting,
    // and no redundant 1-tile "Money & Bills" / "Community & Flat Services" cards or duplicate PageHero.
    await expect(page.getByText("Welcome, Tenant")).toBeVisible();
    await expect(page.getByText("Tenant Mode · Owner records hidden")).toBeVisible();
    await expect(page.locator("main").getByText("Karthik Verma")).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Quick services" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Maintenance & Receipts" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Owner PIN/i })).toHaveCount(0);
    await expect(page.getByText("Welcome, Vikram Rao")).toHaveCount(0);

    // Bottom Nav must contain ONLY Bills, Receipts, and Notices.
    const bottomNav = page.getByRole("navigation", { name: "Bottom navigation" });
    await expect(bottomNav).toBeVisible();
    await expect(bottomNav.getByRole("link")).toHaveCount(3);
    await expect(bottomNav.getByRole("link", { name: "Bills" })).toBeVisible();
    await expect(bottomNav.getByRole("link", { name: "Receipts" })).toBeVisible();
    await expect(bottomNav.getByRole("link", { name: "Notices" })).toBeVisible();

    // Bills tab has Payment history only (no Receipt button inside Bills)
    await expect(page.getByText("Payment history")).toBeVisible();
    await expect(page.locator("main").getByRole("button", { name: "Receipt", exact: true })).toHaveCount(0);

    // No Settings, House Tax, or My Tenants links anywhere on the page.
    await expect(page.getByRole("link", { name: /Settings|House Tax|My Tenants/i })).toHaveCount(0);
    await assertNoHorizontalOverflow(page);

    // Receipts tab opens Monthly Receipts (/sadan-demo/my-payments) cleanly
    await bottomNav.getByRole("link", { name: "Receipts" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/my-payments$`));
    await expect(page.getByText("Monthly Receipts", { exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: /Settings|House Tax|My Tenants/i })).toHaveCount(0);
    await assertNoHorizontalOverflow(page);

    // Notices tab works and Bills tab returns to Tenant Maintenance home.
    await bottomNav.getByRole("link", { name: "Notices" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/announcements$`));
    await expect(page.getByRole("link", { name: /Settings|House Tax|My Tenants/i })).toHaveCount(0);
    await assertNoHorizontalOverflow(page);

    await bottomNav.getByRole("link", { name: "Bills" }).click();
    await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/my-maintenance$`));
    await expect(page.locator("main").getByText("Karthik Verma")).toBeVisible();

    // Direct navigation to restricted committee/admin routes must stay isolated.
    for (const restrictedPath of ["/fund", "/flats", "/house-tax", "/my-house-tax", "/approvals", "/committee"]) {
      await page.goto(`/${DEMO_SLUG}${restrictedPath}`, { waitUntil: "domcontentloaded" });
      await expect(page).toHaveURL(new RegExp(`/${DEMO_SLUG}/my-maintenance$`), {
        timeout: 25_000,
      });
      await expect(page).not.toHaveURL(new RegExp(`/${DEMO_SLUG}${restrictedPath}$`));
      await expect(page.getByText("Welcome, Tenant")).toBeVisible();
      await expect(page.getByRole("link", { name: /Settings|House Tax|My Tenants/i })).toHaveCount(0);
    }

    await assertNoHorizontalOverflow(page);
    await signOutFromApp(page);
    assertNoRuntimeErrors(diag);
  });

  test("flat204 opens strictly in Tenant Mode with zero owner-flash, rejects wrong PIN, unlocks with 1234, and returns via Tenant View", async ({
    page,
  }) => {
    const diag = attachErrorGuards(page);

    // Track whether the owner greeting ever flashes in the DOM prior to PIN unlock.
    await page.addInitScript(() => {
      const w = window as unknown as {
        __allowOwnerGreeting?: boolean;
        __ownerGreetingFlashed?: boolean;
      };
      w.__allowOwnerGreeting = false;
      w.__ownerGreetingFlashed = false;
      const check = () => {
        if (!w.__allowOwnerGreeting && document.body?.innerText?.includes("Welcome, Rajeshwari Devi")) {
          w.__ownerGreetingFlashed = true;
        }
      };
      const observer = new MutationObserver(check);
      if (document.documentElement) {
        observer.observe(document.documentElement, {
          childList: true,
          subtree: true,
          characterData: true,
        });
      }
      window.addEventListener("DOMContentLoaded", check);
    });

    await signInAsDemo(page, "flat204@s0demo.sadan.cloud");

    // Opens strictly in Tenant Mode without flashing owner greeting.
    await expect(page.getByText("Welcome, Tenant")).toBeVisible();
    const ownerPinBtn = page.getByRole("button", { name: /Owner PIN/i });
    await expect(ownerPinBtn).toBeVisible();
    await expect(page.getByText("Welcome, Rajeshwari Devi")).toHaveCount(0);

    const flashedBeforeUnlock = await page.evaluate(() => {
      return Boolean((window as unknown as { __ownerGreetingFlashed?: boolean }).__ownerGreetingFlashed);
    });
    expect(flashedBeforeUnlock, "Owner greeting flashed before PIN unlock").toBe(false);

    // Restricted Tenant Bottom Nav & links while locked.
    const bottomNav = page.getByRole("navigation", { name: "Bottom navigation" });
    await expect(bottomNav.getByRole("link")).toHaveCount(3);
    await expect(bottomNav.getByRole("link", { name: "Bills" })).toBeVisible();
    await expect(bottomNav.getByRole("link", { name: "Receipts" })).toBeVisible();
    await expect(bottomNav.getByRole("link", { name: "Notices" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Settings|House Tax|My Tenants/i })).toHaveCount(0);
    await assertNoHorizontalOverflow(page);

    // Wrong PIN is rejected cleanly.
    await ownerPinBtn.click();
    await expect(page.getByRole("heading", { name: /Switch to Owner view/i })).toBeVisible();
    const pinInput = page.getByLabel(/4-digit Owner PIN/i);
    await pinInput.fill("9999");
    await page.getByRole("button", { name: /Unlock Owner view/i }).click();
    await expect(page.getByText(/Incorrect Owner PIN\./i)).toBeVisible();
    await expect(page.getByText("Welcome, Rajeshwari Devi")).toHaveCount(0);

    // Correct PIN (1234) unlocks Owner view cleanly.
    await page.evaluate(() => {
      (window as unknown as { __allowOwnerGreeting?: boolean }).__allowOwnerGreeting = true;
    });
    await pinInput.fill(DEMO_OWNER_PIN);
    await page.getByRole("button", { name: /Unlock Owner view/i }).click();

    await expect(page.getByText("Welcome, Rajeshwari Devi")).toBeVisible();
    await expect(page.getByText("Welcome, Tenant")).toHaveCount(0);
    const tenantViewBtn = page.getByRole("button", { name: /Tenant View/i });
    await expect(tenantViewBtn).toBeVisible();
    await expect(bottomNav.getByRole("link")).toHaveCount(4);
    await expect(bottomNav.getByRole("link", { name: "Home" })).toBeVisible();
    await expect(bottomNav.getByRole("link", { name: "My Flat" })).toBeVisible();
    await expect(bottomNav.getByRole("link", { name: "Pay Bills" })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    // Tenant View toggle returns cleanly to Tenant Mode.
    await tenantViewBtn.click();
    await expect(page.getByText("Welcome, Tenant")).toBeVisible();
    await expect(page.getByRole("button", { name: /Owner PIN/i })).toBeVisible();
    await expect(page.getByText("Welcome, Rajeshwari Devi")).toHaveCount(0);
    await expect(bottomNav.getByRole("link")).toHaveCount(3);
    await expect(bottomNav.getByRole("link", { name: "Bills" })).toBeVisible();
    await expect(bottomNav.getByRole("link", { name: "Receipts" })).toBeVisible();
    await expect(bottomNav.getByRole("link", { name: "Notices" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Settings|House Tax|My Tenants/i })).toHaveCount(0);
    await assertNoHorizontalOverflow(page);

    await signOutFromApp(page);
    assertNoRuntimeErrors(diag);
  });
});
