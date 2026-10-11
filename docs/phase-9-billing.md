# Phase 9 — entitlements and sandbox billing

> Update 2026-10-11: the UI no longer offers Wayl checkout. Customers request a plan through WhatsApp and a platform admin activates it manually (migration 0015). See [subscriptions-whatsapp.md](subscriptions-whatsapp.md). The Wayl sandbox code below remains on the server, unused by the UI.

Implemented locally: subscription/usage/plan comparison pages, owner/admin cancellation with explicit reason and version checks, database-provisioned commercial plans, trial features, a durable checkout snapshot and a Wayl sandbox adapter. `/demo/subscription` uses clearly labeled fictitious prices and in-page state; it performs no payment API calls and never changes other demo pages.

## Entitlements

`private.entitlements` returns the current subscription's effective status, expiration, seven boolean features and three quotas. Missing features default to false and missing quotas are unconfigured. Existing academic/student write procedures enforce quotas and expiration; archived rows continue to count. Reports POST checks `export_pdf` or `export_excel` (CSV included), plus `advanced_reports` for student/monthly/results/year/official and `advanced_analytics` for pass/fail. Report preview choices and charts respect the same feature distinctions. Academic rollover retains its database check.

Offline metadata exposes only spaces eligible for `offline_mode`; snapshot download and queued writes require that entitlement. Known feature/access revocation removes those cached spaces through the existing local account guard. Offline access cannot know about a remote revocation until connectivity returns. Copies and unsynchronized local edits may be removed on known access revocation, as with account/membership revocation; the persisted server records remain available through normal reading routes.

Cancellation (corrected 2026-10-11, migration 0014) records `canceled_at` and stops renewal only: the trial or paid period stays fully usable until `endsAt`, then the subscription expires and data becomes read-only. A second cancellation is rejected. It does not delete records, refund payments, cancel a Wayl link or stop a recurring mandate. Rows with the legacy `canceled` status remain read-only. The implementation uses manual payment links; automatic recurring charges are unsupported.

## Provisioning

Run migrations with the schema owner on the dedicated database. Runtime `teacherpro_app` receives no raw plan/subscription/payment write privileges and cannot assume helper roles. Provisioning functions are executable only by the migration owner.

`node --env-file=.env.local scripts/configure-plan.mjs <plan.json>` accepts:

```json
{"code":"basic","name":"أساسية","priceIqd":10000,"periodMonths":1,"published":false,"features":{"export_pdf":true,"export_excel":true,"advanced_reports":false,"academic_rollover":false,"offline_mode":false,"backup_export":false,"advanced_analytics":false},"limits":{"max_students":100,"max_classes":5,"max_academic_years":2}}
```

These values are an example, not seeded prices or commercial policy. Set each feature and quota explicitly. `trial` remains configured by the existing trial CLI; `configure-trial-features.mjs <features.json>` accepts the seven boolean keys. Feature changes affect existing subscribers to that plan. No existing expiry date is extended by provisioning. Published plans can be read as catalogue data; foreign subscriptions and payment histories remain scoped. Teachers can read their subscription/usage but cannot create, verify or cancel payment requests.

## Wayl contract

The adapter follows the [official Wayl integration guide](https://wayl.io/docs): integer IQD totals, `X-WAYL-AUTHENTICATION`, POST `/api/v1/links` with `env=test`, GET `/api/v1/links/{referenceId}`, and HMAC-SHA256 over the exact raw webhook bytes in `x-wayl-signature-256`. Signature comparison is constant-time with strict hex length. Provider IDs, reference IDs, amount, currency and checkout host are validated. No credentials or signatures enter client responses, IndexedDB or audit metadata.

Configuration requires `PAYMENTS_MODE=test`, a server-only `WAYL_TEST_TOKEN`, `WAYL_TEST_WEBHOOK_SECRET` of at least 32 characters, and an HTTPS `APP_URL` reachable by Wayl. Local `.env.local` has no such credentials and real checkout stays unavailable. Live mode is deliberately rejected.

The server computes prices from database plans and commits an immutable checkout snapshot before contacting Wayl. Only the first successful durable claim may POST. Identical retries reconcile using GET with the same reference ID. Timeouts never automatically POST again; a `creating` checkout blocks another order and is visible after refresh. An unresolved GET/404 needs reconciliation by the operator; this release deliberately offers no forced reset that could cause a duplicate charge. There is no unattended reconciliation worker yet.

Webhooks must pass raw-body signature verification and then an authenticated provider lookup. Their claimed status or amount alone cannot settle an order. The server returns success only after recording the result durably. A unique provider ID, locked checkout and terminal receipt prevent duplicate recording/regression. Unknown, invalid or unavailable verification returns failure for retry, never a false successful acknowledgment. Returning from the payment page has no payment effect; the user must explicitly verify or receive a verified webhook.

**Sandbox verification never grants, changes or extends a real subscription.** The narrowly scoped `private.payment_test_record` is a trusted backend procedure and contains no subscription-granting code. No live settlement implementation, production activation, provider sandbox account test or staging test has been performed. Those remain required before any live rollout. `backup_export` is represented in the entitlement catalogue but its export interface belongs to the later backup phase.

## Validation

Unit coverage includes entitlement expiry/denials, strict commands, exact-byte signatures, provider mismatch/unsafe URL rejection, no POST retry and unsupported recurring billing. Embedded PostgreSQL tests exercise tenant isolation, provisioning permissions, server price snapshots, claims, duplicate verification, sandbox non-activation, teacher restrictions and cancellation history retention. Desktop/mobile browser tests exercise the local billing flow and existing reports/offline features. Supabase, external PostgreSQL and Wayl staging are unconfigured; passing local tests is not provider/staging verification.
