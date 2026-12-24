/**
 * EMVCo QRIS Static-to-Dynamic Engine + Unique Discount Validation (0% Surcharge, Patuh BI).
 *
 * Mirror 1:1 dari `crates/pos-core/src/qris.rs` agar berfungsi mulus baik di Tauri Native
 * (Android/Windows) maupun mode Web Offline / Vitest.
 */

export const QRIS_MIN_AMOUNT_IDR = 1;
export const QRIS_MAX_AMOUNT_IDR = 10_000_000;
export const POS_UNIQUE_DISCOUNT_MAX = 99;
export const SAAS_UNIQUE_DISCOUNT_MAX = 499;
export const UNIQUE_DISCOUNT_MIN_BASE_AMOUNT = 1_000;

export type UniqueDiscountMode = 'disabled' | 'pos_cashier' | 'saas_billing';

export interface TlvField {
  tag: string;
  value: string;
}

export interface ParsedQris {
  payload_format: string;
  point_of_initiation: string;
  is_dynamic: boolean;
  acquirer_domain: string | null;
  nmid: string | null;
  merchant_category_code: string | null;
  currency_code: string | null;
  existing_amount: string | null;
  country_code: string | null;
  merchant_name: string | null;
  merchant_city: string | null;
  postal_code: string | null;
  crc: string;
  fields: TlvField[];
}

export interface DynamicQrisRequest {
  base_amount: number;
  discount_mode: UniqueDiscountMode;
  unique_discount_override?: number;
  active_payable_amounts?: number[];
  entropy?: number;
  reference_label?: string;
}

export interface DynamicQrisResult {
  payload: string;
  base_amount: number;
  unique_discount: number;
  payable_amount: number;
  merchant_name: string;
  merchant_city: string;
  nmid: string | null;
  acquirer_domain: string | null;
  crc: string;
}

export interface MerchantQrisConfig {
  static_payload: string;
  merchant_name: string;
  merchant_city: string;
  nmid: string | null;
  acquirer_domain: string | null;
  unique_discount_enabled: boolean;
  updated_at: string;
}

const QRIS_CONFIG_KEY_PREFIX = 'gopos_qris_config_v1_';
const ACTIVE_SLOTS_KEY = 'gopos_qris_active_slots_v1';
const SLOT_TTL_MS = 15 * 60 * 1000; // 15 menit sesuai jendela pembayaran QRIS

/**
 * CRC-16/CCITT-FALSE sesuai spesifikasi EMVCo MPM:
 * polynomial 0x1021, initial 0xFFFF, no final XOR, MSB-first.
 * Vektor uji: crc16CcittFalse("123456789") === 0x29B1.
 */
export function crc16CcittFalse(input: string): number {
  const bytes = new TextEncoder().encode(input);
  let crc = 0xffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc ^= bytes[i] << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc;
}

export function formatCrc16Hex(crc: number): string {
  return (crc & 0xffff).toString(16).toUpperCase().padStart(4, '0');
}

export function parseTlv(input: string): TlvField[] {
  const chars = Array.from(input);
  const total = chars.length;
  let idx = 0;
  const fields: TlvField[] = [];

  while (idx < total) {
    if (idx + 4 > total) {
      throw new Error('Format TLV QRIS terpotong sebelum header Tag/Length lengkap');
    }
    const tag = chars.slice(idx, idx + 2).join('');
    const lenStr = chars.slice(idx + 2, idx + 4).join('');

    if (!/^\d{2}$/.test(tag)) {
      throw new Error(`Tag EMVCo tidak valid: '${tag}' (harus 2 digit angka)`);
    }
    if (!/^\d{2}$/.test(lenStr)) {
      throw new Error(`Panjang TLV tidak valid pada tag ${tag}: '${lenStr}'`);
    }

    const len = Number.parseInt(lenStr, 10);
    idx += 4;
    if (idx + len > total) {
      throw new Error(`Panjang nilai tag ${tag} (${len}) melebihi sisa payload QRIS`);
    }

    const value = chars.slice(idx, idx + len).join('');
    fields.push({ tag, value });
    idx += len;
  }

  if (fields.length === 0) {
    throw new Error('Payload QRIS kosong');
  }

  return fields;
}

export function serializeTlv(fields: TlvField[]): string {
  let out = '';
  for (const field of fields) {
    const charLen = Array.from(field.value).length;
    if (charLen > 99) {
      throw new Error(`Nilai tag ${field.tag} terlalu panjang (${charLen} karakter, maks 99)`);
    }
    out += field.tag + String(charLen).padStart(2, '0') + field.value;
  }
  return out;
}

export function parseAndValidateQris(raw: string): ParsedQris {
  const trimmed = raw.trim();
  if (trimmed.length < 16) {
    throw new Error('Payload QRIS terlalu pendek atau kosong');
  }

  const fields = parseTlv(trimmed);
  const first = fields[0];
  if (!first || first.tag !== '00' || first.value !== '01') {
    throw new Error("Tag 00 (Payload Format Indicator) harus bernilai '01'");
  }

  const last = fields[fields.length - 1];
  if (!last || last.tag !== '63' || last.value.length !== 4) {
    throw new Error('Tag terakhir QRIS harus Tag 63 (CRC-16) sepanjang 4 karakter hex');
  }

  const payloadWithoutCrc = trimmed.slice(0, trimmed.length - 4);
  const expectedCrc = formatCrc16Hex(crc16CcittFalse(payloadWithoutCrc));
  if (last.value.toUpperCase() !== expectedCrc) {
    throw new Error(`Checksum CRC-16 QRIS tidak cocok (tertulis ${last.value}, seharusnya ${expectedCrc})`);
  }

  let pointOfInitiation = '11';
  let acquirerDomain: string | null = null;
  let nmid: string | null = null;
  let mcc: string | null = null;
  let currencyCode: string | null = null;
  let existingAmount: string | null = null;
  let countryCode: string | null = null;
  let merchantName: string | null = null;
  let merchantCity: string | null = null;
  let postalCode: string | null = null;
  let hasMerchantAccount = false;

  for (const f of fields) {
    const tagNum = Number.parseInt(f.tag, 10);
    if (f.tag === '01') pointOfInitiation = f.value;
    else if (f.tag === '52') mcc = f.value;
    else if (f.tag === '53') currencyCode = f.value;
    else if (f.tag === '54') existingAmount = f.value;
    else if (f.tag === '58') countryCode = f.value;
    else if (f.tag === '59') merchantName = f.value;
    else if (f.tag === '60') merchantCity = f.value;
    else if (f.tag === '61') postalCode = f.value;
    else if (tagNum >= 26 && tagNum <= 51) {
      hasMerchantAccount = true;
      try {
        const subFields = parseTlv(f.value);
        if (tagNum === 51) {
          const found = subFields.find((sf) => sf.tag === '02' && sf.value.length > 0);
          if (found) nmid = found.value;
        } else if (!acquirerDomain) {
          const found = subFields.find((sf) => sf.tag === '00' && sf.value.length > 0);
          if (found) acquirerDomain = found.value;
        }
      } catch {
        // Beberapa acquirer dapat memiliki struktur non-standar; abaikan sub-parse metadata.
      }
    }
  }

  if (!hasMerchantAccount) {
    throw new Error('Payload QRIS tidak memiliki Merchant Account Information (Tag 26-51)');
  }
  if (countryCode !== 'ID') {
    throw new Error("QRIS tidak valid untuk Indonesia (Tag 58 harus 'ID')");
  }
  if (currencyCode !== '360') {
    throw new Error("Mata uang QRIS harus Rupiah / IDR (Tag 53 harus '360')");
  }

  return {
    payload_format: first.value,
    point_of_initiation: pointOfInitiation,
    is_dynamic: pointOfInitiation === '12',
    acquirer_domain: acquirerDomain,
    nmid,
    merchant_category_code: mcc,
    currency_code: currencyCode,
    existing_amount: existingAmount,
    country_code: countryCode,
    merchant_name: merchantName,
    merchant_city: merchantCity,
    postal_code: postalCode,
    crc: expectedCrc,
    fields,
  };
}

function getMaxDiscountForMode(mode: UniqueDiscountMode): number {
  if (mode === 'pos_cashier') return POS_UNIQUE_DISCOUNT_MAX;
  if (mode === 'saas_billing') return SAAS_UNIQUE_DISCOUNT_MAX;
  return 0;
}

export function allocateUniqueDiscount(
  baseAmount: number,
  mode: UniqueDiscountMode,
  activePayableAmounts: number[] = [],
  entropy: number = Date.now(),
): { base_amount: number; unique_discount: number; payable_amount: number } {
  const safeBase = Math.round(baseAmount);
  if (!Number.isFinite(safeBase) || safeBase < QRIS_MIN_AMOUNT_IDR || safeBase > QRIS_MAX_AMOUNT_IDR) {
    throw new Error(`Nominal QRIS harus antara Rp ${QRIS_MIN_AMOUNT_IDR} hingga Rp ${QRIS_MAX_AMOUNT_IDR.toLocaleString('id-ID')}`);
  }

  const maxDiscount = getMaxDiscountForMode(mode);
  if (maxDiscount === 0 || safeBase < UNIQUE_DISCOUNT_MIN_BASE_AMOUNT) {
    return { base_amount: safeBase, unique_discount: 0, payable_amount: safeBase };
  }

  const activeSet = new Set(activePayableAmounts);
  const startOffset = Math.abs(Math.floor(entropy)) % maxDiscount;

  for (let step = 0; step < maxDiscount; step += 1) {
    const candidateDiscount = ((startOffset + step) % maxDiscount) + 1;
    const payable = safeBase - candidateDiscount;
    if (payable >= QRIS_MIN_AMOUNT_IDR && !activeSet.has(payable)) {
      return { base_amount: safeBase, unique_discount: candidateDiscount, payable_amount: payable };
    }
  }

  throw new Error('Semua slot kode diskon unik untuk nominal ini sedang dipakai. Coba lagi sebentar.');
}

function sanitizeReferenceLabel(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, 25);
  if (!cleaned) {
    throw new Error('Reference label QRIS kosong setelah sanitasi');
  }
  return cleaned;
}

export function convertStaticToDynamic(staticQris: string, req: DynamicQrisRequest): DynamicQrisResult {
  const parsed = parseAndValidateQris(staticQris);
  const safeBase = Math.round(req.base_amount);

  if (!Number.isFinite(safeBase) || safeBase < QRIS_MIN_AMOUNT_IDR || safeBase > QRIS_MAX_AMOUNT_IDR) {
    throw new Error(`Nominal QRIS harus antara Rp ${QRIS_MIN_AMOUNT_IDR} hingga Rp ${QRIS_MAX_AMOUNT_IDR.toLocaleString('id-ID')}`);
  }

  let allocation: { base_amount: number; unique_discount: number; payable_amount: number };
  if (req.unique_discount_override !== undefined) {
    const disc = Math.round(req.unique_discount_override);
    if (disc < 0) {
      throw new Error('Diskon unik tidak boleh negatif (surcharge dilarang sesuai regulasi BI)');
    }
    if (disc >= safeBase) {
      throw new Error('Diskon unik tidak boleh melebihi atau sama dengan nominal tagihan');
    }
    allocation = { base_amount: safeBase, unique_discount: disc, payable_amount: safeBase - disc };
  } else {
    allocation = allocateUniqueDiscount(
      safeBase,
      req.discount_mode,
      req.active_payable_amounts ?? [],
      req.entropy ?? Math.floor(Math.random() * 1_000_000),
    );
  }

  const updated: TlvField[] = parsed.fields.filter(
    (f) => f.tag !== '63' && f.tag !== '54' && f.tag !== '01',
  );
  updated.push({ tag: '01', value: '12' });
  updated.push({ tag: '54', value: String(allocation.payable_amount) });

  if (req.reference_label && req.reference_label.trim()) {
    const cleanRef = sanitizeReferenceLabel(req.reference_label);
    const existing62 = updated.find((f) => f.tag === '62');
    if (existing62) {
      let subFields: TlvField[] = [];
      try {
        subFields = parseTlv(existing62.value);
      } catch {
        subFields = [];
      }
      subFields = subFields.filter((sf) => sf.tag !== '05');
      subFields.push({ tag: '05', value: cleanRef });
      subFields.sort((a, b) => Number.parseInt(a.tag, 10) - Number.parseInt(b.tag, 10));
      existing62.value = serializeTlv(subFields);
    } else {
      updated.push({ tag: '62', value: serializeTlv([{ tag: '05', value: cleanRef }]) });
    }
  }

  updated.sort((a, b) => Number.parseInt(a.tag, 10) - Number.parseInt(b.tag, 10));
  const body = serializeTlv(updated);
  const withHeader = `${body}6304`;
  const crcHex = formatCrc16Hex(crc16CcittFalse(withHeader));
  const finalPayload = `${withHeader}${crcHex}`;

  const verified = parseAndValidateQris(finalPayload);

  return {
    payload: finalPayload,
    base_amount: allocation.base_amount,
    unique_discount: allocation.unique_discount,
    payable_amount: allocation.payable_amount,
    merchant_name: verified.merchant_name ?? 'MERCHANT QRIS',
    merchant_city: verified.merchant_city ?? '',
    nmid: verified.nmid,
    acquirer_domain: verified.acquirer_domain,
    crc: verified.crc,
  };
}

// ── Penyimpanan Konfigurasi QRIS per Toko & Pelacak Slot Aktif 15 Menit ──

export function loadMerchantQrisConfig(storeId: string): MerchantQrisConfig | null {
  try {
    const raw = window.localStorage.getItem(`${QRIS_CONFIG_KEY_PREFIX}${storeId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MerchantQrisConfig;
    if (!parsed || typeof parsed.static_payload !== 'string' || !parsed.static_payload.trim()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveMerchantQrisConfig(storeId: string, config: MerchantQrisConfig): void {
  try {
    window.localStorage.setItem(`${QRIS_CONFIG_KEY_PREFIX}${storeId}`, JSON.stringify(config));
  } catch {
    // ignore storage quota errors
  }
}

export function clearMerchantQrisConfig(storeId: string): void {
  try {
    window.localStorage.removeItem(`${QRIS_CONFIG_KEY_PREFIX}${storeId}`);
  } catch {
    // ignore
  }
}

interface ActiveQrisSlot {
  payable_amount: number;
  expires_at: number;
}

export function listActivePayableAmounts(): number[] {
  try {
    const now = Date.now();
    const raw = window.localStorage.getItem(ACTIVE_SLOTS_KEY);
    if (!raw) return [];
    const parsed = (JSON.parse(raw) as ActiveQrisSlot[]).filter(
      (s) => typeof s?.payable_amount === 'number' && s.expires_at > now,
    );
    window.localStorage.setItem(ACTIVE_SLOTS_KEY, JSON.stringify(parsed));
    return parsed.map((s) => s.payable_amount);
  } catch {
    return [];
  }
}

export function registerActivePayableAmount(payableAmount: number): void {
  try {
    const now = Date.now();
    const raw = window.localStorage.getItem(ACTIVE_SLOTS_KEY);
    const existing: ActiveQrisSlot[] = raw ? JSON.parse(raw) : [];
    const fresh = existing.filter((s) => s.expires_at > now);
    fresh.push({ payable_amount: payableAmount, expires_at: now + SLOT_TTL_MS });
    window.localStorage.setItem(ACTIVE_SLOTS_KEY, JSON.stringify(fresh.slice(-200)));
  } catch {
    // ignore
  }
}

/**
 * Decode gambar QRIS Statis (PNG/JPG/WebP) langsung di browser/WebView menggunakan @zxing/browser.
 */
export async function decodeQrisFromImageFile(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const { BrowserQRCodeReader } = await import('@zxing/browser');
    const reader = new BrowserQRCodeReader();
    const result = await reader.decodeFromImageUrl(objectUrl);
    const text = result.getText().trim();
    if (!text) {
      throw new Error('Kode QR tidak terbaca pada gambar tersebut');
    }
    return text;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
