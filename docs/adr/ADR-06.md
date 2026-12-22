# ADR-06: Stok Bahan sebagai Buku Besar Pergerakan (Append-Only Stock Ledger)

- **Status:** Diterima
- **Tanggal:** 2026-11-28

## Konteks

Mengubah kolom saldo stok secara langsung (`UPDATE ingredients SET stock = stock - x`) sulit dilacak ketika terjadi selisih fisik dan rawan konflik ketika ratusan transaksi offline masuk bersamaan.

## Keputusan

Menyimpan seluruh perubahan stok sebagai baris baru di tabel `stock_movements` (`purchase`, `sale`, `waste`, `adjustment`, `void_reversal`). Saldo stok bahan setiap saat adalah `SUM(qty)` dari seluruh pergerakannya.

## Alternatif yang Ditolak

Menyimpan saldo stok sebagai satu kolom angka mutabel yang ditimpa langsung tanpa baris pergerakan.

## Konsekuensi

Setiap gram/ml/pcs bahan memiliki jejak asal-usul lengkap (termasuk tautan ke `order_id` atau petugas opname), stok negatif sementara saat offline diizinkan tanpa menolak pembayaran pelanggan, dan rekonsiliasi stok selalu dapat diaudit.
