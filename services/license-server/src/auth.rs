use crate::{
    auth_db::{CloudAccountRecord, CloudSessionRecord, OAuthStateRecord, PasswordResetOtpRecord},
    build_signed_lease_bundle, check_and_record_rate_limit, effective_state_for_record,
    extract_client_ip, now_unix, require_admin, ApiError, ApiResult, AppState,
    LicenseRefreshResponse,
};
use argon2::password_hash::phc::PasswordHash;
use argon2::password_hash::{PasswordHasher, PasswordVerifier};
use argon2::Argon2;
use axum::{
    extract::{Path, Query, State},
    http::{header, HeaderMap},
    response::{Html, IntoResponse, Redirect, Response},
    Json,
};
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use pos_core::{
    license::{
        sign_pro_offline_auth, LicenseState, ProOfflineAuthPayload, SignedProOfflineAuth,
        OFFLINE_LEASE_DURATION_SECS,
    },
    DomainError,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

const SESSION_TTL_SECS: i64 = 30 * 24 * 3600; // 30 hari sesi cloud
const OTP_TTL_SECS: i64 = 15 * 60; // 15 menit
const OTP_MAX_ATTEMPTS: i64 = 5;
const OAUTH_STATE_TTL_SECS: i64 = 10 * 60; // 10 menit
const OAUTH_TICKET_TTL_SECS: i64 = 90; // 90 detik sekali pakai

pub fn hash_password(raw: &str) -> Result<String, DomainError> {
    Argon2::default()
        .hash_password(raw.as_bytes())
        .map(|h| h.to_string())
        .map_err(|e| DomainError::Internal(format!("Gagal hash password: {e}")))
}

pub fn verify_password(raw: &str, hash: &str) -> bool {
    let Ok(parsed) = PasswordHash::new(hash) else {
        return false;
    };
    Argon2::default()
        .verify_password(raw.as_bytes(), &parsed)
        .is_ok()
}

pub fn sha256_hex(input: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(input.as_bytes());
    hex::encode(hasher.finalize())
}

fn generate_6_digit_otp() -> String {
    let u = ulid::Ulid::generate().0;
    let num = (u % 900_000) + 100_000;
    format!("{num:06}")
}

fn generate_session_token() -> String {
    format!("gps_{}_{}", ulid::Ulid::generate(), ulid::Ulid::generate())
}

pub(crate) fn validate_email(raw: &str) -> Result<String, DomainError> {
    let email = raw.trim().to_ascii_lowercase();
    if email.len() < 5 || email.len() > 160 || !email.contains('@') || !email.contains('.') {
        return Err(DomainError::Validation(
            "Format email tidak valid.".into(),
        ));
    }
    Ok(email)
}

fn extract_bearer_token(headers: &HeaderMap) -> Option<String> {
    let raw = headers.get(header::AUTHORIZATION)?.to_str().ok()?;
    let stripped = raw.strip_prefix("Bearer ").or_else(|| raw.strip_prefix("bearer "))?;
    let trimmed = stripped.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

pub(crate) fn normalize_business_mode(raw: Option<&str>) -> String {
    match raw.map(|s| s.trim().to_ascii_uppercase()).as_deref() {
        Some("CAFE_FNB") => "CAFE_FNB".to_string(),
        Some("KELONTONG") => "KELONTONG".to_string(),
        Some("PPOB_BRILINK") => "PPOB_BRILINK".to_string(),
        _ => "RETAIL".to_string(),
    }
}

pub(crate) fn normalize_edition_id(raw: Option<&str>, business_mode: &str) -> String {
    match raw.map(|s| s.trim().to_ascii_lowercase()).as_deref() {
        Some("umkm") => "umkm".to_string(),
        Some("fnb") => "fnb".to_string(),
        Some("kelontong") => "kelontong".to_string(),
        Some("retail") => "retail".to_string(),
        Some("all") => "all".to_string(),
        _ => match business_mode {
            "PPOB_BRILINK" => "umkm".to_string(),
            "CAFE_FNB" => "fnb".to_string(),
            "KELONTONG" => "kelontong".to_string(),
            _ => "all".to_string(),
        },
    }
}

pub(crate) fn normalize_role(raw: Option<&str>) -> String {
    match raw.map(|s| s.trim().to_ascii_uppercase()).as_deref() {
        Some("SUPERVISOR") => "SUPERVISOR".to_string(),
        Some("CASHIER") => "CASHIER".to_string(),
        _ => "OWNER".to_string(),
    }
}

pub(crate) async fn authenticate_session(
    state: &AppState,
    headers: &HeaderMap,
) -> Result<(CloudSessionRecord, CloudAccountRecord), ApiError> {
    let token = extract_bearer_token(headers)
        .ok_or_else(|| ApiError(DomainError::Unauthorized("Sesi cloud tidak ditemukan. Silakan masuk kembali.".into())))?;
    let token_hash = sha256_hex(&token);
    let now = now_unix();

    let sess = state
        .db
        .get_session_by_token_hash(&token_hash)
        .await?
        .ok_or_else(|| ApiError(DomainError::Unauthorized("Sesi cloud tidak valid atau sudah keluar.".into())))?;

    if sess.revoked_at_unix.is_some() || sess.expires_at_unix < now {
        return Err(ApiError(DomainError::Unauthorized(
            "Sesi cloud sudah berakhir atau dicabut. Silakan masuk kembali.".into(),
        )));
    }

    let account = state
        .db
        .get_account_by_id(&sess.account_id)
        .await?
        .ok_or_else(|| ApiError(DomainError::Unauthorized("Akun cloud tidak ditemukan.".into())))?;

    if account.is_disabled {
        return Err(ApiError(DomainError::Forbidden(
            "Akun ini dinonaktifkan oleh administrator GO PoS.".into(),
        )));
    }

    Ok((sess, account))
}

#[derive(Debug, Serialize, Deserialize)]
pub struct AuthAccountView {
    pub account_id: String,
    pub email: String,
    pub full_name: String,
    pub store_name: String,
    pub business_mode: String,
    pub tenant_id: String,
    pub role: String,
    pub assigned_outlet_id: Option<String>,
    pub edition_id: String,
    pub max_outlets: i64,
    pub max_devices: i64,
    pub has_password: bool,
    pub has_google: bool,
    pub email_verified: bool,
}

impl From<&CloudAccountRecord> for AuthAccountView {
    fn from(a: &CloudAccountRecord) -> Self {
        Self {
            account_id: a.account_id.clone(),
            email: a.email.clone(),
            full_name: a.full_name.clone(),
            store_name: a.store_name.clone(),
            business_mode: a.business_mode.clone(),
            tenant_id: a.tenant_id.clone(),
            role: a.role.clone(),
            assigned_outlet_id: a.assigned_outlet_id.clone(),
            edition_id: a.edition_id.clone(),
            max_outlets: a.max_outlets,
            max_devices: a.max_devices,
            has_password: a.password_hash.is_some(),
            has_google: a.google_sub.is_some(),
            email_verified: a.email_verified,
        }
    }
}

#[derive(Debug, Serialize, Deserialize)]
pub struct CloudAuthResponse {
    pub session_token: Option<String>,
    pub session_id: String,
    pub account: AuthAccountView,
    pub license_bundle: LicenseRefreshResponse,
    /// Hanya diterbitkan oleh server jika user berstatus Pro/Bisnis `ACTIVE`!
    pub signed_pro_offline_auth: Option<SignedProOfflineAuth>,
    pub pro_offline_eligible: bool,
    pub public_key_b64: String,
}

async fn build_auth_response(
    state: &AppState,
    account: &CloudAccountRecord,
    session_id: String,
    session_token: Option<String>,
    device_id: &str,
) -> ApiResult<CloudAuthResponse> {
    let now = now_unix();
    let store_label = if account.store_name.trim().is_empty() {
        "GO PoS".to_string()
    } else {
        account.store_name.trim().to_string()
    };

    // Ensure license row exists for this device & tenant
    let lic_rec = state
        .db
        .get_or_create_trial(&account.tenant_id, &store_label, device_id, now)
        .await?;
    let license_bundle = build_signed_lease_bundle(&state.signing_key, &lic_rec, now)?;

    let eff_state = effective_state_for_record(&lic_rec, now);
    let pro_offline_eligible =
        lic_rec.tier.is_pro_offline_eligible() && eff_state == LicenseState::Active;

    let signed_pro_offline_auth = if pro_offline_eligible {
        let lease_end = (now + OFFLINE_LEASE_DURATION_SECS).min(lic_rec.subscription_ends_at_unix);
        let payload = ProOfflineAuthPayload {
            account_id: account.account_id.clone(),
            email: account.email.clone(),
            full_name: account.full_name.clone(),
            tenant_id: account.tenant_id.clone(),
            store_name: store_label,
            device_id: device_id.to_string(),
            tier: lic_rec.tier,
            state: eff_state,
            issued_at_unix: now,
            lease_expires_at_unix: lease_end.max(now + 3600),
        };
        Some(sign_pro_offline_auth(&state.signing_key, &payload)?)
    } else {
        None
    };

    let public_key_b64 = B64.encode(state.signing_key.verifying_key().to_bytes());

    Ok(CloudAuthResponse {
        session_token,
        session_id,
        account: AuthAccountView::from(account),
        license_bundle,
        signed_pro_offline_auth,
        pro_offline_eligible,
        public_key_b64,
    })
}

async fn issue_session_for_account(
    state: &AppState,
    account: &CloudAccountRecord,
    device_id: &str,
    device_name: &str,
    platform: &str,
    now: i64,
) -> ApiResult<(String, String)> {
    let raw_token = generate_session_token();
    let sess = CloudSessionRecord {
        session_id: format!("ses_{}", ulid::Ulid::generate()),
        account_id: account.account_id.clone(),
        device_id: device_id.to_string(),
        device_name: device_name.trim().chars().take(80).collect(),
        platform: platform.trim().to_ascii_lowercase(),
        token_hash: sha256_hex(&raw_token),
        expires_at_unix: now + SESSION_TTL_SECS,
        revoked_at_unix: None,
        created_at_unix: now,
    };
    state.db.create_cloud_session(&sess).await?;
    state.db.touch_account_login(&account.account_id, now).await?;
    Ok((sess.session_id, raw_token))
}

#[derive(Debug, Deserialize)]
pub struct SignUpRequest {
    pub email: String,
    pub password: String,
    pub full_name: String,
    #[serde(default)]
    pub store_name: String,
    #[serde(default)]
    pub business_mode: Option<String>,
    pub device_id: String,
    #[serde(default)]
    pub device_name: String,
    #[serde(default)]
    pub platform: String,
}

pub async fn signup(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<SignUpRequest>,
) -> ApiResult<Json<CloudAuthResponse>> {
    let ip = extract_client_ip(&headers);
    let now = now_unix();
    if !check_and_record_rate_limit(&state, &format!("auth_signup:{ip}"), 10, 300, now) {
        return Err(ApiError(DomainError::Forbidden(
            "Terlalu banyak percobaan pendaftaran. Tunggu beberapa menit.".into(),
        )));
    }

    let email = validate_email(&req.email)?;
    if req.password.len() < 8 {
        return Err(ApiError(DomainError::Validation(
            "Kata sandi minimal 8 karakter.".into(),
        )));
    }
    let full_name = req.full_name.trim();
    if full_name.len() < 2 {
        return Err(ApiError(DomainError::Validation(
            "Nama pemilik minimal 2 karakter.".into(),
        )));
    }
    let device_id = req.device_id.trim();
    if device_id.is_empty() {
        return Err(ApiError(DomainError::Validation(
            "device_id wajib diisi.".into(),
        )));
    }

    if state.db.get_account_by_email(&email).await?.is_some() {
        return Err(ApiError(DomainError::Conflict(
            "Email sudah terdaftar. Silakan masuk atau gunakan Lupa Password.".into(),
        )));
    }

    // Anti trial-farming guard: max 3 distinct accounts per device
    let distinct_on_device = state.db.count_distinct_accounts_on_device(device_id).await?;
    if distinct_on_device >= 3 {
        let _ = state
            .db
            .record_security_event(
                &format!("sec_{}", ulid::Ulid::generate()),
                "TRIAL_FARMING_BLOCKED",
                "HIGH",
                &ip,
                device_id,
                &format!("Device mencoba daftar akun ke-{} ({email})", distinct_on_device + 1),
                now,
            )
            .await;
        return Err(ApiError(DomainError::Forbidden(
            "Batas pendaftaran akun baru pada perangkat ini tercapai. Hubungi CS GO PoS."
                .into(),
        )));
    }

    let password_hash = hash_password(&req.password)?;
    let store_name = if req.store_name.trim().is_empty() {
        format!("Toko {full_name}")
    } else {
        req.store_name.trim().to_string()
    };
    let business_mode = normalize_business_mode(req.business_mode.as_deref());
    let edition_id = normalize_edition_id(None, &business_mode);

    let account = CloudAccountRecord {
        account_id: format!("acc_{}", ulid::Ulid::generate()),
        email,
        password_hash: Some(password_hash),
        google_sub: None,
        full_name: full_name.to_string(),
        store_name,
        business_mode,
        tenant_id: format!("ten_{}", ulid::Ulid::generate()),
        role: "OWNER".to_string(),
        assigned_outlet_id: None,
        edition_id,
        max_outlets: 3,
        max_devices: 5,
        admin_notes: String::new(),
        email_verified: false,
        is_disabled: false,
        last_login_at_unix: now,
        created_at_unix: now,
        updated_at_unix: now,
    };

    state.db.create_cloud_account(&account).await?;
    let platform = if req.platform.trim().is_empty() {
        "android"
    } else {
        req.platform.trim()
    };
    let (session_id, raw_token) = issue_session_for_account(
        &state,
        &account,
        device_id,
        &req.device_name,
        platform,
        now,
    )
    .await?;

    let resp = build_auth_response(&state, &account, session_id, Some(raw_token), device_id).await?;
    Ok(Json(resp))
}

#[derive(Debug, Deserialize)]
pub struct LoginRequest {
    pub email: String,
    pub password: String,
    pub device_id: String,
    #[serde(default)]
    pub device_name: String,
    #[serde(default)]
    pub platform: String,
}

pub async fn login(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<LoginRequest>,
) -> ApiResult<Json<CloudAuthResponse>> {
    let ip = extract_client_ip(&headers);
    let now = now_unix();
    if !check_and_record_rate_limit(&state, &format!("auth_login:{ip}"), 20, 300, now) {
        return Err(ApiError(DomainError::Forbidden(
            "Terlalu banyak percobaan masuk. Coba lagi beberapa menit lagi.".into(),
        )));
    }

    let email = validate_email(&req.email)?;
    let device_id = req.device_id.trim();
    if device_id.is_empty() {
        return Err(ApiError(DomainError::Validation(
            "device_id wajib diisi.".into(),
        )));
    }

    let account = state
        .db
        .get_account_by_email(&email)
        .await?
        .ok_or_else(|| ApiError(DomainError::Unauthorized("Email atau kata sandi salah.".into())))?;

    if account.is_disabled {
        return Err(ApiError(DomainError::Forbidden(
            "Akun Anda dinonaktifkan. Hubungi dukungan GO PoS.".into(),
        )));
    }

    let hash = account.password_hash.as_deref().ok_or_else(|| {
        ApiError(DomainError::Unauthorized(
            "Akun ini terdaftar lewat Google. Gunakan tombol 'Masuk dengan Google' atau reset password."
                .into(),
        ))
    })?;

    if !verify_password(&req.password, hash) {
        return Err(ApiError(DomainError::Unauthorized(
            "Email atau kata sandi salah.".into(),
        )));
    }

    let active_sessions = state.db.list_active_sessions_for_account(&account.account_id, now).await?;
    let already_on_device = active_sessions.iter().any(|s| s.device_id == device_id);
    if !already_on_device && (active_sessions.len() as i64) >= account.max_devices.max(1) {
        return Err(ApiError(DomainError::Forbidden(format!(
            "Batas perangkat aktif ({} HP) untuk akun ini sudah penuh. Keluar dari perangkat lama atau hubungi admin.",
            account.max_devices
        ))));
    }

    let platform = if req.platform.trim().is_empty() {
        "android"
    } else {
        req.platform.trim()
    };
    let (session_id, raw_token) = issue_session_for_account(
        &state,
        &account,
        device_id,
        &req.device_name,
        platform,
        now,
    )
    .await?;

    let resp = build_auth_response(&state, &account, session_id, Some(raw_token), device_id).await?;
    Ok(Json(resp))
}

#[derive(Debug, Deserialize)]
pub struct GoogleStartQuery {
    pub device_id: String,
    #[serde(default)]
    pub redirect_uri: Option<String>,
}

pub async fn google_start(
    State(state): State<AppState>,
    Query(q): Query<GoogleStartQuery>,
) -> Response {
    let Some(client_id) = state.google_oauth_client_id.as_deref().filter(|s| !s.is_empty()) else {
        return Html(
            "<!doctype html><html lang='id'><body style='font-family:sans-serif;padding:32px;max-width:520px;margin:auto'>\
             <h2>Google Sign-In Belum Dikonfigurasi</h2>\
             <p>Admin VPS perlu menambahkan <code>GOOGLE_OAUTH_CLIENT_ID</code> dan <code>GOOGLE_OAUTH_CLIENT_SECRET</code> pada environment <code>license-server</code>.</p>\
             <p>Sementara ini, silakan kembali ke aplikasi GO PoS dan masuk menggunakan Email &amp; Kata Sandi.</p>\
             </body></html>",
        )
        .into_response();
    };

    let now = now_unix();
    let state_token = format!("gst_{}", ulid::Ulid::generate());
    let redirect_back = q
        .redirect_uri
        .as_deref()
        .map(str::trim)
        .filter(|u| is_allowed_oauth_redirect(u))
        .unwrap_or("gopos://auth/callback")
        .to_string();

    let oauth_rec = OAuthStateRecord {
        state: state_token.clone(),
        device_id: q.device_id.trim().to_string(),
        redirect_uri: redirect_back,
        ticket: None,
        account_id: None,
        expires_at_unix: now + OAUTH_STATE_TTL_SECS,
        created_at_unix: now,
    };
    if let Err(e) = state.db.insert_oauth_state(&oauth_rec).await {
        return ApiError(e).into_response();
    }

    let callback_url = format!("{}/v1/auth/google/callback", state.public_base_url.trim_end_matches('/'));
    let auth_url = format!(
        "https://accounts.google.com/o/oauth2/v2/auth?client_id={}&redirect_uri={}&response_type=code&scope=openid%20email%20profile&state={}&prompt=select_account",
        url_encode(client_id),
        url_encode(&callback_url),
        url_encode(&state_token),
    );
    Redirect::temporary(&auth_url).into_response()
}

fn url_encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len() * 2);
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

#[derive(Debug, Deserialize)]
pub struct GoogleCallbackQuery {
    pub code: Option<String>,
    pub state: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GoogleTokenResponse {
    id_token: Option<String>,
    access_token: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GoogleUserInfo {
    sub: String,
    email: String,
    email_verified: Option<bool>,
    name: Option<String>,
}

pub async fn google_callback(
    State(state): State<AppState>,
    Query(q): Query<GoogleCallbackQuery>,
) -> Response {
    if let Some(err) = q.error {
        return Html(format!(
            "<!doctype html><html lang='id'><body style='font-family:sans-serif;padding:32px'><h2>Login Google Dibatalkan</h2><p>{err}</p></body></html>"
        ))
        .into_response();
    }

    let (Some(code), Some(st)) = (q.code, q.state) else {
        return ApiError(DomainError::Validation("Parameter OAuth Google tidak lengkap.".into())).into_response();
    };

    let now = now_unix();
    let Some(oauth_rec) = state.db.get_oauth_state(&st).await.ok().flatten() else {
        return ApiError(DomainError::Unauthorized("State OAuth tidak valid atau kadaluarsa.".into())).into_response();
    };
    if oauth_rec.expires_at_unix < now {
        return ApiError(DomainError::Unauthorized("Sesi OAuth Google sudah kadaluarsa.".into())).into_response();
    }

    let (Some(client_id), Some(client_secret)) = (
        state.google_oauth_client_id.as_deref(),
        state.google_oauth_client_secret.as_deref(),
    ) else {
        return ApiError(DomainError::Internal("Google OAuth belum dikonfigurasi di server.".into())).into_response();
    };

    let callback_url = format!("{}/v1/auth/google/callback", state.public_base_url.trim_end_matches('/'));
    let http = reqwest::Client::new();
    let tok_res = http
        .post("https://oauth2.googleapis.com/token")
        .form(&[
            ("code", code.as_str()),
            ("client_id", client_id),
            ("client_secret", client_secret),
            ("redirect_uri", callback_url.as_str()),
            ("grant_type", "authorization_code"),
        ])
        .send()
        .await;

    let Ok(resp) = tok_res else {
        return ApiError(DomainError::Internal("Gagal menghubungi Google OAuth server.".into())).into_response();
    };
    let Ok(tokens) = resp.json::<GoogleTokenResponse>().await else {
        return ApiError(DomainError::Unauthorized("Gagal menukar kode OAuth Google.".into())).into_response();
    };

    let Some(access_token) = tokens.access_token.or(tokens.id_token) else {
        return ApiError(DomainError::Unauthorized("Token Google kosong.".into())).into_response();
    };

    let info_res = http
        .get("https://openidconnect.googleapis.com/v1/userinfo")
        .bearer_auth(&access_token)
        .send()
        .await;
    let Ok(info_http) = info_res else {
        return ApiError(DomainError::Internal("Gagal mengambil profil Google.".into())).into_response();
    };
    let Ok(guser) = info_http.json::<GoogleUserInfo>().await else {
        return ApiError(DomainError::Unauthorized("Profil Google tidak valid.".into())).into_response();
    };

    let norm_email = guser.email.trim().to_ascii_lowercase();
    let account = match state.db.get_account_by_google_sub(&guser.sub).await {
        Ok(Some(acc)) => acc,
        Ok(None) => match state.db.get_account_by_email(&norm_email).await {
            Ok(Some(mut existing)) => {
                let _ = state.db.link_google_sub(&existing.account_id, &guser.sub, now).await;
                existing.google_sub = Some(guser.sub.clone());
                existing.email_verified = true;
                existing
            }
            Ok(None) => {
                let display_name = guser
                    .name
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("Pemilik Toko")
                    .to_string();
                let new_acc = CloudAccountRecord {
                    account_id: format!("acc_{}", ulid::Ulid::generate()),
                    email: norm_email,
                    password_hash: None,
                    google_sub: Some(guser.sub.clone()),
                    full_name: display_name.clone(),
                    store_name: format!("Toko {display_name}"),
                    business_mode: "RETAIL".to_string(),
                    tenant_id: format!("ten_{}", ulid::Ulid::generate()),
                    role: "OWNER".to_string(),
                    assigned_outlet_id: None,
                    edition_id: "all".to_string(),
                    max_outlets: 3,
                    max_devices: 5,
                    admin_notes: String::new(),
                    email_verified: guser.email_verified.unwrap_or(true),
                    is_disabled: false,
                    last_login_at_unix: now,
                    created_at_unix: now,
                    updated_at_unix: now,
                };
                if let Err(e) = state.db.create_cloud_account(&new_acc).await {
                    return ApiError(e).into_response();
                }
                new_acc
            }
            Err(e) => return ApiError(e).into_response(),
        },
        Err(e) => return ApiError(e).into_response(),
    };

    if account.is_disabled {
        return ApiError(DomainError::Forbidden("Akun dinonaktifkan.".into())).into_response();
    }

    let ticket = format!("gtk_{}", ulid::Ulid::generate());
    if let Err(e) = state
        .db
        .attach_oauth_ticket(&st, &ticket, &account.account_id, now + OAUTH_TICKET_TTL_SECS)
        .await
    {
        return ApiError(e).into_response();
    }

    let sep = if oauth_rec.redirect_uri.contains('?') { '&' } else { '?' };
    let target = format!("{}{}ticket={}", oauth_rec.redirect_uri, sep, url_encode(&ticket));
    Redirect::temporary(&target).into_response()
}

#[derive(Debug, Deserialize)]
pub struct GoogleExchangeRequest {
    pub ticket: String,
    pub device_id: String,
    #[serde(default)]
    pub device_name: String,
    #[serde(default)]
    pub platform: String,
}

pub async fn google_exchange(
    State(state): State<AppState>,
    Json(req): Json<GoogleExchangeRequest>,
) -> ApiResult<Json<CloudAuthResponse>> {
    let now = now_unix();
    let rec = state
        .db
        .consume_oauth_ticket(req.ticket.trim(), now)
        .await?
        .ok_or_else(|| ApiError(DomainError::Unauthorized("Tiket login Google tidak valid atau sudah kadaluarsa.".into())))?;

    let account_id = rec
        .account_id
        .ok_or_else(|| ApiError(DomainError::Unauthorized("Akun Google belum terikat.".into())))?;
    let account = state
        .db
        .get_account_by_id(&account_id)
        .await?
        .ok_or_else(|| ApiError(DomainError::NotFound("Akun tidak ditemukan.".into())))?;

    let device_id = if req.device_id.trim().is_empty() {
        rec.device_id
    } else {
        req.device_id.trim().to_string()
    };
    let platform = if req.platform.trim().is_empty() {
        "android"
    } else {
        req.platform.trim()
    };
    let (session_id, raw_token) = issue_session_for_account(
        &state,
        &account,
        &device_id,
        &req.device_name,
        platform,
        now,
    )
    .await?;

    let resp = build_auth_response(&state, &account, session_id, Some(raw_token), &device_id).await?;
    Ok(Json(resp))
}

#[derive(Debug, Deserialize)]
pub struct ForgotPasswordRequest {
    pub email: String,
}

#[derive(Debug, Serialize)]
pub struct ForgotPasswordResponse {
    pub ok: bool,
    pub delivery_mode: &'static str,
    pub message: String,
}

pub async fn forgot_password(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<ForgotPasswordRequest>,
) -> ApiResult<Json<ForgotPasswordResponse>> {
    let ip = extract_client_ip(&headers);
    let now = now_unix();
    let email = validate_email(&req.email)?;

    if !check_and_record_rate_limit(&state, &format!("forgot_pw:{ip}:{email}"), 3, 900, now) {
        return Err(ApiError(DomainError::Forbidden(
            "Terlalu banyak permintaan reset sandi. Coba lagi dalam 15 menit.".into(),
        )));
    }

    let mut delivery_mode: &'static str = "silent";
    if let Some(account) = state.db.get_account_by_email(&email).await? {
        if !account.is_disabled {
            let otp_plain = generate_6_digit_otp();
            let otp_hash = sha256_hex(&otp_plain);
            let has_resend = state
                .resend_api_key
                .as_deref()
                .map(|k| !k.trim().is_empty())
                .unwrap_or(false);

            let otp_rec = PasswordResetOtpRecord {
                otp_id: format!("otp_{}", ulid::Ulid::generate()),
                account_id: account.account_id.clone(),
                email: email.clone(),
                otp_hash,
                otp_debug_plain: if has_resend { None } else { Some(otp_plain.clone()) },
                expires_at_unix: now + OTP_TTL_SECS,
                attempts: 0,
                used_at_unix: None,
                created_at_unix: now,
            };
            state.db.insert_password_reset_otp(&otp_rec).await?;

            if let Some(api_key) = state.resend_api_key.as_deref().filter(|k| !k.trim().is_empty()) {
                let from_addr = state
                    .resend_from_email
                    .as_deref()
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or("GO PoS <noreply@fiyya.cloud>");
                let html_body = format!(
                    "<div style='font-family:sans-serif;max-width:480px;margin:auto;padding:24px;border:1px solid #e5e7eb;border-radius:16px'>\
                     <h2 style='color:#134E3E;margin:0 0 12px'>Reset Kata Sandi GO PoS</h2>\
                     <p>Halo <strong>{}</strong>,</p>\
                     <p>Gunakan kode OTP berikut untuk mengatur ulang kata sandi akun GO PoS Anda (berlaku 15 menit):</p>\
                     <div style='font-size:32px;font-weight:900;letter-spacing:8px;color:#134E3E;background:#E6F4EF;padding:16px;text-align:center;border-radius:12px;margin:16px 0'>{}</div>\
                     <p style='font-size:12px;color:#64748b'>Jika Anda tidak meminta reset sandi, abaikan email ini.</p>\
                     </div>",
                    account.full_name, otp_plain
                );
                let _ = reqwest::Client::new()
                    .post("https://api.resend.com/emails")
                    .bearer_auth(api_key)
                    .json(&serde_json::json!({
                        "from": from_addr,
                        "to": [email],
                        "subject": "Kode OTP Reset Kata Sandi GO PoS",
                        "html": html_body,
                    }))
                    .send()
                    .await;
                delivery_mode = "resend";
            } else {
                delivery_mode = "admin_sandbox";
            }
        }
    }

    Ok(Json(ForgotPasswordResponse {
        ok: true,
        delivery_mode,
        message: "Jika email terdaftar, kode OTP 6 digit telah dikirim dan berlaku 15 menit."
            .into(),
    }))
}

#[derive(Debug, Deserialize)]
pub struct ResetPasswordRequest {
    pub email: String,
    pub otp: String,
    pub new_password: String,
}

pub async fn reset_password(
    State(state): State<AppState>,
    Json(req): Json<ResetPasswordRequest>,
) -> ApiResult<Json<serde_json::Value>> {
    let now = now_unix();
    let email = validate_email(&req.email)?;
    if req.new_password.len() < 8 {
        return Err(ApiError(DomainError::Validation(
            "Kata sandi baru minimal 8 karakter.".into(),
        )));
    }
    let otp_code = req.otp.trim();
    if otp_code.len() != 6 {
        return Err(ApiError(DomainError::Validation(
            "Kode OTP harus 6 digit.".into(),
        )));
    }

    let rec = state
        .db
        .get_latest_active_otp_for_email(&email)
        .await?
        .ok_or_else(|| ApiError(DomainError::Unauthorized("Kode OTP tidak ditemukan atau sudah digunakan.".into())))?;

    if rec.expires_at_unix < now {
        return Err(ApiError(DomainError::Unauthorized(
            "Kode OTP sudah kadaluarsa. Minta kode baru.".into(),
        )));
    }
    if rec.attempts >= OTP_MAX_ATTEMPTS {
        return Err(ApiError(DomainError::Forbidden(
            "Percobaan OTP melebihi batas. Minta kode OTP baru.".into(),
        )));
    }

    if sha256_hex(otp_code) != rec.otp_hash {
        state.db.increment_otp_attempts(&rec.otp_id).await?;
        return Err(ApiError(DomainError::Unauthorized("Kode OTP salah.".into())));
    }

    let new_hash = hash_password(&req.new_password)?;
    state.db.update_account_password(&rec.account_id, &new_hash, now).await?;
    state.db.mark_otp_used(&rec.otp_id, now).await?;
    state.db.revoke_all_sessions_for_account(&rec.account_id, now).await?;

    Ok(Json(serde_json::json!({
        "ok": true,
        "message": "Kata sandi berhasil diperbarui. Silakan masuk dengan kata sandi baru."
    })))
}

pub async fn me(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<CloudAuthResponse>> {
    let (sess, account) = authenticate_session(&state, &headers).await?;
    let resp = build_auth_response(&state, &account, sess.session_id, None, &sess.device_id).await?;
    Ok(Json(resp))
}

#[derive(Debug, Deserialize)]
pub struct UpdateProfileRequest {
    pub full_name: Option<String>,
    pub store_name: Option<String>,
    pub business_mode: Option<String>,
}

pub async fn update_profile(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<UpdateProfileRequest>,
) -> ApiResult<Json<AuthAccountView>> {
    let (_sess, mut account) = authenticate_session(&state, &headers).await?;
    let now = now_unix();
    if let Some(name) = req.full_name.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        account.full_name = name.to_string();
    }
    if let Some(store) = req.store_name.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        account.store_name = store.to_string();
    }
    if let Some(mode) = req.business_mode.as_deref() {
        let up = mode.trim().to_ascii_uppercase();
        if matches!(up.as_str(), "CAFE_FNB" | "KELONTONG" | "RETAIL" | "PPOB_BRILINK") {
            account.business_mode = up;
        }
    }
    state
        .db
        .update_account_profile(
            &account.account_id,
            &account.full_name,
            &account.store_name,
            &account.business_mode,
            now,
        )
        .await?;
    Ok(Json(AuthAccountView::from(&account)))
}

#[derive(Debug, Deserialize)]
pub struct ChangePasswordRequest {
    pub current_password: Option<String>,
    pub new_password: String,
}

pub async fn change_password(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<ChangePasswordRequest>,
) -> ApiResult<Json<serde_json::Value>> {
    let (_sess, account) = authenticate_session(&state, &headers).await?;
    if req.new_password.len() < 8 {
        return Err(ApiError(DomainError::Validation(
            "Kata sandi baru minimal 8 karakter.".into(),
        )));
    }
    if let Some(existing_hash) = account.password_hash.as_deref() {
        let cur = req.current_password.as_deref().unwrap_or("");
        if !verify_password(cur, existing_hash) {
            return Err(ApiError(DomainError::Unauthorized(
                "Kata sandi saat ini tidak cocok.".into(),
            )));
        }
    }
    let now = now_unix();
    let new_hash = hash_password(&req.new_password)?;
    state.db.update_account_password(&account.account_id, &new_hash, now).await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

pub async fn list_devices(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<Vec<CloudSessionRecord>>> {
    let (_sess, account) = authenticate_session(&state, &headers).await?;
    let sessions = state
        .db
        .list_active_sessions_for_account(&account.account_id, now_unix())
        .await?;
    Ok(Json(sessions))
}

pub async fn revoke_device_session(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(session_id): Path<String>,
) -> ApiResult<Json<serde_json::Value>> {
    let (_sess, account) = authenticate_session(&state, &headers).await?;
    state
        .db
        .revoke_session(&session_id, &account.account_id, now_unix())
        .await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

pub async fn logout(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<serde_json::Value>> {
    let (sess, account) = authenticate_session(&state, &headers).await?;
    state
        .db
        .revoke_session(&sess.session_id, &account.account_id, now_unix())
        .await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

// ── Admin Endpoints for Cloud Accounts (Section 5 of /admin) ────────────────

#[derive(Debug, Serialize)]
pub struct AdminCloudAccountsResponse {
    pub accounts: Vec<CloudAccountRecord>,
    pub active_debug_otps: Vec<PasswordResetOtpRecord>,
}

pub async fn admin_list_cloud_accounts(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<AdminCloudAccountsResponse>> {
    require_admin(&state, &headers)?;
    let now = now_unix();
    let accounts = state.db.list_cloud_accounts().await?;
    let active_debug_otps = state.db.list_recent_debug_otps(now).await?;
    Ok(Json(AdminCloudAccountsResponse {
        accounts,
        active_debug_otps,
    }))
}

pub async fn admin_toggle_account_disabled(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(account_id): Path<String>,
) -> ApiResult<Json<serde_json::Value>> {
    require_admin(&state, &headers)?;
    let now = now_unix();
    let acc = state
        .db
        .get_account_by_id(&account_id)
        .await?
        .ok_or_else(|| ApiError(DomainError::NotFound("Akun tidak ditemukan.".into())))?;
    let next_disabled = !acc.is_disabled;
    state
        .db
        .set_account_disabled(&account_id, next_disabled, now)
        .await?;
    if next_disabled {
        state.db.revoke_all_sessions_for_account(&account_id, now).await?;
    }
    Ok(Json(serde_json::json!({
        "ok": true,
        "account_id": account_id,
        "is_disabled": next_disabled
    })))
}

pub async fn admin_revoke_account_sessions(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(account_id): Path<String>,
) -> ApiResult<Json<serde_json::Value>> {
    require_admin(&state, &headers)?;
    state
        .db
        .revoke_all_sessions_for_account(&account_id, now_unix())
        .await?;
    Ok(Json(serde_json::json!({ "ok": true, "account_id": account_id })))
}

#[derive(Debug, Deserialize)]
pub struct DeleteAccountRequest {
    pub password: Option<String>,
    pub confirm_text: Option<String>,
}

/// Google Play Mandatory In-App Account Deletion (`DELETE /v1/auth/account`).
pub async fn delete_account(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<DeleteAccountRequest>,
) -> ApiResult<Json<serde_json::Value>> {
    let (_sess, account) = authenticate_session(&state, &headers).await?;
    let ip = extract_client_ip(&headers);
    let now = now_unix();

    if let Some(hash) = account.password_hash.as_deref() {
        let pw = req.password.as_deref().unwrap_or("");
        if !verify_password(pw, hash) {
            return Err(ApiError(DomainError::Unauthorized(
                "Kata sandi tidak cocok untuk menghapus akun.".into(),
            )));
        }
    } else {
        let confirm = req.confirm_text.as_deref().unwrap_or("").trim().to_uppercase();
        if confirm != "HAPUS" {
            return Err(ApiError(DomainError::Validation(
                "Ketik HAPUS untuk mengonfirmasi penghapusan akun Google Anda.".into(),
            )));
        }
    }

    state
        .db
        .delete_cloud_account_permanently(&account.account_id)
        .await?;
    let _ = state
        .db
        .record_security_event(
            &format!("sec_{}", ulid::Ulid::generate()),
            "ACCOUNT_DELETED_BY_USER",
            "INFO",
            &ip,
            &account.account_id,
            &format!("Pengguna menghapus akun cloud secara permanen ({})", account.email),
            now,
        )
        .await;

    Ok(Json(serde_json::json!({
        "ok": true,
        "message": "Akun cloud dan seluruh sesi Anda telah dihapus secara permanen."
    })))
}

#[derive(Debug, Deserialize)]
pub struct DeleteByOtpRequest {
    pub email: String,
    pub otp: String,
}

/// Google Play Mandatory Public Web Account Deletion (`POST /v1/auth/delete-by-otp`).
pub async fn delete_account_by_otp(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<DeleteByOtpRequest>,
) -> ApiResult<Json<serde_json::Value>> {
    let ip = extract_client_ip(&headers);
    let now = now_unix();
    let email = validate_email(&req.email)?;
    let otp_code = req.otp.trim();
    if otp_code.len() != 6 {
        return Err(ApiError(DomainError::Validation("Kode OTP harus 6 digit.".into())));
    }

    let rec = state
        .db
        .get_latest_active_otp_for_email(&email)
        .await?
        .ok_or_else(|| ApiError(DomainError::Unauthorized("Kode OTP tidak ditemukan atau sudah digunakan.".into())))?;

    if rec.expires_at_unix < now {
        return Err(ApiError(DomainError::Unauthorized("Kode OTP sudah kadaluarsa.".into())));
    }
    if rec.attempts >= OTP_MAX_ATTEMPTS {
        return Err(ApiError(DomainError::Forbidden("Percobaan OTP melebihi batas.".into())));
    }
    if sha256_hex(otp_code) != rec.otp_hash {
        state.db.increment_otp_attempts(&rec.otp_id).await?;
        return Err(ApiError(DomainError::Unauthorized("Kode OTP salah.".into())));
    }

    state
        .db
        .delete_cloud_account_permanently(&rec.account_id)
        .await?;
    let _ = state
        .db
        .record_security_event(
            &format!("sec_{}", ulid::Ulid::generate()),
            "ACCOUNT_DELETED_WEB_OTP",
            "INFO",
            &ip,
            &rec.account_id,
            &format!("Penghapusan akun cloud via portal web OTP ({email})"),
            now,
        )
        .await;

    Ok(Json(serde_json::json!({
        "ok": true,
        "message": "Akun cloud dan seluruh data terkait telah dihapus secara permanen."
    })))
}

const EMBEDDED_EDITIONS_JSON: &str = include_str!("../../../config/editions.json");

/// Extracts all unique `android.oauthScheme` values from `config/editions.json`
/// (with optional runtime override via `EDITIONS_CONFIG_PATH`).
pub fn allowed_oauth_schemes() -> Vec<String> {
    let raw = std::env::var("EDITIONS_CONFIG_PATH")
        .ok()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .unwrap_or_else(|| EMBEDDED_EDITIONS_JSON.to_string());
    let parsed: serde_json::Value = serde_json::from_str(&raw).unwrap_or_default();
    let mut schemes = Vec::new();
    if let Some(map) = parsed.get("editions").and_then(|v| v.as_object()) {
        for (_k, ed) in map {
            if let Some(s) = ed
                .get("android")
                .and_then(|a| a.get("oauthScheme"))
                .and_then(|v| v.as_str())
            {
                let clean = s.trim();
                if !clean.is_empty() && !schemes.iter().any(|x| x == clean) {
                    schemes.push(clean.to_string());
                }
            }
        }
    }
    schemes
}

pub fn is_allowed_oauth_redirect(uri: &str) -> bool {
    let u = uri.trim();
    if u.starts_with("http://127.0.0.1:")
        || u.starts_with("http://localhost:")
        || u.starts_with("https://fiyya.cloud")
        || u.starts_with("https://exp.fiyya.cloud")
    {
        return true;
    }
    allowed_oauth_schemes()
        .iter()
        .any(|scheme| u.starts_with(&format!("{scheme}://")))
}

#[derive(Debug, Deserialize)]
pub struct MigrateDeviceRequest {
    pub old_device_id: String,
    pub new_device_id: String,
}

/// One-time authenticated migration from legacy `dev_...` ID to native hardware ID (`hw_...`).
pub async fn migrate_device(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<MigrateDeviceRequest>,
) -> ApiResult<Json<crate::LicenseRefreshResponse>> {
    let (_sess, account) = authenticate_session(&state, &headers).await?;
    let ip = extract_client_ip(&headers);
    let now = now_unix();

    let migrated = state
        .db
        .migrate_license_device_id(
            &account.tenant_id,
            req.old_device_id.trim(),
            req.new_device_id.trim(),
            now,
        )
        .await?;

    let _ = state
        .db
        .record_security_event(
            &format!("sec_{}", ulid::Ulid::generate()),
            "DEVICE_ID_MIGRATED",
            "INFO",
            &ip,
            &account.account_id,
            &format!(
                "Migrasi device_id lisensi {} -> {}",
                req.old_device_id.trim(),
                req.new_device_id.trim()
            ),
            now,
        )
        .await;

    let bundle = build_signed_lease_bundle(&state.signing_key, &migrated, now)?;
    Ok(Json(bundle))
}

#[derive(Debug, Deserialize)]
pub struct AdminUnbindDeviceRequest {
    pub new_device_id: String,
    pub reason: String,
}

/// Admin-only device unbind / hardware replacement (`POST /v1/admin/licenses/{device_id}/unbind`).
pub async fn admin_unbind_device(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(device_id): Path<String>,
    Json(req): Json<AdminUnbindDeviceRequest>,
) -> ApiResult<Json<serde_json::Value>> {
    require_admin(&state, &headers)?;
    let ip = extract_client_ip(&headers);
    let now = now_unix();
    let new_id = req.new_device_id.trim();
    let reason = req.reason.trim();
    if new_id.len() < 6 {
        return Err(ApiError(DomainError::Validation(
            "new_device_id tidak valid.".into(),
        )));
    }
    if reason.len() < 3 {
        return Err(ApiError(DomainError::Validation(
            "Alasan unbind perangkat wajib diisi.".into(),
        )));
    }

    let updated = state
        .db
        .unbind_device_license(device_id.trim(), new_id, now)
        .await?;

    let _ = state
        .db
        .record_security_event(
            &format!("sec_{}", ulid::Ulid::generate()),
            "ADMIN_DEVICE_UNBOUND",
            "WARN",
            &ip,
            &updated.license_id,
            &format!(
                "Admin unbind perangkat {} -> {} (alasan: {})",
                device_id.trim(),
                new_id,
                reason
            ),
            now,
        )
        .await;

    let bundle = build_signed_lease_bundle(&state.signing_key, &updated, now)?;
    Ok(Json(serde_json::json!({
        "ok": true,
        "old_device_id": device_id.trim(),
        "new_device_id": new_id,
        "reason": reason,
        "lease": bundle
    })))
}


