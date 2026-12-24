mod admin_ui;
mod db;

use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::{Html, IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use db::{InvoiceRecord, LicenseDb, LicenseRecord};
use ed25519_dalek::SigningKey;
use pos_core::{
    license::{
        evaluate_effective_access, sign_license_lease, sign_online_grace_token,
        EffectiveLicenseAccess, LicenseLeasePayload, LicenseState, OnlineGraceSessionPayload,
        SignedLicenseLease, SignedOnlineGraceToken, SubscriptionTier, OFFLINE_LEASE_DURATION_SECS,
        ONLINE_GRACE_TOKEN_TTL_SECS,
    },
    qris::{
        allocate_unique_discount, convert_static_to_dynamic, DynamicQrisRequest, UniqueDiscountMode,
    },
    DomainError,
};
use serde::{Deserialize, Serialize};
use std::{
    net::SocketAddr,
    sync::Arc,
    time::{SystemTime, UNIX_EPOCH},
};
use tower_http::cors::{Any, CorsLayer};
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

const INVOICE_TTL_SECS: i64 = 30 * 60; // 30 menit jendela pembayaran billing SaaS

#[derive(Clone)]
pub struct AppState {
    pub db: LicenseDb,
    pub signing_key: Arc<SigningKey>,
    pub admin_token: String,
    pub billing_static_qris: Option<String>,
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
        // Saat GracePeriod / ReadOnly / Revoked, lease offline tidak diperpanjang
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

    // Saat GRACE_PERIOD: keluarkan Online Grace Session Token (TTL 30 menit — STRICT ONLINE-ONLY)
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

fn default_admin_name() -> String {
    "admin".into()
}

fn require_admin(state: &AppState, headers: &HeaderMap) -> ApiResult<()> {
    let provided = headers
        .get("x-admin-token")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    if provided.is_empty() || provided != state.admin_token {
        return Err(ApiError(DomainError::Unauthorized(
            "Header X-Admin-Token tidak valid".into(),
        )));
    }
    Ok(())
}

async fn health(State(state): State<AppState>) -> Json<serde_json::Value> {
    Json(serde_json::json!({
        "status": "ok",
        "service": "gopos-license-server",
        "server_time_unix": now_unix(),
        "public_key_b64": B64.encode(state.signing_key.verifying_key().to_bytes()),
        "qris_billing_ready": state.billing_static_qris.is_some(),
    }))
}

async fn admin_panel_page() -> Html<&'static str> {
    Html(admin_ui::ADMIN_PANEL_HTML)
}

async fn start_trial(
    State(state): State<AppState>,
    Json(req): Json<StartTrialRequest>,
) -> ApiResult<Json<LicenseRefreshResponse>> {
    if req.device_id.trim().is_empty() || req.store_name.trim().is_empty() {
        return Err(ApiError(DomainError::Validation(
            "device_id dan store_name wajib diisi".into(),
        )));
    }
    let now = now_unix();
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
    Json(req): Json<CreateInvoiceRequest>,
) -> ApiResult<Json<InvoiceRecord>> {
    if req.tier == SubscriptionTier::Trial {
        return Err(ApiError(DomainError::Validation(
            "Paket Trial gratis, gunakan endpoint /v1/licenses/trial".into(),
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

    let now = now_unix();
    let base_amount = req.tier.base_price_idr();
    let active_payables = state.db.list_active_pending_payable_amounts(now).await?;
    let invoice_id = format!("INV-{}", ulid::Ulid::generate());
    let entropy = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.subsec_nanos() as u64 ^ d.as_secs())
        .unwrap_or(1);

    let (unique_discount, payable_amount, qris_payload) =
        if let Some(static_qris) = state.billing_static_qris.as_deref() {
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
    require_admin(&state, &headers)?;
    let now = now_unix();
    let (inv, lic) = state
        .db
        .approve_invoice_and_extend_license(&invoice_id, req.admin_name.trim(), now)
        .await?;
    let lease_bundle = build_signed_lease_bundle(&state.signing_key, &lic, now)?;
    Ok(Json(serde_json::json!({
        "invoice": inv,
        "lease": lease_bundle,
    })))
}

pub fn build_router(state: AppState) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    Router::new()
        .route("/admin", get(admin_panel_page))
        .route("/v1/health", get(health))
        .route("/v1/licenses/trial", post(start_trial))
        .route("/v1/licenses/lease/refresh", post(refresh_lease))
        .route("/v1/billing/invoices", post(create_billing_invoice))
        .route("/v1/billing/invoices/{id}", get(get_invoice))
        .route("/v1/admin/invoices", get(admin_list_invoices))
        .route("/v1/admin/invoices/{id}/approve", post(admin_approve_invoice))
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
    let billing_static_qris = std::env::var("BILLING_STATIC_QRIS")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let db = LicenseDb::connect(&database_url)
        .await
        .expect("Gagal menghubungkan database license-server");
    let signing_key = Arc::new(load_signing_key());

    tracing::info!(
        public_key_b64 = %B64.encode(signing_key.verifying_key().to_bytes()),
        qris_enabled = billing_static_qris.is_some(),
        "GO PoS License Control Plane siap"
    );

    let state = AppState {
        db,
        signing_key,
        admin_token,
        billing_static_qris,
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
    async fn end_to_end_trial_billing_unique_discount_and_admin_approve() {
        let db = LicenseDb::connect("sqlite::memory:").await.unwrap();
        let sk = Arc::new(SigningKey::from_bytes(&[9u8; 32]));
        let state = AppState {
            db,
            signing_key: sk.clone(),
            admin_token: "super-secret".into(),
            billing_static_qris: Some(SAMPLE_STATIC_QRIS.into()),
        };

        // 1. Mulai Trial 14 hari
        let Json(trial_res) = start_trial(
            State(state.clone()),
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

        // 2. Buat Invoice Pro Monthly dengan Unique Discount (-Rp 1..-Rp 499) + Dynamic QRIS
        let Json(inv) = create_billing_invoice(
            State(state.clone()),
            Json(CreateInvoiceRequest {
                device_id: "android-dev-01".into(),
                tier: SubscriptionTier::ProMonthly,
            }),
        )
        .await
        .expect("create invoice");

        assert_eq!(inv.base_amount_idr, 79_000);
        assert!(inv.unique_discount_idr >= 1 && inv.unique_discount_idr <= 499);
        assert_eq!(inv.payable_amount_idr, 79_000 - inv.unique_discount_idr);
        assert!(inv.qris_payload.as_deref().unwrap().contains("010212"));

        // 3. Admin 1-klik Approve -> Lisensi otomatis menjadi ACTIVE +30 hari
        let mut headers = HeaderMap::new();
        headers.insert("x-admin-token", "super-secret".parse().unwrap());
        let Json(approved) = admin_approve_invoice(
            State(state.clone()),
            headers,
            Path(inv.invoice_id.clone()),
            Json(ApproveInvoiceRequest {
                admin_name: "owner".into(),
            }),
        )
        .await
        .expect("approve invoice");

        assert_eq!(approved["invoice"]["status"], "PAID");
        assert_eq!(approved["lease"]["license"]["state"], "ACTIVE");
        assert_eq!(approved["lease"]["license"]["tier"], "pro_monthly");
    }
}
