import { render, type RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { logCenter } from '../services/diagnostics/logCenter';
import { enterpriseApi } from '../services/enterprise/enterpriseApi';
import { taxApi } from '../services/tax/taxEngine';
import { posApi } from '../services/transport';
import { usePosStore } from '../stores/usePosStore';
import type { PublicUser, Role } from '../types/pos';

const ROLE_CREDENTIALS: Record<Role, { username: string; password: string }> = {
  OWNER: { username: 'owner', password: 'owner123' },
  MANAGER: { username: 'manager', password: 'manager123' },
  KASIR: { username: 'kasir', password: 'kasir123' },
  ADMIN_STOK: { username: 'stok', password: 'stok123' },
  ADMIN_KEUANGAN: { username: 'keuangan', password: 'keuangan123' },
  DEV: { username: 'dev', password: 'dev12345' },
};

export function resetAppState(): void {
  try {
    localStorage.clear();
  } catch {
    // ignore storage errors in restricted environments
  }
  usePosStore.getState().resetSession();
  logCenter.clear();
  enterpriseApi.resetHydration();
  taxApi.resetHydration();
}

export async function loginAsRole(role: Role): Promise<PublicUser> {
  const creds = ROLE_CREDENTIALS[role];
  let user: PublicUser;
  try {
    user = await posApi.loginPassword(creds.username, creds.password);
  } catch {
    if (role === 'MANAGER') {
      await posApi.loginPassword('owner', 'owner123');
      await posApi.createUser({
        username: creds.username,
        full_name: 'Manager Uji',
        role: 'MANAGER',
        password: creds.password,
      });
      user = await posApi.loginPassword(creds.username, creds.password);
    } else {
      throw new Error(`Login gagal untuk role ${role}`);
    }
  }
  usePosStore.getState().setUser(user);
  const dash = await posApi.getDashboardSummary();
  usePosStore.setState({ dashboard: dash });
  return user;
}

export function renderAtRoute(
  element: ReactElement,
  options?: { route?: string; path?: string },
): RenderResult {
  const route = options?.route ?? '/';
  const path = options?.path ?? route;
  return render(
    <MemoryRouter initialEntries={[route]}>
      <Routes>
        <Route path={path} element={element} />
        <Route path="*" element={<div data-testid="navigated-route">Navigated</div>} />
      </Routes>
    </MemoryRouter>,
  );
}
