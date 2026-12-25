pub mod auth;
pub mod backup;
pub mod catalog;
pub mod diagnostics;
pub mod excel;
pub mod operations;
pub mod outbox;
pub mod patch;
pub mod tax;
pub mod transactions;

use pos_core::hlc::{new_ulid, next_hlc, now_iso};
use pos_core::rbac::Role;
use pos_core::{DomainError, DomainResult};
use r2d2::{CustomizeConnection, Pool};
use r2d2_sqlite::SqliteConnectionManager;
use rusqlite::{Connection, params};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

const MIGRATIONS: &[(&str, &str)] = &[
    (
        "0001_init_core_schema",
        include_str!("../../../migrations/0001_init_core_schema.sql"),
    ),
    (
        "0002_fts5_search_indexes",
        include_str!("../../../migrations/0002_fts5_search_indexes.sql"),
    ),
    (
        "0003_sync_outbox_and_dlq",
        include_str!("../../../migrations/0003_sync_outbox_and_dlq.sql"),
    ),
    (
        "0004_enterprise_antifraud_rbac",
        include_str!("../../../migrations/0004_enterprise_antifraud_rbac.sql"),
    ),
    (
        "0005_tax_assistant_and_enhancements",
        include_str!("../../../migrations/0005_tax_assistant_and_enhancements.sql"),
    ),
    (
        "0006_product_sku_code_and_expense_meta",
        include_str!("../../../migrations/0006_product_sku_code_and_expense_meta.sql"),
    ),
    (
        "0007_production_hardening",
        include_str!("../../../migrations/0007_production_hardening.sql"),
    ),
    (
        "0008_operational_logic_fixes",
        include_str!("../../../migrations/0008_operational_logic_fixes.sql"),
    ),
    (
        "0009_log_center_diagnostics",
        include_str!("../../../migrations/0009_log_center_diagnostics.sql"),
    ),
    (
        "0010_fix_variant_units_and_stock",
        include_str!("../../../migrations/0010_fix_variant_units_and_stock.sql"),
    ),
];

#[derive(Debug, Clone)]
pub struct AuthContext {
    pub user_id: String,
    pub full_name: String,
    pub store_id: String,
    pub role: Role,
    pub permissions: HashMap<String, bool>,
    pub device_id: String,
}

#[derive(Debug)]
struct SqlitePragmaCustomizer;

impl CustomizeConnection<Connection, rusqlite::Error> for SqlitePragmaCustomizer {
    fn on_acquire(&self, conn: &mut Connection) -> Result<(), rusqlite::Error> {
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA foreign_keys = ON;
             PRAGMA busy_timeout = 5000;",
        )
    }
}

#[derive(Clone)]
pub struct Database {
    pool: Pool<SqliteConnectionManager>,
    db_path: Option<PathBuf>,
    device_id: String,
}

impl Database {
    pub fn open_file(path: impl AsRef<Path>) -> DomainResult<Self> {
        let path_buf = path.as_ref().to_path_buf();
        if let Some(parent) = path_buf.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| DomainError::Database(format!("Gagal membuat folder DB: {e}")))?;
        }
        let manager = SqliteConnectionManager::file(&path_buf);
        let pool = Pool::builder()
            .max_size(8)
            .connection_customizer(Box::new(SqlitePragmaCustomizer))
            .build(manager)
            .map_err(|e| DomainError::Database(e.to_string()))?;

        let mut db = Self {
            pool,
            db_path: Some(path_buf),
            device_id: String::new(),
        };
        db.run_migrations()?;
        db.device_id = db.ensure_device_id()?;
        db.seed_initial_data_if_empty()?;
        db.cleanup_legacy_arisca_seed_data()?;
        db.ensure_dev_account()?;
        Ok(db)
    }

    pub fn open_in_memory() -> DomainResult<Self> {
        let manager = SqliteConnectionManager::memory();
        let pool = Pool::builder()
            .max_size(1)
            .connection_customizer(Box::new(SqlitePragmaCustomizer))
            .build(manager)
            .map_err(|e| DomainError::Database(e.to_string()))?;

        let mut db = Self {
            pool,
            db_path: None,
            device_id: "test-device".to_string(),
        };
        db.run_migrations()?;
        db.device_id = db.ensure_device_id()?;
        db.seed_initial_data_if_empty()?;
        db.cleanup_legacy_arisca_seed_data()?;
        db.ensure_dev_account()?;
        Ok(db)
    }

    pub fn conn(&self) -> DomainResult<r2d2::PooledConnection<SqliteConnectionManager>> {
        self.pool
            .get()
            .map_err(|e| DomainError::Database(format!("Pool error: {e}")))
    }

    pub fn device_id(&self) -> &str {
        &self.device_id
    }

    pub fn db_path(&self) -> Option<&Path> {
        self.db_path.as_deref()
    }

    fn run_migrations(&self) -> DomainResult<()> {
        let conn = self.conn()?;
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS schema_migrations (
                version TEXT PRIMARY KEY,
                applied_at TEXT NOT NULL
            );",
        )
        .map_err(map_db_err)?;

        for (version, sql) in MIGRATIONS {
            let applied: i64 = conn
                .query_row(
                    "SELECT COUNT(1) FROM schema_migrations WHERE version = ?1",
                    params![version],
                    |r| r.get(0),
                )
                .map_err(map_db_err)?;

            if applied == 0 {
                let res = conn.execute_batch(sql);
                let _ = conn.execute_batch("PRAGMA foreign_keys = ON;");
                res.map_err(|e| DomainError::Database(format!("Migration {version} failed: {e}")))?;
                conn.execute(
                    "INSERT INTO schema_migrations(version, applied_at) VALUES (?1, ?2)",
                    params![version, now_iso()],
                )
                .map_err(map_db_err)?;
            }
        }
        Ok(())
    }

    pub fn get_sync_state(&self, key: &str) -> Option<String> {
        let conn = self.conn().ok()?;
        conn.query_row(
            "SELECT value FROM sync_state WHERE key = ?1",
            params![key],
            |r| r.get(0),
        )
        .ok()
    }

    pub fn set_sync_state(&self, key: &str, value: &str) -> DomainResult<()> {
        let conn = self.conn()?;
        conn.execute(
            "INSERT INTO sync_state (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )
        .map_err(map_db_err)?;
        Ok(())
    }

    fn ensure_device_id(&self) -> DomainResult<String> {
        let conn = self.conn()?;
        let existing: Option<String> = conn
            .query_row(
                "SELECT value FROM sync_state WHERE key = 'device_id'",
                [],
                |r| r.get(0),
            )
            .ok();

        if let Some(id) = existing {
            return Ok(id);
        }

        let new_id = format!("DEV-{}", &new_ulid()[18..]);
        conn.execute(
            "INSERT OR REPLACE INTO sync_state(key, value) VALUES ('device_id', ?1)",
            params![new_id],
        )
        .map_err(map_db_err)?;
        conn.execute(
            "INSERT OR IGNORE INTO sync_state(key, value) VALUES ('terminal_prefix', 'T1')",
            [],
        )
        .map_err(map_db_err)?;
        conn.execute(
            "INSERT OR IGNORE INTO sync_state(key, value) VALUES ('last_pull_seq', '0')",
            [],
        )
        .map_err(map_db_err)?;
        Ok(new_id)
    }

    /// Seeds a clean, neutral GO PoS store with default staff accounts, payment methods,
    /// and a single starter category (`Umum`) — no third-party store/product/customer data.
    fn seed_initial_data_if_empty(&self) -> DomainResult<()> {
        let mut conn = self.conn()?;
        let store_count: i64 = conn
            .query_row("SELECT COUNT(1) FROM stores", [], |r| r.get(0))
            .map_err(map_db_err)?;
        if store_count > 0 {
            return Ok(());
        }

        let tx = conn.transaction().map_err(map_db_err)?;
        let now = now_iso();
        let hlc = next_hlc(&self.device_id);
        let store_id = "01JPOSSTOREARISCAPLASTIK01".to_string();

        tx.execute(
            "INSERT INTO stores (id, name, address, phone, receipt_header, receipt_footer, tax_rate_bps, allow_neg_stock, updated_hlc, created_at, updated_at)
             VALUES (?1, 'GO PoS', '', '', '', 'Terima kasih telah berbelanja!', 0, 1, ?2, ?3, ?3)",
            params![store_id, hlc, now],
        )
        .map_err(map_db_err)?;

        // Default Owner, Kasir, Admin Stok & Admin Keuangan accounts
        let owner_id = "01JPOSUSEROWNER00000000001";
        let kasir_id = "01JPOSUSERKASIR00000000002";
        let stok_id = "01JPOSUSERSTOK000000000003";
        let keuangan_id = "01JPOSUSERKEUANGAN00000004";
        let owner_pw = auth::hash_secret("owner123")?;
        let owner_pin = auth::hash_secret("123456")?;
        let kasir_pw = auth::hash_secret("kasir123")?;
        let kasir_pin = auth::hash_secret("111111")?;
        let stok_pw = auth::hash_secret("stok123")?;
        let stok_pin = auth::hash_secret("222222")?;
        let keuangan_pw = auth::hash_secret("keuangan123")?;
        let keuangan_pin = auth::hash_secret("333333")?;

        tx.execute(
            "INSERT INTO users (id, store_id, username, full_name, role, password_hash, pin_hash, permissions_json, is_active, updated_hlc, created_at, updated_at)
             VALUES (?1, ?2, 'owner', 'Owner', 'OWNER', ?3, ?4, '{}', 1, ?5, ?6, ?6)",
            params![owner_id, store_id, owner_pw, owner_pin, hlc, now],
        )
        .map_err(map_db_err)?;

        tx.execute(
            "INSERT INTO users (id, store_id, username, full_name, role, password_hash, pin_hash, permissions_json, is_active, updated_hlc, created_at, updated_at)
             VALUES (?1, ?2, 'kasir', 'Kasir 1', 'KASIR', ?3, ?4, '{}', 1, ?5, ?6, ?6)",
            params![kasir_id, store_id, kasir_pw, kasir_pin, hlc, now],
        )
        .map_err(map_db_err)?;

        tx.execute(
            "INSERT INTO users (id, store_id, username, full_name, role, password_hash, pin_hash, permissions_json, is_active, updated_hlc, created_at, updated_at)
             VALUES (?1, ?2, 'stok', 'Admin Stok Gudang', 'ADMIN_STOK', ?3, ?4, '{}', 1, ?5, ?6, ?6)",
            params![stok_id, store_id, stok_pw, stok_pin, hlc, now],
        )
        .map_err(map_db_err)?;

        tx.execute(
            "INSERT INTO users (id, store_id, username, full_name, role, password_hash, pin_hash, permissions_json, is_active, updated_hlc, created_at, updated_at)
             VALUES (?1, ?2, 'keuangan', 'Admin Keuangan', 'ADMIN_KEUANGAN', ?3, ?4, '{}', 1, ?5, ?6, ?6)",
            params![keuangan_id, store_id, keuangan_pw, keuangan_pin, hlc, now],
        )
        .map_err(map_db_err)?;

        // Payment Methods
        let pm_cash = "01JPOSPMETHODCASH000000001";
        let methods = [
            (pm_cash, "Cash", "CASH", 1),
            ("01JPOSPMETHODQRIS000000002", "QRIS", "QRIS", 2),
            ("01JPOSPMETHODTRNS000000003", "Transfer Bank", "TRANSFER", 3),
            ("01JPOSPMETHODEWLT000000004", "E-Wallet", "EWALLET", 4),
        ];
        for (id, name, kind, order) in methods {
            tx.execute(
                "INSERT INTO payment_methods (id, store_id, name, kind, is_active, sort_order, updated_hlc)
                 VALUES (?1, ?2, ?3, ?4, 1, ?5, ?6)",
                params![id, store_id, name, kind, order, hlc],
            )
            .map_err(map_db_err)?;
        }

        // Single neutral starter category
        tx.execute(
            "INSERT INTO categories (id, store_id, name, initial_code, updated_hlc, created_at, updated_at)
             VALUES ('01JPOSCATUMUM0000000000001', ?1, 'Umum', 'UM', ?2, ?3, ?3)",
            params![store_id, hlc, now],
        )
        .map_err(map_db_err)?;

        tx.commit().map_err(map_db_err)?;
        Ok(())
    }

    /// One-time idempotent cleanup for existing installs upgraded from older versions
    /// that previously seeded "Toko Plastik Arisca" sample data. Never deletes user-created data.
    fn cleanup_legacy_arisca_seed_data(&self) -> DomainResult<()> {
        let mut conn = self.conn()?;
        let already_cleaned: Option<String> = conn
            .query_row(
                "SELECT value FROM sync_state WHERE key = 'legacy_arisca_cleaned_v1'",
                [],
                |r| r.get(0),
            )
            .ok();
        if already_cleaned.as_deref() == Some("1") {
            return Ok(());
        }

        let tx = conn.transaction().map_err(map_db_err)?;
        let now = now_iso();
        let hlc = next_hlc(&self.device_id);

        // 1. Neutralize legacy seeded store identity fields if untouched
        tx.execute(
            "UPDATE stores
             SET name = CASE WHEN UPPER(TRIM(name)) IN ('ARISCA PLASTIK', 'TOKO PLASTIK ARISCA') THEN 'GO PoS' ELSE name END,
                 address = CASE WHEN TRIM(address) = 'Jl. Bunggasi, Anduonohu Kendari' THEN '' ELSE address END,
                 phone = CASE WHEN TRIM(phone) = '0812-4567-8900' THEN '' ELSE phone END,
                 receipt_header = CASE WHEN TRIM(receipt_header) = 'Grosir & Eceran Kemasan Plastik' THEN '' ELSE receipt_header END,
                 receipt_footer = CASE WHEN LOWER(receipt_footer) LIKE '%arisca plastik%' OR LOWER(receipt_footer) LIKE '%toko plastik arisca%' THEN 'Terima kasih telah berbelanja!' ELSE receipt_footer END,
                 updated_at = ?1",
            params![now],
        )
        .map_err(map_db_err)?;

        // 2. Neutralize legacy cashier display name
        tx.execute(
            "UPDATE users SET full_name = 'Kasir 1', updated_at = ?1 WHERE full_name = 'Kasir 1 (Anduonohu)'",
            params![now],
        )
        .map_err(map_db_err)?;

        // 3. Remove legacy seeded sample transactions (#2187, #2186) & sample expense
        tx.execute(
            "DELETE FROM transaction_payments WHERE transaction_id IN ('01JPOSTX000000000000002187', '01JPOSTX000000000000002186')",
            [],
        )
        .map_err(map_db_err)?;
        tx.execute(
            "DELETE FROM transaction_items WHERE transaction_id IN ('01JPOSTX000000000000002187', '01JPOSTX000000000000002186')",
            [],
        )
        .map_err(map_db_err)?;
        tx.execute(
            "DELETE FROM transactions WHERE id IN ('01JPOSTX000000000000002187', '01JPOSTX000000000000002186')",
            [],
        )
        .map_err(map_db_err)?;
        tx.execute(
            "DELETE FROM expenses WHERE id = '01JPOSEXPENSE0000000000001' AND name = 'ekspedisi lintas abadi'",
            [],
        )
        .map_err(map_db_err)?;

        // 4. Remove legacy seeded customers only if not referenced by any remaining transaction
        tx.execute(
            "DELETE FROM customers
             WHERE id IN (
               '01JPOSCUSTKIOSLTF000000001',
               '01JPOSCUSTDAHLAN0000000002',
               '01JPOSCUSTARWIN00000000004',
               '01JPOSCUSTEDHAS00000000005',
               '01JPOSCUSTDAPURYR000000006',
               '01JPOSCUSTCATERNG000000007'
             )
             AND id NOT IN (SELECT customer_id FROM transactions WHERE customer_id IS NOT NULL)",
            [],
        )
        .map_err(map_db_err)?;

        // 5. Remove legacy seeded wholesale tiers & products only if unreferenced by remaining transactions
        tx.execute(
            "DELETE FROM wholesale_prices
             WHERE id IN ('01JPOSWHOLESALE00000000001', '01JPOSWHOLESALE00000000002', '01JPOSWHOLESALE00000000003')",
            [],
        )
        .map_err(map_db_err)?;
        tx.execute(
            "DELETE FROM products
             WHERE id IN (
               '01JPOSPROD0000000000000001','01JPOSPROD0000000000000002','01JPOSPROD0000000000000003',
               '01JPOSPROD0000000000000004','01JPOSPROD0000000000000005','01JPOSPROD0000000000000006',
               '01JPOSPROD0000000000000007','01JPOSPROD0000000000000008','01JPOSPROD0000000000000009',
               '01JPOSPROD0000000000000010','01JPOSPROD0000000000000011','01JPOSPROD0000000000000012'
             )
             AND id NOT IN (SELECT product_id FROM transaction_items WHERE product_id IS NOT NULL)",
            [],
        )
        .map_err(map_db_err)?;

        // 6. Remove legacy seeded categories only if no products remain in them
        tx.execute(
            "DELETE FROM categories
             WHERE id IN (
               '01JPOSCATBENANG00000000001','01JPOSCATDOSSNK00000000002','01JPOSCATGELASP00000000003',
               '01JPOSCATKANTON00000000004','01JPOSCATKERTAS00000000005','01JPOSCATTISSU000000000006'
             )
             AND id NOT IN (SELECT category_id FROM products WHERE category_id IS NOT NULL)",
            [],
        )
        .map_err(map_db_err)?;

        // Ensure at least one neutral starter category exists
        let cat_count: i64 = tx
            .query_row("SELECT COUNT(1) FROM categories", [], |r| r.get(0))
            .unwrap_or(0);
        if cat_count == 0 {
            if let Ok(store_id) = tx.query_row::<String, _, _>(
                "SELECT id FROM stores ORDER BY created_at ASC LIMIT 1",
                [],
                |r| r.get(0),
            ) {
                tx.execute(
                    "INSERT OR IGNORE INTO categories (id, store_id, name, initial_code, updated_hlc, created_at, updated_at)
                     VALUES ('01JPOSCATUMUM0000000000001', ?1, 'Umum', 'UM', ?2, ?3, ?3)",
                    params![store_id, hlc, now],
                )
                .map_err(map_db_err)?;
            }
        }

        // Neutralize legacy taxpayer_name if still ARISCA
        tx.execute(
            "UPDATE tax_profiles
             SET taxpayer_name = 'GO PoS', updated_at = ?1
             WHERE UPPER(TRIM(taxpayer_name)) IN ('ARISCA PLASTIK', 'TOKO PLASTIK ARISCA')",
            params![now],
        )
        .ok();

        tx.execute(
            "INSERT OR REPLACE INTO sync_state(key, value) VALUES ('legacy_arisca_cleaned_v1', '1')",
            [],
        )
        .map_err(map_db_err)?;

        tx.commit().map_err(map_db_err)?;
        Ok(())
    }

    /// Ensures the built-in `dev` diagnostic account exists in both `users` and `enterprise_users`.
    pub fn ensure_dev_account(&self) -> DomainResult<()> {
        let conn = self.conn()?;
        let store_id: Option<String> = conn
            .query_row(
                "SELECT id FROM stores ORDER BY created_at ASC LIMIT 1",
                [],
                |r| r.get(0),
            )
            .ok();
        let Some(store_id) = store_id else {
            return Ok(());
        };

        let dev_count: i64 = conn
            .query_row(
                "SELECT COUNT(1) FROM users WHERE username = 'dev'",
                [],
                |r| r.get(0),
            )
            .unwrap_or(0);
        if dev_count == 0 {
            let now = now_iso();
            let hlc = next_hlc(&self.device_id);
            let dev_pw = auth::hash_secret("dev12345")?;
            let dev_pin = auth::hash_secret("999999")?;
            conn.execute(
                "INSERT OR IGNORE INTO users (id, store_id, username, full_name, role, password_hash, pin_hash, permissions_json, is_active, updated_hlc, created_at, updated_at)
                 VALUES ('01JPOSUSERDEV0000000000005', ?1, 'dev', 'System Developer', 'DEV', ?2, ?3, '{}', 1, ?4, ?5, ?5)",
                params![store_id, dev_pw, dev_pin, hlc, now],
            )
            .map_err(map_db_err)?;
            conn.execute(
                "INSERT OR IGNORE INTO enterprise_users (id, store_id, username, full_name, role_code, password_hash, pin_hash, is_active, created_at, updated_at)
                 VALUES ('01JPOSUSERDEV0000000000005', ?1, 'dev', 'System Developer', 'DEV', ?2, ?3, 1, ?4, ?4)",
                params![store_id, dev_pw, dev_pin, now],
            )
            .map_err(map_db_err)?;
        }
        Ok(())
    }
}

pub(crate) fn map_db_err(e: rusqlite::Error) -> DomainError {
    DomainError::Database(e.to_string())
}
