import { invoke } from '@tauri-apps/api/core';
import type {
  DiagnosticLayer,
  DiagnosticLevel,
  DiagnosticLogInput,
  DiagnosticLogQuery,
  DiagnosticLogRecord,
  DiagnosticSummary,
  Product,
  PublicUser,
  StockMovement,
  Transaction,
} from '../../types/pos';
import { isTauriRuntime } from '../hardware/scanner';
import type { PosTransport } from '../transport/types';

const STORAGE_KEY = 'arisca_diag_ring_v1';
const DEFAULT_STORE_ID = '01JPOSSTOREARISCAPLASTIK01';
const MAX_RING_SIZE = 400;
const SENSITIVE_KEY_RE = /password|pin|token|secret/i;
const SLOW_OP_THRESHOLD_MS = 500;
const TOAST_CORRELATION_WINDOW_MS = 1800;

const SKIPPED_TRANSPORT_METHODS = new Set<string>([
  'appendDiagnosticLogs',
  'listDiagnosticLogs',
  'getDiagnosticSummary',
]);

function safeNowIso(): string {
  return new Date().toISOString();
}

function makeId(prefix = 'diag'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function getCurrentRoute(): string {
  if (typeof window !== 'undefined' && window.location) {
    return window.location.pathname || '/';
  }
  return '/';
}

function looksLikeLargeBase64OrDataUrl(str: string): boolean {
  if (str.length <= 512) return false;
  if (/^data:[a-z0-9.+-]+\/[a-z0-9.+-]+/i.test(str)) return true;
  const sample = str.slice(0, 128);
  return /^[A-Za-z0-9+/=_-]{64,}$/.test(sample);
}

/**
 * Recursively masks sensitive keys (`password`, `pin`, `token`, `secret`) and truncates
 * large base64/data-URL strings (>512 chars).
 */
export function redactPayload(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (looksLikeLargeBase64OrDataUrl(value)) {
      return `[LARGE_PAYLOAD ${value.length} chars]`;
    }
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
    };
  }
  if (typeof value !== 'object') return String(value);

  if (seen.has(value)) return '[CIRCULAR]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => redactPayload(item, seen));
  }

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_RE.test(k)) {
      out[k] = '[REDACTED]';
    } else {
      out[k] = redactPayload(v, seen);
    }
  }
  return out;
}

/**
 * Summarizes responses for compact diagnostic storage.
 * For `list*` array responses, returns `{ count, first_id }`.
 */
export function summarizeResponse(actionName: string, res: unknown): unknown {
  if (actionName.startsWith('list') && Array.isArray(res)) {
    const first = res[0] as { id?: unknown } | undefined;
    return {
      count: res.length,
      first_id: first && first.id !== undefined ? first.id : null,
    };
  }
  return redactPayload(res);
}

function safeJsonStringify(value: unknown): string {
  if (value === undefined) return '{}';
  try {
    return JSON.stringify(redactPayload(value)) ?? '{}';
  } catch {
    return JSON.stringify(String(value));
  }
}

function errorMessageOf(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

interface RecentFailure {
  trace_id: string;
  layer: DiagnosticLayer;
  action_name: string;
  status_code: string;
  error_message: string;
  ui_route: string;
  at_ms: number;
}

class DiagnosticLogCenter {
  private ring: DiagnosticLogRecord[] = [];
  private pendingFlush: DiagnosticLogInput[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<() => void>();
  private actor: PublicUser | null = null;
  private recentFailure: RecentFailure | null = null;
  private trapsInstalled = false;

  constructor() {
    this.loadFromStorage();
  }

  private loadFromStorage(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as DiagnosticLogRecord[];
      if (Array.isArray(parsed)) {
        // Filter out legacy records without `action_name`
        this.ring = parsed
          .filter((r) => typeof r?.action_name === 'string')
          .slice(-MAX_RING_SIZE);
      }
    } catch {
      this.ring = [];
    }
  }

  private persistToStorage(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.ring.slice(-MAX_RING_SIZE)));
    } catch {
      // Ignore quota errors in diagnostic ring persistence
    }
  }

  private emit(): void {
    for (const cb of this.listeners) {
      try {
        cb();
      } catch {
        // Never let subscriber errors break diagnostics
      }
    }
  }

  private scheduleFlush(): void {
    if (!isTauriRuntime()) return;
    if (this.flushTimer !== null) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flushNow();
    }, 350);
  }

  async flushNow(): Promise<void> {
    if (!isTauriRuntime() || this.pendingFlush.length === 0) return;
    const batch = this.pendingFlush.splice(0, 50);
    try {
      await invoke<number>('append_diagnostic_logs', { entries: batch });
    } catch {
      // Never recurse or throw from diagnostic flush
    }
    if (this.pendingFlush.length > 0) {
      this.scheduleFlush();
    }
  }

  setActor(user: PublicUser | null): void {
    this.actor = user;
  }

  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  getAlertCount(): number {
    let count = 0;
    for (const item of this.ring) {
      if (item.level === 'MISMATCH' || item.level === 'ERROR') {
        count += 1;
      }
    }
    return count;
  }

  record(input: DiagnosticLogInput): DiagnosticLogRecord {
    const rec: DiagnosticLogRecord = {
      id: input.id ?? makeId('diag'),
      store_id: this.actor?.store_id ?? DEFAULT_STORE_ID,
      trace_id: input.trace_id || makeId('tr'),
      timestamp: input.timestamp ?? safeNowIso(),
      level: input.level,
      layer: input.layer,
      action_name: input.action_name,
      ui_route: input.ui_route || getCurrentRoute(),
      user_id: input.user_id ?? this.actor?.id ?? null,
      user_role: input.user_role ?? this.actor?.role ?? null,
      duration_ms: Math.max(0, Math.round(input.duration_ms ?? 0)),
      status_code: input.status_code,
      request_json: input.request_json || '{}',
      response_json: input.response_json || '{}',
      anomaly_detail: input.anomaly_detail ?? null,
    };

    this.ring.push(rec);
    if (this.ring.length > MAX_RING_SIZE) {
      this.ring = this.ring.slice(-MAX_RING_SIZE);
    }
    this.persistToStorage();

    if (isTauriRuntime()) {
      this.pendingFlush.push({
        id: rec.id,
        trace_id: rec.trace_id,
        timestamp: rec.timestamp,
        level: rec.level,
        layer: rec.layer,
        action_name: rec.action_name,
        ui_route: rec.ui_route,
        user_id: rec.user_id,
        user_role: rec.user_role,
        duration_ms: rec.duration_ms,
        status_code: rec.status_code,
        request_json: rec.request_json,
        response_json: rec.response_json,
        anomaly_detail: rec.anomaly_detail,
      });
      if (rec.level === 'ERROR' || rec.level === 'MISMATCH') {
        void this.flushNow();
      } else {
        this.scheduleFlush();
      }
    }

    this.emit();
    return rec;
  }

  private markRecentFailure(
    traceId: string,
    layer: DiagnosticLayer,
    actionName: string,
    statusCode: string,
    errorMessage: string,
    uiRoute: string,
  ): void {
    this.recentFailure = {
      trace_id: traceId,
      layer,
      action_name: actionName,
      status_code: statusCode,
      error_message: errorMessage,
      ui_route: uiRoute,
      at_ms: Date.now(),
    };
  }

  notifyUiToast(text: string, kind: 'success' | 'error' | 'info'): void {
    if (kind !== 'success' || !this.recentFailure) return;
    const now = Date.now();
    const currentRoute = getCurrentRoute();
    const recent = this.recentFailure;
    if (
      now - recent.at_ms <= TOAST_CORRELATION_WINDOW_MS &&
      recent.ui_route === currentRoute &&
      (recent.status_code === 'BACKEND_ERROR' ||
        recent.status_code === 'SILENT_FALLBACK' ||
        recent.status_code === 'IPC_ERROR')
    ) {
      this.recentFailure = null;
      this.record({
        trace_id: recent.trace_id,
        layer: recent.layer,
        action_name: `toast_correlation:${recent.action_name}`,
        level: 'MISMATCH',
        status_code: 'VISUAL_BACKEND_MISMATCH',
        ui_route: currentRoute,
        duration_ms: 0,
        request_json: safeJsonStringify({ toast_text: text, toast_kind: kind }),
        response_json: safeJsonStringify({
          failed_action: recent.action_name,
          status_code: recent.status_code,
          error: recent.error_message,
        }),
        anomaly_detail: `UI menampilkan toast sukses ("${text}") padahal backend baru saja gagal/fallback (${recent.status_code}: ${recent.error_message})`,
      });
    }
  }

  getRecords(query?: DiagnosticLogQuery): DiagnosticLogRecord[] {
    let rows = [...this.ring].reverse();
    if (query?.level) {
      rows = rows.filter((r) => r.level === query.level);
    }
    if (query?.layer) {
      rows = rows.filter((r) => r.layer === query.layer);
    }
    if (query?.user_role) {
      rows = rows.filter((r) => r.user_role === query.user_role);
    }
    if (query?.status_code) {
      rows = rows.filter((r) => r.status_code === query.status_code);
    }
    if (query?.only_anomalies) {
      rows = rows.filter(
        (r) => r.level === 'WARN' || r.level === 'ERROR' || r.level === 'MISMATCH' || r.status_code !== 'OK',
      );
    }
    if (query?.only_slow) {
      rows = rows.filter((r) => r.duration_ms >= SLOW_OP_THRESHOLD_MS);
    }
    if (query?.search && query.search.trim()) {
      const q = query.search.trim().toLowerCase();
      rows = rows.filter(
        (r) =>
          r.action_name.toLowerCase().includes(q) ||
          r.trace_id.toLowerCase().includes(q) ||
          r.status_code.toLowerCase().includes(q) ||
          (r.anomaly_detail ?? '').toLowerCase().includes(q) ||
          r.ui_route.toLowerCase().includes(q) ||
          r.request_json.toLowerCase().includes(q) ||
          r.response_json.toLowerCase().includes(q),
      );
    }
    const limit = query?.limit ?? 200;
    return rows.slice(0, Math.max(1, limit));
  }

  getSummary(pendingOutboxCount = 0, deadLetterCount = 0): DiagnosticSummary {
    let mismatch_count = 0;
    let error_count = 0;
    let fallback_count = 0;
    let slow_op_count = 0;
    let durationSum = 0;

    for (const r of this.ring) {
      if (r.level === 'MISMATCH' || r.status_code === 'VISUAL_BACKEND_MISMATCH') mismatch_count += 1;
      if (r.level === 'ERROR') error_count += 1;
      if (r.status_code === 'SILENT_FALLBACK' || r.level === 'WARN') fallback_count += 1;
      if (r.duration_ms >= SLOW_OP_THRESHOLD_MS) slow_op_count += 1;
      durationSum += r.duration_ms;
    }

    return {
      total_logs: this.ring.length,
      error_count,
      mismatch_count,
      fallback_count,
      slow_op_count,
      avg_duration_ms: this.ring.length > 0 ? Math.round(durationSum / this.ring.length) : 0,
      dead_letter_count: deadLetterCount,
      pending_outbox_count: pendingOutboxCount,
    };
  }

  clear(): number {
    const count = this.ring.length;
    this.ring = [];
    this.pendingFlush = [];
    this.recentFailure = null;
    this.persistToStorage();
    this.emit();
    return count;
  }

  private verifyPostMutation(
    layer: DiagnosticLayer,
    actionName: string,
    args: unknown[],
    res: unknown,
    traceId: string,
    uiRoute: string,
  ): void {
    try {
      if (actionName === 'createTransaction') {
        const req = args[0] as { items?: unknown[] } | undefined;
        const tx = res as Transaction | undefined;
        if (!tx || !tx.id) {
          this.record({
            trace_id: traceId,
            layer,
            action_name: `verify:${actionName}`,
            level: 'MISMATCH',
            status_code: 'VISUAL_BACKEND_MISMATCH',
            ui_route: uiRoute,
            duration_ms: 0,
            request_json: safeJsonStringify(req),
            response_json: safeJsonStringify(res),
            anomaly_detail: 'Transaksi baru seharusnya memiliki ID valid, tetapi response tidak memiliki tx.id',
          });
          return;
        }
        if (Array.isArray(req?.items) && Array.isArray(tx.items) && tx.items.length !== req.items.length) {
          this.record({
            trace_id: traceId,
            layer,
            action_name: `verify:${actionName}`,
            level: 'MISMATCH',
            status_code: 'VISUAL_BACKEND_MISMATCH',
            ui_route: uiRoute,
            duration_ms: 0,
            request_json: safeJsonStringify({ expected_items: req.items.length }),
            response_json: safeJsonStringify({ saved_items: tx.items.length, tx_id: tx.id }),
            anomaly_detail: `Jumlah item transaksi diharapkan ${req.items.length}, tetapi tersimpan ${tx.items.length}`,
          });
        }
      } else if (actionName === 'upsertProduct') {
        const input = args[0] as { name?: string; has_variants?: boolean } | undefined;
        const prod = res as Product | undefined;
        if (!prod || !prod.id) return;
        if (input?.has_variants && Array.isArray(prod.variants) && prod.variants.length > 0) {
          const variantSum = prod.variants.reduce((sum, v) => sum + Number(v.stock_qty ?? 0), 0);
          if (prod.track_stock && Math.abs(Number(prod.stock_qty) - variantSum) > 1e-6) {
            this.record({
              trace_id: traceId,
              layer,
              action_name: `verify:${actionName}`,
              level: 'MISMATCH',
              status_code: 'VISUAL_BACKEND_MISMATCH',
              ui_route: uiRoute,
              duration_ms: 0,
              request_json: safeJsonStringify({ product_id: prod.id, variant_sum: variantSum }),
              response_json: safeJsonStringify({ parent_stock_qty: prod.stock_qty }),
              anomaly_detail: `stock_qty produk induk (${prod.stock_qty}) tidak sama dengan jumlah stok varian (${variantSum})`,
            });
          }
        }
      } else if (actionName === 'adjustStock') {
        const input = args[0] as { product_id?: string; movement_type?: string } | undefined;
        const mov = res as StockMovement | undefined;
        if (mov && input && (mov.product_id !== input.product_id || mov.movement_type !== input.movement_type)) {
          this.record({
            trace_id: traceId,
            layer,
            action_name: `verify:${actionName}`,
            level: 'MISMATCH',
            status_code: 'VISUAL_BACKEND_MISMATCH',
            ui_route: uiRoute,
            duration_ms: 0,
            request_json: safeJsonStringify(input),
            response_json: safeJsonStringify(mov),
            anomaly_detail: `Expected StockMovement(${input.product_id}, ${input.movement_type}), actual (${mov.product_id}, ${mov.movement_type})`,
          });
        }
      } else if (actionName === 'addPartialPayment') {
        const txId = args[0] as string;
        const tx = res as Transaction | undefined;
        if (tx && (tx.id !== txId || (tx.status !== 'PARTIAL' && tx.status !== 'COMPLETED'))) {
          this.record({
            trace_id: traceId,
            layer,
            action_name: `verify:${actionName}`,
            level: 'MISMATCH',
            status_code: 'VISUAL_BACKEND_MISMATCH',
            ui_route: uiRoute,
            duration_ms: 0,
            request_json: safeJsonStringify({ txId }),
            response_json: safeJsonStringify({ id: tx.id, status: tx.status }),
            anomaly_detail: `Transaksi ${txId} diharapkan PARTIAL/COMPLETED, actual status=${tx.status}`,
          });
        }
      } else if (actionName === 'cancelTransaction') {
        const txId = args[0] as string;
        const tx = res as Transaction | undefined;
        if (!tx || tx.id !== txId || tx.status !== 'CANCELLED') {
          this.record({
            trace_id: traceId,
            layer,
            action_name: `verify:${actionName}`,
            level: 'MISMATCH',
            status_code: 'VISUAL_BACKEND_MISMATCH',
            ui_route: uiRoute,
            duration_ms: 0,
            request_json: safeJsonStringify({ txId }),
            response_json: safeJsonStringify(tx ?? null),
            anomaly_detail: `Transaksi ${txId} diharapkan berstatus CANCELLED, actual=${tx?.status ?? 'null'}`,
          });
        }
      }
    } catch {
      // Never break transport flow from verifier
    }
  }

  createInstrumentedTransport(base: PosTransport): PosTransport {
    const self = this;
    const layer: DiagnosticLayer = base.mode === 'tauri-native' ? 'IPC_CORE' : 'WEB_OFFLINE';
    return new Proxy(base, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver);
        if (typeof value !== 'function' || typeof prop !== 'string') {
          return value;
        }
        if (SKIPPED_TRANSPORT_METHODS.has(prop)) {
          return value.bind(target);
        }

        return async (...args: unknown[]) => {
          const traceId = makeId('tr');
          const uiRoute = getCurrentRoute();
          const startedAt = performance.now();
          const reqJson = safeJsonStringify(args.length <= 1 ? args[0] : args);

          try {
            const res = await (value as (...a: unknown[]) => Promise<unknown>).apply(target, args);
            const durationMs = Math.round(performance.now() - startedAt);
            const isSlow = durationMs >= SLOW_OP_THRESHOLD_MS;

            self.record({
              trace_id: traceId,
              layer,
              action_name: prop,
              level: isSlow ? 'WARN' : 'INFO',
              status_code: isSlow ? 'SLOW_OP' : 'OK',
              duration_ms: durationMs,
              ui_route: uiRoute,
              request_json: reqJson,
              response_json: safeJsonStringify(summarizeResponse(prop, res)),
            });

            self.verifyPostMutation(layer, prop, args, res, traceId, uiRoute);
            return res;
          } catch (err) {
            const durationMs = Math.round(performance.now() - startedAt);
            const errMsg = errorMessageOf(err);
            self.markRecentFailure(traceId, layer, prop, 'BACKEND_ERROR', errMsg, uiRoute);
            self.record({
              trace_id: traceId,
              layer,
              action_name: prop,
              level: 'ERROR',
              status_code: 'BACKEND_ERROR',
              duration_ms: durationMs,
              ui_route: uiRoute,
              request_json: reqJson,
              response_json: '{}',
              anomaly_detail: errMsg,
            });
            throw err;
          }
        };
      },
    });
  }

  async tracedInvoke<T>(
    cmd: string,
    args?: Record<string, unknown>,
    opts?: { layer?: DiagnosticLayer; fallbackOnError?: boolean },
  ): Promise<T> {
    const traceId = makeId('ipc');
    const uiRoute = getCurrentRoute();
    const layer = opts?.layer ?? 'IPC_ENTERPRISE';
    const startedAt = performance.now();
    const reqJson = safeJsonStringify(args);

    try {
      const res = await invoke<T>(cmd, args);
      const durationMs = Math.round(performance.now() - startedAt);
      const isSlow = durationMs >= SLOW_OP_THRESHOLD_MS;
      this.record({
        trace_id: traceId,
        layer,
        action_name: cmd,
        level: isSlow ? 'WARN' : 'INFO',
        status_code: isSlow ? 'SLOW_OP' : 'OK',
        duration_ms: durationMs,
        ui_route: uiRoute,
        request_json: reqJson,
        response_json: safeJsonStringify(summarizeResponse(cmd, res)),
      });
      return res;
    } catch (err) {
      const durationMs = Math.round(performance.now() - startedAt);
      const errMsg = errorMessageOf(err);
      const level: DiagnosticLevel = opts?.fallbackOnError ? 'WARN' : 'ERROR';
      const statusCode = opts?.fallbackOnError ? 'SILENT_FALLBACK' : 'IPC_ERROR';

      this.markRecentFailure(traceId, layer, cmd, statusCode, errMsg, uiRoute);
      this.record({
        trace_id: traceId,
        layer,
        action_name: cmd,
        level,
        status_code: statusCode,
        duration_ms: durationMs,
        ui_route: uiRoute,
        request_json: reqJson,
        response_json: '{}',
        anomaly_detail: opts?.fallbackOnError
          ? `IPC backend gagal tetapi UI jatuh ke fallback lokal: ${errMsg}`
          : errMsg,
      });
      throw err;
    }
  }

  traceNativeBridge<T>(methodName: string, args: unknown, fn: () => T): T {
    const traceId = makeId('nat');
    const uiRoute = getCurrentRoute();
    const startedAt = performance.now();
    const reqJson = safeJsonStringify(args);

    try {
      const res = fn();
      const durationMs = Math.round(performance.now() - startedAt);
      const isFalse = res === false;
      const isErrString = typeof res === 'string' && res.startsWith('ERROR');

      if (isFalse || isErrString) {
        const errMsg = isErrString ? String(res) : `Native bridge ${methodName} returned false`;
        this.markRecentFailure(traceId, 'ANDROID_BRIDGE', methodName, 'SILENT_FALLBACK', errMsg, uiRoute);
        this.record({
          trace_id: traceId,
          layer: 'ANDROID_BRIDGE',
          action_name: `AriscaNative.${methodName}`,
          level: 'ERROR',
          status_code: 'SILENT_FALLBACK',
          duration_ms: durationMs,
          ui_route: uiRoute,
          request_json: reqJson,
          response_json: safeJsonStringify(res),
          anomaly_detail: errMsg,
        });
      } else {
        this.record({
          trace_id: traceId,
          layer: 'ANDROID_BRIDGE',
          action_name: `AriscaNative.${methodName}`,
          level: 'INFO',
          status_code: 'OK',
          duration_ms: durationMs,
          ui_route: uiRoute,
          request_json: reqJson,
          response_json: safeJsonStringify(res),
        });
      }
      return res;
    } catch (err) {
      const durationMs = Math.round(performance.now() - startedAt);
      const errMsg = errorMessageOf(err);
      this.markRecentFailure(traceId, 'ANDROID_BRIDGE', methodName, 'BACKEND_ERROR', errMsg, uiRoute);
      this.record({
        trace_id: traceId,
        layer: 'ANDROID_BRIDGE',
        action_name: `AriscaNative.${methodName}`,
        level: 'ERROR',
        status_code: 'NATIVE_BRIDGE_ERROR',
        duration_ms: durationMs,
        ui_route: uiRoute,
        request_json: reqJson,
        response_json: '{}',
        anomaly_detail: errMsg,
      });
      throw err;
    }
  }

  recordReactCrash(error: Error, componentStack?: string | null): void {
    this.record({
      trace_id: makeId('crash'),
      layer: 'UI_RUNTIME',
      action_name: 'ReactErrorBoundary',
      level: 'ERROR',
      status_code: 'REACT_CRASH',
      ui_route: getCurrentRoute(),
      duration_ms: 0,
      request_json: '{}',
      response_json: safeJsonStringify({
        name: error.name,
        stack: error.stack,
        componentStack: componentStack ?? null,
      }),
      anomaly_detail: error.message || String(error),
    });
  }

  installGlobalDiagnosticTraps(): void {
    if (this.trapsInstalled || typeof window === 'undefined') return;
    this.trapsInstalled = true;

    window.addEventListener('error', (event) => {
      this.record({
        trace_id: makeId('winerr'),
        layer: 'UI_RUNTIME',
        action_name: 'window.onerror',
        level: 'ERROR',
        status_code: 'UNCAUGHT_ERROR',
        ui_route: getCurrentRoute(),
        duration_ms: 0,
        request_json: '{}',
        response_json: safeJsonStringify({
          filename: event.filename,
          lineno: event.lineno,
          colno: event.colno,
        }),
        anomaly_detail: event.message || errorMessageOf(event.error),
      });
    });

    window.addEventListener('unhandledrejection', (event) => {
      this.record({
        trace_id: makeId('rej'),
        layer: 'UI_RUNTIME',
        action_name: 'window.unhandledrejection',
        level: 'ERROR',
        status_code: 'UNHANDLED_REJECTION',
        ui_route: getCurrentRoute(),
        duration_ms: 0,
        request_json: '{}',
        response_json: '{}',
        anomaly_detail: errorMessageOf(event.reason),
      });
    });
  }
}

export const logCenter = new DiagnosticLogCenter();
