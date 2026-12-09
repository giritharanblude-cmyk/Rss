# Architecture

Healthcare RSS News Reader. One public URL, a static React app on Cloudflare Pages, and a Node API on the owner's PC exposed through Tailscale Funnel. The database is Neon Postgres.

## One public URL and external services

```
Browser ──► https://news.example.com   (Cloudflare Pages)
                 │ static React app
                 │ /api/*  ── Pages Function ──►  Tailscale Funnel
                 │                                   │
                 │                                   ▼
                 │                              Owner PC / Node API
                 │                                   ├─ REST API
                 │                                   ├─ Scheduler (RSS fetch, digests, retries)
                 │                                   ├─ OpenWA socket adapter (external service)
                 │                                   └─ SMTP client (Hostinger)
                 │                                          │
                 │                                          ▼
                 │                                   Neon Postgres (free tier)
```

The browser only ever sees the Pages URL. The Pages Function forwards `/api/*` to `ORIGIN_BASE` and adds `ORIGIN_SECRET`; the current operational path uses Tailscale Funnel to reach the owner's PC. The database, mailbox, and origin host are not exposed in the browser.

Why the split:

- Cloudflare Pages serves the static frontend and runs the API proxy function.
- OpenWA must hold a persistent WhatsApp Web session.
- The scheduler must fire on a timer.
- The backend currently runs on the owner's PC and is available only while that PC is on. Funnel and Pages configuration are external operational setup, not provisioned by this repository.
- The OpenWA adapter is implemented, but no live OpenWA session is connected. The socket service is separate; the API container's named volume does not establish where the external service stores its session.

## Free-tier map

| Piece | Service | Notes |
|---|---|---|
| Frontend + single URL | Cloudflare Pages | Static build plus `functions/api/[[path]].ts` proxy function. |
| Database | Neon Postgres free tier | Pooled connection string with `sslmode=require`. Compute scales to zero; retry with backoff on connect. |
| Backend host | Owner PC, reached through Tailscale Funnel | PC availability is a runtime dependency; Funnel setup is external to the repository. |
| Email | Hostinger mailbox over SMTP | Port 465 SSL or 587 STARTTLS. |
| WhatsApp | OpenWA socket service | Adapter exists; live connection and external session persistence are unverified. |
| API proxy | Cloudflare Pages Function | Requires `ORIGIN_BASE` and `ORIGIN_SECRET`; forwards the API request to the Funnel origin. |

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

- The API connects to a separately hosted OpenWA socket service using `OPENWA_SOCKET_URL` and `OPENWA_API_KEY`.
- The app reports socket/session connectivity but does not render the QR code or provision a linked account; scan and manage the session on the OpenWA host.
- OpenWA is not connected to a live account in the audited main snapshot.
- Session storage, host access restrictions, backup, restore, and migration are external operational requirements and remain unverified. The named volume in `deploy/docker-compose.yml` is mounted into the API container and does not prove that the separate OpenWA service uses it.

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
/apps/web        React app (Cloudflare Pages)
/functions/api   Cloudflare Pages API proxy
/apps/api        Fastify backend + scheduler + OpenWA socket adapter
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

Created in Phase 1 and extended by migrations. The current Drizzle migration head at main `151474c` is `0016_dashboard_notes`; references to `0000`–`0002` in early phase reports describe historical migrations.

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
