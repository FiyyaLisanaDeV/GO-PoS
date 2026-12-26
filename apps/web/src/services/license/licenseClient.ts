/**
 * Client SaaS Licensing untuk GO PoS (terhubung ke VPS License Control Plane `https://exp.fiyya.cloud/v1`).
 *
 * Mendukung:
 * - Trial 14 hari + Langganan Monthly / Annual (Pro & Bisnis)
 * - Offline-First Ed25519 Lease (14 hari saat TRIAL / ACTIVE)
 * - STRICT ONLINE-ONLY Grace Period (7 hari, wajib Online Grace Token TTL 30 menit)
 * - Read-Only Soft-Lock (patuh UU PDP: laporan, Excel, dan backup tetap terbuka)
 * - Pembuatan Invoice Billing dengan Unique Discount Validation (-Rp 1..-Rp 499, 0% surcharge)
 */

export type SubscriptionTier =
  | 'trial'
  | 'test_sandbox'
  | 'pro_monthly'
  | 'pro_annual'
  | 'bisnis_monthly'
  | 'bisnis_annual';

export type LicenseState = 'TRIAL' | 'ACTIVE' | 'GRACE_PERIOD' | 'READ_ONLY' | 'REVOKED';

export type EffectiveAccessMode =
  | 'FULL_OFFLINE'
  | 'GRACE_ONLINE_ACTIVE'
  | 'GRACE_REQUIRES_ONLINE'
  | 'READ_ONLY_SOFT_LOCK'
  | 'REVOKED';

export interface LicenseLeasePayload {
  license_id: string;
  tenant_id: string;
  store_name: string;
  device_id: string;
  tier: SubscriptionTier;
  state: LicenseState;
  issued_at_unix: number;
  lease_expires_at_unix: number;
  subscription_ends_at_unix: number;
  grace_ends_at_unix: number;
  server_time_unix: number;
  max_devices: number;
}

export interface SignedBundle {
  payload_b64: string;
  signature_b64: string;
}

export interface EffectiveLicenseAccess {
  mode: EffectiveAccessMode;
  can_transact: boolean;
  offline_allowed: boolean;
  can_view_reports_and_export: boolean;
  message: string;
}

export interface LicenseRefreshResponse {
  license: LicenseLeasePayload;
  signed_lease: SignedBundle;
  signed_grace_token: SignedBundle | null;
  access: EffectiveLicenseAccess;
  public_key_b64: string;
}

export interface BillingInvoiceRecord {
  invoice_id: string;
  license_id: string;
  tenant_id: string;
  store_name: string;
  tier: SubscriptionTier;
  base_amount_idr: number;
  unique_discount_idr: number;
  payable_amount_idr: number;
  qris_payload: string | null;
  status: 'PENDING' | 'PAID' | 'EXPIRED';
  created_at_unix: number;
  expires_at_unix: number;
  paid_at_unix: number | null;
  approved_by: string | null;
}

const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
export const LICENSE_API_BASE_URL: string =
  metaEnv?.VITE_LICENSE_API_URL?.trim() || 'https://exp.fiyya.cloud/v1';

const LICENSE_CACHE_KEY = 'gopos_license_lease_bundle_v1';
const GRACE_TOKEN_TTL_SECS = 30 * 60;

export function saveCachedLicenseBundle(bundle: LicenseRefreshResponse): void {
  try {
    window.localStorage.setItem(LICENSE_CACHE_KEY, JSON.stringify(bundle));
  } catch {
    // ignore storage quota errors
  }
}

export function loadCachedLicenseBundle(): LicenseRefreshResponse | null {
  try {
    const raw = window.localStorage.getItem(LICENSE_CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as LicenseRefreshResponse;
  } catch {
    return null;
  }
}

/**
 * Evaluasi hak akses lokal secara ketat (mirror dari `pos_core::license::evaluate_effective_access`):
 * - `TRIAL` / `ACTIVE` dalam masa `lease_expires_at_unix` -> Offline-First (`FULL_OFFLINE`).
 * - `GRACE_PERIOD` -> **STRICT ONLINE-ONLY**: transaksi hanya diizinkan jika memiliki
 *   `signed_grace_token` yang belum kadaluarsa (TTL 30 menit).
 * - Lewat `grace_ends_at_unix` / `READ_ONLY` -> `READ_ONLY_SOFT_LOCK` (laporan & ekspor tetap bisa).
 */
export function evaluateCachedLicenseAccess(
  bundle: LicenseRefreshResponse | null,
  nowUnix: number = Math.floor(Date.now() / 1000),
): EffectiveLicenseAccess {
  if (!bundle) {
    return {
      mode: 'FULL_OFFLINE',
      can_transact: true,
      offline_allowed: true,
      can_view_reports_and_export: true,
      message: 'Mode lokal belum ditautkan ke server lisensi.',
    };
  }

  const lic = bundle.license;
  if (lic.state === 'REVOKED') {
    return {
      mode: 'REVOKED',
      can_transact: false,
      offline_allowed: false,
      can_view_reports_and_export: true,
      message: 'Lisensi perangkat ini telah dicabut. Hubungi admin.',
    };
  }

  if (lic.state === 'READ_ONLY' || nowUnix > lic.grace_ends_at_unix) {
    return {
      mode: 'READ_ONLY_SOFT_LOCK',
      can_transact: false,
      offline_allowed: false,
      can_view_reports_and_export: true,
      message:
        'Masa langganan & tenggang telah berakhir (Mode Baca-Saja). Laporan, Excel, dan Backup tetap dapat diakses.',
    };
  }

  const inGrace = lic.state === 'GRACE_PERIOD' || nowUnix > lic.subscription_ends_at_unix;
  if (inGrace) {
    if (bundle.signed_grace_token?.payload_b64) {
      try {
        const decoded = JSON.parse(atob(bundle.signed_grace_token.payload_b64)) as {
          license_id: string;
          device_id: string;
          issued_at_unix: number;
          expires_at_unix: number;
        };
        const idMatch = decoded.license_id === lic.license_id && decoded.device_id === lic.device_id;
        const ttlOk =
          decoded.expires_at_unix >= nowUnix &&
          decoded.expires_at_unix - decoded.issued_at_unix <= GRACE_TOKEN_TTL_SECS + 60;
        if (idMatch && ttlOk) {
          return {
            mode: 'GRACE_ONLINE_ACTIVE',
            can_transact: true,
            offline_allowed: false,
            can_view_reports_and_export: true,
            message: 'Masa tenggang aktif (Wajib Online). Segera perpanjang langganan Anda.',
          };
        }
      } catch {
        // token rusak -> anggap tidak valid
      }
    }
    return {
      mode: 'GRACE_REQUIRES_ONLINE',
      can_transact: false,
      offline_allowed: false,
      can_view_reports_and_export: true,
      message:
        'Masa tenggang wajib koneksi internet untuk memperbarui sesi verifikasi (30 menit).',
    };
  }

  if (nowUnix <= lic.lease_expires_at_unix) {
    return {
      mode: 'FULL_OFFLINE',
      can_transact: true,
      offline_allowed: true,
      can_view_reports_and_export: true,
      message: 'Lisensi aktif (Offline-First siap digunakan).',
    };
  }

  return {
    mode: 'GRACE_REQUIRES_ONLINE',
    can_transact: false,
    offline_allowed: false,
    can_view_reports_and_export: true,
    message: 'Lease offline 14 hari perlu disegarkan. Hubungkan internet sebentar.',
  };
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${LICENSE_API_BASE_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `HTTP ${res.status}`);
  }
  return data as T;
}

export async function startDeviceTrial(input: {
  tenant_id: string;
  store_name: string;
  device_id: string;
}): Promise<LicenseRefreshResponse> {
  const bundle = await postJson<LicenseRefreshResponse>('/licenses/trial', input);
  saveCachedLicenseBundle(bundle);
  return bundle;
}

export async function refreshDeviceLicenseLease(deviceId: string): Promise<LicenseRefreshResponse> {
  const bundle = await postJson<LicenseRefreshResponse>('/licenses/lease/refresh', {
    device_id: deviceId,
  });
  saveCachedLicenseBundle(bundle);
  return bundle;
}

export async function createSubscriptionInvoice(input: {
  device_id: string;
  tier: Exclude<SubscriptionTier, 'trial'>;
}): Promise<BillingInvoiceRecord> {
  return postJson<BillingInvoiceRecord>('/billing/invoices', input);
}

export async function getSubscriptionInvoice(invoiceId: string): Promise<BillingInvoiceRecord> {
  const res = await fetch(`${LICENSE_API_BASE_URL}/billing/invoices/${encodeURIComponent(invoiceId)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `HTTP ${res.status}`);
  }
  return data as BillingInvoiceRecord;
}

const LOCAL_DEVICE_ID_KEY = 'gopos_license_device_id_v1';
const LEGACY_DEVICE_ID_KEY = 'gopos_legacy_device_id_v1';

interface AndroidHardwareBridge {
  getHardwareDeviceId?: () => string;
}

export function getLegacyDeviceId(): string | null {
  try {
    return window.localStorage.getItem(LEGACY_DEVICE_ID_KEY);
  } catch {
    return null;
  }
}

export function clearLegacyDeviceId(): void {
  try {
    window.localStorage.removeItem(LEGACY_DEVICE_ID_KEY);
  } catch {
    // ignore
  }
}

export function getOrCreateLocalDeviceId(): string {
  try {
    const bridge = (window as unknown as { AriscaNative?: AndroidHardwareBridge }).AriscaNative;
    const hwId = bridge?.getHardwareDeviceId?.()?.trim();
    const existing = window.localStorage.getItem(LOCAL_DEVICE_ID_KEY)?.trim() || '';

    if (hwId && hwId.startsWith('hw_')) {
      if (existing && existing !== hwId && !existing.startsWith('hw_')) {
        window.localStorage.setItem(LEGACY_DEVICE_ID_KEY, existing);
      }
      if (existing !== hwId) {
        window.localStorage.setItem(LOCAL_DEVICE_ID_KEY, hwId);
      }
      return hwId;
    }

    if (existing) return existing;
    const generated = `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(LOCAL_DEVICE_ID_KEY, generated);
    return generated;
  } catch {
    return 'dev_local_fallback';
  }
}

export async function migrateDeviceLicense(input: {
  session_token: string;
  old_device_id: string;
  new_device_id: string;
}): Promise<LicenseRefreshResponse> {
  const res = await fetch(`${LICENSE_API_BASE_URL}/licenses/migrate-device`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${input.session_token}`,
    },
    body: JSON.stringify({
      old_device_id: input.old_device_id,
      new_device_id: input.new_device_id,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `HTTP ${res.status}`);
  }
  const bundle = data as LicenseRefreshResponse;
  saveCachedLicenseBundle(bundle);
  clearLegacyDeviceId();
  return bundle;
}
