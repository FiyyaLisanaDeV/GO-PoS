import {
  BellRing,
  CheckCircle2,
  Clock,
  Crown,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { playScanBeep, triggerHaptic } from '../services/hardware/haptics';
import {
  createSubscriptionInvoice,
  evaluateCachedLicenseAccess,
  getOrCreateLocalDeviceId,
  getSubscriptionInvoice,
  LICENSE_API_BASE_URL,
  loadCachedLicenseBundle,
  refreshDeviceLicenseLease,
  startDeviceTrial,
  type BillingInvoiceRecord,
  type LicenseRefreshResponse,
  type SubscriptionTier,
} from '../services/license/licenseClient';
import {
  getConsumedNotificationIds,
  isAndroidNotificationAccessGranted,
  loadQrisNotificationSettings,
  markNotificationConsumed,
  matchNotificationToSession,
  parseMerchantPaymentNotification,
  readRecentMerchantNotifications,
  subscribeQrisNotifications,
  type ParsedMerchantNotification,
  type RawMerchantNotification,
} from '../services/qris/qrisNotificationMatcher';
import { IS_EXPERIMENTAL_BUILD, IS_PLAYSTORE_BUILD } from '../services/updater/appUpdater';
import { formatRp } from '../utils/format';

const ZXING_HINT_ERROR_CORRECTION = 0;
const ZXING_HINT_CHARACTER_SET = 1;
const ZXING_HINT_MARGIN = 6;

interface SubscriptionBillingCardProps {
  storeId: string;
  storeName: string;
  onNotify: (message: string, kind?: 'success' | 'error') => void;
}

const PLANS: Array<{
  tier: Exclude<SubscriptionTier, 'trial'>;
  name: string;
  price: number;
  period: string;
  badge?: string;
  experimentalOnly?: boolean;
}> = [
  {
    tier: 'test_sandbox',
    name: 'Uji Coba QRIS (Sandbox)',
    price: 1_500,
    period: '7 hari',
    badge: 'Khusus Test EXP',
    experimentalOnly: true,
  },
  { tier: 'pro_monthly', name: 'GO PoS Pro (Promo)', price: 80_000, period: '30 hari', badge: 'Promo' },
  { tier: 'pro_annual', name: 'GO PoS Pro Tahunan', price: 800_000, period: '365 hari', badge: 'Hemat 2 Bln' },
  { tier: 'bisnis_monthly', name: 'GO PoS Bisnis / Franchise', price: 199_000, period: '30 hari' },
  { tier: 'bisnis_annual', name: 'GO PoS Bisnis Tahunan', price: 1_990_000, period: '365 hari', badge: 'Hemat 2 Bln' },
];

export function SubscriptionBillingCard({
  storeId,
  storeName,
  onNotify,
}: SubscriptionBillingCardProps) {
  const deviceId = getOrCreateLocalDeviceId();
  const [bundle, setBundle] = useState<LicenseRefreshResponse | null>(() => loadCachedLicenseBundle());
  const [busy, setBusy] = useState(false);
  const [activeInvoice, setActiveInvoice] = useState<BillingInvoiceRecord | null>(null);
  const [invoiceOpenedAt, setInvoiceOpenedAt] = useState<number>(Date.now());
  const [matchedNotif, setMatchedNotif] = useState<ParsedMerchantNotification | null>(null);
  const [qrRenderError, setQrRenderError] = useState<string | null>(null);
  const qrContainerRef = useRef<HTMLDivElement | null>(null);

  const access = evaluateCachedLicenseAccess(bundle);
  const notifSettings = loadQrisNotificationSettings(storeId);
  const listenerActive = notifSettings.enabled && isAndroidNotificationAccessGranted();

  // Render QR SVG (Error Correction Level M sesuai EMVCo) setiap kali activeInvoice berubah
  useEffect(() => {
    if (!activeInvoice?.qris_payload || !qrContainerRef.current) return;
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
        const svg = writer.write(activeInvoice.qris_payload!, 260, 260, hints as never);
        svg.setAttribute('class', 'h-[240px] w-[240px] max-w-full rounded-xl bg-white');
        container.innerHTML = '';
        container.appendChild(svg);
        setQrRenderError(null);
      } catch (err) {
        if (!cancelled) {
          setQrRenderError(err instanceof Error ? err.message : 'Gagal menggambar QRIS');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeInvoice]);

  // Case 2: Pantau notifikasi GoPay Merchant secara real-time untuk invoice aktif
  useEffect(() => {
    if (!activeInvoice || activeInvoice.status !== 'PENDING' || matchedNotif) return;

    const evaluate = (raw: RawMerchantNotification) => {
      const parsed = parseMerchantPaymentNotification(raw);
      const consumed = getConsumedNotificationIds();
      const ok = matchNotificationToSession(
        parsed,
        {
          expected_payable_amount: activeInvoice.payable_amount_idr,
          started_at_ms: invoiceOpenedAt,
          expires_at_ms: activeInvoice.expires_at_unix * 1000,
          enabled_packages: notifSettings.enabled_packages,
        },
        consumed,
      );
      if (ok) {
        markNotificationConsumed(raw.id);
        setMatchedNotif(parsed);
        playScanBeep();
        triggerHaptic('success');
        onNotify(`Notifikasi ${parsed.app_label} cocok (${formatRp(parsed.amount_idr ?? activeInvoice.payable_amount_idr)})!`);
      }
    };

    for (const buffered of readRecentMerchantNotifications()) {
      evaluate(buffered);
    }
    return subscribeQrisNotifications(evaluate);
  }, [activeInvoice, invoiceOpenedAt, matchedNotif, notifSettings.enabled_packages, onNotify]);

  // Case 1: Auto-poll status invoice ke VPS setiap 5 detik saat PENDING
  useEffect(() => {
    if (!activeInvoice || activeInvoice.status !== 'PENDING') return;
    const timer = window.setInterval(() => {
      void (async () => {
        try {
          const latest = await getSubscriptionInvoice(activeInvoice.invoice_id);
          setActiveInvoice(latest);
          if (latest.status === 'PAID') {
            const refreshed = await refreshDeviceLicenseLease(deviceId);
            setBundle(refreshed);
            void import('../services/auth/cloudAuth')
              .then((m) => m.refreshCloudSessionOnline())
              .catch(() => {});
            triggerHaptic('success');
            onNotify('Pembayaran disetujui! Lisensi Ed25519 & Login Offline Pro aktif.');
          }
        } catch {
          // Abaikan error jaringan sementara saat polling
        }
      })();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [activeInvoice, deviceId, onNotify]);

  const handleStartTrial = async () => {
    setBusy(true);
    try {
      const res = await startDeviceTrial({
        tenant_id: storeId,
        store_name: storeName || 'Toko GO PoS',
        device_id: deviceId,
      });
      setBundle(res);
      onNotify('Trial 14 hari aktif (Ed25519 Offline Lease tersimpan)');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal mendaftarkan Trial', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshLease = async () => {
    setBusy(true);
    try {
      const res = await refreshDeviceLicenseLease(deviceId);
      setBundle(res);
      onNotify(`Status lisensi disegarkan: ${res.license.state}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyegarkan lisensi', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateInvoice = async (tier: Exclude<SubscriptionTier, 'trial'>) => {
    setBusy(true);
    setMatchedNotif(null);
    setQrRenderError(null);
    try {
      // Pastikan perangkat sudah terdaftar di server lisensi sebelum buat invoice
      if (!bundle) {
        const trial = await startDeviceTrial({
          tenant_id: storeId,
          store_name: storeName || 'Toko GO PoS',
          device_id: deviceId,
        });
        setBundle(trial);
      }
      const inv = await createSubscriptionInvoice({ device_id: deviceId, tier });
      setInvoiceOpenedAt(Date.now());
      setActiveInvoice(inv);
      onNotify(`Invoice ${inv.invoice_id} dibuat (Nominal bayar: ${formatRp(inv.payable_amount_idr)})`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal membuat tagihan langganan', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleManualCheckInvoice = async () => {
    if (!activeInvoice) return;
    setBusy(true);
    try {
      const latest = await getSubscriptionInvoice(activeInvoice.invoice_id);
      setActiveInvoice(latest);
      if (latest.status === 'PAID') {
        const refreshed = await refreshDeviceLicenseLease(deviceId);
        setBundle(refreshed);
        void import('../services/auth/cloudAuth')
          .then((m) => m.refreshCloudSessionOnline())
          .catch(() => {});
        onNotify('Pembayaran terkonfirmasi! Lisensi & Login Offline Pro Anda kini ACTIVE.');
      } else {
        onNotify(`Status tagihan masih ${latest.status}. Pastikan sudah di-Approve di Panel Admin Web.`);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal mengecek status invoice', 'error');
    } finally {
      setBusy(false);
    }
  };

  const visiblePlans = PLANS.filter((p) => !p.experimentalOnly || IS_EXPERIMENTAL_BUILD);

  return (
    <div className="space-y-4">
      {/* Kartu Status Lisensi */}
      <div className="kasmini-card space-y-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-mint text-brand-primary">
              <Crown className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-brand-primary">Status Lisensi &amp; Langganan</h3>
              <p className="text-[11px] text-gray-500">
                Server: <span className="font-mono">{LICENSE_API_BASE_URL}</span>
              </p>
            </div>
          </div>
          <span
            className={`rounded-full px-3 py-1 text-[11px] font-extrabold ${
              bundle?.license.state === 'ACTIVE'
                ? 'bg-emerald-100 text-emerald-800'
                : bundle?.license.state === 'TRIAL'
                  ? 'bg-sky-100 text-sky-800'
                  : bundle?.license.state === 'GRACE_PERIOD'
                    ? 'bg-amber-100 text-amber-900'
                    : 'bg-gray-100 text-gray-700'
            }`}
          >
            {bundle ? `${bundle.license.state} (${bundle.license.tier})` : 'BELUM TERDAFTAR'}
          </span>
        </div>

        <div className="rounded-xl bg-gray-50 p-3 text-xs text-gray-700 space-y-1">
          <div>
            <strong>ID Perangkat:</strong> <span className="font-mono text-[11px]">{deviceId}</span>
          </div>
          <div>
            <strong>Mode Akses:</strong> {access.mode} — {access.message}
          </div>
          {bundle && (
            <div>
              <strong>Aktif hingga:</strong>{' '}
              {new Date(bundle.license.subscription_ends_at_unix * 1000).toLocaleString('id-ID')}
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {!bundle && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleStartTrial()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand-primary px-4 py-2 text-xs font-extrabold text-white disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" /> Mulai Trial 14 Hari
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleRefreshLease()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-4 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} /> Segarkan Lisensi
          </button>
        </div>
      </div>

      {/* Panel Pembayaran QRIS Dinamis Aktif */}
      {activeInvoice && (
        <div className="kasmini-card space-y-3 border-2 border-brand-primary/20 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <QrCode className="h-4 w-4 text-brand-primary" />
              <span className="text-xs font-extrabold text-brand-primary">
                Tagihan {activeInvoice.invoice_id}
              </span>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                activeInvoice.status === 'PAID'
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {activeInvoice.status}
            </span>
          </div>

          {/* Case 2: Banner Deteksi Notifikasi GoPay Merchant */}
          {matchedNotif ? (
            <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-900 space-y-1">
              <div className="flex items-center gap-1.5 font-extrabold text-emerald-800">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <span>
                  [Case 2 Sukses] Notifikasi {matchedNotif.app_label} Terdeteksi ({formatRp(matchedNotif.amount_idr ?? activeInvoice.payable_amount_idr)})!
                </span>
              </div>
              <p className="text-[11px] text-emerald-800/90">Teks mentah: {matchedNotif.combined_text}</p>
              <p className="text-[11px] font-semibold text-emerald-700">
                Sekarang klik Approve di Panel Admin Web (exp.fiyya.cloud/admin) untuk menuntaskan Case 1!
              </p>
            </div>
          ) : activeInvoice.status === 'PENDING' ? (
            <div className="flex items-center gap-2 rounded-xl border border-indigo-100 bg-indigo-50/70 px-3 py-2 text-[11px] font-semibold text-indigo-800">
              <BellRing className="h-3.5 w-3.5 shrink-0 animate-pulse text-indigo-600" />
              <span>
                {listenerActive
                  ? 'Memantau notifikasi GoPay Merchant + status Approve VPS secara otomatis...'
                  : 'Memantau status Approve VPS setiap 5 detik (aktifkan Izin Notifikasi di Metode Bayar untuk uji Case 2).'}
              </span>
            </div>
          ) : null}

          {activeInvoice.qris_payload ? (
            <div className="flex flex-col items-center rounded-2xl border border-gray-200 bg-gray-50 p-4">
              {qrRenderError ? (
                <p className="text-xs font-bold text-red-600">{qrRenderError}</p>
              ) : (
                <div
                  ref={qrContainerRef}
                  className="flex min-h-[240px] min-w-[240px] items-center justify-center rounded-2xl bg-white p-2 shadow-xs"
                />
              )}
              <div className="mt-2 flex items-center gap-1 text-[11px] font-bold text-gray-500">
                <Clock className="h-3.5 w-3.5 text-brand-primary" />
                <span>Scan dengan e-wallet / m-banking — nominal otomatis terkunci</span>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              QRIS Statis belum diatur di Panel Admin Web (<code>exp.fiyya.cloud/admin</code>). Simpan QRIS Statis Anda di Panel Admin terlebih dahulu lalu buat tagihan ulang.
            </div>
          )}

          <div className="space-y-1 rounded-2xl border border-emerald-100 bg-emerald-50/70 p-3 text-xs">
            <div className="flex justify-between text-gray-600">
              <span>Harga Dasar Paket</span>
              <span className="font-bold">{formatRp(activeInvoice.base_amount_idr)}</span>
            </div>
            <div className="flex justify-between font-bold text-emerald-700">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5" /> Diskon Validasi Unik (0% surcharge)
              </span>
              <span>-{formatRp(activeInvoice.unique_discount_idr)}</span>
            </div>
            <div className="my-1 border-t border-emerald-200" />
            <div className="flex items-center justify-between">
              <span className="font-extrabold text-brand-primary">Nominal Bayar Persis</span>
              <span className="text-lg font-black text-brand-primary">
                {formatRp(activeInvoice.payable_amount_idr)}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleManualCheckInvoice()}
              className="flex-1 rounded-xl bg-brand-primary px-4 py-2.5 text-xs font-extrabold text-white disabled:opacity-50"
            >
              Cek Status Pembayaran
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveInvoice(null);
                setMatchedNotif(null);
              }}
              className="rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-xs font-bold text-gray-600"
            >
              Tutup
            </button>
          </div>
        </div>
      )}

      {/* Pilihan Paket Langganan — disembunyikan pada build Google Play Store (Companion SaaS) */}
      {IS_PLAYSTORE_BUILD ? (
        <div className="kasmini-card space-y-2 p-4 text-xs text-gray-600">
          <p className="font-extrabold text-brand-primary">Sinkronisasi Status Langganan</p>
          <p className="leading-relaxed">
            Status paket GO PoS Pro / Bisnis disinkronkan secara otomatis dengan Akun Cloud Anda. Tekan tombol{' '}
            <strong>Segarkan Lisensi</strong> di atas setelah melakukan perubahan status paket pada akun Anda.
          </p>
        </div>
      ) : (
        <div className="kasmini-card space-y-3 p-4">
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-gray-500">
            Pilih Paket Langganan (Bayar via QRIS Dinamis)
          </h4>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {visiblePlans.map((plan) => (
              <button
                key={plan.tier}
                type="button"
                disabled={busy}
                onClick={() => void handleCreateInvoice(plan.tier)}
                className="flex flex-col items-start gap-1 rounded-2xl border border-gray-200 bg-white p-3.5 text-left transition hover:border-brand-primary hover:bg-brand-mint/30 disabled:opacity-50"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-brand-primary">{plan.name}</span>
                  {plan.badge && (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold text-emerald-800">
                      {plan.badge}
                    </span>
                  )}
                </div>
                <div className="text-base font-black text-gray-900">
                  {formatRp(plan.price)}{' '}
                  <span className="text-[11px] font-semibold text-gray-500">/ {plan.period}</span>
                </div>
                <span className="text-[11px] font-semibold text-emerald-700">
                  + Diskon Unik (-Rp 1 s/d -Rp 499) via QRIS Dinamis
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
