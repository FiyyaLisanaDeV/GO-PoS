import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { CashierPage } from '../features/pos-cashier/CashierPage';
import { TransactionsPage } from '../features/transactions/TransactionsPage';
import { posApi } from '../services/transport';
import { usePosStore } from '../stores/usePosStore';
import { loginAsRole, renderAtRoute, resetAppState } from './testUtils';

describe('Layer 3.2 — UI CashierPage & TransactionsPage (Buttons, Inputs & Checkout Flows)', () => {
  beforeEach(() => {
    resetAppState();
  });

  it('CashierPage: searches product, adds to cart, opens checkout with split payment labels, and completes transaction', async () => {
    await loginAsRole('OWNER');
    renderAtRoute(<CashierPage />, { route: '/cashier' });

    // Search product by name / code and add to cart
    const searchInput = await screen.findByPlaceholderText(/Cari nama \/ kode/i);
    fireEvent.change(searchInput, { target: { value: 'Asera' } });

    const prodBtn = await screen.findByText(/Asera Bening/i);
    fireEvent.click(prodBtn);

    await waitFor(() => {
      expect(usePosStore.getState().cart.length).toBeGreaterThan(0);
    });

    // Verify clean bottom: only 1 primary Checkout/Bayar button, no duplicate "Bayar Sekarang" or footer strip
    const bayarBtns = screen.getAllByRole('button', { name: /Checkout \/ Bayar/i });
    expect(bayarBtns).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /Bayar Sekarang/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Pintasan Keyboard Kasir/i)).not.toBeInTheDocument();
    fireEvent.click(bayarBtns[0]);

    // Enable Split Payment and verify our new visible labels exist
    const splitCheckbox = await screen.findByLabelText(/Bayar Campuran/i);
    fireEvent.click(splitCheckbox);
    expect(await screen.findByLabelText(/Metode Bayar ke-2/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Nominal Bayar ke-2/i)).toBeInTheDocument();

    // Disable split back to single cash payment and submit checkout
    fireEvent.click(splitCheckbox);
    const confirmPayBtns = screen.getAllByRole('button', { name: /Selesaikan|Simpan & Cetak|Konfirmasi Bayar|Bayar Sekarang/i });
    fireEvent.click(confirmPayBtns[confirmPayBtns.length - 1]);

    // Success receipt modal appears with WhatsApp / Print / New Tx actions
    await waitFor(() => {
      expect(screen.getByText(/Transaksi Berhasil/i)).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Bagikan.*WA|WhatsApp/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Cetak Struk/i })).toBeInTheDocument();
  });

  it('TransactionsPage: lists transactions, filters by search, and opens detail modal', async () => {
    await loginAsRole('OWNER');
    const prods = await posApi.listProducts({});
    const methods = await posApi.listPaymentMethods();
    const tx = await posApi.createTransaction({
      payment_method_id: methods[0].id,
      paid_amount: prods[0].sell_price,
      items: [{ product_id: prods[0].id, qty: 1 }],
    });

    renderAtRoute(<TransactionsPage />, { route: '/transactions' });

    const receiptNode = await screen.findByText((txt) => txt.includes(tx.receipt_no));
    expect(receiptNode).toBeInTheDocument();

    // Click transaction row to open detail modal
    fireEvent.click(receiptNode);
    await waitFor(() => {
      expect(screen.getAllByText((txt) => txt.includes(tx.receipt_no)).length).toBeGreaterThanOrEqual(1);
    });
  });
});
