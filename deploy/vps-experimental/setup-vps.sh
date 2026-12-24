#!/usr/bin/env bash
set -euo pipefail

# GO PoS Experimental VPS Bootstrap (Ubuntu 22.04/24.04 — exp.fiyya.cloud)
# Jalankan di VPS dari dalam folder clone repo `deploy/vps-experimental`:
#   sudo bash setup-vps.sh

DOMAIN="${1:-exp.fiyya.cloud}"
DEPLOY_USER="gopos-deploy"
RELEASE_ROOT="/srv/gopos-releases"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "==> [1/6] Installing Docker, UFW, Fail2Ban, OpenSSL, rsync..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y ca-certificates curl gnupg ufw fail2ban rsync openssl

if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker
systemctl enable --now fail2ban

echo "==> [2/6] Configuring UFW firewall (22, 80, 443)..."
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

echo "==> [3/6] Creating dedicated deploy user (${DEPLOY_USER}) & release directories..."
if ! id -u "${DEPLOY_USER}" >/dev/null 2>&1; then
  useradd -m -s /bin/bash "${DEPLOY_USER}"
fi
mkdir -p "${RELEASE_ROOT}/exp" "/home/${DEPLOY_USER}/.ssh"
chown -R "${DEPLOY_USER}:${DEPLOY_USER}" "${RELEASE_ROOT}" "/home/${DEPLOY_USER}/.ssh"
chmod 755 "${RELEASE_ROOT}" "${RELEASE_ROOT}/exp"
chmod 700 "/home/${DEPLOY_USER}/.ssh"

KEY_PATH="/home/${DEPLOY_USER}/.ssh/github_actions_ed25519"
if [ ! -f "${KEY_PATH}" ]; then
  ssh-keygen -t ed25519 -N "" -C "github-actions@gopos-exp" -f "${KEY_PATH}"
  cat "${KEY_PATH}.pub" >> "/home/${DEPLOY_USER}/.ssh/authorized_keys"
  chown -R "${DEPLOY_USER}:${DEPLOY_USER}" "/home/${DEPLOY_USER}/.ssh"
  chmod 600 "/home/${DEPLOY_USER}/.ssh/authorized_keys" "${KEY_PATH}"
fi

echo "==> [4/6] Menyiapkan file .env (otomatis generate secret kuat bila belum ada)..."
cd "${SCRIPT_DIR}"
if [ ! -f ".env" ]; then
  PG_PASS="$(openssl rand -hex 24)"
  ADM_TOK="$(openssl rand -hex 24)"
  ED_SEED="$(openssl rand -hex 32)"
  cat > .env <<EOF
POSTGRES_PASSWORD=${PG_PASS}
LICENSE_ADMIN_TOKEN=${ADM_TOK}
LICENSE_ED25519_SEED_HEX=${ED_SEED}
BILLING_STATIC_QRIS=
ENABLE_TEST_SANDBOX_TIER=true
EOF
  chmod 600 .env
  echo "File .env berhasil dibuat otomatis."
else
  echo "File .env sudah ada (dipertahankan)."
fi

echo "==> [5/6] Membangun & menjalankan Caddy + PostgreSQL + License Server (${DOMAIN})..."
docker compose up -d --build

echo "==> [6/6] Setup selesai! Menunggu container sehat (5 detik)..."
sleep 5
docker compose ps

ADMIN_TOKEN_DISPLAY="$(grep '^LICENSE_ADMIN_TOKEN=' .env | cut -d'=' -f2-)"

echo ""
echo "=================================================================="
echo " PANEL ADMIN WEB SIAP DIAKSES:"
echo "   URL         : https://${DOMAIN}/admin"
echo "   Admin Token : ${ADMIN_TOKEN_DISPLAY}"
echo "   (Anda bisa langsung upload/tempel QRIS Statis di halaman /admin!)"
echo ""
echo " VERIFIKASI:"
echo "   curl -s https://${DOMAIN}/v1/health"
echo ""
echo " 3 GITHUB REPOSITORY SECRETS (FiyyaLisanaDeV/GO-PoS):"
echo "   - VPS_EXP_HOST    = ${DOMAIN}"
echo "   - VPS_EXP_USER    = ${DEPLOY_USER}"
echo "   - VPS_EXP_SSH_KEY = (salin isi private key di bawah)"
echo "=================================================================="
echo ""
cat "${KEY_PATH}"
echo ""
