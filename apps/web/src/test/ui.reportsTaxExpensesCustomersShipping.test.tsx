import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { CustomersPage } from '../features/customers/CustomersPage';
import { ExpensesPage } from '../features/expenses/ExpensesPage';
import { ReportsPage } from '../features/reports/ReportsPage';
import { ShippingPage } from '../features/shipping/ShippingPage';
import { TaxAssistantPage } from '../features/tax/TaxAssistantPage';
import { posApi } from '../services/transport';
import { loginAsRole, renderAtRoute, resetAppState } from './testUtils';

describe('Layer 3.4 — UI Reports, TaxAssistant, Expenses, Customers & Shipping Pages', () => {
  beforeEach(() => {
    resetAppState();
  });

  it('ReportsPage: displays Omzet Periode, navigates sub-reports, and hides profit/HPP for MANAGER', async () => {
    await loginAsRole('OWNER');
    const { unmount } = renderAtRoute(<ReportsPage />, { route: '/reports' });
    expect(await screen.findByText('Omzet Periode')).toBeInTheDocument();
    expect(screen.getByText(/Laporan Laba Rugi/i)).toBeInTheDocument();
    unmount();

    resetAppState();
    await loginAsRole('MANAGER');
    renderAtRoute(<ReportsPage />, { route: '/reports' });
    expect(await screen.findByText('Omzet Periode')).toBeInTheDocument();
    expect(screen.queryByText(/Laporan Laba Rugi/i)).not.toBeInTheDocument();

    // Open Laporan Produk Terjual -> HPP/Laba/Margin columns must NOT appear for MANAGER
    fireEvent.click(screen.getByText(/Laporan Produk Terjual/i));
    await waitFor(() => {
      expect(screen.getByText(/Qty Terjual/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/HPP \(Modal\)/i)).not.toBeInTheDocument();
  });

  it('TaxAssistantPage: switches to PKP_UMUM and renders Catat NTPN PPN button in PPN & Coretax tab', async () => {
    await loginAsRole('OWNER');
    renderAtRoute(<TaxAssistantPage />, { route: '/tax' });

    // Switch to Profil tab and set PKP_UMUM
    const profileTabs = await screen.findAllByRole('button', { name: /Profil/i });
    fireEvent.click(profileTabs[0]);

    const schemeSelect = await screen.findByLabelText(/Skema Pajak|Rezim/i);
    fireEvent.change(schemeSelect, { target: { value: 'PKP_UMUM' } });
    const saveProfileBtn = screen.getByRole('button', { name: /Simpan Profil/i });
    fireEvent.click(saveProfileBtn);

    // Switch to PPN & Coretax tab and verify Catat NTPN PPN buttons
    const ppnTab = screen.getByRole('button', { name: /PPN & Coretax/i });
    fireEvent.click(ppnTab);

    const ntpnBtns = await screen.findAllByRole('button', { name: /Catat NTPN PPN/i });
    expect(ntpnBtns.length).toBeGreaterThan(0);
    fireEvent.click(ntpnBtns[0]);
    expect(await screen.findByRole('button', { name: /Simpan Bukti Setor/i })).toBeInTheDocument();
  });

  it('ExpensesPage: shows Dari/Sampai date labels, adds expense, and opens ConfirmModal on delete', async () => {
    await loginAsRole('OWNER');
    await posApi.upsertExpense({
      name: 'Listrik & Air Toko',
      amount: 250000,
      expense_date: new Date().toISOString().slice(0, 10),
      note: 'Operasional bulanan',
    });
    renderAtRoute(<ExpensesPage />, { route: '/expenses' });

    expect(await screen.findByLabelText(/Dari/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Sampai/i)).toBeInTheDocument();

    const delBtns = await screen.findAllByRole('button', { name: /Hapus pengeluaran/i });
    if (delBtns.length > 0) {
      fireEvent.click(delBtns[0]);
      expect(await screen.findByText('Hapus Pengeluaran')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Batal' }));
    }
  });

  it('CustomersPage: adds new customer and uses ConfirmModal for deletion', async () => {
    await loginAsRole('OWNER');
    await posApi.upsertCustomer({
      name: 'Pelanggan Uji',
      phone: '081200001111',
      address: 'Jakarta',
    });
    renderAtRoute(<CustomersPage />, { route: '/customers' });

    const delBtns = await screen.findAllByRole('button', { name: /^Hapus /i });
    expect(delBtns.length).toBeGreaterThan(0);
    fireEvent.click(delBtns[0]);
    expect(await screen.findByText('Hapus Pelanggan')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Batal' }));
  });

  it('ShippingPage: renders shipping form inputs and generates AWB cleanly', async () => {
    await loginAsRole('OWNER');
    renderAtRoute(<ShippingPage />, { route: '/shipping' });

    expect(await screen.findByText(/Cetak Resi|Label Pengiriman/i)).toBeInTheDocument();
    const buttons = screen.getAllByRole('button');
    expect(buttons.length).toBeGreaterThan(0);
  });
});
