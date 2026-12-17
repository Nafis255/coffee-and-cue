# PRD Coffee & Cue — Sistem Kafe, Resto & Hiburan

Nov 28, 2026 · @Cani

## 1. Ringkasan produk

Coffee & Cue adalah sistem kasir, stok & HPP, dan manajemen meja berbasis waktu untuk kafe, resto, dan tempat hiburan (biliar, karaoke, rental PS). Fokus MVP: kasir yang tetap jalan saat internet putus, HPP otomatis dari resep, dan tagihan meja biliar yang akurat dan tidak bisa dimanipulasi.

Produk ini dibangun sebagai **proyek unggulan portofolio** untuk menarik klien freelance. Ukuran keberhasilannya adalah kualitas yang bisa didemokan dan dipercaya, bukan jumlah fitur.

| Item | Keterangan |
| --- | --- |
| Nama kerja | Coffee & Cue |
| Outlet demo | Coffee & Cue Makassar (fiktif) |
| Jenis dokumen | Product Requirements Document (PRD) |
| Versi | 1.5 (diselaraskan dengan TDD v0.5) |
| Pemilik produk |  |
| Status | Draf untuk ditinjau |
| Fase | Perencanaan, sebelum pengembangan |

**Prinsip produk:**

1. Kasir tidak boleh berhenti karena internet.
2. Setiap rupiah dan setiap gram bisa dilacak asal-usulnya.
3. Server adalah sumber kebenaran akhir untuk uang, stok, dan waktu.
4. Satu alur yang sempurna lebih berharga daripada banyak modul setengah jadi.

## 2. Latar belakang dan masalah

Usaha kafe dan biliar skala kecil-menengah umumnya masih mencatat stok di buku atau spreadsheet, menghitung HPP secara manual, dan menagih meja dengan stopwatch. Akibatnya pemilik tidak tahu margin per menu, selisih stok tidak terlacak, dan pemakaian meja bisa tidak tercatat.

| Masalah | Dampak bagi pemilik | Jawaban Coffee & Cue |
| --- | --- | --- |
| Internet putus saat jam ramai | Transaksi berhenti atau dicatat di kertas | Kasir PWA offline-first, sinkron otomatis |
| HPP dihitung manual atau tidak sama sekali | Harga jual tidak berbasis biaya, margin tidak diketahui | Resep per menu, HPP otomatis dari harga beli rata-rata |
| Stok berkurang tanpa penjelasan | Kebocoran bahan tidak terdeteksi | Buku besar pergerakan stok, stok opname, catatan waste |
| Timer meja manual | Salah tagih, meja dipakai tanpa tercatat | Sesi dicatat server, tarif per menit, lampu meja via IoT |
| Tarif siang, malam, akhir pekan berbeda | Kasir salah hitung saat sesi melewati batas jam | Rincian tagihan otomatis per paket tarif |
| Pembatalan dan diskon tidak terkontrol | Celah kecurangan kasir | Log aktivitas dengan alasan wajib |
| Laporan dikompilasi manual | Keputusan terlambat | Dashboard pemilik dan laporan harian otomatis |

**Peluang:** sistem kasir umum di pasaran jarang menggabungkan kasir F&B, HPP berbasis resep, dan manajemen meja berbasis waktu dalam satu produk. Kombinasi ini, ditambah integrasi IoT lampu meja, menjadi pembeda portofolio.

**Bukti awal:** sudah ada satu proyek klien nyata, yaitu aplikasi stok dan HPP untuk usaha kafe-biliar, yang menjadi dasar kebutuhan dalam dokumen ini. Proyek itu hanya rujukan internal dan tidak ditampilkan di portofolio.

## 3. Tujuan dan metrik keberhasilan

MVP dianggap berhasil bila calon klien bisa mencoba alur lengkap tanpa pendampingan, dan kualitas teknisnya terbukti lewat tes dan demo offline/realtime.

**Tujuan portofolio**

| Tujuan | Metrik | Target MVP |
| --- | --- | --- |
| Demo bisa dicoba sendiri | Alur pesan hingga laporan selesai tanpa bantuan | 5 dari 5 penguji awam berhasil |
| Kesan pertama profesional | Skor Lighthouse halaman publik (performa, aksesibilitas) | ≥ 90 |
| Bukti kualitas engineering | Cakupan tes logika bisnis (`shared`) | ≥ 90% baris |
| Bukti alur kritis | Tes end-to-end Playwright untuk alur utama | 6 alur lolos di CI |
| Menghasilkan prospek | Calon klien yang menghubungi setelah melihat demo | Dicatat sejak peluncuran |

**Tujuan produk (dirasakan pengguna)**

| Tujuan | Metrik | Target |
| --- | --- | --- |
| Transaksi cepat | Waktu dari pilih menu hingga struk tercetak | ≤ 30 detik untuk 3 item |
| Tahan offline | Transaksi yang hilang setelah offline 8 jam lalu sinkron | 0 |
| Data tidak dobel | Pesanan ganda akibat kirim ulang sinkronisasi | 0 |
| Tagihan meja akurat | Selisih tagihan terhadap perhitungan manual yang benar | 0 rupiah |
| HPP terlihat | Menu dengan HPP dan margin di dashboard | 100% menu yang punya resep |
| Laporan siap pakai | Waktu memuat dashboard 90 hari data demo | ≤ 2 detik |

**Bukan tujuan MVP:** jumlah pengguna berbayar, langganan SaaS, atau dukungan banyak cabang.

## 4. Persona dan peran pengguna

Sistem melayani empat peran internal (pemilik, manajer, kasir, dapur), ditambah pelanggan dan tamu demo tanpa akun. Persona di bawah ini fiktif dan dipakai juga sebagai akun demo.

| Persona | Peran sistem | Perangkat | Kebutuhan utama | Kekhawatiran |
| --- | --- | --- | --- | --- |
| Andi, pemilik usaha | `owner` | HP, laptop | Omzet, margin, kebocoran stok, kinerja kasir | Kasir curang, tidak tahu usaha untung atau rugi |
| Rina, manajer outlet | `manager` | Laptop, tablet | Atur menu, resep, tarif, stok, laporan shift | Bahan habis saat ramai, selisih kas |
| Budi dan Sari, kasir | `cashier` | Tablet atau PC kasir | Input cepat, buka/tutup meja, bayar, cetak struk | Antrean panjang, salah hitung tarif, internet mati |
| Tim dapur dan bar | `kitchen` | Tablet di dapur (tahap 3) | Antrean pesanan yang jelas | Pesanan terlewat |
| Pelanggan | publik, tanpa akun | HP sendiri | Lihat menu, pesan dari meja, reservasi (tahap 2) | Ribet, harus antre ke kasir |
| Calon klien (evaluator demo) | tamu demo | Laptop atau HP | Mencoba sistem dan menilai kualitasnya | Demo rumit atau datanya terlihat palsu |

**Skenario pengguna utama:**

1. Malam Sabtu ramai, WiFi mati 40 menit. Sari tetap menerima pesanan dan menutup sesi meja. Saat koneksi kembali, semua transaksi masuk ke server tanpa dobel.
2. Pelanggan main biliar pukul 16.10 sampai 18.25. Tagihan otomatis memecah biaya tarif siang dan malam, lengkap dengan rinciannya di struk.
3. Andi membuka HP pukul 23.00 dan melihat omzet hari ini, menu dengan margin terendah, dan dua pembatalan item beserta alasannya.
4. Rina melakukan stok opname. Sistem menunjukkan selisih biji kopi 150 gram dan mencatatnya sebagai koreksi dengan nama petugas.

## 5. Ruang lingkup

MVP mencakup enam modul A–F: kasir, stok & HPP, meja biliar, dashboard dasar, hak akses, dan log aktivitas. Semua yang lain ditunda dan tidak boleh menghambat rilis MVP.

| Modul | MVP | Tahap 2 | Tahap 3 | Tahap 4 |
| --- | --- | --- | --- | --- |
| A. Kasir (POS) offline | ✓ | Add-on/modifier |  |  |
| B. Stok & HPP | ✓ | Supplier, purchase order | Prediksi kebutuhan bahan |  |
| C. Meja/room berbasis waktu | ✓ (biliar) | Karaoke, rental PS | Lampu meja via IoT |  |
| D. Dashboard & laporan | ✓ dasar | Laporan harian ke WhatsApp | Prediksi penjualan (Python) | Laporan gabungan cabang |
| E. Pengguna & hak akses | ✓ |  |  |  |
| F. Log aktivitas | ✓ |  |  |  |
| G. Reservasi + DP online |  | ✓ |  |  |
| H. QR order dari meja |  | ✓ |  |  |
| I. Kitchen Display System |  |  | ✓ |  |
| J. Member & loyalty |  |  | ✓ |  |
| K. Multi-cabang |  |  |  | ✓ |

**Di luar lingkup (tidak akan dibuat):**

- Akuntansi penuh (jurnal, neraca, pajak penghasilan). Sistem hanya menyediakan laporan penjualan dan laba kotor.
- Penggajian dan absensi karyawan.
- Aplikasi native iOS/Android. Semua aplikasi berbasis web/PWA.
- Integrasi marketplace pesan-antar (GoFood, GrabFood, ShopeeFood).
- Model SaaS berlangganan untuk banyak klien. Rancangan per instance per klien.

**Asumsi MVP:** satu outlet, satu atau dua perangkat kasir, mata uang Rupiah, zona waktu WITA (UTC+8), bahasa antarmuka Indonesia.

## 6. Alur pengguna utama

Enam alur ini menjadi tulang punggung MVP dan sekaligus skenario tes end-to-end.

**Alur 1 — Buka shift hingga tutup shift (kasir)**

1. Kasir login dengan PIN 4–6 digit di perangkat kasir.
2. Kasir memasukkan kas awal. Shift terbuka dan tercatat atas nama kasir dan ID perangkat.
3. Kasir melayani transaksi sepanjang shift (alur 2 dan 3).
4. Saat tutup, kasir menghitung uang fisik dan memasukkan kas akhir.
5. Sistem menampilkan kas seharusnya, kas aktual, dan selisihnya. Selisih lebih dari Rp10.000 wajib diberi catatan.
6. Shift ditutup. Pesanan terbuka dan sesi meja yang masih berjalan tetap terbuka dan dilanjutkan shift berikutnya; pembayarannya dicatat ke shift saat uang diterima.

**Alur 2 — Pesanan dine-in atau takeaway**

1. Kasir memilih jenis pesanan dan (untuk dine-in) nomor meja makan.
2. Kasir menambah item dari grid menu, dengan pencarian dan filter kategori.
3. Sebelum pesanan disimpan, kasir bebas mengubah qty dan menghapus item; setelah disimpan, mengurangi item berarti membatalkannya dengan alasan. Kasir juga dapat memberi diskon sesuai hak akses.
4. Sistem menampilkan subtotal, diskon, service charge, PBJT, dan total secara langsung.
5. Kasir memilih metode bayar (tunai, QRIS, transfer, debit, atau campuran). Untuk tunai, sistem menghitung kembalian.
6. Struk dicetak. Pesanan tersimpan lokal dan masuk antrean sinkronisasi.

**Alur 3 — Sesi meja biliar**

1. Kasir membuka denah meja dan memilih meja yang kosong (hijau).
2. Kasir menekan **Mulai**. Sistem membuat pesanan terbuka dan sesi meja dengan waktu mulai. (Tahap 3: lampu meja menyala.)
3. Selama bermain, kasir dapat menambah pesanan makanan/minuman ke tagihan meja itu.
4. Kasir dapat memindahkan pelanggan ke meja lain. Sesi lama ditutup, sesi baru dibuka di pesanan yang sama.
5. Kasir menekan **Selesai**. Sistem menghitung durasi dan biaya per paket tarif, lalu menampilkan rinciannya.
6. Pembayaran seperti alur 2. Meja kembali kosong. (Tahap 3: lampu meja padam.)

**Alur 4 — Sinkronisasi offline**

1. Setiap transaksi disimpan dulu di perangkat (IndexedDB) dengan UUID buatan perangkat.
2. Bila online, antrean dikirim ke server secara berurutan. Bila offline, indikator “menunggu sinkronisasi (n)” tampil.
3. Server menerima, memvalidasi, dan menyimpan. Kiriman ulang dengan ID yang sama dikenali dan tidak dibuat dobel.
4. Server mengisi HPP item, mencatat pergerakan stok, dan menghitung ulang biaya sesi meja.
5. Server mengirim balik konfirmasi. Perangkat menandai transaksi sebagai tersinkron.
6. Perangkat mengunduh perubahan data master (menu, harga, tarif) sejak sinkronisasi terakhir.

**Alur 5 — Kelola stok dan HPP (manajer)**

1. Manajer menambah bahan dengan satuan dasar (gram, ml, pcs) dan stok minimum.
2. Manajer menyusun resep per menu dari daftar bahan. HPP per porsi dan margin langsung terlihat.
3. Manajer mencatat pembelian: bahan, jumlah, satuan beli (mis. kg), dan harga total. Sistem mengonversi ke satuan dasar dan memperbarui HPP rata-rata.
4. Manajer mencatat bahan terbuang dan melakukan stok opname. Selisih otomatis menjadi koreksi.
5. Bahan di bawah stok minimum muncul di daftar peringatan dan dashboard.

**Alur 6 — Pemilik meninjau usaha**

1. Pemilik login ke admin web dari HP atau laptop.
2. Dashboard menampilkan omzet hari operasional berjalan, pendapatan meja vs F&B, dan pembanding minggu lalu.
3. Pemilik membuka menu dengan margin terendah dan bahan yang stoknya menipis.
4. Pemilik menyaring log aktivitas untuk pembatalan dan diskon hari ini, lengkap dengan siapa, kapan, dan alasannya.
5. Pemilik membuka laporan shift dan memeriksa selisih kas beserta catatannya.

## 7. Kebutuhan fungsional

Setiap kebutuhan punya ID agar bisa dirujuk di tiket, tes, dan commit. Prioritas memakai MoSCoW: **W** = wajib (Must), **P** = penting (Should), **B** = bila sempat (Could). Semua kebutuhan di bagian ini termasuk MVP.

### A. Kasir (POS)

| ID | User story | Kriteria penerimaan | Prio |
| --- | --- | --- | --- |
| POS-01 | Sebagai kasir, saya login dengan PIN agar cepat berganti operator | PIN 4–6 digit; 5 kali salah → kunci 5 menit; bisa login offline dengan verifier PIN yang tersimpan di perangkat (TDD 6.2) | W |
| POS-02 | Sebagai kasir, saya membuka dan menutup shift dengan kas awal/akhir | Sesuai alur 1; tidak bisa bertransaksi tanpa shift terbuka | W |
| POS-03 | Sebagai kasir, saya membuat pesanan dine-in, takeaway, atau main meja | Jenis pesanan wajib dipilih; dine-in dapat diberi nomor meja makan | W |
| POS-04 | Sebagai kasir, saya mencari dan menambah menu dengan cepat | Grid per kategori + pencarian; menu nonaktif tidak tampil; 1 ketukan = +1 qty | W |
| POS-05 | Sebagai kasir, saya membatalkan item dengan alasan | Pilihan alasan + teks bebas; item batal tetap terlihat dicoret; tercatat di log | W |
| POS-06 | Sebagai kasir atau manajer, saya memberi diskon nominal atau persen | Kasir sampai 10%, di atasnya perlu PIN manajer (bagian 10); diskon ≤ subtotal; alasan wajib; tercatat di log | W |
| POS-07 | Sebagai kasir, saya melihat total yang selalu benar | Rumus bagian 8.2; tampilan diperbarui langsung saat item berubah | W |
| POS-08 | Sebagai kasir, saya menerima pembayaran tunai, QRIS, transfer, debit, atau campuran | Nominal pembayaran yang dicatat = total; untuk tunai, uang yang diterima boleh lebih dan kembaliannya dihitung; nomor referensi opsional untuk non-tunai | W |
| POS-09 | Sebagai kasir, saya mencetak struk | Printer thermal 58/80 mm; isi struk sesuai bagian 14; cetak ulang tersedia dan tercatat | W |
| POS-10 | Sebagai kasir, saya menyimpan pesanan terbuka dan melanjutkannya | Daftar semua pesanan terbuka, termasuk yang dilanjutkan dari shift sebelumnya; bisa ditambah item sebelum dibayar | W |
| POS-11 | Sebagai kasir, saya tetap bisa bekerja saat offline | Semua fitur POS-02 s.d. POS-10 berjalan offline; indikator status koneksi dan jumlah antrean | W |
| POS-12 | Sebagai pemilik, saya ingin pembatalan pesanan setelah dibayar dibatasi | Void pesanan lunas hanya oleh manajer/pemilik, wajib alasan; stok dikembalikan | P |
| POS-13 | Sebagai kasir, saya mengirim struk digital | MVP: QR di layar dan di struk membuka struk digital (halaman P2) tanpa login; pengiriman via WhatsApp di tahap 2 | B |

### B. Stok & HPP

| ID | User story | Kriteria penerimaan | Prio |
| --- | --- | --- | --- |
| STK-01 | Sebagai manajer, saya mengelola data bahan | Nama unik, satuan dasar (g, ml, pcs), stok minimum; soft delete | W |
| STK-02 | Sebagai manajer, saya menyusun resep per menu | Daftar bahan + qty dalam satuan dasar; satu bahan sekali per resep; HPP porsi dan margin tampil langsung | W |
| STK-03 | Sebagai manajer, saya mencatat pembelian bahan | Input satuan beli + faktor konversi (1 kg = 1.000 g) + harga total; HPP rata-rata tertimbang diperbarui | W |
| STK-04 | Sebagai sistem, stok berkurang otomatis saat penjualan | Saat pesanan tersinkron, server mencatat pemakaian = resep × qty per bahan | W |
| STK-05 | Sebagai sistem, stok kembali saat item dibatalkan | Item batal setelah tercatat → pergerakan `void_return` | W |
| STK-06 | Sebagai manajer, saya mencatat bahan terbuang | Jumlah + alasan; tercatat sebagai `waste` | W |
| STK-07 | Sebagai manajer, saya melakukan stok opname | Input stok fisik per bahan; sistem menghitung selisih dan mencatat `adjustment`; tercatat di log | W |
| STK-08 | Sebagai manajer, saya melihat kartu stok per bahan | Riwayat pergerakan: tanggal, jenis, qty, saldo berjalan, referensi pesanan, petugas | W |
| STK-09 | Sebagai manajer, saya mendapat peringatan stok menipis | Daftar bahan di bawah minimum di dashboard dan halaman stok | P |
| STK-10 | Sebagai pemilik, saya melihat menu dengan margin rendah | Daftar menu diurutkan dari margin terendah, dengan HPP terkini | P |

### C. Meja berbasis waktu

| ID | User story | Kriteria penerimaan | Prio |
| --- | --- | --- | --- |
| TBL-01 | Sebagai manajer, saya mengelola meja | Kode unik (B1, VIP1), tipe (regular, vip), status aktif, ID relay opsional | W |
| TBL-02 | Sebagai manajer, saya mengatur paket tarif | Tipe meja, jenis hari (hari kerja, akhir pekan, semua), jam mulai–selesai, harga per jam; sistem menolak tarif yang tumpang tindih atau menyisakan jam buka tanpa tarif | W |
| TBL-03 | Sebagai kasir, saya melihat denah dan status semua meja | Status: kosong, berjalan (durasi + perkiraan biaya), hampir habis untuk paket; diperbarui realtime | W |
| TBL-04 | Sebagai kasir, saya memulai sesi meja | Satu sesi berjalan per meja (dijaga database); membuat pesanan terbuka | W |
| TBL-05 | Sebagai kasir, saya menambah pesanan F&B ke tagihan meja | Item masuk ke pesanan yang sama | W |
| TBL-06 | Sebagai kasir, saya memindahkan pelanggan ke meja lain | Sesi lama ditutup, sesi baru dibuka, pesanan tetap sama | P |
| TBL-07 | Sebagai kasir, saya menyelesaikan sesi dan melihat rincian biaya | Dihitung sesuai bagian 8.1; rincian per paket tampil di layar dan struk | W |
| TBL-08 | Sebagai sistem, biaya sesi dihitung ulang di server | Biaya dari kasir dianggap pratinjau; server menyimpan hasil hitungnya sendiri | W |
| TBL-09 | Sebagai kasir, saya menjual paket durasi (mis. 3 jam) | Harga paket tetap; peringatan 10 menit sebelum habis | B |

### D. Dashboard dan laporan

| ID | User story | Kriteria penerimaan | Prio |
| --- | --- | --- | --- |
| RPT-01 | Sebagai pemilik, saya melihat ringkasan hari ini | Omzet, jumlah pesanan, rata-rata per pesanan, pendapatan meja vs F&B, perbandingan dengan hari yang sama minggu lalu | W |
| RPT-02 | Sebagai pemilik, saya melihat tren omzet | Rentang tanggal bebas; harian/mingguan/bulanan | W |
| RPT-03 | Sebagai pemilik, saya melihat menu terlaris dan margin | Qty, penjualan, HPP, margin % per menu | W |
| RPT-04 | Sebagai pemilik, saya melihat okupansi meja | % waktu terpakai per meja; heatmap jam × hari | P |
| RPT-05 | Sebagai manajer, saya melihat laporan shift | Penjualan per metode bayar, kas seharusnya vs aktual, selisih | W |
| RPT-06 | Sebagai pemilik, saya melihat jam ramai | Heatmap pesanan per jam × hari | P |
| RPT-07 | Sebagai pemilik, saya mengekspor laporan | Ekspor CSV dan PDF untuk RPT-01 s.d. RPT-06 | P |
| RPT-08 | Sebagai pemilik, saya mendapat rekap omzet bulanan untuk keperluan pajak | Per bulan: omzet bruto, PBJT dipungut per kategori, service charge; ekspor CSV. Bahan bagi pemilik menghitung PPh Final, bukan perhitungan pajak oleh sistem | P |

### E. Pengguna dan hak akses

| ID | User story | Kriteria penerimaan | Prio |
| --- | --- | --- | --- |
| USR-01 | Sebagai pemilik, saya mengelola pengguna | Nama, peran, PIN, dan email untuk pemilik/manajer; nonaktifkan (tidak dihapus) | W |
| USR-02 | Sebagai pemilik/manajer, saya login ke admin web dengan email + kata sandi | Sesi aman, keluar otomatis setelah 12 jam tidak aktif | W |
| USR-03 | Sebagai sistem, setiap aksi dicek hak aksesnya di server | Matriks bagian 10; penolakan mengembalikan 403 dan tercatat | W |

### F. Log aktivitas

| ID | User story | Kriteria penerimaan | Prio |
| --- | --- | --- | --- |
| LOG-01 | Sebagai pemilik, saya melihat semua aksi sensitif | Batal item, void pesanan, diskon, koreksi stok, ubah harga, ubah tarif, cetak ulang struk, selisih kas, pindah meja, sesi melewati jam tutup, daftar/cabut/paksa keluar perangkat | W |
| LOG-02 | Sebagai pemilik, saya menyaring log | Filter per pengguna, jenis aksi, tanggal | W |
| LOG-03 | Sebagai sistem, log tidak bisa diubah atau dihapus | Hanya tambah; tidak ada endpoint ubah/hapus | W |

### G. Sinkronisasi (lintas modul)

| ID | User story | Kriteria penerimaan | Prio |
| --- | --- | --- | --- |
| SYN-01 | Sebagai sistem, transaksi dari kasir diterima secara idempoten | Kiriman dengan ID yang sama → respons sama, tanpa data baru | W |
| SYN-02 | Sebagai sistem, data master diunduh bertahap | Endpoint perubahan sejak nomor versi terakhir yang diterima, termasuk data yang dihapus (TDD 2.4) | W |
| SYN-03 | Sebagai kasir, saya tahu status sinkronisasi | Indikator: tersinkron, menunggu (n), gagal (dengan alasan + tombol ulang) | W |
| SYN-04 | Sebagai sistem, konflik harga diselesaikan dengan aturan jelas | Harga yang dipakai = harga di perangkat saat transaksi (tersimpan di item); server mencatat bila berbeda dari harga master | W |

## 8. Aturan bisnis dan perhitungan

Semua perhitungan uang ditulis sekali di paket `shared` dan dipakai bersama oleh kasir dan server, sehingga hasilnya selalu sama. Uang disimpan sebagai bilangan bulat Rupiah, persentase sebagai basis poin (1.000 bps = 10%).

### 8.1 Tarif meja

1. Durasi aktual = selisih waktu selesai dan mulai, dibulatkan ke atas ke menit penuh.
2. Durasi tagih = durasi aktual dibulatkan ke atas ke kelipatan pembulatan (default 15 menit), lalu minimal sebesar durasi minimum (default 60 menit).
3. Setiap menit yang dimainkan diberi tarif menurut jam lokal menit itu. Sesi yang melewati batas tarif (16.10–18.25) dipecah menjadi beberapa baris rincian.
4. **Hari operasional** dimulai pukul 06.00. Menit sebelum 06.00 dihitung sebagai hari sebelumnya, jadi main Jumat 23.00 sampai Sabtu 01.00 tetap tarif Jumat.
5. Akhir pekan = Sabtu dan Minggu. Tanggal libur nasional (daftar diatur pemilik di pengaturan) diperlakukan sebagai akhir pekan.
6. Paket khusus (hari kerja atau akhir pekan) diutamakan di atas paket “semua hari”.
7. Menit tambahan dari pembulatan atau durasi minimum ditagih dengan tarif menit terakhir yang dimainkan.
8. Sesi hanya bisa dimulai pada jam buka. Menit yang berlanjut melewati jam tutup ditagih dengan tarif menit terakhir yang berlaku dan dicatat di log. Tarif yang tumpang tindih atau menyisakan jam buka tanpa tarif ditolak saat disimpan.
9. Biaya per baris rincian dibulatkan ke Rupiah terdekat. Total sesi = jumlah semua baris.

```latex
\text{biaya baris} = \operatorname{round}\left(\frac{\text{menit} \times \text{harga per jam}}{60}\right)
```

Contoh (hari kerja, tarif siang Rp30.000/jam sampai 17.00, malam Rp40.000/jam): main 16.00–18.00 = 60 menit × Rp30.000 + 60 menit × Rp40.000 = Rp70.000.

### 8.2 Total pesanan

Pajak daerah (PBJT) dihitung dari dasar yang sudah termasuk service charge. Item yang dibatalkan tidak dihitung. Rumus di bawah berlaku untuk satu kategori pajak; pesanan dengan beberapa kategori dihitung per kategori lalu dijumlahkan (8.6).

```latex
\begin{aligned}
\text{subtotal} &= \sum \text{qty} \times \text{harga item aktif} + \sum \text{biaya sesi meja} \\
\text{dasar} &= \text{subtotal} - \text{diskon} \\
\text{service} &= \operatorname{round}(\text{dasar} \times \text{service\%}) \\
\text{pajak} &= \operatorname{round}((\text{dasar} + \text{service}) \times \text{pajak\%}) \\
\text{total} &= \text{dasar} + \text{service} + \text{pajak}
\end{aligned}
```

- Diskon tidak boleh negatif dan tidak boleh melebihi subtotal.
- Nilai default: service 5%, PBJT 10%. Harga menu dan tarif meja ditampilkan belum termasuk pajak; rincian per kategori pajak ada di 8.6. Keduanya diatur di pengaturan, dan bisa 0%.
- Database menolak pesanan yang totalnya tidak sama dengan subtotal − diskon + service + pajak.

### 8.3 HPP dan stok

- Setiap bahan disimpan dalam **satuan dasar** (g, ml, pcs). Pembelian per kg, liter, atau karton dikonversi saat dicatat.
- Harga bahan disimpan per 1.000 satuan dasar agar tetap bilangan bulat (susu Rp18/ml disimpan sebagai Rp18.000 per 1.000 ml).
- HPP rata-rata tertimbang diperbarui setiap pembelian (stok lama yang negatif dihitung sebagai 0 dalam rumus ini):

```latex
\text{HPP baru} = \frac{\text{stok lama} \times \text{HPP lama} + \text{qty beli} \times \text{harga beli}}{\text{stok lama} + \text{qty beli}}
```

- HPP porsi = jumlah (qty resep × HPP bahan) untuk semua bahan dalam resep, dibulatkan ke Rupiah.
- HPP porsi **disalin** ke item pesanan oleh server saat sinkronisasi. Laporan masa lalu tidak berubah walau harga bahan naik.
- Stok saat ini = jumlah semua pergerakan stok. Tidak ada kolom “stok” yang diubah langsung.
- Tanda pergerakan dijaga database: pembelian dan pengembalian positif, penjualan dan waste negatif, koreksi bisa keduanya.
- Stok boleh negatif sementara akibat penjualan offline. Ini ditampilkan sebagai peringatan, bukan penolakan transaksi.

### 8.4 Kas dan shift

- Kas seharusnya = kas awal + pembayaran tunai yang diterapkan ke tagihan selama shift (tanpa uang kembalian) − uang tunai yang dikembalikan karena void pesanan lunas selama shift.
- Selisih kas = kas aktual − kas seharusnya; selisih ≠ 0 tercatat di log, selisih lebih dari Rp10.000 wajib diberi catatan.
- Pesanan terikat pada shift saat pesanan dibuat (untuk laporan penjualan); pembayaran terikat pada shift saat uang diterima (untuk rekonsiliasi kas).

### 8.5 Sinkronisasi

- ID transaksi (pesanan, item, pembayaran, sesi, shift) dibuat perangkat dengan UUID v4.
- Setiap perintah dari kasir disimpan dalam satu transaksi database: semua efeknya masuk atau tidak sama sekali.
- Waktu `created_at` berasal dari perangkat dan dikoreksi selisih jamnya oleh server; `synced_at` dari server. Selisih jam perangkat lebih dari 5 menit memunculkan peringatan.
- Harga item yang berlaku adalah harga yang tersimpan di item saat transaksi, bukan harga master terbaru.

### 8.6 Pajak

Pelanggan hanya membayar pajak daerah (PBJT) dan service charge. PPh tidak ditagihkan ke pelanggan: PPh adalah pajak atas penghasilan usaha yang dibayar pemilik sendiri ke negara.

| Jenis pajak | Berlaku untuk | Tarif menurut aturan | Perlakuan di sistem |
| --- | --- | --- | --- |
| PBJT makanan dan/atau minuman (dulu PB1/pajak restoran) | Menu F&B | Paling tinggi 10%, ditetapkan Perda kabupaten/kota | Kategori `fnb`, default 10%, dirinci di struk |
| PBJT jasa kesenian dan hiburan | Sewa meja biliar | Paling tinggi 10% | Kategori `hiburan`, default 10%, dirinci di struk |
| PBJT hiburan tarif khusus | Karaoke (tahap 2) | Paling rendah 40%, paling tinggi 75% | Kategori `hiburan_khusus`, diatur saat tahap 2 |
| PPh Final UMKM | Omzet usaha, dibayar pemilik | 0,5% dari omzet bruto bagi orang pribadi, PT perorangan, dan koperasi dengan omzet sampai Rp4,8 miliar setahun | Tidak masuk struk; RPT-08 menyediakan rekap omzet sebagai bahan perhitungan pemilik |

**Aturan:**

- Setiap menu dan tipe meja punya kategori pajak. Tarif per kategori diatur di pengaturan, karena tarif pastinya ditetapkan Perda masing-masing daerah (Kota Makassar: Perda 1/2024).
- Tarif boleh 0%, untuk usaha yang omzetnya di bawah batas pengenaan PBJT dalam Perda setempat.
- Diskon dialokasikan proporsional ke tiap kategori; service dan PBJT lalu dihitung per kategori dan dijumlahkan.
- Struk merinci PBJT per kategori bila tarifnya berbeda, dan satu baris PBJT bila sama.
- Kebutuhan teknis: kolom `tax_category` di `menu_items` dan `play_tables`, kolom `tax_breakdown` (jsonb) di `orders`, dan fungsi `calculateOrderTotals` di paket `shared` yang menghitung banyak kategori (TDD 7.4).
- Sistem tidak menghitung atau menyetor PPh. Ini bukan nasihat pajak; tarif dan kewajiban usaha perlu dicek ke Bapenda dan kantor pajak setempat.

Sumber: [PBJT makanan/minuman paling tinggi 10% (DDTCNews)](https://news.ddtc.co.id/berita/nasional/43965/djp-jelaskan-lagi-aturan-pajak-makanan-dan-minuman-di-uu-hkpd) · [Biliar maksimal 10%, karaoke 40–75% (Kompas TV)](https://www.kompas.tv/nasional/478687/simak-berikut-daftar-layanan-hiburan-yang-pajaknya-naik-dan-turun) · [PP 20/2026 tentang PPh Final UMKM (DJP)](https://www.pajak.go.id/en/node/119950) · [Perda Kota Makassar 1/2024 (DDTCNews)](https://news.ddtc.co.id/berita/daerah/1800544/berlaku-mulai-2024-pemkot-makassar-perbarui-ketentuan-pajak-daerah)

## 9. Kebutuhan non-fungsional

Ketahanan offline dan integritas data adalah kebutuhan non-fungsional terpenting. Semua target di bawah diukur pada data demo 90 hari.

| ID | Kategori | Kebutuhan | Target / cara ukur |
| --- | --- | --- | --- |
| NFR-01 | Ketersediaan offline | Kasir berfungsi penuh tanpa internet | Offline ≥ 8 jam dengan ≥ 500 transaksi tersimpan lokal; tes Playwright mode offline |
| NFR-02 | Integritas | Tidak ada transaksi hilang atau dobel | Tes kirim ulang dan putus koneksi di tengah sinkronisasi: 0 hilang, 0 dobel |
| NFR-03 | Kinerja kasir | Respons ketukan di layar kasir | ≤ 100 ms di tablet Android kelas menengah |
| NFR-04 | Kinerja API | Waktu respons endpoint transaksi | p95 ≤ 300 ms untuk sinkronisasi 1 pesanan |
| NFR-05 | Kinerja laporan | Dashboard 90 hari | ≤ 2 detik; kueri laporan memakai indeks waktu |
| NFR-06 | Realtime | Status meja di semua layar | Perubahan tampil ≤ 2 detik |
| NFR-07 | Keamanan | Autentikasi dan otorisasi | PIN dan kata sandi di-hash (argon2/scrypt); semua otorisasi di server; HTTPS saja |
| NFR-08 | Keamanan | Perlindungan API | Rate limit login; validasi skema (Zod) di setiap endpoint; tanpa SQL mentah dari input |
| NFR-09 | Audit | Jejak aksi sensitif | 100% aksi di LOG-01 tercatat; log tidak bisa diubah |
| NFR-10 | Data | Backup | Backup database harian otomatis, simpan 14 hari; uji restore sebelum rilis |
| NFR-11 | Kompatibilitas | Perangkat | Chrome/Edge terbaru di Windows dan Android; Safari iOS untuk halaman publik |
| NFR-12 | Responsif | Tata letak | Kasir: tablet 10" lanskap dan PC; admin: desktop dan HP; halaman publik: HP dulu |
| NFR-13 | Aksesibilitas | Standar | WCAG 2.1 AA untuk kontras dan navigasi keyboard di admin; target sentuh ≥ 44 px di kasir |
| NFR-14 | Kualitas kode | Tes dan CI | Unit, integrasi, dan E2E jalan di setiap pull request; build gagal bila tes gagal |
| NFR-15 | Observabilitas | Pemantauan error | Error frontend dan backend terkirim ke Sentry dengan ID perangkat dan versi |
| NFR-16 | Lokalisasi | Bahasa dan format | Antarmuka Bahasa Indonesia; format Rp1.234.567; tanggal 28 Nov 2026; WITA |
| NFR-17 | Pemeliharaan | Dokumentasi | README, diagram arsitektur, dokumentasi API OpenAPI, catatan keputusan arsitektur (ADR) |
| NFR-18 | Portabilitas | Deploy | Seluruh sistem jalan dengan satu perintah Docker Compose |

## 10. Hak akses per peran

MVP memakai empat peran tetap tanpa tabel izin terpisah. Setiap aksi dicek di server; tampilan hanya menyembunyikan tombol yang tidak berhak.

| Aksi | Pemilik | Manajer | Kasir | Dapur |
| --- | --- | --- | --- | --- |
| Buka/tutup shift, buat pesanan, terima pembayaran | ✓ | ✓ | ✓ | ✗ |
| Mulai/selesai/pindah sesi meja | ✓ | ✓ | ✓ | ✗ |
| Batalkan item sebelum dibayar | ✓ | ✓ | ✓ (wajib alasan) | ✗ |
| Batalkan pesanan yang belum dibayar | ✓ | ✓ | ✓ bila semua item sudah dibatalkan | ✗ |
| Void pesanan yang sudah dibayar | ✓ | ✓ | ✗ | ✗ |
| Beri diskon ≤ 10% | ✓ | ✓ | ✓ | ✗ |
| Beri diskon > 10% | ✓ | ✓ | ✗ (minta PIN manajer) | ✗ |
| Cetak ulang struk | ✓ | ✓ | ✓ (tercatat) | ✗ |
| Kelola menu, harga, resep | ✓ | ✓ | ✗ | ✗ |
| Catat pembelian, waste, stok opname | ✓ | ✓ | ✗ | ✗ |
| Kelola meja dan tarif | ✓ | ✓ | ✗ | ✗ |
| Daftarkan atau cabut perangkat kasir; paksa keluar perangkat | ✓ | ✓ | ✗ | ✗ |
| Lihat dashboard dan laporan | ✓ | ✓ | Laporan shift sendiri | ✗ |
| Lihat log aktivitas | ✓ | ✓ | ✗ | ✗ |
| Kelola pengguna dan pengaturan (pajak, service, jam buka, hari libur) | ✓ | ✗ | ✗ | ✗ |
| Lihat antrean dapur (tahap 3) | ✓ | ✓ | ✓ | ✓ |

**Otorisasi sementara:** bila kasir butuh aksi di atas haknya (diskon > 10%, void pesanan lunas), manajer atau pemilik memasukkan PIN di perangkat yang sama. Log mencatat kasir dan penyetujunya. Di antarmuka, langkah ini disebut “PIN manajer”.

## 11. Model data

MVP memakai 16 tabel PostgreSQL (14 tabel awal ditambah `devices` dan `sync_mutations` dari TDD). Belum ada kode; tabel ini ringkasan, sedangkan spesifikasi kolom, batasan, dan indeks yang lengkap ada di TDD bagian 7.

| Tabel | Fungsi | Kolom penting | Aturan yang dijaga database |
| --- | --- | --- | --- |
| `settings` | Pengaturan outlet | key, value: nama dan alamat outlet, service, PBJT per kategori, jam buka dan tutup, awal hari operasional, pembulatan dan minimum sesi, ambang selisih kas, batas diskon kasir, hari libur, lebar struk; version | — |
| `users` | Pengguna dan peran | name, role, email, pin\_verifier, pin\_proof\_salt, pin\_proof\_key, active, deactivated\_at, version | Nama unik; email wajib untuk pemilik/manajer |
| `devices` | Perangkat kasir terdaftar | name, token\_hash, last\_seq, last\_seen\_at, pending\_count, revoked\_at | Token disimpan sebagai hash |
| `menu_items` | Menu | category, name, price, tax\_category, active, version, deleted\_at | Harga ≥ 0 |
| `ingredients` | Bahan baku | name, base\_unit, avg\_cost\_per\_1000, min\_stock, deleted\_at | Nama unik |
| `recipe_lines` | Resep per menu | menu\_item\_id, ingredient\_id, qty | Satu bahan sekali per menu; qty > 0 |
| `play_tables` | Meja/room | code, type, tax\_category, relay\_id, active, version, deleted\_at | Kode unik |
| `rate_plans` | Paket tarif | table\_type, day\_type, start\_time, end\_time, price\_per\_hour, version, deleted\_at | Harga ≥ 0; celah dan tumpang tindih dicek aplikasi |
| `shifts` | Shift kasir | user\_id, device\_id, opened\_at, closed\_at, opening\_cash, closing\_cash, close\_note | Tutup ≥ buka; satu shift terbuka per perangkat |
| `orders` | Pesanan | shift\_id, device\_id, type, dine\_in\_table, status, subtotal, discount, discount\_reason, service, tax, total, tax\_breakdown, void\_reason, receipt\_token, created\_at, paid\_at, synced\_at, version | Diskon ≤ subtotal; total = subtotal − diskon + service + pajak; alasan wajib untuk diskon dan void |
| `order_items` | Item pesanan | menu\_item\_id, name\_snapshot, tax\_category, qty, unit\_price, unit\_cost, status, void\_reason | qty > 0; item batal wajib alasan |
| `payments` | Pembayaran | order\_id, shift\_id, method, amount, tendered, reference | Nominal > 0; uang diterima ≥ nominal |
| `table_sessions` | Sesi meja | table\_id, order\_id, tax\_category, started\_at, ended\_at, amount, rate\_breakdown | Satu sesi berjalan per meja; selesai ≥ mulai |
| `stock_movements` | Buku besar stok | ingredient\_id, order\_id, user\_id, type, qty, unit\_cost\_per\_1000, note | Tanda qty sesuai jenis; pembelian wajib harga; penjualan wajib order\_id |
| `activity_logs` | Jejak audit | user\_id, approver\_user\_id, action, entity, entity\_id, payload | Hanya tambah |
| `sync_mutations` | Log perintah sinkronisasi | mutation\_id, device\_id, seq, type, actor\_user\_id, approver\_user\_id, occurred\_at, skew\_at\_creation\_ms, payload, status, result, retry\_of | mutation\_id unik; seq unik per perangkat; hanya tambah |

**Kolom pajak (8.6):** `menu_items.tax_category`, `play_tables.tax_category`, dan `orders.tax_breakdown` (jsonb) berisi dasar, service, dan PBJT per kategori.

**Konvensi:**

- Uang: `bigint` Rupiah. Kuantitas bahan: `numeric(14,3)` dalam satuan dasar.
- ID transaksi dibuat perangkat; ID data master dibuat server.
- Data master yang diunduh kasir punya kolom `version` dan soft delete untuk sinkronisasi bertahap.
- Nama dan harga menu disalin ke `order_items` agar riwayat tidak berubah.

**Ditambahkan di tahap berikutnya:** `modifiers` dan `order_item_modifiers` (add-on), `suppliers` dan `purchase_orders`, `reservations`, `customers` dan `loyalty_points`, `vouchers`, `outlets` (multi-cabang), `holidays` sebagai tabel tersendiri (di MVP daftar libur disimpan di settings).

## 12. Arsitektur dan tech stack

Sistem adalah monorepo TypeScript dengan empat aplikasi (forecast baru dipakai di tahap 3) dan tiga paket bersama. Semua aplikasi pengguna hanya bicara ke satu API server; tidak ada akses database langsung dari browser.

&#91;embedded content: arsitektur sistem · 4 aplikasi, 1 API, infrastruktur dan layanan luar\]

Kasir menyimpan transaksi di perangkat lalu menyinkronkannya; server menghitung ulang uang, stok, dan waktu sebelum menyimpan. Tugas lambat (notifikasi, PDF, perintah lampu) lewat antrean agar kasir tidak menunggu.

**Struktur repositori (Turborepo):**

```
apps/
  web/       Next.js: admin, dashboard, halaman publik (P1, P2; menu dan reservasi di tahap 2)
  pos/       React + Vite PWA: kasir offline-first
  api/       Node (Hono): REST, WebSocket, sinkronisasi, worker antrean
  forecast/  Python FastAPI: prediksi penjualan & kebutuhan bahan (tahap 3)
packages/
  shared/    logika bisnis murni: tarif, total, validasi (Zod), tipe data
  db/        skema Drizzle, migrasi, seed demo
  ui/        komponen dan token desain bersama
```

**Tech stack:**

| Lapisan | Pilihan | Alasan |
| --- | --- | --- |
| Bahasa | TypeScript (strict) | Satu bahasa dari kasir sampai server; logika tagihan dipakai bersama |
| UI | Tailwind CSS, shadcn/ui, TanStack Table, ECharts | Tampilan modern, tabel dan grafik kelas profesional |
| Admin & publik | Next.js (App Router) | Halaman publik cepat dan ramah SEO |
| Kasir | React + Vite, PWA, Dexie (IndexedDB), TanStack Query | Offline-first, bisa di-install di tablet |
| Backend | Hono di Node.js | Server berjalan terus, cocok untuk WebSocket dan MQTT |
| Database | PostgreSQL 16 + Drizzle ORM | Skema bertipe, constraint kuat, laporan analitik |
| Realtime | WebSocket | Status meja (MVP) dan antrean dapur (tahap 3) |
| Antrean | Redis + BullMQ | Notifikasi, PDF, laporan harian tanpa membuat kasir menunggu |
| IoT (tahap 3) | ESP32 + relay, MQTT (Mosquitto) | Lampu meja otomatis |
| Auth | Better Auth (admin) + PIN (kasir), RBAC | Login web aman, kasir cepat |
| Tes | Vitest, Playwright | Unit, integrasi, end-to-end |
| CI/CD | GitHub Actions | Tes dan build di setiap pull request |
| Observabilitas | Sentry, log terstruktur (pino) | Error terlacak per perangkat |
| Deploy | Docker Compose di VPS, Caddy (HTTPS otomatis) | Satu perintah untuk menjalankan semua |

**API utama (REST, prefiks `/api/v1`):**

| Metode | Endpoint | Fungsi |
| --- | --- | --- |
| POST | `/auth/login` | Login admin web (email + kata sandi) |
| POST | `/auth/demo` | Masuk demo per peran, hanya aktif di lingkungan demo |
| GET/POST/DELETE | `/auth/devices`, `/auth/devices/:id` | Pemilik atau manajer melihat, mendaftarkan, dan mencabut perangkat kasir (layar A13); POST /auth/devices/:id/discard melaporkan paksa keluar |
| POST | `/auth/pin` | Login kasir dengan PIN |
| POST | `/sync/push` | Satu-satunya jalur tulis kasir: shift, pesanan, pembayaran, sesi meja (idempoten per perintah) |
| GET | `/sync/pull?cursor=` | Unduh perubahan data master dan status meja terkini |
| GET/POST/PATCH/DELETE | `/menu-items`, `/ingredients` | Kelola menu dan bahan (DELETE = soft delete) |
| GET/PUT | `/menu-items/:id/recipe` | Resep per menu, dengan HPP porsi dan margin |
| POST | `/stock/purchases`, `/stock/waste`, `/stock/opname` | Pergerakan stok manual |
| GET | `/stock/balances`, `/stock/movements` | Saldo dan kartu stok |
| GET/POST/PATCH/DELETE | `/tables`, `/rate-plans` | Kelola meja dan tarif (DELETE = soft delete) |
| GET/PUT, GET/POST/PATCH | `/settings`, `/users` | Pengaturan dan pengguna (pemilik) |
| GET | `/reports/summary`, `/reports/sales-trend`, `/reports/menu`, `/reports/tables`, `/reports/shifts/:id`, `/reports/monthly-tax` | Laporan |
| GET | `/activity-logs` | Log aktivitas dengan filter |
| GET | `/public/receipts/:token` | Struk digital tanpa login (POS-13) |
| WS | `/ws` | Event: `table.updated`, `order.updated`, `master.changed`, `sync.status` |

Buka/tutup shift serta mulai, selesai, dan pindah sesi meja tidak punya endpoint sendiri; semuanya dikirim sebagai perintah lewat `/sync/push`, sehingga perilaku kasir online dan offline sama. Rincian kontrak ada di TDD bagian 4.

Dokumentasi lengkap dihasilkan otomatis dari skema Zod ke OpenAPI.

## 13. Integrasi eksternal dan perangkat keras

MVP hanya membutuhkan printer thermal. Integrasi lain masuk tahap 2 dan 3, tetapi antarmukanya dirancang sejak awal agar penyedia bisa diganti.

| Integrasi | Tahap | Pendekatan | Risiko dan penanganan |
| --- | --- | --- | --- |
| Printer thermal 58/80 mm | MVP | PC Windows: QZ Tray (cetak ESC/POS dari browser). Tablet Android: printer LAN/WiFi atau aplikasi print bridge | Web Bluetooth tidak merata dukungannya, jadi tidak dipakai sebagai jalur utama; selalu sediakan pratinjau struk di layar |
| Laci kas | MVP (bila ada) | Dibuka lewat perintah ESC/POS ke printer | Tanpa printer, laci dibuka manual |
| Pembayaran QRIS & DP | Tahap 2 | Midtrans atau Xendit (sandbox untuk demo); konfirmasi lewat webhook, bukan redirect browser | Webhook diverifikasi tanda tangannya; pembayaran idempoten per ID pesanan |
| QRIS statis (MVP) | MVP | Kasir menandai lunas setelah melihat bukti bayar; nomor referensi dicatat | Konfirmasi manual; nomor referensi tersimpan di data pembayaran |
| WhatsApp | Tahap 2 | Modul notifikasi dengan adaptor: gateway untuk demo, WhatsApp Cloud API resmi untuk klien | Gateway tidak resmi berisiko nomor diblokir; template pesan resmi perlu persetujuan Meta |
| IoT lampu meja | Tahap 3 | ESP32 + relay per meja, MQTT topik `coffeecue/meja/<kode>`, perintah `on`/`off` dengan QoS 1 dan pesan retained | Koneksi putus: relay mempertahankan status terakhir; saklar manual tetap tersedia; status lampu dilaporkan balik ke server |
| Email | Tahap 2 | SMTP/penyedia transaksional untuk reset kata sandi dan laporan | — |

**Prinsip integrasi:** setiap layanan luar dibungkus satu antarmuka (`PaymentProvider`, `Notifier`, `TableLightController`) dengan implementasi tiruan untuk demo dan tes. Demo tetap berjalan penuh tanpa akun pihak ketiga.

## 14. Daftar layar dan pedoman UX/UI

MVP terdiri dari 9 layar kasir, 13 layar admin, dan 2 halaman publik. Kasir dioptimalkan untuk kecepatan sentuh; admin untuk kepadatan informasi.

**Aplikasi kasir (tablet 10" lanskap)**

| Kode | Layar | Isi utama |
| --- | --- | --- |
| K1 | Login PIN | Daftar kasir aktif, papan angka besar |
| K2 | Buka shift | Input kas awal |
| K3 | Beranda kasir | Grid menu per kategori (kiri), keranjang + total (kanan), status koneksi dan antrean sinkron (atas) |
| K4 | Denah meja | Kartu meja berwarna: kosong, berjalan + durasi + perkiraan biaya, hampir habis |
| K5 | Detail meja | Sesi berjalan, pesanan F&B, tombol pindah dan selesai |
| K6 | Pembayaran | Rincian total, pilihan metode, papan angka tunai, kembalian, pembayaran campuran |
| K7 | Pesanan terbuka | Semua pesanan belum dibayar, termasuk dari shift sebelumnya |
| K8 | Tutup shift | Ringkasan penjualan per metode, kas seharusnya vs aktual |
| K9 | Status sinkronisasi | Daftar transaksi menunggu/gagal, tombol kirim ulang |

**Admin web (desktop, responsif ke HP)**

| Kode | Layar | Isi utama |
| --- | --- | --- |
| A1 | Login | Email + kata sandi |
| A2 | Dashboard | KPI hari ini, tren omzet, menu terlaris, okupansi meja, stok menipis, aktivitas terbaru |
| A3 | Menu | Tabel menu, filter kategori, ubah harga, aktif/nonaktif |
| A4 | Editor resep | Bahan + qty, HPP porsi, margin langsung |
| A5 | Bahan & stok | Saldo stok, status minimum, kartu stok per bahan |
| A6 | Pembelian | Form pembelian dengan konversi satuan |
| A7 | Stok opname & waste | Input stok fisik, selisih otomatis |
| A8 | Meja & tarif | Daftar meja, editor tarif dengan pratinjau garis waktu 24 jam per jenis hari |
| A9 | Laporan | Penjualan, menu, meja, shift; ekspor CSV/PDF |
| A10 | Riwayat pesanan | Cari pesanan, detail, struk, void (berwenang) |
| A11 | Log aktivitas | Tabel log dengan filter |
| A12 | Pengguna & pengaturan | Pengguna, peran, PIN, pajak, service, jam buka, libur |
| A13 | Perangkat kasir | Daftar perangkat, terakhir terlihat, perintah tertunda, daftarkan dan cabut (pemilik, manajer) |

**Halaman publik (HP dulu)**

| Kode | Halaman | Isi utama |
| --- | --- | --- |
| P1 | Halaman depan demo | Penjelasan singkat, tombol masuk demo per peran, tautan video dan repo |
| P2 | Struk digital | Struk pesanan dari QR atau tautan (POS-13), tanpa login |

**Isi struk:** nama dan alamat outlet, nomor dan waktu pesanan, kasir, nomor meja, item (qty × harga), rincian sesi meja per paket tarif, subtotal, diskon, service, PBJT per kategori, total, metode bayar, kembalian, QR struk digital (P2), catatan “belum tersinkron” bila dicetak offline.

**Pedoman UX/UI:**

- **Kecepatan dulu di kasir.** Aksi utama ≤ 2 ketukan dari beranda; target sentuh ≥ 44 px; tanpa dialog konfirmasi untuk aksi yang bisa dibatalkan.
- **Status selalu terlihat.** Koneksi, antrean sinkronisasi, dan shift aktif tampil permanen di bilah atas kasir.
- **Warna bermakna.** Hijau = tersedia/sukses, kuning = perhatian (meja hampir habis, stok menipis), merah = masalah (gagal sinkron, selisih kas). Warna selalu disertai teks atau ikon.
- **Angka mudah dibaca.** Rupiah dengan pemisah ribuan, rata kanan di tabel, angka tabular.
- **Mode gelap** untuk kasir malam dan layar dapur.
- **Bahasa sederhana.** Pesan kesalahan menjelaskan apa yang terjadi dan apa yang harus dilakukan.
- **Desain sistem satu sumber.** Token warna, tipografi, dan jarak didefinisikan sekali di paket `ui`.
- **Mockup** dibuat dulu untuk K3, K4, K6, A2, dan A4 sebelum pengembangan, karena kelima layar ini paling menentukan kesan demo.

## 15. Rencana rilis dan milestone

MVP diperkirakan selesai dalam sekitar 15 minggu untuk satu pengembang paruh waktu, dibagi lima milestone. Setiap milestone punya kriteria keluar; milestone berikutnya baru dimulai bila kriteria itu terpenuhi, dengan satu pengecualian untuk M3 (lihat di bawah diagram). Durasi adalah perkiraan awal dan perlu dikalibrasi setelah M1.

&#91;embedded content: roadmap MVP · 5 milestone dengan kriteria keluar\]

M1 paling berisiko karena memuat sinkronisasi offline; bila molor, M3 bisa dikerjakan paralel karena hanya bergantung pada logika tarif yang dibangun di M0.

**Setelah MVP:**

- **Tahap 2:** reservasi + DP, QR order dari meja, notifikasi WhatsApp, add-on menu, supplier & purchase order, karaoke dan rental PS.
- **Tahap 3:** Kitchen Display System, member & loyalty, IoT lampu meja, prediksi penjualan dan kebutuhan bahan.
- **Tahap 4:** multi-cabang, mode offline penuh untuk admin.

## 16. Strategi demo dan portofolio

Demo harus meyakinkan calon klien dalam 3 menit dan bisa dicoba sendiri tanpa penjelasan. Data demo, akun, dan video dirancang untuk tujuan itu.

**Komponen demo:**

| Komponen | Isi |
| --- | --- |
| Outlet fiktif | Coffee & Cue Makassar: 12 menu, 19 bahan, 8 meja (6 reguler, 2 VIP), 6 paket tarif |
| Data 90 hari | Target sekitar 5.000 pesanan, 1.900 sesi meja, dan 30.000 pergerakan stok, tren naik, akhir pekan lebih ramai, pembatalan dan selisih kas sesekali |
| Akun demo | Satu tombol per peran (pemilik, manajer, kasir) di halaman depan demo (P1); PIN tampil di layar |
| Reset otomatis | Database demo dikembalikan ke kondisi awal setiap malam |
| Mode tur | Panduan langkah demi langkah opsional di kasir dan dashboard |
| Video 2–3 menit | Satu cerita utuh: pelanggan datang → main biliar → pesan minuman → WiFi mati, kasir tetap jalan → bayar → laporan langsung terlihat di dashboard pada HP pemilik |

**Momen “wow” yang harus muncul di demo:**

1. Matikan internet di tengah transaksi, kasir tetap jalan, lalu data masuk otomatis saat online.
2. Sesi meja yang melewati batas tarif menampilkan rincian per paket di struk.
3. Dua layar terbuka berdampingan: meja dimulai di satu layar, langsung berubah status di layar lain.
4. Editor resep: ubah takaran susu, HPP dan margin berubah seketika.
5. Log aktivitas menunjukkan siapa membatalkan apa, kapan, dan mengapa.

**Materi portofolio:**

- Halaman studi kasus: masalah → solusi → hasil, dengan tangkapan layar dan tautan demo.
- Repo publik dengan README, diagram arsitektur, ADR, dan lencana CI.
- Studi kasus hanya memakai outlet fiktif Coffee & Cue; proyek klien tidak ditampilkan.
- Daftar paket layanan untuk calon klien: Basic (kasir + stok & HPP), Pro (+ meja + reservasi + WhatsApp), Premium (+ QR order + KDS + member + IoT).

## 17. Risiko dan mitigasi

Risiko terbesar bukan teknis, melainkan cakupan yang membengkak sehingga MVP tidak pernah selesai.

| Risiko | Dampak | Mitigasi |
| --- | --- | --- |
| Cakupan membengkak | MVP tidak selesai, portofolio tertunda | Bagian 5 dikunci; fitur baru masuk backlog tahap 2; kriteria keluar per milestone |
| Sinkronisasi offline rumit (konflik, urutan, gagal sebagian) | Data hilang atau dobel, kepercayaan demo runtuh | ID dari perangkat, endpoint idempoten, transaksi database atomik; tes putus koneksi otomatis sejak M1 |
| Stok tidak akurat karena penjualan offline | Stok negatif sementara | Izinkan negatif dengan peringatan; server menghitung ulang setelah sinkron |
| Jam perangkat kasir salah | Tarif dan laporan bergeser | Server membandingkan jam perangkat; peringatan bila selisih > 5 menit; biaya sesi tetap dihitung server |
| Printer thermal sulit dari browser | Struk tidak tercetak di demo | QZ Tray untuk PC, printer LAN untuk tablet; pratinjau struk di layar sebagai cadangan |
| Konfigurasi tarif salah (celah jam, tumpang tindih) | Sesi gagal ditagih | Validasi saat menyimpan tarif; pratinjau garis waktu 24 jam di A8 |
| Data demo terlihat palsu | Calon klien tidak yakin | Seed deterministik dengan pola realistis (jam ramai, tren, selisih kecil) |
| Biaya hosting demo | Pengeluaran rutin | Satu VPS kecil untuk semua layanan; tanpa layanan berbayar per pengguna |
| Gateway WhatsApp tidak resmi diblokir | Notifikasi berhenti | Adaptor notifikasi; jalur API resmi untuk klien serius |
| Keamanan demo publik disalahgunakan | Data demo dirusak | Reset malam hari; rate limit; akun demo tidak bisa mengelola pengguna dan pengaturan |

## 18. Keputusan dan glosarium

**Keputusan atas pertanyaan terbuka (diputuskan 28 Nov 2026):**

| Pertanyaan | Keputusan | Berdampak pada |
| --- | --- | --- |
| Studi kasus proyek klien kafe-biliar | Tidak ditampilkan; portofolio hanya memakai outlet fiktif Coffee & Cue | Bagian 2, 16 |
| Batas selisih kas yang wajib diberi catatan | Rp10.000; selisih lebih kecil tetap tercatat di log | Alur 1, 8.4, LOG-01 |
| Batas diskon kasir tanpa PIN manajer | 10%; di atas itu perlu PIN manajer | POS-06, bagian 10 |
| Pembulatan dan durasi minimum sesi meja | Dibulatkan ke atas per 15 menit, minimum 60 menit | 8.1, TBL-07 |
| Pajak dan tampilan harga | Harga belum termasuk pajak; service 5% dan PBJT 10% dirinci di struk; tarif diatur per kategori pajak | 8.2, 8.6, RPT-08 |
| Perangkat uji | Belum ada. M1 memakai pratinjau struk di layar; tablet Android dan printer thermal dibeli sebelum kriteria keluar M1 diuji | 13, roadmap M1 |
| Nama produk dan domain | Coffee & Cue; domain diputuskan menjelang M4 | Seluruh dokumen, 16 |
| Kapan repo dibuka publik | Sejak awal pengembangan | 16, NFR-17 |
| Tutup shift saat masih ada pesanan terbuka atau sesi meja berjalan | Boleh; dilanjutkan shift berikutnya, pembayaran dicatat ke shift saat uang diterima (TDD ADR-10, 29 Nov 2026) | Alur 1, 8.4, model data |

**Glosarium:**

| Istilah | Arti |
| --- | --- |
| HPP | Harga pokok penjualan: biaya bahan untuk satu porsi menu |
| Satuan dasar | Satuan terkecil bahan yang dipakai di resep: gram, ml, atau pcs |
| Pergerakan stok | Satu catatan masuk/keluar bahan; stok = jumlah semua pergerakan |
| Stok opname | Penghitungan stok fisik untuk dicocokkan dengan catatan sistem |
| Waste | Bahan yang terbuang atau rusak |
| Sesi meja | Satu periode pemakaian meja/room dari mulai hingga selesai |
| Paket tarif | Harga per jam untuk tipe meja, jenis hari, dan rentang jam tertentu |
| Hari operasional | Hari usaha yang dimulai pukul 06.00, bukan pukul 00.00 |
| PBJT | Pajak Barang dan Jasa Tertentu: pajak daerah yang dibayar konsumen atas makanan/minuman dan jasa hiburan; menggantikan PB1/pajak restoran |
| Service charge | Biaya layanan dalam persen dari tagihan |
| Void | Pembatalan item atau pesanan, wajib dengan alasan |
| Offline-first | Aplikasi menyimpan data di perangkat dulu, lalu menyinkronkan ke server |
| Idempoten | Mengirim data yang sama berkali-kali menghasilkan efek yang sama dengan sekali kirim |
| PWA | Progressive Web App: aplikasi web yang bisa di-install dan bekerja offline |
| KDS | Kitchen Display System: layar antrean pesanan di dapur |
| MQTT | Protokol pesan ringan untuk perangkat IoT seperti ESP32 |
| bps | Basis poin; 100 bps = 1% |
| MoSCoW | Metode prioritas: Must, Should, Could, Won't |
| PPh Final UMKM | Pajak penghasilan 0,5% dari omzet bruto yang dibayar pemilik usaha ke negara; tidak ditagihkan ke pelanggan |
