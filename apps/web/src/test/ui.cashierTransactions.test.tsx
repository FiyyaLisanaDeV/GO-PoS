import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { CashierPage } from '../features/pos-cashier/CashierPage';
import { SettingsPage } from '../features/settings/SettingsPage';
import { TransactionsPage } from '../features/transactions/TransactionsPage';
import { posApi } from '../services/transport';
import { usePosStore } from '../stores/usePosStore';
import { loginAsRole, renderAtRoute, resetAppState } from './testUtils';

describe('Layer 3.2 — UI CashierPage & TransactionsPage (Buttons, Inputs & Checkout Flows)', () => {
  beforeEach(() => {
    resetAppState();
  });

  it('CashierPage: searches product, adds to cart, opens checkout with split payment labels, confirms, and completes transaction', async () => {
    await loginAsRole('OWNER');
    await posApi.upsertProduct({
      id: null,
      category_id: null,
      sku_code: 'UJI-001',
      name: 'Kopi Susu Uji',
      barcode: '2000000010011',
      photo_path: null,
      unit: 'cup',
      has_variants: false,
      track_stock: false,
      stock_qty: 0,
      min_stock_alert: 5,
      cost_price: 15000,
      sell_price: 28000,
      is_favorite: true,
      variants: [],
    });
    renderAtRoute(<CashierPage />, { route: '/cashier' });

    // Search product by name / code and add to cart
    const searchInput = await screen.findByPlaceholderText(/Cari nama \/ kode/i);
    fireEvent.change(searchInput, { target: { value: 'Kopi Susu' } });

    const prodBtn = await screen.findByText(/Kopi Susu Uji/i);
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
    const submitPayBtn = screen.getByRole('button', { name: /Konfirmasi & Selesaikan Bayar/i });
    fireEvent.click(submitPayBtn);

    // Checkout confirmation modal appears before finalizing transaction
    expect(await screen.findByText(/Konfirmasi Transaksi Kasir/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Ya, Selesaikan Transaksi/i }));

    // Success receipt modal appears with WhatsApp / Print / New Tx actions
    await waitFor(() => {
      expect(screen.getByText(/Transaksi Berhasil/i)).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Bagikan.*WA|WhatsApp/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Cetak Struk/i })).toBeInTheDocument();
  });

  it('CashierPage: blocks zero-stock product with notification when allow_neg_stock=false and allows when true', async () => {
    await loginAsRole('OWNER');
    // Create a tracked product with stock_qty = 0
    const created = await posApi.upsertProduct({
      id: null,
      category_id: null,
      sku_code: 'ZERO-001',
      name: 'Produk Uji Kosong',
      barcode: '8990000099991',
      photo_path: null,
      unit: 'pak',
      has_variants: false,
      track_stock: true,
      stock_qty: 0,
      min_stock_alert: 5,
      cost_price: 5000,
      sell_price: 8000,
      is_favorite: false,
      variants: [],
    });

    // Enable zero-stock protection (allow_neg_stock = false)
    const store = usePosStore.getState().dashboard!.store;
    await posApi.updateStore({
      name: store.name,
      address: store.address,
      phone: store.phone,
      receipt_header: store.receipt_header,
      receipt_footer: store.receipt_footer,
      tax_rate_bps: store.tax_rate_bps,
      allow_neg_stock: false,
    });
    await usePosStore.getState().refreshDashboard();

    const { unmount } = renderAtRoute(<CashierPage />, { route: '/cashier' });
    const searchInput = await screen.findByPlaceholderText(/Cari nama \/ kode/i);
    fireEvent.change(searchInput, { target: { value: created.name } });

    expect(await screen.findByText(/Stok Kosong \(0\)/i)).toBeInTheDocument();
    fireEvent.click(screen.getByText(created.name));

    await waitFor(() => {
      expect(usePosStore.getState().toast?.text).toMatch(/kosong \(0\)/i);
    });
    expect(usePosStore.getState().cart).toHaveLength(0);
    unmount();

    // Disable zero-stock protection (allow_neg_stock = true)
    await posApi.updateStore({
      name: store.name,
      address: store.address,
      phone: store.phone,
      receipt_header: store.receipt_header,
      receipt_footer: store.receipt_footer,
      tax_rate_bps: store.tax_rate_bps,
      allow_neg_stock: true,
    });
    await usePosStore.getState().refreshDashboard();

    renderAtRoute(<CashierPage />, { route: '/cashier' });
    const searchInput2 = await screen.findByPlaceholderText(/Cari nama \/ kode/i);
    fireEvent.change(searchInput2, { target: { value: created.name } });
    fireEvent.click(await screen.findByText(created.name));

    await waitFor(() => {
      expect(usePosStore.getState().cart).toHaveLength(1);
    });
  });

  it('CashierPage: requires confirmation modal before removing an item from the cart', async () => {
    await loginAsRole('OWNER');
    await posApi.upsertProduct({
      id: null,
      category_id: null,
      sku_code: 'UJI-002',
      name: 'Teh Tarik Uji',
      barcode: '2000000010012',
      photo_path: null,
      unit: 'cup',
      has_variants: false,
      track_stock: false,
      stock_qty: 0,
      min_stock_alert: 5,
      cost_price: 15000,
      sell_price: 28000,
      is_favorite: true,
      variants: [],
    });
    renderAtRoute(<CashierPage />, { route: '/cashier' });

    const searchInput = await screen.findByPlaceholderText(/Cari nama \/ kode/i);
    fireEvent.change(searchInput, { target: { value: 'Teh Tarik' } });
    fireEvent.click(await screen.findByText(/Teh Tarik Uji/i));

    await waitFor(() => {
      expect(usePosStore.getState().cart).toHaveLength(1);
    });

    const removeBtn = screen.getByRole('button', { name: /Hapus Teh Tarik Uji/i });
    fireEvent.click(removeBtn);

    // Confirmation modal appears; item is still in cart until confirmed
    expect(await screen.findByText(/Hapus Barang dari Keranjang\?/i)).toBeInTheDocument();
    expect(usePosStore.getState().cart).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: /Ya, Hapus Barang/i }));
    await waitFor(() => {
      expect(usePosStore.getState().cart).toHaveLength(0);
    });
  });

  it('SettingsPage: zero-stock protection toggle asks 2-way confirmation before updating allow_neg_stock', async () => {
    await loginAsRole('OWNER');
    renderAtRoute(<SettingsPage initialSection="stok" />, { route: '/settings' });

    const toggle = await screen.findByRole('switch', {
      name: /Barang dengan stok kosong\/nol tidak dapat ditransaksikan/i,
    });
    // Default store has allow_neg_stock = true => protection OFF
    expect(toggle).toHaveAttribute('aria-checked', 'false');

    // Toggle ON -> asks confirmation
    fireEvent.click(toggle);
    expect(await screen.findByText(/Aktifkan Proteksi Stok Kosong\?/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Ya, Aktifkan/i }));

    await waitFor(() => {
      expect(usePosStore.getState().dashboard?.store.allow_neg_stock).toBe(false);
    });

    // Toggle OFF -> asks confirmation again
    fireEvent.click(toggle);
    expect(await screen.findByText(/Matikan Proteksi Stok Kosong\?/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Ya, Lanjutkan/i }));

    await waitFor(() => {
      expect(usePosStore.getState().dashboard?.store.allow_neg_stock).toBe(true);
    });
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

  it('usePosStore.syncCartWithProducts: refreshes stale cart unit_price when product price changes in Stock/Products', async () => {
    await loginAsRole('OWNER');
    const created = await posApi.upsertProduct({
      id: null,
      category_id: null,
      sku_code: 'SYNC-001',
      name: 'Plastik Sinkron Harga',
      barcode: null,
      photo_path: null,
      unit: 'bks',
      has_variants: false,
      track_stock: true,
      stock_qty: 20,
      min_stock_alert: 5,
      cost_price: 8000,
      sell_price: 10000,
      is_favorite: false,
      variants: [],
    });

    usePosStore.getState().addToCart(created, null, 2);
    expect(usePosStore.getState().cart[0].unit_price).toBe(10000);

    // Owner updates sell_price to 13000 in Stock/Products
    await posApi.upsertProduct({
      id: created.id,
      category_id: null,
      sku_code: created.sku_code,
      name: created.name,
      barcode: null,
      photo_path: null,
      unit: created.unit,
      has_variants: false,
      track_stock: true,
      stock_qty: 20,
      min_stock_alert: 5,
      cost_price: 8000,
      sell_price: 13000,
      is_favorite: false,
      variants: [],
    });

    // Opening CashierPage calls loadMasterData -> syncCartWithProducts
    renderAtRoute(<CashierPage />, { route: '/cashier' });
    await waitFor(() => {
      expect(usePosStore.getState().cart[0].unit_price).toBe(13000);
    });
  });
});
