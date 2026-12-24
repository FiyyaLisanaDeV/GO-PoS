<div align="center">

<img src="src-tauri/icons/128x128.png" alt="GO PoS Logo" width="88" height="88" />

# GO PoS

**Aplikasi Kasir, Stok, Pembukuan & Pajak UMKM *Offline-First***  
*Windows Desktop • Android (HP/Tablet) • Web PWA*

<p>
  <a href="https://github.com/FiyyaLisanaDeV/GO-PoS/releases/tag/v2.6.2_Hotfix">
    <img alt="Native v2.6.2_Hotfix" src="https://img.shields.io/badge/Native-v2.6.2__Hotfix-134E3E?style=for-the-badge&logo=github" />
  </a>
  <a href="https://github.com/FiyyaLisanaDeV/GO-PoS/releases/latest">
    <img alt="Web Hot-Patch v2.6.3" src="https://img.shields.io/badge/Hot--Patch-v2.6.3-1F7A5A?style=for-the-badge&logo=github" />
  </a>
  <a href="https://github.com/FiyyaLisanaDeV/GO-PoS/actions/workflows/build-release.yml">
    <img alt="CI Build" src="https://img.shields.io/github/actions/workflow/status/FiyyaLisanaDeV/GO-PoS/build-release.yml?branch=main&style=for-the-badge&label=Build%20%26%20Tests&color=1F7A5A" />
  </a>
  <img alt="Tauri v2" src="https://img.shields.io/badge/Tauri-v2-24C8D8?style=for-the-badge&logo=tauri&logoColor=white" />
  <img alt="Tests 76 Passed" src="https://img.shields.io/badge/Tests-24%20Rust%20%2B%2052%20Web-1F7A5A?style=for-the-badge&logo=vitest&logoColor=white" />
</p>

</div>

---

## Tentang GO PoS

**GO PoS** adalah aplikasi kasir (*Point of Sale*) yang berjalan **100% offline** di perangkat toko (Windows & Android) dan tetap sinkron melalui **LAN Wi-Fi** tanpa bergantung pada internet. Dibangun dengan **Rust**, **SQLite WAL**, dan **Tauri v2**, GO PoS dirancang untuk toko ritel & grosir dengan fitur kasir cepat, stok multi-varian, anti-fraud, 10 laporan usaha, serta perhitungan pajak UMKM (PPh Final 0,5% & PPN).

---

## Unduh Aplikasi (`Native v2.6.2_Hotfix` + `Hot-Patch v2.6.3`)

Installer penuh tersedia di [**Release v2.6.2_Hotfix**](https://github.com/FiyyaLisanaDeV/GO-PoS/releases/tag/v2.6.2_Hotfix), sedangkan patch terbaru (`latest.json`) tersedia di [**Latest Release**](https://github.com/FiyyaLisanaDeV/GO-PoS/releases/latest):

| Perangkat | File Unduhan | Ukuran | Kegunaan |
| :--- | :--- | :---: | :--- |
| **Windows 10/11 (PC Kasir Utama)** | [**`GO-PoS-v2.6.2-Master-Setup.exe`**](https://github.com/FiyyaLisanaDeV/GO-PoS/releases/tag/v2.6.2_Hotfix) *(Direkomendasikan)* | 32,6 MB | **Fresh Install & Upgrade lengkap**: memasang GO PoS, VC++ & WebView2 Runtime, plus opsi **Server Sync LAN** & port `8080` |
| **Windows 10/11 (Standar)** | [**`GO.PoS_2.6.2_x64-setup.exe`**](https://github.com/FiyyaLisanaDeV/GO-PoS/releases/tag/v2.6.2_Hotfix) / `.msi` | 6,1 MB | Installer desktop standar & paket update native Windows |
| **Android 7.0+ (HP / Tablet)** | [**`app-universal-release.apk`**](https://github.com/FiyyaLisanaDeV/GO-PoS/releases/tag/v2.6.2_Hotfix) | 74,4 MB | Installer APK *signed* permanen (cetak thermal Bluetooth, PrintManager, & struk PNG WhatsApp) |
| **Web Hot-Patch (Terbaru)** | [**`web-patch-v2.6.3.zip`**](https://github.com/FiyyaLisanaDeV/GO-PoS/releases/latest) | ~1,5 MB | Paket patch ringan (diunduh & dipasang otomatis dari dalam aplikasi — bersih UI bagian bawah Android & Windows) |

---

## 1. Instruksi Fresh Install (Instalasi Baru)

### A. Di Windows (PC / Laptop Kasir)
1. Unduh **`GO-PoS-v2.6.2-Master-Setup.exe`** dari [GitHub Releases](https://github.com/FiyyaLisanaDeV/GO-PoS/releases/latest).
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

Mulai **`v2.6.2_Hotfix`**, pembaruan tidak perlu install ulang dan **tidak menghapus data transaksi maupun stok**. GO PoS memakai sistem **2 tingkat**:

- **Web Hot-Patch (~1,8 MB)**: untuk pembaruan antarmuka/laporan/validasi. Diunduh diam-diam di latar belakang dan diverifikasi SHA-256.
- **Update Native (10–45 MB)**: otomatis hanya jika ada perubahan mesin Rust atau migrasi database.

### Cara Memasang Patch di Aplikasi
> **Prasyarat**: Perangkat minimal harus sudah terpasang **`v2.6.2_Hotfix`**. Jika masih di **`v2.5.x` / `v2.6.0` / `v2.6.1`**: backup database (`.db`) dulu, lalu pasang installer **`v2.6.2_Hotfix`** menimpa versi lama (tanpa uninstall di Windows). Setelah di `v2.6.2_Hotfix`, update selanjutnya berjalan otomatis via Web Hot-Patch.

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

## Dokumentasi Lengkap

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
cargo test --workspace   # Jalankan test backend Rust (24 tests)
pnpm test:web            # Jalankan test frontend Vitest (52 tests)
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
