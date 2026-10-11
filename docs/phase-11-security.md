# Phase 11 — security, performance, accessibility and diagnostics

Implemented locally on 2026-10-11.

## Request and database hardening

JSON requests and Wayl webhook/provider response bodies have byte-size limits and a total 10-second read deadline. Oversized/stalled streams are cancelled and reader locks released. JSON uses fatal UTF-8 decoding. Webhook HMAC retains exact original bytes. Invalid bodies return generic errors; unconfigured requests do not start reading payloads.

Service URLs require HTTPS except exact local hosts (`localhost`, `127.0.0.1`, `[::1]`), reject embedded credentials, query/hash and non-root paths. Database protocols must be PostgreSQL. Configuration and readiness share the same validator. This does not replace database-host TLS policy.

The runtime role assertion remains mandatory. Pool connections have 10-second statement, 3-second lock and 15-second idle-transaction timeouts. Callback failures roll back; rollback failure preserves the original error and destroys the connection. Failures before successful BEGIN also discard the connection. Idle pool errors have a safe handler. Mock tests verify lifecycle; embedded SQL tests verify role/tenant policies. Hosted concurrency remains unverified.

Only the exact Wayl webhook path skips unrelated Supabase claims refresh in the proxy. CSP/no-store, service readiness, raw-body HMAC authentication and authoritative payment verification remain active. Other route authentication is unchanged. ExcelJS remains dynamically loaded; test concurrency is bounded without increasing test timeouts.

## Monitoring

`GET /api/admin/monitoring` requires verified Supabase identity and current central `support.read` permission. Tenant authority does not grant access. Responses are no-store. Missing services return 503, missing identity 401 and missing permission 403.

JSON reports `scope: current_process`, uptime, API/server error counters, transaction counts/failures, average/max transaction milliseconds and idle-connection error count. Values reset on process restart and do not aggregate serverless instances. A support read itself performs a transaction and affects totals.

5xx API errors emit JSON with only fixed event, status and generated request ID. Idle connection errors emit a fixed event. This module retains no bodies, tokens, headers, student names, actor IDs, URLs, database addresses or raw errors. Correlate the response request ID with server output. A protected collector and alerting remain deployment work.

## Accessibility

Closed mobile navigation is hidden from keyboard/accessibility navigation. Opening focuses the first link, traps Tab/Shift+Tab, marks content behind it inert, supports Escape and restores trigger focus. Desktop resize closes the drawer. A workspace skip link targets focusable main content.

Muted text and primary button foreground have improved contrast. Report metadata uses dt/dd pairs; horizontally scrolling report/attendance regions are focusable and named. Theme controls remain usable when browser storage is denied.

Pinned `@axe-core/playwright` scans initial landing/login, workspace modules, central demo and offline shell for WCAG 2 A/AA and 2.1 A/AA on desktop/mobile. Dark workspace and mobile focus lifecycle are tested. No rules or violations are excluded. This does not cover every dialog/theme/state or replace screen-reader review.

See [current verification](verification.md). External auth/database/provider services, distributed monitoring, production load tests, backup restore, deletion lifecycle and staging/production publication remain outstanding.
