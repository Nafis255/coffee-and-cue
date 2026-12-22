# ADR-11: Pajak PBJT Multi-Kategori dengan Alokasi Diskon Proporsional

- **Status:** Diterima
- **Tanggal:** 2026-11-28

## Konteks

Satu tagihan gabungan di Coffee & Cue dapat memuat item F&B (PBJT Makanan/Minuman 10%), sewa meja biliar reguler (PBJT Hiburan 10%), dan ruang VIP/hiburan khusus (tarif pajak daerah berbeda hingga 40%).

## Keputusan

Setiap menu dan meja memiliki `tax_category` (`fnb`, `hiburan`, `hiburan_khusus`). Diskon pesanan dialokasikan secara proporsional terhadap subtotal masing-masing kategori menggunakan pembagian sisa terbesar (*largest remainder*), lalu service charge dan PBJT dihitung per kategori dan disimpan di `orders.tax_breakdown`.

## Alternatif yang Ditolak

Menerapkan satu tarif pajak rata untuk seluruh pesanan.

## Konsekuensi

Struk pelanggan menampilkan rincian PBJT per kategori secara transparan dan laporan `RPT-08` menghasilkan rekap pajak bulanan siap setor sesuai Perda.
