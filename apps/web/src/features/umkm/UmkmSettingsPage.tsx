import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, Upload, Users } from 'lucide-react';
import { RupiahInput } from '../../components/RupiahInput';
import {
  createCloudStaff,
  deleteCloudStaff,
  listCloudStaff,
  loadCloudSession,
  type CloudStaffMember,
} from '../../services/auth/cloudAuth';
import {
  genUmkmId,
  loadUmkmWorkspace,
  saveUmkmWorkspace,
  type UmkmCatalogCategory,
  type UmkmOutletConfig,
  type UmkmWorkspaceState,
} from '../../services/umkm/umkmLedger';
import { syncUmkmOutletNow } from '../../services/umkm/umkmSyncClient';

type SettingsTab = 'CATALOG' | 'PAYMENT' | 'WALLETS' | 'TARGETS_STAFF';

function fmtRp(n: number): string {
  return `Rp ${Math.round(n).toLocaleString('id-ID')}`;
}

export function UmkmSettingsPage() {
  const [ws, setWs] = useState<UmkmWorkspaceState>(() => loadUmkmWorkspace());
  const [tab, setTab] = useState<SettingsTab>('CATALOG');
  const [toast, setToast] = useState('');

  // Catalog form
  const [catName, setCatName] = useState('');
  const [catCategory, setCatCategory] = useState<UmkmCatalogCategory>('PPOB');
  const [catCost, setCatCost] = useState('');
  const [catSell, setCatSell] = useState('');

  // Merchant bank form
  const [bankName, setBankName] = useState('');
  const [bankNumber, setBankNumber] = useState('');
  const [bankHolder, setBankHolder] = useState('');

  // Staff management (Centralized Account Management — Owner self-service)
  const [staffList, setStaffList] = useState<CloudStaffMember[]>([]);
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPass, setStaffPass] = useState('');
  const [staffName, setStaffName] = useState('');
  const [staffRole, setStaffRole] = useState<'CASHIER' | 'SUPERVISOR'>('CASHIER');
  const [staffOutletId, setStaffOutletId] = useState('');
  const [staffBusy, setStaffBusy] = useState(false);

  const activeOutlet = useMemo(
    () => ws.outlets.find((o) => o.outletId === ws.activeOutletId) ?? ws.outlets[0],
    [ws],
  );
  const session = loadCloudSession();
  const isOwner = !session || !session.account.role || session.account.role === 'OWNER';

  useEffect(() => {
    if (tab === 'TARGETS_STAFF' && session?.session_token && isOwner) {
      void listCloudStaff()
        .then(setStaffList)
        .catch(() => {});
    }
  }, [tab, isOwner]);

  const updateActiveConfig = (mutator: (cfg: UmkmOutletConfig) => UmkmOutletConfig) => {
    const nowUnix = Math.floor(Date.now() / 1000);
    const next: UmkmWorkspaceState = {
      ...ws,
      outlets: ws.outlets.map((o) =>
        o.outletId === activeOutlet.outletId
          ? {
              ...o,
              config: {
                ...mutator(o.config),
                configVersion: o.config.configVersion + 1,
                updatedAtUnix: nowUnix,
              },
            }
          : o,
      ),
    };
    saveUmkmWorkspace(next);
    setWs(next);
    void syncUmkmOutletNow(activeOutlet.outletId);
  };

  const handleAddCatalog = (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    updateActiveConfig((cfg) => ({
      ...cfg,
      catalog: [
        ...cfg.catalog,
        {
          id: genUmkmId('cat'),
          name: catName.trim(),
          category: catCategory,
          defaultSourceWalletId: catCategory === 'PPOB' ? 'w_ppob' : 'w_cash',
          costPrice: Math.max(0, Math.round(Number(catCost) || 0)),
          sellPrice: Math.max(0, Math.round(Number(catSell) || 0)),
          trackStock: catCategory === 'BARANG_FISIK',
          stockQty: 0,
          active: true,
        },
      ],
    }));
    setCatName('');
    setCatCost('');
    setCatSell('');
    setToast('Item katalog disimpan.');
  };

  const handleUploadQris = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        updateActiveConfig((cfg) => ({
          ...cfg,
          staticQris: { ...cfg.staticQris, enabled: true, imageDataUrl: reader.result as string },
        }));
        setToast('Gambar QRIS Statis berhasil diunggah.');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleAddBank = (e: React.FormEvent) => {
    e.preventDefault();
    if (!bankName.trim() || !bankNumber.trim()) return;
    updateActiveConfig((cfg) => ({
      ...cfg,
      merchantBanks: [
        ...cfg.merchantBanks,
        {
          id: genUmkmId('mb'),
          bankName: bankName.trim(),
          accountNumber: bankNumber.trim(),
          holderName: bankHolder.trim() || activeOutlet.name,
          linkedWalletId: 'w_brilink',
          active: true,
        },
      ],
    }));
    setBankName('');
    setBankNumber('');
    setBankHolder('');
    setToast('Rekening bank merchant ditambahkan.');
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setStaffBusy(true);
    try {
      await createCloudStaff({
        email: staffEmail.trim(),
        password: staffPass,
        full_name: staffName.trim(),
        role: staffRole,
        assigned_outlet_id: staffOutletId || activeOutlet.outletId,
      });
      setStaffEmail('');
      setStaffPass('');
      setStaffName('');
      setToast('Akun staf berhasil dibuat!');
      setStaffList(await listCloudStaff());
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Gagal membuat akun staf.');
    } finally {
      setStaffBusy(false);
    }
  };

  const handleDeleteStaff = async (accountId: string) => {
    try {
      await deleteCloudStaff(accountId);
      setStaffList((prev) => prev.filter((s) => s.account_id !== accountId));
      setToast('Akun staf dihapus.');
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Gagal menghapus staf.');
    }
  };

  return (
    <div className="w-full max-w-3xl mx-auto min-w-0 overflow-x-hidden p-3 sm:p-4 space-y-3.5 pb-24">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div className="min-w-0">
          <h1 className="text-base font-extrabold text-slate-900 truncate">PPOB, Pembayaran &amp; Target</h1>
          <p className="text-[11px] text-slate-500 truncate">Merchant: {activeOutlet.name}</p>
        </div>
      </div>

      <div className="flex w-full max-w-full gap-1.5 overflow-x-auto pb-1">
        {(
          [
            ['CATALOG', 'PPOB & Barang'],
            ['PAYMENT', 'QRIS & Rekening'],
            ['WALLETS', 'Kantong & Admin'],
            ['TARGETS_STAFF', 'Target & Staf/HP'],
          ] as Array<[SettingsTab, string]>
        ).map(([id, txt]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-3.5 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 min-h-[44px] ${
              tab === id ? 'bg-brand-primary text-white' : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            {txt}
          </button>
        ))}
      </div>

      {toast && (
        <div className="rounded-xl bg-brand-mint px-3.5 py-2.5 text-xs font-semibold text-brand-primary flex justify-between gap-2 min-w-0">
          <span className="min-w-0 break-words">{toast}</span>
          <button type="button" onClick={() => setToast('')} className="underline shrink-0">
            Tutup
          </button>
        </div>
      )}

      {tab === 'CATALOG' && (
        <div className="space-y-4">
          <form
            onSubmit={handleAddCatalog}
            className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 min-w-0"
          >
            <h2 className="text-sm font-bold text-slate-900">Tambah Produk PPOB / Barang</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                required
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="Nama produk (mis. Token PLN 100rb)"
                className="w-full min-w-0 rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
              <select
                value={catCategory}
                onChange={(e) => setCatCategory(e.target.value as UmkmCatalogCategory)}
                className="w-full min-w-0 rounded-xl border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="PPOB">PPOB (Potong Deposit)</option>
                <option value="BARANG_FISIK">Barang Fisik Konter</option>
                <option value="JASA_TUNAI">Jasa Tunai</option>
              </select>
              <RupiahInput
                required
                aria-label="Harga Modal"
                value={catCost}
                onValueChange={setCatCost}
                placeholder="Harga Modal (mis. 50.350)"
                inputClassName="text-xs py-2"
              />
              <RupiahInput
                required
                aria-label="Harga Jual"
                value={catSell}
                onValueChange={setCatSell}
                placeholder="Harga Jual (mis. 53.000)"
                inputClassName="text-xs py-2"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2.5 rounded-xl bg-brand-primary text-white text-xs font-bold flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Simpan ke Katalog
            </button>
          </form>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 divide-y divide-slate-100">
            {activeOutlet.config.catalog.map((c) => (
              <div key={c.id} className="py-2.5 flex items-center justify-between text-xs">
                <div>
                  <div className="font-bold text-slate-900">{c.name}</div>
                  <div className="text-slate-500">
                    Modal: {fmtRp(c.costPrice)} • Jual: {fmtRp(c.sellPrice)} •{' '}
                    <span className="text-brand-primary font-bold">
                      Untung: {fmtRp(c.sellPrice - c.costPrice)}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    updateActiveConfig((cfg) => ({
                      ...cfg,
                      catalog: cfg.catalog.filter((x) => x.id !== c.id),
                    }))
                  }
                  className="p-1.5 text-red-600"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'PAYMENT' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
            <h2 className="text-sm font-bold text-slate-900">QRIS Statis Merchant</h2>
            <input
              type="text"
              value={activeOutlet.config.staticQris.merchantName}
              onChange={(e) =>
                updateActiveConfig((cfg) => ({
                  ...cfg,
                  staticQris: { ...cfg.staticQris, merchantName: e.target.value },
                }))
              }
              placeholder="Nama Merchant di Layar QRIS"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
            <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand-primary text-white text-xs font-bold cursor-pointer">
              <Upload className="w-4 h-4" /> Unggah Gambar QRIS Statis
              <input type="file" accept="image/*" className="hidden" onChange={handleUploadQris} />
            </label>
            {activeOutlet.config.staticQris.imageDataUrl && (
              <img
                src={activeOutlet.config.staticQris.imageDataUrl}
                alt="QRIS Statis"
                className="w-36 h-36 object-contain rounded-xl border border-slate-200"
              />
            )}
          </div>

          <form
            onSubmit={handleAddBank}
            className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3"
          >
            <h2 className="text-sm font-bold text-slate-900">
              Rekening Bank Merchant Customizable
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                required
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="Bank (BRI / BCA / DANA)"
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                required
                value={bankNumber}
                onChange={(e) => setBankNumber(e.target.value)}
                placeholder="No. Rekening / HP"
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={bankHolder}
                onChange={(e) => setBankHolder(e.target.value)}
                placeholder="Atas Nama"
                className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2.5 rounded-xl bg-brand-primary text-white text-xs font-bold"
            >
              + Tambah Rekening Merchant
            </button>
            <div className="divide-y divide-slate-100 pt-2">
              {activeOutlet.config.merchantBanks.map((b) => (
                <div key={b.id} className="py-2 flex items-center justify-between text-xs">
                  <div>
                    <strong>{b.bankName}</strong> — {b.accountNumber || '(Kosong)'} a.n.{' '}
                    {b.holderName}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updateActiveConfig((cfg) => ({
                        ...cfg,
                        merchantBanks: cfg.merchantBanks.filter((x) => x.id !== b.id),
                      }))
                    }
                    className="p-1 text-red-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </form>
        </div>
      )}

      {tab === 'WALLETS' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 min-w-0">
          <h2 className="text-sm font-bold text-slate-900">Batas Peringatan Saldo Minimum</h2>
          {activeOutlet.config.wallets.map((w) => (
            <div key={w.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-800">{w.name}</span>
              <RupiahInput
                aria-label={`Batas saldo minimum ${w.name}`}
                value={w.minAlertBalance}
                onValueChange={(raw) => {
                  const val = Math.max(0, Math.round(Number(raw) || 0));
                  updateActiveConfig((cfg) => ({
                    ...cfg,
                    wallets: cfg.wallets.map((x) =>
                      x.id === w.id ? { ...x, minAlertBalance: val } : x,
                    ),
                  }));
                }}
                align="right"
                className="sm:w-44"
                inputClassName="rounded-lg py-1.5 text-xs"
              />
            </div>
          ))}
        </div>
      )}

      {tab === 'TARGETS_STAFF' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 min-w-0">
            <h2 className="text-sm font-bold text-slate-900">
              Target Laba Bersih &amp; Label HP Ini
            </h2>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Label Perangkat HP Ini (muncul di Rekap &amp; Watermark Foto)
              </label>
              <input
                type="text"
                value={ws.deviceLabel}
                onChange={(e) => {
                  const next = { ...ws, deviceLabel: e.target.value };
                  saveUmkmWorkspace(next);
                  setWs(next);
                }}
                className="w-full min-w-0 rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="min-w-0">
                <label className="block font-semibold text-slate-600 mb-1">Target Harian (Rp)</label>
                <RupiahInput
                  aria-label="Target Harian"
                  value={activeOutlet.config.targets.dailyProfitRp}
                  onValueChange={(raw) =>
                    updateActiveConfig((cfg) => ({
                      ...cfg,
                      targets: { ...cfg.targets, dailyProfitRp: Number(raw) || 0 },
                    }))
                  }
                  inputClassName="py-2 text-xs"
                />
              </div>
              <div className="min-w-0">
                <label className="block font-semibold text-slate-600 mb-1">Target Mingguan (Rp)</label>
                <RupiahInput
                  aria-label="Target Mingguan"
                  value={activeOutlet.config.targets.weeklyProfitRp}
                  onValueChange={(raw) =>
                    updateActiveConfig((cfg) => ({
                      ...cfg,
                      targets: { ...cfg.targets, weeklyProfitRp: Number(raw) || 0 },
                    }))
                  }
                  inputClassName="py-2 text-xs"
                />
              </div>
              <div className="min-w-0">
                <label className="block font-semibold text-slate-600 mb-1">Target Bulanan (Rp)</label>
                <RupiahInput
                  aria-label="Target Bulanan"
                  value={activeOutlet.config.targets.monthlyProfitRp}
                  onValueChange={(raw) =>
                    updateActiveConfig((cfg) => ({
                      ...cfg,
                      targets: { ...cfg.targets, monthlyProfitRp: Number(raw) || 0 },
                    }))
                  }
                  inputClassName="py-2 text-xs"
                />
              </div>
            </div>
          </div>

          {isOwner && (
            <form
              onSubmit={handleCreateStaff}
              className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3"
            >
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-brand-primary" />
                <h2 className="text-sm font-bold text-slate-900">
                  Kelola Akun Staf / Kasir Multi-HP
                </h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  placeholder="Nama Kasir"
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  type="email"
                  required
                  value={staffEmail}
                  onChange={(e) => setStaffEmail(e.target.value)}
                  placeholder="Email Login Kasir"
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={staffPass}
                  onChange={(e) => setStaffPass(e.target.value)}
                  placeholder="Password (min 8 karakter)"
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
                <select
                  value={staffRole}
                  onChange={(e) => setStaffRole(e.target.value as 'CASHIER' | 'SUPERVISOR')}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="CASHIER">KASIR (Terkunci 1 Merchant)</option>
                  <option value="SUPERVISOR">SUPERVISOR (Semua Merchant)</option>
                </select>
                <select
                  value={staffOutletId || activeOutlet.outletId}
                  onChange={(e) => setStaffOutletId(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-2 text-xs sm:col-span-2"
                >
                  {ws.outlets.map((o) => (
                    <option key={o.outletId} value={o.outletId}>
                      Tugas Merchant: {o.name}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={staffBusy}
                className="px-4 py-2.5 rounded-xl bg-brand-primary text-white text-xs font-bold"
              >
                {staffBusy ? 'Membuat...' : '+ Buat Akun Staf'}
              </button>
              {staffList.length > 0 && (
                <div className="divide-y divide-slate-100 pt-2">
                  {staffList.map((s) => (
                    <div key={s.account_id} className="py-2 flex items-center justify-between text-xs">
                      <div>
                        <strong>{s.full_name}</strong> ({s.role}) — {s.email}
                      </div>
                      {s.role !== 'OWNER' && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteStaff(s.account_id)}
                          className="p-1 text-red-600"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </form>
          )}
        </div>
      )}
    </div>
  );
}
