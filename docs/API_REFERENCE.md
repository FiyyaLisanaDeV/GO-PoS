# Referensi REST API — GO PoS & GO UMKM Control Plane (`services/license-server`)

Base URL Produksi/Experimental: **`https://exp.fiyya.cloud`**  
Database: **PostgreSQL 16** (produksi) & **SQLite in-memory** (pengujian otomatis).  
Batas Payload Default: `32 KB` (khusus `/v1/umkm/sync/push` `256 KB` dan `/v1/umkm/proofs` `1 MB`).

---

## 1. Autentikasi Header & Keamanan

| Skema | Header / Cookie | Penggunaan |
| :--- | :--- | :--- |
| **User / Staf Cloud** | `Authorization: Bearer <session_token>` | Semua endpoint `/v1/auth/*` (terproteksi) & `/v1/umkm/*`. Terikat ketat ke `account.tenant_id` & `account.role`. |
| **Admin Pusat** | Cookie `gopos_admin_session` (HttpOnly Ed25519) **atau** header `x-admin-token: <LICENSE_ADMIN_TOKEN>` | Semua endpoint `/v1/admin/*` dan UI `/admin`. |

---

## 2. Kesehatan Server, Telemetri & Lisensi Publik

| Method | Endpoint | Deskripsi |
| :---: | :--- | :--- |
| `GET` | `/v1/health` | Status server, `public_key_b64` Ed25519, `server_time_unix`, kesiapan QRIS billing. |
| `POST` | `/v1/telemetry/ping` | Heartbeat instalasi perangkat (mendukung identifikasi hot-leads). |
| `POST` | `/v1/telemetry/download-click` | Pencatatan klik unduhan. |
| `POST` | `/v1/licenses/trial` | Inisiasi trial 14 hari terikat `device_id`. |
| `POST` | `/v1/licenses/lease/refresh` | Perbarui signed Ed25519 license lease (14 hari untuk Active/Trial; 30 menit untuk Grace). |
| `POST` | `/v1/licenses/migrate-device` | Migrasi lisensi dari device lama ke Hardware-ID baru (Bearer). |
| `POST` | `/v1/billing/invoices` | Buat tagihan langganan QRIS Dinamis EMVCo dengan Diskon Validasi Unik. |
| `GET` | `/v1/billing/invoices/{id}` | Cek status tagihan (`PENDING` / `PAID` / `EXPIRED`). |

---

## 3. Cloud Auth & Manajemen Staf Mandiri oleh Owner (`/v1/auth/*`)

### 3.1. Autentikasi Akun
| Method | Endpoint | Auth | Deskripsi |
| :---: | :--- | :---: | :--- |
| `POST` | `/v1/auth/signup` | Publik | Daftar akun `OWNER` baru. Menerima `business_mode`: `CAFE_FNB`, `KELONTONG`, `RETAIL`, `PPOB_BRILINK` (otomatis memetakan `edition_id`). |
| `POST` | `/v1/auth/login` | Publik | Login email + password. Menegakkan kuota `max_devices` aktif per akun. Mengembalikan `session_token`, `account`, `license_bundle`, `pro_offline_eligible`, & `signed_pro_offline_auth` (hanya untuk Pro/Bisnis `ACTIVE`). |
| `GET` | `/v1/auth/google/start` | Publik | Mulai alur Google OAuth (multi-scheme redirect `gopos://`, `gopos-*://`, `goumkm://`). |
| `GET` | `/v1/auth/google/callback` | Publik | Callback Google OAuth → menerbitkan tiket sekali pakai (`gtk_*`). |
| `POST` | `/v1/auth/google/exchange` | Publik | Tukar tiket OAuth menjadi `CloudAuthResponse`. |
| `POST` | `/v1/auth/forgot-password` | Publik | Kirim / generate OTP reset password (berlaku 15 menit). |
| `POST` | `/v1/auth/reset-password` | Publik | Reset password menggunakan OTP. |
| `GET` | `/v1/auth/me` | Bearer | **Endpoint Wajib Initial Online Sync:** mengembalikan profil terbaru (`role`, `assigned_outlet_id`, `edition_id`, `max_outlets`, `max_devices`), status blokir, `license_bundle`, dan `signed_pro_offline_auth`. |
| `PATCH` | `/v1/auth/profile` | Bearer | Ubah nama, nama toko, & `business_mode`. |
| `POST` | `/v1/auth/change-password` | Bearer | Ganti password sendiri. |
| `GET` | `/v1/auth/devices` | Bearer | Daftar sesi HP aktif milik akun ini. |
| `POST` | `/v1/auth/devices/{session_id}/revoke` | Bearer | Cabut sesi 1 HP tertentu. |
| `POST` | `/v1/auth/logout` | Bearer | Keluar dan cabut sesi saat ini. |
| `DELETE` | `/v1/auth/account` | Bearer | Penghapusan akun permanen dari dalam aplikasi (kepatuhan Google Play). |
| `POST` | `/v1/auth/delete-by-otp` | Publik | Penghapusan akun via web menggunakan OTP email. |

### 3.2. Manajemen Staf/Kasir oleh Owner (`/v1/auth/staff*`)
| Method | Endpoint | Role | Deskripsi |
| :---: | :--- | :---: | :--- |
| `GET` | `/v1/auth/staff` | `OWNER`, `SUPERVISOR` | Daftar seluruh anggota/staf dalam `tenant_id` yang sama. |
| `POST` | `/v1/auth/staff` | `OWNER` | Buat akun `CASHIER` atau `SUPERVISOR` baru dalam `tenant_id` Owner (dapat dikunci ke `assigned_outlet_id`). |
| `PATCH` | `/v1/auth/staff/{account_id}` | `OWNER` | Ubah nama, role, `assigned_outlet_id`, status `is_disabled`, atau `new_password` staf. |
| `DELETE` | `/v1/auth/staff/{account_id}` | `OWNER` | Hapus permanen akun staf beserta seluruh sesinya (tidak bisa menghapus `OWNER`). |

---

## 4. Centralized Account Management — Admin Control Plane (`/v1/admin/*` & `/admin`)

Panel Web terpusat tersedia di **`GET /admin`** (dilindungi login cookie `POST /v1/admin/login`).

| Method | Endpoint | Deskripsi |
| :---: | :--- | :--- |
| `GET` | `/v1/admin/cloud-accounts?q=&edition=&status=` | Daftar seluruh user lintas edisi diperkaya `active_sessions_count`, `outlet_count`, `license_tier`, `license_state`, `subscription_ends_at_unix`, serta OTP sandbox aktif. |
| `POST` | `/v1/admin/cloud-accounts` | Buat akun user baru langsung dari panel admin (termasuk `edition_id`, `business_mode`, `role`, `max_outlets`, `max_devices`, `admin_notes`, dan opsional `grant_tier` + `grant_days`). |
| `GET` | `/v1/admin/cloud-accounts/{account_id}/detail` | Detail lengkap 1 user: profil, daftar sesi HP aktif, daftar lisensi HW-ID, daftar staf satu tenant, & daftar merchant UMKM (jumlah entri + last sync). |
| `PATCH` | `/v1/admin/cloud-accounts/{account_id}` | Edit profil, edisi, mode usaha, role, `assigned_outlet_id`, kuota `max_outlets` & `max_devices`, `admin_notes`, dan `is_disabled`. |
| `POST` | `/v1/admin/cloud-accounts/{account_id}/license` | Grant / perpanjang / ubah tier lisensi (`pro_monthly`, `pro_annual`, `bisnis_monthly`, `bisnis_annual`, `trial`) + `duration_days` langsung tanpa invoice manual. |
| `POST` | `/v1/admin/cloud-accounts/{account_id}/reset-password` | Set password baru oleh Admin (Argon2id) + cabut seluruh sesi aktif user. |
| `POST` | `/v1/admin/cloud-accounts/{account_id}/sessions/{session_id}/revoke` | Cabut sesi 1 HP spesifik. |
| `POST` | `/v1/admin/cloud-accounts/{account_id}/toggle-disable` | Blokir / aktifkan kembali akun (saat diblokir, semua sesi langsung dicabut). |
| `POST` | `/v1/admin/cloud-accounts/{account_id}/revoke-sessions` | Paksa logout semua HP milik akun tersebut. |
| `DELETE` | `/v1/admin/cloud-accounts/{account_id}` | Hapus akun permanen + audit event `ADMIN_ACCOUNT_DELETED`. |
| `POST` | `/v1/admin/licenses/{device_id}/unbind-device` | Lepas ikatan Hardware-ID & pindahkan lisensi ke perangkat pengganti. |
| `POST` | `/v1/admin/licenses/{device_id}/revoke` | Cabut (`REVOKED`) lisensi perangkat tertentu. |
| `GET` / `PUT` | `/v1/admin/settings/qris` | Lihat & perbarui payload QRIS Statis penagihan SaaS. |
| `GET` / `POST` | `/v1/admin/invoices` & `/v1/admin/invoices/{id}/approve` | Antrean invoice & approve pembayaran 1-klik. |
| `GET` | `/v1/admin/security/events` | Audit trail insiden keamanan & aksi sensitif admin. |
| `GET` | `/v1/admin/telemetry/summary` & `/export.csv` | Ringkasan instalasi, hot-leads, & ekspor CSV. |

---

## 5. GO UMKM Multi-Merchant & Multi-HP Sync API (`/v1/umkm/*`)

Seluruh endpoint wajib menyertakan `Authorization: Bearer <session_token>`. Isolasi mutlak per `tenant_id`; akun `CASHIER` dibatasi hanya ke `assigned_outlet_id`.

| Method | Endpoint | Limit Body | Deskripsi |
| :---: | :--- | :---: | :--- |
| `GET` | `/v1/umkm/outlets` | 32 KB | Daftar merchant/outlet milik tenant (otomatis terfilter ke `assigned_outlet_id` untuk `CASHIER`). |
| `POST` | `/v1/umkm/outlets` | 32 KB | Buat/daftarkan merchant baru (hanya `OWNER`/`SUPERVISOR`; menegakkan kuota `max_outlets`). Idempoten bila `outlet_id` sudah ada milik tenant yang sama. |
| `POST` | `/v1/umkm/sync/push` | **256 KB** | Kirim batch `{ outlet_id, device_id, entries[], voids[], shifts[], config? }`. Insert `entries` bersifat **idempoten** (`ON CONFLICT (entry_id) DO NOTHING`, maks 500 entri/push). Mengembalikan `{ accepted, duplicates, config_applied, max_seq, server_time_unix }`. |
| `GET` | `/v1/umkm/sync/pull?outlet_id=&since_seq=0&since_unix=0` | 32 KB | Tarik delta entri `server_seq > since_seq` (maks 1000/halaman), `voided_entry_ids`, `shifts` terbaru, `outlet` config terbaru, `max_seq`, `has_more`, dan `server_time_unix`. |
| `GET` | `/v1/umkm/summary/multi-outlet?since_unix=0` | 32 KB | Rekap konsolidasi laba bersih, dana masuk, dana keluar, & jumlah transaksi seluruh merchant milik tenant (ditolak `403` untuk `CASHIER`). |
| `POST` | `/v1/umkm/proofs` | **1 MB** | Unggah foto bukti transaksi masuk ber-watermark timestamp (`data:image/*`, maks 350.000 karakter) agar terbaca lintas HP. |
| `GET` | `/v1/umkm/proofs/{proof_id}` | 32 KB | Ambil foto bukti berdasarkan `proof_id` (diverifikasi kepemilikan `tenant_id` & akses outlet; tenant lain ditolak `403`). |
