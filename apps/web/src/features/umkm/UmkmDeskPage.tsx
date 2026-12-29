import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  ChevronDown,
  Copy,
  Image as ImageIcon,
  Plus,
  QrCode,
  RefreshCw,
  Share2,
  Wallet,
} from 'lucide-react';
import { RupiahInput } from '../../components/RupiahInput';
import { getOrCreateCloudDeviceId, loadCloudSession } from '../../services/auth/cloudAuth';
import {
  buildUmkmLedgerEntry,
  computeWalletBalances,
  computeWalletImpactPreview,
  createDefaultOutletConfig,
  formatShortRp,
  genUmkmId,
  loadUmkmWorkspace,
  resolveBrilinkAdminTier,
  saveUmkmWorkspace,
  type BrilinkAdminMode,
  type UmkmCatalogItem,
  type UmkmLedgerEntry,
  type UmkmPaymentMethod,
  type UmkmShift,
  type UmkmStockMovement,
  type UmkmTxType,
  type UmkmWorkspaceState,
} from '../../services/umkm/umkmLedger';
import {
  captureOrPickProofImage,
  formatIndonesianTimestamp,
  saveLocalProofPhoto,
  stampProofPhotoWithTimestamp,
} from '../../services/umkm/umkmProofStore';
import { createRemoteUmkmOutlet, syncUmkmOutletNow } from '../../services/umkm/umkmSyncClient';

type DeskView =
  | 'HOME'
  | 'PULSA_DATA'
  | 'TOKEN_TAGIHAN'
  | 'TRANSFER'
  | 'TARIK'
  | 'SETOR'
  | 'JUAL_BARANG';

function fmtRp(n: number): string {
  return `Rp ${Math.round(n).toLocaleString('id-ID')}`;
}

function fmtSigned(n: number): string {
  const abs = Math.abs(Math.round(n)).toLocaleString('id-ID');
  return n >= 0 ? `+${abs}` : `−${abs}`;
}

function fmtTime(unix: number): string {
  const d = new Date(unix * 1000);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}.${mm}`;
}

const VIEW_TITLE: Record<Exclude<DeskView, 'HOME'>, string> = {
  PULSA_DATA: 'Pulsa / Data',
  TOKEN_TAGIHAN: 'Token / Tagihan',
  TRANSFER: 'Transfer',
  TARIK: 'Tarik Tunai',
  SETOR: 'Setor Tunai',
  JUAL_BARANG: 'Jual Barang',
};

const QUICK_NOMINALS = [
  { label: '20rb', sell: 23_000, cost: 20_350 },
  { label: '50rb', sell: 53_000, cost: 50_350 },
  { label: '100rb', sell: 103_000, cost: 100_350 },
];

export function UmkmDeskPage() {
  const [ws, setWs] = useState<UmkmWorkspaceState>(() => loadUmkmWorkspace());
  const [view, setView] = useState<DeskView>('HOME');
  const [syncState, setSyncState] = useState<'idle' | 'syncing' | 'synced' | 'offline'>('idle');
  const [toast, setToast] = useState('');
  const [showOutletMenu, setShowOutletMenu] = useState(false);
  const [newOutletName, setNewOutletName] = useState('');
  const [openingInputs, setOpeningInputs] = useState<Record<string, string>>({});

  // Form states
  const [selectedCatalogId, setSelectedCatalogId] = useState('');
  const [label, setLabel] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [sellOrPrincipal, setSellOrPrincipal] = useState('');
  const [qty, setQty] = useState(1);
  const [adminFee, setAdminFee] = useState('');
  const [bankCost, setBankCost] = useState('0');
  const [adminMode, setAdminMode] = useState<BrilinkAdminMode>('DEDUCTED_FROM_CASH');
  const [paymentMethod, setPaymentMethod] = useState<UmkmPaymentMethod>('CASH');
  const [merchantBankId, setMerchantBankId] = useState('');
  const [customerRef, setCustomerRef] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [tokenSn, setTokenSn] = useState('');
  const [showSnInput, setShowSnInput] = useState(false);
  const [showPriceEdit, setShowPriceEdit] = useState(false);

  // Proof photo
  const [proofPreviewUrl, setProofPreviewUrl] = useState<string | null>(null);
  const [proofCapturedDisplay, setProofCapturedDisplay] = useState('');
  const [proofBusy, setProofBusy] = useState(false);

  // Modals
  const [showQrisModal, setShowQrisModal] = useState(false);
  const [lastSavedEntry, setLastSavedEntry] = useState<UmkmLedgerEntry | null>(null);

  const session = loadCloudSession();
  const isCashier = session?.account.role === 'CASHIER';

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
  const unsyncedCount = useMemo(() => entries.filter((e) => !e.synced).length, [entries]);

  const coreWallets = useMemo(
    () =>
      activeOutlet.config.wallets.filter(
        (w) => w.active && (w.kind === 'CASH' || w.kind === 'BANK_BRILINK' || w.kind === 'PPOB_SERVER'),
      ),
    [activeOutlet.config.wallets],
  );

  const ppobCatalog = useMemo(
    () => activeOutlet.config.catalog.filter((c) => c.active && c.category === 'PPOB'),
    [activeOutlet.config.catalog],
  );
  const physicalCatalog = useMemo(
    () => activeOutlet.config.catalog.filter((c) => c.active && c.category === 'BARANG_FISIK'),
    [activeOutlet.config.catalog],
  );

  useEffect(() => {
    const firstBank = activeOutlet.config.merchantBanks.find((b) => b.active);
    if (firstBank && !merchantBankId) setMerchantBankId(firstBank.id);
  }, [activeOutlet.config.merchantBanks, merchantBankId]);

  useEffect(() => {
    const init: Record<string, string> = {};
    for (const w of coreWallets) {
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
    }, 20_000);
    return () => globalThis.clearInterval(id);
  }, [activeOutlet.outletId]);

  const updateWorkspace = (next: UmkmWorkspaceState) => {
    saveUmkmWorkspace(next);
    setWs(next);
  };

  const resetForm = () => {
    setSelectedCatalogId('');
    setLabel('');
    setCostPrice('');
    setSellOrPrincipal('');
    setQty(1);
    setAdminFee('');
    setBankCost('0');
    setCustomerRef('');
    setCustomerName('');
    setTokenSn('');
    setShowSnInput(false);
    setShowPriceEdit(false);
    setProofPreviewUrl(null);
    setProofCapturedDisplay('');
    setPaymentMethod('CASH');
  };

  const openTransactionView = (nextView: Exclude<DeskView, 'HOME'>, preset?: UmkmCatalogItem) => {
    resetForm();
    setView(nextView);
    if (preset) {
      setSelectedCatalogId(preset.id);
      setLabel(preset.name);
      setCostPrice(String(preset.costPrice));
      setSellOrPrincipal(String(preset.sellPrice));
    } else if (nextView === 'TOKEN_TAGIHAN') {
      setLabel('Token PLN 50rb');
      setSellOrPrincipal('53000');
      setCostPrice('50350');
    } else if (nextView === 'PULSA_DATA') {
      setLabel('Pulsa 25rb');
      setSellOrPrincipal('27000');
      setCostPrice('25200');
    } else if (nextView === 'TRANSFER') {
      setLabel('Transfer BRILink');
      setPaymentMethod('CASH');
    } else if (nextView === 'TARIK') {
      setLabel('Tarik Tunai');
      setAdminMode('DEDUCTED_FROM_CASH');
      setPaymentMethod('BANK_TRANSFER');
    } else if (nextView === 'SETOR') {
      setLabel('Setor Tunai');
      setPaymentMethod('CASH');
    } else if (nextView === 'JUAL_BARANG') {
      const first = physicalCatalog[0];
      if (first) {
        setSelectedCatalogId(first.id);
        setLabel(first.name);
        setCostPrice(String(first.costPrice));
        setSellOrPrincipal(String(first.sellPrice));
      } else {
        setLabel('Jual Barang');
      }
    }
  };

  const handleOpenShift = () => {
    const nowUnix = Math.floor(Date.now() / 1000);
    const openingBalances: Record<string, number> = {};
    const updatedWallets = activeOutlet.config.wallets.map((w) => {
      if (!(w.id in openingInputs)) return w;
      const val = Math.max(0, Math.round(Number(openingInputs[w.id] || 0)));
      openingBalances[w.id] = val;
      if (val !== (balances[w.id] ?? 0)) {
        return { ...w, baselineBalance: val, baselineSetAtUnix: nowUnix };
      }
      return w;
    });
    const shift: UmkmShift = {
      shiftId: genUmkmId('shf'),
      outletId: activeOutlet.outletId,
      deviceId: getOrCreateCloudDeviceId(),
      cashierName: session?.account.full_name || ws.deviceLabel,
      status: 'OPEN',
      openingBalances,
      notes: '',
      openedAtUnix: nowUnix,
      updatedAtUnix: nowUnix,
      synced: false,
    };
    updateWorkspace({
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
    });
    setToast('Kasir dibuka. Selamat bertugas!');
    globalThis.setTimeout(() => void triggerSync(), 1200);
  };

  const handlePrincipalChange = (raw: string) => {
    setSellOrPrincipal(raw);
    if (view === 'TRANSFER' || view === 'TARIK' || view === 'SETOR') {
      const amt = Number(raw) || 0;
      if (amt > 0) {
        const tier = resolveBrilinkAdminTier(amt, activeOutlet.config.adminTiers);
        setAdminFee(String(tier.adminFee));
        setBankCost(String(tier.defaultBankCost));
      } else {
        setAdminFee('');
        setBankCost('0');
      }
    }
  };

  const handleCaptureProof = async (source: 'camera' | 'gallery') => {
    setProofBusy(true);
    try {
      const raw = await captureOrPickProofImage(source);
      const now = new Date();
      const display = formatIndonesianTimestamp(now);
      const amt =
        (Number(sellOrPrincipal) || 0) +
        (view === 'TRANSFER' || view === 'SETOR' ? Number(adminFee) || 0 : 0);
      const methodLabel =
        paymentMethod === 'STATIC_QRIS'
          ? 'QRIS Statis'
          : paymentMethod === 'BANK_TRANSFER'
            ? activeOutlet.config.merchantBanks.find((b) => b.id === merchantBankId)?.bankName ||
              'Transfer'
            : 'Tunai';
      const stamped = await stampProofPhotoWithTimestamp(raw, {
        outletName: activeOutlet.name,
        capturedAtIso: now.toISOString(),
        capturedAtDisplay: display,
        inflowAmountRp: fmtRp(amt),
        paymentMethodLabel: methodLabel,
        txLabel: label || (view === 'HOME' ? 'Transaksi' : VIEW_TITLE[view]),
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

  const currentTxType: UmkmTxType =
    view === 'PULSA_DATA' || view === 'TOKEN_TAGIHAN'
      ? 'PPOB_SALE'
      : view === 'TRANSFER'
        ? 'BRILINK_TRANSFER'
        : view === 'TARIK'
          ? 'BRILINK_TARIK_TUNAI'
          : view === 'SETOR'
            ? 'BRILINK_SETOR_TUNAI'
            : 'CASH_SALE';

  const principalNum =
    view === 'JUAL_BARANG'
      ? Math.max(0, Math.round((Number(sellOrPrincipal) || 0) * Math.max(1, qty)))
      : Math.max(0, Math.round(Number(sellOrPrincipal) || 0));
  const costNum =
    view === 'JUAL_BARANG'
      ? Math.max(0, Math.round((Number(costPrice) || 0) * Math.max(1, qty)))
      : Math.max(0, Math.round(Number(costPrice) || 0));

  const previewEntry = useMemo(() => {
    if (view === 'HOME') return null;
    return buildUmkmLedgerEntry({
      outletId: activeOutlet.outletId,
      shiftId: openShift?.shiftId ?? 'no_shift',
      deviceId: getOrCreateCloudDeviceId(),
      deviceLabel: ws.deviceLabel,
      config: activeOutlet.config,
      txType: currentTxType,
      paymentMethod,
      label: label || VIEW_TITLE[view],
      costPrice: costNum,
      sellOrPrincipalAmount: principalNum,
      adminFee: Number(adminFee) || 0,
      bankCost: Number(bankCost) || 0,
      merchantBankId,
      adminMode,
      catalogItemId: selectedCatalogId || undefined,
      qty: view === 'JUAL_BARANG' ? Math.max(1, qty) : undefined,
      customerRef,
      customerName,
      tokenSn,
    });
  }, [
    view,
    activeOutlet,
    openShift?.shiftId,
    ws.deviceLabel,
    currentTxType,
    paymentMethod,
    label,
    costNum,
    principalNum,
    adminFee,
    bankCost,
    merchantBankId,
    adminMode,
    selectedCatalogId,
    qty,
    customerRef,
    customerName,
    tokenSn,
  ]);

  const impactLines = useMemo(
    () => (previewEntry ? computeWalletImpactPreview(previewEntry, activeOutlet.config.wallets) : []),
    [previewEntry, activeOutlet.config.wallets],
  );

  const handleSaveTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!previewEntry || view === 'HOME') return;
    if (principalNum <= 0) {
      setToast('Nominal harus lebih dari Rp 0.');
      return;
    }
    if (paymentMethod === 'KASBON' && !customerName.trim()) {
      setToast('Nama pelanggan wajib diisi untuk transaksi Bon.');
      return;
    }

    const finalEntry: UmkmLedgerEntry = {
      ...previewEntry,
      entryId: genUmkmId('ent'),
      txUnix: Math.floor(Date.now() / 1000),
      proofPhotoId: proofPreviewUrl ? genUmkmId('prf') : undefined,
    };

    if (finalEntry.proofPhotoId && proofPreviewUrl) {
      await saveLocalProofPhoto({
        proofId: finalEntry.proofPhotoId,
        outletId: activeOutlet.outletId,
        entryId: finalEntry.entryId,
        dataUrl: proofPreviewUrl,
        meta: {
          outletName: activeOutlet.name,
          capturedAtIso: new Date().toISOString(),
          capturedAtDisplay: proofCapturedDisplay || formatIndonesianTimestamp(),
          inflowAmountRp: fmtRp(finalEntry.inflowAmount),
          paymentMethodLabel: finalEntry.paymentMethod,
          txLabel: finalEntry.label,
          deviceLabel: ws.deviceLabel,
          txCode: finalEntry.entryId,
        },
        capturedAtUnix: finalEntry.txUnix,
        synced: false,
      });
    }

    let nextOutlets = ws.outlets;
    let nextStockMovements = ws.stockMovementsByOutlet ?? {};

    // Auto-deduct physical stock on Jual Barang
    if (view === 'JUAL_BARANG' && selectedCatalogId) {
      const targetItem = activeOutlet.config.catalog.find((c) => c.id === selectedCatalogId);
      if (targetItem && targetItem.trackStock) {
        const soldQty = Math.max(1, qty);
        const before = targetItem.stockQty;
        const after = Math.max(0, before - soldQty);
        nextOutlets = ws.outlets.map((o) =>
          o.outletId === activeOutlet.outletId
            ? {
                ...o,
                config: {
                  ...o.config,
                  catalog: o.config.catalog.map((c) =>
                    c.id === selectedCatalogId ? { ...c, stockQty: after } : c,
                  ),
                },
              }
            : o,
        );
        const mov: UmkmStockMovement = {
          id: genUmkmId('stm'),
          outletId: activeOutlet.outletId,
          itemId: targetItem.id,
          itemName: targetItem.name,
          kind: 'SALE',
          qtyDelta: -soldQty,
          qtyBefore: before,
          qtyAfter: after,
          reason: `Penjualan ${finalEntry.entryId.slice(-6)}`,
          actorName: session?.account.full_name || ws.deviceLabel,
          createdAtUnix: finalEntry.txUnix,
        };
        nextStockMovements = {
          ...nextStockMovements,
          [activeOutlet.outletId]: [mov, ...(nextStockMovements[activeOutlet.outletId] ?? [])],
        };
      }
    }

    updateWorkspace({
      ...ws,
      outlets: nextOutlets,
      entriesByOutlet: {
        ...ws.entriesByOutlet,
        [activeOutlet.outletId]: [finalEntry, ...entries],
      },
      stockMovementsByOutlet: nextStockMovements,
    });
    setLastSavedEntry(finalEntry);
    setToast(`Tersimpan: ${finalEntry.label}`);
    setView('HOME');
    resetForm();
    globalThis.setTimeout(() => void triggerSync(), 1200);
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
      setToast(rem.error || 'Gagal menambah outlet.');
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
    setShowOutletMenu(false);
    setToast(`Outlet "${nm}" ditambahkan.`);
  };

  const handleShareReceiptWa = (entry: UmkmLedgerEntry) => {
    const lines = [
      `*${activeOutlet.name}*`,
      `Transaksi: ${entry.label}`,
      `Nominal: ${fmtRp(entry.sellOrPrincipalAmount + entry.adminFee)}`,
      entry.customerRef ? `Tujuan: ${entry.customerRef}` : '',
      entry.tokenSn ? `SN/Token: ${entry.tokenSn}` : '',
      `Waktu: ${new Date(entry.txUnix * 1000).toLocaleString('id-ID')}`,
      'Terima kasih!',
    ]
      .filter(Boolean)
      .join('\n');
    window.open(`https://wa.me/?text=${encodeURIComponent(lines)}`, '_blank');
  };

  const selectedBank = activeOutlet.config.merchantBanks.find((b) => b.id === merchantBankId);
  const saveButtonAmount =
    view === 'TRANSFER' || view === 'SETOR'
      ? principalNum + (Number(adminFee) || 0)
      : principalNum;
  const recentEntries = entries.filter((e) => !e.isVoided).slice(0, 3);

  const walletShortLabel = (kind: string) =>
    kind === 'CASH' ? 'Laci' : kind === 'BANK_BRILINK' ? 'Bank' : 'Deposit';

  return (
    <div className="w-full min-w-0 overflow-x-hidden bg-[#F4F6F8] min-h-full pb-20 tabular-nums">
      {/* Header Royal Blue */}
      <header className="sticky top-0 z-20 bg-brand-primary text-white px-4 py-3.5 flex items-center justify-between gap-2 shadow-sm">
        {view === 'HOME' ? (
          <>
            <button
              type="button"
              onClick={() => setShowOutletMenu((v) => !v)}
              className="flex items-center gap-1.5 text-[18px] font-bold min-w-0 truncate"
            >
              <span className="truncate">{activeOutlet.name}</span>
              <ChevronDown className="w-4 h-4 shrink-0 opacity-90" />
            </button>
            <button
              type="button"
              onClick={() => void triggerSync()}
              className="text-[13px] font-normal flex items-center gap-1.5 shrink-0 opacity-95 hover:opacity-100"
            >
              {syncState === 'syncing' ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <span
                  className={`w-2 h-2 rounded-full ${
                    unsyncedCount > 0 ? 'bg-amber-300' : 'bg-emerald-300'
                  }`}
                />
              )}
              <span>
                {syncState === 'syncing'
                  ? 'Sinkron...'
                  : unsyncedCount > 0
                    ? `${unsyncedCount} offline`
                    : syncState === 'offline'
                      ? 'Offline'
                      : 'Tersimpan offline'}
              </span>
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setView('HOME')}
            className="flex items-center gap-2 text-[18px] font-bold min-w-0"
          >
            <ArrowLeft className="w-5 h-5 shrink-0" />
            <span className="truncate">{VIEW_TITLE[view]}</span>
          </button>
        )}
      </header>

      {/* Outlet switcher dropdown */}
      {view === 'HOME' && showOutletMenu && (
        <div className="bg-white border-b border-slate-200 px-4 py-3 space-y-2 shadow-sm">
          <div className="space-y-1">
            {ws.outlets.map((o) => (
              <button
                key={o.outletId}
                type="button"
                onClick={() => {
                  updateWorkspace({ ...ws, activeOutletId: o.outletId });
                  setShowOutletMenu(false);
                }}
                className={`w-full text-left px-3 py-2 rounded-lg text-sm font-semibold ${
                  o.outletId === activeOutlet.outletId
                    ? 'bg-brand-mint text-brand-primary'
                    : 'text-slate-800 hover:bg-slate-50'
                }`}
              >
                {o.name}
              </button>
            ))}
          </div>
          <div className="flex gap-2 pt-1 border-t border-slate-100">
            <input
              type="text"
              value={newOutletName}
              onChange={(e) => setNewOutletName(e.target.value)}
              placeholder="Nama outlet baru..."
              className="flex-1 min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="button"
              onClick={() => void handleAddOutlet()}
              className="px-3.5 py-2 rounded-lg bg-brand-primary text-white text-xs font-bold shrink-0 flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Tambah
            </button>
          </div>
        </div>
      )}

      <div className="w-full max-w-lg mx-auto px-4 pt-3 space-y-3 min-w-0">
        {toast && (
          <div className="rounded-xl bg-brand-mint border border-brand-primary/20 px-3.5 py-2.5 text-xs font-semibold text-brand-primary flex items-center justify-between gap-2">
            <span className="min-w-0 break-words">{toast}</span>
            <button type="button" onClick={() => setToast('')} className="underline shrink-0">
              Tutup
            </button>
          </div>
        )}

        {view === 'HOME' ? (
          <>
            {/* Jika belum buka kasir, minta saldo awal dulu */}
            {!openShift ? (
              <div className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-3 shadow-xs">
                <div className="flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-brand-primary shrink-0" />
                  <h2 className="text-sm font-bold text-[#101828]">Buka Kasir — Modal Awal</h2>
                </div>
                <div className="grid grid-cols-1 gap-2">
                  {coreWallets.map((w) => (
                    <div key={w.id} className="flex items-center justify-between gap-3">
                      <label className="text-[13px] font-semibold text-[#566074] w-20 shrink-0">
                        {walletShortLabel(w.kind)}
                      </label>
                      <RupiahInput
                        aria-label={`Modal awal ${w.name}`}
                        value={openingInputs[w.id] ?? '0'}
                        onValueChange={(raw) =>
                          setOpeningInputs((prev) => ({ ...prev, [w.id]: raw }))
                        }
                        inputClassName="rounded-lg py-2 text-sm"
                      />
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleOpenShift}
                  className="w-full min-h-[48px] rounded-[10px] bg-brand-primary hover:bg-brand-dark text-white text-sm font-bold"
                >
                  Buka Kasir Sekarang
                </button>
              </div>
            ) : (
              /* 1-Baris Saldo Ringkas (Laci | Bank | Deposit) */
              <div className="bg-white rounded-xl p-3 grid grid-cols-3 gap-2 shadow-xs">
                {coreWallets.map((w) => {
                  const bal = balances[w.id] ?? 0;
                  const low = bal > 0 && w.minAlertBalance > 0 && bal < w.minAlertBalance;
                  return (
                    <div key={w.id} className="min-w-0">
                      <div className="text-[13px] text-[#566074] flex items-center gap-1 truncate">
                        <span>{walletShortLabel(w.kind)}</span>
                        {low && <AlertTriangle className="w-3.5 h-3.5 text-[#B54708] shrink-0" />}
                      </div>
                      <div
                        className={`text-[18px] font-bold truncate ${
                          low ? 'text-[#B54708]' : 'text-[#101828]'
                        }`}
                      >
                        {formatShortRp(bal)}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Grid 3x2 Jenis Transaksi Cepat */}
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ['PULSA_DATA', 'Pulsa /\nData'],
                  ['TOKEN_TAGIHAN', 'Token /\nTagihan'],
                  ['TRANSFER', 'Transfer'],
                  ['TARIK', 'Tarik\nTunai'],
                  ['SETOR', 'Setor\nTunai'],
                  ['JUAL_BARANG', 'Jual\nBarang'],
                ] as Array<[Exclude<DeskView, 'HOME'>, string]>
              ).map(([id, text]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => openTransactionView(id)}
                  className="min-h-[80px] rounded-[10px] border border-[#CBD2DC] bg-white hover:bg-brand-mint/50 active:scale-[0.98] px-2 py-2 text-[14px] font-bold text-brand-primary whitespace-pre-line leading-snug transition"
                >
                  {text}
                </button>
              ))}
            </div>

            {/* Sering dipakai (Katalog PPOB cepat) */}
            {ppobCatalog.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[13px] text-[#566074]">Sering dipakai</div>
                <div className="grid grid-cols-3 gap-2">
                  {ppobCatalog.slice(0, 3).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() =>
                        openTransactionView(
                          item.name.toLowerCase().includes('pln') ||
                            item.name.toLowerCase().includes('token')
                            ? 'TOKEN_TAGIHAN'
                            : 'PULSA_DATA',
                          item,
                        )
                      }
                      className="min-h-[48px] rounded-[10px] border border-[#CBD2DC] bg-white px-2 text-[13px] font-semibold text-[#101828] truncate hover:border-brand-primary"
                    >
                      {item.name.replace(/^Token\s+/i, '')}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Transaksi terakhir */}
            <div className="space-y-1.5">
              <div className="text-[13px] text-[#566074]">Transaksi terakhir</div>
              {recentEntries.length === 0 ? (
                <div className="bg-white rounded-xl p-3 text-[13px] text-[#566074] text-center">
                  Belum ada transaksi hari ini.
                </div>
              ) : (
                <div className="space-y-2">
                  {recentEntries.map((e) => (
                    <div
                      key={e.entryId}
                      className="bg-white rounded-xl px-3 py-2.5 flex items-center justify-between gap-2 text-[15px]"
                    >
                      <span className="truncate text-[#101828]">
                        <span className="text-[#566074] text-[13px]">{fmtTime(e.txUnix)}</span>
                        {' · '}
                        {e.label}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        {!isCashier && (
                          <span
                            className={`font-bold text-[14px] ${
                              e.netProfit >= 0 ? 'text-[#157F3B]' : 'text-[#C0362C]'
                            }`}
                          >
                            {fmtSigned(e.netProfit)}
                          </span>
                        )}
                        {lastSavedEntry?.entryId === e.entryId && (
                          <button
                            type="button"
                            onClick={() => handleShareReceiptWa(e)}
                            className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700"
                            title="Kirim struk WA"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : (
          /* ================= FORM TRANSAKSI (MUAT DI 360x800dp) ================= */
          <form onSubmit={(e) => void handleSaveTransaction(e)} className="space-y-3 pb-44">
            {(view === 'PULSA_DATA' || view === 'TOKEN_TAGIHAN') && (
              <>
                <label className="block space-y-1">
                  <span className="text-[13px] text-[#566074]">
                    {view === 'TOKEN_TAGIHAN' ? 'ID pelanggan' : 'No. HP tujuan'}
                  </span>
                  <input
                    type="tel"
                    inputMode="numeric"
                    value={customerRef}
                    onChange={(e) => setCustomerRef(e.target.value)}
                    placeholder={view === 'TOKEN_TAGIHAN' ? 'Contoh: 51234567890' : 'Contoh: 081234567890'}
                    className="w-full min-h-[48px] rounded-[10px] border border-[#CBD2DC] bg-white px-3 text-[16px]"
                  />
                </label>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] text-[#566074]">Nominal</span>
                    <button
                      type="button"
                      onClick={() => setShowPriceEdit((v) => !v)}
                      className="text-[12px] font-semibold text-brand-primary underline"
                    >
                      {showPriceEdit ? 'Tutup edit harga' : 'Ubah harga'}
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {QUICK_NOMINALS.map((qn) => {
                      const active = Number(sellOrPrincipal) === qn.sell;
                      return (
                        <button
                          key={qn.label}
                          type="button"
                          onClick={() => {
                            setSellOrPrincipal(String(qn.sell));
                            setCostPrice(String(qn.cost));
                            setLabel(
                              view === 'TOKEN_TAGIHAN'
                                ? `Token PLN ${qn.label}`
                                : `Pulsa ${qn.label}`,
                            );
                          }}
                          className={`min-h-[48px] rounded-[10px] border text-[15px] font-bold ${
                            active
                              ? 'bg-brand-primary border-brand-primary text-white'
                              : 'bg-white border-[#CBD2DC] text-[#101828]'
                          }`}
                        >
                          {qn.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {showPriceEdit && (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-[12px] text-[#566074] block mb-1">Harga jual</span>
                      <RupiahInput
                        aria-label="Harga jual"
                        value={sellOrPrincipal}
                        onValueChange={setSellOrPrincipal}
                      />
                    </div>
                    {!isCashier && (
                      <div>
                        <span className="text-[12px] text-[#566074] block mb-1">Harga modal</span>
                        <RupiahInput
                          aria-label="Harga modal"
                          value={costPrice}
                          onValueChange={setCostPrice}
                        />
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            {(view === 'TRANSFER' || view === 'TARIK' || view === 'SETOR') && (
              <>
                <label className="block space-y-1">
                  <span className="text-[13px] text-[#566074]">Nominal</span>
                  <RupiahInput
                    required
                    aria-label="Nominal"
                    value={sellOrPrincipal}
                    onValueChange={handlePrincipalChange}
                    placeholder="500.000"
                    inputClassName="min-h-[48px] text-[18px]"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <span className="text-[13px] text-[#566074]">Admin agen</span>
                    <RupiahInput
                      aria-label="Admin agen"
                      value={adminFee}
                      onValueChange={setAdminFee}
                      placeholder="5.000"
                      inputClassName="min-h-[48px]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[13px] text-[#566074]">Biaya bank</span>
                    <RupiahInput
                      aria-label="Biaya bank"
                      value={bankCost}
                      onValueChange={setBankCost}
                      placeholder="0"
                      inputClassName="min-h-[48px]"
                    />
                  </label>
                </div>

                {view === 'TARIK' && (
                  <div className="space-y-1.5">
                    <span className="text-[13px] text-[#566074]">Admin dibayar</span>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          ['CASH_SEPARATE', 'Tunai'],
                          ['DEDUCTED_FROM_CASH', 'Potong'],
                          ['ADDED_TO_TRANSFER', 'Ikut trf'],
                        ] as Array<[BrilinkAdminMode, string]>
                      ).map(([m, txt]) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setAdminMode(m)}
                          className={`min-h-[48px] rounded-[10px] border text-[13px] font-bold ${
                            adminMode === m
                              ? 'bg-brand-primary border-brand-primary text-white'
                              : 'bg-white border-[#CBD2DC] text-[#101828]'
                          }`}
                        >
                          {txt}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <label className="block space-y-1">
                  <span className="text-[13px] text-[#566074]">Nama / no. rekening</span>
                  <input
                    type="text"
                    value={customerRef}
                    onChange={(e) => setCustomerRef(e.target.value)}
                    placeholder="Nama nasabah atau rekening"
                    className="w-full min-h-[48px] rounded-[10px] border border-[#CBD2DC] bg-white px-3 text-[15px]"
                  />
                </label>
              </>
            )}

            {view === 'JUAL_BARANG' && (
              <>
                <div className="space-y-1">
                  <span className="text-[13px] text-[#566074]">Pilih barang</span>
                  <select
                    aria-label="Pilih barang"
                    value={selectedCatalogId}
                    onChange={(e) => {
                      const item = physicalCatalog.find((c) => c.id === e.target.value);
                      if (item) {
                        setSelectedCatalogId(item.id);
                        setLabel(item.name);
                        setCostPrice(String(item.costPrice));
                        setSellOrPrincipal(String(item.sellPrice));
                      }
                    }}
                    className="w-full min-h-[48px] rounded-[10px] border border-[#CBD2DC] bg-white px-3 text-[15px] font-semibold"
                  >
                    {physicalCatalog.length === 0 && (
                      <option value="">(Tambah barang di tab Stok)</option>
                    )}
                    {physicalCatalog.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} · sisa {item.stockQty} · {fmtRp(item.sellPrice)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <span className="text-[13px] text-[#566074]">Jumlah</span>
                    <input
                      type="number"
                      min={1}
                      value={qty}
                      onChange={(e) => setQty(Math.max(1, Math.round(Number(e.target.value) || 1)))}
                      className="w-full min-h-[48px] rounded-[10px] border border-[#CBD2DC] bg-white px-3 text-[16px] font-bold"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[13px] text-[#566074]">Harga satuan</span>
                    <RupiahInput
                      aria-label="Harga satuan"
                      value={sellOrPrincipal}
                      onValueChange={setSellOrPrincipal}
                      inputClassName="min-h-[48px]"
                    />
                  </label>
                </div>
              </>
            )}

            {/* Cara Bayar (4 tombol) */}
            {view !== 'TARIK' && (
              <div className="space-y-1.5">
                <span className="text-[13px] text-[#566074]">Cara bayar</span>
                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      ['CASH', 'Tunai'],
                      ['STATIC_QRIS', 'QRIS'],
                      ['BANK_TRANSFER', 'Transfer'],
                      ['KASBON', 'Bon'],
                    ] as Array<[UmkmPaymentMethod, string]>
                  ).map(([m, txt]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPaymentMethod(m)}
                      className={`min-h-[48px] rounded-[10px] border text-[13px] font-bold ${
                        paymentMethod === m
                          ? 'bg-brand-primary border-brand-primary text-white'
                          : 'bg-white border-[#CBD2DC] text-[#101828]'
                      }`}
                    >
                      {txt}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {paymentMethod === 'STATIC_QRIS' && view !== 'TARIK' && (
              <button
                type="button"
                onClick={() => setShowQrisModal(true)}
                className="w-full min-h-[44px] rounded-[10px] bg-brand-mint text-brand-primary text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <QrCode className="w-4 h-4" /> Tampilkan QRIS ({activeOutlet.config.staticQris.merchantName})
              </button>
            )}

            {paymentMethod === 'BANK_TRANSFER' && view !== 'TARIK' && (
              <div className="rounded-[10px] bg-white border border-slate-200 p-2.5 space-y-1.5">
                <select
                  aria-label="Pilih rekening bank"
                  value={merchantBankId}
                  onChange={(e) => setMerchantBankId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-bold bg-white"
                >
                  {activeOutlet.config.merchantBanks
                    .filter((b) => b.active)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bankName} — {b.accountNumber || 'Atur di Lainnya'}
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
                    <Copy className="w-3.5 h-3.5" /> Salin {selectedBank.accountNumber}
                  </button>
                )}
              </div>
            )}

            {paymentMethod === 'KASBON' && (
              <div className="grid grid-cols-1 gap-2">
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Nama pelanggan bon (wajib)"
                  className="w-full min-h-[48px] rounded-[10px] border border-amber-300 bg-amber-50/40 px-3 text-[15px]"
                />
              </div>
            )}

            {/* Baris Foto Bukti & SN / Token */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={proofBusy}
                onClick={() => void handleCaptureProof('camera')}
                className={`min-h-[48px] rounded-[10px] border text-[13px] font-semibold flex items-center justify-center gap-1.5 ${
                  proofPreviewUrl
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                    : 'bg-white border-[#CBD2DC] text-[#101828]'
                }`}
              >
                {proofPreviewUrl ? (
                  <>
                    <CheckCircle2 className="w-4 h-4" /> Bukti siap
                  </>
                ) : (
                  <>
                    <Camera className="w-4 h-4" /> + Foto bukti
                  </>
                )}
              </button>
              {view === 'PULSA_DATA' || view === 'TOKEN_TAGIHAN' ? (
                <button
                  type="button"
                  onClick={() => setShowSnInput((v) => !v)}
                  className="min-h-[48px] rounded-[10px] border border-[#CBD2DC] bg-white text-[13px] font-semibold text-[#101828]"
                >
                  {tokenSn ? 'SN terisi' : '+ SN / token'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={proofBusy}
                  onClick={() => void handleCaptureProof('gallery')}
                  className="min-h-[48px] rounded-[10px] border border-[#CBD2DC] bg-white text-[13px] font-semibold text-[#101828] flex items-center justify-center gap-1.5"
                >
                  <ImageIcon className="w-4 h-4" /> Galeri
                </button>
              )}
            </div>

            {showSnInput && (
              <input
                type="text"
                value={tokenSn}
                onChange={(e) => setTokenSn(e.target.value)}
                placeholder="SN / 20 digit token PLN (opsional)"
                className="w-full min-h-[48px] rounded-[10px] border border-[#CBD2DC] bg-white px-3 text-[14px]"
              />
            )}

            {/* STICKY PANEL: Dampak Saldo + Tombol Simpan */}
            <div className="fixed bottom-16 md:bottom-0 left-0 right-0 z-20 bg-white border-t border-slate-200 rounded-t-2xl px-4 py-3 shadow-[0_-4px_16px_rgb(15_23_42/0.08)]">
              <div className="max-w-lg mx-auto space-y-2">
                <div className="text-[12px] text-[#566074] font-medium">Dampak saldo</div>
                <div className="space-y-1 text-[14px]">
                  {impactLines.map((ln) => (
                    <div key={`${ln.label}-${ln.kind}`} className="flex items-center justify-between">
                      <span className="text-[#101828]">{ln.label}</span>
                      <span
                        className={
                          ln.kind === 'in'
                            ? 'text-[#157F3B] font-bold'
                            : ln.kind === 'out'
                              ? 'text-[#C0362C] font-bold'
                              : 'text-[#B54708] font-bold'
                        }
                      >
                        {ln.kind === 'neutral' ? 'Belum tertagih' : fmtSigned(ln.delta)}
                      </span>
                    </div>
                  ))}
                  {!isCashier && previewEntry && (
                    <div className="flex items-center justify-between pt-0.5 border-t border-slate-100">
                      <span className="text-[#101828] font-semibold">Laba</span>
                      <span
                        className={`font-bold ${
                          previewEntry.netProfit >= 0 ? 'text-[#157F3B]' : 'text-[#C0362C]'
                        }`}
                      >
                        {fmtSigned(previewEntry.netProfit)}
                      </span>
                    </div>
                  )}
                </div>
                <button
                  type="submit"
                  className="w-full min-h-[48px] rounded-[10px] bg-brand-primary hover:bg-brand-dark text-white text-[15px] font-bold"
                >
                  {view === 'TARIK'
                    ? 'Simpan tarik tunai'
                    : `Simpan · ${fmtRp(saveButtonAmount)}`}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      {/* Modal QRIS Statis */}
      {showQrisModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 text-center space-y-3">
            <h3 className="text-base font-bold text-[#101828]">
              {activeOutlet.config.staticQris.merchantName}
            </h3>
            <div className="text-lg font-extrabold text-brand-primary">
              {fmtRp(saveButtonAmount)}
            </div>
            {activeOutlet.config.staticQris.imageDataUrl ? (
              <img
                src={activeOutlet.config.staticQris.imageDataUrl}
                alt="QRIS Statis Merchant"
                className="w-60 h-60 mx-auto object-contain rounded-xl border border-slate-200"
              />
            ) : (
              <div className="p-6 rounded-xl bg-slate-100 text-xs text-[#566074]">
                Gambar QRIS belum diunggah. Atur di tab <strong>Lainnya</strong>.
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowQrisModal(false)}
              className="w-full min-h-[48px] rounded-[10px] bg-brand-primary text-white text-sm font-bold"
            >
              Dana Sudah Diterima
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
