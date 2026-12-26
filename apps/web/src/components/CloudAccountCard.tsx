import {
  CheckCircle2,
  Cloud,
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  cloudDeleteAccount,
  cloudSignOut,
  getProOfflineStatus,
  listCloudDevices,
  loadCloudSession,
  onCloudSessionChange,
  refreshCloudSessionOnline,
  revokeCloudDevice,
  setProOfflinePin,
  type CloudSessionDevice,
  type StoredCloudSession,
} from '../services/auth/cloudAuth';
import { usePosStore } from '../stores/usePosStore';

export function CloudAccountCard() {
  const [session, setSession] = useState<StoredCloudSession | null>(() => loadCloudSession());
  const [proStatus, setProStatus] = useState(() => getProOfflineStatus());
  const [devices, setDevices] = useState<CloudSessionDevice[]>([]);
  const [showDevices, setShowDevices] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteSecret, setDeleteSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const { resetSession, showToast } = usePosStore();
  const navigate = useNavigate();

  useEffect(() => {
    return onCloudSessionChange((next) => {
      setSession(next);
      setProStatus(getProOfflineStatus());
    });
  }, []);

  const handleRefresh = async () => {
    setBusy(true);
    try {
      const updated = await refreshCloudSessionOnline();
      setSession(updated);
      setProStatus(getProOfflineStatus());
      showToast(
        updated?.pro_offline_eligible
          ? 'Sesi Cloud & Login Offline Pro berhasil disegarkan!'
          : 'Status Akun Cloud disegarkan (Mode Online-Only).',
      );
    } catch {
      showToast('Gagal menyegarkan akun cloud (periksa koneksi internet)', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await setProOfflinePin(pinInput.trim());
      setPinInput('');
      setProStatus(getProOfflineStatus());
      showToast('PIN Offline Pro (6 angka) berhasil disimpan!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan PIN', 'error');
    }
  };

  const handleLoadDevices = async () => {
    if (showDevices) {
      setShowDevices(false);
      return;
    }
    setBusy(true);
    try {
      const list = await listCloudDevices();
      setDevices(list);
      setShowDevices(true);
    } catch {
      showToast('Gagal memuat daftar perangkat aktif', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeDevice = async (sessionId: string) => {
    try {
      await revokeCloudDevice(sessionId);
      setDevices((prev) => prev.filter((d) => d.session_id !== sessionId));
      showToast('Sesi perangkat berhasil dicabut.');
    } catch {
      showToast('Gagal mencabut sesi perangkat', 'error');
    }
  };

  const handleCloudSignOut = async () => {
    setBusy(true);
    try {
      await cloudSignOut();
      resetSession();
      showToast('Anda telah keluar dari Akun Cloud GO PoS.');
      navigate('/login', { replace: true });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) return;
    setBusy(true);
    try {
      const res = await cloudDeleteAccount(
        session.account.has_password
          ? { password: deleteSecret }
          : { confirm_text: deleteSecret },
      );
      setDeleteOpen(false);
      setDeleteSecret('');
      resetSession();
      showToast(res.message);
      navigate('/login', { replace: true });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus akun', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="kasmini-card space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-mint text-brand-primary">
            <Cloud className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-gray-900">Akun Cloud &amp; Login Offline Pro</h3>
            <p className="text-xs text-gray-500">
              {session
                ? `${session.account.email} • ${session.account.has_google ? 'Google' : 'Email'}`
                : 'Belum terhubung ke Akun Cloud GO PoS'}
            </p>
          </div>
        </div>
        {session && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleRefresh()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-1.5 text-xs font-bold text-brand-primary hover:bg-brand-mint"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
            Segarkan
          </button>
        )}
      </div>

      {/* Status Pro Offline Login */}
      <div
        className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-xs ${
          proStatus.available
            ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
            : 'border-amber-200 bg-amber-50 text-amber-900'
        }`}
      >
        {proStatus.available ? (
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
        ) : (
          <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
        )}
        <div>
          <p className="font-extrabold">
            {proStatus.available
              ? 'Login Offline Pro Aktif (Ed25519 Terverifikasi)'
              : 'Mode Login Mutlak Online (Trial / Non-Pro)'}
          </p>
          <p className="mt-0.5 text-[11px] opacity-90">
            {proStatus.available && proStatus.leaseExpiresAtUnix
              ? `Perangkat ini dapat masuk tanpa internet hingga ${new Date(
                  proStatus.leaseExpiresAtUnix * 1000,
                ).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })}.`
              : 'Upgrade ke paket Pro (Rp 80.000/bulan) untuk mengaktifkan fitur Login Offline saat internet padam.'}
          </p>
        </div>
      </div>

      {/* Pengaturan PIN Offline Pro 6 Digit (khusus Pro aktif) */}
      {proStatus.available && (
        <form onSubmit={handleSavePin} className="space-y-2 rounded-xl border border-gray-200 bg-gray-50 p-3.5">
          <div className="flex items-center justify-between">
            <label htmlFor="pro-offline-pin" className="flex items-center gap-1.5 text-xs font-bold text-gray-800">
              <KeyRound className="h-3.5 w-3.5 text-brand-primary" />
              PIN Offline Pro (6 Angka)
            </label>
            {proStatus.hasPin && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700">
                <CheckCircle2 className="h-3 w-3" /> Sudah diatur
              </span>
            )}
          </div>
          <p className="text-[11px] text-gray-500">
            Memungkinkan masuk cepat saat offline (sangat disarankan bagi pengguna Pro yang mendaftar lewat Google).
          </p>
          <div className="flex gap-2">
            <input
              id="pro-offline-pin"
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="6 angka PIN baru"
              className="kasmini-input flex-1 text-center font-mono font-bold tracking-widest"
            />
            <button
              type="submit"
              disabled={pinInput.length !== 6}
              className="rounded-xl bg-brand-primary px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
            >
              Simpan PIN
            </button>
          </div>
        </form>
      )}

      {session ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handleLoadDevices()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50"
          >
            <Smartphone className="h-3.5 w-3.5" />
            {showDevices ? 'Tutup Daftar Perangkat' : 'Kelola Perangkat Aktif'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleCloudSignOut()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-100"
          >
            <LogOut className="h-3.5 w-3.5" />
            Keluar Akun Cloud
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setDeleteOpen((v) => !v);
              setDeleteSecret('');
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-red-300 bg-white px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Hapus Akun Permanen
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => navigate('/login')}
          className="w-full rounded-xl bg-brand-primary py-2.5 text-xs font-bold text-white hover:bg-brand-dark"
        >
          Masuk / Daftar Akun Cloud GO PoS
        </button>
      )}

      {deleteOpen && session && (
        <form
          onSubmit={handleDeleteAccount}
          className="space-y-2.5 rounded-xl border border-red-300 bg-red-50/80 p-3.5 text-xs text-red-900"
        >
          <p className="font-extrabold">Konfirmasi Penghapusan Akun Cloud Permanen</p>
          <p className="text-[11px] leading-relaxed">
            Seluruh data akun cloud ({session.account.email}) dan sesi perangkat akan dihapus permanen dari server GO PoS. Data transaksi lokal di perangkat ini tetap aman sampai Anda menghapus aplikasi.
          </p>
          <input
            type={session.account.has_password ? 'password' : 'text'}
            required
            value={deleteSecret}
            onChange={(e) => setDeleteSecret(e.target.value)}
            placeholder={
              session.account.has_password
                ? 'Masukkan kata sandi akun Anda'
                : 'Ketik HAPUS untuk konfirmasi'
            }
            className="kasmini-input bg-white"
          />
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={busy || !deleteSecret.trim()}
              className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {busy ? 'Menghapus...' : 'Ya, Hapus Akun Permanen'}
            </button>
            <button
              type="button"
              onClick={() => setDeleteOpen(false)}
              className="rounded-xl border border-gray-300 bg-white px-4 py-2 text-xs font-bold text-gray-700"
            >
              Batal
            </button>
          </div>
        </form>
      )}

      {showDevices && devices.length > 0 && (
        <div className="space-y-1.5 rounded-xl border border-gray-200 bg-white p-3">
          <p className="text-[11px] font-extrabold uppercase tracking-wide text-gray-500">
            Perangkat Aktif ({devices.length})
          </p>
          {devices.map((d) => (
            <div
              key={d.session_id}
              className="flex items-center justify-between gap-2 rounded-lg bg-gray-50 px-3 py-2 text-xs"
            >
              <div className="min-w-0">
                <p className="truncate font-bold text-gray-800">
                  {d.device_name || d.device_id} ({d.platform})
                </p>
                <p className="text-[10px] text-gray-500">
                  Login: {new Date(d.created_at_unix * 1000).toLocaleDateString('id-ID')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleRevokeDevice(d.session_id)}
                className="inline-flex items-center gap-1 rounded-lg bg-red-50 px-2 py-1 text-[11px] font-bold text-red-700 hover:bg-red-100"
              >
                <Trash2 className="h-3 w-3" /> Cabut
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-gray-100 pt-2.5 text-[11px] text-gray-500">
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
        <span aria-hidden="true">•</span>
        <a
          href="https://fiyya.cloud/delete-account.html"
          target="_blank"
          rel="noreferrer"
          className="font-semibold text-red-700 hover:underline"
        >
          Hapus Akun via Web
        </a>
      </div>
    </div>
  );
}
