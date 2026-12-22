import { expect, test } from "@playwright/test";
import {
  assertNoHorizontalOverflow,
  assertNoRuntimeErrors,
  attachErrorGuards,
  DEMO_SLUG,
} from "./helpers";

test.describe("Agent 1 — Public Landing & Auth QA", () => {
  test("root / redirects to /auth sign-in page without errors or overflow", async ({ page }) => {
    const diag = attachErrorGuards(page);

    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/auth/);
    await expect(page.getByRole("heading", { name: /Sign in to your account/i })).toBeVisible();
    await expect(page.getByLabel("Apartment")).toBeVisible();
    await expect(page.getByLabel("Email")).toBeVisible();
    await expect(page.locator('input[autocomplete="current-password"]')).toBeVisible();
    await expect(page.getByRole("button", { name: /^Sign in$/i })).toBeVisible();

    await assertNoHorizontalOverflow(page);
    assertNoRuntimeErrors(diag);
  });

  test("/sadan-demo society login page renders and links to /auth?society=sadan-demo", async ({ page }) => {
    const diag = attachErrorGuards(page);

    await page.goto(`/${DEMO_SLUG}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /Sadan\s*Cloud\s*Demo/i })).toBeVisible();

    const signInLink = page.getByRole("link", { name: /Sign in/i });
    await expect(signInLink).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await signInLink.click();
    await expect(page).toHaveURL(new RegExp(`/auth\\?society=${DEMO_SLUG}`));
    await expect(page.getByRole("heading", { name: /Sign in to your account/i })).toBeVisible();
    await expect(page.getByText(/Sadan\s*Cloud\s*Demo/i).first()).toBeVisible();

    await assertNoHorizontalOverflow(page);
    assertNoRuntimeErrors(diag);
  });

  test("/auth apartment search dropdown matches Sadan Cloud Demo and shows empty state for NonExistentAptXYZ999", async ({
    page,
  }) => {
    const diag = attachErrorGuards(page);

    await page.goto("/auth", { waitUntil: "domcontentloaded" });
    const aptInput = page.getByLabel("Apartment");
    await expect(aptInput).toBeVisible();

    await aptInput.click();
    await aptInput.fill("NonExistentAptXYZ999");
    await expect(page.getByText("No matching apartment found.")).toBeVisible();

    await aptInput.fill("Sadan Cloud Demo");
    const demoChoice = page.getByRole("button", { name: /Sadan\s*Cloud\s*Demo/i });
    await expect(demoChoice).toBeVisible();
    await demoChoice.click();

    await expect(page).toHaveURL(new RegExp(`/auth\\?society=${DEMO_SLUG}`));
    const clearBtn = page.getByRole("button", { name: /Clear selected apartment/i });
    await expect(clearBtn).toBeVisible();
    await clearBtn.click();
    await expect(page).toHaveURL(/\/auth$/);

    await assertNoHorizontalOverflow(page);
    assertNoRuntimeErrors(diag);
  });

  test("password visibility toggle works and invalid login with wrong.user@s0demo.sadan.cloud surfaces clean error", async ({
    page,
  }) => {
    const diag = attachErrorGuards(page);

    await page.goto(`/auth?society=${DEMO_SLUG}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /Sign in to your account/i })).toBeVisible();

    const passwordInput = page.locator('input[autocomplete="current-password"]');
    await expect(passwordInput).toHaveAttribute("type", "password");
    await passwordInput.fill("WrongPassword!123");

    const showBtn = page.getByRole("button", { name: /Show password/i });
    await expect(showBtn).toHaveAttribute("aria-pressed", "false");
    await showBtn.click();

    await expect(passwordInput).toHaveAttribute("type", "text");
    await expect(passwordInput).toHaveValue("WrongPassword!123");

    const hideBtn = page.getByRole("button", { name: /Hide password/i });
    await expect(hideBtn).toHaveAttribute("aria-pressed", "true");
    await hideBtn.click();
    await expect(passwordInput).toHaveAttribute("type", "password");

    await page.getByLabel("Email").fill("wrong.user@s0demo.sadan.cloud");
    await page.getByRole("button", { name: /^Sign in$/i }).click();

    await expect(page.locator("form")).toContainText(/Incorrect login|invalid|wrong|credential/i);
    await assertNoHorizontalOverflow(page);
    assertNoRuntimeErrors(diag, { allowAuth400: true });
  });

  test("/reset-password route and forgot-password mode render cleanly without errors or overflow", async ({
    page,
  }) => {
    const diag = attachErrorGuards(page);

    await page.goto("/reset-password", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: /Reset password/i })).toBeVisible();
    await expect(page.getByText(/Firebase handles password changes/i)).toBeVisible();

    const backLink = page.getByRole("link", { name: /Back to sign in/i });
    await expect(backLink).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await backLink.click();
    await expect(page).toHaveURL(/\/auth/);

    await page.getByRole("button", { name: /Forgot password\?/i }).click();
    await expect(page.getByRole("heading", { name: /Forgot password/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Send reset email/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await page.getByRole("button", { name: /Back to Login/i }).click();
    await expect(page.getByRole("heading", { name: /Sign in to your account/i })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    assertNoRuntimeErrors(diag);
  });
});
