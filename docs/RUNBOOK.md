# Operations runbook

## Deploy

Cloudflare Pages project `rss` serves the production web build. Its Pages Function at `functions/api/[[path]].ts` forwards `/api/*` to `ORIGIN_BASE` and adds the `X-Origin-Secret` header from `ORIGIN_SECRET`. Set those values in the Pages project environment; keep the secret out of Git.

The Fastify API runs in Docker on the owner's Windows PC using `deploy/docker-compose.yml`. Create a protected `.env` from `.env.example` and set `DATABASE_URL` for Neon Primary, `PUBLIC_APP_ORIGIN`, `ORIGIN_SECRET` (at least 16 characters), `JWT_SECRET` (at least 32 characters), `SETTINGS_ENCRYPTION_KEY` (32 bytes encoded as hex or Base64), and `MASTER_EMAIL`. Expose the API through Tailscale Funnel and set `ORIGIN_BASE` to that Funnel origin. The `PROGRESS.md` record confirms `/api/health` returned HTTP 200 through Pages and Funnel after a full PC restart; live direct-origin rejection remains pending.

OpenWA runs as a separate local Docker service for WhatsApp. Configure the API's OpenWA settings to connect to that service. `PROGRESS.md` records that no WhatsApp session is currently connected; do not treat the adapter's presence as live account verification.

From PowerShell at the repository root, start the API stack:

```powershell
docker compose --env-file .env -f deploy/docker-compose.yml up -d --build
docker compose --env-file .env -f deploy/docker-compose.yml ps
```

Confirm the API container is healthy, then check the Pages URL and sign-in. Set SMTP variables as needed; the application also supports configuring email and OpenWA connections in Settings. Seed the master once by supplying `MASTER_NAME`, `MASTER_EMAIL`, `MASTER_PASSWORD`, `DATABASE_URL`, and `SETTINGS_ENCRYPTION_KEY` to the operator environment and running `npm run seed:master -w @healthcare/api`.

The example environment file documents optional SMTP (`SMTP_*`, `MAIL_FROM_*`), OpenWA (`OPENWA_*`), master-seed, timezone, retention, and polling settings. Never commit the production `.env`.

## WhatsApp relink

Start the separate local OpenWA Docker service and use its operator interface to scan the QR code with the intended WhatsApp account. Configure the service URL and API key in the API's OpenWA settings. Confirm the account remains connected and the WhatsApp indicator updates in Settings. Do not start a second session for the same account. The OpenWA service owns its session data; the API container's named volume is not an OpenWA session backup. The current `PROGRESS.md` record says no session is connected.

## Stuck delivery queue

Check Delivery Log for failed or retrying rows and use the UI's retry action for a failed delivery. Check API logs with `docker compose --env-file .env -f deploy/docker-compose.yml logs --tail=200 api` and confirm database, SMTP, and OpenWA health. Do not edit queue rows directly in the database; preserve the delivery history.

## PostgreSQL backup and restore

Install the PostgreSQL client tools on the host that runs the backup. Set `DATABASE_URL` and `BACKUP_DIR` in the protected operator environment, then run:

```sh
node deploy/backup-postgres.mjs --dry-run
node deploy/backup-postgres.mjs
```

The script writes compressed custom-format dumps, reports failures without printing credentials, and retains the seven newest dumps. Schedule it with the host's protected scheduler/secret mechanism and monitor its logs.

To validate or restore a dump, use a **new disposable database**, not production. Set `BACKUP_FILE`, `DATABASE_ADMIN_URL` (a protected URL for a database with permission to create databases), and `RESTORE_DATABASE_URL` (a protected URL to the newly created disposable database):

```sh
pg_restore --list "$BACKUP_FILE"
createdb --maintenance-db="$DATABASE_ADMIN_URL" "$RESTORE_DATABASE_NAME"
pg_restore --exit-on-error --no-owner --dbname="$RESTORE_DATABASE_URL" "$BACKUP_FILE"
psql "$RESTORE_DATABASE_URL" -v ON_ERROR_STOP=1 -c '\dt'
```

Review the restored schema and application data before treating the backup as usable. Keep the disposable database isolated from production, and drop it only after validation. For an approved production recovery, restore into a new database first, verify it, then coordinate the connection switch; do not overwrite a live database as a test.

## OpenWA session archive

Set `OPENWA_SESSION_DIR` to the OpenWA service's actual persistent session directory and `OPENWA_BACKUP_DIR` to a protected location outside that directory. The session archive contains account credentials; restrict access to the archive and its storage. Verify the source path before scheduling because OpenWA may run separately from the API container.

```sh
node deploy/backup-openwa.mjs --dry-run
node deploy/backup-openwa.mjs
```

The script writes compressed archives and retains the seven newest. Schedule it weekly using the host's protected scheduler environment (for example, Sunday at 03:00 with `0 3 * * 0`). Monitor its logs and confirm that each archive is created successfully.

To restore, work on the owner's Windows PC where the OpenWA Docker service runs. Set `OPENWA_ARCHIVE` and `OPENWA_SESSION_DIR` to the verified archive and the session path used by that service. Confirm the path is accessible to the backup process. Stop the OpenWA container, restore to a staging directory or volume, inspect the restored files, and start the service. Keep the archive and current session intact until validation. Use the OpenWA service's Docker configuration to stop and start its container; do not assume the API container's volume is the OpenWA session.

Confirm the service reconnects and the expected account session is usable. If it does not, stop the OpenWA container, restore the previous volume or session directory, and restart. Keep the prior session and archive until recovery is verified; session data is sensitive.

## Neon asleep or over its limit

If Neon has scaled to zero, allow the first connection to wake it and retry after checking `/api/health`. For a quota or storage warning, check the Neon dashboard and the app's database-size indicator, then verify retention is running before investigating growth. Do not delete database data manually; retain a backup before approved cleanup.

## Encryption-key rotation

The rotation utility re-encrypts saved SMTP settings and recipient email/phone values in a single database transaction. Before starting, make and verify a database backup, retain both keys in the protected secret manager, and arrange a maintenance window. Never put key values in command arguments or logs.

On the API host, stop the API and prepare a shell with `OLD_SETTINGS_ENCRYPTION_KEY` set to the currently deployed key and `NEW_SETTINGS_ENCRYPTION_KEY` set to a newly generated 32-byte key (hex or Base64). Build the image containing the rotation utility, then run it once against the production database:

```sh
docker compose --env-file .env -f deploy/docker-compose.yml stop api
docker compose --env-file .env -f deploy/docker-compose.yml build api
docker compose --env-file .env -f deploy/docker-compose.yml run --rm --no-deps \
  -e OLD_SETTINGS_ENCRYPTION_KEY -e NEW_SETTINGS_ENCRYPTION_KEY \
  api node apps/api/dist/scripts/rotate-encryption-key.js
```

After a successful rotation, update `SETTINGS_ENCRYPTION_KEY` in the protected `.env` or secret manager to the new key, then start the API and verify `/api/health`, saved email settings, recipient contact behavior, and a test delivery before ending the maintenance window. Keep the old key securely available until all checks pass and a fresh backup is verified.

The database changes are atomic: interruption before commit rolls them back, so restart with the old key. If the transaction committed but the new key has not been deployed (or the new-key startup check fails), keep the API stopped and run the utility in reverse, setting `OLD_SETTINGS_ENCRYPTION_KEY` to the new key and `NEW_SETTINGS_ENCRYPTION_KEY` to the original key; restore the original `SETTINGS_ENCRYPTION_KEY` and restart. Do not discard either key or the pre-rotation backup until recovery is confirmed. Production key generation, custody, and access/recovery policy remain a human task (`7.8.4`).

## Owner PC unavailable

The API is available only while the owner's Windows PC and Docker services are running. After a restart, confirm Docker has started the API and OpenWA services and that Tailscale Funnel is available. Use the Pages URL to check `/api/health`; `PROGRESS.md` records one successful full-PC-restart check. If the PC or data is unavailable, restore from verified backups and an approved host before switching the Pages origin. Do not claim recovery is complete until the API and OpenWA status have been checked.
