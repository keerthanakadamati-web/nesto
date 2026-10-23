<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Shared signed-in navigation lives in the authenticated layout using the existing sidebar primitives; all signed-in pages inherit it without altering their actions or guards.
- Navigation uses the existing session role only for display and links only to existing destinations; unavailable pages stay disabled to avoid introducing functionality.
- Administrative Owners, Tenants, Maintenance, Payments and Settings destinations reuse CommitteeConsole views and its approval adapter rather than duplicating modules; Admin, President and Secretary share the same module links, while absent modules stay disabled.
- Database has_permission is the authority for committee access; UI helpers only mirror it. Legacy admin and President can write live records; Secretary changes use saveAdministrativeChange and database submit_change/decide_change; Treasurer remains finance-only and read-only for live finances, with report-only preparation and submission RPCs.
- Every administrative mutation must use the shared approval adapter or explicitly authorize privileged operations before loading the admin client; registered module/field allowlists and current-row snapshots keep proposal application bounded and conflict-safe.
- President-only database decisions atomically apply proposals and append immutable audit events; future public tables receive a fail-closed Secretary write guard and require explicit module registration before supporting proposals.
- Legacy Admin can read proposal and audit history through authenticated RLS but never decide proposals; final decisions stay President-only to preserve the approval boundary.
- Owner-login proposals contain only email; the President supplies a temporary password at approval, and the authenticated server function creates/reuses the account with compensating cleanup on failure so secrets never enter proposal history.
- Treasurer account summaries use the narrowly projected finance_accounts view, not full flat/tenant rows, to preserve finance-only access.
- Financial reports are immutable database-generated snapshots with RLS-protected metadata and report-only state transitions; authenticated reads generate PDF/CSV locally, avoiding public files or permanent download URLs. Review never changes live finances; only a different President can explicitly approve a report.
