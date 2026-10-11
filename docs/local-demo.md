# Local guest preview — 2026-10-09

Added at the user's explicit request for fictional test data. `/demo` is separate from Supabase identity and Neon data. Login/register offer guest entry when ENABLE_LOCAL_DEMO=true, APP_URL is localhost and the incoming host is localhost. Vercel deployments deny access regardless of flag. Default in `.env.example` is false; this workspace's ignored `.env.local` opts in.

Eight fictional students with sample scores and attendance. Search, add, edit score/attendance and reset are client-memory operations; refresh resets the data. No demo tokens, account creation or real database/API writes. Exiting returns to login without calling real logout. The banner explicitly labels temporary fictional data.

This does not complete production student/grade/attendance features and does not verify Supabase login. Real accounts still require provider configuration. Remove/disable ENABLE_LOCAL_DEMO to hide guest entry and return 404 at `/demo`.

Verification: lint/typecheck and production build pass; 18 unit tests and 10 desktop/mobile E2E tests pass. Guest add/edit/reset/exit was exercised without granting access to the real dashboard. The mobile exit test exposed a drawer scrolling issue; the drawer now scrolls vertically and the test passes.
