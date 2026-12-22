# ADR-01: Kasir Offline-First dengan IndexedDB (Dexie)

- **Status:** Diterima
- **Tanggal:** 2026-11-28

## Konteks

Koneksi internet di outlet kafe dan arena biliar sering tidak stabil pada jam ramai malam hari. Jika aplikasi kasir bergantung pada permintaan HTTP sinkron untuk membuka pesanan, memulai meja biliar, atau menerima pembayaran tunai, antrean pelanggan akan terhenti total saat WiFi putus.

## Keputusan

Membangun aplikasi kasir (`apps/pos`) sebagai Progressive Web App (PWA) offline-first yang menyimpan seluruh data master terunduh, shift aktif, pesanan terbuka, sesi meja berjalan, dan antrean perintah (`outbox`) di IndexedDB lokal menggunakan Dexie.

## Alternatif yang Ditolak

Kasir online-only yang langsung memanggil endpoint REST transaksi tanpa penyimpanan lokal.

## Konsekuensi

Kasir tetap beroperasi penuh (login PIN, buka/tutup shift, pesanan F&B, sesi meja biliar, pembayaran, dan cetak struk thermal) tanpa internet. Sebagai konsekuensi, diperlukan mekanisme sinkronisasi idempoten berbasis log perintah (lihat ADR-02 dan ADR-03).
