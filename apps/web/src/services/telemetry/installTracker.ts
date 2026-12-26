/**
 * Engine Pemantau Instalasi & Optimisasi Sales GO PoS (Offline-First & Zero-Blocking).
 *
 * Mengirim heartbeat ringan ke VPS Control Plane (`/v1/telemetry/ping`) maksimal 1x per 24 jam
 * (atau segera saat install pertama, ganti versi, atau profil toko diperbarui).
 *
 * TIDAK pernah mengirim detail struk, harga modal (HPP), nominal omzet, atau data pelanggan.
 */
import {
  getOrCreateLocalDeviceId,
  LICENSE_API_BASE_URL,
  loadCachedLicenseBundle,
} from '../license/licenseClient';
import { posApi } from '../transport';
import { CURRENT_APP_VERSION } from '../updater/appUpdater';

const TELEMETRY_STATE_KEY = 'gopos_install_telemetry_state_v1';
const HEARTBEAT_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 jam
const PING_TIMEOUT_MS = 4_000;

export interface TelemetryPingPayload {
  install_id: string;
  platform: 'android' | 'windows' | 'web';
  channel: 'production' | 'experimental';
  app_version: string;
  os_info: string;
  store_name: string;
  store_phone: string;
  store_address: string;
  license_tier: string;
  license_state: string;
  product_count: number;
  tx_count_30d: number;
}

interface StoredTelemetryState {
  last_ping_ms: number;
  fingerprint: string;
}

function detectPlatform(): { platform: 'android' | 'windows' | 'web'; os_info: string } {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  if (/android/i.test(ua)) {
    const m = ua.match(/Android\s([\d.]+)/i);
    return { platform: 'android', os_info: m ? `Android ${m[1]}` : 'Android' };
  }
  if (/windows/i.test(ua)) {
    return { platform: 'windows', os_info: 'Windows' };
  }
  return { platform: 'web', os_info: 'Web' };
}

function detectChannel(): 'production' | 'experimental' {
  const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const raw = (metaEnv?.VITE_APP_CHANNEL || '').trim().toLowerCase();
  if (raw === 'experimental' || raw === 'exp') return 'experimental';
  return 'production';
}

function readStoredState(): StoredTelemetryState | null {
  try {
    const raw = window.localStorage.getItem(TELEMETRY_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredTelemetryState>;
    if (typeof parsed.last_ping_ms === 'number' && typeof parsed.fingerprint === 'string') {
      return { last_ping_ms: parsed.last_ping_ms, fingerprint: parsed.fingerprint };
    }
    return null;
  } catch {
    return null;
  }
}

function writeStoredState(state: StoredTelemetryState): void {
  try {
    window.localStorage.setItem(TELEMETRY_STATE_KEY, JSON.stringify(state));
  } catch {
    // Abaikan quota error
  }
}

function buildPayloadFingerprint(p: TelemetryPingPayload): string {
  return [
    p.app_version,
    p.channel,
    p.store_name,
    p.store_phone,
    p.store_address,
    p.license_tier,
    p.license_state,
    p.product_count > 0 ? 'has_prod' : 'no_prod',
    p.tx_count_30d >= 5 ? 'active_tx' : String(p.tx_count_30d),
  ].join('|');
}

export async function collectInstallTelemetryPayload(includeStoreData: boolean): Promise<TelemetryPingPayload> {
  const { platform, os_info } = detectPlatform();
  const channel = detectChannel();
  const cachedLic = loadCachedLicenseBundle();

  let store_name = '';
  let store_phone = '';
  let store_address = '';
  let product_count = 0;
  let tx_count_30d = 0;

  if (includeStoreData) {
    try {
      const summary = await posApi.getDashboardSummary();
      store_name = summary.store?.name?.trim() || '';
      store_phone = summary.store?.phone?.trim() || '';
      store_address = summary.store?.address?.trim() || '';
    } catch {
      // Belum login atau offline local DB belum siap
    }

    try {
      const products = await posApi.listProducts({});
      product_count = Array.isArray(products) ? products.length : 0;
    } catch {
      // Abaikan jika role belum punya akses
    }

    try {
      const d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const dateFrom = d.toISOString().slice(0, 10);
      const txs = await posApi.listTransactions({ date_from: dateFrom, limit: 500 });
      tx_count_30d = Array.isArray(txs) ? txs.length : 0;
    } catch {
      // Abaikan jika role belum punya akses
    }
  }

  return {
    install_id: getOrCreateLocalDeviceId(),
    platform,
    channel,
    app_version: CURRENT_APP_VERSION,
    os_info,
    store_name,
    store_phone,
    store_address,
    license_tier: cachedLic?.license?.tier || 'unlinked',
    license_state: cachedLic?.license?.state || 'UNLINKED',
    product_count,
    tx_count_30d,
  };
}

/**
 * Mengirim heartbeat instalasi secara asinkron, ter-throttle 24 jam (atau segera bila
 * profil toko / versi berubah), dan 100% aman saat offline.
 */
export async function reportAppInstallHeartbeat(options?: {
  includeStoreData?: boolean;
  force?: boolean;
  nowMs?: number;
  endpointUrl?: string;
}): Promise<boolean> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;

  const nowMs = options?.nowMs ?? Date.now();
  const payload = await collectInstallTelemetryPayload(Boolean(options?.includeStoreData));
  const fingerprint = buildPayloadFingerprint(payload);
  const prev = readStoredState();

  if (
    !options?.force &&
    prev &&
    prev.fingerprint === fingerprint &&
    nowMs - prev.last_ping_ms < HEARTBEAT_INTERVAL_MS
  ) {
    return false;
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), PING_TIMEOUT_MS) : null;

  try {
    const url = options?.endpointUrl || `${LICENSE_API_BASE_URL}/telemetry/ping`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller?.signal,
    });
    if (!res.ok) return false;
    writeStoredState({ last_ping_ms: nowMs, fingerprint });
    return true;
  } catch {
    // Silent fail: tidak pernah mengganggu operasional kasir offline
    return false;
  } finally {
    if (timer !== null) globalThis.clearTimeout(timer);
  }
}
