<div align="center">

<img src="src-tauri/icons/128x128.png" alt="GO PoS Logo" width="88" height="88" />

# GO PoS

**Aplikasi Kasir, Stok, Pembukuan & Pajak UMKM *Offline-First***  
*Windows Desktop • Android (HP/Tablet) • Web PWA*

<p>
  <a href="https://github.com/FiyyaLisanaDeV/GO-PoS/releases/latest">
    <img alt="Release v2.6.4" src="https://img.shields.io/badge/Release-v2.6.4-134E3E?style=for-the-badge&logo=github" />
  </a>
  <a href="https://github.com/FiyyaLisanaDeV/GO-PoS/actions/workflows/build-release.yml">
    <img alt="CI Build" src="https://img.shields.io/github/actions/workflow/status/FiyyaLisanaDeV/GO-PoS/build-release.yml?branch=main&style=for-the-badge&label=Build%20%26%20Tests&color=1F7A5A" />
  </a>
  <img alt="Tauri v2" src="https://img.shields.io/badge/Tauri-v2-24C8D8?style=for-the-badge&logo=tauri&logoColor=white" />
  <img alt="Tests 79 Passed" src="https://img.shields.io/badge/Tests-22%20Rust%20%2B%2057%20Web-1F7A5A?style=for-the-badge&logo=vitest&logoColor=white" />
</p>

</div>

---

## Tentang GO PoS

**GO PoS** adalah aplikasi kasir (*Point of Sale*) yang berjalan **100% offline** di perangkat toko (Windows & Android) dan tetap sinkron melalui **LAN Wi-Fi** tanpa bergantung pada internet. Dibangun dengan **Rust**, **SQLite WAL**, dan **Tauri v2**, GO PoS dirancang untuk toko ritel & grosir dengan fitur kasir cepat, stok multi-varian, anti-fraud, 10 laporan usaha, serta perhitungan pajak UMKM (PPh Final 0,5% & PPN).

---

## Unduh Aplikasi (`v2.6.4`)

Seluruh installer dan manifest pembaruan (`latest.json`) tersedia di [**GitHub Releases**](https://github.com/FiyyaLisanaDeV/GO-PoS/releases/latest):

| Perangkat | File Unduhan | Ukuran | Kegunaan |
| :--- | :--- | :---: | :--- |
| **Windows 10/11 (PC Kasir Utama)** | [**`GO-PoS-v2.6.4-Master-Setup.exe`**](https://github.com/FiyyaLisanaDeV/GO-PoS/releases/latest) *(Direkomendasikan)* | ~33 MB | **Fresh Install & Upgrade lengkap**: memasang GO PoS, VC++ & WebView2 Runtime, plus opsi **Server Sync LAN** & port `8080` |
| **Windows 10/11 (Standar)** | [**`GO.PoS_2.6.4_x64-setup.exe`**](https://github.com/FiyyaLisanaDeV/GO-PoS/releases/latest) / `.msi` | ~6 MB | Installer desktop standar & paket update native Windows |
| **Android 7.0+ (HP / Tablet)** | [**`app-universal-release.apk`**](https://github.com/FiyyaLisanaDeV/GO-PoS/releases/latest) | ~74 MB | Installer APK *signed* permanen (cetak thermal Bluetooth, PrintManager, & struk PNG WhatsApp) |
| **Web Hot-Patch** | [**`web-patch-v2.6.4.zip`**](https://github.com/FiyyaLisanaDeV/GO-PoS/releases/latest) | ~1,5 MB | Paket patch ringan (diunduh & dipasang otomatis dari dalam aplikasi) |

---

## 1. Instruksi Fresh Install (Instalasi Baru)

### A. Di Windows (PC / Laptop Kasir)
1. Unduh **`GO-PoS-v2.6.4-Master-Setup.exe`** dari [GitHub Releases](https://github.com/FiyyaLisanaDeV/GO-PoS/releases/latest).
2. Jalankan file installer. *(Jika muncul peringatan Windows SmartScreen, klik **More info → Run anyway**).*
3. Ikuti wizard hingga selesai. Centang **Server Sync LAN** jika PC ini akan menjadi server sinkronisasi untuk HP kasir lain.
4. Buka **GO PoS**, lalu login awal sebagai Pemilik:
   - **Username**: `owner` | **Password**: `owner123` | **PIN**: `123456`
5. Segera ganti password/PIN di **Pengaturan → Ganti Password / Kelola Karyawan**, lalu bersihkan data contoh lewat **Pengaturan → Cadangan Data → Mulai Toko Bersih**.

### B. Di Android (HP / Tablet Kasir)
1. Unduh **`app-universal-release.apk`** langsung di HP/tablet.
2. Buka file `.apk` tersebut, lalu izinkan **Install dari sumber tidak dikenal (*Unknown Sources*)** jika diminta.
3. Buka **GO PoS**:
   - **Jika dipakai mandiri (1 perangkat)**: login dengan akun bawaan `owner` / `owner123`, ganti sandi, lalu klik **Mulai Toko Bersih**.
   - **Jika terhubung ke PC Utama (LAN)**: masuk ke **Pengaturan → Sinkronisasi LAN**, isi alamat `http://IP-PC-UTAMA:8080` dan Token dari PC Utama.
4. Untuk printer Bluetooth thermal (58mm/80mm), atur di **Pengaturan → Printer** dan tekan **Izinkan Bluetooth**.

---

## 2. Instruksi Patch Install (Update Tanpa Mengganggu Kasir)

Mulai **`v2.6.3`**, pembaruan tidak perlu install ulang dan **tidak menghapus data transaksi maupun stok**. GO PoS memakai sistem **2 tingkat**:

- **Web Hot-Patch (~1,5 MB)**: untuk pembaruan antarmuka/laporan/validasi. Diunduh diam-diam oleh mesin Rust (bebas CORS) dan diverifikasi SHA-256.
- **Update Native (6–74 MB)**: otomatis hanya jika ada perubahan mesin Rust atau migrasi database *(seperti perbaikan engine harga varian & grosir pada **`v2.6.4`**)*.

### Cara Memasang Patch di Aplikasi
> **Prasyarat**: Karena **`v2.6.4`** menyertakan perbaikan engine harga Rust (`pos-core` & `pos-db`), perangkat `v2.6.3` dan `v2.6.2_Hotfix` cukup memasang installer **`v2.6.4`** langsung menimpa tanpa uninstall (data & stok aman). Jika masih di **`v2.5.x`**: backup database (`.db`) dulu sebelum upgrade ke **`v2.6.4`**. Setelah di `v2.6.4`, semua update frontend berikutnya berjalan otomatis via Web Hot-Patch.

1. **Otomatis (0 Gangguan)**:
   - Pastikan internet aktif dan opsi **Unduh Patch Ringan di Latar Belakang** menyala di **Pengaturan → Pembaruan Aplikasi & Info Versi** *(aktif bawaan)*.
   - Aplikasi otomatis mengunduh patch saat toko tetap melayani transaksi.
   - Setelah siap, patch terpasang melalui salah satu cara berikut:
     - **Tutup & buka ulang aplikasi** di akhir shift / keesokan pagi *(otomatis aktif)*.
     - Klik **"Terapkan Patch Sekarang"** yang muncul langsung setelah kasir **Tutup Shift** (< 2 detik).
     - Klik indikator **"Patch siap — Pasang"** di bagian bawah sidebar saat **keranjang kasir kosong**.
2. **Manual**:
   - Buka **Pengaturan → Pembaruan Aplikasi & Info Versi → Cek Pembaruan Sekarang**.
   - Baca **Keterangan Pembaruan**, lalu pilih **Unduh & Terapkan Saat Buka Ulang** atau **Terapkan Sekarang (< 2 dtk)**.

### Pengaman & Rollback
- **Proteksi Kasir**: Patch tidak bisa diterapkan paksa saat keranjang masih berisi transaksi (`cart > 0`), dan otomatis membuat cadangan database (`pre-update-*.db`).
- **Auto-Rollback**: Jika patch gagal dimuat **2x berturut-turut**, aplikasi otomatis kembali ke versi bawaan.
- **Rollback Manual**: Kapan saja dapat kembali ke versi awal melalui **Pengaturan → Kembalikan ke Versi Bawaan (Rollback)**.

> Panduan lengkap pemecahan masalah & cara merilis patch ada di [**docs/PANDUAN_HOT_PATCH.md**](docs/PANDUAN_HOT_PATCH.md).

---

## Ringkasan Fitur & Hak Akses

- **Kasir & Struk**: SKU/Barcode/USB Scanner, Tunai/QRIS/Transfer/Split Payment, Tunda Nota, Bon/Piutang pelanggan, cetak thermal 58mm/80mm anti-terpotong, & kirim struk PNG via WhatsApp.
- **Stok & Harga**: Multi-varian akurat per satuan, form *Single-Entry*, harga grosir bertingkat, *Blind Stock Opname*, & *Dynamic Costing Engine*.
- **Anti-Fraud & Pajak**: 6 peran akses terisolasi (`OWNER`, `MANAGER`, `KASIR`, `ADMIN_STOK`, `ADMIN_KEUANGAN`, `DEV`), izin PIN Owner untuk diskon > 5% & void, *Blind Shift Closing*, *Audit Hash-Chain* SHA-256, 10 laporan usaha (`.xlsx`/`.csv`), PPh Final UMKM 0,5%, & PPN Coretax CSV.

---

## Riwayat Build & Pembaruan

| Versi | Tanggal | Tipe Build | Ringkasan Perubahan & Perbaikan |
| :--- | :---: | :---: | :--- |
| **`exp-umkm-2.7.0-1`** | 2026-12-28 | Experimental Android | **Edisi Baru `GO UMKM`** (`com.fiyya.goumkm.exp`): kasir PPOB, Transaksi Tunai & Agen BRILink (3 mode admin), QRIS Statis, Rekening Bank Merchant, Foto Bukti Ber-Timestamp, Multi-Merchant & Multi-HP Sync, **Centralized Account Management** (`/admin` + Role Staf), & **Wajib Online Data Sync Awal** |
| **`play-fnb-2.7.0-4`** | 2026-12-26 | Play Store AAB | **Edisi `GO PoS F&B`** (`cloud.fiyya.gopos.fnb`) — Play Store 16 KB page-size compliant, multi-edisi registry (`config/editions.json`), Hardware-ID + Edition isolation, & landing page `fiyya.cloud` |
| **`v2.6.4`** | 2026-12-24 | Full Build | **Fix fatal harga varian & grosir** (isolasi ketat `variant_id`, pagar `grosir < eceran`, sinkronisasi keranjang ↔ struk), **toggle proteksi stok 0** (konfirmasi 2 arah), **konfirmasi operasi penting** (stok, keranjang, checkout), & **fix Back virtual Android** |
| **`v2.6.3`** | 2026-12-24 | Full Build | Bersihkan layout bawah Android & Windows (hapus tombol bayar/scan/footer duplikat), fix Web Hot-Patch via Rust `fetch_update_manifest` (bebas CORS) & `reqwest 0.12` webpki-roots Android |
| **`v2.6.2_Hotfix`** | 2026-12-24 | Full Build | Permanent Android Release Keystore (upgrade menimpa tanpa uninstall), fix crash startup Windows updater tanpa `pubkey`, fix rollback 404 & Master Setup upgrade |
| **`v2.6.1`** | 2026-12-22 | Full Build | Sistem **Zero-Disruption Web Hot-Patch** (loopback server, SHA-256, watchdog auto-rollback) |
| **`v2.6.0`** | 2026-12-22 | Full Build | Fitur **In-App Update** & tampilan **Keterangan Pembaruan** untuk Windows & Android |
| **`v2.5.1`** | 2026-12-22 | Full Build | Paritas stok multi-varian, form varian *Single-Entry*, & fix margin struk thermal 58mm/80mm |
| **`v2.5.0`** | 2026-12-04 | Full Build | Rilis produksi **GO PoS**: Windows Master Installer, Android APK, 6-role RBAC, Log Center, & Pajak UMKM |

> Rincian lengkap setiap rilis, akar masalah, dan perbaikan teknis tersedia di [**CHANGELOG.md**](CHANGELOG.md).

---

## Edisi Aplikasi (`config/editions.json` — Zero Hardcoded Data)

| Edisi (`APP_EDITION`) | Nama Aplikasi | Play Store Package | Experimental Package | Fokus Operasional |
| :--- | :--- | :--- | :--- | :--- |
| **`fnb`** | **GO PoS F&B** | `cloud.fiyya.gopos.fnb` | `com.fiyya.gopos.exp.fnb` | Kafe, Resto, PB1, Service Charge, Stiker Gelas & BOM Dapur |
| **`kelontong`** | **GO PoS Kelontong** | `cloud.fiyya.gopos.kelontong` | `com.fiyya.gopos.exp.kelontong` | Warung Sembako, Harga Grosir Bertingkat & Kasbon Harian |
| **`retail`** | **GO PoS Retail** | `cloud.fiyya.gopos.retail` | `com.fiyya.gopos.exp.retail` | Minimarket, Multi-Varian, PPN, Ekspedisi & Audit Fraud |
| **`umkm`** | **GO UMKM** | `cloud.fiyya.goumkm` | `com.fiyya.goumkm.exp` | Agen PPOB, Transaksi Tunai & BRILink, QRIS Statis, Multi-Merchant & Multi-HP Sync |
| **`all`** | **GO PoS** | `cloud.fiyya.gopos` | `com.ariscaplastik.kasmini.pos.exp` | Edisi lengkap gabungan semua vertikal |

---

## Dokumentasi Lengkap

- 📋 [**Riwayat Build, Perubahan & Perbaikan (CHANGELOG)**](CHANGELOG.md)
- 🔌 [**Referensi REST API & Control Plane (`license-server`)**](docs/API_REFERENCE.md)
- ⚡ [**Panduan Install & Rilis Web Hot-Patch**](docs/PANDUAN_HOT_PATCH.md)
- 📘 [**Panduan Pemilik & Operasional Toko (GO PoS & GO UMKM)**](docs/PANDUAN_PEMILIK_DAN_OPERASIONAL_TOKO.md)
- 🗺️ [**Peta Lengkap Sistem (Rute, Tombol, & Business Logic)**](docs/FULL_SYSTEM_MAP.md)
- 🏗️ [**Arsitektur & Keamanan Sistem**](docs/ARSITEKTUR_DAN_KEAMANAN_SISTEM.md)
- 🚀 [**Roadmap SaaS & Ekosistem**](docs/SAAS_ROADMAP.md)
- 🖥️ [**Panduan Deploy VPS Experimental (`exp.fiyya.cloud`)**](deploy/vps-experimental/README.md)

---

<details>
<summary><strong>🛠️ Panduan Developer, Build Lokal & Rilis CI/CD (Klik untuk membuka)</strong></summary>

### Perintah Pengembangan & Build
```bash
pnpm install                                              # Instal dependensi (Node >= 22 + pnpm >= 10)
cargo test -p pos-core -p pos-db -p license-server        # Jalankan test backend Rust (39 tests)
pnpm test:web                                             # Jalankan test frontend Vitest (86 tests)
VITE_APP_EDITION=umkm VITE_APP_CHANNEL=experimental pnpm build:web # Build frontend GO UMKM Experimental
VITE_APP_EDITION=fnb VITE_DISTRIBUTION_CHANNEL=playstore pnpm build:web # Build frontend F&B Play Store
python3 scripts/generate-edition-icons.py                 # Generate logo web & mipmap Android semua edisi
./scripts/build-android.sh                                # Build Signed Android APK
.\installers\windows\build-master-installer.ps1           # Build Windows Master Installer
```

### Alur Rilis Otomatis (GitHub Actions)
- **Experimental Android Multi-Edisi (termasuk `GO UMKM`)**: push tag `exp-umkm-X.Y.Z-N` (atau `exp-fnb-*`, `exp-kelontong-*`, `exp-retail-*`) → `.github/workflows/build-experimental.yml` (upload ke VPS `/srv/gopos-releases/exp/<edition>/`, GitHub Artifact, & Pre-Release).
- **Play Store AAB (16 KB Page-Size Compliant)**: push tag `play-fnb-X.Y.Z-N` (atau `workflow_dispatch` pilih edisi) → `.github/workflows/build-playstore-aab.yml`.
- **Rilis Penuh (Windows + Android + Web Patch)**: push tag `vX.Y.Z` → `.github/workflows/build-release.yml`.
- **Landing Page (`fiyya.cloud`)**: push ke `deploy/vps-experimental/landing/**` → `.github/workflows/deploy-vps-landing.yml`.
- **Rilis Web Hot-Patch Cepat (tanpa build native)**: `.github/workflows/publish-web-patch.yml` (`workflow_dispatch` atau tag `vX.Y.Z-patch`).

</details>
