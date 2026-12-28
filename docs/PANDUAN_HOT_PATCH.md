# Panduan Pemasangan & Rilis Web Hot-Patch (GO PoS)

Mulai versi **`v2.6.1`**, GO PoS menggunakan mekanisme pembaruan **2 tingkat (*Zero-Disruption Update*)** agar toko dapat menerima perbaikan dan fitur terbaru **tanpa menghentikan operasional kasir** dan **tanpa install ulang**.

| Tingkat | Jenis Pembaruan | Ukuran | Kapan Dipakai | Dampak ke Kasir |
| :--- | :--- | :---: | :--- | :--- |
| **Tier 1 (Utama)** | **Web Hot-Patch** (`web-patch-vX.Y.Z.zip`) | ~1,8 MB | Perbaikan UI, laporan, validasi, atau logika frontend (`apps/web`) | **Nol gangguan**: diunduh diam-diam di latar belakang, dipasang saat buka ulang atau 1 klik (< 2 detik) setelah tutup shift |
| **Tier 2 (Native)** | **Installer Penuh** (`.exe` / `.msi` / `.apk`) | 10–40 MB | Hanya bila ada perubahan mesin Rust, migrasi SQLite baru, atau izin native (`min_native_version` naik) | Pasang otomatis via In-App Update (Windows/Android) tanpa menghapus database lokal |

---

## 1. Prasyarat & Upgrade dari `v2.5.x` (Penting)

1. Perangkat kasir (Windows atau Android) **disarankan sudah terpasang GO PoS `v2.6.2_Hotfix`**.
   - **Upgrade 1x dari `v2.5.x` / `v2.6.0` / `v2.6.1` (Seamless tanpa kehilangan data)**:
     1. Lakukan **Backup Database (`.db`)** dulu di **Pengaturan → Cadangan Data** (simpan file di luar folder aplikasi).
     2. **Windows**: Tutup GO PoS, **jangan uninstall**, lalu jalankan **`GO-PoS-v2.6.2-Master-Setup.exe`** dari [GitHub Releases](https://github.com/FiyyaLisanaDeV/GO-PoS/releases/latest). Installer otomatis menutup proses lama dan mempertahankan database lokal di `AppData`.
     3. **Android**: Unduh dan pasang **`app-universal-release.apk`** menimpa versi lama. Jika Android menolak karena perbedaan *signing key* dari versi `v2.5`, uninstall versi lama, install `v2.6.2_Hotfix`, lalu **Restore Database (`.db`)** dari langkah 1 (atau hubungkan ulang ke Server Sync LAN).
2. Setelah berada di `v2.6.2_Hotfix`, seluruh pembaruan frontend berikutnya otomatis menggunakan **Web Hot-Patch** selama `min_native_version <= versi native terpasang`.
3. Data transaksi, stok, pelanggan, dan pengaturan toko **tidak pernah terhapus** saat memasang maupun melakukan rollback hot-patch.

---

## 2. Cara Memasang Hot-Patch (Untuk Pemilik & Kasir)

### Cara A — Otomatis di Latar Belakang *(Direkomendasikan)*

1. Pastikan opsi **Unduh Patch Ringan di Latar Belakang** aktif di **Pengaturan → Pembaruan Aplikasi & Info Versi** (aktif secara bawaan).
2. Saat perangkat terhubung internet, GO PoS diam-diam mengecek `latest.json`, mengunduh `web-patch-vX.Y.Z.zip`, dan memverifikasi integritas **SHA-256** tanpa mengganggu transaksi kasir.
3. Setelah patch siap terpasang (*staged*), pilih salah satu momen berikut:
   - **Terapkan Saat Buka Ulang (0 Gangguan)**: Tidak perlu klik apa pun selama jam buka toko. Tutup aplikasi di akhir hari, lalu saat aplikasi dibuka kembali keesokan paginya, versi patch otomatis aktif.
   - **Terapkan Setelah Tutup Shift (< 2 Detik)**: Saat kasir menyelesaikan **Tutup Shift**, pada layar ringkasan shift akan muncul kartu **"Terapkan Patch vX.Y.Z Sekarang"**. Klik satu kali untuk langsung memuat versi baru.
   - **Terapkan Manual Saat Toko Senggang**: Jika keranjang kasir kosong, klik indikator pill **"Patch vX.Y.Z siap — Pasang"** di bagian bawah sidebar, atau buka **Pengaturan → Pembaruan Aplikasi & Info Versi → Terapkan Sekarang (< 2 dtk)**.

### Cara B — Cek & Pasang Manual

1. Buka **Pengaturan → Pembaruan Aplikasi & Info Versi**.
2. Klik **Cek Pembaruan Sekarang**.
3. Jika tersedia pembaruan berlabel **Patch Ringan**, baca **Keterangan Pembaruan (Yang Baru)**.
4. Pilih:
   - **Unduh & Terapkan Saat Buka Ulang** — mengunduh sekarang dan memasang otomatis ketika aplikasi dibuka kembali.
   - **Terapkan Sekarang (< 2 dtk)** — hanya tersedia saat keranjang kasir kosong.

> [!NOTE]
> **Proteksi Transaksi Aktif**: GO PoS otomatis memblokir penerapan langsung apabila keranjang kasir masih berisi item (`cart > 0`), melakukan *flush* antrean sinkronisasi LAN, serta membuat cadangan SQLite (`pre-update-*.db`) sebelum memuat patch baru.

---

## 3. Pengaman Otomatis & Cara Rollback

GO PoS dilengkapi pengaman berlapis jika sebuah patch bermasalah di perangkat tertentu:

- **Auto-Rollback (Watchdog 2-Boot)**: Setiap kali patch baru dimuat, aplikasi menunggu sinyal sehat (*boot healthy*) dari antarmuka. Jika patch gagal dimuat **2 kali berturut-turut**, aplikasi otomatis kembali ke **versi bawaan (bundled)** dan menampilkan alasan rollback di halaman Pengaturan.
- **Rollback Manual**:
  1. Buka **Pengaturan → Pembaruan Aplikasi & Info Versi**.
  2. Klik **Kembalikan ke Versi Bawaan (Rollback)**.
  3. Aplikasi langsung kembali ke versi bawaan native tanpa menyentuh data transaksi.

---

## 4. Cara Menerbitkan Hot-Patch (Untuk Developer / Admin Rilis)

Gunakan alur ini bila perubahan **hanya menyentuh frontend** (`apps/web/`). Jika ada perubahan pada kode Rust (`crates/`, `src-tauri/`), migrasi SQLite (`migrations/`), atau `capabilities`, buat **Rilis Penuh** melalui tag `vX.Y.Z` agar installer Windows & APK Android ikut dibangun.

### Opsi 1 — Melalui GitHub Actions (`workflow_dispatch`) *(Paling Praktis)*

1. Pastikan seluruh perubahan frontend sudah di-push ke branch `main`.
2. Buka tab **Actions** di GitHub → pilih workflow **[Publish Fast Web Hot-Patch (No Native Rebuild)](../.github/workflows/publish-web-patch.yml)**.
3. Klik **Run workflow**, lalu isi parameter:
   - **`patch_version`**: versi patch baru, contoh `2.6.2`.
   - **`min_native_version`**: versi native minimum yang kompatibel, contoh `2.6.1`.
   - **`release_notes`**: daftar perubahan dalam format Markdown bullet (akan tampil di modal *Keterangan Pembaruan* di aplikasi).
4. Klik **Run workflow**. Dalam ~1–2 menit, workflow akan:
   - Menjalankan `pnpm test:web` dan `pnpm build:web`.
   - Mengemas `apps/web/dist` menjadi `web-patch-v2.6.2.zip` + `web-patch-v2.6.2.zip.sha256`.
   - Menggabungkan blok `web_patch` baru ke `latest.json` (tetap mempertahankan tautan installer Windows & APK Android dari rilis native terakhir).
   - Menerbitkan GitHub Release `v2.6.2-patch`.

### Opsi 2 — Melalui Push Tag Git (`vX.Y.Z-patch`)

```bash
git checkout main
git pull origin main
git tag -a v2.6.2-patch -m "Perbaikan tampilan laporan & struk"
git push origin v2.6.2-patch
```

Workflow `publish-web-patch.yml` otomatis berjalan dan menerbitkan paket patch beserta `latest.json` terbaru.

> [!NOTE]
> **Channel Experimental Multi-Edisi (`exp.fiyya.cloud`):** Untuk build experimental per edisi (mis. tag `exp-umkm-2.7.0-1` atau `exp-fnb-*`), workflow `.github/workflows/build-experimental.yml` menerbitkan manifest `latest-exp.json` dan `web-patch-<edition>-exp-<ver>.zip` terpisah di `https://exp.fiyya.cloud/releases/exp/<edition>/` sesuai `config/editions.json`.

---

## 5. Pemecahan Masalah Singkat

| Gejala | Penyebab Umum | Solusi |
| :--- | :--- | :--- |
| Android: **"Aplikasi tidak diinstal karena paket ini bentrok dengan paket yang sudah ada"** | APK baru ditandatangani dengan *signing keystore* berbeda dari versi lama yang terpasang di HP (mis. upgrade dari `v2.5.0` lokal ke build CI) | **1x migrasi aman**: Backup database (`.db`) di **Pengaturan → Cadangan Data** → Uninstall versi lama → Install APK terbaru → **Restore `.db`**. Setelah berada di rilis CI ber-keystore permanen, semua update berikutnya bisa ditimpa langsung tanpa uninstall. *(Jika developer masih memiliki file `kasmini-release.jks` dari `v2.5.0`, jalankan `./scripts/setup-android-signing.sh /path/ke/kasmini-release.jks` lalu bangun ulang rilis agar bisa langsung menimpa `v2.5.0`).* |
| Aplikasi menampilkan **Update Native** (bukan Patch Ringan) | Versi native di perangkat lebih lama dari `min_native_version` pada `latest.json` | Pasang 1x update native ke versi minimum tersebut (mis. `v2.6.2_Hotfix`). |
| Patch tidak terdeteksi | Perangkat sedang offline atau versi aktif sudah sama dengan versi terbaru | Pastikan internet aktif, lalu klik **Cek Pembaruan Sekarang** di Pengaturan. |
| Gagal verifikasi SHA-256 | Unduhan terputus di tengah jalan | Ulangi **Cek Pembaruan Sekarang** saat sinyal stabil; file korup otomatis ditolak dan tidak dipasang. |
| Tampilan aneh setelah patch | Bug pada build frontend patch | Gunakan **Kembalikan ke Versi Bawaan (Rollback)** di Pengaturan, lalu terbitkan patch perbaikan baru. |
