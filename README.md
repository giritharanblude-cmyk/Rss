# Healthcare RSS News Reader

A single-URL web app for collecting healthcare news from RSS feeds, classifying and deduplicating items, and sending consent-based email and WhatsApp updates. Cloudflare Pages project `rss` serves the production React build. A Fastify API runs in Docker on the owner's Windows PC and is exposed through Tailscale Funnel. PostgreSQL is hosted on Neon. The app stores feed headlines, summaries, and links, not full articles.

## Production hosting

- **Frontend:** Cloudflare Pages project `rss` serves the production build.
- **API:** Fastify runs in Docker on the owner's Windows PC using `deploy/docker-compose.yml`. The API is exposed through Tailscale Funnel.
- **API proxy:** `functions/api/[[path]].ts` forwards `/api/*` requests to the Funnel origin and adds the `X-Origin-Secret` header from the Pages environment.
- **Database:** Neon PostgreSQL, Primary branch. For recovery, use Neon restore-point branches generally and validate a branch before changing the API connection.
- **WhatsApp:** OpenWA runs as a separate local Docker service. The API connects through its OpenWA settings. `PROGRESS.md` records that no WhatsApp session is currently connected.

`PROGRESS.md` records a successful `/api/health` check through Pages and Funnel after a full PC restart. Direct-origin rejection and live OpenWA linking remain pending; see the current progress record before treating these as verified.

The files under `netlify/` and `netlify.toml` are historical scaffolding. In particular, `netlify/edge-functions/origin-secret.js` is not used by the current Cloudflare Pages deployment.

## Requirements

- Node.js 20 and npm
- PostgreSQL for a local API instance; production uses Neon
- SMTP and OpenWA services for live email and WhatsApp delivery

## Local setup

Install dependencies and configure the API environment using the variable names and safe placeholders in `.env.example`. The API reads environment variables from its process; do not commit a populated `.env`.

```sh
npm ci
npm run dev -w @healthcare/api
```

The API requires `JWT_SECRET` and `SETTINGS_ENCRYPTION_KEY`; a working database and `MASTER_EMAIL` are required for normal startup. Database migrations run when the API starts. Create the initial master with `MASTER_NAME`, `MASTER_EMAIL`, `MASTER_PASSWORD`, `DATABASE_URL`, and `SETTINGS_ENCRYPTION_KEY` set in the operator environment:

```sh
npm run seed:master -w @healthcare/api
```

Run the web development server separately:

```sh
npm run dev -w @healthcare/web
```

For browser-to-API development, provide a local proxy for `/api/*`; the Vite server alone serves the frontend.

## Checks

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e -w @healthcare/web
```

## Deployment

Review [the architecture](docs/ARCHITECTURE.md) and follow [the operations runbook](docs/RUNBOOK.md). Production secrets belong in the Windows host's protected environment and the Cloudflare Pages project environment, never in the repository. `.env.example` lists application settings; the runbook describes the Pages origin secret, Docker API host, Funnel, backups, and operational recovery.
