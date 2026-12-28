import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Copy,
  Image as ImageIcon,
  Plus,
  QrCode,
  RefreshCw,
  Share2,
  Wallet,
} from 'lucide-react';
import { ConfirmModal } from '../../components/ConfirmModal';
import { RupiahInput } from '../../components/RupiahInput';
import { getOrCreateCloudDeviceId, loadCloudSession } from '../../services/auth/cloudAuth';
import {
  buildUmkmLedgerEntry,
  computeUmkmPeriodSummary,
  computeWalletBalances,
  createDefaultOutletConfig,
  genUmkmId,
  loadUmkmWorkspace,
  resolveBrilinkAdminTier,
  saveUmkmWorkspace,
  type BrilinkAdminMode,
  type UmkmCatalogItem,
  type UmkmLedgerEntry,
  type UmkmPaymentMethod,
  type UmkmPeriodKind,
  type UmkmShift,
  type UmkmWorkspaceState,
} from '../../services/umkm/umkmLedger';
import {
  captureOrPickProofImage,
  formatIndonesianTimestamp,
  saveLocalProofPhoto,
  stampProofPhotoWithTimestamp,
} from '../../services/umkm/umkmProofStore';
import { createRemoteUmkmOutlet, syncUmkmOutletNow } from '../../services/umkm/umkmSyncClient';

type DeskTab = 'PPOB' | 'TUNAI' | 'TRANSFER' | 'TARIK' | 'KELUAR_MUTASI' | 'KASBON';

function fmtRp(n: number): string {
  return `Rp ${Math.round(n).toLocaleString('id-ID')}`;
}

export function UmkmDeskPage() {
  const [ws, setWs] = useState<UmkmWorkspaceState>(() => loadUmkmWorkspace());
  const [activeTab, setActiveTab] = useState<DeskTab>('PPOB');
  const [targetPeriod, setTargetPeriod] = useState<UmkmPeriodKind>('DAILY');
  const [syncState, setSyncState] = useState<'idle' | 'syncing' | 'synced' | 'offline'>('idle');
  const [toast, setToast] = useState<string>('');

  // Form states
  const [selectedCatalogId, setSelectedCatalogId] = useState<string>('');
  const [label, setLabel] = useState<string>('');
  const [costPrice, setCostPrice] = useState<string>('');
  const [sellOrPrincipal, setSellOrPrincipal] = useState<string>('');
  const [adminFee, setAdminFee] = useState<string>('');
  const [bankCost, setBankCost] = useState<string>('0');
  const [adminMode, setAdminMode] = useState<BrilinkAdminMode>('CASH_SEPARATE');
  const [paymentMethod, setPaymentMethod] = useState<UmkmPaymentMethod>('CASH');
  const [merchantBankId, setMerchantBankId] = useState<string>('');
  const [customerRef, setCustomerRef] = useState<string>('');
  const [customerName, setCustomerName] = useState<string>('');
  const [tokenSn, setTokenSn] = useState<string>('');
  const [outSubKind, setOutSubKind] = useState<'MUTATION' | 'EXPENSE' | 'CASH_IN'>('MUTATION');
  const [sourceWalletId, setSourceWalletId] = useState<string>('w_cash');
  const [targetWalletId, setTargetWalletId] = useState<string>('w_brilink');

  // Proof photo state
  const [proofPreviewUrl, setProofPreviewUrl] = useState<string | null>(null);
  const [proofCapturedDisplay, setProofCapturedDisplay] = useState<string>('');
  const [proofBusy, setProofBusy] = useState<boolean>(false);

  // Modals
  const [showQrisModal, setShowQrisModal] = useState<boolean>(false);
  const [pendingEntry, setPendingEntry] = useState<UmkmLedgerEntry | null>(null);
  const [lastSavedEntry, setLastSavedEntry] = useState<UmkmLedgerEntry | null>(null);
  const [showAddOutlet, setShowAddOutlet] = useState<boolean>(false);
  const [newOutletName, setNewOutletName] = useState<string>('');
  const [openingInputs, setOpeningInputs] = useState<Record<string, string>>({});

  const activeOutlet = useMemo(
    () => ws.outlets.find((o) => o.outletId === ws.activeOutletId) ?? ws.outlets[0],
    [ws],
  );
  const entries = ws.entriesByOutlet[activeOutlet.outletId] ?? [];
  const shifts = ws.shiftsByOutlet[activeOutlet.outletId] ?? [];
  const openShift = useMemo(() => shifts.find((s) => s.status === 'OPEN') ?? null, [shifts]);
  const balances = useMemo(
    () => computeWalletBalances(activeOutlet.config.wallets, entries),
    [activeOutlet.config.wallets, entries],
  );
  const periodSummary = useMemo(
    () => computeUmkmPeriodSummary(entries, targetPeriod, activeOutlet.config.targets),
    [entries, targetPeriod, activeOutlet.config.targets],
  );
  const unsyncedCount = useMemo(() => entries.filter((e) => !e.synced).length, [entries]);

  const unpaidKasbons = useMemo(() => {
    const settledIds = new Set(
      entries
        .filter((e) => !e.isVoided && e.txType === 'KASBON_SETTLEMENT' && e.kasbonEntryId)
        .map((e) => e.kasbonEntryId as string),
    );
    return entries.filter(
      (e) => !e.isVoided && e.paymentMethod === 'KASBON' && !e.kasbonSettled && !settledIds.has(e.entryId),
    );
  }, [entries]);

  useEffect(() => {
    const firstBank = activeOutlet.config.merchantBanks.find((b) => b.active);
    if (firstBank && !merchantBankId) setMerchantBankId(firstBank.id);
  }, [activeOutlet.config.merchantBanks, merchantBankId]);

  useEffect(() => {
    const init: Record<string, string> = {};
    for (const w of activeOutlet.config.wallets) {
      init[w.id] = String(balances[w.id] ?? w.baselineBalance ?? 0);
    }
    setOpeningInputs(init);
  }, [activeOutlet.outletId]);

  const triggerSync = async () => {
    setSyncState('syncing');
    const res = await syncUmkmOutletNow(activeOutlet.outletId);
    if (res.status === 'synced') {
      setWs(loadUmkmWorkspace());
      setSyncState('synced');
    } else {
      setSyncState('offline');
    }
  };

  useEffect(() => {
    const id = globalThis.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void triggerSync();
      }
    }, 15_000);
    return () => globalThis.clearInterval(id);
  }, [activeOutlet.outletId]);

  const updateWorkspace = (next: UmkmWorkspaceState) => {
    saveUmkmWorkspace(next);
    setWs(next);
  };

  const handleOpenShift = () => {
    const nowUnix = Math.floor(Date.now() / 1000);
    const openingBalances: Record<string, number> = {};
    const updatedWallets = activeOutlet.config.wallets.map((w) => {
      const val = Math.max(0, Math.round(Number(openingInputs[w.id] || 0)));
      openingBalances[w.id] = val;
      // Set baseline hanya jika belum ada mutasi atau user mengubah modal awal
      const currentBal = balances[w.id] ?? 0;
      if (val !== currentBal) {
        return { ...w, baselineBalance: val, baselineSetAtUnix: nowUnix };
      }
      return w;
    });
    const shift: UmkmShift = {
      shiftId: genUmkmId('shf'),
      outletId: activeOutlet.outletId,
      deviceId: getOrCreateCloudDeviceId(),
      cashierName: loadCloudSession()?.account.full_name || ws.deviceLabel,
      status: 'OPEN',
      openingBalances,
      notes: '',
      openedAtUnix: nowUnix,
      updatedAtUnix: nowUnix,
      synced: false,
    };
    const next: UmkmWorkspaceState = {
      ...ws,
      outlets: ws.outlets.map((o) =>
        o.outletId === activeOutlet.outletId
          ? {
              ...o,
              config: {
                ...o.config,
                wallets: updatedWallets,
                configVersion: o.config.configVersion + 1,
                updatedAtUnix: nowUnix,
              },
            }
          : o,
      ),
      shiftsByOutlet: {
        ...ws.shiftsByOutlet,
        [activeOutlet.outletId]: [shift, ...shifts],
      },
    };
    updateWorkspace(next);
    setToast('Kasir berhasil dibuka! Modal awal tercatat.');
    globalThis.setTimeout(() => void triggerSync(), 1500);
  };

  const handleSelectCatalog = (item: UmkmCatalogItem) => {
    setSelectedCatalogId(item.id);
    setLabel(item.name);
    setCostPrice(String(item.costPrice));
    setSellOrPrincipal(String(item.sellPrice));
  };

  const handlePrincipalChange = (val: string) => {
    setSellOrPrincipal(val);
    if (activeTab === 'TRANSFER' || activeTab === 'TARIK') {
      const amt = Number(val) || 0;
      if (amt > 0) {
        const tier = resolveBrilinkAdminTier(amt, activeOutlet.config.adminTiers);
        setAdminFee(String(tier.adminFee));
        setBankCost(String(tier.defaultBankCost));
      }
    }
  };

  const handleCaptureProof = async (source: 'camera' | 'gallery') => {
    setProofBusy(true);
    try {
      const raw = await captureOrPickProofImage(source);
      const now = new Date();
      const display = formatIndonesianTimestamp(now);
      const amt = (Number(sellOrPrincipal) || 0) + (activeTab === 'TRANSFER' ? Number(adminFee) || 0 : 0);
      const methodLabel =
        paymentMethod === 'STATIC_QRIS'
          ? 'QRIS Statis'
          : paymentMethod === 'BANK_TRANSFER'
            ? activeOutlet.config.merchantBanks.find((b) => b.id === merchantBankId)?.bankName ||
              'Transfer Rekening'
            : 'Tunai';
      const stamped = await stampProofPhotoWithTimestamp(raw, {
        outletName: activeOutlet.name,
        capturedAtIso: now.toISOString(),
        capturedAtDisplay: display,
        inflowAmountRp: fmtRp(amt),
        paymentMethodLabel: methodLabel,
        txLabel: label || activeTab,
        deviceLabel: ws.deviceLabel,
        txCode: genUmkmId('TX').slice(-8),
      });
      setProofPreviewUrl(stamped);
      setProofCapturedDisplay(display);
    } catch (err) {
      setToast(err instanceof Error ? err.message : 'Gagal mengambil foto bukti.');
    } finally {
      setProofBusy(false);
    }
  };

  const handlePrepareSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const principal = Math.max(0, Math.round(Number(sellOrPrincipal) || 0));
    if (principal <= 0) {
      setToast('Nominal transaksi harus lebih dari Rp 0.');
      return;
    }
    const txType =
      activeTab === 'PPOB'
        ? 'PPOB_SALE'
        : activeTab === 'TUNAI'
          ? 'CASH_SALE'
          : activeTab === 'TRANSFER'
            ? 'BRILINK_TRANSFER'
            : activeTab === 'TARIK'
              ? 'BRILINK_TARIK_TUNAI'
              : outSubKind === 'MUTATION'
                ? 'WALLET_MUTATION'
                : outSubKind === 'EXPENSE'
                  ? 'OPERATIONAL_EXPENSE'
                  : 'CASH_IN_OTHER';

    const entry = buildUmkmLedgerEntry({
      outletId: activeOutlet.outletId,
      shiftId: openShift?.shiftId ?? 'no_shift',
      deviceId: getOrCreateCloudDeviceId(),
      deviceLabel: ws.deviceLabel,
      config: activeOutlet.config,
      txType,
      paymentMethod: activeTab === 'KELUAR_MUTASI' ? 'INTERNAL' : paymentMethod,
      label: label || activeTab,
      costPrice: Number(costPrice) || 0,
      sellOrPrincipalAmount: principal,
      adminFee: Number(adminFee) || 0,
      bankCost: Number(bankCost) || 0,
      sourceWalletId,
      targetWalletId,
      merchantBankId,
      adminMode,
      customerRef,
      customerName,
      tokenSn,
      proofPhotoId: proofPreviewUrl ? genUmkmId('prf') : undefined,
    });
    setPendingEntry(entry);
  };

  const handleConfirmSave = async () => {
    if (!pendingEntry) return;
    if (pendingEntry.proofPhotoId && proofPreviewUrl) {
      await saveLocalProofPhoto({
        proofId: pendingEntry.proofPhotoId,
        outletId: activeOutlet.outletId,
        entryId: pendingEntry.entryId,
        dataUrl: proofPreviewUrl,
        meta: {
          outletName: activeOutlet.name,
          capturedAtIso: new Date().toISOString(),
          capturedAtDisplay: proofCapturedDisplay || formatIndonesianTimestamp(),
          inflowAmountRp: fmtRp(pendingEntry.inflowAmount),
          paymentMethodLabel: pendingEntry.paymentMethod,
          txLabel: pendingEntry.label,
          deviceLabel: ws.deviceLabel,
          txCode: pendingEntry.entryId,
        },
        capturedAtUnix: pendingEntry.txUnix,
        synced: false,
      });
    }
    const next: UmkmWorkspaceState = {
      ...ws,
      entriesByOutlet: {
        ...ws.entriesByOutlet,
        [activeOutlet.outletId]: [pendingEntry, ...entries],
      },
    };
    updateWorkspace(next);
    setLastSavedEntry(pendingEntry);
    setPendingEntry(null);
    setLabel('');
    setCostPrice('');
    setSellOrPrincipal('');
    setAdminFee('');
    setBankCost('0');
    setCustomerRef('');
    setCustomerName('');
    setTokenSn('');
    setProofPreviewUrl(null);
    setSelectedCatalogId('');
    setToast('Transaksi tersimpan! Saldo kantong diperbarui.');
    globalThis.setTimeout(() => void triggerSync(), 1500);
  };

  const handleSettleKasbon = (k: UmkmLedgerEntry) => {
    const settle = buildUmkmLedgerEntry({
      outletId: activeOutlet.outletId,
      shiftId: openShift?.shiftId ?? 'no_shift',
      deviceId: getOrCreateCloudDeviceId(),
      deviceLabel: ws.deviceLabel,
      config: activeOutlet.config,
      txType: 'KASBON_SETTLEMENT',
      paymentMethod: paymentMethod === 'KASBON' ? 'CASH' : paymentMethod,
      label: `Pelunasan Kasbon: ${k.customerName || k.label}`,
      sellOrPrincipalAmount: k.sellOrPrincipalAmount + k.adminFee,
      merchantBankId,
      kasbonEntryId: k.entryId,
      customerName: k.customerName,
    });
    const nextEntries = [
      settle,
      ...entries.map((e) => (e.entryId === k.entryId ? { ...e, kasbonSettled: true } : e)),
    ];
    updateWorkspace({
      ...ws,
      entriesByOutlet: { ...ws.entriesByOutlet, [activeOutlet.outletId]: nextEntries },
    });
    setToast(`Kasbon ${k.customerName || k.label} lunas!`);
    globalThis.setTimeout(() => void triggerSync(), 1500);
  };

  const handleAddOutlet = async () => {
    const nm = newOutletName.trim();
    if (!nm) return;
    const newOut = {
      outletId: genUmkmId('out'),
      name: nm,
      address: '',
      phone: '',
      config: createDefaultOutletConfig(),
    };
    const rem = await createRemoteUmkmOutlet(newOut);
    if (!rem.ok) {
      setToast(rem.error || 'Gagal menambah merchant.');
      return;
    }
    updateWorkspace({
      ...ws,
      activeOutletId: newOut.outletId,
      outlets: [...ws.outlets, newOut],
      entriesByOutlet: { ...ws.entriesByOutlet, [newOut.outletId]: [] },
      shiftsByOutlet: { ...ws.shiftsByOutlet, [newOut.outletId]: [] },
      lastPulledSeqByOutlet: { ...ws.lastPulledSeqByOutlet, [newOut.outletId]: 0 },
      lastSyncedUnixByOutlet: { ...ws.lastSyncedUnixByOutlet, [newOut.outletId]: 0 },
    });
    setNewOutletName('');
    setShowAddOutlet(false);
    setToast(`Merchant "${nm}" ditambahkan.`);
  };

  const handleShareReceiptWa = (entry: UmkmLedgerEntry) => {
    const lines = [
      `*${activeOutlet.name}*`,
      `Transaksi: ${entry.label}`,
      `Nominal: ${fmtRp(entry.sellOrPrincipalAmount + entry.adminFee)}`,
      entry.customerRef ? `Tujuan: ${entry.customerRef}` : '',
      entry.tokenSn ? `SN/Token: ${entry.tokenSn}` : '',
      `Metode: ${entry.paymentMethod}`,
      `Waktu: ${new Date(entry.txUnix * 1000).toLocaleString('id-ID')}`,
      `Terima kasih!`,
    ]
      .filter(Boolean)
      .join('\n');
    const url = `https://wa.me/?text=${encodeURIComponent(lines)}`;
    window.open(url, '_blank');
  };

  const selectedBank = activeOutlet.config.merchantBanks.find((b) => b.id === merchantBankId);
  const ppobProfitPreview = (Number(sellOrPrincipal) || 0) - (Number(costPrice) || 0);
  const brilinkProfitPreview = (Number(adminFee) || 0) - (Number(bankCost) || 0);

  return (
    <div className="w-full max-w-3xl mx-auto min-w-0 overflow-x-hidden p-3 sm:p-4 space-y-3.5 pb-24">
      {/* Top Bar Multi-Merchant & Sync Status */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2 shadow-sm min-w-0 max-w-full">
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <select
            aria-label="Pilih Merchant"
            value={activeOutlet.outletId}
            onChange={(e) => updateWorkspace({ ...ws, activeOutletId: e.target.value })}
            className="w-full min-w-0 truncate rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold text-slate-900 bg-white flex-1"
          >
            {ws.outlets.map((o) => (
              <option key={o.outletId} value={o.outletId}>
                {o.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setShowAddOutlet((v) => !v)}
            className="p-2.5 rounded-xl bg-brand-mint text-brand-primary font-bold shrink-0"
            title="Tambah Merchant Baru"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
        <button
          type="button"
          onClick={() => void triggerSync()}
          className="px-3 py-2 rounded-xl bg-brand-primary hover:bg-brand-dark text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${syncState === 'syncing' ? 'animate-spin' : ''}`} />
          {unsyncedCount > 0 ? `${unsyncedCount} Antrean` : 'Sync Multi-HP'}
        </button>
      </div>

      {showAddOutlet && (
        <div className="bg-white rounded-2xl border border-brand-primary/30 p-3.5 flex gap-2 min-w-0">
          <input
            type="text"
            value={newOutletName}
            onChange={(e) => setNewOutletName(e.target.value)}
            placeholder="Nama Merchant / Cabang baru..."
            className="flex-1 min-w-0 rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="button"
            onClick={() => void handleAddOutlet()}
            className="px-4 py-2 rounded-xl bg-brand-primary text-white text-xs font-bold shrink-0"
          >
            Tambah
          </button>
        </div>
      )}

      {toast && (
        <div className="rounded-xl bg-brand-mint border border-brand-primary/20 px-3.5 py-2.5 text-xs font-semibold text-brand-primary flex items-center justify-between gap-2 min-w-0">
          <span className="min-w-0 break-words">{toast}</span>
          <button type="button" onClick={() => setToast('')} className="underline ml-2 shrink-0">
            Tutup
          </button>
        </div>
      )}

      {/* Workflow 1: Buka Kasir Modal Awal (jika belum ada shift OPEN) */}
      {!openShift ? (
        <div className="bg-white rounded-2xl border-2 border-brand-primary/30 p-4 space-y-3 shadow-sm min-w-0">
          <div className="flex items-center gap-2">
            <Wallet className="w-5 h-5 text-brand-primary shrink-0" />
            <h2 className="text-base font-bold text-slate-900">1. Buka Kasir — Modal Awal</h2>
          </div>
          <p className="text-xs text-slate-500">
            Masukkan saldo awal tiap kantong sebelum mulai melayani transaksi PPOB, Tunai &amp; BRILink.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {activeOutlet.config.wallets
              .filter((w) => w.active)
              .map((w) => (
                <div key={w.id} className="bg-slate-50 rounded-xl p-2.5 border border-slate-200 min-w-0">
                  <label className="block text-xs font-semibold text-slate-700 mb-1 truncate">
                    {w.name}
                  </label>
                  <RupiahInput
                    aria-label={`Modal awal ${w.name}`}
                    value={openingInputs[w.id] ?? '0'}
                    onValueChange={(raw) =>
                      setOpeningInputs((prev) => ({ ...prev, [w.id]: raw }))
                    }
                    placeholder="0"
                    inputClassName="rounded-lg py-2 text-sm"
                  />
                </div>
              ))}
          </div>
          <button
            type="button"
            onClick={handleOpenShift}
            className="w-full py-3 rounded-xl bg-brand-primary hover:bg-brand-dark text-white text-sm font-bold"
          >
            Buka Kasir Sekarang
          </button>
        </div>
      ) : (
        /* Chip Saldo Kantong Real-Time */
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {activeOutlet.config.wallets
            .filter((w) => w.active)
            .map((w) => {
              const bal = balances[w.id] ?? 0;
              const low = bal < w.minAlertBalance;
              return (
                <div
                  key={w.id}
                  className={`rounded-2xl p-3 border min-w-0 ${
                    low ? 'bg-amber-50 border-amber-300' : 'bg-white border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs text-slate-500 gap-1">
                    <span className="font-semibold truncate">{w.name}</span>
                    {low && <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />}
                  </div>
                  <div className="text-base font-extrabold text-slate-900 mt-1 tabular-nums truncate">
                    {fmtRp(bal)}
                  </div>
                  {low && (
                    <div className="text-[11px] font-semibold text-amber-700 mt-0.5">
                      Saldo di bawah min ({fmtRp(w.minAlertBalance)})
                    </div>
                  )}
                </div>
              );
            })}
        </div>
      )}

      {/* Progress Target Harian / Mingguan / Bulanan */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 space-y-2 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-slate-800">Target Keuntungan &amp; Transaksi</span>
          <div className="flex gap-1">
            {(['DAILY', 'WEEKLY', 'MONTHLY'] as UmkmPeriodKind[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setTargetPeriod(p)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                  targetPeriod === p
                    ? 'bg-brand-primary text-white'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {p === 'DAILY' ? 'Harian' : p === 'WEEKLY' ? 'Mingguan' : 'Bulanan'}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="min-w-0">
            <div className="flex justify-between font-semibold gap-2">
              <span className="truncate">Laba: {fmtRp(periodSummary.netProfitRp)}</span>
              <span className="shrink-0">{periodSummary.profitProgressPct}%</span>
            </div>
            <div className="h-2 rounded-full bg-slate-100 mt-1 overflow-hidden">
              <div
                className="h-full bg-brand-primary rounded-full"
                style={{ width: `${periodSummary.profitProgressPct}%` }}
              />
            </div>
          </div>
          <div className="min-w-0">
            <div className="flex justify-between font-semibold gap-2">
              <span className="truncate">
                Tx: {periodSummary.txCount}/{periodSummary.targetTxCount}
              </span>
              <span className="shrink-0">{periodSummary.txProgressPct}%</span>
            </div>
            <div className="h-2 rounded-full bg-slate-100 mt-1 overflow-hidden">
              <div
                className="h-full bg-brand-primary rounded-full"
                style={{ width: `${periodSummary.txProgressPct}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Tabs Transaksi Cepat */}
      <div className="flex w-full max-w-full gap-1.5 overflow-x-auto pb-1">
        {(
          [
            ['PPOB', 'PPOB'],
            ['TUNAI', 'Tunai'],
            ['TRANSFER', 'BRILink Transfer'],
            ['TARIK', 'Tarik Tunai'],
            ['KELUAR_MUTASI', 'Dana Keluar / Mutasi'],
            ['KASBON', `Kasbon (${unpaidKasbons.length})`],
          ] as Array<[DeskTab, string]>
        ).map(([id, text]) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveTab(id)}
            className={`px-3.5 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 min-h-[44px] ${
              activeTab === id
                ? 'bg-brand-primary text-white shadow-sm'
                : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            {text}
          </button>
        ))}
      </div>

      {/* Tab Kasbon */}
      {activeTab === 'KASBON' ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Daftar Piutang / Kasbon Belum Lunas</h3>
          {unpaidKasbons.length === 0 ? (
            <p className="text-xs text-slate-500">Semua kasbon sudah lunas.</p>
          ) : (
            unpaidKasbons.map((k) => (
              <div
                key={k.entryId}
                className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5"
              >
                <div>
                  <div className="text-sm font-bold text-slate-900">
                    {k.customerName || 'Pelanggan'} — {k.label}
                  </div>
                  <div className="text-xs text-slate-500">
                    Tagihan: {fmtRp(k.sellOrPrincipalAmount + k.adminFee)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleSettleKasbon(k)}
                  className="px-3 py-2 rounded-xl bg-brand-primary text-white text-xs font-bold"
                >
                  Lunasi
                </button>
              </div>
            ))
          )}
        </div>
      ) : (
        /* Form Transaksi */
        <form
          onSubmit={handlePrepareSubmit}
          className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3.5 shadow-sm"
        >
          {activeTab === 'PPOB' && (
            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-700">
                Pilih Cepat Katalog PPOB
              </label>
              <div className="flex flex-wrap gap-1.5">
                {activeOutlet.config.catalog
                  .filter((c) => c.active && c.category === 'PPOB')
                  .map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleSelectCatalog(c)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                        selectedCatalogId === c.id
                          ? 'bg-brand-mint border-brand-primary text-brand-primary'
                          : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      {c.name} ({fmtRp(c.sellPrice)})
                    </button>
                  ))}
              </div>
            </div>
          )}

          {activeTab === 'KELUAR_MUTASI' && (
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ['MUTATION', 'Mutasi Kantong'],
                  ['EXPENSE', 'Biaya Keluar'],
                  ['CASH_IN', 'Dana Masuk Lain'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setOutSubKind(k)}
                  className={`py-2 rounded-xl text-xs font-bold ${
                    outSubKind === k
                      ? 'bg-brand-primary text-white'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Keterangan / Produk
              </label>
              <input
                type="text"
                required
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder={
                  activeTab === 'PPOB'
                    ? 'Token PLN 50rb / Pulsa'
                    : activeTab === 'TRANSFER'
                      ? 'Transfer BRI ke Budi'
                      : activeTab === 'TARIK'
                        ? 'Tarik Tunai BRILink'
                        : 'Keterangan transaksi'
                }
                className="w-full min-w-0 rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
              />
            </div>
            <div className="min-w-0">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {activeTab === 'PPOB' || activeTab === 'TUNAI'
                  ? 'Harga Jual (Rp)'
                  : 'Nominal Utama (Rp)'}
              </label>
              <RupiahInput
                required
                aria-label="Nominal Utama"
                value={sellOrPrincipal}
                onValueChange={handlePrincipalChange}
                placeholder="50.000"
                inputClassName="py-2.5"
              />
            </div>
          </div>

          {(activeTab === 'PPOB' || activeTab === 'TUNAI') && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Harga Modal (Potong Deposit/HPP)
                </label>
                <RupiahInput
                  aria-label="Harga Modal"
                  value={costPrice}
                  onValueChange={setCostPrice}
                  placeholder="50.350"
                  inputClassName="py-2.5 font-semibold"
                />
              </div>
              <div className="rounded-xl bg-brand-mint px-3 py-2.5 flex flex-col justify-center min-w-0">
                <span className="text-[11px] font-semibold text-slate-600">Keuntungan Bersih</span>
                <span className="text-sm font-extrabold text-brand-primary tabular-nums truncate">
                  {fmtRp(ppobProfitPreview)}
                </span>
              </div>
            </div>
          )}

          {activeTab === 'PPOB' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={customerRef}
                onChange={(e) => setCustomerRef(e.target.value)}
                placeholder="No. HP / ID Pelanggan PLN"
                className="w-full min-w-0 rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={tokenSn}
                onChange={(e) => setTokenSn(e.target.value)}
                placeholder="SN / 20 Digit Token PLN (opsional)"
                className="w-full min-w-0 rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
          )}

          {(activeTab === 'TRANSFER' || activeTab === 'TARIK') && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-slate-700 mb-1 truncate">
                    Biaya Admin (Auto)
                  </label>
                  <RupiahInput
                    aria-label="Biaya Admin"
                    value={adminFee}
                    onValueChange={setAdminFee}
                    placeholder="5.000"
                  />
                </div>
                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-slate-700 mb-1 truncate">
                    Biaya Bank
                  </label>
                  <RupiahInput
                    aria-label="Biaya Bank"
                    value={bankCost}
                    onValueChange={setBankCost}
                    placeholder="0"
                    inputClassName="font-semibold"
                  />
                </div>
                <div className="rounded-xl bg-brand-mint px-3 py-2 flex flex-col justify-center col-span-2 sm:col-span-1 min-w-0">
                  <span className="text-[11px] font-semibold text-slate-600">Laba Bersih</span>
                  <span className="text-sm font-extrabold text-brand-primary tabular-nums truncate">
                    {fmtRp(brilinkProfitPreview)}
                  </span>
                </div>
              </div>
              {activeTab === 'TARIK' && (
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      ['CASH_SEPARATE', 'Admin Tunai'],
                      ['ADDED_TO_TRANSFER', 'Transfer Sekalian'],
                      ['DEDUCTED_FROM_CASH', 'Potong Dalam'],
                    ] as Array<[BrilinkAdminMode, string]>
                  ).map(([m, txt]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setAdminMode(m)}
                      className={`py-2 px-1.5 rounded-xl text-[11px] font-bold border text-center leading-tight min-w-0 ${
                        adminMode === m
                          ? 'bg-brand-primary text-white border-brand-primary'
                          : 'bg-slate-50 text-slate-700 border-slate-200'
                      }`}
                    >
                      {txt}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'KELUAR_MUTASI' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {outSubKind !== 'CASH_IN' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Dari Kantong
                  </label>
                  <select
                    value={sourceWalletId}
                    onChange={(e) => setSourceWalletId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  >
                    {activeOutlet.config.wallets.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {outSubKind !== 'EXPENSE' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Ke Kantong
                  </label>
                  <select
                    value={targetWalletId}
                    onChange={(e) => setTargetWalletId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  >
                    {activeOutlet.config.wallets.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {/* Panel Metode Bayar & Foto Bukti Timestamp */}
          {activeTab !== 'KELUAR_MUTASI' && (
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <label className="block text-xs font-bold text-slate-700">
                Metode Pembayaran Dana Masuk
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {(
                  [
                    ['CASH', 'Tunai'],
                    ['STATIC_QRIS', 'QRIS Statis'],
                    ['BANK_TRANSFER', 'Transfer Rek'],
                    ['KASBON', 'Kasbon'],
                  ] as Array<[UmkmPaymentMethod, string]>
                ).map(([m, txt]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPaymentMethod(m)}
                    className={`py-2.5 px-2 rounded-xl text-xs font-bold border min-h-[44px] ${
                      paymentMethod === m
                        ? 'bg-brand-primary text-white border-brand-primary'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    {txt}
                  </button>
                ))}
              </div>

              {paymentMethod === 'STATIC_QRIS' && (
                <div className="rounded-xl bg-brand-mint p-3 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800">
                    QRIS Statis: {activeOutlet.config.staticQris.merchantName}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowQrisModal(true)}
                    className="px-3 py-1.5 rounded-lg bg-brand-primary text-white text-xs font-bold flex items-center gap-1"
                  >
                    <QrCode className="w-3.5 h-3.5" /> Tampilkan QRIS
                  </button>
                </div>
              )}

              {paymentMethod === 'BANK_TRANSFER' && (
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2">
                  <select
                    aria-label="Pilih Rekening Merchant"
                    value={merchantBankId}
                    onChange={(e) => setMerchantBankId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-bold bg-white"
                  >
                    {activeOutlet.config.merchantBanks
                      .filter((b) => b.active)
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.bankName} — {b.accountNumber || '(Belum diisi)'} a.n. {b.holderName}
                        </option>
                      ))}
                  </select>
                  {selectedBank?.accountNumber && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(selectedBank.accountNumber).catch(() => {});
                        setToast(`No. Rek ${selectedBank.bankName} disalin!`);
                      }}
                      className="text-xs font-bold text-brand-primary flex items-center gap-1"
                    >
                      <Copy className="w-3.5 h-3.5" /> Salin No. Rek: {selectedBank.accountNumber}
                    </button>
                  )}
                </div>
              )}

              {paymentMethod === 'KASBON' && (
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Nama Pelanggan Kasbon (wajib)"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              )}

              {/* Lampiran Foto Bukti Timestamp */}
              <div
                className={`rounded-xl p-3 border ${
                  paymentMethod === 'STATIC_QRIS' || paymentMethod === 'BANK_TRANSFER'
                    ? 'bg-amber-50/70 border-amber-300'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800">
                    Lampiran Foto Bukti (Auto-Timestamp)
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={proofBusy}
                      onClick={() => void handleCaptureProof('camera')}
                      className="px-3 py-1.5 rounded-lg bg-brand-primary text-white text-xs font-bold flex items-center gap-1"
                    >
                      <Camera className="w-3.5 h-3.5" /> Kamera
                    </button>
                    <button
                      type="button"
                      disabled={proofBusy}
                      onClick={() => void handleCaptureProof('gallery')}
                      className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-bold flex items-center gap-1"
                    >
                      <ImageIcon className="w-3.5 h-3.5" /> Galeri
                    </button>
                  </div>
                </div>
                {proofPreviewUrl && (
                  <div className="mt-2 flex items-center gap-3">
                    <img
                      src={proofPreviewUrl}
                      alt="Pratinjau Bukti"
                      className="w-16 h-16 object-cover rounded-lg border border-slate-300"
                    />
                    <div className="text-xs">
                      <div className="font-bold text-emerald-700 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Bukti terlampir ({proofCapturedDisplay})
                      </div>
                      <button
                        type="button"
                        onClick={() => setProofPreviewUrl(null)}
                        className="text-red-600 underline mt-1"
                      >
                        Hapus foto
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          <button
            type="submit"
            className="w-full py-3.5 rounded-xl bg-brand-primary hover:bg-brand-dark text-white text-sm font-extrabold"
          >
            Simpan Transaksi
          </button>
        </form>
      )}

      {/* Struk Terakhir + Share WA */}
      {lastSavedEntry && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3.5 flex items-center justify-between gap-2">
          <div className="text-xs">
            <div className="font-bold text-emerald-900">Tersimpan: {lastSavedEntry.label}</div>
            <div className="text-emerald-700">
              Laba: {fmtRp(lastSavedEntry.netProfit)} • {lastSavedEntry.paymentMethod}
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleShareReceiptWa(lastSavedEntry)}
            className="px-3 py-2 rounded-xl bg-emerald-700 text-white text-xs font-bold flex items-center gap-1"
          >
            <Share2 className="w-3.5 h-3.5" /> Kirim WA
          </button>
        </div>
      )}

      {/* Modal QRIS Statis Layar Penuh */}
      {showQrisModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 text-center space-y-3">
            <h3 className="text-base font-bold text-slate-900">
              {activeOutlet.config.staticQris.merchantName}
            </h3>
            <div className="text-lg font-extrabold text-brand-primary">
              {fmtRp((Number(sellOrPrincipal) || 0) + (activeTab === 'TRANSFER' ? Number(adminFee) || 0 : 0))}
            </div>
            {activeOutlet.config.staticQris.imageDataUrl ? (
              <img
                src={activeOutlet.config.staticQris.imageDataUrl}
                alt="QRIS Statis Merchant"
                className="w-64 h-64 mx-auto object-contain rounded-xl border border-slate-200"
              />
            ) : (
              <div className="p-6 rounded-xl bg-slate-100 text-xs text-slate-600">
                Gambar QRIS Statis belum diunggah. Unggah di menu <strong>PPOB &amp; Bayar</strong>.
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowQrisModal(false)}
              className="w-full py-2.5 rounded-xl bg-brand-primary text-white text-sm font-bold"
            >
              Tutup QRIS
            </button>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(pendingEntry)}
        title="Konfirmasi Simpan Transaksi"
        message={
          pendingEntry
            ? `${pendingEntry.label} • Masuk: ${fmtRp(pendingEntry.inflowAmount)} • Keluar: ${fmtRp(pendingEntry.outflowAmount)} • Laba: ${fmtRp(pendingEntry.netProfit)}`
            : ''
        }
        confirmLabel="Ya, Simpan"
        onConfirm={() => void handleConfirmSave()}
        onClose={() => setPendingEntry(null)}
      />
    </div>
  );
}
