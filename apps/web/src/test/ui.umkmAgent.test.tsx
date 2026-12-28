import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it } from 'vitest';
import { OnlineProfileGate } from '../components/OnlineProfileGate';
import { UmkmDeskPage } from '../features/umkm/UmkmDeskPage';
import { UmkmRecapShiftPage } from '../features/umkm/UmkmRecapShiftPage';
import { UmkmSettingsPage } from '../features/umkm/UmkmSettingsPage';

describe('GO UMKM UI Pages & OnlineProfileGate', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renders UmkmDeskPage, opens shift, formats Rupiah inputs, and saves PPOB transaction via confirm modal', () => {
    render(<UmkmDeskPage />);
    expect(screen.getByText(/1\. Buka Kasir/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Buka Kasir Sekarang/i }));
    expect(screen.getByText(/Kasir berhasil dibuka/i)).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText(/Token PLN 50rb/i), {
      target: { value: 'Token PLN 50rb Test' },
    });
    const principalInput = screen.getByPlaceholderText('50.000') as HTMLInputElement;
    fireEvent.change(principalInput, {
      target: { value: '53000' },
    });
    expect(principalInput.value).toBe('53.000');

    const costInput = screen.getByPlaceholderText('50.350') as HTMLInputElement;
    fireEvent.change(costInput, {
      target: { value: '50350' },
    });
    expect(costInput.value).toBe('50.350');

    fireEvent.click(screen.getByRole('button', { name: /Simpan Transaksi/i }));
    expect(screen.getByText(/Konfirmasi Simpan Transaksi/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Ya, Simpan/i }));
    expect(screen.getByText(/Transaksi tersimpan/i)).toBeTruthy();
  });

  it('renders UmkmRecapShiftPage and UmkmSettingsPage with customizable merchant banks', () => {
    render(
      <MemoryRouter>
        <UmkmRecapShiftPage />
      </MemoryRouter>,
    );
    expect(screen.getByText(/Keuntungan Bersih/i)).toBeTruthy();
    expect(screen.getByText(/Kasir Belum Dibuka/i)).toBeTruthy();

    render(<UmkmSettingsPage />);
    fireEvent.click(screen.getByRole('button', { name: /QRIS & Rekening/i }));
    expect(screen.getByText(/Rekening Bank Merchant Customizable/i)).toBeTruthy();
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
