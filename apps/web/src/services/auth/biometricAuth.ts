/**
 * Remember Me & Native Android Fingerprint (BiometricPrompt) helper.
 *
 * - Remember Me (`gopos_cloud_remember_v1`): stores ONLY `{ remember, email }` in localStorage
 *   so email stays pre-filled after sign-out (no plaintext passwords ever stored in localStorage).
 * - Biometric Fingerprint: delegates to `window.AriscaNative` in Android `MainActivity.kt`,
 *   which encrypts credentials with an Android Keystore AES-256-GCM key and releases them
 *   ONLY after `BiometricPrompt.onAuthenticationSucceeded`.
 */

const REMEMBER_LOGIN_KEY = 'gopos_cloud_remember_v1';

interface AriscaBiometricBridge {
  canUseBiometric?: () => boolean;
  hasSavedBiometricCredentials?: () => boolean;
  saveBiometricCredentials?: (email: string, password: string) => boolean;
  clearBiometricCredentials?: () => boolean;
  authenticateBiometric?: (title: string, subtitle: string) => boolean;
}

function getNativeBridge(): AriscaBiometricBridge | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AriscaNative?: AriscaBiometricBridge };
  return w.AriscaNative ?? null;
}

export interface RememberedLoginState {
  remember: boolean;
  email: string;
}

export function loadRememberedLogin(): RememberedLoginState {
  if (typeof window === 'undefined') return { remember: true, email: '' };
  try {
    const raw = window.localStorage.getItem(REMEMBER_LOGIN_KEY);
    if (!raw) return { remember: true, email: '' };
    const parsed = JSON.parse(raw) as Partial<RememberedLoginState>;
    const remember = parsed.remember !== false;
    return {
      remember,
      email: remember && typeof parsed.email === 'string' ? parsed.email : '',
    };
  } catch {
    return { remember: true, email: '' };
  }
}

export function saveRememberedLogin(remember: boolean, email: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (!remember) {
      window.localStorage.removeItem(REMEMBER_LOGIN_KEY);
      return;
    }
    window.localStorage.setItem(
      REMEMBER_LOGIN_KEY,
      JSON.stringify({ remember: true, email: email.trim().toLowerCase() }),
    );
  } catch {
    // ignore storage errors
  }
}

export function isBiometricSupported(): boolean {
  try {
    return Boolean(getNativeBridge()?.canUseBiometric?.());
  } catch {
    return false;
  }
}

export function hasSavedBiometricCredentials(): boolean {
  try {
    return Boolean(getNativeBridge()?.hasSavedBiometricCredentials?.());
  } catch {
    return false;
  }
}

export function saveBiometricCredentials(email: string, password: string): boolean {
  try {
    if (!email.trim() || !password) return false;
    return Boolean(getNativeBridge()?.saveBiometricCredentials?.(email.trim().toLowerCase(), password));
  } catch {
    return false;
  }
}

export function clearBiometricCredentials(): void {
  try {
    getNativeBridge()?.clearBiometricCredentials?.();
  } catch {
    // ignore
  }
}

export interface BiometricAuthResult {
  ok: boolean;
  email?: string;
  password?: string;
  error?: string;
}

export function promptBiometricLogin(
  title = 'Masuk dengan Sidik Jari',
  subtitle = 'Verifikasi sidik jari untuk masuk lebih cepat',
): Promise<BiometricAuthResult> {
  const bridge = getNativeBridge();
  if (!bridge?.authenticateBiometric) {
    return Promise.resolve({
      ok: false,
      error: 'Login sidik jari hanya tersedia di aplikasi Android.',
    });
  }

  return new Promise<BiometricAuthResult>((resolve) => {
    let settled = false;
    const finish = (res: BiometricAuthResult) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('gopos:biometric-auth-result', handler as EventListener);
      globalThis.clearTimeout(timer);
      resolve(res);
    };

    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<BiometricAuthResult>).detail;
      if (!detail || !detail.ok) {
        finish({ ok: false, error: detail?.error || 'Verifikasi sidik jari dibatalkan.' });
        return;
      }
      finish({ ok: true, email: detail.email, password: detail.password });
    };

    window.addEventListener('gopos:biometric-auth-result', handler as EventListener);
    const timer = globalThis.setTimeout(() => {
      finish({ ok: false, error: 'Waktu verifikasi sidik jari habis.' });
    }, 60_000);

    try {
      const started = bridge.authenticateBiometric!(title, subtitle);
      if (!started) {
        finish({ ok: false, error: 'Gagal membuka dialog sidik jari.' });
      }
    } catch (err) {
      finish({
        ok: false,
        error: err instanceof Error ? err.message : 'Gagal membuka dialog sidik jari.',
      });
    }
  });
}
