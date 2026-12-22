# ADR-08: Sinkronisasi Unduh (/sync/pull) Memakai Nomor Version Sequence Global

- **Status:** Diterima
- **Tanggal:** 2026-11-28

## Konteks

Cursor sinkronisasi berbasis `updated_at` dapat melewatkan baris data master ketika dua transaksi admin berjalan hampir bersamaan dan transaksi ber-timestamp lebih kecil selesai commit sedikit lebih lambat.

## Keputusan

Setiap perubahan pada tabel data master (`menu_items`, `play_tables`, `rate_plans`, `users`, `settings`) menaikkan nomor `version` monotonik dari sequence global di bawah penguncian terurut, dan `GET /api/v1/sync/pull?since=<cursor>` mengirim seluruh baris dengan `version > since`.

## Alternatif yang Ditolak

Sinkronisasi delta menggunakan kolom waktu `updated_at > last_pulled_timestamp`.

## Konsekuensi

Perangkat kasir dijamin tidak pernah melewatkan pembaruan harga, tarif meja, pencabutan pengguna, atau soft-delete menu meskipun terjadi penulisan admin konkuren.
