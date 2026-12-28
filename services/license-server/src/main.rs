mod account_admin;
mod admin_ui;
mod auth;
mod auth_db;
mod db;
mod umkm_sync;

use axum::{
    body::Bytes,
    extract::{DefaultBodyLimit, Path, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{Html, IntoResponse, Response},
    routing::{delete, get, patch, post},
    Json, Router,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD as B64URL, engine::general_purpose::STANDARD as B64, Engine as _};
use db::{
    InstallPingInput, InvoiceRecord, LicenseDb, LicenseRecord, SecurityEventRecord,
    TelemetrySummary,
};
use ed25519_dalek::{Signature, Signer, SigningKey, Verifier};
use pos_core::{
    license::{
        evaluate_effective_access, sign_license_lease, sign_online_grace_token,
        EffectiveLicenseAccess, LicenseLeasePayload, LicenseState, OnlineGraceSessionPayload,
        SignedLicenseLease, SignedOnlineGraceToken, SubscriptionTier, OFFLINE_LEASE_DURATION_SECS,
        ONLINE_GRACE_TOKEN_TTL_SECS,
    },
    qris::{
        allocate_unique_discount, convert_static_to_dynamic, parse_and_validate_qris,
        DynamicQrisRequest, UniqueDiscountMode,
    },
    DomainError,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    net::SocketAddr,
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};
use tower_http::cors::{Any, CorsLayer};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

const INVOICE_TTL_SECS: i64 = 30 * 60; // 30 menit jendela pembayaran billing SaaS
const SETTING_BILLING_STATIC_QRIS: &str = "billing_static_qris";
const ADMIN_COOKIE_NAME: &str = "gopos_admin_session";
const ADMIN_SESSION_TTL_SECS: i64 = 12 * 3600; // 12 jam
const MAX_LOGIN_FAILURES: usize = 5;
const LOGIN_LOCKOUT_WINDOW_SECS: i64 = 600; // 10 menit per-IP
const MAX_PENDING_INVOICES_PER_DEVICE: i64 = 2;

#[derive(Clone)]
pub struct AppState {
    pub db: LicenseDb,
    pub signing_key: Arc<SigningKey>,
    pub admin_token: String,
    pub admin_username: String,
    pub admin_password: String,
    pub env_billing_static_qris: Option<String>,
    pub enable_test_sandbox_tier: bool,
    pub rate_buckets: Arc<Mutex<HashMap<String, Vec<i64>>>>,
    pub public_base_url: String,
    pub google_oauth_client_id: Option<String>,
    pub google_oauth_client_secret: Option<String>,
    pub resend_api_key: Option<String>,
    pub resend_from_email: Option<String>,
}

#[derive(Debug)]
struct ApiError(DomainError);

impl From<DomainError> for ApiError {
    fn from(value: DomainError) -> Self {
        Self(value)
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let status = match &self.0 {
            DomainError::Validation(_) => StatusCode::BAD_REQUEST,
            DomainError::Unauthorized(_) => StatusCode::UNAUTHORIZED,
            DomainError::Forbidden(_) => StatusCode::FORBIDDEN,
            DomainError::NotFound(_) => StatusCode::NOT_FOUND,
            DomainError::Conflict(_) => StatusCode::CONFLICT,
            DomainError::Database(_) | DomainError::Internal(_) => StatusCode::INTERNAL_SERVER_ERROR,
        };
        let body = Json(serde_json::json!({
            "error": self.0.to_string(),
        }));
        (status, body).into_response()
    }
}

type ApiResult<T> = Result<T, ApiError>;

fn now_unix() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn constant_time_eq(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    if ab.len() != bb.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in ab.iter().zip(bb.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

#[derive(Debug, Serialize, Deserialize)]
struct AdminSessionClaims {
    username: String,
    exp: i64,
}

fn issue_admin_session_token(signing_key: &SigningKey, username: &str, now: i64) -> String {
    let claims = AdminSessionClaims {
        username: username.to_string(),
        exp: now + ADMIN_SESSION_TTL_SECS,
    };
    let payload_b64 = B64URL.encode(serde_json::to_vec(&claims).unwrap_or_default());
    let sig = signing_key.sign(payload_b64.as_bytes());
    let sig_b64 = B64URL.encode(sig.to_bytes());
    format!("{payload_b64}.{sig_b64}")
}

fn verify_admin_session_token(
    signing_key: &SigningKey,
    token: &str,
    now: i64,
) -> Option<AdminSessionClaims> {
    let (payload_b64, sig_b64) = token.split_once('.')?;
    let sig_bytes = B64URL.decode(sig_b64.as_bytes()).ok()?;
    let sig_arr: [u8; 64] = sig_bytes.try_into().ok()?;
    let sig = Signature::from_bytes(&sig_arr);
    signing_key
        .verifying_key()
        .verify(payload_b64.as_bytes(), &sig)
        .ok()?;
    let raw = B64URL.decode(payload_b64.as_bytes()).ok()?;
    let claims: AdminSessionClaims = serde_json::from_slice(&raw).ok()?;
    if claims.exp < now {
        return None;
    }
    Some(claims)
}

fn extract_cookie_value(headers: &HeaderMap, name: &str) -> Option<String> {
    let cookie_header = headers.get(header::COOKIE)?.to_str().ok()?;
    for part in cookie_header.split(';') {
        let trimmed = part.trim();
        if let Some((k, v)) = trimmed.split_once('=') {
            if k.trim() == name {
                return Some(v.trim().to_string());
            }
        }
    }
    None
}

async fn resolve_active_static_qris(state: &AppState) -> ApiResult<(Option<String>, &'static str)> {
    if let Some(db_val) = state.db.get_setting(SETTING_BILLING_STATIC_QRIS).await? {
        let trimmed = db_val.trim().to_string();
        if !trimmed.is_empty() {
            return Ok((Some(trimmed), "database"));
        }
    }
    if let Some(env_val) = state.env_billing_static_qris.as_ref() {
        if !env_val.trim().is_empty() {
            return Ok((Some(env_val.trim().to_string()), "env"));
        }
    }
    Ok((None, "none"))
}

fn effective_state_for_record(rec: &LicenseRecord, now: i64) -> LicenseState {
    if rec.state == LicenseState::Revoked {
        return LicenseState::Revoked;
    }
    if now > rec.grace_ends_at_unix {
        return LicenseState::ReadOnly;
    }
    if now > rec.subscription_ends_at_unix {
        return LicenseState::GracePeriod;
    }
    rec.state
}

fn build_signed_lease_bundle(
    signing_key: &SigningKey,
    rec: &LicenseRecord,
    now: i64,
) -> Result<LicenseRefreshResponse, DomainError> {
    let computed_state = effective_state_for_record(rec, now);
    let lease_expires = match computed_state {
        LicenseState::Trial | LicenseState::Active => {
            (now + OFFLINE_LEASE_DURATION_SECS).min(rec.subscription_ends_at_unix)
        }
        LicenseState::GracePeriod | LicenseState::ReadOnly | LicenseState::Revoked => now,
    };

    let lease_payload = LicenseLeasePayload {
        license_id: rec.license_id.clone(),
        tenant_id: rec.tenant_id.clone(),
        store_name: rec.store_name.clone(),
        device_id: rec.device_id.clone(),
        tier: rec.tier,
        state: computed_state,
        issued_at_unix: now,
        lease_expires_at_unix: lease_expires,
        subscription_ends_at_unix: rec.subscription_ends_at_unix,
        grace_ends_at_unix: rec.grace_ends_at_unix,
        server_time_unix: now,
        max_devices: rec.tier.max_devices(),
    };
    let signed_lease = sign_license_lease(signing_key, &lease_payload)?;

    let (grace_payload, signed_grace) = if computed_state == LicenseState::GracePeriod {
        let gp = OnlineGraceSessionPayload {
            license_id: rec.license_id.clone(),
            device_id: rec.device_id.clone(),
            issued_at_unix: now,
            expires_at_unix: now + ONLINE_GRACE_TOKEN_TTL_SECS,
        };
        let sg = sign_online_grace_token(signing_key, &gp)?;
        (Some(gp), Some(sg))
    } else {
        (None, None)
    };

    let access = evaluate_effective_access(&lease_payload, grace_payload.as_ref(), now);

    Ok(LicenseRefreshResponse {
        license: lease_payload,
        signed_lease,
        signed_grace_token: signed_grace,
        access,
        public_key_b64: B64.encode(signing_key.verifying_key().to_bytes()),
    })
}

#[derive(Debug, Deserialize)]
struct StartTrialRequest {
    tenant_id: String,
    store_name: String,
    device_id: String,
}

#[derive(Debug, Deserialize)]
struct RefreshLeaseRequest {
    device_id: String,
}

#[derive(Debug, Serialize, Deserialize)]
struct LicenseRefreshResponse {
    license: LicenseLeasePayload,
    signed_lease: SignedLicenseLease,
    signed_grace_token: Option<SignedOnlineGraceToken>,
    access: EffectiveLicenseAccess,
    public_key_b64: String,
}

#[derive(Debug, Deserialize)]
struct CreateInvoiceRequest {
    device_id: String,
    tier: SubscriptionTier,
}

#[derive(Debug, Deserialize)]
struct ApproveInvoiceRequest {
    #[serde(default = "default_admin_name")]
    admin_name: String,
}

#[derive(Debug, Deserialize)]
struct UpdateStaticQrisRequest {
    static_qris: String,
}

#[derive(Debug, Deserialize)]
struct AdminLoginRequest {
    username: String,
    password: String,
}

fn default_admin_name() -> String {
    "admin".into()
}

fn require_admin(state: &AppState, headers: &HeaderMap) -> ApiResult<String> {
    // 1. Cek HttpOnly Session Cookie (untuk Web Admin Panel)
    if let Some(cookie_tok) = extract_cookie_value(headers, ADMIN_COOKIE_NAME) {
        if let Some(claims) = verify_admin_session_token(&state.signing_key, &cookie_tok, now_unix())
        {
            return Ok(claims.username);
        }
    }
    // 2. Fallback header X-Admin-Token (untuk automasi API / CLI)
    let provided = headers
        .get("x-admin-token")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    if !provided.is_empty() && constant_time_eq(provided, &state.admin_token) {
        return Ok(state.admin_username.clone());
    }
    Err(ApiError(DomainError::Unauthorized(
        "Silakan login terlebih dahulu sebagai Admin".into(),
    )))
}

fn extract_client_ip(headers: &HeaderMap) -> String {
    if let Some(ip) = headers.get("cf-connecting-ip").and_then(|v| v.to_str().ok()) {
        let t = ip.trim();
        if !t.is_empty() {
            return t.chars().take(64).collect();
        }
    }
    if let Some(xff) = headers.get("x-forwarded-for").and_then(|v| v.to_str().ok()) {
        if let Some(first) = xff.split(',').next() {
            let t = first.trim();
            if !t.is_empty() {
                return t.chars().take(64).collect();
            }
        }
    }
    "direct".to_string()
}

fn check_and_record_rate_limit(
    state: &AppState,
    bucket_key: &str,
    max_hits: usize,
    window_secs: i64,
    now: i64,
) -> bool {
    let mut map = state.rate_buckets.lock().unwrap_or_else(|e| e.into_inner());
    let entry = map.entry(bucket_key.to_string()).or_default();
    entry.retain(|&ts| now - ts <= window_secs);
    if entry.len() >= max_hits {
        return false;
    }
    entry.push(now);
    true
}

async fn log_sec_event(
    state: &AppState,
    event_type: &str,
    severity: &str,
    source_ip: &str,
    install_id: &str,
    detail: &str,
    now: i64,
) {
    let event_id = format!("sec_{}", ulid::Ulid::generate());
    let _ = state
        .db
        .record_security_event(
            &event_id,
            event_type,
            severity,
            &sanitize_str(source_ip, 64),
            &sanitize_str(install_id, 64),
            &sanitize_str(detail, 240),
            now,
        )
        .await;
}

async fn admin_login(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<AdminLoginRequest>,
) -> Response {
    let now = now_unix();
    let ip = extract_client_ip(&headers);
    let fail_key = format!("admin_fail:{ip}");
    let locked_out = {
        let mut map = state.rate_buckets.lock().unwrap_or_else(|e| e.into_inner());
        let fails = map.entry(fail_key.clone()).or_default();
        fails.retain(|&ts| now - ts <= LOGIN_LOCKOUT_WINDOW_SECS);
        fails.len() >= MAX_LOGIN_FAILURES
    };
    if locked_out {
        log_sec_event(
            &state,
            "ADMIN_BRUTEFORCE",
            "HIGH",
            &ip,
            "",
            "IP terkunci sementara karena 5x percobaan login admin gagal.",
            now,
        )
        .await;
        return (
            StatusCode::TOO_MANY_REQUESTS,
            Json(serde_json::json!({
                "error": "Terlalu banyak percobaan login gagal dari IP Anda. Coba lagi dalam 10 menit."
            })),
        )
            .into_response();
    }

    let user_ok = constant_time_eq(req.username.trim(), &state.admin_username);
    let pass_ok = constant_time_eq(&req.password, &state.admin_password)
        || constant_time_eq(&req.password, &state.admin_token);

    if !user_ok || !pass_ok {
        {
            let mut map = state.rate_buckets.lock().unwrap_or_else(|e| e.into_inner());
            map.entry(fail_key).or_default().push(now);
        }
        log_sec_event(
            &state,
            "ADMIN_LOGIN_FAILED",
            "MEDIUM",
            &ip,
            "",
            &format!("Login gagal untuk username '{}'", sanitize_str(req.username.trim(), 32)),
            now,
        )
        .await;
        return (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({
                "error": "Username atau password admin salah."
            })),
        )
            .into_response();
    }

    let token = issue_admin_session_token(&state.signing_key, &state.admin_username, now);
    let cookie = format!(
        "{ADMIN_COOKIE_NAME}={token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age={ADMIN_SESSION_TTL_SECS}"
    );
    let mut resp = Json(serde_json::json!({
        "ok": true,
        "username": state.admin_username,
    }))
    .into_response();
    if let Ok(val) = HeaderValue::from_str(&cookie) {
        resp.headers_mut().insert(header::SET_COOKIE, val);
    }
    resp
}

async fn admin_logout() -> Response {
    let cookie = format!(
        "{ADMIN_COOKIE_NAME}=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0"
    );
    let mut resp = Json(serde_json::json!({ "ok": true })).into_response();
    if let Ok(val) = HeaderValue::from_str(&cookie) {
        resp.headers_mut().insert(header::SET_COOKIE, val);
    }
    resp
}

async fn admin_me(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<serde_json::Value>> {
    let username = require_admin(&state, &headers)?;
    Ok(Json(serde_json::json!({
        "authenticated": true,
        "username": username,
    })))
}

async fn health(State(state): State<AppState>) -> Json<serde_json::Value> {
    let (active_qris, qris_source) = resolve_active_static_qris(&state)
        .await
        .unwrap_or((None, "none"));
    Json(serde_json::json!({
        "status": "ok",
        "service": "gopos-license-server",
        "server_time_unix": now_unix(),
        "public_key_b64": B64.encode(state.signing_key.verifying_key().to_bytes()),
        "qris_billing_ready": active_qris.is_some(),
        "qris_source": qris_source,
        "test_sandbox_enabled": state.enable_test_sandbox_tier,
    }))
}

async fn admin_panel_page() -> Html<&'static str> {
    Html(admin_ui::ADMIN_PANEL_HTML)
}

async fn start_trial(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<StartTrialRequest>,
) -> ApiResult<Json<LicenseRefreshResponse>> {
    if req.device_id.trim().is_empty() || req.store_name.trim().is_empty() {
        return Err(ApiError(DomainError::Validation(
            "device_id dan store_name wajib diisi".into(),
        )));
    }
    let now = now_unix();
    let ip = extract_client_ip(&headers);
    if !check_and_record_rate_limit(&state, &format!("trial:{ip}"), 5, 86_400, now) {
        log_sec_event(
            &state,
            "TRIAL_RATE_LIMIT",
            "HIGH",
            &ip,
            req.device_id.trim(),
            "Melebihi batas 5 permintaan aktivasi trial per hari dari 1 IP.",
            now,
        )
        .await;
        return Err(ApiError(DomainError::Conflict(
            "Batas aktivasi trial harian tercapai. Hubungi CS GO PoS bila butuh bantuan.".into(),
        )));
    }
    let rec = state
        .db
        .get_or_create_trial(
            req.tenant_id.trim(),
            req.store_name.trim(),
            req.device_id.trim(),
            now,
        )
        .await?;
    let resp = build_signed_lease_bundle(&state.signing_key, &rec, now)?;
    Ok(Json(resp))
}

async fn refresh_lease(
    State(state): State<AppState>,
    Json(req): Json<RefreshLeaseRequest>,
) -> ApiResult<Json<LicenseRefreshResponse>> {
    let rec = state
        .db
        .find_license_by_device(req.device_id.trim())
        .await?
        .ok_or_else(|| {
            ApiError(DomainError::NotFound(
                "Perangkat belum terdaftar. Mulai Trial 14 hari terlebih dahulu.".into(),
            ))
        })?;
    let now = now_unix();
    let resp = build_signed_lease_bundle(&state.signing_key, &rec, now)?;
    Ok(Json(resp))
}

async fn create_billing_invoice(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CreateInvoiceRequest>,
) -> ApiResult<Json<InvoiceRecord>> {
    if req.tier == SubscriptionTier::Trial {
        return Err(ApiError(DomainError::Validation(
            "Paket Trial gratis, gunakan endpoint /v1/licenses/trial".into(),
        )));
    }
    if req.tier == SubscriptionTier::TestSandbox && !state.enable_test_sandbox_tier {
        return Err(ApiError(DomainError::Validation(
            "Paket test_sandbox hanya aktif di server experimental".into(),
        )));
    }
    let now = now_unix();
    let ip = extract_client_ip(&headers);
    if !check_and_record_rate_limit(&state, &format!("inv:{ip}"), 6, 3600, now) {
        log_sec_event(
            &state,
            "INVOICE_RATE_LIMIT",
            "HIGH",
            &ip,
            req.device_id.trim(),
            "Melebihi batas 6 pembuatan invoice per jam dari 1 IP.",
            now,
        )
        .await;
        return Err(ApiError(DomainError::Conflict(
            "Terlalu banyak pembuatan tagihan dalam 1 jam. Selesaikan tagihan aktif terlebih dahulu.".into(),
        )));
    }

    let pending_count = state
        .db
        .count_pending_invoices_for_device(req.device_id.trim(), now)
        .await?;
    if pending_count >= MAX_PENDING_INVOICES_PER_DEVICE {
        log_sec_event(
            &state,
            "INVOICE_POOL_GUARD",
            "MEDIUM",
            &ip,
            req.device_id.trim(),
            "Mencoba membuat >2 invoice PENDING sekaligus untuk 1 perangkat.",
            now,
        )
        .await;
        return Err(ApiError(DomainError::Conflict(
            "Masih ada tagihan QRIS aktif yang belum dibayar. Selesaikan atau tunggu 30 menit.".into(),
        )));
    }

    let rec = state
        .db
        .find_license_by_device(req.device_id.trim())
        .await?
        .ok_or_else(|| {
            ApiError(DomainError::NotFound(
                "Perangkat belum terdaftar lisensi".into(),
            ))
        })?;

    let base_amount = req.tier.base_price_idr();
    let active_payables = state.db.list_active_pending_payable_amounts(now).await?;
    let invoice_id = format!("INV-{}", ulid::Ulid::generate());
    let entropy = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.subsec_nanos() as u64 ^ d.as_secs())
        .unwrap_or(1);

    let (active_qris, _) = resolve_active_static_qris(&state).await?;

    let (unique_discount, payable_amount, qris_payload) =
        if let Some(static_qris) = active_qris.as_deref() {
            let dyn_res = convert_static_to_dynamic(
                static_qris,
                &DynamicQrisRequest {
                    base_amount,
                    discount_mode: UniqueDiscountMode::SaasBilling,
                    unique_discount_override: None,
                    active_payable_amounts: active_payables,
                    entropy,
                    reference_label: Some(invoice_id.chars().take(25).collect()),
                },
            )?;
            (
                dyn_res.unique_discount,
                dyn_res.payable_amount,
                Some(dyn_res.payload),
            )
        } else {
            let alloc = allocate_unique_discount(
                base_amount,
                UniqueDiscountMode::SaasBilling,
                &active_payables,
                entropy,
            )?;
            (alloc.unique_discount, alloc.payable_amount, None)
        };

    let inv = InvoiceRecord {
        invoice_id,
        license_id: rec.license_id,
        tenant_id: rec.tenant_id,
        store_name: rec.store_name,
        tier: req.tier,
        base_amount_idr: base_amount,
        unique_discount_idr: unique_discount,
        payable_amount_idr: payable_amount,
        qris_payload,
        status: "PENDING".into(),
        created_at_unix: now,
        expires_at_unix: now + INVOICE_TTL_SECS,
        paid_at_unix: None,
        approved_by: None,
    };

    state.db.insert_invoice(&inv).await?;
    Ok(Json(inv))
}

async fn get_invoice(
    State(state): State<AppState>,
    Path(invoice_id): Path<String>,
) -> ApiResult<Json<InvoiceRecord>> {
    let inv = state
        .db
        .find_invoice(&invoice_id)
        .await?
        .ok_or_else(|| ApiError(DomainError::NotFound("Invoice tidak ditemukan".into())))?;
    Ok(Json(inv))
}

async fn admin_get_qris_setting(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<serde_json::Value>> {
    require_admin(&state, &headers)?;
    let (active_qris, source) = resolve_active_static_qris(&state).await?;
    if let Some(raw) = active_qris {
        let parsed = parse_and_validate_qris(&raw)?;
        Ok(Json(serde_json::json!({
            "configured": true,
            "source": source,
            "static_qris": raw,
            "metadata": {
                "merchant_name": parsed.merchant_name,
                "merchant_city": parsed.merchant_city,
                "nmid": parsed.nmid,
                "acquirer_domain": parsed.acquirer_domain,
                "crc": parsed.crc,
            }
        })))
    } else {
        Ok(Json(serde_json::json!({
            "configured": false,
            "source": "none",
            "static_qris": null,
            "metadata": null,
        })))
    }
}

async fn admin_put_qris_setting(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<UpdateStaticQrisRequest>,
) -> ApiResult<Json<serde_json::Value>> {
    require_admin(&state, &headers)?;
    let trimmed = req.static_qris.trim();
    let parsed = parse_and_validate_qris(trimmed)?;
    state
        .db
        .upsert_setting(SETTING_BILLING_STATIC_QRIS, trimmed, now_unix())
        .await?;
    Ok(Json(serde_json::json!({
        "configured": true,
        "source": "database",
        "metadata": {
            "merchant_name": parsed.merchant_name,
            "merchant_city": parsed.merchant_city,
            "nmid": parsed.nmid,
            "acquirer_domain": parsed.acquirer_domain,
            "crc": parsed.crc,
        }
    })))
}

async fn admin_list_invoices(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<Vec<InvoiceRecord>>> {
    require_admin(&state, &headers)?;
    let list = state.db.list_recent_invoices(100).await?;
    Ok(Json(list))
}

async fn admin_approve_invoice(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(invoice_id): Path<String>,
    Json(req): Json<ApproveInvoiceRequest>,
) -> ApiResult<Json<serde_json::Value>> {
    let authed_user = require_admin(&state, &headers)?;
    let now = now_unix();
    let approver = if req.admin_name.trim().is_empty() {
        authed_user
    } else {
        req.admin_name.trim().to_string()
    };
    let (inv, lic) = state
        .db
        .approve_invoice_and_extend_license(&invoice_id, &approver, now)
        .await?;
    let lease_bundle = build_signed_lease_bundle(&state.signing_key, &lic, now)?;
    Ok(Json(serde_json::json!({
        "invoice": inv,
        "lease": lease_bundle,
    })))
}

#[derive(Debug, Deserialize)]
struct TelemetryPingRequest {
    install_id: String,
    platform: String,
    #[serde(default)]
    channel: String,
    app_version: String,
    #[serde(default)]
    os_info: String,
    #[serde(default)]
    store_name: String,
    #[serde(default)]
    store_phone: String,
    #[serde(default)]
    store_address: String,
    #[serde(default)]
    license_tier: String,
    #[serde(default)]
    license_state: String,
    #[serde(default)]
    product_count: i64,
    #[serde(default)]
    tx_count_30d: i64,
}

#[derive(Debug, Deserialize, Default)]
struct DownloadClickRequest {
    #[serde(default)]
    source: String,
    #[serde(default)]
    platform: String,
}

fn sanitize_str(raw: &str, max_chars: usize) -> String {
    raw.trim()
        .replace(['\r', '\n', '\t'], " ")
        .chars()
        .take(max_chars)
        .collect()
}

fn csv_escape(val: &str) -> String {
    let cleaned = val.replace(['\r', '\n'], " ");
    let guarded = if cleaned.starts_with(['=', '+', '-', '@']) {
        format!("'{cleaned}")
    } else {
        cleaned
    };
    if guarded.contains([',', '"']) {
        format!("\"{}\"", guarded.replace('"', "\"\""))
    } else {
        guarded
    }
}

async fn telemetry_ping(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<TelemetryPingRequest>,
) -> ApiResult<Json<serde_json::Value>> {
    let now = now_unix();
    let ip = extract_client_ip(&headers);
    if !check_and_record_rate_limit(&state, &format!("ping:{ip}"), 15, 60, now) {
        log_sec_event(
            &state,
            "TELEMETRY_RATE_LIMIT",
            "MEDIUM",
            &ip,
            req.install_id.trim(),
            "Melebihi batas 15 ping telemetry per menit dari 1 IP.",
            now,
        )
        .await;
        return Err(ApiError(DomainError::Conflict(
            "Rate limit telemetry tercapai.".into(),
        )));
    }
    let install_id = req.install_id.trim();
    if install_id.len() < 6
        || install_id.len() > 64
        || !install_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err(DomainError::Validation(
            "install_id harus 6-64 karakter alfanumerik, '_' atau '-'".into(),
        )
        .into());
    }

    let platform = match req.platform.trim().to_ascii_lowercase().as_str() {
        "android" => "android",
        "windows" => "windows",
        "web" => "web",
        _ => "web",
    }
    .to_string();

    let channel = match req.channel.trim().to_ascii_lowercase().as_str() {
        "experimental" | "exp" => "experimental",
        _ => "production",
    }
    .to_string();

    let app_version = sanitize_str(&req.app_version, 32);
    if app_version.is_empty() {
        return Err(DomainError::Validation("app_version wajib diisi".into()).into());
    }

    let license_tier = {
        let t = sanitize_str(&req.license_tier, 32).to_ascii_lowercase();
        if t.is_empty() {
            "unlinked".to_string()
        } else {
            t
        }
    };
    let license_state = {
        let s = sanitize_str(&req.license_state, 32).to_ascii_uppercase();
        if s.is_empty() {
            "UNLINKED".to_string()
        } else {
            s
        }
    };

    let input = InstallPingInput {
        install_id: install_id.to_string(),
        platform,
        channel,
        app_version,
        os_info: sanitize_str(&req.os_info, 64),
        store_name: sanitize_str(&req.store_name, 100),
        store_phone: sanitize_str(&req.store_phone, 32),
        store_address: sanitize_str(&req.store_address, 180),
        license_tier,
        license_state,
        product_count: req.product_count.clamp(0, 1_000_000),
        tx_count_30d: req.tx_count_30d.clamp(0, 10_000_000),
    };

    let (rec, is_new_install) = state.db.record_install_ping(&input, now).await?;
    Ok(Json(serde_json::json!({
        "ok": true,
        "is_new_install": is_new_install,
        "ping_count": rec.ping_count,
        "server_time_unix": now,
    })))
}

async fn telemetry_download_click(
    State(state): State<AppState>,
    headers: HeaderMap,
    body: Bytes,
) -> ApiResult<Json<serde_json::Value>> {
    let now = now_unix();
    let ip = extract_client_ip(&headers);
    if !check_and_record_rate_limit(&state, &format!("dl:{ip}"), 20, 60, now) {
        return Err(ApiError(DomainError::Conflict(
            "Rate limit klik unduh tercapai.".into(),
        )));
    }
    let parsed: DownloadClickRequest = serde_json::from_slice(&body).unwrap_or_default();
    let source = sanitize_str(
        if parsed.source.trim().is_empty() {
            "fiyya.cloud"
        } else {
            &parsed.source
        },
        80,
    );
    let platform = match parsed.platform.trim().to_ascii_lowercase().as_str() {
        "windows" => "windows",
        _ => "android",
    };
    let event_id = format!("evt_{}", ulid::Ulid::generate());
    state
        .db
        .record_download_click(&event_id, &source, platform, now)
        .await?;
    Ok(Json(serde_json::json!({
        "ok": true,
        "event_id": event_id,
    })))
}

async fn admin_telemetry_summary(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<TelemetrySummary>> {
    require_admin(&state, &headers)?;
    let summary = state.db.get_telemetry_summary(now_unix()).await?;
    Ok(Json(summary))
}

async fn admin_list_security_events(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<Vec<SecurityEventRecord>>> {
    require_admin(&state, &headers)?;
    let list = state.db.list_recent_security_events(100).await?;
    Ok(Json(list))
}

async fn admin_revoke_license(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(device_id): Path<String>,
) -> ApiResult<Json<serde_json::Value>> {
    let admin_user = require_admin(&state, &headers)?;
    let now = now_unix();
    let ip = extract_client_ip(&headers);
    let trimmed = device_id.trim();
    if trimmed.is_empty() {
        return Err(DomainError::Validation("device_id wajib diisi".into()).into());
    }
    let updated = state.db.revoke_license_by_device(trimmed, now).await?;
    log_sec_event(
        &state,
        "LICENSE_REVOKED",
        "HIGH",
        &ip,
        trimmed,
        &format!("Lisensi dicabut oleh admin '{admin_user}'."),
        now,
    )
    .await;
    Ok(Json(serde_json::json!({
        "ok": true,
        "device_id": trimmed,
        "revoked": updated,
    })))
}

async fn admin_telemetry_export_csv(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Response> {
    require_admin(&state, &headers)?;
    let summary = state.db.get_telemetry_summary(now_unix()).await?;
    let mut csv = String::from(
        "install_id,store_name,store_phone,store_address,platform,channel,app_version,license_state,license_tier,product_count,tx_count_30d,is_hot_lead,first_seen_unix,last_seen_unix,ping_count\n",
    );
    for r in summary.installs {
        csv.push_str(&format!(
            "{},{},{},{},{},{},{},{},{},{},{},{},{},{},{}\n",
            csv_escape(&r.install_id),
            csv_escape(&r.store_name),
            csv_escape(&r.store_phone),
            csv_escape(&r.store_address),
            csv_escape(&r.platform),
            csv_escape(&r.channel),
            csv_escape(&r.app_version),
            csv_escape(&r.license_state),
            csv_escape(&r.license_tier),
            r.product_count,
            r.tx_count_30d,
            if r.is_hot_lead { "YES" } else { "NO" },
            r.first_seen_unix,
            r.last_seen_unix,
            r.ping_count,
        ));
    }

    let mut res = (StatusCode::OK, csv).into_response();
    res.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("text/csv; charset=utf-8"),
    );
    res.headers_mut().insert(
        header::CONTENT_DISPOSITION,
        HeaderValue::from_static("attachment; filename=\"gopos-installs-leads.csv\""),
    );
    Ok(res)
}

pub fn build_router(state: AppState) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    Router::new()
        .route("/admin", get(admin_panel_page))
        .route("/admin/", get(admin_panel_page))
        .route("/v1/health", get(health))
        .route("/v1/telemetry/ping", post(telemetry_ping))
        .route("/v1/telemetry/download-click", post(telemetry_download_click))
        .route("/v1/licenses/trial", post(start_trial))
        .route("/v1/licenses/lease/refresh", post(refresh_lease))
        .route("/v1/licenses/migrate-device", post(auth::migrate_device))
        .route("/v1/billing/invoices", post(create_billing_invoice))
        .route("/v1/billing/invoices/{id}", get(get_invoice))
        .route("/v1/admin/login", post(admin_login))
        .route("/v1/admin/logout", post(admin_logout))
        .route("/v1/admin/me", get(admin_me))
        .route("/v1/admin/telemetry/summary", get(admin_telemetry_summary))
        .route("/v1/admin/telemetry/export.csv", get(admin_telemetry_export_csv))
        .route("/v1/admin/security/events", get(admin_list_security_events))
        .route(
            "/v1/admin/licenses/{device_id}/revoke",
            post(admin_revoke_license),
        )
        .route(
            "/v1/admin/licenses/{device_id}/unbind",
            post(auth::admin_unbind_device),
        )
        .route(
            "/v1/admin/settings/qris",
            get(admin_get_qris_setting).put(admin_put_qris_setting),
        )
        .route("/v1/admin/invoices", get(admin_list_invoices))
        .route("/v1/admin/invoices/{id}/approve", post(admin_approve_invoice))
        .route(
            "/v1/admin/analytics/overview",
            get(account_admin::admin_analytics_overview),
        )
        .route(
            "/v1/admin/cloud-accounts",
            get(account_admin::admin_list_cloud_accounts_enriched)
                .post(account_admin::admin_create_cloud_account),
        )
        .route(
            "/v1/admin/cloud-accounts/{account_id}",
            patch(account_admin::admin_update_cloud_account)
                .delete(account_admin::admin_delete_cloud_account),
        )
        .route(
            "/v1/admin/cloud-accounts/{account_id}/detail",
            get(account_admin::admin_get_cloud_account_detail),
        )
        .route(
            "/v1/admin/cloud-accounts/{account_id}/license",
            post(account_admin::admin_grant_account_license),
        )
        .route(
            "/v1/admin/cloud-accounts/{account_id}/reset-password",
            post(account_admin::admin_reset_account_password),
        )
        .route(
            "/v1/admin/cloud-accounts/{account_id}/sessions/{session_id}/revoke",
            post(account_admin::admin_revoke_single_session),
        )
        .route(
            "/v1/admin/cloud-accounts/{account_id}/toggle-disable",
            post(auth::admin_toggle_account_disabled),
        )
        .route(
            "/v1/admin/cloud-accounts/{account_id}/revoke-sessions",
            post(auth::admin_revoke_account_sessions),
        )
        .route("/v1/auth/signup", post(auth::signup))
        .route("/v1/auth/login", post(auth::login))
        .route("/v1/auth/google/start", get(auth::google_start))
        .route("/v1/auth/google/callback", get(auth::google_callback))
        .route("/v1/auth/google/exchange", post(auth::google_exchange))
        .route("/v1/auth/forgot-password", post(auth::forgot_password))
        .route("/v1/auth/reset-password", post(auth::reset_password))
        .route("/v1/auth/me", get(auth::me))
        .route("/v1/auth/profile", patch(auth::update_profile))
        .route("/v1/auth/change-password", post(auth::change_password))
        .route("/v1/auth/devices", get(auth::list_devices))
        .route("/v1/auth/devices/{session_id}/revoke", post(auth::revoke_device_session))
        .route("/v1/auth/logout", post(auth::logout))
        .route("/v1/auth/account", delete(auth::delete_account))
        .route("/v1/auth/delete-by-otp", post(auth::delete_account_by_otp))
        .route(
            "/v1/auth/staff",
            get(account_admin::list_staff).post(account_admin::create_staff),
        )
        .route(
            "/v1/auth/staff/{account_id}",
            patch(account_admin::update_staff).delete(account_admin::delete_staff),
        )
        .route(
            "/v1/umkm/outlets",
            get(umkm_sync::list_outlets).post(umkm_sync::create_outlet),
        )
        .route(
            "/v1/umkm/sync/push",
            post(umkm_sync::sync_push).layer(DefaultBodyLimit::max(256 * 1024)),
        )
        .route("/v1/umkm/sync/pull", get(umkm_sync::sync_pull))
        .route(
            "/v1/umkm/summary/multi-outlet",
            get(umkm_sync::multi_outlet_summary),
        )
        .route(
            "/v1/umkm/proofs",
            post(umkm_sync::upload_proof).layer(DefaultBodyLimit::max(1024 * 1024)),
        )
        .route("/v1/umkm/proofs/{proof_id}", get(umkm_sync::get_proof))
        .layer(DefaultBodyLimit::max(32 * 1024))
        .layer(cors)
        .with_state(state)
}

fn load_signing_key() -> SigningKey {
    if let Ok(seed_hex) = std::env::var("LICENSE_ED25519_SEED_HEX") {
        let trimmed = seed_hex.trim();
        if let Ok(bytes) = hex::decode(trimmed) {
            if bytes.len() == 32 {
                let mut arr = [0u8; 32];
                arr.copy_from_slice(&bytes);
                return SigningKey::from_bytes(&arr);
            }
        }
        tracing::warn!("LICENSE_ED25519_SEED_HEX tidak valid (harus 64 karakter hex / 32 byte); menggunakan ephemeral key!");
    } else {
        tracing::warn!("LICENSE_ED25519_SEED_HEX belum diset; menggunakan ephemeral development key!");
    }
    SigningKey::from_bytes(&[42u8; 32])
}

#[tokio::main]
async fn main() {
    tracing_subscriber::registry()
        .with(tracing_subscriber::EnvFilter::new(
            std::env::var("RUST_LOG").unwrap_or_else(|_| "license_server=info,tower_http=info".into()),
        ))
        .with(tracing_subscriber::fmt::layer())
        .init();

    let database_url = std::env::var("DATABASE_URL")
        .unwrap_or_else(|_| "sqlite::memory:".into());
    let admin_token = std::env::var("LICENSE_ADMIN_TOKEN")
        .unwrap_or_else(|_| "CHANGE_ME_STRONG_ADMIN_TOKEN".into());
    let admin_username = std::env::var("LICENSE_ADMIN_USER")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "admin".into());
    let admin_password = std::env::var("LICENSE_ADMIN_PASSWORD")
        .ok()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| admin_token.clone());
    let env_billing_static_qris = std::env::var("BILLING_STATIC_QRIS")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let enable_test_sandbox_tier = std::env::var("ENABLE_TEST_SANDBOX_TIER")
        .map(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "1" | "true" | "yes"))
        .unwrap_or(false);
    let public_base_url = std::env::var("PUBLIC_BASE_URL")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "https://exp.fiyya.cloud".into());
    let google_oauth_client_id = std::env::var("GOOGLE_OAUTH_CLIENT_ID")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let google_oauth_client_secret = std::env::var("GOOGLE_OAUTH_CLIENT_SECRET")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let resend_api_key = std::env::var("RESEND_API_KEY")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let resend_from_email = std::env::var("RESEND_FROM_EMAIL")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let db = LicenseDb::connect(&database_url)
        .await
        .expect("Gagal menghubungkan database license-server");
    let signing_key = Arc::new(load_signing_key());

    tracing::info!(
        public_key_b64 = %B64.encode(signing_key.verifying_key().to_bytes()),
        admin_user = %admin_username,
        test_sandbox = enable_test_sandbox_tier,
        google_oauth = google_oauth_client_id.is_some(),
        resend_email = resend_api_key.is_some(),
        "GO PoS License & Cloud Auth Control Plane siap"
    );

    let state = AppState {
        db,
        signing_key,
        admin_token,
        admin_username,
        admin_password,
        env_billing_static_qris,
        enable_test_sandbox_tier,
        rate_buckets: Arc::new(Mutex::new(HashMap::new())),
        public_base_url,
        google_oauth_client_id,
        google_oauth_client_secret,
        resend_api_key,
        resend_from_email,
    };

    let port: u16 = std::env::var("PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(8090);
    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    tracing::info!("Mendengarkan di http://{addr}");

    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("Gagal bind port license-server");
    axum::serve(listener, build_router(state))
        .await
        .expect("License server berhenti dengan error");
}

#[cfg(test)]
mod tests {
    use super::*;
    use pos_core::license::{verify_license_lease, EffectiveAccessMode};

    const SAMPLE_STATIC_QRIS: &str = "00020101021126440014ID.CO.QRIS.WWW0115ID10200240000000303UMI5204549953033605802ID5912TOKO DEMO QR6010JAKARTA UT61059999963045380";

    #[tokio::test]
    async fn end_to_end_admin_login_cookie_qris_setting_sandbox_invoice_and_approve() {
        let db = LicenseDb::connect("sqlite::memory:").await.unwrap();
        let sk = Arc::new(SigningKey::from_bytes(&[9u8; 32]));
        let state = AppState {
            db,
            signing_key: sk.clone(),
            admin_token: "super-secret".into(),
            admin_username: "admin".into(),
            admin_password: "MyStrongPassword!2026".into(),
            env_billing_static_qris: None,
            enable_test_sandbox_tier: true,
            rate_buckets: Arc::new(Mutex::new(HashMap::new())),
            public_base_url: "https://exp.fiyya.cloud".into(),
            google_oauth_client_id: None,
            google_oauth_client_secret: None,
            resend_api_key: None,
            resend_from_email: None,
        };

        // 0. Verifikasi Login Cookie Ed25519-signed
        let now = now_unix();
        let sess_tok = issue_admin_session_token(&sk, "admin", now);
        let mut headers = HeaderMap::new();
        headers.insert(
            header::COOKIE,
            format!("{ADMIN_COOKIE_NAME}={sess_tok}").parse().unwrap(),
        );
        let Json(me) = admin_me(State(state.clone()), headers.clone())
            .await
            .expect("authenticated via HttpOnly session cookie");
        assert_eq!(me["authenticated"], true);
        assert_eq!(me["username"], "admin");

        // 1. Admin simpan QRIS Statis langsung dari Panel Admin Web -> tersimpan di DB
        let Json(saved_qris) = admin_put_qris_setting(
            State(state.clone()),
            headers.clone(),
            Json(UpdateStaticQrisRequest {
                static_qris: SAMPLE_STATIC_QRIS.into(),
            }),
        )
        .await
        .expect("save static qris");
        assert_eq!(saved_qris["configured"], true);
        assert_eq!(saved_qris["source"], "database");

        // 2. Mulai Trial 14 hari
        let Json(trial_res) = start_trial(
            State(state.clone()),
            HeaderMap::new(),
            Json(StartTrialRequest {
                tenant_id: "ten_1".into(),
                store_name: "Toko Plastik Jaya".into(),
                device_id: "android-dev-01".into(),
            }),
        )
        .await
        .expect("start trial");

        let verified = verify_license_lease(&sk.verifying_key(), &trial_res.signed_lease).unwrap();
        assert_eq!(verified.state, LicenseState::Trial);
        assert_eq!(trial_res.access.mode, EffectiveAccessMode::FullOffline);

        // 3. Buat Invoice TestSandbox (Rp 1.500 - Diskon Unik) memakai QRIS Statis dari DB
        let Json(inv) = create_billing_invoice(
            State(state.clone()),
            HeaderMap::new(),
            Json(CreateInvoiceRequest {
                device_id: "android-dev-01".into(),
                tier: SubscriptionTier::TestSandbox,
            }),
        )
        .await
        .expect("create sandbox invoice");

        assert_eq!(inv.base_amount_idr, 1_500);
        assert!(inv.unique_discount_idr >= 1 && inv.unique_discount_idr <= 499);
        assert_eq!(inv.payable_amount_idr, 1_500 - inv.unique_discount_idr);
        assert!(inv.qris_payload.as_deref().unwrap().contains("010212"));

        // 3b. Anti-exhaustion check: buat invoice ke-2 (diizinkan) lalu ke-3 (harus ditolak)
        let _ = create_billing_invoice(
            State(state.clone()),
            HeaderMap::new(),
            Json(CreateInvoiceRequest {
                device_id: "android-dev-01".into(),
                tier: SubscriptionTier::ProMonthly,
            }),
        )
        .await
        .expect("second pending invoice allowed");
        let third_inv = create_billing_invoice(
            State(state.clone()),
            HeaderMap::new(),
            Json(CreateInvoiceRequest {
                device_id: "android-dev-01".into(),
                tier: SubscriptionTier::ProMonthly,
            }),
        )
        .await;
        assert!(third_inv.is_err(), "third concurrent PENDING invoice must be blocked");

        // 4. Admin 1-klik Approve -> Lisensi otomatis menjadi ACTIVE
        let Json(approved) = admin_approve_invoice(
            State(state.clone()),
            headers.clone(),
            Path(inv.invoice_id.clone()),
            Json(ApproveInvoiceRequest {
                admin_name: "owner".into(),
            }),
        )
        .await
        .expect("approve invoice");

        assert_eq!(approved["invoice"]["status"], "PAID");
        assert_eq!(approved["lease"]["license"]["state"], "ACTIVE");
        assert_eq!(approved["lease"]["license"]["tier"], "test_sandbox");

        // 5. Admin 1-klik Revoke -> tercatat di security_events & lease menjadi REVOKED
        let Json(revoked) = admin_revoke_license(
            State(state.clone()),
            headers.clone(),
            Path("android-dev-01".to_string()),
        )
        .await
        .expect("revoke license");
        assert_eq!(revoked["revoked"], true);

        let Json(events) = admin_list_security_events(State(state), headers)
            .await
            .expect("security events");
        assert!(events.iter().any(|e| e.event_type == "INVOICE_POOL_GUARD"));
        assert!(events.iter().any(|e| e.event_type == "LICENSE_REVOKED"));
    }

    #[tokio::test]
    async fn end_to_end_install_telemetry_hot_leads_download_click_and_csv_export() {
        let db = LicenseDb::connect("sqlite::memory:").await.unwrap();
        let sk = Arc::new(SigningKey::from_bytes(&[7u8; 32]));
        let state = AppState {
            db,
            signing_key: sk.clone(),
            admin_token: "tok-test".into(),
            admin_username: "admin".into(),
            admin_password: "pass".into(),
            env_billing_static_qris: None,
            enable_test_sandbox_tier: true,
            rate_buckets: Arc::new(Mutex::new(HashMap::new())),
            public_base_url: "https://exp.fiyya.cloud".into(),
            google_oauth_client_id: None,
            google_oauth_client_secret: None,
            resend_api_key: None,
            resend_from_email: None,
        };

        // 1. First install ping (pre-login, belum ada profil toko)
        let Json(p1) = telemetry_ping(
            State(state.clone()),
            HeaderMap::new(),
            Json(TelemetryPingRequest {
                install_id: "dev_android_001".into(),
                platform: "android".into(),
                channel: "production".into(),
                app_version: "2.7.0".into(),
                os_info: "Android 14".into(),
                store_name: "".into(),
                store_phone: "".into(),
                store_address: "".into(),
                license_tier: "unlinked".into(),
                license_state: "UNLINKED".into(),
                product_count: 0,
                tx_count_30d: 0,
            }),
        )
        .await
        .expect("first ping");
        assert_eq!(p1["is_new_install"], true);
        assert_eq!(p1["ping_count"], 1);

        // 2. Repeat ping dari perangkat yang sama setelah login + input produk & transaksi -> jadi Hot Lead, total_installs tetap 1
        let Json(p2) = telemetry_ping(
            State(state.clone()),
            HeaderMap::new(),
            Json(TelemetryPingRequest {
                install_id: "dev_android_001".into(),
                platform: "android".into(),
                channel: "production".into(),
                app_version: "2.7.0".into(),
                os_info: "".into(),
                store_name: "Toko Berkah".into(),
                store_phone: "081234567890".into(),
                store_address: "Jl. Merdeka No. 12, Bekasi".into(),
                license_tier: "trial".into(),
                license_state: "TRIAL".into(),
                product_count: 42,
                tx_count_30d: 18,
            }),
        )
        .await
        .expect("second ping");
        assert_eq!(p2["is_new_install"], false);
        assert_eq!(p2["ping_count"], 2);

        // 3. Perangkat kedua (Windows, sudah ACTIVE)
        let Json(p3) = telemetry_ping(
            State(state.clone()),
            HeaderMap::new(),
            Json(TelemetryPingRequest {
                install_id: "dev_win_002".into(),
                platform: "windows".into(),
                channel: "experimental".into(),
                app_version: "2.7.0".into(),
                os_info: "Windows 11".into(),
                store_name: "Kopi Nusantara".into(),
                store_phone: "085511223344".into(),
                store_address: "Bandung".into(),
                license_tier: "pro_monthly".into(),
                license_state: "ACTIVE".into(),
                product_count: 15,
                tx_count_30d: 90,
            }),
        )
        .await
        .expect("windows ping");
        assert_eq!(p3["is_new_install"], true);

        // 4. Download click beacon dari landing page
        let _ = telemetry_download_click(
            State(state.clone()),
            HeaderMap::new(),
            Bytes::from_static(br#"{"source":"fiyya.cloud/hero","platform":"android"}"#),
        )
        .await
        .expect("download click");

        // 5. Unauthorized admin telemetry check -> ditolak
        let unauth = admin_telemetry_summary(State(state.clone()), HeaderMap::new()).await;
        assert!(unauth.is_err());

        // 6. Authenticated admin summary (via signed HttpOnly session cookie)
        let sess_tok = issue_admin_session_token(&sk, "admin", now_unix());
        let mut headers = HeaderMap::new();
        headers.insert(
            header::COOKIE,
            format!("{ADMIN_COOKIE_NAME}={sess_tok}").parse().unwrap(),
        );
        let Json(summary) = admin_telemetry_summary(State(state.clone()), headers.clone())
            .await
            .expect("admin summary");
        assert_eq!(summary.total_installs, 2);
        assert_eq!(summary.active_24h, 2);
        assert_eq!(summary.hot_leads_count, 1);
        assert_eq!(summary.paid_active_count, 1);
        assert_eq!(summary.download_clicks_total, 1);
        assert_eq!(summary.by_platform.android, 1);
        assert_eq!(summary.by_platform.windows, 1);

        // 7. Authenticated CSV export
        let csv_res = admin_telemetry_export_csv(State(state), headers)
            .await
            .expect("csv export");
        assert_eq!(csv_res.status(), StatusCode::OK);
    }

    #[tokio::test]
    async fn end_to_end_cloud_auth_signup_pro_offline_and_forgot_password_otp() {
        use pos_core::license::{evaluate_pro_offline_login, verify_pro_offline_auth};

        let db = LicenseDb::connect("sqlite::memory:").await.unwrap();
        let sk = Arc::new(SigningKey::from_bytes(&[11u8; 32]));
        let state = AppState {
            db,
            signing_key: sk.clone(),
            admin_token: "tok-auth-test".into(),
            admin_username: "admin".into(),
            admin_password: "pass".into(),
            env_billing_static_qris: Some(SAMPLE_STATIC_QRIS.into()),
            enable_test_sandbox_tier: true,
            rate_buckets: Arc::new(Mutex::new(HashMap::new())),
            public_base_url: "https://exp.fiyya.cloud".into(),
            google_oauth_client_id: None,
            google_oauth_client_secret: None,
            resend_api_key: None,
            resend_from_email: None,
        };

        // 1. Sign Up -> Trial 14 hari -> MUST NOT receive Pro Offline Auth Bundle!
        let Json(signup_res) = auth::signup(
            State(state.clone()),
            HeaderMap::new(),
            Json(auth::SignUpRequest {
                email: "owner@kopisenja.id".into(),
                password: "PasswordKuat123".into(),
                full_name: "Rina Pemilik".into(),
                store_name: "Kopi Senja".into(),
                business_mode: Some("CAFE_FNB".into()),
                device_id: "dev_kopi_01".into(),
                device_name: "Samsung Tab A9".into(),
                platform: "android".into(),
            }),
        )
        .await
        .expect("signup");
        assert!(!signup_res.pro_offline_eligible);
        assert!(signup_res.signed_pro_offline_auth.is_none());
        let token = signup_res.session_token.clone().expect("session token");

        // 2. Upgrade device to ProMonthly via Billing Invoice + Admin Approve
        let Json(inv) = create_billing_invoice(
            State(state.clone()),
            HeaderMap::new(),
            Json(CreateInvoiceRequest {
                device_id: "dev_kopi_01".into(),
                tier: SubscriptionTier::ProMonthly,
            }),
        )
        .await
        .expect("create invoice");
        let mut admin_headers = HeaderMap::new();
        admin_headers.insert("x-admin-token", "tok-auth-test".parse().unwrap());
        let _ = admin_approve_invoice(
            State(state.clone()),
            admin_headers.clone(),
            Path(inv.invoice_id.clone()),
            Json(ApproveInvoiceRequest {
                admin_name: "admin".into(),
            }),
        )
        .await
        .expect("approve pro invoice");

        // 3. Call /v1/auth/me -> Now Pro ACTIVE -> MUST receive valid Ed25519 Pro Offline Auth Bundle!
        let mut bearer_headers = HeaderMap::new();
        bearer_headers.insert(header::AUTHORIZATION, format!("Bearer {token}").parse().unwrap());
        let Json(me_res) = auth::me(State(state.clone()), bearer_headers.clone())
            .await
            .expect("me after upgrade");
        assert!(me_res.pro_offline_eligible);
        let signed_offline = me_res
            .signed_pro_offline_auth
            .expect("Pro ACTIVE must receive signed_pro_offline_auth");
        let verified_offline = verify_pro_offline_auth(&sk.verifying_key(), &signed_offline)
            .expect("valid Ed25519 signature");
        let now = now_unix();
        assert!(evaluate_pro_offline_login(&verified_offline, "dev_kopi_01", now + 60, now).is_ok());

        // 4. Forgot Password -> generates 6-digit OTP visible in admin sandbox -> Reset Password
        let Json(fp) = auth::forgot_password(
            State(state.clone()),
            HeaderMap::new(),
            Json(auth::ForgotPasswordRequest {
                email: "owner@kopisenja.id".into(),
            }),
        )
        .await
        .expect("forgot password");
        assert!(fp.ok);

        let Json(admin_accs) = auth::admin_list_cloud_accounts(State(state.clone()), admin_headers)
            .await
            .expect("admin cloud accounts");
        let otp_plain = admin_accs.active_debug_otps[0]
            .otp_debug_plain
            .clone()
            .expect("sandbox otp");

        let _ = auth::reset_password(
            State(state.clone()),
            Json(auth::ResetPasswordRequest {
                email: "owner@kopisenja.id".into(),
                otp: otp_plain,
                new_password: "PasswordBaru999".into(),
            }),
        )
        .await
        .expect("reset password");

        // Old session revoked after password reset!
        assert!(auth::me(State(state.clone()), bearer_headers).await.is_err());

        // Login with new password succeeds & still carries Pro Offline bundle!
        let Json(relogin) = auth::login(
            State(state.clone()),
            HeaderMap::new(),
            Json(auth::LoginRequest {
                email: "owner@kopisenja.id".into(),
                password: "PasswordBaru999".into(),
                device_id: "dev_kopi_01".into(),
                device_name: "Samsung Tab A9".into(),
                platform: "android".into(),
            }),
        )
        .await
        .expect("relogin with new password");
        assert!(relogin.pro_offline_eligible);
        assert!(relogin.signed_pro_offline_auth.is_some());

        // 5. In-app permanent account deletion (requires correct password)
        let mut new_bearer = HeaderMap::new();
        new_bearer.insert(
            header::AUTHORIZATION,
            format!("Bearer {}", relogin.session_token.as_deref().unwrap())
                .parse()
                .unwrap(),
        );
        // Wrong password must fail
        assert!(auth::delete_account(
            State(state.clone()),
            new_bearer.clone(),
            Json(auth::DeleteAccountRequest {
                password: Some("Salah123".into()),
                confirm_text: None,
            }),
        )
        .await
        .is_err());

        // Correct password deletes account + sessions permanently
        let Json(del_res) = auth::delete_account(
            State(state.clone()),
            new_bearer.clone(),
            Json(auth::DeleteAccountRequest {
                password: Some("PasswordBaru999".into()),
                confirm_text: None,
            }),
        )
        .await
        .expect("in-app delete account");
        assert_eq!(del_res["ok"], true);
        assert!(auth::me(State(state.clone()), new_bearer).await.is_err());

        // 6. Public Web Account Deletion via OTP (/v1/auth/delete-by-otp)
        let _ = auth::signup(
            State(state.clone()),
            HeaderMap::new(),
            Json(auth::SignUpRequest {
                email: "hapusweb@toko.id".into(),
                password: "PasswordHapus123".into(),
                full_name: "Pemilik Web".into(),
                store_name: "Toko Web".into(),
                business_mode: Some("retail".into()),
                device_id: "dev_web_del".into(),
                device_name: "Chrome".into(),
                platform: "web".into(),
            }),
        )
        .await
        .expect("signup second account");

        let _ = auth::forgot_password(
            State(state.clone()),
            HeaderMap::new(),
            Json(auth::ForgotPasswordRequest {
                email: "hapusweb@toko.id".into(),
            }),
        )
        .await
        .expect("request otp for web delete");

        let mut admin_headers2 = HeaderMap::new();
        admin_headers2.insert("x-admin-token", "tok-auth-test".parse().unwrap());
        let Json(admin_accs2) = auth::admin_list_cloud_accounts(State(state.clone()), admin_headers2)
            .await
            .expect("list admin accounts for otp");
        let otp_del = admin_accs2
            .active_debug_otps
            .iter()
            .find(|o| o.email == "hapusweb@toko.id")
            .and_then(|o| o.otp_debug_plain.clone())
            .expect("otp for hapusweb@toko.id");

        let Json(web_del) = auth::delete_account_by_otp(
            State(state.clone()),
            HeaderMap::new(),
            Json(auth::DeleteByOtpRequest {
                email: "hapusweb@toko.id".into(),
                otp: otp_del,
            }),
        )
        .await
        .expect("web delete by otp");
        assert_eq!(web_del["ok"], true);

        // Login after web deletion must fail
        assert!(auth::login(
            State(state),
            HeaderMap::new(),
            Json(auth::LoginRequest {
                email: "hapusweb@toko.id".into(),
                password: "PasswordHapus123".into(),
                device_id: "dev_web_del".into(),
                device_name: "Chrome".into(),
                platform: "web".into(),
            }),
        )
        .await
        .is_err());
    }

    #[tokio::test]
    async fn multi_edition_oauth_schemes_strict_hw_id_isolation_migrate_and_unbind() {
        // 1. Data-driven OAuth schemes loaded directly from config/editions.json
        assert!(auth::is_allowed_oauth_redirect("gopos-fnb://auth/callback"));
        assert!(auth::is_allowed_oauth_redirect("gopos-kelontong://auth/callback"));
        assert!(auth::is_allowed_oauth_redirect("gopos-retail://auth/callback"));
        assert!(auth::is_allowed_oauth_redirect("gopos://auth/callback"));
        assert!(!auth::is_allowed_oauth_redirect("evil-phish://auth/callback"));

        let db = LicenseDb::connect("sqlite::memory:").await.unwrap();
        let sk = Arc::new(SigningKey::from_bytes(&[19u8; 32]));
        let state = AppState {
            db,
            signing_key: sk,
            admin_token: "tok-hw-test".into(),
            admin_username: "admin".into(),
            admin_password: "pass".into(),
            env_billing_static_qris: Some(SAMPLE_STATIC_QRIS.into()),
            enable_test_sandbox_tier: true,
            rate_buckets: Arc::new(Mutex::new(HashMap::new())),
            public_base_url: "https://exp.fiyya.cloud".into(),
            google_oauth_client_id: None,
            google_oauth_client_secret: None,
            resend_api_key: None,
            resend_from_email: None,
        };

        // 2. User signs up on legacy dev_old_fnb and upgrades to ProMonthly
        let Json(signup) = auth::signup(
            State(state.clone()),
            HeaderMap::new(),
            Json(auth::SignUpRequest {
                email: "cafe@fiyya.id".into(),
                password: "StrongPassword123".into(),
                full_name: "Owner Cafe".into(),
                store_name: "Kopi Fiyya".into(),
                business_mode: Some("CAFE_FNB".into()),
                device_id: "dev_old_fnb_01".into(),
                device_name: "Tab A9".into(),
                platform: "android".into(),
            }),
        )
        .await
        .expect("signup");

        let Json(inv) = create_billing_invoice(
            State(state.clone()),
            HeaderMap::new(),
            Json(CreateInvoiceRequest {
                device_id: "dev_old_fnb_01".into(),
                tier: SubscriptionTier::ProMonthly,
            }),
        )
        .await
        .expect("invoice");

        let mut admin_headers = HeaderMap::new();
        admin_headers.insert("x-admin-token", "tok-hw-test".parse().unwrap());
        let _ = admin_approve_invoice(
            State(state.clone()),
            admin_headers.clone(),
            Path(inv.invoice_id),
            Json(ApproveInvoiceRequest {
                admin_name: "admin".into(),
            }),
        )
        .await
        .expect("approve");

        // 3. One-time migration: dev_old_fnb_01 -> hw_fnb_device_a1b2c3 (preserves Pro!)
        let mut bearer = HeaderMap::new();
        bearer.insert(
            header::AUTHORIZATION,
            format!("Bearer {}", signup.session_token.as_deref().unwrap())
                .parse()
                .unwrap(),
        );
        let Json(mig) = auth::migrate_device(
            State(state.clone()),
            bearer.clone(),
            Json(auth::MigrateDeviceRequest {
                old_device_id: "dev_old_fnb_01".into(),
                new_device_id: "hw_fnb_device_a1b2c3".into(),
            }),
        )
        .await
        .expect("migrate legacy dev_ to hw_");
        assert_eq!(mig.license.tier, SubscriptionTier::ProMonthly);
        assert_eq!(mig.license.state, LicenseState::Active);

        // Second migration attempt from hw_ ID MUST fail!
        assert!(auth::migrate_device(
            State(state.clone()),
            bearer,
            Json(auth::MigrateDeviceRequest {
                old_device_id: "hw_fnb_device_a1b2c3".into(),
                new_device_id: "hw_stolen_device_999".into(),
            }),
        )
        .await
        .is_err());

        // 4. Strict Hardware ID + Edition isolation: same account on 2nd phone / 2nd edition stays TRIAL!
        let Json(second_dev) = auth::login(
            State(state.clone()),
            HeaderMap::new(),
            Json(auth::LoginRequest {
                email: "cafe@fiyya.id".into(),
                password: "StrongPassword123".into(),
                device_id: "hw_kelontong_same_phone_xyz".into(),
                device_name: "Tab A9".into(),
                platform: "android".into(),
            }),
        )
        .await
        .expect("login on second edition/hw");
        assert!(!second_dev.pro_offline_eligible);
        assert!(second_dev.signed_pro_offline_auth.is_none());

        // 5. Admin Unbind (factory reset / replacement phone) transfers Pro to replacement hardware ID
        let Json(unbound) = auth::admin_unbind_device(
            State(state.clone()),
            admin_headers,
            Path("hw_fnb_device_a1b2c3".into()),
            Json(auth::AdminUnbindDeviceRequest {
                new_device_id: "hw_fnb_replacement_777".into(),
                reason: "Factory reset HP kasir".into(),
            }),
        )
        .await
        .expect("admin unbind");
        assert_eq!(unbound["ok"], true);
        assert_eq!(unbound["lease"]["license"]["tier"], "pro_monthly");
        assert_eq!(unbound["lease"]["license"]["device_id"], "hw_fnb_replacement_777");
    }

    #[tokio::test]
    async fn end_to_end_centralized_account_management_admin_and_staff_roles() {
        let db = LicenseDb::connect("sqlite::memory:").await.unwrap();
        let sk = Arc::new(SigningKey::from_bytes(&[12u8; 32]));
        let state = AppState {
            db,
            signing_key: sk,
            admin_token: "tok-acct-admin".into(),
            admin_username: "admin".into(),
            admin_password: "pass".into(),
            env_billing_static_qris: None,
            enable_test_sandbox_tier: true,
            rate_buckets: Arc::new(Mutex::new(HashMap::new())),
            public_base_url: "https://exp.fiyya.cloud".into(),
            google_oauth_client_id: None,
            google_oauth_client_secret: None,
            resend_api_key: None,
            resend_from_email: None,
        };
        let mut admin_headers = HeaderMap::new();
        admin_headers.insert("x-admin-token", "tok-acct-admin".parse().unwrap());

        // 1. Admin creates a GO UMKM owner account with Pro license granted immediately
        let Json(created) = account_admin::admin_create_cloud_account(
            State(state.clone()),
            admin_headers.clone(),
            Json(account_admin::AdminCreateAccountRequest {
                email: "agen@berkah.id".into(),
                password: "PasswordAgen123".into(),
                full_name: "Hendra Agen".into(),
                store_name: "Agen Berkah BRILink".into(),
                business_mode: Some("PPOB_BRILINK".into()),
                edition_id: Some("umkm".into()),
                role: Some("OWNER".into()),
                tenant_id: None,
                assigned_outlet_id: None,
                max_outlets: Some(2),
                max_devices: Some(3),
                admin_notes: Some("WA 08123456789".into()),
                grant_tier: Some("pro_monthly".into()),
                grant_days: Some(30),
            }),
        )
        .await
        .expect("admin create account");
        assert_eq!(created["ok"], true);
        let owner_acc_id = created["account"]["account_id"].as_str().unwrap().to_string();
        assert_eq!(created["account"]["edition_id"], "umkm");
        assert_eq!(created["account"]["business_mode"], "PPOB_BRILINK");

        // 2. Owner logs in & creates 2 outlets (hits max_outlets = 2)
        let Json(owner_login) = auth::login(
            State(state.clone()),
            HeaderMap::new(),
            Json(auth::LoginRequest {
                email: "agen@berkah.id".into(),
                password: "PasswordAgen123".into(),
                device_id: "hp_owner_1".into(),
                device_name: "HP Owner".into(),
                platform: "android".into(),
            }),
        )
        .await
        .expect("owner login");
        let mut owner_headers = HeaderMap::new();
        owner_headers.insert(
            header::AUTHORIZATION,
            format!("Bearer {}", owner_login.session_token.as_deref().unwrap())
                .parse()
                .unwrap(),
        );

        let Json(out1) = umkm_sync::create_outlet(
            State(state.clone()),
            owner_headers.clone(),
            Json(umkm_sync::CreateOutletRequest {
                outlet_id: Some("out_pasar".into()),
                name: "Outlet Pasar".into(),
                config: None,
            }),
        )
        .await
        .expect("create out1");
        let Json(out2) = umkm_sync::create_outlet(
            State(state.clone()),
            owner_headers.clone(),
            Json(umkm_sync::CreateOutletRequest {
                outlet_id: Some("out_stasiun".into()),
                name: "Outlet Stasiun".into(),
                config: None,
            }),
        )
        .await
        .expect("create out2");
        assert_eq!(out1.outlet_id, "out_pasar");
        assert_eq!(out2.outlet_id, "out_stasiun");

        // 3rd outlet rejected because max_outlets = 2
        let out3_err = umkm_sync::create_outlet(
            State(state.clone()),
            owner_headers.clone(),
            Json(umkm_sync::CreateOutletRequest {
                outlet_id: None,
                name: "Outlet 3".into(),
                config: None,
            }),
        )
        .await;
        assert!(out3_err.is_err());

        // 3. Owner creates CASHIER locked to out_pasar
        let Json(staff_res) = account_admin::create_staff(
            State(state.clone()),
            owner_headers.clone(),
            Json(account_admin::CreateStaffRequest {
                email: "kasir1@berkah.id".into(),
                password: "PasswordKasir123".into(),
                full_name: "Siti Kasir".into(),
                role: Some("CASHIER".into()),
                assigned_outlet_id: Some("out_pasar".into()),
            }),
        )
        .await
        .expect("create staff");
        assert_eq!(staff_res["staff"]["role"], "CASHIER");

        let Json(cashier_login) = auth::login(
            State(state.clone()),
            HeaderMap::new(),
            Json(auth::LoginRequest {
                email: "kasir1@berkah.id".into(),
                password: "PasswordKasir123".into(),
                device_id: "hp_kasir_1".into(),
                device_name: "HP Kasir 1".into(),
                platform: "android".into(),
            }),
        )
        .await
        .expect("cashier login");
        let mut cashier_headers = HeaderMap::new();
        cashier_headers.insert(
            header::AUTHORIZATION,
            format!("Bearer {}", cashier_login.session_token.as_deref().unwrap())
                .parse()
                .unwrap(),
        );

        // Cashier can pull out_pasar, but is FORBIDDEN on out_stasiun & multi-outlet summary
        assert!(umkm_sync::sync_pull(
            State(state.clone()),
            cashier_headers.clone(),
            axum::extract::Query(umkm_sync::PullQuery {
                outlet_id: "out_pasar".into(),
                since_seq: 0,
                since_unix: 0,
            }),
        )
        .await
        .is_ok());

        assert!(umkm_sync::sync_pull(
            State(state.clone()),
            cashier_headers.clone(),
            axum::extract::Query(umkm_sync::PullQuery {
                outlet_id: "out_stasiun".into(),
                since_seq: 0,
                since_unix: 0,
            }),
        )
        .await
        .is_err());

        assert!(umkm_sync::multi_outlet_summary(
            State(state.clone()),
            cashier_headers.clone(),
            axum::extract::Query(umkm_sync::SummaryQuery { since_unix: 0 }),
        )
        .await
        .is_err());

        // 4. Admin inspects detail & updates quota + resets password
        let Json(detail) = account_admin::admin_get_cloud_account_detail(
            State(state.clone()),
            admin_headers.clone(),
            Path(owner_acc_id.clone()),
        )
        .await
        .expect("admin detail");
        assert_eq!(detail["outlets"].as_array().unwrap().len(), 2);
        assert_eq!(detail["tenant_members"].as_array().unwrap().len(), 2);

        let Json(reset_ok) = account_admin::admin_reset_account_password(
            State(state.clone()),
            admin_headers.clone(),
            Path(owner_acc_id),
            Json(account_admin::AdminResetPasswordRequest {
                new_password: "NewPassword999".into(),
            }),
        )
        .await
        .expect("admin reset pw");
        assert_eq!(reset_ok["ok"], true);

        // 5. Real-time analytics overview reflects exact live DB state (zero dummy data)
        let Json(an) = account_admin::admin_analytics_overview(
            State(state.clone()),
            admin_headers,
        )
        .await
        .expect("admin analytics overview");
        assert_eq!(an["accounts"]["total"], 2);
        assert_eq!(an["accounts"]["by_edition"]["umkm"], 2);
        assert_eq!(an["umkm"]["total_outlets"], 2);
        assert_eq!(an["licenses"]["active_paid_total"], 1);
        assert_eq!(an["daily_series"].as_array().unwrap().len(), 14);
    }

    #[tokio::test]
    async fn end_to_end_umkm_multi_merchant_and_two_phones_concurrent_sync_and_proof_photo() {
        let db = LicenseDb::connect("sqlite::memory:").await.unwrap();
        let sk = Arc::new(SigningKey::from_bytes(&[13u8; 32]));
        let state = AppState {
            db,
            signing_key: sk,
            admin_token: "tok-umkm-sync".into(),
            admin_username: "admin".into(),
            admin_password: "pass".into(),
            env_billing_static_qris: None,
            enable_test_sandbox_tier: true,
            rate_buckets: Arc::new(Mutex::new(HashMap::new())),
            public_base_url: "https://exp.fiyya.cloud".into(),
            google_oauth_client_id: None,
            google_oauth_client_secret: None,
            resend_api_key: None,
            resend_from_email: None,
        };

        // Owner A signs up (HP 1 & HP 2)
        let Json(hp1) = auth::signup(
            State(state.clone()),
            HeaderMap::new(),
            Json(auth::SignUpRequest {
                email: "ownerA@umkm.id".into(),
                password: "PasswordA123".into(),
                full_name: "Owner A".into(),
                store_name: "Konter A".into(),
                business_mode: Some("PPOB_BRILINK".into()),
                device_id: "hp_a_1".into(),
                device_name: "HP 1".into(),
                platform: "android".into(),
            }),
        )
        .await
        .expect("signup A");
        let Json(hp2) = auth::login(
            State(state.clone()),
            HeaderMap::new(),
            Json(auth::LoginRequest {
                email: "ownerA@umkm.id".into(),
                password: "PasswordA123".into(),
                device_id: "hp_a_2".into(),
                device_name: "HP 2".into(),
                platform: "android".into(),
            }),
        )
        .await
        .expect("login A hp2");

        // Owner B (different tenant, for isolation check)
        let Json(owner_b) = auth::signup(
            State(state.clone()),
            HeaderMap::new(),
            Json(auth::SignUpRequest {
                email: "ownerB@umkm.id".into(),
                password: "PasswordB123".into(),
                full_name: "Owner B".into(),
                store_name: "Konter B".into(),
                business_mode: Some("PPOB_BRILINK".into()),
                device_id: "hp_b_1".into(),
                device_name: "HP B".into(),
                platform: "android".into(),
            }),
        )
        .await
        .expect("signup B");

        let mk_hdr = |tok: &str| {
            let mut h = HeaderMap::new();
            h.insert(header::AUTHORIZATION, format!("Bearer {tok}").parse().unwrap());
            h
        };
        let h1 = mk_hdr(hp1.session_token.as_deref().unwrap());
        let h2 = mk_hdr(hp2.session_token.as_deref().unwrap());
        let hb = mk_hdr(owner_b.session_token.as_deref().unwrap());

        // Create 2 merchants for Owner A
        let Json(m1) = umkm_sync::create_outlet(
            State(state.clone()),
            h1.clone(),
            Json(umkm_sync::CreateOutletRequest {
                outlet_id: Some("out_m1".into()),
                name: "Merchant 1".into(),
                config: None,
            }),
        )
        .await
        .expect("m1");
        let _ = umkm_sync::create_outlet(
            State(state.clone()),
            h1.clone(),
            Json(umkm_sync::CreateOutletRequest {
                outlet_id: Some("out_m2".into()),
                name: "Merchant 2".into(),
                config: None,
            }),
        )
        .await
        .expect("m2");

        let now = now_unix();
        // HP 1 pushes PPOB sale (netProfit 2650), HP 2 pushes BRILink Transfer (netProfit 7500)
        let Json(p1) = umkm_sync::sync_push(
            State(state.clone()),
            h1.clone(),
            Json(umkm_sync::PushRequest {
                outlet_id: m1.outlet_id.clone(),
                device_id: "hp_a_1".into(),
                entries: vec![umkm_sync::PushEntry {
                    entry_id: "ent_ppob_1".into(),
                    shift_id: "sh_1".into(),
                    kind: "PPOB_SALE".into(),
                    occurred_at_unix: now,
                    payload: serde_json::json!({ "netProfit": 2650, "inflowAmount": 53000, "outflowAmount": 50350 }),
                }],
                voids: vec![],
                shifts: vec![],
                config: None,
            }),
        )
        .await
        .expect("push hp1");
        assert_eq!(p1["accepted"], 1);

        // Idempotent re-push from HP 1 must report duplicate=1, accepted=0
        let Json(p1_dup) = umkm_sync::sync_push(
            State(state.clone()),
            h1.clone(),
            Json(umkm_sync::PushRequest {
                outlet_id: m1.outlet_id.clone(),
                device_id: "hp_a_1".into(),
                entries: vec![umkm_sync::PushEntry {
                    entry_id: "ent_ppob_1".into(),
                    shift_id: "sh_1".into(),
                    kind: "PPOB_SALE".into(),
                    occurred_at_unix: now,
                    payload: serde_json::json!({ "netProfit": 2650 }),
                }],
                voids: vec![],
                shifts: vec![],
                config: None,
            }),
        )
        .await
        .expect("re-push hp1");
        assert_eq!(p1_dup["accepted"], 0);
        assert_eq!(p1_dup["duplicates"], 1);

        let Json(p2) = umkm_sync::sync_push(
            State(state.clone()),
            h2.clone(),
            Json(umkm_sync::PushRequest {
                outlet_id: m1.outlet_id.clone(),
                device_id: "hp_a_2".into(),
                entries: vec![umkm_sync::PushEntry {
                    entry_id: "ent_bri_1".into(),
                    shift_id: "sh_1".into(),
                    kind: "BRILINK_TRANSFER".into(),
                    occurred_at_unix: now,
                    payload: serde_json::json!({ "netProfit": 7500, "inflowAmount": 1010000, "outflowAmount": 1002500 }),
                }],
                voids: vec![],
                shifts: vec![],
                config: None,
            }),
        )
        .await
        .expect("push hp2");
        assert_eq!(p2["accepted"], 1);

        // Both HP 1 & HP 2 pull identical 2 entries
        let Json(pull1) = umkm_sync::sync_pull(
            State(state.clone()),
            h1.clone(),
            axum::extract::Query(umkm_sync::PullQuery {
                outlet_id: m1.outlet_id.clone(),
                since_seq: 0,
                since_unix: 0,
            }),
        )
        .await
        .expect("pull hp1");
        let Json(pull2) = umkm_sync::sync_pull(
            State(state.clone()),
            h2.clone(),
            axum::extract::Query(umkm_sync::PullQuery {
                outlet_id: m1.outlet_id.clone(),
                since_seq: 0,
                since_unix: 0,
            }),
        )
        .await
        .expect("pull hp2");
        assert_eq!(pull1["entries"].as_array().unwrap().len(), 2);
        assert_eq!(pull1["entries"], pull2["entries"]);

        // Upload & fetch proof photo across HP 1 -> HP 2
        let Json(up) = umkm_sync::upload_proof(
            State(state.clone()),
            h1.clone(),
            Json(umkm_sync::UploadProofRequest {
                outlet_id: m1.outlet_id.clone(),
                entry_id: "ent_bri_1".into(),
                proof_id: Some("prf_01".into()),
                data_url: "data:image/jpeg;base64,/9j/4AAQSkZJRg==".into(),
            }),
        )
        .await
        .expect("upload proof");
        assert_eq!(up["proof_id"], "prf_01");

        let Json(got) = umkm_sync::get_proof(State(state.clone()), h2.clone(), Path("prf_01".into()))
            .await
            .expect("hp2 fetch proof");
        assert_eq!(got["entry_id"], "ent_bri_1");

        // Owner B (different tenant) must get 403 Forbidden on pull & proof fetch
        assert!(umkm_sync::sync_pull(
            State(state.clone()),
            hb.clone(),
            axum::extract::Query(umkm_sync::PullQuery {
                outlet_id: m1.outlet_id.clone(),
                since_seq: 0,
                since_unix: 0,
            }),
        )
        .await
        .is_err());
        assert!(umkm_sync::get_proof(State(state.clone()), hb, Path("prf_01".into()))
            .await
            .is_err());
    }
}
