# ADR-04: Server Menghitung Ulang Semua Uang, Waktu Sesi, dan HPP

- **Status:** Diterima
- **Tanggal:** 2026-11-28

## Konteks

Perangkat klien dapat memiliki aturan tarif yang belum terbarui, jam tablet yang meleset, atau payload yang dimodifikasi. Mempercayai angka total dari klien membuka celah manipulasi tagihan dan ketidakkonsistenan akuntansi.

## Keputusan

Mesin sinkronisasi di `apps/api` menghitung ulang durasi dan biaya sewa meja, subtotal item, alokasi diskon, service charge, pajak PBJT per kategori, serta HPP resep menggunakan fungsi murni dari `@coffee-and-cue/shared` sebelum menyimpan ke PostgreSQL.

## Alternatif yang Ditolak

Menyimpan langsung nominal subtotal, pajak, biaya sesi meja, atau HPP yang dikirim oleh perangkat kasir.

## Konsekuensi

Angka di kasir berstatus pratinjau lokal yang akurat karena memakai paket `@coffee-and-cue/shared` yang sama, sementara server tetap menjadi sumber kebenaran tunggal (*single source of truth*). Selisih harga katalog saat offline dicatat sebagai `sync.price_mismatch`.
