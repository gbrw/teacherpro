# Phase 10 — central administration

Implemented locally at `/admin`, with an explicitly gated local fixture at `/demo/admin`. Nine sections cover overview/statistics, users, workspaces/usage, plans/features, subscriptions/trials, sandbox payment receipts, central audit history, operational flags and support metadata. The local fixture stores changes only in page memory and does not modify teacher demo pages. Reload resets it. Its names, prices, counts and payment records are fictitious.

## Authority and isolation

Central roles are independent of workspace owner/admin/teacher membership. The trusted Supabase `getUser` UUID resolves an active profile and active `platform_admin_members` entry; capabilities come from database roles, never browser fields or JWT role claims. Ordinary workspace owners cannot use administration routes. `/admin` requires authentication and returns not-found for unauthorized authenticated users; `/api/admin` denies unauthorized actors with 403. Unconfigured services stay unavailable at `/setup`/503.

The default roles are operator, read-only auditor and restricted support. Custom roles can be provisioned by the schema owner with an explicit subset of the registered permissions. Roles/members can neither be self-granted nor changed by runtime application SQL. Central administrators who already have teacher workspaces retain the normal dashboard and an administration link. Central-only administrators reach `/admin` through the dashboard after sign-in. Central role provisioning does not create a teacher workspace or a Supabase identity.

`teacherpro_app` remains a restricted LOGIN without role memberships, table ownership, raw administrative writes or BYPASSRLS. `teacherpro_admin` is a NOLOGIN helper with narrowly scoped metadata policies and static procedures. Usage counting has only `workspace_id` column access to students/classes/academic years. The helper has no grades, attendance, enrollment, student name, student contact or student-note privileges. Central roles do not alter tenant `is_member` or grant academic RLS bypass. Both ENABLE and FORCE RLS apply to the new administrative tables. Runtime cannot SET ROLE to the helper.

## Changes and auditing

Every sensitive UI change requires a reason of 5–500 characters and explicit confirmation. The server and database check a capability and current row version. Successful changes and a receipt/audit entry commit atomically. An identical operation UUID/payload replays safely; changing the payload under that UUID conflicts. Revoked central membership cannot read history or replay previous operations. Authorization locks the actor profile, central membership and role for mutations so concurrent revocation waits for that operation's transaction.

Account/workspace suspension denies ordinary academic access and retains all data; restoration leaves expiry and entitlements intact. Central administrators are protected from the account suspension screen. Their role revocation is an audited owner provisioning operation. Deleted/deleting accounts and archived workspaces cannot be resurrected through these controls.

Commercial plan editors set prices, months, publication, all quotas and all boolean features explicitly. Trial editors change name, days and features/quotas without extending existing subscribers. Separate trial extension applies only to an active workspace with a trial plan and trialing/expired status: at most 90 days per operation and no later than one year from now. It increments both subscription and workspace versions. Canceled/delinquent/paid subscriptions cannot be reactivated by trial extension. Archived academic data still counts toward usage and quotas.

Plan updates—including owner provisioning and feature edits—bump plan revisions. Editors detect intervening provisioning changes. Prices and features captured in earlier checkout snapshots remain immutable. Unpublishing a plan removes it from new checkout selection while preserving existing subscribers' access under their subscription and plan features. This panel has no hard deletion or arbitrary payment/subscription granting controls.

Central audit entries expose reason, actor, operation UUID and before/after metadata for administrative changes. This section is the **central administration audit**, not all teacher-level workspace activity. Runtime receives no audit UPDATE/DELETE privileges. The payment section is read-only and shows sandbox receipts; no manual paid marker, refund, live activation or provider credential is exposed.

## Operational flags

Registered flags start enabled to preserve existing behavior: trial onboarding, test checkout creation, offline snapshot download, report export and academic promotion. Server entry points check the corresponding flags. Unknown flags fail closed. Existing payment verification/webhook reconciliation remains available when checkout creation is paused. Flags never grant an entitlement, extend a subscription or bypass membership. A request authorized before a flag change can finish; there is no cancellation of in-flight requests. Offline metadata omits ineligible spaces, so known disabled access can remove cached copies through the existing account guard. Offline copies cannot observe remote changes until online. Local fixtures ignore real operational flags.

Support shows the asserted runtime role, whether services are configured, disabled live payments and the current role's permission names. It does not expose environment variables, connection strings, identity tokens, webhook secrets or provider keys.

## Owner provisioning

Run migration `0009_admin.sql` on the dedicated database using the existing migration runner. Never use the owner URL as the runtime `DATABASE_URL`. The schema owner can run:

```powershell
node --env-file=.env.local scripts/provision-admin.mjs admin.json
node --env-file=.env.local scripts/configure-admin-role.mjs role.json
```

An admin input has `profileId` (an existing verified Supabase identity UUID), `fullName` (needed only for a new mirrored profile), `roleCode`, `status` (`active`/`revoked`), `baseVersion` (0 for initial provisioning, current membership version for changes), `operationId` (UUID), `reason`, and `confirmed:true`. Provisioning creates a mirrored profile if missing and does not create an authentication account. Obtain the UUID from the actual authentication service rather than an email/browser-supplied claim. Keep owner input files and database credentials outside client/public assets.

A custom role input has `code`, `name`, `permissions` (an array from the registered domain permission keys), `baseVersion` (0 for create, current role version for edit), `operationId`, `reason` and `confirmed:true`. Operator, auditor and support are initially defined but no identity is assigned by the migration. Owner procedures audit grants, revocations and role changes and are not executable by the runtime role. The schema owner is the recovery authority and must retain its secure provisioning access.

## Actual boundaries

There are no configured Supabase/external PostgreSQL credentials, no deployed admin identity and no remote provisioning performed. Local database tests validate PostgreSQL functions/policies using PGlite; they do not establish a hosted deployment. Auth-provider account inventories, identity deletion, ticket systems, live payments, automated monitoring, backups and full production/staging validation belong to subsequent work. Account suspension here affects mirrored application access; it does not delete or globally ban a Supabase identity. Sensitive admin reads are no-store and excluded from the service-worker's explicit public asset allowlist. Administration has no IndexedDB/offline operation mode.

## Verified locally

145 unit tests in 16 files, 155 embedded PostgreSQL checks (including 16 central admin checks), and all 90 desktop/mobile browser tests passed. ESLint, TypeScript noEmit and the production build passed. The final app served /demo/admin, /demo/subscription and /offline-shell.html successfully on port 3000; both localhost and 127.0.0.1 served the admin preview. Arabic mobile overview was visually reviewed without page overflow. This is local validation, not hosted-provider or staging validation.
