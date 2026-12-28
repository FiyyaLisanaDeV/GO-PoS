import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ShieldCheck, WifiOff, LogIn, UserPlus } from 'lucide-react';
import { EDITION_META } from '../config/appEdition';
import {
  cloudSignIn,
  cloudSignUp,
  evaluateOfflineAccessGate,
  loadCloudSession,
  onCloudSessionChange,
  syncProfileOnStartup,
  type StoredCloudSession,
} from '../services/auth/cloudAuth';
import { syncUmkmOutletNow } from '../services/umkm/umkmSyncClient';

interface OnlineProfileGateProps {
  children: React.ReactNode;
  /** Untuk unit test jsdom agar bisa menguji gate secara eksplisit */
  forceEnforce?: boolean;
}

function shouldEnforceGate(forceEnforce?: boolean): boolean {
  if (forceEnforce) return true;
  if (!EDITION_META.features.umkmAgent) return false;
  if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '')) {
    return false;
  }
  return true;
}

export function OnlineProfileGate({ children, forceEnforce }: OnlineProfileGateProps) {
  const active = shouldEnforceGate(forceEnforce);
  const [session, setSession] = useState<StoredCloudSession | null>(() => loadCloudSession());
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  );
  const [sessionVerifiedOnline, setSessionVerifiedOnline] = useState<boolean>(false);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [authTab, setAuthTab] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [storeName, setStoreName] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authErr, setAuthErr] = useState('');

  const runInitialSync = useCallback(async () => {
    if (!active) return;
    setSyncing(true);
    setStatusMessage('Menyinkronkan profil akun & data terbaru...');
    const res = await syncProfileOnStartup();
    if (res.ok && res.session) {
      if (EDITION_META.features.umkmAgent) {
        await syncUmkmOutletNow().catch(() => {});
      }
      setSession(res.session);
      setSessionVerifiedOnline(true);
      setStatusMessage('');
    } else if (res.status === 'AUTH_REQUIRED') {
      setSession(null);
      setSessionVerifiedOnline(false);
      setStatusMessage(res.message || 'Silakan masuk menggunakan akun cloud Anda.');
    } else {
      setStatusMessage(
        res.message ||
          'Koneksi internet diperlukan untuk sinkronisasi profil & data awal saat membuka aplikasi.',
      );
    }
    setSyncing(false);
  }, [active]);

  useEffect(() => {
    if (!active) return;
    const unsub = onCloudSessionChange((next) => setSession(next));
    const onOnline = () => {
      setIsOnline(true);
      void runInitialSync();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    if (loadCloudSession()?.session_token) {
      void runInitialSync();
    }
    return () => {
      unsub();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [active, runInitialSync]);

  if (!active) {
    return <>{children}</>;
  }

  const decision = evaluateOfflineAccessGate({
    session,
    isOnline,
    sessionVerifiedOnline,
  });

  if (decision.status === 'ALLOW_ONLINE' || decision.status === 'ALLOW_PRO_OFFLINE') {
    return (
      <>
        {decision.status === 'ALLOW_PRO_OFFLINE' && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs text-amber-900 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-medium">
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
              Mode Pro Offline aktif sementara — transaksi tersimpan lokal &amp; otomatis tersinkron saat online.
            </span>
            <button
              type="button"
              onClick={() => void runInitialSync()}
              className="text-xs font-semibold underline shrink-0"
            >
              Cek Koneksi
            </button>
          </div>
        )}
        {children}
      </>
    );
  }

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthErr('');
    setAuthBusy(true);
    try {
      if (authTab === 'login') {
        const res = await cloudSignIn({ email: email.trim(), password });
        if (EDITION_META.features.umkmAgent) {
          await syncUmkmOutletNow().catch(() => {});
        }
        setSession(loadCloudSession());
        setSessionVerifiedOnline(true);
        setStatusMessage('');
        if (!res.account) setAuthErr('Gagal memuat profil akun.');
      } else {
        await cloudSignUp({
          email: email.trim(),
          password,
          full_name: fullName.trim() || 'Pemilik Usaha',
          store_name: storeName.trim() || 'Outlet UMKM',
          business_mode: EDITION_META.defaults.businessMode,
        });
        if (EDITION_META.features.umkmAgent) {
          await syncUmkmOutletNow().catch(() => {});
        }
        setSession(loadCloudSession());
        setSessionVerifiedOnline(true);
        setStatusMessage('');
      }
    } catch (err) {
      setAuthErr(err instanceof Error ? err.message : 'Gagal masuk ke server cloud.');
    } finally {
      setAuthBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-lg border border-slate-200 p-6 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-brand-primary text-white flex items-center justify-center shrink-0">
            {decision.status === 'AUTH_REQUIRED' ? (
              <ShieldCheck className="w-6 h-6" />
            ) : (
              <WifiOff className="w-6 h-6" />
            )}
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">{EDITION_META.appName}</h1>
            <p className="text-xs text-slate-500">
              {decision.status === 'AUTH_REQUIRED'
                ? 'Masuk Akun Cloud untuk Sinkronisasi Profil & Data'
                : 'Sinkronisasi Data Awal Diperlukan'}
            </p>
          </div>
        </div>

        {decision.status === 'AUTH_REQUIRED' ? (
          <>
            <div className="grid grid-cols-2 gap-2 bg-slate-100 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setAuthTab('login');
                  setAuthErr('');
                }}
                className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 ${
                  authTab === 'login' ? 'bg-brand-primary text-white' : 'text-slate-600'
                }`}
              >
                <LogIn className="w-3.5 h-3.5" /> Masuk
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('signup');
                  setAuthErr('');
                }}
                className={`py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 ${
                  authTab === 'signup' ? 'bg-brand-primary text-white' : 'text-slate-600'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" /> Daftar Baru
              </button>
            </div>

            <form onSubmit={handleAuthSubmit} className="space-y-3">
              {authTab === 'signup' && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Nama Pemilik
                    </label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Contoh: Budi Santoso"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Nama Merchant / Konter
                    </label>
                    <input
                      type="text"
                      required
                      value={storeName}
                      onChange={(e) => setStoreName(e.target.value)}
                      placeholder="Contoh: Agen BRILink Berkah"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                    />
                  </div>
                </>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@domain.com"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Kata Sandi
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimal 8 karakter"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
              </div>
              {(authErr || statusMessage) && (
                <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700 font-medium">
                  {authErr || statusMessage}
                </div>
              )}
              <button
                type="submit"
                disabled={authBusy}
                className="w-full py-3 rounded-xl bg-brand-primary hover:bg-brand-dark text-white text-sm font-bold disabled:opacity-60"
              >
                {authBusy
                  ? 'Menghubungkan ke Server...'
                  : authTab === 'login'
                    ? 'Masuk & Sinkronkan Data'
                    : 'Daftar & Mulai Sekarang'}
              </button>
            </form>
          </>
        ) : (
          <div className="space-y-4">
            <div className="rounded-xl bg-brand-mint border border-brand-primary/20 p-3.5 text-xs text-slate-700 leading-relaxed">
              {statusMessage || decision.reason}
            </div>
            <p className="text-xs text-slate-500">
              Setiap pertama kali membuka aplikasi, koneksi internet diperlukan untuk memverifikasi
              profil akun terdaftar, status lisensi, dan menyinkronkan data terbaru lintas HP.
            </p>
            <button
              type="button"
              disabled={syncing}
              onClick={() => void runInitialSync()}
              className="w-full py-3 rounded-xl bg-brand-primary hover:bg-brand-dark text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Menyinkronkan...' : 'Coba Sinkronisasi Lagi'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
