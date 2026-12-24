#!/usr/bin/env bash
set -euo pipefail

# GO PoS Experimental VPS Bootstrap (Ubuntu 22.04/24.04 — exp.fiyya.cloud)
# Run on VPS as ubuntu/root: sudo bash setup-vps.sh

DOMAIN="${1:-exp.fiyya.cloud}"
DEPLOY_USER="gopos-deploy"
RELEASE_ROOT="/srv/gopos-releases"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "==> [1/5] Installing Docker, UFW, and Fail2Ban..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y ca-certificates curl gnupg ufw fail2ban rsync

if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker
systemctl enable --now fail2ban

echo "==> [2/5] Configuring UFW firewall (22, 80, 443)..."
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

echo "==> [3/5] Creating dedicated deploy user (${DEPLOY_USER}) & release directories..."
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

echo "==> [4/5] Starting Caddy HTTPS Release Server for ${DOMAIN}..."
cd "${SCRIPT_DIR}"
docker compose up -d

echo "==> [5/5] Setup Complete!"
echo ""
echo "=================================================================="
echo " 1) Verifikasi HTTPS (tunggu ~10 detik untuk Let's Encrypt):"
echo "    curl -I https://${DOMAIN}/health"
echo ""
echo " 2) Tambahkan 3 GitHub Repository Secrets di FiyyaLisanaDeV/GO-PoS:"
echo "    - VPS_EXP_HOST    = ${DOMAIN}"
echo "    - VPS_EXP_USER    = ${DEPLOY_USER}"
echo "    - VPS_EXP_SSH_KEY = (salin isi private key di bawah)"
echo "=================================================================="
echo ""
cat "${KEY_PATH}"
echo ""
echo "PENTING: Setelah Anda menambahkan SSH key pribadi Anda ke /home/ubuntu/.ssh/authorized_keys,"
echo "nonaktifkan login password SSH di /etc/ssh/sshd_config (PasswordAuthentication no) dan restart ssh!"
