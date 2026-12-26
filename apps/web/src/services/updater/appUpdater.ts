import pkg from '../../../package.json';
import { EDITION_META } from '../../config/appEdition';
import { isTauriRuntime } from '../hardware/scanner';

export const CURRENT_APP_VERSION: string = pkg.version || '2.6.4';
export const GITHUB_REPO_SLUG = 'FiyyaLisanaDeV/GO-PoS';
const viteEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
export const APP_CHANNEL: 'production' | 'experimental' =
  viteEnv.VITE_APP_CHANNEL === 'experimental' ? 'experimental' : 'production';
export const IS_EXPERIMENTAL_BUILD = APP_CHANNEL === 'experimental';
export const DISTRIBUTION_CHANNEL: 'sideload' | 'playstore' =
  viteEnv.VITE_DISTRIBUTION_CHANNEL === 'playstore' ? 'playstore' : 'sideload';
export const IS_PLAYSTORE_BUILD = DISTRIBUTION_CHANNEL === 'playstore';
export const PLAYSTORE_LISTING_URL = EDITION_META.distribution.playStoreUrl;
export const LATEST_MANIFEST_URL =
  viteEnv.VITE_UPDATE_MANIFEST_URL?.trim() ||
  (IS_EXPERIMENTAL_BUILD
    ? EDITION_META.distribution.expManifestUrl
    : `https://github.com/${GITHUB_REPO_SLUG}/releases/latest/download/latest.json`);
export const RELEASES_PAGE_URL =
  viteEnv.VITE_RELEASES_PAGE_URL?.trim() ||
  (IS_PLAYSTORE_BUILD
    ? PLAYSTORE_LISTING_URL
    : IS_EXPERIMENTAL_BUILD
      ? EDITION_META.distribution.expReleasesUrl
      : `https://github.com/${GITHUB_REPO_SLUG}/releases/latest`);

const AUTO_CHECK_PREF_KEY = 'gopos_auto_update_check_v1';
const AUTO_STAGE_PATCH_PREF_KEY = 'gopos_auto_stage_patch_v1';
const LAST_CHECK_AT_KEY = 'gopos_update_last_check_v1';
const DISMISSED_VERSION_KEY = 'gopos_update_dismissed_ver_v1';
const POST_UPDATE_NOTICE_KEY = 'gopos_post_update_notice_v1';
const SEEN_POST_UPDATE_KEY = 'gopos_post_update_seen_ver_v1';
const STAGED_PATCH_CACHE_KEY = 'gopos_staged_patch_cache_v1';

export type UpdatePlatform = 'windows-desktop' | 'android' | 'web';
export type UpdateKind = 'web_patch' | 'native';

export interface ReleaseNoteItem {
  category?: string;
  text: string;
}

export interface WebPatchManifest {
  version: string;
  min_native_version: string;
  url: string;
  sha256: string;
  size_bytes?: number;
}

export interface LatestManifestPayload {
  version: string;
  notes?: string;
  pub_date?: string;
  mandatory?: boolean;
  web_patch?: WebPatchManifest;
  windows_master_url?: string;
  platforms?: Record<string, { signature?: string; url?: string }>;
  android?: {
    url?: string;
    sha256?: string;
    size_bytes?: number;
  };
}

export interface PatchStatusSnapshot {
  native_version: string;
  active_version: string | null;
  staged_version: string | null;
  staged_notes: string | null;
  staged_at: string | null;
  apply_on_next_launch: boolean;
  last_known_good_version: string | null;
  last_rollback_reason: string | null;
  patch_server_url: string | null;
}

export interface UpdateCheckResult {
  status: 'update_available' | 'up_to_date' | 'offline' | 'error';
  updateKind: UpdateKind;
  platform: UpdatePlatform;
  currentVersion: string;
  latestVersion: string;
  publishedAt: string | null;
  releaseNotes: string;
  releaseItems: ReleaseNoteItem[];
  mandatory: boolean;
  canInstallInApp: boolean;
  downloadUrl: string | null;
  androidSha256: string | null;
  webPatchSha256: string | null;
  minNativeVersion: string | null;
  downloadSizeBytes: number | null;
  errorMessage?: string;
  /** Opaque handle returned by @tauri-apps/plugin-updater when native signed update is ready */
  _nativeHandle?: unknown;
}

export interface UpdateProgressEvent {
  stage: 'backing_up' | 'syncing' | 'downloading' | 'installing' | 'restarting' | 'staged' | 'permission_required' | 'error';
  percent: number;
  message: string;
}

interface AndroidUpdaterBridge {
  getAppVersion?: () => string;
  downloadAndInstallApk?: (apkUrl: string, expectedSha256: string, version: string) => string;
}

function getAndroidBridge(): AndroidUpdaterBridge | null {
  if (typeof window === 'undefined') return null;
  return ((window as unknown as { AriscaNative?: AndroidUpdaterBridge }).AriscaNative) ?? null;
}

export function detectUpdatePlatform(): UpdatePlatform {
  if (typeof window === 'undefined') return 'web';
  if (getAndroidBridge()?.downloadAndInstallApk) return 'android';
  if (isTauriRuntime()) {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent.toLowerCase() : '';
    if (ua.includes('android')) return 'android';
    return 'windows-desktop';
  }
  return 'web';
}

export function getInstalledAppVersion(): string {
  const androidVer = getAndroidBridge()?.getAppVersion?.();
  if (androidVer && androidVer.trim()) return androidVer.trim().replace(/^v/i, '');
  return CURRENT_APP_VERSION.replace(/^v/i, '');
}

/**
 * Compares two semver strings (e.g. "2.5.1" vs "2.6.0").
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const norm = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((n) => {
        const parsed = Number.parseInt(n, 10);
        return Number.isFinite(parsed) ? parsed : 0;
      });
  const pa = norm(a);
  const pb = norm(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i += 1) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

/**
 * Parses GitHub Release markdown notes into clean, readable items for store owners & cashiers.
 */
export function parseReleaseNotes(rawNotes: string | null | undefined): ReleaseNoteItem[] {
  const raw = (rawNotes ?? '').trim();
  if (!raw) return [];

  const items: ReleaseNoteItem[] = [];
  let activeCategory: string | undefined;

  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    // Markdown heading (e.g. "## Perbaikan Utama v2.6.0")
    const headingMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      const h = headingMatch[1].replace(/\*\*/g, '').trim();
      if (h) activeCategory = h;
      continue;
    }

    // Bullet item ("- ..." or "* ..." or "• ...")
    const bulletMatch = trimmed.match(/^(?:[-*•]|\d+\.)\s+(.+)$/);
    const content = (bulletMatch ? bulletMatch[1] : trimmed)
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .trim();

    if (!content) continue;

    // Optional inline bold prefix ("Perbaikan Stok: ...")
    const colonIdx = content.indexOf(':');
    if (colonIdx > 2 && colonIdx <= 36) {
      const prefix = content.slice(0, colonIdx).trim();
      const rest = content.slice(colonIdx + 1).trim();
      if (rest.length > 0 && !prefix.includes('http')) {
        items.push({ category: prefix, text: rest });
        continue;
      }
    }

    items.push({ category: activeCategory, text: content });
  }

  return items;
}

export function formatBytesShort(bytes: number | null | undefined): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function isAutoUpdateCheckEnabled(): boolean {
  try {
    if (typeof localStorage === 'undefined') return true;
    const raw = localStorage.getItem(AUTO_CHECK_PREF_KEY);
    return raw === null ? true : raw !== 'false';
  } catch {
    return true;
  }
}

export function setAutoUpdateCheckEnabled(enabled: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(AUTO_CHECK_PREF_KEY, String(enabled));
    }
  } catch {
    // ignore
  }
}

export function isAutoStagePatchEnabled(): boolean {
  try {
    if (typeof localStorage === 'undefined') return true;
    const raw = localStorage.getItem(AUTO_STAGE_PATCH_PREF_KEY);
    return raw === null ? true : raw !== 'false';
  } catch {
    return true;
  }
}

export function setAutoStagePatchEnabled(enabled: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(AUTO_STAGE_PATCH_PREF_KEY, String(enabled));
    }
  } catch {
    // ignore
  }
}

export function getLastUpdateCheckAt(): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(LAST_CHECK_AT_KEY) : null;
  } catch {
    return null;
  }
}

export function dismissUpdateVersionForSession(version: string): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(DISMISSED_VERSION_KEY, version);
    }
  } catch {
    // ignore
  }
}

export function isUpdateVersionDismissed(version: string): boolean {
  try {
    return typeof sessionStorage !== 'undefined' && sessionStorage.getItem(DISMISSED_VERSION_KEY) === version;
  } catch {
    return false;
  }
}

export interface PostUpdateNotice {
  version: string;
  notes: string;
  installedAt: string;
}

export function savePostUpdateNotice(version: string, notes: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      const payload: PostUpdateNotice = {
        version: version.replace(/^v/i, ''),
        notes,
        installedAt: new Date().toISOString(),
      };
      localStorage.setItem(POST_UPDATE_NOTICE_KEY, JSON.stringify(payload));
    }
  } catch {
    // ignore
  }
}

export function getPendingPostUpdateNotice(effectiveVersion?: string): PostUpdateNotice | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(POST_UPDATE_NOTICE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PostUpdateNotice;
    const installed = effectiveVersion || getInstalledAppVersion();
    const seen = localStorage.getItem(SEEN_POST_UPDATE_KEY);
    if (parsed.version && compareSemver(installed, parsed.version) >= 0 && seen !== parsed.version) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function getSavedCurrentVersionNotes(): PostUpdateNotice | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(POST_UPDATE_NOTICE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as PostUpdateNotice;
  } catch {
    return null;
  }
}

export function markPostUpdateNoticeSeen(version: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SEEN_POST_UPDATE_KEY, version.replace(/^v/i, ''));
    }
  } catch {
    // ignore
  }
}

// ── LOCAL / TAURI PATCH STATUS & ZERO-DISRUPTION STAGING ────────────────────

export function getCachedPatchStatus(): PatchStatusSnapshot {
  const nativeVer = getInstalledAppVersion();
  const fallback: PatchStatusSnapshot = {
    native_version: nativeVer,
    active_version: null,
    staged_version: null,
    staged_notes: null,
    staged_at: null,
    apply_on_next_launch: false,
    last_known_good_version: null,
    last_rollback_reason: null,
    patch_server_url: null,
  };
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(STAGED_PATCH_CACHE_KEY);
    if (!raw) return fallback;
    return { ...fallback, ...(JSON.parse(raw) as Partial<PatchStatusSnapshot>), native_version: nativeVer };
  } catch {
    return fallback;
  }
}

function saveCachedPatchStatus(snapshot: PatchStatusSnapshot): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STAGED_PATCH_CACHE_KEY, JSON.stringify(snapshot));
    }
  } catch {
    // ignore
  }
}

export async function getPatchStatus(): Promise<PatchStatusSnapshot> {
  if (isTauriRuntime()) {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const snap = await invoke<PatchStatusSnapshot>('get_patch_status');
      saveCachedPatchStatus(snap);
      return snap;
    } catch {
      // fall back to cache
    }
  }
  return getCachedPatchStatus();
}

export async function notifyPatchBootHealthy(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const snap = await invoke<PatchStatusSnapshot>('confirm_patch_boot_healthy');
    saveCachedPatchStatus(snap);
  } catch {
    // non-fatal
  }
}

export async function stageWebPatchInBackground(info: UpdateCheckResult): Promise<PatchStatusSnapshot> {
  if (info.updateKind !== 'web_patch' || !info.downloadUrl) {
    throw new Error('Pembaruan ini bukan paket Web Hot-Patch.');
  }

  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const snap = await invoke<PatchStatusSnapshot>('stage_web_patch', {
      url: info.downloadUrl,
      expectedSha256: info.webPatchSha256 ?? '',
      version: info.latestVersion,
      minNativeVersion: info.minNativeVersion ?? info.currentVersion,
      notes: info.releaseNotes,
    });
    saveCachedPatchStatus(snap);
    savePostUpdateNotice(info.latestVersion, info.releaseNotes);
    return snap;
  }

  // Web/test fallback simulation so staging UI & shift-close hook remain testable
  const prev = getCachedPatchStatus();
  const next: PatchStatusSnapshot = {
    ...prev,
    staged_version: info.latestVersion,
    staged_notes: info.releaseNotes,
    staged_at: new Date().toISOString(),
    apply_on_next_launch: true,
  };
  saveCachedPatchStatus(next);
  savePostUpdateNotice(info.latestVersion, info.releaseNotes);
  return next;
}

export async function scheduleStagedPatchForNextLaunch(enabled = true): Promise<PatchStatusSnapshot> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const snap = await invoke<PatchStatusSnapshot>('schedule_patch_on_next_launch', { enabled });
    saveCachedPatchStatus(snap);
    return snap;
  }
  const prev = getCachedPatchStatus();
  const next = { ...prev, apply_on_next_launch: enabled };
  saveCachedPatchStatus(next);
  return next;
}

export async function rollbackActiveWebPatch(): Promise<PatchStatusSnapshot> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const snap = await invoke<PatchStatusSnapshot>('rollback_web_patch');
    saveCachedPatchStatus(snap);
    return snap;
  }
  const prev = getCachedPatchStatus();
  const next: PatchStatusSnapshot = {
    ...prev,
    active_version: null,
    last_rollback_reason: 'Pengguna mengembalikan aplikasi ke versi bawaan.',
  };
  saveCachedPatchStatus(next);
  return next;
}

async function fetchLatestManifest(manifestUrl = LATEST_MANIFEST_URL): Promise<LatestManifestPayload> {
  // Inside Tauri WebView (Android & Windows), GitHub Releases redirects lack CORS headers.
  // Fetch via native Rust reqwest command to bypass WebView CORS completely.
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const rawJson = await invoke<string>('fetch_update_manifest', { url: manifestUrl });
    return JSON.parse(rawJson) as LatestManifestPayload;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(manifestUrl, {
      cache: 'no-store',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as LatestManifestPayload;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Checks for an available GO PoS update using the 2-Tier Hybrid strategy:
 * - Tier 1: Lightweight Web Hot-Patch (~1.5-2 MB) when `web_patch.min_native_version <= nativeVersion`.
 * - Tier 2: Full Native Binary Update (Windows Tauri Updater / Android APK) when native core changed.
 * Never throws on offline networks.
 */
export async function checkForAppUpdate(
  manifestUrl = LATEST_MANIFEST_URL,
): Promise<UpdateCheckResult> {
  const platform = detectUpdatePlatform();
  const nativeVersion = getInstalledAppVersion();
  const patchSnap = await getPatchStatus();
  const effectiveVersion =
    patchSnap.active_version && compareSemver(patchSnap.active_version, nativeVersion) > 0
      ? patchSnap.active_version
      : nativeVersion;

  if (IS_PLAYSTORE_BUILD) {
    return {
      status: 'up_to_date',
      updateKind: 'native',
      platform,
      currentVersion: nativeVersion,
      latestVersion: nativeVersion,
      publishedAt: null,
      releaseNotes: 'Pembaruan aplikasi dikelola secara resmi melalui Google Play Store.',
      releaseItems: [],
      mandatory: false,
      canInstallInApp: false,
      downloadUrl: PLAYSTORE_LISTING_URL,
      androidSha256: null,
      webPatchSha256: null,
      minNativeVersion: null,
      downloadSizeBytes: null,
    };
  }

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LAST_CHECK_AT_KEY, new Date().toISOString());
    }
  } catch {
    // ignore
  }

  // 1. Try fetching latest.json first so Tier 1 Web Hot-Patch can be preferred when eligible
  try {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return {
        status: 'offline',
        updateKind: 'native',
        platform,
        currentVersion: effectiveVersion,
        latestVersion: effectiveVersion,
        publishedAt: null,
        releaseNotes: '',
        releaseItems: [],
        mandatory: false,
        canInstallInApp: false,
        downloadUrl: null,
        androidSha256: null,
        webPatchSha256: null,
        minNativeVersion: null,
        downloadSizeBytes: null,
      };
    }

    const manifest = await fetchLatestManifest(manifestUrl);
    const notes = manifest.notes ?? '';

    // Check Tier 1: Lightweight Web Hot-Patch eligibility
    const wp = manifest.web_patch;
    if (wp && wp.version && wp.url) {
      const patchVer = wp.version.replace(/^v/i, '');
      const minNative = (wp.min_native_version || nativeVersion).replace(/^v/i, '');
      const isNewerThanEffective = compareSemver(patchVer, effectiveVersion) > 0;
      const isNativeCompatible = compareSemver(nativeVersion, minNative) >= 0;

      if (isNewerThanEffective && isNativeCompatible) {
        return {
          status: 'update_available',
          updateKind: 'web_patch',
          platform,
          currentVersion: effectiveVersion,
          latestVersion: patchVer,
          publishedAt: manifest.pub_date ?? null,
          releaseNotes: notes,
          releaseItems: parseReleaseNotes(notes),
          mandatory: Boolean(manifest.mandatory),
          canInstallInApp: isTauriRuntime(),
          downloadUrl: wp.url,
          androidSha256: null,
          webPatchSha256: wp.sha256 ?? null,
          minNativeVersion: minNative,
          downloadSizeBytes: wp.size_bytes ?? null,
        };
      }
    }

    // Tier 2: Check Native Desktop Tauri signed updater when on Windows Desktop
    if (platform === 'windows-desktop' && isTauriRuntime()) {
      try {
        const { check } = await import('@tauri-apps/plugin-updater');
        const nativeUpdate = await check();
        if (nativeUpdate && compareSemver(nativeUpdate.version, effectiveVersion) > 0) {
          const nativeNotes = nativeUpdate.body ?? notes;
          return {
            status: 'update_available',
            updateKind: 'native',
            platform,
            currentVersion: effectiveVersion,
            latestVersion: nativeUpdate.version.replace(/^v/i, ''),
            publishedAt: nativeUpdate.date ?? manifest.pub_date ?? null,
            releaseNotes: nativeNotes,
            releaseItems: parseReleaseNotes(nativeNotes),
            mandatory: Boolean(manifest.mandatory),
            canInstallInApp: true,
            downloadUrl: RELEASES_PAGE_URL,
            androidSha256: null,
            webPatchSha256: null,
            minNativeVersion: null,
            downloadSizeBytes: null,
            _nativeHandle: nativeUpdate,
          };
        }
      } catch {
        // Fall through to manifest version check
      }
    }

    // Tier 2 fallback: compare manifest.version (Android APK / unsigned Windows / Web)
    const latestVersion = (manifest.version ?? effectiveVersion).replace(/^v/i, '');
    const hasNewer = compareSemver(latestVersion, effectiveVersion) > 0;
    const winUrl =
      manifest.windows_master_url ?? manifest.platforms?.['windows-x86_64']?.url ?? RELEASES_PAGE_URL;
    const androidUrl = manifest.android?.url ?? null;
    const androidSha256 = manifest.android?.sha256 ?? null;
    const canInstallAndroid =
      platform === 'android' && Boolean(androidUrl && getAndroidBridge()?.downloadAndInstallApk);

    return {
      status: hasNewer ? 'update_available' : 'up_to_date',
      updateKind: 'native',
      platform,
      currentVersion: effectiveVersion,
      latestVersion,
      publishedAt: manifest.pub_date ?? null,
      releaseNotes: notes,
      releaseItems: parseReleaseNotes(notes),
      mandatory: Boolean(manifest.mandatory),
      canInstallInApp: canInstallAndroid,
      downloadUrl: platform === 'android' ? (androidUrl ?? RELEASES_PAGE_URL) : winUrl,
      androidSha256,
      webPatchSha256: null,
      minNativeVersion: null,
      downloadSizeBytes: platform === 'android' ? (manifest.android?.size_bytes ?? null) : null,
    };
  } catch (err) {
    const rawMsg = extractTauriErrorMessage(err);
    const lower = rawMsg.toLowerCase();
    const isOffline =
      (typeof navigator !== 'undefined' && navigator.onLine === false) ||
      (!isTauriRuntime() && lower.includes('fetch')) ||
      lower.includes('error sending request') ||
      lower.includes('dns') ||
      lower.includes('enotfound') ||
      lower.includes('network') ||
      lower.includes('timed out') ||
      lower.includes('abort');
    const friendlyMsg =
      lower.includes('http 404') || lower.includes('status http 404')
        ? 'Manifest pembaruan belum ditemukan di server (HTTP 404). Pastikan server rilis aktif.'
        : rawMsg;
    return {
      status: isOffline ? 'offline' : 'error',
      updateKind: 'native',
      platform,
      currentVersion: effectiveVersion,
      latestVersion: effectiveVersion,
      publishedAt: null,
      releaseNotes: '',
      releaseItems: [],
      mandatory: false,
      canInstallInApp: false,
      downloadUrl: null,
      androidSha256: null,
      webPatchSha256: null,
      minNativeVersion: null,
      downloadSizeBytes: null,
      errorMessage: friendlyMsg,
    };
  }
}

/**
 * Unwraps Tauri IPC errors (which serialize Rust `DomainError` enums as plain objects
 * such as `{ Internal: "..." }`) so the UI never displays `[object Object]`.
 */
export function extractTauriErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message || 'Terjadi kesalahan tidak dikenal';
  if (typeof err === 'string') return err;
  if (err && typeof err === 'object') {
    const rec = err as Record<string, unknown>;
    if (typeof rec.message === 'string' && rec.message.trim()) return rec.message;
    if (typeof rec.error === 'string' && rec.error.trim()) return rec.error;
    for (const key of ['Internal', 'Validation', 'Database', 'NotFound', 'Forbidden', 'Unauthorized', 'Conflict']) {
      if (typeof rec[key] === 'string' && (rec[key] as string).trim()) {
        return rec[key] as string;
      }
    }
    const firstStr = Object.values(rec).find((v): v is string => typeof v === 'string' && v.trim().length > 0);
    if (firstStr) return firstStr;
    try {
      return JSON.stringify(err);
    } catch {
      return 'Terjadi kesalahan saat menghubungi server pembaruan';
    }
  }
  return String(err ?? 'Terjadi kesalahan tidak dikenal');
}

async function runPreUpdateBackup(targetVersion: string): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('prepare_pre_update_backup', { targetVersion });
  } catch {
    // Non-fatal: continue update even if user is not logged in yet
  }
}

/**
 * Safely applies an already-staged Web Hot-Patch (< 2s instant WebView reload),
 * flushing LAN sync outbox (if provided) and running an automatic SQLite WAL backup first.
 */
export async function applyStagedWebPatchSafely(
  targetVersion: string,
  notes: string,
  onProgress?: (ev: UpdateProgressEvent) => void,
  flushSync?: () => Promise<unknown>,
): Promise<{ status: 'reloading' | 'applied_web_mock' }> {
  if (flushSync) {
    onProgress?.({
      stage: 'syncing',
      percent: 20,
      message: 'Menyelaraskan antrean transaksi sebelum menerapkan patch...',
    });
    try {
      await flushSync();
    } catch {
      // Non-fatal if offline
    }
  }

  onProgress?.({
    stage: 'backing_up',
    percent: 50,
    message: 'Mencadangkan database SQLite lokal...',
  });
  await runPreUpdateBackup(targetVersion);
  savePostUpdateNotice(targetVersion, notes);

  onProgress?.({
    stage: 'restarting',
    percent: 90,
    message: 'Menerapkan patch ringan (< 2 detik)...',
  });

  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke<string>('activate_staged_patch_now');
    return { status: 'reloading' };
  }

  const prev = getCachedPatchStatus();
  saveCachedPatchStatus({
    ...prev,
    active_version: targetVersion,
    staged_version: null,
    staged_notes: null,
    staged_at: null,
    apply_on_next_launch: false,
  });
  return { status: 'applied_web_mock' };
}

/**
 * Performs automatic pre-update SQLite backup, then downloads and installs the update
 * (Tier 1 Web Hot-Patch or Tier 2 Native Binary).
 */
export async function installAppUpdate(
  info: UpdateCheckResult,
  onProgress?: (ev: UpdateProgressEvent) => void,
  flushSync?: () => Promise<unknown>,
): Promise<{
  status: 'restarting' | 'reloading' | 'installer_launched' | 'opened_release_page' | 'permission_required' | 'applied_web_mock';
}> {
  if (IS_PLAYSTORE_BUILD) {
    if (typeof window !== 'undefined') {
      window.open(PLAYSTORE_LISTING_URL, '_blank', 'noopener,noreferrer');
    }
    return { status: 'opened_release_page' };
  }

  // Tier 1: Lightweight Web Hot-Patch (< 2s instant switch)
  if (info.updateKind === 'web_patch' && info.downloadUrl) {
    const currentSnap = await getPatchStatus();
    if (currentSnap.staged_version !== info.latestVersion) {
      onProgress?.({
        stage: 'downloading',
        percent: 30,
        message: `Mengunduh patch ringan v${info.latestVersion}...`,
      });
      await stageWebPatchInBackground(info);
    }
    return applyStagedWebPatchSafely(info.latestVersion, info.releaseNotes, onProgress, flushSync);
  }

  if (flushSync) {
    onProgress?.({
      stage: 'syncing',
      percent: 5,
      message: 'Menyelaraskan antrean transaksi sebelum pembaruan...',
    });
    try {
      await flushSync();
    } catch {
      // non-fatal
    }
  }

  onProgress?.({
    stage: 'backing_up',
    percent: 10,
    message: 'Mencadangkan database lokal sebelum pembaruan...',
  });
  await runPreUpdateBackup(info.latestVersion);
  savePostUpdateNotice(info.latestVersion, info.releaseNotes);

  // Tier 2A: Native Desktop Tauri signed updater
  if (info.platform === 'windows-desktop' && info._nativeHandle) {
    const nativeUpdate = info._nativeHandle as {
      downloadAndInstall: (cb: (event: { event: string; data?: { contentLength?: number; chunkLength?: number } }) => void) => Promise<void>;
    };
    let totalBytes = 0;
    let downloadedBytes = 0;
    await nativeUpdate.downloadAndInstall((ev) => {
      if (ev.event === 'Started') {
        totalBytes = ev.data?.contentLength ?? 0;
        downloadedBytes = 0;
        onProgress?.({ stage: 'downloading', percent: 15, message: 'Mengunduh pembaruan...' });
      } else if (ev.event === 'Progress') {
        downloadedBytes += ev.data?.chunkLength ?? 0;
        const pct = totalBytes > 0 ? Math.min(95, Math.round((downloadedBytes / totalBytes) * 85) + 10) : 50;
        onProgress?.({ stage: 'downloading', percent: pct, message: `Mengunduh... ${pct}%` });
      } else if (ev.event === 'Finished') {
        onProgress?.({ stage: 'installing', percent: 98, message: 'Memasang pembaruan...' });
      }
    });
    onProgress?.({ stage: 'restarting', percent: 100, message: 'Memulai ulang GO PoS...' });
    const { relaunch } = await import('@tauri-apps/plugin-process');
    await relaunch();
    return { status: 'restarting' };
  }

  // Tier 2B: Android native in-place APK updater
  const bridge = getAndroidBridge();
  if (info.platform === 'android' && info.downloadUrl && bridge?.downloadAndInstallApk) {
    const listener = (e: Event) => {
      const detail = (e as CustomEvent<UpdateProgressEvent>).detail;
      if (detail) onProgress?.(detail);
    };
    window.addEventListener('arisca:update-progress', listener);
    const res = bridge.downloadAndInstallApk(
      info.downloadUrl,
      info.androidSha256 ?? '',
      info.latestVersion,
    );
    if (res === 'permission_required') {
      window.removeEventListener('arisca:update-progress', listener);
      onProgress?.({
        stage: 'permission_required',
        percent: 0,
        message: 'Izinkan "Pasang aplikasi yang tidak dikenal" untuk GO PoS, lalu tekan Pasang lagi.',
      });
      return { status: 'permission_required' };
    }
    return { status: 'installer_launched' };
  }

  // Fallback: open GitHub Releases / direct installer URL
  if (typeof window !== 'undefined') {
    window.open(info.downloadUrl || RELEASES_PAGE_URL, '_blank', 'noopener,noreferrer');
  }
  return { status: 'opened_release_page' };
}
