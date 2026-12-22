# ADR-13: Bukti PIN Kriptografis per Perintah (HMAC actorProof) Terpisah dari Verifier Login

- **Status:** Diterima
- **Tanggal:** 2026-11-28

## Konteks

Pada tablet kasir bersama yang dipakai bergantian oleh beberapa staf dalam mode offline, sekadar mengirim kolom `actorUserId` di JSON perintah tidak membuktikan bahwa staf atau manajer penyetuju benar-benar memasukkan PIN-nya.

## Keputusan

Memisahkan `pinVerifier` (hash satu arah `salt:pin` untuk membuka kunci layar lokal) dari `pinProofKey` yang diturunkan saat PIN diverifikasi untuk menandatangani setiap perintah (`HMAC-SHA256(pinProofKey, mutationId:seq:type:actorUserId)` sebagai `actorProof` dan `approverProof`).

## Alternatif yang Ditolak

Mempercayai `actorUserId` / `approverUserId` polos dari perangkat tanpa tanda tangan kriptografis.

## Konsekuensi

Server memverifikasi keaslian kasir maupun persetujuan PIN manajer (diskon > 10%, void pesanan lunas, paksa keluar perangkat) pada setiap mutasi, dan perintah dengan bukti palsu ditolak `403 FORBIDDEN`.
