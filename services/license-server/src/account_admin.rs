//! Centralized Account Management (Admin Control Plane) & Owner Staff Management.
//!
//! - Admin (`/v1/admin/cloud-accounts/*`): daftar akun diperkaya lisensi/sesi/outlet,
//!   buat akun baru, lihat detail lengkap, edit profil & kuota, grant/perpanjang lisensi,
//!   reset password admin, cabut sesi 1 HP, hapus akun permanen + audit trail.
//! - Owner (`/v1/auth/staff*`): kelola akun staf (`CASHIER` / `SUPERVISOR`) dalam `tenant_id`
//!   yang sama, termasuk penguncian outlet (`assigned_outlet_id`).

use crate::{
    auth::{
        authenticate_session, hash_password, normalize_business_mode, normalize_edition_id,
        normalize_role, validate_email, AuthAccountView,
    },
    auth_db::CloudAccountRecord,
    effective_state_for_record, extract_client_ip, now_unix, require_admin,
    umkm_sync::{count_outlets_for_tenant, list_outlets_for_tenant_admin},
    ApiError, ApiResult, AppState,
};
use axum::{
    extract::{Path, Query, State},
    http::HeaderMap,
    Json,
};
use pos_core::{
    license::{LicenseState, SubscriptionTier},
    DomainError,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

// ───────────────────────── Owner Staff Management (`/v1/auth/staff*`) ─────────────────────────

pub async fn list_staff(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<Value>> {
    let (_sess, account) = authenticate_session(&state, &headers).await?;
    if !account.role.eq_ignore_ascii_case("OWNER") && !account.role.eq_ignore_ascii_case("SUPERVISOR") {
        return Err(ApiError(DomainError::Forbidden(
            "Hanya Pemilik atau Supervisor yang dapat melihat daftar staf.".into(),
        )));
    }
    let members = state.db.list_accounts_by_tenant(&account.tenant_id).await?;
    let views: Vec<Value> = members
        .iter()
        .map(|m| {
            json!({
                "account_id": m.account_id,
                "email": m.email,
                "full_name": m.full_name,
                "role": m.role,
                "assigned_outlet_id": m.assigned_outlet_id,
                "is_disabled": m.is_disabled,
                "last_login_at_unix": m.last_login_at_unix,
                "created_at_unix": m.created_at_unix,
            })
        })
        .collect();
    Ok(Json(json!({ "staff": views })))
}

#[derive(Debug, Deserialize)]
pub struct CreateStaffRequest {
    pub email: String,
    pub password: String,
    pub full_name: String,
    #[serde(default)]
    pub role: Option<String>,
    #[serde(default)]
    pub assigned_outlet_id: Option<String>,
}

pub async fn create_staff(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CreateStaffRequest>,
) -> ApiResult<Json<Value>> {
    let (_sess, owner) = authenticate_session(&state, &headers).await?;
    if !owner.role.eq_ignore_ascii_case("OWNER") {
        return Err(ApiError(DomainError::Forbidden(
            "Hanya Pemilik (OWNER) yang dapat membuat akun staf/kasir.".into(),
        )));
    }
    let email = validate_email(&req.email)?;
    if req.password.len() < 8 {
        return Err(ApiError(DomainError::Validation(
            "Kata sandi staf minimal 8 karakter.".into(),
        )));
    }
    let full_name = req.full_name.trim();
    if full_name.len() < 2 {
        return Err(ApiError(DomainError::Validation(
            "Nama staf minimal 2 karakter.".into(),
        )));
    }
    if state.db.get_account_by_email(&email).await?.is_some() {
        return Err(ApiError(DomainError::Conflict(
            "Email sudah terdaftar di sistem.".into(),
        )));
    }
    let role = match req.role.as_deref().map(|s| s.trim().to_ascii_uppercase()).as_deref() {
        Some("SUPERVISOR") => "SUPERVISOR".to_string(),
        _ => "CASHIER".to_string(),
    };
    let assigned_outlet_id = req
        .assigned_outlet_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);

    let now = now_unix();
    let rec = CloudAccountRecord {
        account_id: format!("acc_{}", ulid::Ulid::generate()),
        email,
        password_hash: Some(hash_password(&req.password)?),
        google_sub: None,
        full_name: full_name.to_string(),
        store_name: owner.store_name.clone(),
        business_mode: owner.business_mode.clone(),
        tenant_id: owner.tenant_id.clone(),
        role,
        assigned_outlet_id,
        edition_id: owner.edition_id.clone(),
        max_outlets: owner.max_outlets,
        max_devices: 2,
        admin_notes: String::new(),
        email_verified: true,
        is_disabled: false,
        last_login_at_unix: 0,
        created_at_unix: now,
        updated_at_unix: now,
    };
    state.db.create_cloud_account(&rec).await?;
    Ok(Json(json!({
        "ok": true,
        "staff": AuthAccountView::from(&rec),
    })))
}

#[derive(Debug, Deserialize)]
pub struct UpdateStaffRequest {
    #[serde(default)]
    pub full_name: Option<String>,
    #[serde(default)]
    pub role: Option<String>,
    #[serde(default)]
    pub assigned_outlet_id: Option<String>,
    #[serde(default)]
    pub is_disabled: Option<bool>,
    #[serde(default)]
    pub new_password: Option<String>,
}

pub async fn update_staff(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(account_id): Path<String>,
    Json(req): Json<UpdateStaffRequest>,
) -> ApiResult<Json<Value>> {
    let (_sess, owner) = authenticate_session(&state, &headers).await?;
    if !owner.role.eq_ignore_ascii_case("OWNER") {
        return Err(ApiError(DomainError::Forbidden(
            "Hanya Pemilik (OWNER) yang dapat mengubah akun staf.".into(),
        )));
    }
    let mut target = state
        .db
        .get_account_by_id(&account_id)
        .await?
        .ok_or_else(|| ApiError(DomainError::NotFound("Akun staf tidak ditemukan.".into())))?;
    if target.tenant_id != owner.tenant_id || target.role.eq_ignore_ascii_case("OWNER") {
        return Err(ApiError(DomainError::Forbidden(
            "Tidak dapat mengubah akun ini.".into(),
        )));
    }
    let now = now_unix();
    if let Some(name) = req.full_name.as_deref().map(str::trim).filter(|s| s.len() >= 2) {
        target.full_name = name.to_string();
    }
    if let Some(role) = req.role.as_deref() {
        target.role = if role.trim().eq_ignore_ascii_case("SUPERVISOR") {
            "SUPERVISOR".to_string()
        } else {
            "CASHIER".to_string()
        };
    }
    if let Some(outlet) = req.assigned_outlet_id.as_deref() {
        let trimmed = outlet.trim();
        target.assigned_outlet_id = if trimmed.is_empty() {
            None
        } else {
            Some(trimmed.to_string())
        };
    }
    if let Some(dis) = req.is_disabled {
        target.is_disabled = dis;
        if dis {
            state.db.revoke_all_sessions_for_account(&target.account_id, now).await?;
        }
    }
    target.updated_at_unix = now;
    state.db.admin_update_account(&target).await?;
    if let Some(pw) = req.new_password.as_deref().filter(|s| !s.is_empty()) {
        if pw.len() < 8 {
            return Err(ApiError(DomainError::Validation(
                "Kata sandi baru minimal 8 karakter.".into(),
            )));
        }
        let hash = hash_password(pw)?;
        state.db.update_account_password(&target.account_id, &hash, now).await?;
        state.db.revoke_all_sessions_for_account(&target.account_id, now).await?;
    }
    Ok(Json(json!({
        "ok": true,
        "staff": AuthAccountView::from(&target),
    })))
}

pub async fn delete_staff(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(account_id): Path<String>,
) -> ApiResult<Json<Value>> {
    let (_sess, owner) = authenticate_session(&state, &headers).await?;
    if !owner.role.eq_ignore_ascii_case("OWNER") {
        return Err(ApiError(DomainError::Forbidden(
            "Hanya Pemilik (OWNER) yang dapat menghapus akun staf.".into(),
        )));
    }
    let target = state
        .db
        .get_account_by_id(&account_id)
        .await?
        .ok_or_else(|| ApiError(DomainError::NotFound("Akun staf tidak ditemukan.".into())))?;
    if target.tenant_id != owner.tenant_id || target.role.eq_ignore_ascii_case("OWNER") {
        return Err(ApiError(DomainError::Forbidden(
            "Tidak dapat menghapus akun OWNER atau akun tenant lain.".into(),
        )));
    }
    state.db.delete_cloud_account_permanently(&account_id).await?;
    Ok(Json(json!({ "ok": true, "deleted_account_id": account_id })))
}

// ───────────────────────── Centralized Admin Console (`/v1/admin/cloud-accounts/*`) ─────────────────────────

#[derive(Debug, Deserialize)]
pub struct AdminListAccountsQuery {
    #[serde(default)]
    pub q: Option<String>,
    #[serde(default)]
    pub edition: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct AdminEnrichedAccount {
    #[serde(flatten)]
    pub account: CloudAccountRecord,
    pub active_sessions_count: i64,
    pub outlet_count: i64,
    pub license_tier: String,
    pub license_state: String,
    pub subscription_ends_at_unix: i64,
}

pub async fn admin_list_cloud_accounts_enriched(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<AdminListAccountsQuery>,
) -> ApiResult<Json<Value>> {
    require_admin(&state, &headers)?;
    let now = now_unix();
    let all = state.db.list_cloud_accounts().await?;
    let active_debug_otps = state.db.list_recent_debug_otps(now).await?;

    let search = q.q.as_deref().map(|s| s.trim().to_ascii_lowercase()).filter(|s| !s.is_empty());
    let edition_filter = q
        .edition
        .as_deref()
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty() && s != "all_editions");
    let status_filter = q
        .status
        .as_deref()
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty() && s != "all");

    let mut accounts = Vec::new();
    for acc in all {
        if let Some(ref s) = search {
            let hay = format!(
                "{} {} {} {} {}",
                acc.email, acc.full_name, acc.store_name, acc.tenant_id, acc.admin_notes
            )
            .to_ascii_lowercase();
            if !hay.contains(s) {
                continue;
            }
        }
        if let Some(ref ed) = edition_filter {
            if !acc.edition_id.eq_ignore_ascii_case(ed) {
                continue;
            }
        }
        if let Some(ref st) = status_filter {
            if st == "active" && acc.is_disabled {
                continue;
            }
            if st == "disabled" && !acc.is_disabled {
                continue;
            }
        }
        let active_sessions_count = state
            .db
            .count_active_sessions_for_account(&acc.account_id, now)
            .await
            .unwrap_or(0);
        let outlet_count = count_outlets_for_tenant(&state.db, &acc.tenant_id)
            .await
            .unwrap_or(0);
        let licenses = state
            .db
            .list_licenses_by_tenant(&acc.tenant_id)
            .await
            .unwrap_or_default();
        let (license_tier, license_state, subscription_ends_at_unix) =
            if let Some(lic) = licenses.first() {
                let eff = effective_state_for_record(lic, now);
                (
                    lic.tier.as_str().to_string(),
                    eff.as_str().to_string(),
                    lic.subscription_ends_at_unix,
                )
            } else {
                ("trial".to_string(), "UNLINKED".to_string(), 0)
            };

        accounts.push(AdminEnrichedAccount {
            account: acc,
            active_sessions_count,
            outlet_count,
            license_tier,
            license_state,
            subscription_ends_at_unix,
        });
    }

    Ok(Json(json!({
        "accounts": accounts,
        "active_debug_otps": active_debug_otps,
    })))
}

#[derive(Debug, Deserialize)]
pub struct AdminCreateAccountRequest {
    pub email: String,
    pub password: String,
    pub full_name: String,
    #[serde(default)]
    pub store_name: String,
    #[serde(default)]
    pub business_mode: Option<String>,
    #[serde(default)]
    pub edition_id: Option<String>,
    #[serde(default)]
    pub role: Option<String>,
    #[serde(default)]
    pub tenant_id: Option<String>,
    #[serde(default)]
    pub assigned_outlet_id: Option<String>,
    #[serde(default)]
    pub max_outlets: Option<i64>,
    #[serde(default)]
    pub max_devices: Option<i64>,
    #[serde(default)]
    pub admin_notes: Option<String>,
    #[serde(default)]
    pub grant_tier: Option<String>,
    #[serde(default)]
    pub grant_days: Option<i64>,
}

pub async fn admin_create_cloud_account(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<AdminCreateAccountRequest>,
) -> ApiResult<Json<Value>> {
    require_admin(&state, &headers)?;
    let ip = extract_client_ip(&headers);
    let now = now_unix();
    let email = validate_email(&req.email)?;
    if req.password.len() < 8 {
        return Err(ApiError(DomainError::Validation(
            "Kata sandi minimal 8 karakter.".into(),
        )));
    }
    let full_name = req.full_name.trim();
    if full_name.len() < 2 {
        return Err(ApiError(DomainError::Validation(
            "Nama lengkap minimal 2 karakter.".into(),
        )));
    }
    if state.db.get_account_by_email(&email).await?.is_some() {
        return Err(ApiError(DomainError::Conflict(
            "Email sudah terdaftar.".into(),
        )));
    }

    let business_mode = normalize_business_mode(req.business_mode.as_deref());
    let edition_id = normalize_edition_id(req.edition_id.as_deref(), &business_mode);
    let role = normalize_role(req.role.as_deref());
    let tenant_id = req
        .tenant_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .unwrap_or_else(|| format!("ten_{}", ulid::Ulid::generate()));
    let store_name = if req.store_name.trim().is_empty() {
        format!("Toko {full_name}")
    } else {
        req.store_name.trim().to_string()
    };

    let rec = CloudAccountRecord {
        account_id: format!("acc_{}", ulid::Ulid::generate()),
        email: email.clone(),
        password_hash: Some(hash_password(&req.password)?),
        google_sub: None,
        full_name: full_name.to_string(),
        store_name: store_name.clone(),
        business_mode,
        tenant_id: tenant_id.clone(),
        role,
        assigned_outlet_id: req
            .assigned_outlet_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string),
        edition_id,
        max_outlets: req.max_outlets.unwrap_or(3).clamp(1, 500),
        max_devices: req.max_devices.unwrap_or(5).clamp(1, 200),
        admin_notes: req.admin_notes.unwrap_or_default().trim().to_string(),
        email_verified: true,
        is_disabled: false,
        last_login_at_unix: 0,
        created_at_unix: now,
        updated_at_unix: now,
    };
    state.db.create_cloud_account(&rec).await?;

    let mut granted_license = None;
    if let Some(tier_raw) = req.grant_tier.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let tier = SubscriptionTier::from_str_checked(tier_raw)?;
        let days = req.grant_days.unwrap_or(30).clamp(1, 3650);
        let st = if tier == SubscriptionTier::Trial {
            LicenseState::Trial
        } else {
            LicenseState::Active
        };
        let lic = state
            .db
            .admin_grant_license(
                &tenant_id,
                &store_name,
                &format!("admin_grant_{}", rec.account_id),
                tier,
                st,
                days,
                now,
            )
            .await?;
        granted_license = Some(lic);
    }

    let _ = state
        .db
        .record_security_event(
            &format!("sec_{}", ulid::Ulid::generate()),
            "ADMIN_ACCOUNT_CREATED",
            "INFO",
            &ip,
            &rec.account_id,
            &format!("Admin membuat akun {} ({})", email, rec.edition_id),
            now,
        )
        .await;

    Ok(Json(json!({
        "ok": true,
        "account": rec,
        "granted_license": granted_license,
    })))
}

pub async fn admin_get_cloud_account_detail(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(account_id): Path<String>,
) -> ApiResult<Json<Value>> {
    require_admin(&state, &headers)?;
    let now = now_unix();
    let acc = state
        .db
        .get_account_by_id(&account_id)
        .await?
        .ok_or_else(|| ApiError(DomainError::NotFound("Akun tidak ditemukan.".into())))?;
    let sessions = state.db.list_active_sessions_for_account(&account_id, now).await?;
    let licenses = state.db.list_licenses_by_tenant(&acc.tenant_id).await?;
    let tenant_members = state.db.list_accounts_by_tenant(&acc.tenant_id).await?;
    let outlets = list_outlets_for_tenant_admin(&state.db, &acc.tenant_id).await?;

    Ok(Json(json!({
        "account": acc,
        "sessions": sessions,
        "licenses": licenses,
        "tenant_members": tenant_members,
        "outlets": outlets,
    })))
}

#[derive(Debug, Deserialize)]
pub struct AdminUpdateAccountRequest {
    #[serde(default)]
    pub full_name: Option<String>,
    #[serde(default)]
    pub store_name: Option<String>,
    #[serde(default)]
    pub business_mode: Option<String>,
    #[serde(default)]
    pub edition_id: Option<String>,
    #[serde(default)]
    pub role: Option<String>,
    #[serde(default)]
    pub assigned_outlet_id: Option<String>,
    #[serde(default)]
    pub max_outlets: Option<i64>,
    #[serde(default)]
    pub max_devices: Option<i64>,
    #[serde(default)]
    pub admin_notes: Option<String>,
    #[serde(default)]
    pub is_disabled: Option<bool>,
}

pub async fn admin_update_cloud_account(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(account_id): Path<String>,
    Json(req): Json<AdminUpdateAccountRequest>,
) -> ApiResult<Json<Value>> {
    require_admin(&state, &headers)?;
    let ip = extract_client_ip(&headers);
    let now = now_unix();
    let mut acc = state
        .db
        .get_account_by_id(&account_id)
        .await?
        .ok_or_else(|| ApiError(DomainError::NotFound("Akun tidak ditemukan.".into())))?;

    if let Some(v) = req.full_name.as_deref().map(str::trim).filter(|s| s.len() >= 2) {
        acc.full_name = v.to_string();
    }
    if let Some(v) = req.store_name.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        acc.store_name = v.to_string();
    }
    if let Some(v) = req.business_mode.as_deref() {
        acc.business_mode = normalize_business_mode(Some(v));
    }
    if let Some(v) = req.edition_id.as_deref() {
        acc.edition_id = normalize_edition_id(Some(v), &acc.business_mode);
    }
    if let Some(v) = req.role.as_deref() {
        acc.role = normalize_role(Some(v));
    }
    if let Some(v) = req.assigned_outlet_id.as_deref() {
        let t = v.trim();
        acc.assigned_outlet_id = if t.is_empty() { None } else { Some(t.to_string()) };
    }
    if let Some(v) = req.max_outlets {
        acc.max_outlets = v.clamp(1, 500);
    }
    if let Some(v) = req.max_devices {
        acc.max_devices = v.clamp(1, 200);
    }
    if let Some(v) = req.admin_notes {
        acc.admin_notes = v.trim().to_string();
    }
    if let Some(dis) = req.is_disabled {
        acc.is_disabled = dis;
        if dis {
            state.db.revoke_all_sessions_for_account(&account_id, now).await?;
        }
    }
    acc.updated_at_unix = now;
    state.db.admin_update_account(&acc).await?;

    let _ = state
        .db
        .record_security_event(
            &format!("sec_{}", ulid::Ulid::generate()),
            "ADMIN_ACCOUNT_UPDATED",
            "INFO",
            &ip,
            &account_id,
            &format!(
                "Admin memperbarui {} (role={}, ed={}, max_outlets={}, max_devices={})",
                acc.email, acc.role, acc.edition_id, acc.max_outlets, acc.max_devices
            ),
            now,
        )
        .await;

    Ok(Json(json!({ "ok": true, "account": acc })))
}

#[derive(Debug, Deserialize)]
pub struct AdminGrantLicenseRequest {
    pub tier: String,
    #[serde(default)]
    pub state: Option<String>,
    #[serde(default)]
    pub duration_days: Option<i64>,
    #[serde(default)]
    pub device_id: Option<String>,
}

pub async fn admin_grant_account_license(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(account_id): Path<String>,
    Json(req): Json<AdminGrantLicenseRequest>,
) -> ApiResult<Json<Value>> {
    require_admin(&state, &headers)?;
    let ip = extract_client_ip(&headers);
    let now = now_unix();
    let acc = state
        .db
        .get_account_by_id(&account_id)
        .await?
        .ok_or_else(|| ApiError(DomainError::NotFound("Akun tidak ditemukan.".into())))?;

    let tier = SubscriptionTier::from_str_checked(&req.tier)?;
    let lic_state = match req.state.as_deref() {
        Some(raw) if !raw.trim().is_empty() => LicenseState::from_str_checked(raw)?,
        _ => {
            if tier == SubscriptionTier::Trial {
                LicenseState::Trial
            } else {
                LicenseState::Active
            }
        }
    };
    let days = req.duration_days.unwrap_or(30).clamp(1, 3650);

    // Cari device_id target: parameter eksplisit > lisensi eksisting tenant > sesi aktif > fallback ID
    let target_device_id = if let Some(d) = req.device_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        d.to_string()
    } else if let Some(existing) = state.db.list_licenses_by_tenant(&acc.tenant_id).await?.into_iter().next() {
        existing.device_id
    } else if let Some(sess) = state.db.list_active_sessions_for_account(&account_id, now).await?.into_iter().next() {
        sess.device_id
    } else {
        format!("admin_grant_{}", acc.account_id)
    };

    let lic = state
        .db
        .admin_grant_license(
            &acc.tenant_id,
            &acc.store_name,
            &target_device_id,
            tier,
            lic_state,
            days,
            now,
        )
        .await?;

    let _ = state
        .db
        .record_security_event(
            &format!("sec_{}", ulid::Ulid::generate()),
            "ADMIN_LICENSE_GRANTED",
            "INFO",
            &ip,
            &target_device_id,
            &format!(
                "Admin set lisensi {} -> {} ({}) selama {} hari",
                acc.email,
                tier.as_str(),
                lic_state.as_str(),
                days
            ),
            now,
        )
        .await;

    Ok(Json(json!({ "ok": true, "license": lic })))
}

#[derive(Debug, Deserialize)]
pub struct AdminResetPasswordRequest {
    pub new_password: String,
}

pub async fn admin_reset_account_password(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(account_id): Path<String>,
    Json(req): Json<AdminResetPasswordRequest>,
) -> ApiResult<Json<Value>> {
    require_admin(&state, &headers)?;
    let ip = extract_client_ip(&headers);
    let now = now_unix();
    if req.new_password.len() < 8 {
        return Err(ApiError(DomainError::Validation(
            "Kata sandi baru minimal 8 karakter.".into(),
        )));
    }
    let acc = state
        .db
        .get_account_by_id(&account_id)
        .await?
        .ok_or_else(|| ApiError(DomainError::NotFound("Akun tidak ditemukan.".into())))?;
    let hash = hash_password(&req.new_password)?;
    state.db.update_account_password(&account_id, &hash, now).await?;
    state.db.revoke_all_sessions_for_account(&account_id, now).await?;

    let _ = state
        .db
        .record_security_event(
            &format!("sec_{}", ulid::Ulid::generate()),
            "ADMIN_PASSWORD_RESET",
            "MEDIUM",
            &ip,
            &account_id,
            &format!("Admin mereset password akun {} dan mencabut semua sesi", acc.email),
            now,
        )
        .await;

    Ok(Json(json!({ "ok": true, "account_id": account_id })))
}

pub async fn admin_revoke_single_session(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path((account_id, session_id)): Path<(String, String)>,
) -> ApiResult<Json<Value>> {
    require_admin(&state, &headers)?;
    state
        .db
        .revoke_session(&session_id, &account_id, now_unix())
        .await?;
    Ok(Json(json!({ "ok": true, "account_id": account_id, "session_id": session_id })))
}

pub async fn admin_delete_cloud_account(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(account_id): Path<String>,
) -> ApiResult<Json<Value>> {
    require_admin(&state, &headers)?;
    let ip = extract_client_ip(&headers);
    let now = now_unix();
    let acc = state
        .db
        .get_account_by_id(&account_id)
        .await?
        .ok_or_else(|| ApiError(DomainError::NotFound("Akun tidak ditemukan.".into())))?;
    state.db.delete_cloud_account_permanently(&account_id).await?;

    let _ = state
        .db
        .record_security_event(
            &format!("sec_{}", ulid::Ulid::generate()),
            "ADMIN_ACCOUNT_DELETED",
            "HIGH",
            &ip,
            &account_id,
            &format!("Admin menghapus permanen akun {}", acc.email),
            now,
        )
        .await;

    Ok(Json(json!({ "ok": true, "deleted_account_id": account_id })))
}

// ───────────────────────── Real-Time Executive Analytics (`/v1/admin/analytics/overview`) ─────────────────────────

macro_rules! fetch_rows_map {
    ($db:expr, $sql:expr, [$($bind:expr),*], |$row:ident| $map:expr) => {{
        match $db {
            crate::db::LicenseDb::Postgres(p) => {
                let rows = sqlx::query($sql)$(.bind($bind))*.fetch_all(p).await
                    .map_err(|e| ApiError(DomainError::Database(e.to_string())))?;
                rows.iter().map(|$row| $map).collect::<Vec<_>>()
            }
            crate::db::LicenseDb::Sqlite(p) => {
                let rows = sqlx::query($sql)$(.bind($bind))*.fetch_all(p).await
                    .map_err(|e| ApiError(DomainError::Database(e.to_string())))?;
                rows.iter().map(|$row| $map).collect::<Vec<_>>()
            }
        }
    }};
}

pub async fn admin_analytics_overview(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<Value>> {
    use sqlx::Row;
    require_admin(&state, &headers)?;
    let now = now_unix();
    let day_secs: i64 = 86_400;
    let since_7d = now - 7 * day_secs;
    let since_30d = now - 30 * day_secs;
    let today_start = now - (now.rem_euclid(day_secs));
    let series_days: i64 = 14;
    let series_start = today_start - (series_days - 1) * day_secs;

    // 1. Accounts & Editions & Roles
    let accounts = state.db.list_cloud_accounts().await?;
    let total_accounts = accounts.len() as i64;
    let mut active_accounts = 0i64;
    let mut disabled_accounts = 0i64;
    let mut by_edition: std::collections::BTreeMap<String, i64> = std::collections::BTreeMap::new();
    let mut by_role: std::collections::BTreeMap<String, i64> = std::collections::BTreeMap::new();
    let mut daily_new_accounts = vec![0i64; series_days as usize];

    for a in &accounts {
        if a.is_disabled {
            disabled_accounts += 1;
        } else {
            active_accounts += 1;
        }
        *by_edition.entry(a.edition_id.to_ascii_lowercase()).or_insert(0) += 1;
        *by_role.entry(a.role.to_ascii_uppercase()).or_insert(0) += 1;
        if a.created_at_unix >= series_start {
            let idx = ((a.created_at_unix - series_start) / day_secs).clamp(0, series_days - 1) as usize;
            daily_new_accounts[idx] += 1;
        }
    }

    // 2. Active sessions now
    let active_sessions_now = fetch_rows_map!(
        &state.db,
        "SELECT COUNT(*) AS c FROM cloud_sessions WHERE revoked_at_unix IS NULL AND expires_at_unix > $1",
        [now],
        |r| r.get::<i64, _>("c")
    )
    .into_iter()
    .next()
    .unwrap_or(0);

    // 3. Licenses breakdown (real from licenses table)
    let lic_rows = fetch_rows_map!(
        &state.db,
        "SELECT tier, state, subscription_ends_at_unix, grace_ends_at_unix FROM licenses",
        [],
        |r| (
            r.get::<String, _>("tier"),
            r.get::<String, _>("state"),
            r.get::<i64, _>("subscription_ends_at_unix"),
            r.get::<i64, _>("grace_ends_at_unix"),
        )
    );
    let (mut active_pro, mut active_bisnis, mut trial_active, mut expiring_7d, mut revoked_or_readonly) =
        (0i64, 0i64, 0i64, 0i64, 0i64);
    for (tier, st, sub_end, grace_end) in lic_rows {
        let is_revoked = st.eq_ignore_ascii_case("REVOKED");
        let is_paid_tier = tier.starts_with("pro_") || tier.starts_with("bisnis_");
        if is_revoked || now > grace_end {
            revoked_or_readonly += 1;
            continue;
        }
        if is_paid_tier && now <= sub_end {
            if tier.starts_with("bisnis_") {
                active_bisnis += 1;
            } else {
                active_pro += 1;
            }
            if sub_end <= now + 7 * day_secs {
                expiring_7d += 1;
            }
        } else if tier == "trial" && now <= sub_end {
            trial_active += 1;
        }
    }
    let active_paid_total = active_pro + active_bisnis;

    // 4. Billing Invoices & Revenue (real from billing_invoices)
    let inv_rows = fetch_rows_map!(
        &state.db,
        "SELECT status, payable_amount_idr, paid_at_unix, created_at_unix FROM billing_invoices",
        [],
        |r| (
            r.get::<String, _>("status"),
            r.get::<i64, _>("payable_amount_idr"),
            r.get::<Option<i64>, _>("paid_at_unix"),
            r.get::<i64, _>("created_at_unix"),
        )
    );
    let (mut total_paid_revenue_idr, mut revenue_30d_idr, mut paid_invoices_count, mut pending_invoices_count, mut pending_invoices_idr) =
        (0i64, 0i64, 0i64, 0i64, 0i64);
    let mut daily_revenue_idr = vec![0i64; series_days as usize];
    for (st, amt, paid_at, created_at) in inv_rows {
        if st.eq_ignore_ascii_case("PAID") {
            paid_invoices_count += 1;
            total_paid_revenue_idr += amt;
            let ts = paid_at.unwrap_or(created_at);
            if ts >= since_30d {
                revenue_30d_idr += amt;
            }
            if ts >= series_start {
                let idx = ((ts - series_start) / day_secs).clamp(0, series_days - 1) as usize;
                daily_revenue_idr[idx] += amt;
            }
        } else if st.eq_ignore_ascii_case("PENDING") {
            pending_invoices_count += 1;
            pending_invoices_idr += amt;
        }
    }

    // 5. Installations 14-day trend (real from app_installations)
    let install_rows = fetch_rows_map!(
        &state.db,
        "SELECT first_seen_unix FROM app_installations WHERE first_seen_unix >= $1",
        [series_start],
        |r| r.get::<i64, _>("first_seen_unix")
    );
    let mut daily_new_installs = vec![0i64; series_days as usize];
    for ts in install_rows {
        let idx = ((ts - series_start) / day_secs).clamp(0, series_days - 1) as usize;
        daily_new_installs[idx] += 1;
    }

    // 6. GO UMKM Ecosystem Metrics (real from umkm_outlets & umkm_ledger_entries)
    let total_umkm_outlets = fetch_rows_map!(
        &state.db,
        "SELECT COUNT(*) AS c FROM umkm_outlets",
        [],
        |r| r.get::<i64, _>("c")
    )
    .into_iter()
    .next()
    .unwrap_or(0);

    let umkm_rows = fetch_rows_map!(
        &state.db,
        "SELECT occurred_at_unix, payload_json FROM umkm_ledger_entries WHERE is_voided = 0",
        [],
        |r| (r.get::<i64, _>("occurred_at_unix"), r.get::<String, _>("payload_json"))
    );
    let total_umkm_entries = umkm_rows.len() as i64;
    let (mut umkm_entries_7d, mut umkm_total_net_profit_idr, mut umkm_total_volume_idr) = (0i64, 0i64, 0i64);
    let mut daily_umkm_tx = vec![0i64; series_days as usize];
    for (ts, payload) in umkm_rows {
        if ts >= since_7d {
            umkm_entries_7d += 1;
        }
        if ts >= series_start {
            let idx = ((ts - series_start) / day_secs).clamp(0, series_days - 1) as usize;
            daily_umkm_tx[idx] += 1;
        }
        if let Ok(v) = serde_json::from_str::<Value>(&payload) {
            umkm_total_net_profit_idr += v.get("netProfit").and_then(Value::as_i64).unwrap_or(0);
            umkm_total_volume_idr += v.get("inflowAmount").and_then(Value::as_i64).unwrap_or(0);
        }
    }

    // 7. Security events 7d (real from security_events)
    let sec_rows = fetch_rows_map!(
        &state.db,
        "SELECT severity FROM security_events WHERE created_at_unix >= $1",
        [since_7d],
        |r| r.get::<String, _>("severity")
    );
    let security_events_7d = sec_rows.len() as i64;
    let security_high_7d = sec_rows
        .iter()
        .filter(|s| s.eq_ignore_ascii_case("HIGH"))
        .count() as i64;

    // Build 14-day series
    let mut daily_series = Vec::with_capacity(series_days as usize);
    for i in 0..(series_days as usize) {
        let day_unix = series_start + (i as i64) * day_secs;
        daily_series.push(json!({
            "day_unix": day_unix,
            "new_installs": daily_new_installs[i],
            "new_accounts": daily_new_accounts[i],
            "paid_revenue_idr": daily_revenue_idr[i],
            "umkm_tx_count": daily_umkm_tx[i],
        }));
    }

    let conversion_rate_pct = if total_accounts > 0 {
        ((active_paid_total as f64 / total_accounts as f64) * 1000.0).round() / 10.0
    } else {
        0.0
    };

    Ok(Json(json!({
        "generated_at_unix": now,
        "revenue": {
            "total_paid_idr": total_paid_revenue_idr,
            "revenue_30d_idr": revenue_30d_idr,
            "paid_invoices_count": paid_invoices_count,
            "pending_invoices_count": pending_invoices_count,
            "pending_invoices_idr": pending_invoices_idr,
        },
        "accounts": {
            "total": total_accounts,
            "active": active_accounts,
            "disabled": disabled_accounts,
            "active_sessions_now": active_sessions_now,
            "by_edition": by_edition,
            "by_role": by_role,
        },
        "licenses": {
            "active_paid_total": active_paid_total,
            "active_pro": active_pro,
            "active_bisnis": active_bisnis,
            "trial_active": trial_active,
            "expiring_7d": expiring_7d,
            "revoked_or_readonly": revoked_or_readonly,
            "conversion_rate_pct": conversion_rate_pct,
        },
        "umkm": {
            "total_outlets": total_umkm_outlets,
            "total_entries": total_umkm_entries,
            "entries_7d": umkm_entries_7d,
            "total_net_profit_idr": umkm_total_net_profit_idr,
            "total_volume_idr": umkm_total_volume_idr,
        },
        "security": {
            "events_7d": security_events_7d,
            "high_7d": security_high_7d,
        },
        "daily_series": daily_series,
    })))
}

