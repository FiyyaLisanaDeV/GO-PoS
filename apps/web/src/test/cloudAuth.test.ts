import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cloudSignIn,
  cloudSignInOfflinePro,
  cloudSignOut,
  cloudSignUp,
  getOrCreateCloudDeviceId,
  getProOfflineStatus,
  setProOfflinePin,
} from '../services/auth/cloudAuth';

function makeSignedOfflineBundle(payload: Record<string, unknown>) {
  return {
    payload_b64: btoa(JSON.stringify(payload)),
    signature_b64: btoa('mock_ed25519_sig_64bytes_000000000000000000000000000000000000000'),
  };
}

describe('Cloud Auth — Online-Only Trial vs Pro Offline Login', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('blocks offline login for Trial users even after online Sign Up', async () => {
    const devId = getOrCreateCloudDeviceId();
    const now = Math.floor(Date.now() / 1000);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          session_token: 'gps_trial_tok',
          session_id: 'ses_trial',
          account: {
            account_id: 'acc_trial',
            email: 'trial@toko.id',
            full_name: 'Trial Owner',
            store_name: 'Toko Trial',
            business_mode: 'RETAIL',
            tenant_id: 'ten_trial',
            has_password: true,
            has_google: false,
            email_verified: false,
          },
          license_bundle: {
            license: {
              license_id: 'lic_1',
              tenant_id: 'ten_trial',
              store_name: 'Toko Trial',
              device_id: devId,
              tier: 'trial',
              state: 'TRIAL',
              issued_at_unix: now,
              lease_expires_at_unix: now + 86400,
              subscription_ends_at_unix: now + 86400,
              grace_ends_at_unix: now + 86400 * 7,
              server_time_unix: now,
              max_devices: 1,
            },
            signed_lease: { payload_b64: '', signature_b64: '' },
            signed_grace_token: null,
            access: {
              mode: 'FULL_OFFLINE',
              can_transact: true,
              offline_allowed: true,
              can_view_reports_and_export: true,
              message: 'Trial aktif',
            },
            public_key_b64: 'pk',
          },
          signed_pro_offline_auth: null,
          pro_offline_eligible: false,
          public_key_b64: 'pk',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await cloudSignUp({
      email: 'trial@toko.id',
      password: 'Password123',
      full_name: 'Trial Owner',
      store_name: 'Toko Trial',
    });
    expect(getProOfflineStatus().available).toBe(false);

    // Offline attempt MUST be rejected for Trial user
    await expect(
      cloudSignInOfflinePro({ email: 'trial@toko.id', password: 'Password123' }),
    ).rejects.toThrow(/Pro\/Bisnis aktif/i);
  });

  it('allows offline login with password & 6-digit PIN for active Pro users and blocks clock rollback', async () => {
    const devId = getOrCreateCloudDeviceId();
    const now = Math.floor(Date.now() / 1000);
    const offlineBundle = makeSignedOfflineBundle({
      account_id: 'acc_pro',
      email: 'pro@cafe.id',
      full_name: 'Pro Owner',
      tenant_id: 'ten_pro',
      store_name: 'Cafe Pro',
      device_id: devId,
      tier: 'pro_monthly',
      state: 'ACTIVE',
      issued_at_unix: now,
      lease_expires_at_unix: now + 14 * 86400,
    });

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          session_token: 'gps_pro_tok',
          session_id: 'ses_pro',
          account: {
            account_id: 'acc_pro',
            email: 'pro@cafe.id',
            full_name: 'Pro Owner',
            store_name: 'Cafe Pro',
            business_mode: 'CAFE_FNB',
            tenant_id: 'ten_pro',
            has_password: true,
            has_google: false,
            email_verified: true,
          },
          license_bundle: {
            license: {
              license_id: 'lic_pro',
              tenant_id: 'ten_pro',
              store_name: 'Cafe Pro',
              device_id: devId,
              tier: 'pro_monthly',
              state: 'ACTIVE',
              issued_at_unix: now,
              lease_expires_at_unix: now + 14 * 86400,
              subscription_ends_at_unix: now + 30 * 86400,
              grace_ends_at_unix: now + 37 * 86400,
              server_time_unix: now,
              max_devices: 2,
            },
            signed_lease: { payload_b64: '', signature_b64: '' },
            signed_grace_token: null,
            access: {
              mode: 'FULL_OFFLINE',
              can_transact: true,
              offline_allowed: true,
              can_view_reports_and_export: true,
              message: 'Pro aktif',
            },
            public_key_b64: 'pk',
          },
          signed_pro_offline_auth: offlineBundle,
          pro_offline_eligible: true,
          public_key_b64: 'pk',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await cloudSignIn({ email: 'pro@cafe.id', password: 'ProPassword99' });
    expect(getProOfflineStatus(now + 60).available).toBe(true);

    // Set 6-digit Offline PIN & sign out
    await setProOfflinePin('654321');
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await cloudSignOut();

    // Offline login via password succeeds
    const offlineByPw = await cloudSignInOfflinePro(
      { email: 'pro@cafe.id', password: 'ProPassword99' },
      now + 120,
    );
    expect(offlineByPw.offline_mode).toBe(true);
    expect(offlineByPw.account.email).toBe('pro@cafe.id');

    // Offline login via 6-digit Pro PIN succeeds
    const offlineByPin = await cloudSignInOfflinePro(
      { email: 'pro@cafe.id', pin6: '654321' },
      now + 180,
    );
    expect(offlineByPin.offline_mode).toBe(true);

    // Clock rollback MUST be rejected
    await expect(
      cloudSignInOfflinePro({ email: 'pro@cafe.id', password: 'ProPassword99' }, now - 3600),
    ).rejects.toThrow(/mundur/i);
  });
});
