import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsPage } from '../features/settings/SettingsPage';
import {
  checkForAppUpdate,
  compareSemver,
  CURRENT_APP_VERSION,
  formatBytesShort,
  getPendingPostUpdateNotice,
  isAutoUpdateCheckEnabled,
  markPostUpdateNoticeSeen,
  parseReleaseNotes,
  savePostUpdateNotice,
  setAutoUpdateCheckEnabled,
} from '../services/updater/appUpdater';
import { loginAsRole, renderAtRoute, resetAppState } from './testUtils';

describe('In-App Update Service & Keterangan Pembaruan UI', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    resetAppState();
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('compareSemver compares major, minor, patch, and v-prefixed versions accurately', () => {
    expect(compareSemver('2.6.0', '2.5.1')).toBe(1);
    expect(compareSemver('v2.5.1', '2.5.1')).toBe(0);
    expect(compareSemver('2.10.0', '2.9.9')).toBe(1);
    expect(compareSemver('2.5.0', '2.5.1')).toBe(-1);
    expect(compareSemver('3.0.0', '2.99.99')).toBe(1);
  });

  it('parseReleaseNotes parses headings, bullet items, and inline category labels', () => {
    const raw = `
## Perbaikan Utama v2.6.0
- **In-App Update**: Pembaruan langsung tanpa install ulang.
- **Perbaikan Struk**: Margin 58mm lebih rapi dan tidak terpotong.
### Performa
* Startup lebih cepat 30% dengan \`SQLite WAL\`.
`;
    const items = parseReleaseNotes(raw);
    expect(items).toEqual([
      { category: 'In-App Update', text: 'Pembaruan langsung tanpa install ulang.' },
      { category: 'Perbaikan Struk', text: 'Margin 58mm lebih rapi dan tidak terpotong.' },
      { category: 'Performa', text: 'Startup lebih cepat 30% dengan SQLite WAL.' },
    ]);
  });

  it('formatBytesShort formats KB and MB cleanly', () => {
    expect(formatBytesShort(18_874_368)).toBe('18.0 MB');
    expect(formatBytesShort(512_000)).toBe('500 KB');
    expect(formatBytesShort(null)).toBe('');
  });

  it('checkForAppUpdate detects newer version and parses release notes from latest.json', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        version: '9.9.0',
        pub_date: '2026-12-23T08:00:00Z',
        notes: '## Yang Baru v9.9.0\n- **Auto Update**: Pembaruan otomatis langsung dari aplikasi.\n- **Keamanan**: Backup database otomatis sebelum update.',
        platforms: {
          'windows-x86_64': {
            signature: 'sig-abc',
            url: 'https://github.com/FiyyaLisanaDeV/GO-PoS/releases/download/v9.9.0/GO-PoS_9.9.0_x64-setup.exe',
          },
        },
        android: {
          url: 'https://github.com/FiyyaLisanaDeV/GO-PoS/releases/download/v9.9.0/app-universal-release.apk',
          sha256: 'deadbeef',
          size_bytes: 20_971_520,
        },
      }),
    } as Response);

    const res = await checkForAppUpdate('https://example.test/latest.json');
    expect(res.status).toBe('update_available');
    expect(res.latestVersion).toBe('9.9.0');
    expect(res.releaseItems).toHaveLength(2);
    expect(res.releaseItems[0].category).toBe('Auto Update');
    expect(res.releaseItems[1].text).toContain('Backup database otomatis');
  });

  it('checkForAppUpdate returns up_to_date when manifest matches installed version', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        version: CURRENT_APP_VERSION,
        notes: '- Versi saat ini',
      }),
    } as Response);

    const res = await checkForAppUpdate('https://example.test/latest.json');
    expect(res.status).toBe('up_to_date');
  });

  it('checkForAppUpdate returns offline status when network fetch fails', async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));

    const res = await checkForAppUpdate('https://example.test/latest.json');
    expect(res.status).toBe('offline');
  });

  it('tracks auto-check preference and post-update What\'s New notice lifecycle', () => {
    expect(isAutoUpdateCheckEnabled()).toBe(true);
    setAutoUpdateCheckEnabled(false);
    expect(isAutoUpdateCheckEnabled()).toBe(false);

    savePostUpdateNotice(CURRENT_APP_VERSION, '- **Fitur Baru**: Pembaruan langsung aktif.');
    const pending = getPendingPostUpdateNotice();
    expect(pending?.version).toBe(CURRENT_APP_VERSION);
    expect(pending?.notes).toContain('Pembaruan langsung aktif');

    markPostUpdateNoticeSeen(CURRENT_APP_VERSION);
    expect(getPendingPostUpdateNotice()).toBeNull();
  });

  it('SettingsPage Pembaruan Aplikasi checks update and renders Keterangan Pembaruan', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        version: '9.9.0',
        pub_date: '2026-12-23T08:00:00Z',
        notes: '## Rilis v9.9.0\n- **In-App Update**: Tidak perlu install ulang lagi.\n- **Struk Thermal**: Perbaikan margin otomatis.',
        platforms: {
          'windows-x86_64': {
            signature: '',
            url: 'https://github.com/FiyyaLisanaDeV/GO-PoS/releases/download/v9.9.0/GO-PoS_9.9.0_x64-setup.exe',
          },
        },
      }),
    } as Response);

    await loginAsRole('OWNER');
    renderAtRoute(<SettingsPage initialSection="update" />, { route: '/settings' });

    expect(await screen.findByText(new RegExp(`GO PoS v${CURRENT_APP_VERSION}`))).toBeInTheDocument();

    const checkBtn = screen.getByRole('button', { name: /Cek Pembaruan Sekarang/i });
    fireEvent.click(checkBtn);

    await waitFor(() => {
      expect(screen.getByText(/Keterangan Pembaruan \(Yang Baru\)/i)).toBeInTheDocument();
      expect(screen.getByText(/Tidak perlu install ulang lagi/i)).toBeInTheDocument();
      expect(screen.getByText(/Perbaikan margin otomatis/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /v9\.9\.0/i })).toBeInTheDocument();
    });
  });

  it('selects Tier 1 web_patch when min_native_version is compatible and falls back to native when incompatible', async () => {
    // Compatible min_native_version -> Tier 1 web_patch
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        version: '2.6.0',
        notes: '- **Struk**: Perbaikan jarak margin.',
        web_patch: {
          version: '9.8.1',
          min_native_version: CURRENT_APP_VERSION,
          url: 'https://github.com/FiyyaLisanaDeV/GO-PoS/releases/download/v9.8.1-patch/web-patch-v9.8.1.zip',
          sha256: 'abc123',
          size_bytes: 1_850_000,
        },
      }),
    } as Response);

    const patchRes = await checkForAppUpdate('https://example.test/latest.json');
    expect(patchRes.status).toBe('update_available');
    expect(patchRes.updateKind).toBe('web_patch');
    expect(patchRes.latestVersion).toBe('9.8.1');
    expect(patchRes.downloadSizeBytes).toBe(1_850_000);

    // Incompatible min_native_version (needs 9.9.0 native) -> Tier 2 native
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        version: '9.9.0',
        notes: '- **Migrasi DB**: Skema baru.',
        web_patch: {
          version: '9.9.0',
          min_native_version: '9.9.0',
          url: 'https://example.test/web-patch-v9.9.0.zip',
          sha256: 'def456',
          size_bytes: 1_900_000,
        },
      }),
    } as Response);

    const nativeRes = await checkForAppUpdate('https://example.test/latest.json');
    expect(nativeRes.status).toBe('update_available');
    expect(nativeRes.updateKind).toBe('native');
    expect(nativeRes.latestVersion).toBe('9.9.0');
  });

  it('SettingsPage stages web_patch for next launch without disrupting operations', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        version: CURRENT_APP_VERSION,
        pub_date: '2026-12-23T08:00:00Z',
        notes: '- **Patch Cepat**: Perbaikan tampilan laporan harian.',
        web_patch: {
          version: '9.8.1',
          min_native_version: CURRENT_APP_VERSION,
          url: 'https://example.test/web-patch-v9.8.1.zip',
          sha256: 'abc123',
          size_bytes: 1_800_000,
        },
      }),
    } as Response);

    await loginAsRole('OWNER');
    renderAtRoute(<SettingsPage initialSection="update" />, { route: '/settings' });

    fireEvent.click(screen.getByRole('button', { name: /Cek Pembaruan Sekarang/i }));

    const scheduleBtn = await screen.findByRole('button', { name: /Unduh & Terapkan Saat Buka Ulang/i });
    expect(screen.getByText(/Hot-Patch/i)).toBeInTheDocument();

    fireEvent.click(scheduleBtn);

    await waitFor(() => {
      expect(screen.getByText(/Patch Ringan Siap Dipasang/i)).toBeInTheDocument();
      expect(screen.getByText(/Terjadwal Saat Buka Ulang/i)).toBeInTheDocument();
    });
  });

  it('extractTauriErrorMessage unwraps Tauri DomainError objects instead of returning [object Object]', async () => {
    const { extractTauriErrorMessage } = await import('../services/updater/appUpdater');
    expect(
      extractTauriErrorMessage({ Internal: 'Server pembaruan mengembalikan status HTTP 404 Not Found' }),
    ).toBe('Server pembaruan mengembalikan status HTTP 404 Not Found');
    expect(extractTauriErrorMessage({ Validation: 'URL tidak valid' })).toBe('URL tidak valid');
    expect(extractTauriErrorMessage(new Error('Network down'))).toBe('Network down');
    expect(extractTauriErrorMessage('Plain string error')).toBe('Plain string error');
  });
});
