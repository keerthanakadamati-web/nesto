---
name: sadan-e2e-qa
description: >-
  Run end-to-end Playwright QA agents across all SadanCloud user roles (President,
  Secretary, Treasurer, Multi-Flat Owner, Resident, Tenant, Super Admin) against
  the isolated S0 Demo preview environment and generate an interactive HTML bug report
  with screenshots and time-travel traces. Use whenever the user asks to QA test,
  run E2E tests, verify all roles, or find UI/flow bugs before deploying live.
---

# SadanCloud End-to-End QA Tester Workflow

## Rules
1. **Always target `sadan-preview` / `S0 Demo` (`/sadan-demo`) by default** — never run destructive write tests against live client societies (`s1`, `s2`, etc.).
2. **Do not modify app logic just to make tests pass** — if a test fails because of a real bug, capture the failure details from `playwright-report/` / `test-results/` and report or fix the actual application bug.
3. Keep `E2E_BASE_URL` overridable (defaults to `https://sadan-preview.keerthana-kadamati.workers.dev`).

## Execution Steps
1. Run the full Desktop + Mobile Playwright E2E suite:
   ```powershell
   pnpm run test:e2e
   ```
   (On Windows Antigravity, try sandboxed first; if blocked from reaching `sadan-preview`, re-run with `BypassSandbox: true`.)
2. Check the result:
   - Interactive HTML report path: `playwright-report/index.html`
   - Failure screenshots, videos & traces: `test-results/`
3. To inspect the report locally in a browser, tell the user to run (or open):
   ```powershell
   pnpm run test:e2e:report
   ```
4. Summarize:
   - Total passed / failed across `desktop-chrome` and `mobile-chrome`.
   - For every failure: test name, viewport, exact error/console/5xx log, screenshot path, and trace path (`npx playwright show-trace <path>`).
