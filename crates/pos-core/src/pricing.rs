use crate::models::{TransactionStatus, WholesaleTier};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CartItemInput {
    pub product_id: String,
    pub variant_id: Option<String>,
    pub product_name: String,
    pub unit: String,
    pub qty: f64,
    pub base_sell_price: i64,
    pub cost_price: i64,
    pub line_discount: i64,
    pub wholesale_tiers: Vec<WholesaleTier>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PricedCartItem {
    pub product_id: String,
    pub variant_id: Option<String>,
    pub product_name: String,
    pub unit: String,
    pub qty: f64,
    pub unit_price: i64,
    pub cost_price: i64,
    pub is_wholesale: bool,
    pub line_discount: i64,
    pub subtotal: i64,
    pub line_cost: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TaxChargeConfig {
    /// "NONE" | "PPN" | "PB1"
    pub tax_type: String,
    /// Basis points (mis. 1000 = 10% PB1, 1100 = 11% PPN)
    pub tax_rate_bps: i64,
    /// True bila harga menu/barang sudah termasuk pajak
    pub tax_inclusive: bool,
    /// Basis points service charge F&B (mis. 500 = 5%)
    pub service_charge_bps: i64,
    /// True (standar PB1 Indonesia): pajak dihitung atas (Netto + Service Charge)
    pub tax_on_service_charge: bool,
}

impl Default for TaxChargeConfig {
    fn default() -> Self {
        Self {
            tax_type: "NONE".into(),
            tax_rate_bps: 0,
            tax_inclusive: false,
            service_charge_bps: 0,
            tax_on_service_charge: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CartCalculation {
    pub items: Vec<PricedCartItem>,
    pub total_items: i64,
    pub subtotal: i64,
    pub discount_amount: i64,
    pub service_charge_amount: i64,
    pub tax_amount: i64,
    pub total_amount: i64,
    pub total_cost: i64,
    pub profit: i64,
    pub paid_amount: i64,
    pub change_amount: i64,
    pub remaining_due: i64,
    pub status: TransactionStatus,
}

/// Resolves the best (highest min_qty <= qty, preferring variant-specific on ties) wholesale tier price.
/// Safety invariant: a wholesale tier is NEVER applied if its price is <= 0 or >= base_sell_price
/// (prevents cross-unit/stale tiers from inflating retail prices).
pub fn resolve_unit_price(
    base_sell_price: i64,
    qty: f64,
    tiers: &[WholesaleTier],
) -> (i64, bool) {
    let best = tiers
        .iter()
        .filter(|t| {
            qty >= t.min_qty
                && t.min_qty > 0.0
                && t.min_qty.is_finite()
                && t.wholesale_price > 0
                && (base_sell_price <= 0 || t.wholesale_price < base_sell_price)
        })
        .max_by(|a, b| {
            let qty_cmp = a
                .min_qty
                .partial_cmp(&b.min_qty)
                .unwrap_or(std::cmp::Ordering::Equal);
            if qty_cmp != std::cmp::Ordering::Equal {
                return qty_cmp;
            }
            // Prefer variant-specific tier over product-wide tier on equal min_qty
            a.variant_id.is_some().cmp(&b.variant_id.is_some())
        });

    match best {
        Some(tier) => (tier.wholesale_price, true),
        None => (base_sell_price, false),
    }
}

/// Deterministic integer Rupiah cart calculation shared across Android, Windows & Web WASM.
pub fn calculate_cart(
    inputs: &[CartItemInput],
    order_discount: i64,
    tax_rate_bps: i64,
    paid_amount: i64,
) -> CartCalculation {
    calculate_cart_with_charges(
        inputs,
        order_discount,
        &TaxChargeConfig {
            tax_type: if tax_rate_bps > 0 { "PPN".into() } else { "NONE".into() },
            tax_rate_bps: tax_rate_bps.max(0),
            tax_inclusive: false,
            service_charge_bps: 0,
            tax_on_service_charge: true,
        },
        paid_amount,
    )
}

/// Extended deterministic integer Rupiah calculation supporting PPN, PB1 (Cafe/F&B),
/// Service Charge, and Inclusive/Exclusive tax modes.
pub fn calculate_cart_with_charges(
    inputs: &[CartItemInput],
    order_discount: i64,
    cfg: &TaxChargeConfig,
    paid_amount: i64,
) -> CartCalculation {
    let mut items = Vec::with_capacity(inputs.len());
    let mut subtotal: i64 = 0;
    let mut total_cost: i64 = 0;
    let mut total_items: i64 = 0;

    for inp in inputs {
        let qty = inp.qty.max(0.0);
        let (unit_price, is_wholesale) =
            resolve_unit_price(inp.base_sell_price, qty, &inp.wholesale_tiers);
        let gross = ((unit_price as f64) * qty).round() as i64;
        let line_disc = inp.line_discount.clamp(0, gross);
        let line_subtotal = gross - line_disc;
        let line_cost = ((inp.cost_price as f64) * qty).round() as i64;

        subtotal += line_subtotal;
        total_cost += line_cost;
        total_items += qty.ceil() as i64;

        items.push(PricedCartItem {
            product_id: inp.product_id.clone(),
            variant_id: inp.variant_id.clone(),
            product_name: inp.product_name.clone(),
            unit: inp.unit.clone(),
            qty,
            unit_price,
            cost_price: inp.cost_price,
            is_wholesale,
            line_discount: line_disc,
            subtotal: line_subtotal,
            line_cost,
        });
    }

    let safe_discount = order_discount.clamp(0, subtotal);
    let netto = subtotal - safe_discount;

    let sc_bps = cfg.service_charge_bps.clamp(0, 5_000);
    let service_charge_amount = if sc_bps > 0 {
        ((netto as i128 * sc_bps as i128) + 5_000) / 10_000
    } else {
        0
    } as i64;

    let tax_bps = if cfg.tax_type.eq_ignore_ascii_case("NONE") {
        0
    } else {
        cfg.tax_rate_bps.clamp(0, 5_000)
    };

    let dpp_base = if cfg.tax_on_service_charge {
        netto + service_charge_amount
    } else {
        netto
    };

    let (tax_amount, total_amount) = if tax_bps <= 0 {
        (0i64, netto + service_charge_amount)
    } else if cfg.tax_inclusive {
        // Harga sudah termasuk pajak: ekstrak porsi pajak dari dpp_base
        let denom = 10_000i128 + tax_bps as i128;
        let extracted = ((dpp_base as i128 * tax_bps as i128) + (denom / 2)) / denom;
        (extracted as i64, netto + service_charge_amount)
    } else {
        let computed = ((dpp_base as i128 * tax_bps as i128) + 5_000) / 10_000;
        (computed as i64, netto + service_charge_amount + computed as i64)
    };

    let profit = netto - total_cost;
    let safe_paid = paid_amount.max(0);

    let (status, change_amount, remaining_due) = if safe_paid <= 0 && total_amount > 0 {
        (TransactionStatus::Unpaid, 0, total_amount)
    } else if safe_paid < total_amount {
        (TransactionStatus::Partial, 0, total_amount - safe_paid)
    } else {
        (TransactionStatus::Completed, safe_paid - total_amount, 0)
    };

    CartCalculation {
        items,
        total_items,
        subtotal,
        discount_amount: safe_discount,
        service_charge_amount,
        tax_amount,
        total_amount,
        total_cost,
        profit,
        paid_amount: safe_paid,
        change_amount,
        remaining_due,
        status,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tier(min_qty: f64, price: i64) -> WholesaleTier {
        WholesaleTier {
            id: "t1".into(),
            product_id: "p1".into(),
            variant_id: None,
            min_qty,
            wholesale_price: price,
        }
    }

    #[test]
    fn applies_highest_matching_wholesale_tier() {
        let tiers = vec![tier(5.0, 26_000), tier(10.0, 24_000)];
        assert_eq!(resolve_unit_price(28_000, 3.0, &tiers), (28_000, false));
        assert_eq!(resolve_unit_price(28_000, 5.0, &tiers), (26_000, true));
        assert_eq!(resolve_unit_price(28_000, 12.0, &tiers), (24_000, true));
    }

    #[test]
    fn never_inflates_retail_price_from_higher_wholesale_tier() {
        // Reproduces fatal bug: dos wholesale price (108,000) must NEVER override bks retail price (13,000)
        let tiers = vec![tier(5.0, 108_000), tier(10.0, 13_000), tier(2.0, 0)];
        assert_eq!(resolve_unit_price(13_000, 5.0, &tiers), (13_000, false));
        assert_eq!(resolve_unit_price(13_000, 10.0, &tiers), (13_000, false));
    }

    #[test]
    fn calculates_completed_partial_and_unpaid_accurately() {
        // Mirrors screenshot #2187: 1x 1,100,000 + 3x 115,000 = 1,445,000
        let inputs = vec![
            CartItemInput {
                product_id: "p1".into(),
                variant_id: None,
                product_name: "kantong atom 15 bening (krg)".into(),
                unit: "krg".into(),
                qty: 1.0,
                base_sell_price: 1_100_000,
                cost_price: 980_000,
                line_discount: 0,
                wholesale_tiers: vec![],
            },
            CartItemInput {
                product_id: "p2".into(),
                variant_id: None,
                product_name: "tissu see u roll (dos)".into(),
                unit: "dos".into(),
                qty: 3.0,
                base_sell_price: 115_000,
                cost_price: 95_000,
                line_discount: 0,
                wholesale_tiers: vec![],
            },
        ];

        let completed = calculate_cart(&inputs, 0, 0, 1_500_000);
        assert_eq!(completed.total_items, 4);
        assert_eq!(completed.total_amount, 1_445_000);
        assert_eq!(completed.change_amount, 55_000);
        assert_eq!(completed.profit, 180_000);
        assert_eq!(completed.status, TransactionStatus::Completed);

        let partial = calculate_cart(&inputs, 0, 0, 500_000);
        assert_eq!(partial.status, TransactionStatus::Partial);
        assert_eq!(partial.remaining_due, 945_000);

        let unpaid = calculate_cart(&inputs, 0, 0, 0);
        assert_eq!(unpaid.status, TransactionStatus::Unpaid);
        assert_eq!(unpaid.remaining_due, 1_445_000);
    }

    #[test]
    fn calculates_fnb_service_charge_and_pb1_and_inclusive_ppn() {
        let inputs = vec![CartItemInput {
            product_id: "coffee1".into(),
            variant_id: None,
            product_name: "Es Kopi Susu Aren".into(),
            unit: "cup".into(),
            qty: 4.0,
            base_sell_price: 25_000,
            cost_price: 10_000,
            line_discount: 0,
            wholesale_tiers: vec![],
        }];

        // Cafe/F&B: Netto 100.000, Service Charge 5% (5.000), PB1 10% atas (100.000 + 5.000) = 10.500 -> Total 115.500
        let cafe_res = calculate_cart_with_charges(
            &inputs,
            0,
            &TaxChargeConfig {
                tax_type: "PB1".into(),
                tax_rate_bps: 1_000,
                tax_inclusive: false,
                service_charge_bps: 500,
                tax_on_service_charge: true,
            },
            120_000,
        );
        assert_eq!(cafe_res.service_charge_amount, 5_000);
        assert_eq!(cafe_res.tax_amount, 10_500);
        assert_eq!(cafe_res.total_amount, 115_500);
        assert_eq!(cafe_res.change_amount, 4_500);

        // Retail PPN 11% Inclusive: total tetap 100.000, porsi PPN = round(100.000 * 11 / 111) = 9.910
        let ppn_inc = calculate_cart_with_charges(
            &inputs,
            0,
            &TaxChargeConfig {
                tax_type: "PPN".into(),
                tax_rate_bps: 1_100,
                tax_inclusive: true,
                service_charge_bps: 0,
                tax_on_service_charge: false,
            },
            100_000,
        );
        assert_eq!(ppn_inc.total_amount, 100_000);
        assert_eq!(ppn_inc.tax_amount, 9_910);
    }
}
