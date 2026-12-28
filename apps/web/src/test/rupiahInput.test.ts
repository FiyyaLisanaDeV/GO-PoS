import { describe, expect, it } from 'vitest';
import { formatRupiahDigits, parseRupiahDigits } from '../components/RupiahInput';

describe('RupiahInput formatting helpers', () => {
  it('formats large and small Rupiah integers with Indonesian dot thousand separators', () => {
    expect(formatRupiahDigits('58866332')).toBe('58.866.332');
    expect(formatRupiahDigits('25000')).toBe('25.000');
    expect(formatRupiahDigits('2500')).toBe('2.500');
    expect(formatRupiahDigits(1500000)).toBe('1.500.000');
    expect(formatRupiahDigits('0')).toBe('0');
    expect(formatRupiahDigits('')).toBe('');
  });

  it('parses formatted strings and strips non-digits cleanly', () => {
    expect(parseRupiahDigits('Rp 58.866.332')).toBe('58866332');
    expect(parseRupiahDigits('0025.000')).toBe('25000');
    expect(parseRupiahDigits('000')).toBe('0');
    expect(parseRupiahDigits('abc')).toBe('');
  });
});
