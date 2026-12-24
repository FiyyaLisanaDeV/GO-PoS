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

const SCHEMA_SQL_SETTINGS: &str = r#"
CREATE TABLE IF NOT EXISTS system_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at_unix BIGINT NOT NULL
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
            }
        }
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
