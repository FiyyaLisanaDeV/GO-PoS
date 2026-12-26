import {
  BellRing,
  Camera,
  CheckCircle2,
  FlaskConical,
  ImageUp,
  QrCode,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import {
  clearMerchantQrisConfig,
  decodeQrisFromImageFile,
  loadMerchantQrisConfig,
  parseAndValidateQris,
  saveMerchantQrisConfig,
  type MerchantQrisConfig,
} from '../services/qris/qrisEngine';
import {
  clearQrisDebugLogs,
  dispatchSimulatedQrisNotification,
  getAndroidNotificationBridge,
  getAndroidNotificationHealth,
  loadQrisNotificationSettings,
  MERCHANT_QRIS_APPS,
  openAndroidAppInfoSettings,
  openAndroidNotificationAccessSettings,
  parseMerchantPaymentNotification,
  readQrisDebugLogs,
  readRecentMerchantNotifications,
  saveQrisNotificationSettings,
  subscribeQrisNotifications,
  type AndroidNotificationHealth,
  type ParsedMerchantNotification,
  type QrisDebugLogEntry,
  type QrisNotificationSettings,
} from '../services/qris/qrisNotificationMatcher';
import { IS_PLAYSTORE_BUILD } from '../services/updater/appUpdater';
import { formatRp } from '../utils/format';

interface QrisSettingsCardProps {
  storeId: string;
  onNotify: (message: string, kind?: 'success' | 'error') => void;
}

export function QrisSettingsCard({ storeId, onNotify }: QrisSettingsCardProps) {
  const [config, setConfig] = useState<MerchantQrisConfig | null>(() => loadMerchantQrisConfig(storeId));
  const [rawInput, setRawInput] = useState<string>(() => loadMerchantQrisConfig(storeId)?.static_payload ?? '');
  const [uniqueDiscountEnabled, setUniqueDiscountEnabled] = useState<boolean>(
    () => loadMerchantQrisConfig(storeId)?.unique_discount_enabled ?? false,
  );
  const [notifSettings, setNotifSettings] = useState<QrisNotificationSettings>(() =>
    loadQrisNotificationSettings(storeId),
  );
  const [hasAndroidBridge, setHasAndroidBridge] = useState<boolean>(() => Boolean(getAndroidNotificationBridge()));
  const [notifHealth, setNotifHealth] = useState<AndroidNotificationHealth>(() =>
    getAndroidNotificationHealth(),
  );
  const notifAccessGranted = notifHealth.permission_granted;
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [recentNotifs, setRecentNotifs] = useState<ParsedMerchantNotification[]>([]);
  const [debugLogs, setDebugLogs] = useState<QrisDebugLogEntry[]>([]);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [decodingImage, setDecodingImage] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const refreshNotifStatusAndLog = () => {
    setHasAndroidBridge(Boolean(getAndroidNotificationBridge()));
    setNotifHealth(getAndroidNotificationHealth());
    const rawList = readRecentMerchantNotifications();
    setRecentNotifs(rawList.slice(0, 10).map(parseMerchantPaymentNotification));
    setDebugLogs(readQrisDebugLogs().slice(0, 20));
  };

  useEffect(() => {
    const loaded = loadMerchantQrisConfig(storeId);
    setConfig(loaded);
    setRawInput(loaded?.static_payload ?? '');
    setUniqueDiscountEnabled(loaded?.unique_discount_enabled ?? false);
    setNotifSettings(loadQrisNotificationSettings(storeId));
    refreshNotifStatusAndLog();
  }, [storeId]);

  // Perbarui status izin notifikasi saat user kembali dari layar Settings Android
  useEffect(() => {
    const onFocus = () => refreshNotifStatusAndLog();
    window.addEventListener('focus', onFocus);
    const unsub = subscribeQrisNotifications(() => refreshNotifStatusAndLog());
    return () => {
      window.removeEventListener('focus', onFocus);
      unsub();
    };
  }, []);

  const updateNotifSettings = (next: QrisNotificationSettings) => {
    setNotifSettings(next);
    saveQrisNotificationSettings(storeId, next);
  };

  const applyAndSavePayload = (payloadText: string, nextUniqueDiscount: boolean) => {
    try {
      const parsed = parseAndValidateQris(payloadText);
      const nextConfig: MerchantQrisConfig = {
        static_payload: payloadText.trim(),
        merchant_name: parsed.merchant_name ?? 'MERCHANT QRIS',
        merchant_city: parsed.merchant_city ?? '',
        nmid: parsed.nmid,
        acquirer_domain: parsed.acquirer_domain,
        unique_discount_enabled: nextUniqueDiscount,
        updated_at: new Date().toISOString(),
      };
      saveMerchantQrisConfig(storeId, nextConfig);
      setConfig(nextConfig);
      setRawInput(nextConfig.static_payload);
      setValidationError(null);
      onNotify(`QRIS Statis (${nextConfig.merchant_name}) terverifikasi & disimpan`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Payload QRIS tidak valid';
      setValidationError(msg);
      onNotify(msg, 'error');
    }
  };

  const handleImageUpload = async (file: File | undefined) => {
    if (!file) return;
    setDecodingImage(true);
    setValidationError(null);
    try {
      const decoded = await decodeQrisFromImageFile(file);
      applyAndSavePayload(decoded, uniqueDiscountEnabled);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membaca QR dari gambar';
      setValidationError(msg);
      onNotify(msg, 'error');
    } finally {
      setDecodingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleToggleUniqueDiscount = (checked: boolean) => {
    setUniqueDiscountEnabled(checked);
    if (config) {
      const updated: MerchantQrisConfig = {
        ...config,
        unique_discount_enabled: checked,
        updated_at: new Date().toISOString(),
      };
      saveMerchantQrisConfig(storeId, updated);
      setConfig(updated);
      onNotify(
        checked
          ? 'Diskon Validasi Unik QRIS (-Rp 1 s/d -Rp 99) diaktifkan'
          : 'Diskon Validasi Unik QRIS dimatikan (nominal bayar persis)',
      );
    }
  };

  const toggleMerchantPkg = (pkg: string) => {
    const exists = notifSettings.enabled_packages.includes(pkg);
    const nextPkgs = exists
      ? notifSettings.enabled_packages.filter((p) => p !== pkg)
      : [...notifSettings.enabled_packages, pkg];
    if (nextPkgs.length === 0) {
      onNotify('Minimal 1 aplikasi QRIS merchant harus dipilih', 'error');
      return;
    }
    updateNotifSettings({ ...notifSettings, enabled_packages: nextPkgs });
  };

  return (
    <div className="kasmini-card space-y-4 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-mint text-brand-primary">
            <QrCode className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-brand-primary">QRIS Dinamis Otomatis</h3>
            <p className="text-[11px] text-gray-500">
              Ubah QRIS Statis toko Anda menjadi QRIS Dinamis bernominal otomatis (standar EMVCo & BI).
            </p>
          </div>
        </div>
        {config && (
          <button
            type="button"
            onClick={() => {
              clearMerchantQrisConfig(storeId);
              setConfig(null);
              setRawInput('');
              setValidationError(null);
              onNotify('Konfigurasi QRIS Statis dihapus');
            }}
            className="inline-flex items-center gap-1 rounded-xl bg-red-50 px-2.5 py-1.5 text-[11px] font-bold text-red-600 hover:bg-red-100"
          >
            <Trash2 className="h-3.5 w-3.5" /> Hapus
          </button>
        )}
      </div>

      {/* Status Terverifikasi */}
      {config && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs">
          <div className="flex items-center gap-1.5 font-extrabold text-emerald-800">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <span>{config.merchant_name}</span>
            {config.merchant_city && <span className="font-semibold text-emerald-700">• {config.merchant_city}</span>}
          </div>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-emerald-700/90">
            {config.nmid && <span>NMID: {config.nmid}</span>}
            {config.acquirer_domain && <span>Acquirer: {config.acquirer_domain}</span>}
            <span>CRC-16 EMVCo Valid</span>
          </div>
        </div>
      )}

      {/* Tombol Input Cepat: Scan Kamera / Upload Gambar */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => setScannerOpen(true)}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-brand-primary/25 bg-brand-mint px-3 py-2.5 text-xs font-extrabold text-brand-primary hover:bg-[#d7eee6]"
        >
          <Camera className="h-4 w-4" /> Scan QRIS via Kamera
        </button>
        <button
          type="button"
          disabled={decodingImage}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-xs font-extrabold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          <ImageUp className="h-4 w-4" /> {decodingImage ? 'Membaca gambar...' : 'Upload Foto QRIS Statis'}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => void handleImageUpload(e.target.files?.[0])}
        />
      </div>

      {/* Input Paste Manual */}
      <div className="space-y-1.5">
        <label htmlFor="static-qris-payload-input" className="block text-[11px] font-bold text-gray-600">
          Atau Tempel String QRIS Statis (000201...)
        </label>
        <textarea
          id="static-qris-payload-input"
          rows={3}
          value={rawInput}
          onChange={(e) => {
            setRawInput(e.target.value);
            if (validationError) setValidationError(null);
          }}
          placeholder="00020101021126..."
          className="kasmini-input w-full font-mono text-[11px]"
        />
        {validationError && (
          <p className="text-[11px] font-bold text-red-600">{validationError}</p>
        )}
        <button
          type="button"
          disabled={!rawInput.trim()}
          onClick={() => applyAndSavePayload(rawInput, uniqueDiscountEnabled)}
          className="w-full rounded-xl bg-brand-primary py-2.5 text-xs font-extrabold text-white hover:bg-brand-dark disabled:opacity-40"
        >
          Validasi & Simpan QRIS Statis
        </button>
      </div>

      {/* Toggle Opt-in Diskon Validasi Unik (0% Surcharge) */}
      <div className="rounded-2xl border border-gray-200 bg-gray-50/70 p-3">
        <label className="flex cursor-pointer items-start gap-2.5">
          <input
            type="checkbox"
            checked={uniqueDiscountEnabled}
            onChange={(e) => handleToggleUniqueDiscount(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded accent-brand-primary"
          />
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-brand-primary">
              <ShieldCheck className="h-3.5 w-3.5" />
              Aktifkan Diskon Validasi Unik (-Rp 1 s/d -Rp 99)
            </div>
            <p className="text-[11px] text-gray-500">
              Opsional: memberi potongan unik kecil (0% biaya tambahan, patuh regulasi BI) agar kasir & auto-capture notifikasi lebih akurat saat antrean ramai.
            </p>
          </div>
        </label>
      </div>

      {/* Auto-Konfirmasi Notifikasi QRIS (disembunyikan pada build Google Play Store v1.0) */}
      {!IS_PLAYSTORE_BUILD && (
      <div className="space-y-3 rounded-2xl border border-indigo-100 bg-indigo-50/40 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BellRing className="h-4 w-4 text-indigo-700" />
            <span className="text-xs font-extrabold text-indigo-950">
              Auto-Konfirmasi Notifikasi QRIS (Android)
            </span>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
              notifHealth.stage === 'CONNECTED_LISTENING'
                ? 'bg-emerald-100 text-emerald-800'
                : notifHealth.stage === 'ENABLED_NOT_BOUND'
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-orange-100 text-orange-800'
            }`}
          >
            {notifHealth.stage === 'CONNECTED_LISTENING'
              ? `Aktif & Terhubung (${notifHealth.captured_count} notif)`
              : notifHealth.stage === 'ENABLED_NOT_BOUND'
                ? 'Izin Aktif — Menunggu Koneksi Layanan'
                : hasAndroidBridge
                  ? 'Izin Belum Aktif'
                  : 'Khusus Android (Mode Simulasi)'}
          </span>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-gray-700">
          <input
            type="checkbox"
            checked={notifSettings.enabled}
            onChange={(e) => updateNotifSettings({ ...notifSettings, enabled: e.target.checked })}
            className="h-4 w-4 rounded accent-indigo-700"
          />
          Tangkap konfirmasi pembayaran otomatis dari notifikasi GoPay Merchant / QRIS
        </label>

        {hasAndroidBridge && !notifAccessGranted && (
          <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
            <p className="font-bold">Langkah Aktivasi (Android 13+ APK Sideload):</p>
            <ol className="list-decimal space-y-0.5 pl-4">
              <li>
                Tekan <strong>Info Aplikasi</strong> → ikon <strong>⋮ (kanan atas)</strong> →{' '}
                <strong>Izinkan setelan terbatas / Allow restricted settings</strong>.
              </li>
              <li>
                Kembali, tekan <strong>Buka Akses Notifikasi</strong> → aktifkan <strong>GO PoS</strong>.
              </li>
            </ol>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  openAndroidAppInfoSettings();
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-[11px] font-extrabold text-amber-900"
              >
                <Settings2 className="h-3.5 w-3.5" /> Info Aplikasi
              </button>
              <button
                type="button"
                onClick={() => {
                  openAndroidNotificationAccessSettings();
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-700 px-2.5 py-1.5 text-[11px] font-extrabold text-white"
              >
                <BellRing className="h-3.5 w-3.5" /> Buka Akses Notifikasi
              </button>
              <button
                type="button"
                onClick={refreshNotifStatusAndLog}
                className="inline-flex items-center gap-1 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-gray-700"
              >
                <RefreshCw className="h-3 w-3" /> Cek Ulang
              </button>
            </div>
          </div>
        )}

        {/* Mode Aksi saat Cocok */}
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => updateNotifSettings({ ...notifSettings, mode: 'auto_save_2s' })}
            className={`rounded-xl border px-3 py-2 text-left text-[11px] font-bold transition ${
              notifSettings.mode === 'auto_save_2s'
                ? 'border-indigo-600 bg-indigo-600 text-white'
                : 'border-gray-200 bg-white text-gray-700'
            }`}
          >
            <div>Auto-Simpan (2 detik)</div>
            <div className="text-[10px] font-normal opacity-85">
              Beep + simpan otomatis + tombol tahan
            </div>
          </button>
          <button
            type="button"
            onClick={() => updateNotifSettings({ ...notifSettings, mode: 'confirm_1tap' })}
            className={`rounded-xl border px-3 py-2 text-left text-[11px] font-bold transition ${
              notifSettings.mode === 'confirm_1tap'
                ? 'border-indigo-600 bg-indigo-600 text-white'
                : 'border-gray-200 bg-white text-gray-700'
            }`}
          >
            <div>Banner + Konfirmasi 1-Tap</div>
            <div className="text-[10px] font-normal opacity-85">
              Beep + kasir klik simpan manual
            </div>
          </button>
        </div>

        {/* Whitelist Aplikasi Merchant */}
        <div className="space-y-1">
          <p className="text-[11px] font-bold text-gray-600">
            Whitelist Aplikasi QRIS Merchant (Anti-Spoofing WA/SMS):
          </p>
          <div className="flex flex-wrap gap-1.5">
            {MERCHANT_QRIS_APPS.map((app) => {
              const checked = notifSettings.enabled_packages.includes(app.package_name);
              return (
                <button
                  key={app.package_name}
                  type="button"
                  onClick={() => toggleMerchantPkg(app.package_name)}
                  className={`rounded-full border px-2.5 py-1 text-[10px] font-extrabold transition ${
                    checked
                      ? 'border-emerald-300 bg-emerald-100 text-emerald-900'
                      : 'border-gray-200 bg-white text-gray-500'
                  }`}
                >
                  {checked ? '✓ ' : ''}
                  {app.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Live Notification Inspector untuk Testing GoPay Merchant */}
        <div className="border-t border-indigo-100 pt-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setInspectorOpen((v) => !v);
                refreshNotifStatusAndLog();
              }}
              className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-indigo-800 hover:underline"
            >
              <FlaskConical className="h-3.5 w-3.5" />
              {inspectorOpen ? 'Tutup Live Inspector' : `Buka Live Inspector (${recentNotifs.length})`}
            </button>
            <button
              type="button"
              onClick={() => {
                dispatchSimulatedQrisNotification(15_000);
                refreshNotifStatusAndLog();
                setInspectorOpen(true);
                onNotify('Simulasi notifikasi GoPay Merchant Rp 15.000 dikirim');
              }}
              className="rounded-lg border border-indigo-200 bg-white px-2.5 py-1 text-[10px] font-extrabold text-indigo-700 hover:bg-indigo-50"
            >
              Simulasi Notif GoPay
            </button>
          </div>

          {inspectorOpen && (
            <div className="mt-2 space-y-1.5">
              {recentNotifs.length === 0 ? (
                <p className="rounded-xl bg-white p-2.5 text-[11px] text-gray-500">
                  Belum ada notifikasi dari aplikasi QRIS merchant yang tertangkap. Lakukan uji transaksi di GoPay Merchant atau klik &ldquo;Simulasi Notif GoPay&rdquo;.
                </p>
              ) : (
                recentNotifs.map((item) => (
                  <div
                    key={item.raw.id}
                    className="rounded-xl border border-gray-200 bg-white p-2.5 text-[11px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold text-brand-primary">{item.app_label}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          item.is_payment_received
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-gray-100 text-gray-600'
                        }`}
                      >
                        {item.amount_idr ? formatRp(item.amount_idr) : 'Non-Nominal'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-gray-700">{item.combined_text}</p>
                    {item.reject_reason && (
                      <p className="mt-0.5 text-[10px] font-semibold text-amber-700">
                        {item.reject_reason}
                      </p>
                    )}
                  </div>
                ))
              )}

              {/* Log Capture Diagnostik QRIS & Notifikasi */}
              <div className="mt-2 rounded-xl border border-slate-200 bg-slate-900 p-2.5 text-[10px] text-slate-100">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="font-extrabold text-emerald-300">
                    Log Capture QRIS ({debugLogs.length})
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        const text = debugLogs.map((l) => `[${l.ts}] ${l.event}: ${l.detail}`).join('\n');
                        void navigator.clipboard?.writeText(text || '(kosong)');
                        onNotify('Log diagnostik QRIS disalin ke clipboard');
                      }}
                      className="rounded bg-slate-700 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-slate-600"
                    >
                      Salin Log
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        clearQrisDebugLogs();
                        refreshNotifStatusAndLog();
                      }}
                      className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-slate-300 hover:bg-slate-700"
                    >
                      Bersihkan
                    </button>
                  </div>
                </div>
                {debugLogs.length === 0 ? (
                  <p className="text-slate-400">Belum ada log aktivitas QRIS.</p>
                ) : (
                  <div className="max-h-40 space-y-1 overflow-y-auto font-mono">
                    {debugLogs.map((l, idx) => (
                      <div key={`${l.ts}-${idx}`} className="break-all leading-snug">
                        <span className="text-slate-400">[{l.ts}]</span>{' '}
                        <span className="font-bold text-amber-300">{l.event}</span>: {l.detail}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
      )}

      <BarcodeScannerModal
        open={scannerOpen}
        title="Scan QRIS Statis Toko"
        onClose={() => setScannerOpen(false)}
        onDetected={(code) => {
          setScannerOpen(false);
          applyAndSavePayload(code, uniqueDiscountEnabled);
        }}
      />
    </div>
  );
}
