# Catatan Keputusan Arsitektur (ADR) - Coffee & Cue

Folder ini menyimpan seluruh keputusan arsitektur utama proyek **Coffee & Cue** sesuai spesifikasi Technical Design Document (TDD Bagian 11).

| ID | Keputusan | Status |
| :--- | :--- | :--- |
| [ADR-01](./ADR-01.md) | Kasir Offline-First dengan IndexedDB (Dexie) | Diterima |
| [ADR-02](./ADR-02.md) | Sinkronisasi Berbasis Log Perintah Berurutan per Perangkat | Diterima |
| [ADR-03](./ADR-03.md) | Kasir Hanya Menulis Lewat /api/v1/sync/push, Online maupun Offline | Diterima |
| [ADR-04](./ADR-04.md) | Server Menghitung Ulang Semua Uang, Waktu Sesi, dan HPP | Diterima |
| [ADR-05](./ADR-05.md) | Uang sebagai Integer/Bigint Rupiah dan Persentase sebagai Basis Poin | Diterima |
| [ADR-06](./ADR-06.md) | Stok Bahan sebagai Buku Besar Pergerakan (Append-Only Stock Ledger) | Diterima |
| [ADR-07](./ADR-07.md) | Tarif Meja Biliar Dihitung per Menit pada Zona Waktu Lokal WITA | Diterima |
| [ADR-08](./ADR-08.md) | Sinkronisasi Unduh (/sync/pull) Memakai Nomor Version Sequence Global | Diterima |
| [ADR-09](./ADR-09.md) | Koreksi Selisih Jam Perangkat dan Penjagaan Waktu Monotonik | Diterima |
| [ADR-10](./ADR-10.md) | Pembayaran Dicatat ke Shift Penerima; Tutup Shift Tidak Menunggu Pesanan Terbuka | Diterima (29 Nov 2026, PRD 1.2) |
| [ADR-11](./ADR-11.md) | Pajak PBJT Multi-Kategori dengan Alokasi Diskon Proporsional | Diterima |
| [ADR-12](./ADR-12.md) | Monorepo TypeScript dengan Deployment Satu VPS via Docker Compose | Diterima |
| [ADR-13](./ADR-13.md) | Bukti PIN Kriptografis per Perintah (HMAC actorProof) Terpisah dari Verifier Login | Diterima |
| [ADR-14](./ADR-14.md) | Perintah yang Ditolak Dikirim Ulang sebagai Perintah Baru dengan retryOf | Diterima |
| [ADR-15](./ADR-15.md) | Keranjang adalah Draf Lokal; Perintah Dibuat Saat Pesanan Disimpan, Dibayar, atau Meja Dimulai | Diterima |
