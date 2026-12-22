# ADR-05: Uang sebagai Integer/Bigint Rupiah dan Persentase sebagai Basis Poin

- **Status:** Diterima
- **Tanggal:** 2026-11-28

## Konteks

Tipe floating-point IEEE-754 (`number` pecahan) menimbulkan galat pembulatan (`0.1 + 0.2 !== 0.3`) yang berbahaya pada pembagian diskon proporsional, pajak multi-kategori, dan rekonsiliasi kas. Mata uang Rupiah operasional outlet tidak memakai pecahan sen.

## Keputusan

Menyimpan seluruh nilai uang sebagai bilangan bulat Rupiah (`bigint` di PostgreSQL, integer tervalidasi di TypeScript; HPP bahan disimpan per-1000 satuan dasar `avg_cost_per_1000`) dan seluruh tarif persentase dalam basis poin (`1000 bps = 10%`, `500 bps = 5%`).

## Alternatif yang Ditolak

Menggunakan `double precision` / `float` atau desimal pecahan bebas untuk nominal transaksi.

## Konsekuensi

Seluruh perhitungan tagihan, alokasi diskon, service charge, PBJT, dan kembalian bersifat deterministik tanpa selisih 1 Rupiah pun antara klien dan server.
