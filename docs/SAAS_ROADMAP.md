# Roadmap Strategis & Teknis SaaS — GO PoS Ecosystem

## Visi Produk

Mengubah **GO PoS (`v2.5.0`)** dari aplikasi kasir *offline-first* satu toko menjadi **platform SaaS ritel & ekosistem rantai pasok B2B2C/B2G2B (*Retail Operating System + Sales Channel + GovProject Network*)** yang:
1. **Mudah diadopsi oleh berbagai vertikal UMKM** (Toko Kelontong/Plastik, Toko Bangunan/Material, Kafe/F&B, hingga Apotek/Minimarket) lewat sistem *Vertical Preset*.
2. **Menghubungkan Toko ↔ Sales/Distributor ↔ Principal (Pemilik Merek)** lewat fitur **Sales Channel** (PO dalam aplikasi, notifikasi stok menipis berbasis izin, pengajuan promosi produk, dan *Sales Insights*).
3. **Menghubungkan Toko Bangunan ↔ Arsitek/Desainer Interior ↔ Kontraktor ↔ Pemkot & Bank Daerah (PT BPR Bahteramas Kendari)** lewat modul **GO Proyek & RAB** serta modul terpisah **GO GovProject**.
4. **Memiliki mesin monetisasi berlapis (7+ sumber pendapatan)** sehingga bisnis SaaS tidak hanya bergantung pada iuran bulanan kasir.

---

## Analisis Strategis: Mengapa "Sales Channel" adalah *Competitive Moat*

> [!TIP]
> Di Indonesia, menjual langganan POS murni ke UMKM sering terkena *churn* tinggi dan perang harga. Namun ketika **GO PoS** menjadi **jembatan transaksi & data antara Toko dan Distributor/Sales**, tercipta **Two-Sided Network Effect**:
> - **Toko** betah pakai GO PoS karena restok tinggal 1 klik, sering dapat promo resmi dari sales, dan tidak pernah kehabisan barang laris.
> - **Distributor / Principal** rela membayar jauh lebih mahal karena mereka mendapat **visibilitas stok rak (*sell-out data*)**, **rute kunjungan sales lebih efisien**, dan **PO masuk langsung tanpa menunggu sales datang keliling**.

### Prinsip Kepercayaan Mutlak (*Trust & Privacy Guardrails*)

> [!CAUTION]
> 1. **Opt-In Per Merek/Supplier**: Toko secara sadar memilih *"Hubungkan Merek/Produk X ke Sales Y"*. Tanpa izin toko, Sales tidak melihat apa pun.
> 2. **Data Terisolasi (*Zero Cross-Brand Leak*)**: Sales Merek A **hanya** melihat status stok & tren jual Merek A miliknya — **tidak pernah** melihat total omzet toko, laba bersih, atau harga beli dari supplier kompetitor.
> 3. **Signal, Bukan Rahasia Dapur**: Notifikasi ke sales cukup berupa sinyal operasional (mis. *"Stok Merek A di Toko X tinggal 15% / mendekati batas minimum — rekomendasi restok 10 dus"*), bukan laporan keuangan toko.

---

## Arsitektur Ekosistem GO PoS SaaS

```mermaid
flowchart LR
    subgraph Toko["1. Sisi Toko (GO PoS Android / Windows / Web)"]
        POS["Kasir, Stok, Varian & Pajak\n(Offline-First SQLite WAL)"]
        PO["Smart PO & Goods Receipt\n(Restok 1-Klik saat Stok Tipis)"]
        PROMO_IN["Inbox Promo Sales\n(Setujui -> Aktif di Kasir)"]
    end

    subgraph Cloud["2. GO PoS Cloud Control Plane (Evolusi pos-sync-server)"]
        TENANT["Multi-Tenant Auth, Billing & Sync"]
        ROUTER["Opt-In Brand & Stock Signal Engine"]
        INSIGHT["Sell-Out & Market Intelligence Aggregator"]
    end

    subgraph Sales["3. Sisi B2B: GO Sales Channel (Web & Mobile Sales)"]
        ALERT["Low-Stock Alert per Rute Sales"]
        PO_MGR["Order & PO Fulfillment"]
        CAMP["Pengajuan Promo & Trade Marketing"]
        DASH["Sales Insights & Sell-Out Velocity"]
    end

    POS <--> TENANT
    PO --> ROUTER --> PO_MGR
    POS --> ROUTER --> ALERT
    CAMP --> ROUTER --> PROMO_IN
    TENANT --> INSIGHT --> DASH
```

---

## 1. Desain 4 Fitur Inti "Sales Channel"

| Modul | Alur Kerja Utama | Nilai bagi Pemilik Toko | Nilai bagi Sales / Distributor |
| :--- | :--- | :--- | :--- |
| **A. In-App Smart PO** | Stok menyentuh `min_stock_alert` → muncul tombol **"Buat PO"** → pilih jumlah (auto-saran dari kecepatan jual 14 hari) → kirim ke Sales (in-app + WhatsApp) → saat barang datang klik **Terima Barang** (stok & HPP otomatis ter-update). | Tidak perlu catat kertas/chat manual; riwayat harga beli & hutang supplier rapi. | PO masuk otomatis & terstruktur; mengurangi *missed order* saat sales telat berkunjung. |
| **B. Opt-In Low-Stock Alert** | Pemilik menghubungkan SKU/Merek ke akun Sales resmi. Saat `stock_qty <= min_stock_alert`, sistem mengirim push alert ke HP Sales terkait. | Barang laris tidak sempat kosong (*zero lost sales*). | Sales tahu persis toko mana yang harus dikunjungi hari ini (efisiensi bensin & waktu). |
| **C. Trade Promo Request** | Sales mengirim penawaran promo (contoh: *Beli 10 Dus Diskon 5%*, *Bonus 1 Pak*, atau *Promo Konsumen Potongan Rp 2.000 yang di-rebate Principal*). Pemilik klik **Setujui** → aturan otomatis masuk ke `WholesalePage` / `CashierPage`. | Dapat harga modal lebih murah & promo menarik tanpa repot setting manual. | Promo langsung menembus kasir toko (*guaranteed execution*), klaim *rebate* akurat berbasis bukti struk. |
| **D. Sales & Brand Insights** | Dashboard analitik bagi Distributor/Principal: kecepatan laku (*sell-out velocity*), rasio kekosongan stok (*out-of-stock rate*), performa SKU per kecamatan, dan ROI kampanye promo. | Pemilik dapat rekomendasi produk paling laku di areanya (*Smart Assortment*). | Data *sell-out* riil (bukan sekadar *sell-in* ke gudang) — data paling mahal di industri FMCG & material. |

---

## 2. Adaptasi Multi-Vertikal Toko (*Modular Vertical Presets*)

**GO PoS** menggunakan **1 Core Engine** dengan **Vertical Preset** yang dipilih saat onboarding:

| Vertikal Usaha | Fitur Khusus yang Diaktifkan di Atas Core GO PoS | Peluang Monetisasi Khusus |
| :--- | :--- | :--- |
| **1. Toko Kelontong / Sembako / Plastik** *(Siap Pakai)* | • **Multi-Satuan Konversi Otomatis** (beli 1 Dus = otomatis pecah 12 Pak = 120 Pcs saat jual eceran).<br>• Harga grosir bertingkat, Bon/Piutang pelanggan, Barcode cepat.<br>• **Sales Channel FMCG** (Distributor minuman, mie, plastik, rokok, deterjen). | Volume transaksi tinggi → **PO Fee, Trade Promo FMCG, & Sell-Out Data**. |
| **2. Toko Bangunan / Material** *(High Ticket Size + Jembatan Arsitek/Interior)* | • **Import RAB (`.xlsx`/`.csv`) & Smart Brand Substitution** (jembatan langsung ke Arsitek & Desainer Interior — detail di Bagian 2.1).<br>• **Qty Desimal & Konversi Satuan** (`0.5 kg`, `2.5 m`, lonjor/sak/m²/kubik).<br>• **Surat Jalan & Pengiriman Bertahap** (beli 100 sak semen, kirim 30 sak dulu, sisa 70 sak dicatat sebagai *titipan barang*).<br>• **Akun Proyek / Kontraktor / Desainer** (limit kredit, tempo 14/30 hari, faktur termin kolektif, & poin mitra desainer). | Nilai 1 RAB proyek **Rp 30 jt – Rp 500 jt+** → **SaaS Modul Proyek & RAB, Sponsored Substitution (Principal), PayLater Proyek, & Fee PO**. |
| **3. UMKM F&B / Kafe / Warung Makan** *(High SaaS Willingness-to-Pay)* | • **Manajemen Meja & Open Bill** (tahan pesanan per meja, pisah/gabung bill).<br>• **Modifiers & Add-ons** (Es/Panas, Level Pedas, Extra Topping).<br>• **Cetak Tiket Dapur / Bar (Kitchen Printer)** terpisah dari struk kasir.<br>• **Resep / BOM (*Bill of Materials*)**: jual 1 *Es Kopi Susu* otomatis potong stok bahan baku (biji kopi 18g, susu 120ml, cup 1 pcs). | Kafe/F&B terbiasa bayar SaaS bulanan (Rp 99rb–249rb/bln) + **QRIS Dinamis & Supplier Bahan Baku**. |
| **4. Apotek / Kosmetik / Petshop** *(Fase Lanjutan)* | • **Batch Number & Expiry Date (FEFO)**: peringatan otomatis 60/30 hari sebelum barang kedaluwarsa. | Retensi sangat tinggi karena kewajiban pencatatan stok & expired. |

---

### 2.1 Jembatan Toko Bangunan ↔ Arsitek & Desainer Interior (**GO Proyek & RAB**)

```mermaid
flowchart TD
    A["Arsitek / Desainer Interior\nUpload / Paste RAB Excel (.xlsx / .csv)"] --> B["RAB Auto-Matching Engine\n(FTS5 + Kategori + Spec/Ukuran + Merek)"]
    B --> G["🟢 Ready Penuh\nMerek & Stok Cukup\n(Auto Harga Grosir Proyek)"]
    B --> Y["🟡 Merek Kosong / Stok Kurang\nSmart Brand Substitution\n(Saran Merek Setara yg Ready + Selisih Rp)"]
    B --> R["🔴 Belum Ada di Toko\n1-Klik PO ke Sales Channel\n(Estimasi Lead Time Kirim)"]
    G --> Q["Generate Penawaran RAB Perbandingan\n(RAB Asli vs RAB Disesuaikan + Selisih Biaya)"]
    Y --> Q
    R --> Q
    Q --> AP["Arsitek / Desainer Review & Setujui Substitusi\n(Link Web / PDF / WA)"]
    AP --> DO["1-Klik Konversi ke Order Proyek\n& Surat Jalan Pengiriman Bertahap (Titipan Material)"]
```

- **Import RAB Fleksibel (`.xlsx`/`.csv`/Copy-Paste)** → pemetaan kolom otomatis (*Item, Merek, Spec, Qty, Satuan, Anggaran*).
- **Smart Substitution Engine** (`brand`, `spec_tags`, `equivalent_group_id`) → saat merek di RAB kosong, sistem langsung menyarankan merek setara yang ready lengkap dengan selisih biaya (`Hemat Rp X` / `+Rp Y`).
- **Lembar Persetujuan Substitusi** untuk Desainer Interior & pemilik rumah → 1 klik berubah menjadi **Order Proyek + Surat Jalan Parsial + Tagihan Termin**.
- **Monetisasi Khusus**: Paket SaaS *GO PoS Proyek & RAB* (Rp 199rb–499rb/bln), *Sponsored Substitution* dari Principal merek, dan akun gratis Arsitek/Desainer sebagai *demand aggregator*.

---

### 2.2 Modul Terpisah: **GO GovProject** (Ekosistem Pembiayaan Proyek Pemerintah 4 Pihak × PT BPR Bahteramas Kendari)

```mermaid
flowchart TD
    PEMKOT["1. Pemkot Kendari / OPD\n(Pemberi Kerja — Terbitkan SPK / Kontrak APBD)"] -->|SPK & RAB Proyek| KONT["2. Kontraktor / Subcon\n(Upload SPK + Import RAB di GO GovProject)"]
    KONT -->|Pencocokan Stok & Substitusi Merek| TOKO["3. Toko Bangunan / Supplier Lokal\n(Katalog & Stok Riil via GO PoS)"]
    TOKO -->|Penawaran RAB Fix & Jadwal Kirim| BPR["4. PT BPR Bahteramas Kendari\n(Analisis 5C & Persetujuan Plafon Talangan Material)"]
    BPR -->|Cairkan Dana LANGSUNG ke Rekening Toko\nberdasarkan Surat Jalan + BAST GPS/Foto| TOKO
    TOKO -->|Kirim Material Bertahap ke Lokasi Proyek| KONT
    KONT -->|Progres Fisik / PHO| PEMKOT
    PEMKOT -->|Pencairan Termin Proyek via Rekening Penampungan| BPR
```

- **Arsitektur Terpisah namun Terintegrasi API ke GO PoS**: menjaga kasir ritel tetap ringan, sekaligus menyediakan portal audit & kepatuhan OJK/LKPP bagi **PT BPR Bahteramas Kendari (Perseroda)** dan **Pemkot Kendari**.
- **Skema *Closed-Loop* Anti *Side-Streaming***: BPR Bahteramas mencairkan dana talangan material **langsung ke rekening Toko Bangunan lokal** berdasarkan **Surat Jalan Digital + BAST berfoto & GPS** — bukan uang tunai ke kontraktor.
- **Pilot Ideal**: Paket **Pengadaan Langsung (PL) Pemkot skala Rp 50 juta – Rp 500 juta** agar sesuai kapasitas **BMPK BPR**, dengan keputusan 5C 100% di tangan BPR Bahteramas dan persetujuan tertulis PPK/Konsultan Pengawas bila ada substitusi merek di RAB.
- **Sinergi Tambahan BPR Bahteramas**: Subsidi co-branding *GO PoS × BPR Bahteramas* untuk UMKM binaan, ekspor laporan kelayakan kredit terverifikasi *SHA-256*, dan pembukaan **Tabungan Bahteramas** (DPK murah) sebagai rekening penampungan usaha/pajak.

---

## 3. Blueprint Monetisasi (7 Sumber Pendapatan)

| # | Model Pendapatan | Target Pembayar | Estimasi Harga / Skema |
| :-: | :--- | :--- | :--- |
| **1** | **Freemium POS** | Toko UMKM baru | **Gratis** (1 perangkat offline, fitur kasir & stok dasar — *acquisition engine*) |
| **2** | **GO PoS Pro & Proyek** | Pemilik Toko / Multi-Cabang / Toko Bangunan | **Rp 79.000 – Rp 499.000 / cabang / bulan** |
| **3** | **GO Sales Hub (B2B SaaS)** | Distributor / Agen Grosir | **Rp 350.000 – Rp 1.500.000 / bulan** per tim sales |
| **4** | **Trade Promo & Sponsored Substitution** | Principal / Pemilik Merek | **Pay-per-Campaign / CPC / CPA** |
| **5** | **B2B PO & GovProject Verification Fee** | Distributor / Kontraktor / BPR | **0,25% – 1%** atau *flat fee* per PO / paket proyek terverifikasi |
| **6** | **Sell-Out Market Intelligence** | Brand FMCG & Material | **Rp 2 juta – Rp 15 juta / bulan** (data agregat anonim per wilayah) |
| **7** | **Embedded Fintech & Referral Bank** | BPR Bahteramas / Bank / PJP | **Origination/Referral Fee Kredit Modal Kerja**, akuisisi DPK, & MDR Split QRIS |

---

## 4. Status Realisasi & Roadmap Eksekusi (Pembaruan Desember 2026)

### ✅ Sudah Terealisasi (Live di `experimental` & `exp.fiyya.cloud`)
- **Multi-Edition Registry Zero-Hardcoded (`config/editions.json`)**: 5 edisi terisolasi (`fnb`, `kelontong`, `retail`, `umkm`, `all`) dengan generator ikon otomatis, tema warna dinamis, dan isolasi lisensi **Hardware-ID + Edition**.
- **SaaS License Control Plane & Centralized Account Management (`services/license-server`)**:
  - Rust Axum + PostgreSQL 16 (`https://exp.fiyya.cloud`), Ed25519 Signed Offline Lease, QRIS Dinamis EMVCo Diskon Unik, dan Panel Admin `/admin` terpusat (CRUD user lintas edisi, kuota `max_outlets` & `max_devices`, grant/perpanjang lisensi langsung, cabut sesi HP, unbind HW-ID, reset password, audit trail `security_events`).
  - Hierarki Role (`OWNER` / `SUPERVISOR` / `CASHIER` + `assigned_outlet_id`) & Owner Self-Service Staff API (`/v1/auth/staff*`).
  - **Mandatory Cold-Start Online Data Sync Gate (`OnlineProfileGate`)** untuk menutup celah penggunaan offline tanpa batas bagi akun Free/Trial/Expired.
- **GO UMKM Experimental (`exp-umkm-2.7.0-1`, `com.fiyya.goumkm.exp`)**:
  - Vertikal khusus **Agen PPOB, Transaksi Tunai & Agen BRILink** dengan Append-Only ULID Multi-Merchant Multi-HP Sync (`/v1/umkm/*`), QRIS Statis, Rekening Bank Merchant Customizable, dan Foto Bukti Ber-Timestamp.
- **Google Play Store Readiness (`play-fnb-2.7.0-4`)**:
  - Build AAB 16 KB page-size compliant (`cloud.fiyya.gopos.fnb`), in-app account deletion (`DELETE /v1/auth/account`), & landing page `fiyya.cloud` siap publikasi Play Store.

### 🔜 Roadmap Berikutnya (Fase Lanjutan)
1. **Fase 1 — Publikasi Google Play Store Multi-Edisi & Penyempurnaan `GO UMKM`**:
   - Publikasi `GO PoS F&B`, `GO PoS Kelontong`, `GO PoS Retail`, dan `GO UMKM` di Google Play Console.
   - Penambahan cetak struk Bluetooth 58mm langsung dari `UmkmDeskPage` & `UmkmRecapShiftPage` (termasuk QRIS & struk rekonsiliasi Tutup Kasir).
2. **Fase 2 — Supplier/PO Lokal & MVP Import RAB (`pos-db` migrasi `0010`)**:
   - Modul `SuppliersPage`, `PurchaseOrderPage` (kirim PO via WA + Goods Receipt), `RabImportPage` (import CSV/Excel + Smart Substitution), dan Multi-Satuan Toko Bangunan.
3. **Fase 3 — Peluncuran "GO Sales Channel" & Pilot BPR Bahteramas**:
   - Portal Sales & Distributor (`sales.gopos.id`), Opt-In Brand Linking, Real-Time Low-Stock Push Alert, In-App PO, Trade Promo Engine, & pilot *Verified Credit Pack* dengan BPR Bahteramas Kendari.
4. **Fase 4 — `GO GovProject` & Market Intelligence**:
   - Modul Toko Bangunan Penuh (Surat Jalan Parsial & Termin), Portal terpisah **GO GovProject**, dan Brand Sell-Out Insights Dashboard.

