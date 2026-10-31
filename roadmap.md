# Roadmap

## Completed: Premium navy/emerald UI redesign (uploaded spec, 30 Oct 2026)
- [x] Update shared design tokens (navy primary, emerald positive, neutral surfaces)
- [x] Update shared sidebar, buttons, cards, statuses, tables, fields, password and upload controls
- [x] Apply shared styling across existing pages; refine committee/owner headers and financial figure sizing without backend changes
- [x] Verify preview build, all five role navigation boundaries, linked-owner pages, desktop/mobile dashboards, approval decisions, financial report totals and PDF/CSV downloads
- [x] Keep unpublished for user review

### Verification notes
- 19 unit tests passed; approval and report integration tests passed; all-role sidebar test passed after correcting outdated Treasurer navigation expectations.
- Secretary proposals, President-only decisions and owner isolation verified with temporary records; tests removed their fixtures.
- Login password visibility and reset-screen navigation checked; no real reset email requested.
- Desktop chart and 390px dashboards inspected; no dashboard page-level horizontal overflow. Not every modal and page was separately inspected at every screen size.

## Done
- Recurring expenses verified (360 checks, ₹46,500 preserved)
