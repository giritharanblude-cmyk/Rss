# PROGRESS

Current phase: 7
Gate mode: MANUAL
Milestone decision: Code Complete, Deploy Pending (development milestone; not production approval)
Last full green gate: fd669d0 (full gate predates later merged features)
Current audited main snapshot: 151474c (includes later feature-specific tests; this record update does not claim a new full gate)
Current Drizzle migration head: 0016_dashboard_notes

## Stabilisation phases A-C (2026-11-11)

This is the current operational status; earlier phase notes below are retained as historical records.

### Phase A: Stable backend address

- [x] Run the backend through Tailscale Funnel at `blude-lstx003.tailc42c8b.ts.net` in the background. After a full PC restart, with no manual commands, the Pages Function's `/api/health` returned HTTP 200.

### Phase B: Security and SMTP

- [x] SMTP health configuration fix: commit `35fb3bb`, merged in `bf0384a`. Live `/api/health` reports `smtp` status `ok`.
- [x] Key-rotation recovery tests: commit `e120606`, merged in `49e46e7`.
- [x] Contact-prefix legacy encryption fix: commit `e7a11b6` is already on `main`.

### Phase C: Live account verification

- [x] Rotate the Hostinger mailbox password and Neon database password; confirm the old credentials are invalid.
- [x] Verify OTP login end to end on the live Pages site.

### Current open items

- The Pages Function depends on the Tailscale Funnel address and `ORIGIN_BASE`.
- `PUBLIC_APP_ORIGIN` must match the active Pages deployment.
- The OpenWA adapter is locally implemented and tested, but no WhatsApp session is connected; live linking and sends remain pending.
- The backend runs on the owner PC and is available only while that PC is on.
- The master password was reset for the fresh database.
- The `v1.0.0` tag has not been created, pending owner review.

### Merged feature updates on main (audited at 151474c)

The following features are locally implemented and tested in the merged main tree. These focused tests do not replace a new full gate or live-service verification.

- [x] Sender reconnect watchdog with bounded backoff, QR-required pause, and recovery tests (`apps/api/src/delivery/connections.test.ts`).
- [x] Optional no-news digest notice with idempotent enqueue and restart coverage (`apps/api/src/delivery.test.ts`).
- [x] Per-rule source selection with owner validation and UI tests (`apps/web/src/pages/AlertsPage.test.tsx`, `apps/api/src/recipients.test.ts`).
- [x] Retention defaults: 30 days for news and 180 days for delivery records (`apps/api/src/rss.test.ts`).
- [x] Owner-scoped topic sets and custom keyword categories (`apps/api/src/topic-sets.test.ts`, `apps/api/src/keyword-categories.test.ts`).
- [x] Delivery log listings and exports scoped to the signed-in owner (`apps/api/src/delivery.test.ts`).
- [x] Personal dashboard redesign, charts, favorites, sorting/export, color settings, and private notes (`apps/web/src/pages/HomePage.test.tsx`, `apps/api/src/dashboard.test.ts`).
- [x] Cloudflare Pages API proxy code and a manually verified Pages-to-Tailscale-Funnel health path. Funnel provisioning is external to this repository; retain the live check as operational evidence, not an automated test.
- [ ] OpenWA session persistence, access restrictions, backup/recovery, and live account linking still need confirmation. OpenWA runs as a separate local Docker service configured through the API's OpenWA settings; the API container's volume does not prove the OpenWA service's session is persisted.

## Phase 0: Discovery, Foundation, and Free-Stack Proof

- [x] Read requirements docx and master prompt; inspect empty repo
- [x] Create state files (PROGRESS, DECISIONS, OPEN_QUESTIONS, .env.example)
- [x] Write docs/ARCHITECTURE.md
- [x] Record verified free-tier limits in DECISIONS.md
- [x] Scaffold monorepo (workspaces, tsconfig, eslint, prettier, vitest, CI)
- [x] Add initial Netlify scaffolding (historical), API Dockerfile, and deploy/docker-compose.yml; current frontend/API proxy is Cloudflare Pages.
- [x] Implement GET /api/health with passing test (verify: `npm test`, `docker compose up`, curl OK)
- [x] Implement placeholder web page with passing test (`App.test.tsx`)
- [ ] Free-stack proof: Neon connect + trivial migration — tooling is ready, but the proof was not run because credentials were unavailable (OPEN_QUESTIONS 15).
- [x] Build the arm64 image and verify the Chromium binary version; this did not prove a headless page render.
- [ ] Headless Chromium render smoke — blocked because QEMU hangs locally; needs a real arm64 VM (OPEN_QUESTIONS 20).
- [x] Run gate checklist and write docs/phase-reports/PHASE-0.md

## Phase 1: Database and Authentication

- [x] Audit existing Phase 1 snapshot against requirements and identify fixes
- [x] Verify full data-model migrations and single-master seed behavior
- [x] Verify login, OTP, password-change, member-management, and origin protection
- [x] Verify rate limiting, generic errors, lockout, and secret-safe logging
- [x] Verify mock and Hostinger SMTP adapters, including status verification (real SMTP needs credentials)
- [x] Verify login and app-shell UI requirements
- [x] Run lint, typecheck, test, and build; resolve Phase 1 regressions
- [x] Complete acceptance-criteria and secret review; document credential blockers
- [x] Write docs/phase-reports/PHASE-1.md and commit completed Phase 1 work (commit 6684ef3)

## Phase 2: RSS Engine

- [x] Inspect existing schema, implement source/news repositories and API routes
- [x] Implement RSS/Atom parsing, normalization, categorization, topic filtering, and deduplication
- [x] Implement background feed fetching with timeout, retry, conditional requests, and isolated failures
- [x] Implement retention job: 30-day news and 180-day delivery rows.
- [x] Add source management UI with validation, test-feed job, pause, edit, and delete
- [x] Add fixtures and focused tests for RSS, Atom, filtering, categories, dedupe, failures, retention, and schema
- [x] Run lint, typecheck, test, build, and focused format checks (full format check reports 16 untouched files)
- [x] Complete Phase 2 acceptance and secret review; document credential/environment blockers
- [x] Write docs/phase-reports/PHASE-2.md and commit Phase 2 work

Phase 2 approval recorded on 2026-11-04: `APPROVED PHASE 2` for gate commit `d15909c`.

Open items carried forward: `OPEN_QUESTIONS.md` items 15 (live Neon/PostgreSQL verification needs credentials) and 20 (headless Chromium render smoke needs a real arm64 VM); Phase 2 also used fixture feeds rather than live external feeds (see `docs/phase-reports/PHASE-2.md`).

## Phase 3: Landing Page, Live Dashboard, and News Feed

- [x] Implement authenticated live dashboard API, ETag polling, and news-feed queries/importance action
- [x] Build six-module landing navigation and responsive dashboard/news feed UI
- [x] Add focused API and UI tests, including filtering, polling, and 360px layout
- [x] Run lint, typecheck, test, build, and Phase 3 acceptance checks
- [x] Write `docs/phase-reports/PHASE-3.md` and stop at the manual gate (commit d3b7d98)

Phase 3 approval recorded on 2026-11-04: `APPROVED PHASE 3` for gate commit `9a0a6d9`. Clean worktree validation passed from `D:\Rss-phase3` on tag `phase-3-complete`.

## Phase 4: Recipients, Consent, and Alerts and Schedule

- [x] Implement validated recipient management, consent tracking, and token-based public pages
- [x] Implement digest and instant alert rules, consent-safe preview, topic matching, and caps
- [x] Build Recipients and Alerts & Schedule UI and add them to the six-module navigation
- [x] Add focused API, UI, consent, validation, and preview tests
- [x] Run lint, typecheck, test, build, and Phase 4 acceptance checks
- [x] Write `docs/phase-reports/PHASE-4.md` and stop at the manual gate

Phase 4 approved on 2026-11-04: `APPROVED PHASE 4` for gate commit `2a3d33c`. Clean worktree validation passed (`npm ci`, lint, typecheck, unit tests, build, and Playwright; Playwright passed on three consecutive runs). Live Neon verification and real SMTP/WhatsApp credentials remain open (see `OPEN_QUESTIONS.md` items 15–17).

## Phase 5: Delivery (WhatsApp, Email, Queue, Delivery Log)

- [x] Implement WhatsApp and email adapters, with safe mock implementations for tests
- [x] Build message templates, consent-safe durable delivery queue, retries, and STOP handling
- [x] Add Settings connection controls, Delivery Log filters/exports/resend, and Send now actions
- [x] Add periodic and on-demand connection status checks for the dashboard
- [x] Add queue, retry, restart-resume, STOP, export, and connection status tests
- [x] Run lint, typecheck, test, build, and Phase 5 acceptance checks
- [x] Write `docs/phase-reports/PHASE-5.md` and stop at the manual gate

Phase 5 approved on 2026-11-04: `APPROVED PHASE 5` for code commit `7552f5b`. The local database copy run was not performed. The `contact:` prefix edge case was fixed and tested later in Phase 7 (`7.8.2`); the production backfill remains pending. Real Neon, SMTP, and WhatsApp verification remain blocked on credentials (items 15–17). The OpenWA socket client does not expose QR data; scan QR on the external OpenWA service host and treat app status as socket connectivity only.

### Open Phase 5 items — WhatsApp session and contact data

- **Confirm session storage placement:** Compose mounts `openwa_session:/data/openwa` into the API service, while OpenWA is configured as a separate socket service (`deploy/docker-compose.yml`, `.env.example`). Verify whether the external OpenWA process actually uses persistent storage; the current configuration does not establish that.
- **Document and restrict OpenWA access:** The API connects to the configured socket URL with `OPENWA_API_KEY` (`apps/api/src/delivery/openwa.ts`, `deploy/docker-compose.yml`). The external service's host-level access policy and network restrictions are unspecified. Document who administers the host and restrict the socket to the API and authorized operators.
- **Define session migration and recovery:** Document backup/restore and migration of the external session, including updating `OPENWA_SOCKET_URL` and `OPENWA_API_KEY`; rescan if the session cannot be preserved.
- **Recipient contact encryption:** Phone numbers and email addresses are now encrypted at rest using the existing AES-256-GCM helper; repository reads decrypt them for application use. Implemented in `7552f5b`. Name, topics, consent note, and unsubscribe token remain ordinary database fields (`apps/api/src/db/schema.ts:118-127`).

### Phase 5b: Recipient contact encryption verification and key findings

- Commit `7552f5b` verification in a clean worktree: lint passed (exit 0), typecheck passed, 76 tests passed, build passed, and Playwright passed twice (2/2 runs).
- `npm ci` warned that `cosmiconfig@10.0.1` expects Node `^22.18 || >=24`; this machine runs Node `20.19.5`.
- Playwright does not require API environment variables: its webServer starts only the Vite web app (`apps/web/playwright.config.ts:10-14`) and the test intercepts and mocks `/api/**` (`apps/web/e2e/dashboard.e2e.ts:45-63`). Do not treat Playwright as an API startup or environment-variable check.
- **Production key custody remains open:** The transactional rotation CLI and runbook procedure are implemented and tested (`7.8.3`), but the production `SETTINGS_ENCRYPTION_KEY` has not been provisioned and custody/recovery are not established. Store it separately from database backups and follow the documented backup-first rotation procedure.
- Recipient phone/email filtering runs in application memory after decryption; these values cannot be searched with ordinary database ciphertext predicates. There are no database-level uniqueness checks on recipient phone or email.
- **Before running the backfill on a copy:** the `contact:` prefix handling was fixed in `7.8.2`; the migration now recognizes only the complete encrypted envelope. Still inspect and record legacy values during the required database-copy run.
- **Open item:** The live database migration/backfill has not yet been run; verify it against a database copy before production.

## Phase 6: Settings, Roles, and UX Completion

Complete and approved on 2026-11-05.

- [x] Audit existing Settings, member-management, role authorization, database-size health reporting, navigation, and shared UI states; record the member permissions decision in `DECISIONS.md`.
- [x] Complete Settings as the single home for WhatsApp and Email connection controls, status, last-checked time, and the database-size warning when storage exceeds 70% of the known cap.
- [x] Move master-only member management into Settings and support adding members, disabling members, and resetting access; keep the main navigation at six modules.
- [x] Enforce role behavior: member-owned Sources, Recipients, and Alert Rules are owner-scoped; Settings and member administration remain master-only. Marking news important remains master-only.
- [x] Add shared loading skeletons and toasts, error/retry states, and destructive-action confirmations across the relevant pages. (commit `c915845`)
- [x] Complete and verify the accessibility pass for keyboard navigation, labels, contrast, and non-color status cues (commit `3fd225f`): new Playwright test covers skip link, focus indicator, keyboard navigation, control labels, and word-based status cues; Lighthouse 12.8.2 scored 100 on all seven audited pages (see `docs/phase-reports/PHASE-6.md`).
- [x] Add demo-data seed and clear commands for clearly marked sample sources, items, and recipients (commit `500f48f`), with canonical category values fixed in commit `3fd225f`.
- [x] Stabilize the web test runner for constrained CI memory and fix strict TypeScript test typing regressions (commit `57f6014`).
- [x] Add focused API and UI role checks; on 2026-11-04 `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build` all exited 0.
- [x] Run demo seed and clear against a disposable review database (2026-11-05): local Docker `postgres:16-alpine`, seed 0 → 2 sources / 2 items / 2 recipients, repeat seed idempotent, clear 0 leaves no rows and preserves a non-demo sentinel row.
- [x] Per-commit checks: `7429253` and `c915845` had lint/typecheck/test exit 0/0/0. The 2026-11-05 fresh-session gate run had lint 0, typecheck 0, test 0 (64 API + 17 web + 2 shared tests), build 0, and Playwright 2/2 serialized; the earlier worker/OOM failures did not recur (item 23 closed). A clean-worktree run at `3fd225f` first crashed two Chromium launches at startup, so Playwright now runs one worker.
- [x] Write `docs/phase-reports/PHASE-6.md` with implementation, run instructions, verification evidence, Lighthouse scores, known gaps, and assumptions.

Phase 6 approved on 2026-11-05: `APPROVED PHASE 6` for gate commit `f6aeadc`; tag `phase-6-complete`. Accepted limits: Lighthouse ran against fixed sample data; demo data was verified on a disposable database only; Playwright runs serially on this host; the 848 kB bundle is deferred to Phase 7; live Neon, SMTP, and WhatsApp remain credential-blocked; `npm audit` reports 16 moderate advisories, none high or critical.

### Phase 6 acceptance criteria

- [x] Settings contains both connection panels with status and last-checked time, plus a database-size warning above 70% of the known cap.
- [x] Member management is available only to masters in Settings; members are blocked from Settings writes and member management.
- [x] Role behavior is verified: masters can do everything; members can use News Feed, view Delivery Log, and view Sources and Recipients without write access.
- [x] The primary navigation contains exactly six modules.
- [x] Empty, loading, and error states are present where applicable; destructive actions require confirmation; feedback uses toasts; accessibility supports keyboard navigation, labels, sufficient contrast, and cues beyond color alone. Evidence: Playwright `e2e/accessibility.e2e.ts` passes and `scripts/a11y-review-server.mjs` exposes the built pages for Lighthouse.
- [x] Demo data can be seeded and cleared cleanly, and sample sources, items, and recipients are identifiable as demo data (`[DEMO]` names/headlines). Verified against a disposable `postgres:16-alpine` container on 2026-11-05.
- [x] Lighthouse accessibility score is at least 90 on the main pages. Scores (Lighthouse 12.8.2, production build, review server with sample API data): dashboard 100, News Feed 100, Sources 100, Recipients 100, Alerts & Schedule 100, Delivery Log 100, Settings 100.
- [x] Lint, typecheck, tests, and build pass (2026-11-05, exits 0/0/0/0); the phase report records evidence for every criterion.

## Phase 7: Hardening, Deployment, and Handover

Planned 2026-11-05 on branch `phase/7-hardening-deploy` from `main` at `f4dacdf`. Reconciled 2026-11-05: 39 unique tasks, each with one classification. On 2026-11-05 the user accepted **Code Complete, Deploy Pending** as a development milestone only. Phase 7 is not closed; the manual deployment/release gate has not passed and this is not production approval.

Existing completion marks for `7.1.3`, `7.1.4`, `7.1.6`, `7.3.1`, and `7.3.2` were verified and retained. The human approved deferring `7.2.1` (extra indexes) and `7.2.5` (bundle splitting); see `DECISIONS.md`. All remaining needs-human deployment and verification tasks remain open.

Legend: **buildable locally** = can be implemented and verified in this repo on this host; **needs human** = requires an account, external service, credentials, hardware, or final sign-off.

### Task counts

| Classification    | Count  |
| ----------------- | ------ |
| Buildable locally | 28     |
| Needs human       | 11     |
| **Total**         | **39** |

Counts cover the task list below; acceptance criteria are gate checks and are not counted as tasks. Every task has exactly one classification.

### Tasks

**7.1 Security review**

- [x] `7.1.1` buildable locally — Audit every route for input validation and confirm each body, query, and params value is parsed with the shared zod schemas; add regression tests for rejected payloads. (verified on Node 20.19.5: lint/typecheck/test/build passed; API 73, web 17, shared 2)
- [x] `7.1.2` buildable locally — Verify session cookies are `HttpOnly`, `Secure` in production, `SameSite` scoped correctly, and cleared on logout; add tests. (verified on Node 20.19.5: lint/typecheck/test/build passed; API 74, web 17, shared 2)
- [x] `7.1.3` buildable locally — Add CSRF protection for state-changing requests (same-site origin check and/or token) and tests proving cross-origin writes are rejected. (commit `debf2cd`)
- [x] `7.1.4` buildable locally — Add security headers (helmet or equivalent: CSP, HSTS, `X-Content-Type-Options`, frame protection, referrer policy) and assert them in API tests. (commit `debf2cd`)
- [x] `7.1.5` buildable locally — Run `npm audit`; 2026-11-05 results: 16 moderate, 0 high, 0 critical. No high or critical advisories to resolve; triage is recorded in the Phase 7 report.
- [x] `7.1.6` buildable locally — Add log scrubbing so passwords, OTPs, cookies, JWTs, SMTP/OpenWA credentials, recipient contacts, and unsubscribe tokens never reach logs; add tests. (commit `57ac195`)
- [x] `7.1.7` buildable locally — Confirm SMTP passwords and recipient contacts remain encrypted at rest and that no route returns secret values; extend tests. (verified on Node 20.19.5: lint/typecheck/test/build passed; API 74, web 17, shared 2)
- [x] `7.1.8` buildable locally — Enforce the origin secret for API requests and test that browser login requests without it are rejected.
- [ ] `7.1.9` needs human — Verify on the deployed Cloudflare Pages/Tailscale Funnel path that direct traffic bypassing the proxy is refused.

**7.2 Performance**

- [ ] `7.2.1` buildable locally — Review and add missing indexes for links, `published_at`, category, and delivery status; ship a Drizzle migration plus snapshot. **Deferred by human approval; see `DECISIONS.md`.**
- [x] `7.2.2` buildable locally — Review hot queries (feed, dashboard, deliveries, recipients) for full scans and N+1 patterns; fix and cover with tests. (PostgreSQL filters due sources and eligible recipients before loading rows; query regression tests; lint/typecheck/test/build verified on Node 20.19.5: API 78, web 17, shared 2)
- [x] `7.2.3` buildable locally — Enforce and test pagination limits on every list endpoint. (Bounded and validated pagination for sources, recipients, members, and alert rules; regression-tested list page metadata and rejection of oversized page sizes across list routes; Node 20.19.5 lint/typecheck/test/build verified: API 80, web 17, shared 2)
- [ ] `7.2.4` buildable locally — Benchmark every API route locally and record timings for the current Cloudflare Pages/Tailscale Funnel path.
- [ ] `7.2.5` buildable locally — Reduce the deferred 848 kB web bundle via route-level code splitting and re-check the Vite size warning. **Deferred by human approval; see `DECISIONS.md`.**
- [ ] `7.2.6` needs human — Confirm response times through the deployed Cloudflare Pages/Tailscale Funnel path and against live Neon latency.

**7.3 Observability**

- [x] `7.3.1` buildable locally — Add structured JSON logs with request id, route, status, duration, and actor, plus redaction tests. (commit `57ac195`)
- [x] `7.3.2` buildable locally — Extend `/api/health` with per-component status (database, SMTP, OpenWA, scheduler) and tests; keep it safe to expose publicly. (commit `0e60938`)

**7.4 Backups**

- [x] `7.4.1` buildable locally — Add a compressed `pg_dump` backup script with seven-file retention, failure logging, and a dry-run retention test.
- [x] `7.4.2` buildable locally — Write a weekly OpenWA session-volume archive script with rotation. (Added compressed OpenWA session archives, seven-archive retention, safe dry-run, and empty-volume guard; documented weekly host scheduling; archive/rotation regression tests; lint/typecheck/test/build verified on Node 20.19.5: API 84, web 17, shared 2)
- [x] `7.4.3` buildable locally — Document restore steps for both database and OpenWA session archives, and test the restore against a disposable database. (Runbook documents isolated PostgreSQL restore and staged OpenWA recovery/rollback; verified a PostgreSQL 18 custom dump restored into a disposable database with fixture data intact, plus OpenWA archive extraction in regression test; lint/typecheck/test/build verified on Node 20.19.5: API 84, web 17, shared 2)
- [ ] `7.4.4` needs human — Install, schedule, and verify both backup jobs on the backend host and Neon.

**7.5 Deploy**

- [x] `7.5.1` buildable locally — Implement the Cloudflare Pages API proxy in `functions/api/[[path]].ts`; it forwards to `ORIGIN_BASE` and injects `ORIGIN_SECRET`. Netlify files are historical scaffolding.
- [x] `7.5.2` buildable locally — Bind the API to loopback, require production secrets, add a health check, and validate Docker Compose.
- [ ] `7.5.3` buildable locally — Update the runbook for the owner-PC/Tailscale Funnel deployment, host access, power/restart behavior, OpenWA session placement, and recovery; remove obsolete VM idle-reclaim instructions.
- [ ] `7.5.4` needs human — Verify the Cloudflare Pages project, environment variables, custom domain, and HTTPS on the active deployment.
- [ ] `7.5.5` needs human — Verify the owner-PC backend host stays available as required and document/provision an approved fallback host if needed.
- [ ] `7.5.6` needs human — Supply live Neon, SMTP, OpenWA, `JWT_SECRET`, `SETTINGS_ENCRYPTION_KEY`, and `ORIGIN_SECRET` credentials.

**7.6 Documentation**

- [x] `7.6.1` buildable locally — Add `README.md` for the app, local setup, checks, and deployment overview.
- [x] `7.6.2` buildable locally — `docs/RUNBOOK.md` covers deployment, operations, and restore; finalize key-rotation operator steps after tooling task `7.8.3` is implemented. (Documented backup-first, maintenance-window rotation, key cutover, verification, and rollback steps for atomic rotation tooling; lint/typecheck/test/build verified on Node 20.19.5: API 84, web 17, shared 2)
- [ ] `7.6.3` buildable locally — Write `docs/USER_GUIDE.md` in plain language for non-technical staff, per module.

**7.7 Final regression**

- [x] `7.7.1` buildable locally — Run lint, typecheck, tests, build, and Playwright; record evidence. (Final full gate on Node 20.19.5: lint/typecheck/test/build/Playwright exit 0; API 86, web 17, shared 2; Playwright 2 passed)
- [x] `7.7.2` buildable locally — Map all 129 non-empty source paragraphs to a feature, test/evidence, and status in `docs/requirements/TRACEABILITY.md`.
- [x] `7.7.3` needs human — Approve every requirement marked Deferred and provide the reason recorded in the table. (Nine live-account requirement groups and the two performance deferrals are human-approved as Deferred, not completed; prerequisites and verification criteria are recorded in `docs/requirements/TRACEABILITY.md` and the Phase 7 report.)
- [ ] `7.7.4` needs human — Perform the fresh-deploy check on a clean backend host and Cloudflare Pages project from the docs alone.
- [ ] `7.7.5` needs human — Create tag `v1.0.0` after final approval.

**7.8 Data migration and key management (Phase 5 follow-ups)**

- [ ] `7.8.1` needs human — Run the encryption backfill against a copy of the production database and record the result, including any skipped or legacy values.
- [x] `7.8.2` buildable locally — Fix the `contact:` prefix edge case so legacy plaintext phone or email values that start with `contact:` are detected instead of being silently skipped as already encrypted; add tests. (Migration now recognizes only the complete encrypted envelope and encrypts legacy `contact:` values; regression tests verify phone/email remain readable after migration; lint/typecheck/test/build verified on Node 20.19.5: API 84, web 17, shared 2)
- [x] `7.8.3` buildable locally — Implement `SETTINGS_ENCRYPTION_KEY` rotation with a re-encryption path for SMTP settings and recipient contacts, including tests for re-encrypted reads and interrupted-rotation recovery. (Added transactional rotation CLI for SMTP settings and recipient contacts; tests verify new-key reads, old-key rejection, and rollback after an injected interruption; lint/typecheck/test/build verified on Node 20.19.5: API 86, web 17, shared 2)
- [ ] `7.8.4` needs human — Establish production key custody: generate and store the key in a secret manager, and document access, recovery, and separation from database backups.

### Phase 7 acceptance criteria

Acceptance criteria are verified at the phase gate; they are gate checks, not tasks, and are excluded from the task counts above.

- [x] Traceability table lists every requirement as Done, or Deferred with a human-approved reason. (All Deferred items have human approval plus reason, prerequisite, and verification criteria; live verification remains open.)
- [x] `npm audit` shows no high or critical issues, or each is documented. (2026-11-05 audit: 16 moderate, 0 high, 0 critical; moderate advisories documented in `docs/phase-reports/PHASE-7.md`.)
- [ ] A fresh deploy from the docs alone works on a clean backend host and Cloudflare Pages project, and the app is reachable on the single URL.
- [ ] A request sent directly to the origin without the secret is rejected.
- [ ] Final tag `v1.0.0` is created after human approval.
- [x] Lint, typecheck, tests, build, and Playwright pass and the phase report records evidence. (Final full gate on Node 20.19.5: all exit 0; API 86, web 17, shared 2; Playwright 2 passed.)
- [ ] Backups run on schedule, restore is documented and proven, and the retention and cleanup jobs are active.

### Deferred requirements and outstanding blockers

- Nine live-account requirement groups remain **Deferred**, not completed; their approval, reason, prerequisite, and verification criteria are in `docs/requirements/TRACEABILITY.md`. R129 is a separately approved hosting requirement whose source text names Netlify; the current code uses Cloudflare Pages. Fresh-deploy, domain, and direct-origin checks remain open.
- `7.2.1` extra database indexes and `7.2.5` route-level bundle splitting remain approved, scope-based deferrals; they are not represented as delivered.
- Remaining local build work: `7.2.4` route benchmarks, `7.5.3` current-host runbook, and `7.6.3` plain-language user guide.
- Remaining deployment/production blockers: `7.1.9` direct-origin bypass verification; `7.2.6` live Pages/Funnel/Neon latency; `7.4.4` install and verify scheduled backups on the backend host/Neon; `7.5.3` document current-host operation and recovery; `7.5.4` verify Cloudflare Pages, domain, and HTTPS; `7.5.5` verify the backend host and any approved fallback; `7.5.6` provision production Neon/SMTP/OpenWA and application secrets; `7.7.4` fresh deploy from docs on a clean backend host/Pages project; `7.8.1` encryption backfill on a production database copy; and `7.8.4` production encryption-key custody and recovery.
- `7.7.5` release tag `v1.0.0` is intentionally not created; it remains gated on final human approval. Phase 7 remains open and deployment approval has not been granted.
