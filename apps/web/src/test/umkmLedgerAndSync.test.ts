import { describe, expect, it } from 'vitest';
import {
  evaluateOfflineAccessGate,
  type ProOfflineAuthPayload,
  type StoredCloudSession,
} from '../services/auth/cloudAuth';
import {
  buildUmkmLedgerEntry,
  closeShiftReconciliation,
  computeUmkmPeriodSummary,
  computeWalletBalances,
  createDefaultOutletConfig,
  mergeRemoteEntries,
  resolveBrilinkAdminTier,
  type UmkmShift,
} from '../services/umkm/umkmLedger';
import {
  getLocalProofPhoto,
  listUnsyncedProofPhotos,
  markProofPhotoSynced,
  saveLocalProofPhoto,
  stampProofPhotoWithTimestamp,
} from '../services/umkm/umkmProofStore';

function makeSignedPayload(payload: ProOfflineAuthPayload) {
  return {
    payload_b64: btoa(JSON.stringify(payload)),
    signature_b64: 'dummy_sig_for_unit_test',
  };
}

describe('GO UMKM Ledger, Multi-HP Sync, Proof Photo & Mandatory Initial Online Gate', () => {
  it('calculates PPOB, Cash, BRILink (3 admin modes), Mutation, Kasbon, and multi-wallet balances accurately', () => {
    const cfg = createDefaultOutletConfig(1000);
    cfg.wallets[0].baselineBalance = 2_000_000; // Kas Tunai
    cfg.wallets[1].baselineBalance = 5_000_000; // Rekening BRILink
    cfg.wallets[2].baselineBalance = 1_000_000; // Deposit PPOB
    cfg.merchantBanks.push({
      id: 'mb_bca',
      bankName: 'BCA',
      accountNumber: '8820123456',
      holderName: 'Agen Berkah',
      linkedWalletId: 'w_brilink',
      active: true,
    });

    // 1. PPOB Token PLN 50rb bayar Tunai (modal 50.350, jual 53.000 -> untung 2.650)
    const e1 = buildUmkmLedgerEntry({
      outletId: 'out_1',
      shiftId: 'sh_1',
      deviceId: 'hp_1',
      deviceLabel: 'HP Kasir 1',
      config: cfg,
      txType: 'PPOB_SALE',
      paymentMethod: 'CASH',
      label: 'Token PLN 50rb',
      costPrice: 50_350,
      sellOrPrincipalAmount: 53_000,
      txUnix: 2000,
    });
    expect(e1.netProfit).toBe(2_650);
    expect(e1.inflowWalletId).toBe('w_cash');
    expect(e1.outflowWalletId).toBe('w_ppob');

    // 2. PPOB bayar QRIS Statis -> masuk settlementWalletId (w_brilink)
    const e2 = buildUmkmLedgerEntry({
      outletId: 'out_1',
      shiftId: 'sh_1',
      deviceId: 'hp_1',
      deviceLabel: 'HP Kasir 1',
      config: cfg,
      txType: 'PPOB_SALE',
      paymentMethod: 'STATIC_QRIS',
      label: 'Paket Data 10GB',
      costPrice: 33_500,
      sellOrPrincipalAmount: 38_000,
      txUnix: 2010,
    });
    expect(e2.inflowWalletId).toBe('w_qris');
    expect(e2.netProfit).toBe(4_500);

    // 2b. Pencairan QRIS Belum Cair -> Bank (tanpa MDR)
    const eQrisSettle = buildUmkmLedgerEntry({
      outletId: 'out_1',
      shiftId: 'sh_1',
      deviceId: 'hp_1',
      deviceLabel: 'HP Kasir 1',
      config: cfg,
      txType: 'QRIS_SETTLEMENT',
      paymentMethod: 'INTERNAL',
      label: 'Cair QRIS ke Bank',
      sellOrPrincipalAmount: 19_500,
      txUnix: 2015,
    });
    expect(eQrisSettle.outflowWalletId).toBe('w_qris');
    expect(eQrisSettle.inflowWalletId).toBe('w_brilink');
    expect(eQrisSettle.netProfit).toBe(0);

    // 2c. Setor Tunai BRILink: Laci +(N+A), Bank -(N+B), Laba A-B
    const eSetor = buildUmkmLedgerEntry({
      outletId: 'out_1',
      shiftId: 'sh_1',
      deviceId: 'hp_1',
      deviceLabel: 'HP Kasir 1',
      config: cfg,
      txType: 'BRILINK_SETOR_TUNAI',
      paymentMethod: 'CASH',
      label: 'Setor Tunai BRI',
      sellOrPrincipalAmount: 500_000,
      adminFee: 5_000,
      bankCost: 1_000,
      txUnix: 2018,
    });
    expect(eSetor.inflowWalletId).toBe('w_cash');
    expect(eSetor.inflowAmount).toBe(505_000);
    expect(eSetor.outflowWalletId).toBe('w_brilink');
    expect(eSetor.outflowAmount).toBe(501_000);
    expect(eSetor.netProfit).toBe(4_000);

    // 3. BRILink Transfer 1.000.000 via Auto Tier (admin 10.000, bankCost 2.500)
    const tier = resolveBrilinkAdminTier(1_000_000, cfg.adminTiers);
    expect(tier.adminFee).toBe(10_000);
    const e3 = buildUmkmLedgerEntry({
      outletId: 'out_1',
      shiftId: 'sh_1',
      deviceId: 'hp_2',
      deviceLabel: 'HP Kasir 2',
      config: cfg,
      txType: 'BRILINK_TRANSFER',
      paymentMethod: 'BANK_TRANSFER',
      merchantBankId: 'mb_bca',
      label: 'Transfer BCA',
      sellOrPrincipalAmount: 1_000_000,
      adminFee: 10_000,
      bankCost: 2_500,
      txUnix: 2020,
    });
    expect(e3.netProfit).toBe(7_500);
    expect(e3.inflowAmount).toBe(1_010_000);
    expect(e3.outflowAmount).toBe(1_002_500);

    // 4. BRILink Tarik Tunai 500.000 dalam 3 mode admin — ketiganya harus memberi netProfit = 5.000
    for (const mode of ['CASH_SEPARATE', 'ADDED_TO_TRANSFER', 'DEDUCTED_FROM_CASH'] as const) {
      const tt = buildUmkmLedgerEntry({
        outletId: 'out_1',
        shiftId: 'sh_1',
        deviceId: 'hp_1',
        deviceLabel: 'HP Kasir 1',
        config: cfg,
        txType: 'BRILINK_TARIK_TUNAI',
        paymentMethod: 'BANK_TRANSFER',
        label: `Tarik Tunai ${mode}`,
        sellOrPrincipalAmount: 500_000,
        adminFee: 5_000,
        adminMode: mode,
        txUnix: 2030,
      });
      expect(tt.netProfit).toBe(5_000);
      if (mode === 'ADDED_TO_TRANSFER') {
        expect(tt.inflowAmount).toBe(505_000);
        expect(tt.outflowAmount).toBe(500_000);
      } else {
        expect(tt.inflowAmount).toBe(500_000);
        expect(tt.outflowAmount).toBe(495_000);
      }
    }

    // 5. Mutasi Antar-Kantong (Setor Kas 500rb ke Rek BRILink) -> laba Rp 0
    const eMut = buildUmkmLedgerEntry({
      outletId: 'out_1',
      shiftId: 'sh_1',
      deviceId: 'hp_1',
      deviceLabel: 'HP Kasir 1',
      config: cfg,
      txType: 'WALLET_MUTATION',
      paymentMethod: 'INTERNAL',
      label: 'Setor Tunai ke ATM',
      sellOrPrincipalAmount: 500_000,
      sourceWalletId: 'w_cash',
      targetWalletId: 'w_brilink',
      txUnix: 2040,
    });
    expect(eMut.netProfit).toBe(0);

    // 6. Simulasi Sync 2 HP: mergeRemoteEntries idempoten menghasilkan saldo identik
    const hp1Local = [e1, e2, eMut];
    const hp2Local = [e3];
    const hp1Merged = mergeRemoteEntries(hp1Local, [...hp1Local, ...hp2Local]);
    const hp2Merged = mergeRemoteEntries(hp2Local, [...hp1Local, ...hp2Local]);
    expect(hp1Merged.length).toBe(4);
    expect(computeWalletBalances(cfg.wallets, hp1Merged)).toEqual(
      computeWalletBalances(cfg.wallets, hp2Merged),
    );

    // 7. Rekap & Tutup Kasir rekonsiliasi
    const now = new Date(2050 * 1000);
    const summary = computeUmkmPeriodSummary(hp1Merged, 'DAILY', cfg.targets, now);
    expect(summary.netProfitRp).toBe(2_650 + 4_500 + 7_500);
    expect(summary.txCount).toBe(3); // Mutasi internal tidak dihitung sbg tx penjualan

    const sysBal = computeWalletBalances(cfg.wallets, hp1Merged);
    const shift: UmkmShift = {
      shiftId: 'sh_1',
      outletId: 'out_1',
      deviceId: 'hp_1',
      cashierName: 'Kasir 1',
      status: 'OPEN',
      openingBalances: { w_cash: 2_000_000 },
      notes: '',
      openedAtUnix: 1000,
      updatedAtUnix: 1000,
      synced: false,
    };
    const closed = closeShiftReconciliation(shift, sysBal, {
      ...sysBal,
      w_cash: sysBal.w_cash - 10_000,
    });
    expect(closed.status).toBe('CLOSED');
    expect(closed.discrepancies?.w_cash).toBe(-10_000);
    expect(closed.discrepancies?.w_brilink).toBe(0);
  });

  it('stamps and persists proof photos in umkmProofStore with sync tracking', async () => {
    const raw = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
    const stamped = await stampProofPhotoWithTimestamp(raw, {
      outletName: 'Agen Berkah',
      capturedAtIso: '2026-12-28T10:00:00Z',
      capturedAtDisplay: '28/12/2026 17:00:00',
      inflowAmountRp: 'Rp 53.000',
      paymentMethodLabel: 'QRIS Statis',
      txLabel: 'Token PLN 50rb',
      deviceLabel: 'HP Kasir 1',
      txCode: 'TX001',
    });
    expect(stamped.startsWith('data:image/')).toBe(true);

    await saveLocalProofPhoto({
      proofId: 'prf_test_1',
      outletId: 'out_1',
      entryId: 'ent_1',
      dataUrl: stamped,
      meta: {
        outletName: 'Agen Berkah',
        capturedAtIso: '2026-12-28T10:00:00Z',
        capturedAtDisplay: '28/12/2026 17:00:00',
        inflowAmountRp: 'Rp 53.000',
        paymentMethodLabel: 'QRIS Statis',
        txLabel: 'Token PLN 50rb',
        deviceLabel: 'HP Kasir 1',
        txCode: 'TX001',
      },
      capturedAtUnix: 2000,
      synced: false,
    });

    const loaded = await getLocalProofPhoto('prf_test_1');
    expect(loaded?.dataUrl).toBe(stamped);
    expect((await listUnsyncedProofPhotos('out_1')).some((p) => p.proofId === 'prf_test_1')).toBe(true);
    await markProofPhotoSynced('prf_test_1');
    expect((await listUnsyncedProofPhotos('out_1')).some((p) => p.proofId === 'prf_test_1')).toBe(false);
  });

  it('enforces mandatory cold-start online sync and blocks non-Pro, clock-rollback, and expired offline leases', () => {
    const now = 1_800_000_000;
    const baseAccount = {
      account_id: 'acc_1',
      email: 'agen@berkah.id',
      full_name: 'Hendra',
      store_name: 'Agen Berkah',
      business_mode: 'PPOB_BRILINK',
      tenant_id: 'ten_1',
      role: 'OWNER',
      has_password: true,
      has_google: false,
      email_verified: true,
    };

    const proSession: StoredCloudSession = {
      session_token: 'tok_valid',
      session_id: 'sess_1',
      account: baseAccount,
      pro_offline_eligible: true,
      signed_pro_offline_auth: makeSignedPayload({
        account_id: 'acc_1',
        email: 'agen@berkah.id',
        full_name: 'Hendra',
        tenant_id: 'ten_1',
        store_name: 'Agen Berkah',
        device_id: 'dev_1',
        tier: 'pro_monthly',
        state: 'ACTIVE',
        issued_at_unix: now - 3600,
        lease_expires_at_unix: now + 7 * 86400,
      }),
      public_key_b64: 'pk',
      device_id: 'dev_1',
      last_synced_unix: now - 10,
    };

    // 1. Belum login -> AUTH_REQUIRED
    expect(
      evaluateOfflineAccessGate({ session: null, isOnline: true, sessionVerifiedOnline: false, nowUnix: now })
        .status,
    ).toBe('AUTH_REQUIRED');

    // 2. Cold start (pertama kali buka aplikasi) offline -> WAJIB REQUIRE_ONLINE_SYNC bahkan untuk Pro!
    expect(
      evaluateOfflineAccessGate({
        session: proSession,
        isOnline: false,
        sessionVerifiedOnline: false,
        nowUnix: now,
        lastSeenUnix: now - 10,
      }).status,
    ).toBe('REQUIRE_ONLINE_SYNC');

    // 3. Setelah initial sync lolos, internet putus di tengah sesi untuk akun Pro aktif valid -> ALLOW_PRO_OFFLINE
    expect(
      evaluateOfflineAccessGate({
        session: proSession,
        isOnline: false,
        sessionVerifiedOnline: true,
        nowUnix: now,
        lastSeenUnix: now - 10,
      }).status,
    ).toBe('ALLOW_PRO_OFFLINE');

    // 4. Akun Trial/Free offline di tengah sesi -> REQUIRE_ONLINE_SYNC (tidak bisa unlimited offline)
    expect(
      evaluateOfflineAccessGate({
        session: { ...proSession, pro_offline_eligible: false, signed_pro_offline_auth: null },
        isOnline: false,
        sessionVerifiedOnline: true,
        nowUnix: now,
        lastSeenUnix: now - 10,
      }).status,
    ).toBe('REQUIRE_ONLINE_SYNC');

    // 5. Clock rollback (jam HP dimundurkan 1 jam) -> REQUIRE_ONLINE_SYNC
    expect(
      evaluateOfflineAccessGate({
        session: proSession,
        isOnline: false,
        sessionVerifiedOnline: true,
        nowUnix: now - 3600,
        lastSeenUnix: now,
      }).status,
    ).toBe('REQUIRE_ONLINE_SYNC');

    // 6. Lease Pro offline kadaluarsa -> REQUIRE_ONLINE_SYNC
    expect(
      evaluateOfflineAccessGate({
        session: proSession,
        isOnline: false,
        sessionVerifiedOnline: true,
        nowUnix: now + 15 * 86400,
        lastSeenUnix: now,
      }).status,
    ).toBe('REQUIRE_ONLINE_SYNC');
  });
});
