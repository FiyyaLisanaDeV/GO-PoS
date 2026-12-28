# Panduan Setup VPS Experimental (`exp.fiyya.cloud` — `43.173.32.238`)

Paket ini menyiapkan server unduhan build **GO PoS EXP** (*self-hosted* HTTPS TLS 1.3 via **Caddy**) di VPS Ubuntu Anda sehingga aplikasi Android Experimental dapat mengunduh APK & Web Hot-Patch langsung dari `https://exp.fiyya.cloud/releases/exp/` tanpa terbentur `HTTP 404` repo GitHub Private.

## Langkah 1 — Login ke VPS & Ganti Password Default
```bash
ssh ubuntu@43.173.32.238
passwd   # Segera ganti password default VPS Anda
```

## Langkah 2 — Jalankan Skrip Bootstrap VPS
Salin folder `deploy/vps-experimental/` ke VPS (atau buat filenya di `/opt/gopos-exp`), lalu jalankan:
```bash
sudo bash setup-vps.sh exp.fiyya.cloud
```

Skrip akan otomatis:
1. Memasang **Docker**, **UFW Firewall** (`22`, `80`, `443`), dan **Fail2Ban**.
2. Membuat user khusus `gopos-deploy` yang hanya memiliki akses tulis ke `/srv/gopos-releases/exp`.
3. Menjalankan **Caddy** dengan sertifikat **Let's Encrypt TLS 1.3** otomatis untuk `https://exp.fiyya.cloud`.
4. Mencetak **SSH Private Key** (`github_actions_ed25519`) untuk dimasukkan ke GitHub Secrets.

## Langkah 3 — Tambahkan GitHub Repository Secrets
Buka **GitHub → `FiyyaLisanaDeV/GO-PoS` → Settings → Secrets and variables → Actions**, lalu tambahkan 3 secret berikut:
- `VPS_EXP_HOST` = `exp.fiyya.cloud`
- `VPS_EXP_USER` = `gopos-deploy`
- `VPS_EXP_SSH_KEY` = *(tempel seluruh isi private key dari output `setup-vps.sh`)*

## Langkah 4 — Verifikasi Server & Jalankan `license-server`
```bash
# Cek kesehatan Control Plane (Centralized Account Management + UMKM Sync)
curl -s https://exp.fiyya.cloud/v1/health

# Cek manifest rilis GO UMKM Experimental
curl -s https://exp.fiyya.cloud/releases/exp/umkm/latest-exp.json
```

### Struktur Direktori Rilis Multi-Edisi di VPS
- `https://exp.fiyya.cloud/releases/exp/umkm/` → **GO UMKM EXP** (`app-umkm-experimental.apk` + `latest-exp.json`)
- `https://exp.fiyya.cloud/releases/exp/fnb/` → **GO PoS F&B EXP**
- `https://exp.fiyya.cloud/releases/exp/kelontong/` → **GO PoS Kelontong EXP**
- `https://exp.fiyya.cloud/releases/exp/retail/` → **GO PoS Retail EXP**
- `https://exp.fiyya.cloud/releases/exp/` → **GO PoS All EXP**
- `https://fiyya.cloud/` → Landing page resmi (auto-deploy via `.github/workflows/deploy-vps-landing.yml`)
- `https://exp.fiyya.cloud/admin` → **Centralized Account Management Console** (kelola user, lisensi, kuota outlet/HP, unbind HW-ID, reset password, QRIS billing, & log keamanan)

### Memperbarui `license-server` di VPS
Setiap ada perubahan pada `services/license-server/` atau `config/editions.json` (Dockerfile sudah menyertakan `COPY config ./config`):
```bash
cd <folder-repo-GO-PoS-di-VPS>
git pull origin experimental
cd deploy/vps-experimental
docker compose up -d --build license-server
```
Workflow `.github/workflows/build-experimental.yml` juga akan otomatis mem-build & restart `license-server` bila repo VPS berada di salah satu path standar (`/srv/gopos`, `/opt/gopos-exp`, `/root/GO-PoS`, atau `$HOME/GO-PoS`).

