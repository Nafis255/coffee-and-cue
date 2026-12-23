# Handoff: Coffee & Cue Makassar UI Prototype v2

## 1. The goal (Tujuan)

Membangun ulang halaman profil toko Coffee & Cue Makassar secara terpisah di `ui-prototype-v2/` (tanpa menyentuh `ui-prototype/` agar bisa dibandingkan) dengan kualitas visual editorial setara/melebihi referensi pengguna (Glacé hero, Grindhouse story, Billiard sculptural bands, glassmorphism reviews) menggunakan Motion (`motion/react`), GSAP (`gsap` + `@gsap/react`), dan aset media realistis.
Pekerjaan dianggap selesai saat seluruh halaman profil tampil bersih tanpa sisa elemen backend/POS yang tidak diinginkan, semua animasi berjalan mulus 60fps tanpa elemen hilang/terpotong, serta lulus `npm run build` (0 error TypeScript) dan verifikasi visual browser di `http://localhost:5175/` (`1440x820`, 0 console error, 0 broken image).

## 2. Where things stand (Kondisi Saat Ini)

- **Berfungsi & Terverifikasi**:
  - Salinan proyek di `ui-prototype-v2/` berjalan di Vite dev server `http://localhost:5175/` (sedangkan `ui-prototype/` asli tetap 100% utuh).
  - `DESIGN.md` telah dibuat dengan 9 pasangan warna lolos WCAG AA.
  - Hero (`#racikan`): gaya minimalis Glacé (tipografi latar belakang di atas, 4 cutout minuman transparan, 3 ornamen realistis biji kopi/daun matcha/irisan jeruk tanpa halo putih, backlight `mix-blend-screen` 3 warna, transisi simultan *rise & sink* + *watermark horizontal glide* 60fps, serta tombol CTA `Lihat Menu` yang menggulir mulus ke `#menu`).
  - Smooth Scroll (Lenis + GSAP): `lenis` terpasang melalui `src/components/SmoothScroll.tsx` (`ReactLenis root`, `autoRaf: false`, `lerp: 0.09`, `anchors: true`, `allowNestedScroll: true`), digerakkan satu driver dari `gsap.ticker` (`raf(time * 1000)` + `lagSmoothing(0)`), sinkron dengan `ScrollTrigger.update`, dan `scroll-behavior: smooth` di `index.css` sudah dihapus agar tidak bentrok.
  - Navbar & Drawer: logo putih HD transparan (`logo-mark-white.png`) tanpa border kotak, tombol `Kasir` (`Buka Kasir POS`) dan `Cek Meja Biliar` (`Peta Meja K4`) sudah dihapus dan diganti tombol `Reservasi` (`Reservasi Meja` di mobile) yang mengarah ke `#reservasi`.
  - Cerita (`#cerita`): strip 3 banner foto + split 50/50 parchment/foto muat 1 viewport (`1440x820`), badge pojok foto dan tombol CTA `A4`/`K4`/`K3` sudah dihapus.
  - Menu (`#menu`): 4 kategori (`Kopi Signature`, `Non-Kopi`, `Makanan`, `Cemilan`, tanpa tab `Semua`), kartu 4 kolom tanpa tombol `+` POS, dan tombol `Muat Ulang` & `Simulasi Offline` beserta state simulasi/toast tak terpakai sudah dihapus.
  - Biliar (`#biliar`): 2 band editorial bergaya referensi (bola 8 mengilap muncul dari bawah kiri + rak segitiga walnut 15 bola muncul dari bawah kanan, keduanya dengan GSAP `ScrollTrigger` parallax *scrub*; Band 3 status meja live/backend sudah dihapus).
  - Ulasan (`#ulasan`): carousel horizontal otomatis tak berujung (GSAP marquee) dengan kartu glassmorphism, jeda halus saat hover/focus, dan tombol kiri-kanan.
  - Reservasi (`#reservasi`) & Footer (`#lokasi`): CTA booking meja/VIP via WhatsApp, tombol `Lihat Daftar Tarif` mengarah tepat ke `#biliar-band-2` (`scroll-mt-20`), dan footer menampilkan logo penuh putih HD transparan (`logo-white.png`) beserta info alamat/jam buka/kontak murni profil toko.
  - Aset Logo HD Transparan: tersedia 2 warna (putih & hitam) dalam versi penuh (`logo-white.png`, `logo-black.png`, `1922x1343`) dan versi ikon (`logo-mark-white.png`, `logo-mark-black.png`, `1315x1089`) di `ui-prototype-v2/public/images/v2/`.
  - Layar Kasir POS (`PosTopBar`, `K3`, `K4`, `K6`) & Struk Digital (`P2`): sudah diselaraskan penuh dengan sistem desain P1 (`logo-mark-white.png` transparan tanpa kotak putih, tipografi brand & judul `Cormorant Garamond`, seluruh nominal Rupiah/timer/numpad memakai `Plus Jakarta Sans` `tabular-nums` tanpa `font-mono` kecuali ID/referensi/URL QR, foto menu v2 untuk `menu-1`/`menu-2`/`menu-5` disamakan di `demoData.ts`, serta pill tabs/search/CTA `rounded-full` dengan warna `#D9A66C`/`#1A100A`). Mode Siang di `K3`/`K4`/`K6` kini juga memakai gradasi latte radial (`.bg-frosted-day-stage`) dan kartu frosted white glass (`.pos-day-card`, `.pos-day-sub`, `.glass-light`) yang serasi dengan `A2`/`A4`.
  - Layar Panel Pengelola (`AdminShell`, `A2`, `A4`): dibangun ulang mengikuti referensi glassy espresso-latte workspace (`#ece5dd` stage, frosted latte shell, 58px espresso pill sidebar dengan caramel active glow + notch + `/images/v2/logo-mark-white.png`, animasi logo intro -> circular `clip-path` reveal yang aman di React StrictMode, Bento Grid A2 dengan staggered blur rise-in, count-up numbers, split bar, 44 animated ticks, live alert toastbox dengan SVG countdown ring 6 detik, kalender operasional, kartu Margin Menu, Audit & Aktivitas ber-tab, serta A4 Editor Resep & HPP interaktif dalam gaya yang serasi).
  - Monorepo M0 (**SELESAI**): `@coffee-and-cue/shared` (33/33 tes TDD §7.4), `@coffee-and-cue/db` (10 enum, 16 tabel PostgreSQL 16, seed 90 hari, `db:verify` PGlite 5/5 invariant), `@coffee-and-cue/ui` (tokens + logo HD), dan `.github/workflows/ci.yml` lulus `pnpm typecheck`, `pnpm test`, serta `pnpm build`.
  - M1 (**SELESAI**) + Porting 1:1 POS:
    - `apps/api`: Hono API + Auth + Offline Sync Engine (`/sync/push` 12 command MVP, `/sync/pull?cursor=`) + Public Receipt + 14/14 tes integrasi TDD §9.3 (`8290ad4`).
    - `apps/pos`: PWA Kasir React 19 + Vite 6 + Dexie IndexedDB + TanStack Query + porting 1:1 visual `PosTopBar`, `K3` (12 foto studio menu), `K6` (4 metode + numpad 3x4) + `K1`, `K2`, `K7`, `K8`, `K9` + cetak thermal 80mm/58mm (`dca1c60`).
  - M2 (**SELESAI**):
    - `apps/api`: API Master Data (`/menu-items` + `/restore`, `/menu-items/:id/recipe`, `/ingredients`, `/users` + proteksi owner, `/settings`, `/devices`) & Pergerakan Stok (`/stock/purchases` HPP rata-rata tertimbang, `/stock/waste`, `/stock/opname`, `/stock/balances`, `/stock/movements`) — 18/18 tes lulus.
    - `apps/web`: Panel Pengelola Vite + React 19 (`localhost:5177`) dengan porting 1:1 `AdminShell` & `A4RecipeEditor` + `A1`, `A3`, `A5`, `A6`, `A7`, `A12`, `A13`, konfirmasi hapus 2-langkah + toast `Urungkan` 5 detik (`K3`, `A3`, `A4`) (`75f5785`).
  - M3 (**SELESAI**):
    - `apps/api`: API Master Meja & Tarif anti-overlap (`apps/api/src/routes/tables-rates.ts`: `POST/PATCH/DELETE /tables`, `/tables/live`, `/tables/:id/{start,move,end}`, `GET/POST/PATCH/DELETE /rate-plans` dengan `422 RATE_PLAN_INVALID`) + `RealtimeEventBus` (`apps/api/src/realtime.ts`, SSE `GET /api/v1/events`) — lulus **20/20 tes `@coffee-and-cue/api`** (`ef8f128`).
    - `apps/pos` (`localhost:5176`): Porting 1:1 `BilliardTableTopDown.tsx` + `K4TableMap.tsx` + panel `K5 · Detail Meja` (mulai, pindah, akhiri 2-langkah, timer live, SSE realtime) + tab `Meja Biliar` di `PosTopBar.tsx`.
    - `apps/web` (`localhost:5177`): `A8TablesRates.tsx` (pratinjau garis waktu tarif 24 jam operasional `10:00–02:00 WITA` per tipe meja & jenis hari, CRUD meja/tarif + konfirmasi 2-langkah + SSE realtime).
    - Verifikasi monorepo & browser live 2 layar (`5176` <-> `5177`): `pnpm typecheck` (9/9), `pnpm test` (`shared` 33 + `db` 5 invarian + `pos` 2 + `api` 20), `pnpm build` (6/6), browser 0 console error & 0 broken image. Memasuki **M4 (Dashboard Pemilik `A2` 1:1, Laporan `A9`, Riwayat Pesanan `A10`, Log Aktivitas `A11`)**.
  - Widget mengambang `Pindah Layar (P1)` di pojok kanan bawah `App.tsx` tetap dipertahankan sesuai permintaan pengguna.
- **Belum Selesai / Menunggu Konfirmasi Pengguna**:
  - Tidak ada item tertunda di halaman profil v2 (seluruh navigasi POS di `P1LandingV2.tsx` sudah dibersihkan, sementara widget `Pindah Layar (P1)` di `App.tsx` dipertahankan sesuai permintaan pengguna).
- **Status Build & Pengujian Terakhir**:
  - Perintah: `Set-Location 'e:\Coffee & Cue\ui-prototype-v2'; npm run build` (`tsc --noEmit && vite build`).
  - Hasil terakhir: **SUKSES** (`exit code 0`, `built in 3.97s`, 0 error TypeScript).
  - Verifikasi browser di `http://localhost:5175/` pada seluruh 7 layar (`P1`, `P2`, `K3`, `K4`, `K6` Mode Malam & Mode Siang, serta `A2`, `A4` termasuk intro circular reveal & logo landing presisi): **LULUS** (0 console error, 0 failed request, 0 broken image, 0 horizontal overflow).

## 3. Files involved (File yang Terlibat)

- `PROGRESS.md`: Master pelacak progres proyek menyeluruh dari Pra-M0 (UI Prototype v2) hingga M0-M5 & pasca-MVP, mengacu pada PRD (`PRD Coffee & Cue — Sistem Kafe, Resto & Hiburan.md`) dan TDD (`TDD Coffee & Cue — Technical Design Document.md`), lengkap dengan matriks 24 layar.
- `ui-prototype-v2/DESIGN.md`: Spesifikasi sistem desain (palet `#120C09`/`#EFE5D8`/`#D9A66C`, tipografi, kontras WCAG AA, ritme layout).
- `ui-prototype-v2/package.json`: Daftar dependensi React 19, Vite 6, Tailwind v4, `motion`, `lucide-react`, `gsap`, `@gsap/react`, `lenis`.
- `ui-prototype-v2/index.html`: Memuat font Google `Cormorant Garamond` dan `Plus Jakarta Sans`.
- `ui-prototype-v2/src/index.css`: Token warna, font utility `.font-display`, dan gaya dasar Tailwind v4 (tanpa `scroll-behavior: smooth` agar tidak bentrok dengan Lenis).
- `ui-prototype-v2/src/App.tsx`: Router 7 layar prototipe (`P1`, `P2`, `K3`, `K4`, `K6`, `A2`, `A4`), provider `<SmoothScroll />`, dan widget mengambang `Pindah Layar`.
- `ui-prototype-v2/src/components/SmoothScroll.tsx`: Integrasi `ReactLenis` + `lenis/dist/lenis.css` tersinkronisasi dengan `gsap.ticker` dan `ScrollTrigger.update`, plus reset posisi scroll otomatis saat pindah layar prototipe.
- `ui-prototype-v2/src/screens/P1LandingV2.tsx`: Komponen utama seluruh landing page v2 (Hero, Cerita, Menu, Biliar, Ulasan, Reservasi, Footer, serta semua animasi Motion & GSAP).
- `ui-prototype-v2/src/components/HeroDrinkOrnaments.tsx`: Render 6 posisi ornamen realistis melayang per minuman dengan `drinkKey` dan `AnimatePresence`.
- `ui-prototype-v2/src/components/BilliardTableTopDown.tsx`: Komponen meja biliar tampak atas 9-feet (saat ini dipakai di `K4TableMap.tsx`).
- `ui-prototype-v2/src/screens/K4TableMap.tsx`: Layar peta meja kasir yang sudah terintegrasi `BilliardTableTopDown`.
- `ui-prototype-v2/src/data/demoData.ts`: Data dummy menu, harga, kategori, dan `OUTLET_SETTINGS` Coffee & Cue Makassar.
- `ui-prototype-v2/src/lib/engine.ts`: Utilitas pemformatan mata uang (`formatRp`).
- `ui-prototype-v2/public/images/v2/`: 19 aset media v2 (4 cutout minuman hero `*-cutout.png`, 3 foto hero `.jpg`, 3 foto cerita `story-*.jpg`, 3 ornamen transparan `ornament-*.png`, 2 cutout biliar `billiard-eight-ball-cutout.png` & `billiard-rack-cutout.png`, serta 4 logo HD transparan `logo-white.png`, `logo-black.png`, `logo-mark-white.png`, `logo-mark-black.png`).

## 4. What changed (Perubahan yang Dilakukan)

- **Status Git**: Terhubung ke repositori publik GitHub `https://github.com/Nafis255/coffee-and-cue` (`origin/main`, commit awal `540cb8e`). Root `.gitignore` sudah terpasang.
- **`ui-prototype-v2/` (dibuat dari salinan `ui-prototype/`)**:
  - `package.json`: Menambahkan `gsap`, `@gsap/react`, dan `lenis`.
  - `src/components/SmoothScroll.tsx`: Dibuat untuk smooth scroll Lenis yang digerakkan `gsap.ticker` (`autoRaf: false`, `lagSmoothing(0)`) dan sinkron dengan `ScrollTrigger.update`.
  - `DESIGN.md`, `index.html`, `src/index.css`, `src/App.tsx`: Menyiapkan tema editorial gelap-parchment dan menghubungkan `P1LandingV2.tsx`.
  - `src/components/BilliardTableTopDown.tsx` & `src/screens/K4TableMap.tsx`: Membuat dan memasang meja biliar tampak atas 9-feet.
  - `src/components/HeroDrinkOrnaments.tsx`: Dibuat dari awal untuk ornamen realistis transparan (`coffee`, `matcha`, `citrus`) yang di-key dengan `drinkKey` agar transisi selalu aktif antar minuman bertema sama.
  - `src/screens/P1LandingV2.tsx`: Dibuat dan diiterasi penuh (hero Glacé minimalis, navbar bersih dengan CTA `Reservasi`, `#cerita` ala Grindhouse tanpa CTA `A4`/`K4`/`K3`, `#menu` 4 kategori tanpa `+`/tab `Semua`/`Muat Ulang`/`Simulasi Offline`, `#biliar` 2 band skulptural tanpa live-table backend, `#ulasan` carousel glassmorphism otomatis GSAP, `#reservasi` WhatsApp VIP, `#lokasi` footer profil toko, pembersihan state/toast/import tak terpakai, serta GSAP `ScrollTrigger` parallax & fade-up replaying).
  - `public/images/v2/*`: Menghasilkan foto studio dan memproses cutout transparan bebas halo putih (4 minuman, 3 ornamen, bola 8, rak walnut).

## 5. What failed and why (Apa yang Gagal dan Mengapa)

- **DO NOT REPEAT:** Menggunakan `formatIDR` dari `src/lib/engine.ts`. Error persis: `TS2724: '"../lib/engine"' has no exported member named 'formatIDR'`. Penyebab: Nama ekspor asli di `engine.ts` adalah `formatRp`.
- **DO NOT REPEAT:** Menggunakan `position: relative` pada div dalam `1000x540` yang di-scale di `BilliardTableTopDown.tsx`. Hasil keliru: Kartu di `K4TableMap` melar setinggi `669.6px`. Penyebab: `transform: scale()` tidak mengecilkan *layout box* elemen `relative`; harus `position: absolute; top: 0; left: 0;`.
- **DO NOT REPEAT:** Menaruh `key={theme}` pada `<motion.div>` di `HeroDrinkOrnaments.tsx`. Hasil keliru: Pindah dari `Palm Latte` ke `Artisan Rosetta` tidak memicu animasi keluar-masuk ornamen biji kopi. Penyebab: Keduanya sama-sama memiliki `theme="coffee"`, sehingga React tidak me-remount; harus pakai `key={drinkKey}` (`activeDrink.id`).
- **DO NOT REPEAT:** Menganimasikan `blur-3xl`/`blur-2xl` pada backlight atau menaruh `filter: blur(...) drop-shadow(...)` pada `<motion.div>` yang sedang beranimasi. Hasil keliru: Transisi terasa "kurang smooth" (frame drop). Penyebab: Repaint filter Gaussian GPU setiap frame pada banyak layer simultan; gunakan `radial-gradient` statis dengan crossfade `opacity` dan taruh filter hanya di `<img>` statis.
- **DO NOT REPEAT:** Memakai `radial-gradient(ellipse 68% 64% ... transparent 82%)` pada kotak sempit `-inset-x-16`, atau menaruh `drop-shadow-[0_22px_28px_rgba(0,0,0,0.75)]` di dalam kontainer `overflow-hidden` yang pas selebar gelas (`max-w-[380px]`). Hasil keliru: Muncul garis vertikal tipis di kiri dan kanan backlight/cangkir. Penyebab: Gradien dan bayangan `28px` terpotong oleh batas tepi `overflow-hidden`; gunakan `closest-side ... transparent 94%` dan beri ruang napas horizontal (`-mx-12 px-12` + `inset-x-12`).
- **DO NOT REPEAT:** Memakai `gsap.from(..., { opacity: 0, scrollTrigger: { toggleActions: 'restart none restart none' } })` pada elemen yang juga memakai Tailwind `transition-all` / `opacity-88` (`.gsap-cerita-tab`). Hasil keliru: "tiba-tiba hilang isi banner di bagian cerita". Penyebab: `immediateRender: true` mengunci `opacity: 0` saat HMR/scroll cepat dan `transition-all` CSS bentrok dengan GSAP; selalu gunakan `ScrollTrigger.create({ onEnter, onEnterBack })` dengan `gsap.fromTo(..., { overwrite: 'auto' })` dan hindari `transition-all` pada target GSAP.
- **DO NOT REPEAT:** Menghapus background putih pada foto ornamen studio hanya dengan threshold lightness `L > 222` / `S < 24`. Hasil keliru: Bayangan abu-abu/oranye pantulan di bawah biji kopi dan jeruk ikut tertinggal sebagai bercak putih di latar `#120C09`. Penyebab: Bayangan lantai studio memiliki lightness ~130–180 dan saturasi pantulan hingga ~110; gunakan border flood-fill per objek dengan dekontaminasi warna tepi.
- **DO NOT REPEAT:** Menjadwalkan beberapa `setTimeout` di dalam fungsi `playIntro()` yang dipanggil sekali via module flag di `useEffect` lalu dibersihkan di cleanup `useEffect` (`clearTimers()`). Hasil keliru: Di React 19 StrictMode, mount pertama men-set state `'logo-in'` dan module flag `true`, lalu cleanup langsung membatalkan semua timeout sehingga `clip-path: circle(0px ...)` terkunci selamanya. Penyebab: Cleanup StrictMode membatalkan timer sementara module flag mencegah penjadwalan ulang pada mount kedua; gunakan state-machine `useEffect([introPhase])` yang menjadwalkan transisi fase berikutnya dari state saat ini.
- **DO NOT REPEAT:** Menaruh intro overlay di `z-40` di atas `.admin-stage` (`z-10`) saat memakai circular `clip-path` reveal, atau men-offset logo intro dengan `-mt-10` pada kotak `h-16` (`64px`). Hasil keliru: Circular reveal tertutup total oleh overlay di atasnya sehingga tidak terlihat mekar, dan logo mendarat meleset dari posisi logo sidebar. Penyebab: Stage yang di-clip harus berada di `z-20` (di atas intro overlay `z-10`), dan logo intro harus berpusat simetris (`-ml-7 -mt-7 w-14 h-14`) serta mengukur `getBoundingClientRect()` pada `<img>` logo sidebar tepat sebelum fase `logo-fly`.

## 6. Next step (Langkah Berikutnya)

### Aturan Kerja Wajib yang Disepakati dengan Pengguna
- **Review-Before-Commit:** JANGAN langsung commit/push setelah menyelesaikan satu sub-langkah. Selalu verifikasi (`typecheck`, `test`, `build`, dan browser jika UI), laporkan hasil ke pengguna, tunggu balasan **OK**, baru update `PROGRESS.md`/`HANDOFF.md` dan commit + push ke `main`.
- **Porting 1:1 dari `ui-prototype-v2/`:** Layar yang sudah ada di `ui-prototype-v2/` (`A2`, `P1`, `P2`, dll.) wajib di-porting **1:1 secara visual** (termasuk animasi, tipografi `Cormorant Garamond` + `Plus Jakarta Sans tabular-nums`, dan aset media) lalu disambungkan ke data live `apps/api`. Layar baru mengikuti bahasa desain yang sama persis.
- **Konfirmasi Hapus 2-Langkah & Konsistensi Kapitalisasi:** Setiap tombol hapus/destruktif wajib memakai konfirmasi 2-langkah (klik 1 -> tombol merah konfirmasi dengan auto-reset 4 dtk); gunakan Title Case konsisten (misal `Online` / `Offline`, bukan campur ALL CAPS).
- **Port Lokal:** `apps/api` (`3001`), `ui-prototype-v2` (`5175`), `apps/pos` (`5176`), `apps/web` (`5177`).

### Status Proyek: **Revisi Kelengkapan 24 Layar (Batch R1, R2, dan R3 SELESAI 100%)**
- **Audit MVP P0/P1/P2 (Selesai & Pushed):** `4def065`, `e78dda8`, `ae6cf30`.
- **Revisi UI Batch R1 (Selesai & Pushed — `ecca6e9`):** Seluruh temuan Panel Pengelola `A1-A13` & `AdminShell` tuntas.
- **Revisi UI Batch R2 (Selesai & Pushed — `6241fca`):** Seluruh temuan Terminal Kasir POS `K2-K9` (shift carry-over, item void, live breakdown, discard guard) tuntas.
- **Revisi UI Batch R3 (Selesai & Terverifikasi):**
  - **API (`apps/api/src/app.ts`, `apps/api/src/sync-engine.ts`):** `POST /api/v1/sync/push` menerima `pendingCount` opsional untuk update `devices.pendingCount`; `GET /api/v1/public/receipts/:token` membaca `outlet_name`/`outlet_address` dinamis serta mengembalikan `cashierName` dan `tableCode` per sesi biliar.
  - **POS Dynamic Settings, Live Sync & Shift Ownership (`apps/pos/src/lib/{db,sync,receipt}.ts`, `App.tsx`, `PosTopBar.tsx`, `K1`, `K3`, `K4`, `K6`, `K8`):** Tarik & simpan `LocalOutletSettings` (nama/alamat outlet, `service_bps`, `tax_bps_*`, `cashier_max_discount_bps`, `cash_variance_note_threshold`, `open_time`/`close_time`, `session_*`, `holidays`, `receipt_width_mm`), `users`, dan rekonsiliasi aman `activeSessions`/`openOrders` dari `/api/v1/sync/pull` (+ loop `hasMore`); kirim `pendingCount` di `/sync/push`; pantau `navigator.onLine` + timer auto-sync 15 detik; serta indikator kepemilikan shift aktif di `K1`, `PosTopBar`, dan `K8` saat operator berbeda dari pembuka shift.
  - **Publik `P2` & `P1` (`apps/web/src/screens/{P2DigitalReceipt,P1LandingV2}.tsx`, `e2e/demo-flows.spec.ts`):** `P2` menampilkan `cashierName`, kode meja biliar pada baris sesi, nama outlet dinamis (`data.store.name`), dan QR code scannable `/r/:token` dengan fallback aman; `P1` menjaga hero tetap bersih editorial dengan 4 tautan rapi di footer (`Panel Pengelola`, `Terminal Kasir POS`, `Contoh Struk QR`, `Repositori GitHub`).
  - Lulus 100%: `pnpm typecheck` (9/9), `pnpm test` (37 `shared` + 30 `api` + 2 `pos` + `db:verify`), `pnpm build` (6/6), dan `pnpm test:e2e` (5/5).
- **Pembaruan Meja Biliar Dual Mode & Polishing Kasir `K4`/`K6` (Selesai & Terverifikasi):**
  - **DB & API (`packages/db/src/{schema,connection}.ts`, `0000_initial.sql`, `apps/api/src/{sync-engine,routes/tables-rates}.ts`):** Tambah kolom opsional `planned_minutes` pada `table_sessions` (+ auto-alter), dukungan Dual Mode (`Timer Mundur` paket durasi vs `Open Time`), **Opsi A** (biaya paket terkunci tanpa overtime), command offline-first `table.extend` (`+30 mnt`/`+1 Jam`), serta izin **Bayar di Awal (Prepaid)** pada `order.pay` saat sesi paket berjalan.
  - **POS `K4`/`K5` & `K6` + Admin `A8` (`apps/pos/src/{App,lib/db,lib/sync,screens/K4TableMap,screens/K6Payment}.tsx`, `apps/web/src/{lib/api,screens/A8TablesRates}.tsx`):** Toggle sliding pill `Timer Mundur` vs `Open Time`, preset 1-4 jam + durasi khusus + pratinjau biaya, tombol `Mulai (Bayar di Akhir)` & `Mulai & Bayar di Awal (Prepaid)`, badge warna countdown (`Bermain`/`Hampir Habis`/`Waktu Habis`/`Lunas`), default nominal `Rp 0` di `K6` tanpa auto-fill saat ganti metode, tombol `Bersihkan (C)` sejajar grid numpad 3 kolom, tombol `Selesaikan Pembayaran` bersih tanpa nominal, serta transisi `AnimatePresence` & `layoutId` spring.
- **Catatan Server Lokal:** 3 server dev (`api:3001`, `pos:5176`, `web:5177`) mungkin berhenti saat pindah sesi percakapan — nyalakan ulang bila diperlukan untuk verifikasi browser/E2E.
