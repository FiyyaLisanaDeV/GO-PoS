use pos_core::{
    license::{
        LicenseState, SubscriptionTier, GRACE_PERIOD_DURATION_SECS, TRIAL_DURATION_SECS,
    },
    DomainError, DomainResult,
};
use serde::{Deserialize, Serialize};
use sqlx::{PgPool, Row, SqlitePool};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LicenseRecord {
    pub license_id: String,
    pub tenant_id: String,
    pub store_name: String,
    pub device_id: String,
    pub tier: SubscriptionTier,
    pub state: LicenseState,
    pub subscription_ends_at_unix: i64,
    pub grace_ends_at_unix: i64,
    pub created_at_unix: i64,
    pub updated_at_unix: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InvoiceRecord {
    pub invoice_id: String,
    pub license_id: String,
    pub tenant_id: String,
    pub store_name: String,
    pub tier: SubscriptionTier,
    pub base_amount_idr: i64,
    pub unique_discount_idr: i64,
    pub payable_amount_idr: i64,
    pub qris_payload: Option<String>,
    pub status: String, // PENDING | PAID | EXPIRED
    pub created_at_unix: i64,
    pub expires_at_unix: i64,
    pub paid_at_unix: Option<i64>,
    pub approved_by: Option<String>,
}

#[derive(Clone)]
pub enum LicenseDb {
    Postgres(PgPool),
    Sqlite(SqlitePool),
}

const SCHEMA_SQL_LICENSES: &str = r#"
CREATE TABLE IF NOT EXISTS licenses (
    license_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    store_name TEXT NOT NULL,
    device_id TEXT NOT NULL UNIQUE,
    tier TEXT NOT NULL,
    state TEXT NOT NULL,
    subscription_ends_at_unix BIGINT NOT NULL,
    grace_ends_at_unix BIGINT NOT NULL,
    created_at_unix BIGINT NOT NULL,
    updated_at_unix BIGINT NOT NULL
)
"#;

const SCHEMA_SQL_INVOICES: &str = r#"
CREATE TABLE IF NOT EXISTS billing_invoices (
    invoice_id TEXT PRIMARY KEY,
    license_id TEXT NOT NULL,
    tenant_id TEXT NOT NULL,
    store_name TEXT NOT NULL,
    tier TEXT NOT NULL,
    base_amount_idr BIGINT NOT NULL,
    unique_discount_idr BIGINT NOT NULL,
    payable_amount_idr BIGINT NOT NULL,
    qris_payload TEXT,
    status TEXT NOT NULL,
    created_at_unix BIGINT NOT NULL,
    expires_at_unix BIGINT NOT NULL,
    paid_at_unix BIGINT,
    approved_by TEXT
)
"#;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstallRecord {
    pub install_id: String,
    pub platform: String,
    pub channel: String,
    pub app_version: String,
    pub os_info: String,
    pub store_name: String,
    pub store_phone: String,
    pub store_address: String,
    pub license_tier: String,
    pub license_state: String,
    pub product_count: i64,
    pub tx_count_30d: i64,
    pub first_seen_unix: i64,
    pub last_seen_unix: i64,
    pub ping_count: i64,
    pub is_hot_lead: bool,
}

#[derive(Debug, Clone)]
pub struct InstallPingInput {
    pub install_id: String,
    pub platform: String,
    pub channel: String,
    pub app_version: String,
    pub os_info: String,
    pub store_name: String,
    pub store_phone: String,
    pub store_address: String,
    pub license_tier: String,
    pub license_state: String,
    pub product_count: i64,
    pub tx_count_30d: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VersionCount {
    pub version: String,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlatformBreakdown {
    pub android: i64,
    pub windows: i64,
    pub web: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChannelBreakdown {
    pub production: i64,
    pub experimental: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TelemetrySummary {
    pub total_installs: i64,
    pub new_installs_24h: i64,
    pub new_installs_7d: i64,
    pub active_24h: i64,
    pub active_7d: i64,
    pub active_30d: i64,
    pub hot_leads_count: i64,
    pub paid_active_count: i64,
    pub download_clicks_total: i64,
    pub download_clicks_24h: i64,
    pub by_platform: PlatformBreakdown,
    pub by_channel: ChannelBreakdown,
    pub by_version: Vec<VersionCount>,
    pub installs: Vec<InstallRecord>,
}

const SCHEMA_SQL_SETTINGS: &str = r#"
CREATE TABLE IF NOT EXISTS system_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at_unix BIGINT NOT NULL
)
"#;

const SCHEMA_SQL_INSTALLATIONS: &str = r#"
CREATE TABLE IF NOT EXISTS app_installations (
    install_id TEXT PRIMARY KEY,
    platform TEXT NOT NULL,
    channel TEXT NOT NULL,
    app_version TEXT NOT NULL,
    os_info TEXT NOT NULL DEFAULT '',
    store_name TEXT NOT NULL DEFAULT '',
    store_phone TEXT NOT NULL DEFAULT '',
    store_address TEXT NOT NULL DEFAULT '',
    license_tier TEXT NOT NULL DEFAULT 'unlinked',
    license_state TEXT NOT NULL DEFAULT 'UNLINKED',
    product_count BIGINT NOT NULL DEFAULT 0,
    tx_count_30d BIGINT NOT NULL DEFAULT 0,
    first_seen_unix BIGINT NOT NULL,
    last_seen_unix BIGINT NOT NULL,
    ping_count BIGINT NOT NULL DEFAULT 1
)
"#;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SecurityEventRecord {
    pub event_id: String,
    pub event_type: String,
    pub severity: String,
    pub source_ip: String,
    pub install_id: String,
    pub detail: String,
    pub created_at_unix: i64,
}

const SCHEMA_SQL_TELEMETRY_EVENTS: &str = r#"
CREATE TABLE IF NOT EXISTS telemetry_events (
    event_id TEXT PRIMARY KEY,
    event_type TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT '',
    platform TEXT NOT NULL DEFAULT 'android',
    created_at_unix BIGINT NOT NULL
)
"#;

const SCHEMA_SQL_SECURITY_EVENTS: &str = r#"
CREATE TABLE IF NOT EXISTS security_events (
    event_id TEXT PRIMARY KEY,
    event_type TEXT NOT NULL,
    severity TEXT NOT NULL,
    source_ip TEXT NOT NULL DEFAULT '',
    install_id TEXT NOT NULL DEFAULT '',
    detail TEXT NOT NULL DEFAULT '',
    created_at_unix BIGINT NOT NULL
)
"#;

impl LicenseDb {
    pub async fn connect(database_url: &str) -> DomainResult<Self> {
        if database_url.starts_with("postgres://") || database_url.starts_with("postgresql://") {
            let pool = PgPool::connect(database_url)
                .await
                .map_err(|e| DomainError::Database(format!("Gagal koneksi PostgreSQL: {e}")))?;
            let db = LicenseDb::Postgres(pool);
            db.migrate().await?;
            Ok(db)
        } else {
            let pool = SqlitePool::connect(database_url)
                .await
                .map_err(|e| DomainError::Database(format!("Gagal koneksi SQLite: {e}")))?;
            let db = LicenseDb::Sqlite(pool);
            db.migrate().await?;
            Ok(db)
        }
    }

    pub async fn migrate(&self) -> DomainResult<()> {
        match self {
            LicenseDb::Postgres(pool) => {
                sqlx::query(SCHEMA_SQL_LICENSES)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                sqlx::query(SCHEMA_SQL_INVOICES)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                sqlx::query(SCHEMA_SQL_SETTINGS)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                sqlx::query(SCHEMA_SQL_INSTALLATIONS)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                sqlx::query(SCHEMA_SQL_TELEMETRY_EVENTS)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                sqlx::query(SCHEMA_SQL_SECURITY_EVENTS)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
            LicenseDb::Sqlite(pool) => {
                sqlx::query(SCHEMA_SQL_LICENSES)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                sqlx::query(SCHEMA_SQL_INVOICES)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                sqlx::query(SCHEMA_SQL_SETTINGS)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                sqlx::query(SCHEMA_SQL_INSTALLATIONS)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                sqlx::query(SCHEMA_SQL_TELEMETRY_EVENTS)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                sqlx::query(SCHEMA_SQL_SECURITY_EVENTS)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
        }
        self.migrate_auth_tables().await?;
        crate::umkm_sync::init_umkm_tables(self).await?;
        Ok(())
    }

    pub async fn get_setting(&self, key: &str) -> DomainResult<Option<String>> {
        let sql = "SELECT value FROM system_settings WHERE key = $1";
        match self {
            LicenseDb::Postgres(pool) => {
                let row = sqlx::query(sql)
                    .bind(key)
                    .fetch_optional(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(row.map(|r| r.get::<String, _>(0)))
            }
            LicenseDb::Sqlite(pool) => {
                let row = sqlx::query(sql)
                    .bind(key)
                    .fetch_optional(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(row.map(|r| r.get::<String, _>(0)))
            }
        }
    }

    pub async fn upsert_setting(&self, key: &str, value: &str, now_unix: i64) -> DomainResult<()> {
        let sql = "INSERT INTO system_settings (key, value, updated_at_unix) VALUES ($1, $2, $3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at_unix = EXCLUDED.updated_at_unix";
        match self {
            LicenseDb::Postgres(pool) => {
                sqlx::query(sql)
                    .bind(key)
                    .bind(value)
                    .bind(now_unix)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
            LicenseDb::Sqlite(pool) => {
                sqlx::query(sql)
                    .bind(key)
                    .bind(value)
                    .bind(now_unix)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
        }
        Ok(())
    }

    pub async fn get_or_create_trial(
        &self,
        tenant_id: &str,
        store_name: &str,
        device_id: &str,
        now_unix: i64,
    ) -> DomainResult<LicenseRecord> {
        if let Some(existing) = self.find_license_by_device(device_id).await? {
            return Ok(existing);
        }

        let license_id = format!("lic_{}", ulid::Ulid::generate());
        let sub_end = now_unix + TRIAL_DURATION_SECS;
        let grace_end = sub_end + GRACE_PERIOD_DURATION_SECS;
        let rec = LicenseRecord {
            license_id,
            tenant_id: tenant_id.to_string(),
            store_name: store_name.to_string(),
            device_id: device_id.to_string(),
            tier: SubscriptionTier::Trial,
            state: LicenseState::Trial,
            subscription_ends_at_unix: sub_end,
            grace_ends_at_unix: grace_end,
            created_at_unix: now_unix,
            updated_at_unix: now_unix,
        };

        let sql = "INSERT INTO licenses (license_id, tenant_id, store_name, device_id, tier, state, subscription_ends_at_unix, grace_ends_at_unix, created_at_unix, updated_at_unix) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)";
        match self {
            LicenseDb::Postgres(pool) => {
                sqlx::query(sql)
                    .bind(&rec.license_id)
                    .bind(&rec.tenant_id)
                    .bind(&rec.store_name)
                    .bind(&rec.device_id)
                    .bind(rec.tier.as_str())
                    .bind(rec.state.as_str())
                    .bind(rec.subscription_ends_at_unix)
                    .bind(rec.grace_ends_at_unix)
                    .bind(rec.created_at_unix)
                    .bind(rec.updated_at_unix)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
            LicenseDb::Sqlite(pool) => {
                sqlx::query(sql)
                    .bind(&rec.license_id)
                    .bind(&rec.tenant_id)
                    .bind(&rec.store_name)
                    .bind(&rec.device_id)
                    .bind(rec.tier.as_str())
                    .bind(rec.state.as_str())
                    .bind(rec.subscription_ends_at_unix)
                    .bind(rec.grace_ends_at_unix)
                    .bind(rec.created_at_unix)
                    .bind(rec.updated_at_unix)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
        }
        Ok(rec)
    }

    pub async fn find_license_by_device(&self, device_id: &str) -> DomainResult<Option<LicenseRecord>> {
        let sql = "SELECT license_id, tenant_id, store_name, device_id, tier, state, subscription_ends_at_unix, grace_ends_at_unix, created_at_unix, updated_at_unix FROM licenses WHERE device_id = $1";
        match self {
            LicenseDb::Postgres(pool) => {
                let row = sqlx::query(sql)
                    .bind(device_id)
                    .fetch_optional(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                row.map(|r| decode_pg_license(&r)).transpose()
            }
            LicenseDb::Sqlite(pool) => {
                let row = sqlx::query(sql)
                    .bind(device_id)
                    .fetch_optional(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                row.map(|r| decode_sqlite_license(&r)).transpose()
            }
        }
    }

    pub async fn find_license_by_id(&self, license_id: &str) -> DomainResult<Option<LicenseRecord>> {
        let sql = "SELECT license_id, tenant_id, store_name, device_id, tier, state, subscription_ends_at_unix, grace_ends_at_unix, created_at_unix, updated_at_unix FROM licenses WHERE license_id = $1";
        match self {
            LicenseDb::Postgres(pool) => {
                let row = sqlx::query(sql)
                    .bind(license_id)
                    .fetch_optional(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                row.map(|r| decode_pg_license(&r)).transpose()
            }
            LicenseDb::Sqlite(pool) => {
                let row = sqlx::query(sql)
                    .bind(license_id)
                    .fetch_optional(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                row.map(|r| decode_sqlite_license(&r)).transpose()
            }
        }
    }

    pub async fn list_active_pending_payable_amounts(&self, now_unix: i64) -> DomainResult<Vec<i64>> {
        let sql = "SELECT payable_amount_idr FROM billing_invoices WHERE status = 'PENDING' AND expires_at_unix > $1";
        match self {
            LicenseDb::Postgres(pool) => {
                let rows = sqlx::query(sql)
                    .bind(now_unix)
                    .fetch_all(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(rows.into_iter().map(|r| r.get::<i64, _>(0)).collect())
            }
            LicenseDb::Sqlite(pool) => {
                let rows = sqlx::query(sql)
                    .bind(now_unix)
                    .fetch_all(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(rows.into_iter().map(|r| r.get::<i64, _>(0)).collect())
            }
        }
    }

    pub async fn insert_invoice(&self, inv: &InvoiceRecord) -> DomainResult<()> {
        let sql = "INSERT INTO billing_invoices (invoice_id, license_id, tenant_id, store_name, tier, base_amount_idr, unique_discount_idr, payable_amount_idr, qris_payload, status, created_at_unix, expires_at_unix, paid_at_unix, approved_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)";
        match self {
            LicenseDb::Postgres(pool) => {
                sqlx::query(sql)
                    .bind(&inv.invoice_id)
                    .bind(&inv.license_id)
                    .bind(&inv.tenant_id)
                    .bind(&inv.store_name)
                    .bind(inv.tier.as_str())
                    .bind(inv.base_amount_idr)
                    .bind(inv.unique_discount_idr)
                    .bind(inv.payable_amount_idr)
                    .bind(&inv.qris_payload)
                    .bind(&inv.status)
                    .bind(inv.created_at_unix)
                    .bind(inv.expires_at_unix)
                    .bind(inv.paid_at_unix)
                    .bind(&inv.approved_by)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
            LicenseDb::Sqlite(pool) => {
                sqlx::query(sql)
                    .bind(&inv.invoice_id)
                    .bind(&inv.license_id)
                    .bind(&inv.tenant_id)
                    .bind(&inv.store_name)
                    .bind(inv.tier.as_str())
                    .bind(inv.base_amount_idr)
                    .bind(inv.unique_discount_idr)
                    .bind(inv.payable_amount_idr)
                    .bind(&inv.qris_payload)
                    .bind(&inv.status)
                    .bind(inv.created_at_unix)
                    .bind(inv.expires_at_unix)
                    .bind(inv.paid_at_unix)
                    .bind(&inv.approved_by)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
        }
        Ok(())
    }

    pub async fn find_invoice(&self, invoice_id: &str) -> DomainResult<Option<InvoiceRecord>> {
        let sql = "SELECT invoice_id, license_id, tenant_id, store_name, tier, base_amount_idr, unique_discount_idr, payable_amount_idr, qris_payload, status, created_at_unix, expires_at_unix, paid_at_unix, approved_by FROM billing_invoices WHERE invoice_id = $1";
        match self {
            LicenseDb::Postgres(pool) => {
                let row = sqlx::query(sql)
                    .bind(invoice_id)
                    .fetch_optional(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                row.map(|r| decode_pg_invoice(&r)).transpose()
            }
            LicenseDb::Sqlite(pool) => {
                let row = sqlx::query(sql)
                    .bind(invoice_id)
                    .fetch_optional(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                row.map(|r| decode_sqlite_invoice(&r)).transpose()
            }
        }
    }

    pub async fn list_recent_invoices(&self, limit: i64) -> DomainResult<Vec<InvoiceRecord>> {
        let sql = "SELECT invoice_id, license_id, tenant_id, store_name, tier, base_amount_idr, unique_discount_idr, payable_amount_idr, qris_payload, status, created_at_unix, expires_at_unix, paid_at_unix, approved_by FROM billing_invoices ORDER BY created_at_unix DESC LIMIT $1";
        match self {
            LicenseDb::Postgres(pool) => {
                let rows = sqlx::query(sql)
                    .bind(limit)
                    .fetch_all(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                rows.iter().map(decode_pg_invoice).collect()
            }
            LicenseDb::Sqlite(pool) => {
                let rows = sqlx::query(sql)
                    .bind(limit)
                    .fetch_all(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                rows.iter().map(decode_sqlite_invoice).collect()
            }
        }
    }

    pub async fn approve_invoice_and_extend_license(
        &self,
        invoice_id: &str,
        admin_name: &str,
        now_unix: i64,
    ) -> DomainResult<(InvoiceRecord, LicenseRecord)> {
        let mut inv = self
            .find_invoice(invoice_id)
            .await?
            .ok_or_else(|| DomainError::NotFound(format!("Invoice '{invoice_id}' tidak ditemukan")))?;

        if inv.status == "PAID" {
            let lic = self
                .find_license_by_id(&inv.license_id)
                .await?
                .ok_or_else(|| DomainError::NotFound("Lisensi terkait tidak ditemukan".into()))?;
            return Ok((inv, lic));
        }

        let mut lic = self
            .find_license_by_id(&inv.license_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("Lisensi terkait tidak ditemukan".into()))?;

        let base_start = lic.subscription_ends_at_unix.max(now_unix);
        let new_sub_end = base_start + inv.tier.duration_secs();
        let new_grace_end = new_sub_end + GRACE_PERIOD_DURATION_SECS;

        inv.status = "PAID".into();
        inv.paid_at_unix = Some(now_unix);
        inv.approved_by = Some(admin_name.into());

        lic.tier = inv.tier;
        lic.state = LicenseState::Active;
        lic.subscription_ends_at_unix = new_sub_end;
        lic.grace_ends_at_unix = new_grace_end;
        lic.updated_at_unix = now_unix;

        let upd_inv = "UPDATE billing_invoices SET status = 'PAID', paid_at_unix = $1, approved_by = $2 WHERE invoice_id = $3";
        let upd_lic = "UPDATE licenses SET tier = $1, state = 'ACTIVE', subscription_ends_at_unix = $2, grace_ends_at_unix = $3, updated_at_unix = $4 WHERE license_id = $5";

        match self {
            LicenseDb::Postgres(pool) => {
                sqlx::query(upd_inv)
                    .bind(now_unix)
                    .bind(admin_name)
                    .bind(invoice_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                sqlx::query(upd_lic)
                    .bind(lic.tier.as_str())
                    .bind(lic.subscription_ends_at_unix)
                    .bind(lic.grace_ends_at_unix)
                    .bind(now_unix)
                    .bind(&lic.license_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
            LicenseDb::Sqlite(pool) => {
                sqlx::query(upd_inv)
                    .bind(now_unix)
                    .bind(admin_name)
                    .bind(invoice_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                sqlx::query(upd_lic)
                    .bind(lic.tier.as_str())
                    .bind(lic.subscription_ends_at_unix)
                    .bind(lic.grace_ends_at_unix)
                    .bind(now_unix)
                    .bind(&lic.license_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
        }

        Ok((inv, lic))
    }

    pub async fn record_install_ping(
        &self,
        input: &InstallPingInput,
        now_unix: i64,
    ) -> DomainResult<(InstallRecord, bool)> {
        let existed = self.install_exists(&input.install_id).await?;
        let sql = r#"
INSERT INTO app_installations (
    install_id, platform, channel, app_version, os_info,
    store_name, store_phone, store_address,
    license_tier, license_state, product_count, tx_count_30d,
    first_seen_unix, last_seen_unix, ping_count
) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13, 1)
ON CONFLICT (install_id) DO UPDATE SET
    platform = EXCLUDED.platform,
    channel = EXCLUDED.channel,
    app_version = EXCLUDED.app_version,
    os_info = CASE WHEN EXCLUDED.os_info != '' THEN EXCLUDED.os_info ELSE app_installations.os_info END,
    store_name = CASE WHEN EXCLUDED.store_name != '' THEN EXCLUDED.store_name ELSE app_installations.store_name END,
    store_phone = CASE WHEN EXCLUDED.store_phone != '' THEN EXCLUDED.store_phone ELSE app_installations.store_phone END,
    store_address = CASE WHEN EXCLUDED.store_address != '' THEN EXCLUDED.store_address ELSE app_installations.store_address END,
    license_tier = CASE WHEN EXCLUDED.license_tier != 'unlinked' THEN EXCLUDED.license_tier ELSE app_installations.license_tier END,
    license_state = CASE WHEN EXCLUDED.license_state != 'UNLINKED' THEN EXCLUDED.license_state ELSE app_installations.license_state END,
    product_count = CASE WHEN EXCLUDED.product_count > 0 THEN EXCLUDED.product_count ELSE app_installations.product_count END,
    tx_count_30d = CASE WHEN EXCLUDED.tx_count_30d > 0 THEN EXCLUDED.tx_count_30d ELSE app_installations.tx_count_30d END,
    last_seen_unix = EXCLUDED.last_seen_unix,
    ping_count = app_installations.ping_count + 1
"#;
        match self {
            LicenseDb::Postgres(pool) => {
                sqlx::query(sql)
                    .bind(&input.install_id)
                    .bind(&input.platform)
                    .bind(&input.channel)
                    .bind(&input.app_version)
                    .bind(&input.os_info)
                    .bind(&input.store_name)
                    .bind(&input.store_phone)
                    .bind(&input.store_address)
                    .bind(&input.license_tier)
                    .bind(&input.license_state)
                    .bind(input.product_count)
                    .bind(input.tx_count_30d)
                    .bind(now_unix)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
            LicenseDb::Sqlite(pool) => {
                sqlx::query(sql)
                    .bind(&input.install_id)
                    .bind(&input.platform)
                    .bind(&input.channel)
                    .bind(&input.app_version)
                    .bind(&input.os_info)
                    .bind(&input.store_name)
                    .bind(&input.store_phone)
                    .bind(&input.store_address)
                    .bind(&input.license_tier)
                    .bind(&input.license_state)
                    .bind(input.product_count)
                    .bind(input.tx_count_30d)
                    .bind(now_unix)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
        }
        let rec = self
            .get_install_by_id(&input.install_id)
            .await?
            .ok_or_else(|| DomainError::Internal("Install record tidak ditemukan setelah upsert".into()))?;
        Ok((rec, !existed))
    }

    async fn install_exists(&self, install_id: &str) -> DomainResult<bool> {
        let sql = "SELECT 1 FROM app_installations WHERE install_id = $1";
        match self {
            LicenseDb::Postgres(pool) => {
                let row = sqlx::query(sql)
                    .bind(install_id)
                    .fetch_optional(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(row.is_some())
            }
            LicenseDb::Sqlite(pool) => {
                let row = sqlx::query(sql)
                    .bind(install_id)
                    .fetch_optional(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(row.is_some())
            }
        }
    }

    async fn get_install_by_id(&self, install_id: &str) -> DomainResult<Option<InstallRecord>> {
        let sql = "SELECT install_id, platform, channel, app_version, os_info, store_name, store_phone, store_address, license_tier, license_state, product_count, tx_count_30d, first_seen_unix, last_seen_unix, ping_count FROM app_installations WHERE install_id = $1";
        match self {
            LicenseDb::Postgres(pool) => {
                let row = sqlx::query(sql)
                    .bind(install_id)
                    .fetch_optional(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(row.map(|r| decode_pg_install(&r)))
            }
            LicenseDb::Sqlite(pool) => {
                let row = sqlx::query(sql)
                    .bind(install_id)
                    .fetch_optional(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(row.map(|r| decode_sqlite_install(&r)))
            }
        }
    }

    pub async fn record_download_click(
        &self,
        event_id: &str,
        source: &str,
        platform: &str,
        now_unix: i64,
    ) -> DomainResult<()> {
        let sql = "INSERT INTO telemetry_events (event_id, event_type, source, platform, created_at_unix) VALUES ($1, 'download_click', $2, $3, $4)";
        match self {
            LicenseDb::Postgres(pool) => {
                sqlx::query(sql)
                    .bind(event_id)
                    .bind(source)
                    .bind(platform)
                    .bind(now_unix)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
            LicenseDb::Sqlite(pool) => {
                sqlx::query(sql)
                    .bind(event_id)
                    .bind(source)
                    .bind(platform)
                    .bind(now_unix)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
        }
        Ok(())
    }

    pub async fn get_telemetry_summary(&self, now_unix: i64) -> DomainResult<TelemetrySummary> {
        let sql_all = "SELECT install_id, platform, channel, app_version, os_info, store_name, store_phone, store_address, license_tier, license_state, product_count, tx_count_30d, first_seen_unix, last_seen_unix, ping_count FROM app_installations ORDER BY last_seen_unix DESC";
        let all_installs: Vec<InstallRecord> = match self {
            LicenseDb::Postgres(pool) => sqlx::query(sql_all)
                .fetch_all(pool)
                .await
                .map_err(|e| DomainError::Database(e.to_string()))?
                .iter()
                .map(decode_pg_install)
                .collect(),
            LicenseDb::Sqlite(pool) => sqlx::query(sql_all)
                .fetch_all(pool)
                .await
                .map_err(|e| DomainError::Database(e.to_string()))?
                .iter()
                .map(decode_sqlite_install)
                .collect(),
        };

        let cutoff_24h = now_unix - 86_400;
        let cutoff_7d = now_unix - 7 * 86_400;
        let cutoff_30d = now_unix - 30 * 86_400;

        let (download_clicks_total, download_clicks_24h): (i64, i64) = {
            let sql_tot = "SELECT COUNT(*) FROM telemetry_events WHERE event_type = 'download_click'";
            let sql_24 = "SELECT COUNT(*) FROM telemetry_events WHERE event_type = 'download_click' AND created_at_unix >= $1";
            match self {
                LicenseDb::Postgres(pool) => {
                    let t: i64 = sqlx::query(sql_tot)
                        .fetch_one(pool)
                        .await
                        .map_err(|e| DomainError::Database(e.to_string()))?
                        .get(0);
                    let d: i64 = sqlx::query(sql_24)
                        .bind(cutoff_24h)
                        .fetch_one(pool)
                        .await
                        .map_err(|e| DomainError::Database(e.to_string()))?
                        .get(0);
                    (t, d)
                }
                LicenseDb::Sqlite(pool) => {
                    let t: i64 = sqlx::query(sql_tot)
                        .fetch_one(pool)
                        .await
                        .map_err(|e| DomainError::Database(e.to_string()))?
                        .get(0);
                    let d: i64 = sqlx::query(sql_24)
                        .bind(cutoff_24h)
                        .fetch_one(pool)
                        .await
                        .map_err(|e| DomainError::Database(e.to_string()))?
                        .get(0);
                    (t, d)
                }
            }
        };

        let mut new_installs_24h = 0i64;
        let mut new_installs_7d = 0i64;
        let mut active_24h = 0i64;
        let mut active_7d = 0i64;
        let mut active_30d = 0i64;
        let mut hot_leads_count = 0i64;
        let mut paid_active_count = 0i64;
        let mut by_platform = PlatformBreakdown {
            android: 0,
            windows: 0,
            web: 0,
        };
        let mut by_channel = ChannelBreakdown {
            production: 0,
            experimental: 0,
        };
        let mut version_map: std::collections::BTreeMap<String, i64> =
            std::collections::BTreeMap::new();

        for rec in &all_installs {
            if rec.first_seen_unix >= cutoff_24h {
                new_installs_24h += 1;
            }
            if rec.first_seen_unix >= cutoff_7d {
                new_installs_7d += 1;
            }
            if rec.last_seen_unix >= cutoff_24h {
                active_24h += 1;
            }
            if rec.last_seen_unix >= cutoff_7d {
                active_7d += 1;
            }
            if rec.last_seen_unix >= cutoff_30d {
                active_30d += 1;
            }
            if rec.is_hot_lead {
                hot_leads_count += 1;
            }
            if rec.license_state == "ACTIVE" {
                paid_active_count += 1;
            }
            match rec.platform.as_str() {
                "android" => by_platform.android += 1,
                "windows" => by_platform.windows += 1,
                _ => by_platform.web += 1,
            }
            if rec.channel == "experimental" {
                by_channel.experimental += 1;
            } else {
                by_channel.production += 1;
            }
            *version_map.entry(rec.app_version.clone()).or_insert(0) += 1;
        }

        let mut by_version: Vec<VersionCount> = version_map
            .into_iter()
            .map(|(version, count)| VersionCount { version, count })
            .collect();
        by_version.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| b.version.cmp(&a.version)));

        let total_installs = all_installs.len() as i64;
        let installs = all_installs.into_iter().take(200).collect();

        Ok(TelemetrySummary {
            total_installs,
            new_installs_24h,
            new_installs_7d,
            active_24h,
            active_7d,
            active_30d,
            hot_leads_count,
            paid_active_count,
            download_clicks_total,
            download_clicks_24h,
            by_platform,
            by_channel,
            by_version,
            installs,
        })
    }

    pub async fn count_pending_invoices_for_device(
        &self,
        device_id: &str,
        now_unix: i64,
    ) -> DomainResult<i64> {
        let sql = r#"
SELECT COUNT(*) FROM billing_invoices bi
INNER JOIN licenses l ON bi.license_id = l.license_id
WHERE l.device_id = $1 AND bi.status = 'PENDING' AND bi.expires_at_unix >= $2
"#;
        match self {
            LicenseDb::Postgres(pool) => {
                let c: i64 = sqlx::query(sql)
                    .bind(device_id)
                    .bind(now_unix)
                    .fetch_one(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?
                    .get(0);
                Ok(c)
            }
            LicenseDb::Sqlite(pool) => {
                let c: i64 = sqlx::query(sql)
                    .bind(device_id)
                    .bind(now_unix)
                    .fetch_one(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?
                    .get(0);
                Ok(c)
            }
        }
    }

    pub async fn revoke_license_by_device(
        &self,
        device_id: &str,
        now_unix: i64,
    ) -> DomainResult<bool> {
        let sql_lic = "UPDATE licenses SET state = 'REVOKED', updated_at_unix = $1 WHERE device_id = $2";
        let sql_inst = "UPDATE app_installations SET license_state = 'REVOKED' WHERE install_id = $1";
        let affected = match self {
            LicenseDb::Postgres(pool) => {
                let r1 = sqlx::query(sql_lic)
                    .bind(now_unix)
                    .bind(device_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                let r2 = sqlx::query(sql_inst)
                    .bind(device_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                r1.rows_affected() + r2.rows_affected()
            }
            LicenseDb::Sqlite(pool) => {
                let r1 = sqlx::query(sql_lic)
                    .bind(now_unix)
                    .bind(device_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                let r2 = sqlx::query(sql_inst)
                    .bind(device_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                r1.rows_affected() + r2.rows_affected()
            }
        };
        Ok(affected > 0)
    }

    /// One-time migration from legacy `dev_...` device ID to native hardware ID (`hw_...`).
    /// Rejects if `old_device_id` already starts with `hw_` or does not belong to `tenant_id`.
    pub async fn migrate_license_device_id(
        &self,
        tenant_id: &str,
        old_device_id: &str,
        new_device_id: &str,
        now_unix: i64,
    ) -> DomainResult<LicenseRecord> {
        if old_device_id.starts_with("hw_") {
            return Err(DomainError::Forbidden(
                "Perangkat ini sudah menggunakan Hardware ID dan tidak dapat dimigrasikan ulang."
                    .into(),
            ));
        }
        if !new_device_id.starts_with("hw_") || new_device_id.len() < 12 {
            return Err(DomainError::Validation(
                "new_device_id harus berupa Hardware ID valid (awalan hw_).".into(),
            ));
        }
        let existing_old = self
            .find_license_by_device(old_device_id)
            .await?
            .ok_or_else(|| {
                DomainError::NotFound("Lisensi perangkat lama tidak ditemukan.".into())
            })?;
        if existing_old.tenant_id != tenant_id {
            return Err(DomainError::Forbidden(
                "Lisensi perangkat lama bukan milik akun Anda.".into(),
            ));
        }
        if let Some(existing_new) = self.find_license_by_device(new_device_id).await? {
            if existing_new.license_id != existing_old.license_id {
                // Remove freshly auto-created trial row for new_device_id only if it's still Trial
                if existing_new.tier == SubscriptionTier::Trial {
                    let del_sql = "DELETE FROM licenses WHERE license_id = $1";
                    match self {
                        LicenseDb::Postgres(pool) => {
                            sqlx::query(del_sql)
                                .bind(&existing_new.license_id)
                                .execute(pool)
                                .await
                                .map_err(|e| DomainError::Database(e.to_string()))?;
                        }
                        LicenseDb::Sqlite(pool) => {
                            sqlx::query(del_sql)
                                .bind(&existing_new.license_id)
                                .execute(pool)
                                .await
                                .map_err(|e| DomainError::Database(e.to_string()))?;
                        }
                    }
                } else {
                    return Err(DomainError::Conflict(
                        "Hardware ID tujuan sudah memiliki lisensi berbayar aktif.".into(),
                    ));
                }
            }
        }

        let upd_sql = "UPDATE licenses SET device_id = $1, updated_at_unix = $2 WHERE license_id = $3";
        match self {
            LicenseDb::Postgres(pool) => {
                sqlx::query(upd_sql)
                    .bind(new_device_id)
                    .bind(now_unix)
                    .bind(&existing_old.license_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
            LicenseDb::Sqlite(pool) => {
                sqlx::query(upd_sql)
                    .bind(new_device_id)
                    .bind(now_unix)
                    .bind(&existing_old.license_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
        }
        self.find_license_by_device(new_device_id)
            .await?
            .ok_or_else(|| DomainError::Database("Gagal membaca lisensi setelah migrasi.".into()))
    }

    /// Admin-only device unbind/replacement (e.g., after factory reset or broken phone).
    pub async fn unbind_device_license(
        &self,
        old_device_id: &str,
        new_device_id: &str,
        now_unix: i64,
    ) -> DomainResult<LicenseRecord> {
        let existing_old = self
            .find_license_by_device(old_device_id)
            .await?
            .ok_or_else(|| DomainError::NotFound("Lisensi perangkat tidak ditemukan.".into()))?;
        if let Some(existing_new) = self.find_license_by_device(new_device_id).await? {
            if existing_new.license_id != existing_old.license_id {
                let del_sql = "DELETE FROM licenses WHERE license_id = $1";
                match self {
                    LicenseDb::Postgres(pool) => {
                        sqlx::query(del_sql)
                            .bind(&existing_new.license_id)
                            .execute(pool)
                            .await
                            .map_err(|e| DomainError::Database(e.to_string()))?;
                    }
                    LicenseDb::Sqlite(pool) => {
                        sqlx::query(del_sql)
                            .bind(&existing_new.license_id)
                            .execute(pool)
                            .await
                            .map_err(|e| DomainError::Database(e.to_string()))?;
                    }
                }
            }
        }
        let upd_sql = "UPDATE licenses SET device_id = $1, updated_at_unix = $2 WHERE license_id = $3";
        match self {
            LicenseDb::Postgres(pool) => {
                sqlx::query(upd_sql)
                    .bind(new_device_id)
                    .bind(now_unix)
                    .bind(&existing_old.license_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
            LicenseDb::Sqlite(pool) => {
                sqlx::query(upd_sql)
                    .bind(new_device_id)
                    .bind(now_unix)
                    .bind(&existing_old.license_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
        }
        self.find_license_by_device(new_device_id)
            .await?
            .ok_or_else(|| DomainError::Database("Gagal membaca lisensi setelah unbind.".into()))
    }

    pub async fn record_security_event(
        &self,
        event_id: &str,
        event_type: &str,
        severity: &str,
        source_ip: &str,
        install_id: &str,
        detail: &str,
        now_unix: i64,
    ) -> DomainResult<()> {
        let sql = "INSERT INTO security_events (event_id, event_type, severity, source_ip, install_id, detail, created_at_unix) VALUES ($1, $2, $3, $4, $5, $6, $7)";
        match self {
            LicenseDb::Postgres(pool) => {
                sqlx::query(sql)
                    .bind(event_id)
                    .bind(event_type)
                    .bind(severity)
                    .bind(source_ip)
                    .bind(install_id)
                    .bind(detail)
                    .bind(now_unix)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
            LicenseDb::Sqlite(pool) => {
                sqlx::query(sql)
                    .bind(event_id)
                    .bind(event_type)
                    .bind(severity)
                    .bind(source_ip)
                    .bind(install_id)
                    .bind(detail)
                    .bind(now_unix)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
        }
        Ok(())
    }

    pub async fn list_recent_security_events(
        &self,
        limit: i64,
    ) -> DomainResult<Vec<SecurityEventRecord>> {
        let sql = "SELECT event_id, event_type, severity, source_ip, install_id, detail, created_at_unix FROM security_events ORDER BY created_at_unix DESC LIMIT $1";
        let rows: Vec<SecurityEventRecord> = match self {
            LicenseDb::Postgres(pool) => sqlx::query(sql)
                .bind(limit)
                .fetch_all(pool)
                .await
                .map_err(|e| DomainError::Database(e.to_string()))?
                .iter()
                .map(|r| SecurityEventRecord {
                    event_id: r.get("event_id"),
                    event_type: r.get("event_type"),
                    severity: r.get("severity"),
                    source_ip: r.get("source_ip"),
                    install_id: r.get("install_id"),
                    detail: r.get("detail"),
                    created_at_unix: r.get("created_at_unix"),
                })
                .collect(),
            LicenseDb::Sqlite(pool) => sqlx::query(sql)
                .bind(limit)
                .fetch_all(pool)
                .await
                .map_err(|e| DomainError::Database(e.to_string()))?
                .iter()
                .map(|r| SecurityEventRecord {
                    event_id: r.get("event_id"),
                    event_type: r.get("event_type"),
                    severity: r.get("severity"),
                    source_ip: r.get("source_ip"),
                    install_id: r.get("install_id"),
                    detail: r.get("detail"),
                    created_at_unix: r.get("created_at_unix"),
                })
                .collect(),
        };
        Ok(rows)
    }
}

fn is_hot_lead_eval(license_state: &str, product_count: i64, tx_count_30d: i64) -> bool {
    license_state != "ACTIVE" && (tx_count_30d >= 5 || product_count >= 10)
}

fn decode_pg_install(r: &sqlx::postgres::PgRow) -> InstallRecord {
    let license_state: String = r.get("license_state");
    let product_count: i64 = r.get("product_count");
    let tx_count_30d: i64 = r.get("tx_count_30d");
    InstallRecord {
        install_id: r.get("install_id"),
        platform: r.get("platform"),
        channel: r.get("channel"),
        app_version: r.get("app_version"),
        os_info: r.get("os_info"),
        store_name: r.get("store_name"),
        store_phone: r.get("store_phone"),
        store_address: r.get("store_address"),
        license_tier: r.get("license_tier"),
        is_hot_lead: is_hot_lead_eval(&license_state, product_count, tx_count_30d),
        license_state,
        product_count,
        tx_count_30d,
        first_seen_unix: r.get("first_seen_unix"),
        last_seen_unix: r.get("last_seen_unix"),
        ping_count: r.get("ping_count"),
    }
}

fn decode_sqlite_install(r: &sqlx::sqlite::SqliteRow) -> InstallRecord {
    let license_state: String = r.get("license_state");
    let product_count: i64 = r.get("product_count");
    let tx_count_30d: i64 = r.get("tx_count_30d");
    InstallRecord {
        install_id: r.get("install_id"),
        platform: r.get("platform"),
        channel: r.get("channel"),
        app_version: r.get("app_version"),
        os_info: r.get("os_info"),
        store_name: r.get("store_name"),
        store_phone: r.get("store_phone"),
        store_address: r.get("store_address"),
        license_tier: r.get("license_tier"),
        is_hot_lead: is_hot_lead_eval(&license_state, product_count, tx_count_30d),
        license_state,
        product_count,
        tx_count_30d,
        first_seen_unix: r.get("first_seen_unix"),
        last_seen_unix: r.get("last_seen_unix"),
        ping_count: r.get("ping_count"),
    }
}

impl LicenseDb {
    pub async fn list_licenses_by_tenant(&self, tenant_id: &str) -> DomainResult<Vec<LicenseRecord>> {
        let sql = "SELECT license_id, tenant_id, store_name, device_id, tier, state, subscription_ends_at_unix, grace_ends_at_unix, created_at_unix, updated_at_unix FROM licenses WHERE tenant_id = $1 ORDER BY updated_at_unix DESC";
        match self {
            LicenseDb::Postgres(pool) => {
                let rows = sqlx::query(sql)
                    .bind(tenant_id)
                    .fetch_all(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                rows.iter().map(decode_pg_license).collect()
            }
            LicenseDb::Sqlite(pool) => {
                let rows = sqlx::query(sql)
                    .bind(tenant_id)
                    .fetch_all(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                rows.iter().map(decode_sqlite_license).collect()
            }
        }
    }

    pub async fn admin_grant_license(
        &self,
        tenant_id: &str,
        store_name: &str,
        device_id: &str,
        tier: SubscriptionTier,
        state: LicenseState,
        duration_days: i64,
        now_unix: i64,
    ) -> DomainResult<LicenseRecord> {
        let secs = duration_days.max(1) * 24 * 3600;
        let sub_ends = now_unix + secs;
        let grace_ends = sub_ends + 3 * 24 * 3600;

        if let Some(mut existing) = self.find_license_by_device(device_id).await? {
            let base = if existing.subscription_ends_at_unix > now_unix && state == LicenseState::Active {
                existing.subscription_ends_at_unix
            } else {
                now_unix
            };
            existing.tier = tier;
            existing.state = state;
            existing.store_name = store_name.to_string();
            existing.subscription_ends_at_unix = base + secs;
            existing.grace_ends_at_unix = existing.subscription_ends_at_unix + 3 * 24 * 3600;
            existing.updated_at_unix = now_unix;
            let sql = "UPDATE licenses SET tier = $1, state = $2, store_name = $3, subscription_ends_at_unix = $4, grace_ends_at_unix = $5, updated_at_unix = $6 WHERE license_id = $7";
            match self {
                LicenseDb::Postgres(pool) => {
                    sqlx::query(sql)
                        .bind(existing.tier.as_str())
                        .bind(existing.state.as_str())
                        .bind(&existing.store_name)
                        .bind(existing.subscription_ends_at_unix)
                        .bind(existing.grace_ends_at_unix)
                        .bind(existing.updated_at_unix)
                        .bind(&existing.license_id)
                        .execute(pool)
                        .await
                        .map_err(|e| DomainError::Database(e.to_string()))?;
                }
                LicenseDb::Sqlite(pool) => {
                    sqlx::query(sql)
                        .bind(existing.tier.as_str())
                        .bind(existing.state.as_str())
                        .bind(&existing.store_name)
                        .bind(existing.subscription_ends_at_unix)
                        .bind(existing.grace_ends_at_unix)
                        .bind(existing.updated_at_unix)
                        .bind(&existing.license_id)
                        .execute(pool)
                        .await
                        .map_err(|e| DomainError::Database(e.to_string()))?;
                }
            }
            return Ok(existing);
        }

        let rec = LicenseRecord {
            license_id: format!("lic_{}", ulid::Ulid::generate()),
            tenant_id: tenant_id.to_string(),
            store_name: store_name.to_string(),
            device_id: device_id.to_string(),
            tier,
            state,
            subscription_ends_at_unix: sub_ends,
            grace_ends_at_unix: grace_ends,
            created_at_unix: now_unix,
            updated_at_unix: now_unix,
        };
        let sql = "INSERT INTO licenses (license_id, tenant_id, store_name, device_id, tier, state, subscription_ends_at_unix, grace_ends_at_unix, created_at_unix, updated_at_unix) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)";
        match self {
            LicenseDb::Postgres(pool) => {
                sqlx::query(sql)
                    .bind(&rec.license_id)
                    .bind(&rec.tenant_id)
                    .bind(&rec.store_name)
                    .bind(&rec.device_id)
                    .bind(rec.tier.as_str())
                    .bind(rec.state.as_str())
                    .bind(rec.subscription_ends_at_unix)
                    .bind(rec.grace_ends_at_unix)
                    .bind(rec.created_at_unix)
                    .bind(rec.updated_at_unix)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
            LicenseDb::Sqlite(pool) => {
                sqlx::query(sql)
                    .bind(&rec.license_id)
                    .bind(&rec.tenant_id)
                    .bind(&rec.store_name)
                    .bind(&rec.device_id)
                    .bind(rec.tier.as_str())
                    .bind(rec.state.as_str())
                    .bind(rec.subscription_ends_at_unix)
                    .bind(rec.grace_ends_at_unix)
                    .bind(rec.created_at_unix)
                    .bind(rec.updated_at_unix)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
        }
        Ok(rec)
    }
}

fn decode_pg_license(r: &sqlx::postgres::PgRow) -> DomainResult<LicenseRecord> {
    Ok(LicenseRecord {
        license_id: r.get("license_id"),
        tenant_id: r.get("tenant_id"),
        store_name: r.get("store_name"),
        device_id: r.get("device_id"),
        tier: SubscriptionTier::from_str_checked(&r.get::<String, _>("tier"))?,
        state: LicenseState::from_str_checked(&r.get::<String, _>("state"))?,
        subscription_ends_at_unix: r.get("subscription_ends_at_unix"),
        grace_ends_at_unix: r.get("grace_ends_at_unix"),
        created_at_unix: r.get("created_at_unix"),
        updated_at_unix: r.get("updated_at_unix"),
    })
}

fn decode_sqlite_license(r: &sqlx::sqlite::SqliteRow) -> DomainResult<LicenseRecord> {
    Ok(LicenseRecord {
        license_id: r.get("license_id"),
        tenant_id: r.get("tenant_id"),
        store_name: r.get("store_name"),
        device_id: r.get("device_id"),
        tier: SubscriptionTier::from_str_checked(&r.get::<String, _>("tier"))?,
        state: LicenseState::from_str_checked(&r.get::<String, _>("state"))?,
        subscription_ends_at_unix: r.get("subscription_ends_at_unix"),
        grace_ends_at_unix: r.get("grace_ends_at_unix"),
        created_at_unix: r.get("created_at_unix"),
        updated_at_unix: r.get("updated_at_unix"),
    })
}

fn decode_pg_invoice(r: &sqlx::postgres::PgRow) -> DomainResult<InvoiceRecord> {
    Ok(InvoiceRecord {
        invoice_id: r.get("invoice_id"),
        license_id: r.get("license_id"),
        tenant_id: r.get("tenant_id"),
        store_name: r.get("store_name"),
        tier: SubscriptionTier::from_str_checked(&r.get::<String, _>("tier"))?,
        base_amount_idr: r.get("base_amount_idr"),
        unique_discount_idr: r.get("unique_discount_idr"),
        payable_amount_idr: r.get("payable_amount_idr"),
        qris_payload: r.get("qris_payload"),
        status: r.get("status"),
        created_at_unix: r.get("created_at_unix"),
        expires_at_unix: r.get("expires_at_unix"),
        paid_at_unix: r.get("paid_at_unix"),
        approved_by: r.get("approved_by"),
    })
}

fn decode_sqlite_invoice(r: &sqlx::sqlite::SqliteRow) -> DomainResult<InvoiceRecord> {
    Ok(InvoiceRecord {
        invoice_id: r.get("invoice_id"),
        license_id: r.get("license_id"),
        tenant_id: r.get("tenant_id"),
        store_name: r.get("store_name"),
        tier: SubscriptionTier::from_str_checked(&r.get::<String, _>("tier"))?,
        base_amount_idr: r.get("base_amount_idr"),
        unique_discount_idr: r.get("unique_discount_idr"),
        payable_amount_idr: r.get("payable_amount_idr"),
        qris_payload: r.get("qris_payload"),
        status: r.get("status"),
        created_at_unix: r.get("created_at_unix"),
        expires_at_unix: r.get("expires_at_unix"),
        paid_at_unix: r.get("paid_at_unix"),
        approved_by: r.get("approved_by"),
    })
}
