import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportAppInstallHeartbeat } from '../services/telemetry/installTracker';

describe('installTracker (App Install & Sales Telemetry)', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('sends first-install ping, throttles within 24h, and re-pings after 24h', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, is_new_install: true }),
    } as Response);
    globalThis.fetch = fetchMock;

    const t0 = 1_700_000_000_000;
    const sent1 = await reportAppInstallHeartbeat({
      includeStoreData: false,
      nowMs: t0,
      endpointUrl: 'https://example.test/v1/telemetry/ping',
    });
    expect(sent1).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 1 jam kemudian -> harus di-skip oleh throttle 24 jam
    const sent2 = await reportAppInstallHeartbeat({
      includeStoreData: false,
      nowMs: t0 + 3_600_000,
      endpointUrl: 'https://example.test/v1/telemetry/ping',
    });
    expect(sent2).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // 25 jam kemudian -> kirim heartbeat baru
    const sent3 = await reportAppInstallHeartbeat({
      includeStoreData: false,
      nowMs: t0 + 25 * 3_600_000,
      endpointUrl: 'https://example.test/v1/telemetry/ping',
    });
    expect(sent3).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('fails silently when offline or network throws and does not lock out next retry', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true }) } as Response);
    globalThis.fetch = fetchMock;

    const t0 = 1_700_000_000_000;
    const first = await reportAppInstallHeartbeat({
      includeStoreData: false,
      nowMs: t0,
      endpointUrl: 'https://example.test/v1/telemetry/ping',
    });
    expect(first).toBe(false);

    // Retry 1 menit kemudian saat online -> harus langsung berhasil
    const second = await reportAppInstallHeartbeat({
      includeStoreData: false,
      nowMs: t0 + 60_000,
      endpointUrl: 'https://example.test/v1/telemetry/ping',
    });
    expect(second).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
