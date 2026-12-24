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

## Langkah 4 — Verifikasi Server
```bash
curl -s https://exp.fiyya.cloud/health
# Expected: {"status":"ok","channel":"experimental","host":"exp.fiyya.cloud"}
```
Setelah itu, setiap push tag **`exp-*`** (mis. `exp-2.7.0-1`) atau jalankan manual workflow **`Build & Publish Experimental (Android + VPS)`** di GitHub Actions akan otomatis membangun **GO PoS EXP** dan mengunggahnya ke `https://exp.fiyya.cloud/releases/exp/`.
