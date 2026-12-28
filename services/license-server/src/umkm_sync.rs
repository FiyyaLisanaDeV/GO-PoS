//! GO UMKM — Multi-Merchant & Multi-HP sync (append-only idempotent ledger).
//!
//! Prinsip: saldo TIDAK pernah ditimpa. Setiap HP mengirim entri ledger ber-ID ULID
//! (`entry_id` UNIQUE, `ON CONFLICT DO NOTHING`). Server memberi `server_seq` monoton
//! sehingga semua HP menurunkan state yang identik. Semua data terisolasi per `tenant_id`
//! dan menegakkan role (`OWNER` / `SUPERVISOR` / `CASHIER` + `assigned_outlet_id`) serta
//! kuota `max_outlets`.

use crate::{
    auth::authenticate_session,
    auth_db::CloudAccountRecord,
    db::LicenseDb,
    now_unix, ApiError, ApiResult, AppState,
};
use axum::{
    extract::{Path, Query, State},
    http::HeaderMap,
    Json,
};
use pos_core::DomainError;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::Row;

const MAX_ENTRIES_PER_PUSH: usize = 500;
const MAX_PAYLOAD_BYTES: usize = 16 * 1024;
const MAX_PULL_ENTRIES: i64 = 1000;
pub const MAX_PROOF_DATA_URL_CHARS: usize = 350_000;

const DDL_OUTLETS: &str = r#"
CREATE TABLE IF NOT EXISTS umkm_outlets (
    outlet_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    name TEXT NOT NULL,
    config_json TEXT NOT NULL,
    config_version BIGINT NOT NULL,
    created_at_unix BIGINT NOT NULL,
    updated_at_unix BIGINT NOT NULL
)"#;

const DDL_LEDGER_PG: &str = r#"
CREATE TABLE IF NOT EXISTS umkm_ledger_entries (
    server_seq BIGSERIAL PRIMARY KEY,
    entry_id TEXT NOT NULL UNIQUE,
    outlet_id TEXT NOT NULL,
    tenant_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    shift_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    occurred_at_unix BIGINT NOT NULL,
    payload_json TEXT NOT NULL,
    is_voided BIGINT NOT NULL DEFAULT 0,
    voided_at_unix BIGINT,
    created_at_unix BIGINT NOT NULL
)"#;

const DDL_LEDGER_SQLITE: &str = r#"
CREATE TABLE IF NOT EXISTS umkm_ledger_entries (
    server_seq INTEGER PRIMARY KEY AUTOINCREMENT,
    entry_id TEXT NOT NULL UNIQUE,
    outlet_id TEXT NOT NULL,
    tenant_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    shift_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    occurred_at_unix BIGINT NOT NULL,
    payload_json TEXT NOT NULL,
    is_voided BIGINT NOT NULL DEFAULT 0,
    voided_at_unix BIGINT,
    created_at_unix BIGINT NOT NULL
)"#;

const DDL_SHIFTS: &str = r#"
CREATE TABLE IF NOT EXISTS umkm_shifts (
    shift_id TEXT PRIMARY KEY,
    outlet_id TEXT NOT NULL,
    tenant_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    opened_at_unix BIGINT NOT NULL,
    closed_at_unix BIGINT,
    data_json TEXT NOT NULL,
    updated_at_unix BIGINT NOT NULL
)"#;

const DDL_PROOFS: &str = r#"
CREATE TABLE IF NOT EXISTS umkm_proof_photos (
    proof_id TEXT PRIMARY KEY,
    outlet_id TEXT NOT NULL,
    tenant_id TEXT NOT NULL,
    entry_id TEXT NOT NULL,
    data_url TEXT NOT NULL,
    created_at_unix BIGINT NOT NULL
)"#;

const DDL_INDEXES: [&str; 3] = [
    "CREATE INDEX IF NOT EXISTS idx_umkm_ledger_outlet_seq ON umkm_ledger_entries (outlet_id, server_seq)",
    "CREATE INDEX IF NOT EXISTS idx_umkm_shifts_outlet ON umkm_shifts (outlet_id, updated_at_unix)",
    "CREATE INDEX IF NOT EXISTS idx_umkm_outlets_tenant ON umkm_outlets (tenant_id)",
];

fn dberr(e: sqlx::Error) -> ApiError {
    ApiError(DomainError::Database(e.to_string()))
}

fn bad(msg: &str) -> ApiError {
    ApiError(DomainError::Validation(msg.to_string()))
}

macro_rules! exec {
    ($db:expr, $sql:expr $(, $bind:expr)*) => {{
        match $db {
            LicenseDb::Postgres(p) => sqlx::query($sql)$(.bind($bind))*
                .execute(p).await.map_err(dberr)?.rows_affected(),
            LicenseDb::Sqlite(p) => sqlx::query($sql)$(.bind($bind))*
                .execute(p).await.map_err(dberr)?.rows_affected(),
        }
    }};
}

macro_rules! fetch_map {
    ($db:expr, $sql:expr, [$($bind:expr),*], |$row:ident| $map:expr) => {{
        match $db {
            LicenseDb::Postgres(p) => {
                let rows = sqlx::query($sql)$(.bind($bind))*.fetch_all(p).await.map_err(dberr)?;
                rows.iter().map(|$row| $map).collect::<Vec<_>>()
            }
            LicenseDb::Sqlite(p) => {
                let rows = sqlx::query($sql)$(.bind($bind))*.fetch_all(p).await.map_err(dberr)?;
                rows.iter().map(|$row| $map).collect::<Vec<_>>()
            }
        }
    }};
}

pub async fn init_umkm_tables(db: &LicenseDb) -> Result<(), DomainError> {
    let ledger = match db {
        LicenseDb::Postgres(_) => DDL_LEDGER_PG,
        LicenseDb::Sqlite(_) => DDL_LEDGER_SQLITE,
    };
    for ddl in [DDL_OUTLETS, ledger, DDL_SHIFTS, DDL_PROOFS]
        .into_iter()
        .chain(DDL_INDEXES)
    {
        let r: Result<(), sqlx::Error> = match db {
            LicenseDb::Postgres(p) => sqlx::query(ddl).execute(p).await.map(|_| ()),
            LicenseDb::Sqlite(p) => sqlx::query(ddl).execute(p).await.map(|_| ()),
        };
        r.map_err(|e| DomainError::Database(e.to_string()))?;
    }
    Ok(())
}

async fn outlet_tenant(db: &LicenseDb, outlet_id: &str) -> ApiResult<Option<String>> {
    let rows = fetch_map!(
        db,
        "SELECT tenant_id FROM umkm_outlets WHERE outlet_id = $1",
        [outlet_id.to_string()],
        |r| r.get::<String, _>("tenant_id")
    );
    Ok(rows.into_iter().next())
}

fn check_outlet_role_access(account: &CloudAccountRecord, outlet_id: &str) -> ApiResult<()> {
    if account.role.eq_ignore_ascii_case("CASHIER") {
        if let Some(assigned) = account.assigned_outlet_id.as_deref().filter(|s| !s.is_empty()) {
            if assigned != outlet_id {
                return Err(ApiError(DomainError::Forbidden(
                    "Akun kasir hanya diizinkan mengakses merchant yang ditugaskan.".into(),
                )));
            }
        }
    }
    Ok(())
}

async fn require_outlet(db: &LicenseDb, account: &CloudAccountRecord, outlet_id: &str) -> ApiResult<()> {
    match outlet_tenant(db, outlet_id).await? {
        None => Err(ApiError(DomainError::NotFound("Merchant/outlet tidak ditemukan.".into()))),
        Some(t) if t != account.tenant_id => Err(ApiError(DomainError::Forbidden(
            "Outlet ini milik akun lain.".into(),
        ))),
        Some(_) => check_outlet_role_access(account, outlet_id),
    }
}

/// Helper untuk Centralized Admin Console (`/admin`): ringkasan outlet UMKM per tenant.
#[derive(Debug, Serialize)]
pub struct AdminOutletSummary {
    pub outlet_id: String,
    pub name: String,
    pub config_version: i64,
    pub entry_count: i64,
    pub updated_at_unix: i64,
}

pub async fn list_outlets_for_tenant_admin(
    db: &LicenseDb,
    tenant_id: &str,
) -> ApiResult<Vec<AdminOutletSummary>> {
    let outlets = fetch_map!(
        db,
        "SELECT outlet_id, name, config_version, updated_at_unix FROM umkm_outlets WHERE tenant_id = $1 ORDER BY created_at_unix ASC",
        [tenant_id.to_string()],
        |r| (
            r.get::<String, _>("outlet_id"),
            r.get::<String, _>("name"),
            r.get::<i64, _>("config_version"),
            r.get::<i64, _>("updated_at_unix"),
        )
    );
    let mut result = Vec::with_capacity(outlets.len());
    for (outlet_id, name, config_version, updated_at_unix) in outlets {
        let count = fetch_map!(
            db,
            "SELECT COUNT(*) AS c FROM umkm_ledger_entries WHERE outlet_id = $1",
            [outlet_id.clone()],
            |r| r.get::<i64, _>("c")
        )
        .into_iter()
        .next()
        .unwrap_or(0);
        result.push(AdminOutletSummary {
            outlet_id,
            name,
            config_version,
            entry_count: count,
            updated_at_unix,
        });
    }
    Ok(result)
}

pub async fn count_outlets_for_tenant(db: &LicenseDb, tenant_id: &str) -> ApiResult<i64> {
    let c = fetch_map!(
        db,
        "SELECT COUNT(*) AS c FROM umkm_outlets WHERE tenant_id = $1",
        [tenant_id.to_string()],
        |r| r.get::<i64, _>("c")
    )
    .into_iter()
    .next()
    .unwrap_or(0);
    Ok(c)
}

// ───────────────────────── Outlets ─────────────────────────

#[derive(Debug, Deserialize)]
pub struct CreateOutletRequest {
    #[serde(default)]
    pub outlet_id: Option<String>,
    pub name: String,
    #[serde(default)]
    pub config: Option<Value>,
}

#[derive(Debug, Serialize)]
pub struct OutletView {
    pub outlet_id: String,
    pub name: String,
    pub config_version: i64,
    pub updated_at_unix: i64,
}

fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

pub async fn create_outlet(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<CreateOutletRequest>,
) -> ApiResult<Json<OutletView>> {
    let (_sess, account) = authenticate_session(&state, &headers).await?;
    if account.role.eq_ignore_ascii_case("CASHIER") {
        return Err(ApiError(DomainError::Forbidden(
            "Hanya Pemilik (OWNER) atau Supervisor yang dapat menambah merchant baru.".into(),
        )));
    }
    let name = req.name.trim();
    if name.is_empty() || name.len() > 80 {
        return Err(bad("Nama merchant wajib diisi (maks 80 karakter)."));
    }
    let outlet_id = match req.outlet_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(id) if valid_id(id) => id.to_string(),
        Some(_) => return Err(bad("outlet_id tidak valid.")),
        None => format!("out_{}", ulid::Ulid::generate()),
    };
    if let Some(t) = outlet_tenant(&state.db, &outlet_id).await? {
        if t != account.tenant_id {
            return Err(ApiError(DomainError::Forbidden("Outlet ini milik akun lain.".into())));
        }
        let rows = fetch_map!(
            &state.db,
            "SELECT name, config_version, updated_at_unix FROM umkm_outlets WHERE outlet_id = $1",
            [outlet_id.clone()],
            |r| (
                r.get::<String, _>("name"),
                r.get::<i64, _>("config_version"),
                r.get::<i64, _>("updated_at_unix")
            )
        );
        let (n, v, u) = rows.into_iter().next().unwrap_or((name.to_string(), 0, 0));
        return Ok(Json(OutletView {
            outlet_id,
            name: n,
            config_version: v,
            updated_at_unix: u,
        }));
    }
    let existing_count = count_outlets_for_tenant(&state.db, &account.tenant_id).await?;
    if existing_count >= account.max_outlets.max(1) {
        return Err(ApiError(DomainError::Forbidden(format!(
            "Kuota maksimal merchant ({}) telah tercapai. Hubungi admin untuk menambah kuota.",
            account.max_outlets
        ))));
    }
    let now = now_unix();
    let cfg = req.config.unwrap_or_else(|| json!({}));
    exec!(
        &state.db,
        "INSERT INTO umkm_outlets (outlet_id, tenant_id, name, config_json, config_version, created_at_unix, updated_at_unix) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (outlet_id) DO NOTHING",
        outlet_id.clone(),
        account.tenant_id.clone(),
        name.to_string(),
        cfg.to_string(),
        0i64,
        now,
        now
    );
    Ok(Json(OutletView {
        outlet_id,
        name: name.to_string(),
        config_version: 0,
        updated_at_unix: now,
    }))
}

pub async fn list_outlets(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<Value>> {
    let (_sess, account) = authenticate_session(&state, &headers).await?;
    let mut outlets = fetch_map!(
        &state.db,
        "SELECT outlet_id, name, config_version, updated_at_unix FROM umkm_outlets WHERE tenant_id = $1 ORDER BY created_at_unix ASC",
        [account.tenant_id.clone()],
        |r| OutletView {
            outlet_id: r.get("outlet_id"),
            name: r.get("name"),
            config_version: r.get("config_version"),
            updated_at_unix: r.get("updated_at_unix"),
        }
    );
    if account.role.eq_ignore_ascii_case("CASHIER") {
        if let Some(assigned) = account.assigned_outlet_id.as_deref().filter(|s| !s.is_empty()) {
            outlets.retain(|o| o.outlet_id == assigned);
        }
    }
    Ok(Json(json!({
        "outlets": outlets,
        "max_outlets": account.max_outlets,
    })))
}

// ───────────────────────── Push ─────────────────────────

#[derive(Debug, Deserialize)]
pub struct PushEntry {
    pub entry_id: String,
    #[serde(default)]
    pub shift_id: String,
    pub kind: String,
    pub occurred_at_unix: i64,
    pub payload: Value,
}

#[derive(Debug, Deserialize)]
pub struct PushShift {
    pub shift_id: String,
    pub opened_at_unix: i64,
    #[serde(default)]
    pub closed_at_unix: Option<i64>,
    pub updated_at_unix: i64,
    pub data: Value,
}

#[derive(Debug, Deserialize)]
pub struct PushConfig {
    pub config_version: i64,
    pub config: Value,
    #[serde(default)]
    pub name: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct PushRequest {
    pub outlet_id: String,
    #[serde(default)]
    pub device_id: String,
    #[serde(default)]
    pub entries: Vec<PushEntry>,
    #[serde(default)]
    pub voids: Vec<String>,
    #[serde(default)]
    pub shifts: Vec<PushShift>,
    #[serde(default)]
    pub config: Option<PushConfig>,
}

pub async fn sync_push(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<PushRequest>,
) -> ApiResult<Json<Value>> {
    let (_sess, account) = authenticate_session(&state, &headers).await?;
    require_outlet(&state.db, &account, &req.outlet_id).await?;
    if req.entries.len() > MAX_ENTRIES_PER_PUSH {
        return Err(bad("Terlalu banyak entri dalam satu push (maks 500)."));
    }
    let now = now_unix();
    let device_id: String = req.device_id.chars().take(64).collect();
    let mut accepted = 0u64;
    let mut duplicates = 0u64;

    for e in &req.entries {
        if !valid_id(&e.entry_id) {
            return Err(bad("entry_id tidak valid."));
        }
        let payload = e.payload.to_string();
        if payload.len() > MAX_PAYLOAD_BYTES {
            return Err(bad("Payload entri terlalu besar."));
        }
        let n = exec!(
            &state.db,
            "INSERT INTO umkm_ledger_entries (entry_id, outlet_id, tenant_id, device_id, shift_id, kind, occurred_at_unix, payload_json, is_voided, created_at_unix) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,0,$9) ON CONFLICT (entry_id) DO NOTHING",
            e.entry_id.clone(),
            req.outlet_id.clone(),
            account.tenant_id.clone(),
            device_id.clone(),
            e.shift_id.chars().take(64).collect::<String>(),
            e.kind.chars().take(40).collect::<String>(),
            e.occurred_at_unix,
            payload,
            now
        );
        if n > 0 {
            accepted += 1;
        } else {
            duplicates += 1;
        }
    }

    for id in &req.voids {
        exec!(
            &state.db,
            "UPDATE umkm_ledger_entries SET is_voided = 1, voided_at_unix = $1 WHERE entry_id = $2 AND outlet_id = $3 AND tenant_id = $4 AND is_voided = 0",
            now,
            id.clone(),
            req.outlet_id.clone(),
            account.tenant_id.clone()
        );
    }

    for s in &req.shifts {
        if !valid_id(&s.shift_id) {
            return Err(bad("shift_id tidak valid."));
        }
        exec!(
            &state.db,
            "INSERT INTO umkm_shifts (shift_id, outlet_id, tenant_id, device_id, opened_at_unix, closed_at_unix, data_json, updated_at_unix) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (shift_id) DO UPDATE SET closed_at_unix = excluded.closed_at_unix, data_json = excluded.data_json, updated_at_unix = excluded.updated_at_unix WHERE excluded.updated_at_unix >= umkm_shifts.updated_at_unix AND umkm_shifts.tenant_id = excluded.tenant_id",
            s.shift_id.clone(),
            req.outlet_id.clone(),
            account.tenant_id.clone(),
            device_id.clone(),
            s.opened_at_unix,
            s.closed_at_unix,
            s.data.to_string(),
            s.updated_at_unix
        );
    }

    let mut config_applied = false;
    if let Some(cfg) = &req.config {
        let json_str = cfg.config.to_string();
        if json_str.len() > 64 * 1024 {
            return Err(bad("Konfigurasi merchant terlalu besar."));
        }
        let name = cfg
            .name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty() && s.len() <= 80);
        let n = exec!(
            &state.db,
            "UPDATE umkm_outlets SET config_json = $1, config_version = $2, updated_at_unix = $3 WHERE outlet_id = $4 AND tenant_id = $5 AND config_version < $2",
            json_str,
            cfg.config_version,
            now,
            req.outlet_id.clone(),
            account.tenant_id.clone()
        );
        config_applied = n > 0;
        if config_applied {
            if let Some(nm) = name {
                exec!(
                    &state.db,
                    "UPDATE umkm_outlets SET name = $1 WHERE outlet_id = $2 AND tenant_id = $3",
                    nm.to_string(),
                    req.outlet_id.clone(),
                    account.tenant_id.clone()
                );
            }
        }
    }

    let max_seq = fetch_map!(
        &state.db,
        "SELECT COALESCE(MAX(server_seq), 0) AS m FROM umkm_ledger_entries WHERE outlet_id = $1",
        [req.outlet_id.clone()],
        |r| r.get::<i64, _>("m")
    )
    .into_iter()
    .next()
    .unwrap_or(0);

    Ok(Json(json!({
        "accepted": accepted,
        "duplicates": duplicates,
        "config_applied": config_applied,
        "max_seq": max_seq,
        "server_time_unix": now,
    })))
}

// ───────────────────────── Pull ─────────────────────────

#[derive(Debug, Deserialize)]
pub struct PullQuery {
    pub outlet_id: String,
    #[serde(default)]
    pub since_seq: i64,
    #[serde(default)]
    pub since_unix: i64,
}

pub async fn sync_pull(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<PullQuery>,
) -> ApiResult<Json<Value>> {
    let (_sess, account) = authenticate_session(&state, &headers).await?;
    require_outlet(&state.db, &account, &q.outlet_id).await?;
    let now = now_unix();

    let entries = fetch_map!(
        &state.db,
        "SELECT server_seq, entry_id, device_id, shift_id, kind, occurred_at_unix, payload_json FROM umkm_ledger_entries WHERE outlet_id = $1 AND server_seq > $2 ORDER BY server_seq ASC LIMIT $3",
        [q.outlet_id.clone(), q.since_seq, MAX_PULL_ENTRIES + 1],
        |r| (
            r.get::<i64, _>("server_seq"),
            r.get::<String, _>("entry_id"),
            r.get::<String, _>("device_id"),
            r.get::<String, _>("shift_id"),
            r.get::<String, _>("kind"),
            r.get::<i64, _>("occurred_at_unix"),
            r.get::<String, _>("payload_json"),
        )
    );
    let has_more = entries.len() as i64 > MAX_PULL_ENTRIES;
    let entries: Vec<_> = entries.into_iter().take(MAX_PULL_ENTRIES as usize).collect();
    let max_seq = entries.last().map(|e| e.0).unwrap_or(q.since_seq);
    let entries_json: Vec<Value> = entries
        .into_iter()
        .map(|(seq, id, dev, shift, kind, at, payload)| {
            json!({
                "server_seq": seq,
                "entry_id": id,
                "outlet_id": q.outlet_id,
                "device_id": dev,
                "shift_id": shift,
                "kind": kind,
                "occurred_at_unix": at,
                "payload": serde_json::from_str::<Value>(&payload).unwrap_or(Value::Null),
            })
        })
        .collect();

    let voided = fetch_map!(
        &state.db,
        "SELECT entry_id FROM umkm_ledger_entries WHERE outlet_id = $1 AND is_voided = 1 AND voided_at_unix >= $2",
        [q.outlet_id.clone(), q.since_unix],
        |r| r.get::<String, _>("entry_id")
    );

    let shifts = fetch_map!(
        &state.db,
        "SELECT shift_id, device_id, opened_at_unix, closed_at_unix, data_json, updated_at_unix FROM umkm_shifts WHERE outlet_id = $1 AND updated_at_unix >= $2 ORDER BY opened_at_unix ASC",
        [q.outlet_id.clone(), q.since_unix],
        |r| json!({
            "shift_id": r.get::<String, _>("shift_id"),
            "device_id": r.get::<String, _>("device_id"),
            "opened_at_unix": r.get::<i64, _>("opened_at_unix"),
            "closed_at_unix": r.get::<Option<i64>, _>("closed_at_unix"),
            "updated_at_unix": r.get::<i64, _>("updated_at_unix"),
            "data": serde_json::from_str::<Value>(&r.get::<String, _>("data_json")).unwrap_or(Value::Null),
        })
    );

    let outlet = fetch_map!(
        &state.db,
        "SELECT name, config_json, config_version FROM umkm_outlets WHERE outlet_id = $1",
        [q.outlet_id.clone()],
        |r| json!({
            "name": r.get::<String, _>("name"),
            "config_version": r.get::<i64, _>("config_version"),
            "config": serde_json::from_str::<Value>(&r.get::<String, _>("config_json")).unwrap_or(Value::Null),
        })
    )
    .into_iter()
    .next()
    .unwrap_or(Value::Null);

    Ok(Json(json!({
        "entries": entries_json,
        "voided_entry_ids": voided,
        "shifts": shifts,
        "outlet": outlet,
        "max_seq": max_seq,
        "has_more": has_more,
        "server_time_unix": now,
    })))
}

// ───────────────────────── Owner summary (semua merchant) ─────────────────────────

#[derive(Debug, Deserialize)]
pub struct SummaryQuery {
    #[serde(default)]
    pub since_unix: i64,
}

pub async fn multi_outlet_summary(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<SummaryQuery>,
) -> ApiResult<Json<Value>> {
    let (_sess, account) = authenticate_session(&state, &headers).await?;
    if account.role.eq_ignore_ascii_case("CASHIER") {
        return Err(ApiError(DomainError::Forbidden(
            "Rekap gabungan semua merchant hanya untuk Pemilik atau Supervisor.".into(),
        )));
    }
    let outlets = fetch_map!(
        &state.db,
        "SELECT outlet_id, name FROM umkm_outlets WHERE tenant_id = $1 ORDER BY created_at_unix ASC",
        [account.tenant_id.clone()],
        |r| (r.get::<String, _>("outlet_id"), r.get::<String, _>("name"))
    );
    let mut out = Vec::new();
    let (mut total_profit, mut total_inflow, mut total_outflow, mut total_tx) = (0i64, 0i64, 0i64, 0i64);
    for (outlet_id, name) in outlets {
        let rows = fetch_map!(
            &state.db,
            "SELECT payload_json FROM umkm_ledger_entries WHERE outlet_id = $1 AND is_voided = 0 AND occurred_at_unix >= $2",
            [outlet_id.clone(), q.since_unix],
            |r| r.get::<String, _>("payload_json")
        );
        let (mut profit, mut inflow, mut outflow) = (0i64, 0i64, 0i64);
        for p in &rows {
            if let Ok(v) = serde_json::from_str::<Value>(p) {
                profit += v.get("netProfit").and_then(Value::as_i64).unwrap_or(0);
                inflow += v.get("inflowAmount").and_then(Value::as_i64).unwrap_or(0);
                outflow += v.get("outflowAmount").and_then(Value::as_i64).unwrap_or(0);
            }
        }
        total_profit += profit;
        total_inflow += inflow;
        total_outflow += outflow;
        total_tx += rows.len() as i64;
        out.push(json!({
            "outlet_id": outlet_id,
            "name": name,
            "entry_count": rows.len(),
            "net_profit": profit,
            "gross_inflow": inflow,
            "gross_outflow": outflow,
        }));
    }
    Ok(Json(json!({
        "outlets": out,
        "total_net_profit": total_profit,
        "total_gross_inflow": total_inflow,
        "total_gross_outflow": total_outflow,
        "total_entries": total_tx,
        "since_unix": q.since_unix,
    })))
}

// ───────────────────────── Proof photos ─────────────────────────

#[derive(Debug, Deserialize)]
pub struct UploadProofRequest {
    pub outlet_id: String,
    pub entry_id: String,
    #[serde(default)]
    pub proof_id: Option<String>,
    pub data_url: String,
}

pub async fn upload_proof(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<UploadProofRequest>,
) -> ApiResult<Json<Value>> {
    let (_sess, account) = authenticate_session(&state, &headers).await?;
    require_outlet(&state.db, &account, &req.outlet_id).await?;
    if !valid_id(&req.entry_id) {
        return Err(bad("entry_id tidak valid."));
    }
    if !req.data_url.starts_with("data:image/") {
        return Err(bad("Bukti harus berupa gambar (data URL)."));
    }
    if req.data_url.len() > MAX_PROOF_DATA_URL_CHARS {
        return Err(bad("Ukuran foto bukti terlalu besar (maks ~350 KB)."));
    }
    let proof_id = match req.proof_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(id) if valid_id(id) => id.to_string(),
        Some(_) => return Err(bad("proof_id tidak valid.")),
        None => format!("prf_{}", ulid::Ulid::generate()),
    };
    if let Some(t) = fetch_map!(
        &state.db,
        "SELECT tenant_id FROM umkm_proof_photos WHERE proof_id = $1",
        [proof_id.clone()],
        |r| r.get::<String, _>("tenant_id")
    )
    .into_iter()
    .next()
    {
        if t != account.tenant_id {
            return Err(ApiError(DomainError::Forbidden("Bukti ini milik akun lain.".into())));
        }
        return Ok(Json(json!({ "proof_id": proof_id, "duplicate": true })));
    }
    exec!(
        &state.db,
        "INSERT INTO umkm_proof_photos (proof_id, outlet_id, tenant_id, entry_id, data_url, created_at_unix) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (proof_id) DO NOTHING",
        proof_id.clone(),
        req.outlet_id.clone(),
        account.tenant_id.clone(),
        req.entry_id.clone(),
        req.data_url.clone(),
        now_unix()
    );
    Ok(Json(json!({ "proof_id": proof_id, "duplicate": false })))
}

pub async fn get_proof(
    State(state): State<AppState>,
    headers: HeaderMap,
    Path(proof_id): Path<String>,
) -> ApiResult<Json<Value>> {
    let (_sess, account) = authenticate_session(&state, &headers).await?;
    let row = fetch_map!(
        &state.db,
        "SELECT tenant_id, entry_id, outlet_id, data_url FROM umkm_proof_photos WHERE proof_id = $1",
        [proof_id.clone()],
        |r| (
            r.get::<String, _>("tenant_id"),
            r.get::<String, _>("entry_id"),
            r.get::<String, _>("outlet_id"),
            r.get::<String, _>("data_url"),
        )
    )
    .into_iter()
    .next();
    match row {
        None => Err(ApiError(DomainError::NotFound("Foto bukti tidak ditemukan.".into()))),
        Some((t, ..)) if t != account.tenant_id => {
            Err(ApiError(DomainError::Forbidden("Bukti ini milik akun lain.".into())))
        }
        Some((_, entry_id, outlet_id, data_url)) => {
            check_outlet_role_access(&account, &outlet_id)?;
            Ok(Json(json!({
                "proof_id": proof_id,
                "entry_id": entry_id,
                "outlet_id": outlet_id,
                "data_url": data_url,
            })))
        }
    }
}
