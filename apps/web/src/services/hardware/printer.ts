import type { Store, Transaction } from '../../types/pos';
import { logCenter } from '../diagnostics/logCenter';
import {
  buildReceiptPrintHtml,
  buildWhatsAppReceiptCaption,
  renderReceiptToPng,
} from './receiptRenderer';
import { isTauriRuntime } from './scanner';

export interface ThermalPrinterDevice {
  name: string;
  interface_type: 'bluetooth' | 'usb' | 'network' | 'browser';
  identifier?: string;
}

interface AriscaNativeBridge {
  shareWhatsApp?: (title: string, text: string) => string;
  shareWhatsAppImage?: (title: string, caption: string, base64Png: string, filename: string) => string;
  shareText?: (title: string, text: string) => string;
  copyText?: (text: string) => boolean;
  printReceipt?: (title: string, receiptText: string, paperWidthMm: number) => boolean;
  printCurrentPage?: (title: string) => boolean;
  printHtml?: (title: string, html: string) => boolean;
  saveAndShareFile?: (filename: string, content: string, mime: string) => string;
  saveAndShareBinaryFile?: (filename: string, base64Data: string, mime: string) => string;
  requestBluetoothPermissions?: () => string;
}

export function getAndroidNativeBridge(): AriscaNativeBridge | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { AriscaNative?: AriscaNativeBridge }).AriscaNative;
  return bridge ?? null;
}

export function printCurrentPage(title = 'Laporan GO PoS'): 'android-print' | 'browser' {
  const native = getAndroidNativeBridge();
  if (native && typeof native.printCurrentPage === 'function') {
    const printCurrentPageNative = native.printCurrentPage;
    if (
      logCenter.traceNativeBridge('printCurrentPage', { title }, () =>
        printCurrentPageNative.call(native, title),
      )
    ) {
      return 'android-print';
    }
  }
  if (typeof window !== 'undefined' && typeof window.print === 'function') {
    window.print();
  }
  return 'browser';
}

export function printHtmlDocument(title: string, html: string): 'android-print' | 'browser' {
  const native = getAndroidNativeBridge();
  if (native && typeof native.printHtml === 'function') {
    const printHtmlNative = native.printHtml;
    if (
      logCenter.traceNativeBridge('printHtml', { title }, () =>
        printHtmlNative.call(native, title, html),
      )
    ) {
      return 'android-print';
    }
  }
  if (typeof window !== 'undefined') {
    const w = window.open('', '_blank', 'width=980,height=720');
    if (w) {
      w.document.open();
      w.document.write(html);
      w.document.close();
    }
  }
  return 'browser';
}

export async function listThermalPrinters(): Promise<ThermalPrinterDevice[]> {
  if (isTauriRuntime()) {
    try {
      const printers = await logCenter.tracedInvoke<
        Array<{ name: string; interface_type?: string; identifier?: string }>
      >('plugin:thermal-printer|list_thermal_printers', undefined, {
        layer: 'HARDWARE',
        fallbackOnError: true,
      });
      if (Array.isArray(printers) && printers.length > 0) {
        return printers.map((p) => {
          const iface = (p.interface_type ?? 'bluetooth').toLowerCase();
          const normalized: ThermalPrinterDevice['interface_type'] =
            iface.includes('usb')
              ? 'usb'
              : iface.includes('net') || iface.includes('tcp') || iface.includes('wifi')
                ? 'network'
                : 'bluetooth';
          return {
            name: p.name,
            interface_type: normalized,
            identifier: p.identifier,
          };
        });
      }
    } catch {
      // Fallback to OS / Android Print Dialog
    }
  }
  return [{ name: 'Browser / OS Print Dialog (58mm / 80mm)', interface_type: 'browser' }];
}

export async function printThermalText(
  receiptText: string,
  printerName?: string,
  paperWidth: 58 | 80 = 58,
  jobTitle = 'Struk GO PoS',
  htmlFallback?: string,
): Promise<{ mode: 'thermal' | 'android-print' | 'browser' }> {
  if (isTauriRuntime() && printerName && !printerName.startsWith('Browser')) {
    try {
      await logCenter.tracedInvoke(
        'plugin:thermal-printer|print_thermal_printer',
        {
          printJobRequest: {
            printer: printerName,
            sections: [
              { Text: { text: receiptText, styles: null } },
              { Cut: { mode: 'partial', feed: 3 } },
            ],
            options: {
              code_page: 0,
              use_gbk: false,
            },
            paper_size: paperWidth >= 80 ? 'Mm80' : 'Mm58',
          },
        },
        { layer: 'HARDWARE', fallbackOnError: true },
      );
      return { mode: 'thermal' };
    } catch {
      // Fall back to Android PrintManager or Browser print dialog
    }
  }

  // Android WebView: invoke native PrintManager (prefer rich HTML receipt when available)
  const native = getAndroidNativeBridge();
  if (native) {
    if (htmlFallback && typeof native.printHtml === 'function') {
      const printHtmlNative = native.printHtml;
      if (
        logCenter.traceNativeBridge('printHtml', { jobTitle }, () =>
          printHtmlNative.call(native, jobTitle, htmlFallback),
        )
      ) {
        return { mode: 'android-print' };
      }
    }
    if (typeof native.printReceipt === 'function') {
      const printReceiptNative = native.printReceipt;
      const ok = logCenter.traceNativeBridge('printReceipt', { jobTitle, paperWidth }, () =>
        printReceiptNative.call(native, jobTitle, receiptText, paperWidth),
      );
      if (ok) {
        return { mode: 'android-print' };
      }
    }
  }

  // Trigger clean thermal HTML print via hidden iframe on Web / Desktop (eliminates browser headers & wide margins)
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const paperMm = paperWidth >= 80 ? 80 : 58;
    const padX = paperWidth >= 80 ? '4mm' : '3mm';
    const fontSize = paperWidth >= 80 ? '11px' : '9.5px';
    const docHtml =
      htmlFallback ??
      `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>${esc(jobTitle)}</title>
  <style>
    @page { size: ${paperMm}mm auto; margin: 0mm; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: ${paperMm}mm;
      background: #ffffff;
      color: #000000;
    }
    pre {
      margin: 0;
      padding: 2.5mm ${padX} 5mm ${padX};
      width: ${paperMm}mm;
      font-family: "Courier New", Courier, monospace;
      font-size: ${fontSize};
      line-height: 1.35;
      white-space: pre-wrap;
      word-break: break-word;
    }
  </style>
</head>
<body><pre>${esc(receiptText)}</pre></body>
</html>`;

    try {
      const existingFrame = document.getElementById('kasmini-thermal-print-frame');
      if (existingFrame) existingFrame.remove();
      const iframe = document.createElement('iframe');
      iframe.id = 'kasmini-thermal-print-frame';
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.style.visibility = 'hidden';
      document.body.appendChild(iframe);

      const frameWin = iframe.contentWindow;
      const frameDoc = frameWin?.document;
      if (frameWin && frameDoc && typeof frameWin.print === 'function') {
        frameDoc.open();
        frameDoc.write(docHtml);
        frameDoc.close();
        const cleanup = () => {
          setTimeout(() => iframe.remove(), 300);
        };
        frameWin.addEventListener('afterprint', cleanup, { once: true });
        frameWin.focus();
        frameWin.print();
        setTimeout(() => {
          if (document.getElementById('kasmini-thermal-print-frame')) {
            iframe.remove();
          }
        }, 60_000);
        return { mode: 'browser' };
      }
      iframe.remove();
    } catch {
      // Fall back to direct window.print below (e.g. restricted sandbox or jsdom)
    }

    if (typeof window.print === 'function') {
      const existing = document.getElementById('kasmini-thermal-print-node');
      if (existing) existing.remove();
      const pre = document.createElement('pre');
      pre.id = 'kasmini-thermal-print-node';
      pre.className = `thermal-print-area ${paperWidth >= 80 ? 'thermal-80mm' : 'thermal-58mm'}`;
      pre.textContent = receiptText;
      document.body.appendChild(pre);
      window.print();
      setTimeout(() => pre.remove(), 500);
    }
  }
  return { mode: 'browser' };
}

export async function printTransactionReceipt(
  store: Store | undefined,
  tx: Transaction,
  receiptText: string,
  printerName?: string,
  paperWidth: 58 | 80 = 58,
): Promise<{ mode: 'thermal' | 'android-print' | 'browser' }> {
  const html = buildReceiptPrintHtml(store, tx, paperWidth);
  return printThermalText(receiptText, printerName, paperWidth, `Struk ${tx.receipt_no}`, html);
}

/**
 * Shares the redesigned receipt as a high-res PNG image via WhatsApp (or native Share Sheet)
 * with the buyer message body: "Terima kasih telah berbelanja di Toko Plastik Arisca..."
 */
export async function shareReceiptImageWhatsApp(
  store: Store | undefined,
  tx: Transaction,
): Promise<'shared_image' | 'downloaded' | 'shared_text'> {
  const caption = buildWhatsAppReceiptCaption(store, tx);
  const title = `Struk ${tx.receipt_no}`;
  const rendered = await renderReceiptToPng(store, tx);

  // 1. Android Native Bridge: attaches crisp PNG image + WhatsApp caption directly
  const native = getAndroidNativeBridge();
  if (native && typeof native.shareWhatsAppImage === 'function') {
    const shareImgNative = native.shareWhatsAppImage;
    const res = logCenter.traceNativeBridge(
      'shareWhatsAppImage',
      { title, filename: rendered.filename },
      () => shareImgNative.call(native, title, caption, rendered.base64, rendered.filename),
    );
    if (res === 'shared_image') return 'shared_image';
  }

  // 2. Web Share Level 2 (supports sharing File objects on modern mobile browsers / macOS)
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const bin = atob(rendered.base64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
      const file = new File([arr], rendered.filename, { type: 'image/png' });
      const canShareFiles =
        typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
      if (canShareFiles) {
        await navigator.share({ title, text: caption, files: [file] });
        return 'shared_image';
      }
    } catch {
      // Fall through to desktop download + caption copy
    }
  }

  // 3. Desktop Web fallback: download PNG image + copy caption text to clipboard
  if (typeof document !== 'undefined') {
    const a = document.createElement('a');
    a.href = rendered.dataUrl;
    a.download = rendered.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(caption);
    } catch {
      // Ignore clipboard rejection
    }
  }
  return 'downloaded';
}

export async function shareReceiptText(
  title: string,
  receiptText: string,
): Promise<'shared' | 'copied'> {
  const native = getAndroidNativeBridge();
  if (native && typeof native.shareWhatsApp === 'function') {
    const res = native.shareWhatsApp(title, receiptText);
    if (res === 'shared') return 'shared';
    if (res === 'copied') return 'copied';
  }

  if (typeof navigator !== 'undefined' && 'share' in navigator) {
    try {
      await navigator.share({ title, text: receiptText });
      return 'shared';
    } catch {
      // User dismissed or unsupported, fall back below
    }
  }

  if (native && typeof native.copyText === 'function') {
    native.copyText(receiptText);
    return 'copied';
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(receiptText);
      return 'copied';
    } catch {
      // Fall through to WhatsApp web URL
    }
  }

  if (typeof window !== 'undefined') {
    const url = `https://wa.me/?text=${encodeURIComponent(receiptText)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
    return 'shared';
  }
  return 'copied';
}

export interface FnbTicketItem {
  name: string;
  qty: number;
  note?: string;
}

export interface FnbPrintOrderInput {
  storeName: string;
  orderNumber: string;
  orderType: 'DINE_IN' | 'TAKE_AWAY' | 'DELIVERY';
  tableOrGuest?: string;
  items: FnbTicketItem[];
  createdAt?: Date;
}

function formatOrderTypeLabel(t: FnbPrintOrderInput['orderType']): string {
  if (t === 'TAKE_AWAY') return 'TAKE AWAY';
  if (t === 'DELIVERY') return 'DELIVERY';
  return 'DINE-IN';
}

/**
 * Format Tiket Dapur / Barista (tanpa harga, huruf jelas mudah dibaca di dapur/bar).
 */
export function formatKitchenTicketText(input: FnbPrintOrderInput): string {
  const dt = input.createdAt ?? new Date();
  const timeStr = dt.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  const lines: string[] = [
    '================================',
    '      ORDER DAPUR / BARISTA     ',
    '================================',
    `Outlet : ${input.storeName}`,
    `Order  : ${input.orderNumber}  (${timeStr})`,
    `Tipe   : ${formatOrderTypeLabel(input.orderType)}`,
  ];
  if (input.tableOrGuest?.trim()) {
    lines.push(`Meja/Nm: ${input.tableOrGuest.trim()}`);
  }
  lines.push('--------------------------------');
  for (const item of input.items) {
    lines.push(`${item.qty}x ${item.name}`);
    if (item.note?.trim()) {
      lines.push(`   * ${item.note.trim()}`);
    }
  }
  lines.push('================================');
  return lines.join('\n');
}

export async function printKitchenTicket(
  input: FnbPrintOrderInput,
  printerName?: string,
  paperWidth: 58 | 80 = 58,
): Promise<{ mode: 'thermal' | 'android-print' | 'browser' }> {
  const text = formatKitchenTicketText(input);
  return printThermalText(text, printerName, paperWidth, `Order Dapur ${input.orderNumber}`);
}

export interface CupStickerLabel {
  index: number;
  total: number;
  outlet: string;
  orderNumber: string;
  orderTypeLabel: string;
  tableOrGuest: string;
  menuName: string;
  note: string;
  timeStr: string;
}

/**
 * Memecah setiap item berdasarkan qty menjadi Stiker Order Gelas individual (1/N, 2/N, ..., N/N).
 */
export function buildCupStickerLabels(input: FnbPrintOrderInput): CupStickerLabel[] {
  const dt = input.createdAt ?? new Date();
  const timeStr = dt.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  const typeLbl = formatOrderTypeLabel(input.orderType);
  const expanded: Array<{ menuName: string; note: string }> = [];

  for (const item of input.items) {
    const count = Math.max(1, Math.round(item.qty));
    for (let i = 0; i < count; i += 1) {
      expanded.push({ menuName: item.name, note: item.note?.trim() || '' });
    }
  }

  const total = expanded.length;
  return expanded.map((entry, idx) => ({
    index: idx + 1,
    total,
    outlet: input.storeName,
    orderNumber: input.orderNumber,
    orderTypeLabel: typeLbl,
    tableOrGuest: input.tableOrGuest?.trim() || '',
    menuName: entry.menuName,
    note: entry.note,
    timeStr,
  }));
}

export async function printCupStickerLabels(
  input: FnbPrintOrderInput,
  stickerSize: '40x30' | '50x30' | '58mm' = '50x30',
  printerName?: string,
): Promise<{ mode: 'thermal' | 'android-print' | 'browser'; count: number }> {
  const labels = buildCupStickerLabels(input);
  if (labels.length === 0) return { mode: 'browser', count: 0 };

  const textPayload = labels
    .map((lb) =>
      [
        `${lb.outlet}  [${lb.index}/${lb.total}]`,
        `${lb.orderNumber} • ${lb.orderTypeLabel}`,
        lb.tableOrGuest ? `Meja/Nm: ${lb.tableOrGuest}` : null,
        '------------------------',
        lb.menuName.toUpperCase(),
        lb.note ? `>> ${lb.note}` : null,
        `Jam: ${lb.timeStr}`,
        '========================',
      ]
        .filter(Boolean)
        .join('\n'),
    )
    .join('\n\n');

  const pageWidthMm = stickerSize === '40x30' ? 40 : stickerSize === '50x30' ? 50 : 58;
  const pageHeightCss = stickerSize === '58mm' ? 'auto' : '30mm';
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const html = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>Stiker Gelas ${esc(input.orderNumber)}</title>
  <style>
    @page { size: ${pageWidthMm}mm ${pageHeightCss}; margin: 0; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 0; font-family: Arial, sans-serif; color: #000; background: #fff; }
    .sticker {
      width: ${pageWidthMm}mm;
      min-height: ${stickerSize === '58mm' ? '26mm' : '29mm'};
      padding: 1.8mm 2.2mm;
      border-bottom: 1px dashed #999;
      page-break-after: always;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .top { display: flex; justify-content: space-between; font-size: 7.5pt; font-weight: 700; }
    .meta { font-size: 7pt; color: #222; margin-top: 0.5mm; }
    .menu { font-size: 9.5pt; font-weight: 900; line-height: 1.15; margin: 1mm 0; }
    .note { font-size: 7.5pt; font-weight: 700; line-height: 1.15; }
    .foot { display: flex; justify-content: space-between; font-size: 6.8pt; margin-top: 1mm; border-top: 1px solid #000; padding-top: 0.6mm; }
  </style>
</head>
<body>
${labels
  .map(
    (lb) => `<div class="sticker">
  <div>
    <div class="top"><span>${esc(lb.outlet)}</span><span>${lb.index}/${lb.total}</span></div>
    <div class="meta">${esc(lb.orderNumber)} &bull; ${esc(lb.orderTypeLabel)}</div>
    <div class="menu">${esc(lb.menuName)}</div>
    ${lb.note ? `<div class="note">* ${esc(lb.note)}</div>` : ''}
  </div>
  <div class="foot"><span>${esc(lb.tableOrGuest || '-')}</span><span>${esc(lb.timeStr)}</span></div>
</div>`,
  )
  .join('\n')}
</body>
</html>`;

  const res = await printThermalText(
    textPayload,
    printerName,
    58,
    `Stiker Gelas ${input.orderNumber}`,
    html,
  );
  return { mode: res.mode, count: labels.length };
}
