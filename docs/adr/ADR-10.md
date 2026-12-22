# ADR-10: Pembayaran Dicatat ke Shift Penerima; Tutup Shift Tidak Menunggu Pesanan Terbuka

- **Status:** Diterima (29 Nov 2026, PRD 1.2)
- **Tanggal:** 2026-11-29

## Konteks

Di arena biliar, tamu sering mulai bermain pukul 15:00 pada shift siang dan baru selesai bermain serta membayar pukul 18:30 pada shift malam. Melarang kasir siang menutup shift selama masih ada meja bermain akan menahan pergantian staf.

## Keputusan

Mengizinkan `shift.close` meskipun masih ada pesanan terbuka atau sesi meja berjalan; pesanan terbuka otomatis diteruskan (*carry-over*) ke shift berikutnya, dan setiap baris `payments` mencatat `shift_id` tempat uang benar-benar diterima.

## Alternatif yang Ditolak

Memblokir penutupan shift selama masih terdapat pesanan berstatus `open` (aturan lama PRD 1.1).

## Konsekuensi

Rekonsiliasi laci kas per shift selalu cocok dengan uang fisik yang diterima pada shift tersebut, sementara operasional meja biliar tidak terganggu saat pergantian shift.
