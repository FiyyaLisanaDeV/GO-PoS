import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Image as ImageIcon,
  Trash2,
  X,
} from 'lucide-react';
import { ConfirmModal } from '../../components/ConfirmModal';
import { RupiahInput } from '../../components/RupiahInput';
import { getOrCreateCloudDeviceId, loadCloudSession } from '../../services/auth/cloudAuth';
import {
  buildUmkmLedgerEntry,
  closeShiftReconciliation,
  computeUmkmPeriodSummary,
  computeWalletBalances,
  loadUmkmWorkspace,
  saveUmkmWorkspace,
  type UmkmLedgerEntry,
  type UmkmPeriodKind,
  type UmkmWorkspaceState,
} from '../../services/umkm/umkmLedger';
import {
  fetchProofPhotoWithCloudFallback,
  syncUmkmOutletNow,
} from '../../services/umkm/umkmSyncClient';

function fmtRp(n: number): string {
  return `Rp ${Math.round(n).toLocaleString('id-ID')}`;
}

function fmtNum(n: number): string {
  return Math.round(n).toLocaleString('id-ID');
}

function fmtSigned(n: number): string {
  const abs = Math.abs(Math.round(n)).toLocaleString('id-ID');
  return n >= 0 ? `+${abs}` : `−${abs}`;
}

export function UmkmRecapShiftPage() {
  const navigate = useNavigate();
  const [ws, setWs] = useState<UmkmWorkspaceState>(() => loadUmkmWorkspace());
  const [period, setPeriod] = useState<UmkmPeriodKind>('DAILY');
  const [voidTarget, setVoidTarget] = useState<UmkmLedgerEntry | null>(null);
  const [proofViewerUrl, setProofViewerUrl] = useState<string | null>(null);
  const [proofLoading, setProofLoading] = useState(false);
  const [showCloseShift, setShowCloseShift] = useState(false);
  const [showKasbonModal, setShowKasbonModal] = useState(false);
  const [actualBalances, setActualBalances] = useState<Record<string, string>>({});
  const [closeNotes, setCloseNotes] = useState('');
  const [toast, setToast] = useState('');

  const session = loadCloudSession();
  const isCashier = session?.account.role === 'CASHIER';

  const activeOutlet = useMemo(
    () => ws.outlets.find((o) => o.outletId === ws.activeOutletId) ?? ws.outlets[0],
    [ws],
  );
  const entries = ws.entriesByOutlet[activeOutlet.outletId] ?? [];
  const shifts = ws.shiftsByOutlet[activeOutlet.outletId] ?? [];
  const openShift = useMemo(() => shifts.find((s) => s.status === 'OPEN') ?? null, [shifts]);
  const closedShifts = useMemo(() => shifts.filter((s) => s.status === 'CLOSED').slice(0, 5), [shifts]);
  const balances = useMemo(
    () => computeWalletBalances(activeOutlet.config.wallets, entries),
    [activeOutlet.config.wallets, entries],
  );
  const summary = useMemo(
    () => computeUmkmPeriodSummary(entries, period, activeOutlet.config.targets),
    [entries, period, activeOutlet.config.targets],
  );

  const periodEntries = useMemo(
    () => entries.filter((e) => e.txUnix >= summary.fromUnix && e.txUnix <= summary.toUnix),
    [entries, summary.fromUnix, summary.toUnix],
  );

  const unpaidKasbons = useMemo(() => {
    const settledIds = new Set(
      entries
        .filter((e) => !e.isVoided && e.txType === 'KASBON_SETTLEMENT' && e.kasbonEntryId)
        .map((e) => e.kasbonEntryId as string),
    );
    return entries.filter(
      (e) =>
        !e.isVoided &&
        e.paymentMethod === 'KASBON' &&
        !e.kasbonSettled &&
        !settledIds.has(e.entryId),
    );
  }, [entries]);

  const unpaidKasbonTotal = unpaidKasbons.reduce(
    (acc, k) => acc + k.sellOrPrincipalAmount + k.adminFee,
    0,
  );

  const qrisWallet = activeOutlet.config.wallets.find((w) => w.kind === 'QRIS_SETTLEMENT');
  const qrisPendingRp = qrisWallet ? balances[qrisWallet.id] ?? 0 : 0;

  const handleSettleQris = () => {
    if (!qrisWallet || qrisPendingRp <= 0) return;
    const settle = buildUmkmLedgerEntry({
      outletId: activeOutlet.outletId,
      shiftId: openShift?.shiftId ?? 'no_shift',
      deviceId: getOrCreateCloudDeviceId(),
      deviceLabel: ws.deviceLabel,
      config: activeOutlet.config,
      txType: 'QRIS_SETTLEMENT',
      paymentMethod: 'INTERNAL',
      label: 'Pencairan QRIS ke Bank',
      sellOrPrincipalAmount: qrisPendingRp,
    });
    const next = {
      ...ws,
      entriesByOutlet: {
        ...ws.entriesByOutlet,
        [activeOutlet.outletId]: [settle, ...entries],
      },
    };
    saveUmkmWorkspace(next);
    setWs(next);
    setToast(`QRIS ${fmtRp(qrisPendingRp)} dicairkan ke Bank.`);
    void syncUmkmOutletNow(activeOutlet.outletId);
  };

  const handleSettleKasbon = (k: UmkmLedgerEntry) => {
    const settle = buildUmkmLedgerEntry({
      outletId: activeOutlet.outletId,
      shiftId: openShift?.shiftId ?? 'no_shift',
      deviceId: getOrCreateCloudDeviceId(),
      deviceLabel: ws.deviceLabel,
      config: activeOutlet.config,
      txType: 'KASBON_SETTLEMENT',
      paymentMethod: 'CASH',
      label: `Pelunasan bon: ${k.customerName || k.label}`,
      sellOrPrincipalAmount: k.sellOrPrincipalAmount + k.adminFee,
      kasbonEntryId: k.entryId,
      customerName: k.customerName,
    });
    const nextEntries = [
      settle,
      ...entries.map((e) => (e.entryId === k.entryId ? { ...e, kasbonSettled: true } : e)),
    ];
    const next = {
      ...ws,
      entriesByOutlet: { ...ws.entriesByOutlet, [activeOutlet.outletId]: nextEntries },
    };
    saveUmkmWorkspace(next);
    setWs(next);
    setToast(`Bon ${k.customerName || k.label} lunas!`);
    void syncUmkmOutletNow(activeOutlet.outletId);
  };

  const handleOpenProof = async (proofId: string) => {
    setProofLoading(true);
    const url = await fetchProofPhotoWithCloudFallback(proofId);
    setProofLoading(false);
    if (url) setProofViewerUrl(url);
    else setToast('Foto bukti belum tersinkron di perangkat ini.');
  };

  const handleConfirmVoid = () => {
    if (!voidTarget) return;
    const updated = entries.map((e) =>
      e.entryId === voidTarget.entryId ? { ...e, isVoided: true, synced: false } : e,
    );
    const next = {
      ...ws,
      entriesByOutlet: { ...ws.entriesByOutlet, [activeOutlet.outletId]: updated },
    };
    saveUmkmWorkspace(next);
    setWs(next);
    setVoidTarget(null);
    setToast('Transaksi dibatalkan. Saldo kantong dikembalikan.');
    void syncUmkmOutletNow(activeOutlet.outletId);
  };

  const handleExportCsv = () => {
    const header = 'Waktu,Jenis,Keterangan,Metode,Masuk,Keluar,Laba,Perangkat,Status';
    const rows = periodEntries.map((e) =>
      [
        new Date(e.txUnix * 1000).toISOString(),
        e.txType,
        `"${e.label.replace(/"/g, '""')}"`,
        e.paymentMethod,
        e.inflowAmount,
        e.outflowAmount,
        e.netProfit,
        `"${e.deviceLabel}"`,
        e.isVoided ? 'VOID' : 'OK',
      ].join(','),
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rekap-umkm-${activeOutlet.outletId}-${period.toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePrepareCloseShift = () => {
    const init: Record<string, string> = {};
    for (const w of activeOutlet.config.wallets.filter((w) => w.active && w.kind !== 'QRIS_SETTLEMENT')) {
      init[w.id] = String(balances[w.id] ?? 0);
    }
    setActualBalances(init);
    setShowCloseShift(true);
  };

  const handleConfirmCloseShift = () => {
    if (!openShift) return;
    const actualNum: Record<string, number> = {};
    for (const [k, v] of Object.entries(actualBalances)) {
      actualNum[k] = Math.round(Number(v) || 0);
    }
    const closed = closeShiftReconciliation(openShift, balances, actualNum, closeNotes);
    const nextShifts = shifts.map((s) => (s.shiftId === openShift.shiftId ? closed : s));
    const next = {
      ...ws,
      shiftsByOutlet: { ...ws.shiftsByOutlet, [activeOutlet.outletId]: nextShifts },
    };
    saveUmkmWorkspace(next);
    setWs(next);
    setShowCloseShift(false);
    setCloseNotes('');
    setToast('Tutup kasir selesai! Selisih tersimpan.');
    void syncUmkmOutletNow(activeOutlet.outletId);
  };

  const walletDisplayLabel = (kind: string, fallback: string) =>
    kind === 'CASH'
      ? 'Laci'
      : kind === 'BANK_BRILINK'
        ? 'Bank'
        : kind === 'PPOB_SERVER'
          ? 'Deposit PPOB'
          : kind === 'QRIS_SETTLEMENT'
            ? 'QRIS belum cair'
            : fallback;

  return (
    <div className="w-full min-w-0 overflow-x-hidden bg-[#F4F6F8] min-h-full pb-36 tabular-nums">
      <header className="sticky top-0 z-20 bg-brand-primary text-white px-4 py-3.5 flex items-center justify-between gap-2 shadow-sm">
        <h1 className="text-[18px] font-bold">Rekap</h1>
        <button
          type="button"
          onClick={handleExportCsv}
          className="text-[13px] font-semibold hover:opacity-90"
        >
          Ekspor CSV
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

        {/* Filter Periode */}
        <div className="grid grid-cols-3 gap-2">
          {(['DAILY', 'WEEKLY', 'MONTHLY'] as UmkmPeriodKind[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={`min-h-[48px] rounded-[10px] border text-[14px] font-bold ${
                period === p
                  ? 'bg-brand-primary border-brand-primary text-white'
                  : 'bg-white border-[#CBD2DC] text-[#101828]'
              }`}
            >
              {p === 'DAILY' ? 'Harian' : p === 'WEEKLY' ? 'Mingguan' : 'Bulanan'}
            </button>
          ))}
        </div>

        {/* Hero Laba Bersih + Target (disembunyikan untuk Kasir) */}
        {!isCashier && (
          <div className="bg-white rounded-xl p-4 space-y-2 shadow-xs">
            <div className="text-[13px] text-[#566074]">
              Laba bersih, target {fmtNum(summary.targetProfitRp)}
            </div>
            <div className="text-[30px] leading-tight font-bold text-[#101828]">
              {fmtRp(summary.netProfitRp)}
            </div>
            <div className="h-2 rounded-full bg-[#E4E7EC] overflow-hidden">
              <div
                className="h-full bg-brand-primary rounded-full transition-all"
                style={{ width: `${Math.min(100, Math.max(0, summary.profitProgressPct))}%` }}
              />
            </div>
          </div>
        )}

        {/* Saldo Kantong */}
        <div className="bg-white rounded-xl p-3.5 space-y-2.5 shadow-xs">
          {activeOutlet.config.wallets
            .filter((w) => w.active)
            .map((w) => {
              const bal = balances[w.id] ?? 0;
              const low = openShift && w.minAlertBalance > 0 && bal < w.minAlertBalance;
              return (
                <div key={w.id} className="flex items-center justify-between gap-2 text-[15px]">
                  <span className="text-[#101828]">{walletDisplayLabel(w.kind, w.name)}</span>
                  <div className="flex items-center gap-2">
                    {w.kind === 'QRIS_SETTLEMENT' && bal > 0 && (
                      <button
                        type="button"
                        onClick={handleSettleQris}
                        className="text-[11px] font-bold px-2 py-0.5 rounded bg-brand-mint text-brand-primary"
                      >
                        Cairkan
                      </button>
                    )}
                    <span className={low ? 'font-bold text-[#B54708] flex items-center gap-1' : 'font-semibold text-[#101828]'}>
                      {fmtNum(bal)}
                      {low && <AlertTriangle className="w-3.5 h-3.5" />}
                    </span>
                  </div>
                </div>
              );
            })}
        </div>

        {/* Kartu Kasbon */}
        <button
          type="button"
          onClick={() => setShowKasbonModal(true)}
          className="w-full bg-white rounded-xl px-3.5 py-3 flex items-center justify-between gap-2 shadow-xs text-[15px]"
        >
          <span className="text-[#101828]">
            Kasbon · {unpaidKasbons.length} orang
          </span>
          <span className={`font-bold flex items-center gap-1 ${unpaidKasbonTotal > 0 ? 'text-[#B54708]' : 'text-[#566074]'}`}>
            {fmtRp(unpaidKasbonTotal)}
            <ChevronRight className="w-4 h-4" />
          </span>
        </button>

        {/* Riwayat Transaksi */}
        <div className="bg-white rounded-xl p-3.5 space-y-2.5 shadow-xs">
          <div className="text-[13px] text-[#566074]">Riwayat ({periodEntries.length})</div>
          {periodEntries.length === 0 ? (
            <p className="text-[13px] text-[#566074] py-2 text-center">
              Belum ada transaksi pada periode ini.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {periodEntries.map((e) => (
                <div
                  key={e.entryId}
                  className={`py-2 flex items-center justify-between gap-2 text-[14px] ${
                    e.isVoided ? 'opacity-45 line-through' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-[#101828] truncate font-medium">{e.label}</div>
                    <div className="text-[11px] text-[#566074] truncate">
                      {new Date(e.txUnix * 1000).toLocaleTimeString('id-ID', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}{' '}
                      · {e.paymentMethod}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {!isCashier && (
                      <span
                        className={`font-bold ${
                          e.netProfit >= 0 ? 'text-[#157F3B]' : 'text-[#C0362C]'
                        }`}
                      >
                        {fmtSigned(e.netProfit)}
                      </span>
                    )}
                    {e.proofPhotoId && (
                      <button
                        type="button"
                        disabled={proofLoading}
                        onClick={() => void handleOpenProof(e.proofPhotoId!)}
                        className="p-1.5 rounded-lg bg-brand-mint text-brand-primary"
                        title="Lihat bukti"
                      >
                        <ImageIcon className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {!e.isVoided && !isCashier && (
                      <button
                        type="button"
                        onClick={() => setVoidTarget(e)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-[#C0362C]"
                        title="Batalkan"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Riwayat Tutup Kasir */}
        {closedShifts.length > 0 && (
          <div className="bg-white rounded-xl p-3.5 space-y-2 shadow-xs">
            <div className="text-[13px] text-[#566074]">Riwayat tutup kasir</div>
            <div className="divide-y divide-slate-100">
              {closedShifts.map((s) => {
                const totalDiff = Object.values(s.discrepancies ?? {}).reduce((a, b) => a + b, 0);
                return (
                  <div key={s.shiftId} className="py-2 flex items-center justify-between gap-2 text-[13px]">
                    <div className="min-w-0">
                      <div className="font-semibold text-[#101828] truncate">{s.cashierName}</div>
                      <div className="text-[11px] text-[#566074]">
                        {new Date((s.closedAtUnix ?? s.updatedAtUnix) * 1000).toLocaleString('id-ID')}
                      </div>
                    </div>
                    <span
                      className={`font-bold shrink-0 ${
                        totalDiff === 0
                          ? 'text-[#157F3B]'
                          : totalDiff < 0
                            ? 'text-[#C0362C]'
                            : 'text-[#B54708]'
                      }`}
                    >
                      {totalDiff === 0 ? 'PAS' : fmtSigned(totalDiff)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Sticky Bottom Button: Tutup kasir / Buka kasir */}
      <div className="fixed bottom-16 md:bottom-0 left-0 right-0 z-20 bg-[#F4F6F8]/95 backdrop-blur-sm border-t border-slate-200 px-4 py-2.5">
        <div className="max-w-lg mx-auto">
          {openShift ? (
            <button
              type="button"
              onClick={handlePrepareCloseShift}
              className="w-full min-h-[48px] rounded-[10px] bg-brand-primary hover:bg-brand-dark text-white text-[15px] font-bold"
            >
              Tutup kasir
            </button>
          ) : (
            <button
              type="button"
              onClick={() => navigate('/')}
              className="w-full min-h-[48px] rounded-[10px] bg-brand-primary hover:bg-brand-dark text-white text-[15px] font-bold"
            >
              Buka kasir
            </button>
          )}
        </div>
      </div>

      {/* Modal Daftar Kasbon */}
      {showKasbonModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#101828]">Daftar Kasbon</h3>
              <button type="button" onClick={() => setShowKasbonModal(false)}>
                <X className="w-5 h-5 text-slate-500" />
              </button>
            </div>
            {unpaidKasbons.length === 0 ? (
              <p className="text-xs text-[#566074] py-4 text-center">Semua bon sudah lunas.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {unpaidKasbons.map((k) => (
                  <div key={k.entryId} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                    <div className="min-w-0">
                      <div className="font-bold text-[#101828] truncate">
                        {k.customerName || 'Pelanggan'}
                      </div>
                      <div className="text-xs text-[#566074] truncate">
                        {k.label} · {fmtRp(k.sellOrPrincipalAmount + k.adminFee)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSettleKasbon(k)}
                      className="px-3 py-2 rounded-lg bg-brand-primary text-white text-xs font-bold shrink-0"
                    >
                      Lunasi
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal Tutup Kasir */}
      {showCloseShift && openShift && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 max-h-[90vh] overflow-y-auto">
            <h3 className="text-base font-bold text-[#101828]">Tutup Kasir &amp; Cek Selisih</h3>
            {activeOutlet.config.wallets
              .filter((w) => w.active && w.kind !== 'QRIS_SETTLEMENT')
              .map((w) => {
                const sys = balances[w.id] ?? 0;
                const act = Math.round(Number(actualBalances[w.id] ?? sys));
                const diff = act - sys;
                return (
                  <div key={w.id} className="rounded-xl border border-slate-200 p-3 space-y-1.5">
                    <div className="flex justify-between text-xs gap-2">
                      <span className="font-bold text-[#101828] truncate">
                        {walletDisplayLabel(w.kind, w.name)}
                      </span>
                      <span className="text-[#566074] shrink-0">Sistem: {fmtRp(sys)}</span>
                    </div>
                    <RupiahInput
                      aria-label={`Saldo aktual ${w.name}`}
                      value={actualBalances[w.id] ?? String(sys)}
                      onValueChange={(raw) =>
                        setActualBalances((prev) => ({ ...prev, [w.id]: raw }))
                      }
                      inputClassName="rounded-lg py-2 text-sm"
                    />
                    <div
                      className={`text-xs font-bold ${
                        diff === 0
                          ? 'text-[#157F3B]'
                          : diff < 0
                            ? 'text-[#C0362C]'
                            : 'text-[#B54708]'
                      }`}
                    >
                      {diff === 0
                        ? 'PAS (Rp 0)'
                        : diff < 0
                          ? `KURANG ${fmtRp(Math.abs(diff))}`
                          : `LEBIH ${fmtRp(diff)}`}
                    </div>
                  </div>
                );
              })}
            <input
              type="text"
              value={closeNotes}
              onChange={(e) => setCloseNotes(e.target.value)}
              placeholder="Catatan tutup kasir (opsional)"
              className="w-full min-h-[44px] rounded-[10px] border border-[#CBD2DC] px-3 text-xs"
            />
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowCloseShift(false)}
                className="flex-1 min-h-[46px] rounded-[10px] bg-slate-100 text-slate-700 text-xs font-bold"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmCloseShift}
                className="flex-1 min-h-[46px] rounded-[10px] bg-brand-primary text-white text-xs font-bold flex items-center justify-center gap-1"
              >
                <CheckCircle2 className="w-4 h-4" /> Selesai Tutup Kasir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Foto Bukti */}
      {proofViewerUrl && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-4 space-y-3">
            <h3 className="text-sm font-bold text-[#101828]">Foto Bukti Transaksi</h3>
            <img
              src={proofViewerUrl}
              alt="Foto Bukti Transaksi"
              className="w-full max-h-[65vh] object-contain rounded-xl border border-slate-200"
            />
            <button
              type="button"
              onClick={() => setProofViewerUrl(null)}
              className="w-full min-h-[46px] rounded-[10px] bg-brand-primary text-white text-xs font-bold"
            >
              Tutup Foto
            </button>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(voidTarget)}
        title="Batalkan Transaksi?"
        message={
          voidTarget
            ? `Transaksi "${voidTarget.label}" akan dibatalkan dan saldo kantong dikembalikan.`
            : ''
        }
        confirmLabel="Ya, Batalkan"
        onConfirm={handleConfirmVoid}
        onClose={() => setVoidTarget(null)}
      />
    </div>
  );
}
