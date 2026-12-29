import React, { useMemo, useState } from 'react';
import { AlertTriangle, Plus, Trash2, X } from 'lucide-react';
import { RupiahInput } from '../../components/RupiahInput';
import { loadCloudSession } from '../../services/auth/cloudAuth';
import {
  genUmkmId,
  loadUmkmWorkspace,
  saveUmkmWorkspace,
  type UmkmCatalogCategory,
  type UmkmCatalogItem,
  type UmkmStockMovement,
  type UmkmWorkspaceState,
} from '../../services/umkm/umkmLedger';
import { syncUmkmOutletNow } from '../../services/umkm/umkmSyncClient';

type Segment = 'BARANG' | 'PPOB';
type StockFilter = 'ALL' | 'LOW' | 'EMPTY';

function fmtRpNum(n: number): string {
  return Math.round(n).toLocaleString('id-ID');
}

export function UmkmStockPage() {
  const [ws, setWs] = useState<UmkmWorkspaceState>(() => loadUmkmWorkspace());
  const [segment, setSegment] = useState<Segment>('BARANG');
  const [filter, setFilter] = useState<StockFilter>('ALL');
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState('');

  // Modals
  const [showAddModal, setShowAddModal] = useState(false);
  const [adjustModal, setAdjustModal] = useState<'IN' | 'OPNAME' | null>(null);
  const [newName, setNewName] = useState('');
  const [newCat, setNewCat] = useState<UmkmCatalogCategory>('BARANG_FISIK');
  const [newCost, setNewCost] = useState('');
  const [newSell, setNewSell] = useState('');
  const [newStock, setNewStock] = useState('0');
  const [newMinStock, setNewMinStock] = useState('3');

  const [adjItemId, setAdjItemId] = useState('');
  const [adjQty, setAdjQty] = useState('');
  const [adjReason, setAdjReason] = useState('');

  const session = loadCloudSession();
  const isCashier = session?.account.role === 'CASHIER';
  const actorName = session?.account.full_name || ws.deviceLabel;

  const activeOutlet = useMemo(
    () => ws.outlets.find((o) => o.outletId === ws.activeOutletId) ?? ws.outlets[0],
    [ws],
  );
  const allItems = activeOutlet.config.catalog.filter((c) => c.active);
  const physicalItems = allItems.filter((c) => c.category === 'BARANG_FISIK');
  const ppobItems = allItems.filter((c) => c.category !== 'BARANG_FISIK');
  const movements = (ws.stockMovementsByOutlet?.[activeOutlet.outletId] ?? []).slice(0, 10);

  const lowCount = physicalItems.filter((c) => c.stockQty > 0 && c.stockQty <= (c.minStockQty ?? 3)).length;
  const emptyCount = physicalItems.filter((c) => c.stockQty <= 0).length;

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base = segment === 'BARANG' ? physicalItems : ppobItems;
    return base.filter((c) => {
      if (q && !c.name.toLowerCase().includes(q) && !(c.barcode || '').toLowerCase().includes(q)) {
        return false;
      }
      if (segment === 'BARANG') {
        if (filter === 'LOW') return c.stockQty > 0 && c.stockQty <= (c.minStockQty ?? 3);
        if (filter === 'EMPTY') return c.stockQty <= 0;
      }
      return true;
    });
  }, [segment, physicalItems, ppobItems, search, filter]);

  const persist = (next: UmkmWorkspaceState) => {
    saveUmkmWorkspace(next);
    setWs(next);
    void syncUmkmOutletNow(activeOutlet.outletId);
  };

  const handleAddItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const isPhys = newCat === 'BARANG_FISIK';
    const item: UmkmCatalogItem = {
      id: genUmkmId('cat'),
      name: newName.trim(),
      category: newCat,
      defaultSourceWalletId: newCat === 'PPOB' ? 'w_ppob' : 'w_cash',
      costPrice: Math.max(0, Math.round(Number(newCost) || 0)),
      sellPrice: Math.max(0, Math.round(Number(newSell) || 0)),
      trackStock: isPhys,
      stockQty: isPhys ? Math.max(0, Math.round(Number(newStock) || 0)) : 0,
      minStockQty: isPhys ? Math.max(0, Math.round(Number(newMinStock) || 0)) : undefined,
      active: true,
    };
    const nowUnix = Math.floor(Date.now() / 1000);
    persist({
      ...ws,
      outlets: ws.outlets.map((o) =>
        o.outletId === activeOutlet.outletId
          ? {
              ...o,
              config: {
                ...o.config,
                catalog: [...o.config.catalog, item],
                configVersion: o.config.configVersion + 1,
                updatedAtUnix: nowUnix,
              },
            }
          : o,
      ),
    });
    setNewName('');
    setNewCost('');
    setNewSell('');
    setNewStock('0');
    setShowAddModal(false);
    setToast(`Produk "${item.name}" ditambahkan.`);
  };

  const handleDeleteItem = (id: string) => {
    const nowUnix = Math.floor(Date.now() / 1000);
    persist({
      ...ws,
      outlets: ws.outlets.map((o) =>
        o.outletId === activeOutlet.outletId
          ? {
              ...o,
              config: {
                ...o.config,
                catalog: o.config.catalog.filter((c) => c.id !== id),
                configVersion: o.config.configVersion + 1,
                updatedAtUnix: nowUnix,
              },
            }
          : o,
      ),
    });
    setToast('Produk dihapus.');
  };

  const openAdjust = (mode: 'IN' | 'OPNAME') => {
    const first = physicalItems[0];
    setAdjItemId(first?.id ?? '');
    setAdjQty(mode === 'OPNAME' ? String(first?.stockQty ?? 0) : '');
    setAdjReason(mode === 'IN' ? 'Kulakan barang' : 'Hitung fisik');
    setAdjustModal(mode);
  };

  const handleSaveAdjust = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustModal || !adjItemId) return;
    const target = physicalItems.find((c) => c.id === adjItemId);
    if (!target) return;
    const qtyVal = Math.max(0, Math.round(Number(adjQty) || 0));
    const before = target.stockQty;
    const after = adjustModal === 'IN' ? before + qtyVal : qtyVal;
    const delta = after - before;
    const nowUnix = Math.floor(Date.now() / 1000);

    const mov: UmkmStockMovement = {
      id: genUmkmId('stm'),
      outletId: activeOutlet.outletId,
      itemId: target.id,
      itemName: target.name,
      kind: adjustModal,
      qtyDelta: delta,
      qtyBefore: before,
      qtyAfter: after,
      reason: adjReason.trim() || (adjustModal === 'IN' ? 'Stok masuk' : 'Opname fisik'),
      actorName,
      createdAtUnix: nowUnix,
    };

    const prevMovs = ws.stockMovementsByOutlet ?? {};
    persist({
      ...ws,
      outlets: ws.outlets.map((o) =>
        o.outletId === activeOutlet.outletId
          ? {
              ...o,
              config: {
                ...o.config,
                catalog: o.config.catalog.map((c) =>
                  c.id === target.id ? { ...c, stockQty: after } : c,
                ),
                configVersion: o.config.configVersion + 1,
                updatedAtUnix: nowUnix,
              },
            }
          : o,
      ),
      stockMovementsByOutlet: {
        ...prevMovs,
        [activeOutlet.outletId]: [mov, ...(prevMovs[activeOutlet.outletId] ?? [])],
      },
    });
    setAdjustModal(null);
    setToast(
      adjustModal === 'IN'
        ? `Stok ${target.name} +${delta} (total ${after}).`
        : `Opname ${target.name}: sisa ${after} (selisih ${delta >= 0 ? '+' : ''}${delta}).`,
    );
  };

  return (
    <div className="w-full min-w-0 overflow-x-hidden bg-[#F4F6F8] min-h-full pb-36 tabular-nums">
      <header className="sticky top-0 z-20 bg-brand-primary text-white px-4 py-3.5 flex items-center justify-between gap-2 shadow-sm">
        <h1 className="text-[18px] font-bold">Stok</h1>
        <button
          type="button"
          onClick={() => {
            setNewCat(segment === 'BARANG' ? 'BARANG_FISIK' : 'PPOB');
            setShowAddModal(true);
          }}
          className="text-[13px] font-semibold flex items-center gap-1 hover:opacity-90"
        >
          <Plus className="w-4 h-4" /> {segment === 'BARANG' ? 'Barang' : 'Produk'}
        </button>
      </header>

      <div className="w-full max-w-lg mx-auto px-4 pt-3 space-y-3 min-w-0">
        {toast && (
          <div className="rounded-xl bg-brand-mint border border-brand-primary/20 px-3.5 py-2.5 text-xs font-semibold text-brand-primary flex justify-between gap-2">
            <span className="min-w-0 break-words">{toast}</span>
            <button type="button" onClick={() => setToast('')} className="underline shrink-0">
              Tutup
            </button>
          </div>
        )}

        {/* Segmen Barang / Produk PPOB */}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setSegment('BARANG')}
            className={`min-h-[48px] rounded-[10px] border text-[14px] font-bold ${
              segment === 'BARANG'
                ? 'bg-brand-primary border-brand-primary text-white'
                : 'bg-white border-[#CBD2DC] text-[#101828]'
            }`}
          >
            Barang
          </button>
          <button
            type="button"
            onClick={() => setSegment('PPOB')}
            className={`min-h-[48px] rounded-[10px] border text-[14px] font-bold ${
              segment === 'PPOB'
                ? 'bg-brand-primary border-brand-primary text-white'
                : 'bg-white border-[#CBD2DC] text-[#101828]'
            }`}
          >
            Produk PPOB
          </button>
        </div>

        {/* Pencarian */}
        <input
          type="search"
          aria-label="Cari barang"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari atau scan barcode"
          className="w-full min-h-[48px] rounded-[10px] border border-[#CBD2DC] bg-white px-3 text-[15px]"
        />

        {/* Filter Status Stok (hanya tab Barang) */}
        {segment === 'BARANG' && (
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setFilter('ALL')}
              className={`min-h-[44px] rounded-[10px] border text-[13px] font-bold ${
                filter === 'ALL'
                  ? 'bg-brand-primary border-brand-primary text-white'
                  : 'bg-white border-[#CBD2DC] text-[#101828]'
              }`}
            >
              Semua
            </button>
            <button
              type="button"
              onClick={() => setFilter('LOW')}
              className={`min-h-[44px] rounded-[10px] border text-[13px] font-bold ${
                filter === 'LOW'
                  ? 'bg-brand-primary border-brand-primary text-white'
                  : 'bg-white border-[#CBD2DC] text-[#101828]'
              }`}
            >
              Menipis {lowCount}
            </button>
            <button
              type="button"
              onClick={() => setFilter('EMPTY')}
              className={`min-h-[44px] rounded-[10px] border text-[13px] font-bold ${
                filter === 'EMPTY'
                  ? 'bg-brand-primary border-brand-primary text-white'
                  : 'bg-white border-[#CBD2DC] text-[#101828]'
              }`}
            >
              Habis {emptyCount}
            </button>
          </div>
        )}

        {/* Daftar Item */}
        {filteredItems.length === 0 ? (
          <div className="bg-white rounded-xl p-4 text-center text-[13px] text-[#566074]">
            {segment === 'BARANG'
              ? 'Belum ada barang di filter ini.'
              : 'Belum ada produk PPOB.'}
          </div>
        ) : (
          <div className="space-y-2">
            {filteredItems.map((item) => {
              const isLow =
                item.trackStock && item.stockQty > 0 && item.stockQty <= (item.minStockQty ?? 3);
              const isEmpty = item.trackStock && item.stockQty <= 0;
              return (
                <div
                  key={item.id}
                  className="bg-white rounded-xl px-3.5 py-3 flex items-center justify-between gap-2 shadow-xs"
                >
                  <div className="min-w-0">
                    <div className="text-[15px] font-bold text-[#101828] truncate">
                      {item.name}
                    </div>
                    <div className="text-[13px] text-[#566074]">
                      {!isCashier ? `Modal ${fmtRpNum(item.costPrice)} · ` : ''}
                      Jual {fmtRpNum(item.sellPrice)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {item.trackStock ? (
                      <span
                        className={`text-[14px] font-bold flex items-center gap-1 ${
                          isEmpty
                            ? 'text-[#C0362C]'
                            : isLow
                              ? 'text-[#B54708]'
                              : 'text-[#101828]'
                        }`}
                      >
                        {isEmpty ? 'habis' : `sisa ${item.stockQty}`}
                        {isLow && <AlertTriangle className="w-3.5 h-3.5" />}
                      </span>
                    ) : (
                      <span className="text-[12px] font-semibold text-[#566074]">Deposit</span>
                    )}
                    {!isCashier && (
                      <button
                        type="button"
                        onClick={() => handleDeleteItem(item.id)}
                        className="p-1.5 text-slate-400 hover:text-[#C0362C]"
                        title="Hapus produk"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Riwayat Pergerakan Stok */}
        {segment === 'BARANG' && movements.length > 0 && (
          <div className="bg-white rounded-xl p-3 space-y-2">
            <div className="text-[13px] font-semibold text-[#566074]">Kartu stok terakhir</div>
            <div className="divide-y divide-slate-100">
              {movements.slice(0, 5).map((m) => (
                <div key={m.id} className="py-1.5 flex items-center justify-between gap-2 text-[13px]">
                  <div className="min-w-0">
                    <div className="font-semibold text-[#101828] truncate">
                      {m.itemName} · {m.reason}
                    </div>
                    <div className="text-[11px] text-[#566074]">
                      {m.actorName} · {new Date(m.createdAtUnix * 1000).toLocaleString('id-ID')}
                    </div>
                  </div>
                  <span
                    className={`font-bold shrink-0 ${
                      m.qtyDelta >= 0 ? 'text-[#157F3B]' : 'text-[#C0362C]'
                    }`}
                  >
                    {m.qtyDelta >= 0 ? `+${m.qtyDelta}` : m.qtyDelta} ({m.qtyAfter})
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Sticky Bottom Actions (Stok masuk / Opname) */}
      {segment === 'BARANG' && (
        <div className="fixed bottom-16 md:bottom-0 left-0 right-0 z-20 bg-[#F4F6F8]/95 backdrop-blur-sm border-t border-slate-200 px-4 py-2.5">
          <div className="max-w-lg mx-auto grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={physicalItems.length === 0}
              onClick={() => openAdjust('IN')}
              className="min-h-[48px] rounded-[10px] bg-brand-primary hover:bg-brand-dark text-white text-[14px] font-bold disabled:opacity-50"
            >
              Stok masuk
            </button>
            <button
              type="button"
              disabled={physicalItems.length === 0}
              onClick={() => openAdjust('OPNAME')}
              className="min-h-[48px] rounded-[10px] border border-[#CBD2DC] bg-white text-[#101828] text-[14px] font-bold disabled:opacity-50"
            >
              Opname
            </button>
          </div>
        </div>
      )}

      {/* Modal Tambah Barang / Produk PPOB */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleAddItem}
            className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#101828]">Tambah Produk</h2>
              <button type="button" onClick={() => setShowAddModal(false)}>
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Nama produk (mis. Perdana 5GB)"
              className="w-full min-h-[46px] rounded-[10px] border border-[#CBD2DC] px-3 text-sm"
            />
            <select
              value={newCat}
              onChange={(e) => setNewCat(e.target.value as UmkmCatalogCategory)}
              className="w-full min-h-[46px] rounded-[10px] border border-[#CBD2DC] px-3 text-sm"
            >
              <option value="BARANG_FISIK">Barang fisik (pakai stok)</option>
              <option value="PPOB">Produk PPOB (pakai deposit)</option>
            </select>
            <div className="grid grid-cols-2 gap-2">
              <RupiahInput
                required
                aria-label="Harga Modal"
                value={newCost}
                onValueChange={setNewCost}
                placeholder="Modal"
              />
              <RupiahInput
                required
                aria-label="Harga Jual"
                value={newSell}
                onValueChange={setNewSell}
                placeholder="Jual"
              />
            </div>
            {newCat === 'BARANG_FISIK' && (
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs text-[#566074] space-y-1">
                  <span>Stok awal</span>
                  <input
                    type="number"
                    min={0}
                    value={newStock}
                    onChange={(e) => setNewStock(e.target.value)}
                    className="w-full min-h-[44px] rounded-[10px] border border-[#CBD2DC] px-3 text-sm font-bold"
                  />
                </label>
                <label className="text-xs text-[#566074] space-y-1">
                  <span>Batas menipis</span>
                  <input
                    type="number"
                    min={0}
                    value={newMinStock}
                    onChange={(e) => setNewMinStock(e.target.value)}
                    className="w-full min-h-[44px] rounded-[10px] border border-[#CBD2DC] px-3 text-sm font-bold"
                  />
                </label>
              </div>
            )}
            <button
              type="submit"
              className="w-full min-h-[48px] rounded-[10px] bg-brand-primary text-white text-sm font-bold"
            >
              Simpan Produk
            </button>
          </form>
        </div>
      )}

      {/* Modal Stok Masuk / Opname */}
      {adjustModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveAdjust}
            className="bg-white rounded-2xl max-w-sm w-full p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#101828]">
                {adjustModal === 'IN' ? 'Stok Masuk' : 'Opname Stok Fisik'}
              </h2>
              <button type="button" onClick={() => setAdjustModal(null)}>
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            <select
              value={adjItemId}
              onChange={(e) => {
                setAdjItemId(e.target.value);
                if (adjustModal === 'OPNAME') {
                  const found = physicalItems.find((c) => c.id === e.target.value);
                  setAdjQty(String(found?.stockQty ?? 0));
                }
              }}
              className="w-full min-h-[46px] rounded-[10px] border border-[#CBD2DC] px-3 text-sm font-semibold"
            >
              {physicalItems.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} (sistem: {c.stockQty})
                </option>
              ))}
            </select>
            <label className="block space-y-1">
              <span className="text-xs text-[#566074]">
                {adjustModal === 'IN' ? 'Jumlah masuk' : 'Jumlah fisik di rak'}
              </span>
              <input
                type="number"
                required
                min={0}
                value={adjQty}
                onChange={(e) => setAdjQty(e.target.value)}
                className="w-full min-h-[46px] rounded-[10px] border border-[#CBD2DC] px-3 text-base font-bold"
              />
            </label>
            <input
              type="text"
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              placeholder="Alasan / catatan"
              className="w-full min-h-[46px] rounded-[10px] border border-[#CBD2DC] px-3 text-sm"
            />
            <button
              type="submit"
              className="w-full min-h-[48px] rounded-[10px] bg-brand-primary text-white text-sm font-bold"
            >
              Simpan Perubahan Stok
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
