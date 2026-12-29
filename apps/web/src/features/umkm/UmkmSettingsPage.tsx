import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogOut, Trash2, Upload, Users } from 'lucide-react';
import { RupiahInput } from '../../components/RupiahInput';
import {
  cloudSignOut,
  createCloudStaff,
  deleteCloudStaff,
  listCloudStaff,
  loadCloudSession,
  type CloudStaffMember,
} from '../../services/auth/cloudAuth';
import { usePosStore } from '../../stores/usePosStore';
import {
  genUmkmId,
  loadUmkmWorkspace,
  saveUmkmWorkspace,
  type UmkmOutletConfig,
  type UmkmWorkspaceState,
} from '../../services/umkm/umkmLedger';
import { syncUmkmOutletNow } from '../../services/umkm/umkmSyncClient';

export type UmkmMoreTab = 'PAYMENT' | 'WALLETS' | 'TARGETS_STAFF';

export interface UmkmSettingsPageProps {
  initialTab?: UmkmMoreTab;
}

export function UmkmSettingsPage({ initialTab = 'PAYMENT' }: UmkmSettingsPageProps) {
  const navigate = useNavigate();
  const { resetSession } = usePosStore();
  const [ws, setWs] = useState<UmkmWorkspaceState>(() => loadUmkmWorkspace());
  const [tab, setTab] = useState<UmkmMoreTab>(initialTab);
  const [toast, setToast] = useState('');

  // Merchant bank form
  const [bankName, setBankName] = useState('');
  const [bankNumber, setBankNumber] = useState('');
  const [bankHolder, setBankHolder] = useState('');

  // Staff management (Owner self-service)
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
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (tab === 'TARGETS_STAFF' && session?.session_token && isOwner) {
      void listCloudStaff()
        .then(setStaffList)
        .catch(() => {});
    }
  }, [tab, isOwner, session?.session_token]);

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
        setToast('Gambar QRIS berhasil disimpan.');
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
    setToast('Rekening bank ditambahkan.');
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
      setToast('Akun staf berhasil dibuat.');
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

  const handleLogout = () => {
    cloudSignOut();
    resetSession();
    navigate('/login', { replace: true });
  };

  return (
    <div className="w-full min-w-0 overflow-x-hidden bg-[#F4F6F8] min-h-full pb-24 tabular-nums">
      <header className="sticky top-0 z-20 bg-brand-primary text-white px-4 py-3.5 flex items-center justify-between gap-2 shadow-sm">
        <h1 className="text-[18px] font-bold">Lainnya</h1>
        <span className="text-[13px] opacity-90 truncate max-w-[160px]">{activeOutlet.name}</span>
      </header>

      <div className="w-full max-w-lg mx-auto px-4 pt-3 space-y-3 min-w-0">
        {/* Segmen Pengaturan */}
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              ['PAYMENT', 'QRIS & Bank'],
              ['WALLETS', 'Batas Saldo'],
              ['TARGETS_STAFF', 'Target & Staf'],
            ] as Array<[UmkmMoreTab, string]>
          ).map(([id, txt]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`min-h-[48px] rounded-[10px] border text-[13px] font-bold ${
                tab === id
                  ? 'bg-brand-primary border-brand-primary text-white'
                  : 'bg-white border-[#CBD2DC] text-[#101828]'
              }`}
            >
              {txt}
            </button>
          ))}
        </div>

        {toast && (
          <div className="rounded-xl bg-brand-mint border border-brand-primary/20 px-3.5 py-2.5 text-xs font-semibold text-brand-primary flex justify-between gap-2">
            <span className="min-w-0 break-words">{toast}</span>
            <button type="button" onClick={() => setToast('')} className="underline shrink-0">
              Tutup
            </button>
          </div>
        )}

        {tab === 'PAYMENT' && (
          <div className="space-y-3">
            <div className="bg-white rounded-xl p-4 space-y-3 shadow-xs">
              <h2 className="text-sm font-bold text-[#101828]">QRIS Statis</h2>
              <input
                type="text"
                value={activeOutlet.config.staticQris.merchantName}
                onChange={(e) =>
                  updateActiveConfig((cfg) => ({
                    ...cfg,
                    staticQris: { ...cfg.staticQris, merchantName: e.target.value },
                  }))
                }
                placeholder="Nama toko pada layar QRIS"
                className="w-full min-h-[46px] rounded-[10px] border border-[#CBD2DC] px-3 text-sm"
              />
              <label className="inline-flex items-center gap-2 px-4 min-h-[46px] rounded-[10px] bg-brand-primary text-white text-xs font-bold cursor-pointer">
                <Upload className="w-4 h-4" /> Unggah Gambar QRIS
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

            <form onSubmit={handleAddBank} className="bg-white rounded-xl p-4 space-y-3 shadow-xs">
              <h2 className="text-sm font-bold text-[#101828]">Rekening Bank Toko</h2>
              <div className="grid grid-cols-1 gap-2">
                <input
                  type="text"
                  required
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder="Bank / e-wallet (mis. BRI, BCA, DANA)"
                  className="w-full min-h-[46px] rounded-[10px] border border-[#CBD2DC] px-3 text-sm"
                />
                <input
                  type="text"
                  required
                  value={bankNumber}
                  onChange={(e) => setBankNumber(e.target.value)}
                  placeholder="Nomor rekening"
                  className="w-full min-h-[46px] rounded-[10px] border border-[#CBD2DC] px-3 text-sm"
                />
                <input
                  type="text"
                  value={bankHolder}
                  onChange={(e) => setBankHolder(e.target.value)}
                  placeholder="Atas nama pemilik"
                  className="w-full min-h-[46px] rounded-[10px] border border-[#CBD2DC] px-3 text-sm"
                />
              </div>
              <button
                type="submit"
                className="w-full min-h-[46px] rounded-[10px] bg-brand-primary text-white text-sm font-bold"
              >
                + Tambah Rekening
              </button>
              <div className="divide-y divide-slate-100 pt-1">
                {activeOutlet.config.merchantBanks.map((b) => (
                  <div key={b.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-bold text-[#101828] truncate">
                        {b.bankName} — {b.accountNumber || 'Belum diisi'}
                      </div>
                      <div className="text-[#566074] truncate">a.n. {b.holderName}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveConfig((cfg) => ({
                          ...cfg,
                          merchantBanks: cfg.merchantBanks.filter((x) => x.id !== b.id),
                        }))
                      }
                      className="p-1.5 text-[#C0362C] shrink-0"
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
          <div className="bg-white rounded-xl p-4 space-y-3 shadow-xs">
            <h2 className="text-sm font-bold text-[#101828]">Batas Peringatan Saldo Minimum</h2>
            {activeOutlet.config.wallets
              .filter((w) => w.kind !== 'QRIS_SETTLEMENT')
              .map((w) => (
                <div key={w.id} className="flex items-center justify-between gap-3 text-sm">
                  <span className="font-semibold text-[#101828] truncate">{w.name}</span>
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
                    className="w-40 shrink-0"
                    inputClassName="rounded-lg py-2 text-xs"
                  />
                </div>
              ))}
          </div>
        )}

        {tab === 'TARGETS_STAFF' && (
          <div className="space-y-3">
            <div className="bg-white rounded-xl p-4 space-y-3 shadow-xs">
              <h2 className="text-sm font-bold text-[#101828]">Target Laba &amp; Label HP</h2>
              <label className="block space-y-1">
                <span className="text-xs text-[#566074]">Label perangkat ini</span>
                <input
                  type="text"
                  value={ws.deviceLabel}
                  onChange={(e) => {
                    const next = { ...ws, deviceLabel: e.target.value };
                    saveUmkmWorkspace(next);
                    setWs(next);
                  }}
                  className="w-full min-h-[46px] rounded-[10px] border border-[#CBD2DC] px-3 text-sm font-semibold"
                />
              </label>
              <div className="grid grid-cols-1 gap-2.5 text-xs">
                <label className="space-y-1">
                  <span className="text-[#566074] font-semibold">Target Harian</span>
                  <RupiahInput
                    aria-label="Target Harian"
                    value={activeOutlet.config.targets.dailyProfitRp}
                    onValueChange={(raw) =>
                      updateActiveConfig((cfg) => ({
                        ...cfg,
                        targets: { ...cfg.targets, dailyProfitRp: Number(raw) || 0 },
                      }))
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#566074] font-semibold">Target Mingguan</span>
                  <RupiahInput
                    aria-label="Target Mingguan"
                    value={activeOutlet.config.targets.weeklyProfitRp}
                    onValueChange={(raw) =>
                      updateActiveConfig((cfg) => ({
                        ...cfg,
                        targets: { ...cfg.targets, weeklyProfitRp: Number(raw) || 0 },
                      }))
                    }
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#566074] font-semibold">Target Bulanan</span>
                  <RupiahInput
                    aria-label="Target Bulanan"
                    value={activeOutlet.config.targets.monthlyProfitRp}
                    onValueChange={(raw) =>
                      updateActiveConfig((cfg) => ({
                        ...cfg,
                        targets: { ...cfg.targets, monthlyProfitRp: Number(raw) || 0 },
                      }))
                    }
                  />
                </label>
              </div>
            </div>

            {isOwner && (
              <form
                onSubmit={handleCreateStaff}
                className="bg-white rounded-xl p-4 space-y-3 shadow-xs"
              >
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-brand-primary" />
                  <h2 className="text-sm font-bold text-[#101828]">Staf / Kasir Multi-HP</h2>
                </div>
                <div className="grid grid-cols-1 gap-2">
                  <input
                    type="text"
                    required
                    value={staffName}
                    onChange={(e) => setStaffName(e.target.value)}
                    placeholder="Nama kasir"
                    className="w-full min-h-[44px] rounded-[10px] border border-[#CBD2DC] px-3 text-sm"
                  />
                  <input
                    type="email"
                    required
                    value={staffEmail}
                    onChange={(e) => setStaffEmail(e.target.value)}
                    placeholder="Email login kasir"
                    className="w-full min-h-[44px] rounded-[10px] border border-[#CBD2DC] px-3 text-sm"
                  />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={staffPass}
                    onChange={(e) => setStaffPass(e.target.value)}
                    placeholder="Kata sandi (min. 8 karakter)"
                    className="w-full min-h-[44px] rounded-[10px] border border-[#CBD2DC] px-3 text-sm"
                  />
                  <select
                    value={staffRole}
                    onChange={(e) => setStaffRole(e.target.value as 'CASHIER' | 'SUPERVISOR')}
                    className="w-full min-h-[44px] rounded-[10px] border border-[#CBD2DC] px-3 text-sm"
                  >
                    <option value="CASHIER">Kasir (terkunci 1 outlet)</option>
                    <option value="SUPERVISOR">Supervisor (semua outlet)</option>
                  </select>
                  <select
                    value={staffOutletId || activeOutlet.outletId}
                    onChange={(e) => setStaffOutletId(e.target.value)}
                    className="w-full min-h-[44px] rounded-[10px] border border-[#CBD2DC] px-3 text-sm"
                  >
                    {ws.outlets.map((o) => (
                      <option key={o.outletId} value={o.outletId}>
                        Outlet: {o.name}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={staffBusy}
                  className="w-full min-h-[46px] rounded-[10px] bg-brand-primary text-white text-sm font-bold"
                >
                  {staffBusy ? 'Membuat...' : '+ Buat Akun Staf'}
                </button>
                {staffList.length > 0 && (
                  <div className="divide-y divide-slate-100 pt-1">
                    {staffList.map((s) => (
                      <div key={s.account_id} className="py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0 truncate">
                          <strong>{s.full_name}</strong> ({s.role}) · {s.email}
                        </div>
                        {s.role !== 'OWNER' && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteStaff(s.account_id)}
                            className="p-1.5 text-[#C0362C] shrink-0"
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

        {/* Info Akun & Keluar */}
        <div className="bg-white rounded-xl p-4 space-y-2.5 shadow-xs">
          {session?.account && (
            <div className="text-xs text-[#566074]">
              Masuk sebagai <strong className="text-[#101828]">{session.account.email}</strong>
            </div>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="w-full min-h-[48px] rounded-[10px] border border-[#C0362C]/30 bg-red-50 text-[#C0362C] text-sm font-bold flex items-center justify-center gap-2"
          >
            <LogOut className="w-4 h-4" /> Keluar Akun
          </button>
        </div>
      </div>
    </div>
  );
}
