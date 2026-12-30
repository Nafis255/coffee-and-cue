# Threat model: Coffee & Cue Makassar
<!-- threat-model-format: 1 -->

## System
Coffee & Cue Makassar is a single-outlet cafe, restaurant, and billiard POS and operations suite composed of three web applications (`apps/web` public storefront, `/r/:token` digital receipt viewer, and `/admin` management panel; `apps/pos` offline-first cashier PWA at `/pos/`; `apps/api` Hono Node 22 REST/SSE backend) backed by PostgreSQL 16 and Redis 7 (BullMQ).
Production deploys as a 6-container Docker Compose stack behind Caddy (`deploy/Caddyfile`) with automatic TLS, exposing only ports 80/443 on the `edge` bridge while isolating `postgres` and `redis` on an internal `backend` network.
The venue owner and appointed store managers operate the system; production defaults to `DEMO_MODE=false` (fail-closed) and `TZ=Asia/Makassar` (WITA, UTC+8).
Non-shipping directories that are excluded from production containers: `e2e/`, `**/__tests__/**`, `docs/`, and local verification scripts.

## Principals
- P1 Anonymous internet visitor: any unauthenticated client reaching ports 80/443. Controls: HTTP method, path, headers (`Origin`, `Referer`, `Sec-Fetch-Site`, `X-Forwarded-For`, cookies), query strings, and JSON bodies on `/`, `/r/:token`, `/api/v1/public/*`, `/api/v1/health`, and `/api/v1/auth/*`. Trusted for: nothing.
- P2 Paired POS terminal runtime: a counter tablet or browser holding an active `X-Device-Token` and `cc_device_session` cookie. Controls: offline sync payloads (`/api/v1/sync/push`), pull cursors, `/api/v1/auth/pin`, `/api/v1/tables/*`, `/api/v1/events`, local IndexedDB state, and browser-to-printer bridge calls. Trusted for: queuing offline counter commands for authenticated staff on that terminal, not trusted for authoritative pricing, timestamps, or privilege escalation.
- P3 Kitchen staff (`role=kitchen`): authenticated staff account restricted to read-only kitchen scope. Controls: login or PIN submission attempts if tried. Trusted for: nothing on POS cash/table mutations or admin APIs.
- P4 Cashier (`role=cashier`): counter staff authenticated by 4-6 digit PIN on a paired POS terminal. Controls: order creation, item additions, discounts up to `cashier_max_discount_bps` (default 10%), payments, billiard table start/move/extend/end, shift open/close, and cash movements. Trusted for: routine counter operations within cashier limits, not trusted for admin APIs, high discounts, or active/paid order voids.
- P5 Manager (`role=manager`): supervisory staff authenticated by email+password (`cc_session` cookie) or step-up PIN (`approverProof`). Controls: menu, recipe, stock, purchase, waste, opname, table, rate-plan, report, order-void, and POS supervisor override operations. Trusted for: daily outlet management, not trusted for user/role administration, outlet security settings, or device management.
- P6 Store Owner (`role=owner`): top-level application administrator authenticated by email+password. Controls: all admin APIs including staff creation/deactivation, password/PIN resets, outlet/tax/QRIS settings, and POS device pairing/revocation. Trusted for: full application-level governance (subject to last-active-owner protection).
- P7 Host / Infrastructure Operator: server administrator controlling `.env`, Docker Compose, PostgreSQL/Redis credentials, `SESSION_SECRET`, `BACKUP_ENCRYPTION_KEY`, `PRINTER_BRIDGE_CSP_ORIGINS`, cron schedules, and GitHub Actions. Trusted for: host, network, TLS, and secret custody (assumed).

## Assets
- A1 Financial and ledger integrity (`orders`, `order_items`, `payments`, `table_sessions`, `shifts`, `shift_cash_movements`, PBJT tax reports): tampering enables cash theft, underbilling, unauthorized voids, or corrupted tax reporting.
- A2 Authentication and signing material (`SESSION_SECRET`, `users.password_hash`, `users.pin_verifier`, `users.pin_proof_key`, `users.previous_pin_proof_key`, `devices.token_hash`, `cc_session` and `cc_device_session` cookies): compromise allows privilege escalation to Manager/Owner or forging offline sync commands.
- A3 Inventory and HPP/COGS integrity (`ingredients`, `recipes`, `stock_movements`, weighted average cost): unauthorized adjustments or concurrency races hide shrinkage and distort margin accounting.
- A4 Counter and backend availability (POS PWA, API, SSE stream, PostgreSQL, Redis): request floods, oversized payloads, SSE exhaustion, or unbounded queries disrupt live cafe and billiard operations.
- A5 Confidentiality of backups, receipts, and staff/audit records (`pg_dump` archives, `/r/:token` receipts, `activity_logs`, staff accounts): exposure leaks business revenue, PII, or credentials.

## Wanted
- W1 Authentication, session, or RBAC bypass allowing P1, P2, P3, or P4 to access admin endpoints, forge `actorProof`/`approverProof`, bypass PIN/device revocation, or self-elevate roles (assumed). Where: S2, S3, S4, S5. Why: directly compromises A1, A2, and A3.
- W2 Financial or billing integrity bypass: client-side price tampering, unapproved discounts/voids, double-payment or double-void races, clock-skew zero-billing, cross-tier prepaid table upgrade abuse, or shift cash manipulation (assumed). Where: S3, S4, S5, S6. Why: directly causes revenue loss and tax ledger corruption (A1).
- W3 Shared-terminal credential exposure or browser injection: persisting Manager/Owner PIN secrets in POS IndexedDB, weak offline PIN verification, or script/XSS execution via receipt printing, QR rendering, or uploaded menu/QRIS image URLs (assumed). Where: S4, S6, S7. Why: compromises A2 on physically shared counter tablets.
- W4 Unauthenticated or single-terminal denial of service: oversized HTTP bodies, Zod/validation exhaustion, SSE connection exhaustion, unbounded billing durations or report date spans (assumed). Where: S1, S2, S4, S5, S6. Why: disrupts live venue operations (A4).
- W5 Secret or data exfiltration: enumerable/unpaid digital receipt URLs, credentials leaked in logs/Sentry/settings, plaintext off-site backups, or CSV formula injection in financial exports (assumed). Where: S1, S2, S4, S6. Why: compromises A2 and A5.
- W6 Cross-site request forgery or proxy-header spoofing bypassing Origin/Content-Type checks, IP rate limiting, or session invalidation (assumed). Where: S1, S2. Why: undermines A2 and A4.

## Not wanted
- N1 Defects confined to `ui-prototype/`, `ui-prototype-v2/`, `e2e/`, or `**/__tests__/**`. Reason: does not ship in production images. Source: `HANDOFF.md`, `deploy/Dockerfile.api`, `deploy/Dockerfile.web`, `deploy/Dockerfile.pos`.
- N2 Demo login shortcuts (`POST /api/v1/auth/demo`), demo seed credentials, and `/r/demo` behavior when `DEMO_MODE=true` is explicitly enabled in non-production or via `ALLOW_PRODUCTION_DEMO=true`. Reason: intentional demo showcase behavior disabled fail-closed in production. Source: `apps/api/src/env.ts`, `PROGRESS.md`.

## Validation
- V1 Every finding must identify the attacker principal (`P1`-`P7`), concrete HTTP request/command or client input, exact file and symbol, and the violated invariant (`I*`/`G*`) or asset (`A1`-`A5`).
- V2 Availability or DoS findings are actionable only if triggerable by `P1` or a single compromised `P2`/`P4` client without `P6` Owner or `P7` Operator privileges (assumed).
- V3 Security regressions are verified with `pnpm lint`, `pnpm typecheck`, `pnpm test` (`apps/api/src/__tests__/security-*.test.ts`, `wave1-*.test.ts`, `wave2*.test.ts`, `packages/shared`, `packages/db`, `apps/pos`, `apps/web`), `pnpm build`, and `pnpm test:e2e`.

## Surfaces
### S1 Edge Proxy, Container Stack, Backups & CI
- paths: `deploy/**`, `docker-compose.yml`, `.env.example`, `.github/workflows/*.yml`
- reached by: P1, P2, P5, P6, P7
- input: public HTTP/TLS traffic, proxy headers, container environment variables, cron `.env`, GitHub Actions workflow events
- invariants:
  - I1 Caddy enforces HSTS, `X-Content-Type-Options: nosniff`, `Permissions-Policy`, strict CSP (`script-src 'self'`, fail-closed `PRINTER_BRIDGE_CSP_ORIGINS`), `1MB` body cap on `/api/*`, `Referrer-Policy: no-referrer` on `/r/*`, and overwrites `X-Real-IP`/`X-Forwarded-For` with `{remote_host}`. Enforced: `deploy/Caddyfile` `handle /api/*`, `handle /r/*`.
  - I2 Production containers run non-root (`USER node`, `USER caddy`), place `postgres` and `redis` on `networks.backend` (`internal: true`) with mandatory passwords (`--requirepass`), and fail closed when `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, or `SESSION_SECRET` are unset. Enforced: `docker-compose.yml` `networks.backend`; `deploy/Dockerfile.api`; `deploy/Dockerfile.web`; `deploy/Dockerfile.pos`.
  - I3 Backup script sets `umask 077` / `chmod 700`, validates non-empty decompressed SQL, refuses plaintext off-site uploads, encrypts with AES-256-CBC PBKDF2 (`-iter 100000`), and fails closed when `BACKUP_REQUIRE_OFFSITE=true` lacks bucket or key. Enforced: `deploy/backup-db.sh` `cleanup`, `BACKUP_REQUIRE_OFFSITE`.
- sinks: reverse proxy forwarding, container network boundaries, `pg_dump` / `openssl` / `aws s3` / `rclone` backup pipelines, CI runner permissions.

### S2 API Gateway, Auth, Sessions & Public Endpoints
- paths: `apps/api/src/app.ts`, `apps/api/src/middleware/**`, `apps/api/src/routes/auth-routes.ts`, `apps/api/src/routes/public-sync-routes.ts`, `apps/api/src/crypto.ts`, `apps/api/src/env.ts`, `apps/api/src/server.ts`, `apps/api/src/observability.ts`, `apps/api/src/errors.ts`, `apps/api/src/settings-helpers.ts`, `apps/api/src/reset-demo.ts`
- reached by: P1, P2, P3, P4, P5, P6
- input: HTTP headers (`Origin`, `Referer`, `Sec-Fetch-Site`, `Cookie`, `Authorization`, `X-Device-Token`, `Content-Type`), login/PIN payloads, public catalog/receipt requests
- invariants:
  - I4 Production startup fails closed without `DATABASE_URL`, with `SESSION_SECRET` shorter than 32 chars or matching placeholder patterns, or with `DEMO_MODE=true` lacking `ALLOW_PRODUCTION_DEMO=true`. Enforced: `apps/api/src/env.ts` `parseAppEnv`.
  - I5 Non-health requests enforce bounded sliding-window per-IP rate limits (with `TRUST_PROXY` fail-closed IP extraction) before cookie parsing; body size is capped at 16 KB on `/api/v1/auth/*` and 512 KB on `/api/v1/*`; mutations enforce `Origin`/`Sec-Fetch-Site`/`Referer` CSRF checks and `Content-Type: application/json`. Enforced: `apps/api/src/middleware/security.ts` `registerSecurityMiddleware`, `createSecurityContext`; `apps/api/src/app.ts` `createApp`.
  - I6 Admin auth rejects `scope === 'pos_pin'`, inactive users, and stale numeric `sessionVersion` (`sv`); password and PIN checks use `scrypt` + `timingSafeEqual` with brute-force lockout; `/api/v1/auth/pin` requires a verified active `X-Device-Token`; device discard requires a single-use nonce bound to `device.id`. Enforced: `apps/api/src/middleware/security.ts` `createSecurityContext`; `apps/api/src/routes/auth-routes.ts` `registerAuthRoutes`; `apps/api/src/crypto.ts` `verifySecretScrypt`, `verifySessionToken`.
  - I7 Public receipt lookup requires 24-64 char URL-safe 144-bit token, serves only `paid` orders with `Cache-Control: no-store`, and Pino logs/Sentry reporting redact passwords, PINs, tokens, cookies, and proof keys. Enforced: `apps/api/src/routes/public-sync-routes.ts` `registerPublicSyncRoutes`; `apps/api/src/crypto.ts` `isValidReceiptToken`, `generateReceiptToken`; `apps/api/src/observability.ts` `logger`, `reportError`.
- sinks: `HttpOnly` cookie issuance (`cc_session`, `cc_device_session`), DB credential queries, structured logs, Sentry ingest.

### S3 Offline Sync Protocol Engine
- paths: `apps/api/src/sync-engine.ts`, `apps/api/src/sync/**`
- reached by: P2, P4, P5, P6
- input: batched offline commands (`mutationId`, `seq`, `type`, `occurredAt`, `actorUserId`, `actorProof`, `approverUserId`, `approverProof`, `payload`) and `/sync/pull` cursors
- invariants:
  - I8 Push commands execute under a per-device mutex, require active `X-Device-Token`, enforce `can(actor.role, 'pos:operate')` (blocking `kitchen`), and verify HMAC `actorProof`/`approverProof` bound to `occurredAt` + `SHA-256(canonicalJson(payload))` with a 24h deactivation grace (`previousPinProofKey`). Enforced: `apps/api/src/sync-engine.ts` `handleSyncPush`; `apps/api/src/sync/helpers.ts` `withDeviceLock`, `verifySyncApprover`; `apps/api/src/crypto.ts` `verifyActorProof`, `canonicalizeJson`.
  - I9 Item prices always use server `menuRow.price`; cashier-limit discount overrides, post-void discount violations, cross-tier table upgrades, shift cross-owner closes, and active/paid order voids require manager `approverProof`; payments and voids lock rows with `.for('update')`. Enforced: `apps/api/src/sync/helpers.ts` `insertOrderItems`, `recalculateAndPersistOrder`; `apps/api/src/sync/handlers/order-handlers.ts` `applyOrderCommand`; `apps/api/src/sync/handlers/table-handlers.ts` `applyTableCommand`; `apps/api/src/sync/handlers/shift-handlers.ts` `applyShiftCommand`.
  - I10 Clock skew (`<= 24h`), future drift (`<= 10m`), offline backdate (`<= 7d`), and session durations (`<= 1440m`) are clamped/bounded; `order.void` reverses exact original `stock_movements`; `/sync/pull` filters settings through `ALLOWED_SETTING_KEYS` without cursor skips. Enforced: `apps/api/src/sync-engine.ts` `handleSyncPush`; `apps/api/src/sync/pull.ts` `handleSyncPull`; `apps/api/src/sync/helpers.ts` `recordStockMovementsForOrder`; `apps/api/src/settings-helpers.ts` `ALLOWED_SETTING_KEYS`.
- sinks: transactional writes to `orders`, `order_items`, `payments`, `table_sessions`, `shifts`, `shift_cash_movements`, `stock_movements`, `activity_logs`.

### S4 Admin Master Data, Stock, Reports & Background Jobs
- paths: `apps/api/src/routes/admin-stock.ts`, `apps/api/src/routes/admin/**`, `apps/api/src/routes/reports.ts`, `apps/api/src/routes/reports/**`, `apps/api/src/jobs.ts`
- reached by: P5, P6
- input: menu, recipe, ingredient, stock, user, settings, device, report filter, search, and CSV export requests
- invariants:
  - I11 Every admin route enforces `requireAdminAuth` and `can(role, perm)`; user updates lock active owner rows with `.for('update')` to prevent disabling/demoting the last owner or self-demotion, and bump `sessionVersion` + rotate `pinProofKey`/`pinProofSalt` on PIN reset, role change, or deactivation. Enforced: `apps/api/src/routes/admin/helpers.ts` `createAdminRouteContext`; `apps/api/src/routes/admin/users-settings-routes.ts` `registerAdminUsersSettingsRoutes`; `packages/shared/src/auth.ts` `can`.
  - I12 Settings writes enforce `ALLOWED_SETTING_KEYS`, reject unsafe image/QRIS schemes (`javascript:`, SVG) via `isSafeImageUrl`, validate EMVCo QRIS payloads, cap recipe lines (`200`) and opname items (`500`), and serialize stock writes with `FOR UPDATE`. Enforced: `apps/api/src/routes/admin/helpers.ts` `isSafeImageUrl`; `apps/api/src/routes/admin/stock-routes.ts` `registerAdminStockInventoryRoutes`; `apps/api/src/routes/admin/users-settings-routes.ts` `registerAdminUsersSettingsRoutes`; `apps/api/src/settings-helpers.ts` `ALLOWED_SETTING_KEYS`.
  - I13 Reports cap spans (`<= 366` days), use SQL aggregation, chunked queries, and keyset pagination, neutralize CSV formula prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`) on string cells, and BullMQ connects to password-authenticated Redis with fail-closed readiness. Enforced: `apps/api/src/routes/reports/helpers.ts` `createReportsRouteContext`, `parseDateRange`, `fetchInChunks`, `csvEscape`; `apps/api/src/jobs.ts` `createJobQueue`, `executeJobLogic`.
- sinks: master/user/stock DB mutations, CSV downloads, Redis/BullMQ jobs, SSE `master.changed` events.

### S5 Billiard Table Control & Realtime SSE Stream
- paths: `apps/api/src/routes/tables-rates.ts`, `apps/api/src/realtime.ts`
- reached by: P2, P4, P5, P6
- input: table start/move/end payloads, table and rate-plan CRUD, SSE subscriptions (`GET /api/v1/events`)
- invariants:
  - I14 Table reads/controls, rate-plan reads, and `/api/v1/events` require `requireDeviceOrAdminAuth` (blocking unauthenticated clients and `kitchen`); table/rate mutations require admin RBAC and reject overlapping plans (`422 RATE_PLAN_INVALID`). Enforced: `apps/api/src/routes/tables-rates.ts` `registerTablesRatesRoutes`, `requirePermission`; `packages/shared/src/rate.ts` `validateRatePlans`.
  - I15 SSE enforces `MAX_SSE_CONNECTIONS` (`100`) and `MAX_SSE_PER_PRINCIPAL` (`5`) and re-validates credentials on every 25s heartbeat to disconnect revoked users or devices promptly. Enforced: `apps/api/src/routes/tables-rates.ts` `MAX_SSE_CONNECTIONS`, `MAX_SSE_PER_PRINCIPAL`; `apps/api/src/realtime.ts` `RealtimeEventBus`.
- sinks: live billiard billing transitions, `table_sessions`/`orders` updates, SSE broadcasts.

### S6 Shared Domain Calculators, QR/Printer Drivers & Database Layer
- paths: `packages/shared/src/**`, `packages/db/src/**`
- reached by: P1, P2, P4, P5, P6 (indirect via API, POS, Web)
- input: session timestamps, rate plans, order/tax inputs, EMVCo QRIS strings, receipt models, printer bridge URLs, SQL migrations
- invariants:
  - I16 Billiard billing uses explicit `utcOffsetMinutes` and `operationalDayStartHour` (UTC-safe under `TZ=UTC`) and rejects durations above 1440 minutes; order/PBJT/HPP calculations use integer Rupiah and basis points. Enforced: `packages/shared/src/rate.ts` `calculateSessionCharge`; `packages/shared/src/order.ts`; `packages/shared/src/hpp.ts`.
  - I17 EMVCo QRIS validates TLV structure and `CRC-16/CCITT-FALSE`; QR rendering runs offline via `uqr`; HTML receipt rendering escapes text with `escapeHtml`; `NetworkPrinter` enforces `http(s)://` URLs with a 5s timeout. Enforced: `packages/shared/src/qr.ts` `parseAndValidateEmvQris`, `buildDynamicEmvQris`, `renderQrSvg`; `packages/shared/src/receipt.ts` `escapeHtml`, `isValidPrinterBridgeUrl`, `NetworkPrinter`, `QzTrayPrinter`.
  - I18 Versioned SQL migrations serialize with `pg_advisory_lock` and verify SHA-256 checksums in `schema_migrations`; production owner bootstrap hashes credentials with `scrypt`. Enforced: `packages/db/src/connection.ts` `runVersionedMigrations`, `bootstrapProductionDatabase`.
- sinks: PostgreSQL DDL/DML, ESC/POS byte streams, local printer HTTP/WebSocket bridges, receipt HTML/SVG.

### S7 Frontend Applications: Offline POS PWA & Public/Admin Web SPA
- paths: `apps/pos/src/**`, `apps/pos/index.html`, `apps/pos/vite.config.ts`, `apps/web/src/**`, `apps/web/index.html`, `apps/web/vite.config.ts`
- reached by: P1, P2, P4, P5, P6
- input: browser UI input, PINs, passwords, device activation codes, API JSON/SSE streams, uploaded images, local IndexedDB data
- invariants:
  - I19 Admin SPA never persists session tokens in `localStorage` (uses `HttpOnly` `cc_session` cookie + `/auth/me`); demo UI shortcuts and `/r/demo` fail closed when `VITE_DEMO_MODE` is false in production builds. Enforced: `apps/web/src/lib/api.ts` `apiFetch`, `getStoredSession`; `apps/web/src/screens/A1Login.tsx`; `apps/web/src/screens/P2DigitalReceipt.tsx`.
  - I20 POS PWA never persists `owner`/`manager` `pinProofKey` or `pinVerifier` in IndexedDB, never auto-restores `activeUserId` on reload, hashes cashier offline PIN verifiers with WebCrypto PBKDF2-HMAC-SHA256 (`150,000` iterations), and gates replacing an active device token behind `ManagerPinModal` plus live `/sync/pull` verification. Enforced: `apps/pos/src/lib/crypto.ts` `hashPinVerifierBrowser`, `verifyPinVerifierBrowser`, `signActorProofBrowser`; `apps/pos/src/lib/sync.ts` `verifyStaffPin`; `apps/pos/src/App.tsx`; `apps/pos/src/hooks/usePosShiftDeviceActions.ts`.
  - I21 POS screen receipt preview prints via hidden `<iframe>` (`srcdoc` + `afterprint` cleanup) without inline `<script>` (compatible with strict `script-src 'self'` CSP), and periodic IndexedDB pruning bounds local storage growth. Enforced: `apps/pos/src/lib/receipt.ts` `ScreenPreviewPrinter`, `resolveConfiguredPrinterAdapter`; `apps/pos/src/lib/db.ts` `pruneLocalPosDatabase`.
- sinks: browser DOM/print windows, IndexedDB (`PosDatabase`), authenticated `fetch`/`EventSource` calls, QZ Tray (`window.qz`) and local printer HTTP bridges.

## Global invariants
- G1 Production fails closed across backend, frontend builds, reverse proxy, and backups (`DEMO_MODE=false`, strong `SESSION_SECRET`, encrypted off-site backups when required, zero default demo credentials). Enforced: `apps/api/src/env.ts` `parseAppEnv`; `docker-compose.yml`; `deploy/backup-db.sh`.
- G2 Authoritative financial state (prices, PBJT taxes, discounts, billiard rates, stock movements, shift expected cash, audit logs) is computed and persisted server-side inside PostgreSQL transactions; client payloads are untrusted proposals. Enforced: `apps/api/src/sync-engine.ts` `handleSyncPush`; `apps/api/src/routes/tables-rates.ts` `registerTablesRatesRoutes`; `apps/api/src/routes/admin-stock.ts` `registerAdminStockRoutes`.
- G3 Credentials, session cookies, device tokens, and proof keys are redacted from logs/telemetry, transmitted only via `HttpOnly` cookies or authenticated headers, and revoked immediately on logout, password/PIN reset, role change, or device revocation. Enforced: `apps/api/src/observability.ts` `logger`; `apps/api/src/middleware/security.ts` `createSecurityContext`.
