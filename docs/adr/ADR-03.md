# ADR-03: Kasir Hanya Menulis Lewat /api/v1/sync/push, Online maupun Offline

- **Status:** Diterima
- **Tanggal:** 2026-11-28

## Konteks

Memiliki dua jalur tulis berbeda di kasir (REST langsung ketika online dan outbox ketika offline) menggandakan permukaan bug dan sering menyebabkan jalur offline jarang teruji hingga benar-benar terjadi gangguan jaringan.

## Keputusan

Seluruh operasi tulis dari `apps/pos` wajib masuk ke `outbox` IndexedDB lebih dulu dan dikirim hanya melalui `POST /api/v1/sync/push`, baik saat perangkat sedang online maupun setelah pulih dari offline.

## Alternatif yang Ditolak

Menyediakan endpoint REST transaksi terpisah khusus ketika kasir berstatus online.

## Konsekuensi

Satu jalur tulis menghasilkan satu logika validasi, idempotensi, audit, dan pemotongan stok yang identik 100% antara kondisi online dan offline.
