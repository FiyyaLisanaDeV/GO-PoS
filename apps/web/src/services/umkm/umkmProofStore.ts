/**
 * Engine Foto Bukti Transaksi Masuk ber-Watermark Timestamp (GO UMKM).
 * - Mendukung kamera native Android (`window.AriscaNative.captureProofPhoto()`) + fallback file picker.
 * - Membubuhkan watermark timestamp permanen di canvas (aman fallback di jsdom test).
 * - Menyimpan foto di IndexedDB lokal (`gopos_umkm_proofs_idb_v1`) dengan fallback Map in-memory.
 */

export interface ProofWatermarkMeta {
  outletName: string;
  capturedAtIso: string;
  capturedAtDisplay: string;
  inflowAmountRp: string;
  paymentMethodLabel: string;
  txLabel: string;
  deviceLabel: string;
  txCode: string;
}

export interface StoredProofPhoto {
  proofId: string;
  outletId: string;
  entryId: string;
  dataUrl: string;
  meta: ProofWatermarkMeta;
  capturedAtUnix: number;
  synced: boolean;
}

interface NativeCameraBridge {
  hasNativeCameraCapture?: () => boolean;
  captureProofPhoto?: () => boolean;
}

const IDB_NAME = 'gopos_umkm_proofs_idb_v1';
const IDB_STORE = 'proof_photos';
const memoryFallbackStore = new Map<string, StoredProofPhoto>();

function getNativeCameraBridge(): NativeCameraBridge | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AriscaNative?: NativeCameraBridge };
  return w.AriscaNative ?? null;
}

export function formatIndonesianTimestamp(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const d = pad(date.getDate());
  const m = pad(date.getMonth() + 1);
  const y = date.getFullYear();
  const hh = pad(date.getHours());
  const mm = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `${d}/${m}/${y} ${hh}:${mm}:${ss}`;
}

export function captureOrPickProofImage(source: 'camera' | 'gallery'): Promise<string> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Lingkungan browser tidak tersedia.'));
  }

  const native = getNativeCameraBridge();
  if (source === 'camera' && native?.hasNativeCameraCapture?.() && native?.captureProofPhoto) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = globalThis.setTimeout(() => {
        if (settled) return;
        settled = true;
        window.removeEventListener('gopos:proof-photo-captured', onCaptured as EventListener);
        reject(new Error('Waktu tunggu kamera habis. Silakan coba lagi.'));
      }, 90_000);

      const onCaptured = (ev: CustomEvent<{ ok?: boolean; dataUrl?: string; error?: string }>) => {
        if (settled) return;
        settled = true;
        globalThis.clearTimeout(timer);
        window.removeEventListener('gopos:proof-photo-captured', onCaptured as EventListener);
        if (ev.detail?.ok && ev.detail.dataUrl) {
          resolve(ev.detail.dataUrl);
        } else {
          reject(new Error(ev.detail?.error || 'Pengambilan foto dibatalkan.'));
        }
      };

      window.addEventListener('gopos:proof-photo-captured', onCaptured as EventListener);
      try {
        native.captureProofPhoto?.();
      } catch (err) {
        settled = true;
        globalThis.clearTimeout(timer);
        window.removeEventListener('gopos:proof-photo-captured', onCaptured as EventListener);
        reject(err instanceof Error ? err : new Error('Gagal membuka kamera native.'));
      }
    });
  }

  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    if (source === 'camera') {
      input.setAttribute('capture', 'environment');
    }
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) {
        reject(new Error('Tidak ada foto yang dipilih.'));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string' && reader.result.startsWith('data:image/')) {
          resolve(reader.result);
        } else {
          reject(new Error('Format file gambar tidak valid.'));
        }
      };
      reader.onerror = () => reject(new Error('Gagal membaca file foto.'));
      reader.readAsDataURL(file);
    };
    input.click();
  });
}

export async function stampProofPhotoWithTimestamp(
  rawDataUrl: string,
  meta: ProofWatermarkMeta,
): Promise<string> {
  if (!rawDataUrl || !rawDataUrl.startsWith('data:image/')) {
    throw new Error('Data URL foto tidak valid.');
  }
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return rawDataUrl;
  }

  // Fallback deterministik untuk lingkungan unit test jsdom (canvas 2d context null)
  const testCanvas = document.createElement('canvas');
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = testCanvas.getContext('2d');
  } catch {
    ctx = null;
  }
  if (!ctx) {
    return rawDataUrl;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const maxSide = 1280;
        let w = img.naturalWidth || img.width || 800;
        let h = img.naturalHeight || img.height || 600;
        if (w > maxSide || h > maxSide) {
          const ratio = Math.min(maxSide / w, maxSide / h);
          w = Math.max(320, Math.round(w * ratio));
          h = Math.max(240, Math.round(h * ratio));
        }

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const c = canvas.getContext('2d');
        if (!c) {
          resolve(rawDataUrl);
          return;
        }

        c.drawImage(img, 0, 0, w, h);
        const stripH = Math.max(92, Math.round(h * 0.16));
        const y0 = h - stripH;

        c.fillStyle = 'rgba(7, 54, 97, 0.86)';
        c.fillRect(0, y0, w, stripH);
        c.fillStyle = '#F59E0B';
        c.fillRect(0, y0, w, 4);

        const padX = Math.max(14, Math.round(w * 0.02));
        const fontSize = Math.max(13, Math.min(22, Math.round(stripH * 0.21)));
        c.fillStyle = '#FFFFFF';
        c.font = `bold ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        c.fillText(
          `GO UMKM • ${meta.outletName} | ${meta.capturedAtDisplay}`,
          padX,
          y0 + Math.round(stripH * 0.34),
          w - padX * 2,
        );
        c.fillStyle = '#FDE68A';
        c.fillText(
          `${meta.inflowAmountRp} • ${meta.paymentMethodLabel}`,
          padX,
          y0 + Math.round(stripH * 0.63),
          w - padX * 2,
        );
        c.fillStyle = '#E2E8F0';
        c.font = `${Math.max(11, fontSize - 2)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
        c.fillText(
          `${meta.txLabel} • ${meta.deviceLabel} • #${meta.txCode}`,
          padX,
          y0 + Math.round(stripH * 0.88),
          w - padX * 2,
        );

        resolve(canvas.toDataURL('image/jpeg', 0.76));
      } catch {
        resolve(rawDataUrl);
      }
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });
}

function openProofDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'proofId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveLocalProofPhoto(record: StoredProofPhoto): Promise<void> {
  memoryFallbackStore.set(record.proofId, record);
  const db = await openProofDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function getLocalProofPhoto(proofId: string): Promise<StoredProofPhoto | null> {
  const cached = memoryFallbackStore.get(proofId);
  if (cached) return cached;
  const db = await openProofDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(proofId);
      req.onsuccess = () => {
        const rec = (req.result as StoredProofPhoto | undefined) ?? null;
        if (rec) memoryFallbackStore.set(proofId, rec);
        resolve(rec);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function listUnsyncedProofPhotos(outletId?: string): Promise<StoredProofPhoto[]> {
  const all = new Map<string, StoredProofPhoto>(memoryFallbackStore);
  const db = await openProofDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).getAll();
        req.onsuccess = () => {
          for (const rec of (req.result as StoredProofPhoto[]) ?? []) {
            all.set(rec.proofId, rec);
          }
          resolve();
        };
        req.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  return Array.from(all.values()).filter(
    (p) => !p.synced && (!outletId || p.outletId === outletId),
  );
}

export async function markProofPhotoSynced(proofId: string): Promise<void> {
  const existing = await getLocalProofPhoto(proofId);
  if (!existing) return;
  await saveLocalProofPhoto({ ...existing, synced: true });
}
