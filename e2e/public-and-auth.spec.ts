import { expect, test } from "@playwright/test";
import { assertNoHorizontalOverflow, assertNoRuntimeErrors, attachErrorGuards, DEMO_SLUG } from "./helpers";

test.describe("Public landing & apartment search auth", () => {
  test("app root and S0 Demo landing load cleanly with zero layout overflow", async ({ page }) => {
    const diag = attachErrorGuards(page);

    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /Sign in to your account/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await page.goto(`/${DEMO_SLUG}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByText(/Sadan.*Demo/i).first()).toBeVisible();
    await assertNoHorizontalOverflow(page);

    assertNoRuntimeErrors(diag);
  });

  test("apartment search filters strictly and invalid login surfaces error cleanly", async ({ page }) => {
    const diag = attachErrorGuards(page);

    await page.goto("/auth", { waitUntil: "domcontentloaded" });
    const aptInput = page.getByLabel("Apartment");
    await aptInput.click();
    await aptInput.fill("NonExistentAptXYZ999");
    await expect(page.getByText("No matching apartment found.")).toBeVisible();

    await aptInput.fill("Sadan");
    await expect(page.getByRole("button", { name: /Sadan\s*Cloud Demo/i })).toBeVisible();

    await page.getByLabel("Email").fill("flat101@s0demo.sadan.cloud");
    await page.locator('input[type="password"]').first().fill("WrongPassword!123");
    await page.getByRole("button", { name: /^Sign in$/i }).click();

    await expect(page.locator("form")).toContainText(/incorrect|invalid|wrong|credential/i);
    await assertNoHorizontalOverflow(page);
    assertNoRuntimeErrors(diag, { allowAuth400: true });
  });
});
