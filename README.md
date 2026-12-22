# Coffee & Cue Makassar - Sistem POS Offline-First, HPP Live & Manajemen Meja Biliar

[![CI](https://github.com/Nafis255/coffee-and-cue/actions/workflows/ci.yml/badge.svg)](https://github.com/Nafis255/coffee-and-cue/actions/workflows/ci.yml)

**Coffee & Cue** adalah sistem operasional terpadu untuk kafe spesialti, restoran, dan arena biliar yang dibangun dengan prinsip **kasir offline-first** sebagai prioritas nomor satu. Ketika koneksi internet terputus di tengah jam sibuk, terminal kasir tetap memproses pesanan F&B, sesi meja biliar bertarif multi-jam, pembayaran tunai/campuran, hingga cetak struk thermal tanpa jeda, lalu menyinkronkan buku besar secara idempoten begitu jaringan pulih.

---

## Ringkasan Studi Kasus (Masalah -> Solusi -> Hasil)

- **Masalah:** Outlet kafe-biliar menghadapi tiga kebocoran utama: (1) kasir lumpuh saat WiFi mati, (2) tarif sewa meja biliar yang melintasi pergantian tarif siang-malam atau pergantian shift sering salah hitung, dan (3) HPP resep serta pajak daerah multi-kategori (PBJT F&B 10%, Hiburan Biliar 10%, VIP 40%) baru dihitung manual di akhir bulan.
- **Solusi:** Monorepo TypeScript penuh dengan PWA Kasir berbasis **IndexedDB (Dexie)** dan log perintah berurutan (`/api/v1/sync/push`) yang diverifikasi HMAC per-aktor, mesin hitung tarif meja per-menit deterministik di `@coffee-and-cue/shared`, buku besar stok berbasis pergerakan (*append-only stock ledger*), serta dashboard pengelola real-time lewat SSE.
- **Hasil:** **24 layar produksi** (`P1-P2`, `K1-K9`, `A1-A13`), **16 tabel PostgreSQL**, seed deterministik **90 hari operasional** (`06:00 WITA`), rekap otomatis PBJT bulanan siap lapor, serta suite pengujian unit, integrasi (13 skenario konflik sinkronisasi TDD), dan Playwright E2E otomatis di CI.

---

## Arsitektur Sistem

```mermaid
flowchart LR
  subgraph Clients["Aplikasi Klien"]
    WEB["apps/web (React 19 + Vite)\nHalaman Publik P1, Struk QR P2,\nPanel Pengelola A1-A13"]
    POS["apps/pos (PWA Offline-First)\nIndexedDB Dexie + Service Worker\nLayar Kasir K1-K9"]
  end

  CADDY["Caddy Reverse Proxy\n/ -> web | /pos/* -> pos | /api/* -> api"]
  API["apps/api (Hono + Node 22)\nSync Engine, REST, SSE Realtime,\nBullMQ Worker, Pino + Sentry"]
  PG[("PostgreSQL 16 / PGlite\n16 Tabel Drizzle ORM")]
  REDIS[("Redis 7\nAntrean BullMQ & Cron")]

  WEB --> CADDY
  POS <-->|"POST /api/v1/sync/push\nGET /api/v1/sync/pull"| CADDY
  CADDY --> API
  API --> PG
  API --> REDIS
```

---

## Struktur Monorepo

```text
coffee-and-cue/
├── apps/
│   ├── api/            # Server Hono (Node 22): Sync Engine, Auth HMAC/Cookie, Laporan, SSE, BullMQ
│   ├── pos/            # PWA Kasir Offline-First (React 19, Vite 6, Dexie IndexedDB, ESC/POS)
│   └── web/            # Halaman Publik Editorial (P1, Lenis + GSAP), Struk QR (P2), Admin (A1-A13)
├── packages/
│   ├── shared/         # Logika bisnis murni: uang bigint, tarif meja per-menit, HPP, pajak, ESC/POS
│   ├── db/             # Skema Drizzle ORM (16 tabel), migrasi SQL, koneksi PG/PGlite, seed 90 hari
│   └── ui/             # Token desain bersama & aset logo HD
├── deploy/             # Caddyfile, Dockerfile.{api,pos,web}, skrip backup-db.sh & reset-demo.sh
├── docs/adr/           # 15 Catatan Keputusan Arsitektur (ADR-01 s/d ADR-15)
├── e2e/                # Pengujian End-to-End Playwright (offline POS -> online sync -> Admin/QR)
└── docker-compose.yml  # Orkestrasi produksi 1 VPS (Caddy, API, Web, POS, PostgreSQL 16, Redis 7)
```

---

## Cara Menjalankan Secara Lokal (Quickstart)

### Prasyarat
- **Node.js 22+**
- **pnpm 12.18+**

### 1. Instalasi & Verifikasi Kualitas
```bash
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
```
> Secara lokal tanpa `DATABASE_URL`, `apps/api` otomatis berjalan di atas **PGlite** tersemat dan men-seed data demo realistis, sehingga tidak membutuhkan instalasi PostgreSQL/Redis manual untuk mencoba seluruh fitur.

### 2. Menjalankan Server Pengembangan (3 Terminal)
```bash
# Terminal 1 - API Server (http://localhost:3001)
pnpm --filter @coffee-and-cue/api dev

# Terminal 2 - PWA Kasir POS (http://localhost:5176)
pnpm --filter @coffee-and-cue/pos dev

# Terminal 3 - Web Publik & Panel Pengelola (http://localhost:5177)
pnpm --filter @coffee-and-cue/web dev
```
- **Halaman Depan Publik (`P1`):** `http://localhost:5177/`
- **Struk Digital QR (`P2`):** `http://localhost:5177/r/demo`
- **Panel Pengelola (`A1-A13`):** `http://localhost:5177/admin`
- **Terminal Kasir Offline-First (`K1-K9`):** `http://localhost:5176/`

### 3. Menjalankan Pengujian E2E Playwright
```bash
pnpm exec playwright install chromium
pnpm test:e2e
```

---

## Deployment Produksi dengan Docker Compose

1. Salin `.env.example` menjadi `.env` dan isi `JWT_SECRET`, `AUTH_SECRET`, serta `POSTGRES_PASSWORD` minimal 32 karakter:
   ```bash
   cp .env.example .env
   ```
2. Jalankan seluruh stack (`caddy`, `api`, `web`, `pos`, `postgres`, `redis`):
   ```bash
   docker compose up -d --build
   ```
3. Utilitas operasional di `deploy/`:
   - `deploy/backup-db.sh`: Pencadangan harian `pg_dump` terkompresi dengan retensi 14 hari.
   - `deploy/reset-demo.sh`: Reset database demo otomatis pukul `03:00 WITA` (juga terjadwal via BullMQ ketika `DEMO_MODE=true`).

---

## Akun Demo, Kredensial Admin & PIN Kasir

| Nama | Peran | Email Login Admin (`A1`) | Kata Sandi Admin | PIN Kasir (`K1` / Otorisasi) | Hak Utama |
| :--- | :--- | :--- | :--- | :---: | :--- |
| **Andi Pratama** | `owner` | `andi@coffeecue.id` | `CoffeeCue2026!` | `1122` | Akses penuh seluruh sistem, pengguna, & pengaturan |
| **Rina Kusuma** | `manager` | `rina@coffeecue.id` | `CoffeeCue2026!` | `2233` | Operasional admin, menu/HPP, stok, laporan, & PIN otorisasi |
| **Sari Dewi** | `cashier` | - | - | `3344` | Shift kasir, pesanan F&B, meja biliar, pembayaran |
| **Fikri Ramadhan** | `cashier` | - | - | `4455` | Shift kasir kedua (uji serah-terima lintas shift) |
| **Bagas Saputra** | `kitchen` | - | - | `5566` | Akun staf dapur (disiapkan untuk KDS Tahap 3) |

- **Token Perangkat Kasir Bawaan (`Tab Kasir #01`):** `cc-demo-device-token-01`
- **Keamanan Login:** Salah PIN atau kata sandi 5 kali berturut-turut mengunci akun selama 5 menit (`429 RATE_LIMITED`), baik di server maupun secara lokal di perangkat kasir offline.

---

## 5 Momen "Wow" pada Demo

1. **Transaksi Kasir Tanpa Internet:** Matikan koneksi jaringan di tengah transaksi `K3`/`K6`; pembayaran dan struk tetap selesai seketika, lalu otomatis tersinkron ke server dan muncul di Struk QR `P2` serta Riwayat Pesanan `A10` begitu kembali online.
2. **Rincian Tarif Meja Lintas Jam:** Sesi biliar yang melewati batas tarif siang ke malam otomatis dipecah per menit per paket tarif di tagihan `K6` dan struk thermal/digital.
3. **Pembaruan Lantai Biliar Real-Time:** Mulai atau akhiri sesi meja di Kasir `K4`, status meja di Dashboard `A2` dan `A8` langsung berubah lewat Server-Sent Events (`/api/v1/events`).
4. **Kalkulator HPP & Margin Seketika:** Ubah takaran bahan di Editor Resep `A4` atau catat pembelian harga baru di `A6`, nilai HPP rata-rata tertimbang dan persentase margin langsung diperbarui.
5. **Jejak Audit & Otorisasi Ganda:** Diskon kasir > 10% atau pembatalan pesanan lunas meminta PIN Manajer di tempat (`approverProof` HMAC), dan mencatat kasir beserta penyetujunya di Log Aktivitas `A11`.

---

## Catatan Keputusan Arsitektur (ADR)

Seluruh keputusan teknis utama terdokumentasi di folder [`docs/adr/`](docs/adr/):

- [ADR-01](docs/adr/ADR-01.md): Kasir offline-first dengan IndexedDB
- [ADR-02](docs/adr/ADR-02.md): Sinkronisasi berbasis log perintah per perangkat
- [ADR-03](docs/adr/ADR-03.md): Kasir hanya menulis lewat `/sync/push`, online maupun offline
- [ADR-04](docs/adr/ADR-04.md): Server menghitung ulang semua uang, waktu, dan HPP
- [ADR-05](docs/adr/ADR-05.md): Uang sebagai integer/bigint Rupiah, persen sebagai basis poin
- [ADR-06](docs/adr/ADR-06.md): Stok sebagai buku besar pergerakan (*append-only*)
- [ADR-07](docs/adr/ADR-07.md): Tarif meja dihitung per menit dari jam lokal WITA
- [ADR-08](docs/adr/ADR-08.md): Sinkronisasi unduh (`/sync/pull`) memakai nomor `version` global
- [ADR-09](docs/adr/ADR-09.md): Koreksi selisih jam perangkat & penjagaan waktu monotonik
- [ADR-10](docs/adr/ADR-10.md): Pembayaran dicatat ke shift penerima; tutup shift tidak memblokir pesanan terbuka
- [ADR-11](docs/adr/ADR-11.md): Pajak PBJT per kategori dengan alokasi diskon proporsional
- [ADR-12](docs/adr/ADR-12.md): Monorepo TypeScript dalam satu VPS dengan Docker Compose
- [ADR-13](docs/adr/ADR-13.md): Bukti PIN kriptografis (`actorProof` HMAC) terpisah dari verifier login
- [ADR-14](docs/adr/ADR-14.md): Pengiriman ulang perintah ditolak sebagai mutasi baru (`retryOf`)
- [ADR-15](docs/adr/ADR-15.md): Keranjang sebagai draf lokal sebelum dikomit menjadi perintah

---

## Paket Implementasi untuk Klien

| Paket | Cakupan Fitur | Cocok Untuk |
| :--- | :--- | :--- |
| **Basic** | POS Offline-First (`K1-K3`, `K6-K9`), Menu & Resep HPP Live (`A3-A4`), Buku Besar Stok & Opname (`A5-A7`), Laporan Penjualan & PBJT (`A9-A11`), Struk QR (`P2`) | Coffee shop, resto, dan gerai F&B |
| **Pro** | Seluruh fitur **Basic** + Manajemen Meja Biliar Multi-Tarif (`K4-K5`, `A8`), Halaman Profil Editorial (`P1`), Reservasi + DP & Notifikasi WhatsApp (Tahap 2) | Kafe-biliar, lounge, karaoke, dan ruang hiburan |
| **Premium** | Seluruh fitur **Pro** + QR Order dari Meja, Kitchen Display System (KDS), Member & Loyalty, Kontrol Lampu Meja IoT ESP32/MQTT, & Forecasting AI (Tahap 3) | Arena biliar skala besar & jaringan hiburan terpadu |
