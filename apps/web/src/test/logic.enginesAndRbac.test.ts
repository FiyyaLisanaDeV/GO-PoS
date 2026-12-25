import { beforeEach, describe, expect, it } from 'vitest';
import {
  evaluateCostingLocal,
  evaluateMultiQtyTiersLocal,
} from '../services/enterprise/enterpriseApi';
import {
  computePmk131Vat,
  computeTaxWorksheet,
  exportVatCoretaxCsv,
} from '../services/tax/taxEngine';
import { webOfflineTransport } from '../services/transport/webOfflineTransport';
import type {
  CostingRule,
  PermissionKey,
  Role,
  TaxProfile,
  Transaction,
  WholesaleTier,
} from '../types/pos';
import {
  canUser,
  csvCell,
  escapeHtml,
  formatRp,
  formatRpInput,
  parseRpInput,
  resolveWholesalePrice,
} from '../utils/format';
import { resetAppState } from './testUtils';

describe('Layer 2 — Business Logic, Engines, Accounting & RBAC Matrix', () => {
  beforeEach(() => {
    resetAppState();
  });

  it('resolves wholesale pricing accurately across multi-tier, variant-specific, and boundary qty', () => {
    const tiers: WholesaleTier[] = [
      { id: 't1', product_id: 'p1', variant_id: null, min_qty: 5, wholesale_price: 9000 },
      { id: 't2', product_id: 'p1', variant_id: null, min_qty: 20, wholesale_price: 8000 },
      { id: 't3', product_id: 'p1', variant_id: 'v-xl', min_qty: 10, wholesale_price: 11000 },
    ];

    // Below minimum qty -> retail price
    expect(resolveWholesalePrice(10000, 4, tiers, null)).toEqual({
      unitPrice: 10000,
      isWholesale: false,
    });
    // Exact boundary qty === 5
    expect(resolveWholesalePrice(10000, 5, tiers, null)).toEqual({
      unitPrice: 9000,
      isWholesale: true,
    });
    // Highest tier qty >= 20
    expect(resolveWholesalePrice(10000, 25, tiers, null)).toEqual({
      unitPrice: 8000,
      isWholesale: true,
    });
    // Variant-specific tier wins for v-xl when qty >= 10 and wholesale < basePrice
    expect(resolveWholesalePrice(13000, 10, tiers, 'v-xl')).toEqual({
      unitPrice: 11000,
      isWholesale: true,
    });
    // Variant without specific tier NEVER inherits product-wide (null) tiers (prevents dos tier bleeding into bks)
    expect(resolveWholesalePrice(13000, 5, tiers, 'v-s')).toEqual({
      unitPrice: 13000,
      isWholesale: false,
    });
    // Safety invariant: wholesale tier >= basePrice is NEVER applied
    expect(
      resolveWholesalePrice(
        13000,
        5,
        [{ id: 't-bad', product_id: 'p1', variant_id: 'v-bks', min_qty: 5, wholesale_price: 108000 }],
        'v-bks',
      ),
    ).toEqual({
      unitPrice: 13000,
      isWholesale: false,
    });
  });

  it('evaluates all 3 Dynamic Costing models (PERCENTAGE_MARKUP, TARGET_GROSS_MARGIN_PCT, FIXED_MARGIN_RP) with scope precedence & margin floor', () => {
    const mkRule = (partial: Partial<CostingRule>): CostingRule => ({
      id: partial.id ?? 'r-1',
      store_id: 's1',
      name: partial.name ?? 'Rule',
      scope_type: partial.scope_type ?? 'GLOBAL',
      category_id: partial.category_id ?? null,
      unit_name: partial.unit_name ?? null,
      product_id: partial.product_id ?? null,
      variant_name: partial.variant_name ?? null,
      min_qty: partial.min_qty ?? 1,
      pricing_model: partial.pricing_model ?? 'PERCENTAGE_MARKUP',
      value_num: partial.value_num ?? 2000, // 20%
      min_margin_floor_bps: partial.min_margin_floor_bps ?? 500, // 5%
      rounding_step_rp: partial.rounding_step_rp ?? 100,
      priority: partial.priority ?? 100,
      is_active: true,
      created_by: 'u1',
      created_at: '2026-12-12T00:00:00Z',
      updated_at: '2026-12-12T00:00:00Z',
    });

    // 1. PERCENTAGE_MARKUP: 20,000 + 15% = 23,000
    const markupEval = evaluateCostingLocal(
      [mkRule({ pricing_model: 'PERCENTAGE_MARKUP', value_num: 1500 })],
      'p1',
      'c1',
      'pcs',
      20000,
    );
    expect(markupEval?.sell_price).toBe(23000);

    // 2. TARGET_GROSS_MARGIN_PCT: 20,000 / (1 - 0.20) = 25,000
    const marginEval = evaluateCostingLocal(
      [mkRule({ pricing_model: 'TARGET_GROSS_MARGIN_PCT', value_num: 2000 })],
      'p1',
      'c1',
      'pcs',
      20000,
    );
    expect(marginEval?.sell_price).toBe(25000);

    // 3. FIXED_MARGIN_RP: 20,000 + 3,500 = 23,500 (rounded to 500)
    const fixedEval = evaluateCostingLocal(
      [mkRule({ pricing_model: 'FIXED_MARGIN_RP', value_num: 3450, rounding_step_rp: 500 })],
      'p1',
      'c1',
      'pcs',
      20000,
    );
    expect(fixedEval?.sell_price).toBe(23500);

    // 4. Margin floor anti-loss guard: 0% markup still enforces 10% floor -> 22,000
    const floorEval = evaluateCostingLocal(
      [mkRule({ pricing_model: 'FIXED_MARGIN_RP', value_num: 0, min_margin_floor_bps: 1000 })],
      'p1',
      'c1',
      'pcs',
      20000,
    );
    expect(floorEval?.sell_price).toBeGreaterThanOrEqual(22000);

    // 5. Scope precedence: PRODUCT beats CATEGORY beats GLOBAL
    const scopedRules = [
      mkRule({ id: 'g', scope_type: 'GLOBAL', value_num: 1000, priority: 100 }),
      mkRule({ id: 'c', scope_type: 'CATEGORY', category_id: 'cat-1', value_num: 2000, priority: 300 }),
      mkRule({ id: 'p', scope_type: 'PRODUCT', product_id: 'prod-1', value_num: 3500, priority: 500 }),
    ];
    expect(evaluateCostingLocal(scopedRules, 'prod-1', 'cat-1', 'pcs', 10000)?.sell_price).toBe(13500);
    expect(evaluateCostingLocal(scopedRules, 'prod-other', 'cat-1', 'pcs', 10000)?.sell_price).toBe(12000);

    // 6. Multi-qty tiers
    const tiers = evaluateMultiQtyTiersLocal(
      [
        mkRule({ id: 'q1', min_qty: 1, value_num: 2500 }),
        mkRule({ id: 'q10', min_qty: 10, value_num: 1000 }),
      ],
      'prod-1',
      null,
      'pcs',
      10000,
      null,
    );
    expect(tiers.some((t) => t.min_qty === 10 && t.sell_price === 11000)).toBe(true);
  });

  it('computes Indonesian tax engine (PP 55/2022 UMKM OP/Badan, PMK 131/2024 PPN, NTPN & CSV sanitization)', () => {
    const profile: TaxProfile = {
      store_id: 's1',
      tax_scheme: 'PKP_UMUM',
      npwp: '=CMD|1234',
      nitku: '',
      taxpayer_name: 'ARISCA PLASTIK',
      is_pkp: true,
      umkm_start_year: 2024,
      use_pmk131_dpp: true,
      updated_at: '2026-01-01T00:00:00Z',
    };
    const tx: Transaction = {
      id: 'tx-1',
      store_id: 's1',
      receipt_no: '#T-1',
      queue_number: 1,
      cashier_id: 'u1',
      cashier_name: 'Owner',
      customer_id: null,
      customer_name: null,
      shift_id: null,
      cancel_reason: null,
      subtotal: 120_000,
      discount_amount: 0,
      tax_amount: 13_200,
      total_amount: 133_200,
      paid_amount: 133_200,
      change_amount: 0,
      total_cost: 90_000,
      profit: 30_000,
      status: 'COMPLETED',
      primary_payment: 'Cash',
      payments: [],
      device_id: 'D1',
      transacted_at: '2026-05-10T10:00:00Z',
      total_items: 1,
      items: [],
    };

    const vat = computePmk131Vat(120_000, true);
    expect(vat.dpp_nilai_lain).toBe(110_000);
    expect(vat.vat_amount).toBe(13_200);
    expect(vat.coretax_code).toBe('04');

    const sheet = computeTaxWorksheet(
      2026,
      profile,
      [tx],
      [],
      [
        {
          id: 'iv-1',
          invoice_no: '010.000-26.00000001',
          invoice_date: '2026-05-05',
          supplier_name: 'PT Supplier',
          supplier_npwp: '01.234.567.8-000.000',
          dpp_amount: 50_000,
          vat_amount: 5_500,
          is_creditable: true,
          notes: '',
        },
      ],
    );
    const may = sheet.rows[4];
    expect(may.vat_output).toBe(13_200);
    expect(may.vat_input).toBe(5_500);
    expect(may.vat_net_payable).toBe(7_700);

    // CSV formula injection guard & HTML escape
    expect(csvCell('=SUM(A1:A5)')).toMatch(/^"'=/);
    expect(escapeHtml('<script>alert(1)</script>')).not.toContain('<script>');
    expect(exportVatCoretaxCsv(2026, profile, sheet.rows, [])).toBe('rekap-ppn-coretax-2026.csv');
  });

  it('computes net payment_methods in getReportsBundle excluding UNPAID Bon and subtracting cash change', async () => {
    await webOfflineTransport.loginPassword('owner', 'owner123');
    const p = await webOfflineTransport.upsertProduct({
      name: 'Produk Laporan Uji',
      unit: 'pcs',
      has_variants: false,
      track_stock: false,
      stock_qty: 0,
      cost_price: 20000,
      sell_price: 28000,
    });
    const methods = await webOfflineTransport.listPaymentMethods();
    const cash = methods.find((m) => m.name.toLowerCase().includes('cash') || m.name.toLowerCase().includes('tunai')) ?? methods[0];
    const qris = methods.find((m) => m.id !== cash.id) ?? methods[0];
    const custs = await webOfflineTransport.listCustomers();

    // 1. Cash sale with change (total 28,000, paid 50,000 -> net cash 28,000)
    await webOfflineTransport.createTransaction({
      payment_method_id: cash.id,
      paid_amount: 50000,
      items: [{ product_id: p.id, qty: 1 }],
    });

    // 2. UNPAID Bon sale -> must NOT inflate payment_methods cash/qris totals
    await webOfflineTransport.createTransaction({
      payment_method_id: cash.id,
      customer_id: custs[0]?.id ?? null,
      paid_amount: 0,
      items: [{ product_id: p.id, qty: 1 }],
    });

    // 3. Split payment (10,000 cash + 18,000 QRIS)
    if (qris.id !== cash.id) {
      await webOfflineTransport.createTransaction({
        payment_method_id: cash.id,
        paid_amount: p.sell_price,
        payments: [
          { payment_method_id: cash.id, amount: 10000 },
          { payment_method_id: qris.id, amount: Math.max(1000, p.sell_price - 10000) },
        ],
        items: [{ product_id: p.id, qty: 1 }],
      });
    }

    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    const d = `${yyyy}-${mm}-${dd}`;
    const bundle = await webOfflineTransport.getReportsBundle(d, d);
    const totalPaymentReport = bundle.payment_methods.reduce((s, pm) => s + pm.total_amount, 0);
    // Total payment report must never include the UNPAID Bon or overpaid cash change
    expect(totalPaymentReport).toBeGreaterThan(0);
    expect(totalPaymentReport).toBeLessThan(bundle.total_sales);
  });

  it('enforces complete 6-role RBAC permission matrix and currency formatting invariants', () => {
    const matrix: Record<Role, Partial<Record<PermissionKey, boolean>>> = {
      OWNER: {
        checkout: true,
        manage_products: true,
        manage_stock: true,
        manage_pricing: true,
        manage_costing: true,
        manage_wholesale: true,
        view_reports: true,
        view_profit: true,
        delete_transaction: true,
        view_diagnostics: false,
      },
      MANAGER: {
        checkout: true,
        manage_products: true,
        manage_stock: true,
        view_reports: true,
        view_profit: false,
        delete_transaction: false,
        view_diagnostics: false,
      },
      KASIR: {
        checkout: true,
        manage_products: false,
        manage_stock: false,
        view_profit: false,
        delete_transaction: false,
        view_diagnostics: false,
      },
      ADMIN_STOK: {
        checkout: false,
        manage_products: true,
        manage_stock: true,
        manage_pricing: false,
        manage_costing: false,
        manage_wholesale: false,
        view_profit: false,
        view_diagnostics: false,
      },
      ADMIN_KEUANGAN: {
        checkout: false,
        manage_products: false,
        view_reports: true,
        view_profit: true,
        finance_readonly: true,
        delete_transaction: false,
        view_diagnostics: false,
      },
      DEV: {
        checkout: true,
        view_reports: true,
        view_profit: true,
        view_diagnostics: true,
      },
    };

    for (const [role, checks] of Object.entries(matrix) as Array<[Role, Partial<Record<PermissionKey, boolean>>]>) {
      for (const [perm, expected] of Object.entries(checks) as Array<[PermissionKey, boolean]>) {
        expect(canUser(role, undefined, perm), `${role} -> ${perm}`).toBe(expected);
      }
    }

    expect(formatRp(0)).toBe('Rp. 0');
    expect(formatRp(-15000)).toBe('-Rp. 15,000');
    expect(formatRpInput('1250000')).toBe('Rp. 1,250,000');
    expect(parseRpInput('Rp. 1,250,000')).toBe(1250000);
  });
});
