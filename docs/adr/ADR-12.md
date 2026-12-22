# ADR-12: Monorepo TypeScript dengan Deployment Satu VPS via Docker Compose

- **Status:** Diterima
- **Tanggal:** 2026-11-28

## Konteks

Sistem membutuhkan kode perhitungan identik di klien dan server, koneksi persisten SSE/realtime, antrean job latar belakang (BullMQ), serta biaya infrastruktur tahunan yang efisien untuk demo portofolio maupun outlet tunggal.

## Keputusan

Mengelola `apps/{api,pos,web}` dan `packages/{shared,db,ui}` dalam satu monorepo `pnpm` + Turborepo, serta men-deploy seluruh layanan (`caddy`, `api`, `web`, `pos`, `postgres`, `redis`) pada satu VPS menggunakan `docker-compose.yml`.

## Alternatif yang Ditolak

Arsitektur serverless terpisah per fungsi yang menyulitkan worker persisten/SSE serta melipatgandakan biaya dan latensi cold-start.

## Konsekuensi

Berbagi tipe dan logika bisnis 100% aman tipe (*type-safe*), proses rilis cukup satu perintah `docker compose up -d --build`, dan jejak operasional sangat ringan.
