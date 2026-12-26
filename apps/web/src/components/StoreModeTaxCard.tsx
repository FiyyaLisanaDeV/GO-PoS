import { Coffee, LayoutGrid, Percent, Sparkles, Store } from 'lucide-react';
import { EDITION_META } from '../config/appEdition';
import {
  calculateChargesSummary,
  createBusinessPreset,
  useStoreModeConfig,
  type BusinessMode,
  type CupStickerSize,
  type TaxType,
  type UiMode,
} from '../services/settings/storeMode';
import { formatRp } from '../utils/format';

interface StoreModeTaxCardProps {
  storeId?: string | null;
  onSyncTaxRateBps?: (taxRateBps: number) => void;
  onNotify: (msg: string, kind?: 'success' | 'error' | 'info') => void;
}

export function StoreModeTaxCard({
  storeId,
  onSyncTaxRateBps,
  onNotify,
}: StoreModeTaxCardProps) {
  const [cfg, setCfg] = useStoreModeConfig(storeId);
  const preview = calculateChargesSummary(100_000, cfg, 'DINE_IN');

  const applyMode = (mode: BusinessMode) => {
    const preset = createBusinessPreset(mode, cfg.uiMode);
    setCfg(preset);
    onSyncTaxRateBps?.(preset.taxType === 'NONE' ? 0 : Math.round(preset.taxRatePct * 100));
    onNotify(
      mode === 'CAFE_FNB'
        ? 'Mode Cafe / Resto / F&B aktif (PB1 10% + Service Charge 5%)'
        : 'Mode Toko Kelontong / Retail aktif',
    );
  };

  const applyUiMode = (uiMode: UiMode) => {
    setCfg({ ...cfg, uiMode });
    onNotify(
      uiMode === 'SIMPLE'
        ? 'Mode Simple aktif — Sidebar & Beranda diringkas ke menu inti'
        : 'Mode Penuh aktif — Seluruh modul bisnis ditampilkan',
    );
  };

  const updateTax = (patch: Partial<typeof cfg>) => {
    const next = { ...cfg, ...patch };
    if (patch.taxType === 'PB1' && next.taxRatePct === 0) next.taxRatePct = 10;
    if (patch.taxType === 'PPN' && next.taxRatePct === 0) next.taxRatePct = 11;
    if (patch.taxType === 'NONE') next.taxRatePct = 0;
    setCfg(next);
    onSyncTaxRateBps?.(next.taxType === 'NONE' ? 0 : Math.round(next.taxRatePct * 100));
  };

  return (
    <section className="rounded-2xl border border-gray-100 bg-white p-4 shadow-xs space-y-4">
      <div className="flex items-center gap-2">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-mint text-brand-primary">
          <Sparkles className="h-4 w-4" />
        </div>
        <div>
          <h3 className="text-sm font-extrabold text-gray-900">
            Mode Usaha, Tampilan &amp; Pajak (PPN / PB1 / Service Charge)
          </h3>
          <p className="text-[11px] text-gray-500">
            Ubah mode kasir, ringkas/penuhkan menu, atau atur pajak kapan saja tanpa kehilangan data.
          </p>
        </div>
      </div>

      {/* 1. Mode Usaha (terkunci otomatis pada build khusus edisi) */}
      <div className="space-y-1.5">
        <label className="block text-xs font-bold text-gray-700">1. Mode Usaha / Kasir</label>
        {EDITION_META.defaults.lockedBusinessMode ? (
          <div className="rounded-xl border border-brand-primary/30 bg-brand-mint/70 p-3 text-xs text-brand-primary">
            <p className="font-extrabold">{EDITION_META.appName}</p>
            <p className="mt-0.5 text-[11px] opacity-90">{EDITION_META.tagline}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => applyMode('KELONTONG')}
              className={`flex items-center gap-2.5 rounded-xl border p-3 text-left transition ${
                cfg.businessMode === 'KELONTONG'
                  ? 'border-brand-primary bg-brand-mint text-brand-primary'
                  : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              <Store className="h-5 w-5 shrink-0" />
              <div>
                <p className="text-xs font-extrabold">Toko Kelontong</p>
                <p className="text-[10px] opacity-80">Warung, Grosir, Kasbon</p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => applyMode('RETAIL')}
              className={`flex items-center gap-2.5 rounded-xl border p-3 text-left transition ${
                cfg.businessMode === 'RETAIL'
                  ? 'border-brand-primary bg-brand-mint text-brand-primary'
                  : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              <Store className="h-5 w-5 shrink-0" />
              <div>
                <p className="text-xs font-extrabold">Toko Retail</p>
                <p className="text-[10px] opacity-80">Barcode, Varian, PPN</p>
              </div>
            </button>
            <button
              type="button"
              onClick={() => applyMode('CAFE_FNB')}
              className={`flex items-center gap-2.5 rounded-xl border p-3 text-left transition ${
                cfg.businessMode === 'CAFE_FNB'
                  ? 'border-brand-primary bg-brand-mint text-brand-primary'
                  : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
              }`}
            >
              <Coffee className="h-5 w-5 shrink-0" />
              <div>
                <p className="text-xs font-extrabold">Cafe / Resto / F&amp;B</p>
                <p className="text-[10px] opacity-80">Meja, Stiker Gelas, BOM, PB1</p>
              </div>
            </button>
          </div>
        )}
      </div>

      {/* 2. Mode Tampilan */}
      <div className="space-y-1.5">
        <label className="block text-xs font-bold text-gray-700">2. Mode Tampilan Menu</label>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => applyUiMode('SIMPLE')}
            className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left transition ${
              cfg.uiMode === 'SIMPLE'
                ? 'border-brand-primary bg-brand-primary text-white'
                : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
            }`}
          >
            <LayoutGrid className="h-4 w-4 shrink-0" />
            <div>
              <p className="text-xs font-extrabold">Mode Simple</p>
              <p className="text-[10px] opacity-80">6-7 menu inti harian</p>
            </div>
          </button>
          <button
            type="button"
            onClick={() => applyUiMode('FULL')}
            className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left transition ${
              cfg.uiMode === 'FULL'
                ? 'border-brand-primary bg-brand-primary text-white'
                : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
            }`}
          >
            <LayoutGrid className="h-4 w-4 shrink-0" />
            <div>
              <p className="text-xs font-extrabold">Mode Penuh</p>
              <p className="text-[10px] opacity-80">Semua 15+ modul bisnis</p>
            </div>
          </button>
        </div>
      </div>

      {/* 3. Pajak (PPN / PB1) & Service Charge */}
      <div className="space-y-2.5 rounded-xl border border-gray-100 bg-gray-50 p-3">
        <div className="flex items-center gap-1.5 text-xs font-extrabold text-brand-primary">
          <Percent className="h-3.5 w-3.5" />
          <span>Pengaturan Pajak &amp; Service Charge</span>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              ['NONE', 'Tanpa Pajak (0%)'],
              ['PPN', 'PPN (11%/12%)'],
              ['PB1', 'PB1 Resto (10%)'],
            ] as Array<[TaxType, string]>
          ).map(([t, lbl]) => (
            <button
              key={t}
              type="button"
              onClick={() => updateTax({ taxType: t })}
              className={`rounded-lg px-2 py-2 text-[11px] font-bold transition ${
                cfg.taxType === t
                  ? 'bg-brand-primary text-white'
                  : 'border border-gray-200 bg-white text-gray-700'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        {cfg.taxType !== 'NONE' && (
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-[11px] font-bold text-gray-600">
                Tarif {cfg.taxType} (%)
              </label>
              <input
                type="number"
                min="0"
                max="30"
                step="0.5"
                value={cfg.taxRatePct}
                onChange={(e) => updateTax({ taxRatePct: Number(e.target.value) || 0 })}
                className="kasmini-input"
              />
            </div>
            <label className="flex items-center gap-2 self-end rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-[11px] font-semibold text-gray-700">
              <input
                type="checkbox"
                checked={cfg.taxInclusive}
                onChange={(e) => updateTax({ taxInclusive: e.target.checked })}
              />
              <span>Harga sudah termasuk {cfg.taxType}</span>
            </label>
          </div>
        )}

        {cfg.businessMode === 'CAFE_FNB' && (
          <div className="space-y-2 border-t border-gray-200 pt-2.5">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block text-[11px] font-bold text-gray-600">
                  Service Charge F&amp;B (%)
                </label>
                <input
                  type="number"
                  min="0"
                  max="20"
                  step="0.5"
                  value={cfg.serviceChargePct}
                  onChange={(e) => updateTax({ serviceChargePct: Number(e.target.value) || 0 })}
                  className="kasmini-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-gray-600">
                  Ukuran Stiker Gelas
                </label>
                <select
                  value={cfg.cupStickerSize}
                  onChange={(e) =>
                    updateTax({ cupStickerSize: e.target.value as CupStickerSize })
                  }
                  className="kasmini-input"
                >
                  <option value="50x30">50 x 30 mm (Standar Cafe)</option>
                  <option value="40x30">40 x 30 mm (Mini Cup)</option>
                  <option value="58mm">58 mm Thermal Roll</option>
                </select>
              </div>
            </div>
            <div className="flex flex-wrap gap-3 text-[11px] font-semibold text-gray-700">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={cfg.serviceChargeDineInOnly}
                  onChange={(e) => updateTax({ serviceChargeDineInOnly: e.target.checked })}
                />
                <span>Service Charge hanya Dine-In</span>
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={cfg.taxOnServiceCharge}
                  onChange={(e) => updateTax({ taxOnServiceCharge: e.target.checked })}
                />
                <span>{cfg.taxType === 'NONE' ? 'Pajak' : cfg.taxType} termasuk Service Charge</span>
              </label>
            </div>
          </div>
        )}

        {/* Live preview Rp 100.000 */}
        <div className="rounded-xl bg-white p-2.5 text-[11px] text-gray-700 border border-gray-200">
          <p className="font-extrabold text-brand-primary mb-1">
            Pratinjau Hitungan (Belanja Rp 100.000{cfg.businessMode === 'CAFE_FNB' ? ' • Dine-In' : ''}):
          </p>
          <div className="flex justify-between">
            <span>Subtotal Netto</span>
            <span className="font-mono font-bold">{formatRp(preview.netto)}</span>
          </div>
          {preview.serviceChargeAmount > 0 && (
            <div className="flex justify-between">
              <span>Service Charge ({preview.serviceChargePctApplied}%)</span>
              <span className="font-mono font-bold">+{formatRp(preview.serviceChargeAmount)}</span>
            </div>
          )}
          {preview.taxAmount > 0 && (
            <div className="flex justify-between">
              <span>
                {preview.taxLabel} {preview.taxInclusive ? '(Termasuk)' : ''}
              </span>
              <span className="font-mono font-bold">
                {preview.taxInclusive ? '' : '+'}
                {formatRp(preview.taxAmount)}
              </span>
            </div>
          )}
          <div className="mt-1 flex justify-between border-t border-dashed border-gray-200 pt-1 text-xs font-extrabold text-brand-primary">
            <span>Total Bayar Pelanggan</span>
            <span className="font-mono">{formatRp(preview.grandTotal)}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
