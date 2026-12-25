/**
 * Engine Inventory Dapur (Bahan Baku, Resep Menu / BOM, & Auto-Potong Stok) untuk Mode Cafe / F&B.
 */

export type KitchenUnit = 'gram' | 'ml' | 'pcs' | 'kg' | 'liter';

export interface KitchenIngredient {
  id: string;
  name: string;
  unit: KitchenUnit;
  stock_qty: number;
  min_stock_qty: number;
  /** Harga pokok per 1 satuan (Rp per gram/ml/pcs/kg/liter) */
  cost_per_unit: number;
  updated_at: string;
}

export interface RecipeLine {
  ingredient_id: string;
  qty_per_serving: number;
}

export interface MenuRecipe {
  product_id: string;
  product_name: string;
  lines: RecipeLine[];
  updated_at: string;
}

export interface KitchenStockLog {
  id: string;
  ingredient_id: string;
  ingredient_name: string;
  unit: KitchenUnit;
  kind: 'RESTOCK' | 'USAGE' | 'WASTE' | 'OPNAME';
  delta_qty: number;
  after_qty: number;
  note: string;
  created_at: string;
}

export interface KitchenInventoryState {
  ingredients: KitchenIngredient[];
  recipes: MenuRecipe[];
  logs: KitchenStockLog[];
}

const KITCHEN_KEY_PREFIX = 'gopos_kitchen_inventory_v1:';
const KITCHEN_EVENT = 'gopos:kitchen-inventory-changed';

function storageKey(storeId?: string | null): string {
  return `${KITCHEN_KEY_PREFIX}${storeId?.trim() || 'default'}`;
}

export function loadKitchenInventory(storeId?: string | null): KitchenInventoryState {
  if (typeof window === 'undefined') return { ingredients: [], recipes: [], logs: [] };
  try {
    const raw = window.localStorage.getItem(storageKey(storeId));
    if (!raw) return { ingredients: [], recipes: [], logs: [] };
    const parsed = JSON.parse(raw) as Partial<KitchenInventoryState>;
    return {
      ingredients: Array.isArray(parsed.ingredients) ? parsed.ingredients : [],
      recipes: Array.isArray(parsed.recipes) ? parsed.recipes : [],
      logs: Array.isArray(parsed.logs) ? parsed.logs : [],
    };
  } catch {
    return { ingredients: [], recipes: [], logs: [] };
  }
}

export function saveKitchenInventory(
  storeId: string | null | undefined,
  state: KitchenInventoryState,
): KitchenInventoryState {
  const trimmed: KitchenInventoryState = {
    ingredients: state.ingredients,
    recipes: state.recipes,
    logs: state.logs.slice(0, 200),
  };
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(storageKey(storeId), JSON.stringify(trimmed));
      window.dispatchEvent(new CustomEvent(KITCHEN_EVENT, { detail: { storeId } }));
    } catch {
      // ignore quota error
    }
  }
  return trimmed;
}

export function upsertKitchenIngredient(
  storeId: string | null | undefined,
  input: {
    id?: string;
    name: string;
    unit: KitchenUnit;
    stock_qty: number;
    min_stock_qty: number;
    cost_per_unit: number;
  },
): KitchenInventoryState {
  const state = loadKitchenInventory(storeId);
  const now = new Date().toISOString();
  const cleanName = input.name.trim();
  if (!cleanName) return state;

  const existingIdx = input.id
    ? state.ingredients.findIndex((i) => i.id === input.id)
    : -1;

  if (existingIdx >= 0) {
    const prev = state.ingredients[existingIdx];
    const updated: KitchenIngredient = {
      ...prev,
      name: cleanName,
      unit: input.unit,
      stock_qty: Math.max(0, Number(input.stock_qty) || 0),
      min_stock_qty: Math.max(0, Number(input.min_stock_qty) || 0),
      cost_per_unit: Math.max(0, Number(input.cost_per_unit) || 0),
      updated_at: now,
    };
    const nextIngs = [...state.ingredients];
    nextIngs[existingIdx] = updated;
    return saveKitchenInventory(storeId, { ...state, ingredients: nextIngs });
  }

  const created: KitchenIngredient = {
    id: `ing_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    unit: input.unit,
    stock_qty: Math.max(0, Number(input.stock_qty) || 0),
    min_stock_qty: Math.max(0, Number(input.min_stock_qty) || 0),
    cost_per_unit: Math.max(0, Number(input.cost_per_unit) || 0),
    updated_at: now,
  };
  const log: KitchenStockLog = {
    id: `klog_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    ingredient_id: created.id,
    ingredient_name: created.name,
    unit: created.unit,
    kind: 'RESTOCK',
    delta_qty: created.stock_qty,
    after_qty: created.stock_qty,
    note: 'Stok awal bahan dapur',
    created_at: now,
  };
  return saveKitchenInventory(storeId, {
    ...state,
    ingredients: [created, ...state.ingredients],
    logs: created.stock_qty > 0 ? [log, ...state.logs] : state.logs,
  });
}

export function deleteKitchenIngredient(
  storeId: string | null | undefined,
  ingredientId: string,
): KitchenInventoryState {
  const state = loadKitchenInventory(storeId);
  return saveKitchenInventory(storeId, {
    ...state,
    ingredients: state.ingredients.filter((i) => i.id !== ingredientId),
    recipes: state.recipes.map((r) => ({
      ...r,
      lines: r.lines.filter((l) => l.ingredient_id !== ingredientId),
    })),
  });
}

export function adjustKitchenIngredientStock(
  storeId: string | null | undefined,
  ingredientId: string,
  kind: 'RESTOCK' | 'WASTE' | 'OPNAME',
  amount: number,
  note: string,
): KitchenInventoryState {
  const state = loadKitchenInventory(storeId);
  const idx = state.ingredients.findIndex((i) => i.id === ingredientId);
  if (idx < 0) return state;

  const ing = state.ingredients[idx];
  const qtyNum = Math.max(0, Number(amount) || 0);
  let afterQty = ing.stock_qty;
  let delta = 0;

  if (kind === 'RESTOCK') {
    afterQty = ing.stock_qty + qtyNum;
    delta = qtyNum;
  } else if (kind === 'WASTE') {
    afterQty = Math.max(0, ing.stock_qty - qtyNum);
    delta = afterQty - ing.stock_qty;
  } else {
    afterQty = qtyNum;
    delta = afterQty - ing.stock_qty;
  }

  const now = new Date().toISOString();
  const nextIngs = [...state.ingredients];
  nextIngs[idx] = { ...ing, stock_qty: Math.round(afterQty * 100) / 100, updated_at: now };
  const log: KitchenStockLog = {
    id: `klog_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    ingredient_id: ing.id,
    ingredient_name: ing.name,
    unit: ing.unit,
    kind,
    delta_qty: Math.round(delta * 100) / 100,
    after_qty: nextIngs[idx].stock_qty,
    note: note.trim() || (kind === 'RESTOCK' ? 'Belanja bahan' : kind === 'WASTE' ? 'Bahan rusak/tumpah' : 'Opname dapur'),
    created_at: now,
  };
  return saveKitchenInventory(storeId, {
    ...state,
    ingredients: nextIngs,
    logs: [log, ...state.logs],
  });
}

export function saveMenuRecipe(
  storeId: string | null | undefined,
  productId: string,
  productName: string,
  lines: RecipeLine[],
): KitchenInventoryState {
  const state = loadKitchenInventory(storeId);
  const cleanLines = lines.filter((l) => l.ingredient_id && l.qty_per_serving > 0);
  const now = new Date().toISOString();
  const others = state.recipes.filter((r) => r.product_id !== productId);
  const nextRecipes =
    cleanLines.length > 0
      ? [{ product_id: productId, product_name: productName, lines: cleanLines, updated_at: now }, ...others]
      : others;
  return saveKitchenInventory(storeId, { ...state, recipes: nextRecipes });
}

export function computeRecipeMetrics(
  recipe: MenuRecipe | undefined,
  ingredients: KitchenIngredient[],
): { estimatedHpp: number; maxServings: number | null } {
  if (!recipe || recipe.lines.length === 0) {
    return { estimatedHpp: 0, maxServings: null };
  }
  const map = new Map(ingredients.map((i) => [i.id, i]));
  let hpp = 0;
  let minServings: number | null = null;
  for (const line of recipe.lines) {
    const ing = map.get(line.ingredient_id);
    if (!ing || line.qty_per_serving <= 0) continue;
    hpp += ing.cost_per_unit * line.qty_per_serving;
    const possible = Math.floor(ing.stock_qty / line.qty_per_serving);
    minServings = minServings === null ? possible : Math.min(minServings, possible);
  }
  return { estimatedHpp: Math.round(hpp), maxServings: minServings };
}

export function getLowStockKitchenIngredients(storeId?: string | null): KitchenIngredient[] {
  const state = loadKitchenInventory(storeId);
  return state.ingredients.filter((i) => i.min_stock_qty > 0 && i.stock_qty <= i.min_stock_qty);
}

/**
 * Otomatis memotong stok bahan baku dapur saat transaksi F&B selesai di kasir.
 */
export function deductKitchenStockForSale(
  storeId: string | null | undefined,
  soldItems: Array<{ product_id: string; product_name: string; qty: number }>,
  invoiceRef: string,
): { deductedIngredients: number; lowStockNames: string[] } {
  const state = loadKitchenInventory(storeId);
  if (state.recipes.length === 0 || state.ingredients.length === 0) {
    return { deductedIngredients: 0, lowStockNames: [] };
  }

  const recipeMap = new Map(state.recipes.map((r) => [r.product_id, r]));
  const usageByIng = new Map<string, number>();

  for (const item of soldItems) {
    const recipe = recipeMap.get(item.product_id);
    if (!recipe) continue;
    for (const line of recipe.lines) {
      const used = line.qty_per_serving * Math.max(0, item.qty);
      if (used > 0) {
        usageByIng.set(line.ingredient_id, (usageByIng.get(line.ingredient_id) || 0) + used);
      }
    }
  }

  if (usageByIng.size === 0) {
    return { deductedIngredients: 0, lowStockNames: [] };
  }

  const now = new Date().toISOString();
  const newLogs: KitchenStockLog[] = [];
  const lowStockNames: string[] = [];

  const nextIngredients = state.ingredients.map((ing) => {
    const used = usageByIng.get(ing.id);
    if (!used) return ing;
    const after = Math.max(0, Math.round((ing.stock_qty - used) * 100) / 100);
    if (ing.min_stock_qty > 0 && after <= ing.min_stock_qty) {
      lowStockNames.push(ing.name);
    }
    newLogs.push({
      id: `klog_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      ingredient_id: ing.id,
      ingredient_name: ing.name,
      unit: ing.unit,
      kind: 'USAGE',
      delta_qty: -Math.round(used * 100) / 100,
      after_qty: after,
      note: `Terjual (${invoiceRef})`,
      created_at: now,
    });
    return { ...ing, stock_qty: after, updated_at: now };
  });

  saveKitchenInventory(storeId, {
    ...state,
    ingredients: nextIngredients,
    logs: [...newLogs, ...state.logs],
  });

  return { deductedIngredients: usageByIng.size, lowStockNames };
}
