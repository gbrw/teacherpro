# المساعدة وتطوير مسار — Feedback, voting and private bug reports

Every signed-in teacher, on any plan (trial or paid), can propose features, vote on published proposals, and report
problems. None of it reads or changes subscriptions, entitlements or AI allowances (checked by
`scripts/feedback-suite.mjs`, "no subscription, entitlement or AI usage row is created or changed").

## Where things live

| Part | File |
| --- | --- |
| Schema, rules, RLS, functions | `db/migrations/0044_feedback.sql` |
| Storage bucket and policies (postgres-only part) | second half of `apply-0044.sql` (see Deployment) |
| Types, statuses, Arabic labels, zod schemas, picture sniffing | `src/domain/feedback.ts` |
| Server calls (as the signed-in teacher) | `src/server/feedback.ts`, `src/server/feedback-http.ts` |
| Teacher API | `src/app/api/feedback/route.ts`, `src/app/api/feedback/upload/route.ts` |
| Staff API | `src/app/api/admin/feedback/route.ts` |
| Teacher UI (`/help`, `/demo/help`) | `src/components/help-center.tsx`, `help-entry.tsx`, `src/app/help/*` |
| Staff UI («مركز الملاحظات والبلاغات» in `/admin`) | `src/components/feedback-admin.tsx`, wired in `admin-manager.tsx` |
| Navigation item, unread badge, contextual report button | `src/components/workspace-shell.tsx` |
| Demo adapter (same rules, in memory) | `src/demo/feedback-demo.ts` |
| Strings | `src/i18n/feedback-ar.ts` |

## Data model (all timestamps `timestamptz`, stored in UTC)

- `feedback_requests`: owner, title, description, category, **moderation_status** (`pending`, `needs_revision`,
  `approved`, `rejected`, `hidden`) and a separate **implementation_status** (`collecting_votes`, `under_review`,
  `planned`, `in_progress`, `shipped`, `deferred`), `merged_into_id`, transactional `vote_count`, `version`.
- `feedback_votes`: primary key `(request_id, user_id)`, so one vote per teacher.
- `feedback_request_history`: every create, edit, moderation, roadmap change and merge (both sides), with actor and note.
- `bug_reports`: ticket number `MSR-####` from `bug_ticket_seq`, category (`functional`, `ui`, `data`, `performance`,
  `security`, `other`), description/steps/expected/actual, route (path only), `diagnostics` (allowlisted keys only),
  status (`new`, `triaged`, `in_progress`, `waiting_for_reporter`, `fixed`, `closed`, `reopened`), priority,
  assignee, and the unread flags for staff and reporter.
- `bug_report_messages`: the private thread; `internal_only` notes are never returned to the reporter.
- `bug_report_events`: the timeline; `staff_only` events (priority, assignment) are hidden from the reporter.
- `feedback_attachments`: PNG/JPEG/WebP of up to 3 MB, at most 3 per proposal, report or message. The path is always
  `<owner id>/<uuid>`.
- `feedback_notifications`: the durable in-app inbox.

## Rules (enforced in the database functions)

- **Visibility.** The public list, search, "similar proposals" and votes only ever see `approved` proposals that are not
  merged. Anything else is visible only to its owner and to holders of `feedback.moderate`. Reports, messages and
  pictures are visible only to the reporter and to holders of `support.tickets`. A missing item and a forbidden item
  give the same `NOT_FOUND`, which prevents IDOR probing.
- **Editing.** Owners edit only while `pending` or `needs_revision`. Editing sends the proposal back to `pending` and is
  recorded in the history.
- **Moderation** (`feedback.moderate`):
  - approve and publish;
  - reject, or ask for changes (both require a note);
  - hide;
  - move along the roadmap;
  - merge into a published proposal. A merge keeps each voter once on the target, adds the duplicate's owner as a
    voter, empties the duplicate, hides it with a link, and records history on both proposals.
  - Optimistic locking: a stale `baseVersion` returns `VERSION_CONFLICT`.
- **Votes.**
  - The row is locked with `FOR UPDATE`, the vote is `INSERT … ON CONFLICT DO NOTHING`, and the count is recomputed
    from `feedback_votes`. Simultaneous clicks therefore count once, and a client-supplied count is never used.
  - Unpublished, hidden or merged proposals return `NOT_FOUND`.
  - Shipped or deferred proposals return `VOTING_CLOSED`, but a vote can still be withdrawn.
- **Reports.**
  - Only staff set status, priority and assignee.
  - Status can never go back to `new`, and `reopened` is only allowed from `fixed` or `closed`.
  - The reporter can reply, reopen a fixed or closed report, or confirm a fix, which closes it.
  - A reporter reply on `waiting_for_reporter` moves the report back to `triaged`.
  - Security reports start at priority `high`.
- **Limits.**
  - In the database: 10 proposals a day, 30 reports a day, 60 messages an hour per teacher.
  - On the routes: per-user rate limits, with reports in their own bucket so voting never blocks reporting.
- **Mass assignment.** Every function rejects unknown keys (`private.feedback_strict`). Every zod schema is `.strict()`.
  The owner always comes from the session.

## Permissions

The migration adds two admin permissions and extends the allowlist of `private.configure_platform_role`:

- `feedback.moderate`: given to the `operator` role.
- `support.tickets`: given to the `operator` and `support` roles.

The TypeScript list (`src/domain/admin.ts`) and labels (`src/i18n/admin-ar.ts`) match. The admin identity comes from
the existing `platform_admin_members` / `private.admin_permission`, never from the client.

## Security

- **RLS.**
  - All 8 tables use `ENABLE` plus `FORCE ROW LEVEL SECURITY`.
  - Their only policy is for the NOLOGIN owner role `teacherpro_feedback`.
  - The app role has no table privileges, only `EXECUTE` on the reviewed entry points. The DB suite shows `permission
    denied` on direct reads.
- **Storage.**
  - Private bucket `feedback-files`, 3 MB limit, image MIME allowlist.
  - Upload is allowed only into the uploader's own folder (`storage_rules.feedback_upload`).
  - Read requires the same check as the API (`storage_rules.feedback_read` → `private.feedback_attachment_path`).
  - Pictures are shown only through 10-minute signed links, made after authorisation.
- **Uploads.**
  - They go through `/api/feedback/upload`, which checks the size and the real type from the file's first bytes. SVG,
    HTML and executables are refused.
  - It returns an HMAC token (keyed with `RATE_LIMIT_SECRET`) over path, type and size. Registering a picture requires
    that token, and the database again requires the path to be in the actor's own folder.
- **Diagnostics.**
  - Only `appVersion`, `device`, `screen` and `language` are kept.
  - The route is reduced to its path.
  - No page content, cookies, tokens or student data. Nothing is sent to AI or logged.
- **No leaks to search or caches.** All responses are `Cache-Control: no-store` with `X-Robots-Tag: noindex`, and
  `/help` has `robots: noindex`.
- **Other protections.**
  - CSRF: same-origin check on every POST.
  - XSS: React escaping only, no HTML rendering of user text.
  - Injection: parameterised queries plus JSON commands.

## Notifications

In-app notices are written **in the same transaction** as the change, so a ticket is always saved first and a
notification can never be lost or block a save.

- Teachers hear about publication, rejection, revision requests, hiding, roadmap changes and merges, and support
  replies and status changes.
- Voters (not the owner a second time) hear once when work starts (`in_progress`) and when it ships.
- Staff holding the matching permission hear about new proposals, new or reopened reports and reporter replies.

The unread badge on «المساعدة وتطوير مسار» is the sum of unread notices and unread ticket replies.

No email or Telegram is sent: neither channel is configured for this feature, and no recipient or token is hard-coded.
To add one later, read new `feedback_notifications` rows (outbox style) from a worker. Do not call out from inside the
request.

## Deployment (needs the owner's approval)

1. Back up the database, or note the latest `schema_migrations` row.
2. In the Supabase SQL editor, run `apply-0044.sql`. In one transaction, as `teacherpro_migrator`, it applies the
   migration and records its checksum. It then creates the `feedback-files` bucket and its two storage policies as
   `postgres`.
3. Verify:
   - `SELECT name FROM schema_migrations ORDER BY name DESC LIMIT 1` returns `0044_feedback.sql`.
   - The bucket exists and is private.
   - `operator` has `feedback.moderate`.
4. Deploy the app (push to `main`). No new environment variables are needed. `RATE_LIMIT_SECRET` must already be set,
   as it is today.

### Rollback

Run as the owner: drop the functions `private.feedback_*` and `private.bug_report_*`, and
`storage_rules.feedback_upload` / `feedback_read`; drop the tables `feedback_notifications`, `feedback_attachments`,
`bug_report_events`, `bug_report_messages`, `bug_reports`, `feedback_request_history`, `feedback_votes` and
`feedback_requests`; drop the sequence `bug_ticket_seq`; drop the `feedback_lookup` policies on `profiles`,
`platform_admin_members` and `platform_admin_roles`; drop the role `teacherpro_feedback`. Remove the two permission
names from `platform_admin_roles`, and restore the previous `configure_platform_role` from `0019_workspace_erasure.sql`.
Then drop the storage policies and empty and delete the bucket. No existing data is changed by 0044 apart from the two
added permission names.

## Tests

| Command | Covers |
| --- | --- |
| `corepack pnpm test:db` (`scripts/feedback-suite.mjs`, 17 checks) | visibility, moderation authorisation, vote uniqueness, merge, IDOR on tickets, internal notes, unread counters, attachment and storage authorisation, limits, plans untouched |
| `scripts/owner-migration-suite.mjs` | the migration applies as a non-superuser owner and the permission updates reach the rows |
| `corepack pnpm test` (`tests/unit/feedback.test.ts`) | picture sniffing, route and diagnostics stripping, mass assignment, signed pictures, admin command rules, demo parity |
| `corepack pnpm test:e2e tests/e2e/feedback.spec.ts` | propose, vote, contextual report, private conversation, keyboard tabs, axe (WCAG 2.1 AA), RTL, phone width, staff moderation and replies |

**Not covered by the embedded DB:** real Supabase Storage policies with a live JWT, and true multi-connection
concurrency. PGlite runs a single connection; correctness under concurrency relies on the primary key plus the
`FOR UPDATE` row lock.
