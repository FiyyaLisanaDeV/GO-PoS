<div align="center">

<img src="src-tauri/icons/128x128.png" alt="GO PoS Logo" width="96" height="96" />

# GO PoS

**Aplikasi Kasir, Manajemen Stok, Pembukuan, Anti-Fraud & Asisten Pajak UMKM Lintas Platform**  
*Offline-First • Android (APK) • Windows Desktop (Master Installer) • Web PWA*

<p>
  <a href="https://github.com/FiyyaLisanaDeV/GO-PoS/releases/latest">
    <img alt="Release v2.5.0" src="https://img.shields.io/badge/Release-v2.5.0-134E3E?style=for-the-badge&logo=github" />
  </a>
  <a href="https://github.com/FiyyaLisanaDeV/GO-PoS/actions/workflows/build-release.yml">
    <img alt="CI Build" src="https://img.shields.io/github/actions/workflow/status/FiyyaLisanaDeV/GO-PoS/build-release.yml?branch=main&style=for-the-badge&label=Build%20%26%20Tests&color=1F7A5A" />
  </a>
  <img alt="Rust Workspace" src="https://img.shields.io/badge/Rust-11%20Crates-DEA584?style=for-the-badge&logo=rust&logoColor=white" />
  <img alt="Tauri v2" src="https://img.shields.io/badge/Tauri-v2-24C8D8?style=for-the-badge&logo=tauri&logoColor=white" />
  <img alt="React 19" src="https://img.shields.io/badge/React-19%20%2B%20TS-61DAFB?style=for-the-badge&logo=react&logoColor=black" />
  <img alt="SQLite WAL" src="https://img.shields.io/badge/SQLite-WAL%20%2B%20FTS5-003B57?style=for-the-badge&logo=sqlite&logoColor=white" />
  <img alt="Tests 71 Passed" src="https://img.shields.io/badge/Tests-30%20Rust%20%2B%2041%20Web-1F7A5A?style=for-the-badge&logo=vitest&logoColor=white" />
</p>

<br />

<p>
  <a href="https://github.com/FiyyaLisanaDeV/GO-PoS/releases/latest">
    <img alt="Download Windows Master Installer" src="https://img.shields.io/badge/Download%20Windows-Master%20Setup%20(.exe)-0078D6?style=for-the-badge&logo=windows11&logoColor=white" height="36" />
  </a>
  &nbsp;
  <a href="https://github.com/FiyyaLisanaDeV/GO-PoS/releases/latest">
    <img alt="Download Android APK" src="https://img.shields.io/badge/Download%20Android-Signed%20APK%20(arm64)-3DDC84?style=for-the-badge&logo=android&logoColor=black" height="36" />
  </a>
</p>

</div>

---

## Unduh Aplikasi (`v2.5.0`)

Pilih installer sesuai perangkat toko Anda. Seluruh rilis tersedia secara permanen di halaman [**GitHub Releases**](https://github.com/FiyyaLisanaDeV/GO-PoS/releases/latest):

| Platform | Paket Unduhan | Ukuran | Keterangan |
| :--- | :--- | :---: | :--- |
| **Windows 10/11 (64-bit)** | [**`GO-PoS-v2.5.0-Master-Setup.exe`**](https://github.com/FiyyaLisanaDeV/GO-PoS/releases/latest) *(Direkomendasikan)* | ~33 MB | **All-in-One Master Installer**: memasang aplikasi **GO PoS**, otomatis cek & pasang **VC++ x64** & **WebView2 Runtime**, serta opsi **Server Sync LAN (`pos-sync-server.exe`)**, buka Firewall port `8080`, & Auto-Start |
| **Windows 10/11 (MSI)** | [**`GO-PoS-v2.5.0-x64.msi`**](https://github.com/FiyyaLisanaDeV/GO-PoS/releases/latest) | ~10 MB | Paket installer MSI standar (hanya aplikasi desktop, tanpa bundling LAN Sync Server) |
| **Android 7.0+ (ARM64)** | [**`GO-PoS-v2.5.0-arm64.apk`**](https://github.com/FiyyaLisanaDeV/GO-PoS/releases/latest) | ~40 MB | **Signed Release APK** — siap pasang di HP/tablet kasir, mendukung cetak thermal Bluetooth, Android PrintManager, dan kirim struk gambar PNG langsung ke WhatsApp |

> [!TIP]
> **Windows SmartScreen**: Jika muncul peringatan *"Windows protected your PC"* saat membuka installer pertama kali (karena aplikasi internal belum memakai sertifikat EV berbayar), klik **More info → Run anyway**.

---

## Tentang GO PoS

**GO PoS** adalah sistem *Point of Sale* (POS) *offline-first* yang dirancang khusus untuk operasional harian toko ritel & grosir. Antarmuka kasirnya ringkas, responsif, dan mengikuti standar **Material Design 3**, sementara mesin intinya dibangun di atas **Rust**, **SQLite WAL**, dan **Tauri v2** dengan keamanan tingkat lanjut, *audit hash-chain* anti-manipulasi, serta kepatuhan pajak UMKM Indonesia.

---

## Fitur Unggulan

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🛒 Kasir Cepat, Split Payment &amp; Struk WA</h3>
      <ul>
        <li>Pencarian instan via <strong>Nama Barang</strong>, <strong>Kode SKU (<code>BRG-001</code>)</strong>, <strong>Kamera Barcode</strong>, &amp; <strong>USB HID Scanner</strong>.</li>
        <li>Mendukung <strong>Tunai, QRIS, Transfer</strong>, <strong>Bayar Campuran (Split Payment)</strong>, <strong>Tunda Nota</strong>, &amp; <strong>Bon / Cicilan Piutang</strong> per pelanggan.</li>
        <li>Cetak thermal <strong>ESC/POS 58mm / 80mm</strong> (Bluetooth &amp; Android PrintManager) serta <strong>bagikan struk PNG via WhatsApp</strong>.</li>
        <li>Format angka konsisten <code>Rp. 1,000,000</code> (<code>tabular-nums</code>) dan mendukung qty desimal (mis. <code>0.5 kg</code>).</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>📦 Stok, Varian &amp; Blind Stock Opname</h3>
      <ul>
        <li>Dukungan penuh <strong>multi-varian</strong> (ukuran/warna/satuan berbeda) dengan proteksi &amp; sinkronisasi stok induk otomatis.</li>
        <li><strong>Harga Grosir Bertingkat</strong> otomatis per minimal pembelian (dukungan aturan khusus per varian &amp; validasi tier).</li>
        <li><strong>Blind Stock Opname</strong>: menyembunyikan angka komputer saat staf menghitung rak, aman lintas filter kategori.</li>
        <li><strong>Dynamic Costing Engine</strong> (khusus Owner): 3 model harga (<em>Markup %</em>, <em>Target Margin Bersih %</em>, <em>Nominal Tetap</em>) lengkap dengan <em>margin floor</em> anti-rugi.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🛡️ Anti-Fraud &amp; Audit Hash-Chain</h3>
      <ul>
        <li><strong>RBAC Ketat 6 Peran</strong> terpisah hingga level database SQLite (<code>PRAGMA query_only</code> untuk Keuangan, akun <code>DEV</code> terisolasi).</li>
        <li>Diskon kasir &gt; <strong>5%</strong> &amp; pembatalan nota otomatis meminta <strong>PIN Owner</strong> atau persetujuan jarak jauh.</li>
        <li><strong>Blind Shift Closing</strong> akurat dengan zona waktu lokal, split payment, DP, dan pelunasan piutang.</li>
        <li><strong>Immutable Audit Logs</strong> (SHA-256 Hash Chain) &amp; <strong>Log Center Diagnostik (<code>/logs</code>)</strong> khusus Developer dengan <strong>8 Backend Self-Tests</strong> &amp; deteksi otomatis <code>VISUAL_BACKEND_MISMATCH</code>.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3>📊 10 Laporan &amp; Asisten Pajak UMKM</h3>
      <ul>
        <li><strong>10 Laporan Usaha</strong>: Grafik, Laba Rugi (termasuk diskon item &amp; order), Detail Transaksi, Produk Terjual per Varian, Kasir &amp; Shift, Valuasi Stok, Kategori, Piutang Penuh, Pengeluaran, &amp; Metode Bayar Neto.</li>
        <li>Ekspor <strong>Excel (<code>.xlsx</code>)</strong> &amp; <strong>CSV</strong> aman dari <em>formula injection</em>.</li>
        <li><strong>PPh Final UMKM 0,5% (PP 55/2022)</strong> dengan bebas omzet Rp 500 Juta pertama WP Orang Pribadi.</li>
        <li><strong>PPN PMK 131/2024</strong>, rekap PPN Masukan, tombol <strong>Catat NTPN PPN</strong>, cetak Kertas Kerja SPT &amp; ekspor <strong>Coretax CSV</strong>.</li>
      </ul>
    </td>
  </tr>
</table>

---

## Matriks Hak Akses (6 Peran Sistem)

| Peran | Akses Utama | Batasan Keamanan |
| :--- | :--- | :--- |
| **Pemilik Toko (`OWNER`)** | Akses penuh operasional: modal, harga jual, costing, persetujuan PIN/jarak jauh, staf, pajak, backup `.db`, & *Mulai Toko Bersih* | Tidak melihat akun `DEV` maupun menu Log Center diagnostik |
| **Manajer (`MANAGER`)** | Kasir, produk, stok, grosir, pelanggan, pengeluaran, & laporan operasional | Tidak dapat melihat HPP, Laba Kotor/Bersih, Margin, Nilai Modal, atau menghapus nota permanen |
| **Kasir (`KASIR`)** | Buka/tutup shift, transaksi kasir, pelanggan, cetak struk/resi, & cicilan piutang | Tidak melihat harga modal/laba; diskon > 5% & void wajib izin Owner |
| **Staf Gudang (`ADMIN_STOK`)** | Tambah/ubah barang, restok, barang rusak, & *Blind Stock Opname* | *Zero-pricing*: tidak dapat melihat/mengubah harga modal & harga jual |
| **Keuangan (`ADMIN_KEUANGAN`)** | Lihat 10 laporan bisnis, riwayat transaksi, pengeluaran, shift, & pajak | *Read-Only* mutlak di UI maupun SQLite (`PRAGMA query_only`) |
| **Developer (`DEV`)** | Akses penuh + **Log Center (`/logs`)**, 8 Backend Self-Tests, live telemetry stream, & ekspor paket diagnostik | Terisolasi dari daftar staf toko (`listUsers`) |

---

## Panduan Singkat Go-Live Toko

1. **Login Awal Pemilik**: Pada instalasi baru, masuk sebagai Pemilik Toko (bawaan awal: username `owner`, sandi `owner123`, PIN `123456`).
2. **Amankan Kredensial**: Buka **Pengaturan → Ganti Password Akun Saya** dan **Kelola Akun Karyawan & PIN Toko** untuk mengganti sandi/PIN bawaan serta menambahkan akun Kasir & Staf Gudang.
3. **Mulai Toko Bersih**: Buka **Pengaturan → Cadangan Data → Mulai Toko Bersih (Hapus Data Contoh)** untuk menghapus seluruh data simulasi sebelum mulai melayani transaksi sungguhan.
4. **Printer & Sinkronisasi LAN**:
   - Hubungkan printer thermal 58mm/80mm di **Pengaturan → Printer** (pada Android 12+, tekan **Izinkan Bluetooth**).
   - Untuk multi-perangkat, jalankan **Server Sync LAN** di PC Utama lalu masukkan alamat `http://IP-PC-UTAMA:8080` & Token di Pengaturan HP Kasir.

---

## Dokumentasi Lengkap

- 📘 **[Panduan Pemilik & Operasional Toko](docs/PANDUAN_PEMILIK_DAN_OPERASIONAL_TOKO.md)** — Panduan penggunaan harian bagi Pemilik, Kasir, Staf Gudang, dan Keuangan.
- 🗺️ **[Peta Penuh Perutean, Tombol, Input, Fungsi & Business Logic](docs/FULL_SYSTEM_MAP.md)** — Katalog lengkap 24 rute, 17 halaman (236 tombol & 176 input), matriks RBAC 6 peran, rumus akuntansi/costing/pajak, dan peta test suite.
- 🚀 **[Roadmap SaaS, Sales Channel, GO Proyek RAB & GO GovProject](docs/SAAS_ROADMAP.md)** — Peta jalan strategis transformasi GO PoS menjadi ekosistem SaaS multi-vertikal, Sales Channel B2B, jembatan Toko Bangunan ↔ Arsitek/Desainer, serta kolaborasi pembiayaan proyek bersama PT BPR Bahteramas Kendari.
- 🏗️ **[Arsitektur & Keamanan Sistem](docs/ARSITEKTUR_DAN_KEAMANAN_SISTEM.md)** — Referensi teknis 11 crate Rust, skema SQLite WAL, dan mekanisme anti-fraud.

---

<details>
<summary><strong>🛠️ Arsitektur Proyek &amp; Panduan Developer (Klik untuk membuka)</strong></summary>

### Struktur Direktori

```text
POS/
├── apps/web/                     # Frontend React 19 + TypeScript + Vite 8 + Tailwind CSS v4
├── crates/                       # Rust Cargo Workspace (11 Crates)
│   ├── core_domain/              # RBAC 4 peran, JWT sesi, costing & pajak UMKM/PPN
│   ├── shared_audit/             # SHA-256 Hash Chain & detektor anomali
│   ├── infra_sqlite/             # Adapter SQLite terisolasi (RW vs RO) & anti-fraud
│   ├── module_sales/             # Shift tertutup, intersep diskon > 5%, & approval void
│   ├── module_stock/             # Mutasi stok beralasan wajib
│   ├── module_finance/           # Layanan laporan keuangan read-only
│   ├── module_owner/             # Persetujuan Owner & bulk reprice
│   ├── pos-core/                 # Harga grosir, HLC/ULID, & struk thermal ESC/POS
│   ├── pos-db/                   # Repositori SQLite WAL + FTS5, outbox, backup & Excel
│   └── pos-sync-server/          # Server sinkronisasi LAN (Axum + Bearer Token)
├── migrations/                   # Skema SQLite bertahap (0001 s.d. 0009 — termasuk Log Center)
├── src-tauri/                    # Shell native Tauri v2 (Android APK & Desktop)
├── installers/windows/           # Inno Setup Master Installer & PowerShell build script
├── scripts/                      # Script build & signing Android APK (build-android.sh)
└── docs/                         # Panduan Pemilik Toko & Arsitektur Teknis
```

### Perintah Pengembangan & Build

```bash
# 1. Instal dependensi frontend (Node.js >= 22.12 / v24 LTS + pnpm >= 9)
pnpm install

# 2. Jalankan seluruh test Rust (30 tests) & Web Logic/UI 17 halaman (41 tests)
cargo test --workspace
pnpm test:web
pnpm build:web

# 3. Jalankan mode pengembangan Web Offline-First
pnpm dev:web

# 4. Build Signed Android APK (macOS/Linux)
./scripts/build-android.sh

# 5. Build Windows Master Installer (PowerShell di Windows 10/11 + Inno Setup 6)
.\installers\windows\build-master-installer.ps1
```

</details>
