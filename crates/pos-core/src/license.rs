use crate::error::{DomainError, DomainResult};
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use ed25519_dalek::{Signature, Signer, SigningKey, Verifier, VerifyingKey};
use serde::{Deserialize, Serialize};

/// Durasi standar dalam detik.
pub const TRIAL_DURATION_SECS: i64 = 14 * 24 * 3600; // 14 hari
pub const SANDBOX_DURATION_SECS: i64 = 7 * 24 * 3600; // 7 hari (paket uji coba QRIS Rp 1.500)
pub const OFFLINE_LEASE_DURATION_SECS: i64 = 14 * 24 * 3600; // 14 hari offline-first saat ACTIVE/TRIAL
pub const GRACE_PERIOD_DURATION_SECS: i64 = 7 * 24 * 3600; // 7 hari masa tenggang (STRICT ONLINE-ONLY)
pub const ONLINE_GRACE_TOKEN_TTL_SECS: i64 = 30 * 60; // 30 menit token sesi online saat GRACE_PERIOD
pub const MONTHLY_DURATION_SECS: i64 = 30 * 24 * 3600; // 30 hari
pub const ANNUAL_DURATION_SECS: i64 = 365 * 24 * 3600; // 365 hari

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SubscriptionTier {
    Trial,
    TestSandbox,
    ProMonthly,
    ProAnnual,
    BisnisMonthly,
    BisnisAnnual,
}

impl SubscriptionTier {
    pub fn as_str(self) -> &'static str {
        match self {
            SubscriptionTier::Trial => "trial",
            SubscriptionTier::TestSandbox => "test_sandbox",
            SubscriptionTier::ProMonthly => "pro_monthly",
            SubscriptionTier::ProAnnual => "pro_annual",
            SubscriptionTier::BisnisMonthly => "bisnis_monthly",
            SubscriptionTier::BisnisAnnual => "bisnis_annual",
        }
    }

    pub fn from_str_checked(raw: &str) -> DomainResult<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "trial" => Ok(SubscriptionTier::Trial),
            "test_sandbox" => Ok(SubscriptionTier::TestSandbox),
            "pro_monthly" => Ok(SubscriptionTier::ProMonthly),
            "pro_annual" => Ok(SubscriptionTier::ProAnnual),
            "bisnis_monthly" => Ok(SubscriptionTier::BisnisMonthly),
            "bisnis_annual" => Ok(SubscriptionTier::BisnisAnnual),
            other => Err(DomainError::Validation(format!(
                "Paket langganan tidak dikenal: '{other}'"
            ))),
        }
    }

    /// Harga dasar dalam Rupiah (0% surcharge; saat billing QRIS dikurangi Diskon Validasi Unik -Rp 1..-Rp 499).
    pub fn base_price_idr(self) -> i64 {
        match self {
            SubscriptionTier::Trial => 0,
            SubscriptionTier::TestSandbox => 1_500,
            SubscriptionTier::ProMonthly => 80_000,
            SubscriptionTier::ProAnnual => 800_000, // Hemat 2 bulan
            SubscriptionTier::BisnisMonthly => 199_000,
            SubscriptionTier::BisnisAnnual => 1_990_000, // Hemat 2 bulan
        }
    }

    pub fn duration_secs(self) -> i64 {
        match self {
            SubscriptionTier::Trial => TRIAL_DURATION_SECS,
            SubscriptionTier::TestSandbox => SANDBOX_DURATION_SECS,
            SubscriptionTier::ProMonthly | SubscriptionTier::BisnisMonthly => MONTHLY_DURATION_SECS,
            SubscriptionTier::ProAnnual | SubscriptionTier::BisnisAnnual => ANNUAL_DURATION_SECS,
        }
    }

    pub fn max_devices(self) -> u32 {
        match self {
            SubscriptionTier::Trial | SubscriptionTier::TestSandbox => 1,
            SubscriptionTier::ProMonthly | SubscriptionTier::ProAnnual => 2,
            SubscriptionTier::BisnisMonthly | SubscriptionTier::BisnisAnnual => 10,
        }
    }

    /// Hanya paket berbayar Pro/Bisnis aktif yang berhak melakukan Login Offline tanpa internet.
    pub fn is_pro_offline_eligible(self) -> bool {
        matches!(
            self,
            SubscriptionTier::ProMonthly
                | SubscriptionTier::ProAnnual
                | SubscriptionTier::BisnisMonthly
                | SubscriptionTier::BisnisAnnual
        )
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum LicenseState {
    Trial,
    Active,
    GracePeriod,
    ReadOnly,
    Revoked,
}

impl LicenseState {
    pub fn as_str(self) -> &'static str {
        match self {
            LicenseState::Trial => "TRIAL",
            LicenseState::Active => "ACTIVE",
            LicenseState::GracePeriod => "GRACE_PERIOD",
            LicenseState::ReadOnly => "READ_ONLY",
            LicenseState::Revoked => "REVOKED",
        }
    }

    pub fn from_str_checked(raw: &str) -> DomainResult<Self> {
        match raw.trim().to_ascii_uppercase().as_str() {
            "TRIAL" => Ok(LicenseState::Trial),
            "ACTIVE" => Ok(LicenseState::Active),
            "GRACE_PERIOD" => Ok(LicenseState::GracePeriod),
            "READ_ONLY" => Ok(LicenseState::ReadOnly),
            "REVOKED" => Ok(LicenseState::Revoked),
            other => Err(DomainError::Validation(format!(
                "Status lisensi tidak dikenal: '{other}'"
            ))),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LicenseLeasePayload {
    pub license_id: String,
    pub tenant_id: String,
    pub store_name: String,
    pub device_id: String,
    pub tier: SubscriptionTier,
    pub state: LicenseState,
    pub issued_at_unix: i64,
    pub lease_expires_at_unix: i64,
    pub subscription_ends_at_unix: i64,
    pub grace_ends_at_unix: i64,
    pub server_time_unix: i64,
    pub max_devices: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SignedLicenseLease {
    pub payload_b64: String,
    pub signature_b64: String,
}

/// Token sesi online berdurasi 30 menit — WAJIB dimiliki saat perangkat berada pada `GRACE_PERIOD`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OnlineGraceSessionPayload {
    pub license_id: String,
    pub device_id: String,
    pub issued_at_unix: i64,
    pub expires_at_unix: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SignedOnlineGraceToken {
    pub payload_b64: String,
    pub signature_b64: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum EffectiveAccessMode {
    FullOffline,
    GraceOnlineActive,
    GraceRequiresOnline,
    ReadOnlySoftLock,
    Revoked,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EffectiveLicenseAccess {
    pub mode: EffectiveAccessMode,
    pub can_transact: bool,
    pub offline_allowed: bool,
    pub can_view_reports_and_export: bool,
    pub message: String,
}

pub fn sign_license_lease(
    signing_key: &SigningKey,
    payload: &LicenseLeasePayload,
) -> DomainResult<SignedLicenseLease> {
    let json = serde_json::to_vec(payload)
        .map_err(|e| DomainError::Internal(format!("Gagal serialize license lease: {e}")))?;
    let payload_b64 = B64.encode(&json);
    let sig = signing_key.sign(payload_b64.as_bytes());
    let signature_b64 = B64.encode(sig.to_bytes());
    Ok(SignedLicenseLease {
        payload_b64,
        signature_b64,
    })
}

pub fn verify_license_lease(
    verifying_key: &VerifyingKey,
    signed: &SignedLicenseLease,
) -> DomainResult<LicenseLeasePayload> {
    let sig_bytes = B64
        .decode(signed.signature_b64.as_bytes())
        .map_err(|_| DomainError::Unauthorized("Format tanda tangan Ed25519 lisensi tidak valid".into()))?;
    let sig_arr: [u8; 64] = sig_bytes
        .try_into()
        .map_err(|_| DomainError::Unauthorized("Panjang tanda tangan Ed25519 harus 64 byte".into()))?;
    let sig = Signature::from_bytes(&sig_arr);
    verifying_key
        .verify(signed.payload_b64.as_bytes(), &sig)
        .map_err(|_| DomainError::Unauthorized("Tanda tangan Ed25519 lisensi tidak cocok (terindikasi manipulasi)".into()))?;

    let raw_json = B64
        .decode(signed.payload_b64.as_bytes())
        .map_err(|_| DomainError::Validation("Payload lisensi base64 rusak".into()))?;
    serde_json::from_slice(&raw_json)
        .map_err(|e| DomainError::Validation(format!("Payload lisensi JSON tidak valid: {e}")))
}

pub fn sign_online_grace_token(
    signing_key: &SigningKey,
    payload: &OnlineGraceSessionPayload,
) -> DomainResult<SignedOnlineGraceToken> {
    let json = serde_json::to_vec(payload)
        .map_err(|e| DomainError::Internal(format!("Gagal serialize grace token: {e}")))?;
    let payload_b64 = B64.encode(&json);
    let sig = signing_key.sign(payload_b64.as_bytes());
    let signature_b64 = B64.encode(sig.to_bytes());
    Ok(SignedOnlineGraceToken {
        payload_b64,
        signature_b64,
    })
}

pub fn verify_online_grace_token(
    verifying_key: &VerifyingKey,
    signed: &SignedOnlineGraceToken,
) -> DomainResult<OnlineGraceSessionPayload> {
    let sig_bytes = B64
        .decode(signed.signature_b64.as_bytes())
        .map_err(|_| DomainError::Unauthorized("Format tanda tangan grace token tidak valid".into()))?;
    let sig_arr: [u8; 64] = sig_bytes
        .try_into()
        .map_err(|_| DomainError::Unauthorized("Panjang tanda tangan grace token harus 64 byte".into()))?;
    let sig = Signature::from_bytes(&sig_arr);
    verifying_key
        .verify(signed.payload_b64.as_bytes(), &sig)
        .map_err(|_| DomainError::Unauthorized("Tanda tangan grace token tidak cocok".into()))?;

    let raw_json = B64
        .decode(signed.payload_b64.as_bytes())
        .map_err(|_| DomainError::Validation("Payload grace token base64 rusak".into()))?;
    serde_json::from_slice(&raw_json)
        .map_err(|e| DomainError::Validation(format!("Payload grace token JSON tidak valid: {e}")))
}

/// Menghitung hak akses efektif perangkat berdasarkan Ed25519 Lease + Online Grace Token (30 mnt).
///
/// Aturan utama:
/// 1. `TRIAL` / `ACTIVE` yang masih dalam masa berlaku lease -> **Offline-First** (`FULL_OFFLINE`).
/// 2. `GRACE_PERIOD` (lewat `subscription_ends_at_unix` s/d `grace_ends_at_unix`) -> **STRICT ONLINE-ONLY**:
///    hanya boleh bertransaksi jika membawa `OnlineGraceSessionPayload` bertanda tangan server yang masih berlaku (<= 30 mnt).
/// 3. Lewat `grace_ends_at_unix` atau `READ_ONLY` -> **Read-Only Soft-Lock** (kasir terkunci, laporan/Excel/backup tetap terbuka sesuai UU PDP).
pub fn evaluate_effective_access(
    lease: &LicenseLeasePayload,
    grace_token: Option<&OnlineGraceSessionPayload>,
    now_unix: i64,
) -> EffectiveLicenseAccess {
    if lease.state == LicenseState::Revoked {
        return EffectiveLicenseAccess {
            mode: EffectiveAccessMode::Revoked,
            can_transact: false,
            offline_allowed: false,
            can_view_reports_and_export: true,
            message: "Lisensi perangkat ini telah dicabut. Hubungi admin untuk bantuan.".into(),
        };
    }

    if lease.state == LicenseState::ReadOnly || now_unix > lease.grace_ends_at_unix {
        return EffectiveLicenseAccess {
            mode: EffectiveAccessMode::ReadOnlySoftLock,
            can_transact: false,
            offline_allowed: false,
            can_view_reports_and_export: true,
            message: "Masa langganan & tenggang telah berakhir (Mode Baca-Saja). Laporan, Excel, dan Backup data Anda tetap dapat diakses."
                .into(),
        };
    }

    let in_grace = lease.state == LicenseState::GracePeriod
        || now_unix > lease.subscription_ends_at_unix;

    if in_grace {
        if let Some(gt) = grace_token {
            let matches_identity =
                gt.license_id == lease.license_id && gt.device_id == lease.device_id;
            let ttl_valid = gt.expires_at_unix >= now_unix
                && (gt.expires_at_unix - gt.issued_at_unix) <= ONLINE_GRACE_TOKEN_TTL_SECS + 60;
            if matches_identity && ttl_valid {
                return EffectiveLicenseAccess {
                    mode: EffectiveAccessMode::GraceOnlineActive,
                    can_transact: true,
                    offline_allowed: false,
                    can_view_reports_and_export: true,
                    message: "Masa tenggang aktif (Mode Online Wajib). Segera perpanjang langganan sebelum masuk Mode Baca-Saja."
                        .into(),
                };
            }
        }
        return EffectiveLicenseAccess {
            mode: EffectiveAccessMode::GraceRequiresOnline,
            can_transact: false,
            offline_allowed: false,
            can_view_reports_and_export: true,
            message: "Masa tenggang wajib koneksi internet untuk memperbarui sesi verifikasi (30 menit). Hubungkan internet atau perpanjang langganan."
                .into(),
        };
    }

    // TRIAL atau ACTIVE: cek masa berlaku Offline Lease (14 hari)
    if now_unix <= lease.lease_expires_at_unix {
        EffectiveLicenseAccess {
            mode: EffectiveAccessMode::FullOffline,
            can_transact: true,
            offline_allowed: true,
            can_view_reports_and_export: true,
            message: "Lisensi aktif (Offline-First siap digunakan).".into(),
        }
    } else {
        EffectiveLicenseAccess {
            mode: EffectiveAccessMode::GraceRequiresOnline,
            can_transact: false,
            offline_allowed: false,
            can_view_reports_and_export: true,
            message: "Lease offline 14 hari perlu disegarkan. Hubungkan perangkat ke internet sebentar untuk perpanjangan otomatis."
                .into(),
        }
    }
}

/// Payload ter-tanda tangan Ed25519 yang hanya diterbitkan oleh server bagi pengguna
/// Pro / Bisnis (`ACTIVE`) agar dapat melakukan **Login Offline** tanpa internet.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProOfflineAuthPayload {
    pub account_id: String,
    pub email: String,
    pub full_name: String,
    pub tenant_id: String,
    pub store_name: String,
    pub device_id: String,
    pub tier: SubscriptionTier,
    pub state: LicenseState,
    pub issued_at_unix: i64,
    pub lease_expires_at_unix: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SignedProOfflineAuth {
    pub payload_b64: String,
    pub signature_b64: String,
}

pub fn sign_pro_offline_auth(
    signing_key: &SigningKey,
    payload: &ProOfflineAuthPayload,
) -> DomainResult<SignedProOfflineAuth> {
    let json = serde_json::to_vec(payload)
        .map_err(|e| DomainError::Internal(format!("Gagal serialize pro offline auth: {e}")))?;
    let payload_b64 = B64.encode(&json);
    let sig = signing_key.sign(payload_b64.as_bytes());
    let signature_b64 = B64.encode(sig.to_bytes());
    Ok(SignedProOfflineAuth {
        payload_b64,
        signature_b64,
    })
}

pub fn verify_pro_offline_auth(
    verifying_key: &VerifyingKey,
    signed: &SignedProOfflineAuth,
) -> DomainResult<ProOfflineAuthPayload> {
    let sig_bytes = B64
        .decode(signed.signature_b64.as_bytes())
        .map_err(|_| DomainError::Unauthorized("Format tanda tangan Ed25519 Pro Offline tidak valid".into()))?;
    let sig_arr: [u8; 64] = sig_bytes
        .try_into()
        .map_err(|_| DomainError::Unauthorized("Panjang tanda tangan Ed25519 Pro Offline harus 64 byte".into()))?;
    let sig = Signature::from_bytes(&sig_arr);
    verifying_key
        .verify(signed.payload_b64.as_bytes(), &sig)
        .map_err(|_| DomainError::Unauthorized("Tanda tangan Ed25519 Pro Offline tidak cocok".into()))?;

    let raw_json = B64
        .decode(signed.payload_b64.as_bytes())
        .map_err(|_| DomainError::Validation("Payload Pro Offline base64 rusak".into()))?;
    serde_json::from_slice(&raw_json)
        .map_err(|e| DomainError::Validation(format!("Payload Pro Offline JSON tidak valid: {e}")))
}

/// Evaluasi ketat apakah sebuah perangkat berhak melakukan **Login Offline**:
/// - Hanya paket Pro/Bisnis (`is_pro_offline_eligible`) dengan `state == Active`
/// - `device_id` harus cocok persis
/// - `now_unix <= lease_expires_at_unix`
/// - Anti clock rollback: `now_unix + 300 >= last_seen_unix` & `now_unix + 300 >= issued_at_unix`
pub fn evaluate_pro_offline_login(
    payload: &ProOfflineAuthPayload,
    expected_device_id: &str,
    now_unix: i64,
    last_seen_unix: i64,
) -> DomainResult<()> {
    if !payload.tier.is_pro_offline_eligible() || payload.state != LicenseState::Active {
        return Err(DomainError::Forbidden(
            "Login offline hanya tersedia untuk pelanggan Pro/Bisnis aktif. Hubungkan ke internet untuk masuk."
                .into(),
        ));
    }
    if payload.device_id != expected_device_id {
        return Err(DomainError::Unauthorized(
            "Bundle Login Offline tidak terikat pada perangkat ini.".into(),
        ));
    }
    if now_unix + 300 < last_seen_unix || now_unix + 300 < payload.issued_at_unix {
        return Err(DomainError::Forbidden(
            "Jam perangkat terdeteksi mundur. Sinkronkan waktu & koneksi internet untuk masuk."
                .into(),
        ));
    }
    if now_unix > payload.lease_expires_at_unix {
        return Err(DomainError::Forbidden(
            "Masa berlaku Login Offline Pro (14 hari) habis. Hubungkan internet sebentar untuk menyegarkan sesi."
                .into(),
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_signing_key() -> SigningKey {
        SigningKey::from_bytes(&[7u8; 32])
    }

    #[test]
    fn signs_and_verifies_ed25519_lease_and_detects_tampering() {
        let sk = test_signing_key();
        let vk = sk.verifying_key();
        let now = 1_766_600_000i64;

        let payload = LicenseLeasePayload {
            license_id: "lic_01".into(),
            tenant_id: "ten_01".into(),
            store_name: "Toko Maju".into(),
            device_id: "dev_android_01".into(),
            tier: SubscriptionTier::ProMonthly,
            state: LicenseState::Active,
            issued_at_unix: now,
            lease_expires_at_unix: now + OFFLINE_LEASE_DURATION_SECS,
            subscription_ends_at_unix: now + MONTHLY_DURATION_SECS,
            grace_ends_at_unix: now + MONTHLY_DURATION_SECS + GRACE_PERIOD_DURATION_SECS,
            server_time_unix: now,
            max_devices: 2,
        };

        let signed = sign_license_lease(&sk, &payload).expect("sign");
        let verified = verify_license_lease(&vk, &signed).expect("verify");
        assert_eq!(verified, payload);

        // Tamper 1 karakter pada payload_b64 -> wajib ditolak!
        let mut tampered = signed.clone();
        tampered.payload_b64.push('A');
        assert!(verify_license_lease(&vk, &tampered).is_err());
    }

    #[test]
    fn enforces_strict_online_only_grace_period_and_readonly_soft_lock() {
        let sk = test_signing_key();
        let vk = sk.verifying_key();
        let now = 1_766_600_000i64;

        let lease = LicenseLeasePayload {
            license_id: "lic_grace".into(),
            tenant_id: "ten_02".into(),
            store_name: "Warung Berkah".into(),
            device_id: "dev_02".into(),
            tier: SubscriptionTier::ProMonthly,
            state: LicenseState::Active,
            issued_at_unix: now,
            lease_expires_at_unix: now + OFFLINE_LEASE_DURATION_SECS,
            subscription_ends_at_unix: now + 1000,
            grace_ends_at_unix: now + 1000 + GRACE_PERIOD_DURATION_SECS,
            server_time_unix: now,
            max_devices: 2,
        };

        // 1. Saat masih aktif -> Full Offline
        let active_access = evaluate_effective_access(&lease, None, now + 500);
        assert_eq!(active_access.mode, EffectiveAccessMode::FullOffline);
        assert!(active_access.can_transact);
        assert!(active_access.offline_allowed);

        // 2. Masuk Grace Period TANPA online token -> DITOLAK transaksi (strict online-only!)
        let grace_now = now + 2000;
        let grace_offline = evaluate_effective_access(&lease, None, grace_now);
        assert_eq!(grace_offline.mode, EffectiveAccessMode::GraceRequiresOnline);
        assert!(!grace_offline.can_transact);
        assert!(!grace_offline.offline_allowed);

        // 3. Masuk Grace Period DENGAN signed 30m token -> diizinkan transaksi online
        let signed_gt = sign_online_grace_token(
            &sk,
            &OnlineGraceSessionPayload {
                license_id: "lic_grace".into(),
                device_id: "dev_02".into(),
                issued_at_unix: grace_now,
                expires_at_unix: grace_now + ONLINE_GRACE_TOKEN_TTL_SECS,
            },
        )
        .unwrap();
        let gt = verify_online_grace_token(&vk, &signed_gt).unwrap();
        let grace_online = evaluate_effective_access(&lease, Some(&gt), grace_now + 60);
        assert_eq!(grace_online.mode, EffectiveAccessMode::GraceOnlineActive);
        assert!(grace_online.can_transact);
        assert!(!grace_online.offline_allowed);

        // 4. Lewat Grace Period -> Read-Only Soft-Lock (laporan/ekspor tetap boleh!)
        let after_grace = now + 1000 + GRACE_PERIOD_DURATION_SECS + 10;
        let readonly = evaluate_effective_access(&lease, Some(&gt), after_grace);
        assert_eq!(readonly.mode, EffectiveAccessMode::ReadOnlySoftLock);
        assert!(!readonly.can_transact);
        assert!(readonly.can_view_reports_and_export);
    }

    #[test]
    fn pro_offline_auth_bundle_allows_active_pro_and_blocks_trial_or_rollback() {
        let sk = test_signing_key();
        let vk = sk.verifying_key();
        let now = 1_766_600_000i64;

        let pro_payload = ProOfflineAuthPayload {
            account_id: "acc_01".into(),
            email: "owner@kopimaju.id".into(),
            full_name: "Budi Owner".into(),
            tenant_id: "ten_01".into(),
            store_name: "Kopi Maju".into(),
            device_id: "dev_pro_1".into(),
            tier: SubscriptionTier::ProMonthly,
            state: LicenseState::Active,
            issued_at_unix: now,
            lease_expires_at_unix: now + OFFLINE_LEASE_DURATION_SECS,
        };
        let signed = sign_pro_offline_auth(&sk, &pro_payload).unwrap();
        let verified = verify_pro_offline_auth(&vk, &signed).unwrap();
        assert!(evaluate_pro_offline_login(&verified, "dev_pro_1", now + 600, now).is_ok());
        // Wrong device -> rejected
        assert!(evaluate_pro_offline_login(&verified, "dev_other", now + 600, now).is_err());
        // Clock rollback -> rejected
        assert!(evaluate_pro_offline_login(&verified, "dev_pro_1", now - 3600, now).is_err());
        // Expired lease -> rejected
        assert!(evaluate_pro_offline_login(
            &verified,
            "dev_pro_1",
            now + OFFLINE_LEASE_DURATION_SECS + 10,
            now
        )
        .is_err());

        // Trial user -> ALWAYS rejected for offline login
        let mut trial_payload = pro_payload.clone();
        trial_payload.tier = SubscriptionTier::Trial;
        trial_payload.state = LicenseState::Trial;
        assert!(evaluate_pro_offline_login(&trial_payload, "dev_pro_1", now + 60, now).is_err());
    }
}
