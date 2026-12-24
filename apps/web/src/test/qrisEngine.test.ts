import { describe, expect, it } from 'vitest';
import {
  allocateUniqueDiscount,
  convertStaticToDynamic,
  crc16CcittFalse,
  formatCrc16Hex,
  parseAndValidateQris,
  parseTlv,
} from '../services/qris/qrisEngine';

const SAMPLE_STATIC_QRIS =
  '00020101021126440014ID.CO.QRIS.WWW0115ID10200240000000303UMI5204549953033605802ID5912TOKO DEMO QR6010JAKARTA UT61059999963045380';

describe('qrisEngine (EMVCo Static -> Dynamic + Unique Discount)', () => {
  it('computes EMVCo CRC-16/CCITT-FALSE matching standard vector 29B1', () => {
    expect(crc16CcittFalse('123456789')).toBe(0x29b1);
    expect(formatCrc16Hex(crc16CcittFalse('123456789'))).toBe('29B1');
  });

  it('validates static QRIS payload and extracts merchant metadata', () => {
    const parsed = parseAndValidateQris(SAMPLE_STATIC_QRIS);
    expect(parsed.payload_format).toBe('01');
    expect(parsed.point_of_initiation).toBe('11');
    expect(parsed.is_dynamic).toBe(false);
    expect(parsed.currency_code).toBe('360');
    expect(parsed.country_code).toBe('ID');
    expect(parsed.merchant_name).toBe('TOKO DEMO QR');
    expect(parsed.merchant_city).toBe('JAKARTA UT');
    expect(parsed.crc).toBe('5380');
  });

  it('rejects tampered CRC-16 checksum', () => {
    const bad = `${SAMPLE_STATIC_QRIS.slice(0, -4)}0000`;
    expect(() => parseAndValidateQris(bad)).toThrow(/CRC-16/i);
  });

  it('converts static QRIS to dynamic with exact Tag 54 in ascending tag order', () => {
    const res = convertStaticToDynamic(SAMPLE_STATIC_QRIS, {
      base_amount: 50_000,
      discount_mode: 'disabled',
    });
    expect(res.unique_discount).toBe(0);
    expect(res.payable_amount).toBe(50_000);
    expect(res.payload).toContain('010212');
    expect(res.payload).toContain('53033605405500005802ID');

    const reparsed = parseAndValidateQris(res.payload);
    expect(reparsed.is_dynamic).toBe(true);
    expect(reparsed.existing_amount).toBe('50000');
  });

  it('allocates unique discount with 0% surcharge and avoids active slot collisions', () => {
    const alloc = allocateUniqueDiscount(50_000, 'pos_cashier', [49_957], 42);
    expect(alloc.payable_amount).not.toBe(49_957);
    expect(alloc.unique_discount).toBeGreaterThanOrEqual(1);
    expect(alloc.unique_discount).toBeLessThanOrEqual(99);
    expect(alloc.payable_amount).toBe(50_000 - alloc.unique_discount);
  });

  it('embeds optional Tag 62.05 reference label and validates BI max limit', () => {
    const res = convertStaticToDynamic(SAMPLE_STATIC_QRIS, {
      base_amount: 99_000,
      discount_mode: 'saas_billing',
      entropy: 77,
      reference_label: 'INV-2026-001',
    });
    expect(res.unique_discount).toBeGreaterThanOrEqual(1);
    expect(res.unique_discount).toBeLessThanOrEqual(499);
    expect(res.payable_amount).toBe(99_000 - res.unique_discount);

    const reparsed = parseAndValidateQris(res.payload);
    const tag62 = reparsed.fields.find((f) => f.tag === '62');
    expect(tag62).toBeDefined();
    const sub62 = parseTlv(tag62!.value);
    expect(sub62.some((sf) => sf.tag === '05' && sf.value === 'INV-2026-001')).toBe(true);

    expect(() =>
      convertStaticToDynamic(SAMPLE_STATIC_QRIS, {
        base_amount: 10_000_001,
        discount_mode: 'disabled',
      }),
    ).toThrow(/10\.000\.000/);

    expect(() =>
      convertStaticToDynamic(SAMPLE_STATIC_QRIS, {
        base_amount: 50_000,
        discount_mode: 'disabled',
        unique_discount_override: -100,
      }),
    ).toThrow(/surcharge/i);
  });
});
