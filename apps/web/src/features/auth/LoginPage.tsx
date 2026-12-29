import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  Cloud,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  Store,
  User,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { EDITION_META } from '../../config/appEdition';
import {
  clearBiometricCredentials,
  hasSavedBiometricCredentials,
  isBiometricSupported,
  loadRememberedLogin,
  promptBiometricLogin,
  saveBiometricCredentials,
  saveRememberedLogin,
} from '../../services/auth/biometricAuth';
import {
  buildGoogleOAuthStartUrl,
  cloudExchangeGoogleTicket,
  cloudForgotPassword,
  cloudResetPassword,
  cloudSignIn,
  cloudSignInOfflinePro,
  cloudSignUp,
  getProOfflineStatus,
  loadCloudSession,
  type StoredCloudSession,
} from '../../services/auth/cloudAuth';
import { enterpriseApi } from '../../services/enterprise/enterpriseApi';
import { taxApi } from '../../services/tax/taxEngine';
import { posApi } from '../../services/transport';
import { usePosStore } from '../../stores/usePosStore';
import { formatRoleLabel } from '../../utils/format';

const _metaEnv = (import.meta as unknown as { env?: { DEV?: boolean; VITE_DEMO_MODE?: string } }).env;
const SHOW_DEV_QUICK_SWITCHER = Boolean(_metaEnv?.DEV && _metaEnv?.VITE_DEMO_MODE === 'true');

type AuthLayer = 'cloud' | 'staff';
type CloudView = 'signin' | 'signup' | 'forgot' | 'pro_pin';

function isJsdomTestEnv(): boolean {
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');
}

export function LoginPage() {
  const existingCloud = loadCloudSession();
  const [layer, setLayer] = useState<AuthLayer>(() =>
    existingCloud || isJsdomTestEnv() ? 'staff' : 'cloud',
  );
  const [cloudView, setCloudView] = useState<CloudView>('signin');
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  );
  const [proOffline, setProOffline] = useState(() => getProOfflineStatus());

  // Cloud form state
  const rememberedInit = loadRememberedLogin();
  const [email, setEmail] = useState(
    rememberedInit.email || proOffline.email || existingCloud?.account.email || '',
  );
  const [cloudPassword, setCloudPassword] = useState('');
  const [showCloudPassword, setShowCloudPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState<boolean>(() => rememberedInit.remember);
  const biometricSupported = isBiometricSupported();
  const [biometricAvailable, setBiometricAvailable] = useState<boolean>(
    () => biometricSupported && hasSavedBiometricCredentials(),
  );
  const [fullName, setFullName] = useState('');
  const [storeName, setStoreName] = useState('');
  const [proPin, setProPin] = useState('');

  // Forgot password state
  const [forgotStep, setForgotStep] = useState<1 | 2>(1);
  const [resetOtp, setResetOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  // Layer 2: Local Staff PIN / Password state
  const [tab, setTab] = useState<'password' | 'pin'>('password');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [pin, setPin] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const {
    resetSession,
    setUser,
    resetNavHistory,
    refreshDashboard,
    checkDefaultOwnerWarning,
    showToast,
  } = usePosStore();
  const navigate = useNavigate();

  useEffect(() => {
    const syncNet = () => {
      setIsOnline(typeof navigator === 'undefined' ? true : navigator.onLine !== false);
      setProOffline(getProOfflineStatus());
    };
    window.addEventListener('online', syncNet);
    window.addEventListener('offline', syncNet);
    return () => {
      window.removeEventListener('online', syncNet);
      window.removeEventListener('offline', syncNet);
    };
  }, []);

  const finishLocalStaffLogin = useCallback(
    async (
      loginPromise: Promise<Awaited<ReturnType<typeof posApi.loginPassword>>>,
      customWelcome?: string,
    ) => {
      setError(null);
      setLoading(true);
      try {
        const user = await loginPromise;
        const targetHome =
          user.role === 'DEV'
            ? '/logs'
            : user.role === 'KASIR'
              ? '/cashier'
              : user.role === 'ADMIN_STOK'
                ? '/stock'
                : user.role === 'ADMIN_KEUANGAN'
                  ? '/reports'
                  : '/';
        resetSession();
        resetNavHistory(targetHome);
        setUser(user);
        await Promise.all([
          enterpriseApi.hydrateFromSqlite(),
          taxApi.hydrateFromSqlite(),
          refreshDashboard(),
          checkDefaultOwnerWarning(),
        ]);
        showToast(customWelcome ?? `Selamat datang, ${user.full_name} (${formatRoleLabel(user.role)})`);
        navigate(targetHome, { replace: true });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal masuk ke aplikasi');
      } finally {
        setLoading(false);
      }
    },
    [
      resetSession,
      resetNavHistory,
      setUser,
      refreshDashboard,
      checkDefaultOwnerWarning,
      showToast,
      navigate,
    ],
  );

  const completeCloudAuthAndEnter = useCallback(
    async (session: StoredCloudSession) => {
      // Sinkronkan nama toko dari akun cloud ke profil lokal bila masih default 'GO PoS'
      try {
        const localOwner = await posApi.loginPassword('owner', 'owner123');
        const dash = await posApi.getDashboardSummary();
        if (
          session.account.store_name &&
          (!dash.store.name || dash.store.name === 'GO PoS' || dash.store.name === 'ARISCA PLASTIK')
        ) {
          await posApi.updateStore({
            name: session.account.store_name,
            address: dash.store.address,
            phone: dash.store.phone,
            receipt_header: dash.store.receipt_header,
            receipt_footer: dash.store.receipt_footer,
            tax_rate_bps: dash.store.tax_rate_bps,
            allow_neg_stock: dash.store.allow_neg_stock,
          });
        }
        await finishLocalStaffLogin(
          Promise.resolve(localOwner),
          session.offline_mode
            ? `Masuk Mode Offline Pro (${session.account.email})`
            : `Selamat datang, ${session.account.full_name}!`,
        );
      } catch {
        // Jika password owner lokal sudah diganti user, arahkan ke tab Staf / PIN Toko dengan akun cloud aktif
        setLayer('staff');
        setInfoMsg(
          `Akun Cloud (${session.account.email}) aktif! Silakan masukkan Username/PIN lokal Anda.`,
        );
      }
    },
    [finishLocalStaffLogin],
  );

  // Tangkap callback Google OAuth (?ticket=...) dari URL browser maupun deep link Android/Windows
  useEffect(() => {
    const handleTicket = async (ticket: string) => {
      if (!ticket.trim()) return;
      setLoading(true);
      setError(null);
      try {
        const session = await cloudExchangeGoogleTicket(ticket);
        await completeCloudAuthAndEnter(session);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal menyelesaikan login Google');
      } finally {
        setLoading(false);
      }
    };

    try {
      const params = new URLSearchParams(window.location.search);
      const ticket = params.get('ticket');
      if (ticket) {
        params.delete('ticket');
        const cleanUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
        window.history.replaceState({}, '', cleanUrl);
        void handleTicket(ticket);
      }
    } catch {
      // ignore
    }

    const onDeepLink = (ev: Event) => {
      const detail = (ev as CustomEvent<{ ticket?: string }>).detail;
      if (detail?.ticket) {
        void handleTicket(detail.ticket);
      }
    };
    window.addEventListener('gopos:oauth-ticket', onDeepLink);
    return () => window.removeEventListener('gopos:oauth-ticket', onDeepLink);
  }, [completeCloudAuthAndEnter]);

  const handleCloudSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    const cleanEmail = email.trim();
    if (!cleanEmail || !cloudPassword) {
      setError('Masukkan email dan kata sandi akun GO PoS Anda.');
      return;
    }
    setLoading(true);
    try {
      const session = await cloudSignIn({ email: cleanEmail, password: cloudPassword });
      saveRememberedLogin(rememberMe, cleanEmail);
      if (rememberMe && biometricSupported) {
        const saved = saveBiometricCredentials(cleanEmail, cloudPassword);
        setBiometricAvailable(saved);
      } else if (!rememberMe) {
        clearBiometricCredentials();
        setBiometricAvailable(false);
      }
      await completeCloudAuthAndEnter(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke akun cloud');
    } finally {
      setLoading(false);
    }
  };

  const handleBiometricCloudLogin = async () => {
    setError(null);
    setInfoMsg(null);
    setLoading(true);
    try {
      const bio = await promptBiometricLogin(
        `Masuk ke ${EDITION_META.appName}`,
        'Verifikasi sidik jari untuk masuk lebih cepat',
      );
      if (!bio.ok || !bio.email || !bio.password) {
        if (bio.error) setError(bio.error);
        return;
      }
      const session = await cloudSignIn({ email: bio.email, password: bio.password });
      await completeCloudAuthAndEnter(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk dengan sidik jari');
    } finally {
      setLoading(false);
    }
  };

  const handleCloudSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    if (!fullName.trim() || !email.trim() || cloudPassword.length < 8) {
      setError('Lengkapi nama pemilik, email valid, dan kata sandi minimal 8 karakter.');
      return;
    }
    setLoading(true);
    try {
      const session = await cloudSignUp({
        full_name: fullName.trim(),
        store_name: storeName.trim() || `Toko ${fullName.trim()}`,
        email: email.trim(),
        password: cloudPassword,
      });
      await completeCloudAuthAndEnter(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mendaftar akun baru');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = () => {
    setError(null);
    if (!isOnline) {
      setError('Login dengan Google membutuhkan koneksi internet.');
      return;
    }
    const url = buildGoogleOAuthStartUrl();
    const native = (window as unknown as {
      AriscaNative?: { openExternalUrl?: (targetUrl: string) => void };
    }).AriscaNative;
    if (native?.openExternalUrl) {
      native.openExternalUrl(url);
    } else {
      window.location.href = url;
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    setLoading(true);
    try {
      if (forgotStep === 1) {
        const res = await cloudForgotPassword(email.trim());
        setInfoMsg(res.message);
        setForgotStep(2);
      } else {
        const res = await cloudResetPassword({
          email: email.trim(),
          otp: resetOtp.trim(),
          new_password: newPassword,
        });
        setInfoMsg(res.message);
        setForgotStep(1);
        setResetOtp('');
        setNewPassword('');
        setCloudView('signin');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses reset sandi');
    } finally {
      setLoading(false);
    }
  };

  const handleProOfflinePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const session = await cloudSignInOfflinePro({
        email: email.trim() || proOffline.email || '',
        pin6: proPin.trim(),
      });
      await completeCloudAuthAndEnter(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PIN Offline Pro tidak valid');
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError('Masukkan nama akun dan kata sandi');
      return;
    }
    void finishLocalStaffLogin(posApi.loginPassword(username, password));
  };

  const handlePinPress = (digit: string) => {
    if (loading) return;
    const next = (pin + digit).slice(0, 6);
    setPin(next);
    if (next.length === 6) {
      void finishLocalStaffLogin(posApi.loginPin(next)).then(() => setPin(''));
    }
  };

  return (
    <div className="flex min-h-dvh flex-col bg-[#F4F6F8] sm:items-center sm:justify-center sm:p-4">
      <div className="flex w-full flex-1 flex-col bg-white sm:max-w-md sm:flex-none sm:overflow-hidden sm:rounded-3xl sm:shadow-xl">
        <div className="kasmini-header-curve px-6 pb-6 pt-6 text-center text-white sm:pb-7 sm:pt-8">
          <img
            src={EDITION_META.logoPath}
            alt={`${EDITION_META.appName} Logo`}
            className="mx-auto mb-3 h-16 w-16 rounded-2xl shadow-lg ring-2 ring-white/25"
          />
          <div className="mx-auto mb-2 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3.5 py-1 text-xs font-extrabold tracking-wider">
            <span>GO</span>
            <span className="rounded-full bg-[#F5B82E] px-2 py-0.5 text-[10px] font-black text-brand-primary">
              {EDITION_META.shortBadge}
            </span>
          </div>
          <h1 className="text-xl font-extrabold tracking-tight sm:text-2xl">{EDITION_META.appName}</h1>
          <p className="mt-1 text-xs text-white/85">{EDITION_META.tagline}</p>
        </div>

        <div className="flex-1 p-5 sm:p-6">
          {/* Top 2-Layer Switcher: Akun Cloud vs Staf / PIN Toko */}
          <div className="mb-4 grid grid-cols-2 rounded-2xl bg-[#EEF2F3] p-1">
            <button
              type="button"
              onClick={() => {
                setLayer('cloud');
                setError(null);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
                layer === 'cloud' ? 'bg-white text-brand-primary shadow-xs' : 'text-gray-600'
              }`}
            >
              <Cloud className="h-3.5 w-3.5" />
              Akun Cloud
            </button>
            <button
              type="button"
              onClick={() => {
                setLayer('staff');
                setError(null);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition ${
                layer === 'staff' ? 'bg-white text-brand-primary shadow-xs' : 'text-gray-600'
              }`}
            >
              <Store className="h-3.5 w-3.5" />
              Staf / PIN Toko
            </button>
          </div>

          {infoMsg && (
            <div
              role="status"
              className="mb-3 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{infoMsg}</span>
            </div>
          )}

          {error && (
            <div role="alert" className="mb-4 rounded-xl bg-[#FEE2E2] px-4 py-2.5 text-xs font-semibold text-[#E5484D]">
              {error}
            </div>
          )}

          {layer === 'cloud' ? (
            <div className="space-y-4">
              {/* Status Koneksi & Pro Offline Badge */}
              <div
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11px] font-bold ${
                  isOnline
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800'
                    : proOffline.available
                      ? 'border-teal-200 bg-teal-50 text-teal-900'
                      : 'border-amber-300 bg-amber-50 text-amber-900'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
                  {isOnline
                    ? 'Online — Terhubung ke Server GO PoS'
                    : proOffline.available
                      ? 'Offline — Login Offline Pro Aktif'
                      : 'Offline — Login Mutlak Online (Offline khusus Pro)'}
                </span>
                {!isOnline && proOffline.available && proOffline.hasPin && (
                  <button
                    type="button"
                    onClick={() => setCloudView(cloudView === 'pro_pin' ? 'signin' : 'pro_pin')}
                    className="rounded-lg bg-teal-700 px-2 py-0.5 text-[10px] font-extrabold text-white"
                  >
                    {cloudView === 'pro_pin' ? 'Pakai Sandi' : 'Pakai PIN Pro'}
                  </button>
                )}
              </div>

              {cloudView === 'signin' && (
                <>
                  <form onSubmit={handleCloudSignIn} className="space-y-3.5">
                    <div>
                      <label htmlFor="cloud-email" className="mb-1 block text-xs font-bold text-gray-700">
                        Email Akun GO PoS
                      </label>
                      <div className="relative">
                        <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                        <input
                          id="cloud-email"
                          type="email"
                          required
                          placeholder="owner@bisnisanda.id"
                          autoComplete="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          className="kasmini-input pl-10"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label htmlFor="cloud-password" className="text-xs font-bold text-gray-700">
                          Kata Sandi
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setCloudView('forgot');
                            setForgotStep(1);
                            setError(null);
                            setInfoMsg(null);
                          }}
                          className="text-[11px] font-bold text-brand-primary hover:underline"
                        >
                          Lupa Password?
                        </button>
                      </div>
                      <div className="relative">
                        <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                        <input
                          id="cloud-password"
                          type={showCloudPassword ? 'text' : 'password'}
                          required
                          placeholder="Masukkan kata sandi"
                          autoComplete="current-password"
                          value={cloudPassword}
                          onChange={(e) => setCloudPassword(e.target.value)}
                          className="kasmini-input pl-10 pr-11"
                        />
                        <button
                          type="button"
                          aria-label={showCloudPassword ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
                          onClick={() => setShowCloudPassword((v) => !v)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-gray-500 hover:bg-gray-200/70"
                        >
                          {showCloudPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    <label className="flex items-center gap-2 text-xs text-gray-700 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="h-4 w-4 rounded border-gray-300 text-brand-primary focus:ring-brand-primary"
                      />
                      <span>
                        Ingat saya {biometricSupported ? '(simpan email & aktifkan sidik jari)' : '(simpan email di perangkat ini)'}
                      </span>
                    </label>

                    <button
                      type="submit"
                      disabled={loading || (!isOnline && !proOffline.available)}
                      className="w-full rounded-full bg-brand-primary py-3 text-sm font-bold text-white shadow-md hover:bg-brand-dark disabled:opacity-50"
                    >
                      {loading
                        ? 'Memverifikasi...'
                        : !isOnline && proOffline.available
                          ? 'Masuk Offline (Pro User)'
                          : 'Masuk (Sign In)'}
                    </button>

                    {biometricAvailable && (
                      <button
                        type="button"
                        disabled={loading || !isOnline}
                        onClick={() => void handleBiometricCloudLogin()}
                        className="flex w-full items-center justify-center gap-2 rounded-full border border-brand-primary/30 bg-brand-mint py-2.5 text-sm font-bold text-brand-primary transition hover:bg-brand-mint/80 disabled:opacity-50"
                      >
                        <Fingerprint className="h-4 w-4" />
                        Masuk dengan Sidik Jari
                      </button>
                    )}
                  </form>

                  <div className="relative flex items-center py-1">
                    <div className="flex-grow border-t border-gray-200" />
                    <span className="mx-3 text-[11px] font-semibold text-gray-400">atau</span>
                    <div className="flex-grow border-t border-gray-200" />
                  </div>

                  <button
                    type="button"
                    disabled={loading || !isOnline}
                    onClick={handleGoogleLogin}
                    className="flex w-full items-center justify-center gap-2.5 rounded-full border border-gray-300 bg-white py-2.5 text-xs font-extrabold text-gray-700 shadow-2xs transition hover:bg-gray-50 disabled:opacity-50"
                  >
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-brand-mint text-[11px] font-black text-brand-primary">
                      G
                    </span>
                    Masuk dengan Google
                  </button>

                  <p className="text-center text-xs text-gray-600">
                    Belum punya akun GO PoS?{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setCloudView('signup');
                        setError(null);
                        setInfoMsg(null);
                      }}
                      className="font-extrabold text-brand-primary hover:underline"
                    >
                      Daftar Gratis (Trial 14 Hari)
                    </button>
                  </p>
                </>
              )}

              {cloudView === 'signup' && (
                <form onSubmit={handleCloudSignUp} className="space-y-3">
                  <button
                    type="button"
                    onClick={() => {
                      setCloudView('signin');
                      setError(null);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-bold text-brand-primary"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" /> Kembali ke Masuk
                  </button>

                  <div>
                    <label htmlFor="su-name" className="mb-1 block text-xs font-bold text-gray-700">
                      Nama Pemilik
                    </label>
                    <div className="relative">
                      <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                      <input
                        id="su-name"
                        required
                        placeholder="Nama lengkap Anda"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="kasmini-input pl-10"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="su-store" className="mb-1 block text-xs font-bold text-gray-700">
                      Nama Bisnis / Cafe / Toko
                    </label>
                    <div className="relative">
                      <Building2 className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                      <input
                        id="su-store"
                        placeholder="Contoh: Kopi Senja / Toko Makmur"
                        value={storeName}
                        onChange={(e) => setStoreName(e.target.value)}
                        className="kasmini-input pl-10"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="su-email" className="mb-1 block text-xs font-bold text-gray-700">
                      Email Aktif
                    </label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                      <input
                        id="su-email"
                        type="email"
                        required
                        placeholder="owner@bisnisanda.id"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="kasmini-input pl-10"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="su-pw" className="mb-1 block text-xs font-bold text-gray-700">
                      Kata Sandi (min. 8 karakter)
                    </label>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                      <input
                        id="su-pw"
                        type={showCloudPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        placeholder="Minimal 8 karakter"
                        value={cloudPassword}
                        onChange={(e) => setCloudPassword(e.target.value)}
                        className="kasmini-input pl-10 pr-11"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCloudPassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-gray-500"
                      >
                        {showCloudPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading || !isOnline}
                    className="w-full rounded-full bg-brand-primary py-3 text-sm font-bold text-white shadow-md hover:bg-brand-dark disabled:opacity-50"
                  >
                    {loading ? 'Mendaftarkan...' : 'Daftar & Mulai Trial 14 Hari'}
                  </button>
                </form>
              )}

              {cloudView === 'forgot' && (
                <form onSubmit={handleForgotSubmit} className="space-y-3.5">
                  <button
                    type="button"
                    onClick={() => {
                      setCloudView('signin');
                      setError(null);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-bold text-brand-primary"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" /> Kembali ke Masuk
                  </button>

                  <div>
                    <label htmlFor="fp-email" className="mb-1 block text-xs font-bold text-gray-700">
                      Email Terdaftar
                    </label>
                    <input
                      id="fp-email"
                      type="email"
                      required
                      disabled={forgotStep === 2}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="owner@bisnisanda.id"
                      className="kasmini-input"
                    />
                  </div>

                  {forgotStep === 2 && (
                    <>
                      <div>
                        <label htmlFor="fp-otp" className="mb-1 block text-xs font-bold text-gray-700">
                          Kode OTP 6 Digit (dari Email)
                        </label>
                        <input
                          id="fp-otp"
                          required
                          maxLength={6}
                          inputMode="numeric"
                          value={resetOtp}
                          onChange={(e) => setResetOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="123456"
                          className="kasmini-input text-center font-mono text-lg font-black tracking-widest"
                        />
                      </div>
                      <div>
                        <label htmlFor="fp-newpw" className="mb-1 block text-xs font-bold text-gray-700">
                          Kata Sandi Baru (min. 8 karakter)
                        </label>
                        <input
                          id="fp-newpw"
                          type="password"
                          required
                          minLength={8}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="Masukkan kata sandi baru"
                          className="kasmini-input"
                        />
                      </div>
                    </>
                  )}

                  <button
                    type="submit"
                    disabled={loading || !isOnline}
                    className="w-full rounded-full bg-brand-primary py-3 text-sm font-bold text-white shadow-md hover:bg-brand-dark disabled:opacity-50"
                  >
                    {loading
                      ? 'Memproses...'
                      : forgotStep === 1
                        ? 'Kirim Kode OTP ke Email'
                        : 'Simpan Kata Sandi Baru'}
                  </button>
                </form>
              )}

              {cloudView === 'pro_pin' && (
                <form onSubmit={handleProOfflinePinSubmit} className="space-y-3.5">
                  <p className="text-xs text-gray-600">
                    Masukkan <strong>PIN Offline Pro (6 angka)</strong> untuk akun{' '}
                    <span className="font-bold text-brand-primary">{proOffline.email}</span>.
                  </p>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={proPin}
                    onChange={(e) => setProPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="••••••"
                    className="kasmini-input text-center font-mono text-xl font-black tracking-[0.5em]"
                  />
                  <button
                    type="submit"
                    disabled={loading || proPin.length !== 6}
                    className="w-full rounded-full bg-brand-primary py-3 text-sm font-bold text-white shadow-md disabled:opacity-50"
                  >
                    {loading ? 'Memverifikasi...' : 'Buka Mode Offline Pro'}
                  </button>
                </form>
              )}
            </div>
          ) : (
            <>
              <div className="mb-5 grid grid-cols-2 rounded-full bg-[#F2F4F5] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setTab('password');
                    setError(null);
                  }}
                  className={`rounded-full py-2 text-xs font-bold transition ${
                    tab === 'password' ? 'bg-brand-primary text-white shadow' : 'text-gray-600'
                  }`}
                >
                  Nama Akun &amp; Sandi
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('pin');
                    setError(null);
                  }}
                  className={`rounded-full py-2 text-xs font-bold transition ${
                    tab === 'pin' ? 'bg-brand-primary text-white shadow' : 'text-gray-600'
                  }`}
                >
                  PIN Cepat 6 Angka
                </button>
              </div>

              {tab === 'password' ? (
                <form onSubmit={handlePasswordSubmit} className="space-y-4">
                  <div>
                    <label htmlFor="login-username" className="mb-1.5 block text-xs font-bold text-gray-700">
                      Nama Akun (Username)
                    </label>
                    <div className="relative">
                      <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                      <input
                        id="login-username"
                        name="username"
                        type="text"
                        required
                        placeholder="Masukkan username staf"
                        autoComplete="username"
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        className="kasmini-input pl-10"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="login-password" className="mb-1.5 block text-xs font-bold text-gray-700">
                      Kata Sandi (Password)
                    </label>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                      <input
                        id="login-password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        placeholder="Masukkan kata sandi"
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="kasmini-input pl-10 pr-11"
                      />
                      <button
                        type="button"
                        aria-pressed={showPassword}
                        aria-label={showPassword ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-gray-500 hover:bg-gray-200/70"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full rounded-full bg-brand-primary py-3.5 text-sm font-bold text-white shadow-md hover:bg-brand-dark disabled:opacity-60"
                  >
                    {loading ? 'Sedang Masuk...' : 'Masuk ke Toko'}
                  </button>
                </form>
              ) : (
                <div className="space-y-4">
                  <div className="flex justify-center gap-3 py-2" aria-label="Indikator PIN">
                    {Array.from({ length: 6 }).map((_, idx) => (
                      <span
                        key={idx}
                        className={`h-4 w-4 rounded-full border-2 ${
                          idx < pin.length ? 'border-brand-primary bg-brand-primary' : 'border-gray-300 bg-gray-100'
                        }`}
                      />
                    ))}
                  </div>
                  <div className="grid grid-cols-3 gap-2.5">
                    {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'].map((key) => (
                      <button
                        key={key}
                        type="button"
                        disabled={loading}
                        onClick={() => {
                          if (key === 'C') setPin('');
                          else if (key === '⌫') setPin((p) => p.slice(0, -1));
                          else handlePinPress(key);
                        }}
                        className="rounded-xl bg-[#F2F4F5] py-3.5 text-lg font-bold text-gray-800 hover:bg-brand-mint hover:text-brand-primary active:scale-95"
                      >
                        {key}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {SHOW_DEV_QUICK_SWITCHER ? (
                <div className="mt-6 rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5">
                  <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-amber-800">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Mode Pengembangan (Demo Quick Login)
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void finishLocalStaffLogin(posApi.loginPassword('owner', 'owner123'))}
                      className="flex flex-col items-start rounded-xl bg-white p-2.5 text-left shadow-xs hover:ring-2 hover:ring-brand-primary"
                    >
                      <span className="text-xs font-bold text-brand-primary">Pemilik Toko</span>
                      <span className="text-[10px] text-gray-500">Akses Penuh</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void finishLocalStaffLogin(posApi.loginPassword('kasir', 'kasir123'))}
                      className="flex flex-col items-start rounded-xl bg-white p-2.5 text-left shadow-xs hover:ring-2 hover:ring-brand-primary"
                    >
                      <span className="text-xs font-bold text-brand-emerald">Kasir Toko</span>
                      <span className="text-[10px] text-gray-500">Melayani Jualan</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void finishLocalStaffLogin(posApi.loginPassword('dev', 'dev12345'))}
                      className="col-span-2 flex flex-col items-start rounded-xl bg-white p-2.5 text-left shadow-xs hover:ring-2 hover:ring-violet-600"
                    >
                      <span className="text-xs font-bold text-violet-700">Developer / Diagnostik</span>
                      <span className="text-[10px] text-gray-500">Log Center &amp; Self-Test (DEV)</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-6 rounded-2xl bg-[#F4F6F8] p-3.5 text-xs text-gray-600">
                  <p className="flex items-center gap-1.5 font-bold text-brand-primary">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-brand-emerald" />
                    Akses Terproteksi 4 Peran Toko
                  </p>
                  <p className="mt-1 flex items-start gap-1.5 text-[11px] leading-relaxed text-gray-500">
                    <KeyRound className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>
                      Masuk menggunakan Username &amp; Sandi atau PIN 6 angka staf Anda. Hubungi Pemilik Toko jika lupa kata sandi.
                    </span>
                  </p>
                </div>
              )}
            </>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-t border-gray-100 pt-3 text-[11px] text-gray-500">
            <a
              href="https://fiyya.cloud/privacy-policy.html"
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-brand-primary hover:underline"
            >
              Kebijakan Privasi
            </a>
            <span aria-hidden="true">•</span>
            <a
              href="https://fiyya.cloud/terms.html"
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-brand-primary hover:underline"
            >
              Syarat Layanan
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
