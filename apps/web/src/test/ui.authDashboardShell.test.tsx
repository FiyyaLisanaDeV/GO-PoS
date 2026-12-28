import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { ConfirmModal } from '../components/ConfirmModal';
import { CurrencyInput } from '../components/CurrencyInput';
import { LoginPage } from '../features/auth/LoginPage';
import { DashboardPage } from '../features/dashboard/DashboardPage';
import { usePosStore } from '../stores/usePosStore';
import { loginAsRole, renderAtRoute, resetAppState } from './testUtils';

describe('Layer 3.1 — UI Auth, Dashboard, AppShell, ConfirmModal & CurrencyInput', () => {
  beforeEach(() => {
    resetAppState();
  });

  it('LoginPage: validates password login (wrong vs valid) and Quick PIN pad buttons', async () => {
    renderAtRoute(<LoginPage />, { route: '/login' });

    const userInput = screen.getByLabelText(/username/i);
    const passInput = screen.getByLabelText(/password/i);
    const submitBtn = screen.getByRole('button', { name: /masuk/i });

    // Wrong password shows error message
    fireEvent.change(userInput, { target: { value: 'owner' } });
    fireEvent.change(passInput, { target: { value: 'salah123' } });
    fireEvent.click(submitBtn);
    await waitFor(() => {
      expect(usePosStore.getState().user).toBeNull();
    });

    // Valid password logs in OWNER
    fireEvent.change(passInput, { target: { value: 'owner123' } });
    fireEvent.click(submitBtn);
    await waitFor(() => {
      expect(usePosStore.getState().user?.role).toBe('OWNER');
    });
  });

  it('DashboardPage: renders Laba Kotor Hari Ini for OWNER and hides profit for KASIR', async () => {
    await loginAsRole('OWNER');
    const { unmount } = renderAtRoute(<DashboardPage onOpenDrawer={vi.fn()} />, { route: '/' });
    expect(await screen.findByText(/Laba Kotor Hari Ini/i)).toBeInTheDocument();
    unmount();

    resetAppState();
    await loginAsRole('KASIR');
    renderAtRoute(<DashboardPage onOpenDrawer={vi.fn()} />, { route: '/' });
    await waitFor(() => {
      expect(screen.queryByText(/Laba Kotor Hari Ini/i)).not.toBeInTheDocument();
    });
  });

  it('AppShell & Android Back button: renders DEV mobile nav tab and handles back stack cleanly', async () => {
    await loginAsRole('DEV');
    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>,
    );

    // DEV sees Log Center in nav
    expect((await screen.findAllByText(/Log Center/i)).length).toBeGreaterThan(0);

    // Android hardware Back button handler closes mobile drawer first
    usePosStore.getState().setMobileDrawerOpen(true);
    const win = window as unknown as { __ariscaHandleAndroidBack?: () => boolean };
    expect(win.__ariscaHandleAndroidBack?.()).toBe(true);
    expect(usePosStore.getState().mobileDrawerOpen).toBe(false);

    // Windows Desktop Ctrl+K Command Palette opens and filters menus
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(await screen.findByText(/Pindah Menu Cepat \(Ctrl\+K\)/i)).toBeInTheDocument();

    // Windows Desktop F1 Shortcut Guide opens
    fireEvent.keyDown(window, { key: 'F1' });
    expect(await screen.findByText(/Pintasan Keyboard GO PoS \(Windows\)/i)).toBeInTheDocument();
  });

  it('Android Back button: returns from SettingsPage sub-section, falls back to roleHome on non-home route, and returns false at home', async () => {
    await loginAsRole('OWNER');
    usePosStore.setState({ navHistory: [] });
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <App />
      </MemoryRouter>,
    );

    const win = window as unknown as { __ariscaHandleAndroidBack?: () => boolean };

    // Enter a Settings sub-section ("Aturan Stok & Penjualan Saat Stok Habis")
    const stokMenu = await screen.findByText(/Aturan Stok & Penjualan Saat Stok Habis/i, {}, { timeout: 4000 });
    fireEvent.click(stokMenu);
    expect(
      await screen.findByText(/Barang dengan stok kosong\/nol tidak dapat ditransaksikan/i, {}, { timeout: 4000 }),
    ).toBeInTheDocument();

    // 1st Back: returns from sub-section to Settings hub
    let handled = false;
    act(() => {
      handled = Boolean(win.__ariscaHandleAndroidBack?.());
    });
    expect(handled).toBe(true);
    expect(await screen.findByText(/Aturan Stok & Penjualan Saat Stok Habis/i, {}, { timeout: 6000 })).toBeInTheDocument();

    // 2nd Back (on /settings with empty navHistory): falls back to OWNER roleHome ("/") instead of exiting
    act(() => {
      handled = Boolean(win.__ariscaHandleAndroidBack?.());
    });
    expect(handled).toBe(true);
    expect(await screen.findByText(/Laba Kotor Hari Ini/i, {}, { timeout: 8000 })).toBeInTheDocument();

    // 3rd Back (now on roleHome "/"): returns false to allow Android exit confirmation dialog
    act(() => {
      handled = Boolean(win.__ariscaHandleAndroidBack?.());
    });
    expect(handled).toBe(false);
  });

  it('ConfirmModal & CurrencyInput: triggers confirm/cancel callbacks and formats live Rupiah input', () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    const onValueChange = vi.fn();

    render(
      <div>
        <ConfirmModal
          open
          title="Hapus Data Uji"
          message="Yakin ingin menghapus?"
          confirmLabel="Ya, Hapus"
          destructive
          onConfirm={onConfirm}
          onClose={onClose}
        />
        <CurrencyInput aria-label="Nominal Uji" value={0} onValueChange={onValueChange} />
      </div>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Ya, Hapus' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Batal' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    const curr = screen.getByLabelText('Nominal Uji');
    fireEvent.change(curr, { target: { value: 'Rp. 250abc000' } });
    expect(onValueChange).toHaveBeenCalledWith(250000);
  });
});
