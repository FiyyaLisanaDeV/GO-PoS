import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, BellRing, CheckCircle2, Clock, Pause, RefreshCw, ShieldCheck } from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import { playScanBeep, triggerHaptic } from '../services/hardware/haptics';
import {
  convertStaticToDynamic,
  listActivePayableAmounts,
  registerActivePayableAmount,
  type DynamicQrisResult,
  type MerchantQrisConfig,
} from '../services/qris/qrisEngine';
import {
  appendQrisDebugLog,
  getAndroidNotificationHealth,
  getConsumedNotificationIds,
  loadQrisNotificationSettings,
  markNotificationConsumed,
  matchNotificationToSession,
  openAndroidNotificationAccessSettings,
  parseMerchantPaymentNotification,
  readRecentMerchantNotifications,
  subscribeQrisNotifications,
  type AndroidNotificationHealth,
  type ParsedMerchantNotification,
  type RawMerchantNotification,
} from '../services/qris/qrisNotificationMatcher';
import { formatRp } from '../utils/format';

// EncodeHintType numeric values from @zxing/library (tanpa perlu import langsung transitive dep)
const ZXING_HINT_ERROR_CORRECTION = 0;
const ZXING_HINT_CHARACTER_SET = 1;
const ZXING_HINT_MARGIN = 6;

const QRIS_TTL_SECONDS = 15 * 60; // 15 menit

interface DynamicQrisModalProps {
  open: boolean;
  storeId?: string;
  config: MerchantQrisConfig;
  baseAmount: number;
  referenceLabel?: string;
  onClose: () => void;
  onConfirmPaid: (result: DynamicQrisResult, confirmedByApp?: string) => void;
}

export function DynamicQrisModal({
  open,
  storeId = 'default',
  config,
  baseAmount,
  referenceLabel,
  onClose,
  onConfirmPaid,
}: DynamicQrisModalProps) {
  const qrContainerRef = useRef<HTMLDivElement | null>(null);
  const sessionStartRef = useRef<number>(Date.now());
  const autoConfirmDoneRef = useRef<boolean>(false);

  const [result, setResult] = useState<DynamicQrisResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(QRIS_TTL_SECONDS);
  const [seedNonce, setSeedNonce] = useState(0);

  // Auto-Capture Notifikasi QRIS Merchant (3-tahap anti-ambigu + Live Mini Ticker)
  const [notifHealth, setNotifHealth] = useState<AndroidNotificationHealth>(() =>
    getAndroidNotificationHealth(),
  );
  const [lastSeenTicker, setLastSeenTicker] = useState<string | null>(null);
  const [matchedNotif, setMatchedNotif] = useState<ParsedMerchantNotification | null>(null);
  const [autoSaveCountdown, setAutoSaveCountdown] = useState<number | null>(null);
  const [autoSavePaused, setAutoSavePaused] = useState(false);

  const notifSettings = loadQrisNotificationSettings(storeId);

  // Perbarui status health listener saat modal dibuka & saat user kembali dari Settings Android
  useEffect(() => {
    if (!open) return;
    const refreshHealth = () => setNotifHealth(getAndroidNotificationHealth());
    refreshHealth();
    window.addEventListener('focus', refreshHealth);
    const poll = window.setInterval(refreshHealth, 3000);
    return () => {
      window.removeEventListener('focus', refreshHealth);
      window.clearInterval(poll);
    };
  }, [open]);

  // Generate payload QRIS dinamis setiap kali modal dibuka atau user menekan Refresh Kode Unik
  useEffect(() => {
    if (!open) return;
    sessionStartRef.current = Date.now();
    autoConfirmDoneRef.current = false;
    setMatchedNotif(null);
    setLastSeenTicker(null);
    setAutoSaveCountdown(null);
    setAutoSavePaused(false);

    try {
      const activeSlots = listActivePayableAmounts();
      const generated = convertStaticToDynamic(config.static_payload, {
        base_amount: baseAmount,
        discount_mode: config.unique_discount_enabled ? 'pos_cashier' : 'disabled',
        active_payable_amounts: activeSlots,
        entropy: Date.now() + seedNonce * 17,
        reference_label: referenceLabel,
      });
      if (generated.unique_discount > 0) {
        registerActivePayableAmount(generated.payable_amount);
      }
      const h = getAndroidNotificationHealth();
      setNotifHealth(h);
      appendQrisDebugLog(
        'QRIS_OPEN',
        `Tagihan Rp${generated.base_amount} -> Bayar Rp${generated.payable_amount} (Diskon -Rp${generated.unique_discount}, CRC ${generated.crc}, Stage=${h.stage})`,
      );
      setResult(generated);
      setError(null);
      setSecondsLeft(QRIS_TTL_SECONDS);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membuat QRIS Dinamis';
      appendQrisDebugLog('QRIS_GEN_ERROR', msg);
      setResult(null);
      setError(msg);
    }
  }, [open, config, baseAmount, referenceLabel, seedNonce]);

  // Render SVG QR Code dengan Error Correction Level M (syarat spesifikasi EMVCo MPM)
  useEffect(() => {
    if (!open || !result || !qrContainerRef.current) return;
    let cancelled = false;
    const container = qrContainerRef.current;

    void (async () => {
      try {
        const { BrowserQRCodeSvgWriter } = await import('@zxing/browser');
        if (cancelled) return;
        const writer = new BrowserQRCodeSvgWriter();
        const hints = new Map<number, unknown>([
          [ZXING_HINT_ERROR_CORRECTION, 'M'],
          [ZXING_HINT_CHARACTER_SET, 'UTF-8'],
          [ZXING_HINT_MARGIN, 4],
        ]);
        const svg = writer.write(result.payload, 260, 260, hints as never);
        svg.setAttribute('class', 'h-[240px] w-[240px] max-w-full rounded-xl bg-white');
        container.innerHTML = '';
        container.appendChild(svg);
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : 'Gagal menggambar QR Code';
          appendQrisDebugLog('QRIS_SVG_ERROR', msg);
          setError(msg);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, result]);

  // Pantau notifikasi GoPay Merchant / QRIS secara real-time + cek buffer
  useEffect(() => {
    if (!open || !result || !notifSettings.enabled || matchedNotif) return;

    const evaluateIncoming = (raw: RawMerchantNotification) => {
      if (autoConfirmDoneRef.current) return;
      const parsed = parseMerchantPaymentNotification(raw);
      const consumed = getConsumedNotificationIds();
      const matched = matchNotificationToSession(
        parsed,
        {
          expected_payable_amount: result.payable_amount,
          started_at_ms: sessionStartRef.current,
          expires_at_ms: sessionStartRef.current + QRIS_TTL_SECONDS * 1000,
          enabled_packages: notifSettings.enabled_packages,
        },
        consumed,
      );

      // Update Live Mini Ticker untuk notifikasi yang masuk selama sesi ini
      if (raw.post_time >= sessionStartRef.current - 5_000) {
        if (matched) {
          setLastSeenTicker(`Notif masuk: ${parsed.app_label} ${formatRp(parsed.amount_idr ?? result.payable_amount)} -> COCOK!`);
        } else if (parsed.amount_idr !== null && parsed.is_payment_received) {
          setLastSeenTicker(
            `Notif masuk: ${parsed.app_label} ${formatRp(parsed.amount_idr)} (berbeda dari ${formatRp(result.payable_amount)})`,
          );
        } else {
          setLastSeenTicker(
            `Notif masuk: ${parsed.app_label} (${parsed.reject_reason ?? 'diabaikan'})`,
          );
        }
      }

      appendQrisDebugLog(
        matched ? 'NOTIF_MATCHED' : 'NOTIF_SEEN',
        `pkg=${raw.package_name} amt=${parsed.amount_idr ?? 'null'} expected=${result.payable_amount} ok=${parsed.is_payment_received} reason=${parsed.reject_reason ?? '-'} text="${parsed.combined_text}"`,
      );
      if (matched) {
        markNotificationConsumed(raw.id);
        setMatchedNotif(parsed);
        playScanBeep();
        triggerHaptic('success');
        if (notifSettings.mode === 'auto_save_2s') {
          setAutoSaveCountdown(2);
        }
      }
    };

    for (const buffered of readRecentMerchantNotifications()) {
      evaluateIncoming(buffered);
    }

    return subscribeQrisNotifications(evaluateIncoming);
  }, [open, result, notifSettings.enabled, notifSettings.mode, notifSettings.enabled_packages, matchedNotif]);

  // Countdown Auto-Simpan 2 detik setelah notifikasi cocok (bisa ditahan kasir)
  useEffect(() => {
    if (!open || !result || !matchedNotif || autoSavePaused || autoSaveCountdown === null) return;
    if (autoSaveCountdown <= 0) {
      if (!autoConfirmDoneRef.current) {
        autoConfirmDoneRef.current = true;
        onConfirmPaid(result, matchedNotif.app_label);
      }
      return;
    }
    const t = window.setTimeout(() => {
      setAutoSaveCountdown((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => window.clearTimeout(t);
  }, [open, result, matchedNotif, autoSavePaused, autoSaveCountdown, onConfirmPaid]);

  // Hitung mundur 15 menit
  useEffect(() => {
    if (!open || !result) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open, result]);

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');
  const titleText = `QRIS Dinamis — ${result?.merchant_name || config.merchant_name}`;

  return (
    <ModalDialog open={open} onClose={onClose} title={titleText} size="sm">
      <div className="space-y-4">
        {error ? (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-xs font-semibold text-red-700">
            {error}
          </div>
        ) : result ? (
          <>
            {/* Status 3-Tahap Anti-Ambigu + Banner Konfirmasi Otomatis */}
            {matchedNotif ? (
              <div className="space-y-2 rounded-2xl border border-emerald-300 bg-emerald-50 p-3.5 text-xs text-emerald-900">
                <div className="flex items-center gap-2 font-extrabold text-emerald-800">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                  <span>
                    Pembayaran {formatRp(matchedNotif.amount_idr ?? result.payable_amount)} Diterima via{' '}
                    {matchedNotif.app_label}!
                  </span>
                </div>
                <p className="text-[11px] text-emerald-800/80">{matchedNotif.combined_text}</p>
                {autoSaveCountdown !== null && !autoSavePaused && (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] font-extrabold text-emerald-700">
                      Menyimpan transaksi otomatis dalam {autoSaveCountdown} detik...
                    </span>
                    <button
                      type="button"
                      onClick={() => setAutoSavePaused(true)}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-900"
                    >
                      <Pause className="h-3 w-3" /> Tahan
                    </button>
                  </div>
                )}
              </div>
            ) : notifSettings.enabled ? (
              notifHealth.stage === 'CONNECTED_LISTENING' ? (
                <div className="space-y-1 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-[11px] text-emerald-900">
                  <div className="flex items-center gap-2 font-extrabold">
                    <BellRing className="h-3.5 w-3.5 shrink-0 animate-pulse text-emerald-600" />
                    <span>
                      Listener GoPay Merchant Aktif — Menunggu {formatRp(result.payable_amount)}...
                    </span>
                  </div>
                  <p className="text-[10px] font-medium text-emerald-800/80">
                    {lastSeenTicker ?? 'Belum ada notifikasi pembayaran masuk pada sesi ini.'}
                  </p>
                </div>
              ) : notifHealth.stage === 'ENABLED_NOT_BOUND' ? (
                <div className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                  <div className="flex items-center gap-2 font-extrabold">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                    <span>Izin Aktif — Menghubungkan Layanan Notifikasi Android...</span>
                  </div>
                  <p className="text-[10px]">
                    Pada HP Xiaomi/MIUI, pastikan <strong>Autostart</strong> &amp;{' '}
                    <strong>Baterai: Tanpa Pembatasan</strong> aktif untuk GO PoS EXP.
                  </p>
                </div>
              ) : notifHealth.stage === 'PERMISSION_MISSING' ? (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-[11px] text-orange-900">
                  <div className="flex items-center gap-2 font-bold">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-orange-600" />
                    <span>Izin Akses Notifikasi BELUM Aktif — deteksi otomatis mati.</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openAndroidNotificationAccessSettings()}
                    className="shrink-0 rounded-lg bg-orange-600 px-2.5 py-1 text-[10px] font-extrabold text-white"
                  >
                    Aktifkan
                  </button>
                </div>
              ) : null
            ) : null}

            {/* QR Code Container */}
            <div className="flex flex-col items-center justify-center rounded-2xl border border-gray-200 bg-gray-50 p-4">
              <div
                ref={qrContainerRef}
                className="flex min-h-[240px] min-w-[240px] items-center justify-center rounded-2xl bg-white p-2 shadow-xs"
              />
              <div className="mt-2.5 flex items-center gap-1.5 text-[11px] font-bold text-gray-500">
                <Clock className="h-3.5 w-3.5 text-brand-primary" />
                <span>
                  {secondsLeft > 0 ? `Berlaku ${mins}:${secs}` : 'QR kadaluarsa — tekan Refresh'}
                </span>
                {result.nmid && <span className="text-gray-400">• NMID {result.nmid}</span>}
              </div>
            </div>

            {/* Rincian Nominal & Diskon Validasi Unik */}
            <div className="space-y-1.5 rounded-2xl border border-emerald-100 bg-emerald-50/70 p-3.5">
              {result.unique_discount > 0 ? (
                <>
                  <div className="flex items-center justify-between text-xs text-gray-600">
                    <span>Total Belanja</span>
                    <span className="font-bold">{formatRp(result.base_amount)}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs font-bold text-emerald-700">
                    <span className="inline-flex items-center gap-1">
                      <ShieldCheck className="h-3.5 w-3.5" /> Diskon Validasi Unik (0% biaya)
                    </span>
                    <span>-{formatRp(result.unique_discount)}</span>
                  </div>
                  <div className="my-1 border-t border-emerald-200" />
                </>
              ) : null}
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-brand-primary">Nominal Bayar Persis</span>
                <span className="text-xl font-black text-brand-primary">{formatRp(result.payable_amount)}</span>
              </div>
              <p className="text-[11px] text-gray-500">
                Pelanggan cukup scan QR di atas — nominal otomatis terisi &amp; tidak bisa diubah.
              </p>
            </div>

            {/* Aksi */}
            <div className="flex flex-col gap-2 sm:flex-row">
              {config.unique_discount_enabled && !matchedNotif && (
                <button
                  type="button"
                  onClick={() => setSeedNonce((n) => n + 1)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-xs font-bold text-gray-700 hover:bg-gray-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Ganti Kode Unik
                </button>
              )}
              <button
                type="button"
                disabled={secondsLeft === 0}
                onClick={() => {
                  autoConfirmDoneRef.current = true;
                  onConfirmPaid(result, matchedNotif?.app_label);
                }}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-brand-primary px-4 py-2.5 text-xs font-extrabold text-white shadow-sm hover:bg-brand-dark disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                {matchedNotif ? 'Simpan Transaksi Sekarang' : 'Pembayaran Diterima & Simpan'}
              </button>
            </div>
          </>
        ) : null}
      </div>
    </ModalDialog>
  );
}
