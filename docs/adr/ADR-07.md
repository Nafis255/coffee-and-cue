# ADR-07: Tarif Meja Biliar Dihitung per Menit pada Zona Waktu Lokal WITA

- **Status:** Diterima
- **Tanggal:** 2026-11-28

## Konteks

Arena biliar menerapkan tarif berbeda antara jam siang dan malam serta hari kerja dan akhir pekan/libur. Sesi bermain sering dimulai sore hari dan berakhir malam hari, bahkan melewati jam tutup operasional.

## Keputusan

Menghitung biaya sesi meja menit demi menit berdasarkan paket tarif aktif pada setiap menit WITA (`Asia/Makassar`), dengan durasi minimum 60 menit dan pembulatan ke atas per 15 menit memakai tarif menit terakhir sesi.

## Alternatif yang Ditolak

Mengenakan satu tarif tunggal berdasarkan jam mulai saja atau jam selesai saja.

## Konsekuensi

Tagihan sesi lintas batas tarif dihitung adil dan transparan, lengkap dengan `rateBreakdown` per paket tarif yang tercetak langsung di struk kasir dan struk digital QR.
