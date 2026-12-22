# ADR-15: Keranjang adalah Draf Lokal; Perintah Dibuat Saat Pesanan Disimpan, Dibayar, atau Meja Dimulai

- **Status:** Diterima
- **Tanggal:** 2026-11-28

## Konteks

Saat kasir menginput pesanan di depan pelanggan, perubahan jumlah item atau salah ketuk sebelum pesanan dikonfirmasi terjadi sangat sering. Merekam setiap ketukan keranjang sebagai mutasi server akan membanjiri log audit dengan pembatalan semu.

## Keputusan

Menjadikan keranjang di `K3` murni sebagai state draf lokal yang bebas dikoreksi tanpa alasan; perintah `order.create` / `order.add_items` baru ditulis ke `outbox` ketika pesanan disimpan terbuka, langsung dibayar, atau diikat ke sesi meja aktif. Pembatalan setelah tersimpan barulah wajib memakai `order.void_item` beralasan.

## Alternatif yang Ditolak

Mengirim mutasi sinkronisasi pada setiap penambahan/pengurangan item di keranjang draf.

## Konsekuensi

Interaksi keranjang terasa instan dan bersih, sementara log aktivitas `A11` hanya merekam pembatalan item/pesanan sungguhan yang bernilai audit.
