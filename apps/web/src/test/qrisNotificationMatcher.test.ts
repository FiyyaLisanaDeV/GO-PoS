import { describe, expect, it } from 'vitest';
import {
  extractRupiahAmountFromText,
  matchNotificationToSession,
  parseMerchantPaymentNotification,
  type RawMerchantNotification,
} from '../services/qris/qrisNotificationMatcher';

describe('qrisNotificationMatcher (GoPay Merchant & QRIS Android)', () => {
  it('extracts integer Rupiah amounts across Indonesian formatting styles', () => {
    expect(extractRupiahAmountFromText('Pembayaran QRIS Rp49.957 diterima')).toBe(49_957);
    expect(extractRupiahAmountFromText('Kamu menerima Rp 1.250.000,00 lewat QRIS')).toBe(1_250_000);
    expect(extractRupiahAmountFromText('Transaksi berhasil IDR 25,000.00')).toBe(25_000);
    expect(extractRupiahAmountFromText('Pembayaran Rp1.500 berhasil masuk')).toBe(1_500);
    expect(extractRupiahAmountFromText('Halo ini pesan tanpa nominal')).toBeNull();
  });

  it('accepts genuine GoPay Merchant QRIS payment notification and matches active session', () => {
    const now = Date.now();
    const notif: RawMerchantNotification = {
      id: 'com.gojek.gopaymerchant:1',
      package_name: 'com.gojek.gopaymerchant',
      title: 'Pembayaran QRIS diterima',
      text: 'Kamu menerima pembayaran sebesar Rp49.957 lewat QRIS.',
      post_time: now + 3_000,
    };

    const parsed = parseMerchantPaymentNotification(notif);
    expect(parsed.is_whitelisted).toBe(true);
    expect(parsed.is_payment_received).toBe(true);
    expect(parsed.amount_idr).toBe(49_957);

    const matched = matchNotificationToSession(
      parsed,
      {
        expected_payable_amount: 49_957,
        started_at_ms: now,
        expires_at_ms: now + 15 * 60_000,
        enabled_packages: ['com.gojek.gopaymerchant'],
      },
      new Set(),
    );
    expect(matched).toBe(true);

    // Anti-replay: ID yang sudah dikonsumsi tidak boleh cocok lagi
    const replayed = matchNotificationToSession(
      parsed,
      {
        expected_payable_amount: 49_957,
        started_at_ms: now,
        expires_at_ms: now + 15 * 60_000,
        enabled_packages: ['com.gojek.gopaymerchant'],
      },
      new Set(['com.gojek.gopaymerchant:1']),
    );
    expect(replayed).toBe(false);
  });

  it('rejects WhatsApp spoof, payout/withdrawal, promo, and failed notifications', () => {
    const now = Date.now();

    const whatsappSpoof = parseMerchantPaymentNotification({
      id: 'wa:1',
      package_name: 'com.whatsapp',
      title: 'GoPay Merchant',
      text: 'Pembayaran QRIS sebesar Rp49.957 diterima',
      post_time: now,
    });
    expect(whatsappSpoof.is_whitelisted).toBe(false);
    expect(whatsappSpoof.is_payment_received).toBe(false);

    const withdrawal = parseMerchantPaymentNotification({
      id: 'gp:payout',
      package_name: 'com.gojek.gopaymerchant',
      title: 'Penarikan dana berhasil',
      text: 'Pencairan saldo sebesar Rp500.000 ke BCA berhasil',
      post_time: now,
    });
    expect(withdrawal.is_payment_received).toBe(false);
    expect(withdrawal.reject_reason).toMatch(/non-pembayaran/i);

    const failed = parseMerchantPaymentNotification({
      id: 'gp:fail',
      package_name: 'com.gojek.gopaymerchant',
      title: 'Pembayaran QRIS gagal',
      text: 'Transaksi sebesar Rp49.957 dibatalkan',
      post_time: now,
    });
    expect(failed.is_payment_received).toBe(false);
  });
});
