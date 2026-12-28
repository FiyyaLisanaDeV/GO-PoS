use crate::db::LicenseDb;
use pos_core::{DomainError, DomainResult};
use serde::{Deserialize, Serialize};
use sqlx::Row;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CloudAccountRecord {
    pub account_id: String,
    pub email: String,
    #[serde(skip_serializing)]
    pub password_hash: Option<String>,
    pub google_sub: Option<String>,
    pub full_name: String,
    pub store_name: String,
    pub business_mode: String,
    pub tenant_id: String,
    pub role: String,
    pub assigned_outlet_id: Option<String>,
    pub edition_id: String,
    pub max_outlets: i64,
    pub max_devices: i64,
    pub admin_notes: String,
    pub email_verified: bool,
    pub is_disabled: bool,
    pub last_login_at_unix: i64,
    pub created_at_unix: i64,
    pub updated_at_unix: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CloudSessionRecord {
    pub session_id: String,
    pub account_id: String,
    pub device_id: String,
    pub device_name: String,
    pub platform: String,
    #[serde(skip_serializing)]
    pub token_hash: String,
    pub expires_at_unix: i64,
    pub revoked_at_unix: Option<i64>,
    pub created_at_unix: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PasswordResetOtpRecord {
    pub otp_id: String,
    pub account_id: String,
    pub email: String,
    #[serde(skip_serializing)]
    pub otp_hash: String,
    pub otp_debug_plain: Option<String>,
    pub expires_at_unix: i64,
    pub attempts: i64,
    pub used_at_unix: Option<i64>,
    pub created_at_unix: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OAuthStateRecord {
    pub state: String,
    pub device_id: String,
    pub redirect_uri: String,
    pub ticket: Option<String>,
    pub account_id: Option<String>,
    pub expires_at_unix: i64,
    pub created_at_unix: i64,
}

pub const SCHEMA_SQL_CLOUD_ACCOUNTS: &str = r#"
CREATE TABLE IF NOT EXISTS cloud_accounts (
    account_id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT,
    google_sub TEXT UNIQUE,
    full_name TEXT NOT NULL DEFAULT '',
    store_name TEXT NOT NULL DEFAULT '',
    business_mode TEXT NOT NULL DEFAULT 'RETAIL',
    tenant_id TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'OWNER',
    assigned_outlet_id TEXT,
    edition_id TEXT NOT NULL DEFAULT 'all',
    max_outlets BIGINT NOT NULL DEFAULT 3,
    max_devices BIGINT NOT NULL DEFAULT 5,
    admin_notes TEXT NOT NULL DEFAULT '',
    email_verified BIGINT NOT NULL DEFAULT 0,
    is_disabled BIGINT NOT NULL DEFAULT 0,
    last_login_at_unix BIGINT NOT NULL DEFAULT 0,
    created_at_unix BIGINT NOT NULL,
    updated_at_unix BIGINT NOT NULL
)
"#;

pub const SCHEMA_SQL_CLOUD_SESSIONS: &str = r#"
CREATE TABLE IF NOT EXISTS cloud_sessions (
    session_id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    device_id TEXT NOT NULL,
    device_name TEXT NOT NULL DEFAULT '',
    platform TEXT NOT NULL DEFAULT 'android',
    token_hash TEXT NOT NULL UNIQUE,
    expires_at_unix BIGINT NOT NULL,
    revoked_at_unix BIGINT,
    created_at_unix BIGINT NOT NULL
)
"#;

pub const SCHEMA_SQL_PASSWORD_RESET_OTPS: &str = r#"
CREATE TABLE IF NOT EXISTS password_reset_otps (
    otp_id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    email TEXT NOT NULL,
    otp_hash TEXT NOT NULL,
    otp_debug_plain TEXT,
    expires_at_unix BIGINT NOT NULL,
    attempts BIGINT NOT NULL DEFAULT 0,
    used_at_unix BIGINT,
    created_at_unix BIGINT NOT NULL
)
"#;

pub const SCHEMA_SQL_OAUTH_STATES: &str = r#"
CREATE TABLE IF NOT EXISTS oauth_states (
    state TEXT PRIMARY KEY,
    device_id TEXT NOT NULL,
    redirect_uri TEXT NOT NULL,
    ticket TEXT,
    account_id TEXT,
    expires_at_unix BIGINT NOT NULL,
    created_at_unix BIGINT NOT NULL
)
"#;

fn map_account_pg(row: &sqlx::postgres::PgRow) -> CloudAccountRecord {
    CloudAccountRecord {
        account_id: row.get("account_id"),
        email: row.get("email"),
        password_hash: row.get("password_hash"),
        google_sub: row.get("google_sub"),
        full_name: row.get("full_name"),
        store_name: row.get("store_name"),
        business_mode: row.get("business_mode"),
        tenant_id: row.get("tenant_id"),
        role: row.try_get("role").unwrap_or_else(|_| "OWNER".to_string()),
        assigned_outlet_id: row.try_get("assigned_outlet_id").unwrap_or(None),
        edition_id: row.try_get("edition_id").unwrap_or_else(|_| "all".to_string()),
        max_outlets: row.try_get("max_outlets").unwrap_or(3),
        max_devices: row.try_get("max_devices").unwrap_or(5),
        admin_notes: row.try_get("admin_notes").unwrap_or_default(),
        email_verified: row.get::<i64, _>("email_verified") != 0,
        is_disabled: row.get::<i64, _>("is_disabled") != 0,
        last_login_at_unix: row.get("last_login_at_unix"),
        created_at_unix: row.get("created_at_unix"),
        updated_at_unix: row.get("updated_at_unix"),
    }
}

fn map_account_sqlite(row: &sqlx::sqlite::SqliteRow) -> CloudAccountRecord {
    CloudAccountRecord {
        account_id: row.get("account_id"),
        email: row.get("email"),
        password_hash: row.get("password_hash"),
        google_sub: row.get("google_sub"),
        full_name: row.get("full_name"),
        store_name: row.get("store_name"),
        business_mode: row.get("business_mode"),
        tenant_id: row.get("tenant_id"),
        role: row.try_get("role").unwrap_or_else(|_| "OWNER".to_string()),
        assigned_outlet_id: row.try_get("assigned_outlet_id").unwrap_or(None),
        edition_id: row.try_get("edition_id").unwrap_or_else(|_| "all".to_string()),
        max_outlets: row.try_get("max_outlets").unwrap_or(3),
        max_devices: row.try_get("max_devices").unwrap_or(5),
        admin_notes: row.try_get("admin_notes").unwrap_or_default(),
        email_verified: row.get::<i64, _>("email_verified") != 0,
        is_disabled: row.get::<i64, _>("is_disabled") != 0,
        last_login_at_unix: row.get("last_login_at_unix"),
        created_at_unix: row.get("created_at_unix"),
        updated_at_unix: row.get("updated_at_unix"),
    }
}

fn map_session_pg(row: &sqlx::postgres::PgRow) -> CloudSessionRecord {
    CloudSessionRecord {
        session_id: row.get("session_id"),
        account_id: row.get("account_id"),
        device_id: row.get("device_id"),
        device_name: row.get("device_name"),
        platform: row.get("platform"),
        token_hash: row.get("token_hash"),
        expires_at_unix: row.get("expires_at_unix"),
        revoked_at_unix: row.get("revoked_at_unix"),
        created_at_unix: row.get("created_at_unix"),
    }
}

fn map_session_sqlite(row: &sqlx::sqlite::SqliteRow) -> CloudSessionRecord {
    CloudSessionRecord {
        session_id: row.get("session_id"),
        account_id: row.get("account_id"),
        device_id: row.get("device_id"),
        device_name: row.get("device_name"),
        platform: row.get("platform"),
        token_hash: row.get("token_hash"),
        expires_at_unix: row.get("expires_at_unix"),
        revoked_at_unix: row.get("revoked_at_unix"),
        created_at_unix: row.get("created_at_unix"),
    }
}

fn map_otp_pg(row: &sqlx::postgres::PgRow) -> PasswordResetOtpRecord {
    PasswordResetOtpRecord {
        otp_id: row.get("otp_id"),
        account_id: row.get("account_id"),
        email: row.get("email"),
        otp_hash: row.get("otp_hash"),
        otp_debug_plain: row.get("otp_debug_plain"),
        expires_at_unix: row.get("expires_at_unix"),
        attempts: row.get("attempts"),
        used_at_unix: row.get("used_at_unix"),
        created_at_unix: row.get("created_at_unix"),
    }
}

fn map_otp_sqlite(row: &sqlx::sqlite::SqliteRow) -> PasswordResetOtpRecord {
    PasswordResetOtpRecord {
        otp_id: row.get("otp_id"),
        account_id: row.get("account_id"),
        email: row.get("email"),
        otp_hash: row.get("otp_hash"),
        otp_debug_plain: row.get("otp_debug_plain"),
        expires_at_unix: row.get("expires_at_unix"),
        attempts: row.get("attempts"),
        used_at_unix: row.get("used_at_unix"),
        created_at_unix: row.get("created_at_unix"),
    }
}

impl LicenseDb {
    pub async fn migrate_auth_tables(&self) -> DomainResult<()> {
        for ddl in [
            SCHEMA_SQL_CLOUD_ACCOUNTS,
            SCHEMA_SQL_CLOUD_SESSIONS,
            SCHEMA_SQL_PASSWORD_RESET_OTPS,
            SCHEMA_SQL_OAUTH_STATES,
        ] {
            match self {
                LicenseDb::Postgres(pool) => {
                    sqlx::query(ddl)
                        .execute(pool)
                        .await
                        .map_err(|e| DomainError::Database(e.to_string()))?;
                }
                LicenseDb::Sqlite(pool) => {
                    sqlx::query(ddl)
                        .execute(pool)
                        .await
                        .map_err(|e| DomainError::Database(e.to_string()))?;
                }
            }
        }
        // Migrasi idempoten untuk DB produksi yang sudah ada (kompatibel Postgres & SQLite)
        for alter in [
            "ALTER TABLE cloud_accounts ADD COLUMN role TEXT NOT NULL DEFAULT 'OWNER'",
            "ALTER TABLE cloud_accounts ADD COLUMN assigned_outlet_id TEXT",
            "ALTER TABLE cloud_accounts ADD COLUMN edition_id TEXT NOT NULL DEFAULT 'all'",
            "ALTER TABLE cloud_accounts ADD COLUMN max_outlets BIGINT NOT NULL DEFAULT 3",
            "ALTER TABLE cloud_accounts ADD COLUMN max_devices BIGINT NOT NULL DEFAULT 5",
            "ALTER TABLE cloud_accounts ADD COLUMN admin_notes TEXT NOT NULL DEFAULT ''",
        ] {
            let res: Result<(), sqlx::Error> = match self {
                LicenseDb::Postgres(pool) => sqlx::query(alter).execute(pool).await.map(|_| ()),
                LicenseDb::Sqlite(pool) => sqlx::query(alter).execute(pool).await.map(|_| ()),
            };
            if let Err(err) = res {
                let msg = err.to_string().to_ascii_lowercase();
                if !msg.contains("duplicate column") && !msg.contains("already exists") {
                    return Err(DomainError::Database(err.to_string()));
                }
            }
        }
        Ok(())
    }

    pub async fn get_account_by_email(&self, email: &str) -> DomainResult<Option<CloudAccountRecord>> {
        let norm = email.trim().to_ascii_lowercase();
        match self {
            LicenseDb::Postgres(pool) => {
                let row = sqlx::query("SELECT * FROM cloud_accounts WHERE email = $1")
                    .bind(&norm)
                    .fetch_optional(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(row.as_ref().map(map_account_pg))
            }
            LicenseDb::Sqlite(pool) => {
                let row = sqlx::query("SELECT * FROM cloud_accounts WHERE email = ?1")
                    .bind(&norm)
                    .fetch_optional(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(row.as_ref().map(map_account_sqlite))
            }
        }
    }

    pub async fn get_account_by_id(&self, account_id: &str) -> DomainResult<Option<CloudAccountRecord>> {
        match self {
            LicenseDb::Postgres(pool) => {
                let row = sqlx::query("SELECT * FROM cloud_accounts WHERE account_id = $1")
                    .bind(account_id)
                    .fetch_optional(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(row.as_ref().map(map_account_pg))
            }
            LicenseDb::Sqlite(pool) => {
                let row = sqlx::query("SELECT * FROM cloud_accounts WHERE account_id = ?1")
                    .bind(account_id)
                    .fetch_optional(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(row.as_ref().map(map_account_sqlite))
            }
        }
    }

    pub async fn get_account_by_google_sub(
        &self,
        google_sub: &str,
    ) -> DomainResult<Option<CloudAccountRecord>> {
        match self {
            LicenseDb::Postgres(pool) => {
                let row = sqlx::query("SELECT * FROM cloud_accounts WHERE google_sub = $1")
                    .bind(google_sub)
                    .fetch_optional(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(row.as_ref().map(map_account_pg))
            }
            LicenseDb::Sqlite(pool) => {
                let row = sqlx::query("SELECT * FROM cloud_accounts WHERE google_sub = ?1")
                    .bind(google_sub)
                    .fetch_optional(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(row.as_ref().map(map_account_sqlite))
            }
        }
    }

    pub async fn create_cloud_account(&self, rec: &CloudAccountRecord) -> DomainResult<()> {
        let ev = if rec.email_verified { 1i64 } else { 0i64 };
        let dis = if rec.is_disabled { 1i64 } else { 0i64 };
        match self {
            LicenseDb::Postgres(pool) => {
                sqlx::query(
                    "INSERT INTO cloud_accounts (account_id, email, password_hash, google_sub, full_name, store_name, business_mode, tenant_id, role, assigned_outlet_id, edition_id, max_outlets, max_devices, admin_notes, email_verified, is_disabled, last_login_at_unix, created_at_unix, updated_at_unix)
                     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)",
                )
                .bind(&rec.account_id)
                .bind(&rec.email)
                .bind(&rec.password_hash)
                .bind(&rec.google_sub)
                .bind(&rec.full_name)
                .bind(&rec.store_name)
                .bind(&rec.business_mode)
                .bind(&rec.tenant_id)
                .bind(&rec.role)
                .bind(&rec.assigned_outlet_id)
                .bind(&rec.edition_id)
                .bind(rec.max_outlets)
                .bind(rec.max_devices)
                .bind(&rec.admin_notes)
                .bind(ev)
                .bind(dis)
                .bind(rec.last_login_at_unix)
                .bind(rec.created_at_unix)
                .bind(rec.updated_at_unix)
                .execute(pool)
                .await
                .map_err(|e| DomainError::Database(e.to_string()))?;
            }
            LicenseDb::Sqlite(pool) => {
                sqlx::query(
                    "INSERT INTO cloud_accounts (account_id, email, password_hash, google_sub, full_name, store_name, business_mode, tenant_id, role, assigned_outlet_id, edition_id, max_outlets, max_devices, admin_notes, email_verified, is_disabled, last_login_at_unix, created_at_unix, updated_at_unix)
                     VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17,?18,?19)",
                )
                .bind(&rec.account_id)
                .bind(&rec.email)
                .bind(&rec.password_hash)
                .bind(&rec.google_sub)
                .bind(&rec.full_name)
                .bind(&rec.store_name)
                .bind(&rec.business_mode)
                .bind(&rec.tenant_id)
                .bind(&rec.role)
                .bind(&rec.assigned_outlet_id)
                .bind(&rec.edition_id)
                .bind(rec.max_outlets)
                .bind(rec.max_devices)
                .bind(&rec.admin_notes)
                .bind(ev)
                .bind(dis)
                .bind(rec.last_login_at_unix)
                .bind(rec.created_at_unix)
                .bind(rec.updated_at_unix)
                .execute(pool)
                .await
                .map_err(|e| DomainError::Database(e.to_string()))?;
            }
        }
        Ok(())
    }

    pub async fn touch_account_login(&self, account_id: &str, now: i64) -> DomainResult<()> {
        match self {
            LicenseDb::Postgres(pool) => {
                sqlx::query("UPDATE cloud_accounts SET last_login_at_unix = $1, updated_at_unix = $1 WHERE account_id = $2")
                    .bind(now)
                    .bind(account_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
            LicenseDb::Sqlite(pool) => {
                sqlx::query("UPDATE cloud_accounts SET last_login_at_unix = ?1, updated_at_unix = ?1 WHERE account_id = ?2")
                    .bind(now)
                    .bind(account_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
        }
        Ok(())
    }

    pub async fn link_google_sub(&self, account_id: &str, google_sub: &str, now: i64) -> DomainResult<()> {
        match self {
            LicenseDb::Postgres(pool) => {
                sqlx::query("UPDATE cloud_accounts SET google_sub = $1, email_verified = 1, updated_at_unix = $2 WHERE account_id = $3")
                    .bind(google_sub)
                    .bind(now)
                    .bind(account_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
            LicenseDb::Sqlite(pool) => {
                sqlx::query("UPDATE cloud_accounts SET google_sub = ?1, email_verified = 1, updated_at_unix = ?2 WHERE account_id = ?3")
                    .bind(google_sub)
                    .bind(now)
                    .bind(account_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
        }
        Ok(())
    }

    pub async fn update_account_profile(
        &self,
        account_id: &str,
        full_name: &str,
        store_name: &str,
        business_mode: &str,
        now: i64,
    ) -> DomainResult<()> {
        match self {
            LicenseDb::Postgres(pool) => {
                sqlx::query("UPDATE cloud_accounts SET full_name = $1, store_name = $2, business_mode = $3, updated_at_unix = $4 WHERE account_id = $5")
                    .bind(full_name)
                    .bind(store_name)
                    .bind(business_mode)
                    .bind(now)
                    .bind(account_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
            LicenseDb::Sqlite(pool) => {
                sqlx::query("UPDATE cloud_accounts SET full_name = ?1, store_name = ?2, business_mode = ?3, updated_at_unix = ?4 WHERE account_id = ?5")
                    .bind(full_name)
                    .bind(store_name)
                    .bind(business_mode)
                    .bind(now)
                    .bind(account_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
        }
        Ok(())
    }

    pub async fn update_account_password(
        &self,
        account_id: &str,
        password_hash: &str,
        now: i64,
    ) -> DomainResult<()> {
        match self {
            LicenseDb::Postgres(pool) => {
                sqlx::query("UPDATE cloud_accounts SET password_hash = $1, updated_at_unix = $2 WHERE account_id = $3")
                    .bind(password_hash)
                    .bind(now)
                    .bind(account_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
            LicenseDb::Sqlite(pool) => {
                sqlx::query("UPDATE cloud_accounts SET password_hash = ?1, updated_at_unix = ?2 WHERE account_id = ?3")
                    .bind(password_hash)
                    .bind(now)
                    .bind(account_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
        }
        Ok(())
    }

    pub async fn set_account_disabled(&self, account_id: &str, disabled: bool, now: i64) -> DomainResult<()> {
        let dis = if disabled { 1i64 } else { 0i64 };
        match self {
            LicenseDb::Postgres(pool) => {
                sqlx::query("UPDATE cloud_accounts SET is_disabled = $1, updated_at_unix = $2 WHERE account_id = $3")
                    .bind(dis)
                    .bind(now)
                    .bind(account_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
            LicenseDb::Sqlite(pool) => {
                sqlx::query("UPDATE cloud_accounts SET is_disabled = ?1, updated_at_unix = ?2 WHERE account_id = ?3")
                    .bind(dis)
                    .bind(now)
                    .bind(account_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
        }
        Ok(())
    }

    pub async fn list_cloud_accounts(&self) -> DomainResult<Vec<CloudAccountRecord>> {
        match self {
            LicenseDb::Postgres(pool) => {
                let rows = sqlx::query("SELECT * FROM cloud_accounts ORDER BY created_at_unix DESC LIMIT 200")
                    .fetch_all(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(rows.iter().map(map_account_pg).collect())
            }
            LicenseDb::Sqlite(pool) => {
                let rows = sqlx::query("SELECT * FROM cloud_accounts ORDER BY created_at_unix DESC LIMIT 200")
                    .fetch_all(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(rows.iter().map(map_account_sqlite).collect())
            }
        }
    }

    pub async fn create_cloud_session(&self, sess: &CloudSessionRecord) -> DomainResult<()> {
        match self {
            LicenseDb::Postgres(pool) => {
                sqlx::query(
                    "INSERT INTO cloud_sessions (session_id, account_id, device_id, device_name, platform, token_hash, expires_at_unix, revoked_at_unix, created_at_unix)
                     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
                )
                .bind(&sess.session_id)
                .bind(&sess.account_id)
                .bind(&sess.device_id)
                .bind(&sess.device_name)
                .bind(&sess.platform)
                .bind(&sess.token_hash)
                .bind(sess.expires_at_unix)
                .bind(sess.revoked_at_unix)
                .bind(sess.created_at_unix)
                .execute(pool)
                .await
                .map_err(|e| DomainError::Database(e.to_string()))?;
            }
            LicenseDb::Sqlite(pool) => {
                sqlx::query(
                    "INSERT INTO cloud_sessions (session_id, account_id, device_id, device_name, platform, token_hash, expires_at_unix, revoked_at_unix, created_at_unix)
                     VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
                )
                .bind(&sess.session_id)
                .bind(&sess.account_id)
                .bind(&sess.device_id)
                .bind(&sess.device_name)
                .bind(&sess.platform)
                .bind(&sess.token_hash)
                .bind(sess.expires_at_unix)
                .bind(sess.revoked_at_unix)
                .bind(sess.created_at_unix)
                .execute(pool)
                .await
                .map_err(|e| DomainError::Database(e.to_string()))?;
            }
        }
        Ok(())
    }

    pub async fn get_session_by_token_hash(
        &self,
        token_hash: &str,
    ) -> DomainResult<Option<CloudSessionRecord>> {
        match self {
            LicenseDb::Postgres(pool) => {
                let row = sqlx::query("SELECT * FROM cloud_sessions WHERE token_hash = $1")
                    .bind(token_hash)
                    .fetch_optional(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(row.as_ref().map(map_session_pg))
            }
            LicenseDb::Sqlite(pool) => {
                let row = sqlx::query("SELECT * FROM cloud_sessions WHERE token_hash = ?1")
                    .bind(token_hash)
                    .fetch_optional(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(row.as_ref().map(map_session_sqlite))
            }
        }
    }

    pub async fn list_active_sessions_for_account(
        &self,
        account_id: &str,
        now: i64,
    ) -> DomainResult<Vec<CloudSessionRecord>> {
        match self {
            LicenseDb::Postgres(pool) => {
                let rows = sqlx::query(
                    "SELECT * FROM cloud_sessions WHERE account_id = $1 AND revoked_at_unix IS NULL AND expires_at_unix > $2 ORDER BY created_at_unix DESC",
                )
                .bind(account_id)
                .bind(now)
                .fetch_all(pool)
                .await
                .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(rows.iter().map(map_session_pg).collect())
            }
            LicenseDb::Sqlite(pool) => {
                let rows = sqlx::query(
                    "SELECT * FROM cloud_sessions WHERE account_id = ?1 AND revoked_at_unix IS NULL AND expires_at_unix > ?2 ORDER BY created_at_unix DESC",
                )
                .bind(account_id)
                .bind(now)
                .fetch_all(pool)
                .await
                .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(rows.iter().map(map_session_sqlite).collect())
            }
        }
    }

    pub async fn revoke_session(&self, session_id: &str, account_id: &str, now: i64) -> DomainResult<()> {
        match self {
            LicenseDb::Postgres(pool) => {
                sqlx::query("UPDATE cloud_sessions SET revoked_at_unix = $1 WHERE session_id = $2 AND account_id = $3")
                    .bind(now)
                    .bind(session_id)
                    .bind(account_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
            LicenseDb::Sqlite(pool) => {
                sqlx::query("UPDATE cloud_sessions SET revoked_at_unix = ?1 WHERE session_id = ?2 AND account_id = ?3")
                    .bind(now)
                    .bind(session_id)
                    .bind(account_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
        }
        Ok(())
    }

    pub async fn revoke_all_sessions_for_account(&self, account_id: &str, now: i64) -> DomainResult<()> {
        match self {
            LicenseDb::Postgres(pool) => {
                sqlx::query("UPDATE cloud_sessions SET revoked_at_unix = $1 WHERE account_id = $2 AND revoked_at_unix IS NULL")
                    .bind(now)
                    .bind(account_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
            LicenseDb::Sqlite(pool) => {
                sqlx::query("UPDATE cloud_sessions SET revoked_at_unix = ?1 WHERE account_id = ?2 AND revoked_at_unix IS NULL")
                    .bind(now)
                    .bind(account_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
        }
        Ok(())
    }

    pub async fn count_distinct_accounts_on_device(&self, device_id: &str) -> DomainResult<i64> {
        match self {
            LicenseDb::Postgres(pool) => {
                let row = sqlx::query("SELECT COUNT(DISTINCT account_id) AS cnt FROM cloud_sessions WHERE device_id = $1")
                    .bind(device_id)
                    .fetch_one(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(row.get("cnt"))
            }
            LicenseDb::Sqlite(pool) => {
                let row = sqlx::query("SELECT COUNT(DISTINCT account_id) AS cnt FROM cloud_sessions WHERE device_id = ?1")
                    .bind(device_id)
                    .fetch_one(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(row.get("cnt"))
            }
        }
    }

    pub async fn insert_password_reset_otp(&self, rec: &PasswordResetOtpRecord) -> DomainResult<()> {
        match self {
            LicenseDb::Postgres(pool) => {
                sqlx::query(
                    "INSERT INTO password_reset_otps (otp_id, account_id, email, otp_hash, otp_debug_plain, expires_at_unix, attempts, used_at_unix, created_at_unix)
                     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
                )
                .bind(&rec.otp_id)
                .bind(&rec.account_id)
                .bind(&rec.email)
                .bind(&rec.otp_hash)
                .bind(&rec.otp_debug_plain)
                .bind(rec.expires_at_unix)
                .bind(rec.attempts)
                .bind(rec.used_at_unix)
                .bind(rec.created_at_unix)
                .execute(pool)
                .await
                .map_err(|e| DomainError::Database(e.to_string()))?;
            }
            LicenseDb::Sqlite(pool) => {
                sqlx::query(
                    "INSERT INTO password_reset_otps (otp_id, account_id, email, otp_hash, otp_debug_plain, expires_at_unix, attempts, used_at_unix, created_at_unix)
                     VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)",
                )
                .bind(&rec.otp_id)
                .bind(&rec.account_id)
                .bind(&rec.email)
                .bind(&rec.otp_hash)
                .bind(&rec.otp_debug_plain)
                .bind(rec.expires_at_unix)
                .bind(rec.attempts)
                .bind(rec.used_at_unix)
                .bind(rec.created_at_unix)
                .execute(pool)
                .await
                .map_err(|e| DomainError::Database(e.to_string()))?;
            }
        }
        Ok(())
    }

    pub async fn get_latest_active_otp_for_email(
        &self,
        email: &str,
    ) -> DomainResult<Option<PasswordResetOtpRecord>> {
        let norm = email.trim().to_ascii_lowercase();
        match self {
            LicenseDb::Postgres(pool) => {
                let row = sqlx::query(
                    "SELECT * FROM password_reset_otps WHERE email = $1 AND used_at_unix IS NULL ORDER BY created_at_unix DESC LIMIT 1",
                )
                .bind(&norm)
                .fetch_optional(pool)
                .await
                .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(row.as_ref().map(map_otp_pg))
            }
            LicenseDb::Sqlite(pool) => {
                let row = sqlx::query(
                    "SELECT * FROM password_reset_otps WHERE email = ?1 AND used_at_unix IS NULL ORDER BY created_at_unix DESC LIMIT 1",
                )
                .bind(&norm)
                .fetch_optional(pool)
                .await
                .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(row.as_ref().map(map_otp_sqlite))
            }
        }
    }

    pub async fn list_recent_debug_otps(&self, now: i64) -> DomainResult<Vec<PasswordResetOtpRecord>> {
        match self {
            LicenseDb::Postgres(pool) => {
                let rows = sqlx::query(
                    "SELECT * FROM password_reset_otps WHERE otp_debug_plain IS NOT NULL AND used_at_unix IS NULL AND expires_at_unix > $1 ORDER BY created_at_unix DESC LIMIT 20",
                )
                .bind(now)
                .fetch_all(pool)
                .await
                .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(rows.iter().map(map_otp_pg).collect())
            }
            LicenseDb::Sqlite(pool) => {
                let rows = sqlx::query(
                    "SELECT * FROM password_reset_otps WHERE otp_debug_plain IS NOT NULL AND used_at_unix IS NULL AND expires_at_unix > ?1 ORDER BY created_at_unix DESC LIMIT 20",
                )
                .bind(now)
                .fetch_all(pool)
                .await
                .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(rows.iter().map(map_otp_sqlite).collect())
            }
        }
    }

    pub async fn increment_otp_attempts(&self, otp_id: &str) -> DomainResult<()> {
        match self {
            LicenseDb::Postgres(pool) => {
                sqlx::query("UPDATE password_reset_otps SET attempts = attempts + 1 WHERE otp_id = $1")
                    .bind(otp_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
            LicenseDb::Sqlite(pool) => {
                sqlx::query("UPDATE password_reset_otps SET attempts = attempts + 1 WHERE otp_id = ?1")
                    .bind(otp_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
        }
        Ok(())
    }

    pub async fn mark_otp_used(&self, otp_id: &str, now: i64) -> DomainResult<()> {
        match self {
            LicenseDb::Postgres(pool) => {
                sqlx::query("UPDATE password_reset_otps SET used_at_unix = $1, otp_debug_plain = NULL WHERE otp_id = $2")
                    .bind(now)
                    .bind(otp_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
            LicenseDb::Sqlite(pool) => {
                sqlx::query("UPDATE password_reset_otps SET used_at_unix = ?1, otp_debug_plain = NULL WHERE otp_id = ?2")
                    .bind(now)
                    .bind(otp_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
        }
        Ok(())
    }

    pub async fn insert_oauth_state(&self, rec: &OAuthStateRecord) -> DomainResult<()> {
        match self {
            LicenseDb::Postgres(pool) => {
                sqlx::query(
                    "INSERT INTO oauth_states (state, device_id, redirect_uri, ticket, account_id, expires_at_unix, created_at_unix)
                     VALUES ($1,$2,$3,$4,$5,$6,$7)",
                )
                .bind(&rec.state)
                .bind(&rec.device_id)
                .bind(&rec.redirect_uri)
                .bind(&rec.ticket)
                .bind(&rec.account_id)
                .bind(rec.expires_at_unix)
                .bind(rec.created_at_unix)
                .execute(pool)
                .await
                .map_err(|e| DomainError::Database(e.to_string()))?;
            }
            LicenseDb::Sqlite(pool) => {
                sqlx::query(
                    "INSERT INTO oauth_states (state, device_id, redirect_uri, ticket, account_id, expires_at_unix, created_at_unix)
                     VALUES (?1,?2,?3,?4,?5,?6,?7)",
                )
                .bind(&rec.state)
                .bind(&rec.device_id)
                .bind(&rec.redirect_uri)
                .bind(&rec.ticket)
                .bind(&rec.account_id)
                .bind(rec.expires_at_unix)
                .bind(rec.created_at_unix)
                .execute(pool)
                .await
                .map_err(|e| DomainError::Database(e.to_string()))?;
            }
        }
        Ok(())
    }

    pub async fn get_oauth_state(&self, state: &str) -> DomainResult<Option<OAuthStateRecord>> {
        match self {
            LicenseDb::Postgres(pool) => {
                let row = sqlx::query("SELECT * FROM oauth_states WHERE state = $1")
                    .bind(state)
                    .fetch_optional(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(row.map(|r| OAuthStateRecord {
                    state: r.get("state"),
                    device_id: r.get("device_id"),
                    redirect_uri: r.get("redirect_uri"),
                    ticket: r.get("ticket"),
                    account_id: r.get("account_id"),
                    expires_at_unix: r.get("expires_at_unix"),
                    created_at_unix: r.get("created_at_unix"),
                }))
            }
            LicenseDb::Sqlite(pool) => {
                let row = sqlx::query("SELECT * FROM oauth_states WHERE state = ?1")
                    .bind(state)
                    .fetch_optional(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(row.map(|r| OAuthStateRecord {
                    state: r.get("state"),
                    device_id: r.get("device_id"),
                    redirect_uri: r.get("redirect_uri"),
                    ticket: r.get("ticket"),
                    account_id: r.get("account_id"),
                    expires_at_unix: r.get("expires_at_unix"),
                    created_at_unix: r.get("created_at_unix"),
                }))
            }
        }
    }

    pub async fn attach_oauth_ticket(
        &self,
        state: &str,
        ticket: &str,
        account_id: &str,
        expires_at_unix: i64,
    ) -> DomainResult<()> {
        match self {
            LicenseDb::Postgres(pool) => {
                sqlx::query("UPDATE oauth_states SET ticket = $1, account_id = $2, expires_at_unix = $3 WHERE state = $4")
                    .bind(ticket)
                    .bind(account_id)
                    .bind(expires_at_unix)
                    .bind(state)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
            LicenseDb::Sqlite(pool) => {
                sqlx::query("UPDATE oauth_states SET ticket = ?1, account_id = ?2, expires_at_unix = ?3 WHERE state = ?4")
                    .bind(ticket)
                    .bind(account_id)
                    .bind(expires_at_unix)
                    .bind(state)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
        }
        Ok(())
    }

    pub async fn consume_oauth_ticket(&self, ticket: &str, now: i64) -> DomainResult<Option<OAuthStateRecord>> {
        let found = match self {
            LicenseDb::Postgres(pool) => {
                let row = sqlx::query("SELECT * FROM oauth_states WHERE ticket = $1")
                    .bind(ticket)
                    .fetch_optional(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                row.map(|r| OAuthStateRecord {
                    state: r.get("state"),
                    device_id: r.get("device_id"),
                    redirect_uri: r.get("redirect_uri"),
                    ticket: r.get("ticket"),
                    account_id: r.get("account_id"),
                    expires_at_unix: r.get("expires_at_unix"),
                    created_at_unix: r.get("created_at_unix"),
                })
            }
            LicenseDb::Sqlite(pool) => {
                let row = sqlx::query("SELECT * FROM oauth_states WHERE ticket = ?1")
                    .bind(ticket)
                    .fetch_optional(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                row.map(|r| OAuthStateRecord {
                    state: r.get("state"),
                    device_id: r.get("device_id"),
                    redirect_uri: r.get("redirect_uri"),
                    ticket: r.get("ticket"),
                    account_id: r.get("account_id"),
                    expires_at_unix: r.get("expires_at_unix"),
                    created_at_unix: r.get("created_at_unix"),
                })
            }
        };
        if let Some(rec) = found {
            match self {
                LicenseDb::Postgres(pool) => {
                    sqlx::query("DELETE FROM oauth_states WHERE state = $1")
                        .bind(&rec.state)
                        .execute(pool)
                        .await
                        .ok();
                }
                LicenseDb::Sqlite(pool) => {
                    sqlx::query("DELETE FROM oauth_states WHERE state = ?1")
                        .bind(&rec.state)
                        .execute(pool)
                        .await
                        .ok();
                }
            }
            if rec.expires_at_unix >= now {
                return Ok(Some(rec));
            }
        }
        Ok(None)
    }

    pub async fn delete_cloud_account_permanently(&self, account_id: &str) -> DomainResult<()> {
        match self {
            LicenseDb::Postgres(pool) => {
                sqlx::query("DELETE FROM cloud_sessions WHERE account_id = $1")
                    .bind(account_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                sqlx::query("DELETE FROM password_reset_otps WHERE account_id = $1")
                    .bind(account_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                sqlx::query("DELETE FROM oauth_states WHERE account_id = $1")
                    .bind(account_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                sqlx::query("DELETE FROM cloud_accounts WHERE account_id = $1")
                    .bind(account_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
            LicenseDb::Sqlite(pool) => {
                sqlx::query("DELETE FROM cloud_sessions WHERE account_id = ?1")
                    .bind(account_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                sqlx::query("DELETE FROM password_reset_otps WHERE account_id = ?1")
                    .bind(account_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                sqlx::query("DELETE FROM oauth_states WHERE account_id = ?1")
                    .bind(account_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                sqlx::query("DELETE FROM cloud_accounts WHERE account_id = ?1")
                    .bind(account_id)
                    .execute(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
            }
        }
        Ok(())
    }

    pub async fn list_accounts_by_tenant(&self, tenant_id: &str) -> DomainResult<Vec<CloudAccountRecord>> {
        match self {
            LicenseDb::Postgres(pool) => {
                let rows = sqlx::query("SELECT * FROM cloud_accounts WHERE tenant_id = $1 ORDER BY created_at_unix ASC")
                    .bind(tenant_id)
                    .fetch_all(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(rows.iter().map(map_account_pg).collect())
            }
            LicenseDb::Sqlite(pool) => {
                let rows = sqlx::query("SELECT * FROM cloud_accounts WHERE tenant_id = ?1 ORDER BY created_at_unix ASC")
                    .bind(tenant_id)
                    .fetch_all(pool)
                    .await
                    .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(rows.iter().map(map_account_sqlite).collect())
            }
        }
    }

    pub async fn admin_update_account(&self, rec: &CloudAccountRecord) -> DomainResult<()> {
        let dis = if rec.is_disabled { 1i64 } else { 0i64 };
        match self {
            LicenseDb::Postgres(pool) => {
                sqlx::query(
                    "UPDATE cloud_accounts
                     SET full_name = $1, store_name = $2, business_mode = $3, role = $4,
                         assigned_outlet_id = $5, edition_id = $6, max_outlets = $7, max_devices = $8,
                         admin_notes = $9, is_disabled = $10, updated_at_unix = $11
                     WHERE account_id = $12",
                )
                .bind(&rec.full_name)
                .bind(&rec.store_name)
                .bind(&rec.business_mode)
                .bind(&rec.role)
                .bind(&rec.assigned_outlet_id)
                .bind(&rec.edition_id)
                .bind(rec.max_outlets)
                .bind(rec.max_devices)
                .bind(&rec.admin_notes)
                .bind(dis)
                .bind(rec.updated_at_unix)
                .bind(&rec.account_id)
                .execute(pool)
                .await
                .map_err(|e| DomainError::Database(e.to_string()))?;
            }
            LicenseDb::Sqlite(pool) => {
                sqlx::query(
                    "UPDATE cloud_accounts
                     SET full_name = ?1, store_name = ?2, business_mode = ?3, role = ?4,
                         assigned_outlet_id = ?5, edition_id = ?6, max_outlets = ?7, max_devices = ?8,
                         admin_notes = ?9, is_disabled = ?10, updated_at_unix = ?11
                     WHERE account_id = ?12",
                )
                .bind(&rec.full_name)
                .bind(&rec.store_name)
                .bind(&rec.business_mode)
                .bind(&rec.role)
                .bind(&rec.assigned_outlet_id)
                .bind(&rec.edition_id)
                .bind(rec.max_outlets)
                .bind(rec.max_devices)
                .bind(&rec.admin_notes)
                .bind(dis)
                .bind(rec.updated_at_unix)
                .bind(&rec.account_id)
                .execute(pool)
                .await
                .map_err(|e| DomainError::Database(e.to_string()))?;
            }
        }
        Ok(())
    }

    pub async fn count_active_sessions_for_account(&self, account_id: &str, now: i64) -> DomainResult<i64> {
        match self {
            LicenseDb::Postgres(pool) => {
                let row = sqlx::query(
                    "SELECT COUNT(*) AS c FROM cloud_sessions WHERE account_id = $1 AND revoked_at_unix IS NULL AND expires_at_unix > $2",
                )
                .bind(account_id)
                .bind(now)
                .fetch_one(pool)
                .await
                .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(row.get::<i64, _>("c"))
            }
            LicenseDb::Sqlite(pool) => {
                let row = sqlx::query(
                    "SELECT COUNT(*) AS c FROM cloud_sessions WHERE account_id = ?1 AND revoked_at_unix IS NULL AND expires_at_unix > ?2",
                )
                .bind(account_id)
                .bind(now)
                .fetch_one(pool)
                .await
                .map_err(|e| DomainError::Database(e.to_string()))?;
                Ok(row.get::<i64, _>("c"))
            }
        }
    }
}

