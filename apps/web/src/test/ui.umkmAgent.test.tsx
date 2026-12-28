import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { OnlineProfileGate } from '../components/OnlineProfileGate';
import { UmkmDeskPage } from '../features/umkm/UmkmDeskPage';
import { UmkmRecapShiftPage } from '../features/umkm/UmkmRecapShiftPage';
import { UmkmSettingsPage } from '../features/umkm/UmkmSettingsPage';

describe('GO UMKM UI Pages & OnlineProfileGate', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renders UmkmDeskPage, opens shift, and saves PPOB transaction via confirm modal', () => {
    render(<UmkmDeskPage />);
    expect(screen.getByText(/1\. Buka Kasir/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Buka Kasir Sekarang/i }));
    expect(screen.getByText(/Kasir berhasil dibuka/i)).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText(/Token PLN 50rb/i), {
      target: { value: 'Token PLN 50rb Test' },
    });
    fireEvent.change(screen.getByPlaceholderText('50000'), {
      target: { value: '53000' },
    });
    fireEvent.change(screen.getByPlaceholderText('50350'), {
      target: { value: '50350' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Simpan Transaksi/i }));
    expect(screen.getByText(/Konfirmasi Simpan Transaksi/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Ya, Simpan/i }));
    expect(screen.getByText(/Transaksi tersimpan/i)).toBeTruthy();
  });

  it('renders UmkmRecapShiftPage and UmkmSettingsPage with customizable merchant banks', () => {
    render(<UmkmRecapShiftPage />);
    expect(screen.getByText(/Keuntungan Bersih/i)).toBeTruthy();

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
