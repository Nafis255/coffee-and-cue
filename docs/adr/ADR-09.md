# ADR-09: Koreksi Selisih Jam Perangkat dan Penjagaan Waktu Monotonik

- **Status:** Diterima
- **Tanggal:** 2026-11-28

## Konteks

Jam internal pada tablet kasir dapat meleset beberapa menit atau mundur akibat baterai habis/pengaturan manual, yang berisiko merusak perhitungan durasi sewa meja biliar dan urutan laporan.

## Keputusan

Klien menyertakan `occurredAt` dan estimasi `skewAtCreationMs` saat perintah dibuat; server mengoreksi waktu efektif menggunakan selisih jam terukur, menjamin waktu tidak mundur terhadap perintah sebelumnya pada perangkat yang sama, dan mencatat `sync.clock_anomaly` bila selisih melampaui ambang 5 menit.

## Alternatif yang Ditolak

Mempercayai mentah-mentah timestamp jam lokal perangkat kasir tanpa koreksi atau menggunakan waktu terima server (`receivedAt`) untuk transaksi offline yang terjadi berjam-jam sebelumnya.

## Konsekuensi

Durasi sesi meja dan hari operasional pesanan offline tetap akurat meskipun jam tablet kasir meleset.
