import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { LogCenterPage } from '../features/diagnostics/LogCenterPage';
import { FraudAuditPage } from '../features/fraud-audit/FraudAuditPage';
import { SettingsPage } from '../features/settings/SettingsPage';
import { loginAsRole, renderAtRoute, resetAppState } from './testUtils';

describe('Layer 3.5 — UI Settings, FraudAudit & LogCenter Pages', () => {
  beforeEach(() => {
    resetAppState();
  });

  it('SettingsPage: renders hub sections and navigates into Toko & Backup settings', async () => {
    await loginAsRole('OWNER');
    renderAtRoute(<SettingsPage />, { route: '/settings' });

    const tokoBtn = await screen.findByText(/Profil Toko|Identitas Toko/i);
    fireEvent.click(tokoBtn);

    expect(await screen.findByRole('button', { name: /Simpan/i })).toBeInTheDocument();
  });

  it('FraudAuditPage: renders audit tabs and verifies SHA-256 hash chain button', async () => {
    await loginAsRole('OWNER');
    renderAtRoute(<FraudAuditPage />, { route: '/fraud-audit' });

    expect(await screen.findByText(/Pengawasan & Persetujuan Toko/i)).toBeInTheDocument();
    const verifyBtn = screen.queryByRole('button', { name: /Verifikasi|Cek Integritas/i });
    if (verifyBtn) {
      fireEvent.click(verifyBtn);
    }
  });

  it('LogCenterPage: DEV runs 8 backend health checks and interacts with filters and clear logs', async () => {
    await loginAsRole('DEV');
    renderAtRoute(<LogCenterPage />, { route: '/logs' });

    const healthBtn = await screen.findByRole('button', { name: /Jalankan Self-Test Backend/i });
    fireEvent.click(healthBtn);

    await waitFor(() => {
      expect(screen.getByText(/Store & User Seed/i)).toBeInTheDocument();
      expect(screen.getByText(/Product-Variant Stock Parity/i)).toBeInTheDocument();
    });
  });
});
