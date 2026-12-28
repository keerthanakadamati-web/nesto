import { expect, type Page } from "@playwright/test";

export const DEMO_SLUG = "sadan-demo";
export const DEMO_PASSWORD = process.env["E2E_DEMO_PASSWORD"] || "Demo@12345";
export const DEMO_OWNER_PIN = "1234";

export type PageDiagnostics = {
  consoleErrors: string[];
  pageErrors: string[];
  serverErrors: string[];
};

const IGNORED_CONSOLE_PATTERNS = [
  /ERR_ABORTED/i,
  /favicon\.ico/i,
  /Failed to load resource: the server responded with a status of 404/i,
];

/** Attach console, uncaught page error, and 5xx network listeners for QA assertions. */
export function attachErrorGuards(page: Page): PageDiagnostics {
  const diag: PageDiagnostics = {
    consoleErrors: [],
    pageErrors: [],
    serverErrors: [],
  };
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const text = msg.text();
      if (!IGNORED_CONSOLE_PATTERNS.some((re) => re.test(text))) {
        diag.consoleErrors.push(text);
      }
    }
  });
  page.on("pageerror", (err) => {
    diag.pageErrors.push(err.message);
  });
  page.on("response", (res) => {
    if (res.status() >= 500) {
      diag.serverErrors.push(`${res.status()} ${res.url()}`);
    }
  });
  return diag;
}

/** Verify no unexpected runtime exceptions, console errors, or 5xx responses occurred. */
export function assertNoRuntimeErrors(
  diag: PageDiagnostics,
  options?: { allowAuth400?: boolean },
) {
  const filteredConsole = options?.allowAuth400
    ? diag.consoleErrors.filter(
        (msg) => !/Failed to load resource: the server responded with a status of 400/i.test(msg),
      )
    : diag.consoleErrors;
  expect(diag.pageErrors, `Uncaught page errors: ${diag.pageErrors.join(" | ")}`).toEqual([]);
  expect(diag.serverErrors, `Server 5xx errors: ${diag.serverErrors.join(" | ")}`).toEqual([]);
  expect(filteredConsole, `Console errors: ${filteredConsole.join(" | ")}`).toEqual([]);
}

/** Check that the page fits horizontally without broken layout overflow on mobile or desktop. */
export async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    return document.documentElement.scrollWidth - window.innerWidth;
  });
  expect(overflow, `Horizontal overflow detected: ${overflow}px`).toBeLessThanOrEqual(4);
}

/** Sign in as one of the isolated S0 Demo users via the society login route. */
export async function signInAsDemo(
  page: Page,
  email: string,
  password: string = DEMO_PASSWORD,
) {
  await page.goto(`/${DEMO_SLUG}/auth`, { waitUntil: "domcontentloaded" });
  const emailInput = page.getByLabel("Email");
  const passwordInput = page.locator('input[type="password"]').first();
  await expect(emailInput).toBeVisible();
  await emailInput.fill(email);
  await passwordInput.fill(password);
  await page.getByRole("button", { name: /^Sign in$/i }).click();

  await page.waitForURL(
    (url) => !url.pathname.endsWith("/auth"),
    { timeout: 30_000 },
  );

  // Wait for either Home banner or Pilot Agreement gate to render after hydration.
  const pilotHeading = page.getByRole("heading", { name: /Before you continue/i });
  const homeHeader = page.locator("header").first();
  await expect(pilotHeading.or(homeHeader).first()).toBeVisible({ timeout: 25_000 });

  if (await pilotHeading.isVisible().catch(() => false)) {
    await page.getByRole("checkbox").first().check();
    await page.getByRole("button", { name: /Accept & Continue/i }).click();
    await expect(homeHeader).toBeVisible({ timeout: 25_000 });
  }

  // Dismiss Style 3 once-per-login festival celebration popup if active today.
  const festivalCloseBtn = page.getByRole("button", { name: /Continue to Home/i });
  if (
    await festivalCloseBtn
      .waitFor({ state: "visible", timeout: 4500 })
      .then(() => true)
      .catch(() => false)
  ) {
    await festivalCloseBtn.click();
    await expect(festivalCloseBtn).toBeHidden({ timeout: 5_000 });
  }
}

/** Sign out from Settings (or Home Sign out button if visible, e.g. Tenant View). */
export async function signOutFromApp(page: Page) {
  let signOutBtn = page.getByRole("button", { name: /Sign out/i }).first();
  if (!(await signOutBtn.isVisible().catch(() => false))) {
    const settingsLink = page.getByRole("link", { name: /Settings/i }).first();
    if (await settingsLink.isVisible().catch(() => false)) {
      await settingsLink.click();
    }
    signOutBtn = page.getByRole("button", { name: /Sign out/i }).first();
  }
  await expect(signOutBtn).toBeVisible();
  await signOutBtn.click();
  await page.waitForURL((url) => url.pathname.endsWith("/auth"), { timeout: 20_000 });
}
