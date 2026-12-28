import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  Image as ImageIcon,
  Lock,
  Search,
  Trash2,
  Wallet,
} from 'lucide-react';
import { ConfirmModal } from '../../components/ConfirmModal';
import { RupiahInput } from '../../components/RupiahInput';
import {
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
  fetchMultiOutletOwnerSummary,
  fetchProofPhotoWithCloudFallback,
  syncUmkmOutletNow,
  type MultiOutletOwnerSummary,
} from '../../services/umkm/umkmSyncClient';

function fmtRp(n: number): string {
  return `Rp ${Math.round(n).toLocaleString('id-ID')}`;
}

export function UmkmRecapShiftPage() {
  const navigate = useNavigate();
  const [ws, setWs] = useState<UmkmWorkspaceState>(() => loadUmkmWorkspace());
  const [period, setPeriod] = useState<UmkmPeriodKind>('DAILY');
  const [viewMode, setViewMode] = useState<'ACTIVE' | 'ALL_MERCHANTS'>('ACTIVE');
  const [search, setSearch] = useState('');
  const [voidTarget, setVoidTarget] = useState<UmkmLedgerEntry | null>(null);
  const [proofViewerUrl, setProofViewerUrl] = useState<string | null>(null);
  const [proofLoading, setProofLoading] = useState(false);
  const [showCloseShift, setShowCloseShift] = useState(false);
  const [actualBalances, setActualBalances] = useState<Record<string, string>>({});
  const [closeNotes, setCloseNotes] = useState('');
  const [ownerSummary, setOwnerSummary] = useState<MultiOutletOwnerSummary | null>(null);
  const [toast, setToast] = useState('');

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

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (e.txUnix < summary.fromUnix || e.txUnix > summary.toUnix) return false;
      if (!q) return true;
      return (
        e.label.toLowerCase().includes(q) ||
        e.txType.toLowerCase().includes(q) ||
        (e.customerRef || '').toLowerCase().includes(q) ||
        (e.customerName || '').toLowerCase().includes(q) ||
        e.deviceLabel.toLowerCase().includes(q)
      );
    });
  }, [entries, search, summary.fromUnix, summary.toUnix]);

  const handleLoadAllMerchants = async () => {
    setViewMode('ALL_MERCHANTS');
    const remote = await fetchMultiOutletOwnerSummary(summary.fromUnix);
    if (remote) {
      setOwnerSummary(remote);
      return;
    }
    // Fallback lokal jika sedang offline
    const localOutlets = ws.outlets.map((o) => {
      const s = computeUmkmPeriodSummary(
        ws.entriesByOutlet[o.outletId] ?? [],
        period,
        o.config.targets,
      );
      return {
        outlet_id: o.outletId,
        name: o.name,
        entry_count: s.txCount,
        net_profit: s.netProfitRp,
        gross_inflow: s.grossInflowRp,
        gross_outflow: s.grossOutflowRp,
      };
    });
    setOwnerSummary({
      outlets: localOutlets,
      total_net_profit: localOutlets.reduce((a, b) => a + b.net_profit, 0),
      total_gross_inflow: localOutlets.reduce((a, b) => a + b.gross_inflow, 0),
      total_gross_outflow: localOutlets.reduce((a, b) => a + b.gross_outflow, 0),
      total_entries: localOutlets.reduce((a, b) => a + b.entry_count, 0),
    });
  };

  const handleOpenProof = async (proofId: string) => {
    setProofLoading(true);
    const url = await fetchProofPhotoWithCloudFallback(proofId);
    setProofLoading(false);
    if (url) {
      setProofViewerUrl(url);
    } else {
      setToast('Foto bukti belum tersinkron di perangkat ini.');
    }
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
    setToast('Transaksi dibatalkan (Void). Saldo kantong dikembalikan.');
    void syncUmkmOutletNow(activeOutlet.outletId);
  };

  const handleExportCsv = () => {
    const header = 'Waktu,Jenis,Keterangan,Metode,Masuk,Keluar,Laba,Perangkat,Status';
    const rows = filteredEntries.map((e) =>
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
    for (const w of activeOutlet.config.wallets.filter((w) => w.active)) {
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
    setToast('Tutup Kasir selesai! Hasil rekonsiliasi tersimpan.');
    void syncUmkmOutletNow(activeOutlet.outletId);
  };

  return (
    <div className="w-full max-w-3xl mx-auto min-w-0 overflow-x-hidden p-3 sm:p-4 space-y-3.5 pb-24">
      {/* Header Halaman */}
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div className="min-w-0">
          <h1 className="text-base font-extrabold text-slate-900 truncate">Rekap &amp; Tutup Kasir</h1>
          <p className="text-[11px] text-slate-500 truncate">
            {viewMode === 'ALL_MERCHANTS' ? 'Konsolidasi Semua Merchant' : `Merchant: ${activeOutlet.name}`}
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          className="px-3 py-2 rounded-xl bg-white border border-slate-300 text-slate-800 text-xs font-bold flex items-center gap-1.5 shrink-0"
        >
          <Download className="w-3.5 h-3.5" /> CSV
        </button>
      </div>

      {/* Filter Merchant & Periode */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div className="flex flex-wrap gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => setViewMode('ACTIVE')}
            className={`px-3 py-2 rounded-xl text-xs font-bold truncate max-w-[160px] ${
              viewMode === 'ACTIVE' ? 'bg-brand-primary text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            {activeOutlet.name}
          </button>
          <button
            type="button"
            onClick={() => void handleLoadAllMerchants()}
            className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1 shrink-0 ${
              viewMode === 'ALL_MERCHANTS'
                ? 'bg-brand-primary text-white'
                : 'bg-slate-100 text-slate-700'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" /> Semua Merchant
          </button>
        </div>

        <div className="flex gap-1">
          {(['DAILY', 'WEEKLY', 'MONTHLY'] as UmkmPeriodKind[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-bold ${
                period === p ? 'bg-brand-primary text-white' : 'bg-slate-100 text-slate-600'
              }`}
            >
              {p === 'DAILY' ? 'Harian' : p === 'WEEKLY' ? 'Mingguan' : 'Bulanan'}
            </button>
          ))}
        </div>
      </div>

      {toast && (
        <div className="rounded-xl bg-brand-mint px-3.5 py-2.5 text-xs font-semibold text-brand-primary flex justify-between gap-2 min-w-0">
          <span className="min-w-0 break-words">{toast}</span>
          <button type="button" onClick={() => setToast('')} className="underline shrink-0">
            Tutup
          </button>
        </div>
      )}

      {viewMode === 'ALL_MERCHANTS' && ownerSummary ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 min-w-0">
          <h2 className="text-sm font-bold text-slate-900">Konsolidasi Semua Merchant</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            <div className="rounded-xl bg-brand-mint p-3 min-w-0">
              <div className="text-[11px] font-semibold text-slate-600">Total Laba Bersih</div>
              <div className="text-base font-extrabold text-brand-primary tabular-nums truncate">
                {fmtRp(ownerSummary.total_net_profit)}
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 min-w-0">
              <div className="text-[11px] font-semibold text-slate-600">Total Dana Masuk</div>
              <div className="text-sm font-bold text-slate-900 tabular-nums truncate">
                {fmtRp(ownerSummary.total_gross_inflow)}
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 p-3 min-w-0 col-span-2 sm:col-span-1">
              <div className="text-[11px] font-semibold text-slate-600">Total Transaksi</div>
              <div className="text-sm font-bold text-slate-900 tabular-nums">{ownerSummary.total_entries}</div>
            </div>
          </div>
          <div className="space-y-2">
            {ownerSummary.outlets.map((o) => (
              <div
                key={o.outlet_id}
                className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2 text-xs min-w-0"
              >
                <div className="min-w-0">
                  <div className="font-bold text-slate-900 truncate">{o.name}</div>
                  <div className="text-slate-500">{o.entry_count} transaksi</div>
                </div>
                <div className="font-extrabold text-brand-primary tabular-nums shrink-0">{fmtRp(o.net_profit)}</div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <>
          {/* Kartu Status Shift & Tutup Kasir (selalu tampil jelas) */}
          <div
            className={`rounded-2xl border p-3.5 space-y-2.5 min-w-0 ${
              openShift
                ? 'bg-white border-brand-primary/30 shadow-sm'
                : 'bg-amber-50/70 border-amber-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold shrink-0 ${
                    openShift ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  <Clock className="w-3 h-3" />
                  {openShift ? 'Kasir Buka' : 'Kasir Belum Dibuka'}
                </span>
                {openShift && (
                  <span className="text-[11px] text-slate-500 truncate">
                    Sejak {new Date(openShift.openedAtUnix * 1000).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                )}
              </div>
            </div>
            {openShift ? (
              <button
                type="button"
                onClick={handlePrepareCloseShift}
                className="w-full py-3 px-4 rounded-xl bg-brand-primary hover:bg-brand-dark text-white text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Lock className="w-4 h-4" /> Tutup Kasir &amp; Rekonsiliasi Saldo
              </button>
            ) : (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <p className="text-xs text-amber-900">
                  Buka kasir dan isi modal awal terlebih dahulu agar bisa melakukan rekonsiliasi Tutup Kasir.
                </p>
                <button
                  type="button"
                  onClick={() => navigate('/')}
                  className="px-3.5 py-2.5 rounded-xl bg-brand-primary text-white text-xs font-bold flex items-center justify-center gap-1.5 shrink-0"
                >
                  Buka Kasir <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Ringkasan Eksekutif */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-2xl bg-brand-primary text-white p-3.5 min-w-0">
              <div className="text-[11px] opacity-85">Keuntungan Bersih</div>
              <div className="text-base font-extrabold mt-0.5 tabular-nums truncate">{fmtRp(summary.netProfitRp)}</div>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200 p-3.5 min-w-0">
              <div className="text-[11px] text-slate-500">Total Dana Masuk</div>
              <div className="text-sm font-extrabold text-slate-900 mt-0.5 tabular-nums truncate">
                {fmtRp(summary.grossInflowRp)}
              </div>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200 p-3.5 min-w-0">
              <div className="text-[11px] text-slate-500">Total Dana Keluar</div>
              <div className="text-sm font-extrabold text-slate-900 mt-0.5 tabular-nums truncate">
                {fmtRp(summary.grossOutflowRp)}
              </div>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200 p-3.5 min-w-0">
              <div className="text-[11px] text-slate-500">Jumlah Transaksi</div>
              <div className="text-sm font-extrabold text-slate-900 mt-0.5 tabular-nums">{summary.txCount}</div>
            </div>
          </div>

          {/* Saldo Kantong Real-Time */}
          <div className="bg-white rounded-2xl border border-slate-200 p-3.5 space-y-2 min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
              <Wallet className="w-3.5 h-3.5 text-brand-primary" /> Saldo Kantong Saat Ini
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {activeOutlet.config.wallets
                .filter((w) => w.active)
                .map((w) => (
                  <div key={w.id} className="rounded-xl bg-slate-50 border border-slate-100 px-3 py-2 flex items-center justify-between sm:block min-w-0">
                    <span className="text-[11px] text-slate-500 block truncate">{w.name}</span>
                    <strong className="text-xs sm:text-sm font-extrabold text-slate-900 tabular-nums">
                      {fmtRp(balances[w.id] ?? 0)}
                    </strong>
                  </div>
                ))}
            </div>
          </div>

          {/* Breakdown Metode Masuk */}
          <div className="bg-white rounded-2xl border border-slate-200 p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs min-w-0">
            <div className="min-w-0">
              <span className="text-slate-500 block">Tunai Masuk</span>
              <strong className="text-slate-900 tabular-nums truncate block">{fmtRp(summary.cashInRp)}</strong>
            </div>
            <div className="min-w-0">
              <span className="text-slate-500 block">QRIS Statis</span>
              <strong className="text-slate-900 tabular-nums truncate block">{fmtRp(summary.staticQrisInRp)}</strong>
            </div>
            <div className="min-w-0">
              <span className="text-slate-500 block">Transfer Rekening</span>
              <strong className="text-slate-900 tabular-nums truncate block">{fmtRp(summary.bankTransferInRp)}</strong>
            </div>
            <div className="min-w-0">
              <span className="text-slate-500 block">Piutang Kasbon</span>
              <strong className="text-amber-700 tabular-nums truncate block">{fmtRp(summary.unpaidKasbonRp)}</strong>
            </div>
          </div>

          {/* Daftar Transaksi */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 min-w-0">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-2.5">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari transaksi / pelanggan / HP..."
                className="flex-1 min-w-0 text-xs border-0 focus:outline-none"
              />
            </div>

            {filteredEntries.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                Belum ada transaksi pada periode ini.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredEntries.map((e) => (
                  <div
                    key={e.entryId}
                    className={`py-2.5 flex items-start justify-between gap-2 text-xs min-w-0 ${
                      e.isVoided ? 'opacity-50 line-through' : ''
                    }`}
                  >
                    <div className="space-y-0.5 min-w-0 flex-1">
                      <div className="font-bold text-slate-900 break-words">
                        {e.label}{' '}
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                          {e.paymentMethod}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 break-words">
                        {new Date(e.txUnix * 1000).toLocaleString('id-ID')} • {e.deviceLabel}
                        {e.tokenSn ? ` • SN: ${e.tokenSn}` : ''}
                      </div>
                      <div className="text-[11px] font-semibold text-brand-primary tabular-nums">
                        Masuk: {fmtRp(e.inflowAmount)} | Keluar: {fmtRp(e.outflowAmount)} | Laba:{' '}
                        {fmtRp(e.netProfit)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {e.proofPhotoId && (
                        <button
                          type="button"
                          disabled={proofLoading}
                          onClick={() => void handleOpenProof(e.proofPhotoId!)}
                          className="px-2 py-1.5 rounded-lg bg-brand-mint text-brand-primary font-bold flex items-center gap-1"
                        >
                          <ImageIcon className="w-3.5 h-3.5" /> Bukti
                        </button>
                      )}
                      {!e.isVoided && (
                        <button
                          type="button"
                          onClick={() => setVoidTarget(e)}
                          className="p-1.5 rounded-lg text-red-600 hover:bg-red-50"
                          title="Batalkan (Void)"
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
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5 min-w-0">
              <h2 className="text-xs font-bold text-slate-800">Riwayat Tutup Kasir Terakhir</h2>
              <div className="divide-y divide-slate-100">
                {closedShifts.map((s) => {
                  const totalDiff = Object.values(s.discrepancies ?? {}).reduce((a, b) => a + b, 0);
                  return (
                    <div key={s.shiftId} className="py-2 flex items-center justify-between gap-2 text-xs min-w-0">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate">{s.cashierName}</div>
                        <div className="text-[11px] text-slate-500">
                          Tutup: {new Date((s.closedAtUnix ?? s.updatedAtUnix) * 1000).toLocaleString('id-ID')}
                        </div>
                        {s.notes && <div className="text-[11px] text-slate-600 italic truncate">{s.notes}</div>}
                      </div>
                      <span
                        className={`px-2 py-1 rounded-lg text-[11px] font-bold shrink-0 tabular-nums ${
                          totalDiff === 0
                            ? 'bg-emerald-50 text-emerald-700'
                            : totalDiff < 0
                              ? 'bg-red-50 text-red-700'
                              : 'bg-amber-50 text-amber-800'
                        }`}
                      >
                        {totalDiff === 0
                          ? 'PAS'
                          : totalDiff < 0
                            ? `-${fmtRp(Math.abs(totalDiff))}`
                            : `+${fmtRp(totalDiff)}`}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}

      {/* Modal Tutup Kasir */}
      {showCloseShift && openShift && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 space-y-3 max-h-[90vh] overflow-y-auto">
            <h3 className="text-base font-bold text-slate-900">Tutup Kasir &amp; Cek Selisih</h3>
            {activeOutlet.config.wallets
              .filter((w) => w.active)
              .map((w) => {
                const sys = balances[w.id] ?? 0;
                const act = Math.round(Number(actualBalances[w.id] ?? sys));
                const diff = act - sys;
                return (
                  <div key={w.id} className="rounded-xl border border-slate-200 p-3 space-y-1.5">
                    <div className="flex justify-between text-xs gap-2">
                      <span className="font-bold text-slate-800 truncate">{w.name}</span>
                      <span className="text-slate-500 shrink-0 tabular-nums">Sistem: {fmtRp(sys)}</span>
                    </div>
                    <RupiahInput
                      aria-label={`Saldo aktual ${w.name}`}
                      value={actualBalances[w.id] ?? String(sys)}
                      onValueChange={(raw) =>
                        setActualBalances((prev) => ({ ...prev, [w.id]: raw }))
                      }
                      placeholder="0"
                      inputClassName="rounded-lg py-2 text-sm"
                    />
                    <div
                      className={`text-xs font-bold tabular-nums ${
                        diff === 0
                          ? 'text-emerald-700'
                          : diff < 0
                            ? 'text-red-600'
                            : 'text-amber-700'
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
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowCloseShift(false)}
                className="flex-1 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmCloseShift}
                className="flex-1 py-2.5 rounded-xl bg-brand-primary text-white text-xs font-bold flex items-center justify-center gap-1"
              >
                <CheckCircle2 className="w-4 h-4" /> Selesaikan Tutup Kasir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Viewer Foto Bukti */}
      {proofViewerUrl && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-4 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">Foto Bukti Transaksi (Timestamp)</h3>
            <img
              src={proofViewerUrl}
              alt="Foto Bukti Transaksi"
              className="w-full max-h-[65vh] object-contain rounded-xl border border-slate-200"
            />
            <button
              type="button"
              onClick={() => setProofViewerUrl(null)}
              className="w-full py-2.5 rounded-xl bg-brand-primary text-white text-xs font-bold"
            >
              Tutup Foto
            </button>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(voidTarget)}
        title="Batalkan Transaksi (Void)?"
        message={
          voidTarget
            ? `Transaksi "${voidTarget.label}" akan ditandai VOID dan saldo kantong otomatis dikembalikan.`
            : ''
        }
        confirmLabel="Ya, Void Transaksi"
        onConfirm={handleConfirmVoid}
        onClose={() => setVoidTarget(null)}
      />
    </div>
  );
}
