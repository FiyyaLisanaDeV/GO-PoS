import {
  Activity,
  AlertTriangle,
  ArrowUpCircle,
  BarChart3,
  BookOpenCheck,
  Boxes,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Keyboard,
  KeyRound,
  Landmark,
  LogOut,
  Menu,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Printer,
  ReceiptText,
  RefreshCw,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  ShoppingCart,
  Sparkles,
  Store,
  Tag,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ModalDialog } from './ModalDialog';
import { ReleaseNotesList } from './ReleaseNotesList';
import { EDITION_META } from '../config/appEdition';
import { cloudSignOut } from '../services/auth/cloudAuth';
import { logCenter } from '../services/diagnostics/logCenter';
import { useStoreModeConfig } from '../services/settings/storeMode';
import { posApi } from '../services/transport';
import { triggerHaptic } from '../services/hardware/haptics';
import {
  applyStagedWebPatchSafely,
  checkForAppUpdate,
  dismissUpdateVersionForSession,
  formatBytesShort,
  getInstalledAppVersion,
  getPatchStatus,
  getPendingPostUpdateNotice,
  installAppUpdate,
  isAutoStagePatchEnabled,
  isAutoUpdateCheckEnabled,
  isUpdateVersionDismissed,
  markPostUpdateNoticeSeen,
  notifyPatchBootHealthy,
  scheduleStagedPatchForNextLaunch,
  stageWebPatchInBackground,
  type PatchStatusSnapshot,
  type PostUpdateNotice,
  type UpdateCheckResult,
  type UpdateProgressEvent,
} from '../services/updater/appUpdater';
import { usePosStore } from '../stores/usePosStore';
import type { PermissionKey } from '../types/pos';
import { canUser, formatRoleLabel } from '../utils/format';

type NavGroupId = 'operasional' | 'inventori' | 'keuangan' | 'sistem';

interface NavEntry {
  label: string;
  cafeLabel?: string;
  financeLabel?: string;
  to: string;
  icon: typeof Store;
  group: NavGroupId;
  core?: boolean;
  retailOnly?: boolean;
  perm?: PermissionKey | PermissionKey[];
}

const NAV_GROUPS: Array<{ id: NavGroupId; title: string }> = [
  { id: 'operasional', title: 'Operasional Harian' },
  { id: 'inventori', title: 'Produk & Stok' },
  { id: 'keuangan', title: 'Keuangan & Pajak' },
  { id: 'sistem', title: 'Tim & Pengaturan' },
];

const NAV_ITEMS: NavEntry[] = [
  { label: 'Beranda Toko', cafeLabel: 'Beranda Outlet', to: '/', icon: Store, group: 'operasional', core: true },
  { label: 'Kasir / Transaksi', cafeLabel: 'Kasir Order', to: '/cashier', icon: ShoppingCart, group: 'operasional', core: true, perm: 'checkout' },
  {
    label: 'Riwayat Nota',
    cafeLabel: 'Riwayat Order',
    to: '/transactions',
    icon: ReceiptText,
    group: 'operasional',
    core: true,
    perm: ['checkout', 'finance_readonly', 'view_reports'],
  },
  { label: 'Pelanggan', to: '/customers', icon: Users, group: 'operasional', perm: 'manage_customers' },
  { label: 'Daftar Barang', cafeLabel: 'Daftar Menu', to: '/products', icon: Package, group: 'inventori', core: true, perm: 'manage_products' },
  { label: 'Manajemen Stok', cafeLabel: 'Stok & Dapur (BOM)', to: '/stock', icon: Boxes, group: 'inventori', core: true, perm: 'manage_stock' },
  { label: 'Harga Grosir', to: '/wholesale', icon: Tag, group: 'inventori', retailOnly: true, perm: 'manage_wholesale' },
  { label: 'Cetak Resi', to: '/shipping', icon: Printer, group: 'inventori', retailOnly: true, perm: 'print_shipping_label' },
  { label: 'Laporan Usaha', to: '/reports', icon: BarChart3, group: 'keuangan', core: true, perm: 'view_reports' },
  { label: 'Pengeluaran', to: '/expenses', icon: Wallet, group: 'keuangan', perm: ['manage_expenses', 'finance_readonly'] },
  { label: 'Pajak Toko', cafeLabel: 'Pajak & PB1', to: '/tax', icon: Landmark, group: 'keuangan', perm: ['view_reports', 'finance_readonly'] },
  { label: 'Modal & HPP', to: '/costing', icon: Calculator, group: 'keuangan', perm: 'manage_costing' },
  {
    label: 'Pengawasan & Audit',
    financeLabel: 'Setoran Kasir',
    to: '/fraud-audit',
    icon: ShieldAlert,
    group: 'sistem',
    perm: ['view_audit_fraud', 'finance_readonly'],
  },
  { label: 'Kelola Karyawan', to: '/security', icon: Shield, group: 'sistem', perm: 'manage_users' },
  { label: 'Pengaturan Toko', to: '/settings', icon: Settings, group: 'sistem', core: true, perm: 'manage_settings' },
  { label: 'Log Center', to: '/logs', icon: Activity, group: 'sistem', perm: 'view_diagnostics' },
  { label: 'Ganti Sandi', to: '/change-password', icon: KeyRound, group: 'sistem' },
];

const UMKM_NAV_ITEMS: NavEntry[] = [
  { label: 'Kasir', to: '/', icon: Wallet, group: 'operasional', core: true },
  { label: 'Stok', to: '/umkm-stock', icon: Boxes, group: 'inventori', core: true },
  { label: 'Rekap', to: '/umkm-recap', icon: BarChart3, group: 'keuangan', core: true },
  { label: 'Lainnya', to: '/umkm-more', icon: Settings, group: 'sistem', core: true },
];

const SIDEBAR_PREF_KEY = 'kasmini_sidebar_expanded_v1';

interface AppShellProps {
  drawerOpen: boolean;
  onCloseDrawer: () => void;
  children: ReactNode;
}

export function AppShell({ drawerOpen, onCloseDrawer, children }: AppShellProps) {
  const {
    user,
    dashboard,
    cart,
    resetSession,
    recordRoute,
    setOnboardingOpen,
    setMobileDrawerOpen,
    syncReport,
    runSync,
    toast,
    showToast,
  } = usePosStore();
  const location = useLocation();
  const navigate = useNavigate();
  const drawerRef = useRef<HTMLDialogElement>(null);
  const toastPopoverRef = useRef<HTMLDivElement>(null);

  // Keep Toast in the browser Top Layer via Popover API so it stays visible ABOVE open <dialog> modals
  useEffect(() => {
    const el = toastPopoverRef.current as (HTMLDivElement & { showPopover?: () => void; hidePopover?: () => void }) | null;
    if (!el) return;
    try {
      if (toast) {
        if (!el.matches(':popover-open')) {
          el.showPopover?.();
        }
      } else if (el.matches(':popover-open')) {
        el.hidePopover?.();
      }
    } catch {
      // Fallback gracefully on runtimes without Popover API
    }
  }, [toast]);

  // Stable explicit expand/collapse state without mouse-hover layout reflow jitter
  const [isSidebarExpanded, setIsSidebarExpanded] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const saved = window.localStorage.getItem(SIDEBAR_PREF_KEY);
      if (saved === 'true') return window.innerWidth >= 1120;
      if (saved === 'false') return false;
    } catch {
      // ignore storage errors
    }
    return window.innerWidth >= 1200;
  });

  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');
  const [cmdIdx, setCmdIdx] = useState(0);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const cmdInputRef = useRef<HTMLInputElement>(null);

  // In-App Update state (silent auto-check + background staging + Keterangan Pembaruan modal + post-update notice)
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const [patchStatus, setPatchStatus] = useState<PatchStatusSnapshot | null>(null);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgressEvent | null>(null);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [postUpdateNotice, setPostUpdateNotice] = useState<PostUpdateNotice | null>(null);
  const autoCheckedRef = useRef(false);

  // Floating tooltip pill for collapsed desktop sidebar (never clipped, never shifts layout)
  const [floatingTip, setFloatingTip] = useState<{ label: string; top: number } | null>(null);
  const [diagAlertCount, setDiagAlertCount] = useState<number>(() =>
    user?.role === 'DEV' ? logCenter.getAlertCount() : 0,
  );

  useEffect(() => {
    if (user?.role !== 'DEV') {
      setDiagAlertCount(0);
      return;
    }
    setDiagAlertCount(logCenter.getAlertCount());
    return logCenter.subscribe(() => {
      setDiagAlertCount(logCenter.getAlertCount());
    });
  }, [user?.role]);

  // Verify active patch origin (guard against Android/Windows startup navigation race)
  // and disarm 2-boot crash rollback watchdog once UI mounts cleanly on the target origin.
  useEffect(() => {
    let active = true;
    void getPatchStatus().then(async (snap) => {
      if (!active) return;
      if (snap.patch_server_url && typeof window !== 'undefined') {
        try {
          const targetOrigin = new URL(snap.patch_server_url).origin;
          const currentOrigin = window.location.origin;
          const isTauriOrigin =
            currentOrigin.includes('tauri.localhost') || currentOrigin.startsWith('tauri://');
          if (isTauriOrigin && targetOrigin !== currentOrigin) {
            window.location.replace(snap.patch_server_url);
            return;
          }
        } catch {
          // ignore malformed URL
        }
      }
      await notifyPatchBootHealthy();
      if (!active) return;
      setPatchStatus(snap);
    });
    return () => {
      active = false;
    };
  }, []);

  // Show one-time "Berhasil Diperbarui" dialog after restart/reload into the new version
  useEffect(() => {
    if (!user) return;
    const effectiveVer = patchStatus?.active_version || getInstalledAppVersion();
    const pending = getPendingPostUpdateNotice(effectiveVer);
    if (pending) {
      setPostUpdateNotice(pending);
    }
  }, [user, patchStatus?.active_version]);

  // Silent background update check & auto-staging 5s after login (never interrupts active POS operations)
  useEffect(() => {
    if (!user || autoCheckedRef.current || !isAutoUpdateCheckEnabled()) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      autoCheckedRef.current = true;
      void checkForAppUpdate().then(async (res) => {
        if (cancelled) return;
        if (res.status === 'update_available' && !isUpdateVersionDismissed(res.latestVersion)) {
          setUpdateInfo(res);
          // Tier 1 Web Hot-Patch (< 5 MB): silently download & verify in background without popup
          if (res.updateKind === 'web_patch' && isAutoStagePatchEnabled()) {
            try {
              const snap = await stageWebPatchInBackground(res);
              if (!cancelled) setPatchStatus(snap);
            } catch {
              // Keep banner available so user can retry manually
            }
          }
        }
      });
    }, 5000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [user]);

  const handleInstallUpdate = async () => {
    if (!updateInfo || installingUpdate) return;
    if (cart.length > 0) {
      showToast('Selesaikan atau parkir transaksi kasir terlebih dahulu sebelum memperbarui.', 'error');
      return;
    }
    setInstallingUpdate(true);
    setUpdateProgress({
      stage: 'syncing',
      percent: 5,
      message: 'Menyiapkan cadangan data & pembaruan...',
    });
    try {
      const outcome = await installAppUpdate(
        updateInfo,
        (ev) => {
          setUpdateProgress(ev);
          if (ev.stage === 'error' || ev.stage === 'permission_required') {
            setInstallingUpdate(false);
          }
        },
        runSync,
      );
      if (outcome.status === 'opened_release_page') {
        showToast('Halaman unduhan pembaruan dibuka di browser.', 'info');
        setInstallingUpdate(false);
      } else if (outcome.status === 'permission_required') {
        showToast('Izinkan pemasangan aplikasi untuk GO PoS, lalu tekan Pasang lagi.', 'info');
        setInstallingUpdate(false);
      } else if (outcome.status === 'applied_web_mock') {
        setPatchStatus(await getPatchStatus());
        setUpdateModalOpen(false);
        setUpdateInfo(null);
        setInstallingUpdate(false);
        showToast(`Patch v${updateInfo.latestVersion} berhasil diterapkan.`);
      }
    } catch (err) {
      setInstallingUpdate(false);
      const msg = err instanceof Error ? err.message : 'Gagal mengunduh pembaruan.';
      setUpdateProgress({ stage: 'error', percent: 0, message: msg });
      showToast(msg, 'error');
    }
  };

  const handleScheduleNextLaunch = async () => {
    if (!updateInfo) return;
    try {
      if (updateInfo.updateKind === 'web_patch' && patchStatus?.staged_version !== updateInfo.latestVersion) {
        const staged = await stageWebPatchInBackground(updateInfo);
        setPatchStatus(staged);
      } else {
        const scheduled = await scheduleStagedPatchForNextLaunch(true);
        setPatchStatus(scheduled);
      }
      setUpdateModalOpen(false);
      showToast(`Patch v${updateInfo.latestVersion} akan otomatis aktif saat aplikasi dibuka kembali.`, 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menjadwalkan patch.', 'error');
    }
  };

  const handleApplyStagedShortcut = async () => {
    if (!patchStatus?.staged_version || installingUpdate) return;
    if (cart.length > 0) {
      showToast('Selesaikan atau parkir transaksi kasir terlebih dahulu sebelum menerapkan patch.', 'error');
      return;
    }
    setInstallingUpdate(true);
    try {
      await applyStagedWebPatchSafely(
        patchStatus.staged_version,
        patchStatus.staged_notes ?? '',
        (ev) => setUpdateProgress(ev),
        runSync,
      );
      setPatchStatus(await getPatchStatus());
      setUpdateModalOpen(false);
      setUpdateInfo(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menerapkan patch.', 'error');
    } finally {
      setInstallingUpdate(false);
    }
  };

  // Record every distinct visited route so the Header Back button always knows the exact previous page
  useEffect(() => {
    recordRoute(location.pathname);
    setFloatingTip(null);
  }, [location.pathname, recordRoute]);

  // Auto-collapse smoothly on narrower desktop screens (< 1120px) so main content stays roomy
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 1119px)');
    const handleViewportChange = (e: MediaQueryListEvent | MediaQueryList) => {
      if (e.matches) {
        setIsSidebarExpanded(false);
        setFloatingTip(null);
      }
    };
    handleViewportChange(mq);
    mq.addEventListener('change', handleViewportChange);
    return () => mq.removeEventListener('change', handleViewportChange);
  }, []);

  useEffect(() => {
    const el = drawerRef.current;
    if (!el) return;
    if (drawerOpen && !el.open) el.showModal();
    else if (!drawerOpen && el.open) el.close();
  }, [drawerOpen]);

  // Global Windows/Desktop Keyboard Shortcuts: Ctrl+K (Quick Jump), Ctrl+B (Toggle Sidebar), F1 (Shortcut Guide)
  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdQuery('');
        setCmdIdx(0);
        setCmdOpen((open) => !open);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setFloatingTip(null);
        setIsSidebarExpanded((prev) => {
          const next = !prev;
          try {
            window.localStorage.setItem(SIDEBAR_PREF_KEY, String(next));
          } catch {
            // ignore
          }
          return next;
        });
        return;
      }
      if (e.key === 'F1') {
        e.preventDefault();
        setShortcutsOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, []);

  const toggleSidebar = () => {
    setFloatingTip(null);
    setIsSidebarExpanded((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_PREF_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const [storeMode, setStoreMode] = useStoreModeConfig(dashboard?.store.id);
  const isCafeMode = storeMode.businessMode === 'CAFE_FNB';
  const isSimpleUi = storeMode.uiMode === 'SIMPLE';
  const [collapsedGroups, setCollapsedGroups] = useState<Record<NavGroupId, boolean>>({
    operasional: false,
    inventori: false,
    keuangan: false,
    sistem: false,
  });

  const visibleNav = EDITION_META.features.umkmAgent
    ? UMKM_NAV_ITEMS
    : NAV_ITEMS.filter((item) => {
        if (item.to === '/wholesale' && !EDITION_META.features.wholesale) return false;
        if (item.to === '/shipping' && !EDITION_META.features.shipping) return false;
        if (item.to === '/tax' && !EDITION_META.features.taxAssistant) return false;
        if (item.to === '/fraud-audit' && !EDITION_META.features.advancedAudit) return false;
        if (isCafeMode && item.retailOnly) return false;
        if (isSimpleUi && !item.core && user?.role !== 'DEV') return false;
        if (!item.perm) return true;
        const perms = Array.isArray(item.perm) ? item.perm : [item.perm];
        return perms.some((p) => canUser(user?.role, user?.permissions, p));
      });

  const resolveNavLabel = (item: NavEntry) => {
    if (user?.role === 'ADMIN_KEUANGAN' && item.financeLabel) return item.financeLabel;
    if (isCafeMode && item.cafeLabel) return item.cafeLabel;
    return item.label;
  };

  const toggleGroup = (gid: NavGroupId) => {
    setCollapsedGroups((prev) => ({ ...prev, [gid]: !prev[gid] }));
  };

  const handleLogout = async () => {
    await posApi.logout();
    if (EDITION_META.features.umkmAgent) {
      cloudSignOut();
    }
    resetSession();
    onCloseDrawer();
    navigate('/login', { replace: true });
  };

  const handleQuickSync = async () => {
    const res = await runSync();
    if (res.online) {
      showToast(`Data toko berhasil disinkronkan (${res.pushed_count} terkirim, ${res.pulled_count} diterima)`);
    } else {
      showToast(`Tersimpan aman di perangkat (${res.pending_remaining} data menunggu koneksi)`, 'info');
    }
  };

  const showFloatingLabel = (e: React.MouseEvent<HTMLElement>, label: string, collapsed: boolean) => {
    if (!collapsed) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setFloatingTip({ label, top: rect.top + rect.height / 2 });
  };

  const renderNavLink = (item: NavEntry, collapsed: boolean) => {
    const Icon = item.icon;
    const active =
      item.to === '/'
        ? location.pathname === '/'
        : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`);
    const label = resolveNavLabel(item);
    return (
      <Link
        key={item.to}
        to={item.to}
        aria-label={label}
        aria-current={active ? 'page' : undefined}
        onMouseEnter={(e) => showFloatingLabel(e, label, collapsed)}
        onMouseLeave={() => setFloatingTip(null)}
        onClick={(e) => {
          onCloseDrawer();
          setFloatingTip(null);
          if (location.pathname === item.to) {
            e.preventDefault();
          }
        }}
        className={`flex items-center rounded-xl py-2.5 text-[13px] font-semibold transition ${
          collapsed ? 'justify-center px-2' : 'justify-between px-3'
        } ${
          active
            ? 'bg-white text-brand-primary font-extrabold shadow-xs'
            : 'text-white/90 hover:bg-white/12'
        }`}
      >
        <span className="flex items-center gap-3 min-w-0">
          <Icon className="h-[18px] w-[18px] shrink-0" />
          {!collapsed && <span className="truncate">{label}</span>}
        </span>
        {!collapsed && (
          <span className="flex items-center gap-1.5 shrink-0">
            {item.to === '/logs' && user?.role === 'DEV' && diagAlertCount > 0 && (
              <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                {diagAlertCount}
              </span>
            )}
          </span>
        )}
      </Link>
    );
  };

  const renderSidebarContent = ({ isMobile, collapsed }: { isMobile: boolean; collapsed: boolean }) => (
    <div className="flex h-full flex-col bg-brand-drawer text-white select-none overflow-hidden">
      {/* Header Profile & Explicit Toggle Icon */}
      <div
        className={`flex items-center bg-[#1F5E4E] border-b border-white/10 ${
          collapsed ? 'flex-col gap-2.5 px-2 py-3.5' : 'justify-between px-4 py-3.5'
        }`}
      >
        <div className={`flex items-center min-w-0 ${collapsed ? 'justify-center' : 'gap-3'}`}>
          <div
            title={`${user?.full_name ?? 'Pemilik Toko'} (${formatRoleLabel(user?.role)})`}
            className={`flex shrink-0 items-center justify-center rounded-full bg-white font-extrabold text-brand-primary ${
              collapsed ? 'h-9 w-9 text-xs' : 'h-10 w-10 text-sm'
            }`}
          >
            {(user?.full_name ?? 'O').slice(0, 2).toUpperCase()}
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <p className="truncate text-sm font-bold leading-tight">{user?.full_name}</p>
              <div className="mt-1 flex flex-wrap items-center gap-1">
                <span
                  className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    user?.role === 'ADMIN_STOK'
                      ? 'bg-amber-400/25 text-amber-200'
                      : user?.role === 'ADMIN_KEUANGAN'
                        ? 'bg-sky-400/25 text-sky-200'
                        : 'bg-[#5CC98D]/20 text-[#5CC98D]'
                  }`}
                >
                  {formatRoleLabel(user?.role)}
                </span>
                <span className="inline-block rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-bold text-white/90">
                  {isCafeMode ? 'Cafe/F&B' : 'Kelontong'}
                </span>
              </div>
            </div>
          )}
        </div>

        {isMobile ? (
          <button
            type="button"
            onClick={onCloseDrawer}
            aria-label="Tutup menu"
            className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/15"
          >
            <X className="h-5 w-5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={toggleSidebar}
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Lebarkan menu samping' : 'Kecilkan menu samping'}
            onMouseEnter={(e) =>
              showFloatingLabel(e, collapsed ? 'Lebarkan Menu' : 'Kecilkan Menu', collapsed)
            }
            onMouseLeave={() => setFloatingTip(null)}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20 transition"
          >
            {collapsed ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
          </button>
        )}
      </div>

      {/* Quick Simple <-> Full UI Switcher (OWNER / MANAGER) */}
      {!collapsed && (user?.role === 'OWNER' || user?.role === 'MANAGER') && (
        <div className="border-b border-white/10 bg-brand-primary/60 px-3 py-2">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-brand-dark p-0.5 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setStoreMode({ ...storeMode, uiMode: 'SIMPLE' })}
              className={`rounded-lg py-1.5 transition ${
                isSimpleUi ? 'bg-white text-brand-primary shadow-xs' : 'text-white/75 hover:text-white'
              }`}
            >
              Mode Simple
            </button>
            <button
              type="button"
              onClick={() => setStoreMode({ ...storeMode, uiMode: 'FULL' })}
              className={`rounded-lg py-1.5 transition ${
                !isSimpleUi ? 'bg-white text-brand-primary shadow-xs' : 'text-white/75 hover:text-white'
              }`}
            >
              Mode Penuh
            </button>
          </div>
        </div>
      )}

      {/* Desktop Quick Jump Trigger (Ctrl+K) */}
      {!isMobile && (
        <div className="px-2.5 pt-2.5">
          <button
            type="button"
            onClick={() => {
              setCmdQuery('');
              setCmdIdx(0);
              setCmdOpen(true);
            }}
            aria-label="Cari menu cepat (Ctrl+K)"
            onMouseEnter={(e) => showFloatingLabel(e, 'Cari Menu Cepat (Ctrl+K)', collapsed)}
            onMouseLeave={() => setFloatingTip(null)}
            className={`flex w-full items-center rounded-xl border border-white/15 bg-white/10 text-xs font-semibold text-white/90 hover:bg-white/20 transition ${
              collapsed ? 'justify-center p-2.5' : 'justify-between px-3 py-2'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <Search className="h-4 w-4 shrink-0" />
              {!collapsed && <span className="truncate">Cari Menu...</span>}
            </span>
            {!collapsed && (
              <kbd className="rounded bg-white/15 px-1.5 py-0.5 font-mono text-[10px] text-white/85">
                Ctrl+K
              </kbd>
            )}
          </button>
        </div>
      )}

      {/* Navigation Links (Simple = ringkas; Penuh = Collapsible Groups) */}
      <nav aria-label="Menu utama toko" className="flex-1 overflow-y-auto overflow-x-hidden px-2.5 py-3 space-y-2">
        {isSimpleUi || collapsed ? (
          <div className="space-y-1">
            {visibleNav.map((item) => renderNavLink(item, collapsed))}
          </div>
        ) : (
          NAV_GROUPS.map((group) => {
            const items = visibleNav.filter((i) => i.group === group.id);
            if (items.length === 0) return null;
            const isFolded = collapsedGroups[group.id];
            return (
              <div key={group.id} className="space-y-1">
                <button
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  className="flex w-full items-center justify-between px-2.5 py-1 text-[10.5px] font-extrabold uppercase tracking-wider text-white/55 hover:text-white/85"
                >
                  <span>{group.title}</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform ${isFolded ? '-rotate-90' : ''}`}
                  />
                </button>
                {!isFolded && (
                  <div className="space-y-0.5">
                    {items.map((item) => renderNavLink(item, false))}
                  </div>
                )}
              </div>
            );
          })
        )}

        <hr className="my-2 border-white/15" />

        {/* Interactive Onboarding & Role Guide Launcher */}
        <button
          type="button"
          aria-label="Panduan Pemakaian Toko"
          onMouseEnter={(e) => showFloatingLabel(e, 'Panduan & Mode Kasir', collapsed)}
          onMouseLeave={() => setFloatingTip(null)}
          onClick={() => {
            onCloseDrawer();
            setFloatingTip(null);
            setOnboardingOpen(true);
          }}
          className={`flex w-full items-center rounded-xl py-2.5 text-[13px] font-semibold text-[#9AF0C2] hover:bg-white/12 transition ${
            collapsed ? 'justify-center px-2' : 'justify-between px-3'
          }`}
        >
          <span className="flex items-center gap-3 min-w-0">
            <BookOpenCheck className="h-[18px] w-[18px] shrink-0" />
            {!collapsed && <span className="truncate">Panduan &amp; Mode Kasir</span>}
          </span>
          {!collapsed && <ChevronRight className="h-4 w-4 opacity-50" />}
        </button>

        <button
          type="button"
          aria-label="Keluar dari akun"
          onMouseEnter={(e) => showFloatingLabel(e, 'KELUAR AKUN', collapsed)}
          onMouseLeave={() => setFloatingTip(null)}
          onClick={() => void handleLogout()}
          className={`mt-1 flex w-full items-center rounded-xl py-2.5 text-[13px] font-semibold text-red-200 hover:bg-red-500/20 transition ${
            collapsed ? 'justify-center px-2' : 'justify-between px-3.5'
          }`}
        >
          <span className="flex items-center gap-3">
            <LogOut className="h-5 w-5 shrink-0" />
            {!collapsed && <span>KELUAR AKUN</span>}
          </span>
        </button>
      </nav>

      {/* Footer Sync & Version */}
      <div className={`border-t border-white/15 ${collapsed ? 'p-2' : 'p-3.5'} space-y-2`}>
        <button
          type="button"
          onClick={() => void handleQuickSync()}
          onMouseEnter={(e) =>
            showFloatingLabel(
              e,
              syncReport?.online
                ? 'Tersambung ke Server'
                : `Tersimpan di Perangkat (${dashboard?.pending_sync_count ?? 0} belum kirim)`,
              collapsed,
            )
          }
          onMouseLeave={() => setFloatingTip(null)}
          className={`relative flex w-full items-center rounded-xl bg-white/10 text-xs font-semibold hover:bg-white/15 transition ${
            collapsed ? 'justify-center p-2.5' : 'justify-between px-3 py-2'
          }`}
        >
          <span className="flex items-center gap-2 min-w-0">
            <RefreshCw className="h-4 w-4 shrink-0" />
            {!collapsed && (
              <span className="truncate">
                {syncReport?.online ? 'Tersambung Online' : 'Tersimpan Offline'}
              </span>
            )}
          </span>
          {collapsed ? (
            (dashboard?.pending_sync_count ?? 0) > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 text-[9px] font-black text-gray-900">
                {dashboard?.pending_sync_count}
              </span>
            )
          ) : (
            <span className="shrink-0 rounded-full bg-[#5CC98D]/20 px-2 py-0.5 text-[11px] text-[#5CC98D]">
              {dashboard?.pending_sync_count ?? 0} antre
            </span>
          )}
        </button>
        {!collapsed && (
          <div className="space-y-1.5 pt-0.5">
            {patchStatus?.staged_version && (
              <button
                type="button"
                onClick={() => {
                  if (updateInfo) setUpdateModalOpen(true);
                  else void handleApplyStagedShortcut();
                }}
                className="flex w-full items-center justify-between rounded-lg bg-[#5CC98D]/20 px-2.5 py-1.5 text-[11px] font-extrabold text-[#9AF0C2] hover:bg-[#5CC98D]/30 transition"
              >
                <span className="truncate">Patch v{patchStatus.staged_version} siap</span>
                <span className="shrink-0 underline">Pasang</span>
              </button>
            )}
            <div className="flex items-center justify-between gap-2 text-[11px] text-white/65">
              <span>
                GO PoS • v{patchStatus?.active_version || getInstalledAppVersion()}
              </span>
              {!isMobile && (
                <button
                  type="button"
                  onClick={() => setShortcutsOpen(true)}
                  className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2 py-0.5 text-[10px] font-bold text-white/85 hover:bg-white/20 transition"
                >
                  <Keyboard className="h-3 w-3" /> F1
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  const roleTabs = (() => {
    if (!user) return [] as Array<{ label: string; to: string; icon: typeof Store }>;
    if (EDITION_META.features.umkmAgent) {
      return [
        { label: 'Kasir', to: '/', icon: Wallet },
        { label: 'Stok', to: '/umkm-stock', icon: Boxes },
        { label: 'Rekap', to: '/umkm-recap', icon: BarChart3 },
        { label: 'Lainnya', to: '/umkm-more', icon: Settings },
      ];
    }
    if (user.role === 'KASIR') {
      return [
        { label: 'Kasir', to: '/cashier', icon: ShoppingCart },
        { label: 'Riwayat', to: '/transactions', icon: ReceiptText },
        { label: 'Pelanggan', to: '/customers', icon: Users },
        { label: 'Resi', to: '/shipping', icon: Printer },
      ];
    }
    if (user.role === 'ADMIN_STOK') {
      return [
        { label: 'Stok', to: '/stock', icon: Boxes },
        { label: 'Barang', to: '/products', icon: Package },
        { label: 'Beranda', to: '/', icon: Store },
      ];
    }
    if (user.role === 'ADMIN_KEUANGAN') {
      return [
        { label: 'Laporan', to: '/reports', icon: BarChart3 },
        { label: 'Pajak', to: '/tax', icon: Landmark },
        { label: 'Biaya', to: '/expenses', icon: Wallet },
        { label: 'Nota', to: '/transactions', icon: ReceiptText },
      ];
    }
    if (user.role === 'DEV') {
      return [
        { label: 'Log Center', to: '/logs', icon: Activity },
        { label: 'Kasir', to: '/cashier', icon: ShoppingCart },
        { label: 'Stok', to: '/stock', icon: Boxes },
        { label: 'Laporan', to: '/reports', icon: BarChart3 },
      ];
    }
    return [
      { label: 'Beranda', to: '/', icon: Store },
      { label: 'Kasir', to: '/cashier', icon: ShoppingCart },
      { label: 'Stok', to: '/stock', icon: Boxes },
      { label: 'Laporan', to: '/reports', icon: BarChart3 },
    ];
  })();

  const isFormSubRoute =
    location.pathname === '/products/new' || /^\/products\/[^/]+\/edit$/.test(location.pathname);

  return (
    <div
      style={{ '--sidebar-w': isSidebarExpanded ? '16.5rem' : '4.75rem' } as CSSProperties}
      className="flex min-h-dvh w-full max-w-full overflow-x-hidden bg-[#F4F6F8]"
    >
      {/* M3 Tablet Navigation Rail (Medium Breakpoint: 768px – 1023px) */}
      <aside
        aria-label="Navigasi Tablet"
        className="hidden md:flex lg:hidden md:w-[78px] md:shrink-0 md:sticky md:top-0 md:h-dvh flex-col items-center justify-between bg-brand-drawer py-3 text-white shadow-lg"
      >
        <div className="flex w-full flex-col items-center gap-2">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            aria-label="Buka semua menu"
            className="flex h-11 w-11 items-center justify-center rounded-2xl hover:bg-white/15 transition"
          >
            <Menu className="h-5 w-5" />
          </button>

          <div className="mt-1 flex w-full flex-col items-center gap-2">
            {roleTabs.map((tab) => {
              const Icon = tab.icon;
              const active =
                tab.to === '/'
                  ? location.pathname === '/'
                  : location.pathname === tab.to || location.pathname.startsWith(`${tab.to}/`);
              return (
                <button
                  key={tab.to}
                  type="button"
                  onClick={() => {
                    triggerHaptic('tap');
                    if (location.pathname !== tab.to) navigate(tab.to);
                  }}
                  aria-current={active ? 'page' : undefined}
                  className="flex w-full flex-col items-center gap-1 py-1 text-[11px] transition"
                >
                  <span
                    className={`flex h-8 w-14 items-center justify-center rounded-full transition ${
                      active ? 'bg-[#5CC98D] text-brand-dark shadow-xs' : 'text-white/80 hover:bg-white/10'
                    }`}
                  >
                    <Icon className={`h-5 w-5 ${active ? 'stroke-[2.4]' : 'stroke-[1.9]'}`} />
                  </span>
                  <span className={active ? 'font-extrabold text-white' : 'font-medium text-white/75'}>
                    {tab.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleLogout()}
          aria-label="Keluar akun"
          title="Keluar akun"
          className="flex h-11 w-11 items-center justify-center rounded-2xl text-red-200 hover:bg-red-500/20 transition"
        >
          <LogOut className="h-5 w-5" />
        </button>
      </aside>

      {/* Desktop Sidebar (>= 1024px) — Stable width, zero hover layout-shift */}
      <aside
        className={`hidden lg:block lg:shrink-0 lg:sticky lg:top-0 lg:h-dvh shadow-lg transition-[width] duration-200 ease-out motion-reduce:transition-none ${
          isSidebarExpanded ? 'lg:w-[16.5rem]' : 'lg:w-[4.75rem]'
        }`}
      >
        {renderSidebarContent({ isMobile: false, collapsed: !isSidebarExpanded })}
      </aside>

      {/* Non-clipping Floating Label Badge for Collapsed Desktop Sidebar */}
      {!isSidebarExpanded && floatingTip && (
        <div
          style={{ top: `${floatingTip.top}px` }}
          className="pointer-events-none fixed left-[5.25rem] z-50 hidden -translate-y-1/2 rounded-xl bg-brand-dark px-3 py-1.5 text-xs font-bold text-white shadow-xl lg:block"
        >
          {floatingTip.label}
        </div>
      )}

      {/* Mobile & Tablet Modal Drawer (< 1024px) */}
      <dialog
        ref={drawerRef}
        aria-label="Menu navigasi toko"
        onClose={onCloseDrawer}
        onClick={(e) => {
          if (e.target === drawerRef.current) onCloseDrawer();
        }}
        className="mobile-drawer lg:hidden"
      >
        <div className="h-full w-[min(82vw,300px)] shadow-2xl">
          {renderSidebarContent({ isMobile: true, collapsed: false })}
        </div>
      </dialog>

      <div className="flex w-full max-w-full min-w-0 flex-1 flex-col overflow-x-hidden pb-[72px] md:pb-0">
        {updateInfo && updateInfo.status === 'update_available' && (
          <div
            role="region"
            aria-label="Notifikasi pembaruan aplikasi"
            className="flex flex-wrap items-center justify-between gap-2 bg-brand-primary px-4 py-2 text-xs text-white shadow-xs"
          >
            <div className="flex items-center gap-2 min-w-0">
              <ArrowUpCircle className="h-4 w-4 shrink-0 text-[#5CC98D]" />
              <span className="font-semibold truncate">
                Pembaruan <strong>GO PoS v{updateInfo.latestVersion}</strong> tersedia
                {updateInfo.releaseItems[0] ? ` — ${updateInfo.releaseItems[0].text}` : ''}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setUpdateModalOpen(true)}
                className="inline-flex items-center gap-1 rounded-full bg-[#5CC98D] px-3 py-1 text-[11px] font-extrabold text-brand-dark hover:bg-[#72d8a0] transition"
              >
                <Sparkles className="h-3 w-3" /> Lihat Keterangan & Pasang
              </button>
              <button
                type="button"
                aria-label="Tutup notifikasi pembaruan"
                onClick={() => {
                  dismissUpdateVersionForSession(updateInfo.latestVersion);
                  setUpdateInfo(null);
                }}
                className="rounded-full p-1 text-white/75 hover:bg-white/15 hover:text-white transition"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
        {children}
      </div>

      {/* M3 Flexible Bottom Navigation Bar (Compact Phones < 768px) — Active Indicator Pill 56x32dp */}
      {!isFormSubRoute && user && (
        <nav
          aria-label="Navigasi cepat bawah"
          className="fixed bottom-0 left-0 right-0 z-30 flex h-16 items-center border-t border-gray-200/90 bg-white/98 px-1 shadow-[0_-2px_12px_rgb(15_23_42/0.06)] backdrop-blur-md md:hidden"
        >
          {roleTabs.map((tab) => {
            const Icon = tab.icon;
            const active =
              tab.to === '/'
                ? location.pathname === '/'
                : location.pathname === tab.to || location.pathname.startsWith(`${tab.to}/`);
            return (
              <button
                key={tab.to}
                type="button"
                onClick={() => {
                  triggerHaptic('tap');
                  if (location.pathname !== tab.to) navigate(tab.to);
                }}
                aria-current={active ? 'page' : undefined}
                className="flex h-full flex-1 flex-col items-center justify-center gap-1 transition"
              >
                <span
                  className={`flex h-8 w-14 items-center justify-center rounded-full transition-colors ${
                    active ? 'bg-brand-mint text-brand-primary' : 'text-gray-500'
                  }`}
                >
                  <Icon className={`h-5 w-5 ${active ? 'stroke-[2.4]' : 'stroke-[1.9]'}`} />
                </span>
                <span
                  className={`text-[11px] leading-none ${
                    active ? 'font-extrabold text-brand-primary' : 'font-semibold text-gray-500'
                  }`}
                >
                  {tab.label}
                </span>
              </button>
            );
          })}
          {!EDITION_META.features.umkmAgent && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('tap');
                setMobileDrawerOpen(true);
              }}
              aria-label="Buka semua menu dan keluar akun"
              className="flex h-full flex-1 flex-col items-center justify-center gap-1 transition"
            >
              <span className="flex h-8 w-14 items-center justify-center rounded-full text-gray-500 hover:bg-gray-100">
                <Menu className="h-5 w-5 stroke-[1.9]" />
              </span>
              <span className="text-[11px] font-semibold leading-none text-gray-500">Menu</span>
            </button>
          )}
        </nav>
      )}

      <div
        ref={toastPopoverRef}
        popover="manual"
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 top-auto bottom-20 z-[100] m-0 flex w-full justify-center border-0 bg-transparent p-0"
      >
        {toast && (
          <div
            className={`pointer-events-auto max-w-[92vw] rounded-full px-5 py-2.5 text-center text-sm font-semibold text-white shadow-xl ${
              toast.kind === 'error'
                ? 'bg-[#E5484D]'
                : toast.kind === 'info'
                  ? 'bg-brand-dark'
                  : 'bg-brand-emerald'
            }`}
          >
            {toast.text}
          </div>
        )}
      </div>

      {/* Windows Desktop Quick Jump Command Palette (Ctrl+K) */}
      <ModalDialog
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        title="Pindah Menu Cepat (Ctrl+K)"
      >
        <div className="space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input
              ref={cmdInputRef}
              autoFocus
              type="search"
              aria-label="Ketik nama menu"
              value={cmdQuery}
              onChange={(e) => {
                setCmdQuery(e.target.value);
                setCmdIdx(0);
              }}
              onKeyDown={(e) => {
                const filtered = visibleNav.filter((item) => {
                  const lbl = user?.role === 'ADMIN_KEUANGAN' && item.financeLabel ? item.financeLabel : item.label;
                  return lbl.toLowerCase().includes(cmdQuery.trim().toLowerCase());
                });
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setCmdIdx((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setCmdIdx((i) => (filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0));
                } else if (e.key === 'Enter' && filtered[cmdIdx]) {
                  e.preventDefault();
                  setCmdOpen(false);
                  navigate(filtered[cmdIdx].to);
                }
              }}
              placeholder="Ketik: Kasir, Stok, Laporan, Pajak, Pengaturan..."
              className="kasmini-input pl-10 text-sm font-semibold"
            />
          </div>
          <div className="max-h-72 overflow-y-auto divide-y divide-gray-100 rounded-xl border border-gray-100">
            {visibleNav
              .filter((item) => {
                const lbl = user?.role === 'ADMIN_KEUANGAN' && item.financeLabel ? item.financeLabel : item.label;
                return lbl.toLowerCase().includes(cmdQuery.trim().toLowerCase());
              })
              .map((item, idx) => {
                const Icon = item.icon;
                const lbl = user?.role === 'ADMIN_KEUANGAN' && item.financeLabel ? item.financeLabel : item.label;
                return (
                  <button
                    key={item.to}
                    type="button"
                    onClick={() => {
                      setCmdOpen(false);
                      navigate(item.to);
                    }}
                    className={`flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-bold transition ${
                      idx === cmdIdx ? 'bg-brand-mint text-brand-primary' : 'text-gray-700 hover:bg-gray-50'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4 text-brand-primary" />
                      <span>{lbl}</span>
                    </span>
                    <span className="font-mono text-[10px] text-gray-400">{item.to}</span>
                  </button>
                );
              })}
          </div>
          <p className="text-[11px] text-gray-400">
            Gunakan tombol panah ↑/↓ lalu Enter untuk berpindah halaman secara instan.
          </p>
        </div>
      </ModalDialog>

      {/* Windows Keyboard Shortcuts Cheat-Sheet Modal (F1) */}
      <ModalDialog
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        title="Pintasan Keyboard GO PoS (Windows)"
      >
        <div className="space-y-3 text-xs">
          <div className="divide-y divide-gray-100 rounded-xl border border-gray-100">
            {[
              ['Ctrl + K', 'Buka Pindah Menu Cepat (Command Palette)'],
              ['Ctrl + B', 'Lebarkan / Kecilkan Menu Samping (Sidebar)'],
              ['F1', 'Buka Panduan Pintasan Keyboard ini'],
              ['F2 (Kasir)', 'Fokus langsung ke kotak Cari / Scan Barcode'],
              ['F4 (Kasir)', 'Fokus langsung ke input Diskon Nota'],
              ['F8 (Kasir)', 'Parkir / Panggil Keranjang Tertunda'],
              ['F9 (Kasir)', 'Buka Modal Pembayaran (Checkout)'],
              ['Esc', 'Tutup modal / dialog yang sedang terbuka'],
            ].map(([key, desc]) => (
              <div key={key} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <span className="text-gray-700 font-medium">{desc}</span>
                <kbd className="shrink-0 rounded-lg border border-gray-200 bg-[#F4F6F8] px-2 py-0.5 font-mono text-[11px] font-extrabold text-brand-primary">
                  {key}
                </kbd>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setShortcutsOpen(false)}
            className="w-full rounded-full bg-brand-primary py-2.5 text-xs font-extrabold text-white"
          >
            Mengerti
          </button>
        </div>
      </ModalDialog>

      {/* In-App Update Modal with Keterangan Pembaruan */}
      <ModalDialog
        open={Boolean(updateModalOpen && updateInfo)}
        onClose={() => {
          if (!installingUpdate) setUpdateModalOpen(false);
        }}
        title={updateInfo ? `Pembaruan GO PoS v${updateInfo.latestVersion}` : 'Pembaruan Aplikasi'}
      >
        {updateInfo && (
          <div className="space-y-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-100 bg-[#F8FAFC] px-3.5 py-2.5">
              <div>
                <div className="flex items-center gap-1.5">
                  <p className="text-[11px] font-bold text-gray-500">Versi Aplikasi</p>
                  {updateInfo.updateKind === 'web_patch' && (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-extrabold text-brand-primary">
                      Patch Ringan (&lt; 2 detik)
                    </span>
                  )}
                </div>
                <p className="text-sm font-extrabold text-gray-900">
                  v{updateInfo.currentVersion} <span className="text-brand-emerald">→ v{updateInfo.latestVersion}</span>
                </p>
              </div>
              <div className="text-right text-[11px] text-gray-500">
                {updateInfo.publishedAt && (
                  <p>
                    Rilis:{' '}
                    {new Date(updateInfo.publishedAt).toLocaleDateString('id-ID', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })}
                  </p>
                )}
                {updateInfo.downloadSizeBytes ? (
                  <p className="font-semibold text-gray-700">
                    Ukuran: {formatBytesShort(updateInfo.downloadSizeBytes)}
                  </p>
                ) : null}
              </div>
            </div>

            <ReleaseNotesList
              items={updateInfo.releaseItems}
              rawNotes={updateInfo.releaseNotes}
            />

            <p className="rounded-xl bg-blue-50/80 px-3 py-2 text-[11px] text-blue-900">
              {updateInfo.updateKind === 'web_patch'
                ? 'Patch ringan tidak menghapus data maupun menutup database toko. Anda bisa menerapkannya sekarang saat kasir sepi (< 2 detik) atau menjadwalkannya otomatis saat aplikasi dibuka kembali.'
                : 'Data transaksi, stok, dan pengaturan toko Anda tetap aman. Aplikasi akan membuat cadangan lokal otomatis sebelum memasang pembaruan.'}
            </p>

            {cart.length > 0 && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <p className="text-[11px] font-semibold">
                  Keranjang kasir masih berisi {cart.length} item. Selesaikan atau parkir transaksi terlebih dahulu sebelum memasang pembaruan.
                </p>
              </div>
            )}

            {updateProgress && (
              <div className="space-y-1.5 rounded-xl border border-emerald-100 bg-white p-3">
                <div className="flex items-center justify-between text-[11px] font-bold text-brand-primary">
                  <span>{updateProgress.message}</span>
                  <span>{Math.max(0, Math.min(100, updateProgress.percent))}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100">
                  <div
                    className={`h-full rounded-full transition-all duration-200 ${
                      updateProgress.stage === 'error' ? 'bg-rose-500' : 'bg-brand-emerald'
                    }`}
                    style={{ width: `${Math.max(4, Math.min(100, updateProgress.percent))}%` }}
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {updateInfo.updateKind === 'web_patch' ? (
                <button
                  type="button"
                  disabled={installingUpdate}
                  onClick={() => void handleScheduleNextLaunch()}
                  className="flex-1 rounded-full border border-brand-primary/30 bg-[#F4FAF7] py-2.5 text-xs font-extrabold text-brand-primary hover:bg-brand-mint disabled:opacity-50"
                >
                  Terapkan Saat Buka Ulang
                </button>
              ) : (
                <button
                  type="button"
                  disabled={installingUpdate}
                  onClick={() => setUpdateModalOpen(false)}
                  className="flex-1 rounded-full border border-gray-200 py-2.5 text-xs font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                >
                  Nanti Saja
                </button>
              )}
              <button
                type="button"
                disabled={installingUpdate || cart.length > 0}
                onClick={() => void handleInstallUpdate()}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-brand-primary py-2.5 text-xs font-extrabold text-white hover:bg-brand-dark disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                {installingUpdate
                  ? 'Memproses...'
                  : updateInfo.updateKind === 'web_patch'
                    ? 'Terapkan Sekarang (< 2 dtk)'
                    : updateInfo.canInstallInApp
                      ? 'Unduh & Pasang Sekarang'
                      : 'Buka Halaman Unduhan'}
              </button>
            </div>
          </div>
        )}
      </ModalDialog>

      {/* Post-Update "Berhasil Diperbarui" What's New Modal */}
      <ModalDialog
        open={Boolean(postUpdateNotice)}
        onClose={() => {
          if (postUpdateNotice) markPostUpdateNoticeSeen(postUpdateNotice.version);
          setPostUpdateNotice(null);
        }}
        title={postUpdateNotice ? `GO PoS Berhasil Diperbarui ke v${postUpdateNotice.version}` : 'Pembaruan Selesai'}
      >
        {postUpdateNotice && (
          <div className="space-y-3.5 text-xs">
            <div className="flex items-center gap-2.5 rounded-xl bg-emerald-50 p-3 text-emerald-900">
              <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
              <p className="font-semibold">
                Aplikasi Anda kini menggunakan versi terbaru <strong>v{postUpdateNotice.version}</strong> tanpa perlu install ulang.
              </p>
            </div>

            <ReleaseNotesList rawNotes={postUpdateNotice.notes} />

            <button
              type="button"
              onClick={() => {
                markPostUpdateNoticeSeen(postUpdateNotice.version);
                setPostUpdateNotice(null);
              }}
              className="w-full rounded-full bg-brand-primary py-2.5 text-xs font-extrabold text-white hover:bg-brand-dark"
            >
              Mulai Menggunakan
            </button>
          </div>
        )}
      </ModalDialog>
    </div>
  );
}
