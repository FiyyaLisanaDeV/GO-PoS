import { AlertTriangle, ChefHat, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  adjustKitchenIngredientStock,
  computeRecipeMetrics,
  deleteKitchenIngredient,
  loadKitchenInventory,
  saveMenuRecipe,
  upsertKitchenIngredient,
  type KitchenInventoryState,
  type KitchenUnit,
  type RecipeLine,
} from '../../services/fnb/kitchenInventory';
import type { Product } from '../../types/pos';
import { formatRp } from '../../utils/format';

interface KitchenInventoryPanelProps {
  storeId?: string | null;
  products: Product[];
  onNotify: (msg: string, kind?: 'success' | 'error' | 'info') => void;
}

const UNITS: KitchenUnit[] = ['gram', 'ml', 'pcs', 'kg', 'liter'];

export function KitchenInventoryPanel({
  storeId,
  products,
  onNotify,
}: KitchenInventoryPanelProps) {
  const [subTab, setSubTab] = useState<'ingredients' | 'recipes' | 'logs'>('ingredients');
  const [data, setData] = useState<KitchenInventoryState>(() => loadKitchenInventory(storeId));

  // Add ingredient form
  const [ingName, setIngName] = useState('');
  const [ingUnit, setIngUnit] = useState<KitchenUnit>('gram');
  const [ingStock, setIngStock] = useState('1000');
  const [ingMin, setIngMin] = useState('200');
  const [ingCost, setIngCost] = useState('150');

  // Quick adjust state
  const [adjustId, setAdjustId] = useState<string | null>(null);
  const [adjustKind, setAdjustKind] = useState<'RESTOCK' | 'WASTE'>('RESTOCK');
  const [adjustQty, setAdjustQty] = useState('');
  const [adjustNote, setAdjustNote] = useState('');

  // Recipe BOM editor
  const [selectedProductId, setSelectedProductId] = useState<string>(products[0]?.id ?? '');
  const [recipeLines, setRecipeLines] = useState<RecipeLine[]>(() => {
    const firstId = products[0]?.id;
    const found = loadKitchenInventory(storeId).recipes.find((r) => r.product_id === firstId);
    return found ? found.lines : [];
  });
  const [pickIngId, setPickIngId] = useState('');
  const [pickQty, setPickQty] = useState('20');

  const lowStockList = data.ingredients.filter(
    (i) => i.min_stock_qty > 0 && i.stock_qty <= i.min_stock_qty,
  );

  const handleAddIngredient = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ingName.trim()) {
      onNotify('Nama bahan baku wajib diisi', 'error');
      return;
    }
    const next = upsertKitchenIngredient(storeId, {
      name: ingName.trim(),
      unit: ingUnit,
      stock_qty: Number(ingStock) || 0,
      min_stock_qty: Number(ingMin) || 0,
      cost_per_unit: Number(ingCost) || 0,
    });
    setData(next);
    setIngName('');
    onNotify('Bahan baku dapur ditambahkan');
  };

  const handleConfirmAdjust = () => {
    if (!adjustId) return;
    const qty = Number(adjustQty) || 0;
    if (qty <= 0) {
      onNotify('Masukkan jumlah yang valid (> 0)', 'error');
      return;
    }
    const next = adjustKitchenIngredientStock(storeId, adjustId, adjustKind, qty, adjustNote);
    setData(next);
    setAdjustId(null);
    setAdjustQty('');
    setAdjustNote('');
    onNotify(adjustKind === 'RESTOCK' ? 'Restock bahan dapur disimpan' : 'Waste bahan dicatat');
  };

  const handleSelectRecipeProduct = (pid: string) => {
    setSelectedProductId(pid);
    const found = data.recipes.find((r) => r.product_id === pid);
    setRecipeLines(found ? found.lines : []);
  };

  const handleAddRecipeLine = () => {
    if (!pickIngId || (Number(pickQty) || 0) <= 0) return;
    setRecipeLines((prev) => {
      const filtered = prev.filter((l) => l.ingredient_id !== pickIngId);
      return [...filtered, { ingredient_id: pickIngId, qty_per_serving: Number(pickQty) }];
    });
  };

  const handleSaveRecipe = () => {
    const prod = products.find((p) => p.id === selectedProductId);
    if (!prod) {
      onNotify('Pilih menu terlebih dahulu', 'error');
      return;
    }
    const next = saveMenuRecipe(storeId, prod.id, prod.name, recipeLines);
    setData(next);
    onNotify(`Resep BOM untuk ${prod.name} tersimpan`);
  };

  const currentMetrics = computeRecipeMetrics(
    selectedProductId
      ? {
          product_id: selectedProductId,
          product_name: '',
          lines: recipeLines,
          updated_at: '',
        }
      : undefined,
    data.ingredients,
  );

  return (
    <div className="space-y-4">
      {lowStockList.length > 0 && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div>
            <p className="font-extrabold">
              {lowStockList.length} Bahan Dapur Menipis — Segera Restock
            </p>
            <p className="mt-0.5 text-[11px]">
              {lowStockList.map((i) => `${i.name} (${i.stock_qty} ${i.unit})`).join(' • ')}
            </p>
          </div>
        </div>
      )}

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['ingredients', `Stok Bahan (${data.ingredients.length})`],
            ['recipes', `Resep Menu / BOM (${data.recipes.length})`],
            ['logs', `Mutasi Dapur (${data.logs.length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSubTab(key)}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
              subTab === key
                ? 'bg-brand-primary text-white shadow-xs'
                : 'border border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {subTab === 'ingredients' && (
        <div className="space-y-4">
          <form
            onSubmit={handleAddIngredient}
            className="rounded-2xl border border-gray-100 bg-white p-4 shadow-xs space-y-3"
          >
            <div className="flex items-center gap-2 text-sm font-extrabold text-brand-primary">
              <ChefHat className="h-4 w-4" />
              <span>Tambah Bahan Baku Dapur</span>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-5">
              <input
                type="text"
                value={ingName}
                onChange={(e) => setIngName(e.target.value)}
                placeholder="Nama bahan (mis. Susu UHT)"
                className="kasmini-input sm:col-span-2"
              />
              <select
                value={ingUnit}
                onChange={(e) => setIngUnit(e.target.value as KitchenUnit)}
                className="kasmini-input"
              >
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    Satuan: {u}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min="0"
                step="any"
                value={ingStock}
                onChange={(e) => setIngStock(e.target.value)}
                placeholder="Stok awal"
                className="kasmini-input"
              />
              <input
                type="number"
                min="0"
                step="any"
                value={ingMin}
                onChange={(e) => setIngMin(e.target.value)}
                placeholder="Batas min"
                className="kasmini-input"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-gray-600">
                <label htmlFor="ing-cost-input" className="font-semibold">
                  HPP / 1 {ingUnit} (Rp):
                </label>
                <input
                  id="ing-cost-input"
                  type="number"
                  min="0"
                  value={ingCost}
                  onChange={(e) => setIngCost(e.target.value)}
                  className="kasmini-input w-28"
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-brand-primary px-4 py-2 text-xs font-extrabold text-white hover:bg-brand-dark"
              >
                <Plus className="h-4 w-4" />
                Simpan Bahan
              </button>
            </div>
          </form>

          <div className="space-y-2">
            {data.ingredients.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-gray-200 bg-white p-6 text-center text-xs text-gray-500">
                Belum ada bahan baku dapur. Tambahkan kopi, susu, sirup, cup, atau bahan makanan untuk mengaktifkan auto-potong resep.
              </div>
            ) : (
              data.ingredients.map((ing) => {
                const isLow = ing.min_stock_qty > 0 && ing.stock_qty <= ing.min_stock_qty;
                return (
                  <div
                    key={ing.id}
                    className="rounded-2xl border border-gray-100 bg-white p-3.5 shadow-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-extrabold text-gray-900">{ing.name}</span>
                          {isLow && (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-extrabold text-amber-800">
                              MENIPIS
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-gray-500">
                          Stok:{' '}
                          <strong className={isLow ? 'text-amber-700' : 'text-brand-primary'}>
                            {ing.stock_qty} {ing.unit}
                          </strong>{' '}
                          • Min: {ing.min_stock_qty} {ing.unit} • HPP: {formatRp(ing.cost_per_unit)}/
                          {ing.unit}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setAdjustId(ing.id);
                            setAdjustKind('RESTOCK');
                            setAdjustQty('');
                            setAdjustNote('');
                          }}
                          className="rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-brand-primary hover:bg-emerald-100"
                        >
                          + Restock
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAdjustId(ing.id);
                            setAdjustKind('WASTE');
                            setAdjustQty('');
                            setAdjustNote('');
                          }}
                          className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] font-bold text-amber-800 hover:bg-amber-100"
                        >
                          Waste
                        </button>
                        <button
                          type="button"
                          onClick={() => setData(deleteKitchenIngredient(storeId, ing.id))}
                          aria-label={`Hapus ${ing.name}`}
                          className="rounded-lg p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {adjustId === ing.id && (
                      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-gray-50 p-2.5">
                        <span className="text-xs font-bold text-gray-700">
                          {adjustKind === 'RESTOCK' ? 'Tambah Stok' : 'Catat Waste'} ({ing.unit}):
                        </span>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={adjustQty}
                          onChange={(e) => setAdjustQty(e.target.value)}
                          placeholder="Jumlah"
                          className="kasmini-input w-24"
                        />
                        <input
                          type="text"
                          value={adjustNote}
                          onChange={(e) => setAdjustNote(e.target.value)}
                          placeholder="Catatan (opsional)"
                          className="kasmini-input flex-1 min-w-[140px]"
                        />
                        <button
                          type="button"
                          onClick={handleConfirmAdjust}
                          className="rounded-lg bg-brand-primary px-3 py-2 text-xs font-bold text-white"
                        >
                          Simpan
                        </button>
                        <button
                          type="button"
                          onClick={() => setAdjustId(null)}
                          className="rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-xs font-semibold text-gray-600"
                        >
                          Batal
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {subTab === 'recipes' && (
        <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-xs space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-gray-700">
                Pilih Menu F&amp;B
              </label>
              <select
                value={selectedProductId}
                onChange={(e) => handleSelectRecipeProduct(e.target.value)}
                className="kasmini-input"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatRp(p.sell_price)})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center justify-between rounded-xl bg-brand-mint px-3.5 py-2.5 text-xs">
              <div>
                <p className="text-[11px] font-semibold text-brand-primary">Estimasi HPP Resep</p>
                <p className="text-base font-extrabold text-brand-primary">
                  {formatRp(currentMetrics.estimatedHpp)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] font-semibold text-brand-primary">Sisa Porsi</p>
                <p className="text-base font-extrabold text-brand-primary">
                  {currentMetrics.maxServings === null ? '-' : `${currentMetrics.maxServings} porsi`}
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <select
              value={pickIngId}
              onChange={(e) => setPickIngId(e.target.value)}
              className="kasmini-input flex-1 min-w-[180px]"
            >
              <option value="">-- Pilih Bahan Baku --</option>
              {data.ingredients.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} ({i.unit})
                </option>
              ))}
            </select>
            <input
              type="number"
              min="0"
              step="any"
              value={pickQty}
              onChange={(e) => setPickQty(e.target.value)}
              placeholder="Takaran / porsi"
              className="kasmini-input w-32"
            />
            <button
              type="button"
              onClick={handleAddRecipeLine}
              className="rounded-xl bg-emerald-50 px-3.5 py-2 text-xs font-extrabold text-brand-primary hover:bg-emerald-100"
            >
              + Tambah ke Resep
            </button>
          </div>

          <div className="space-y-1.5">
            {recipeLines.map((line) => {
              const ing = data.ingredients.find((i) => i.id === line.ingredient_id);
              return (
                <div
                  key={line.ingredient_id}
                  className="flex items-center justify-between rounded-xl border border-gray-100 bg-gray-50 px-3 py-2 text-xs"
                >
                  <span>
                    <strong>{ing?.name ?? line.ingredient_id}</strong> — {line.qty_per_serving}{' '}
                    {ing?.unit ?? ''} / porsi
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setRecipeLines((prev) =>
                        prev.filter((l) => l.ingredient_id !== line.ingredient_id),
                      )
                    }
                    className="text-red-500 hover:text-red-700 font-bold"
                  >
                    Hapus
                  </button>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleSaveRecipe}
            className="rounded-xl bg-brand-primary px-4 py-2.5 text-xs font-extrabold text-white hover:bg-brand-dark"
          >
            Simpan Resep Menu (Auto-Potong Saat Terjual)
          </button>
        </div>
      )}

      {subTab === 'logs' && (
        <div className="space-y-2">
          {data.logs.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-gray-200 bg-white p-6 text-center text-xs text-gray-500">
              Belum ada mutasi bahan baku dapur.
            </div>
          ) : (
            data.logs.slice(0, 50).map((log) => (
              <div
                key={log.id}
                className="flex items-center justify-between rounded-xl border border-gray-100 bg-white px-3.5 py-2.5 text-xs"
              >
                <div>
                  <span className="font-extrabold text-gray-900">{log.ingredient_name}</span>{' '}
                  <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-bold text-gray-600">
                    {log.kind}
                  </span>
                  <p className="text-[11px] text-gray-500">{log.note}</p>
                </div>
                <div className="text-right">
                  <p
                    className={`font-extrabold ${
                      log.delta_qty >= 0 ? 'text-emerald-700' : 'text-rose-600'
                    }`}
                  >
                    {log.delta_qty >= 0 ? `+${log.delta_qty}` : log.delta_qty} {log.unit}
                  </p>
                  <p className="text-[11px] text-gray-500">
                    Sisa: {log.after_qty} {log.unit}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
