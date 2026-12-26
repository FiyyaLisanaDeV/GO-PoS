import {
  ArrowRight,
  CheckCircle2,
  ChefHat,
  Coffee,
  LayoutGrid,
  Percent,
  ShieldCheck,
  Store,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { EDITION_META } from '../config/appEdition';
import {
  getOrCreateLocalDeviceId,
  loadCachedLicenseBundle,
  startDeviceTrial,
} from '../services/license/licenseClient';
import {
  calculateChargesSummary,
  createBusinessPreset,
  isMandatoryOnboardingDone,
  loadStoreModeConfig,
  markMandatoryOnboardingDone,
  saveStoreModeConfig,
  type BusinessMode,
  type StoreModeConfig,
  type TaxType,
  type UiMode,
} from '../services/settings/storeMode';
import { posApi } from '../services/transport';
import { usePosStore } from '../stores/usePosStore';
import { formatRoleLabel, formatRp } from '../utils/format';
import { ModalDialog } from './ModalDialog';

export const ONBOARDING_DISMISSED_KEY = 'kasmini_onboarding_done_v1';

export function OnboardingModal() {
  const { user, dashboard, onboardingOpen, setOnboardingOpen, refreshDashboard, showToast } =
    usePosStore();
  const navigate = useNavigate();

  const isOwner = user?.role === 'OWNER';
  const storeId = dashboard?.store.id;
  const mandatory = Boolean(isOwner && !isMandatoryOnboardingDone(storeId));

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [modeCfg, setModeCfg] = useState<StoreModeConfig>(() => loadStoreModeConfig(storeId));
  const [storeName, setStoreName] = useState('');
  const [storeAddress, setStoreAddress] = useState('');
  const [storePhone, setStorePhone] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!onboardingOpen) return;
    setStep(1);
    setModeCfg(loadStoreModeConfig(storeId));
    if (dashboard?.store) {
      const existingName = dashboard.store.name?.trim() || '';
      setStoreName(
        existingName === 'ARISCA PLASTIK' || existingName === 'GO PoS' ? '' : existingName,
      );
      setStoreAddress(dashboard.store.address || '');
      setStorePhone(dashboard.store.phone || '');
    }
  }, [dashboard, onboardingOpen, storeId]);

  if (!user || !onboardingOpen) return null;

  const handleChooseBusinessMode = (businessMode: BusinessMode) => {
    setModeCfg((prev) => createBusinessPreset(businessMode, prev.uiMode));
  };

  const handleChooseUiMode = (uiMode: UiMode) => {
    setModeCfg((prev) => ({ ...prev, uiMode }));
  };

  const handleCompleteOnboarding = async () => {
    const cleanName = storeName.trim();
    if (!cleanName) {
      showToast('Nama bisnis / outlet wajib diisi terlebih dahulu', 'error');
      return;
    }
    setSaving(true);
    try {
      const savedCfg = saveStoreModeConfig(storeId, modeCfg);
      const taxRateBps =
        savedCfg.taxType === 'NONE' ? 0 : Math.round(savedCfg.taxRatePct * 100);

      if (dashboard) {
        await posApi.updateStore({
          name: cleanName,
          address: storeAddress.trim(),
          phone: storePhone.trim(),
          receipt_header: dashboard.store.receipt_header || cleanName,
          receipt_footer: dashboard.store.receipt_footer || 'Terima kasih atas kunjungan Anda!',
          tax_rate_bps: taxRateBps,
          allow_neg_stock: dashboard.store.allow_neg_stock,
        });
        await refreshDashboard();
      }

      markMandatoryOnboardingDone(storeId);
      try {
        window.localStorage.setItem(ONBOARDING_DISMISSED_KEY, 'true');
      } catch {
        // ignore
      }

      if (!loadCachedLicenseBundle()) {
        void startDeviceTrial({
          tenant_id: storeId || 'store_default',
          store_name: cleanName,
          device_id: getOrCreateLocalDeviceId(),
        }).catch(() => {});
      }
      void import('../services/auth/cloudAuth')
        .then((m) =>
          m.syncCloudProfile({
            store_name: cleanName,
            business_mode: savedCfg.businessMode,
          }),
        )
        .catch(() => {});

      showToast(
        savedCfg.businessMode === 'CAFE_FNB'
          ? `GO PoS siap! Mode Cafe/F&B (${savedCfg.uiMode === 'SIMPLE' ? 'Simple' : 'Penuh'}) aktif.`
          : `GO PoS siap! Mode Toko Kelontong (${savedCfg.uiMode === 'SIMPLE' ? 'Simple' : 'Penuh'}) aktif.`,
      );
      setOnboardingOpen(false);
    } finally {
      setSaving(false);
    }
  };

  // Non-OWNER staff quick role guide (dismissible)
  if (!isOwner) {
    return (
      <ModalDialog
        open={onboardingOpen}
        onClose={() => setOnboardingOpen(false)}
        title={`Panduan Singkat — ${formatRoleLabel(user.role)}`}
        size="md"
      >
        <div className="space-y-4">
          <div className="rounded-2xl bg-brand-mint p-4 text-xs text-brand-primary">
            <p className="font-extrabold">Selamat datang, {user.full_name}!</p>
            <p className="mt-1">
              Anda masuk sebagai <strong>{formatRoleLabel(user.role)}</strong>. Gunakan menu{' '}
              <strong>Kasir</strong> untuk melayani transaksi cepat atau menu di sidebar kiri sesuai
              hak akses Anda.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setOnboardingOpen(false);
              navigate('/cashier');
            }}
            className="w-full rounded-xl bg-brand-primary py-3 text-xs font-extrabold text-white"
          >
            Mulai Bekerja
          </button>
        </div>
      </ModalDialog>
    );
  }

  const preview = calculateChargesSummary(100_000, modeCfg, 'DINE_IN');

  return (
    <ModalDialog
      open={onboardingOpen}
      onClose={() => {
        if (!mandatory) setOnboardingOpen(false);
      }}
      dismissible={!mandatory}
      title={
        mandatory
          ? 'Persiapan Wajib GO PoS — Pilih Mode Kasir'
          : 'Pengaturan Ulang Mode & Profil Bisnis'
      }
      size="lg"
    >
      <div className="space-y-4">
        {/* Step Progress Indicator */}
        <div className="grid grid-cols-3 gap-2 text-[11px] font-bold">
          {[
            [1, '1. Mode Kasir'],
            [2, '2. Profil & Pajak'],
            [3, '3. Siap Pakai'],
          ].map(([num, label]) => (
            <div
              key={num}
              className={`rounded-xl px-3 py-2 text-center ${
                step === num
                  ? 'bg-brand-primary text-white'
                  : step > (num as number)
                    ? 'bg-brand-mint text-brand-primary'
                    : 'bg-gray-100 text-gray-500'
              }`}
            >
              {label}
            </div>
          ))}
        </div>

        {/* STEP 1: PILIH MODE KASIR & TAMPILAN */}
        {step === 1 && (
          <div className="space-y-4">
            <div className="space-y-2">
              {EDITION_META.defaults.lockedBusinessMode ? (
                <div className="rounded-2xl border-2 border-brand-primary bg-brand-mint/70 p-4">
                  <div className="flex items-center gap-3">
                    <img
                      src={EDITION_META.logoPath}
                      alt={EDITION_META.appName}
                      className="h-11 w-11 rounded-xl shadow-xs"
                    />
                    <div>
                      <p className="text-sm font-extrabold text-brand-primary">
                        Selamat Datang di {EDITION_META.appName}
                      </p>
                      <p className="mt-0.5 text-xs text-gray-700">{EDITION_META.description}</p>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  <p className="text-xs font-extrabold text-gray-800">
                    Pilih Jenis Usaha Anda (Menentukan Fitur Kasir &amp; Pajak):
                  </p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => handleChooseBusinessMode('RETAIL')}
                      className={`flex flex-col gap-2 rounded-2xl border-2 p-4 text-left transition ${
                        modeCfg.businessMode === 'RETAIL' || modeCfg.businessMode === 'KELONTONG'
                          ? 'border-brand-primary bg-brand-mint/70'
                          : 'border-gray-200 bg-white hover:border-gray-300'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-primary text-white">
                          <Store className="h-5 w-5" />
                        </div>
                        {(modeCfg.businessMode === 'RETAIL' || modeCfg.businessMode === 'KELONTONG') && (
                          <CheckCircle2 className="h-5 w-5 text-brand-primary" />
                        )}
                      </div>
                      <div>
                        <p className="text-sm font-extrabold text-gray-900">
                          Toko Kelontong / Retail &amp; Grosir
                        </p>
                        <p className="mt-1 text-xs text-gray-600">
                          Scan barcode cepat, multi-satuan (Pcs/Lusin/Dus), harga grosir bertingkat,
                          stok anti-bocor, dan opsi PPN.
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleChooseBusinessMode('CAFE_FNB')}
                      className={`flex flex-col gap-2 rounded-2xl border-2 p-4 text-left transition ${
                        modeCfg.businessMode === 'CAFE_FNB'
                          ? 'border-brand-primary bg-brand-mint/70'
                          : 'border-gray-200 bg-white hover:border-gray-300'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-primary text-white">
                          <Coffee className="h-5 w-5" />
                        </div>
                        {modeCfg.businessMode === 'CAFE_FNB' && (
                          <CheckCircle2 className="h-5 w-5 text-brand-primary" />
                        )}
                      </div>
                      <div>
                        <p className="text-sm font-extrabold text-gray-900">
                          Cafe / Resto / Franchise F&amp;B
                        </p>
                        <p className="mt-1 text-xs text-gray-600">
                          Dine-In/Take Away/Delivery, No. Meja, Open Bill, Stiker Order Gelas, Tiket
                          Dapur, Inventory Dapur (BOM), PB1 &amp; Service Charge.
                        </p>
                      </div>
                    </button>
                  </div>
                </>
              )}
            </div>

            <div className="space-y-2">
              <p className="text-xs font-extrabold text-gray-800">
                Pilih Mode Tampilan Menu:
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleChooseUiMode('SIMPLE')}
                  className={`flex items-start gap-2.5 rounded-xl border-2 p-3 text-left transition ${
                    modeCfg.uiMode === 'SIMPLE'
                      ? 'border-brand-primary bg-brand-primary text-white'
                      : 'border-gray-200 bg-white text-gray-800'
                  }`}
                >
                  <LayoutGrid className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <p className="text-xs font-extrabold">Mode Simple</p>
                    <p className="text-[11px] opacity-85">
                      6-7 menu inti harian. Ringkas &amp; cepat dipelajari.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handleChooseUiMode('FULL')}
                  className={`flex items-start gap-2.5 rounded-xl border-2 p-3 text-left transition ${
                    modeCfg.uiMode === 'FULL'
                      ? 'border-brand-primary bg-brand-primary text-white'
                      : 'border-gray-200 bg-white text-gray-800'
                  }`}
                >
                  <ChefHat className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <p className="text-xs font-extrabold">Mode Penuh</p>
                    <p className="text-[11px] opacity-85">
                      Semua 15+ modul (Grosir, HPP, Pajak, Audit, Resi).
                    </p>
                  </div>
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setStep(2)}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand-primary py-3 text-xs font-extrabold text-white hover:bg-brand-dark"
            >
              <span>Lanjut ke Profil Bisnis &amp; Pajak</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* STEP 2: IDENTITAS BISNIS & PRESET PAJAK */}
        {step === 2 && (
          <div className="space-y-4">
            <div className="space-y-2.5">
              <div>
                <label className="mb-1 block text-xs font-bold text-gray-700">
                  Nama Bisnis / Cabang <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  placeholder={
                    modeCfg.businessMode === 'CAFE_FNB'
                      ? 'Contoh: Kopi Senja Cabang Bekasi'
                      : 'Contoh: Toko Sembako Berkah'
                  }
                  className="kasmini-input font-bold"
                />
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold text-gray-700">
                    Nomor WhatsApp Bisnis
                  </label>
                  <input
                    type="tel"
                    value={storePhone}
                    onChange={(e) => setStorePhone(e.target.value)}
                    placeholder="0812xxxxxxxx"
                    className="kasmini-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-gray-700">
                    Alamat / Kota Outlet
                  </label>
                  <input
                    type="text"
                    value={storeAddress}
                    onChange={(e) => setStoreAddress(e.target.value)}
                    placeholder="Jl. Merdeka No. 10, Jakarta"
                    className="kasmini-input"
                  />
                </div>
              </div>
            </div>

            {/* Pajak & Service Charge Preset */}
            <div className="rounded-2xl border border-gray-200 bg-gray-50 p-3.5 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-brand-primary">
                <Percent className="h-4 w-4" />
                <span>Pajak &amp; Service Charge ({modeCfg.businessMode === 'CAFE_FNB' ? 'Preset Cafe/F&B' : 'Preset Retail'})</span>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['NONE', 'Tanpa Pajak'],
                    ['PPN', 'PPN (11%)'],
                    ['PB1', 'PB1 (10%)'],
                  ] as Array<[TaxType, string]>
                ).map(([t, lbl]) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() =>
                      setModeCfg((prev) => ({
                        ...prev,
                        taxType: t,
                        taxRatePct: t === 'PB1' ? 10 : t === 'PPN' ? 11 : 0,
                      }))
                    }
                    className={`rounded-lg py-2 text-[11px] font-bold ${
                      modeCfg.taxType === t
                        ? 'bg-brand-primary text-white'
                        : 'border border-gray-200 bg-white text-gray-700'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              {modeCfg.businessMode === 'CAFE_FNB' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-gray-600">
                      Service Charge (%)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="20"
                      step="0.5"
                      value={modeCfg.serviceChargePct}
                      onChange={(e) =>
                        setModeCfg((prev) => ({
                          ...prev,
                          serviceChargePct: Number(e.target.value) || 0,
                        }))
                      }
                      className="kasmini-input"
                    />
                  </div>
                  <label className="flex items-center gap-1.5 self-end rounded-xl border border-gray-200 bg-white px-2.5 py-2.5 text-[11px] font-semibold">
                    <input
                      type="checkbox"
                      checked={modeCfg.serviceChargeDineInOnly}
                      onChange={(e) =>
                        setModeCfg((prev) => ({
                          ...prev,
                          serviceChargeDineInOnly: e.target.checked,
                        }))
                      }
                    />
                    <span>Hanya Dine-In</span>
                  </label>
                </div>
              )}

              <div className="rounded-xl bg-white p-2.5 text-[11px] border border-gray-200">
                Contoh belanja <strong>Rp 100.000</strong> →{' '}
                {preview.serviceChargeAmount > 0 && (
                  <>SC {formatRp(preview.serviceChargeAmount)} + </>
                )}
                {preview.taxAmount > 0 && (
                  <>
                    {preview.taxLabel} {formatRp(preview.taxAmount)} →{' '}
                  </>
                )}
                <strong className="text-brand-primary">Total {formatRp(preview.grandTotal)}</strong>
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-xs font-bold text-gray-700"
              >
                Kembali
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!storeName.trim()) {
                    showToast('Masukkan nama bisnis / cabang terlebih dahulu', 'error');
                    return;
                  }
                  setStep(3);
                }}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-brand-primary py-3 text-xs font-extrabold text-white"
              >
                <span>Tinjau &amp; Selesai</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: KONFIRMASI & MULAI */}
        {step === 3 && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-emerald-200 bg-brand-mint p-4 space-y-2 text-xs text-brand-primary">
              <div className="flex items-center gap-2 font-extrabold text-sm">
                <ShieldCheck className="h-5 w-5" />
                <span>Ringkasan Pengaturan Awal GO PoS</span>
              </div>
              <p>
                <strong>Nama Bisnis:</strong> {storeName.trim() || '-'}
              </p>
              <p>
                <strong>Mode Kasir:</strong>{' '}
                {modeCfg.businessMode === 'CAFE_FNB'
                  ? 'Cafe / Resto / Franchise F&B'
                  : 'Toko Kelontong / Retail & Grosir'}
              </p>
              <p>
                <strong>Mode Tampilan:</strong>{' '}
                {modeCfg.uiMode === 'SIMPLE' ? 'Mode Simple (Ringkas)' : 'Mode Penuh (Semua Modul)'}
              </p>
              <p>
                <strong>Pajak &amp; Biaya:</strong>{' '}
                {modeCfg.taxType === 'NONE'
                  ? 'Tanpa Pajak (0%)'
                  : `${modeCfg.taxType} ${modeCfg.taxRatePct}%`}
                {modeCfg.businessMode === 'CAFE_FNB' && modeCfg.serviceChargePct > 0
                  ? ` + Service Charge ${modeCfg.serviceChargePct}%`
                  : ''}
              </p>
              <p className="text-[11px] opacity-85">
                Trial Gratis 14 Hari akan otomatis aktif. Anda tetap bisa mengubah mode atau pajak kapan saja di menu Pengaturan Toko.
              </p>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-xs font-bold text-gray-700"
              >
                Ubah
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleCompleteOnboarding()}
                className="flex-1 rounded-xl bg-brand-primary py-3 text-xs font-extrabold text-white hover:bg-brand-dark disabled:opacity-60"
              >
                {saving ? 'Menyimpan...' : 'Simpan & Mulai Pakai GO PoS'}
              </button>
            </div>
          </div>
        )}
      </div>
    </ModalDialog>
  );
}
