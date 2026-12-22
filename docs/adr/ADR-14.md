# ADR-14: Perintah yang Ditolak Dikirim Ulang sebagai Perintah Baru dengan retryOf

- **Status:** Diterima
- **Tanggal:** 2026-11-28

## Konteks

Sebuah perintah offline dapat ditolak oleh server karena kondisi yang baru bisa diperbaiki kemudian oleh admin (misalnya paket tarif belum lengkap saat sesi diakhiri). Jika klien menimpa hasil `mutationId` lama, kontrak idempotensi menjadi ambigu.

## Keputusan

Hasil setiap `mutationId` bersifat permanen dan tak-berubah (`applied` atau `rejected`). Ketika kasir mengirim ulang perintah dari layar `K9` setelah masalah diperbaiki, klien membuat `mutationId` dan `seq` baru dengan atribut `retryOf` yang menunjuk ke `mutationId` asal.

## Alternatif yang Ditolak

Mengizinkan eksekusi ulang atas `mutationId` yang sama setelah berstatus `rejected`.

## Konsekuensi

Idempotensi protokol tetap mutlak (satu `mutationId` selalu menghasilkan tepat satu status sepanjang masa) sekaligus menjaga keterlacakan riwayat perbaikan di `sync_mutations`.
