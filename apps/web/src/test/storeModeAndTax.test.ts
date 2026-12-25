import { beforeEach, describe, expect, it } from 'vitest';
import {
  calculateChargesSummary,
  createBusinessPreset,
  loadStoreModeConfig,
  saveStoreModeConfig,
} from '../services/settings/storeMode';

describe('storeMode & Indonesian F&B/Retail Tax Engine (PPN, PB1, Service Charge)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('computes Cafe/F&B Service Charge 5% + PB1 10% over (Netto + SC) for Dine-In and waives SC for Take Away', () => {
    const cafeCfg = createBusinessPreset('CAFE_FNB', 'SIMPLE');
    expect(cafeCfg.taxType).toBe('PB1');
    expect(cafeCfg.taxRatePct).toBe(10);
    expect(cafeCfg.serviceChargePct).toBe(5);

    const dineIn = calculateChargesSummary(100_000, cafeCfg, 'DINE_IN');
    expect(dineIn.serviceChargeAmount).toBe(5_000);
    expect(dineIn.taxAmount).toBe(10_500);
    expect(dineIn.grandTotal).toBe(115_500);

    // Take Away -> Service Charge otomatis Rp 0, PB1 10% dari 100.000 = 10.000
    const takeAway = calculateChargesSummary(100_000, cafeCfg, 'TAKE_AWAY');
    expect(takeAway.serviceChargeAmount).toBe(0);
    expect(takeAway.taxAmount).toBe(10_000);
    expect(takeAway.grandTotal).toBe(110_000);
  });

  it('computes Retail PPN 11% Exclusive and Inclusive accurately and persists per store', () => {
    const retailPpn = saveStoreModeConfig('store_1', {
      ...createBusinessPreset('RETAIL', 'FULL'),
      taxType: 'PPN',
      taxRatePct: 11,
      taxInclusive: false,
    });
    expect(loadStoreModeConfig('store_1').taxType).toBe('PPN');

    const excl = calculateChargesSummary(100_000, retailPpn);
    expect(excl.serviceChargeAmount).toBe(0);
    expect(excl.taxAmount).toBe(11_000);
    expect(excl.grandTotal).toBe(111_000);

    const incl = calculateChargesSummary(100_000, { ...retailPpn, taxInclusive: true });
    expect(incl.grandTotal).toBe(100_000);
    expect(incl.taxAmount).toBe(9_910);
  });

  it('tracks Kitchen Inventory BOM HPP, max servings, and auto-deducts ingredients on sale', async () => {
    const {
      computeRecipeMetrics,
      deductKitchenStockForSale,
      loadKitchenInventory,
      saveMenuRecipe,
      upsertKitchenIngredient,
    } = await import('../services/fnb/kitchenInventory');

    let st = upsertKitchenIngredient('cafe_1', {
      name: 'Biji Kopi Arabika',
      unit: 'gram',
      stock_qty: 200,
      min_stock_qty: 180,
      cost_per_unit: 250,
    });
    const coffeeId = st.ingredients[0].id;
    st = upsertKitchenIngredient('cafe_1', {
      name: 'Susu UHT',
      unit: 'ml',
      stock_qty: 1000,
      min_stock_qty: 200,
      cost_per_unit: 20,
    });
    const milkId = st.ingredients[0].id;

    st = saveMenuRecipe('cafe_1', 'prod_latte', 'Es Kopi Susu', [
      { ingredient_id: coffeeId, qty_per_serving: 18 },
      { ingredient_id: milkId, qty_per_serving: 120 },
    ]);

    const metrics = computeRecipeMetrics(st.recipes[0], st.ingredients);
    expect(metrics.estimatedHpp).toBe(18 * 250 + 120 * 20); // 4500 + 2400 = 6900
    expect(metrics.maxServings).toBe(Math.min(Math.floor(200 / 18), Math.floor(1000 / 120))); // 8

    const deducted = deductKitchenStockForSale(
      'cafe_1',
      [{ product_id: 'prod_latte', product_name: 'Es Kopi Susu', qty: 2 }],
      'INV-001',
    );
    expect(deducted.deductedIngredients).toBe(2);
    expect(deducted.lowStockNames).toContain('Biji Kopi Arabika'); // 200 - 36 = 164 <= 180

    const after = loadKitchenInventory('cafe_1');
    const coffeeAfter = after.ingredients.find((i) => i.id === coffeeId);
    expect(coffeeAfter?.stock_qty).toBe(164);
  });
});
