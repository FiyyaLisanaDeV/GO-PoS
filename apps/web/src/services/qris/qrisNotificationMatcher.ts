/**
 * Parser & Auto-Matcher Notifikasi Pembayaran QRIS Merchant (Android NotificationListenerService).
 *
 * Anti-spoofing: hanya menerima package aplikasi QRIS merchant resmi yang terverifikasi,
 * memfilter kata negatif (penarikan/promo/gagal), mengekstrak nominal Rupiah dengan presisi,
 * dan mencegah replay notifikasi yang sudah pernah dipakai transaksi sebelumnya.
 */

export interface MerchantQrisAppInfo {
  package_name: string;
  label: string;
  default_enabled: boolean;
}

export const MERCHANT_QRIS_APPS: MerchantQrisAppInfo[] = [
  { package_name: 'com.gojek.gopaymerchant', label: 'GoPay Merchant (QRIS)', default_enabled: true },
  { package_name: 'com.gojek.resto', label: 'GoFood Merchant (ex-GoBiz)', default_enabled: true },
  { package_name: 'com.shopeepay.merchant.id', label: 'Shopee Partner / Merchant', default_enabled: true },
  { package_name: 'id.bmri.livinmerchant', label: "Livin' Merchant (Mandiri)", default_enabled: true },
  { package_name: 'id.co.bri.merchant', label: 'BRImerchant', default_enabled: true },
  { package_name: 'id.dana', label: 'DANA / DANA Bisnis', default_enabled: true },
  { package_name: 'com.bca.merchant', label: 'Merchant BCA', default_enabled: true },
];

export interface RawMerchantNotification {
  id: string;
  package_name: string;
  title: string;
  text: string;
  big_text?: string;
  sub_text?: string;
  post_time: number;
}

export interface ParsedMerchantNotification {
  raw: RawMerchantNotification;
  app_label: string;
  combined_text: string;
  is_whitelisted: boolean;
  is_payment_received: boolean;
  reject_reason: string | null;
  amount_idr: number | null;
}

export type QrisAutoConfirmMode = 'auto_save_2s' | 'confirm_1tap';

export interface QrisNotificationSettings {
  enabled: boolean;
  mode: QrisAutoConfirmMode;
  enabled_packages: string[];
}

export interface QrisActiveSession {
  expected_payable_amount: number;
  started_at_ms: number;
  expires_at_ms: number;
  enabled_packages: string[];
}

interface AndroidNotificationBridge {
  isNotificationListenerEnabled?: () => boolean;
  getNotificationListenerHealthJson?: () => string;
  openNotificationListenerSettings?: () => string;
  openAppInfoSettings?: () => string;
  getRecentQrisNotificationsJson?: () => string;
}

export type NotificationListenerStage =
  | 'NOT_ANDROID'
  | 'PERMISSION_MISSING'
  | 'ENABLED_NOT_BOUND'
  | 'CONNECTED_LISTENING';

export interface AndroidNotificationHealth {
  stage: NotificationListenerStage;
  permission_granted: boolean;
  service_connected: boolean;
  captured_count: number;
  last_captured_at: number;
  package_name: string | null;
}

const NOTIF_SETTINGS_PREFIX = 'gopos_qris_notif_settings_v1_';
const CONSUMED_IDS_KEY = 'gopos_qris_consumed_notif_ids_v1';
const SIMULATED_BUFFER_KEY = 'gopos_qris_simulated_notifs_v1';

const NEGATIVE_KEYWORDS = [
  'gagal',
  'failed',
  'batal',
  'dibatalkan',
  'cancelled',
  'canceled',
  'expired',
  'kadaluarsa',
  'kedaluwarsa',
  'promo',
  'cashback',
  'voucher',
  'diskon promo',
  'pencairan',
  'penarikan',
  'tarik dana',
  'tarik saldo',
  'withdraw',
  'payout',
  'settlement dicairkan',
  'refund',
  'pengembalian dana',
  'otp',
  'kode verifikasi',
  'pinjaman',
];

const POSITIVE_KEYWORDS = [
  'diterima',
  'terima pembayaran',
  'menerima pembayaran',
  'menerima rp',
  'masuk',
  'pembayaran berhasil',
  'transaksi berhasil',
  'berhasil diterima',
  'pembayaran qris',
  'pembayaran sebesar',
  'received',
  'payment received',
  'paid',
  'sukses',
];

export function getMerchantAppLabel(packageName: string): string {
  const found = MERCHANT_QRIS_APPS.find((a) => a.package_name === packageName);
  return found ? found.label : packageName;
}

export function isOfficialMerchantPackage(packageName: string): boolean {
  return MERCHANT_QRIS_APPS.some((a) => a.package_name === packageName);
}

/**
 * Mengekstrak nominal Rupiah integer dari teks notifikasi Indonesia.
 * Mendukung: `Rp49.957`, `Rp 49.957`, `Rp 49.957,00`, `Rp49,957.00`, `IDR 1.250.000`.
 */
export function extractRupiahAmountFromText(text: string): number | null {
  if (!text) return null;

  // Prioritas 1: nominal dengan prefix mata uang (Rp / IDR)
  const currencyRegex = /(?:rp\.?|idr)\s*([0-9]{1,3}(?:[.,][0-9]{3})+|[0-9]{1,8})(?:([.,])([0-9]{2}))?(?!\d)/gi;
  let match: RegExpExecArray | null;
  while ((match = currencyRegex.exec(text)) !== null) {
    const rawIntPart = match[1];
    const digitsOnly = rawIntPart.replace(/[.,]/g, '');
    const parsed = Number.parseInt(digitsOnly, 10);
    if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 10_000_000) {
      return parsed;
    }
  }

  return null;
}

export function parseMerchantPaymentNotification(
  raw: RawMerchantNotification,
): ParsedMerchantNotification {
  const appLabel = getMerchantAppLabel(raw.package_name);
  const isWhitelisted = isOfficialMerchantPackage(raw.package_name);
  const parts = [raw.title, raw.big_text || raw.text, raw.sub_text]
    .map((s) => (s ?? '').trim())
    .filter(Boolean);
  // Deduplikasi bila title & text mirip atau big_text sudah memuat text
  const combinedText = Array.from(new Set(parts)).join(' — ');
  const lower = combinedText.toLowerCase();

  if (!isWhitelisted) {
    return {
      raw,
      app_label: appLabel,
      combined_text: combinedText,
      is_whitelisted: false,
      is_payment_received: false,
      reject_reason: 'Aplikasi tidak ada di whitelist merchant QRIS resmi',
      amount_idr: null,
    };
  }

  const hitNegative = NEGATIVE_KEYWORDS.find((kw) => lower.includes(kw));
  if (hitNegative) {
    return {
      raw,
      app_label: appLabel,
      combined_text: combinedText,
      is_whitelisted: true,
      is_payment_received: false,
      reject_reason: `Diabaikan (kata kunci non-pembayaran: "${hitNegative}")`,
      amount_idr: extractRupiahAmountFromText(combinedText),
    };
  }

  const amount = extractRupiahAmountFromText(combinedText);
  if (amount === null) {
    return {
      raw,
      app_label: appLabel,
      combined_text: combinedText,
      is_whitelisted: true,
      is_payment_received: false,
      reject_reason: 'Nominal Rupiah tidak ditemukan pada notifikasi',
      amount_idr: null,
    };
  }

  const hasPositive = POSITIVE_KEYWORDS.some((kw) => lower.includes(kw));
  if (!hasPositive) {
    return {
      raw,
      app_label: appLabel,
      combined_text: combinedText,
      is_whitelisted: true,
      is_payment_received: false,
      reject_reason: 'Bukan notifikasi konfirmasi pembayaran masuk',
      amount_idr: amount,
    };
  }

  return {
    raw,
    app_label: appLabel,
    combined_text: combinedText,
    is_whitelisted: true,
    is_payment_received: true,
    reject_reason: null,
    amount_idr: amount,
  };
}

export function matchNotificationToSession(
  parsed: ParsedMerchantNotification,
  session: QrisActiveSession,
  consumedIds: Set<string>,
): boolean {
  if (!parsed.is_whitelisted || !parsed.is_payment_received || parsed.amount_idr === null) {
    return false;
  }
  if (!session.enabled_packages.includes(parsed.raw.package_name)) {
    return false;
  }
  if (consumedIds.has(parsed.raw.id)) {
    return false;
  }
  // Toleransi jitter jam 5 detik sebelum modal dibuka
  if (parsed.raw.post_time < session.started_at_ms - 5_000) {
    return false;
  }
  if (parsed.raw.post_time > session.expires_at_ms + 5_000) {
    return false;
  }
  return parsed.amount_idr === Math.round(session.expected_payable_amount);
}

// ── Penyimpanan Pengaturan & Anti-Replay IDs ──

export function loadQrisNotificationSettings(storeId: string): QrisNotificationSettings {
  const defaultPkgs = MERCHANT_QRIS_APPS.filter((a) => a.default_enabled).map((a) => a.package_name);
  try {
    const raw = window.localStorage.getItem(`${NOTIF_SETTINGS_PREFIX}${storeId}`);
    if (!raw) {
      return { enabled: true, mode: 'auto_save_2s', enabled_packages: defaultPkgs };
    }
    const parsed = JSON.parse(raw) as Partial<QrisNotificationSettings>;
    return {
      enabled: parsed.enabled !== false,
      mode: parsed.mode === 'confirm_1tap' ? 'confirm_1tap' : 'auto_save_2s',
      enabled_packages:
        Array.isArray(parsed.enabled_packages) && parsed.enabled_packages.length > 0
          ? parsed.enabled_packages
          : defaultPkgs,
    };
  } catch {
    return { enabled: true, mode: 'auto_save_2s', enabled_packages: defaultPkgs };
  }
}

export function saveQrisNotificationSettings(
  storeId: string,
  settings: QrisNotificationSettings,
): void {
  try {
    window.localStorage.setItem(`${NOTIF_SETTINGS_PREFIX}${storeId}`, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

export function getConsumedNotificationIds(): Set<string> {
  try {
    const raw = window.localStorage.getItem(CONSUMED_IDS_KEY);
    if (!raw) return new Set();
    return new Set(JSON.parse(raw) as string[]);
  } catch {
    return new Set();
  }
}

export function markNotificationConsumed(id: string): void {
  try {
    const existing = Array.from(getConsumedNotificationIds());
    if (!existing.includes(id)) {
      existing.push(id);
    }
    window.localStorage.setItem(CONSUMED_IDS_KEY, JSON.stringify(existing.slice(-200)));
  } catch {
    // ignore
  }
}

// ── Android Native Bridge & Event Subscription ──

export function getAndroidNotificationBridge(): AndroidNotificationBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { AriscaNative?: AndroidNotificationBridge }).AriscaNative;
  if (!bridge || typeof bridge.isNotificationListenerEnabled !== 'function') return null;
  return bridge;
}

export function isAndroidNotificationAccessGranted(): boolean {
  const bridge = getAndroidNotificationBridge();
  if (!bridge?.isNotificationListenerEnabled) return false;
  try {
    return Boolean(bridge.isNotificationListenerEnabled());
  } catch {
    return false;
  }
}

export function getAndroidNotificationHealth(): AndroidNotificationHealth {
  const bridge = getAndroidNotificationBridge();
  if (!bridge) {
    return {
      stage: 'NOT_ANDROID',
      permission_granted: false,
      service_connected: false,
      captured_count: 0,
      last_captured_at: 0,
      package_name: null,
    };
  }
  if (typeof bridge.getNotificationListenerHealthJson === 'function') {
    try {
      const parsed = JSON.parse(bridge.getNotificationListenerHealthJson()) as {
        permission_granted?: boolean;
        service_connected?: boolean;
        captured_count?: number;
        last_captured_at?: number;
        package_name?: string;
      };
      const granted = Boolean(parsed.permission_granted);
      const connected = Boolean(parsed.service_connected);
      const stage: NotificationListenerStage = !granted
        ? 'PERMISSION_MISSING'
        : connected
          ? 'CONNECTED_LISTENING'
          : 'ENABLED_NOT_BOUND';
      return {
        stage,
        permission_granted: granted,
        service_connected: connected,
        captured_count: Number(parsed.captured_count ?? 0),
        last_captured_at: Number(parsed.last_captured_at ?? 0),
        package_name: parsed.package_name ?? null,
      };
    } catch {
      // fallback ke isNotificationListenerEnabled
    }
  }
  const granted = isAndroidNotificationAccessGranted();
  return {
    stage: granted ? 'CONNECTED_LISTENING' : 'PERMISSION_MISSING',
    permission_granted: granted,
    service_connected: granted,
    captured_count: 0,
    last_captured_at: 0,
    package_name: null,
  };
}

export function openAndroidNotificationAccessSettings(): boolean {
  const bridge = getAndroidNotificationBridge();
  if (!bridge?.openNotificationListenerSettings) return false;
  return bridge.openNotificationListenerSettings() === 'opened';
}

export function openAndroidAppInfoSettings(): boolean {
  const bridge = getAndroidNotificationBridge();
  if (!bridge?.openAppInfoSettings) return false;
  return bridge.openAppInfoSettings() === 'opened';
}

export function readRecentMerchantNotifications(): RawMerchantNotification[] {
  const combined: RawMerchantNotification[] = [];
  const bridge = getAndroidNotificationBridge();
  if (bridge?.getRecentQrisNotificationsJson) {
    try {
      const parsed = JSON.parse(bridge.getRecentQrisNotificationsJson()) as RawMerchantNotification[];
      if (Array.isArray(parsed)) combined.push(...parsed);
    } catch {
      // ignore malformed JSON
    }
  }
  try {
    const simRaw = window.localStorage.getItem(SIMULATED_BUFFER_KEY);
    if (simRaw) {
      const sim = JSON.parse(simRaw) as RawMerchantNotification[];
      if (Array.isArray(sim)) combined.push(...sim);
    }
  } catch {
    // ignore
  }
  // Urutkan terbaru dulu, deduplikasi by id
  const seen = new Set<string>();
  return combined
    .sort((a, b) => b.post_time - a.post_time)
    .filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    })
    .slice(0, 25);
}

export function subscribeQrisNotifications(
  onNotification: (notif: RawMerchantNotification) => void,
): () => void {
  const handler = (ev: Event) => {
    const custom = ev as CustomEvent<RawMerchantNotification>;
    if (custom.detail && typeof custom.detail.package_name === 'string') {
      onNotification(custom.detail);
    }
  };
  window.addEventListener('arisca:qris-notification', handler);
  return () => window.removeEventListener('arisca:qris-notification', handler);
}

/**
 * Mengirim simulasi notifikasi GoPay Merchant untuk testing UI & parser tanpa transaksi uang asli.
 */
export function dispatchSimulatedQrisNotification(amountIdr: number): RawMerchantNotification {
  const formatted = Math.round(amountIdr).toLocaleString('id-ID');
  const now = Date.now();
  const notif: RawMerchantNotification = {
    id: `sim:com.gojek.gopaymerchant:${now}`,
    package_name: 'com.gojek.gopaymerchant',
    title: 'Pembayaran QRIS diterima',
    text: `Kamu menerima pembayaran sebesar Rp${formatted} lewat QRIS.`,
    big_text: `Kamu menerima pembayaran sebesar Rp${formatted} lewat QRIS. Saldo GoPay Merchant bertambah otomatis.`,
    post_time: now,
  };
  try {
    const raw = window.localStorage.getItem(SIMULATED_BUFFER_KEY);
    const prev: RawMerchantNotification[] = raw ? JSON.parse(raw) : [];
    prev.unshift(notif);
    window.localStorage.setItem(SIMULATED_BUFFER_KEY, JSON.stringify(prev.slice(0, 10)));
  } catch {
    // ignore
  }
  window.dispatchEvent(new CustomEvent('arisca:qris-notification', { detail: notif }));
  return notif;
}

// ── Log Capture Diagnostik QRIS & Notifikasi (Maks 50 entri, persisten di localStorage) ──

export interface QrisDebugLogEntry {
  ts: string;
  event: string;
  detail: string;
}

const QRIS_DEBUG_LOG_KEY = 'gopos_qris_debug_logs_v1';

export function appendQrisDebugLog(event: string, detail: string): void {
  try {
    const raw = window.localStorage.getItem(QRIS_DEBUG_LOG_KEY);
    const prev: QrisDebugLogEntry[] = raw ? JSON.parse(raw) : [];
    prev.unshift({
      ts: new Date().toLocaleTimeString('id-ID', { hour12: false }),
      event,
      detail,
    });
    window.localStorage.setItem(QRIS_DEBUG_LOG_KEY, JSON.stringify(prev.slice(0, 50)));
  } catch {
    // ignore storage errors
  }
}

export function readQrisDebugLogs(): QrisDebugLogEntry[] {
  try {
    const raw = window.localStorage.getItem(QRIS_DEBUG_LOG_KEY);
    return raw ? (JSON.parse(raw) as QrisDebugLogEntry[]) : [];
  } catch {
    return [];
  }
}

export function clearQrisDebugLogs(): void {
  try {
    window.localStorage.removeItem(QRIS_DEBUG_LOG_KEY);
  } catch {
    // ignore
  }
}
