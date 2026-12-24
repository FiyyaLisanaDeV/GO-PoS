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
| **`v2.6.4`** | 2026-12-24 | Full Build | **Fix fatal harga varian & grosir** (isolasi ketat `variant_id`, pagar `grosir < eceran`, sinkronisasi keranjang ↔ struk), **toggle proteksi stok 0** (konfirmasi 2 arah), **konfirmasi operasi penting** (stok, keranjang, checkout), & **fix Back virtual Android** |
| **`v2.6.3`** | 2026-12-24 | Full Build | Bersihkan layout bawah Android & Windows (hapus tombol bayar/scan/footer duplikat), fix Web Hot-Patch via Rust `fetch_update_manifest` (bebas CORS) & `reqwest 0.12` webpki-roots Android |
| **`v2.6.2_Hotfix`** | 2026-12-24 | Full Build | Permanent Android Release Keystore (upgrade menimpa tanpa uninstall), fix crash startup Windows updater tanpa `pubkey`, fix rollback 404 & Master Setup upgrade |
| **`v2.6.1`** | 2026-12-22 | Full Build | Sistem **Zero-Disruption Web Hot-Patch** (loopback server, SHA-256, watchdog auto-rollback) |
| **`v2.6.0`** | 2026-12-22 | Full Build | Fitur **In-App Update** & tampilan **Keterangan Pembaruan** untuk Windows & Android |
| **`v2.5.1`** | 2026-12-22 | Full Build | Paritas stok multi-varian, form varian *Single-Entry*, & fix margin struk thermal 58mm/80mm |
| **`v2.5.0`** | 2026-12-04 | Full Build | Rilis produksi **GO PoS**: Windows Master Installer, Android APK, 6-role RBAC, Log Center, & Pajak UMKM |

> Rincian lengkap setiap rilis, akar masalah, dan perbaikan teknis tersedia di [**CHANGELOG.md**](CHANGELOG.md).

---

## Dokumentasi Lengkap

- 📋 [**Riwayat Build, Perubahan & Perbaikan (CHANGELOG)**](CHANGELOG.md)
- ⚡ [**Panduan Install & Rilis Web Hot-Patch**](docs/PANDUAN_HOT_PATCH.md)
- 📘 [**Panduan Pemilik & Operasional Toko**](docs/PANDUAN_PEMILIK_DAN_OPERASIONAL_TOKO.md)
- 🗺️ [**Peta Lengkap Sistem (Rute, Tombol, & Business Logic)**](docs/FULL_SYSTEM_MAP.md)
- 🏗️ [**Arsitektur & Keamanan Sistem**](docs/ARSITEKTUR_DAN_KEAMANAN_SISTEM.md)
- 🚀 [**Roadmap SaaS & Ekosistem**](docs/SAAS_ROADMAP.md)

---

<details>
<summary><strong>🛠️ Panduan Developer, Build Lokal & Rilis CI/CD (Klik untuk membuka)</strong></summary>

### Perintah Pengembangan & Build
```bash
pnpm install             # Instal dependensi (Node >= 22 + pnpm >= 10)
cargo test --workspace   # Jalankan test backend Rust (22 tests)
pnpm test:web            # Jalankan test frontend Vitest (57 tests)
pnpm build:web           # Build frontend produksi (apps/web/dist)
pnpm dev:web             # Jalankan mode pengembangan web
./scripts/build-android.sh                      # Build Signed Android APK
.\installers\windows\build-master-installer.ps1 # Build Windows Master Installer
```

### Alur Rilis Otomatis
- **Rilis Penuh (Windows + Android + Web Patch)**: push tag `vX.Y.Z` → menjalankan `.github/workflows/build-release.yml`.
- **Rilis Web Hot-Patch Cepat (tanpa build native)**: jalankan `.github/workflows/publish-web-patch.yml` lewat tab **Actions** (`workflow_dispatch`) atau push tag `vX.Y.Z-patch`.
- **GitHub Secrets Opsional (Signing)**:
  - Windows: `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PUBLIC_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`
  - Android: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`

</details>
