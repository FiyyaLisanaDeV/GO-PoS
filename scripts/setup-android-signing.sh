#!/usr/bin/env bash
# ============================================================================
# GO PoS — Setup 1x Permanent Android Release Keystore -> GitHub Secrets
# ============================================================================
# Kegunaan:
#   Memasang keystore Android permanen ke GitHub Secrets agar semua rilis APK
#   dari GitHub Actions memakai sertifikat yang sama (bisa langsung menimpa
#   versi sebelumnya tanpa error "paket bentrok dengan paket yang sudah ada").
#
# Penggunaan:
#   1) Menggunakan keystore lama (mis. kasmini-release.jks dari v2.5.0):
#      ./scripts/setup-android-signing.sh /path/ke/kasmini-release.jks
#
#   2) Membuat keystore permanen baru:
#      ./scripts/setup-android-signing.sh --generate
# ============================================================================
set -euo pipefail

if ! command -v keytool >/dev/null 2>&1; then
  echo "ERROR: keytool tidak ditemukan. Pastikan JDK 17+ terpasang." >&2
  exit 1
fi

MODE="existing"
KEYSTORE_PATH="${1:-}"
if [ "$KEYSTORE_PATH" = "--generate" ]; then
  MODE="generate"
  KEYSTORE_PATH="${2:-$HOME/.gopos-android-release.jks}"
fi

if [ "$MODE" = "existing" ] && [ -z "$KEYSTORE_PATH" ]; then
  echo "Pemakaian:"
  echo "  $0 /path/ke/kasmini-release.jks   # Pakai keystore lama (bisa timpa v2.5.0)"
  echo "  $0 --generate [path_output.jks]   # Buat keystore permanen baru"
  exit 1
fi

if [ "$MODE" = "generate" ]; then
  if [ -f "$KEYSTORE_PATH" ]; then
    echo "ERROR: File keystore sudah ada di $KEYSTORE_PATH" >&2
    exit 1
  fi
  read -r -p "Key Alias [gopos]: " KEY_ALIAS
  KEY_ALIAS="${KEY_ALIAS:-gopos}"
  read -r -s -p "Keystore Password (min. 6 karakter): " STORE_PASS
  echo ""
  read -r -s -p "Key Password (kosongkan jika sama): " KEY_PASS
  echo ""
  KEY_PASS="${KEY_PASS:-$STORE_PASS}"

  keytool -genkeypair -v \
    -keystore "$KEYSTORE_PATH" \
    -storepass "$STORE_PASS" \
    -keypass "$KEY_PASS" \
    -alias "$KEY_ALIAS" \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -dname "CN=GO PoS, OU=Retail POS, O=GO PoS, L=Indonesia, C=ID"
  echo "==> Keystore permanen dibuat di: $KEYSTORE_PATH (simpan cadangannya di tempat aman!)"
else
  if [ ! -f "$KEYSTORE_PATH" ]; then
    echo "ERROR: Keystore tidak ditemukan: $KEYSTORE_PATH" >&2
    exit 1
  fi
  read -r -p "Key Alias (mis. kasmini-pos atau gopos): " KEY_ALIAS
  read -r -s -p "Keystore Password: " STORE_PASS
  echo ""
  read -r -s -p "Key Password (kosongkan jika sama): " KEY_PASS
  echo ""
  KEY_PASS="${KEY_PASS:-$STORE_PASS}"
fi

echo "==> Memverifikasi keystore & menampilkan SHA-256 fingerprint..."
keytool -list -v -keystore "$KEYSTORE_PATH" -alias "$KEY_ALIAS" -storepass "$STORE_PASS" | grep -E "Alias name|Owner|SHA256:"

B64_CONTENT="$(base64 < "$KEYSTORE_PATH" | tr -d '\r\n ')"

if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
  echo "==> Mengunggah 4 secret Android ke GitHub Repository Secrets..."
  printf '%s' "$B64_CONTENT" | gh secret set ANDROID_KEYSTORE_BASE64
  printf '%s' "$STORE_PASS"  | gh secret set ANDROID_KEYSTORE_PASSWORD
  printf '%s' "$KEY_ALIAS"   | gh secret set ANDROID_KEY_ALIAS
  printf '%s' "$KEY_PASS"    | gh secret set ANDROID_KEY_PASSWORD
  echo "==> Selesai! Semua rilis Android berikutnya dari GitHub Actions akan memakai keystore ini."
else
  echo "WARN: gh CLI tidak login. Tambahkan manual 4 secret ini di GitHub -> Settings -> Secrets -> Actions:"
  echo "  ANDROID_KEYSTORE_BASE64   = (salin output: base64 < \"$KEYSTORE_PATH\" | tr -d '\\n')"
  echo "  ANDROID_KEYSTORE_PASSWORD = <password keystore Anda>"
  echo "  ANDROID_KEY_ALIAS         = $KEY_ALIAS"
  echo "  ANDROID_KEY_PASSWORD      = <password key Anda>"
fi
