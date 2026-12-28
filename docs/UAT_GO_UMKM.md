# Panduan & Checklist UAT — `GO UMKM` Experimental (`exp-umkm-2.7.0-1`)

Dokumen ini menjadi acuan pengujian lapangan (*User Acceptance Testing*) bagi **Maintainer Utama** dan **Tester** pada aplikasi **`GO UMKM EXP`** (`com.fiyya.goumkm.exp`).

- **Unduhan APK:** `https://exp.fiyya.cloud/releases/exp/umkm/app-umkm-experimental.apk`
- **Panel Admin Terpusat:** `https://exp.fiyya.cloud/admin`
- **Package ID (side-by-side):** `com.fiyya.goumkm.exp` *(aman dipasang berdampingan dengan GO PoS)*

---

## Prasyarat Sebelum Memulai UAT (Fase 0)
Pastikan `license-server` di VPS `exp.fiyya.cloud` sudah di-rebuild dari branch `experimental`:
```bash
git pull origin experimental
cd deploy/vps-experimental
docker compose up -d --build license-server
```
Verifikasi cepat:
- `curl -s -o /dev/null -w "%{http_code}\n" https://exp.fiyya.cloud/v1/umkm/outlets` → harus **`401`** *(bukan `404`)*.
- Login ke `https://exp.fiyya.cloud/admin` → klik **Kelola** pada akun **Maintainer** (`bisnis_annual`, `umkm`, 20 outlet / 10 HP) & akun **Tester** (`pro_monthly`, `umkm`, 3 outlet / 3 HP).

---

## Matriks Kasus Uji (9 Modul — 27 Skenario)

| Modul | ID | Skenario Uji | Kriteria Lulus | PIC | Status |
| :--- | :--- | :--- | :--- | :---: | :---: |
| **Wajib Sync Awal & Offline Gate** | `UAT-01.1` | Buka aplikasi baru tanpa login | Terkunci di layar Masuk/Daftar Cloud | Maintainer | ☐ |
| | `UAT-01.2` | Cold-start dalam Mode Pesawat | Terkunci di layar **Sinkronisasi Data Awal Diperlukan** | Maintainer | ☐ |
| | `UAT-01.3` | Pro Aktif putus internet di tengah sesi | Tetap bisa input transaksi lokal + banner kuning Mode Pro Offline; otomatis sync saat online | Maintainer | ☐ |
| | `UAT-01.4` | Trial/Free putus internet di tengah sesi | Transaksi dikunci (tidak bisa unlimited offline) | Maintainer | ☐ |
| | `UAT-01.5` | Jam HP dimundurkan 1 hari saat offline | Aplikasi mengunci & wajib online sync | Maintainer | ☐ |
| | `UAT-01.6` | Blokir akun dari `/admin` | HP otomatis logout (`403`) saat sync | Maintainer | ☐ |
| **Account Management & Staf** | `UAT-02.1` | Filter & Kelola user di `/admin` | Tampil profil, kuota, lisensi, sesi HP, & outlet UMKM | Maintainer | ☐ |
| | `UAT-02.2` | Uji kuota `max_outlets` | Outlet melebihi kuota ditolak (`403`) | Maintainer | ☐ |
| | `UAT-02.3` | Staf `CASHIER` terkunci 1 outlet | Kasir hanya lihat Outlet 1; ditolak di Outlet 2 & Semua Merchant | Maintainer | ☐ |
| | `UAT-02.4` | Cabut sesi 1 HP dari `/admin` | HP target logout tanpa memutus HP lain | Maintainer | ☐ |
| **1. Buka Kasir** | `UAT-03.1` | Input modal awal 3 kantong | Kas Tunai, Rek BRILink, Deposit PPOB tampil akurat | Tester | ☐ |
| | `UAT-03.2` | Alert saldo minimum | Badge kuning muncul bila saldo < batas min | Tester | ☐ |
| **2. Dana Masuk** | `UAT-04.1` | PPOB via Tunai + SN 20 digit | Deposit terpotong modal, kas tambah harga jual, WA berisi SN | Tester | ☐ |
| | `UAT-04.2` | PPOB via **QRIS Statis** | Modal QRIS layar penuh tampil + saldo masuk kantong QRIS | Tester | ☐ |
| | `UAT-04.3` | Tunai via **Transfer Rekening Merchant** | Salin No. Rek berjalan & saldo masuk kantong rekening | Tester | ☐ |
| | `UAT-04.4` | **Kasbon** & Pelunasan | Tercatat di piutang, kas bertambah saat klik **Lunasi** | Tester | ☐ |
| **Foto Bukti Timestamp** | `UAT-05.1` | Kamera Native Android | Foto ber-watermark permanen (outlet, jam, nominal, metode, HP) | Tester | ☐ |
| | `UAT-05.2` | Galeri & Viewer di Rekap | Foto tersimpan & terbuka dari tombol **Bukti** | Tester | ☐ |
| **3. BRILink & Mutasi** | `UAT-06.1` | BRILink Transfer + Auto Tier | Biaya admin otomatis dari tier, laba = `admin - biayaBank` | Tester | ☐ |
| | `UAT-06.2` | BRILink Tarik Tunai (3 mode admin) | Ketiga mode (*Tunai*, *Transfer Sekalian*, *Potong Dalam*) laba & kas fisik akurat | Tester | ☐ |
| | `UAT-06.3` | Mutasi Antar-Kantong | Setor kas ke ATM / top-up deposit PPOB → **Laba = Rp 0** | Tester | ☐ |
| | `UAT-06.4` | Biaya Operasional Keluar | Kas berkurang & mengurangi laba bersih periode | Tester | ☐ |
| **5 & 6. Rekap & Tutup** | `UAT-07.1` | Rekap Harian/Mingguan/Bulanan & Target | Laba bersih terpisah dari volume masuk/keluar; progress target sesuai | Tester | ☐ |
| | `UAT-07.2` | Void Transaksi & Unduh CSV | Saldo kembali akurat & file CSV terunduh | Tester | ☐ |
| | `UAT-08.1` | Tutup Kasir Rekonsiliasi | Menampilkan status **PAS / KURANG / LEBIH** per kantong | Tester | ☐ |
| **Multi-Merchant & Multi-HP** | `UAT-09.1` | 2 HP transaksi bersamaan di 1 merchant | Saldo kedua HP **100% identik** + foto bukti dari HP 1 terbuka di HP 2 | Maintainer & Tester | ☐ |
| | `UAT-09.2` | Isolasi tenant & Rekap Semua Merchant | Data Maintainer & Tester terisolasi; rekap gabungan Owner akurat | Maintainer & Tester | ☐ |

---

## Template Laporan Bug untuk Tester (Kirim via WhatsApp)
```text
[BUG UAT GO UMKM]
ID Kasus Uji : (mis. UAT-05.1)
HP & Android : (mis. Samsung A15 / Android 14)
Langkah      : 1. ... 2. ... 3. ...
Hasil Nyata  : ...
Harapan      : ...
Lampiran     : (Screenshot / Foto)
```
