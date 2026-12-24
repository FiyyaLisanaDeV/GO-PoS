import { describe, expect, it } from 'vitest';
import {
  evaluateCachedLicenseAccess,
  type LicenseRefreshResponse,
} from '../services/license/licenseClient';

describe('licenseClient (Offline Lease, Strict Online-Only Grace, Read-Only)', () => {
  const now = 1_766_600_000;

  const baseBundle: LicenseRefreshResponse = {
    license: {
      license_id: 'lic_1',
      tenant_id: 'ten_1',
      store_name: 'Toko Jaya',
      device_id: 'dev_android_1',
      tier: 'pro_monthly',
      state: 'ACTIVE',
      issued_at_unix: now,
      lease_expires_at_unix: now + 14 * 86400,
      subscription_ends_at_unix: now + 1000,
      grace_ends_at_unix: now + 1000 + 7 * 86400,
      server_time_unix: now,
      max_devices: 2,
    },
    signed_lease: { payload_b64: 'e30=', signature_b64: 'sig' },
    signed_grace_token: null,
    access: {
      mode: 'FULL_OFFLINE',
      can_transact: true,
      offline_allowed: true,
      can_view_reports_and_export: true,
      message: 'ok',
    },
    public_key_b64: 'pk',
  };

  it('allows full offline transactions during active lease', () => {
    const acc = evaluateCachedLicenseAccess(baseBundle, now + 500);
    expect(acc.mode).toBe('FULL_OFFLINE');
    expect(acc.can_transact).toBe(true);
    expect(acc.offline_allowed).toBe(true);
  });

  it('enforces strict online-only during grace period and permits 30m grace token', () => {
    const graceNow = now + 2000;
    const offlineInGrace = evaluateCachedLicenseAccess(baseBundle, graceNow);
    expect(offlineInGrace.mode).toBe('GRACE_REQUIRES_ONLINE');
    expect(offlineInGrace.can_transact).toBe(false);
    expect(offlineInGrace.offline_allowed).toBe(false);

    const tokenPayload = btoa(
      JSON.stringify({
        license_id: 'lic_1',
        device_id: 'dev_android_1',
        issued_at_unix: graceNow,
        expires_at_unix: graceNow + 1800,
      }),
    );
    const withGraceToken: LicenseRefreshResponse = {
      ...baseBundle,
      signed_grace_token: { payload_b64: tokenPayload, signature_b64: 'sig' },
    };
    const onlineInGrace = evaluateCachedLicenseAccess(withGraceToken, graceNow + 120);
    expect(onlineInGrace.mode).toBe('GRACE_ONLINE_ACTIVE');
    expect(onlineInGrace.can_transact).toBe(true);
    expect(onlineInGrace.offline_allowed).toBe(false);
  });

  it('locks transactions but keeps reports/export open in READ_ONLY_SOFT_LOCK after grace ends', () => {
    const afterGrace = now + 1000 + 7 * 86400 + 10;
    const acc = evaluateCachedLicenseAccess(baseBundle, afterGrace);
    expect(acc.mode).toBe('READ_ONLY_SOFT_LOCK');
    expect(acc.can_transact).toBe(false);
    expect(acc.can_view_reports_and_export).toBe(true);
  });
});
