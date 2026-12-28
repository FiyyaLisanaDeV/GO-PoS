# Changelog & Riwayat Build GO PoS

Seluruh riwayat rilis, hasil build (Windows Desktop, Android APK/AAB, Web Hot-Patch, & License Server), fitur baru, dan perbaikan bug GO PoS & GO UMKM tercatat di sini.

---

## `exp-umkm-2.7.0-1` — 2026-12-28 *(Experimental Android — GO UMKM & Centralized Account Management)*

### Fitur Utama Baru
- **Edisi Baru `GO UMKM` (`APP_EDITION=umkm`, `com.fiyya.goumkm.exp`, `goumkm://`)**:
  - Dirancang khusus untuk **Agen PPOB, Transaksi Tunai, dan Agen BRILink** dalam 1 outlet maupun multi-outlet, dapat dipasang berdampingan (*side-by-side*) dengan aplikasi GO PoS.
  - **Alur Operasional Lengkap**: Buka Kasir (modal awal multi-kantong), Dana Masuk (`PPOB_SALE`, `CASH_SALE`, `BRILINK_TRANSFER`, `BRILINK_TARIK_TUNAI` 3 mode admin, `KASBON_SETTLEMENT`), Dana Keluar & Mutasi Internal Antar-Kantong (laba Rp 0), Katalog PPOB/Barang + Tier Admin Otomatis, Rekap Harian/Mingguan/Bulanan (per merchant & konsolidasi semua merchant), Tutup Kasir rekonsiliasi saldo fisik, serta Target Laba & Transaksi.
  - **Metode Bayar & Foto Bukti Ber-Timestamp**: Tunai, **QRIS Statis Merchant** (modal layar penuh), **Transfer Rekening Bank Merchant Customizable** (+ tombol salin no. rek), Kasbon, dan **Lampiran Foto Bukti Transaksi Masuk ber-Watermark Timestamp** (kamera native Android `MainActivity.captureProofPhoto()` + galeri → watermark canvas permanen → IndexedDB lokal + sinkronisasi cloud).
- **Sync Engine Multi-Merchant & Multi-HP (`services/license-server/src/umkm_sync.rs` + `umkmSyncClient.ts`)**:
  - Saldo kantong selalu diturunkan dari **Append-Only Idempotent ULID Ledger** (`server_seq` monoton) sehingga 2+ HP yang bertransaksi bersamaan di 1 merchant selalu memiliki saldo 100% identik tanpa saling menimpa.
- **Centralized Account Management (`services/license-server/src/account_admin.rs` + `/admin`)**:
  - Hierarki role (`OWNER` / `SUPERVISOR` / `CASHIER` + penguncian `assigned_outlet_id`), kuota `max_outlets` & `max_devices`, serta `edition_id` & `admin_notes` (migrasi idempoten PostgreSQL & SQLite).
  - **Panel Admin Terpusat `/admin`**: search & filter lintas edisi/status, buat akun user baru, edit profil & kuota, grant/perpanjang lisensi langsung tanpa invoice manual, cabut sesi 1 HP, unbind HW-ID, pantau outlet UMKM, reset password admin, hapus akun permanen, lengkap dengan audit trail `security_events`.
  - **Manajemen Staf Mandiri oleh Owner (`/v1/auth/staff*`)** langsung dari menu Pengaturan `GO UMKM`.
- **Mekanisme Wajib Online Data Sync Awal & Anti-Bypass Offline (`OnlineProfileGate.tsx` + `cloudAuth.ts`)**:
  - Setiap pertama kali membuka aplikasi (*cold start*), wajib online untuk sinkronisasi profil, role, status lisensi (`GET /v1/auth/me`), dan delta data merchant terlebih dahulu.
  - Setelah lolos initial sync, ketahanan offline di tengah sesi hanya diizinkan untuk akun **Pro/Bisnis `ACTIVE`** yang lolos Ed25519 signed lease + cek anti-rollback jam perangkat.
- **CI/CD & Dockerfile**:
  - Modernisasi `.github/workflows/build-experimental.yml` (deteksi edisi otomatis dari tag `exp-<edition>-*`, `config/editions.json`, cache Gradle + Rust, output per edisi di VPS) dan perbaikan `COPY config ./config` di `services/license-server/Dockerfile`.

---

## `play-fnb-2.7.0-4` — 2026-12-26 *(Google Play Store AAB — Multi-Edition & Landing Page)*

- **Arsitektur Multi-Edisi Zero-Hardcoded (`config/editions.json`)**: `fnb`, `kelontong`, `retail`, `all` dengan tema warna CSS dinamis, ikon Android/web otomatis (`scripts/generate-edition-icons.py`), serta isolasi lisensi per **Hardware-ID + Edition**.
- **Kepatuhan Google Play 16 KB Page-Size & Signing**: Pin CameraX `1.4.2` & MLKit `17.3.0`, verifikasi `readelf -lW` pada seluruh `.so` 64-bit, Google Maven Mirror + cache Gradle/Rust di `build-playstore-aab.yml`.
- **Landing Page `fiyya.cloud`**: Penghapusan link APK sideload (*Coming Soon on Google Play*), perbaikan responsif mobile CSS, dan favicon baru filosofi **Fiyya & Lisa (`F+L`)**.

---

## `v2.7.0-rc.1` — 2026-12-25 *(Release Candidate — Pre-Release)*

### Fitur Utama Baru
- **EMVCo Static → Dynamic QRIS + Diskon Validasi Unik (0% Surcharge, Patuh BI)**:
  - Modul Rust (`crates/pos-core/src/qris.rs`) + mirror Web (`apps/web/src/services/qris/qrisEngine.ts`) dengan parser/serializer TLV ketat, urutan tag menaik, preservasi sub-tag `62` acquirer, batas transaksi BI Rp 1–Rp 10.000.000, CRC-16/CCITT-FALSE, dan render QR SVG Error Correction Level **M**.
  - Teruji langsung pada transaksi nyata **BCA → GoPay Merchant**.
  - Pengaturan QRIS Statis di **Pengaturan → Kelola Metode Bayar** (Scan Kamera, Upload Foto, Tempel String) + toggle opt-in **Diskon Validasi Unik (`-Rp 1` s/d `-Rp 99`)** yang tercatat otomatis pada `order_discount`.
- **Auto-Capture Konfirmasi Notifikasi QRIS Merchant (Android)**:
  - Native `QrisNotificationListenerService` + `NotificationManagerCompat` + pelacakan koneksi `onListenerConnected()`/`requestRebind()` dengan whitelist anti-spoofing resmi (`com.gojek.gopaymerchant`, GoFood Merchant, Shopee Partner, Livin' Merchant, BRImerchant, DANA, Merchant BCA).
  - Modal QRIS Dinamis Top-Layer (`ModalDialog`) dengan status 3-tahap anti-ambigu, **Live Mini Ticker**, mode **Auto-Simpan 2 detik** / **Konfirmasi 1-Tap**, dan **Log Capture Diagnostik** (Salin Log).
- **SaaS License Control Plane (`services/license-server`) & UI Langganan**:
  - Server Rust Axum + PostgreSQL 16 di VPS `https://exp.fiyya.cloud` (Caddy TLS 1.3): Trial 14 hari, paket Bulanan/Tahunan (`Pro` & `Bisnis`) + paket uji `test_sandbox` Rp 1.500, **Ed25519 Signed Offline Lease (14 hari)**, **Strict Online-Only Grace Period (token 30 menit)**, dan **Read-Only Soft-Lock** (patuh UU PDP).
  - **Panel Admin Web** (`https://exp.fiyya.cloud/admin`) dengan Login Username/Password + HttpOnly Secure Cookie + anti-brute-force, manajemen QRIS Statis dari browser, dan antrean Approve 1-klik.
  - Menu **Pengaturan → Langganan & Lisensi GO PoS** untuk pembayaran langganan langsung via QRIS Dinamis.

### Perbaikan
- **Perbaikan `[object Object]` pada Pembaruan Aplikasi (`appUpdater.ts`)**: `extractTauriErrorMessage()` mengurai objek `DomainError` Tauri dengan pesan ramah Indonesia + dukungan channel `VITE_UPDATE_MANIFEST_URL`.
- **Perbaikan Navigasi Tombol Back Android**: Menambahkan `onBack` pada sub-halaman *Ganti Password* & *Langganan & Lisensi* (`SettingsPage`), `registerBackHandler` pada sub-laporan (`ReportsPage`), serta promosi Top-Layer `<dialog>` pada `DynamicQrisModal`.
- **CI Release Guard**: Workflow `build-release.yml` otomatis menandai tag `*-rc*`/`*-beta*`/`*-alpha*` sebagai GitHub **Pre-Release** agar tidak menimpa `/releases/latest` pengguna produksi `v2.6.4`.

---

## `v2.6.4` — 2026-12-24 *(Full Build — Windows, Android, & Web Hot-Patch)*

### Perbaikan Kritis (Fatal Bug Fix)
- **Isolasi Harga Grosir & Varian (`pos-core`, `pos-db`, `format.ts`, `WholesalePage`, `CostingEnginePage`)**:
  - Memperbaiki bug fatal di mana aturan grosir tingkat produk (`variant_id = NULL`) bocor ke varian dengan satuan berbeda (mis. `tissu see u roll - bks` Rp 13.000 melompat menjadi Rp 108.000 milik satuan `dos` saat beli qty ≥ 5).
  - Query transaksi Rust (`crates/pos-db/src/transactions.rs`) & frontend (`resolveWholesalePrice`) kini menerapkan isolasi ketat `variant_id` (varian hanya mencocokkan aturan grosir miliknya sendiri).
  - Menambahkan pagar pengaman **`0 < wholesale_price < base_sell_price`** di `pos-core/src/pricing.rs`, `pos-db/src/catalog.rs`, `format.ts`, `WholesalePage.tsx`, dan `webOfflineTransport.ts` agar harga grosir tidak pernah menaikkan harga jual eceran.
  - `upsert_product` otomatis menyinkronkan harga & stok produk induk dari varian aktif serta membersihkan aturan grosir yatim `variant_id = NULL` pada produk multi-varian.
  - `WholesalePage` langsung memilih varian spesifik untuk produk multi-varian, menyediakan tombol 1-klik **"Bersihkan Aturan Lama"**, dan `CostingEnginePage` kini menyimpan aturan grosir otomatis per `variant_id`.
- **Sinkronisasi Harga Keranjang & Struk (`usePosStore.ts`, `CashierPage.tsx`)**:
  - Menambahkan `syncCartWithProducts` yang otomatis menyinkronkan harga item di keranjang aktif & nota tertunda (*Parked Cart*) setiap kali katalog dimuat ulang, sehingga harga di layar Kasir selalu identik dengan Struk.
  - Dropdown hasil pencarian Kasir kini menggunakan `formatProductPriceSummary` & `formatProductStockSummary` agar rentang harga dan stok per varian identik dengan menu Stok & Produk.
- **Perbaikan Tombol Back Virtual Android (`androidBack.ts`, `App.tsx`, `SettingsPage`, `ExpensesPage`, `StockPage`)**:
  - Bridge `window.__ariscaHandleAndroidBack` kini dipasang 1 kali dengan `useRef` (menghilangkan *race condition* saat tap Back cepat).
  - Mendukung sub-halaman internal (`SettingsPage` sub-menu → hub, `ExpensesPage` form → daftar, `StockPage` kartu stok → daftar) dan fallback ke beranda peran saat `navHistory` kosong di luar beranda (tidak lagi memicu dialog keluar palsu).

### Fitur Baru & Peningkatan UX
- **Toggle Proteksi Stok Kosong (0) dengan Konfirmasi 2 Arah (`SettingsPage`, `CashierPage`)**:
  - Di **Pengaturan → Aturan Stok & Penjualan Saat Stok Habis**, tersedia switch **"Barang dengan stok kosong/nol tidak dapat ditransaksikan"** dengan dialog konfirmasi saat diaktifkan maupun dimatikan.
  - Saat aktif (`allow_neg_stock = false`), barang `track_stock = true` dengan stok `0` ditandai badge merah **`Stok Kosong (0)`** di pencarian & pemilih varian, serta ditolak pada klik, scan barcode, penambahan qty (`+`/input), maupun pra-validasi checkout dengan notifikasi toast yang jelas.
- **Konfirmasi pada Operasi Penting (`ConfirmModal`, `StockPage`, `CashierPage`)**:
  - Konfirmasi sebelum menyimpan penyesuaian stok cepat maupun modal revisi stok (menampilkan proyeksi `stok lama → stok baru`).
  - Konfirmasi sebelum menghapus barang dari keranjang (tombol Trash & `-` saat qty `1`), mengosongkan keranjang (**Kosongkan** / `F9`), dan sebelum menyelesaikan transaksi kasir (pembayaran reguler, split payment, maupun **Catat Bon**).
- **CI Test Hardening (`appUpdater.test.tsx`)**:
  - Memperbaiki hardcoded versi uji `2.6.4` → `9.8.1` pada test Web Hot-Patch agar bump versi rilis berikutnya tidak mematahkan CI.

### Verifikasi Build
- Rust (`pos-core` + `pos-db`): **22/22 test lulus**
- Web (`@kasmini/web`): `tsc --noEmit` **0 error**, **57/57 unit test Vitest lulus**, `vite build` sukses.

---

## `v2.6.3` — 2026-12-24 *(Full Build — Actions Run `#51577833613`)*

### Perubahan & Perbaikan
- **Pembersihan Total Area Bawah Layar (Android & Windows Desktop)**:
  - Menghapus tombol ganda `Bayar Sekarang`, ringkasan keranjang bawah duplikat, tombol `Scan` duplikat, dan footer pintasan bawah di `CashierPage.tsx`; memindahkan rincian `Subtotal` / `Potongan Nota` / `PPN` ke dalam Modal Pembayaran.
  - Memindahkan tombol aksi melayang (`fixed bottom`) ke `PageHeader` `rightAction` atau tombol form inline di `ProductsPage`, `CustomersPage`, `ExpensesPage`, `SettingsPage`, `ProductFormPage`, dan `ShippingPage`.
- **Perbaikan Total Pipeline Web Hot-Patch**:
  - Menambahkan command Rust `fetch_update_manifest` untuk mengambil `latest.json` langsung dari sisi native (bebas blokir CORS GitHub Releases).
  - Menurunkan `reqwest` workspace ke `0.12` dengan `rustls-tls-webpki-roots` untuk mengatasi crash `rustls-platform-verifier` di Android.
  - Menggunakan port loopback deterministik (`17421..17430`), header `Cache-Control: no-store`, dan guard redirect startup di `AppShell.tsx`.

---

## `v2.6.2_Hotfix` — 2026-12-24 *(Full Build — Actions Run `#51565481571`)*

### Perbaikan Kritis Installer & Signing
- **Permanent Android Release Keystore**: Mengonfigurasi keystore rilis permanen di GitHub Secrets + `scripts/setup-android-signing.sh` + verifikasi `apksigner` di CI, mengatasi error `INSTALL_FAILED_UPDATE_INCOMPATIBLE` saat menimpa APK lama.
- **Perbaikan Startup Windows & Installer**:
  - Menjaga inisialisasi `tauri-plugin-updater` agar tidak crash saat `pubkey` kosong.
  - Memperbaiki error 404 pada rollback patch & URL Windows di `latest.json` (spasi vs titik, serta mencegah `Master-Setup` tertukar dengan NSIS updater).
  - Mengaktifkan `strip = true` pada `[profile.release]` dan kompresi `jniLibs` untuk memperkecil ukuran binary.
  - Memperbaiki logika upgrade in-place pada Windows Master Setup (Inno Setup).

---

## `v2.6.1` — 2026-12-22 *(Full Build — Actions Run `#51361986812`)*

### Fitur Baru
- **Zero-Disruption Web Hot-Patch (2-Tier Update)**:
  - Menambahkan `PatchManager` di `pos-db` & loopback HTTP server di `src-tauri` untuk memuat paket patch web (~1,5 MB) dengan verifikasi SHA-256 & anti Zip-Slip.
  - Watchdog auto-rollback otomatis jika patch gagal dimuat 2× berturut-turut, plus tombol Rollback manual di Pengaturan.
  - Workflow `.github/workflows/publish-web-patch.yml` & panduan `docs/PANDUAN_HOT_PATCH.md`.

---

## `v2.6.0` — 2026-12-22 *(Full Build — Actions Run `#51357718508`)*

### Fitur Baru
- **In-App Update & Keterangan Pembaruan**:
  - Halaman **Pengaturan → Pembaruan Aplikasi & Info Versi** dengan pemeriksaan versi otomatis dari `latest.json`, tampilan **Keterangan Pembaruan**, dan modal *What's New* pasca-update.

---

## `v2.5.1` — 2026-12-22 *(Full Build — Actions Run `#51355422923`)*

### Perubahan & Perbaikan
- **Paritas Stok Multi-Varian & Form Single-Entry**: Sinkronisasi `products.stock_qty` dengan `SUM(product_variants.stock_qty)`, audit riwayat stok per varian, dan form produk varian tunggal.
- **Perbaikan Struk Thermal 58mm/80mm**: Pembungkusan teks (`word-wrap`) anti-terpotong pada lebar 32/48 kolom.

---

## `v2.5.0` — 2026-12-04 *(Production Release)*

### Rilis Awal Produksi GO PoS
- Rebranding lengkap **GO PoS** (Windows Master Installer dengan WebView2/VC++/LAN Sync Server, Android APK, Web PWA).
- 6 peran RBAC terisolasi (`OWNER`, `MANAGER`, `KASIR`, `ADMIN_STOK`, `ADMIN_KEUANGAN`, `DEV`), **Log Center**, *Blind Shift Closing*, *Dynamic Costing Engine*, 10 laporan usaha, pajak UMKM (PPh Final 0,5% & PPN Coretax CSV), serta pintasan Windows Desktop (`Ctrl+K`, `Ctrl+B`, `F1`–`F10`).
