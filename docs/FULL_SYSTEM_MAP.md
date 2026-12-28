# GO PoS (`v2.5.0`) — Dokumentasi Penuh Perutean, Fungsi, Input, Tombol & Business Logic

Dokumen ini adalah peta teknis menyeluruh (*single source of truth*) yang mendokumentasikan seluruh rute aplikasi, matriks izin 6 role, katalog tombol dan input pada 17 halaman fitur, pemetaan handler fungsi ke API/IPC backend (`posApi`, `enterpriseApi`, `taxApi`, Tauri/SQLite), serta spesifikasi matematis seluruh business logic di **GO PoS**.

---

## 1. Peta Perutean & Navigasi (`App.tsx` & `AppShell.tsx`)

Aplikasi menggunakan `HashRouter` (agar kompatibel dengan Tauri WebView Android & Windows) dengan lazy-loading untuk modul sekunder.

### 1.1 Tabel Lengkap Rute & Proteksi `GuardedRoute`

| Route Path | Halaman / Komponen | Permission (`GuardedRoute`) | Role yang Diizinkan | Catatan |
| :--- | :--- | :--- | :--- | :--- |
| `/login` | `LoginPage` | Publik (belum login) | Semua | Mode Username/Password & Quick PIN |
| `/` | `DashboardPage` | Autentikasi saja | Semua role login | KPI profit hanya tampil jika `view_profit` |
| `/cashier` | `CashierPage` | `checkout` | `OWNER`, `MANAGER`, `KASIR`, `DEV` | 1-kolom HP, 2-pane split desktop (`xl`) |
| `/products` | `ProductsPage` | `manage_products` | `OWNER`, `MANAGER`, `ADMIN_STOK`, `DEV` | Tab Produk, Kategori, Favorit |
| `/products/new` | `ProductFormPage` | `manage_products` | `OWNER`, `MANAGER`, `ADMIN_STOK`, `DEV` | Form tambah barang & varian |
| `/products/:id/edit` | `ProductFormPage` | `manage_products` | `OWNER`, `MANAGER`, `ADMIN_STOK`, `DEV` | Edit barang (harga dikunci utk `ADMIN_STOK`) |
| `/stock` | `StockPage` | `manage_stock` | `OWNER`, `MANAGER`, `ADMIN_STOK`, `DEV` | Tab Daftar & Stok, Blind Opname, Riwayat |
| `/wholesale` | `WholesalePage` | `manage_wholesale` | `OWNER`, `MANAGER`, `DEV` | Atur tier grosir per induk atau per varian |
| `/transactions` | `TransactionsPage` | `checkout` \| `finance_readonly` \| `view_reports` | `OWNER`, `MANAGER`, `KASIR`, `ADMIN_KEUANGAN`, `DEV` | Riwayat nota, pelunasan bon, void, hapus |
| `/expenses` | `ExpensesPage` | `manage_expenses` \| `finance_readonly` | `OWNER`, `MANAGER`, `ADMIN_KEUANGAN` (RO), `DEV` | Catatan pengeluaran & status fiskal |
| `/customers` | `CustomersPage` | `manage_customers` | `OWNER`, `MANAGER`, `KASIR`, `DEV` | Data pelanggan & riwayat piutang penuh |
| `/shipping` | `ShippingPage` | `print_shipping_label` | `OWNER`, `MANAGER`, `KASIR`, `DEV` | Generator AWB & cetak label resi |
| `/reports` | `ReportsPage` | `view_reports` \| `finance_readonly` | `OWNER`, `MANAGER`, `ADMIN_KEUANGAN`, `DEV` | 10 tampilan laporan & ekspor CSV/Excel |
| `/tax` | `TaxAssistantPage` | `view_reports` \| `finance_readonly` | `OWNER`, `MANAGER`, `ADMIN_KEUANGAN` (RO), `DEV` | PP 55/2022 UMKM, PMK 131/2024 PPN & NTPN |
| `/costing` | `CostingEnginePage` | `manage_costing` \| `manage_pricing` | `OWNER`, `DEV` | Harga modal/jual & patokan untung otomatis |
| `/fraud-audit` | `FraudAuditPage` | `view_audit_fraud` \| `finance_readonly` | `OWNER`, `ADMIN_KEUANGAN` (RO), `DEV` | Persetujuan diskon, SHA-256 audit, shift |
| `/logs` | `LogCenterPage` | `view_diagnostics` | **`DEV` saja** | Telemetri, deteksi mismatch & 8 self-test |
| `/settings` | `SettingsPage` | `manage_settings` | `OWNER`, `DEV` | Hub pengaturan toko, stok, struk, printer, backup |
| `/settings/staff`, `/staff`, `/security` | `SettingsPage(staff)` | `manage_users` | `OWNER`, `DEV` | Manajemen akun staf & override izin |
| `/settings/payment-methods`, `/payment-methods` | `SettingsPage(metode)` | `manage_settings` | `OWNER`, `DEV` | Kelola metode pembayaran (Cash/QRIS/Transfer) |
| `/settings/password`, `/change-password` | `SettingsPage(password)` | Autentikasi saja | Semua role login | Ganti password akun sendiri |
| `*` | `<Navigate to="/" />` | Fallback | Semua | Redirect aman ke beranda |

### 1.2 Landing Page Default & Bottom Navigation Mobile per Role

| Role | Default Home (`roleHome`) | Tab Bottom Bar Mobile (`AppShell.tsx`) |
| :--- | :--- | :--- |
| `OWNER` / `MANAGER` | `/` | `Beranda`, `Kasir`, `Stok`, `Laporan`, `Menu` |
| `KASIR` | `/cashier` | `Kasir`, `Riwayat`, `Pelanggan`, `Resi`, `Menu` |
| `ADMIN_STOK` | `/stock` | `Stok`, `Barang`, `Beranda`, `Menu` |
| `ADMIN_KEUANGAN` | `/reports` | `Laporan`, `Pajak`, `Biaya`, `Nota`, `Menu` |
| `DEV` | `/logs` | `Log Center`, `Kasir`, `Stok`, `Laporan`, `Menu` |

### 1.3 Mekanisme Tombol Back Android (`__ariscaHandleAndroidBack`)

```mermaid
flowchart LR
    B["Tombol Back Android Ditekan\n(MainActivity.kt)"] --> D{"Mobile Drawer\nTerbuka?"}
    D -- Ya --> DC["Tutup Drawer\n(return true)"]
    D -- Tidak --> M{"Ada dialog[open]\nTerbuka?"}
    M -- Ya --> MC["Tutup Dialog Teratas\n(return true)"]
    M -- Tidak --> H{"Di /login atau\nroleHome?"}
    H -- Ya --> EX["return false ->\nPopup Konfirmasi Keluar App"]
    H -- Tidak --> N{"Ada riwayat\nnavHistory?"}
    N -- Ya --> NP["popPreviousRoute()\nnavigate(prev, replace)"]
    N -- Tidak --> EX
```

---

## 2. Matriks RBAC 6 Role (`utils/format.ts` & `crates/pos-core/src/rbac.rs`)

| Permission Key | `OWNER` | `MANAGER` | `KASIR` | `ADMIN_STOK` | `ADMIN_KEUANGAN` | `DEV` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `checkout` | Ya | Ya | Ya | Tidak | Tidak | Ya |
| `manage_products` | Ya | Ya | Tidak | Ya | Tidak | Ya |
| `manage_stock` | Ya | Ya | Tidak | Ya | Tidak | Ya |
| `manage_pricing` / `manage_costing` | Ya | Tidak | Tidak | **Tidak** (Anti Price-Wipe) | Tidak | Ya |
| `manage_wholesale` | Ya | Ya | Tidak | Tidak | Tidak | Ya |
| `manage_customers` | Ya | Ya | Ya | Tidak | Tidak | Ya |
| `manage_expenses` | Ya | Ya | Tidak | Tidak | Tidak (RO) | Ya |
| `print_shipping_label` | Ya | Ya | Ya | Tidak | Tidak | Ya |
| `view_reports` | Ya | Ya | Tidak | Tidak | Ya | Ya |
| `view_profit` (HPP / Laba / Margin / Modal) | Ya | **Tidak** | **Tidak** | **Tidak** | Ya | Ya |
| `finance_readonly` | Tidak | Tidak | Tidak | Tidak | Ya (SQLite `query_only`) | Tidak |
| `delete_transaction` / `delete_products` / `delete_customers` | Ya | Tidak | Tidak | Tidak | Tidak | Ya |
| `view_audit_fraud` | Ya | Tidak | Tidak | Tidak | Ya (RO) | Ya |
| `manage_settings` / `manage_users` | Ya | Tidak | Tidak | Tidak | Tidak | Ya |
| `view_diagnostics` (Log Center & Health Check) | **Tidak** | **Tidak** | **Tidak** | **Tidak** | **Tidak** | **Ya (Eksklusif)** |

> **Isolasi Akun `DEV`:** Akun `dev` (`01JPOSUSERDEV0000000000005`) disembunyikan dari `listUsers()` untuk semua role selain `DEV` agar tidak bisa diubah/dihapus dari menu staf toko.

---

## 3. Katalog Lengkap 17 Halaman (Input, Tombol, Handler & API/IPC)

### 3.1 `LoginPage` (`/login` — 8 tombol, 2 input)
- **Input:** `Username` (`text`, wajib), `Password` (`password`, wajib), Keypad PIN 6 digit (mode Quick PIN).
- **Tombol & Handler:**
  - `Mode Password` / `Mode Quick PIN`: toggle tampilan login.
  - `Masuk` (`handlePasswordLogin`) → `posApi.loginPassword(username, password)` → `setUser()`, `refreshDashboard()`, `navigate(roleHome)`.
  - Tombol Angka `0–9`, `Hapus`, `Reset` (Quick PIN) → `posApi.loginPin(pin)` saat 6 digit terisi.

### 3.2 `DashboardPage` (`/` — 12 tombol, 0 input)
- **KPI & Guard:** `Omzet Hari Ini`, `Laba Kotor Hari Ini` (hanya jika `view_profit`), status sync outbox, peringatan stok menipis.
- **Tombol & Handler:** Tombol Menu Drawer (`onOpenDrawer`), tombol Sync Manual (`runSync()`), shortcut navigasi cepat ke `/cashier`, `/stock`, `/products`, `/reports`, `/transactions`, `/customers`, `/expenses`, `/tax`, `/costing`, `/fraud-audit`, `/settings`.

### 3.3 `CashierPage` (`/cashier` — 39 tombol, 18 input)
- **Input:**
  - Pencarian produk (`Cari nama / kode (BRG-001) / barcode...`, auto-resolve scan barcode & kode `BRG-xxx`).
  - Pilihan Pelanggan (`select`), Input Qty per baris keranjang (`number`), Diskon per item (`CurrencyInput`, otomatis di-clamp `<= lineGross`), Diskon Order (`CurrencyInput`).
  - Modal Buka Shift: `Modal Laci Awal` (`CurrencyInput`), `Catatan Shift`.
  - Modal Checkout: `Metode Pembayaran` (`select`), `Nominal Bayar` (`CurrencyInput`), Checkbox `Bayar Campuran (Split Payment)`, `Metode Bayar ke-2` (`select`), `Nominal Bayar ke-2` (`CurrencyInput`), `Referensi/Catatan`.
  - Modal Tutup Shift (Blind Close): `Uang Tunai Fisik di Laci` (`CurrencyInput`), `Catatan`.
  - Modal Intersepsi Diskon > 5%: `PIN Pemilik Toko` (`password`), `Alasan Potongan`.
  - Modal Tambah Pelanggan Cepat: `Nama`, `No HP`, `Alamat`.
- **Tombol & Handler:**
  - `Buka Kasir` → `enterpriseApi.openShift()`.
  - `Tutup Kasir (Blind Close)` → `enterpriseApi.closeShiftBlind()` (hitung selisih kas & catat anomali).
  - `Scan Barcode` → `BarcodeScannerModal` (kamera / ZXing / Tauri plugin).
  - `Parkir Keranjang` / `Panggil Keranjang` / `Hapus Parkir` → state `localStorage` (`kasmini_parked_carts_v1`).
  - `Lanjutkan Bayar` (banner diskon jarak jauh disetujui) → validasi shift kasir aktif, memulihkan `items`, `selectedCustomerId`, `orderDiscount`, mereset `splitEnabled = false`, membuka modal checkout.
  - `Bayar` (`openCheckoutModal`) → cek `enterpriseApi.checkDiscountInterception()`; jika > 5% bagi `KASIR`, munculkan modal PIN/Izin.
  - `Catat Bon (Belum Bayar)` (`executeCheckout(0)`) → wajib pilih pelanggan → `posApi.createTransaction(..., paid_amount: 0)` (status `UNPAID`).
  - `Konfirmasi Bayar` (`executeCheckout()`) → `posApi.createTransaction()` (atomic stok + outbox + split legs) → tampilkan modal `Transaksi Berhasil`.
  - Kartu Sukses: `Cetak Struk` (`printThermalText`), `Cetak Antrian`, `Bagikan WA` (render gambar struk PNG via canvas + pesan terima kasih ke WA), `Transaksi Baru`.

### 3.4 `TransactionsPage` (`/transactions` — 18 tombol, 6 input)
- **Input:** Search nomor nota/pelanggan, Filter Status (`ALL`/`COMPLETED`/`PARTIAL`/`UNPAID`/`CANCELLED`), Filter Tanggal, Input `Nominal Cicilan/Pelunasan` (`CurrencyInput`), `Metode Bayar Pelunasan`, `Alasan Pembatalan` & `PIN Pemilik`.
- **Tombol & Handler:**
  - Klik baris nota → buka modal detail nota.
  - `Bayar Cicilan / Lunasi` → `posApi.addTransactionPayment()`.
  - `Batalkan Nota (VOID)` → verifikasi PIN Owner → `posApi.cancelTransaction()` (stok & kas otomatis dikembalikan).
  - `Hapus Permanen` → hanya diizinkan jika status `CANCELLED` & role `OWNER`/`DEV` → `posApi.deleteTransaction()`.
  - `Cetak Ulang Struk` & `Bagikan WA`.

### 3.5 `ProductsPage` (`/products` — 18 tombol, 4 input) & `ProductFormPage` (`/products/new`, `/products/:id/edit` — 9 tombol, 19 input)
- **Input `ProductsPage`:** Search, Filter Kategori, Sort (`name_asc`, `name_desc`, `price_asc`, `price_desc`, `stock_asc`), Input Nama Kategori Baru/Edit, Checkbox Favorit.
- **Tombol `ProductsPage`:** Tab `Produk`/`Kategori`/`Favorit`, `Scan Barcode`, `Duplikasi` (`posApi.duplicateProduct`), `Edit`, `Hapus Produk` & `Hapus Kategori` (keduanya memakai `ConfirmModal` → `posApi.deleteProduct` / `posApi.deleteCategory`), `Tambah Produk`.
- **Input `ProductFormPage`:** Kode Barang (`sku_code`), Nama Barang, Kategori, Satuan (`unit`), Barcode (+ tombol `Generate` EAN-13 via `posApi.generateBarcode`), Toggle `Aktifkan Hitung Stok`, Stok Awal, Batas Stok Menipis, Harga Modal & Harga Jual (`CurrencyInput`, disembunyikan untuk `ADMIN_STOK`), Toggle `Punya Varian/Ukuran` + baris varian dinamis (Nama Varian, Satuan, Barcode, Stok, Modal, Jual).
- **Tombol `ProductFormPage`:** `Generate Barcode`, `Scan`, `Tambah Varian`, `Hapus Varian`, `Simpan Barang` (`posApi.upsertProduct`).

### 3.6 `StockPage` (`/stock` — 25 tombol, 28 input)
- **Tab:** `Daftar & Stok`, `Opname` (Blind Stock Opname), `Riwayat`.
- **Input:** Search, Filter Kategori, Filter Pills (`Semua`/`Menipis`/`Stok Aktif`/`Tanpa Stok`), Quick Adjust `Qty` (per barang & per varian), Modal Edit Cepat (Nama, SKU, Barcode, Kategori, Satuan, Track Stok, Stok Saat Ini — **otomatis `disabled` jika produk memiliki varian**, Min Alert, Harga Modal/Jual sesuai izin), Form Opname (`Keterangan Opname`, `Stok Fisik Nyata di Rak`, `Catatan Kondisi`).
- **Tombol & Handler:**
  - `Aktifkan Hitung Stok` (`handleEnableStockTracking`) → jika bervarian menggunakan `posApi.upsertProduct` mempertahankan stok tiap varian; jika tunggal menggunakan `posApi.adjustStock('REVISION')`.
  - `+ Masuk` / `-` keluar (`handleQuickAdjust`) → `posApi.adjustStock('RESTOCK' | 'WASTE')` + `enterpriseApi.appendAudit()`.
  - `Penyesuaian Manual`, `Edit Cepat`, `Hapus Barang` (via `ConfirmModal` → `posApi.deleteProduct`).
  - `Selesai & Simpan Hasil Opname` (`handleFinalizeBlindOpname`) → `enterpriseApi.finalizeStockOpname()` → modal ringkasan selisih surplus/minus.

### 3.7 `WholesalePage` (`/wholesale` — 5 tombol, 4 input)
- **Input:** Search, Filter Pills (`Semua`/`Sudah Ada`/`Belum Ada`), Dropdown `Berlaku untuk Varian / Ukuran` (`''` induk vs spesifik `variant.id`), baris tier (`Beli Minimal >= 2`, `Harga Satuan Grosir > 0`).
- **Tombol & Handler:** `Tambah Tier`, `Hapus Tier`, `Simpan Harga Grosir` (`handleSaveTiers` — validasi `min_qty >= 2`, anti-duplikat `min_qty`, harga `> 0`, sort menaik → `posApi.setWholesaleTiers(productId, variantId || null, sorted)`).

### 3.8 `CostingEnginePage` (`/costing` — 14 tombol, 16 input)
- **Tab:** `Harga Barang & Varian`, `Patokan Untung Otomatis`.
- **Input:** Search, Input `Harga Modal` & `Harga Jual` inline per produk/varian (`CurrencyInput`); Modal Patokan Untung: `Nama Aturan`, `Berlaku Untuk` (6 scope: `GLOBAL`, `CATEGORY`, `UNIT`, `CATEGORY_UNIT`, `PRODUCT`, `VARIANT`), pemilih model keuntungan (`PERCENTAGE_MARKUP`, `TARGET_GROSS_MARGIN_PCT`, `FIXED_MARGIN_RP`), input `%` (maks `95%` utk margin bersih) atau `Rp`, `Minimal Beli`, `Pembulatan`.
- **Tombol & Handler:** `Simpan Harga` (inline per barang/varian → `posApi.upsertProduct` + audit), `Buat Patokan Untung` (`enterpriseApi.upsertCostingRule`), `Hapus Aturan`, `Terapkan ke Semua Barang` (`enterpriseApi.bulkRepriceAllProducts`).

### 3.9 `ReportsPage` (`/reports` — 8 tombol + 10 sub-view, 11 input)
- **Sub-View:** `hub`, `grafik`, `labarugi` (tersembunyi jika `!canProfit`), `transaksi`, `produk` (dikelompokkan per `product_id::variant_id`), `kasir`, `stok`, `kategori`, `pelanggan` (piutang diambil penuh dari transaksi `UNPAID` & `PARTIAL`), `pengeluaran`, `metode`.
- **Input:** Rentang tanggal `Dari`/`Sampai`, Search & Filter Status/Metode per sub-laporan, Sort produk (`rev`, `qty`, dan `profit`/`margin` hanya jika `canProfit`).
- **Tombol & Handler:** Preset (`Hari Ini`, `7 Hari`, `Bulan Ini`, `Tahun Ini`), `Export CSV/Excel`, `Cetak Laporan` (`window.print()`).

### 3.10 `TaxAssistantPage` (`/tax` — 13 tombol, 21 input)
- **Tab:** `Ringkasan & Profil`, `PPh Final UMKM`, `PPN & Coretax`, `Laba Rugi Fiskal & Jadwal`.
- **Input:** Tahun Pajak (`select`), Profil Wajib Pajak (Jenis WP, Skema Pajak `UMKM_OP`/`UMKM_BADAN`/`PKP_UMUM`, NPWP, Nama WP, KLU, Tahun Mulai UMKM, Toggle PMK 131/2024), Form Faktur PPN Masukan (No Faktur, Tanggal, Supplier, NPWP, DPP, PPN, Kreditabel), Modal NTPN (`Kode Billing`, `NTPN`, `Nominal Bayar`, `Tanggal Setor`, `Catatan`).
- **Tombol & Handler:** `Simpan Profil` (`taxApi.saveProfile`), `Sinkronkan Tarif PPN ke Kasir` (`posApi.updateStore`), `Tambah Faktur Masukan` / `Hapus` (`taxApi.addInputVat` / `deleteInputVat`), `Catat NTPN` (Tab PPh Final) & **`Catat NTPN PPN`** (Tab PPN & Coretax → `openNtpnModal` → `taxApi.upsertMonthlyPayment`), `Export CSV Coretax` (`exportVatCoretaxCsv`), `Cetak SPT`.

### 3.11 `ExpensesPage` (`/expenses` — 8 tombol, 9 input)
- **Input:** Filter Tanggal `Dari` & `Sampai`, Search, Filter Kategori Pills; Form Tambah/Edit: `Nama Pengeluaran`, `Kategori`, Checkbox `Biaya Fiskal Deductible`, `Nominal` (`CurrencyInput`), `Tanggal`, `Catatan`.
- **Tombol & Handler:** `Reset` tanggal, `Tambah Pengeluaran`, `Simpan` (`posApi.upsertExpense`), `Hapus Pengeluaran` (via `ConfirmModal` → `posApi.deleteExpense`). Mode *read-only* untuk `ADMIN_KEUANGAN`.

### 3.12 `CustomersPage` (`/customers` — 8 tombol, 5 input)
- **Input:** Search, Filter (`Semua`/`Piutang`); Form Modal: `Kode Pelanggan`, `Nama`, `No HP`, `Alamat`.
- **Tombol & Handler:** `Tambah Pelanggan`, `Simpan Pelanggan` (`posApi.upsertCustomer`), `Riwayat & Piutang` (memuat transaksi `UNPAID` + `PARTIAL` hingga 5.000 nota), `Hapus Pelanggan` (via `ConfirmModal` → `posApi.deleteCustomer`).

### 3.13 `ShippingPage` (`/shipping` — 4 tombol, 5 input)
- **Input:** `Nama Penerima`, `No HP Penerima`, `Alamat Tujuan`, `Kurir` (`JNE`/`J&T`/`SiCepat`/`Pos`/dll.), `No Resi / AWB`, `Catatan Paket`.
- **Tombol & Handler:** `Generate AWB` (`posApi.generateAwb`), `Simpan & Cetak Label` (`posApi.createShippingLabel` + print preview).

### 3.14 `FraudAuditPage` (`/fraud-audit` — 11 tombol, 0 input)
- **Tab:** `Persetujuan Diskon`, `Log Audit SHA-256`, `Rekonsiliasi Shift & Anomali`.
- **Tombol & Handler:** `Setujui` / `Tolak` permintaan diskon (`enterpriseApi.resolveRemoteApproval`), `Verifikasi Integritas Rantai SHA-256` (`enterpriseApi.verifyAuditChain`), `Refresh`.

### 3.15 `LogCenterPage` (`/logs` — 8 tombol, 3 input — Eksklusif `DEV`)
- **Input:** Search trace/aksi/detail, Filter `Layer` (`IPC_CORE`, `IPC_ENTERPRISE`, `IPC_TAX`, `WEB_OFFLINE`, `HARDWARE`, `ANDROID_BRIDGE`, `SYNC_WORKER`, `UI_RUNTIME`, `HEALTH_CHECK`), Filter `Level` (`INFO`, `WARN`, `ERROR`, `MISMATCH`), Quick Filter (`Semua`, `Anomali`, `Lambat >= 400ms`).
- **Tombol & Handler:** `Jalankan Self-Test Backend` (`posApi.runBackendHealthCheck` → 8 item), `Live Stream ON/OFF`, `Refresh` (`logCenter.flushNow()` + `posApi.listDiagnosticLogs`), `Ekspor Paket Diagnostik` (JSON), `Bersihkan Log` (`posApi.clearDiagnosticLogs`), klik baris → modal detail trace JSON ter-redaksi.

### 3.16 `SettingsPage` (`/settings` — 30 tombol, 25 input)
- **Seksi:** `toko`, `stok`, `struk`, `printer`, `keuangan`, `backup`, `staff`, `metode`, `password`.
- **Input & Tombol Utama:** Simpan Profil Toko & Toggle `Izinkan Stok Negatif` (`posApi.updateStore`), Deteksi & Tes Cetak Printer Thermal Bluetooth/USB (`listThermalPrinters`, `printThermalText`), Konfigurasi LAN Sync Server URL & Token + `Sync Sekarang`, `Backup Database` (`posApi.backupDatabase`), `Restore Database` (`posApi.restoreDatabase` — di `tauri-native` otomatis `resetSession()` & redirect `/login`), `Mulai Toko Bersih` (reset data demo dengan konfirmasi password), CRUD Staf (`posApi.createUser` / `updateUser`), CRUD Metode Bayar, dan `Ubah Password`.

---

## 4. Spesifikasi Business Logic & Rumus Inti

### 4.1 Harga Grosir & Subtotal Kasir
1. **Resolusi Tier Grosir (`resolveWholesalePrice`):**
   - Jika item bervarian dan terdapat tier dengan `variant_id === item.variant_id`, gunakan daftar tier varian tersebut; jika tidak, fallback ke tier induk (`variant_id === null`).
   - Pilih tier dengan `min_qty` terbesar yang memenuhi `qty >= min_qty`.
2. **Clamping Diskon & Total Nota:**
   - $\text{lineGross} = \text{round}(\text{unitPrice} \times \text{qty})$
   - $\text{lineDisc} = \min(\max(0, \text{inputDisc}), \text{lineGross})$
   - $\text{subtotal} = \sum (\text{lineGross} - \text{lineDisc})$
   - $\text{taxable} = \text{subtotal} - \min(\max(0, \text{orderDisc}), \text{subtotal})$
   - $\text{taxAmount} = \text{round}\left(\frac{\text{taxable} \times \text{tax\_rate\_bps}}{10000}\right)$
   - $\text{totalAmount} = \text{taxable} + \text{taxAmount}$
3. **Intersepsi Anti-Fraud Diskon Kasir:**
   - Untuk role `KASIR`, jika $(\sum \text{lineDisc} + \text{orderDisc}) > 5\% \times \sum \text{lineGross}$, transaksi ditahan dan membutuhkan PIN Pemilik atau persetujuan jarak jauh (`DISCOUNT_OVERRIDE`).

### 4.2 Dynamic Costing Engine (3 Model Harga)
Prioritas scope: `VARIANT (600) > PRODUCT (500) > CATEGORY_UNIT (400) > CATEGORY (300) > UNIT (200) > GLOBAL (100)`.
- **Persen dari Modal (`PERCENTAGE_MARKUP`):** $\text{raw} = \text{modal} \times \left(1 + \frac{\text{bps}}{10000}\right)$
- **Target Margin Bersih (`TARGET_GROSS_MARGIN_PCT`):** $m = \min(0.95, \frac{\text{bps}}{10000}), \quad \text{raw} = \frac{\text{modal}}{1 - m}$
- **Nominal Tetap (`FIXED_MARGIN_RP`):** $\text{raw} = \text{modal} + \text{value\_num}$
- **Margin Floor & Pembulatan:** $\text{minFloor} = \text{modal} \times (1 + \frac{\text{floor\_bps}}{10000})$, lalu dibulatkan ke atas ke kelipatan `rounding_step_rp`.

### 4.3 Stok, Varian & Proteksi Transaksi
- **Invarian Varian:** Untuk produk dengan `has_variants = true`, $\text{product.stock\_qty} = \sum \text{variant.stock\_qty}$. Pengubahan stok induk langsung diblokir.
- **Proteksi Stok Negatif:** Saat `store.allow_neg_stock === false`, baik `createTransaction` maupun `adjustStock('WASTE')` divalidasi sebelum mutasi dan ditolak jika `available < requested`.
- **Proteksi Hapus Transaksi:** `deleteTransaction` wajib menolak transaksi selain status `CANCELLED` agar stok dan kas selalu dikembalikan lebih dulu lewat `cancelTransaction`.

### 4.4 Akuntansi Laba Rugi, Piutang & Metode Bayar
- **Laba Rugi (`ReportsPage.pnlSummary`):**
  - $\text{grossSales} = \sum \text{tx.subtotal} + \sum \text{item.discount\_amount}$
  - $\text{totalDiscount} = \sum \text{tx.discount\_amount} + \sum \text{item.discount\_amount}$
  - $\text{netSales} = \sum (\text{tx.total\_amount} - \text{tx.tax\_amount})$
  - $\text{grossProfit} = \text{netSales} - \text{totalCogs}, \quad \text{netProfit} = \text{grossProfit} - \text{totalExpenses}$
- **Piutang Penuh:** Dihitung dari seluruh nota `UNPAID` & `PARTIAL` tanpa terpotong filter tanggal laporan.
- **Metode Bayar Neto (`getReportsBundle`):** Mengecualikan transaksi `UNPAID` (Bon) dan mengurangkan `change_amount` dari leg pembayaran tunai.

### 4.5 Perpajakan Indonesia (`taxEngine.ts` & `crates/core_domain/src/tax.rs`)
- **UMKM Orang Pribadi (PP 55/2022):** Bebas pajak hingga omzet kumulatif Rp 500.000.000/tahun; selisih di atas Rp 500 jt dikenai PPh Final **0,5%** (`KAP 411128 / KJS 420`).
- **UMKM Badan:** PPh Final **0,5%** sejak rupiah pertama.
- **PKP Umum (PMK 131/2024):** $\text{DPP Nilai Lain} = \frac{11}{12} \times \text{Harga Jual}$, $\text{PPN} = 12\% \times \text{DPP Nilai Lain}$ (tarif efektif **11%**, kode faktur Coretax `04`, setor `KAP 411211 / KJS 100`), dikurangi PPN Masukan yang `is_creditable = true`.

### 4.6 Log Center & Deteksi `VISUAL_BACKEND_MISMATCH`
- **Redaksi Otomatis (`redactPayload`):** Kunci sensitif (`password`, `pin`, `token`, `secret`, `authorization`) diganti `[REDACTED]`; base64 > 500 karakter dipotong menjadi `[LARGE_PAYLOAD ...]`.
- **Korelasi Anomali:** Jika UI menampilkan toast `success` dalam jendela 3 detik setelah backend mengalami `ERROR` atau `FALLBACK_LOCAL`, sistem otomatis menulis record level `MISMATCH` dengan `status_code = 'VISUAL_BACKEND_MISMATCH'`.

---

## 5. Peta Cakupan Pengujian Otomatis

| Layer | File Test | Cakupan Utama |
| :--- | :--- | :--- |
| **Rust Core & Domain** | `crates/core_domain/src/lib.rs`, `crates/pos-core/src/lib.rs`, `crates/shared_audit/src/lib.rs` | Pricing, Costing, Tax, HLC, RBAC, SHA-256 Audit Chain, Anomaly |
| **Rust SQLite Integration** | `crates/pos-db/tests/offline_pos_integration.rs`, `crates/infra_sqlite/tests/security_antifraud.rs` | Checkout atomik, RBAC stripping, Shift/Split/Tax, Log Center + 8 Health Checks, Negative Stock & Delete Guard, Serde JSON contract |
| **Rust Sync & License Control Plane** | `services/license-server/src/main.rs` (6 E2E tests) | Cloud Auth, Pro Offline, HW-ID Unbind, **Centralized Account Management + Staff Roles**, & **GO UMKM Multi-Merchant Multi-HP Sync + Proof Photos** |
| **Web Core & Parity** | `apps/web/src/test/posCore.test.ts`, `appEdition.test.ts`, `cloudAuth.test.ts` | Transport, RBAC, Multi-Edition registry 5 edisi, Cloud Auth & Offline Gate |
| **Web Business Logic** | `apps/web/src/test/logic.enginesAndRbac.test.ts`, `umkmLedgerAndSync.test.ts` | Wholesale/Costing/Tax, **GO UMKM Ledger (PPOB, Tunai, BRILink 3 mode admin, Mutasi, Kasbon, Tutup Kasir, Multi-HP Merge, Proof Store & Mandatory Cold-Start Gate)** |
| **Web UI Suite 1–6** | `ui.authDashboardShell.test.tsx`, `ui.cashierTransactions.test.tsx`, `ui.productsStockWholesaleCosting.test.tsx`, `ui.reportsTaxExpensesCustomersShipping.test.tsx`, `ui.settingsFraudLogs.test.tsx`, `ui.umkmAgent.test.tsx` | Interaksi tombol, validasi input, `ConfirmModal`, `OnlineProfileGate`, & halaman `GO UMKM` |

---

## 6. Peta Modul Khusus Edisi `GO UMKM` (`EDITION_META.features.umkmAgent === true`)

### 6.1. Rute & Navigasi (`App.tsx` + `AppShell.tsx`)
Seluruh rute dibungkus `<OnlineProfileGate>` (wajib initial online sync saat buka aplikasi):

| Rute | Halaman | Menu Navigasi | Fungsi Utama |
| :--- | :--- | :--- | :--- |
| `/` | `UmkmDeskPage.tsx` | **Kasir UMKM** | Pilih Merchant, Sync Multi-HP, Buka Kasir (Modal Awal), Chip Saldo + Alert Min, Target Progress, Tab Cepat (`PPOB`, `Tunai`, `BRILink Transfer`, `Tarik Tunai`, `Dana Keluar/Mutasi`, `Kasbon`), Metode Bayar (`Tunai`, `QRIS Statis` modal penuh, `Transfer Rekening Merchant`, `Kasbon`), Foto Bukti Ber-Timestamp, & Kirim Struk WA |
| `/umkm-recap` | `UmkmRecapShiftPage.tsx` | **Rekap & Tutup** | Mode Merchant Aktif vs Konsolidasi Semua Merchant, Periode Harian/Mingguan/Bulanan, Breakdown Metode Bayar, Viewer Foto Bukti (IndexedDB + Cloud Fallback), Void Berkonfirmasi, Unduh CSV, & Tutup Kasir Rekonsiliasi (Pas/Kurang/Lebih) |
| `/umkm-catalog` | `UmkmSettingsPage.tsx` | **PPOB & Bayar** | 4 Sub-Tab: Katalog PPOB/Barang (Modal & Untung), Upload QRIS Statis & CRUD Rekening Bank Merchant, Batas Alert Saldo Kantong, serta Target Laba, Label HP & Kelola Staf/Kasir (`/v1/auth/staff*`) |
| `/settings` | `SettingsPage.tsx` | **Pengaturan** | Akun Cloud, Langganan & Lisensi, Printer Bluetooth 58mm, & Pembaruan Aplikasi |

### 6.2. Rumus Akuntansi Multi-Kantong (`apps/web/src/services/umkm/umkmLedger.ts`)
- **`PPOB_SALE`:** Outflow Deposit PPOB = `costPrice`; Inflow kantong tujuan (Tunai/QRIS/Rekening) = `sellPrice` (`0` bila `KASBON`); `netProfit = sellPrice - costPrice`.
- **`BRILINK_TRANSFER`:** Outflow Rekening BRILink = `principal + bankCost`; Inflow kantong tujuan = `principal + adminFee`; `netProfit = adminFee - bankCost`.
- **`BRILINK_TARIK_TUNAI` (3 Mode Admin):**
  - `CASH_SEPARATE` / `DEDUCTED_FROM_CASH`: Inflow Bank/QRIS = `principal`, Outflow Kas Tunai = `principal - adminFee`.
  - `ADDED_TO_TRANSFER`: Inflow Bank/QRIS = `principal + adminFee`, Outflow Kas Tunai = `principal`.
  - Di ketiga mode: `netProfit = adminFee - bankCost`.
- **`WALLET_MUTATION`:** Outflow sumber = `amount + bankCost`, Inflow tujuan = `amount`, `netProfit = -bankCost` (`0` jika bebas biaya).

