# ADR-02: Sinkronisasi Berbasis Log Perintah Berurutan per Perangkat

- **Status:** Diterima
- **Tanggal:** 2026-11-28

## Konteks

Satu pesanan kafe-biliar dapat dimodifikasi berkali-kali selama berjam-jam: mulai sesi meja, pindah meja, tambah minuman, diskon dengan PIN manajer, hingga pelunasan split bill. Mengirim snapshot utuh rawan menimpa perubahan atau menyembunyikan urutan kejadian.

## Keputusan

Setiap aksi bisnis di kasir direkam sebagai perintah (`command`) tak-berubah di `outbox` dengan `mutationId` (UUID v4) dan nomor urut `seq` monotonik per perangkat, lalu dikirim berurutan ke server dan disimpan di tabel `sync_mutations`.

## Alternatif yang Ditolak

Sinkronisasi berbasis pengiriman snapshot pesanan utuh (*last-write-wins*) serta CRDT penuh di sisi klien.

## Konsekuensi

Urutan kejadian bisnis terjaga ketat, log sinkronisasi sekaligus berfungsi sebagai jejak audit forensik, dan kompleksitas tetap jauh lebih sederhana serta aman untuk transaksi keuangan dibanding CRDT.
