# Architecture

Healthcare RSS News Reader. Cloudflare Pages project `rss` serves the production React build. A Fastify API runs in Docker on the owner's Windows PC and is exposed through Tailscale Funnel. PostgreSQL is on the Neon Primary branch.

## One public URL and external services

```
Browser ──► Cloudflare Pages project "rss"
                 │ static React app
                 │ /api/*  ── Pages Function ──►  Tailscale Funnel
                 │                                   │
                 │                                   ▼
                 │                              Owner Windows PC
                 │                                   └─ Fastify API (Docker)
                 │                                        ├─ Scheduler
                 │                                        ├─ OpenWA settings ──► Local OpenWA Docker service
                 │                                        ├─ SMTP client
                 │                                        └─ Neon PostgreSQL (Primary)
```

The browser only ever sees the Pages URL. The Pages Function forwards `/api/*` to `ORIGIN_BASE` and adds the `X-Origin-Secret` header from `ORIGIN_SECRET`; the current path uses Tailscale Funnel to reach the owner's PC. The database, mailbox, and origin host are not exposed in the browser.

Why the split:

- Cloudflare Pages serves the static frontend and runs the API proxy function.
- OpenWA must hold a persistent WhatsApp Web session.
- The scheduler must fire on a timer.
- The backend currently runs on the owner's PC and is available only while that PC is on. Funnel and Pages configuration are external operational setup, not provisioned by this repository.
- OpenWA runs as a separate local Docker service and is configured through the API's OpenWA settings. `PROGRESS.md` records that no WhatsApp session is currently connected. Session persistence and backup must be configured for the OpenWA service itself; an API-container volume does not establish its session storage.

## Free-tier map

| Piece | Service | Notes |
|---|---|---|
| Frontend + single URL | Cloudflare Pages project `rss` | Serves the production build plus `functions/api/[[path]].ts` proxy function. |
| Database | Neon PostgreSQL, Primary branch | Use the configured connection string. Restore-point branches may be used for recovery; validate before switching the API connection. |
| Backend host | Owner's Windows PC, using Docker Compose | The API runs from `deploy/docker-compose.yml`; PC availability is a runtime dependency. |
| Email | Hostinger mailbox over SMTP | Port 465 SSL or 587 STARTTLS. |
| WhatsApp | Separate local OpenWA Docker service | The API connects through its OpenWA settings; no live session is connected per `PROGRESS.md`. |
| API proxy | Cloudflare Pages Function | Requires `ORIGIN_BASE` and `ORIGIN_SECRET`; forwards the API request to the Funnel origin and adds the origin-secret header. |

Netlify configuration is retained as historical scaffolding, not the current hosting description. Verified limits and their implications are recorded in `DECISIONS.md`.

## Cloudflare Pages API proxy

`functions/api/[[path]].ts` forwards API requests to `ORIGIN_BASE` and sets `X-Origin-Secret` from `ORIGIN_SECRET`. Cloudflare Pages serves the SPA separately.

Operational requirements:

- Never commit the real secret.
- Set `ORIGIN_BASE` to the active Tailscale Funnel origin and `ORIGIN_SECRET` in the Pages Function environment.
- The backend rejects API requests lacking the correct `X-Origin-Secret`. Verify direct-origin rejection on the live deployment before treating deployment security as complete.
- Cookies are same-site because the browser sees one site: `httpOnly`, `Secure`, `SameSite=Lax`. No CORS configuration; never wildcard CORS.
- Long work (feed fetching, digest delivery, and large exports) runs as background work and returns a job status the UI polls. Do not rely on an unverified proxy time limit.

## Live updates without long connections

The application uses polling rather than Server-Sent Events or WebSockets.

- The dashboard polls `GET /api/dashboard/live` every 5 seconds (10 seconds when the tab is hidden, paused when offline).
- `ETag` / `If-None-Match` makes unchanged responses nearly free (304).
- Connection lights come from the same endpoint.
- The interval is a single config constant.

## OpenWA service and session

- OpenWA runs in a separate local Docker service. Configure the API's OpenWA settings to connect to that service.
- The app reports socket/session connectivity but does not render the QR code; scan and manage the session using the OpenWA service.
- `PROGRESS.md` records that OpenWA is not connected to a live account. Session persistence, access restrictions, backup, restore, and migration still need confirmation.
- The named volume in `deploy/docker-compose.yml` is mounted into the API container; it is not evidence that the OpenWA service's own session is persisted.

## Stack

| Layer | Choice |
|---|---|
| Frontend | React + Vite + TypeScript, Tailwind CSS, React Router, TanStack Query |
| Backend | Node.js 20 + TypeScript, Fastify, zod, pino |
| Database access | PostgreSQL via `pg` + Drizzle ORM, with migrations |
| RSS parsing | `rss-parser` with custom timeout and user agent |
| Scheduler | `node-cron` plus a DB-backed job table so jobs survive restarts |
| Email | `nodemailer` over Hostinger SMTP |
| WhatsApp | OpenWA socket client behind an adapter interface |
| Auth | Argon2id password hashing, signed JWT in an httpOnly cookie, hashed OTP table with expiry |
| Tests | Vitest (unit and API), Playwright (UI smoke) |
| Timezone | Store UTC; display and schedule in `Asia/Kolkata` by default |

## Repo layout

```
/apps/web        React production build (Cloudflare Pages project "rss")
/functions/api   Cloudflare Pages API proxy
/apps/api        Fastify backend + scheduler (Docker on owner Windows PC)
/packages/shared zod schemas and shared types
/deploy          docker-compose.yml and backup scripts
/docs            requirements, phase reports, runbook
netlify.toml     historical scaffolding; .env.example, AGENTS.md, PROGRESS.md
```

## Staying inside the free database limits

- Retention job: delete news older than 30 days and delivery records older than 180 days. Both values are configurable.
- Index only what is needed; never store duplicate text.
- `GET /api/health` reports approximate database size; Settings warns at 70% of the known cap.

## Data model

Created in Phase 1 and extended by migrations. The current Drizzle migration head on main is `0016_dashboard_notes`; references to `0000`–`0002` in early phase reports describe historical migrations.

- `users` (id, name, password_hash, role: `master` | `member`, email, created_at, disabled, dashboard_theme, dashboard_notes)
- `otp_codes` (id, user_id, purpose: `login` | `password_change`, code_hash, expires_at, attempts, used_at)
- `sources` (id, owner_user_id, name, website, rss_url, mode: `all` | `topics`, topics[], region, interval_minutes: 30 | 60 | 360, active, last_fetched_at, last_status, etag, last_modified)
- `news_items` (id, source_id, headline, summary, link, link_normalized, headline_signature, category, published_at, fetched_at, important, duplicate_of)
- `recipients` (id, owner_user_id, name, whatsapp_e164, email, topics[], channel: `whatsapp` | `email` | `both`, consent_status: `granted` | `revoked` | `pending`, consent_at, consent_note, unsubscribe_token)
- `alert_rules` (id, owner_user_id, kind: `digest` | `instant`, days_of_week[], time_local, timezone, topic_set_id, channels[], active)
- `topic_sets` and `keyword_categories` (owner-scoped reusable topic and keyword definitions)
- `alert_rule_sources` and `alert_rule_keyword_categories` (owner-validated alert-rule selections)
- `deliveries` (id, owner_user_id, recipient_id, channel, kind, subject_or_ref, status: `pending` | `delivered` | `retrying` | `failed`, attempts, last_error, queued_at, sent_at, news_item_ids[])
- `jobs` (id, type, payload, run_at, status, attempts, locked_until)
- `settings` (key, encrypted_value): SMTP details and admin sender info; secrets encrypted at rest
- `connection_status` (service: `whatsapp` | `email`, state, checked_at, detail)
- Dashboard theme and private notes are stored per user.
