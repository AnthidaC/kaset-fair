import fs from 'node:fs';
import path from 'node:path';
import {
  getApiSettingsSnapshot,
  getConfig,
  getPortableSettingsSnapshot,
  saveSettings,
  type SettingsUpdatePayload,
} from './config.js';
import { tracePngToLightBurnSvg, type ExportSvgParams } from './exportService.js';
import { resolveDataPath } from './runtimePaths.js';

export type OrderStatus = 'pending' | 'lasering' | 'nfc' | 'done' | 'cancelled';
export type PaymentStatus = 'unpaid' | 'transfer' | 'cash';
export type DeliveryMethod = 'pickup' | 'shipping';

export interface NfcLinkItem {
  label: string;
  url: string;
}

export interface OrderDesignVariant {
  id: string;
  label: string;
  copies: number;
  woodShape: string;
  styleType: string;
  engravedText: string;
  thumbnailDataUrl?: string;
  hasDesignFile: boolean;
  hasSvgFile: boolean;
  rawFileCount?: number;
  updatedAt: string;
}

export interface OrderItem {
  id: string;
  queueNo: string;
  createdAt: string;
  updatedAt: string;
  source?: 'admin' | 'customer';
  productCategory?: 'keychain' | 'coaster';
  customerName: string;
  contact: string;
  woodShape: string;
  styleType: string;
  engravedText: string;
  hasNfc: boolean;
  nfcLink: string;
  nfcLinks?: NfcLinkItem[];
  quantity: number;
  unitPrice: number;
  unitCost: number;
  totalPrice: number;
  totalCost: number;
  profit: number;
  paymentStatus: PaymentStatus;
  status: OrderStatus;
  notes: string;
  deliveryMethod?: DeliveryMethod;
  shippingFee?: number;
  shippingAddress?: string;
  hasPaymentSlip?: boolean;
  orderGroup?: string;
  thumbnailDataUrl?: string;
  hasDesignFile?: boolean;
  hasSvgFile?: boolean;
  rawFileCount?: number;
  designs?: OrderDesignVariant[];
  driveFolderUrl?: string;
  driveRawFolderUrl?: string;
  driveMockupUrl?: string;
  driveSvgUrl?: string;
  sheetSynced: boolean;
  syncError?: string;
}

export interface SaveOrderDesignInput {
  designId?: string;
  label?: string;
  copies?: number;
  woodShape?: string;
  styleType?: string;
  engravedText?: string;
  thumbnailDataUrl?: string;
  mockupDataUrl?: string;
  designSnapshot: { wood: unknown; layers: unknown[] };
  laserSvgParams?: ExportSvgParams;
  rawImages?: RawOrderImageInput[];
}

export interface OrderSummary {
  totalOrders: number;
  activeQueueCount: number;
  doneCount: number;
  totalUnits: number;
  totalRevenue: number;
  totalCost: number;
  totalProfit: number;
  paidRevenue: number;
}

export interface RawOrderImageInput {
  role: 'main' | 'secondary' | 'signature';
  label?: string;
  dataUrl: string;
}

export interface CreateOrderInput {
  source?: 'admin' | 'customer';
  productCategory?: 'keychain' | 'coaster';
  customerName: string;
  contact?: string;
  woodShape: string;
  styleType: string;
  engravedText?: string;
  hasNfc: boolean;
  nfcLink?: string;
  nfcLinks?: NfcLinkItem[];
  quantity: number;
  unitPrice: number;
  unitCost: number;
  paymentStatus: PaymentStatus;
  status?: OrderStatus;
  notes?: string;
  deliveryMethod?: DeliveryMethod;
  shippingFee?: number;
  shippingAddress?: string;
  orderGroup?: string;
  paymentSlipDataUrl?: string;
  thumbnailDataUrl?: string;
  designSnapshot?: { wood: unknown; layers: unknown[] };
  mockupDataUrl?: string;
  laserSvgParams?: ExportSvgParams;
  rawImages?: RawOrderImageInput[];
}

const ORDERS_PATH = resolveDataPath(['server', 'orders.json'], ['orders.json']);
const ORDER_DESIGNS_DIR = resolveDataPath(['server', 'order-designs'], ['order-designs']);

const STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'รอทำ',
  lasering: 'กำลังยิงเลเซอร์',
  nfc: 'รอเขียน NFC',
  done: 'เสร็จแล้ว',
  cancelled: 'ยกเลิก',
};

const PAYMENT_LABELS: Record<PaymentStatus, string> = {
  unpaid: 'ยังไม่จ่าย',
  transfer: 'โอน/QR แล้ว',
  cash: 'เงินสดแล้ว',
};

function readOrdersFile(): OrderItem[] {
  try {
    if (!fs.existsSync(ORDERS_PATH)) return [];
    const raw = fs.readFileSync(ORDERS_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OrderItem[]) : [];
  } catch {
    return [];
  }
}

function writeOrdersFile(orders: OrderItem[]): void {
  fs.mkdirSync(path.dirname(ORDERS_PATH), { recursive: true });
  fs.writeFileSync(ORDERS_PATH, JSON.stringify(orders, null, 2), 'utf8');
}

function nextQueueNo(orders: OrderItem[]): string {
  let maxNum = 0;
  for (const o of orders) {
    const m = o.queueNo.match(/(\d+)$/);
    if (m) {
      maxNum = Math.max(maxNum, Number(m[1]));
    }
  }
  return `Q${String(maxNum + 1).padStart(3, '0')}`;
}

export function peekNextQueueNo(): string {
  return nextQueueNo(readOrdersFile());
}

interface DriveAssetPayload {
  fileName: string;
  mimeType: string;
  base64: string;
}

interface RawManifestEntry {
  fileName: string;
  mimeType: string;
  role: string;
  label?: string;
}

export function sanitizeCustomerFilePart(input: string): string {
  const cleaned = input
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^\u0E00-\u0E7Fa-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return cleaned || 'customer';
}

function parseDataUrl(dataUrl: string): { mimeType: string; ext: string; buffer: Buffer } | null {
  const match = String(dataUrl || '').match(/^data:(image\/(png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) return null;
  const rawSubtype = match[2].toLowerCase();
  const ext = rawSubtype === 'jpeg' || rawSubtype === 'jpg' ? 'jpg' : rawSubtype;
  const mimeType = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
  return {
    mimeType,
    ext,
    buffer: Buffer.from(match[3], 'base64'),
  };
}

function toSheetRowObject(order: OrderItem, includeDrivePayloads = false) {
  let mockupBase64 = '';
  let svgContent = '';
  const rawFiles: DriveAssetPayload[] = [];
  const customFiles: DriveAssetPayload[] = [];
  const cfg = getConfig();
  const safePrefix = `${order.queueNo}_${sanitizeCustomerFilePart(order.customerName)}`;

  if (includeDrivePayloads) {
    try {
      const dir = safeOrderDir(order.id);
      const customDir = path.join(dir, '02_custom');
      const rawDir = path.join(dir, '01_raw');

      const previewPath = [
        path.join(customDir, `${safePrefix}_custom_preview.png`),
        path.join(customDir, `${safePrefix}_d01_custom_preview.png`),
        path.join(dir, 'mockup.png'),
      ].find((p) => fs.existsSync(p));
      if (previewPath) {
        mockupBase64 = fs.readFileSync(previewPath).toString('base64');
      }

      const svgPath = [
        path.join(customDir, `${safePrefix}_custom_lightburn.svg`),
        path.join(customDir, `${safePrefix}_d01_custom_lightburn.svg`),
        path.join(dir, 'laser.svg'),
      ].find((p) => fs.existsSync(p));
      if (svgPath) {
        svgContent = fs.readFileSync(svgPath, 'utf8');
      }

      if (fs.existsSync(customDir)) {
        const customEntries = fs.readdirSync(customDir).sort();
        for (const fileName of customEntries) {
          const fullPath = path.join(customDir, fileName);
          if (!fs.statSync(fullPath).isFile()) continue;
          let mimeType = 'application/octet-stream';
          if (fileName.endsWith('.png')) mimeType = 'image/png';
          else if (fileName.endsWith('.jpg') || fileName.endsWith('.jpeg')) mimeType = 'image/jpeg';
          else if (fileName.endsWith('.webp')) mimeType = 'image/webp';
          else if (fileName.endsWith('.svg')) mimeType = 'image/svg+xml';
          else if (fileName.endsWith('.json')) mimeType = 'application/json';
          customFiles.push({
            fileName,
            mimeType,
            base64: fs.readFileSync(fullPath).toString('base64'),
          });
        }
      } else {
        if (mockupBase64) {
          customFiles.push({
            fileName: `${safePrefix}_custom_preview.png`,
            mimeType: 'image/png',
            base64: mockupBase64,
          });
        }
        const bwPath = path.join(dir, 'laser-bw.png');
        if (fs.existsSync(bwPath)) {
          customFiles.push({
            fileName: `${safePrefix}_custom_laser_bw.png`,
            mimeType: 'image/png',
            base64: fs.readFileSync(bwPath).toString('base64'),
          });
        }
        if (svgContent) {
          customFiles.push({
            fileName: `${safePrefix}_custom_lightburn.svg`,
            mimeType: 'image/svg+xml',
            base64: Buffer.from(svgContent, 'utf8').toString('base64'),
          });
        }
        const designPath = path.join(dir, 'design.json');
        if (fs.existsSync(designPath)) {
          customFiles.push({
            fileName: `${safePrefix}_design.json`,
            mimeType: 'application/json',
            base64: fs.readFileSync(designPath).toString('base64'),
          });
        }
        for (const ext of ['png', 'jpg', 'webp']) {
          const slipPath = path.join(dir, `payment-slip.${ext}`);
          if (fs.existsSync(slipPath)) {
            customFiles.push({
              fileName: `${safePrefix}_payment_slip.${ext}`,
              mimeType: ext === 'jpg' ? 'image/jpeg' : `image/${ext}`,
              base64: fs.readFileSync(slipPath).toString('base64'),
            });
            break;
          }
        }
      }

      const manifestPath = path.join(rawDir, 'manifest.json');
      if (fs.existsSync(manifestPath)) {
        const entries = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as RawManifestEntry[];
        for (const entry of entries) {
          const p = path.join(rawDir, entry.fileName);
          if (fs.existsSync(p)) {
            rawFiles.push({
              fileName: entry.fileName,
              mimeType: entry.mimeType || 'image/png',
              base64: fs.readFileSync(p).toString('base64'),
            });
          }
        }
      }
    } catch {
      // ignore missing design assets
    }
  }

  return {
    queueNo: order.queueNo,
    createdAt: new Date(order.createdAt).toLocaleString('th-TH', { hour12: false }),
    customerName: order.customerName,
    contact: order.contact,
    woodShape: order.woodShape,
    styleType: order.styleType,
    engravedText: order.engravedText,
    hasNfc: order.hasNfc ? 'ใช่ (NFC)' : 'ไม่มี',
    nfcLink: order.nfcLink,
    quantity: order.quantity,
    unitPrice: order.unitPrice,
    totalPrice: order.totalPrice,
    totalCost: order.totalCost,
    profit: order.profit,
    paymentStatus: PAYMENT_LABELS[order.paymentStatus] || order.paymentStatus,
    status: STATUS_LABELS[order.status] || order.status,
    notes: order.notes,
    deliveryMethod: order.deliveryMethod === 'shipping' ? 'ส่งกลับบ้าน' : 'รับที่บูธ',
    shippingFee: order.shippingFee || 0,
    shippingAddress: order.shippingAddress || '',
    ...(includeDrivePayloads
      ? {
          driveRootFolderId: cfg.driveRootFolderId,
          driveRootFolderName: cfg.driveRootFolderName || 'WoodLaser-Orders',
          orderFolderName: safePrefix,
          rawFiles,
          customFiles,
        }
      : {}),
    ...(mockupBase64 ? { mockupBase64 } : {}),
    ...(svgContent ? { svgContent } : {}),
  };
}

export async function postToGoogleSheet(
  webhookUrl: string,
  payload: Record<string, unknown>,
): Promise<{ ok: boolean; message?: string; data?: Record<string, unknown> }> {
  const url = webhookUrl.trim();
  if (!url) {
    return { ok: false, message: 'ยังไม่ได้ใส่ Apps Script Web App URL' };
  }

  try {
    const res = await fetch(url, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
    });

    const text = await res.text();
    if (text.includes('accounts.google.com') || text.trim().startsWith('<!DOCTYPE html')) {
      return {
        ok: false,
        message: 'Google Apps Script ยังไม่ได้เปิดสิทธิ์เป็น "ทุกคน (Anyone)" กรุณา Deploy ใหม่และเลือก Who has access: Anyone',
      };
    }

    if (!res.ok) {
      return { ok: false, message: `Google Sheets ตอบกลับผิดพลาด (${res.status})` };
    }

    try {
      const json = JSON.parse(text) as { ok?: boolean; error?: string; message?: string } & Record<string, unknown>;
      if (json.ok === false) {
        return { ok: false, message: json.error || 'Google Apps Script แจ้งข้อผิดพลาด' };
      }
      return { ok: true, message: json.message, data: json };
    } catch {
      return { ok: true };
    }
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? `เชื่อมต่อ Google Sheets ไม่ได้: ${err.message}` : 'เชื่อมต่อ Google Sheets ไม่ได้',
    };
  }
}

export function computeOrderSummary(orders: OrderItem[]): OrderSummary {
  let activeQueueCount = 0;
  let doneCount = 0;
  let totalUnits = 0;
  let totalRevenue = 0;
  let totalCost = 0;
  let paidRevenue = 0;

  for (const o of orders) {
    if (o.status === 'cancelled') continue;
    if (o.status === 'done') doneCount += 1;
    else activeQueueCount += 1;
    totalUnits += o.quantity;
    totalRevenue += o.totalPrice;
    totalCost += o.totalCost;
    if (o.paymentStatus !== 'unpaid') {
      paidRevenue += o.totalPrice;
    }
  }

  return {
    totalOrders: orders.filter((o) => o.status !== 'cancelled').length,
    activeQueueCount,
    doneCount,
    totalUnits,
    totalRevenue,
    totalCost,
    totalProfit: totalRevenue - totalCost,
    paidRevenue,
  };
}

export function listOrders(): { orders: OrderItem[]; summary: OrderSummary } {
  const orders = readOrdersFile();
  return { orders, summary: computeOrderSummary(orders) };
}

function safeOrderDir(orderId: string): string {
  const cleanId = orderId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!cleanId) throw new Error('รหัสออเดอร์ไม่ถูกต้อง');
  return path.join(ORDER_DESIGNS_DIR, cleanId);
}

function safeDesignId(designId: string): string {
  const clean = String(designId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (!clean) throw new Error('รหัสแบบออกแบบไม่ถูกต้อง');
  return clean;
}

function safeOrderDesignDir(orderId: string, designId: string): string {
  return path.join(safeOrderDir(orderId), 'designs', safeDesignId(designId));
}

function copyIfExists(src: string, dest: string): boolean {
  if (!fs.existsSync(src)) return false;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  return true;
}

function removeIfExists(target: string): void {
  if (fs.existsSync(target)) {
    fs.rmSync(target, { force: true });
  }
}

function ensureLegacyDesignMigrated(order: OrderItem): OrderDesignVariant[] {
  if (Array.isArray(order.designs) && order.designs.length > 0) {
    return order.designs.map((d) => ({ ...d }));
  }
  if (!order.hasDesignFile && !order.hasSvgFile) {
    return [];
  }

  const dir = safeOrderDir(order.id);
  const designId = 'd-primary';
  const variantDir = safeOrderDesignDir(order.id, designId);
  fs.mkdirSync(variantDir, { recursive: true });

  const hasDesign = copyIfExists(path.join(dir, 'design.json'), path.join(variantDir, 'design.json'));
  copyIfExists(path.join(dir, 'mockup.png'), path.join(variantDir, 'mockup.png'));
  copyIfExists(path.join(dir, 'laser-bw.png'), path.join(variantDir, 'laser-bw.png'));
  const hasSvg = copyIfExists(path.join(dir, 'laser.svg'), path.join(variantDir, 'laser.svg'));

  return [
    {
      id: designId,
      label: 'แบบที่ 1',
      copies: Math.max(1, order.quantity || 1),
      woodShape: order.woodShape,
      styleType: order.styleType,
      engravedText: order.engravedText,
      thumbnailDataUrl: order.thumbnailDataUrl,
      hasDesignFile: hasDesign || Boolean(order.hasDesignFile),
      hasSvgFile: hasSvg || Boolean(order.hasSvgFile),
      rawFileCount: order.rawFileCount || 0,
      updatedAt: order.updatedAt || order.createdAt,
    },
  ];
}

function rebuildOrderDesignMirrors(order: OrderItem, designs: OrderDesignVariant[]): void {
  const dir = safeOrderDir(order.id);
  const customDir = path.join(dir, '02_custom');
  const filePrefix = `${order.queueNo}_${sanitizeCustomerFilePart(order.customerName)}`;

  if (fs.existsSync(customDir)) {
    for (const f of fs.readdirSync(customDir)) {
      if (
        f.endsWith('_custom_preview.png') ||
        f.endsWith('_custom_laser_bw.png') ||
        f.endsWith('_custom_lightburn.svg') ||
        f.endsWith('_design.json')
      ) {
        removeIfExists(path.join(customDir, f));
      }
    }
  }

  if (designs.length === 0) {
    removeIfExists(path.join(dir, 'design.json'));
    removeIfExists(path.join(dir, 'mockup.png'));
    removeIfExists(path.join(dir, 'laser-bw.png'));
    removeIfExists(path.join(dir, 'laser.svg'));
    return;
  }

  const primaryDir = safeOrderDesignDir(order.id, designs[0].id);
  if (fs.existsSync(primaryDir)) {
    if (!copyIfExists(path.join(primaryDir, 'design.json'), path.join(dir, 'design.json'))) {
      removeIfExists(path.join(dir, 'design.json'));
    }
    if (!copyIfExists(path.join(primaryDir, 'mockup.png'), path.join(dir, 'mockup.png'))) {
      removeIfExists(path.join(dir, 'mockup.png'));
    }
    if (!copyIfExists(path.join(primaryDir, 'laser-bw.png'), path.join(dir, 'laser-bw.png'))) {
      removeIfExists(path.join(dir, 'laser-bw.png'));
    }
    if (!copyIfExists(path.join(primaryDir, 'laser.svg'), path.join(dir, 'laser.svg'))) {
      removeIfExists(path.join(dir, 'laser.svg'));
    }
  }

  fs.mkdirSync(customDir, { recursive: true });
  for (let i = 0; i < designs.length; i++) {
    const d = designs[i];
    const vDir = safeOrderDesignDir(order.id, d.id);
    const prefix =
      designs.length === 1 ? filePrefix : `${filePrefix}_d${String(i + 1).padStart(2, '0')}`;
    copyIfExists(path.join(vDir, 'design.json'), path.join(customDir, `${prefix}_design.json`));
    copyIfExists(path.join(vDir, 'mockup.png'), path.join(customDir, `${prefix}_custom_preview.png`));
    copyIfExists(path.join(vDir, 'laser-bw.png'), path.join(customDir, `${prefix}_custom_laser_bw.png`));
    copyIfExists(path.join(vDir, 'laser.svg'), path.join(customDir, `${prefix}_custom_lightburn.svg`));
  }
}

export function getOrderDesignJson(orderId: string, designId?: string): { wood: unknown; layers: unknown[] } {
  const dir = safeOrderDir(orderId);
  const candidates: string[] = [];
  if (designId) {
    candidates.push(path.join(safeOrderDesignDir(orderId, designId), 'design.json'));
  }
  candidates.push(path.join(dir, 'design.json'));

  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) {
    throw new Error('ไม่พบไฟล์ออกแบบของออเดอร์นี้');
  }
  return JSON.parse(fs.readFileSync(found, 'utf8')) as { wood: unknown; layers: unknown[] };
}

export function getOrderSvgFile(orderId: string, designId?: string): { path: string; filename: string } {
  const orders = readOrdersFile();
  const order = orders.find((o) => o.id === orderId);
  const dir = safeOrderDir(orderId);
  const candidates: string[] = [];
  if (designId) {
    candidates.push(path.join(safeOrderDesignDir(orderId, designId), 'laser.svg'));
  }
  candidates.push(path.join(dir, 'laser.svg'));

  const svgPath = candidates.find((p) => fs.existsSync(p));
  if (!svgPath) {
    throw new Error('ไม่พบไฟล์ SVG ของออเดอร์นี้');
  }
  const cleanName = (order?.customerName || 'customer').replace(/[\\/:*?"<>|\s]+/g, '-');
  let suffix = '';
  if (designId && order?.designs && order.designs.length > 1) {
    const idx = order.designs.findIndex((d) => d.id === designId);
    if (idx !== -1) {
      suffix = `-d${idx + 1}`;
    }
  }
  return {
    path: svgPath,
    filename: `${order?.queueNo || 'order'}-${cleanName}${suffix}.svg`,
  };
}

export function getOrderMockupFile(orderId: string, designId?: string): string {
  const dir = safeOrderDir(orderId);
  const candidates: string[] = [];
  if (designId) {
    candidates.push(path.join(safeOrderDesignDir(orderId, designId), 'mockup.png'));
  }
  candidates.push(path.join(dir, 'mockup.png'));

  const mockupPath = candidates.find((p) => fs.existsSync(p));
  if (!mockupPath) {
    throw new Error('ไม่พบภาพพรีวิวของออเดอร์นี้');
  }
  return mockupPath;
}

export function getOrderPaymentSlipFile(orderId: string): string {
  const dir = safeOrderDir(orderId);
  for (const ext of ['png', 'jpg', 'webp']) {
    const p = path.join(dir, `payment-slip.${ext}`);
    if (fs.existsSync(p)) return p;
  }
  throw new Error('ไม่พบภาพสลิปโอนเงินของออเดอร์นี้');
}

export function getOrderLaserBwFile(orderId: string, designId?: string): string {
  const dir = safeOrderDir(orderId);
  if (designId) {
    const vDir = safeOrderDesignDir(orderId, designId);
    const vBw = path.join(vDir, 'laser-bw.png');
    if (fs.existsSync(vBw)) return vBw;
    const vMockup = path.join(vDir, 'mockup.png');
    if (fs.existsSync(vMockup)) return vMockup;
  }

  const bwPath = path.join(dir, 'laser-bw.png');
  if (fs.existsSync(bwPath)) return bwPath;

  const customDir = path.join(dir, '02_custom');
  if (fs.existsSync(customDir)) {
    const bwCustom = fs.readdirSync(customDir).find((f) => f.endsWith('_custom_laser_bw.png'));
    if (bwCustom) return path.join(customDir, bwCustom);
  }

  const mockupPath = path.join(dir, 'mockup.png');
  if (fs.existsSync(mockupPath)) return mockupPath;

  throw new Error('ไม่พบภาพลายเส้นสำหรับยิงเลเซอร์ของออเดอร์นี้');
}

function sanitizeNfcLinks(
  links?: NfcLinkItem[],
  fallbackSingle?: string,
): { nfcLinks: NfcLinkItem[]; nfcLinkSummary: string } {
  const cleaned: NfcLinkItem[] = [];
  if (Array.isArray(links)) {
    for (const item of links) {
      if (!item || typeof item.url !== 'string') continue;
      const url = item.url.trim();
      if (!url) continue;
      cleaned.push({
        label: typeof item.label === 'string' ? item.label.trim().slice(0, 30) : '',
        url: url.slice(0, 500),
      });
      if (cleaned.length >= 10) break;
    }
  }
  if (cleaned.length === 0 && typeof fallbackSingle === 'string' && fallbackSingle.trim()) {
    cleaned.push({ label: '', url: fallbackSingle.trim().slice(0, 500) });
  }
  const summary =
    cleaned.length === 0
      ? ''
      : cleaned.length === 1 && !cleaned[0].label
        ? cleaned[0].url
        : cleaned.map((l) => (l.label ? `${l.label}: ${l.url}` : l.url)).join(' | ');
  return { nfcLinks: cleaned, nfcLinkSummary: summary };
}

export async function createOrder(input: CreateOrderInput): Promise<{ order: OrderItem; summary: OrderSummary }> {
  const orders = readOrdersFile();
  const now = new Date().toISOString();
  const quantity = Math.max(1, Math.round(Number(input.quantity) || 1));
  const unitPrice = Math.max(0, Number(input.unitPrice) || 0);
  const unitCost = Math.max(0, Number(input.unitCost) || 0);
  const deliveryMethod: DeliveryMethod = input.deliveryMethod === 'shipping' ? 'shipping' : 'pickup';
  const shippingFee = deliveryMethod === 'shipping' ? Math.max(0, Number(input.shippingFee) || 0) : 0;
  const shippingAddress = deliveryMethod === 'shipping' ? (input.shippingAddress || '').trim() : '';
  const totalPrice = Number((quantity * unitPrice + shippingFee).toFixed(2));
  const totalCost = Number((quantity * unitCost).toFixed(2));
  const profit = Number((quantity * unitPrice - totalCost).toFixed(2));
  const id = `ord-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const queueNo = nextQueueNo(orders);
  const customerName = (input.customerName || '').trim() || 'ลูกค้าหน้าร้าน';
  const filePrefix = `${queueNo}_${sanitizeCustomerFilePart(customerName)}`;

  let hasDesignFile = false;
  let hasSvgFile = false;
  let hasPaymentSlip = false;
  let rawFileCount = 0;

  const parsedSlip = input.paymentSlipDataUrl ? parseDataUrl(input.paymentSlipDataUrl) : null;

  const uniqueRawImages: RawOrderImageInput[] = [];
  if (Array.isArray(input.rawImages)) {
    const seen = new Set<string>();
    for (const item of input.rawImages) {
      if (!item || typeof item.dataUrl !== 'string' || !item.dataUrl.startsWith('data:image/')) continue;
      if (seen.has(item.dataUrl)) continue;
      seen.add(item.dataUrl);
      uniqueRawImages.push(item);
      if (uniqueRawImages.length >= 6) break;
    }
  }

  const woodShape = (input.woodShape || '').trim() || 'สี่เหลี่ยมมุมมน';
  const styleType = (input.styleType || '').trim() || 'การ์ตูน AI';
  const engravedText = (input.engravedText || '').trim();
  const initialDesignId = 'd-1';
  let initialDesigns: OrderDesignVariant[] | undefined;

  if (input.designSnapshot || input.mockupDataUrl || input.laserSvgParams || uniqueRawImages.length > 0 || parsedSlip) {
    const dir = safeOrderDir(id);
    fs.mkdirSync(dir, { recursive: true });

    const hasCustomAssets = Boolean(input.designSnapshot || input.mockupDataUrl || input.laserSvgParams || parsedSlip);
    const customDir = path.join(dir, '02_custom');
    if (hasCustomAssets) {
      fs.mkdirSync(customDir, { recursive: true });
    }

    const hasDesignAssets = Boolean(input.designSnapshot || input.mockupDataUrl || input.laserSvgParams);
    const variantDir = hasDesignAssets ? safeOrderDesignDir(id, initialDesignId) : '';
    if (variantDir) {
      fs.mkdirSync(variantDir, { recursive: true });
    }

    if (parsedSlip) {
      fs.writeFileSync(path.join(dir, `payment-slip.${parsedSlip.ext}`), parsedSlip.buffer);
      fs.writeFileSync(path.join(customDir, `${filePrefix}_payment_slip.${parsedSlip.ext}`), parsedSlip.buffer);
      hasPaymentSlip = true;
    }

    if (input.designSnapshot) {
      const jsonStr = JSON.stringify(input.designSnapshot);
      fs.writeFileSync(path.join(dir, 'design.json'), jsonStr, 'utf8');
      fs.writeFileSync(path.join(customDir, `${filePrefix}_design.json`), jsonStr, 'utf8');
      if (variantDir) {
        fs.writeFileSync(path.join(variantDir, 'design.json'), jsonStr, 'utf8');
      }
      hasDesignFile = true;
    }
    if (input.mockupDataUrl) {
      const cleanPng = input.mockupDataUrl.replace(/^data:image\/\w+;base64,/, '');
      const buf = Buffer.from(cleanPng, 'base64');
      fs.writeFileSync(path.join(dir, 'mockup.png'), buf);
      fs.writeFileSync(path.join(customDir, `${filePrefix}_custom_preview.png`), buf);
      if (variantDir) {
        fs.writeFileSync(path.join(variantDir, 'mockup.png'), buf);
      }
    }
    if (input.laserSvgParams) {
      if (input.laserSvgParams.pngBase64) {
        const cleanBw = input.laserSvgParams.pngBase64.replace(/^data:image\/\w+;base64,/, '');
        const bwBuf = Buffer.from(cleanBw, 'base64');
        fs.writeFileSync(path.join(dir, 'laser-bw.png'), bwBuf);
        fs.writeFileSync(path.join(customDir, `${filePrefix}_custom_laser_bw.png`), bwBuf);
        if (variantDir) {
          fs.writeFileSync(path.join(variantDir, 'laser-bw.png'), bwBuf);
        }
      }
      const svg = await tracePngToLightBurnSvg(input.laserSvgParams);
      fs.writeFileSync(path.join(dir, 'laser.svg'), svg, 'utf8');
      fs.writeFileSync(path.join(customDir, `${filePrefix}_custom_lightburn.svg`), svg, 'utf8');
      if (variantDir) {
        fs.writeFileSync(path.join(variantDir, 'laser.svg'), svg, 'utf8');
      }
      hasSvgFile = true;
    }

    if (uniqueRawImages.length > 0) {
      const rawDir = path.join(dir, '01_raw');
      fs.mkdirSync(rawDir, { recursive: true });
      const manifest: RawManifestEntry[] = [];
      let idx = 0;
      for (const rawImg of uniqueRawImages) {
        const parsed = parseDataUrl(rawImg.dataUrl);
        if (!parsed) continue;
        idx += 1;
        const roleSlug = rawImg.role === 'signature' ? 'signature' : rawImg.role === 'secondary' ? 'secondary' : 'main';
        const labelSlug = rawImg.label ? sanitizeCustomerFilePart(rawImg.label).slice(0, 20) : '';
        const fileName = `${filePrefix}_raw_${String(idx).padStart(2, '0')}_${roleSlug}${labelSlug && labelSlug !== roleSlug ? `_${labelSlug}` : ''}.${parsed.ext}`;
        fs.writeFileSync(path.join(rawDir, fileName), parsed.buffer);
        manifest.push({
          fileName,
          mimeType: parsed.mimeType,
          role: roleSlug,
          label: rawImg.label,
        });
      }
      if (manifest.length > 0) {
        fs.writeFileSync(path.join(rawDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
        rawFileCount = manifest.length;
      }
    }

    if (hasDesignAssets) {
      initialDesigns = [
        {
          id: initialDesignId,
          label: 'แบบที่ 1',
          copies: quantity,
          woodShape,
          styleType,
          engravedText,
          thumbnailDataUrl: input.thumbnailDataUrl,
          hasDesignFile,
          hasSvgFile,
          rawFileCount,
          updatedAt: now,
        },
      ];
    }
  }

  const hasNfc = Boolean(input.hasNfc);
  const { nfcLinks, nfcLinkSummary } = hasNfc
    ? sanitizeNfcLinks(input.nfcLinks, input.nfcLink)
    : { nfcLinks: [], nfcLinkSummary: '' };

  const order: OrderItem = {
    id,
    queueNo,
    createdAt: now,
    updatedAt: now,
    source: input.source ?? 'admin',
    productCategory: input.productCategory ?? 'keychain',
    customerName,
    contact: (input.contact || '').trim(),
    woodShape,
    styleType,
    engravedText,
    hasNfc,
    nfcLink: nfcLinkSummary,
    nfcLinks,
    quantity,
    unitPrice,
    unitCost,
    totalPrice,
    totalCost,
    profit,
    paymentStatus: input.paymentStatus || 'unpaid',
    status: input.status || 'pending',
    notes: (input.notes || '').trim(),
    deliveryMethod,
    shippingFee,
    shippingAddress,
    orderGroup: input.orderGroup,
    hasPaymentSlip,
    thumbnailDataUrl: input.thumbnailDataUrl,
    hasDesignFile,
    hasSvgFile,
    rawFileCount,
    ...(initialDesigns ? { designs: initialDesigns } : {}),
    sheetSynced: false,
  };

  const cfg = getConfig();
  if (cfg.sheetWebhookUrl) {
    const syncRes = await postToGoogleSheet(cfg.sheetWebhookUrl, {
      action: 'upsert',
      order: toSheetRowObject(order, cfg.saveFilesToDrive),
    });
    order.sheetSynced = syncRes.ok;
    if (!syncRes.ok) {
      order.syncError = syncRes.message;
    } else if (syncRes.data) {
      if (typeof syncRes.data.driveFolderUrl === 'string' && syncRes.data.driveFolderUrl) {
        order.driveFolderUrl = syncRes.data.driveFolderUrl;
      }
      if (typeof syncRes.data.rawFolderUrl === 'string' && syncRes.data.rawFolderUrl) {
        order.driveRawFolderUrl = syncRes.data.rawFolderUrl;
      }
      if (typeof syncRes.data.mockupUrl === 'string' && syncRes.data.mockupUrl) {
        order.driveMockupUrl = syncRes.data.mockupUrl;
      }
      if (typeof syncRes.data.svgUrl === 'string' && syncRes.data.svgUrl) {
        order.driveSvgUrl = syncRes.data.svgUrl;
      }
    }
  }

  const next = [order, ...orders];
  writeOrdersFile(next);
  return { order, summary: computeOrderSummary(next) };
}

export async function createOrdersBatch(
  inputs: CreateOrderInput[],
): Promise<{ created: OrderItem[]; orders: OrderItem[]; summary: OrderSummary }> {
  if (!Array.isArray(inputs) || inputs.length === 0) {
    throw new Error('กรุณาเพิ่มรายการสินค้าอย่างน้อย 1 รายการ');
  }
  const items = inputs.slice(0, 20);
  const leadQueueNo = items.length > 1 ? peekNextQueueNo() : '';
  const created: OrderItem[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const orderGroup =
      items.length > 1 ? `${leadQueueNo} (${i + 1}/${items.length})` : item.orderGroup;
    const { order } = await createOrder({
      ...item,
      orderGroup,
    });
    created.push(order);
  }
  const latest = listOrders();
  return {
    created,
    orders: latest.orders,
    summary: latest.summary,
  };
}

function summarizeOrderDesigns(
  current: OrderItem,
  designs: OrderDesignVariant[],
  rawFileCount: number,
  now: string,
): OrderItem {
  const uniqueNonEmpty = (vals: Array<string | undefined>): string => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const v of vals) {
      const trimmed = (v || '').trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      out.push(trimmed);
    }
    return out.join(' / ');
  };

  const nextWoodShape = uniqueNonEmpty(designs.map((d) => d.woodShape)) || current.woodShape;
  const nextStyleType = uniqueNonEmpty(designs.map((d) => d.styleType)) || current.styleType;
  const nextEngravedText = uniqueNonEmpty(designs.map((d) => d.engravedText));

  return {
    ...current,
    woodShape: nextWoodShape,
    styleType: nextStyleType,
    engravedText: designs.length > 0 ? nextEngravedText : current.engravedText,
    thumbnailDataUrl: designs[0]?.thumbnailDataUrl ?? undefined,
    hasDesignFile: designs.some((d) => d.hasDesignFile),
    hasSvgFile: designs.some((d) => d.hasSvgFile),
    rawFileCount,
    designs,
    updatedAt: now,
  };
}

async function syncUpdatedOrderToSheet(updated: OrderItem, includeDrivePayloads: boolean): Promise<void> {
  const cfg = getConfig();
  if (!cfg.sheetWebhookUrl) return;
  const syncRes = await postToGoogleSheet(cfg.sheetWebhookUrl, {
    action: 'upsert',
    order: toSheetRowObject(updated, includeDrivePayloads && cfg.saveFilesToDrive),
  });
  updated.sheetSynced = syncRes.ok;
  updated.syncError = syncRes.ok ? undefined : syncRes.message;
  if (syncRes.ok && syncRes.data) {
    if (typeof syncRes.data.driveFolderUrl === 'string' && syncRes.data.driveFolderUrl) {
      updated.driveFolderUrl = syncRes.data.driveFolderUrl;
    }
    if (typeof syncRes.data.rawFolderUrl === 'string' && syncRes.data.rawFolderUrl) {
      updated.driveRawFolderUrl = syncRes.data.rawFolderUrl;
    }
    if (typeof syncRes.data.mockupUrl === 'string' && syncRes.data.mockupUrl) {
      updated.driveMockupUrl = syncRes.data.mockupUrl;
    }
    if (typeof syncRes.data.svgUrl === 'string' && syncRes.data.svgUrl) {
      updated.driveSvgUrl = syncRes.data.svgUrl;
    }
  }
}

export async function saveOrderDesign(
  orderId: string,
  input: SaveOrderDesignInput,
): Promise<{ order: OrderItem; design: OrderDesignVariant; summary: OrderSummary }> {
  const orders = readOrdersFile();
  const idx = orders.findIndex((o) => o.id === orderId);
  if (idx === -1) {
    throw new Error('ไม่พบรายการออเดอร์นี้');
  }
  if (!input?.designSnapshot) {
    throw new Error('ไม่พบข้อมูลแบบออกแบบสำหรับบันทึก');
  }

  const current = orders[idx];
  const now = new Date().toISOString();
  const existingDesigns = ensureLegacyDesignMigrated(current);
  const existingIndex = input.designId
    ? existingDesigns.findIndex((d) => d.id === input.designId)
    : -1;

  const designId =
    existingIndex !== -1
      ? existingDesigns[existingIndex].id
      : input.designId
        ? safeDesignId(input.designId)
        : `d-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;

  const dir = safeOrderDir(current.id);
  const variantDir = safeOrderDesignDir(current.id, designId);
  fs.mkdirSync(variantDir, { recursive: true });

  const jsonStr = JSON.stringify(input.designSnapshot);
  fs.writeFileSync(path.join(variantDir, 'design.json'), jsonStr, 'utf8');

  if (input.mockupDataUrl) {
    const cleanPng = input.mockupDataUrl.replace(/^data:image\/\w+;base64,/, '');
    fs.writeFileSync(path.join(variantDir, 'mockup.png'), Buffer.from(cleanPng, 'base64'));
  }

  let hasSvgFile = existingIndex !== -1 ? existingDesigns[existingIndex].hasSvgFile : false;
  if (input.laserSvgParams) {
    if (input.laserSvgParams.pngBase64) {
      const cleanBw = input.laserSvgParams.pngBase64.replace(/^data:image\/\w+;base64,/, '');
      fs.writeFileSync(path.join(variantDir, 'laser-bw.png'), Buffer.from(cleanBw, 'base64'));
    }
    const svg = await tracePngToLightBurnSvg(input.laserSvgParams);
    fs.writeFileSync(path.join(variantDir, 'laser.svg'), svg, 'utf8');
    hasSvgFile = true;
  }

  let rawFileCount = current.rawFileCount || 0;
  let variantRawCount = 0;
  if (Array.isArray(input.rawImages) && input.rawImages.length > 0) {
    const rawDir = path.join(dir, '01_raw');
    fs.mkdirSync(rawDir, { recursive: true });
    const manifestPath = path.join(rawDir, 'manifest.json');
    let manifest: RawManifestEntry[] = [];
    if (fs.existsSync(manifestPath)) {
      try {
        const parsedManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        if (Array.isArray(parsedManifest)) manifest = parsedManifest as RawManifestEntry[];
      } catch {
        manifest = [];
      }
    }

    const existingBufferSet = new Set<string>();
    for (const entry of manifest) {
      const p = path.join(rawDir, entry.fileName);
      if (fs.existsSync(p)) {
        existingBufferSet.add(fs.readFileSync(p).toString('base64'));
      }
    }

    const filePrefix = `${current.queueNo}_${sanitizeCustomerFilePart(current.customerName)}`;
    let nextSeq = manifest.length;
    const seenInput = new Set<string>();
    for (const rawImg of input.rawImages) {
      if (!rawImg || typeof rawImg.dataUrl !== 'string' || !rawImg.dataUrl.startsWith('data:image/')) continue;
      if (seenInput.has(rawImg.dataUrl)) continue;
      seenInput.add(rawImg.dataUrl);
      const parsed = parseDataUrl(rawImg.dataUrl);
      if (!parsed) continue;
      variantRawCount += 1;
      const b64 = parsed.buffer.toString('base64');
      if (existingBufferSet.has(b64)) continue;
      existingBufferSet.add(b64);
      nextSeq += 1;
      const roleSlug = rawImg.role === 'signature' ? 'signature' : rawImg.role === 'secondary' ? 'secondary' : 'main';
      const labelSlug = rawImg.label ? sanitizeCustomerFilePart(rawImg.label).slice(0, 20) : '';
      const fileName = `${filePrefix}_raw_${String(nextSeq).padStart(2, '0')}_${roleSlug}${labelSlug && labelSlug !== roleSlug ? `_${labelSlug}` : ''}.${parsed.ext}`;
      fs.writeFileSync(path.join(rawDir, fileName), parsed.buffer);
      manifest.push({
        fileName,
        mimeType: parsed.mimeType,
        role: roleSlug,
        label: rawImg.label,
      });
    }

    if (manifest.length > 0) {
      fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
      rawFileCount = manifest.length;
    }
  }

  const prevVariant = existingIndex !== -1 ? existingDesigns[existingIndex] : undefined;
  const savedVariant: OrderDesignVariant = {
    id: designId,
    label:
      (input.label || '').trim() ||
      prevVariant?.label ||
      `แบบที่ ${existingDesigns.length + 1}`,
    copies: Math.max(1, Math.round(Number(input.copies) || prevVariant?.copies || 1)),
    woodShape: (input.woodShape || '').trim() || prevVariant?.woodShape || current.woodShape,
    styleType: (input.styleType || '').trim() || prevVariant?.styleType || current.styleType,
    engravedText:
      input.engravedText !== undefined
        ? input.engravedText.trim()
        : prevVariant?.engravedText ?? '',
    thumbnailDataUrl: input.thumbnailDataUrl ?? prevVariant?.thumbnailDataUrl,
    hasDesignFile: true,
    hasSvgFile,
    rawFileCount: variantRawCount || prevVariant?.rawFileCount || 0,
    updatedAt: now,
  };

  const nextDesigns = [...existingDesigns];
  if (existingIndex !== -1) {
    nextDesigns[existingIndex] = savedVariant;
  } else {
    nextDesigns.push(savedVariant);
  }

  rebuildOrderDesignMirrors(current, nextDesigns);
  const updated = summarizeOrderDesigns(current, nextDesigns, rawFileCount, now);
  await syncUpdatedOrderToSheet(updated, true);

  orders[idx] = updated;
  writeOrdersFile(orders);
  return { order: updated, design: savedVariant, summary: computeOrderSummary(orders) };
}

export async function updateOrderDesignMeta(
  orderId: string,
  designId: string,
  patch: { label?: string; copies?: number },
): Promise<{ order: OrderItem; design: OrderDesignVariant; summary: OrderSummary }> {
  const orders = readOrdersFile();
  const idx = orders.findIndex((o) => o.id === orderId);
  if (idx === -1) {
    throw new Error('ไม่พบรายการออเดอร์นี้');
  }
  const current = orders[idx];
  const designs = ensureLegacyDesignMigrated(current);
  const dIdx = designs.findIndex((d) => d.id === designId);
  if (dIdx === -1) {
    throw new Error('ไม่พบแบบออกแบบนี้ในออเดอร์');
  }

  const now = new Date().toISOString();
  const updatedVariant: OrderDesignVariant = {
    ...designs[dIdx],
    label: patch.label !== undefined ? patch.label.trim() || designs[dIdx].label : designs[dIdx].label,
    copies:
      patch.copies !== undefined
        ? Math.max(1, Math.round(Number(patch.copies) || 1))
        : designs[dIdx].copies,
    updatedAt: now,
  };
  designs[dIdx] = updatedVariant;

  const updated: OrderItem = {
    ...current,
    designs,
    updatedAt: now,
  };
  await syncUpdatedOrderToSheet(updated, false);
  orders[idx] = updated;
  writeOrdersFile(orders);
  return { order: updated, design: updatedVariant, summary: computeOrderSummary(orders) };
}

export async function deleteOrderDesign(
  orderId: string,
  designId: string,
): Promise<{ order: OrderItem; summary: OrderSummary }> {
  const orders = readOrdersFile();
  const idx = orders.findIndex((o) => o.id === orderId);
  if (idx === -1) {
    throw new Error('ไม่พบรายการออเดอร์นี้');
  }

  const current = orders[idx];
  const designs = ensureLegacyDesignMigrated(current);
  const targetIdx = designs.findIndex((d) => d.id === designId);
  if (targetIdx === -1) {
    throw new Error('ไม่พบแบบออกแบบนี้ในออเดอร์');
  }

  const vDir = safeOrderDesignDir(current.id, designId);
  if (fs.existsSync(vDir)) {
    fs.rmSync(vDir, { recursive: true, force: true });
  }

  const nextDesigns = designs.filter((d) => d.id !== designId);
  rebuildOrderDesignMirrors(current, nextDesigns);

  const now = new Date().toISOString();
  const updated = summarizeOrderDesigns(current, nextDesigns, current.rawFileCount || 0, now);
  if (nextDesigns.length === 0) {
    updated.thumbnailDataUrl = undefined;
  }
  await syncUpdatedOrderToSheet(updated, true);

  orders[idx] = updated;
  writeOrdersFile(orders);
  return { order: updated, summary: computeOrderSummary(orders) };
}

export async function updateOrder(
  id: string,
  patch: Partial<CreateOrderInput> & { status?: OrderStatus; paymentStatus?: PaymentStatus },
): Promise<{ order: OrderItem; summary: OrderSummary }> {
  const orders = readOrdersFile();
  const idx = orders.findIndex((o) => o.id === id);
  if (idx === -1) {
    throw new Error('ไม่พบรายการออเดอร์นี้');
  }

  const current = orders[idx];
  const quantity =
    patch.quantity !== undefined ? Math.max(1, Math.round(Number(patch.quantity) || 1)) : current.quantity;
  const unitPrice =
    patch.unitPrice !== undefined ? Math.max(0, Number(patch.unitPrice) || 0) : current.unitPrice;
  const unitCost =
    patch.unitCost !== undefined ? Math.max(0, Number(patch.unitCost) || 0) : current.unitCost;
  const nextCustomerName =
    patch.customerName !== undefined ? patch.customerName.trim() || current.customerName : current.customerName;
  const nextDeliveryMethod: DeliveryMethod =
    patch.deliveryMethod !== undefined
      ? patch.deliveryMethod === 'shipping'
        ? 'shipping'
        : 'pickup'
      : current.deliveryMethod === 'shipping'
        ? 'shipping'
        : 'pickup';
  const nextShippingFee =
    nextDeliveryMethod === 'shipping'
      ? patch.shippingFee !== undefined
        ? Math.max(0, Number(patch.shippingFee) || 0)
        : current.shippingFee || 0
      : 0;
  const nextShippingAddress =
    nextDeliveryMethod === 'shipping'
      ? patch.shippingAddress !== undefined
        ? patch.shippingAddress.trim()
        : current.shippingAddress || ''
      : '';
  const totalPrice = Number((quantity * unitPrice + nextShippingFee).toFixed(2));
  const totalCost = Number((quantity * unitCost).toFixed(2));

  const nextHasNfc = patch.hasNfc !== undefined ? patch.hasNfc : current.hasNfc;
  let nextNfcLink = current.nfcLink;
  let nextNfcLinks = current.nfcLinks;
  if (!nextHasNfc) {
    nextNfcLink = '';
    nextNfcLinks = [];
  } else if (patch.nfcLinks !== undefined || patch.nfcLink !== undefined || patch.hasNfc !== undefined) {
    const sanitized = sanitizeNfcLinks(
      patch.nfcLinks !== undefined ? patch.nfcLinks : current.nfcLinks,
      patch.nfcLink !== undefined ? patch.nfcLink : current.nfcLink,
    );
    nextNfcLinks = sanitized.nfcLinks;
    nextNfcLink = sanitized.nfcLinkSummary;
  }

  let nextHasPaymentSlip = Boolean(current.hasPaymentSlip);
  if (patch.paymentSlipDataUrl) {
    const parsedSlip = parseDataUrl(patch.paymentSlipDataUrl);
    if (!parsedSlip) {
      throw new Error('รูปแบบไฟล์สลิปโอนเงินไม่ถูกต้อง');
    }
    const dir = safeOrderDir(id);
    const customDir = path.join(dir, '02_custom');
    fs.mkdirSync(customDir, { recursive: true });
    for (const ext of ['png', 'jpg', 'webp']) {
      const oldRootSlip = path.join(dir, `payment-slip.${ext}`);
      if (fs.existsSync(oldRootSlip)) fs.unlinkSync(oldRootSlip);
    }
    const filePrefix = `${current.queueNo}_${sanitizeCustomerFilePart(nextCustomerName)}`;
    fs.writeFileSync(path.join(dir, `payment-slip.${parsedSlip.ext}`), parsedSlip.buffer);
    fs.writeFileSync(path.join(customDir, `${filePrefix}_payment_slip.${parsedSlip.ext}`), parsedSlip.buffer);
    nextHasPaymentSlip = true;
  }

  const updated: OrderItem = {
    ...current,
    customerName: nextCustomerName,
    contact: patch.contact !== undefined ? patch.contact.trim() : current.contact,
    woodShape: patch.woodShape !== undefined ? patch.woodShape.trim() : current.woodShape,
    styleType: patch.styleType !== undefined ? patch.styleType.trim() : current.styleType,
    engravedText: patch.engravedText !== undefined ? patch.engravedText.trim() : current.engravedText,
    hasNfc: nextHasNfc,
    nfcLink: nextNfcLink,
    nfcLinks: nextNfcLinks,
    quantity,
    unitPrice,
    unitCost,
    totalPrice,
    totalCost,
    profit: Number((quantity * unitPrice - totalCost).toFixed(2)),
    paymentStatus: patch.paymentStatus ?? current.paymentStatus,
    status: patch.status ?? current.status,
    notes: patch.notes !== undefined ? patch.notes.trim() : current.notes,
    deliveryMethod: nextDeliveryMethod,
    shippingFee: nextShippingFee,
    shippingAddress: nextShippingAddress,
    hasPaymentSlip: nextHasPaymentSlip,
    updatedAt: new Date().toISOString(),
  };

  const cfg = getConfig();
  if (cfg.sheetWebhookUrl) {
    const syncRes = await postToGoogleSheet(cfg.sheetWebhookUrl, {
      action: 'upsert',
      order: toSheetRowObject(updated, false),
    });
    updated.sheetSynced = syncRes.ok;
    updated.syncError = syncRes.ok ? undefined : syncRes.message;
  }

  orders[idx] = updated;
  writeOrdersFile(orders);
  return { order: updated, summary: computeOrderSummary(orders) };
}

export async function deleteOrder(id: string): Promise<{ orders: OrderItem[]; summary: OrderSummary }> {
  const orders = readOrdersFile();
  const target = orders.find((o) => o.id === id);
  const next = orders.filter((o) => o.id !== id);
  writeOrdersFile(next);

  try {
    const dir = safeOrderDir(id);
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  } catch {
    // ignore cleanup error
  }

  const cfg = getConfig();
  if (target && cfg.sheetWebhookUrl) {
    await postToGoogleSheet(cfg.sheetWebhookUrl, {
      action: 'delete',
      queueNo: target.queueNo,
    });
  }

  return { orders: next, summary: computeOrderSummary(next) };
}

export async function syncAllOrdersToSheet(): Promise<{
  ok: boolean;
  count: number;
  message: string;
  orders: OrderItem[];
}> {
  const cfg = getConfig();
  if (!cfg.sheetWebhookUrl) {
    throw new Error('ยังไม่ได้ตั้งค่า Google Apps Script Web App URL');
  }
  const orders = readOrdersFile();
  const rows = [...orders].reverse().map((o) => toSheetRowObject(o, cfg.saveFilesToDrive));
  const res = await postToGoogleSheet(cfg.sheetWebhookUrl, {
    action: 'syncAll',
    orders: rows,
  });

  if (!res.ok) {
    throw new Error(res.message || 'ซิงค์ไปยัง Google Sheets ไม่สำเร็จ');
  }

  const resultsMap = (res.data?.results && typeof res.data.results === 'object' ? res.data.results : {}) as Record<
    string,
    { driveFolderUrl?: string; rawFolderUrl?: string; mockupUrl?: string; svgUrl?: string }
  >;

  const next = orders.map((o) => {
    const a = resultsMap[o.queueNo];
    return {
      ...o,
      sheetSynced: true,
      syncError: undefined,
      ...(a?.driveFolderUrl ? { driveFolderUrl: a.driveFolderUrl } : {}),
      ...(a?.rawFolderUrl ? { driveRawFolderUrl: a.rawFolderUrl } : {}),
      ...(a?.mockupUrl ? { driveMockupUrl: a.mockupUrl } : {}),
      ...(a?.svgUrl ? { driveSvgUrl: a.svgUrl } : {}),
    };
  });
  writeOrdersFile(next);
  return {
    ok: true,
    count: next.length,
    message: `ซิงค์ออเดอร์ทั้งหมด ${next.length} รายการลง Google Sheets เรียบร้อย`,
    orders: next,
  };
}

export async function syncSettingsToGoogleSheet(): Promise<{ ok: boolean; message: string }> {
  const cfg = getConfig();
  if (!cfg.sheetWebhookUrl) {
    return { ok: false, message: 'ยังไม่ได้ตั้งค่า Google Apps Script Web App URL' };
  }
  const res = await postToGoogleSheet(cfg.sheetWebhookUrl, {
    action: 'saveSettings',
    settings: getPortableSettingsSnapshot(),
    apiConfig: getApiSettingsSnapshot(),
  });
  if (!res.ok) {
    return { ok: false, message: res.message || 'ซิงค์การตั้งค่าขึ้น Google Sheets ไม่สำเร็จ' };
  }
  return { ok: true, message: res.message || 'ซิงค์การตั้งค่าร้านและ API ขึ้นชีต "Settings" แล้ว' };
}

export async function pullSettingsFromGoogleSheet() {
  const cfg = getConfig();
  if (!cfg.sheetWebhookUrl) {
    throw new Error('ยังไม่ได้ตั้งค่า Google Apps Script Web App URL');
  }
  const res = await postToGoogleSheet(cfg.sheetWebhookUrl, { action: 'loadSettings' });
  if (!res.ok || !res.data?.settings || typeof res.data.settings !== 'object') {
    throw new Error(res.message || 'ไม่พบข้อมูลตั้งค่าในชีต "Settings" (กรุณาอัปเดต Apps Script เวอร์ชันล่าสุดและกดซิงค์ก่อน)');
  }
  const remoteApiConfig =
    res.data.apiConfig && typeof res.data.apiConfig === 'object'
      ? (res.data.apiConfig as SettingsUpdatePayload)
      : {};
  const payload: SettingsUpdatePayload = {
    ...(res.data.settings as SettingsUpdatePayload),
    ...remoteApiConfig,
  };
  delete payload.clearGeminiKey;
  delete payload.clearOpenAiKey;
  delete payload.clearHfToken;
  delete payload.clearFalKey;
  const preserveIfBlankKeys = [
    'geminiApiKey',
    'openaiApiKey',
    'hfApiToken',
    'falApiKey',
    'sheetWebhookUrl',
    'sheetViewUrl',
  ] as const;
  for (const key of preserveIfBlankKeys) {
    const val = payload[key];
    if (typeof val === 'string' && !val.trim()) {
      delete payload[key];
    }
  }
  const updated = saveSettings(payload);
  return {
    ok: true,
    settings: updated,
    message: 'ดึงค่าตั้งค่าร้าน, API, ราคา และสต็อกจาก Google Sheets เรียบร้อย',
  };
}

export async function testSheetWebhook(customUrl?: string): Promise<{ ok: boolean; message: string }> {
  const cfg = getConfig();
  const url = (customUrl || cfg.sheetWebhookUrl || '').trim();
  if (!url) {
    throw new Error('กรุณาวางลิงก์ Google Apps Script Web App URL ก่อนทดสอบ');
  }
  const res = await postToGoogleSheet(url, { action: 'ping' });
  if (!res.ok) {
    throw new Error(res.message || 'เชื่อมต่อ Google Sheets ไม่สำเร็จ');
  }
  return {
    ok: true,
    message: 'เชื่อมต่อ Google Sheets สำเร็จ! (สร้างหัวตารางอัตโนมัติในชีต "Orders" เรียบร้อย)',
  };
}

function csvCell(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function ordersToCsv(): string {
  const orders = readOrdersFile();
  const headers = [
    'เลขคิว',
    'วันเวลา',
    'ชื่อลูกค้า',
    'ติดต่อ',
    'ทรงไม้',
    'รูปแบบ',
    'ข้อความสลัก',
    'NFC',
    'ลิงก์ NFC',
    'จำนวน',
    'ราคาต่อชิ้น',
    'ยอดรวม',
    'ต้นทุนรวม',
    'กำไร',
    'ชำระเงิน',
    'สถานะ',
    'หมายเหตุ',
  ];

  const lines = [headers.map(csvCell).join(',')];
  for (const o of orders) {
    const row = toSheetRowObject(o);
    lines.push(
      [
        row.queueNo,
        row.createdAt,
        row.customerName,
        row.contact,
        row.woodShape,
        row.styleType,
        row.engravedText,
        row.hasNfc,
        row.nfcLink,
        row.quantity,
        row.unitPrice,
        row.totalPrice,
        row.totalCost,
        row.profit,
        row.paymentStatus,
        row.status,
        row.notes,
      ]
        .map(csvCell)
        .join(','),
    );
  }

  return `\uFEFF${lines.join('\r\n')}`;
}

export interface LocalJigFileEntry {
  orderId: string;
  queueNo: string;
  customerName: string;
  woodShape: string;
  designId?: string;
  designLabel?: string;
  fileName: string;
  kind: 'laser-bw' | 'preview';
  localUrl: string;
}

export function listLocalCustomFilesForJig(): LocalJigFileEntry[] {
  const orders = readOrdersFile();
  const entries: LocalJigFileEntry[] = [];
  for (const order of orders) {
    try {
      const dir = safeOrderDir(order.id);
      if (!fs.existsSync(dir)) continue;

      if (Array.isArray(order.designs) && order.designs.length > 1) {
        const prefixBase = `${order.queueNo}_${sanitizeCustomerFilePart(order.customerName)}`;
        for (let i = 0; i < order.designs.length; i++) {
          const d = order.designs[i];
          const vDir = safeOrderDesignDir(order.id, d.id);
          const dTag = `d${String(i + 1).padStart(2, '0')}`;
          if (fs.existsSync(path.join(vDir, 'laser-bw.png'))) {
            entries.push({
              orderId: order.id,
              queueNo: order.queueNo,
              customerName: order.customerName,
              woodShape: d.woodShape || order.woodShape,
              designId: d.id,
              designLabel: d.label,
              fileName: `${prefixBase}_${dTag}_custom_laser_bw.png`,
              kind: 'laser-bw',
              localUrl: `/api/orders/${encodeURIComponent(order.id)}/designs/${encodeURIComponent(d.id)}/laser-bw`,
            });
          }
          if (fs.existsSync(path.join(vDir, 'mockup.png'))) {
            entries.push({
              orderId: order.id,
              queueNo: order.queueNo,
              customerName: order.customerName,
              woodShape: d.woodShape || order.woodShape,
              designId: d.id,
              designLabel: d.label,
              fileName: `${prefixBase}_${dTag}_custom_preview.png`,
              kind: 'preview',
              localUrl: `/api/orders/${encodeURIComponent(order.id)}/designs/${encodeURIComponent(d.id)}/mockup`,
            });
          }
        }
        continue;
      }

      const customDir = path.join(dir, '02_custom');
      let hasBw = fs.existsSync(path.join(dir, 'laser-bw.png'));
      let bwName = `${order.queueNo}_${sanitizeCustomerFilePart(order.customerName)}_custom_laser_bw.png`;
      let hasPreview = fs.existsSync(path.join(dir, 'mockup.png'));
      let previewName = `${order.queueNo}_${sanitizeCustomerFilePart(order.customerName)}_custom_preview.png`;

      if (fs.existsSync(customDir)) {
        const files = fs.readdirSync(customDir);
        const bwFile = files.find((f) => f.endsWith('_custom_laser_bw.png'));
        const prevFile = files.find((f) => f.endsWith('_custom_preview.png'));
        if (bwFile) {
          hasBw = true;
          bwName = bwFile;
        }
        if (prevFile) {
          hasPreview = true;
          previewName = prevFile;
        }
      }

      if (hasBw) {
        entries.push({
          orderId: order.id,
          queueNo: order.queueNo,
          customerName: order.customerName,
          woodShape: order.woodShape,
          fileName: bwName,
          kind: 'laser-bw',
          localUrl: `/api/orders/${encodeURIComponent(order.id)}/laser-bw`,
        });
      }
      if (hasPreview) {
        entries.push({
          orderId: order.id,
          queueNo: order.queueNo,
          customerName: order.customerName,
          woodShape: order.woodShape,
          fileName: previewName,
          kind: 'preview',
          localUrl: `/api/orders/${encodeURIComponent(order.id)}/mockup`,
        });
      }
    } catch {
      // ignore invalid order directory
    }
  }
  return entries;
}

export async function listDriveOrderFilesForJig() {
  const cfg = getConfig();
  const localFiles = listLocalCustomFilesForJig();
  if (!cfg.sheetWebhookUrl) {
    return {
      driveConnected: false,
      folders: [],
      localFiles,
      message: 'ยังไม่ได้เชื่อม Google Sheets/Apps Script — แสดงไฟล์คัสตอมในเครื่องแทน',
    };
  }

  const res = await postToGoogleSheet(cfg.sheetWebhookUrl, {
    action: 'listDriveOrders',
    driveRootFolderId: cfg.driveRootFolderId,
    driveRootFolderName: cfg.driveRootFolderName || 'WoodLaser-Orders',
  });

  if (!res.ok) {
    return {
      driveConnected: true,
      folders: [],
      localFiles,
      message: res.message || 'ดึงรายการจาก Google Drive ไม่สำเร็จ (ตรวจสอบว่าอัปเดต Apps Script เวอร์ชันล่าสุดแล้ว)',
    };
  }

  const folders = Array.isArray(res.data?.folders) ? res.data.folders : [];
  return {
    driveConnected: true,
    folders,
    localFiles,
  };
}

function extractDriveFileId(input: string): string {
  const trimmed = String(input || '').trim();
  if (!trimmed) return '';
  const m1 = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (m1?.[1]) return m1[1];
  const m2 = trimmed.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (m2?.[1]) return m2[1];
  const m3 = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (m3?.[1]) return m3[1];
  if (/^[a-zA-Z0-9_-]{10,}$/.test(trimmed)) return trimmed;
  return '';
}

export async function fetchDriveFileDataUrl(
  fileIdOrUrl: string,
): Promise<{ dataUrl: string; mimeType: string; fileName: string }> {
  const fileId = extractDriveFileId(fileIdOrUrl);
  if (!fileId) {
    throw new Error('ลิงก์หรือ File ID ของ Google Drive ไม่ถูกต้อง');
  }

  const cfg = getConfig();
  if (cfg.sheetWebhookUrl) {
    const res = await postToGoogleSheet(cfg.sheetWebhookUrl, {
      action: 'getDriveFile',
      fileId,
    });
    if (res.ok && typeof res.data?.base64 === 'string' && res.data.base64) {
      const mimeType =
        typeof res.data.mimeType === 'string' && res.data.mimeType.startsWith('image/')
          ? res.data.mimeType
          : 'image/png';
      const fileName =
        typeof res.data.fileName === 'string' && res.data.fileName ? res.data.fileName : `${fileId}.png`;
      return {
        dataUrl: `data:${mimeType};base64,${res.data.base64}`,
        mimeType,
        fileName,
      };
    }
  }

  // Direct public download fallback (when file is shared as Anyone with link)
  const dlUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;
  const resp = await fetch(dlUrl, { redirect: 'follow' });
  const contentType = resp.headers.get('content-type') || '';
  if (!resp.ok || !contentType.startsWith('image/')) {
    throw new Error(
      'ไม่สามารถโหลดไฟล์ภาพจากลิงก์ Drive นี้ได้ (กรุณาเปิดสิทธิ์แชร์เป็น "ทุกคนที่มีลิงก์" หรือเชื่อม Apps Script)',
    );
  }
  const buf = Buffer.from(await resp.arrayBuffer());
  const mimeType = contentType.split(';')[0].trim();
  return {
    dataUrl: `data:${mimeType};base64,${buf.toString('base64')}`,
    mimeType,
    fileName: `${fileId}.png`,
  };
}
