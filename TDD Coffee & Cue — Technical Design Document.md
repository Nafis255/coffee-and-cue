# TDD Coffee & Cue — Technical Design Document

Nov 29, 2026 · @Cani

## 1. Ringkasan dan ruang lingkup

Dokumen ini menjelaskan **bagaimana** kebutuhan di PRD Coffee & Cue v1.5 dibangun, khusus untuk MVP (milestone M0–M4). PRD tetap menjadi sumber untuk *apa* yang harus terjadi; bila keduanya bertentangan, PRD yang benar dan TDD diperbaiki.

| Item | Keterangan |
| --- | --- |
| Dokumen induk | PRD Coffee & Cue v1.5 |
| Versi | 0.5 (telaah ulang keempat, 29 Nov 2026) |
| Cakupan | Kasir offline, stok & HPP, meja biliar, laporan, pengguna, log |
| Di luar cakupan | Modul tahap 2–4 (reservasi, QR order, KDS, IoT, multi-cabang) kecuali antarmuka yang perlu disiapkan sekarang |
| Status kode | Belum ada; semua kode dibangun dari nol mulai M0 berdasarkan bagian 7 |

**Fokus dokumen:** bagian yang paling berisiko dan paling sulit diubah belakangan, yaitu protokol sinkronisasi (bagian 2), state machine (bagian 3), dan kontrak API (bagian 4). Bagian lain ditulis secukupnya agar pengembangan bisa dimulai.

**Konvensi:** waktu disimpan UTC dan ditampilkan WITA; uang dalam bigint Rupiah; ID transaksi UUID v4 dari perangkat; nama field API memakai `camelCase`, kolom database `snake_case`.

## 2. Protokol sinkronisasi offline

Kasir tidak mengirim “data akhir”, melainkan **log perintah (mutation)** yang diberi nomor urut per perangkat. Server menjalankan setiap perintah tepat satu kali, menghitung ulang uang dan waktu, lalu membalas hasilnya. Model ini dipilih karena pesanan berubah berkali-kali (tambah item, batal, bayar), dan karena log perintah sekaligus menjadi jejak audit.

&#91;embedded content: alur satu perintah sinkronisasi · 3 hasil, 1 jalur ulang\]

Hanya galat jaringan atau server yang diulang otomatis; penolakan karena aturan bisnis selalu berakhir di K9 untuk ditinjau orang.

### 2.1 Penyimpanan di perangkat (IndexedDB via Dexie)

| Store | Isi | Sumber kebenaran |
| --- | --- | --- |
| `master` | Menu, meja, tarif, pengguna kasir (verifier PIN dan saltProof), pengaturan | Server (hanya baca di perangkat) |
| `orders` | Tampilan lokal pesanan, item, pembayaran, sesi meja | Perangkat, lalu dikoreksi oleh hasil server |
| `outbox` | Perintah yang belum dikonfirmasi server, urut `seq` | Perangkat |
| `rejected` | Perintah yang ditolak server dan butuh tindakan (layar K9) | Server |
| `meta` | `deviceId`, `lastSeq`, `pullCursor`, `clockSkewMs` | Perangkat |

Aplikasi meminta penyimpanan persisten (`navigator.storage.persist()`) saat pertama dipasang, agar browser tidak menghapus data saat ruang penyimpanan menipis. Peringatan tampil bila `outbox` lebih dari 1.000 perintah.

### 2.2 Bentuk perintah

```json
{
  "mutationId": "7d1c…-uuid-v4",
  "seq": 1842,
  "type": "order.addItems",
  "actorUserId": "uuid-kasir",
  "actorProof": "hmac-hex",
  "approverUserId": null,
  "approverProof": null,
  "shiftId": "uuid-shift",
  "occurredAt": "2026-11-28T09:14:03.120Z",
  "skewAtCreationMs": 4210,
  "payload": {
    "orderId": "uuid-order",
    "items": [{ "itemId": "uuid-item", "menuItemId": "uuid-menu", "qty": 2, "unitPrice": 25000 }]
  },
  "clientPreview": { "total": 57750 }
}
```

- `mutationId` = kunci idempotensi. Dikirim ulang berapa kali pun, efeknya hanya sekali.
- `seq` = nomor urut per perangkat, naik terus tanpa celah. Server memproses perintah satu perangkat sesuai urutan `seq`.
- ID entitas baru (`orderId`, `itemId`, `paymentId`, `sessionId`, `shiftId`) dibuat perangkat, sehingga perintah berikutnya bisa merujuknya walau belum tersinkron.
- `clientPreview` hanya untuk mendeteksi selisih. Server tidak pernah memakai angka ini.

**Draf keranjang.** Selama kasir masih menyusun pesanan, keranjang hanya draf lokal: menambah, mengurangi, atau menghapus item tidak menghasilkan perintah dan tidak butuh alasan. Perintah baru dibuat saat pesanan disimpan, dibayar, atau meja dimulai. Setelah itu, mengurangi item berarti `order.voidItem` dengan alasan wajib. Dengan cara ini salah ketik tidak mengotori log, sementara pembatalan sungguhan tetap tercatat.

**Jenis perintah MVP:** `shift.open`, `shift.close`, `order.create`, `order.addItems`, `order.voidItem`, `order.applyDiscount`, `order.pay`, `order.void`, `table.start`, `table.move`, `table.end`, `receipt.reprint`.

### 2.3 Push: `POST /api/v1/sync/push`

1. Perangkat mengirim paling banyak 100 perintah teratas dari `outbox`, urut `seq`, bersama header `X-Device-Time` (jam perangkat saat kirim).
2. **Koreksi jam.** Perangkat memperbarui perkiraan selisih jamnya (`clockSkewMs`) setiap kali push atau pull berhasil, dan setiap perintah membawa `skewAtCreationMs` = perkiraan terakhir saat perintah dibuat. Server menyimpan `occurredAt + skewAtCreationMs`; bila perangkat belum pernah tersinkron, dipakai selisih saat push. Selisih saat push tidak dipakai untuk semua perintah karena jam perangkat bisa berubah selama offline.
3. **Pemeriksaan waktu.** Waktu terkoreksi tidak boleh mundur dibanding perintah sebelumnya dari perangkat yang sama dan tidak boleh melewati waktu server. Pelanggaran dicatat `sync.clock_anomaly` dan waktunya dijepit ke batas terdekat. Selisih jam lebih dari 5 menit dikembalikan sebagai peringatan.
4. **Satu perangkat, satu antrean.** Server mengunci baris perangkat (`SELECT … FOR UPDATE` pada `devices`), sehingga dua push paralel dari perangkat yang sama tidak pernah diproses bersamaan, lalu memproses perintah satu per satu sesuai `seq`.
5. **Setiap perintah = satu transaksi database.** Di dalamnya, baris `sync_mutations` ditulis lebih dulu (kunci utama `mutationId`). Bila sudah ada, hasilnya `duplicate` dengan hasil tersimpan dan tanpa efek baru. Bila belum, handler berjalan: validasi skema, verifikasi bukti PIN (6.2), cek hak akses, cek transisi state machine (bagian 3), tulis data, hitung ulang total/biaya/HPP, catat pergerakan stok dan log. Hasil, efek data, dan baris `sync_mutations` tersimpan atau batal bersama.
6. Hasil per perintah: `applied`, `duplicate`, atau `rejected` dengan kode error (bagian 5). Satu perintah ditolak tidak membatalkan perintah lain.
7. Perintah yang merujuk entitas dari perintah yang ditolak ikut ditolak dengan kode `DEPENDENCY_REJECTED`.
8. Respons memuat versi terbaru entitas yang tersentuh (pesanan beserta total hasil hitungan server), agar tampilan lokal dikoreksi.
9. **Kirim ulang dari K9.** Hasil `rejected` juga tersimpan permanen, jadi `mutationId` yang sama tidak akan pernah diterapkan. Tombol kirim ulang membuat perintah baru (`mutationId` dan `seq` baru, `retryOf` = ID lama) untuk perintah itu beserta turunannya yang ikut ditolak.

**Perilaku perangkat terhadap hasil:**

| Hasil | Tindakan perangkat |
| --- | --- |
| `applied`, `duplicate` | Hapus dari `outbox`; timpa tampilan lokal dengan versi server |
| `rejected` | Pindahkan ke `rejected`; tampilkan di K9 dengan pesan dan pilihan tindakan |
| Galat jaringan atau HTTP 5xx | Biarkan di `outbox`; coba lagi dengan jeda 2 d, 4 d, 8 d … maksimal 5 menit |
| HTTP 401 | Hentikan sinkronisasi; perangkat didaftarkan ulang oleh pemilik atau manajer (DEVICE\_REVOKED atau deviceToken tidak sah) |

Sinkronisasi berjalan otomatis setiap ada perintah baru, setiap 15 detik saat online, dan saat event `online` browser terpicu. Hanya satu proses push berjalan pada satu waktu.

### 2.4 Pull: `GET /api/v1/sync/pull?cursor=<n>`

- Tabel master yang diunduh kasir: `menu_items`, `play_tables`, `rate_plans`, `users`, `settings`. Resep tidak diunduh karena kasir tidak menghitung stok; server yang mencatat pemakaian bahan.
- Semua tabel itu memakai **soft delete** (`deleted_at`, atau `active = false` untuk pengguna) dan tidak pernah dihapus permanen, agar penghapusan ikut terunduh.
- Setiap tabel itu punya kolom `version` dari satu sequence global `change_seq`. Cursor = `version` terbesar yang sudah diterima.
- **Semua penulisan data master mengambil kunci yang sama** (`pg_advisory_xact_lock`) sebelum mengambil nomor `version`, sehingga nomor itu selalu ter-commit berurutan. Tanpa kunci ini, transaksi yang mendapat nomor lebih kecil bisa commit belakangan dan terlewat selamanya oleh pull, masalah yang sama dengan cursor berbasis `updated_at`. Penulisan master jarang terjadi, jadi kunci ini tidak membebani.
- Respons berisi baris dengan `version > cursor`, paling banyak 500 baris per halaman, ditambah `nextCursor` dan `hasMore`. `cursor=0` = unduhan awal penuh saat perangkat baru dipasang.
- Pull juga mengembalikan **status operasional terkini**: sesi meja yang sedang berjalan dan pesanan terbuka dari perangkat lain, agar dua kasir melihat denah meja yang sama.

### 2.5 Aturan konflik

| Situasi | Aturan |
| --- | --- |
| Data master diubah admin saat kasir offline | Server menang; perangkat menerima versi baru saat pull |
| Harga menu berubah, kasir menjual dengan harga lama | Harga di perintah dipakai (sudah terlanjur ditagih ke pelanggan); server mencatat log `sync.price_mismatch` |
| Total hitungan kasir berbeda dari server | Total server dipakai; log `sync.total_mismatch`; struk berikutnya memakai angka server |
| Dua perangkat offline memulai sesi di meja yang sama | Yang tiba lebih dulu diterapkan; yang kedua ditolak `TABLE_BUSY`. Kasir memulai ulang sesi itu di meja lain, atau, bila pelanggannya ternyata satu rombongan, menambahkan item ke pesanan meja yang sedang berjalan |
| Pesanan dibayar dua kali dari dua perangkat | Pembayaran kedua ditolak `ORDER_NOT_OPEN` dan tidak pernah tercatat; uang dikembalikan manual ke pelanggan, dan bila tidak, kelebihannya muncul sebagai selisih kas saat tutup shift dan dijelaskan di catatan |
| Pengguna dinonaktifkan saat perangkat offline | Perintah dengan `occurredAt` sebelum waktu nonaktif diterima; sesudahnya ditolak `USER_INACTIVE` |
| Stok | Tidak pernah konflik: pergerakan stok hanya ditambah, saldo boleh negatif sementara |

### 2.6 Tabel `sync_mutations`

| Kolom | Tipe | Keterangan |
| --- | --- | --- |
| `mutation_id` | uuid PK | Kunci idempotensi |
| `device_id` | uuid FK ke devices | Perangkat pengirim |
| `seq` | bigint | Unik bersama `device_id` |
| `type` | text | Jenis perintah |
| `actor_user_id` | uuid FK | Pengguna yang melakukan |
| `occurred_at` | timestamptz | Sudah dikoreksi selisih jam |
| `payload` | jsonb | Perintah asli |
| `status` | enum | `applied`, `rejected` |
| `result` | jsonb | Hasil yang dikembalikan, dipakai lagi untuk `duplicate` |
| `received_at` | timestamptz | Waktu server |
| retry\_of | uuid, boleh kosong | Perintah lama yang dikirim ulang dari K9 |
| skew\_at\_creation\_ms | integer | Perkiraan selisih jam yang dipakai untuk koreksi |
| approver\_user\_id | uuid FK, boleh kosong | Manajer atau pemilik yang menyetujui (diskon > 10%, void pesanan lunas) |

Tabel ini juga berfungsi sebagai log transaksi lengkap untuk audit.

### 2.7 Perangkat baru atau dipasang ulang

Bila data browser terhapus atau aplikasi dipasang ulang, perangkat didaftarkan ulang dan mendapat `deviceId` baru dengan `seq` mulai dari 1; perangkat lama dicabut. Untuk mencegah transaksi hilang, aplikasi menolak keluar dari perangkat selama `outbox` belum kosong, kecuali pemilik atau manajer memaksa dengan PIN. Paksa keluar hanya bisa saat online: perangkat melaporkan jumlah perintah yang dibuang lewat POST /auth/devices/:id/discard, dan server mencatatnya di log.

## 3. State machine

Tiga entitas punya status: pesanan, sesi meja, dan shift. Setiap perintah sinkronisasi diperiksa terhadap tabel transisi di bawah; transisi yang tidak tercantum ditolak dengan `INVALID_TRANSITION`. Logika transisi ditulis di paket `shared` agar kasir bisa menonaktifkan tombol yang tidak sah bahkan saat offline.

&#91;embedded content: state machine pesanan, sesi meja, dan shift · status abu-abu = akhir\]

Status berlatar abu-abu adalah status akhir; koreksi setelahnya hanya lewat diskon atau void pesanan, bukan dengan membuka ulang.

### 3.1 Pesanan (`orders.status`)

| Dari | Perintah | Ke | Siapa | Syarat |
| --- | --- | --- | --- | --- |
| — | `order.create` | `open` | Kasir+ | Ada shift terbuka di perangkat; payload memuat jenis pesanan, nomor meja makan (opsional), dan receiptToken |
| — | `table.start` | `open` | Kasir+ | Meja aktif, tidak sedang dipakai, dan waktu mulai di dalam jam buka |
| `open` | `order.addItems` | `open` | Kasir+ | Menu ada (boleh sudah nonaktif, harga dari perintah) |
| `open` | `order.voidItem` | `open` | Kasir+ | Alasan wajib; item berstatus `active` |
| `open` | `order.applyDiscount` | `open` | Kasir ≤ 10%; > 10% perlu `approverUserId` manajer atau pemilik | Diskon ≤ subtotal; alasan wajib |
| `open` | `order.pay` | `paid` | Kasir+ | Tidak ada sesi meja berjalan; jumlah nominal pembayaran = total hasil hitungan server; untuk tunai, uang yang diterima dicatat di tendered dan kembalian = tendered − nominal |
| `open` | `order.void` | `void` | Kasir+ bila belum ada item aktif; selain itu manajer atau pemilik | Alasan wajib |
| `paid` | `order.void` | `void` | Manajer, pemilik | Alasan wajib; stok dikembalikan (`void_return`); pembayaran tunai keluar dari kas seharusnya shift pembatalan |
| paid | receipt.reprint | paid | Kasir+ | Status tidak berubah; cetak ulang dicatat di log |
| `void` | apa pun | — | — | Ditolak: status akhir |

### 3.2 Sesi meja (`table_sessions`)

| Dari | Perintah | Ke | Syarat dan efek |
| --- | --- | --- | --- |
| — | `table.start` | `running` | Ada shift terbuka di perangkat; waktu mulai dalam jam buka; membuat pesanan `open` + sesi; unik per meja (partial unique index) |
| `running` | `table.end` | `ended` | Server menghitung `amount` dan `rate_breakdown` dari waktu yang sudah dikoreksi |
| `running` | `table.move` | `ended` + sesi baru `running` | Meja tujuan kosong; pesanan yang sama; perpindahan dicatat di log |
| `ended` | apa pun | — | Ditolak: biaya sudah final; koreksi lewat diskon atau void pesanan |

Status sesi diturunkan dari kolom yang ada (`ended_at IS NULL` = berjalan), jadi tidak perlu kolom status baru.

### 3.3 Shift (`shifts`)

| Dari | Perintah | Ke | Syarat dan efek |
| --- | --- | --- | --- |
| — | `shift.open` | `open` | Tidak ada shift terbuka lain di perangkat yang sama; kas awal ≥ 0 |
| `open` | `shift.close` | `closed` | Kas akhir wajib; catatan wajib bila selisih > Rp10.000; pesanan terbuka dan sesi berjalan **tetap terbuka** dan muncul di shift berikutnya |
| `closed` | apa pun | — | Ditolak |

**Perubahan terhadap PRD (disetujui, sudah masuk PRD 1.2):** PRD alur 1 langkah 6 melarang tutup shift selama ada pesanan terbuka atau sesi meja berjalan. Di tempat biliar, sesi sering melewati pergantian shift (misalnya main 17.00–20.00 saat shift berganti 18.00), sehingga larangan itu akan menahan kasir. Keputusan: pesanan tetap terikat ke shift pembuatnya untuk laporan penjualan, sedangkan **pembayaran dicatat ke shift saat uang diterima** untuk rekonsiliasi kas. Konsekuensinya, tabel `payments` butuh kolom `shift_id` (bagian 7).

### 3.4 Kas seharusnya per shift

```latex
\text{kas seharusnya} = \text{kas awal} + \sum \text{nominal pembayaran tunai di shift ini} - \sum \text{tunai dari pesanan lunas yang di-void di shift ini}
```

## 4. Kontrak API

Aplikasi kasir **hanya menulis lewat `/sync/push`**, baik online maupun offline. Admin web memakai REST biasa untuk data master dan laporan. Dengan satu jalur tulis, logika transaksi hanya ada di satu tempat dan perilaku online sama persis dengan offline.

**Selaras dengan PRD bagian 12:** endpoint `/shifts`, `/tables/:id/sessions`, `/sessions/:id/end`, dan `/sessions/:id/move` tidak dibuat sebagai endpoint terpisah; fungsinya menjadi perintah sinkronisasi (`shift.open`, `table.start`, `table.end`, `table.move`).

### 4.1 Konvensi umum

- Prefiks `/api/v1`; JSON UTF-8; semua request divalidasi skema Zod yang sama dengan yang menghasilkan dokumentasi OpenAPI.
- Uang = integer Rupiah; persen = integer basis poin; waktu = ISO 8601 UTC; kuantitas bahan = string desimal (`"150.000"`) agar tidak kehilangan presisi.
- Daftar memakai paginasi cursor: `?limit=50&cursor=<opaque>` → `{ "data": [...], "nextCursor": "..." }`.
- Penulisan admin pada tabel yang punya kolom version memakai concurrency optimis: kirim `version` yang terakhir dibaca; bila sudah berubah → 409 `VERSION_CONFLICT`.

### 4.2 Autentikasi

| Metode | Endpoint | Request | Respons |
| --- | --- | --- | --- |
| POST | `/auth/login` | `{ email, password }` | Cookie sesi httpOnly (admin web) |
| POST | `/auth/devices` | `{ name }` + sesi pemilik atau manajer | `{ deviceId, deviceToken }`, token disimpan di perangkat kasir |
| POST | `/auth/pin` | `{ userId, pin }` + `deviceToken` | `{ accessToken, expiresAt }` berlaku 12 jam |
| POST | `/auth/logout` | — | 204 |
| POST | /auth/demo | { role } — hanya aktif bila DEMO\_MODE=true | Sesi akun demo untuk peran itu (halaman P1) |
| GET | /auth/devices | Sesi pemilik atau manajer | Daftar perangkat: nama, terakhir terlihat, perintah tertunda, status (layar A13) |
| DELETE | /auth/devices/:id | Sesi pemilik atau manajer | Mencabut perangkat (revoked\_at diisi); push berikutnya ditolak DEVICE\_REVOKED; dicatat di log |
| POST | /auth/devices/:id/discard | { discardedCount, approverUserId, approverProof = HMAC(proofKey, deviceId) } + deviceToken | Laporan paksa keluar (2.7); server mencatat di log lalu mencabut perangkat |

### 4.3 Sinkronisasi

`POST /sync/push` — request: `{ deviceId, mutations: Mutation[] }` (maks. 100, bentuk di 2.2), ditambah pendingCount (sisa outbox, untuk pemantauan). Push dan pull diautentikasi dengan deviceToken (accessToken hanya untuk WebSocket); identitas pengguna diambil dari actorProof di setiap perintah, sehingga perintah offline tetap bisa dikirim walaupun sesi PIN pembuatnya sudah kedaluwarsa. Respons:

```json
{
  "serverTime": "2026-11-28T09:15:00.000Z",
  "clockSkewMs": 4210,
  "warnings": [],
  "results": [
    { "mutationId": "7d1c…", "status": "applied",
      "entities": { "order": { "id": "…", "status": "open", "subtotal": 50000, "discount": 0, "service": 2500, "tax": 5250, "total": 57750, "version": 3 } } },
    { "mutationId": "a90b…", "status": "rejected",
      "error": { "code": "TABLE_BUSY", "message": "Meja B3 sedang dipakai sejak 08.40", "details": { "tableId": "…", "sessionId": "…" } } }
  ]
}
```

`GET /sync/pull?cursor=<n>&limit=500` — respons: `{ changes: { menuItems, playTables, ratePlans, users, settings }, live: { runningSessions, openOrders }, nextCursor, hasMore }`. Data `users` berisi pengguna berperan kasir ke atas beserta verifier PIN untuk login offline dan saltProof untuk menurunkan kunci bukti (kunci buktinya sendiri tidak dikirim, lihat 6.2); pengguna nonaktif dikirim dengan active = false tanpa verifier.

### 4.4 Admin: master data

| Metode | Endpoint | Catatan validasi |
| --- | --- | --- |
| GET/POST | `/menu-items` | Nama wajib; harga ≥ 0; kategori pajak wajib |
| PATCH/DELETE | `/menu-items/:id` | DELETE = soft delete; perubahan harga dicatat di log |
| GET/PUT | `/menu-items/:id/recipe` | PUT mengganti seluruh resep: `{ lines: [{ ingredientId, qty }] }`; bahan tidak boleh ganda; respons memuat HPP porsi dan margin |
| GET/POST/PATCH/DELETE | `/ingredients` | Satuan dasar tidak bisa diubah setelah ada pergerakan stok |
| GET/POST/PATCH/DELETE | `/tables` | Kode unik; DELETE = soft delete |
| GET/POST/PATCH/DELETE | `/rate-plans` | DELETE = soft delete. Setelah setiap perubahan, server memeriksa cakupan jam buka per tipe meja dan jenis hari; celah atau tumpang tindih → 422 `RATE_PLAN_INVALID` dengan daftar jamnya |
| GET/PUT | `/settings` | Hanya pemilik |
| GET/POST/PATCH | `/users` | Hanya pemilik; reset PIN mengembalikan PIN sementara sekali tampil |

### 4.5 Admin: stok

| Metode | Endpoint | Request |
| --- | --- | --- |
| POST | `/stock/purchases` | `{ ingredientId, qty, purchaseUnit: "kg", factorToBase: 1000, totalPrice, note? }` → server menghitung qty dasar dan harga per 1.000 satuan, memperbarui HPP rata-rata |
| POST | `/stock/waste` | `{ ingredientId, qty, reason }` |
| POST | `/stock/opname` | `{ counts: [{ ingredientId, physicalQty }], note? }` → server menghitung selisih terhadap saldo saat ini dan mencatat `adjustment` per bahan yang berbeda |
| GET | `/stock/balances` | Saldo, stok minimum, status menipis per bahan |
| GET | `/stock/movements?ingredientId=&from=&to=` | Kartu stok dengan saldo berjalan |

### 4.6 Laporan dan log

| Endpoint | Parameter | Isi |
| --- | --- | --- |
| `/reports/summary` | `from`, `to` | Omzet, jumlah pesanan, rata-rata, F&B vs meja, pembanding periode sebelumnya |
| `/reports/sales-trend` | `from`, `to`, `granularity` | Seri omzet harian/mingguan/bulanan |
| `/reports/menu` | `from`, `to` | Qty, penjualan, HPP, margin per menu |
| `/reports/tables` | `from`, `to` | Okupansi per meja; heatmap jam × hari |
| `/reports/shifts/:id` | — | Penjualan per metode, kas seharusnya vs aktual |
| `/reports/monthly-tax` | `year` | RPT-08: omzet bruto, service, PBJT per kategori per bulan |
| `/activity-logs` | `userId`, `action`, `from`, `to`, `cursor` | Log, terbaru dulu |

Semua laporan memakai **hari operasional** (mulai 06.00 WITA) sebagai batas hari, sama dengan aturan tarif, dan bisa diekspor dengan `?format=csv` atau `?format=pdf` (RPT-07).

### 4.7 Publik

| Metode | Endpoint | Catatan |
| --- | --- | --- |
| GET | `/public/receipts/:token` | Struk digital POS-13 (halaman P2), tanpa login. `token` acak 128-bit dari `orders.receipt_token`, dibuat perangkat bersama pesanan sehingga QR bisa dicetak saat offline; tautan aktif setelah pesanan tersinkron. Hanya berisi data struk; rate limit per IP |

## 5. Format error dan kode error

Semua error memakai satu bentuk, baik dari endpoint REST maupun di hasil perintah sinkronisasi. `code` stabil dan dipakai aplikasi untuk menentukan tindakan; `message` berbahasa Indonesia dan boleh ditampilkan ke pengguna.

```json
{ "error": { "code": "DISCOUNT_NEEDS_APPROVAL", "message": "Diskon di atas 10% perlu persetujuan manajer", "details": { "maxPercent": 10 }, "requestId": "req_8f2a…" } }
```

| Kode | HTTP | Arti | Tindakan di kasir |
| --- | --- | --- | --- |
| `VALIDATION_FAILED` | 422 | Bentuk data salah; `details.fields` berisi field yang salah | Bug aplikasi: laporkan, perintah masuk K9 |
| `UNAUTHENTICATED` | 401 | Token tidak ada atau kedaluwarsa | accessToken: minta login PIN ulang; deviceToken: daftarkan ulang perangkat |
| `DEVICE_REVOKED` | 401 | Perangkat dicabut pemilik atau manajer | Hentikan sinkronisasi; hubungi manajer |
| `FORBIDDEN` | 403 | Peran tidak berhak | Tampilkan pesan; minta PIN manajer bila aksinya bisa disetujui |
| `USER_INACTIVE` | 403 | Pengguna sudah dinonaktifkan saat perintah terjadi | K9; manajer meninjau |
| `NOT_FOUND` | 404 | Entitas yang dirujuk tidak ada | K9 |
| `VERSION_CONFLICT` | 409 | Data admin sudah diubah orang lain | Muat ulang lalu ulangi |
| `INVALID_TRANSITION` | 409 | Perintah tidak sah untuk status sekarang (bagian 3) | K9 dengan status terkini |
| `ORDER_NOT_OPEN` | 409 | Pesanan sudah lunas atau batal | K9; cek pembayaran ganda |
| `TABLE_BUSY` | 409 | Meja sedang dipakai sesi lain | Pilih meja lain, atau tambahkan item ke pesanan meja yang sedang berjalan |
| `TABLE_SESSION_RUNNING` | 409 | Pesanan dibayar saat sesi masih berjalan | Selesaikan sesi dulu |
| `SHIFT_NOT_OPEN` | 409 | Tidak ada shift terbuka | Buka shift |
| `DISCOUNT_NEEDS_APPROVAL` | 403 | Diskon > 10% tanpa persetujuan | Minta PIN manajer |
| `DISCOUNT_EXCEEDS_SUBTOTAL` | 422 | Diskon lebih besar dari subtotal | Perbaiki nominal |
| `PAYMENT_MISMATCH` | 422 | Jumlah nominal pembayaran tidak sama dengan total server, atau uang tunai yang diterima kurang dari nominalnya | Sesuaikan pembayaran dengan total terbaru |
| `REASON_REQUIRED` | 422 | Batal, void, diskon, atau selisih kas tanpa alasan | Isi alasan |
| `RATE_PLAN_INVALID` | 422 | Tarif tumpang tindih atau ada jam buka tanpa tarif | Perbaiki tarif (admin) |
| `NO_RATE_FOR_TIME` | 409 | Sesi dimulai di luar jam buka atau tanpa tarif yang berlaku | Mulai sesi pada jam buka; bila tarifnya yang salah, manajer memperbaiki tarif lalu kasir mengirim ulang dari K9 |
| `DEPENDENCY_REJECTED` | 409 | Perintah merujuk entitas dari perintah yang ditolak | Selesaikan perintah induknya dulu |
| `RATE_LIMITED` | 429 | Terlalu banyak percobaan (mis. PIN salah) | Tunggu sesuai `details.retryAfter` |
| `INTERNAL` | 500 | Galat server | Coba ulang otomatis; `requestId` untuk penelusuran |

Kode 409/422/403 pada perintah sinkronisasi bersifat **permanen**: perangkat tidak mengulang otomatis, melainkan memindahkannya ke K9. Hanya galat jaringan, 429, dan 5xx yang diulang otomatis.

## 6. Autentikasi, otorisasi, dan keamanan

Keamanan dibangun dua lapis: **perangkat** yang dipercaya dan **orang** yang memakainya. Perangkat kasir didaftarkan sekali oleh pemilik atau manajer; kasir lalu cukup memasukkan PIN, termasuk saat offline.

### 6.1 Identitas

| Lapis | Mekanisme | Masa berlaku | Disimpan di |
| --- | --- | --- | --- |
| Admin web | Email + kata sandi (Better Auth), hash argon2id, cookie httpOnly SameSite=Lax | 12 jam tidak aktif | Server |
| Perangkat kasir | `deviceToken` acak 256-bit dari `POST /auth/devices`; server menyimpan hash-nya | Sampai dicabut | IndexedDB perangkat |
| Kasir online | PIN → `accessToken` (JWT, 12 jam) yang mengikat `userId` + `deviceId` | 12 jam | Memori aplikasi |
| Kasir offline | PIN dicocokkan dengan verifier dari pull; proofKey diturunkan dari PIN dan hanya disimpan di memori; tiap perintah tetap membawa `actorUserId` | Sampai pull berikutnya | IndexedDB perangkat |

### 6.2 Otorisasi

- Matriks peran di PRD bagian 10 ditulis sekali sebagai data di paket `shared` (`can(role, action)`), dipakai server untuk menolak dan kasir untuk menyembunyikan tombol.
- Server selalu memeriksa ulang setiap perintah sinkronisasi, termasuk perintah yang dibuat offline; tampilan kasir tidak pernah dianggap sebagai pemeriksaan.
- **Bukti PIN per perintah.** Dari satu PIN diturunkan dua nilai dengan salt berbeda: `verifier = scrypt(PIN, saltLogin)` dikirim ke perangkat untuk login offline, dan `proofKey = scrypt(PIN, saltProof)` yang hanya disimpan di server; saltProof ikut dikirim ke perangkat karena salt bukan rahasia. Setelah login, perangkat menghitung `proofKey` dari PIN yang diketik dan menyimpannya di memori selama sesi saja. Setiap perintah membawa `actorProof = HMAC(proofKey, mutationId)`.
- Persetujuan manajer (diskon > 10%, void pesanan lunas) memakai cara yang sama: manajer atau pemilik mengetik PIN di perangkat kasir, perintah membawa `approverUserId` + `approverProof`. Log mencatat kasir dan penyetuju.
- Karena `proofKey` tidak pernah tersimpan permanen di perangkat, orang yang menyalin isi IndexedDB (termasuk `verifier`) tetap tidak bisa membuat perintah atas nama orang lain.

### 6.3 Perlindungan

- HTTPS saja (Caddy, HSTS); CORS hanya untuk domain aplikasi sendiri.
- Login dan PIN dibatasi: 5 percobaan gagal → kunci 5 menit per pengguna per perangkat, juga diterapkan di sisi offline.
- Semua input divalidasi Zod; query melalui Drizzle dengan parameter, tanpa SQL rakitan dari input.
- Header keamanan: CSP ketat, `X-Content-Type-Options`, `Referrer-Policy`.
- `activity_logs` dan `sync_mutations` hanya bisa ditambah; pengguna database aplikasi tidak punya hak `UPDATE`/`DELETE` pada keduanya.
- Rahasia (kunci JWT, kredensial database, kunci Midtrans nanti) lewat variabel lingkungan, tidak pernah di repo publik; repo memakai pemindai rahasia di CI.
- Demo publik: akun demo tidak bisa mengelola pengguna atau pengaturan; database direset setiap malam; rate limit lebih ketat.

### 6.4 Risiko yang diterima

Verifier PIN tersimpan di perangkat agar bisa login offline. PIN 4–6 digit bisa ditebak dari verifier bila perangkat dicuri. Mitigasinya: scrypt dengan biaya tinggi, perangkat bisa dicabut dari admin, dan PIN hanya membuka kasir, bukan admin. Pemalsuan perintah tetap tercegah karena kunci bukti tidak pernah disimpan di perangkat (6.2).

## 7. Desain skema database dan logika bersama

Belum ada kode; bagian ini adalah spesifikasi lengkap yang dibangun di M0. Skema terdiri dari 16 tabel aplikasi ditambah tabel bawaan pustaka autentikasi (Better Auth) untuk login admin web.

**Konvensi skema:** uang `bigint` Rupiah; kuantitas bahan `numeric(14,3)` dalam satuan dasar; waktu `timestamptz`; ID `uuid` (transaksi dibuat perangkat, master dibuat server); tabel master yang diunduh kasir punya `version bigint` dari sequence global `change_seq` dan soft delete; aturan bisnis yang bisa dijaga database ditulis sebagai CHECK atau unique index, bukan hanya di aplikasi.

### 7.1 Enum

| Enum | Nilai |
| --- | --- |
| `user_role` | `owner`, `manager`, `cashier`, `kitchen` |
| `order_type` | `dine_in`, `takeaway`, `table_play` |
| `order_status` | `open`, `paid`, `void` |
| `item_status` | `active`, `void` |
| `payment_method` | `cash`, `qris`, `transfer`, `debit` |
| `day_type` | `weekday`, `weekend`, `all` |
| `tax_category` | `fnb`, `hiburan`, `hiburan_khusus` |
| `stock_movement_type` | `purchase`, `sale`, `void_return`, `waste`, `adjustment` |
| `mutation_status` | `applied`, `rejected` |
| `table_type` | regular, vip (karaoke dan ps ditambahkan di tahap 2); dipakai play\_tables.type dan rate\_plans.table\_type |

### 7.2 Tabel

**Master dan konfigurasi**

| Tabel | Kolom | Batasan dan indeks |
| --- | --- | --- |
| `settings` | `key` PK, `value`, `version` | Kunci: `outlet_name`, `outlet_address`, `service_bps`, `tax_bps_fnb`, `tax_bps_hiburan`, `tax_bps_hiburan_khusus`, `day_start_hour`, `utc_offset_minutes`, `session_round_up_minutes` (15), `session_minimum_minutes` (60), `cash_variance_note_threshold` (10000), `cashier_max_discount_bps` (1000), `holidays` (daftar tanggal), open\_time (10:00), close\_time (02:00), receipt\_width\_mm (58 atau 80) |
| `users` | `id`, `name`, `role`, `email`, `pin_verifier` (beserta saltLogin dan parameter scrypt), `pin_proof_salt`, `pin_proof_key`, `active`, `deactivated_at`, `version`, `created_at` | `name` unik; `email` unik dan wajib untuk `owner`/`manager`; `pin_proof_key` tidak pernah dikirim ke perangkat; `pin_proof_salt` dikirim (bukan rahasia) |
| `devices` | `id`, `name`, `token_hash`, `last_seq` (default 0), `last_seen_at`, `pending_count` (dari push terakhir, default 0), `revoked_at`, `created_by` | `token_hash` unik |
| `menu_items` | `id`, `category`, `name`, `price`, `tax_category`, `active`, `version`, `deleted_at`, `created_at` | `price ≥ 0`; indeks `version` |
| `ingredients` | `id`, `name`, `base_unit` (`g`/`ml`/`pcs`), `avg_cost_per_1000`, `min_stock`, `deleted_at` | `name` unik; `base_unit` tidak bisa diubah setelah ada pergerakan stok (dicek aplikasi) |
| `recipe_lines` | `id`, `menu_item_id` FK, `ingredient_id` FK, `qty` | Unik (`menu_item_id`, `ingredient_id`); `qty > 0` |
| `play_tables` | `id`, `code`, `type`, `tax_category`, `relay_id`, `active`, `version`, `deleted_at` | `code` unik |
| `rate_plans` | `id`, `name`, `table_type`, `day_type`, `start_time`, `end_time`, `price_per_hour`, `version`, `deleted_at` | `price_per_hour ≥ 0`; cakupan jam tanpa celah dan tanpa tumpang tindih dicek aplikasi |

**Transaksi**

| Tabel | Kolom | Batasan dan indeks |
| --- | --- | --- |
| `shifts` | `id`, `user_id` FK, `device_id` FK, `opened_at`, `closed_at`, `opening_cash`, `closing_cash`, `close_note` | `closed_at ≥ opened_at`; satu shift terbuka per perangkat (partial unique index `WHERE closed_at IS NULL`); catatan wajib bila selisih > ambang |
| `orders` | `id`, `shift_id` FK, `device_id` FK, `type`, dine\_in\_table, `status`, `subtotal`, `discount`, `discount_reason`, `service`, `tax`, `total`, `tax_breakdown` jsonb, `void_reason`, `voided_at`, `voided_by`, receipt\_token, `created_at`, `paid_at`, `synced_at`, `version` | `discount ≤ subtotal`; `total = subtotal − discount + service + tax`; `discount > 0` → alasan wajib; `status = void` → alasan wajib; receipt\_token unik; indeks `created_at`, `shift_id`, `status` |
| `order_items` | `id`, `order_id` FK, `menu_item_id` FK, `name_snapshot`, `tax_category`, `qty`, `unit_price`, `unit_cost`, `status`, `void_reason` | `qty > 0`; item batal wajib alasan; `unit_cost` diisi server |
| `payments` | `id`, `order_id` FK, `shift_id` FK, `method`, `amount`, tendered, `reference`, `created_at` | `amount > 0`; tendered boleh kosong, bila diisi ≥ amount; jumlah amount per pesanan lunas = total (dicek aplikasi); indeks `shift_id` untuk rekonsiliasi kas |
| `table_sessions` | `id`, `table_id` FK, `order_id` FK, `tax_category`, `started_at`, `ended_at`, `amount`, `rate_breakdown` jsonb | Satu sesi berjalan per meja (partial unique index `WHERE ended_at IS NULL`); `ended_at ≥ started_at` |
| `stock_movements` | `id`, `ingredient_id` FK, `order_id` FK opsional, `user_id` FK, `type`, `qty` (bertanda), `unit_cost_per_1000`, `note`, `created_at` | Pembelian dan pengembalian positif, penjualan dan waste negatif, koreksi ≠ 0; pembelian wajib harga; penjualan dan pengembalian wajib `order_id`; indeks (`ingredient_id`, `created_at`) |

**Audit dan sinkronisasi**

| Tabel | Kolom | Batasan dan indeks |
| --- | --- | --- |
| `activity_logs` | `id`, `user_id`, `approver_user_id`, `action`, `entity`, `entity_id`, `payload` jsonb, `created_at` | Hanya tambah (tanpa hak `UPDATE`/`DELETE`); indeks (`entity`, `entity_id`) dan `created_at` |
| `sync_mutations` | Lihat 2.6 | `mutation_id` PK; unik (`device_id`, `seq`); hanya tambah |

### 7.3 Logika bersama di paket `shared`

Semua perhitungan dan aturan ditulis sebagai fungsi murni tanpa akses database, dipakai kasir (offline) dan server.

| Modul | Isi | Acuan |
| --- | --- | --- |
| `money` | Rupiah bulat, basis poin, pembulatan, format Rp | PRD 8 |
| `rate` | `calculateSessionCharge`: tarif per menit, hari operasional, libur, pembulatan, minimum, menit tambahan dan menit setelah jam tutup memakai tarif menit terakhir | PRD 8.1 |
| `order` | `calculateOrderTotals` dengan banyak kategori pajak (7.4) dan `settlePayments` | PRD 8.2, 8.6 |
| `state` | Tabel transisi pesanan, sesi, shift | TDD 3 |
| `auth` | `can(role, action)`, penurunan verifier dan kunci bukti PIN | PRD 10, TDD 6 |
| `receipt` | `ReceiptModel` untuk pratinjau layar dan ESC/POS | TDD 8.3 |
| `schemas` | Skema Zod perintah sinkronisasi dan request API | TDD 2, 4 |

### 7.4 Total pesanan dengan banyak kategori pajak

1. Kelompokkan baris aktif (item dan sesi meja) per kategori pajak; hitung subtotal tiap kategori.
2. Alokasikan diskon secara proporsional ke tiap kategori, dibulatkan ke bawah, lalu sisa rupiahnya dibagikan ke kategori dengan pecahan terbesar (metode sisa terbesar). Jumlah alokasi selalu sama persis dengan diskon.
3. Untuk tiap kategori: dasar = subtotal − diskon teralokasi; service = round(dasar × service%); PBJT = round((dasar + service) × tarif kategori).
4. Total pesanan = jumlah (dasar + service + PBJT) semua kategori; rinciannya disimpan di `tax_breakdown`.

**Kasus uji wajib, tarif:** satu paket tarif; melewati batas siang ke malam; lewat tengah malam tetap hari operasional sebelumnya; akhir pekan; hari libur; detik dibulatkan ke menit; pembulatan 15 menit; durasi minimum; pembulatan di dekat jam tutup memakai tarif menit terakhir; pembulatan saat melewati batas tarif; durasi nol; paket khusus mengalahkan paket “semua hari”; jumlah rincian = total; mulai di luar jam buka ditolak; menit setelah jam tutup memakai tarif menit terakhir; tarif tumpang tindih ditolak; jam selesai sebelum mulai ditolak.

**Kasus uji wajib, total:** satu kategori; dua kategori tarif sama; dua kategori tarif berbeda; diskon yang tidak habis dibagi; diskon = subtotal; diskon melebihi subtotal ditolak; tarif 0%; pesanan hanya sesi meja; item batal tidak ikut dihitung dan dialokasi; harga pecahan ditolak; pembayaran campuran dan kembalian.

### 7.5 Seed demo

Seed deterministik (angka acak dari seed tetap) untuk outlet fiktif Coffee & Cue Makassar: 12 menu, 19 bahan, 8 meja (6 reguler, 2 VIP), 6 paket tarif, 5 pengguna, 90 hari transaksi dengan jam ramai, tren naik, akhir pekan lebih ramai, sesekali item batal, diskon, waste, stok opname, dan selisih kas. Skrip `db:verify` menjalankan migrasi dan seed di PostgreSQL tertanam (PGlite), lalu memeriksa: pembayaran = total setiap pesanan lunas; subtotal = item aktif + sesi meja; sesi tidak bertumpuk di meja yang sama; saldo stok akhir seed tidak negatif; biaya sesi = rinciannya.

## 8. Realtime, antrean job, dan perangkat keras

Realtime hanya mempercepat tampilan; kebenaran data tetap datang dari push dan pull. Bila WebSocket putus, aplikasi tetap benar, hanya sedikit lebih lambat menyegarkan.

### 8.1 WebSocket `/api/v1/ws`

- Klien terhubung dengan token yang sama (kasir: `accessToken`; admin: cookie sesi), lalu otomatis bergabung ke kanal outlet.
- Server mengirim event **setelah** transaksi database berhasil (memakai pg\_notify di dalam transaksi; PostgreSQL baru mengirimkannya setelah commit, jadi tidak perlu tabel outbox tambahan), sehingga tidak ada event untuk data yang batal disimpan.

| Event | Kapan | Isi |
| --- | --- | --- |
| `table.updated` | Sesi dimulai, selesai, atau pindah | `tableId`, `sessionId`, `startedAt`, status |
| `order.updated` | Pesanan berubah atau dibayar | `orderId`, `status`, `total`, `version` |
| `master.changed` | Data master diubah admin | `version` terbaru, sebagai pemicu pull |
| `sync.status` | Perangkat lain tersinkron atau tertinggal | `deviceId`, `pendingCount`, `lastSeenAt` |

- Klien yang tersambung ulang tidak memutar ulang event yang terlewat, melainkan langsung menjalankan pull.
- Durasi sesi meja di layar dihitung di klien dari `startedAt` + `clockSkewMs`, diperbarui tiap detik tanpa lalu lintas jaringan.

### 8.2 Antrean job (Redis + BullMQ)

| Job | Pemicu | Ulang bila gagal |
| --- | --- | --- |
| `report.dailyDigest` | Setiap hari 06.05 WITA: menyusun ringkasan hari operasional sebelumnya untuk dashboard (pengiriman WhatsApp di tahap 2) | 3 kali |
| `export.generate` | Permintaan ekspor CSV/PDF besar | 2 kali |
| `stock.lowStockCheck` | Setelah sinkronisasi yang mengubah stok | Tidak |
| `demo.reset` | Setiap hari 03.00 WITA, hanya di lingkungan demo | 3 kali |
| `notify.send` (tahap 2) | Notifikasi WhatsApp/email | 5 kali, jeda bertingkat |
| `iot.tableLight` (tahap 3) | Sesi meja dimulai/selesai | 3 kali; status terakhir tetap disimpan |

Job tidak boleh dibutuhkan untuk kebenaran transaksi. Bila Redis mati, kasir tetap bisa menyinkronkan; hanya laporan harian dan notifikasi yang tertunda.

### 8.3 Printer thermal

- Struk dibentuk sekali di paket `shared` sebagai model data (`ReceiptModel`), lalu dirender ke dua keluaran: HTML untuk pratinjau layar dan perintah ESC/POS untuk printer.
- Adaptor cetak: `ScreenPreview` (M1, karena perangkat belum ada), `QzTrayPrinter` (PC Windows), `NetworkPrinter` (tablet ke printer LAN/WiFi lewat jembatan lokal).
- Lebar 58 mm = 32 karakter, 80 mm = 48 karakter; diatur di pengaturan.
- Nomor pesanan di struk adalah 8 karakter awal UUID pesanan, sama saat online maupun offline, sehingga tidak butuh penomoran dari server. Struk yang dicetak saat offline juga memuat tanda “belum tersinkron”.

### 8.4 Antarmuka untuk tahap berikutnya

Tiga antarmuka dibuat sekarang dengan implementasi tiruan, agar tahap 2–3 tidak mengubah alur inti: `PaymentProvider` (QRIS/DP), `Notifier` (WhatsApp/email), `TableLightController` (MQTT ke ESP32). Implementasi tiruan mencatat pemanggilan ke log, sehingga demo dan tes berjalan tanpa akun pihak ketiga.

## 9. Rencana pengujian

Setiap kebutuhan PRD harus ditunjuk oleh minimal satu tes, dengan ID kebutuhan ditulis di nama tes (`it("[TBL-07] memecah tagihan …")`). Skrip CI memeriksa bahwa setiap ID berprioritas W muncul di setidaknya satu tes.

### 9.1 Tingkat pengujian

| Tingkat | Alat | Cakupan | Target |
| --- | --- | --- | --- |
| Unit | Vitest | Paket `shared`: tarif, total, alokasi diskon, state machine, hak akses, model struk | ≥ 90% baris |
| Integrasi API | Vitest + PostgreSQL asli (Testcontainers) | Handler setiap jenis perintah, constraint database, laporan | Setiap perintah: kasus sukses + setiap kode error yang mungkin |
| Sinkronisasi | Vitest + simulator perangkat | Idempotensi, urutan, gagal sebagian, konflik dua perangkat | Lihat 9.3 |
| End-to-end | Playwright (Chromium, viewport tablet dan desktop) | 6 alur di PRD bagian 6, termasuk mode offline browser | Semua lolos di CI |
| Data demo | `db:verify` | Integritas seed 90 hari | 0 pelanggaran |
| Kinerja | k6 | `/sync/push` dan laporan 90 hari | p95 ≤ 300 ms; dashboard ≤ 2 d |
| Aksesibilitas | axe-core di Playwright, Lighthouse | Admin dan halaman publik | 0 pelanggaran serius; Lighthouse ≥ 90 |

### 9.2 Keterlacakan kebutuhan

| Kelompok PRD | Unit | Integrasi | E2E |
| --- | --- | --- | --- |
| POS-01 … POS-13 | Total, diskon, PIN lokal | Perintah `order.*`, `shift.*` | Alur 1, 2 |
| STK-01 … STK-10 | HPP rata-rata, konversi satuan | Pergerakan stok dari sinkronisasi, opname | Alur 5 |
| TBL-01 … TBL-09 | Tarif per menit (daftar kasus di 7.4) | `table.*`, partial unique index | Alur 3 |
| RPT-01 … RPT-08 | Batas hari operasional | Angka laporan vs seed yang diketahui | Alur 6 |
| USR, LOG | Matriks hak akses | 403 per peran, log tidak bisa diubah | Login per peran |
| SYN-01 … SYN-04 | — | Lihat 9.3 | Alur 4 |
| NFR-01 … NFR-18 | — | Kinerja, keamanan | Offline, aksesibilitas |

### 9.3 Skenario sinkronisasi wajib

1. Kirim batch yang sama dua kali → hasil kedua `duplicate`, data tidak berubah.
2. Putus koneksi setelah server menyimpan tetapi sebelum respons diterima → kirim ulang menghasilkan `duplicate`, tidak dobel.
3. Batch berisi perintah ke-3 yang ditolak → perintah 1–2 dan 4–5 diterapkan; yang merujuk perintah 3 ditolak `DEPENDENCY_REJECTED`.
4. Dua perangkat offline memulai meja yang sama → tepat satu `applied`, satu `TABLE_BUSY`.
5. Jam perangkat mundur 10 menit → waktu tersimpan dikoreksi, biaya sesi benar, peringatan muncul.
6. Offline 8 jam dengan 500 transaksi → semua masuk dalam urutan benar setelah online; saldo stok dan total sama dengan perhitungan referensi.
7. Harga menu diubah admin saat kasir offline → harga lama dipakai, log `sync.price_mismatch` tercatat.
8. Pengguna dinonaktifkan saat perangkat offline → perintah sebelum waktu nonaktif diterima, sesudahnya ditolak.
9. Dua push paralel dari perangkat yang sama → diproses berurutan, tidak ada perintah dobel atau terlompati.
10. Dua admin mengubah data master bersamaan saat pull berjalan → setelah pull berikutnya, perangkat memiliki kedua perubahan.
11. Jam perangkat diubah mundur 1 jam saat offline → waktu tersimpan tidak mundur, log sync.clock\_anomaly tercatat.
12. Perintah ditolak lalu dikirim ulang dari K9 setelah tarif diperbaiki → perintah baru applied, perintah lama tetap rejected.
13. Perintah dengan actorProof palsu atau milik pengguna lain → ditolak FORBIDDEN.

### 9.4 Gerbang CI

Setiap pull request menjalankan: typecheck, lint, unit, integrasi, sinkronisasi, `db:verify`, build, dan E2E. Satu langkah gagal = tidak boleh digabung. Kinerja dan Lighthouse dijalankan setiap malam dan menjelang rilis milestone.

## 10. Konfigurasi, deployment, dan observabilitas

Seluruh sistem berjalan di satu VPS dengan Docker Compose. Ada tiga lingkungan; demo publik memakai konfigurasi produksi dengan data demo dan reset malam.

| Lingkungan | Tempat | Data | Tujuan |
| --- | --- | --- | --- |
| `local` | Laptop pengembang | Seed demo | Pengembangan |
| `ci` | GitHub Actions | Seed + data tes | Gerbang pull request |
| `demo` | VPS publik | Seed demo, direset 03.00 WITA | Portofolio |

### 10.1 Layanan Docker Compose

| Layanan | Isi | Catatan |
| --- | --- | --- |
| `caddy` | Reverse proxy, HTTPS otomatis | Satu domain: `/` admin & publik, `/pos` kasir, `/api` API |
| `web` | Next.js | Build standalone |
| `pos` | File statis PWA | Disajikan Caddy; service worker dengan versi build |
| `api` | Hono (Node 22) | Juga mendengarkan pg\_notify untuk WebSocket dan menjalankan worker antrean |
| `postgres` | PostgreSQL 16 | Volume persisten; backup harian |
| `redis` | Redis 7 | Antrean job (BullMQ) |

### 10.2 Variabel lingkungan utama

`DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `AUTH_SECRET`, `APP_URL`, `SENTRY_DSN`, `DEMO_MODE=true|false`. Semua divalidasi Zod saat aplikasi mulai; nilai yang kurang membuat aplikasi berhenti dengan pesan jelas. Zona waktu, jam mulai hari operasional, dan aturan bisnis lain disimpan di tabel settings, bukan di variabel lingkungan, agar hanya ada satu sumber.

### 10.3 Migrasi dan rilis

1. Migrasi Drizzle dijalankan otomatis sebelum `api` mulai; migrasi harus kompatibel mundur satu versi (tambah kolom dulu, hapus belakangan).
2. Versi API dan versi PWA dicatat; kasir dengan versi lama tetap bisa push selama format perintah sama. Perubahan format perintah menaikkan versi protokol, dan server menolak protokol lama dengan pesan “perbarui aplikasi” setelah outbox kosong.
3. Service worker kasir memperbarui diri hanya saat tidak ada pesanan terbuka di layar.

### 10.4 Backup

`pg_dump` harian ke penyimpanan objek, disimpan 14 hari, dienkripsi. Uji pemulihan dijalankan sebelum setiap rilis milestone.

### 10.5 Observabilitas

- **Log** terstruktur JSON (pino) dengan `requestId`, `deviceId`, `userId`, `mutationId`.
- **Error** ke Sentry dari `web`, `pos`, dan `api`, dengan versi rilis dan ID perangkat.
- **Endpoint kesehatan** `/api/v1/health` (database, Redis, versi).
- **Metrik sinkronisasi** di layar A13 (Perangkat kasir): perangkat terakhir terlihat, jumlah perintah tertunda yang dilaporkan perangkat, jumlah perintah ditolak 24 jam terakhir.

## 11. Catatan keputusan arsitektur (ADR)

Setiap keputusan besar dicatat singkat di sini dan disalin ke folder `docs/adr/` di repo, satu file per keputusan. Keputusan baru tidak menghapus yang lama; keputusan yang berubah diberi status “digantikan oleh ADR-xx”.

| ID | Keputusan | Alternatif yang ditolak | Alasan | Status |
| --- | --- | --- | --- | --- |
| ADR-01 | Kasir offline-first dengan IndexedDB | Kasir online-only | Kasir tidak boleh berhenti karena internet; prinsip produk nomor 1 | Diterima |
| ADR-02 | Sinkronisasi berbasis log perintah per perangkat | Kirim snapshot pesanan utuh; CRDT | Pesanan berubah berkali-kali; log sekaligus audit; CRDT terlalu rumit untuk uang | Diterima |
| ADR-03 | Kasir hanya menulis lewat `/sync/push`, online maupun offline | Endpoint REST terpisah saat online | Satu jalur tulis = satu logika, perilaku online dan offline identik | Diterima |
| ADR-04 | Server menghitung ulang semua uang, waktu, dan HPP | Percaya angka dari kasir | Mencegah manipulasi dan galat perangkat; kasir hanya pratinjau | Diterima |
| ADR-05 | Uang sebagai bigint Rupiah, persen sebagai basis poin | `numeric`/float | Tanpa galat pembulatan; Rupiah tanpa pecahan | Diterima |
| ADR-06 | Stok sebagai buku besar pergerakan | Kolom saldo yang diubah langsung | Setiap selisih bisa dilacak; tidak pernah konflik saat sinkron | Diterima |
| ADR-07 | Tarif meja dihitung per menit dari jam lokal; menit tambahan dan menit setelah jam tutup memakai tarif menit terakhir | Tarif tunggal per sesi | Sesi yang melewati batas tarif atau jam tutup tetap ditagih benar dan rinciannya bisa dijelaskan | Diterima |
| ADR-08 | Pull memakai `version` dari sequence global | Cursor berbasis `updated_at` | Bersama advisory lock pada penulisan master, nomor version ter-commit berurutan sehingga tidak ada data terlewat; cursor waktu bisa melewatkan transaksi yang commit terlambat | Diterima |
| ADR-09 | Koreksi jam memakai perkiraan selisih jam saat perintah dibuat, ditambah pemeriksaan waktu tidak mundur | Percaya jam perangkat | Biaya meja tidak bergantung pada jam tablet yang salah | Diterima |
| ADR-10 | Pembayaran dicatat ke shift saat uang diterima; tutup shift tidak menunggu pesanan terbuka | Larang tutup shift selama ada pesanan terbuka (PRD 1.1) | Sesi biliar sering melewati pergantian shift | **Diterima (29 Nov 2026, PRD 1.2)** |
| ADR-11 | Pajak per kategori dengan alokasi diskon proporsional | Satu tarif pajak untuk semua | Makanan/minuman, biliar, dan karaoke bisa bertarif berbeda menurut Perda | Diterima |
| ADR-12 | Monorepo TypeScript, satu VPS dengan Docker Compose | Serverless; layanan terkelola per komponen | Biaya demo rendah, WebSocket dan worker butuh proses berjalan terus, satu perintah untuk menjalankan semua | Diterima |
| ADR-13 | Bukti PIN per perintah dengan kunci yang terpisah dari verifier login | Percaya actorUserId dari perangkat | Data yang tersimpan di perangkat tidak cukup untuk memalsukan perintah | Diterima |
| ADR-14 | Perintah yang ditolak dikirim ulang sebagai perintah baru (retryOf) | Menerapkan ulang mutationId yang sama | Idempotensi tetap mutlak: satu mutationId, satu hasil | Diterima |
| ADR-15 | Keranjang adalah draf lokal; perintah dibuat saat pesanan disimpan, dibayar, atau meja dimulai | Setiap ketukan di keranjang menjadi perintah | Koreksi sebelum disimpan tidak butuh alasan; log hanya berisi pembatalan sungguhan | Diterima |
