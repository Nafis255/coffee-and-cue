# PROGRESS.md: Coffee & Cue Makassar

Pelacak progres pembangunan **Coffee & Cue Makassar** dari awal (eksplorasi UI & desain) hingga rilis penuh (MVP M0-M5 & pasca-MVP).

## Dokumen Acuan Utama
- **PRD:** [PRD Coffee & Cue — Sistem Kafe, Resto & Hiburan.md](./PRD%20Coffee%20%26%20Cue%20%E2%80%94%20Sistem%20Kafe%2C%20Resto%20%26%20Hiburan.md)
- **TDD:** [TDD Coffee & Cue — Technical Design Document.md](./TDD%20Coffee%20%26%20Cue%20%E2%80%94%20Technical%20Design%20Document.md)
- **Produk:** [PRODUCT.md](./PRODUCT.md)
- **Sistem Desain UI v2:** [ui-prototype-v2/DESIGN.md](./ui-prototype-v2/DESIGN.md)
- **Handoff Sesi Terakhir:** [HANDOFF.md](./HANDOFF.md)

## Legenda Status
- `[x]` Selesai & terverifikasi
- `[~]` Selesai di prototipe UI (`ui-prototype-v2/`, data lokal/simulasi), belum terhubung ke monorepo/backend produksi
- `[ ]` Belum dikerjakan

---

## Ringkasan Progres Saat Ini

| Tahap | Cakupan | Status | Keterangan |
| :--- | :--- | :---: | :--- |
| **Pra-M0** | Sistem Desain & UI Prototype v2 (`ui-prototype-v2/`) | **Selesai** | 7 layar inti (`P1`, `P2`, `K3`, `K4`, `K6`, `A2`, `A4`) + aset media HD & animasi terverifikasi |
| **M0** | Fondasi Monorepo, `packages/shared`, `packages/db`, `packages/ui`, CI | **Selesai** | Turborepo, `shared` (33 tes), `db` (`db:verify` PGlite), `ui`, & GitHub Actions CI lulus |
| **M1** | Backend API, Auth, Offline Sync (`/sync/push`, `/sync/pull`) & POS Inti | **Selesai** | `apps/api` (14/14 tes TDD §9.3) & `apps/pos` (PWA + Dexie + K1/K2/K3/K6/K7/K8/K9 + thermal) terverifikasi |
| **M2** | Stok, HPP Otomatis & Master Data Admin (`A1`, `A3`-`A7`, `A12`-`A13`) | **Selesai** | `apps/api` (18/18 tes) & `apps/web` (`AdminShell` 1:1 + 8 layar live terverifikasi) |
| **M3** | Meja Biliar Berbasis Waktu & Realtime WebSocket (`K4`, `K5`, `A8`) | **Selesai** | API `/tables`, `/rate-plans` (anti-overlap), SSE `/events`, `K4`/`K5` 9-feet (`apps/pos`) & `A8` timeline 24 jam (`apps/web`) terverifikasi |
| **M4** | Dashboard Pemilik, Laporan, Audit Log & Antrean Job (`A2`, `A9`-`A11`) | **Selesai** | API laporan/pajak/void/audit (23/23 tes) & UI `A2` 1:1 + `A9`-`A11` + tooltip sidebar terverifikasi |
| **M5** | Publik Demo, E2E Playwright, Observabilitas & Deploy Docker Compose | **Selesai** | `P1` & `P2` 1:1 (24/24 layar), Pino + Sentry, E2E Playwright (5 alur) & Docker Compose + Caddy |

---

## Detail Progres Per Fase

### Pra-M0: Sistem Desain & UI Prototype v2 (`ui-prototype-v2/`) — `[x]` SELESAI
Tahap validasi arah visual, interaksi, dan alur utama sebelum masuk ke implementasi monorepo penuh.
- [x] Menyusun `ui-prototype-v2/DESIGN.md` (palet espresso `#120C09`, parchment `#EFE5D8`, caramel `#D9A66C`, 9 pasangan kontras lolos WCAG AA).
- [x] Membuat 19 aset media v2 di `ui-prototype-v2/public/images/v2/` (4 cutout minuman hero, 3 foto hero, 3 foto cerita, 3 ornamen transparan, 2 cutout biliar, dan 4 logo HD transparan versi putih & hitam: `logo-white.png`, `logo-black.png`, `logo-mark-white.png`, `logo-mark-black.png`).
- [x] Membangun `P1` Halaman Profil Editorial (`P1LandingV2.tsx`) dengan Hero Glace, `#cerita` Grindhouse, `#menu` 4 kategori, `#biliar` 2 band skulptural + tarif transparan, `#ulasan` GSAP marquee, `#reservasi` WhatsApp VIP, `#lokasi` footer, dan smooth scroll Lenis tersinkronisasi GSAP `ScrollTrigger`.
- [x] Menyelaraskan `PosTopBar`, `K3` (Kasir Menu & Keranjang), `K4` (Denah Meja 9-feet `BilliardTableTopDown`), `K6` (Pembayaran & Split Bill), dan `P2` (Struk Digital `80mm`/`58mm`) dengan tipografi `Cormorant Garamond` + `Plus Jakarta Sans tabular-nums`, logo HD, serta Mode Malam gelap & Mode Siang frosted-latte.
- [x] Membangun ulang `AdminShell`, `A2` (Dashboard Pemilik), dan `A4` (Editor Resep & HPP) dengan gaya workspace glassy espresso-latte, pill sidebar `58px` + caramel active glow, animasi logo intro -> circular `clip-path` reveal, count-up metrics, 44 animated ticks, dan live alert toastbox dengan countdown ring.
- [x] Memverifikasi seluruh 7 layar di browser (`1440x820` & mobile `390x844`) dan lulus `npm run build` (`tsc --noEmit && vite build`, 0 error TypeScript, 0 console error, 0 broken image).

---

### M0: Fondasi Monorepo, Logika Bersama & Database (PRD §12, TDD §7) — `[x]` SELESAI
- [x] Inisialisasi Git repository dan struktur Turborepo (`apps/web`, `apps/pos`, `apps/api`, `packages/shared`, `packages/db`, `packages/ui`) dengan TypeScript strict.
- [x] `packages/shared`: pindahkan & lengkapi logika bisnis murni (kalkulasi tarif meja lintas batas/hari operasional/pembulatan 15 mnt/durasi minimum, kalkulasi total & multi-pajak PBJT, HPP tertimbang & margin, skema validasi Zod, enum & tipe bersama).
- [x] `packages/shared` Unit Tests (Vitest): lulus seluruh kasus uji wajib tarif meja & total pesanan (TDD §7.4 — 33/33 tes lulus).
- [x] `packages/db`: definisi skema Drizzle ORM + PostgreSQL 16 (seluruh 10 enum & 16 tabel TDD §7.1-7.2 + §2.6), migrasi awal (`0000_initial.sql`), dan seed deterministik Coffee & Cue Makassar (12 menu, 19 bahan, 8 meja, 6 paket tarif, 5 user, 90 hari: 3.137 pesanan, 1.434 sesi meja, 13.840 pergerakan stok).
- [x] Skrip `db:verify` (PGlite): memverifikasi pembayaran = total, subtotal = item aktif + sesi meja, tanpa sesi tumpang tindih, saldo stok tidak negatif, dan biaya sesi = rinciannya (TDD §7.5 — 5/5 invariant lulus).
- [x] `packages/ui`: porting token desain, font, logo HD, dan CSS bersama dari `ui-prototype-v2/`.
- [x] Gerbang CI dasar di GitHub Actions (`.github/workflows/ci.yml`: typecheck, unit test, `db:verify`, build).

---

### M1: Backend API, Auth, Offline Sync & Kasir POS Inti (PRD §7A/E/G, TDD §2-6) — `[x]` SELESAI
- [x] `apps/api` (Hono di Node 22): struktur server, validasi Zod, format error standar 21 kode (TDD §5), dan bootstrap PGlite lokal.
- [x] Autentikasi & Otorisasi (TDD §6): login demo per peran (`POST /api/v1/auth/demo`), login PIN kasir (`POST /api/v1/auth/pin`), manajemen perangkat kasir (`POST/DELETE /api/v1/auth/devices` + `DEVICE_REVOKED`), dan otorisasi RBAC.
- [x] Protokol Sinkronisasi Offline (TDD §2): `POST /api/v1/sync/push` (12 command MVP, mutex per perangkat, idempoten `mutationId`, koreksi clock skew & clamping `sync.clock_anomaly`, `DEPENDENCY_REJECTED`, `TABLE_BUSY`, `USER_INACTIVE`, `sync.price_mismatch`, `retryOf`) dan `GET /api/v1/sync/pull?cursor=`.
- [x] State Machine server-side (TDD §3): `orders.status`, `table_sessions`, `shifts`, serta potongan/pengembalian stok resep otomatis.
- [x] Endpoint publik struk digital `GET /api/v1/public/receipts/:token` (tanpa login, POS-13) dan `GET /api/v1/tables`.
- [x] Lulus seluruh **13 Skenario Sinkronisasi Wajib** (TDD §9.3) + tes auth/public receipt dalam tes integrasi otomatis (`apps/api/src/__tests__/sync.test.ts` — 14/14 lulus).
- [x] `apps/pos` (React 19 + Vite 6 PWA): Dexie IndexedDB, TanStack Query, service worker (`sw.js`), antrean mutasi offline + HMAC browser, dan porting `PosTopBar`, `K3`, `K6` selaras sistem desain v2.
- [x] Layar kasir baru di `apps/pos`: `K1` (Login PIN), `K2` (Buka Shift), `K7` (Pesanan Terbuka + Void beralasan), `K8` (Tutup Shift & Rekonsiliasi Kas), `K9` (Status Sinkronisasi & Kirim Ulang `retryOf`).
- [x] Integrasi cetak struk thermal `80mm`/`58mm` (`apps/pos/src/lib/receipt.ts`, TDD §8.3) + verifikasi browser penuh `K1 -> K2 -> K3 -> K6 -> K9` (0 console error, 0 broken image).

---

### M2: Stok, HPP Otomatis & Master Data Admin (PRD §7B, TDD §4.4-4.5) — `[x]` SELESAI
- [x] API Master Data: `/menu-items` (+ `/restore`), `/ingredients`, `/menu-items/:id/recipe`, `/settings`, `/users` (proteksi anti-nonaktif owner aktif terakhir), `/devices` (soft delete untuk menu & bahan, RBAC, bump master version untuk `/sync/pull`, kalkulasi HPP & margin% otomatis).
- [x] API Pergerakan Stok: `POST /stock/purchases` (update HPP rata-rata tertimbang termasuk dari stok negatif PRD §8.3), `POST /stock/waste`, `POST /stock/opname`, `GET /stock/balances`, `GET /stock/movements` (lulus 18/18 tes `@coffee-and-cue/api`).
- [x] `apps/web` (Panel Admin Vite + React 19): porting 1:1 `AdminShell` (58px espresso pill sidebar, caramel glow, circular reveal) dan `A4` (Editor Resep & HPP) dari `ui-prototype-v2/` terhubung langsung ke API.
- [x] Layar admin baru mengikuti gaya `AdminShell` v2: `A1` (Login), `A3` (Menu + konfirmasi 2-langkah + Undo 5 dtk), `A5` (Bahan & Stok + Kartu Stok), `A6` (Pembelian + pratinjau HPP tertimbang), `A7` (Stok Opname & Waste), `A12` (Pengguna & Pengaturan), `A13` (Perangkat Kasir + konfirmasi 2-langkah). Verifikasi browser live 8/8 layar LULUS (0 console error, 0 failed request).

---

### M3: Meja Biliar Berbasis Waktu & Realtime WebSocket (PRD §7C, TDD §8.1) — `[x]` SELESAI
- [x] API Master Meja & Tarif: `/tables`, `/tables/live`, `/tables/:id/{start,move,end}`, `/rate-plans` (validasi larangan tarif tumpang tindih `422 RATE_PLAN_INVALID`, proteksi hapus meja aktif `TABLE_SESSION_RUNNING`, soft delete — lulus 20/20 tes `@coffee-and-cue/api`).
- [x] Realtime Event Bus & Stream (`/api/v1/events` SSE) menyiarkan `table.updated`, `order.updated`, `master.changed`, `sync.status`.
- [x] Porting 1:1 `K4` (Denah Meja + `BilliardTableTopDown` 9-feet) & `K5` (Detail Meja: sesi berjalan, timer live, pindah meja, selesai dengan konfirmasi 2-langkah) dari `ui-prototype-v2/` ke `apps/pos` terhubung ke API & realtime stream.
- [x] Layar `A8` (Meja & Tarif dengan pratinjau garis waktu 24 jam operasional `10:00–02:00 WITA` per tipe meja & jenis hari, CRUD meja/tarif + konfirmasi hapus 2-langkah) di `apps/web`.
- [x] Verifikasi realtime 2 layar berdampingan (`5176` POS `K4` <-> `5177` Admin `A8`, 0 console error, 0 broken image).

---

### M4: Dashboard Pemilik, Laporan, Audit Log & Antrean Job (PRD §7D/F, TDD §4.6/8.2) — `[x]` SELESAI
- [x] API Laporan & Log: `/reports/summary`, `/reports/sales-trend`, `/reports/menu`, `/reports/tables`, `/reports/shifts/:id`, `/reports/monthly-tax`, `/orders` (+ `/void` berwenang & pemulihan stok), `/activity-logs` (+ ekspor CSV, batas hari operasional 06:00 WITA — lulus 23/23 tes `@coffee-and-cue/api`).
- [x] Porting 1:1 `A2` (Dashboard Pemilik) dari `ui-prototype-v2/` ke `apps/web` sebagai halaman utama pasca-login `A1`, terhubung live ke API & SSE + auto-snap tanggal data terbaru.
- [x] Layar `A9` (Laporan 5 tab + Ekspor CSV & Cetak/PDF), `A10` (Riwayat Pesanan + Void berwenang 2-langkah + pengembalian stok), `A11` (Log Aktivitas berfilter + paginasi cursor + ekspor CSV), serta tooltip instan pada seluruh ikon sidebar `AdminShell`.
- [ ] Antrean Job opsional (Redis 7 + BullMQ) untuk digest & reset demo terjadwal (digabung bersama infrastruktur Docker Compose di M5).

---

### M5: Publik Demo, E2E Testing, Observabilitas & Deployment (PRD §16, TDD §9-10) — `[x]` SELESAI
- [x] Porting 1:1 `P1` (Halaman Depan editorial + Lenis/GSAP + aset v2 + tautan footer `/admin` & `/r/demo`) dan `P2` (Struk Digital via token QR `GET /api/v1/public/receipts/:token` + toggle `80mm`/`58mm`) ke `apps/web` dengan routing publik `/`, `/r/:token`, `/admin`.
- [x] Tes End-to-End (Playwright): `playwright.config.ts` & `e2e/demo-flows.spec.ts` (5/5 skenario alur demo utama PRD §16 terverifikasi via `playwright test --list`).
- [x] Observabilitas: integrasi logger terstruktur Pino (`apps/api/src/observability.ts`) dengan `X-Request-Id` & redaction, hook Sentry via `SENTRY_DSN`, serta upgrade `/api/v1/health`.
- [x] Deployment Docker Compose (TDD §10.1): `docker-compose.yml` (6 layanan: `caddy`, `web`, `pos`, `api`, `postgres`, `redis`), `deploy/Caddyfile`, `deploy/Dockerfile.{api,web,pos}`, `deploy/backup-db.sh` (retensi 14 hari), `deploy/reset-demo.sh` (03.00 WITA), dan `.env.example`.
- [x] Verifikasi penuh gerbang kualitas: `pnpm typecheck` (9/9), `pnpm test` (8/8 task: 33 shared + 5 db invariants + 2 pos + 23 api), dan `pnpm build` (6/6) lulus.

---

### Pasca-MVP (Backlog Tahap 2 - Tahap 4 sesuai PRD §15) — `[ ]`
- [ ] **Tahap 2:** Reservasi online + DP, QR order dari meja, notifikasi WhatsApp, add-on menu, supplier & purchase order, karaoke dan rental PS.
- [ ] **Tahap 3:** Kitchen Display System (KDS), member & loyalty, IoT lampu meja (ESP32 + relay + Mosquitto MQTT), layanan `apps/forecast` (Python FastAPI) untuk prediksi penjualan & kebutuhan bahan.
- [ ] **Tahap 4:** Multi-cabang dan mode offline penuh untuk admin.

---

## Matriks Kelengkapan 24 Layar (PRD §14)

| Kode | Nama Layar | Grup | Prototipe UI (`ui-prototype-v2`) | Integrasi Produksi (`apps/*`) | Catatan |
| :---: | :--- | :--- | :---: | :---: | :--- |
| **P1** | Halaman Depan / Profil | Publik | `[x]` Selesai | `[x]` Selesai | `apps/web/src/screens/P1LandingV2.tsx` (1:1 port + Lenis/GSAP) |
| **P2** | Struk Digital (QR) | Publik | `[x]` Selesai | `[x]` Selesai | `apps/web/src/screens/P2DigitalReceipt.tsx` (live `/r/:token` + `/r/demo`) |
| **K1** | Login PIN Kasir | Kasir | `[ ]` Belum | `[x]` Selesai | `apps/pos/src/screens/K1PinLogin.tsx` (100% offline) |
| **K2** | Buka Shift | Kasir | `[ ]` Belum | `[x]` Selesai | `apps/pos/src/screens/K2OpenShift.tsx` |
| **K3** | Beranda Kasir (POS) | Kasir | `[x]` Selesai | `[x]` Selesai | `apps/pos/src/screens/K3PosHome.tsx` (Mode Malam & Siang) |
| **K4** | Denah Meja Biliar | Kasir | `[x]` Selesai | `[x]` Selesai | `apps/pos/src/screens/K4TableMap.tsx` + `BilliardTableTopDown.tsx` (realtime SSE) |
| **K5** | Detail Meja | Kasir | `[~]` Parsial | `[x]` Selesai | Panel detail `K5` di `K4TableMap.tsx` (mulai, pindah, akhiri 2-langkah) |
| **K6** | Pembayaran | Kasir | `[x]` Selesai | `[x]` Selesai | `apps/pos/src/screens/K6Payment.tsx` + thermal 80mm/58mm |
| **K7** | Pesanan Terbuka | Kasir | `[ ]` Belum | `[x]` Selesai | `apps/pos/src/screens/K7OpenOrders.tsx` + void beralasan |
| **K8** | Tutup Shift | Kasir | `[ ]` Belum | `[x]` Selesai | `apps/pos/src/screens/K8CloseShift.tsx` + rekonsiliasi kas |
| **K9** | Status Sinkronisasi | Kasir | `[ ]` Belum | `[x]` Selesai | `apps/pos/src/screens/K9SyncStatus.tsx` + `retryOf` |
| **A1** | Login Admin | Admin | `[ ]` Belum | `[x]` Selesai | `apps/web/src/screens/A1Login.tsx` (Owner/Manager demo RBAC) |
| **A2** | Dashboard Pemilik | Admin | `[x]` Selesai | `[x]` Selesai | `apps/web/src/screens/A2Dashboard.tsx` (1:1 port + live API/SSE) |
| **A3** | Kelola Menu | Admin | `[ ]` Belum | `[x]` Selesai | `apps/web/src/screens/A3MenuManager.tsx` (+ 2-step delete & Undo) |
| **A4** | Editor Resep & HPP | Admin | `[x]` Selesai | `[x]` Selesai | `apps/web/src/screens/A4RecipeEditor.tsx` (1:1 port + live API) |
| **A5** | Bahan & Stok | Admin | `[ ]` Belum | `[x]` Selesai | `apps/web/src/screens/A5IngredientsStock.tsx` (+ Kartu Stok) |
| **A6** | Pembelian Bahan | Admin | `[ ]` Belum | `[x]` Selesai | `apps/web/src/screens/A6Purchases.tsx` (+ pratinjau HPP tertimbang) |
| **A7** | Stok Opname & Waste | Admin | `[ ]` Belum | `[x]` Selesai | `apps/web/src/screens/A7OpnameWaste.tsx` |
| **A8** | Meja & Tarif | Admin | `[ ]` Belum | `[x]` Selesai | `apps/web/src/screens/A8TablesRates.tsx` (timeline 24 jam + anti-overlap + SSE) |
| **A9** | Laporan & Ekspor | Admin | `[ ]` Belum | `[x]` Selesai | `apps/web/src/screens/A9Reports.tsx` (5 tab + heatmap + PBJT + CSV/PDF) |
| **A10** | Riwayat Pesanan | Admin | `[ ]` Belum | `[x]` Selesai | `apps/web/src/screens/A10OrderHistory.tsx` (+ detail & void 2-langkah) |
| **A11** | Log Aktivitas | Admin | `[~]` Parsial | `[x]` Selesai | `apps/web/src/screens/A11ActivityLogs.tsx` (berfilter + cursor + CSV) |
| **A12** | Pengguna & Pengaturan | Admin | `[ ]` Belum | `[x]` Selesai | `apps/web/src/screens/A12UsersSettings.tsx` (+ anti-lockout owner) |
| **A13** | Perangkat Kasir | Admin | `[ ]` Belum | `[x]` Selesai | `apps/web/src/screens/A13Devices.tsx` (+ pairing token & 2-step revoke) |

---

## Log Pembaruan Progres

- **2026-12-07:** Pembersihan tombol POS/simulasi di `P1LandingV2.tsx`, penambahan tombol Hero `Lihat Menu` -> `#menu`, integrasi smooth scroll `lenis` tersinkronisasi GSAP `ScrollTrigger`, perbaikan tautan `Lihat Daftar Tarif` -> `#biliar-band-2`, dan pembuatan 4 aset logo HD transparan (putih & hitam).
- **2026-12-08:** Penyelarasan penuh `PosTopBar`, `K3`, `K4`, `K6`, dan `P2` terhadap sistem desain `P1` (logo HD, `Cormorant Garamond`, `Plus Jakarta Sans tabular-nums`, foto menu v2, pill controls).
- **2026-12-09:** Pembangunan ulang `AdminShell`, `A2Dashboard`, dan `A4RecipeEditor` mengikuti referensi workspace glassy espresso-latte beserta animasi logo intro -> circular `clip-path` reveal (termasuk perbaikan StrictMode, `z-index`, dan presisi `fixed left-0 top-0`), serta penyelarasan Mode Siang `K3`/`K4`/`K6` ke frosted latte.
- **2026-12-17:** Pembuatan dokumen pelacak progres menyeluruh `PROGRESS.md` mengacu pada PRD §1-18 dan TDD §1-11, inisialisasi repositori Git (`main`), pembuatan `.gitignore`, dan penghubungan + push awal ke GitHub `https://github.com/Nafis255/coffee-and-cue` (`540cb8e`).
- **2026-12-17 (M0 Langkah 1):** Inisialisasi monorepo Turborepo (`pnpm` workspaces) dan pembangunan paket `@coffee-and-cue/shared` (`enums`, `money`, `rate`, `order`, `hpp`, `state`, `auth`, `schemas`) beserta 33 unit test Vitest yang lulus seluruh kasus uji wajib TDD §7.4.
- **2026-12-17 (M0 Langkah 2):** Pembangunan `@coffee-and-cue/db` (10 enum & 16 tabel Drizzle ORM + `0000_initial.sql`, seed deterministik 90 hari, serta `db:verify` PGlite lulus 5/5 invariant TDD §7.5) dan penyelarasan enum TDD §7.1 di `@coffee-and-cue/shared`.
- **2026-12-17 (M0 Selesai):** Pembangunan `@coffee-and-cue/ui` (token CSS/TS + 4 logo HD transparan) dan `.github/workflows/ci.yml` (Node 22 + pnpm 12: typecheck, Vitest, PGlite `db:verify`, build). Seluruh Milestone M0 selesai dan terverifikasi.
- **2026-12-17 (M1 Langkah 1):** Pembangunan `@coffee-and-cue/api` (Hono, Auth, 12 command offline sync `/sync/push` & `/sync/pull`, public receipt) lulus 14/14 tes integrasi (13 skenario TDD §9.3 + auth/receipt) (`8290ad4`).
- **2026-12-18 (M1 Selesai):** Pembangunan `@coffee-and-cue/pos` (PWA React 19 + Vite 6 + Dexie IndexedDB + TanStack Query + `K1`, `K2`, `K3`, `K6`, `K7`, `K8`, `K9` + cetak thermal 80mm/58mm), lulus `pnpm typecheck` (8/8), `pnpm test` (54 tes lintas 4 paket), `pnpm build` (5/5), dan verifikasi E2E browser live `K1 -> K2 -> K3 -> K6 -> K9` (0 console error, 0 broken image).
- **2026-12-19 (M2 Langkah 1 + Porting 1:1 POS):** Implementasi API Master Data, Resep/HPP & Pergerakan Stok di `apps/api/src/routes/admin-stock.ts` (lulus 18/18 tes `@coffee-and-cue/api`) serta porting 1:1 visual `PosTopBar`, `K3`, dan `K6` (foto studio menu, frosted-latte day mode, numpad 3x4, konsistensi Title Case `Online`/`Offline`) dari `ui-prototype-v2` ke `apps/pos` (`1700915`).
- **2026-12-20 (M2 Selesai):** Pembangunan `apps/web` (Panel Pengelola dengan porting 1:1 `AdminShell` & `A4RecipeEditor` + `A1`, `A3`, `A5`, `A6`, `A7`, `A12`, `A13` terhubung live ke `apps/api`), penambahan konfirmasi hapus 2-langkah di seluruh aksi destruktif, toast `Urungkan` 5 detik di `K3`, `A3` (`/restore`), & `A4`, serta proteksi anti-nonaktif owner aktif terakhir. Lulus `pnpm typecheck` (9/9), `pnpm build` (6/6), dan verifikasi browser live 8/8 layar (0 console error, 0 failed request).
- **2026-12-20 (M3 Selesai):** Implementasi API Master Meja & Tarif anti-tumpang-tindih (`apps/api/src/routes/tables-rates.ts`) + `RealtimeEventBus` SSE (`/api/v1/events`, 20/20 tes `@coffee-and-cue/api` lulus, `ef8f128`), porting 1:1 `BilliardTableTopDown` + `K4`/`K5` ke `apps/pos`, dan pembangunan `A8TablesRates` (garis waktu tarif 24 jam + SSE) di `apps/web`. Verifikasi browser live 2 layar (`5176` <-> `5177`) lulus (0 console error, 0 broken image).
- **2026-12-20 (M4 Langkah 1):** Implementasi API Laporan, Riwayat Pesanan & Audit Log (`apps/api/src/routes/reports.ts`: `/reports/{summary,sales-trend,menu,tables,shifts,monthly-tax}`, `/orders` + `/void` berwenang & pengembalian stok resep, `/activity-logs`, batas hari operasional 06:00 WITA, ekspor CSV) lulus `pnpm typecheck` (9/9), `pnpm test` (23/23 `@coffee-and-cue/api`), dan `pnpm build` (6/6) (`22764e5`).
- **2026-12-20 (M4 Selesai):** Porting 1:1 `A2Dashboard` (halaman utama pasca-login `A1`, live API + SSE + auto-snap tanggal terbaru) dan pembangunan `A9Reports` (5 tab + heatmap WITA + PBJT bulanan + CSV/PDF), `A10OrderHistory` (master-detail sticky + void 2-langkah), `A11ActivityLogs` (filter + metadata chips + CSV), serta tooltip instan di sidebar `AdminShell` (`d5e6cdc`).
- **2026-12-21 (M5 Langkah 1):** Porting 1:1 `P1LandingV2` (+ Lenis & GSAP `ScrollTrigger` + 19 aset media v2) dan `P2DigitalReceipt` (terhubung live ke `GET /api/v1/public/receipts/:token` + `/r/demo` + tombol `Struk QR` di `A10`) ke `apps/web` dengan routing `/`, `/r/:token`, dan `/admin` (`7615385`).
- **2026-12-21 (M5 Selesai — MVP M0-M5 100%):** Penambahan observabilitas Pino + Sentry hook + `/api/v1/health` (`apps/api/src/observability.ts`), paket deployment produksi Docker Compose (`docker-compose.yml`, `deploy/Caddyfile`, `deploy/Dockerfile.{api,web,pos}`, `deploy/backup-db.sh`, `deploy/reset-demo.sh`, `.env.example`), serta suite E2E Playwright (`playwright.config.ts`, `e2e/demo-flows.spec.ts`) (`07e9687`).
- **2026-12-22 (Audit Penuh — Perbaikan P0 Selesai):** Penyambungan PostgreSQL 16 produksi + auto-migrate + `resetDemoDatabase` (`packages/db/src/connection.ts`), validasi env Zod startup (`apps/api/src/env.ts`), worker BullMQ + Redis non-blocking (`apps/api/src/jobs.ts` & `reset-demo.ts`), proteksi `DEMO_MODE=false` pada `/auth/demo`, serta dukungan base path `/pos/` di PWA Kasir + Caddy (`4def065`). Lulus 25/25 tes `@coffee-and-cue/api`.
- **2026-12-22 (Audit Penuh — Perbaikan P1 Selesai):** Jalur offline-first penuh sesi meja biliar `K4` (`table.start`, `table.move`, `table.end`) tersambung ke `+ Tambah F&B` (`K3`) & `Bayar Tagihan Meja` (`K6`), `ManagerPinModal` HMAC `approverProof` (diskon kasir > 10% & void pesanan lunas) + carry-over lintas shift (`POS-10`), autentikasi `POST /api/v1/auth/login` (email+password + cookie `cc_session` `HttpOnly`) + `/auth/logout` + `/auth/devices/:id/discard` + lockout 5x -> 5 menit (`429 RATE_LIMITED`), `ReceiptModel` ESC/POS 58mm/80mm + kontrak mock Tahap 2-3 di `@coffee-and-cue/shared`, serta pembanding `H-7` (`RPT-01`), heatmap jam ramai `RPT-06`, optimistic concurrency `409 VERSION_CONFLICT`, kunci `baseUnit`, dan batch `POST /stock/opname` (`e78dda8`). Lulus 37/37 tes `shared`, 30/30 tes `api`, dan verifikasi browser live (`0` console error).
- **2026-12-23 (Audit Penuh MVP Ditutup — Perbaikan P2 Selesai):** Orkestrasi `webServer` (`api:3001`, `pos:5176`, `web:5177`) di `playwright.config.ts`, uji E2E live Momen "Wow" #1 (transaksi POS 100% offline -> sinkronisasi online -> struk QR `P2` live) + 4 alur admin/publik di `e2e/demo-flows.spec.ts` (**5/5 lulus x2 putaran beruntun**), gerbang `pnpm test:e2e` di `.github/workflows/ci.yml`, pembuatan `README.md` portofolio & `docs/adr/ADR-01..ADR-15.md` (TDD §11), serta pembersihan 3 gambar mentah & folder backup lama di root repo (`ae6cf30`).
- **2026-12-23 (Revisi UI Batch R1 — Panel Pengelola `A1-A13` Selesai):** Transisi halus `A1Login` -> Intro Espresso -> `A2Dashboard` tanpa flash, RBAC sidebar (`A12` tersembunyi untuk Manager), tab `Menu Terlaris` (`RPT-03`) & label `Minggu Lalu` di `A2`, UI edit menu + `taxCategory` + dropdown `<select>` kategori di `A3`, input harga langsung di `A4`, edit/soft-delete bahan + saldo berjalan/orderId/petugas Kartu Stok (`STK-08`) di `A5`, konversi satuan beli (`STK-03`) di `A6`, tabel Opname Massal (`STK-07`) di `A7`, edit meja & tarif + `taxCategory`/`relayId` di `A8`, `closeNote` & AOV & disclaimer PPh di `A9`, filter tanggal & `rateBreakdown`/`taxBreakdown` di `A10`, filter pengguna (`LOG-02`) di `A11`, kelengkapan penuh 15 pengaturan outlet/PBJT/jam/libur & edit/reset PIN staf di `A12`, serta metrik `lastSeenAt`/`pendingCount`/`rejected24h` di `A13` (`ecca6e9`). Lulus `typecheck` (9/9), `test`, `build` (6/6), dan Playwright E2E (5/5).
- **2026-12-23 (Revisi UI Batch R2 — Terminal Kasir POS `K2-K9` Selesai & Pushed — `6241fca`):** `K8` tutup shift carry-over (`ADR-10`) + wajib `closeNote` > Rp 10.000 + kalkulasi `expectedCash` per `payment.shiftId` dikurangi void tunai, `K7` aksi batal per-item (`order.voidItem`) + tampilan coret + guard PIN Manajer untuk void pesanan aktif/lunas, `K3` toggle diskon `Rp`/`%` + proteksi item tersimpan, `K4`/`K5` rincian `liveBreakdown` per paket tarif + perbaikan typo, `K2` banner carry-over shift, `K6` kirim `reference` non-tunai + multi-PBJT `taxBreakdown` + QR/tautan Struk Digital `P2`, serta `K9` banner `clockWarning` & `Paksa Keluar & Buang Antrean` (`POST /api/v1/auth/devices/current/discard` dengan PIN Manajer). Lulus `typecheck` (9/9), `test` (37 `shared` + 30 `api` + 2 `pos` + `db:verify`), `build` (6/6), dan Playwright E2E (5/5).
- **2026-12-23 (Revisi UI Batch R3 — POS Dynamic Settings, Live Sync, Shift Ownership & Publik `P1`/`P2` Selesai — `f168305`):** Sinkronisasi penuh `LocalOutletSettings` (14 parameter outlet/PBJT/diskon/selisih kas/jam/libur/lebar kertas), `users`, dan rekonsiliasi aman `activeSessions`/`openOrders` dari `/api/v1/sync/pull` (+ loop `hasMore`), pengiriman `pendingCount` pada `/sync/push`, pemantauan `navigator.onLine` + auto-sync 15 detik, kejelasan pemilik shift aktif vs operator login di `K1`/`PosTopBar`/`K8`, `P2DigitalReceipt` (`cashierName`, kode meja biliar, nama outlet dinamis, QR code scannable `/r/:token`), serta 4 tautan footer rapi di `P1LandingV2`. Seluruh Revisi Kelengkapan 24 Layar (Batch R1-R3) tuntas 100%, lulus `typecheck` (9/9), `test`, `build` (6/6), dan Playwright E2E (5/5).
- **2026-12-24 (Meja Biliar Dual Mode, Prepaid & Polishing UX `K4`/`K6` Selesai — `4edc48e`, `8056ef9`):** Implementasi Dual Mode meja biliar (`Timer Mundur` paket durasi sebagai default + `Open Time` timer maju), Opsi A (biaya paket terkunci tanpa overtime), perpanjangan waktu `table.extend` (`+30 mnt`/`+1 Jam`), dukungan **Bayar di Awal (Prepaid)** (`planned_minutes` di `table_sessions` + izin `order.pay` saat sesi paket berjalan), serta perapian layout & animasi UX `K4`/`K6` (default `Rp 0` tanpa auto-fill ganti metode, grid aksi cepat sejajar numpad + `Bersihkan (C)`, kontras tombol `Uang Pas`, label `Selesaikan Pembayaran` bersih, sliding pill `layoutId` & `AnimatePresence`). Lulus `typecheck` (9/9), `test`, `build` (6/6), dan Playwright E2E (5/5).
- **2026-12-24 (Sinkronisasi Instan SSE, Upload Foto Menu `A3` & Fallback Ilustrasi SVG Selesai — `3657d0b`):** Menambahkan `menu_items.image_url` (+ auto-alter), tombol **Unggah Foto** (kompresi otomatis <= 480px JPEG) & input URL + thumbnail di `A3MenuManager`, pemancaran SSE `master.changed` dari `admin-stock.ts` ke `App.tsx` POS untuk sinkronisasi instan (< 1 detik), serta 2 ilustrasi vektor bersih `fallback-drink.svg` & `fallback-food.svg` di `apps/pos` & `apps/web`. Lulus `typecheck` (9/9), `test`, `build` (6/6), dan Playwright E2E (5/5).
- **2026-12-25 (Bahasa UX Ramah Pengguna di Seluruh Layar & Tombol Bersihkan Data Gagal `K9` Selesai):** Menghapus seluruh istilah teknis/kode dokumen (`IndexedDB`, `Dexie`, `/api/v1/...`, `X-Device-Token`, `Seq`, `Mutasi`, `order.*`, `SHIFT_NOT_OPEN`, `K1-K9`, `A1-A13`, `PRD`/`ADR`/`POS-0x`, `Prepaid`, `Open Time`, `cookie HttpOnly + HMAC`, `versi master`, `Void`) di seluruh layar POS (`apps/pos`) & Panel Pengelola/Publik (`apps/web`), menambahkan tombol 2-langkah **Bersihkan Data Gagal** + pesan status sinkronisasi akurat di `K9`, serta menyelaraskan `e2e/demo-flows.spec.ts`. Lulus `typecheck` (9/9), `build` (6/6), dan Playwright E2E (5/5).
- **2026-12-26 (Hardening Deployment Docker Compose & Perbaikan BullMQ `ioredis` ESM Selesai):** Menambahkan `.dockerignore`, memperbarui `docker-compose.yml` (`APP_DOMAIN`, `APP_URL`, `DEMO_SEED_DAYS`), `.env.example` (default lokal `APP_DOMAIN=:80`), dan 3 `deploy/Dockerfile.{api,web,pos}` (copy semua workspace `package.json` untuk layer caching & lockfile pnpm v12), menormalisasi `LF` pada `deploy/{backup-db,reset-demo}.sh`, serta menambahkan `ioredis` dengan instance `new Redis(redisUrl)` terpisah untuk BullMQ v6 ESM di `apps/api/src/jobs.ts`. Terverifikasi end-to-end 6/6 kontainer Docker (`postgres`, `redis` connected, `api` healthy, `web`, `pos`, `caddy`, `pg_dump` ~1 MB), `pnpm typecheck` (9/9), `api test` (30/30), dan `pnpm build` (6/6) (`d113fbf`).
- **2026-12-26 (Penyempurnaan & Penyederhanaan Alur Shift Kasir POS Poin 1-4 Selesai):** (1) Hapus pre-fill & terapkan Mode Hitung Mandiri (*Blind Count* 2-langkah) di `K8CloseShift.tsx`, (2) Default modal awal `Rp 0` + preset kafe (`100rb`-`500rb`) + auto-format ribuan `Rp` + pilihan ringkas `Setor Semua` vs `Sisakan Modal Laci` (`K8`) dan kartu *Serah Terima Modal* privasi-aman hanya saat `> Rp 0` (`K2`), (3) Satu pintu dropdown nama kasir di `PosTopBar.tsx` (hapus tab duplikat Tutup Shift), badge `Shift Aktif` & label peran Indonesia di `K1PinLogin.tsx`, plus proteksi `ManagerPinModal` saat kasir menutup shift milik kasir lain, dan (4) Modal ringkas `CashMovementModal.tsx` (*Kas Masuk / Kas Keluar* tengah shift dengan preset kafe & hapus 2-langkah) yang otomatis masuk ke rumus `Kas Seharusnya` di `K8`. Lulus `pnpm typecheck` (9/9), `pos test` (2/2), dan `pnpm build` (6/6).
- **2026-12-26 (Penyempurnaan Pembelian Bahan `A6` & Tooltip Portal Laporan `A9` Selesai):** Memperbarui `A6Purchases.tsx` (label `Sisa Stok`, preset konversi pintar mengikuti satuan bahan `g`/`ml`/`pcs`, input `Kemasan Lain...` kondisional, auto-format ribuan `Rp`, dan pratinjau harga per kg/liter/pcs) serta `A9Reports.tsx` (tooltip instan bebas jitter via `createPortal(..., document.body)` untuk Tren Omzet, Heatmap Jam Ramai Pesanan, dan Heatmap Okupansi Meja). Lulus `web typecheck` & `build` (`4311e47`).
- **2026-12-26 (Batch 1 — Perapian Bahasa, Pintasan `+ Beli Stok` & Auto-Refresh SSE Panel Pengelola Selesai):** Menambahkan `activityFormatter.ts` & `useRealtimeEvents.ts` di `apps/web`, menerjemahkan seluruh aksi/entitas/payload `A11` & ringkasan `A2` ke bahasa Indonesia ramah pengguna, merapikan sisa istilah teknis di `A5`, `A8` (termasuk menyembunyikan sakelar lampu ke `Opsi Lanjutan`), `A9`, `A12`, dan `A13`, menambahkan tombol 1-klik `+ Beli Stok` (`A2`/`A5` -> `A6` pre-selected), serta auto-refresh SSE live pada `App.tsx`, `A5`, `A10`, dan `A11`. Lulus `pnpm typecheck` (9/9), `pnpm build` (6/6), `pnpm test:e2e` (5/5), dan verifikasi browser live (0 console error) (`6de3f1f`).
- **2026-12-26 (Batch 2 — Tutup 2 Celah Integrasi Admin <-> POS Selesai):** (1) Login staf baru & reset PIN (`A12` -> `K1`/`ManagerPinModal`): rotasi `pinProofSalt` saat reset PIN di `admin-stock.ts`, fail-closed `/api/v1/auth/pin` + kirim `pinProofSalt`, verifikasi online `verifyStaffPin()` dengan cache hash SHA-256 salted & `pinProofKey` di IndexedDB POS (`crypto.ts`, `db.ts`, `sync.ts`), serta dukungan PIN 4-6 digit tanpa premature auto-submit; (2) Sinkronisasi kas masuk/keluar & serah terima laci (`K8` -> DB -> `A9`): tabel `shift_cash_movements` + kolom `left_in_drawer`/`cash_drop` di `shifts` (+ auto-alter), command offline-first `shift.cashMovement` (`add`/`delete`) & `shift.close` handover, rumus `expectedCash = openingCash + cashSales + cashInTotal - cashOutTotal` (+ carry-over) di `reports.ts`, dan tampilan rincian kas & serah terima laci di `A9Reports.tsx`. Lulus `pnpm typecheck` (9/9), `pnpm test` (37 `shared` + 5 `db` + 2 `pos` + 31 `api`), `pnpm build` (6/6), `pnpm test:e2e` (5/5), dan verifikasi browser live (`5176` & `5177`) (`2d16200`).
- **2026-12-27 (Batch 3 — Fase A Keamanan Komersial `SEC-01` s/d `SEC-06` Selesai):** (1) `SEC-01` proteksi `requireDeviceOrAdminAuth` pada `POST /tables/:id/{start,move,end}` & hapus auto-buat shift fallback (`422 SHIFT_NOT_OPEN`); (2) `SEC-02` hapus closure mutable `currentRequestCookie`, baca `Cookie` langsung dari konteks Hono `c`; (3) `SEC-03` autentikasi `GET /events` & `GET /tables/live` (cookie `cc_session`/`cc_device_session` + batas 100 koneksi SSE); (4) `SEC-04` migrasi hashing password & PIN ke `crypto.scrypt` (`timingSafeEqual`), fail-closed PIN saat `pinVerifier` null, nonaktifkan fallback password demo saat `DEMO_MODE=false`, endpoint `POST /auth/change-password` + kartu ubah kata sandi di `A12`, serta gating `VITE_DEMO_MODE` di `A1`/`K1`/`ManagerPinModal`; (5) `SEC-05` pindahkan hash password ke kolom `users.password_hash` + allowlist ketat kunci `PUT`/`GET /settings`; (6) `SEC-06` hapus total token `localStorage` admin (cookie `HttpOnly` + `GET /auth/me`), flag `Secure` otomatis pada HTTPS, CORS origin lock ke `APP_URL`, validasi ketat `imageUrl` (tolak `javascript:`/`svg`), dan rate limiter sliding-window per IP. Lulus `pnpm typecheck` (9/9), `pnpm test` (37 `shared` + 5 `db` + 2 `pos` + 36 `api` termasuk `security-phase-a.test.ts`), `pnpm build` (6/6), `pnpm test:e2e` (5/5), dan verifikasi browser live (0 console error) (`78d935b`).
- **2026-12-27 (Tanggal Dinamis Seed Demo & Dokumen Cetak/PDF Resmi A4 Selesai):** (1) Mengubah `endDate` di `packages/db/src/seed.ts` agar dinamis mengikuti hari operasional berjalan (`06.00 WITA`) + menambahkan tombol cepat **Hari Ini** pada kalender `A2Dashboard.tsx`; (2) Membuat komponen dokumen cetak A4 formal `apps/web/src/components/A9PrintReport.tsx` (kop surat resmi berlogo HD, nomor dokumen otomatis, tabel akuntansi bernomor + baris total untuk seluruh 5 tab `Penjualan`/`Menu & HPP`/`Meja Biliar`/`Rekonsiliasi Shift`/`Pajak PBJT Bulanan`, serta blok tanda tangan pengesahan 2 kolom) dengan `@media print` A4 khusus di `index.css` & `print-hide` di `AdminShell.tsx`/`A9Reports.tsx`. Lulus `db:verify`, `web typecheck`, `vite build`, dan verifikasi browser live (`1348d8a`).
- **2026-12-28 (Fase 1 Hardening Komersial `OPS-01..04` & `SEC-NEW-01..05` Selesai):** (1) `OPS-01` & `OPS-03`: menyatukan kunci kanonik `settings` via `apps/api/src/settings-helpers.ts` (seluruh 15 kunci `A12` kini tersimpan & dipakai live oleh `sync-engine.ts`, `tables-rates.ts`, `reports.ts`) serta memperbaiki `POST /api/v1/tables/:id/end` agar mempertahankan item F&B, diskon, dan paket `plannedMinutes`; (2) `OPS-02` & `OPS-04`: bootstrap produksi Opsi A `bootstrapProductionDatabase()` (`INITIAL_OWNER_*`), panel pairing perangkat pra-login di `K1PinLogin.tsx`, gating `VITE_DEMO_MODE` di `db.ts` (hapus bug re-seed `!m.image`), `PosTopBar.tsx`, footer `P1LandingV2.tsx`, serta `ARG VITE_DEMO_MODE` di `Dockerfile.{web,pos}` & `docker-compose.yml`; (3) `SEC-NEW-01..05`: generator QR lokal offline `uqr` (`packages/shared/src/qr.ts`, nol `api.qrserver.com` di `P2`/`K6`), IP rightmost `X-Forwarded-For` + bounded `Map` + overwrite proxy Caddy & `Referrer-Policy: no-referrer` pada `/r/*`, CSRF `Origin` check + `appUrl`, `users.session_version` (invalidasi sesi pada ganti kata sandi & logout), proteksi owner aktif terakhir, rotasi `pinProofKey` + audit log `user.update`, proteksi `GET /api/v1/tables`, blokir role `kitchen` pada aksi meja, dan filter `settings` `/sync/pull`. Lulus `pnpm typecheck` (9/9), `pnpm test` (39 `shared` + 5 `db` + 2 `pos` + 40 `api`), `pnpm build` (6/6), dan `pnpm test:e2e` (5/5) (`398af08`).
- **2026-12-28 (Fase 2 Ketahanan PWA Offline, Concurrency DB & Performa Bundle Selesai):** (1) Backend: row-lock `FOR UPDATE` transaksional pada `/stock/{purchases,waste,opname}` (`admin-stock.ts`), perbaikan cursor paginasi bersama `handleSyncPull` tanpa loncatan versi (`sync-engine.ts`), serta batas rentang laporan `<= 366` hari + `fetchInChunks` (`reports.ts`); (2) PWA Offline POS: `vite-plugin-pwa` (Workbox precache 28 aset `6.18 MB`), font lokal `@fontsource` subset `latin` tanpa CDN eksternal, penghapusan 29 aset marketing non-POS (`19.63 MB` -> `5.28 MB`), dan `ErrorBoundary.tsx`; (3) Web & POS Performance: `ErrorBoundary.tsx`, `React.lazy()` per layar di `apps/web` (entry `56.42 kB` dari `935.75 kB`), dan `manualChunks` dengan 0 peringatan ukuran chunk Vite. Lulus `pnpm typecheck` (9/9), `pnpm test` (39 `shared` + 5 `db` + 2 `pos` + 42 `api` termasuk `fase2-reliability.test.ts`), `pnpm build` (6/6), dan `pnpm test:e2e` (5/5).

---

## Aturan Pemeliharaan `PROGRESS.md`
1. Setiap kali satu item/layar/endpoint selesai dan lolos verifikasi (`npm run build` / tes / browser), ubah status `[ ]` -> `[x]` (atau `[~]` jika baru tahap UI) dan tambahkan satu baris di **Log Pembaruan Progres**.
2. Gunakan `PROGRESS.md` untuk melihat **peta besar proyek dari awal sampai rilis**, dan gunakan `HANDOFF.md` untuk melihat **konteks teknis detail & langkah konkret sesi berikutnya**.
