import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearBiometricCredentials,
  hasSavedBiometricCredentials,
  isBiometricSupported,
  loadRememberedLogin,
  promptBiometricLogin,
  saveBiometricCredentials,
  saveRememberedLogin,
} from '../services/auth/biometricAuth';

describe('Remember Me & Android BiometricAuth helper', () => {
  const win = window as unknown as { AriscaNative?: Record<string, unknown> };

  beforeEach(() => {
    window.localStorage.clear();
    delete win.AriscaNative;
  });

  afterEach(() => {
    delete win.AriscaNative;
  });

  it('persists remembered email when enabled and clears it when disabled', () => {
    expect(loadRememberedLogin()).toEqual({ remember: true, email: '' });
    saveRememberedLogin(true, ' Maintainer@Fiyya.Cloud ');
    expect(loadRememberedLogin()).toEqual({
      remember: true,
      email: 'maintainer@fiyya.cloud',
    });

    saveRememberedLogin(false, '');
    expect(loadRememberedLogin()).toEqual({ remember: true, email: '' });
    expect(window.localStorage.getItem('gopos_cloud_remember_v1')).toBeNull();
  });

  it('returns false cleanly when Android native biometric bridge is unavailable', async () => {
    expect(isBiometricSupported()).toBe(false);
    expect(hasSavedBiometricCredentials()).toBe(false);
    expect(saveBiometricCredentials('a@b.com', 'Secret123')).toBe(false);
    const res = await promptBiometricLogin();
    expect(res.ok).toBe(false);
  });

  it('delegates to AriscaNative bridge and resolves decrypted credentials on success event', async () => {
    const saveFn = vi.fn(() => true);
    const clearFn = vi.fn(() => true);
    const authFn = vi.fn(() => {
      window.setTimeout(() => {
        window.dispatchEvent(
          new CustomEvent('gopos:biometric-auth-result', {
            detail: { ok: true, email: 'maintainer@fiyya.cloud', password: 'Password123' },
          }),
        );
      }, 0);
      return true;
    });

    win.AriscaNative = {
      canUseBiometric: () => true,
      hasSavedBiometricCredentials: () => true,
      saveBiometricCredentials: saveFn,
      clearBiometricCredentials: clearFn,
      authenticateBiometric: authFn,
    };

    expect(isBiometricSupported()).toBe(true);
    expect(hasSavedBiometricCredentials()).toBe(true);
    expect(saveBiometricCredentials('Maintainer@Fiyya.Cloud', 'Password123')).toBe(true);
    expect(saveFn).toHaveBeenCalledWith('maintainer@fiyya.cloud', 'Password123');

    const res = await promptBiometricLogin();
    expect(res).toEqual({ ok: true, email: 'maintainer@fiyya.cloud', password: 'Password123' });

    clearBiometricCredentials();
    expect(clearFn).toHaveBeenCalledTimes(1);
  });
});
