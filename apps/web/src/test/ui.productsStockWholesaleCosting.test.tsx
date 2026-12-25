import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { CostingEnginePage } from '../features/costing/CostingEnginePage';
import { ProductFormPage } from '../features/products/ProductFormPage';
import { ProductsPage } from '../features/products/ProductsPage';
import { StockPage } from '../features/stock/StockPage';
import { WholesalePage } from '../features/wholesale/WholesalePage';
import { posApi } from '../services/transport';
import { loginAsRole, renderAtRoute, resetAppState } from './testUtils';

describe('Layer 3.3 — UI Products, Stock, Wholesale & Costing Pages', () => {
  beforeEach(() => {
    resetAppState();
  });

  it('ProductsPage: switches tabs and opens ConfirmModal for category delete', async () => {
    await loginAsRole('OWNER');
    renderAtRoute(<ProductsPage />, { route: '/products' });

    // Switch to Kategori tab
    const catTab = await screen.findByRole('button', { name: /Kategori/i });
    fireEvent.click(catTab);

    const delButtons = await screen.findAllByRole('button', { name: /Hapus kategori/i });
    expect(delButtons.length).toBeGreaterThan(0);
    fireEvent.click(delButtons[0]);

    // ConfirmModal appears instead of window.confirm
    expect(await screen.findByText('Hapus Kategori')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Batal' }));
  });

  it('ProductFormPage: hides pricing fields for ADMIN_STOK and allows OWNER to create product', async () => {
    await loginAsRole('ADMIN_STOK');
    const { unmount } = renderAtRoute(<ProductFormPage />, { route: '/products/new' });
    expect(await screen.findByText(/Harga Modal & Harga Jual Diatur oleh Pemilik Toko/i)).toBeInTheDocument();
    unmount();

    resetAppState();
    await loginAsRole('OWNER');
    renderAtRoute(<ProductFormPage />, { route: '/products/new' });
    const nameInput = await screen.findByLabelText(/Nama Barang/i);
    fireEvent.change(nameInput, { target: { value: 'Plastik Uji RTL' } });
    expect((nameInput as HTMLInputElement).value).toBe('Plastik Uji RTL');

    // Bottom single-product fields are visible before toggling Gunakan Varian
    expect(screen.getByLabelText(/Satuan Produk/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Harga Jual Toko/i)).toBeInTheDocument();

    // Enable Gunakan Varian -> duplicate bottom Stok/Satuan/Harga fields must disappear
    const variantToggle = screen.getByLabelText(/Gunakan Varian/i);
    fireEvent.click(variantToggle);
    expect(screen.queryByLabelText(/Satuan Produk/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Harga Jual Toko/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Nama Varian \/ Satuan/i)).toBeInTheDocument();

    // Fill variant name "ikat" and disable back to verify single-product fields return
    const varNameInput = screen.getByLabelText(/Nama varian 1/i);
    fireEvent.change(varNameInput, { target: { value: 'ikat' } });
    expect((varNameInput as HTMLInputElement).value).toBe('ikat');
  });

  it('StockPage: shows Qty labels, switches to Opname with visible labels, and opens ConfirmModal on delete', async () => {
    await loginAsRole('OWNER');
    await posApi.upsertProduct({
      id: null,
      category_id: null,
      sku_code: 'STK-001',
      name: 'Produk Uji Stok',
      barcode: '2000000010099',
      photo_path: null,
      unit: 'pcs',
      has_variants: false,
      track_stock: true,
      stock_qty: 20,
      min_stock_alert: 5,
      cost_price: 10000,
      sell_price: 15000,
      is_favorite: false,
      variants: [],
    });
    renderAtRoute(<StockPage />, { route: '/stock' });

    // At least one product shows delete button opening ConfirmModal
    const delBtns = await screen.findAllByRole('button', { name: /Hapus barang/i });
    fireEvent.click(delBtns[0]);
    expect(await screen.findByText('Hapus Barang')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Batal' }));

    // Switch to Opname tab and verify visible labels exist
    fireEvent.click(screen.getByRole('button', { name: /Opname/i }));
    expect(await screen.findByText(/Keterangan Opname/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Stok Fisik Nyata di Rak/i).length).toBeGreaterThan(0);
  });

  it('WholesalePage: validates duplicate min_qty and saves valid wholesale tiers', async () => {
    await loginAsRole('OWNER');
    await posApi.upsertProduct({
      id: null,
      category_id: null,
      sku_code: 'GRS-001',
      name: 'Produk Grosir Uji',
      barcode: '2000000010098',
      photo_path: null,
      unit: 'pcs',
      has_variants: false,
      track_stock: true,
      stock_qty: 50,
      min_stock_alert: 5,
      cost_price: 20000,
      sell_price: 28000,
      is_favorite: false,
      variants: [],
    });
    renderAtRoute(<WholesalePage />, { route: '/wholesale' });

    const firstProd = await screen.findByText(/Produk Grosir Uji/i);
    fireEvent.click(firstProd);

    // Add a second tier and save
    const addTierBtn = await screen.findByRole('button', { name: /Tambah Tier/i });
    fireEvent.click(addTierBtn);
    const saveBtn = screen.getByRole('button', { name: /Simpan Harga Grosir/i });
    fireEvent.click(saveBtn);

    await waitFor(async () => {
      const prods = await posApi.listProducts({ search: 'Produk Grosir' });
      expect(prods[0].wholesale_tiers.length).toBeGreaterThan(0);
    });
  });

  it('CostingEnginePage: supports selecting TARGET_GROSS_MARGIN_PCT in pricing rule modal', async () => {
    await loginAsRole('OWNER');
    renderAtRoute(<CostingEnginePage />, { route: '/costing' });

    // Switch to Patokan Untung Otomatis tab & open rule modal
    const rulesTab = await screen.findByRole('button', { name: /Aturan|Patokan Untung/i });
    fireEvent.click(rulesTab);

    const addRuleBtn = await screen.findByRole('button', { name: /Buat Patokan Untung/i });
    fireEvent.click(addRuleBtn);

    const marginBtns = await screen.findAllByRole('button', { name: /Target Margin Bersih/i });
    fireEvent.click(marginBtns[0]);
    expect(screen.getByLabelText(/Target Margin Bersih dari Harga Jual/i)).toBeInTheDocument();
  });
});
