# Local verification checkpoint — subscription policy and deployment preparation, 2026-10-11

Phases 1–10 are implemented locally: RTL/auth foundation, academic structure, students, grades, attendance, promotion, reports, offline queue, sandbox billing and central administration. Phase 11 adds runtime hardening, process-local diagnostics and automated accessibility checks. Phase 12 CI/deployment preparation and the user-approved subscription policy are now implemented locally. Existing Electron source remains separate.

## Checks

- `pnpm test`: 156 passing cases in 21 files, including stream deadlines, malformed UTF-8, exact webhook bytes, service URL validation, transaction cleanup and monitoring authorization/privacy.
- `pnpm test:db`: all ten embedded PostgreSQL suites pass with the current migrations. They cover tenant isolation, FORCE RLS, restricted roles, quotas, idempotency, historical-year protections, promotion, exports, sandbox replay and central permissions. These run actual SQL in PGlite, not hosted Neon connectivity.
- `pnpm test:e2e`: all 118 cases passed in the final complete run (35.4 seconds under CI=true, with zero skipped tests), including 28 accessibility/keyboard/protected-monitoring cases on desktop/mobile Chromium. Product accessibility failures were fixed. A keyboard expectation was corrected to target the first focusable link; final mobile accessibility run passed all 14 cases.
- ESLint, Next route type generation and TypeScript noEmit and production build pass.
- `pnpm audit --prod`: no known vulnerabilities reported on 2026-10-11. This does not certify vulnerability-free dependencies.

Unit concurrency is bounded to two to avoid concurrent Excel imports timing out on this Windows host. Assertions and deadlines remain intact. Accessibility scans cover initial light screens on 12 routes and the dark workspace, not all interactive states or a full WCAG certification.

## External boundaries

No Supabase/Neon credentials, production administrator identity, SMTP, external Wayl sandbox verification, staging or production deployment have been configured. Actual account creation/OAuth and hosted persistence remain unverified. `/dashboard` redirects to setup until services are configured; `/demo` previews synthetic data. Test payments do not activate real subscriptions.

Monitoring is a support-only API for current-process aggregates, not a distributed collector, alerting service or cross-instance history. Production load benchmarks, manual assistive-technology review, backup/restore drills, account deletion lifecycle and hosted deployment/CI execution remain outstanding. See [Phase 11](phase-11-security.md) for operational details.



Subscription policy: first trial is three UTC calendar months. Three published plans (basic, plus, pro), each sold for 1 / 3 / 6 / 12 months with its own features and limits; basic costs 5,000 / 12,000 / 22,000 / 40,000 IQD. SQL tests verify exact expiry, end-of-month calculation, no trial replay extension, fixed admin configuration and allowed paid durations. Local /demo/subscription serves HTTP 200 on localhost and 127.0.0.1, and its mobile layout was visually reviewed. CI workflow and Vercel configuration are saved but no remote workflow run or deployment took place. setup:check correctly reports missing Supabase URL/publishable key and runtime DATABASE_URL; local RATE_LIMIT_SECRET was generated privately. [Deployment steps](phase-12-deployment.md).


Phase 13 academic JSON export verification: lint, generated route types, TypeScript and production build passed. Unit suite: 161 tests in 22 files. Embedded PostgreSQL: all 11 suites passed, including 8 export isolation/authorization/version/feature/operational-pause/subscription checks. Full browser run: 120 passed and two new header assertions failed because the proxy correctly strengthens Cache-Control to `private, no-store`. After correcting those assertions, all four export browser cases passed on desktop/mobile (2.8 seconds); the other 118 cases had passed in the complete run. Actual services remain unconfigured; no hosted migration or restore test was performed. Localhost and 127.0.0.1 subscription previews return 200 and include the download control. [Export scope](phase-13-data-export.md).

Settings verification: lint, route generation, TypeScript and production build passed. All 169 unit cases across 24 files passed. All 12 embedded PostgreSQL suites passed, including 8 settings checks for cross-tenant isolation, raw-write denial, preservation of previous grade policies, idempotency, version conflicts, teacher/owner permissions, expired subscriptions and revoked membership. Full CI=true browser run: 128 passed, zero skipped, 36.1 seconds. New settings cases verify persistence after reload, desktop/mobile navigation, shortcuts, light/dark WCAG checks and protected real routes. Local /demo/settings returns 200 via localhost and 127.0.0.1. Hosted services and migrations remain unconfigured. [Settings details](settings.md).
