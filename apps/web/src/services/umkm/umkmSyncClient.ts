/**
 * Cloud Sync Client Multi-Merchant & Multi-HP untuk GO UMKM (`/v1/umkm/*`).
 *
 * - Push entri ledger, void, shift, config outlet, dan foto bukti ber-timestamp.
 * - Pull delta `server_seq` & gabungkan secara idempoten (`mergeRemoteEntries`).
 * - Menyediakan ringkasan konsolidasi lintas merchant untuk Pemilik / Supervisor.
 */

import { getOrCreateCloudDeviceId, loadCloudSession } from '../auth/cloudAuth';
import { LICENSE_API_BASE_URL } from '../license/licenseClient';
import {
  createDefaultOutletConfig,
  loadUmkmWorkspace,
  mergeRemoteEntries,
  saveUmkmWorkspace,
  type UmkmLedgerEntry,
  type UmkmOutletConfig,
  type UmkmOutletProfile,
  type UmkmShift,
  type UmkmWorkspaceState,
} from './umkmLedger';
import {
  getLocalProofPhoto,
  listUnsyncedProofPhotos,
  markProofPhotoSynced,
  saveLocalProofPhoto,
} from './umkmProofStore';

export interface UmkmSyncResult {
  status: 'synced' | 'offline_local' | 'auth_required' | 'error';
  accepted: number;
  pulled: number;
  uploadedProofs: number;
  message?: string;
}

export interface MultiOutletOwnerSummary {
  outlets: Array<{
    outlet_id: string;
    name: string;
    entry_count: number;
    net_profit: number;
    gross_inflow: number;
    gross_outflow: number;
  }>;
  total_net_profit: number;
  total_gross_inflow: number;
  total_gross_outflow: number;
  total_entries: number;
}

function authHeaders(): Record<string, string> | null {
  const sess = loadCloudSession();
  if (!sess?.session_token) return null;
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${sess.session_token}`,
  };
}

export async function syncRemoteOutletsList(
  workspace: UmkmWorkspaceState,
): Promise<UmkmWorkspaceState> {
  const headers = authHeaders();
  if (!headers) return workspace;

  const res = await fetch(`${LICENSE_API_BASE_URL}/umkm/outlets`, { headers });
  if (!res.ok) return workspace;
  const data = (await res.json()) as {
    outlets?: Array<{ outlet_id: string; name: string; config_version: number }>;
  };
  const remoteList = data.outlets ?? [];
  const next: UmkmWorkspaceState = {
    ...workspace,
    outlets: [...workspace.outlets],
    entriesByOutlet: { ...workspace.entriesByOutlet },
    shiftsByOutlet: { ...workspace.shiftsByOutlet },
    lastPulledSeqByOutlet: { ...workspace.lastPulledSeqByOutlet },
    lastSyncedUnixByOutlet: { ...workspace.lastSyncedUnixByOutlet },
  };

  // Jika server belum punya outlet sama sekali, daftarkan outlet lokal aktif ke cloud
  if (remoteList.length === 0 && next.outlets.length > 0) {
    const active = next.outlets.find((o) => o.outletId === next.activeOutletId) ?? next.outlets[0];
    await fetch(`${LICENSE_API_BASE_URL}/umkm/outlets`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        outlet_id: active.outletId,
        name: active.name,
        config: active.config,
      }),
    }).catch(() => {});
    return next;
  }

  for (const r of remoteList) {
    if (!next.outlets.some((o) => o.outletId === r.outlet_id)) {
      const profile: UmkmOutletProfile = {
        outletId: r.outlet_id,
        name: r.name,
        address: '',
        phone: '',
        config: createDefaultOutletConfig(),
      };
      next.outlets.push(profile);
      next.entriesByOutlet[r.outlet_id] = [];
      next.shiftsByOutlet[r.outlet_id] = [];
      next.lastPulledSeqByOutlet[r.outlet_id] = 0;
      next.lastSyncedUnixByOutlet[r.outlet_id] = 0;
    }
  }
  saveUmkmWorkspace(next);
  return next;
}

export async function createRemoteUmkmOutlet(
  outlet: UmkmOutletProfile,
): Promise<{ ok: boolean; error?: string }> {
  const headers = authHeaders();
  if (!headers) return { ok: true };
  try {
    const res = await fetch(`${LICENSE_API_BASE_URL}/umkm/outlets`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        outlet_id: outlet.outletId,
        name: outlet.name,
        config: outlet.config,
      }),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      return { ok: false, error: err.error || `Gagal buat merchant (${res.status})` };
    }
    return { ok: true };
  } catch {
    return { ok: true };
  }
}

export async function syncUmkmOutletNow(outletId?: string): Promise<UmkmSyncResult> {
  const headers = authHeaders();
  if (!headers) {
    return { status: 'auth_required', accepted: 0, pulled: 0, uploadedProofs: 0 };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { status: 'offline_local', accepted: 0, pulled: 0, uploadedProofs: 0 };
  }

  try {
    let ws = loadUmkmWorkspace();
    ws = await syncRemoteOutletsList(ws);
    const targetId = outletId || ws.activeOutletId || ws.outlets[0]?.outletId;
    const outlet = ws.outlets.find((o) => o.outletId === targetId);
    if (!outlet) {
      return { status: 'error', accepted: 0, pulled: 0, uploadedProofs: 0, message: 'Outlet tidak ditemukan.' };
    }

    // Pastikan outlet terdaftar di server
    await createRemoteUmkmOutlet(outlet);

    const deviceId = getOrCreateCloudDeviceId();
    const localEntries = ws.entriesByOutlet[targetId] ?? [];
    const localShifts = ws.shiftsByOutlet[targetId] ?? [];
    const unsyncedEntries = localEntries.filter((e) => !e.synced);
    const voidedIds = localEntries.filter((e) => e.isVoided).map((e) => e.entryId);
    const unsyncedShifts = localShifts.filter((s) => !s.synced);

    // 1. Push
    const pushRes = await fetch(`${LICENSE_API_BASE_URL}/umkm/sync/push`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        outlet_id: targetId,
        device_id: deviceId,
        entries: unsyncedEntries.map((e) => ({
          entry_id: e.entryId,
          shift_id: e.shiftId,
          kind: e.txType,
          occurred_at_unix: e.txUnix,
          payload: e,
        })),
        voids: voidedIds,
        shifts: unsyncedShifts.map((s) => ({
          shift_id: s.shiftId,
          opened_at_unix: s.openedAtUnix,
          closed_at_unix: s.closedAtUnix ?? null,
          updated_at_unix: s.updatedAtUnix,
          data: s,
        })),
        config: {
          config_version: outlet.config.configVersion,
          config: outlet.config,
          name: outlet.name,
        },
      }),
    });

    if (!pushRes.ok) {
      const err = (await pushRes.json().catch(() => ({}))) as { error?: string };
      return {
        status: 'error',
        accepted: 0,
        pulled: 0,
        uploadedProofs: 0,
        message: err.error || `Push gagal (${pushRes.status})`,
      };
    }
    const pushData = (await pushRes.json()) as { accepted?: number };

    // 2. Upload unsynced proof photos
    let uploadedProofs = 0;
    const unsyncedPhotos = await listUnsyncedProofPhotos(targetId);
    for (const p of unsyncedPhotos) {
      const up = await fetch(`${LICENSE_API_BASE_URL}/umkm/proofs`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          outlet_id: p.outletId,
          entry_id: p.entryId,
          proof_id: p.proofId,
          data_url: p.dataUrl,
        }),
      });
      if (up.ok) {
        await markProofPhotoSynced(p.proofId);
        uploadedProofs += 1;
      }
    }

    // 3. Pull delta
    const sinceSeq = ws.lastPulledSeqByOutlet[targetId] ?? 0;
    const sinceUnix = Math.max(0, (ws.lastSyncedUnixByOutlet[targetId] ?? 0) - 60);
    const pullRes = await fetch(
      `${LICENSE_API_BASE_URL}/umkm/sync/pull?outlet_id=${encodeURIComponent(targetId)}&since_seq=${sinceSeq}&since_unix=${sinceUnix}`,
      { headers },
    );
    if (!pullRes.ok) {
      return {
        status: 'error',
        accepted: pushData.accepted ?? 0,
        pulled: 0,
        uploadedProofs,
        message: `Pull gagal (${pullRes.status})`,
      };
    }

    const pullData = (await pullRes.json()) as {
      entries?: Array<{ server_seq: number; payload: UmkmLedgerEntry }>;
      voided_entry_ids?: string[];
      shifts?: Array<{ data: UmkmShift }>;
      outlet?: { name?: string; config_version?: number; config?: UmkmOutletConfig };
      max_seq?: number;
      server_time_unix?: number;
    };

    const markedLocal = localEntries.map((e) => ({ ...e, synced: true }));
    const remoteEntries: UmkmLedgerEntry[] = (pullData.entries ?? [])
      .filter((r) => r.payload && typeof r.payload.entryId === 'string')
      .map((r) => ({ ...r.payload, serverSeq: r.server_seq, synced: true }));

    const mergedEntries = mergeRemoteEntries(
      markedLocal,
      remoteEntries,
      pullData.voided_entry_ids ?? [],
    );

    // Merge shifts
    const shiftMap = new Map<string, UmkmShift>();
    for (const s of localShifts) shiftMap.set(s.shiftId, { ...s, synced: true });
    for (const rs of pullData.shifts ?? []) {
      if (!rs.data?.shiftId) continue;
      const prev = shiftMap.get(rs.data.shiftId);
      if (!prev || rs.data.updatedAtUnix >= prev.updatedAtUnix) {
        shiftMap.set(rs.data.shiftId, { ...rs.data, synced: true });
      }
    }

    // Merge outlet config if remote is newer
    const nextOutlets = ws.outlets.map((o) => {
      if (o.outletId !== targetId) return o;
      const remCfg = pullData.outlet;
      if (
        remCfg?.config &&
        typeof remCfg.config_version === 'number' &&
        remCfg.config_version > o.config.configVersion &&
        Array.isArray(remCfg.config.wallets)
      ) {
        return {
          ...o,
          name: remCfg.name || o.name,
          config: { ...remCfg.config, configVersion: remCfg.config_version },
        };
      }
      return o;
    });

    const updatedWs: UmkmWorkspaceState = {
      ...ws,
      outlets: nextOutlets,
      entriesByOutlet: { ...ws.entriesByOutlet, [targetId]: mergedEntries },
      shiftsByOutlet: {
        ...ws.shiftsByOutlet,
        [targetId]: Array.from(shiftMap.values()).sort((a, b) => b.openedAtUnix - a.openedAtUnix),
      },
      lastPulledSeqByOutlet: {
        ...ws.lastPulledSeqByOutlet,
        [targetId]: pullData.max_seq ?? sinceSeq,
      },
      lastSyncedUnixByOutlet: {
        ...ws.lastSyncedUnixByOutlet,
        [targetId]: pullData.server_time_unix ?? Math.floor(Date.now() / 1000),
      },
    };
    saveUmkmWorkspace(updatedWs);

    return {
      status: 'synced',
      accepted: pushData.accepted ?? 0,
      pulled: remoteEntries.length,
      uploadedProofs,
    };
  } catch (err) {
    return {
      status: 'offline_local',
      accepted: 0,
      pulled: 0,
      uploadedProofs: 0,
      message: err instanceof Error ? err.message : 'Koneksi terputus',
    };
  }
}

export async function fetchMultiOutletOwnerSummary(
  sinceUnix = 0,
): Promise<MultiOutletOwnerSummary | null> {
  const headers = authHeaders();
  if (!headers) return null;
  try {
    const res = await fetch(
      `${LICENSE_API_BASE_URL}/umkm/summary/multi-outlet?since_unix=${sinceUnix}`,
      { headers },
    );
    if (!res.ok) return null;
    return (await res.json()) as MultiOutletOwnerSummary;
  } catch {
    return null;
  }
}

export async function fetchProofPhotoWithCloudFallback(proofId: string): Promise<string | null> {
  const local = await getLocalProofPhoto(proofId);
  if (local?.dataUrl) return local.dataUrl;

  const headers = authHeaders();
  if (!headers) return null;
  try {
    const res = await fetch(
      `${LICENSE_API_BASE_URL}/umkm/proofs/${encodeURIComponent(proofId)}`,
      { headers },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      proof_id: string;
      outlet_id: string;
      entry_id: string;
      data_url: string;
    };
    if (!data.data_url) return null;
    await saveLocalProofPhoto({
      proofId: data.proof_id,
      outletId: data.outlet_id,
      entryId: data.entry_id,
      dataUrl: data.data_url,
      meta: {
        outletName: '',
        capturedAtIso: '',
        capturedAtDisplay: '',
        inflowAmountRp: '',
        paymentMethodLabel: '',
        txLabel: '',
        deviceLabel: 'Cloud',
        txCode: data.entry_id,
      },
      capturedAtUnix: Math.floor(Date.now() / 1000),
      synced: true,
    });
    return data.data_url;
  } catch {
    return null;
  }
}
