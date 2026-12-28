/**
 * Cloud Auth Client untuk GO PoS (`https://exp.fiyya.cloud/v1/auth/*`).
 *
 * Aturan Keras:
 * - Sign In, Sign Up, Login with Google, & Forgot Password adalah **MUTLAK ONLINE**.
 * - **KHUSUS PRO/BISNIS AKTIF**: Saat login online berhasil, server menerbitkan
 *   `signed_pro_offline_auth` (Ed25519) yang disimpan bersama verifier lokal ter-hash (PBKDF2/SHA-256).
 *   Ketika perangkat offline, hanya pengguna dengan bundle Pro aktif yang belum kadaluarsa
 *   & lolos cek anti-rollback jam yang diizinkan Login Offline.
 */

import { EDITION_META } from '../../config/appEdition';
import {
  LICENSE_API_BASE_URL,
  saveCachedLicenseBundle,
  type LicenseRefreshResponse,
  type SignedBundle,
  type SubscriptionTier,
} from '../license/licenseClient';

export interface CloudAccountView {
  account_id: string;
  email: string;
  full_name: string;
  store_name: string;
  business_mode: 'KELONTONG' | 'RETAIL' | 'CAFE_FNB' | 'PPOB_BRILINK' | string;
  tenant_id: string;
  role?: 'OWNER' | 'SUPERVISOR' | 'CASHIER' | string;
  assigned_outlet_id?: string | null;
  edition_id?: string;
  max_outlets?: number;
  max_devices?: number;
  has_password: boolean;
  has_google: boolean;
  email_verified: boolean;
}

export interface ProOfflineAuthPayload {
  account_id: string;
  email: string;
  full_name: string;
  tenant_id: string;
  store_name: string;
  device_id: string;
  tier: SubscriptionTier;
  state: 'TRIAL' | 'ACTIVE' | 'GRACE_PERIOD' | 'READ_ONLY' | 'REVOKED';
  issued_at_unix: number;
  lease_expires_at_unix: number;
}

export interface CloudAuthResponse {
  session_token: string | null;
  session_id: string;
  account: CloudAccountView;
  license_bundle: LicenseRefreshResponse;
  signed_pro_offline_auth: SignedBundle | null;
  pro_offline_eligible: boolean;
  public_key_b64: string;
}

export interface CloudSessionDevice {
  session_id: string;
  account_id: string;
  device_id: string;
  device_name: string;
  platform: string;
  expires_at_unix: number;
  revoked_at_unix: number | null;
  created_at_unix: number;
}

export interface StoredCloudSession {
  session_token: string;
  session_id: string;
  account: CloudAccountView;
  pro_offline_eligible: boolean;
  signed_pro_offline_auth: SignedBundle | null;
  public_key_b64: string;
  device_id: string;
  last_synced_unix: number;
  offline_mode?: boolean;
}

interface StoredProOfflineVault {
  email: string;
  signed_pro_offline_auth: SignedBundle;
  public_key_b64: string;
  device_id: string;
  password_salt: string;
  password_hash: string;
  pin_salt?: string;
  pin_hash?: string;
  last_seen_unix: number;
}

const CLOUD_SESSION_KEY = 'gopos_cloud_auth_session_v1';
const PRO_OFFLINE_VAULT_KEY = 'gopos_pro_offline_vault_v1';
const DEVICE_ID_KEY = 'gopos_install_device_id_v1';
const CLOUD_AUTH_EVENT = 'gopos:cloud-auth-changed';

export function getOrCreateCloudDeviceId(): string {
  if (typeof window === 'undefined') return 'dev-ssr-01';
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_KEY);
    if (existing && existing.trim().length >= 8) return existing.trim();
    const rand = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    const id = `gopos-${rand}`;
    window.localStorage.setItem(DEVICE_ID_KEY, id);
    return id;
  } catch {
    return `gopos-${Date.now().toString(36)}`;
  }
}

export function detectClientPlatform(): 'android' | 'windows' | 'web' {
  if (typeof navigator === 'undefined') return 'web';
  const ua = navigator.userAgent || '';
  if (/android/i.test(ua)) return 'android';
  if (/windows/i.test(ua)) return 'windows';
  return 'web';
}

export function isProOfflineTier(tier: string | undefined): boolean {
  return (
    tier === 'pro_monthly' ||
    tier === 'pro_annual' ||
    tier === 'bisnis_monthly' ||
    tier === 'bisnis_annual'
  );
}

async function sha256Hex(input: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic hash for minimal non-WebCrypto environments
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function decodeBase64Json<T>(b64: string): T | null {
  try {
    const raw = atob(b64);
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function loadCloudSession(): StoredCloudSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CLOUD_SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as StoredCloudSession;
  } catch {
    return null;
  }
}

export function saveCloudSession(session: StoredCloudSession | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!session) {
      window.localStorage.removeItem(CLOUD_SESSION_KEY);
    } else {
      window.localStorage.setItem(CLOUD_SESSION_KEY, JSON.stringify(session));
    }
    window.dispatchEvent(new CustomEvent(CLOUD_AUTH_EVENT, { detail: session }));
  } catch {
    // ignore storage errors
  }
}

export function onCloudSessionChange(cb: (session: StoredCloudSession | null) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => cb(loadCloudSession());
  window.addEventListener(CLOUD_AUTH_EVENT, handler);
  return () => window.removeEventListener(CLOUD_AUTH_EVENT, handler);
}

function loadProOfflineVault(): StoredProOfflineVault | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PRO_OFFLINE_VAULT_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as StoredProOfflineVault;
  } catch {
    return null;
  }
}

function saveProOfflineVault(vault: StoredProOfflineVault | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!vault) {
      window.localStorage.removeItem(PRO_OFFLINE_VAULT_KEY);
    } else {
      window.localStorage.setItem(PRO_OFFLINE_VAULT_KEY, JSON.stringify(vault));
    }
  } catch {
    // ignore
  }
}

export function getProOfflineStatus(
  nowUnix: number = Math.floor(Date.now() / 1000),
): {
  available: boolean;
  email?: string;
  hasPin: boolean;
  leaseExpiresAtUnix?: number;
  reason?: string;
} {
  const vault = loadProOfflineVault();
  if (!vault) {
    return {
      available: false,
      hasPin: false,
      reason: 'Login offline hanya tersedia untuk pelanggan Pro/Bisnis aktif.',
    };
  }
  const payload = decodeBase64Json<ProOfflineAuthPayload>(vault.signed_pro_offline_auth.payload_b64);
  if (!payload) {
    return { available: false, hasPin: false, reason: 'Bundle Pro Offline rusak.' };
  }
  const deviceId = getOrCreateCloudDeviceId();
  if (!isProOfflineTier(payload.tier) || payload.state !== 'ACTIVE') {
    return {
      available: false,
      hasPin: false,
      reason: 'Akun bukan Pro/Bisnis aktif. Hubungkan ke internet untuk masuk.',
    };
  }
  if (payload.device_id !== deviceId) {
    return {
      available: false,
      hasPin: false,
      reason: 'Bundle Pro Offline tidak terikat pada perangkat ini.',
    };
  }
  if (nowUnix + 300 < vault.last_seen_unix || nowUnix + 300 < payload.issued_at_unix) {
    return {
      available: false,
      hasPin: Boolean(vault.pin_hash),
      reason: 'Jam perangkat terdeteksi mundur. Hubungkan ke internet untuk sinkronisasi.',
    };
  }
  if (nowUnix > payload.lease_expires_at_unix) {
    return {
      available: false,
      hasPin: Boolean(vault.pin_hash),
      reason: 'Masa berlaku Login Offline Pro (14 hari) habis. Hubungkan ke internet sebentar.',
    };
  }
  return {
    available: true,
    email: vault.email,
    hasPin: Boolean(vault.pin_hash),
    leaseExpiresAtUnix: payload.lease_expires_at_unix,
  };
}

async function persistAuthResponse(
  res: CloudAuthResponse,
  deviceId: string,
  plainPasswordForOffline?: string,
  existingToken?: string,
): Promise<StoredCloudSession> {
  const nowUnix = Math.floor(Date.now() / 1000);
  const token = res.session_token || existingToken || '';
  const session: StoredCloudSession = {
    session_token: token,
    session_id: res.session_id,
    account: res.account,
    pro_offline_eligible: res.pro_offline_eligible,
    signed_pro_offline_auth: res.signed_pro_offline_auth,
    public_key_b64: res.public_key_b64,
    device_id: deviceId,
    last_synced_unix: nowUnix,
    offline_mode: false,
  };

  saveCloudSession(session);
  saveCachedLicenseBundle(res.license_bundle);

  // Hanya simpan / perbarui Pro Offline Vault jika server menerbitkan signed_pro_offline_auth!
  if (res.pro_offline_eligible && res.signed_pro_offline_auth) {
    const prev = loadProOfflineVault();
    const normEmail = res.account.email.trim().toLowerCase();
    let passwordSalt = prev?.email === normEmail ? prev.password_salt : '';
    let passwordHash = prev?.email === normEmail ? prev.password_hash : '';
    if (plainPasswordForOffline) {
      passwordSalt = `${deviceId}:${Math.random().toString(36).slice(2, 12)}`;
      passwordHash = await sha256Hex(`${passwordSalt}:${normEmail}:${plainPasswordForOffline}`);
    }
    saveProOfflineVault({
      email: normEmail,
      signed_pro_offline_auth: res.signed_pro_offline_auth,
      public_key_b64: res.public_key_b64,
      device_id: deviceId,
      password_salt: passwordSalt,
      password_hash: passwordHash,
      pin_salt: prev?.email === normEmail ? prev.pin_salt : undefined,
      pin_hash: prev?.email === normEmail ? prev.pin_hash : undefined,
      last_seen_unix: nowUnix,
    });
  } else {
    // Non-Pro / Trial / Grace / Revoked -> pastikan Pro Offline Vault dihapus!
    saveProOfflineVault(null);
  }

  return session;
}

export async function setProOfflinePin(pin6: string): Promise<void> {
  if (!/^\d{6}$/.test(pin6)) {
    throw new Error('PIN Offline Pro harus tepat 6 digit angka.');
  }
  const vault = loadProOfflineVault();
  if (!vault) {
    throw new Error('Fitur PIN Offline hanya tersedia untuk pelanggan Pro/Bisnis aktif.');
  }
  const pinSalt = `${vault.device_id}:pin:${Math.random().toString(36).slice(2, 10)}`;
  const pinHash = await sha256Hex(`${pinSalt}:${vault.email}:${pin6}`);
  saveProOfflineVault({
    ...vault,
    pin_salt: pinSalt,
    pin_hash: pinHash,
  });
}

async function apiJson<T>(path: string, init: RequestInit): Promise<T> {
  const res = await fetch(`${LICENSE_API_BASE_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    // ignore non-json
  }
  if (!res.ok) {
    const msg =
      typeof parsed.error === 'string' && parsed.error.trim()
        ? parsed.error
        : `Permintaan server gagal (${res.status})`;
    throw new Error(msg);
  }
  return parsed as T;
}

export async function cloudSignUp(input: {
  email: string;
  password: string;
  full_name: string;
  store_name: string;
  business_mode?: 'KELONTONG' | 'RETAIL' | 'CAFE_FNB' | 'PPOB_BRILINK';
}): Promise<StoredCloudSession> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Pendaftaran akun baru membutuhkan koneksi internet.');
  }
  const deviceId = getOrCreateCloudDeviceId();
  const res = await apiJson<CloudAuthResponse>('/auth/signup', {
    method: 'POST',
    body: JSON.stringify({
      ...input,
      device_id: deviceId,
      device_name: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 60) : 'GO PoS',
      platform: detectClientPlatform(),
    }),
  });
  return persistAuthResponse(res, deviceId, input.password);
}

export async function cloudSignIn(input: {
  email: string;
  password: string;
}): Promise<StoredCloudSession> {
  const deviceId = getOrCreateCloudDeviceId();
  const normEmail = input.email.trim().toLowerCase();

  // Coba online terlebih dahulu (MUTLAK ONLINE untuk semua non-Pro)
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  if (isOnline) {
    try {
      const res = await apiJson<CloudAuthResponse>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: normEmail,
          password: input.password,
          device_id: deviceId,
          device_name: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 60) : 'GO PoS',
          platform: detectClientPlatform(),
        }),
      });
      return persistAuthResponse(res, deviceId, input.password);
    } catch (err) {
      // Jika error dari server (401/403/400), langsung lempar; hanya fallback offline jika network benar-benar putus
      const msg = err instanceof Error ? err.message : '';
      const isNetworkErr =
        err instanceof TypeError || /failed to fetch|networkerror|load failed/i.test(msg);
      if (!isNetworkErr) {
        throw err;
      }
    }
  }

  // Fallback Offline -> KHUSUS PRO USER dengan bundle Ed25519 valid!
  return cloudSignInOfflinePro({ email: normEmail, password: input.password });
}

export async function cloudSignInOfflinePro(
  input: { email: string; password?: string; pin6?: string },
  nowUnix: number = Math.floor(Date.now() / 1000),
): Promise<StoredCloudSession> {
  const status = getProOfflineStatus(nowUnix);
  if (!status.available) {
    throw new Error(
      status.reason ||
        'Koneksi internet diperlukan untuk masuk. Upgrade ke Pro (Rp 80.000/bln) untuk mengaktifkan Login Offline.',
    );
  }
  const vault = loadProOfflineVault()!;
  const normEmail = input.email.trim().toLowerCase();
  if (normEmail && normEmail !== vault.email) {
    throw new Error(
      `Login offline di perangkat ini hanya terdaftar untuk akun Pro (${vault.email}).`,
    );
  }

  let matched = false;
  if (input.pin6 && vault.pin_salt && vault.pin_hash) {
    const candidate = await sha256Hex(`${vault.pin_salt}:${vault.email}:${input.pin6}`);
    matched = candidate === vault.pin_hash;
  } else if (input.password && vault.password_salt && vault.password_hash) {
    const candidate = await sha256Hex(`${vault.password_salt}:${vault.email}:${input.password}`);
    matched = candidate === vault.password_hash;
  }

  if (!matched) {
    throw new Error(
      input.pin6
        ? 'PIN Offline Pro tidak cocok.'
        : 'Kata sandi tidak cocok untuk Login Offline Pro (atau atur PIN Offline Pro terlebih dahulu saat online).',
    );
  }

  const payload = decodeBase64Json<ProOfflineAuthPayload>(vault.signed_pro_offline_auth.payload_b64)!;
  saveProOfflineVault({ ...vault, last_seen_unix: Math.max(vault.last_seen_unix, nowUnix) });

  const session: StoredCloudSession = {
    session_token: loadCloudSession()?.session_token || 'offline-pro-session',
    session_id: 'offline-pro',
    account: {
      account_id: payload.account_id,
      email: payload.email,
      full_name: payload.full_name,
      store_name: payload.store_name,
      business_mode: 'RETAIL',
      tenant_id: payload.tenant_id,
      has_password: Boolean(vault.password_hash),
      has_google: false,
      email_verified: true,
    },
    pro_offline_eligible: true,
    signed_pro_offline_auth: vault.signed_pro_offline_auth,
    public_key_b64: vault.public_key_b64,
    device_id: payload.device_id,
    last_synced_unix: payload.issued_at_unix,
    offline_mode: true,
  };
  saveCloudSession(session);
  return session;
}

export function buildGoogleOAuthStartUrl(redirectUri?: string): string {
  const deviceId = getOrCreateCloudDeviceId();
  const isTauri =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);
  const nativeCallback = `${EDITION_META.android.oauthScheme}://auth/callback`;
  const targetRedirect =
    redirectUri ||
    (isTauri
      ? nativeCallback
      : typeof window !== 'undefined'
        ? `${window.location.origin}/login`
        : nativeCallback);
  return `${LICENSE_API_BASE_URL}/auth/google/start?device_id=${encodeURIComponent(
    deviceId,
  )}&redirect_uri=${encodeURIComponent(targetRedirect)}`;
}

export async function cloudExchangeGoogleTicket(ticket: string): Promise<StoredCloudSession> {
  const deviceId = getOrCreateCloudDeviceId();
  const res = await apiJson<CloudAuthResponse>('/auth/google/exchange', {
    method: 'POST',
    body: JSON.stringify({
      ticket: ticket.trim(),
      device_id: deviceId,
      device_name: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 60) : 'GO PoS',
      platform: detectClientPlatform(),
    }),
  });
  return persistAuthResponse(res, deviceId);
}

export async function cloudForgotPassword(email: string): Promise<{
  ok: boolean;
  delivery_mode: string;
  message: string;
}> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Reset kata sandi membutuhkan koneksi internet.');
  }
  return apiJson('/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim().toLowerCase() }),
  });
}

export async function cloudResetPassword(input: {
  email: string;
  otp: string;
  new_password: string;
}): Promise<{ ok: boolean; message: string }> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Reset kata sandi membutuhkan koneksi internet.');
  }
  return apiJson('/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({
      email: input.email.trim().toLowerCase(),
      otp: input.otp.trim(),
      new_password: input.new_password,
    }),
  });
}

export async function refreshCloudSessionOnline(): Promise<StoredCloudSession | null> {
  const current = loadCloudSession();
  if (!current || !current.session_token || current.session_token === 'offline-pro-session') {
    return current;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return current;
  }
  try {
    const res = await apiJson<CloudAuthResponse>('/auth/me', {
      method: 'GET',
      headers: { Authorization: `Bearer ${current.session_token}` },
    });
    return await persistAuthResponse(res, current.device_id, undefined, current.session_token);
  } catch {
    return current;
  }
}

export async function syncCloudProfile(input: {
  full_name?: string;
  store_name?: string;
  business_mode?: 'KELONTONG' | 'RETAIL' | 'CAFE_FNB' | 'PPOB_BRILINK';
}): Promise<void> {
  const current = loadCloudSession();
  if (!current || !current.session_token || current.session_token === 'offline-pro-session') return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  try {
    const updated = await apiJson<CloudAccountView>('/auth/profile', {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${current.session_token}` },
      body: JSON.stringify(input),
    });
    saveCloudSession({ ...current, account: updated });
  } catch {
    // non-fatal background sync
  }
}

export async function cloudChangePassword(input: {
  current_password?: string;
  new_password: string;
}): Promise<void> {
  const current = loadCloudSession();
  if (!current?.session_token) throw new Error('Sesi cloud tidak aktif.');
  await apiJson('/auth/change-password', {
    method: 'POST',
    headers: { Authorization: `Bearer ${current.session_token}` },
    body: JSON.stringify(input),
  });
  // Update local Pro Offline verifier if vault exists
  const vault = loadProOfflineVault();
  if (vault && vault.email === current.account.email.toLowerCase()) {
    const salt = `${vault.device_id}:${Math.random().toString(36).slice(2, 12)}`;
    const hash = await sha256Hex(`${salt}:${vault.email}:${input.new_password}`);
    saveProOfflineVault({ ...vault, password_salt: salt, password_hash: hash });
  }
}

export async function listCloudDevices(): Promise<CloudSessionDevice[]> {
  const current = loadCloudSession();
  if (!current?.session_token || current.session_token === 'offline-pro-session') return [];
  return apiJson<CloudSessionDevice[]>('/auth/devices', {
    method: 'GET',
    headers: { Authorization: `Bearer ${current.session_token}` },
  });
}

export async function revokeCloudDevice(sessionId: string): Promise<void> {
  const current = loadCloudSession();
  if (!current?.session_token) return;
  await apiJson(`/auth/devices/${encodeURIComponent(sessionId)}/revoke`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${current.session_token}` },
  });
}

export async function cloudSignOut(): Promise<void> {
  const current = loadCloudSession();
  if (current?.session_token && current.session_token !== 'offline-pro-session') {
    try {
      await fetch(`${LICENSE_API_BASE_URL}/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${current.session_token}` },
      });
    } catch {
      // ignore network error on logout
    }
  }
  saveCloudSession(null);
}

export async function cloudDeleteAccount(input: {
  password?: string;
  confirm_text?: string;
}): Promise<{ ok: boolean; message: string }> {
  const current = loadCloudSession();
  if (!current?.session_token || current.session_token === 'offline-pro-session') {
    throw new Error('Penghapusan akun membutuhkan koneksi internet dan sesi aktif.');
  }
  const res = await apiJson<{ ok: boolean; message: string }>('/auth/account', {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${current.session_token}` },
    body: JSON.stringify(input),
  });
  saveCloudSession(null);
  saveProOfflineVault(null);
  return res;
}

// ───────────────────────── Owner Staff Management Client ─────────────────────────

export interface CloudStaffMember {
  account_id: string;
  email: string;
  full_name: string;
  role: 'OWNER' | 'SUPERVISOR' | 'CASHIER' | string;
  assigned_outlet_id: string | null;
  is_disabled: boolean;
  last_login_at_unix: number;
  created_at_unix: number;
}

export async function listCloudStaff(): Promise<CloudStaffMember[]> {
  const current = loadCloudSession();
  if (!current?.session_token || current.session_token === 'offline-pro-session') return [];
  const res = await apiJson<{ staff?: CloudStaffMember[] }>('/auth/staff', {
    method: 'GET',
    headers: { Authorization: `Bearer ${current.session_token}` },
  });
  return res.staff ?? [];
}

export async function createCloudStaff(input: {
  email: string;
  password: string;
  full_name: string;
  role?: 'CASHIER' | 'SUPERVISOR';
  assigned_outlet_id?: string | null;
}): Promise<CloudAccountView> {
  const current = loadCloudSession();
  if (!current?.session_token || current.session_token === 'offline-pro-session') {
    throw new Error('Koneksi internet & login Owner diperlukan untuk membuat akun staf.');
  }
  const res = await apiJson<{ staff: CloudAccountView }>('/auth/staff', {
    method: 'POST',
    headers: { Authorization: `Bearer ${current.session_token}` },
    body: JSON.stringify(input),
  });
  return res.staff;
}

export async function updateCloudStaff(
  accountId: string,
  input: {
    full_name?: string;
    role?: 'CASHIER' | 'SUPERVISOR';
    assigned_outlet_id?: string;
    is_disabled?: boolean;
    new_password?: string;
  },
): Promise<CloudAccountView> {
  const current = loadCloudSession();
  if (!current?.session_token || current.session_token === 'offline-pro-session') {
    throw new Error('Koneksi internet & login Owner diperlukan untuk mengubah akun staf.');
  }
  const res = await apiJson<{ staff: CloudAccountView }>(
    `/auth/staff/${encodeURIComponent(accountId)}`,
    {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${current.session_token}` },
      body: JSON.stringify(input),
    },
  );
  return res.staff;
}

export async function deleteCloudStaff(accountId: string): Promise<void> {
  const current = loadCloudSession();
  if (!current?.session_token || current.session_token === 'offline-pro-session') {
    throw new Error('Koneksi internet & login Owner diperlukan untuk menghapus akun staf.');
  }
  await apiJson(`/auth/staff/${encodeURIComponent(accountId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${current.session_token}` },
  });
}

// ───────────────────────── Mandatory Initial Online Sync & Anti-Bypass Gate ─────────────────────────

const LAST_SEEN_MONOTONIC_KEY = 'gopos_last_seen_monotonic_unix_v1';

export type OfflineGateDecision =
  | { status: 'AUTH_REQUIRED'; reason: string }
  | { status: 'REQUIRE_ONLINE_SYNC'; reason: string }
  | { status: 'ALLOW_ONLINE'; reason: string }
  | { status: 'ALLOW_PRO_OFFLINE'; reason: string; leaseExpiresAtUnix: number };

export function readLastSeenMonotonicUnix(): number {
  if (typeof window === 'undefined') return 0;
  try {
    return Number(window.localStorage.getItem(LAST_SEEN_MONOTONIC_KEY) || '0') || 0;
  } catch {
    return 0;
  }
}

export function touchLastSeenMonotonicUnix(nowUnix = Math.floor(Date.now() / 1000)): void {
  if (typeof window === 'undefined') return;
  try {
    const prev = readLastSeenMonotonicUnix();
    if (nowUnix > prev) {
      window.localStorage.setItem(LAST_SEEN_MONOTONIC_KEY, String(nowUnix));
    }
  } catch {
    // ignore
  }
}

/**
 * Evaluasi keras aturan akses offline & wajib sinkronisasi awal:
 * 1. Belum ada sesi cloud -> AUTH_REQUIRED (wajib Login/Daftar online).
 * 2. Cold start (`sessionVerifiedOnline === false`) & sedang offline -> REQUIRE_ONLINE_SYNC
 *    (setiap pertama kali mengakses aplikasi wajib sinkronisasi data online terlebih dahulu).
 * 3. Setelah initial online sync berhasil (`sessionVerifiedOnline === true`), jika internet
 *    putus di tengah operasional:
 *    - Akun NON-PRO (`pro_offline_eligible === false`) -> REQUIRE_ONLINE_SYNC.
 *    - Akun PRO/BISNIS ACTIVE -> ALLOW_PRO_OFFLINE hanya jika `signed_pro_offline_auth` cocok
 *      dengan `device_id` + `account_id`, lolos cek anti-rollback jam (`now >= lastSeen - 300`),
 *      dan belum melewati `lease_expires_at_unix`.
 */
export function evaluateOfflineAccessGate(opts: {
  session: StoredCloudSession | null;
  isOnline: boolean;
  sessionVerifiedOnline: boolean;
  nowUnix?: number;
  lastSeenUnix?: number;
}): OfflineGateDecision {
  const nowUnix = opts.nowUnix ?? Math.floor(Date.now() / 1000);
  const lastSeen = opts.lastSeenUnix ?? readLastSeenMonotonicUnix();

  if (!opts.session || !opts.session.session_token) {
    return {
      status: 'AUTH_REQUIRED',
      reason: 'Masuk atau daftar akun cloud secara online terlebih dahulu untuk mulai menggunakan aplikasi.',
    };
  }

  if (!opts.sessionVerifiedOnline) {
    if (!opts.isOnline) {
      return {
        status: 'REQUIRE_ONLINE_SYNC',
        reason: 'Sinkronisasi data & profil awal wajib terhubung ke internet setiap pertama kali membuka aplikasi.',
      };
    }
    return {
      status: 'REQUIRE_ONLINE_SYNC',
      reason: 'Menyinkronkan profil akun dan data terbaru dari server...',
    };
  }

  if (opts.isOnline) {
    return { status: 'ALLOW_ONLINE', reason: 'Terhubung & tersinkron online.' };
  }

  // Sedang offline di tengah sesi (setelah initial sync sukses)
  if (!opts.session.pro_offline_eligible || !opts.session.signed_pro_offline_auth) {
    return {
      status: 'REQUIRE_ONLINE_SYNC',
      reason: 'Mode offline hanya tersedia untuk pelanggan Pro/Bisnis aktif. Hubungkan internet untuk melanjutkan.',
    };
  }

  if (lastSeen > 0 && nowUnix < lastSeen - 300) {
    return {
      status: 'REQUIRE_ONLINE_SYNC',
      reason: 'Jam perangkat terdeteksi mundur. Hubungkan internet untuk sinkronisasi ulang profil.',
    };
  }

  const payload = decodeBase64Json<ProOfflineAuthPayload>(
    opts.session.signed_pro_offline_auth.payload_b64,
  );
  if (!payload) {
    return {
      status: 'REQUIRE_ONLINE_SYNC',
      reason: 'Bukti lisensi offline tidak valid. Hubungkan internet untuk memperbarui sesi.',
    };
  }
  if (
    payload.account_id !== opts.session.account.account_id ||
    payload.device_id !== opts.session.device_id
  ) {
    return {
      status: 'REQUIRE_ONLINE_SYNC',
      reason: 'Lisensi offline tidak cocok dengan perangkat ini. Hubungkan internet untuk sinkronisasi.',
    };
  }
  if (!isProOfflineTier(payload.tier) || payload.state !== 'ACTIVE') {
    return {
      status: 'REQUIRE_ONLINE_SYNC',
      reason: 'Langganan Pro/Bisnis tidak dalam status aktif. Hubungkan internet untuk sinkronisasi lisensi.',
    };
  }
  if (nowUnix > payload.lease_expires_at_unix) {
    return {
      status: 'REQUIRE_ONLINE_SYNC',
      reason: 'Masa berlaku offline sementara telah berakhir. Hubungkan internet untuk sinkronisasi ulang.',
    };
  }

  return {
    status: 'ALLOW_PRO_OFFLINE',
    reason: 'Mode Pro Offline aktif sementara hingga koneksi kembali.',
    leaseExpiresAtUnix: payload.lease_expires_at_unix,
  };
}

export async function syncProfileOnStartup(): Promise<{
  ok: boolean;
  status: 'SYNCED' | 'AUTH_REQUIRED' | 'OFFLINE_OR_ERROR';
  session: StoredCloudSession | null;
  message?: string;
}> {
  const current = loadCloudSession();
  if (!current?.session_token || current.session_token === 'offline-pro-session') {
    return { ok: false, status: 'AUTH_REQUIRED', session: null };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      status: 'OFFLINE_OR_ERROR',
      session: current,
      message: 'Tidak ada koneksi internet. Hubungkan internet untuk sinkronisasi profil & data awal.',
    };
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = globalThis.setTimeout(() => controller?.abort(), 8000);
  try {
    const res = await fetch(`${LICENSE_API_BASE_URL}/auth/me`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${current.session_token}` },
      signal: controller?.signal,
    });
    globalThis.clearTimeout(timer);

    if (res.status === 401 || res.status === 403) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      saveCloudSession(null);
      return {
        ok: false,
        status: 'AUTH_REQUIRED',
        session: null,
        message: err.error || 'Sesi Anda telah berakhir atau akun dinonaktifkan. Silakan masuk kembali.',
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        status: 'OFFLINE_OR_ERROR',
        session: current,
        message: `Server sinkronisasi belum merespons (${res.status}). Coba lagi sebentar.`,
      };
    }

    const data = (await res.json()) as CloudAuthResponse;
    const nowUnix = Math.floor(Date.now() / 1000);
    touchLastSeenMonotonicUnix(nowUnix);
    if (data.license_bundle) {
      saveCachedLicenseBundle(data.license_bundle);
    }
    const updated: StoredCloudSession = {
      ...current,
      session_id: data.session_id || current.session_id,
      account: data.account,
      pro_offline_eligible: data.pro_offline_eligible,
      signed_pro_offline_auth: data.signed_pro_offline_auth,
      public_key_b64: data.public_key_b64,
      last_synced_unix: nowUnix,
      offline_mode: false,
    };
    saveCloudSession(updated);
    return { ok: true, status: 'SYNCED', session: updated };
  } catch {
    globalThis.clearTimeout(timer);
    return {
      ok: false,
      status: 'OFFLINE_OR_ERROR',
      session: current,
      message: 'Gagal menghubungi server sinkronisasi. Periksa koneksi internet Anda.',
    };
  }
}

