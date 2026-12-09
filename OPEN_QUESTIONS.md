# OPEN QUESTIONS

Each item has the default that will be used if no answer arrives.

## From Section 8 of the master prompt

1. **"1 master user alone" but "master user can add members."** Default: one master account only; members are limited accounts created by the master.
2. **Single-URL hosting.** Resolved: Cloudflare Pages project `rss` serves the production build; its Pages Function proxies `/api/*` to the Fastify API in Docker on the owner's Windows PC through Tailscale Funnel. OpenWA is a separate local Docker service configured through API settings.
3. **Admin email and sender mailbox are "to be added."** Default: read from environment variables and Settings; never hard-coded.
4. **"Alerts and Schedule" has no detail.** Default: digest rules plus instant alerts for important items (Phase 4).
5. **Member permissions not defined.** Default: member can use News Feed, view Delivery Log, and view Sources and Recipients read-only (Phase 6).
6. **Recipient email for login OTP.** Default: OTP goes to the master user's admin email only.
7. **"Manage topics" link in email.** Default: small public token page outside the six modules.
8. **Uncategorized items.** Default: category `Uncategorized`, still shown in the feed.
9. **Region field on sources.** Default: free text; extra match when mode is Specific Topics.
10. **Consent proof.** Default: master confirms with a note and date per recipient.
11. **OpenWA is an unofficial WhatsApp client.** Default: throttle sends, message only consenting contacts, document the account-ban risk, keep an adapter interface so the official WhatsApp Business API can replace it later.
12. **Live updates.** Resolved: the dashboard uses short polling with ETag; it is the current design, not a Netlify-specific workaround.
13. **Free database storage is limited.** Default: retention 30 days of news and 180 days of delivery logs, configurable.
14. **Backend host.** Resolved: the API runs on the owner's Windows PC in Docker and is exposed through Tailscale Funnel. No fallback host is currently documented.

## Phase 0 blockers / credentials

15. **Neon database verification.** The application uses Neon PostgreSQL on the Primary branch. A prior proof record says the trivial migration was not run because credentials were unavailable; the live account and login checks are recorded in `PROGRESS.md`. Do not treat the original migration proof as complete without current evidence.
16. **Hostinger SMTP credentials and admin email.** Default: emailed OTP and status light remain "needs credentials" until provided; mock and SMTP adapters are implemented, but real delivery and SMTP verification are unconfirmed.
17. **OpenWA / WhatsApp account and QR provisioning.** OpenWA runs as a separate local Docker service and is configured through API settings. The socket client exposes socket status, not QR data or linked-account status. `PROGRESS.md` records that no WhatsApp session is connected; live account verification remains pending.
18. **Origin protection.** The Cloudflare Pages Function injects `X-Origin-Secret` from the Pages environment. Direct-origin rejection is still pending live verification in `PROGRESS.md`; never expose an unprotected origin.
19. **Backend host availability.** The API depends on the owner's Windows PC and Tailscale Funnel. No fallback host is currently documented; agree on one before moving production off that PC.
20. **Headless Chromium under QEMU.** The arm64 image was built and `/usr/bin/chromium --version` works, but `--dump-dom` hangs under QEMU emulation on the x86 Windows dev host (rendering is too slow/unstable). Default: treat the arm64 build as verified, run the full headless render smoke on a real arm64 VM during deployment (Phase 7), and record the result.
21. **Phase 6 demo data run — resolved 2026-11-05.** Verified against a disposable local Docker `postgres:16-alpine` database, not a shared or production database. `demo:seed` exited 0 and created exactly 2 `[DEMO]` sources, 2 `[DEMO]` items, and 2 `[DEMO]` recipients (contacts encrypted at rest). A second seed stayed at 2/2/2, `demo:clear` exited 0 and left 0 demo rows, and a non-demo sentinel source survived the clear. The disposable container was removed afterwards. Remaining note: no demo data has been loaded into the intended hosted review database; that still needs its real `DATABASE_URL` and `SETTINGS_ENCRYPTION_KEY`.
22. **Phase 6 Lighthouse evidence — resolved 2026-11-05.** Lighthouse 12.8.2 (`npx`, not committed as a dependency) scored **100** accessibility on the dashboard and all six module pages: `/`, `/news`, `/sources`, `/recipients`, `/alerts`, `/deliveries`, `/settings`. It ran against the production web build served by `scripts/a11y-review-server.mjs`, which supplies fixed sample API responses because no live authenticated review environment is available. The scores cover rendering, labels, contrast, landmarks, and ARIA for those pages; they are not a substitute for a live end-to-end review with real data. Keyboard and label behaviour is also covered by `apps/web/e2e/accessibility.e2e.ts`.
23. **Phase 6 local test-runner instability — resolved 2026-11-05.** A fresh session re-ran the project checks with no code changes to tests: `npm run lint` 0, `npm run typecheck` 0, `npm test` 0 (API 64, web 17, shared 2), `npm run build` 0, and Playwright 2/2. The earlier worker exits and V8 out-of-memory failures did not recur, so they are treated as host-resource incidents rather than code failures.
