import { lazy, Suspense, useEffect, useRef } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { OnboardingModal } from './components/OnboardingModal';
import { OnlineProfileGate } from './components/OnlineProfileGate';
import { LoginPage } from './features/auth/LoginPage';
import { DashboardPage } from './features/dashboard/DashboardPage';
import { CashierPage } from './features/pos-cashier/CashierPage';
import { StockPage } from './features/stock/StockPage';
import { usePosStore } from './stores/usePosStore';
import { isMandatoryOnboardingDone } from './services/settings/storeMode';
import { reportAppInstallHeartbeat } from './services/telemetry/installTracker';
import type { PermissionKey } from './types/pos';
import { runRegisteredBackHandlers } from './utils/androidBack';
import { canUser } from './utils/format';

// Lazy-load secondary and chart-heavy modules to keep initial Android WebView bundle fast
const UmkmDeskPage = lazy(() =>
  import('./features/umkm/UmkmDeskPage').then((m) => ({ default: m.UmkmDeskPage })),
);
const UmkmRecapShiftPage = lazy(() =>
  import('./features/umkm/UmkmRecapShiftPage').then((m) => ({ default: m.UmkmRecapShiftPage })),
);
const UmkmSettingsPage = lazy(() =>
  import('./features/umkm/UmkmSettingsPage').then((m) => ({ default: m.UmkmSettingsPage })),
);
const UmkmStockPage = lazy(() =>
  import('./features/umkm/UmkmStockPage').then((m) => ({ default: m.UmkmStockPage })),
);
const CostingEnginePage = lazy(() =>
  import('./features/costing/CostingEnginePage').then((m) => ({ default: m.CostingEnginePage })),
);
const CustomersPage = lazy(() =>
  import('./features/customers/CustomersPage').then((m) => ({ default: m.CustomersPage })),
);
const ExpensesPage = lazy(() =>
  import('./features/expenses/ExpensesPage').then((m) => ({ default: m.ExpensesPage })),
);
const FraudAuditPage = lazy(() =>
  import('./features/fraud-audit/FraudAuditPage').then((m) => ({ default: m.FraudAuditPage })),
);
const LogCenterPage = lazy(() =>
  import('./features/diagnostics/LogCenterPage').then((m) => ({ default: m.LogCenterPage })),
);
const ProductFormPage = lazy(() =>
  import('./features/products/ProductFormPage').then((m) => ({ default: m.ProductFormPage })),
);
const ProductsPage = lazy(() =>
  import('./features/products/ProductsPage').then((m) => ({ default: m.ProductsPage })),
);
const ReportsPage = lazy(() =>
  import('./features/reports/ReportsPage').then((m) => ({ default: m.ReportsPage })),
);
const SettingsPage = lazy(() =>
  import('./features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const ShippingPage = lazy(() =>
  import('./features/shipping/ShippingPage').then((m) => ({ default: m.ShippingPage })),
);
const TaxAssistantPage = lazy(() =>
  import('./features/tax/TaxAssistantPage').then((m) => ({ default: m.TaxAssistantPage })),
);
const TransactionsPage = lazy(() =>
  import('./features/transactions/TransactionsPage').then((m) => ({ default: m.TransactionsPage })),
);
const WholesalePage = lazy(() =>
  import('./features/wholesale/WholesalePage').then((m) => ({ default: m.WholesalePage })),
);

function RouteLoadingFallback() {
  return (
    <div className="flex min-h-[50dvh] items-center justify-center p-8 text-xs font-bold text-brand-primary">
      Memuat halaman...
    </div>
  );
}

import { EDITION_META, type EditionFeaturesConfig } from './config/appEdition';

function GuardedRoute({
  perm,
  feature,
  children,
}: {
  perm?: PermissionKey | PermissionKey[];
  feature?: keyof EditionFeaturesConfig;
  children: React.ReactNode;
}) {
  const user = usePosStore((s) => s.user);
  if (!user) return <Navigate to="/login" replace />;
  if (feature && !EDITION_META.features[feature]) {
    return <Navigate to="/" replace />;
  }
  if (perm) {
    const perms = Array.isArray(perm) ? perm : [perm];
    const allowed = perms.some((p) => canUser(user.role, user.permissions, p));
    if (!allowed) {
      return <Navigate to="/" replace />;
    }
  }
  return <>{children}</>;
}

export function App() {
  const user = usePosStore((s) => s.user);
  const mobileDrawerOpen = usePosStore((s) => s.mobileDrawerOpen);
  const setMobileDrawerOpen = usePosStore((s) => s.setMobileDrawerOpen);
  const location = useLocation();
  const navigate = useNavigate();

  const pathnameRef = useRef(location.pathname);
  const navigateRef = useRef(navigate);
  pathnameRef.current = location.pathname;
  navigateRef.current = navigate;

  // Laporkan instalasi & sinyal keaktifan toko secara non-blocking (throttled 24 jam, offline-safe)
  useEffect(() => {
    void reportAppInstallHeartbeat({ includeStoreData: Boolean(user) });
  }, [user?.id]);

  // Onboarding Mutlak: wajib muncul otomatis bagi OWNER yang belum memilih Mode Kasir (non-UMKM)
  useEffect(() => {
    if (EDITION_META.features.umkmAgent) return;
    if (user?.role === 'OWNER') {
      const storeId = usePosStore.getState().dashboard?.store.id;
      if (!isMandatoryOnboardingDone(storeId)) {
        usePosStore.getState().setOnboardingOpen(true);
      }
    }
  }, [user?.id, user?.role]);

  // Bridge for Android hardware/gesture Back button in MainActivity.kt:
  // 1) Close open drawer; 2) Close topmost open modal; 3) Run page sub-view back handlers;
  // 4) Navigate back in route history; 5) Fallback to roleHome if not already there;
  // 6) Return false only at roleHome / login to trigger Android exit confirmation.
  useEffect(() => {
    const win = window as unknown as { __ariscaHandleAndroidBack?: () => boolean };
    win.__ariscaHandleAndroidBack = () => {
      const store = usePosStore.getState();
      if (store.mobileDrawerOpen) {
        store.setMobileDrawerOpen(false);
        return true;
      }
      const openDialogs = Array.from(document.querySelectorAll<HTMLDialogElement>('dialog[open]'));
      if (openDialogs.length > 0) {
        const topmost = openDialogs[openDialogs.length - 1];
        if (topmost.dataset.mandatory === 'true') {
          return true; // Blokir tombol Back selama Onboarding Mutlak berlangsung
        }
        topmost.close();
        return true;
      }
      if (runRegisteredBackHandlers()) {
        return true;
      }
      const currentUser = store.user;
      const currentPath = pathnameRef.current;
      if (!currentUser || currentPath === '/login') {
        return false;
      }
      const roleHome = EDITION_META.features.umkmAgent
        ? '/'
        : currentUser.role === 'DEV'
          ? '/logs'
          : currentUser.role === 'KASIR'
            ? '/cashier'
            : currentUser.role === 'ADMIN_STOK'
              ? '/stock'
              : currentUser.role === 'ADMIN_KEUANGAN'
                ? '/reports'
                : '/';
      if (currentPath === roleHome) {
        return false;
      }
      const hasPrev = store.navHistory.some((p) => p !== currentPath);
      if (hasPrev) {
        const prev = store.popPreviousRoute(currentPath, roleHome);
        navigateRef.current(prev, { replace: true });
        return true;
      }
      navigateRef.current(roleHome, { replace: true });
      return true;
    };
    return () => {
      delete win.__ariscaHandleAndroidBack;
    };
  }, []);

  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  if (EDITION_META.features.umkmAgent) {
    return (
      <OnlineProfileGate>
        <AppShell drawerOpen={mobileDrawerOpen} onCloseDrawer={() => setMobileDrawerOpen(false)}>
          <Suspense fallback={<RouteLoadingFallback />}>
            <Routes>
              <Route path="/" element={<UmkmDeskPage />} />
              <Route path="/umkm-stock" element={<UmkmStockPage />} />
              <Route path="/umkm-recap" element={<UmkmRecapShiftPage />} />
              <Route path="/umkm-more" element={<UmkmSettingsPage />} />
              <Route path="/umkm-catalog" element={<UmkmStockPage />} />
              <Route path="/settings" element={<UmkmSettingsPage />} />
              <Route path="/settings/staff" element={<UmkmSettingsPage initialTab="TARGETS_STAFF" />} />
              <Route path="/settings/payment-methods" element={<UmkmSettingsPage initialTab="PAYMENT" />} />
              <Route path="/settings/password" element={<SettingsPage initialSection="password" />} />
              <Route path="/change-password" element={<SettingsPage initialSection="password" />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </AppShell>
      </OnlineProfileGate>
    );
  }

  return (
    <AppShell drawerOpen={mobileDrawerOpen} onCloseDrawer={() => setMobileDrawerOpen(false)}>
      <Suspense fallback={<RouteLoadingFallback />}>
        <Routes>
          <Route path="/" element={<DashboardPage onOpenDrawer={() => setMobileDrawerOpen(true)} />} />
          <Route path="/cashier" element={<GuardedRoute perm="checkout"><CashierPage /></GuardedRoute>} />
          <Route path="/products" element={<GuardedRoute perm="manage_products"><ProductsPage /></GuardedRoute>} />
          <Route path="/products/new" element={<GuardedRoute perm="manage_products"><ProductFormPage /></GuardedRoute>} />
          <Route path="/products/:id/edit" element={<GuardedRoute perm="manage_products"><ProductFormPage /></GuardedRoute>} />
          <Route path="/stock" element={<GuardedRoute perm="manage_stock"><StockPage /></GuardedRoute>} />
          <Route path="/wholesale" element={<GuardedRoute perm="manage_wholesale" feature="wholesale"><WholesalePage /></GuardedRoute>} />
          <Route path="/transactions" element={<GuardedRoute perm={['checkout', 'finance_readonly', 'view_reports']}><TransactionsPage /></GuardedRoute>} />
          <Route path="/expenses" element={<GuardedRoute perm={['manage_expenses', 'finance_readonly']}><ExpensesPage /></GuardedRoute>} />
          <Route path="/customers" element={<GuardedRoute perm="manage_customers"><CustomersPage /></GuardedRoute>} />
          <Route path="/shipping" element={<GuardedRoute perm="print_shipping_label" feature="shipping"><ShippingPage /></GuardedRoute>} />
          <Route path="/reports" element={<GuardedRoute perm={['view_reports', 'finance_readonly']}><ReportsPage /></GuardedRoute>} />
          <Route path="/tax" element={<GuardedRoute perm={['view_reports', 'finance_readonly']} feature="taxAssistant"><TaxAssistantPage /></GuardedRoute>} />
          <Route path="/costing" element={<GuardedRoute perm={['manage_costing', 'manage_pricing']}><CostingEnginePage /></GuardedRoute>} />
          <Route path="/fraud-audit" element={<GuardedRoute perm={['view_audit_fraud', 'finance_readonly']} feature="advancedAudit"><FraudAuditPage /></GuardedRoute>} />
          <Route path="/logs" element={<GuardedRoute perm="view_diagnostics"><LogCenterPage /></GuardedRoute>} />
          <Route path="/settings" element={<GuardedRoute perm="manage_settings"><SettingsPage /></GuardedRoute>} />
          <Route path="/settings/staff" element={<GuardedRoute perm="manage_users"><SettingsPage initialSection="staff" /></GuardedRoute>} />
          <Route path="/staff" element={<GuardedRoute perm="manage_users"><SettingsPage initialSection="staff" /></GuardedRoute>} />
          <Route path="/security" element={<GuardedRoute perm="manage_users"><SettingsPage initialSection="staff" /></GuardedRoute>} />
          <Route path="/settings/payment-methods" element={<GuardedRoute perm="manage_settings"><SettingsPage initialSection="metode" /></GuardedRoute>} />
          <Route path="/payment-methods" element={<GuardedRoute perm="manage_settings"><SettingsPage initialSection="metode" /></GuardedRoute>} />
          <Route path="/settings/password" element={<SettingsPage initialSection="password" />} />
          <Route path="/change-password" element={<SettingsPage initialSection="password" />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      <OnboardingModal />
    </AppShell>
  );
}
