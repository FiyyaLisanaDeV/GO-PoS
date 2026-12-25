use pos_core::models::{StockMovementType, TransactionStatus};
use pos_db::catalog::{ProductQuery, StockAdjustInput, UpsertProductInput, WholesaleTierInput};
use pos_db::transactions::{CheckoutItemRequest, CheckoutRequest};
use pos_db::{AuthContext, Database};

fn seed_test_fixtures(db: &Database, owner_ctx: &AuthContext) -> (String, String) {
    let prod_wholesale = db
        .upsert_product(
            owner_ctx,
            UpsertProductInput {
                id: None,
                category_id: Some("01JPOSCATUMUM0000000000001".into()),
                sku_code: Some("UJI-008".into()),
                name: "Produk Grosir Uji".into(),
                barcode: Some("2000000090008".into()),
                barcode_type: Some("EAN13".into()),
                photo_path: None,
                unit: "pcs".into(),
                has_variants: false,
                track_stock: true,
                stock_qty: 640.0,
                min_stock_alert: Some(5.0),
                cost_price: 7_500,
                sell_price: 9_500,
                is_favorite: Some(true),
                variants: None,
            },
        )
        .unwrap();
    db.set_wholesale_tiers(
        owner_ctx,
        &prod_wholesale.id,
        None,
        &[
            WholesaleTierInput {
                min_qty: 20.0,
                wholesale_price: 8_800,
            },
            WholesaleTierInput {
                min_qty: 50.0,
                wholesale_price: 8_200,
            },
        ],
    )
    .unwrap();

    let prod_stock = db
        .upsert_product(
            owner_ctx,
            UpsertProductInput {
                id: None,
                category_id: Some("01JPOSCATUMUM0000000000001".into()),
                sku_code: Some("UJI-007".into()),
                name: "Produk Stok Uji".into(),
                barcode: Some("2000000090007".into()),
                barcode_type: Some("EAN13".into()),
                photo_path: None,
                unit: "box".into(),
                has_variants: false,
                track_stock: true,
                stock_qty: 1.0,
                min_stock_alert: Some(5.0),
                cost_price: 640_000,
                sell_price: 700_000,
                is_favorite: Some(false),
                variants: None,
            },
        )
        .unwrap();

    (prod_wholesale.id, prod_stock.id)
}

#[test]
fn rbac_strips_cost_and_profit_for_kasir_at_db_boundary() {
    let db = Database::open_in_memory().expect("open in-memory db");

    let (_owner_user, owner_ctx) = db.login_with_password("owner", "owner123").expect("owner login");
    let (_kasir_user, kasir_ctx) = db.login_with_password("kasir", "kasir123").expect("kasir login");
    let (prod_wholesale_id, _) = seed_test_fixtures(&db, &owner_ctx);

    // Verify default store is clean GO PoS (no Toko Plastik Arisca)
    let owner_dash = db.get_dashboard_summary(&owner_ctx).unwrap();
    assert_eq!(owner_dash.store.name, "GO PoS");
    assert!(owner_dash.today_profit.is_some());

    let owner_prods = db.list_products(&owner_ctx, &ProductQuery::default()).unwrap();
    assert!(!owner_prods.is_empty());
    assert!(owner_prods[0].cost_price.is_some());

    // Kasir NEVER receives profit or cost_price
    let kasir_dash = db.get_dashboard_summary(&kasir_ctx).unwrap();
    assert!(kasir_dash.today_profit.is_none());

    let kasir_prods = db.list_products(&kasir_ctx, &ProductQuery::default()).unwrap();
    assert!(kasir_prods.iter().all(|p| p.cost_price.is_none()));

    // Kasir is blocked from Owner-only deletion & reports
    let tx = db
        .create_transaction(
            &kasir_ctx,
            CheckoutRequest {
                customer_id: None,
                shift_id: None,
                items: vec![CheckoutItemRequest {
                    product_id: prod_wholesale_id,
                    variant_id: None,
                    qty: 1.0,
                    line_discount: None,
                }],
                order_discount: None,
                payment_method_id: "01JPOSPMETHODCASH000000001".into(),
                paid_amount: 10_000,
                payment_reference: None,
                payments: None,
                discount_override_pin: None,
                discount_approval_id: None,
            },
        )
        .unwrap();
    assert!(db.delete_transaction(&kasir_ctx, &tx.id).is_err());
    assert!(db.get_reports_bundle(&kasir_ctx, "2020-01-01", "2030-12-31").is_err());
}

#[test]
fn atomic_offline_checkout_applies_wholesale_deducts_stock_and_enqueues_outbox() {
    let db = Database::open_in_memory().unwrap();
    let (_, kasir_ctx) = db.login_with_password("kasir", "kasir123").unwrap();
    let (_, owner_ctx) = db.login_with_password("owner", "owner123").unwrap();
    let (prod_wholesale_id, _) = seed_test_fixtures(&db, &owner_ctx);

    // Produk Grosir Uji: stock=640, sell=9500, wholesale >= 20 -> 8800
    let tx = db
        .create_transaction(
            &kasir_ctx,
            CheckoutRequest {
                customer_id: None,
                shift_id: None,
                items: vec![CheckoutItemRequest {
                    product_id: prod_wholesale_id,
                    variant_id: None,
                    qty: 25.0,
                    line_discount: None,
                }],
                order_discount: None,
                payment_method_id: "01JPOSPMETHODCASH000000001".into(),
                paid_amount: 250_000,
                payment_reference: None,
                payments: None,
                discount_override_pin: None,
                discount_approval_id: None,
            },
        )
        .unwrap();

    assert_eq!(tx.status, TransactionStatus::Completed);
    assert_eq!(tx.total_amount, 220_000); // 25 * 8800 (wholesale tier applied!)
    assert_eq!(tx.change_amount, 30_000);
    assert!(tx.items[0].is_wholesale);
    assert!(tx.profit.is_none()); // Stripped for Kasir!

    // Stock deducted atomically (640 - 25 = 615)
    let prods = db.list_products(&owner_ctx, &ProductQuery {
        search: Some("Produk Grosir Uji".into()),
        ..Default::default()
    }).unwrap();
    assert_eq!(prods[0].stock_qty, 615.0);

    // Outbox event enqueued in same commit
    let outbox = db.fetch_pending_outbox(10).unwrap();
    assert!(outbox.iter().any(|ev| ev.event_type == "TX_CREATED"));

    // Cancel with Owner PIN override restores stock back to 640
    let cancelled = db
        .cancel_transaction(&kasir_ctx, &tx.id, "Salah input", Some("123456"))
        .unwrap();
    assert_eq!(cancelled.status, TransactionStatus::Cancelled);

    let prods_after = db.list_products(&owner_ctx, &ProductQuery {
        search: Some("Produk Grosir Uji".into()),
        ..Default::default()
    }).unwrap();
    assert_eq!(prods_after[0].stock_qty, 640.0);
}

#[test]
fn stock_adjustments_excel_export_and_online_backup_work() {
    let db = Database::open_in_memory().unwrap();
    let (_, owner_ctx) = db.login_with_password("owner", "owner123").unwrap();
    let (prod_wholesale_id, prod_stock_id) = seed_test_fixtures(&db, &owner_ctx);

    let mov = db
        .adjust_stock(
            &owner_ctx,
            StockAdjustInput {
                product_id: prod_stock_id,
                variant_id: None,
                movement_type: StockMovementType::Restock,
                quantity: 10.0,
                note: "Masuk dari supplier".into(),
            },
        )
        .unwrap();
    assert_eq!(mov.stock_after, 11.0);

    db.create_transaction(
        &owner_ctx,
        CheckoutRequest {
            customer_id: None,
            shift_id: None,
            items: vec![CheckoutItemRequest {
                product_id: prod_wholesale_id,
                variant_id: None,
                qty: 2.0,
                line_discount: None,
            }],
            order_discount: None,
            payment_method_id: "01JPOSPMETHODCASH000000001".into(),
            paid_amount: 20_000,
            payment_reference: None,
            payments: None,
            discount_override_pin: None,
            discount_approval_id: None,
        },
    )
    .unwrap();

    let dir = tempfile::tempdir().unwrap();
    let xlsx_path = dir.path().join("transaksi.xlsx");
    let count = db.export_transactions_xlsx(&owner_ctx, &xlsx_path).unwrap();
    assert!(count >= 1);
    assert!(xlsx_path.exists());

    let bak_path = dir.path().join("backup.db");
    db.backup_to_file(&owner_ctx, &bak_path).unwrap();
    assert!(bak_path.exists());
}

#[test]
fn production_hardening_shift_split_pay_discount_cap_tax_and_reset() {
    use pos_db::tax::TaxProfileRecord;
    use pos_db::transactions::CheckoutPaymentLeg;

    let db = Database::open_in_memory().unwrap();
    let (_, kasir_ctx) = db.login_with_password("kasir", "kasir123").unwrap();
    let (_, owner_ctx) = db.login_with_password("owner", "owner123").unwrap();
    let (prod_wholesale_id, _) = seed_test_fixtures(&db, &owner_ctx);

    // 1. Open shift & verify mirrored shift_id never causes FK constraint error on checkout
    let shift = db.open_shift(&kasir_ctx, 200_000, "Shift pagi").unwrap();

    // 2. Kasir >5% discount must be rejected in Rust without Owner PIN
    let blocked = db.create_transaction(
        &kasir_ctx,
        CheckoutRequest {
            customer_id: None,
            shift_id: Some(shift.id.clone()),
            items: vec![CheckoutItemRequest {
                product_id: prod_wholesale_id.clone(),
                variant_id: None,
                qty: 2.0,
                line_discount: None,
            }],
            order_discount: Some(5_000), // > 5% of 19,000
            payment_method_id: "01JPOSPMETHODCASH000000001".into(),
            paid_amount: 14_000,
            payment_reference: None,
            payments: None,
            discount_override_pin: None,
            discount_approval_id: None,
        },
    );
    assert!(blocked.is_err(), "Kasir >5% discount must be blocked without Owner PIN");

    // 3. Atomic split payment + duplicate line items deduct stock cumulatively (640 - 3 - 2 = 635)
    let split_tx = db
        .create_transaction(
            &kasir_ctx,
            CheckoutRequest {
                customer_id: None,
                shift_id: Some(shift.id.clone()),
                items: vec![
                    CheckoutItemRequest {
                        product_id: prod_wholesale_id.clone(),
                        variant_id: None,
                        qty: 3.0,
                        line_discount: None,
                    },
                    CheckoutItemRequest {
                        product_id: prod_wholesale_id.clone(),
                        variant_id: None,
                        qty: 2.0,
                        line_discount: None,
                    },
                ],
                order_discount: None,
                payment_method_id: "01JPOSPMETHODCASH000000001".into(),
                paid_amount: 47_500,
                payment_reference: None,
                payments: Some(vec![
                    CheckoutPaymentLeg {
                        payment_method_id: "01JPOSPMETHODCASH000000001".into(),
                        amount: 20_000,
                        reference_no: None,
                    },
                    CheckoutPaymentLeg {
                        payment_method_id: "01JPOSPMETHODQRIS000000002".into(),
                        amount: 27_500,
                        reference_no: Some("QR-01".into()),
                    },
                ]),
                discount_override_pin: None,
                discount_approval_id: None,
            },
        )
        .unwrap();
    assert_eq!(split_tx.status, TransactionStatus::Completed);
    assert_eq!(split_tx.payments.len(), 2);

    let prod_after = db
        .list_products(
            &owner_ctx,
            &ProductQuery {
                search: Some("Produk Grosir Uji".into()),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(prod_after[0].stock_qty, 635.0);

    // 4. Cannot add partial payment to COMPLETED or CANCELLED transaction
    assert!(
        db.add_partial_payment(&kasir_ctx, &split_tx.id, "01JPOSPMETHODCASH000000001", 1000, "")
            .is_err()
    );
    db.cancel_transaction(&owner_ctx, &split_tx.id, "Test void", None)
        .unwrap();
    assert!(
        db.add_partial_payment(&kasir_ctx, &split_tx.id, "01JPOSPMETHODCASH000000001", 1000, "")
            .is_err()
    );

    // 5. Tax SQLite persistence survives snapshot reload
    db.upsert_tax_profile(
        &owner_ctx,
        TaxProfileRecord {
            store_id: owner_ctx.store_id.clone(),
            tax_scheme: "UMKM_OP".into(),
            npwp: "1234567890123456".into(),
            nitku: "0001".into(),
            taxpayer_name: "GO PoS Uji".into(),
            is_pkp: false,
            umkm_start_year: 2024,
            use_pmk131_dpp: true,
            updated_at: String::new(),
        },
    )
    .unwrap();
    let snap = db.get_tax_snapshot(&owner_ctx).unwrap();
    assert_eq!(snap.profile.npwp, "1234567890123456");

    // 6. Go-Live Reset Demo Data rejects wrong password & clears demo data on correct Owner password
    assert!(db.reset_demo_data(&owner_ctx, "wrongpass").is_err());
    db.reset_demo_data(&owner_ctx, "owner123").unwrap();
    let remaining_prods = db.list_products(&owner_ctx, &ProductQuery::default()).unwrap();
    assert!(remaining_prods.is_empty());
}

#[test]
fn dev_account_and_log_center_diagnostics_isolation_and_health_check() {
    use pos_core::DomainError;
    use pos_core::models::{DiagnosticLogInput, DiagnosticLogQuery};
    use pos_core::rbac::Role;

    let db = Database::open_in_memory().unwrap();

    // 1. DEV account exists & can log in by password and PIN
    let (_, dev_ctx) = db.login_with_password("dev", "dev12345").unwrap();
    assert_eq!(dev_ctx.role, Role::Dev);
    let (_, dev_pin_ctx) = db.login_with_pin("999999").unwrap();
    assert_eq!(dev_pin_ctx.role, Role::Dev);

    let (_, owner_ctx) = db.login_with_password("owner", "owner123").unwrap();
    let (_, kasir_ctx) = db.login_with_password("kasir", "kasir123").unwrap();

    // 2. list_users hides DEV from OWNER, but DEV can see it
    let owner_visible_users = db.list_users(&owner_ctx).unwrap();
    assert!(owner_visible_users.iter().all(|u| u.role != Role::Dev && u.username != "dev"));
    let dev_visible_users = db.list_users(&dev_ctx).unwrap();
    assert!(dev_visible_users.iter().any(|u| u.role == Role::Dev && u.username == "dev"));

    // 3. ViewDiagnostics forbids OWNER and KASIR
    assert!(matches!(
        db.list_diagnostic_logs(&owner_ctx, DiagnosticLogQuery::default()),
        Err(DomainError::Forbidden(_))
    ));
    assert!(matches!(
        db.list_diagnostic_logs(&kasir_ctx, DiagnosticLogQuery::default()),
        Err(DomainError::Forbidden(_))
    ));
    assert!(matches!(
        db.get_diagnostic_summary(&owner_ctx),
        Err(DomainError::Forbidden(_))
    ));
    assert!(matches!(
        db.clear_diagnostic_logs(&owner_ctx),
        Err(DomainError::Forbidden(_))
    ));
    assert!(matches!(
        db.run_backend_health_check(&owner_ctx),
        Err(DomainError::Forbidden(_))
    ));

    // 4. Append, query, filter, summarize, and clear diagnostic logs
    let entries = vec![
        DiagnosticLogInput {
            id: None,
            trace_id: "trace-1".into(),
            timestamp: Some("2026-12-12T10:00:00Z".into()),
            level: "INFO".into(),
            layer: "IPC_CORE".into(),
            action_name: "create_transaction".into(),
            ui_route: "/pos".into(),
            user_id: Some(kasir_ctx.user_id.clone()),
            user_role: Some("KASIR".into()),
            duration_ms: 42,
            status_code: "OK".into(),
            request_json: "{}".into(),
            response_json: "{}".into(),
            anomaly_detail: None,
        },
        DiagnosticLogInput {
            id: None,
            trace_id: "trace-2".into(),
            timestamp: Some("2026-12-12T10:01:00Z".into()),
            level: "ERROR".into(),
            layer: "SYNC_WORKER".into(),
            action_name: "SYNC_PUSH_HTTP_ERROR".into(),
            ui_route: "/sync".into(),
            user_id: None,
            user_role: None,
            duration_ms: 850,
            status_code: "HTTP_500".into(),
            request_json: "{}".into(),
            response_json: "{}".into(),
            anomaly_detail: Some("Server sync push returned HTTP 500".into()),
        },
        DiagnosticLogInput {
            id: None,
            trace_id: "trace-3".into(),
            timestamp: Some("2026-12-12T10:02:00Z".into()),
            level: "MISMATCH".into(),
            layer: "WEB_OFFLINE".into(),
            action_name: "FALLBACK_LOCAL".into(),
            ui_route: "/stock".into(),
            user_id: Some(owner_ctx.user_id.clone()),
            user_role: Some("OWNER".into()),
            duration_ms: 120,
            status_code: "FALLBACK_LOCAL".into(),
            request_json: "{}".into(),
            response_json: "{}".into(),
            anomaly_detail: Some("IPC fallback triggered".into()),
        },
    ];
    let inserted = db.append_diagnostic_logs(&dev_ctx.store_id, &entries).unwrap();
    assert_eq!(inserted, 3);

    let all_logs = db
        .list_diagnostic_logs(&dev_ctx, DiagnosticLogQuery::default())
        .unwrap();
    assert_eq!(all_logs.len(), 3);

    let only_anomalies = db
        .list_diagnostic_logs(
            &dev_ctx,
            DiagnosticLogQuery {
                only_anomalies: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(only_anomalies.len(), 2);

    let only_slow = db
        .list_diagnostic_logs(
            &dev_ctx,
            DiagnosticLogQuery {
                only_slow: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(only_slow.len(), 1);
    assert_eq!(only_slow[0].trace_id, "trace-2");

    let search_sync = db
        .list_diagnostic_logs(
            &dev_ctx,
            DiagnosticLogQuery {
                layer: Some("SYNC_WORKER".into()),
                search: Some("HTTP 500".into()),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(search_sync.len(), 1);

    let summary = db.get_diagnostic_summary(&dev_ctx).unwrap();
    assert_eq!(summary.total_logs, 3);
    assert_eq!(summary.error_count, 1);
    assert_eq!(summary.mismatch_count, 1);
    assert_eq!(summary.fallback_count, 1);
    assert_eq!(summary.slow_op_count, 1);

    db.clear_diagnostic_logs(&dev_ctx).unwrap();
    let after_clear = db
        .list_diagnostic_logs(&dev_ctx, DiagnosticLogQuery::default())
        .unwrap();
    assert_eq!(after_clear.len(), 1);
    assert_eq!(after_clear[0].action_name, "DIAGNOSTIC_LOGS_CLEARED");

    // 5. Health check catches an injected variant stock mismatch
    {
        let conn = db.conn().unwrap();
        conn.execute(
            "INSERT INTO products (id, store_id, name, unit, has_variants, track_stock, stock_qty, min_stock_alert, cost_price, sell_price, is_favorite, updated_hlc, created_at, updated_at)
             VALUES ('01JPOSVARPROD000000000001', ?1, 'Produk Varian Mismatch', 'pcs', 1, 1, 99.0, 5, 1000, 2000, 0, '0', '2026-12-12T10:00:00Z', '2026-12-12T10:00:00Z')",
            rusqlite::params![dev_ctx.store_id],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO product_variants (id, product_id, variant_name, unit, stock_qty, cost_price, sell_price, updated_hlc, created_at, updated_at)
             VALUES ('01JPOSVARITEM000000000001', '01JPOSVARPROD000000000001', 'Merah', 'pcs', 10.0, 1000, 2000, '0', '2026-12-12T10:00:00Z', '2026-12-12T10:00:00Z')",
            [],
        )
        .unwrap();
    }

    let health = db.run_backend_health_check(&dev_ctx).unwrap();
    assert!(!health.all_passed);
    assert_eq!(health.items.len(), 8);
    let variant_check = health
        .items
        .iter()
        .find(|i| i.code == "variant_stock_parity")
        .unwrap();
    assert!(!variant_check.passed);
    assert_eq!(variant_check.severity, "CRITICAL");
}

#[test]
fn negative_stock_guard_delete_guard_and_log_center_json_contract() {
    let db = Database::open_in_memory().expect("open in-memory db");
    let (_, owner_ctx) = db.login_with_password("owner", "owner123").expect("owner login");
    let (_, dev_ctx) = db.login_with_password("dev", "dev12345").expect("dev login");
    let (prod_wholesale_id, _) = seed_test_fixtures(&db, &owner_ctx);

    // 1. Disallow negative stock on store
    let store = db.get_dashboard_summary(&owner_ctx).unwrap().store;
    db.update_store(
        &owner_ctx,
        pos_db::operations::UpdateStoreInput {
            name: store.name,
            address: store.address,
            phone: store.phone,
            receipt_header: store.receipt_header,
            receipt_footer: store.receipt_footer,
            tax_rate_bps: store.tax_rate_bps,
            allow_neg_stock: false,
        },
    )
    .unwrap();

    // 2. Buying 9999 of fixture product (stock=640) must fail when allow_neg_stock = false
    let oversell = db.create_transaction(
        &owner_ctx,
        CheckoutRequest {
            customer_id: None,
            shift_id: None,
            items: vec![CheckoutItemRequest {
                product_id: prod_wholesale_id.clone(),
                variant_id: None,
                qty: 9999.0,
                line_discount: None,
            }],
            order_discount: None,
            payment_method_id: "01JPOSPMETHODCASH000000001".into(),
            paid_amount: 99_990_000,
            payment_reference: None,
            payments: None,
            discount_override_pin: None,
            discount_approval_id: None,
        },
    );
    assert!(oversell.is_err(), "Oversell must be blocked when allow_neg_stock = false");

    // 3. Valid sale of 1 succeeds, delete before cancel fails, cancel then delete succeeds
    let tx = db
        .create_transaction(
            &owner_ctx,
            CheckoutRequest {
                customer_id: None,
                shift_id: None,
                items: vec![CheckoutItemRequest {
                    product_id: prod_wholesale_id,
                    variant_id: None,
                    qty: 1.0,
                    line_discount: None,
                }],
                order_discount: None,
                payment_method_id: "01JPOSPMETHODCASH000000001".into(),
                paid_amount: 10_000,
                payment_reference: None,
                payments: None,
                discount_override_pin: None,
                discount_approval_id: None,
            },
        )
        .unwrap();

    assert!(
        db.delete_transaction(&owner_ctx, &tx.id).is_err(),
        "Deleting a COMPLETED transaction without VOID must fail"
    );
    db.cancel_transaction(&owner_ctx, &tx.id, "Uji batal sebelum hapus", None)
        .unwrap();
    db.delete_transaction(&owner_ctx, &tx.id).unwrap();

    // 4. Verify Log Center Serde JSON keys match TypeScript DiagnosticSummary & BackendHealthReport
    let summary = db.get_diagnostic_summary(&dev_ctx).unwrap();
    let summary_json = serde_json::to_value(&summary).unwrap();
    assert!(summary_json.get("total_logs").is_some());
    assert!(summary_json.get("error_count").is_some());
    assert!(summary_json.get("mismatch_count").is_some());
    assert!(summary_json.get("fallback_count").is_some());
    assert!(summary_json.get("slow_op_count").is_some());
    assert!(summary_json.get("pending_outbox_count").is_some());

    let health = db.run_backend_health_check(&dev_ctx).unwrap();
    let health_json = serde_json::to_value(&health).unwrap();
    assert!(health_json.get("checked_at").is_some());
    assert!(health_json.get("all_passed").is_some());
    assert!(health_json.get("passed_count").is_some());
    assert!(health_json.get("failed_count").is_some());
    assert_eq!(health_json.get("items").unwrap().as_array().unwrap().len(), 8);
}

#[test]
fn variant_unit_stock_deduction_and_58mm_receipt_wrapping() {
    let db = Database::open_in_memory().expect("open in-memory db");
    let (_, owner_ctx) = db.login_with_password("owner", "owner123").expect("owner login");
    let (_, dev_ctx) = db.login_with_password("dev", "dev12345").expect("dev login");

    // Set store phone to "-" to verify placeholder phone is omitted on receipt
    let store = db.get_dashboard_summary(&owner_ctx).unwrap().store;
    db.update_store(
        &owner_ctx,
        pos_db::operations::UpdateStoreInput {
            name: store.name,
            address: store.address,
            phone: "-".into(),
            receipt_header: store.receipt_header,
            receipt_footer: store.receipt_footer,
            tax_rate_bps: 0,
            allow_neg_stock: false,
        },
    )
    .unwrap();

    // Create multi-variant product with single-entry variant units ("ikat" & "karung")
    let prod = db
        .upsert_product(
            &owner_ctx,
            pos_db::catalog::UpsertProductInput {
                id: None,
                category_id: None,
                name: "k atom bening".into(),
                sku_code: Some("BRG-ATOM".into()),
                barcode: None,
                barcode_type: None,
                photo_path: None,
                unit: "".into(),
                has_variants: true,
                track_stock: true,
                stock_qty: 0.0,
                min_stock_alert: Some(3.0),
                cost_price: 0,
                sell_price: 0,
                is_favorite: Some(false),
                variants: Some(vec![
                    pos_db::catalog::VariantInput {
                        id: None,
                        variant_name: "ikat".into(),
                        barcode: None,
                        unit: "".into(), // should fall back to variant_name ("ikat")
                        stock_qty: 10.0,
                        cost_price: 12_000,
                        sell_price: 15_000,
                    },
                    pos_db::catalog::VariantInput {
                        id: None,
                        variant_name: "karung".into(),
                        barcode: None,
                        unit: "karung".into(),
                        stock_qty: 5.0,
                        cost_price: 1_000_000,
                        sell_price: 1_120_000,
                    },
                ]),
            },
        )
        .expect("upsert variant product");

    assert_eq!(prod.variants.len(), 2);
    let ikat = prod.variants.iter().find(|v| v.variant_name == "ikat").unwrap();
    let karung = prod.variants.iter().find(|v| v.variant_name == "karung").unwrap();
    assert_eq!(ikat.unit, "ikat");
    assert_eq!(karung.unit, "karung");
    assert_eq!(prod.stock_qty, 15.0);
    assert_eq!(prod.sell_price, 15_000);

    // Checkout 4 ikat + 1 karung
    let tx = db
        .create_transaction(
            &owner_ctx,
            CheckoutRequest {
                customer_id: None,
                shift_id: None,
                items: vec![
                    CheckoutItemRequest {
                        product_id: prod.id.clone(),
                        variant_id: Some(ikat.id.clone()),
                        qty: 4.0,
                        line_discount: None,
                    },
                    CheckoutItemRequest {
                        product_id: prod.id.clone(),
                        variant_id: Some(karung.id.clone()),
                        qty: 1.0,
                        line_discount: None,
                    },
                ],
                order_discount: None,
                payment_method_id: "01JPOSPMETHODCASH000000001".into(),
                paid_amount: 1_180_000,
                payment_reference: None,
                payments: None,
                discount_override_pin: None,
                discount_approval_id: None,
            },
        )
        .expect("checkout variants");

    assert_eq!(tx.items.len(), 2);
    assert_eq!(tx.items[0].product_name, "k atom bening - ikat");
    assert_eq!(tx.items[0].unit, "ikat");
    assert_eq!(tx.items[1].product_name, "k atom bening - karung");
    assert_eq!(tx.items[1].unit, "karung");

    // Verify 58mm ESC/POS receipt has zero line overflow (> 32 chars), prints "4 ikat", and omits "Telp/WA: -"
    let updated_store = db.get_dashboard_summary(&owner_ctx).unwrap().store;
    let receipt_58 = pos_core::escpos::format_receipt_text(&updated_store, &tx, 32);
    assert!(receipt_58.contains("4 ikat x Rp. 15,000"));
    assert!(receipt_58.contains("1 karung x Rp. 1,120,000"));
    assert!(!receipt_58.contains("Telp/WA:"));
    for line in receipt_58.lines() {
        assert!(
            line.chars().count() <= 32,
            "58mm receipt line exceeded 32 chars ({}): '{}'",
            line.chars().count(),
            line
        );
    }

    // Verify variant stock deduction & movement metadata
    let refreshed = db
        .list_products(
            &owner_ctx,
            &pos_db::catalog::ProductQuery {
                search: Some("k atom bening".into()),
                ..Default::default()
            },
        )
        .unwrap();
    let p_after = refreshed.into_iter().find(|p| p.id == prod.id).unwrap();
    let ikat_after = p_after.variants.iter().find(|v| v.id == ikat.id).unwrap();
    let karung_after = p_after.variants.iter().find(|v| v.id == karung.id).unwrap();
    assert_eq!(ikat_after.stock_qty, 6.0);
    assert_eq!(karung_after.stock_qty, 4.0);
    assert_eq!(p_after.stock_qty, 10.0);

    let movs = db
        .list_stock_movements(&owner_ctx, Some(&prod.id), None, None, None)
        .unwrap();
    assert_eq!(movs.len(), 2);
    let ikat_mov = movs.iter().find(|m| m.variant_id.as_deref() == Some(&ikat.id)).unwrap();
    assert_eq!(ikat_mov.variant_name.as_deref(), Some("ikat"));
    assert_eq!(ikat_mov.unit.as_deref(), Some("ikat"));
    assert_eq!(ikat_mov.stock_after, 6.0);

    let karung_mov = movs.iter().find(|m| m.variant_id.as_deref() == Some(&karung.id)).unwrap();
    assert_eq!(karung_mov.variant_name.as_deref(), Some("karung"));
    assert_eq!(karung_mov.unit.as_deref(), Some("karung"));
    assert_eq!(karung_mov.stock_after, 4.0);

    let health = db.run_backend_health_check(&dev_ctx).unwrap();
    let variant_check = health
        .items
        .iter()
        .find(|i| i.code == "variant_stock_parity")
        .unwrap();
    assert!(
        variant_check.passed,
        "variant_stock_parity health check must pass: {}",
        variant_check.detail
    );
    let pay_check = health
        .items
        .iter()
        .find(|i| i.code == "transaction_payment_parity")
        .unwrap();
    assert!(
        pay_check.passed,
        "transaction_payment_parity health check must pass: {}",
        pay_check.detail
    );
}

#[test]
fn multi_variant_wholesale_never_bleeds_across_units_and_keeps_stock_synced() {
    let db = Database::open_in_memory().expect("open in-memory db");
    let (_, owner_ctx) = db.login_with_password("owner", "owner123").expect("owner login");

    // Seeded BRG-012 ("tissu see u roll") starts with a product-wide (variant_id=NULL) wholesale tier: 5 -> Rp 108,000.
    // Convert it to multi-variant: bks (Rp 13,000, stok 5) and dos (Rp 115,000, stok 25).
    let prod = db
        .upsert_product(
            &owner_ctx,
            pos_db::catalog::UpsertProductInput {
                id: Some("01JPOSPROD0000000000000012".into()),
                category_id: None,
                name: "tissu see u roll".into(),
                sku_code: Some("BRG-012".into()),
                barcode: Some("2000000010127".into()),
                barcode_type: None,
                photo_path: None,
                unit: "bks".into(),
                has_variants: true,
                track_stock: true,
                stock_qty: 30.0,
                min_stock_alert: Some(3.0),
                cost_price: 10_800,
                sell_price: 13_000,
                is_favorite: Some(true),
                variants: Some(vec![
                    pos_db::catalog::VariantInput {
                        id: None,
                        variant_name: "bks".into(),
                        barcode: None,
                        unit: "bks".into(),
                        stock_qty: 5.0,
                        cost_price: 10_800,
                        sell_price: 13_000,
                    },
                    pos_db::catalog::VariantInput {
                        id: None,
                        variant_name: "dos".into(),
                        barcode: None,
                        unit: "dos".into(),
                        stock_qty: 25.0,
                        cost_price: 95_000,
                        sell_price: 115_000,
                    },
                ]),
            },
        )
        .expect("convert BRG-012 to multi-variant");

    // Orphan product-wide tier must have been cleaned up automatically
    assert!(
        prod.wholesale_tiers.iter().all(|t| t.variant_id.is_some()),
        "legacy NULL wholesale tier must be cleaned when converting to multi-variant"
    );
    assert_eq!(prod.sell_price, 13_000);
    assert_eq!(prod.stock_qty, 30.0);

    let bks = prod.variants.iter().find(|v| v.variant_name == "bks").unwrap();
    let dos = prod.variants.iter().find(|v| v.variant_name == "dos").unwrap();

    // Reject product-wide (None) wholesale tier on multi-variant product
    assert!(db
        .set_wholesale_tiers(
            &owner_ctx,
            &prod.id,
            None,
            &[pos_db::catalog::WholesaleTierInput {
                min_qty: 5.0,
                wholesale_price: 108_000,
            }],
        )
        .is_err());

    // Reject wholesale tier priced >= retail price of bks (108,000 >= 13,000)
    assert!(db
        .set_wholesale_tiers(
            &owner_ctx,
            &prod.id,
            Some(&bks.id),
            &[pos_db::catalog::WholesaleTierInput {
                min_qty: 5.0,
                wholesale_price: 108_000,
            }],
        )
        .is_err());

    // Set valid wholesale tier strictly on dos: 5 dos -> Rp 108,000
    db.set_wholesale_tiers(
        &owner_ctx,
        &prod.id,
        Some(&dos.id),
        &[pos_db::catalog::WholesaleTierInput {
            min_qty: 5.0,
            wholesale_price: 108_000,
        }],
    )
    .expect("set dos wholesale tier");

    // Checkout 5 bks + 5 dos
    let pms = db.list_payment_methods(&owner_ctx).expect("list payment methods");
    let cash_pm_id = pms[0].id.clone();
    let tx = db
        .create_transaction(
            &owner_ctx,
            CheckoutRequest {
                customer_id: None,
                shift_id: None,
                items: vec![
                    CheckoutItemRequest {
                        product_id: prod.id.clone(),
                        variant_id: Some(bks.id.clone()),
                        qty: 5.0,
                        line_discount: None,
                    },
                    CheckoutItemRequest {
                        product_id: prod.id.clone(),
                        variant_id: Some(dos.id.clone()),
                        qty: 5.0,
                        line_discount: None,
                    },
                ],
                order_discount: None,
                payment_method_id: cash_pm_id,
                paid_amount: 605_000,
                payment_reference: None,
                payments: None,
                discount_override_pin: None,
                discount_approval_id: None,
            },
        )
        .expect("checkout 5 bks + 5 dos");

    let bks_line = tx.items.iter().find(|i| i.variant_id.as_deref() == Some(&bks.id)).unwrap();
    let dos_line = tx.items.iter().find(|i| i.variant_id.as_deref() == Some(&dos.id)).unwrap();
    assert_eq!(bks_line.unit_price, 13_000);
    assert!(!bks_line.is_wholesale);
    assert_eq!(bks_line.subtotal, 65_000);
    assert_eq!(dos_line.unit_price, 108_000);
    assert!(dos_line.is_wholesale);
    assert_eq!(dos_line.subtotal, 540_000);
    assert_eq!(tx.total_amount, 605_000);
    assert_eq!(tx.change_amount, 0);

    // Verify per-variant stock deduction & parent stock parity
    let refreshed = db
        .list_products(
            &owner_ctx,
            &pos_db::catalog::ProductQuery {
                search: Some("tissu see u roll".into()),
                ..Default::default()
            },
        )
        .unwrap();
    let p_after = refreshed.into_iter().find(|p| p.id == prod.id).unwrap();
    assert_eq!(p_after.variants.iter().find(|v| v.id == bks.id).unwrap().stock_qty, 0.0);
    assert_eq!(p_after.variants.iter().find(|v| v.id == dos.id).unwrap().stock_qty, 20.0);
    assert_eq!(p_after.stock_qty, 20.0);
}

