/**
 * Engine Akuntansi & Ledger Multi-Kantong untuk GO UMKM (PPOB, Tunai & Agen BRILink).
 *
 * Prinsip Multi-HP:
 * Saldo kantong TIDAK pernah ditimpa dengan angka statis — selalu diturunkan dari
 * `baselineBalance + SUM(inflow) - SUM(outflow)` atas ledger append-only ber-ID unik.
 */

export type UmkmWalletKind =
  | 'CASH'
  | 'BANK_BRILINK'
  | 'PPOB_SERVER'
  | 'QRIS_SETTLEMENT'
  | 'EWALLET';

export interface UmkmWallet {
  id: string;
  name: string;
  kind: UmkmWalletKind;
  baselineBalance: number;
  baselineSetAtUnix: number;
  minAlertBalance: number;
  active: boolean;
}

export interface StaticQrisMerchantConfig {
  enabled: boolean;
  merchantName: string;
  imageDataUrl: string | null;
  rawPayload: string;
  settlementWalletId: string;
}

export interface MerchantBankAccount {
  id: string;
  bankName: string;
  accountNumber: string;
  holderName: string;
  linkedWalletId: string;
  active: boolean;
}

export type UmkmCatalogCategory = 'PPOB' | 'BARANG_FISIK' | 'JASA_TUNAI';

export interface UmkmCatalogItem {
  id: string;
  name: string;
  category: UmkmCatalogCategory;
  defaultSourceWalletId: string;
  costPrice: number;
  sellPrice: number;
  trackStock: boolean;
  stockQty: number;
  minStockQty?: number;
  barcode?: string;
  active: boolean;
}

export type UmkmStockMovementKind = 'IN' | 'SALE' | 'OPNAME';

export interface UmkmStockMovement {
  id: string;
  outletId: string;
  itemId: string;
  itemName: string;
  kind: UmkmStockMovementKind;
  qtyDelta: number;
  qtyBefore: number;
  qtyAfter: number;
  reason: string;
  actorName: string;
  createdAtUnix: number;
}

export interface BrilinkAdminTier {
  id: string;
  minAmount: number;
  maxAmount: number;
  adminFee: number;
  defaultBankCost: number;
}

export interface UmkmPeriodTargets {
  dailyProfitRp: number;
  weeklyProfitRp: number;
  monthlyProfitRp: number;
  dailyTxCount: number;
  weeklyTxCount: number;
  monthlyTxCount: number;
}

export interface UmkmOutletConfig {
  wallets: UmkmWallet[];
  staticQris: StaticQrisMerchantConfig;
  merchantBanks: MerchantBankAccount[];
  catalog: UmkmCatalogItem[];
  adminTiers: BrilinkAdminTier[];
  targets: UmkmPeriodTargets;
  configVersion: number;
  updatedAtUnix: number;
}

export interface UmkmOutletProfile {
  outletId: string;
  name: string;
  address: string;
  phone: string;
  config: UmkmOutletConfig;
}

export type UmkmTxType =
  | 'PPOB_SALE'
  | 'CASH_SALE'
  | 'BRILINK_TRANSFER'
  | 'BRILINK_TARIK_TUNAI'
  | 'BRILINK_SETOR_TUNAI'
  | 'QRIS_SETTLEMENT'
  | 'WALLET_MUTATION'
  | 'CASH_IN_OTHER'
  | 'OPERATIONAL_EXPENSE'
  | 'KASBON_SETTLEMENT';

export type UmkmPaymentMethod = 'CASH' | 'STATIC_QRIS' | 'BANK_TRANSFER' | 'INTERNAL' | 'KASBON';
export type BrilinkAdminMode = 'CASH_SEPARATE' | 'ADDED_TO_TRANSFER' | 'DEDUCTED_FROM_CASH';

export interface UmkmLedgerEntry {
  entryId: string;
  serverSeq?: number;
  outletId: string;
  shiftId: string;
  deviceId: string;
  deviceLabel: string;
  txType: UmkmTxType;
  paymentMethod: UmkmPaymentMethod;
  inflowWalletId: string | null;
  inflowAmount: number;
  outflowWalletId: string | null;
  outflowAmount: number;
  modalAmount: number;
  sellOrPrincipalAmount: number;
  adminFee: number;
  bankCost: number;
  netProfit: number;
  isVoided: boolean;
  voidReason?: string;
  synced: boolean;
  txUnix: number;
  label: string;
  catalogItemId?: string;
  qty?: number;
  customerRef?: string;
  customerName?: string;
  tokenSn?: string;
  merchantBankId?: string;
  merchantBankLabel?: string;
  adminMode?: BrilinkAdminMode;
  proofPhotoId?: string;
  kasbonEntryId?: string;
  kasbonSettled?: boolean;
  notes?: string;
}

export interface UmkmShift {
  shiftId: string;
  outletId: string;
  deviceId: string;
  cashierName: string;
  status: 'OPEN' | 'CLOSED';
  openingBalances: Record<string, number>;
  closingSystemBalances?: Record<string, number>;
  closingActualBalances?: Record<string, number>;
  discrepancies?: Record<string, number>;
  notes: string;
  openedAtUnix: number;
  closedAtUnix?: number;
  updatedAtUnix: number;
  synced: boolean;
}

export interface UmkmWorkspaceState {
  activeOutletId: string;
  deviceLabel: string;
  outlets: UmkmOutletProfile[];
  entriesByOutlet: Record<string, UmkmLedgerEntry[]>;
  shiftsByOutlet: Record<string, UmkmShift[]>;
  stockMovementsByOutlet?: Record<string, UmkmStockMovement[]>;
  lastPulledSeqByOutlet: Record<string, number>;
  lastSyncedUnixByOutlet: Record<string, number>;
}

const STORAGE_KEY = 'gopos_umkm_workspace_v1';

export function genUmkmId(prefix: string): string {
  const ts = Date.now().toString(36).toUpperCase();
  const rnd = Math.random().toString(36).slice(2, 10).toUpperCase();
  return `${prefix}_${ts}${rnd}`;
}

export function createDefaultOutletConfig(nowUnix = Math.floor(Date.now() / 1000)): UmkmOutletConfig {
  return {
    wallets: [
      {
        id: 'w_cash',
        name: 'Kas Tunai Laci',
        kind: 'CASH',
        baselineBalance: 0,
        baselineSetAtUnix: 0,
        minAlertBalance: 500_000,
        active: true,
      },
      {
        id: 'w_brilink',
        name: 'Rekening Bank / BRILink',
        kind: 'BANK_BRILINK',
        baselineBalance: 0,
        baselineSetAtUnix: 0,
        minAlertBalance: 1_000_000,
        active: true,
      },
      {
        id: 'w_ppob',
        name: 'Deposit Server PPOB',
        kind: 'PPOB_SERVER',
        baselineBalance: 0,
        baselineSetAtUnix: 0,
        minAlertBalance: 300_000,
        active: true,
      },
      {
        id: 'w_qris',
        name: 'QRIS Belum Cair',
        kind: 'QRIS_SETTLEMENT',
        baselineBalance: 0,
        baselineSetAtUnix: 0,
        minAlertBalance: 0,
        active: true,
      },
    ],
    staticQris: {
      enabled: true,
      merchantName: 'Merchant GO UMKM',
      imageDataUrl: null,
      rawPayload: '',
      settlementWalletId: 'w_qris',
    },
    merchantBanks: [
      {
        id: 'mb_bri_1',
        bankName: 'BRI',
        accountNumber: '',
        holderName: 'Pemilik Outlet',
        linkedWalletId: 'w_brilink',
        active: true,
      },
    ],
    catalog: [
      {
        id: 'cat_pln_50',
        name: 'Token PLN 50rb',
        category: 'PPOB',
        defaultSourceWalletId: 'w_ppob',
        costPrice: 50_350,
        sellPrice: 53_000,
        trackStock: false,
        stockQty: 0,
        active: true,
      },
      {
        id: 'cat_pulsa_25',
        name: 'Pulsa 25rb',
        category: 'PPOB',
        defaultSourceWalletId: 'w_ppob',
        costPrice: 25_200,
        sellPrice: 27_000,
        trackStock: false,
        stockQty: 0,
        active: true,
      },
      {
        id: 'cat_data_10gb',
        name: 'Data 10GB',
        category: 'PPOB',
        defaultSourceWalletId: 'w_ppob',
        costPrice: 33_500,
        sellPrice: 38_000,
        trackStock: false,
        stockQty: 0,
        active: true,
      },
      {
        id: 'cat_perdana_3gb',
        name: 'Perdana 3GB',
        category: 'BARANG_FISIK',
        defaultSourceWalletId: 'w_cash',
        costPrice: 18_000,
        sellPrice: 25_000,
        trackStock: true,
        stockQty: 4,
        minStockQty: 5,
        active: true,
      },
      {
        id: 'cat_charger_typec',
        name: 'Charger Type-C',
        category: 'BARANG_FISIK',
        defaultSourceWalletId: 'w_cash',
        costPrice: 22_000,
        sellPrice: 35_000,
        trackStock: true,
        stockQty: 12,
        minStockQty: 3,
        active: true,
      },
    ],
    adminTiers: [
      { id: 't1', minAmount: 1, maxAmount: 500_000, adminFee: 5_000, defaultBankCost: 0 },
      { id: 't2', minAmount: 500_001, maxAmount: 2_000_000, adminFee: 10_000, defaultBankCost: 0 },
      { id: 't3', minAmount: 2_000_001, maxAmount: 5_000_000, adminFee: 15_000, defaultBankCost: 0 },
      { id: 't4', minAmount: 5_000_001, maxAmount: 50_000_000, adminFee: 25_000, defaultBankCost: 2_500 },
    ],
    targets: {
      dailyProfitRp: 250_000,
      weeklyProfitRp: 1_500_000,
      monthlyProfitRp: 6_000_000,
      dailyTxCount: 30,
      weeklyTxCount: 180,
      monthlyTxCount: 750,
    },
    configVersion: 1,
    updatedAtUnix: nowUnix,
  };
}

export function formatShortRp(amount: number): string {
  const abs = Math.abs(Math.round(amount));
  const sign = amount < 0 ? '−' : '';
  if (abs >= 1_000_000) {
    const val = (abs / 1_000_000).toFixed(abs % 1_000_000 === 0 ? 0 : 1).replace('.', ',');
    return `${sign}${val}jt`;
  }
  if (abs >= 1_000) {
    const val = (abs / 1_000).toFixed(abs % 1_000 === 0 ? 0 : 1).replace('.', ',');
    return `${sign}${val}rb`;
  }
  return `${sign}${abs}`;
}

export function ensureOutletWallets(wallets: UmkmWallet[]): UmkmWallet[] {
  const hasQris = wallets.some((w) => w.kind === 'QRIS_SETTLEMENT');
  if (hasQris) return wallets;
  return [
    ...wallets,
    {
      id: 'w_qris',
      name: 'QRIS Belum Cair',
      kind: 'QRIS_SETTLEMENT',
      baselineBalance: 0,
      baselineSetAtUnix: 0,
      minAlertBalance: 0,
      active: true,
    },
  ];
}

export function createDefaultWorkspace(outletName = 'Outlet Utama'): UmkmWorkspaceState {
  const outletId = 'out_primary';
  return {
    activeOutletId: outletId,
    deviceLabel: 'HP Kasir 1',
    outlets: [
      {
        outletId,
        name: outletName,
        address: '',
        phone: '',
        config: createDefaultOutletConfig(),
      },
    ],
    entriesByOutlet: { [outletId]: [] },
    shiftsByOutlet: { [outletId]: [] },
    stockMovementsByOutlet: { [outletId]: [] },
    lastPulledSeqByOutlet: { [outletId]: 0 },
    lastSyncedUnixByOutlet: { [outletId]: 0 },
  };
}

export function loadUmkmWorkspace(): UmkmWorkspaceState {
  if (typeof window === 'undefined') return createDefaultWorkspace();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultWorkspace();
    const parsed = JSON.parse(raw) as UmkmWorkspaceState;
    if (!parsed.outlets || !parsed.outlets.length) return createDefaultWorkspace();
    return {
      ...parsed,
      outlets: parsed.outlets.map((o) => ({
        ...o,
        config: {
          ...o.config,
          wallets: ensureOutletWallets(o.config.wallets ?? []),
        },
      })),
      stockMovementsByOutlet: parsed.stockMovementsByOutlet ?? {},
    };
  } catch {
    return createDefaultWorkspace();
  }
}

export function saveUmkmWorkspace(state: UmkmWorkspaceState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export function resolveBrilinkAdminTier(
  amount: number,
  tiers: BrilinkAdminTier[],
): { adminFee: number; defaultBankCost: number } {
  const safe = Math.max(0, Math.round(amount));
  const hit = tiers.find((t) => safe >= t.minAmount && safe <= t.maxAmount);
  if (hit) return { adminFee: hit.adminFee, defaultBankCost: hit.defaultBankCost };
  const last = tiers[tiers.length - 1];
  return last ? { adminFee: last.adminFee, defaultBankCost: last.defaultBankCost } : { adminFee: 5_000, defaultBankCost: 0 };
}

export function resolveInflowWalletId(
  method: UmkmPaymentMethod,
  config: UmkmOutletConfig,
  merchantBankId?: string,
): { walletId: string | null; bankLabel?: string } {
  if (method === 'KASBON' || method === 'INTERNAL') return { walletId: null };
  if (method === 'CASH') {
    const cash = config.wallets.find((w) => w.kind === 'CASH' && w.active) ?? config.wallets[0];
    return { walletId: cash?.id ?? 'w_cash' };
  }
  if (method === 'STATIC_QRIS') {
    const qrisWallet = config.wallets.find((w) => w.kind === 'QRIS_SETTLEMENT' && w.active);
    return { walletId: qrisWallet?.id || config.staticQris.settlementWalletId || 'w_qris' };
  }
  const bank =
    config.merchantBanks.find((b) => b.id === merchantBankId && b.active) ??
    config.merchantBanks.find((b) => b.active);
  return {
    walletId: bank?.linkedWalletId || 'w_brilink',
    bankLabel: bank ? `${bank.bankName} ${bank.accountNumber}`.trim() : 'Transfer Rekening',
  };
}

export interface BuildEntryInput {
  outletId: string;
  shiftId: string;
  deviceId: string;
  deviceLabel: string;
  config: UmkmOutletConfig;
  txType: UmkmTxType;
  paymentMethod: UmkmPaymentMethod;
  label: string;
  costPrice?: number;
  sellOrPrincipalAmount: number;
  adminFee?: number;
  bankCost?: number;
  sourceWalletId?: string;
  targetWalletId?: string;
  merchantBankId?: string;
  adminMode?: BrilinkAdminMode;
  catalogItemId?: string;
  qty?: number;
  customerRef?: string;
  customerName?: string;
  tokenSn?: string;
  proofPhotoId?: string;
  kasbonEntryId?: string;
  notes?: string;
  txUnix?: number;
}

export function buildUmkmLedgerEntry(input: BuildEntryInput): UmkmLedgerEntry {
  const txUnix = input.txUnix ?? Math.floor(Date.now() / 1000);
  const principal = Math.max(0, Math.round(input.sellOrPrincipalAmount));
  const cost = Math.max(0, Math.round(input.costPrice ?? 0));
  const adminFee = Math.max(0, Math.round(input.adminFee ?? 0));
  const bankCost = Math.max(0, Math.round(input.bankCost ?? 0));
  const wallets = ensureOutletWallets(input.config.wallets);
  const cashWalletId =
    wallets.find((w) => w.kind === 'CASH' && w.active)?.id ?? 'w_cash';
  const brilinkWalletId =
    input.sourceWalletId ||
    wallets.find((w) => w.kind === 'BANK_BRILINK' && w.active)?.id ||
    'w_brilink';
  const ppobWalletId =
    input.sourceWalletId ||
    wallets.find((w) => w.kind === 'PPOB_SERVER' && w.active)?.id ||
    'w_ppob';
  const qrisWalletId =
    wallets.find((w) => w.kind === 'QRIS_SETTLEMENT' && w.active)?.id || 'w_qris';

  const resolvedIn = resolveInflowWalletId(
    input.paymentMethod,
    { ...input.config, wallets },
    input.merchantBankId,
  );

  let inflowWalletId: string | null = null;
  let inflowAmount = 0;
  let outflowWalletId: string | null = null;
  let outflowAmount = 0;
  let netProfit = 0;

  switch (input.txType) {
    case 'PPOB_SALE': {
      outflowWalletId = ppobWalletId;
      outflowAmount = cost;
      if (input.paymentMethod !== 'KASBON') {
        inflowWalletId = resolvedIn.walletId;
        inflowAmount = principal;
      }
      netProfit = principal - cost;
      break;
    }
    case 'CASH_SALE': {
      if (input.paymentMethod !== 'KASBON') {
        inflowWalletId = resolvedIn.walletId;
        inflowAmount = principal;
      }
      netProfit = principal - cost;
      break;
    }
    case 'BRILINK_TRANSFER':
    case 'BRILINK_SETOR_TUNAI': {
      outflowWalletId = brilinkWalletId;
      outflowAmount = principal + bankCost;
      if (input.paymentMethod !== 'KASBON') {
        inflowWalletId = resolvedIn.walletId;
        inflowAmount = principal + adminFee;
      }
      netProfit = adminFee - bankCost;
      break;
    }
    case 'BRILINK_TARIK_TUNAI': {
      const mode: BrilinkAdminMode = input.adminMode ?? 'CASH_SEPARATE';
      const bankInWallet =
        input.paymentMethod === 'STATIC_QRIS'
          ? qrisWalletId
          : input.paymentMethod === 'BANK_TRANSFER'
            ? resolvedIn.walletId || brilinkWalletId
            : brilinkWalletId;
      inflowWalletId = bankInWallet;
      outflowWalletId = cashWalletId;
      if (mode === 'ADDED_TO_TRANSFER') {
        inflowAmount = principal + adminFee;
        outflowAmount = principal;
      } else {
        // CASH_SEPARATE: Laci -N+A, Bank +N | DEDUCTED_FROM_CASH: Laci -(N-A), Bank +N
        inflowAmount = principal;
        outflowAmount = Math.max(0, principal - adminFee);
      }
      netProfit = adminFee - bankCost;
      break;
    }
    case 'QRIS_SETTLEMENT': {
      outflowWalletId = qrisWalletId;
      outflowAmount = principal;
      inflowWalletId = input.targetWalletId || brilinkWalletId;
      inflowAmount = Math.max(0, principal - bankCost);
      netProfit = bankCost > 0 ? -bankCost : 0;
      break;
    }
    case 'WALLET_MUTATION': {
      outflowWalletId = input.sourceWalletId || cashWalletId;
      outflowAmount = principal + bankCost;
      inflowWalletId = input.targetWalletId || brilinkWalletId;
      inflowAmount = principal;
      netProfit = bankCost > 0 ? -bankCost : 0;
      break;
    }
    case 'CASH_IN_OTHER': {
      inflowWalletId = input.targetWalletId || resolvedIn.walletId || cashWalletId;
      inflowAmount = principal;
      netProfit = 0;
      break;
    }
    case 'OPERATIONAL_EXPENSE': {
      outflowWalletId = input.sourceWalletId || cashWalletId;
      outflowAmount = principal;
      netProfit = -principal;
      break;
    }
    case 'KASBON_SETTLEMENT': {
      inflowWalletId = resolvedIn.walletId || cashWalletId;
      inflowAmount = principal;
      netProfit = 0;
      break;
    }
  }

  return {
    entryId: genUmkmId('ent'),
    outletId: input.outletId,
    shiftId: input.shiftId,
    deviceId: input.deviceId,
    deviceLabel: input.deviceLabel,
    txType: input.txType,
    paymentMethod: input.paymentMethod,
    inflowWalletId,
    inflowAmount,
    outflowWalletId,
    outflowAmount,
    modalAmount: cost,
    sellOrPrincipalAmount: principal,
    adminFee,
    bankCost,
    netProfit,
    isVoided: false,
    synced: false,
    txUnix,
    label: input.label.trim() || input.txType,
    catalogItemId: input.catalogItemId,
    qty: input.qty,
    customerRef: input.customerRef?.trim() || undefined,
    customerName: input.customerName?.trim() || undefined,
    tokenSn: input.tokenSn?.trim() || undefined,
    merchantBankId: input.merchantBankId,
    merchantBankLabel: resolvedIn.bankLabel,
    adminMode: input.adminMode,
    proofPhotoId: input.proofPhotoId,
    kasbonEntryId: input.kasbonEntryId,
    kasbonSettled: input.paymentMethod === 'KASBON' ? false : undefined,
    notes: input.notes?.trim() || undefined,
  };
}

export interface WalletImpactLine {
  label: string;
  delta: number;
  kind: 'in' | 'out' | 'neutral';
}

export function computeWalletImpactPreview(
  entry: Pick<
    UmkmLedgerEntry,
    'inflowWalletId' | 'inflowAmount' | 'outflowWalletId' | 'outflowAmount' | 'netProfit' | 'paymentMethod'
  >,
  wallets: UmkmWallet[],
): WalletImpactLine[] {
  const shortName = (id: string | null) => {
    if (!id) return '';
    const w = wallets.find((x) => x.id === id);
    if (!w) return id;
    if (w.kind === 'CASH') return 'Laci';
    if (w.kind === 'BANK_BRILINK') return 'Bank';
    if (w.kind === 'PPOB_SERVER') return 'Deposit';
    if (w.kind === 'QRIS_SETTLEMENT') return 'QRIS belum cair';
    return w.name;
  };

  const lines: WalletImpactLine[] = [];
  if (entry.inflowWalletId && entry.inflowAmount > 0) {
    lines.push({
      label: shortName(entry.inflowWalletId),
      delta: entry.inflowAmount,
      kind: 'in',
    });
  }
  if (entry.outflowWalletId && entry.outflowAmount > 0) {
    lines.push({
      label: shortName(entry.outflowWalletId),
      delta: -entry.outflowAmount,
      kind: 'out',
    });
  }
  if (entry.paymentMethod === 'KASBON' && entry.inflowAmount === 0) {
    lines.push({
      label: 'Piutang bon',
      delta: 0,
      kind: 'neutral',
    });
  }
  return lines;
}

/**
 * Menghitung saldo real-time setiap kantong dari baseline + seluruh mutasi ledger aktif.
 */
export function computeWalletBalances(
  wallets: UmkmWallet[],
  entries: UmkmLedgerEntry[],
): Record<string, number> {
  const balances: Record<string, number> = {};
  const baselineSince: Record<string, number> = {};
  for (const w of wallets) {
    balances[w.id] = Math.round(w.baselineBalance || 0);
    baselineSince[w.id] = w.baselineSetAtUnix || 0;
  }
  for (const e of entries) {
    if (e.isVoided) continue;
    if (e.inflowWalletId && e.inflowWalletId in balances && e.txUnix >= (baselineSince[e.inflowWalletId] ?? 0)) {
      balances[e.inflowWalletId] += e.inflowAmount;
    }
    if (e.outflowWalletId && e.outflowWalletId in balances && e.txUnix >= (baselineSince[e.outflowWalletId] ?? 0)) {
      balances[e.outflowWalletId] -= e.outflowAmount;
    }
  }
  return balances;
}

export function mergeRemoteEntries(
  local: UmkmLedgerEntry[],
  remote: UmkmLedgerEntry[],
  voidedEntryIds: string[] = [],
): UmkmLedgerEntry[] {
  const voidSet = new Set(voidedEntryIds);
  const byId = new Map<string, UmkmLedgerEntry>();
  for (const item of local) {
    byId.set(item.entryId, item);
  }
  for (const rem of remote) {
    const prev = byId.get(rem.entryId);
    byId.set(rem.entryId, {
      ...rem,
      synced: true,
      isVoided: rem.isVoided || prev?.isVoided || voidSet.has(rem.entryId),
    });
  }
  for (const id of voidSet) {
    const prev = byId.get(id);
    if (prev) byId.set(id, { ...prev, isVoided: true });
  }
  return Array.from(byId.values()).sort((a, b) => b.txUnix - a.txUnix);
}

export type UmkmPeriodKind = 'DAILY' | 'WEEKLY' | 'MONTHLY';

export interface UmkmPeriodSummary {
  period: UmkmPeriodKind;
  fromUnix: number;
  toUnix: number;
  netProfitRp: number;
  grossInflowRp: number;
  grossOutflowRp: number;
  txCount: number;
  cashInRp: number;
  staticQrisInRp: number;
  bankTransferInRp: number;
  unpaidKasbonRp: number;
  ppobCount: number;
  ppobProfitRp: number;
  cashTxCount: number;
  cashTxProfitRp: number;
  transferCount: number;
  transferProfitRp: number;
  tarikTunaiCount: number;
  tarikTunaiProfitRp: number;
  operationalExpenseRp: number;
  targetProfitRp: number;
  targetTxCount: number;
  profitProgressPct: number;
  txProgressPct: number;
}

export function getPeriodRangeUnix(period: UmkmPeriodKind, now = new Date()): { fromUnix: number; toUnix: number } {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (period === 'WEEKLY') {
    const day = start.getDay();
    const diff = day === 0 ? 6 : day - 1;
    start.setDate(start.getDate() - diff);
  } else if (period === 'MONTHLY') {
    start.setDate(1);
  }
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);
  return {
    fromUnix: Math.floor(start.getTime() / 1000),
    toUnix: Math.floor(end.getTime() / 1000),
  };
}

export function computeUmkmPeriodSummary(
  entries: UmkmLedgerEntry[],
  period: UmkmPeriodKind,
  targets: UmkmPeriodTargets,
  now = new Date(),
): UmkmPeriodSummary {
  const { fromUnix, toUnix } = getPeriodRangeUnix(period, now);
  const settledKasbonIds = new Set(
    entries
      .filter((e) => !e.isVoided && e.txType === 'KASBON_SETTLEMENT' && e.kasbonEntryId)
      .map((e) => e.kasbonEntryId as string),
  );

  let netProfitRp = 0;
  let grossInflowRp = 0;
  let grossOutflowRp = 0;
  let txCount = 0;
  let cashInRp = 0;
  let staticQrisInRp = 0;
  let bankTransferInRp = 0;
  let unpaidKasbonRp = 0;
  let ppobCount = 0;
  let ppobProfitRp = 0;
  let cashTxCount = 0;
  let cashTxProfitRp = 0;
  let transferCount = 0;
  let transferProfitRp = 0;
  let tarikTunaiCount = 0;
  let tarikTunaiProfitRp = 0;
  let operationalExpenseRp = 0;

  for (const e of entries) {
    if (e.isVoided || e.txUnix < fromUnix || e.txUnix > toUnix) continue;
    netProfitRp += e.netProfit;
    grossInflowRp += e.inflowAmount;
    grossOutflowRp += e.outflowAmount;

    if (e.txType !== 'WALLET_MUTATION' && e.txType !== 'OPERATIONAL_EXPENSE') {
      txCount += 1;
    }
    if (e.paymentMethod === 'CASH') cashInRp += e.inflowAmount;
    if (e.paymentMethod === 'STATIC_QRIS') staticQrisInRp += e.inflowAmount;
    if (e.paymentMethod === 'BANK_TRANSFER') bankTransferInRp += e.inflowAmount;
    if (e.paymentMethod === 'KASBON' && !e.kasbonSettled && !settledKasbonIds.has(e.entryId)) {
      unpaidKasbonRp += e.sellOrPrincipalAmount + e.adminFee;
    }

    if (e.txType === 'PPOB_SALE') {
      ppobCount += 1;
      ppobProfitRp += e.netProfit;
    } else if (e.txType === 'CASH_SALE') {
      cashTxCount += 1;
      cashTxProfitRp += e.netProfit;
    } else if (e.txType === 'BRILINK_TRANSFER') {
      transferCount += 1;
      transferProfitRp += e.netProfit;
    } else if (e.txType === 'BRILINK_TARIK_TUNAI') {
      tarikTunaiCount += 1;
      tarikTunaiProfitRp += e.netProfit;
    } else if (e.txType === 'OPERATIONAL_EXPENSE') {
      operationalExpenseRp += e.outflowAmount;
    }
  }

  const targetProfitRp =
    period === 'DAILY'
      ? targets.dailyProfitRp
      : period === 'WEEKLY'
        ? targets.weeklyProfitRp
        : targets.monthlyProfitRp;
  const targetTxCount =
    period === 'DAILY'
      ? targets.dailyTxCount
      : period === 'WEEKLY'
        ? targets.weeklyTxCount
        : targets.monthlyTxCount;

  return {
    period,
    fromUnix,
    toUnix,
    netProfitRp,
    grossInflowRp,
    grossOutflowRp,
    txCount,
    cashInRp,
    staticQrisInRp,
    bankTransferInRp,
    unpaidKasbonRp,
    ppobCount,
    ppobProfitRp,
    cashTxCount,
    cashTxProfitRp,
    transferCount,
    transferProfitRp,
    tarikTunaiCount,
    tarikTunaiProfitRp,
    operationalExpenseRp,
    targetProfitRp,
    targetTxCount,
    profitProgressPct: targetProfitRp > 0 ? Math.min(100, Math.max(0, Math.round((netProfitRp / targetProfitRp) * 100))) : 0,
    txProgressPct: targetTxCount > 0 ? Math.min(100, Math.max(0, Math.round((txCount / targetTxCount) * 100))) : 0,
  };
}

export function closeShiftReconciliation(
  shift: UmkmShift,
  systemBalances: Record<string, number>,
  actualBalances: Record<string, number>,
  notes = '',
  nowUnix = Math.floor(Date.now() / 1000),
): UmkmShift {
  const discrepancies: Record<string, number> = {};
  for (const walletId of Object.keys(systemBalances)) {
    const sys = Math.round(systemBalances[walletId] ?? 0);
    const act = Math.round(actualBalances[walletId] ?? sys);
    discrepancies[walletId] = act - sys;
  }
  return {
    ...shift,
    status: 'CLOSED',
    closingSystemBalances: { ...systemBalances },
    closingActualBalances: { ...actualBalances },
    discrepancies,
    notes: notes.trim() || shift.notes,
    closedAtUnix: nowUnix,
    updatedAtUnix: nowUnix,
    synced: false,
  };
}
