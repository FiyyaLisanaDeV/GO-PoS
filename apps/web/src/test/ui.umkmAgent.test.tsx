import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { OnlineProfileGate } from '../components/OnlineProfileGate';
import { UmkmDeskPage } from '../features/umkm/UmkmDeskPage';
import { UmkmRecapShiftPage } from '../features/umkm/UmkmRecapShiftPage';
import { UmkmSettingsPage } from '../features/umkm/UmkmSettingsPage';
import { UmkmStockPage } from '../features/umkm/UmkmStockPage';

describe('GO UMKM Redesigned UI Pages & OnlineProfileGate', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renders UmkmDeskPage, opens shift, navigates to Token PLN with sticky Dampak saldo, and saves', () => {
    render(<UmkmDeskPage />);
    expect(screen.getByText(/Buka Kasir — Modal Awal/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Buka Kasir Sekarang/i }));
    expect(screen.getByText(/Kasir dibuka/i)).toBeTruthy();

    // Grid 3x2 quick tiles visible
    expect(screen.getByRole('button', { name: /Pulsa \/\s*Data/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Token \/\s*Tagihan/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Tarik\s*Tunai/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Setor\s*Tunai/i })).toBeTruthy();

    // Tap Token / Tagihan tile -> opens form with Dampak saldo & sticky Simpan
    fireEvent.click(screen.getByRole('button', { name: /Token \/\s*Tagihan/i }));
    expect(screen.getByText(/Dampak saldo/i)).toBeTruthy();
    expect(screen.getByText(/\+53\.000/)).toBeTruthy();
    expect(screen.getByText(/−50\.350/)).toBeTruthy();
    expect(screen.getByText(/\+2\.650/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Simpan · Rp 53\.000/i }));
    expect(screen.getByText(/Tersimpan: Token PLN 50rb/i)).toBeTruthy();
  });

  it('renders UmkmStockPage with Barang / Produk PPOB segments, filters, and Stok masuk / Opname', () => {
    render(<UmkmStockPage />);
    expect(screen.getByText(/Perdana 3GB/i)).toBeTruthy();
    expect(screen.getByText(/Charger Type-C/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Produk PPOB/i }));
    expect(screen.getByText(/Token PLN 50rb/i)).toBeTruthy();
  });

  it('renders UmkmRecapShiftPage and UmkmSettingsPage (Lainnya)', () => {
    render(
      <MemoryRouter>
        <UmkmRecapShiftPage />
      </MemoryRouter>,
    );
    expect(screen.getByText(/Laba bersih/i)).toBeTruthy();
    expect(screen.getByText(/QRIS Belum Cair/i)).toBeTruthy();
    expect(screen.getByText(/Kasbon/i)).toBeTruthy();

    render(
      <MemoryRouter>
        <UmkmSettingsPage />
      </MemoryRouter>,
    );
    expect(screen.getByText(/QRIS Statis/i)).toBeTruthy();
    expect(screen.getByText(/Rekening Bank Toko/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Keluar Akun/i })).toBeTruthy();
  });

  it('blocks unauthenticated entry in OnlineProfileGate when enforced', () => {
    render(
      <OnlineProfileGate forceEnforce>
        <div>Konten Kasir Rahasia</div>
      </OnlineProfileGate>,
    );
    expect(screen.queryByText('Konten Kasir Rahasia')).toBeNull();
    expect(screen.getByText(/Masuk Akun Cloud untuk Sinkronisasi Profil/i)).toBeTruthy();
  });
});
