import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import {
  getApiSettingsSnapshot,
  getConfig,
  getPortableSettingsSnapshot,
  saveSettingsAsync,
  syncStockCacheFromValues,
  type AppConfig,
  type SettingsUpdatePayload,
} from './config.js';
import {
  buildForUpdateSuffix,
  buildUpsertCounterSql,
  buildUpsertKvSql,
  buildUpsertOrderSql,
  buildUpsertStockSql,
  getDb,
  isDbReady,
  type DbExecutor,
} from './db/database.js';
import { tracePngToLightBurnSvg, type ExportSvgParams } from './exportService.js';
import { getDataDir, resolveDataPath } from './runtimePaths.js';
import {
  atomicWriteFileSync,
  computeDirectorySizeBytes,
  createWriteQueue,
  getDiskSpaceInfo,
  readJsonWithBackupFallback,
  type DiskSpaceInfo,
} from './safeStorage.js';
import { publishCatalogUpdated, publishOrdersChanged } from './sseService.js';
import { notifyOrderReady } from './notifyService.js';
import { assertPdpaConsentIfRequired, registerPdpaHandlers } from './pdpaService.js';
import { checkSlipHashDuplicate } from './slipVerifyService.js';
import {
  purgeExpiredOrderAssets,
  resolveStorageDriver,
  storeOrderAssetBuffer,
  type OrderAssetKind,
} from './storageAdapter.js';
import {
  assertWithinLocalQuota,
  estimateDataUrlBytes,
  getLocalQuotaStatus,
  StorageQuotaError,
  type LocalStorageQuotaStatus,
} from './storageQuota.js';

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
  syncPending?: boolean;
  syncError?: string;
  filesCleanedAt?: string;
  selectedAddons?: Array<{ id: string; label: string; price: number }>;
  discountAmount?: number;
  discountLabel?: string;
  shapeId?: string;
  publicToken?: string;
  stockRefundedAt?: string;
  slipVerifiedAt?: string;
  slipTransRef?: string;
  slipVerifiedAmount?: number;
  slipProvider?: string;
  pdpaConsentAt?: string;
  pdpaConsentVersion?: string;
  pdpaAnonymizedAt?: string;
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

export interface AutoPruneEvent {
  at: string;
  reason: 'low-disk' | 'critical-disk' | 'enospc' | 'quota-limit';
  cleanedOrders: number;
  freedBytes: number;
  tier: 'synced-only' | 'all-completed';
}

export interface StorageStatusResponse {
  dataDir: string;
  disk: DiskSpaceInfo | null;
  ordersJsonBytes: number;
  orderDesignsBytes: number;
  orderCount: number;
  cleanableOrderCount: number;
  cleanableBytes: number;
  cleanableSyncedOrderCount: number;
  cleanableSyncedBytes: number;
  syncQueue: {
    pendingCount: number;
    activeOrderId: string | null;
    isRunning: boolean;
  };
  warningLevel: 'ok' | 'warn' | 'critical';
  autoPruneEnabled: boolean;
  lastAutoPrune: AutoPruneEvent | null;
  localQuota: LocalStorageQuotaStatus;
}

export interface CleanupOrderFilesOptions {
  onlySynced?: boolean;
  minAgeDays?: number;
}

export interface CleanupOrderFilesResult {
  ok: boolean;
  cleanedOrders: number;
  freedBytes: number;
  orders: OrderItem[];
  summary: OrderSummary;
  storage: StorageStatusResponse;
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

const ordersWriteQueue = createWriteQueue();
let ordersCache: OrderItem[] | null = null;
let lastAutoPruneEvent: AutoPruneEvent | null = null;
let autoPruneInFlight: Promise<AutoPruneEvent | null> | null = null;
let watchdogStarted = false;

export function isEnospcError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as NodeJS.ErrnoException).code;
  if (code === 'ENOSPC') return true;
  const msg = (err as Error).message || '';
  return msg.includes('ENOSPC') || msg.toLowerCase().includes('no space left on device');
}

export function formatStorageAwareError(err: unknown, fallback: string): string {
  if (err instanceof StorageQuotaError) {
    return err.message;
  }
  if (isEnospcError(err)) {
    return 'พื้นที่จัดเก็บข้อมูลบนเซิร์ฟเวอร์เต็มชั่วคราว กรุณาแจ้งเจ้าหน้าที่ที่บูธเพื่อเคลียร์พื้นที่';
  }
  return err instanceof Error && err.message ? err.message : fallback;
}

export function estimateOrderIncomingBytes(input: {
  paymentSlipDataUrl?: string;
  thumbnailDataUrl?: string;
  mockupDataUrl?: string;
  designSnapshot?: unknown;
  laserSvgParams?: { pngBase64?: string };
  rawImages?: Array<{ dataUrl?: string }>;
}): number {
  let bytes = 0;
  bytes += estimateDataUrlBytes(input.paymentSlipDataUrl);
  bytes += estimateDataUrlBytes(input.thumbnailDataUrl);
  bytes += estimateDataUrlBytes(input.mockupDataUrl);
  bytes += estimateDataUrlBytes(input.laserSvgParams?.pngBase64);
  if (Array.isArray(input.rawImages)) {
    for (const raw of input.rawImages) {
      bytes += estimateDataUrlBytes(raw?.dataUrl);
    }
  }
  if (input.designSnapshot) {
    try {
      bytes += Buffer.byteLength(JSON.stringify(input.designSnapshot), 'utf8');
    } catch {
      // ignore
    }
  }
  return bytes;
}

export async function ensureLocalStorageQuotaForIncomingBytes(incomingBytes: number): Promise<void> {
  const driver = resolveStorageDriver(getConfig().saveFilesToDrive);
  await assertWithinLocalQuota(incomingBytes, {
    storageDriver: driver,
    onAutoPrune: async (needed) => {
      await purgeExpiredOrderAssets().catch(() => {});
      await runAutoPruneIfNeeded('quota-limit', false, needed);
    },
  });
}

function isValidOrdersArray(val: unknown): val is OrderItem[] {
  return (
    Array.isArray(val) &&
    val.every((item) => item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string')
  );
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

function writePerOrderMeta(order: OrderItem): void {
  try {
    const dir = safeOrderDir(order.id);
    atomicWriteFileSync(path.join(dir, 'order.json'), JSON.stringify(order, null, 2), 'utf8');
  } catch {
    // non-fatal if order id invalid
  }
}

function rebuildOrdersFromOrderDirs(): OrderItem[] {
  try {
    if (!fs.existsSync(ORDER_DESIGNS_DIR)) return [];
    const entries = fs.readdirSync(ORDER_DESIGNS_DIR, { withFileTypes: true });
    const rebuilt: OrderItem[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const metaPath = path.join(ORDER_DESIGNS_DIR, entry.name, 'order.json');
      const { value } = readJsonWithBackupFallback<OrderItem | null>(
        metaPath,
        (v): v is OrderItem | null =>
          Boolean(
            v &&
              typeof v === 'object' &&
              typeof (v as { id?: unknown }).id === 'string' &&
              typeof (v as { queueNo?: unknown }).queueNo === 'string',
          ),
        null,
      );
      if (value) {
        rebuilt.push(value);
      }
    }
    rebuilt.sort((a, b) => {
      const timeDiff = String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      if (timeDiff !== 0) return timeDiff;
      return String(b.queueNo || '').localeCompare(String(a.queueNo || ''));
    });
    return rebuilt;
  } catch {
    return [];
  }
}

function readOrdersFile(): OrderItem[] {
  if (ordersCache !== null) {
    return ordersCache;
  }

  const { value, source } = readJsonWithBackupFallback<OrderItem[]>(
    ORDERS_PATH,
    isValidOrdersArray,
    [],
  );

  if (source === 'primary') {
    if (value.length === 0) {
      const rebuilt = rebuildOrdersFromOrderDirs();
      if (rebuilt.length > 0) {
        ordersCache = rebuilt;
        try {
          atomicWriteFileSync(ORDERS_PATH, JSON.stringify(rebuilt, null, 2), 'utf8');
        } catch {
          // ignore recovery write error
        }
        return ordersCache;
      }
    }
    ordersCache = value;
    return ordersCache;
  }

  if (source === 'backup' && value.length > 0) {
    ordersCache = value;
    try {
      atomicWriteFileSync(ORDERS_PATH, JSON.stringify(value, null, 2), 'utf8');
    } catch {
      // ignore recovery write error
    }
    return ordersCache;
  }

  const rebuilt = rebuildOrdersFromOrderDirs();
  ordersCache = rebuilt;
  if (rebuilt.length > 0) {
    try {
      atomicWriteFileSync(ORDERS_PATH, JSON.stringify(rebuilt, null, 2), 'utf8');
    } catch {
      // ignore recovery write error
    }
  }
  return ordersCache;
}

function writeOrdersFile(orders: OrderItem[]): void {
  ordersCache = orders;
  if (!isDbReady()) {
    atomicWriteFileSync(ORDERS_PATH, JSON.stringify(orders, null, 2), 'utf8');
  }
}

async function upsertOrderInTx(tx: DbExecutor, order: OrderItem): Promise<void> {
  await tx.execute(buildUpsertOrderSql(tx.driver), [
    order.id,
    order.queueNo,
    order.createdAt,
    order.updatedAt,
    order.source ?? 'admin',
    order.productCategory ?? 'keychain',
    order.customerName,
    order.paymentStatus,
    order.status,
    order.totalPrice,
    order.orderGroup ?? null,
    order.sheetSynced ? 1 : 0,
    JSON.stringify(order),
  ]);
}

async function persistOrderToDb(order: OrderItem): Promise<void> {
  if (!isDbReady()) return;
  await upsertOrderInTx(getDb(), order);
}

async function deleteOrderFromDb(id: string): Promise<void> {
  if (!isDbReady()) return;
  await getDb().execute('DELETE FROM orders WHERE id = ?', [id]);
}

function getMaxQueueNumber(orders: OrderItem[]): number {
  let maxNum = 0;
  for (const o of orders) {
    const m = o.queueNo.match(/(\d+)$/);
    if (m) {
      maxNum = Math.max(maxNum, Number(m[1]));
    }
  }
  return maxNum;
}

async function reserveQueueSequenceInTx(
  tx: DbExecutor,
  count: number,
  fallbackOrders: OrderItem[],
): Promise<number> {
  const row = await tx.queryOne<{ current_value: number }>(
    `SELECT current_value FROM app_counters WHERE counter_key = ?${buildForUpdateSuffix(tx.driver)}`,
    ['order_queue_seq'],
  );
  const currentCounter = Number(row?.current_value ?? 0);
  const baseline = Math.max(currentCounter, getMaxQueueNumber(fallbackOrders));
  const startSeq = baseline + 1;
  const endSeq = baseline + Math.max(1, count);
  await tx.execute(buildUpsertCounterSql(tx.driver), [
    'order_queue_seq',
    endSeq,
    new Date().toISOString(),
  ]);
  return startSeq;
}

function formatQueueNo(seq: number): string {
  return `Q${String(seq).padStart(3, '0')}`;
}

function nextQueueNo(orders: OrderItem[]): string {
  return formatQueueNo(getMaxQueueNumber(orders) + 1);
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

function findThumbFileInDir(targetDir: string): string | null {
  for (const ext of ['png', 'jpg', 'webp']) {
    const p = path.join(targetDir, `thumb.${ext}`);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function persistThumbnailFile(
  targetDir: string,
  dataUrl: string | undefined,
  urlPath: string,
): string | undefined {
  if (!dataUrl || typeof dataUrl !== 'string') return undefined;
  const trimmed = dataUrl.trim();
  if (!trimmed) return undefined;
  if (!trimmed.startsWith('data:image/')) {
    return trimmed;
  }
  const parsed = parseDataUrl(trimmed);
  if (!parsed) return undefined;

  fs.mkdirSync(targetDir, { recursive: true });
  for (const ext of ['png', 'jpg', 'webp']) {
    removeIfExists(path.join(targetDir, `thumb.${ext}`));
  }
  fs.writeFileSync(path.join(targetDir, `thumb.${parsed.ext}`), parsed.buffer);
  return `${urlPath}?v=${Date.now()}`;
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

function getOrderedDesignDirs(order: OrderItem): Array<{ designId: string; dir: string }> {
  const result: Array<{ designId: string; dir: string }> = [];
  const seen = new Set<string>();
  if (Array.isArray(order.designs)) {
    for (const d of order.designs) {
      if (!d?.id) continue;
      try {
        const clean = safeDesignId(d.id);
        if (seen.has(clean)) continue;
        seen.add(clean);
        result.push({ designId: clean, dir: safeOrderDesignDir(order.id, clean) });
      } catch {
        // ignore invalid design id
      }
    }
  }
  const designsRoot = path.join(safeOrderDir(order.id), 'designs');
  if (fs.existsSync(designsRoot)) {
    for (const entry of fs.readdirSync(designsRoot, { withFileTypes: true })) {
      if (!entry.isDirectory() || seen.has(entry.name)) continue;
      seen.add(entry.name);
      result.push({ designId: entry.name, dir: path.join(designsRoot, entry.name) });
    }
  }
  return result;
}

function removeObsoleteLegacyDesignCopies(order: OrderItem): void {
  const dir = safeOrderDir(order.id);
  const designDirs = getOrderedDesignDirs(order);
  const hasCanonicalDesigns = designDirs.some(
    ({ dir: vDir }) =>
      fs.existsSync(path.join(vDir, 'design.json')) ||
      fs.existsSync(path.join(vDir, 'mockup.png')) ||
      fs.existsSync(path.join(vDir, 'laser-bw.png')) ||
      fs.existsSync(path.join(vDir, 'laser.svg')),
  );

  if (hasCanonicalDesigns) {
    removeIfExists(path.join(dir, 'design.json'));
    removeIfExists(path.join(dir, 'mockup.png'));
    removeIfExists(path.join(dir, 'laser-bw.png'));
    removeIfExists(path.join(dir, 'laser.svg'));
  }

  const customDir = path.join(dir, '02_custom');
  if (fs.existsSync(customDir)) {
    const hasRootSlip = ['png', 'jpg', 'webp'].some((ext) =>
      fs.existsSync(path.join(dir, `payment-slip.${ext}`)),
    );
    for (const f of fs.readdirSync(customDir)) {
      if (
        hasCanonicalDesigns &&
        (f.endsWith('_custom_preview.png') ||
          f.endsWith('_custom_laser_bw.png') ||
          f.endsWith('_custom_lightburn.svg') ||
          f.endsWith('_design.json'))
      ) {
        removeIfExists(path.join(customDir, f));
      } else if (hasRootSlip && f.includes('_payment_slip.')) {
        removeIfExists(path.join(customDir, f));
      }
    }
    try {
      if (fs.readdirSync(customDir).length === 0) {
        fs.rmdirSync(customDir);
      }
    } catch {
      // ignore non-empty dir
    }
  }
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
      const designDirs = getOrderedDesignDirs(order);
      const validDesignDirs = designDirs.filter(({ dir: vDir }) => fs.existsSync(vDir));

      if (validDesignDirs.length > 0) {
        for (let i = 0; i < validDesignDirs.length; i++) {
          const { dir: vDir } = validDesignDirs[i];
          const prefix =
            validDesignDirs.length === 1
              ? safePrefix
              : `${safePrefix}_d${String(i + 1).padStart(2, '0')}`;

          const previewPath = path.join(vDir, 'mockup.png');
          if (fs.existsSync(previewPath)) {
            const b64 = fs.readFileSync(previewPath).toString('base64');
            if (!mockupBase64) mockupBase64 = b64;
            customFiles.push({
              fileName: `${prefix}_custom_preview.png`,
              mimeType: 'image/png',
              base64: b64,
            });
          }

          const bwPath = path.join(vDir, 'laser-bw.png');
          if (fs.existsSync(bwPath)) {
            customFiles.push({
              fileName: `${prefix}_custom_laser_bw.png`,
              mimeType: 'image/png',
              base64: fs.readFileSync(bwPath).toString('base64'),
            });
          }

          const svgPath = path.join(vDir, 'laser.svg');
          if (fs.existsSync(svgPath)) {
            const svgStr = fs.readFileSync(svgPath, 'utf8');
            if (!svgContent) svgContent = svgStr;
            customFiles.push({
              fileName: `${prefix}_custom_lightburn.svg`,
              mimeType: 'image/svg+xml',
              base64: Buffer.from(svgStr, 'utf8').toString('base64'),
            });
          }

          const designPath = path.join(vDir, 'design.json');
          if (fs.existsSync(designPath)) {
            customFiles.push({
              fileName: `${prefix}_design.json`,
              mimeType: 'application/json',
              base64: fs.readFileSync(designPath).toString('base64'),
            });
          }
        }
      } else if (fs.existsSync(customDir)) {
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
        const rootPreview = path.join(dir, 'mockup.png');
        if (fs.existsSync(rootPreview)) {
          mockupBase64 = fs.readFileSync(rootPreview).toString('base64');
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
        const rootSvg = path.join(dir, 'laser.svg');
        if (fs.existsSync(rootSvg)) {
          svgContent = fs.readFileSync(rootSvg, 'utf8');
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
      }

      if (!customFiles.some((f) => f.fileName.includes('_payment_slip.'))) {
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
        return { ok: false, message: json.error || 'Google Apps Script แจ้งข้อผิดพลาด', data: json };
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

interface SyncQueueEntry {
  orderId: string;
  includeDrivePayloads: boolean;
  attempts: number;
  nextRetryAt: number;
}

const SYNC_RETRY_DELAYS_MS = [10_000, 30_000, 120_000];
const MAX_SYNC_ATTEMPTS = 4;
const syncQueue = new Map<string, SyncQueueEntry>();
let activeSyncOrderId: string | null = null;
let syncWorkerRunning = false;
let syncRetryTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleSyncWorker(delayMs = 0): void {
  if (syncWorkerRunning) return;
  if (syncRetryTimer) {
    clearTimeout(syncRetryTimer);
    syncRetryTimer = null;
  }
  syncRetryTimer = setTimeout(() => {
    syncRetryTimer = null;
    void runSyncWorker();
  }, Math.max(0, delayMs));
  if (typeof syncRetryTimer.unref === 'function') {
    syncRetryTimer.unref();
  }
}

function enqueueOrderSync(orderId: string, includeDrivePayloads: boolean): void {
  const cfg = getConfig();
  if (!cfg.sheetWebhookUrl) return;
  const existing = syncQueue.get(orderId);
  syncQueue.set(orderId, {
    orderId,
    includeDrivePayloads: existing ? existing.includeDrivePayloads || includeDrivePayloads : includeDrivePayloads,
    attempts: 0,
    nextRetryAt: 0,
  });
  scheduleSyncWorker(0);
}

async function runSyncWorker(): Promise<void> {
  if (syncWorkerRunning) return;
  syncWorkerRunning = true;

  try {
    while (syncQueue.size > 0) {
      const now = Date.now();
      let readyEntry: SyncQueueEntry | null = null;
      let earliestNextAt = Number.POSITIVE_INFINITY;

      for (const entry of syncQueue.values()) {
        if (entry.nextRetryAt <= now) {
          readyEntry = entry;
          break;
        }
        if (entry.nextRetryAt < earliestNextAt) {
          earliestNextAt = entry.nextRetryAt;
        }
      }

      if (!readyEntry) {
        if (Number.isFinite(earliestNextAt)) {
          scheduleSyncWorker(Math.max(500, earliestNextAt - now));
        }
        break;
      }

      activeSyncOrderId = readyEntry.orderId;
      const snapshot = readOrdersFile().find((o) => o.id === readyEntry.orderId);
      if (!snapshot) {
        syncQueue.delete(readyEntry.orderId);
        activeSyncOrderId = null;
        continue;
      }

      const cfg = getConfig();
      if (!cfg.sheetWebhookUrl) {
        syncQueue.delete(readyEntry.orderId);
        await ordersWriteQueue.runExclusive(async () => {
          const orders = readOrdersFile();
          const idx = orders.findIndex((o) => o.id === readyEntry!.orderId);
          if (idx !== -1 && orders[idx].syncPending) {
            const updated: OrderItem = { ...orders[idx], syncPending: false };
            const next = [...orders];
            next[idx] = updated;
            writeOrdersFile(next);
            writePerOrderMeta(updated);
            await persistOrderToDb(updated);
          }
        });
        activeSyncOrderId = null;
        continue;
      }

      const payload = {
        action: 'upsert',
        order: toSheetRowObject(snapshot, readyEntry.includeDrivePayloads && cfg.saveFilesToDrive),
      };
      const syncRes = await postToGoogleSheet(cfg.sheetWebhookUrl, payload);
      const driveError =
        typeof syncRes.data?.driveError === 'string' && syncRes.data.driveError.trim()
          ? syncRes.data.driveError.trim()
          : '';

      if (syncRes.ok) {
        syncQueue.delete(readyEntry.orderId);
        await ordersWriteQueue.runExclusive(async () => {
          const orders = readOrdersFile();
          const idx = orders.findIndex((o) => o.id === readyEntry!.orderId);
          if (idx === -1) return;
          const current = orders[idx];
          const updated: OrderItem = {
            ...current,
            sheetSynced: true,
            syncPending: false,
            syncError: driveError ? `ซิงค์ชีตแล้ว แต่ Google Drive มีปัญหา: ${driveError}` : undefined,
            ...(typeof syncRes.data?.driveFolderUrl === 'string' && syncRes.data.driveFolderUrl
              ? { driveFolderUrl: syncRes.data.driveFolderUrl }
              : {}),
            ...(typeof syncRes.data?.rawFolderUrl === 'string' && syncRes.data.rawFolderUrl
              ? { driveRawFolderUrl: syncRes.data.rawFolderUrl }
              : {}),
            ...(typeof syncRes.data?.mockupUrl === 'string' && syncRes.data.mockupUrl
              ? { driveMockupUrl: syncRes.data.mockupUrl }
              : {}),
            ...(typeof syncRes.data?.svgUrl === 'string' && syncRes.data.svgUrl
              ? { driveSvgUrl: syncRes.data.svgUrl }
              : {}),
          };
          const next = [...orders];
          next[idx] = updated;
          writeOrdersFile(next);
          writePerOrderMeta(updated);
          await persistOrderToDb(updated);
        });
      } else {
        const nextAttempts = readyEntry.attempts + 1;
        const willRetry = nextAttempts < MAX_SYNC_ATTEMPTS;
        if (willRetry) {
          const delay = SYNC_RETRY_DELAYS_MS[Math.min(nextAttempts - 1, SYNC_RETRY_DELAYS_MS.length - 1)];
          syncQueue.set(readyEntry.orderId, {
            ...readyEntry,
            attempts: nextAttempts,
            nextRetryAt: Date.now() + delay,
          });
        } else {
          syncQueue.delete(readyEntry.orderId);
        }

        await ordersWriteQueue.runExclusive(async () => {
          const orders = readOrdersFile();
          const idx = orders.findIndex((o) => o.id === readyEntry!.orderId);
          if (idx === -1) return;
          const updated: OrderItem = {
            ...orders[idx],
            sheetSynced: false,
            syncPending: willRetry,
            syncError: syncRes.message || 'ซิงค์ Google Sheets ไม่สำเร็จ',
          };
          const next = [...orders];
          next[idx] = updated;
          writeOrdersFile(next);
          writePerOrderMeta(updated);
          await persistOrderToDb(updated);
        });
      }

      activeSyncOrderId = null;
    }
  } finally {
    activeSyncOrderId = null;
    syncWorkerRunning = false;
    if (syncQueue.size > 0) {
      const now = Date.now();
      let minWait = Number.POSITIVE_INFINITY;
      for (const entry of syncQueue.values()) {
        minWait = Math.min(minWait, Math.max(500, entry.nextRetryAt - now));
      }
      if (Number.isFinite(minWait)) {
        scheduleSyncWorker(minWait);
      }
    }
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

function ensureLegacyDesignMigrated(order: OrderItem): OrderDesignVariant[] {
  if (Array.isArray(order.designs) && order.designs.length > 0) {
    return order.designs.map((d) => ({ ...d }));
  }
  const dir = safeOrderDir(order.id);
  const hasRootFiles =
    fs.existsSync(path.join(dir, 'design.json')) ||
    fs.existsSync(path.join(dir, 'mockup.png')) ||
    fs.existsSync(path.join(dir, 'laser-bw.png')) ||
    fs.existsSync(path.join(dir, 'laser.svg'));

  if (!order.hasDesignFile && !order.hasSvgFile && !hasRootFiles) {
    return [];
  }

  const designId = 'd-primary';
  const variantDir = safeOrderDesignDir(order.id, designId);
  fs.mkdirSync(variantDir, { recursive: true });

  const hasDesign = copyIfExists(path.join(dir, 'design.json'), path.join(variantDir, 'design.json'));
  copyIfExists(path.join(dir, 'mockup.png'), path.join(variantDir, 'mockup.png'));
  copyIfExists(path.join(dir, 'laser-bw.png'), path.join(variantDir, 'laser-bw.png'));
  const hasSvg = copyIfExists(path.join(dir, 'laser.svg'), path.join(variantDir, 'laser.svg'));

  let thumbUrl = order.thumbnailDataUrl;
  const rootThumb = findThumbFileInDir(dir);
  if (rootThumb && !findThumbFileInDir(variantDir)) {
    const ext = path.extname(rootThumb);
    copyIfExists(rootThumb, path.join(variantDir, `thumb${ext}`));
    thumbUrl = `/api/orders/${encodeURIComponent(order.id)}/designs/${encodeURIComponent(designId)}/thumb?v=${Date.now()}`;
  } else if (thumbUrl && thumbUrl.startsWith('data:image/')) {
    thumbUrl = persistThumbnailFile(
      variantDir,
      thumbUrl,
      `/api/orders/${encodeURIComponent(order.id)}/designs/${encodeURIComponent(designId)}/thumb`,
    );
  }

  return [
    {
      id: designId,
      label: 'แบบที่ 1',
      copies: Math.max(1, order.quantity || 1),
      woodShape: order.woodShape,
      styleType: order.styleType,
      engravedText: order.engravedText,
      thumbnailDataUrl: thumbUrl,
      hasDesignFile: hasDesign || Boolean(order.hasDesignFile),
      hasSvgFile: hasSvg || Boolean(order.hasSvgFile),
      rawFileCount: order.rawFileCount || 0,
      updatedAt: order.updatedAt || order.createdAt,
    },
  ];
}

function rebuildOrderDesignMirrors(order: OrderItem, _designs: OrderDesignVariant[]): void {
  try {
    removeObsoleteLegacyDesignCopies(order);
  } catch {
    // ignore cleanup failures
  }
}

function resolveCandidateFile(
  orderId: string,
  fileName: string,
  designId?: string,
  legacyCustomSuffix?: string,
): string | null {
  const dir = safeOrderDir(orderId);
  const candidates: string[] = [];
  if (designId) {
    candidates.push(path.join(safeOrderDesignDir(orderId, designId), fileName));
  }
  const order = readOrdersFile().find((o) => o.id === orderId);
  if (order) {
    for (const { dir: vDir } of getOrderedDesignDirs(order)) {
      candidates.push(path.join(vDir, fileName));
    }
  } else {
    const designsRoot = path.join(dir, 'designs');
    if (fs.existsSync(designsRoot)) {
      for (const entry of fs.readdirSync(designsRoot, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          candidates.push(path.join(designsRoot, entry.name, fileName));
        }
      }
    }
  }
  candidates.push(path.join(dir, fileName));

  const direct = candidates.find((p) => fs.existsSync(p));
  if (direct) return direct;

  if (legacyCustomSuffix) {
    const customDir = path.join(dir, '02_custom');
    if (fs.existsSync(customDir)) {
      const found = fs.readdirSync(customDir).find((f) => f.endsWith(legacyCustomSuffix));
      if (found) return path.join(customDir, found);
    }
  }
  return null;
}

export function getOrderDesignJson(orderId: string, designId?: string): { wood: unknown; layers: unknown[] } {
  const found = resolveCandidateFile(orderId, 'design.json', designId, '_design.json');
  if (!found) {
    throw new Error('ไม่พบไฟล์ออกแบบของออเดอร์นี้');
  }
  return JSON.parse(fs.readFileSync(found, 'utf8')) as { wood: unknown; layers: unknown[] };
}

export function getOrderSvgFile(orderId: string, designId?: string): { path: string; filename: string } {
  const orders = readOrdersFile();
  const order = orders.find((o) => o.id === orderId);
  const svgPath = resolveCandidateFile(orderId, 'laser.svg', designId, '_custom_lightburn.svg');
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
  const mockupPath = resolveCandidateFile(orderId, 'mockup.png', designId, '_custom_preview.png');
  if (!mockupPath) {
    throw new Error('ไม่พบภาพพรีวิวของออเดอร์นี้');
  }
  return mockupPath;
}

export function getOrderThumbFile(orderId: string, designId?: string): string {
  const dir = safeOrderDir(orderId);
  const searchDirs: string[] = [];

  if (designId) {
    searchDirs.push(safeOrderDesignDir(orderId, designId));
  }
  const order = readOrdersFile().find((o) => o.id === orderId);
  if (order) {
    for (const { dir: vDir } of getOrderedDesignDirs(order)) {
      searchDirs.push(vDir);
    }
  } else {
    const designsRoot = path.join(dir, 'designs');
    if (fs.existsSync(designsRoot)) {
      for (const entry of fs.readdirSync(designsRoot, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          searchDirs.push(path.join(designsRoot, entry.name));
        }
      }
    }
  }
  searchDirs.push(dir);

  for (const d of searchDirs) {
    const thumb = findThumbFileInDir(d);
    if (thumb) return thumb;
  }

  return getOrderMockupFile(orderId, designId);
}

export function getOrderPaymentSlipFile(orderId: string): string {
  const dir = safeOrderDir(orderId);
  for (const ext of ['png', 'jpg', 'webp']) {
    const p = path.join(dir, `payment-slip.${ext}`);
    if (fs.existsSync(p)) return p;
  }
  const customDir = path.join(dir, '02_custom');
  if (fs.existsSync(customDir)) {
    const slipCustom = fs.readdirSync(customDir).find((f) => f.includes('_payment_slip.'));
    if (slipCustom) return path.join(customDir, slipCustom);
  }
  throw new Error('ไม่พบภาพสลิปโอนเงินของออเดอร์นี้');
}

export function getOrderLaserBwFile(orderId: string, designId?: string): string {
  const bwPath = resolveCandidateFile(orderId, 'laser-bw.png', designId, '_custom_laser_bw.png');
  if (bwPath) return bwPath;

  const mockupPath = resolveCandidateFile(orderId, 'mockup.png', designId, '_custom_preview.png');
  if (mockupPath) return mockupPath;

  throw new Error('ไม่พบภาพลายเส้นสำหรับยิงเลเซอร์ของออเดอร์นี้');
}

type DriveAssetKind = 'design' | 'svg' | 'mockup' | 'laser-bw' | 'slip';
const driveRestoreInFlight = new Map<string, Promise<string | null>>();

function getDriveAssetExt(fileName?: string, mimeType?: string, fallback = 'png'): string {
  const lowerName = String(fileName || '').toLowerCase();
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return 'jpg';
  if (lowerName.endsWith('.webp')) return 'webp';
  if (lowerName.endsWith('.png')) return 'png';
  const lowerMime = String(mimeType || '').toLowerCase();
  if (lowerMime.includes('jpeg') || lowerMime.includes('jpg')) return 'jpg';
  if (lowerMime.includes('webp')) return 'webp';
  if (lowerMime.includes('png')) return 'png';
  return fallback;
}

async function tryRestoreOrderAssetFromDrive(
  orderId: string,
  assetKind: DriveAssetKind,
  designId?: string,
): Promise<string | null> {
  const key = `${orderId}::${assetKind}::${designId || ''}`;
  const existing = driveRestoreInFlight.get(key);
  if (existing) return existing;

  const task = (async (): Promise<string | null> => {
    const cfg = getConfig();
    if (!cfg.sheetWebhookUrl) return null;

    const order = readOrdersFile().find((o) => o.id === orderId);
    if (!order) return null;
    if (!order.driveFolderUrl && !order.sheetSynced) return null;

    let designIndex = 0;
    if (Array.isArray(order.designs) && order.designs.length > 1) {
      if (designId) {
        const idx = order.designs.findIndex((d) => d.id === designId);
        designIndex = idx >= 0 ? idx + 1 : 1;
      } else {
        designIndex = 1;
      }
    }

    const orderFolderName = `${order.queueNo}_${sanitizeCustomerFilePart(order.customerName)}`;
    const res = await postToGoogleSheet(cfg.sheetWebhookUrl, {
      action: 'getOrderAsset',
      driveFolderUrl: order.driveFolderUrl || '',
      orderFolderName,
      driveRootFolderId: cfg.driveRootFolderId,
      driveRootFolderName: cfg.driveRootFolderName || 'WoodLaser-Orders',
      assetKind,
      designIndex,
    });

    if (!res.ok || typeof res.data?.base64 !== 'string' || !res.data.base64) {
      return null;
    }

    const buf = Buffer.from(res.data.base64, 'base64');
    if (buf.length === 0) return null;

    const dir = safeOrderDir(order.id);
    let restoredPath = '';
    const targetDesignId =
      assetKind === 'slip'
        ? ''
        : designId || order.designs?.[0]?.id || 'd-primary';

    if (assetKind === 'slip') {
      const ext = getDriveAssetExt(
        typeof res.data.fileName === 'string' ? res.data.fileName : undefined,
        typeof res.data.mimeType === 'string' ? res.data.mimeType : undefined,
        'png',
      );
      fs.mkdirSync(dir, { recursive: true });
      restoredPath = path.join(dir, `payment-slip.${ext}`);
      fs.writeFileSync(restoredPath, buf);
    } else {
      const targetDir = safeOrderDesignDir(order.id, targetDesignId);
      fs.mkdirSync(targetDir, { recursive: true });
      const fileMap: Record<Exclude<DriveAssetKind, 'slip'>, string> = {
        design: 'design.json',
        svg: 'laser.svg',
        mockup: 'mockup.png',
        'laser-bw': 'laser-bw.png',
      };
      restoredPath = path.join(targetDir, fileMap[assetKind]);
      fs.writeFileSync(restoredPath, buf);
    }

    await ordersWriteQueue.runExclusive(() => {
      const latest = readOrdersFile();
      const idx = latest.findIndex((o) => o.id === orderId);
      if (idx === -1) return;
      const cur = latest[idx];
      const nextDesigns = Array.isArray(cur.designs)
        ? cur.designs.map((v) => {
            if (v.id !== targetDesignId) return v;
            return {
              ...v,
              ...(assetKind === 'design' ? { hasDesignFile: true } : {}),
              ...(assetKind === 'svg' ? { hasSvgFile: true } : {}),
            };
          })
        : undefined;

      const updated: OrderItem = {
        ...cur,
        ...(assetKind === 'design' ? { hasDesignFile: true, filesCleanedAt: undefined } : {}),
        ...(assetKind === 'svg' ? { hasSvgFile: true, filesCleanedAt: undefined } : {}),
        ...(assetKind === 'slip' ? { hasPaymentSlip: true } : {}),
        ...(nextDesigns ? { designs: nextDesigns } : {}),
      };
      const next = [...latest];
      next[idx] = updated;
      writeOrdersFile(next);
      writePerOrderMeta(updated);
    });

    return restoredPath;
  })().finally(() => {
    driveRestoreInFlight.delete(key);
  });

  driveRestoreInFlight.set(key, task);
  return task;
}

export async function getOrderDesignJsonWithDriveFallback(
  orderId: string,
  designId?: string,
): Promise<{ wood: unknown; layers: unknown[] }> {
  try {
    return getOrderDesignJson(orderId, designId);
  } catch (localErr) {
    const restored = await tryRestoreOrderAssetFromDrive(orderId, 'design', designId);
    if (restored) {
      return getOrderDesignJson(orderId, designId);
    }
    throw localErr;
  }
}

export async function getOrderSvgFileWithDriveFallback(
  orderId: string,
  designId?: string,
): Promise<{ path: string; filename: string }> {
  try {
    return getOrderSvgFile(orderId, designId);
  } catch (localErr) {
    const restored = await tryRestoreOrderAssetFromDrive(orderId, 'svg', designId);
    if (restored) {
      return getOrderSvgFile(orderId, designId);
    }
    throw localErr;
  }
}

export async function getOrderMockupFileWithDriveFallback(
  orderId: string,
  designId?: string,
): Promise<string> {
  try {
    return getOrderMockupFile(orderId, designId);
  } catch (localErr) {
    const restored = await tryRestoreOrderAssetFromDrive(orderId, 'mockup', designId);
    if (restored) {
      return getOrderMockupFile(orderId, designId);
    }
    throw localErr;
  }
}

export async function getOrderLaserBwFileWithDriveFallback(
  orderId: string,
  designId?: string,
): Promise<string> {
  try {
    return getOrderLaserBwFile(orderId, designId);
  } catch (localErr) {
    const restoredBw = await tryRestoreOrderAssetFromDrive(orderId, 'laser-bw', designId);
    if (restoredBw) {
      return getOrderLaserBwFile(orderId, designId);
    }
    const restoredMockup = await tryRestoreOrderAssetFromDrive(orderId, 'mockup', designId);
    if (restoredMockup) {
      return getOrderLaserBwFile(orderId, designId);
    }
    throw localErr;
  }
}

export async function getOrderPaymentSlipFileWithDriveFallback(orderId: string): Promise<string> {
  try {
    return getOrderPaymentSlipFile(orderId);
  } catch (localErr) {
    const restored = await tryRestoreOrderAssetFromDrive(orderId, 'slip');
    if (restored) {
      return getOrderPaymentSlipFile(orderId);
    }
    throw localErr;
  }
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

interface PreparedDiskAssets {
  hasDesignFile: boolean;
  hasSvgFile: boolean;
  hasPaymentSlip: boolean;
  rawFileCount: number;
  storedThumbUrl?: string;
  initialDesigns?: OrderDesignVariant[];
}

async function writeOrderDiskAssetsAsync(params: {
  id: string;
  queueNo: string;
  customerName: string;
  woodShape: string;
  styleType: string;
  engravedText: string;
  quantity: number;
  now: string;
  input: CreateOrderInput;
  tracedSvg: string | null;
}): Promise<PreparedDiskAssets> {
  const { id, queueNo, customerName, woodShape, styleType, engravedText, quantity, now, input, tracedSvg } = params;
  const filePrefix = `${queueNo}_${sanitizeCustomerFilePart(customerName)}`;
  const saveFilesToDrive = getConfig().saveFilesToDrive;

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

  const initialDesignId = 'd-1';
  let initialDesigns: OrderDesignVariant[] | undefined;

  const dir = safeOrderDir(id);
  fs.mkdirSync(dir, { recursive: true });

  const hasDesignAssets = Boolean(input.designSnapshot || input.mockupDataUrl || input.laserSvgParams);
  let storedThumbUrl: string | undefined;

  if (parsedSlip) {
    await storeOrderAssetBuffer({
      orderId: id,
      assetKind: 'slip',
      localPath: path.join(dir, `payment-slip.${parsedSlip.ext}`),
      buffer: parsedSlip.buffer,
      mimeType: parsedSlip.mimeType,
      saveFilesToDrive,
    });
    hasPaymentSlip = true;
  }

  if (hasDesignAssets) {
    const variantDir = safeOrderDesignDir(id, initialDesignId);
    fs.mkdirSync(variantDir, { recursive: true });

    if (input.designSnapshot) {
      const jsonStr = JSON.stringify(input.designSnapshot);
      await storeOrderAssetBuffer({
        orderId: id,
        designId: initialDesignId,
        assetKind: 'design_json',
        localPath: path.join(variantDir, 'design.json'),
        buffer: Buffer.from(jsonStr, 'utf8'),
        mimeType: 'application/json',
        saveFilesToDrive,
      });
      hasDesignFile = true;
    }
    if (input.mockupDataUrl) {
      const cleanPng = input.mockupDataUrl.replace(/^data:image\/\w+;base64,/, '');
      const buf = Buffer.from(cleanPng, 'base64');
      await storeOrderAssetBuffer({
        orderId: id,
        designId: initialDesignId,
        assetKind: 'mockup',
        localPath: path.join(variantDir, 'mockup.png'),
        buffer: buf,
        mimeType: 'image/png',
        saveFilesToDrive,
      });
    }
    if (input.laserSvgParams) {
      if (input.laserSvgParams.pngBase64) {
        const cleanBw = input.laserSvgParams.pngBase64.replace(/^data:image\/\w+;base64,/, '');
        const bwBuf = Buffer.from(cleanBw, 'base64');
        await storeOrderAssetBuffer({
          orderId: id,
          designId: initialDesignId,
          assetKind: 'laser_bw',
          localPath: path.join(variantDir, 'laser-bw.png'),
          buffer: bwBuf,
          mimeType: 'image/png',
          saveFilesToDrive,
        });
      }
      if (tracedSvg !== null) {
        await storeOrderAssetBuffer({
          orderId: id,
          designId: initialDesignId,
          assetKind: 'laser_svg',
          localPath: path.join(variantDir, 'laser.svg'),
          buffer: Buffer.from(tracedSvg, 'utf8'),
          mimeType: 'image/svg+xml',
          saveFilesToDrive,
        });
        hasSvgFile = true;
      }
    }
    if (input.thumbnailDataUrl) {
      storedThumbUrl = persistThumbnailFile(
        variantDir,
        input.thumbnailDataUrl,
        `/api/orders/${encodeURIComponent(id)}/designs/${encodeURIComponent(initialDesignId)}/thumb`,
      );
    }
  } else if (input.thumbnailDataUrl) {
    storedThumbUrl = persistThumbnailFile(
      dir,
      input.thumbnailDataUrl,
      `/api/orders/${encodeURIComponent(id)}/thumb`,
    );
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
      const assetKind: OrderAssetKind =
        roleSlug === 'signature' ? 'raw_signature' : roleSlug === 'secondary' ? 'raw_secondary' : 'raw_main';
      const labelSlug = rawImg.label ? sanitizeCustomerFilePart(rawImg.label).slice(0, 20) : '';
      const baseFileName = `${filePrefix}_raw_${String(idx).padStart(2, '0')}_${roleSlug}${labelSlug && labelSlug !== roleSlug ? `_${labelSlug}` : ''}.${parsed.ext}`;
      const stored = await storeOrderAssetBuffer({
        orderId: id,
        designId: initialDesignId,
        assetKind,
        localPath: path.join(rawDir, baseFileName),
        buffer: parsed.buffer,
        mimeType: parsed.mimeType,
        saveFilesToDrive,
      });
      manifest.push({
        fileName: path.basename(stored.localPath),
        mimeType: stored.mimeType,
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
        thumbnailDataUrl: storedThumbUrl,
        hasDesignFile,
        hasSvgFile,
        rawFileCount,
        updatedAt: now,
      },
    ];
  }

  return {
    hasDesignFile,
    hasSvgFile,
    hasPaymentSlip,
    rawFileCount,
    storedThumbUrl,
    initialDesigns,
  };
}

export async function createOrder(
  input: CreateOrderInput & { explicitQueueNo?: string },
): Promise<{ order: OrderItem; summary: OrderSummary }> {
  const incomingBytes = estimateOrderIncomingBytes(input);
  await ensureLocalStorageQuotaForIncomingBytes(incomingBytes);

  const svgPromise = input.laserSvgParams ? tracePngToLightBurnSvg(input.laserSvgParams) : Promise.resolve(null);
  const tracedSvg = await svgPromise;

  const dataRoot = getDataRootPath();
  const preDisk = getDiskSpaceInfo(dataRoot);
  const { softFreeBytes } = getAutoPruneThresholds();
  if (preDisk && (preDisk.availableBytes < softFreeBytes || preDisk.usedPercent >= 90)) {
    await runAutoPruneIfNeeded('low-disk');
  }

  const created = await ordersWriteQueue.runExclusive(async () => {
    const executeCreate = async () => {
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

      let queueNo = input.explicitQueueNo || '';
      if (!queueNo) {
        if (isDbReady()) {
          const seq = await getDb().transaction((tx) => reserveQueueSequenceInTx(tx, 1, orders));
          queueNo = formatQueueNo(seq);
        } else {
          queueNo = nextQueueNo(orders);
        }
      }

      const customerName = (input.customerName || '').trim() || 'ลูกค้าหน้าร้าน';
      const woodShape = (input.woodShape || '').trim() || 'สี่เหลี่ยมมุมมน';
      const styleType = (input.styleType || '').trim() || 'การ์ตูน AI';
      const engravedText = (input.engravedText || '').trim();
      const dir = safeOrderDir(id);

      try {
        const assets = await writeOrderDiskAssetsAsync({
          id,
          queueNo,
          customerName,
          woodShape,
          styleType,
          engravedText,
          quantity,
          now,
          input,
          tracedSvg,
        });

        const hasNfc = Boolean(input.hasNfc);
        const { nfcLinks, nfcLinkSummary } = hasNfc
          ? sanitizeNfcLinks(input.nfcLinks, input.nfcLink)
          : { nfcLinks: [], nfcLinkSummary: '' };

        const cfg = getConfig();
        const hasSheetWebhook = Boolean(cfg.sheetWebhookUrl);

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
          publicToken: crypto.randomBytes(8).toString('hex'),
          hasPaymentSlip: assets.hasPaymentSlip,
          thumbnailDataUrl: assets.storedThumbUrl,
          hasDesignFile: assets.hasDesignFile,
          hasSvgFile: assets.hasSvgFile,
          rawFileCount: assets.rawFileCount,
          ...(assets.initialDesigns ? { designs: assets.initialDesigns } : {}),
          sheetSynced: false,
          ...(hasSheetWebhook ? { syncPending: true } : {}),
        };

        await persistOrderToDb(order);
        const next = [order, ...orders];
        writeOrdersFile(next);
        writePerOrderMeta(order);

        return { order, summary: computeOrderSummary(next), hasSheetWebhook };
      } catch (err) {
        try {
          if (fs.existsSync(dir)) {
            fs.rmSync(dir, { recursive: true, force: true });
          }
        } catch {
          // ignore cleanup
        }
        throw err;
      }
    };

    try {
      return await executeCreate();
    } catch (err) {
      if (err instanceof StorageQuotaError) throw err;
      if (isEnospcError(err)) {
        const pruned = await runAutoPruneUnlocked('enospc', true);
        if (pruned && pruned.cleanedOrders > 0) {
          try {
            return await executeCreate();
          } catch (retryErr) {
            if (retryErr instanceof StorageQuotaError) throw retryErr;
            throw new Error(formatStorageAwareError(retryErr, 'บันทึกออเดอร์ไม่สำเร็จ'));
          }
        }
      }
      throw new Error(formatStorageAwareError(err, 'บันทึกออเดอร์ไม่สำเร็จ'));
    }
  });

  if (created.hasSheetWebhook) {
    enqueueOrderSync(created.order.id, true);
  }
  publishOrdersChanged({
    reason: 'order_created',
    orderId: created.order.id,
    queueNo: created.order.queueNo,
    customerName: created.order.customerName,
  });

  return { order: created.order, summary: created.summary };
}

export async function createOrdersBatch(
  inputs: CreateOrderInput[],
): Promise<{ created: OrderItem[]; orders: OrderItem[]; summary: OrderSummary }> {
  if (!Array.isArray(inputs) || inputs.length === 0) {
    throw new Error('กรุณาเพิ่มรายการสินค้าอย่างน้อย 1 รายการ');
  }
  const items = inputs.slice(0, 20);
  let startSeq: number | null = null;
  if (isDbReady() && items.length > 1) {
    startSeq = await getDb().transaction((tx) =>
      reserveQueueSequenceInTx(tx, items.length, readOrdersFile()),
    );
  }
  const leadQueueNo =
    items.length > 1 ? (startSeq !== null ? formatQueueNo(startSeq) : peekNextQueueNo()) : '';
  const created: OrderItem[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const orderGroup =
      items.length > 1 ? `${leadQueueNo} (${i + 1}/${items.length})` : item.orderGroup;
    const explicitQueueNo = startSeq !== null ? formatQueueNo(startSeq + i) : undefined;
    const { order } = await createOrder({
      ...item,
      orderGroup,
      explicitQueueNo,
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

export interface PublicCheckoutItemInput {
  productCategory?: 'keychain' | 'coaster';
  shapeId?: string;
  woodShape?: string;
  styleType?: string;
  engravedText?: string;
  hasNfc?: boolean;
  nfcLink?: string;
  nfcLinks?: Array<{ label: string; url: string }>;
  selectedAddonIds?: string[];
  quantity?: number;
  thumbnailDataUrl?: string;
  mockupDataUrl?: string;
  designSnapshot?: { wood: unknown; layers: unknown[] };
  laserSvgParams?: ExportSvgParams;
  rawImages?: RawOrderImageInput[];
}

export interface PublicCheckoutInput extends PublicCheckoutItemInput {
  customerName?: string;
  contact?: string;
  paymentStatus?: 'unpaid' | 'transfer' | 'cash';
  notes?: string;
  deliveryMethod?: 'pickup' | 'shipping';
  shippingAddress?: string;
  paymentSlipDataUrl?: string;
  pdpaConsentAccepted?: boolean;
  pdpaConsentVersion?: string;
  items?: PublicCheckoutItemInput[];
}

export async function atomicPublicCheckout(body: PublicCheckoutInput) {
  if (!body?.customerName?.trim()) {
    throw new Error('กรุณากรอกชื่อของคุณลูกค้าก่อนยืนยันสั่งทำ');
  }
  assertPdpaConsentIfRequired(body.pdpaConsentAccepted);

  const initialCfg = getConfig();
  const deliveryMethod: DeliveryMethod = body.deliveryMethod === 'shipping' ? 'shipping' : 'pickup';
  if (deliveryMethod === 'shipping') {
    if (!initialCfg.enableShipping) {
      throw new Error('ขณะนี้ปิดบริการจัดส่งกลับบ้านชั่วคราว');
    }
    if (!body.shippingAddress?.trim()) {
      throw new Error('กรุณากรอกที่อยู่สำหรับจัดส่งกลับบ้าน');
    }
  }

  const rawItems: PublicCheckoutItemInput[] =
    Array.isArray(body.items) && body.items.length > 0 ? body.items.slice(0, 20) : [body];

  // Step A: Trace SVG outside the DB transaction so CPU work never holds DB locks
  const tracedSvgs = await Promise.all(
    rawItems.map((item) =>
      item.laserSvgParams ? tracePngToLightBurnSvg(item.laserSvgParams) : Promise.resolve(null),
    ),
  );

  const dataRoot = getDataRootPath();
  const preDisk = getDiskSpaceInfo(dataRoot);
  const { softFreeBytes } = getAutoPruneThresholds();
  if (preDisk && (preDisk.availableBytes < softFreeBytes || preDisk.usedPercent >= 90)) {
    await runAutoPruneIfNeeded('low-disk');
  }

  let totalIncomingBytes = estimateDataUrlBytes(body.paymentSlipDataUrl);
  for (const item of rawItems) {
    totalIncomingBytes += estimateOrderIncomingBytes(item);
  }
  await ensureLocalStorageQuotaForIncomingBytes(totalIncomingBytes);

  if (body.paymentSlipDataUrl) {
    const parsedSlip = parseDataUrl(body.paymentSlipDataUrl);
    if (parsedSlip) {
      await checkSlipHashDuplicate(parsedSlip.buffer);
    }
  }

  const db = getDb();
  const committed = await db.transaction(async (tx) => {
    const kvRow = await tx.queryOne<{ value_json: string }>(
      `SELECT value_json FROM app_kv WHERE key_name = ?${buildForUpdateSuffix(tx.driver)}`,
      ['shop_settings'],
    );

    let cfg: AppConfig = initialCfg;
    if (kvRow?.value_json) {
      try {
        const parsed = JSON.parse(kvRow.value_json) as Partial<AppConfig>;
        cfg = { ...initialCfg, ...parsed };
      } catch {
        cfg = initialCfg;
      }
    }

    const shapeQtyMap = new Map<string, number>();
    const addonQtyMap = new Map<string, number>();
    let totalNfcQty = 0;
    let totalCartUnits = 0;

    const prepared = rawItems.map((item, idx) => {
      const blank = item.shapeId ? cfg.blankCatalog.find((b) => b.id === item.shapeId) : undefined;
      const category = blank ? blank.category : item.productCategory === 'coaster' ? 'coaster' : 'keychain';

      if (category === 'coaster' && !cfg.enableCoasters) {
        throw new Error('ขณะนี้ปิดรับสั่งทำที่รองแก้วไม้ชั่วคราว');
      }
      if (category === 'keychain' && !cfg.enableKeychains) {
        throw new Error('ขณะนี้ปิดรับสั่งทำพวงกุญแจไม้ชั่วคราว');
      }
      if (blank && !blank.enabled) {
        throw new Error(`รูปทรง "${blank.label}" ปิดจำหน่ายชั่วคราว`);
      }

      const quantity = Math.max(1, Math.min(99, Math.floor(Number(item.quantity) || 1)));
      totalCartUnits += quantity;
      const shapeKey = blank?.id || item.shapeId || '';
      if (shapeKey) {
        shapeQtyMap.set(shapeKey, (shapeQtyMap.get(shapeKey) || 0) + quantity);
      }

      const nfcEnabledForShop = cfg.enableNfc && initialCfg.featureFlags.nfcAddon;
      const hasNfc = category === 'keychain' ? Boolean(item.hasNfc) : false;
      if (hasNfc && !nfcEnabledForShop) {
        throw new Error('ขณะนี้ปิดตัวเลือกชิป NFC ชั่วคราว');
      }
      if (hasNfc) {
        totalNfcQty += quantity;
      }

      const selectedAddons: Array<{ id: string; label: string; price: number; cost: number }> = [];
      if (initialCfg.featureFlags.customAddons && Array.isArray(item.selectedAddonIds)) {
        const seenAddons = new Set<string>();
        for (const rawAddonId of item.selectedAddonIds) {
          const cleanId = typeof rawAddonId === 'string' ? rawAddonId.trim().toLowerCase() : '';
          if (!cleanId || seenAddons.has(cleanId)) continue;
          const addon = (cfg.customAddons || []).find((a) => a.id === cleanId);
          if (!addon || !addon.enabled) {
            throw new Error(`ตัวเลือกเสริม "${cleanId}" ปิดจำหน่ายชั่วคราว`);
          }
          if (addon.appliesTo !== 'all' && addon.appliesTo !== category) {
            continue;
          }
          seenAddons.add(cleanId);
          addonQtyMap.set(addon.id, (addonQtyMap.get(addon.id) || 0) + quantity);
          selectedAddons.push({ id: addon.id, label: addon.label, price: addon.price, cost: addon.cost });
        }
      }

      const basePrice =
        blank && typeof blank.priceOverride === 'number'
          ? blank.priceOverride
          : category === 'coaster'
            ? cfg.coasterPrice
            : cfg.keychainPrice;
      const baseCost =
        blank && typeof blank.costOverride === 'number'
          ? blank.costOverride
          : category === 'coaster'
            ? cfg.coasterCost
            : cfg.keychainCost;

      const addonsPrice = selectedAddons.reduce((s, a) => s + a.price, 0);
      const addonsCost = selectedAddons.reduce((s, a) => s + a.cost, 0);
      const unitPrice = basePrice + (hasNfc ? cfg.nfcAddonPrice : 0) + addonsPrice;
      const unitCost = baseCost + (hasNfc ? cfg.nfcChipCost : 0) + addonsCost;

      return {
        item,
        blank,
        category,
        quantity,
        hasNfc,
        selectedAddons,
        unitPrice,
        unitCost,
        tracedSvg: tracedSvgs[idx],
      };
    });

    // Resolve matching volume discount tier from total cart units
    const matchingDiscount = [...(cfg.volumeDiscounts || [])]
      .filter((t) => t.minQty <= totalCartUnits && t.discountPercent > 0)
      .sort((a, b) => b.minQty - a.minQty)[0] ?? null;

    // Lock all involved stock_items rows in deterministic alphabetical order
    const stockKeys = Array.from(shapeQtyMap.keys()).map((id) => `blank:${id}`);
    if (totalNfcQty > 0) stockKeys.push('addon:nfc');
    for (const addonId of addonQtyMap.keys()) {
      stockKeys.push(`addon:${addonId}`);
    }
    stockKeys.sort();

    const lockedStocks = new Map<string, number>();
    if (stockKeys.length > 0) {
      const placeholders = stockKeys.map(() => '?').join(', ');
      const rows = await tx.query<{ item_key: string; stock_qty: number }>(
        `SELECT item_key, stock_qty FROM stock_items WHERE item_key IN (${placeholders}) ORDER BY item_key${buildForUpdateSuffix(tx.driver)}`,
        stockKeys,
      );
      for (const r of rows) {
        lockedStocks.set(r.item_key, Number(r.stock_qty));
      }
    }

    for (const [shapeId, totalNeeded] of shapeQtyMap.entries()) {
      const blank = cfg.blankCatalog.find((b) => b.id === shapeId);
      const key = `blank:${shapeId}`;
      const currentStock = lockedStocks.has(key) ? lockedStocks.get(key)! : blank?.stock ?? -1;
      if (currentStock >= 0 && currentStock < totalNeeded) {
        const label = blank?.label || shapeId;
        throw new Error(
          currentStock === 0
            ? `สินค้า "${label}" หมดชั่วคราว`
            : `สินค้า "${label}" เหลือเพียง ${currentStock} ชิ้น ไม่พอสำหรับยอดสั่งรวม ${totalNeeded} ชิ้น`,
        );
      }
    }

    const currentNfcStock = lockedStocks.has('addon:nfc') ? lockedStocks.get('addon:nfc')! : cfg.nfcStock;
    if (totalNfcQty > 0 && currentNfcStock >= 0 && currentNfcStock < totalNfcQty) {
      throw new Error(
        currentNfcStock === 0
          ? 'ชิป NFC หมดชั่วคราว กรุณาสั่งแบบไม่มี NFC หรือเลือกแบบอื่น'
          : `ชิป NFC เหลือเพียง ${currentNfcStock} ชิ้น ไม่พอสำหรับยอดสั่งรวม ${totalNfcQty} ชิ้น`,
      );
    }

    for (const [addonId, totalNeeded] of addonQtyMap.entries()) {
      const addon = (cfg.customAddons || []).find((a) => a.id === addonId);
      const key = `addon:${addonId}`;
      const currentStock = lockedStocks.has(key) ? lockedStocks.get(key)! : addon?.stock ?? -1;
      if (currentStock >= 0 && currentStock < totalNeeded) {
        const label = addon?.label || addonId;
        throw new Error(
          currentStock === 0
            ? `ตัวเลือกเสริม "${label}" หมดชั่วคราว`
            : `ตัวเลือกเสริม "${label}" เหลือเพียง ${currentStock} ชิ้น ไม่พอสำหรับยอดสั่งรวม ${totalNeeded} ชิ้น`,
        );
      }
    }

    // Reserve contiguous queue numbers atomically
    const existingOrders = readOrdersFile();
    const startSeq = await reserveQueueSequenceInTx(tx, prepared.length, existingOrders);
    const leadQueueNo = formatQueueNo(startSeq);
    const now = new Date().toISOString();
    const totalShippingFee = deliveryMethod === 'shipping' ? cfg.shippingFee : 0;
    const customerName = body.customerName!.trim();
    const hasSheetWebhook = Boolean(cfg.sheetWebhookUrl);

    // Build and write orders + stock deductions inside the SAME transaction
    const upsertStockSql = buildUpsertStockSql(tx.driver);
    const updatedStockMap = new Map<string, number>();
    const updatedAddonStockMap = new Map<string, number>();

    for (const [shapeId, totalNeeded] of shapeQtyMap.entries()) {
      const key = `blank:${shapeId}`;
      const blank = cfg.blankCatalog.find((b) => b.id === shapeId);
      const before = lockedStocks.has(key) ? lockedStocks.get(key)! : blank?.stock ?? -1;
      if (before >= 0) {
        const after = Math.max(0, before - totalNeeded);
        updatedStockMap.set(key, after);
        await tx.execute(upsertStockSql, [key, after, now]);
        await tx.execute(
          `INSERT INTO stock_ledger (id, item_key, delta, balance_after, reason, order_id, actor, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            `led-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
            key,
            -totalNeeded,
            after,
            'customer_order',
            leadQueueNo,
            customerName.slice(0, 60),
            now,
          ],
        );
      }
    }

    let nextNfcStock = currentNfcStock;
    if (totalNfcQty > 0 && currentNfcStock >= 0) {
      nextNfcStock = Math.max(0, currentNfcStock - totalNfcQty);
      await tx.execute(upsertStockSql, ['addon:nfc', nextNfcStock, now]);
      await tx.execute(
        `INSERT INTO stock_ledger (id, item_key, delta, balance_after, reason, order_id, actor, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          `led-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
          'addon:nfc',
          -totalNfcQty,
          nextNfcStock,
          'customer_order',
          leadQueueNo,
          customerName.slice(0, 60),
          now,
        ],
      );
    }

    for (const [addonId, totalNeeded] of addonQtyMap.entries()) {
      const key = `addon:${addonId}`;
      const addon = (cfg.customAddons || []).find((a) => a.id === addonId);
      const before = lockedStocks.has(key) ? lockedStocks.get(key)! : addon?.stock ?? -1;
      if (before >= 0) {
        const after = Math.max(0, before - totalNeeded);
        updatedAddonStockMap.set(key, after);
        await tx.execute(upsertStockSql, [key, after, now]);
        await tx.execute(
          `INSERT INTO stock_ledger (id, item_key, delta, balance_after, reason, order_id, actor, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            `led-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
            key,
            -totalNeeded,
            after,
            'customer_order',
            leadQueueNo,
            customerName.slice(0, 60),
            now,
          ],
        );
      }
    }

    if (updatedStockMap.size > 0 || updatedAddonStockMap.size > 0 || nextNfcStock !== currentNfcStock) {
      const nextBlankCatalog = cfg.blankCatalog.map((b) => {
        const key = `blank:${b.id}`;
        return updatedStockMap.has(key) ? { ...b, stock: updatedStockMap.get(key)! } : b;
      });
      const nextCustomAddons = (cfg.customAddons || []).map((a) => {
        const key = `addon:${a.id}`;
        return updatedAddonStockMap.has(key) ? { ...a, stock: updatedAddonStockMap.get(key)! } : a;
      });
      const nextCfg: AppConfig = {
        ...cfg,
        nfcStock: nextNfcStock,
        blankCatalog: nextBlankCatalog,
        customAddons: nextCustomAddons,
      };
      await tx.execute(buildUpsertKvSql(tx.driver), ['shop_settings', JSON.stringify(nextCfg), now]);
    }

    const preparedRecords: Array<{
      order: OrderItem;
      input: CreateOrderInput;
      tracedSvg: string | null;
    }> = [];

    for (let idx = 0; idx < prepared.length; idx++) {
      const { item, blank, category, quantity, hasNfc, selectedAddons, unitPrice, unitCost, tracedSvg } = prepared[idx];
      const isFirst = idx === 0;
      const queueNo = formatQueueNo(startSeq + idx);
      const orderGroup = prepared.length > 1 ? `${leadQueueNo} (${idx + 1}/${prepared.length})` : undefined;
      const id = `ord-${Date.now().toString(36)}-${idx}-${crypto.randomBytes(2).toString('hex')}`;
      const publicToken = crypto.randomBytes(8).toString('hex');
      const shippingFee = isFirst ? totalShippingFee : 0;
      const shippingAddress = deliveryMethod === 'shipping' ? body.shippingAddress?.trim() || '' : '';
      const subtotal = quantity * unitPrice;
      const discountAmount = matchingDiscount
        ? Number(((subtotal * matchingDiscount.discountPercent) / 100).toFixed(2))
        : 0;
      const discountLabel = matchingDiscount
        ? matchingDiscount.label || `ส่วนลดสั่งครบ ${matchingDiscount.minQty} ชิ้น (-${matchingDiscount.discountPercent}%)`
        : undefined;
      const netMerchandise = Math.max(0, subtotal - discountAmount);
      const totalPrice = Number((netMerchandise + shippingFee).toFixed(2));
      const totalCost = Number((quantity * unitCost).toFixed(2));
      const profit = Number((netMerchandise - totalCost).toFixed(2));
      const woodShape = item.woodShape || blank?.label || (category === 'coaster' ? 'ที่รองแก้วไม้' : 'พวงกุญแจไม้');
      const styleType = item.styleType || 'ออกแบบเองหน้าเว็บ';
      const engravedText = (item.engravedText || '').trim();

      const { nfcLinks, nfcLinkSummary } = hasNfc
        ? sanitizeNfcLinks(item.nfcLinks, item.nfcLink)
        : { nfcLinks: [], nfcLinkSummary: '' };

      const hasDesignAssets = Boolean(item.designSnapshot || item.mockupDataUrl || item.laserSvgParams);
      const hasPaymentSlip = Boolean(isFirst && body.paymentSlipDataUrl);
      const addonSummaryNote =
        selectedAddons.length > 0
          ? `[เสริม: ${selectedAddons.map((a) => `${a.label} (+${a.price}฿)`).join(', ')}]`
          : '';
      const mergedNotes = [addonSummaryNote, (body.notes || '').trim()].filter(Boolean).join(' ');

      const createInput: CreateOrderInput = {
        source: 'customer',
        productCategory: category,
        customerName,
        contact: body.contact,
        woodShape,
        styleType,
        engravedText,
        hasNfc,
        nfcLink: item.nfcLink,
        nfcLinks: item.nfcLinks,
        quantity,
        unitPrice,
        unitCost,
        paymentStatus: body.paymentStatus || 'unpaid',
        status: 'pending',
        notes: mergedNotes,
        deliveryMethod,
        shippingFee,
        shippingAddress,
        orderGroup,
        paymentSlipDataUrl: isFirst ? body.paymentSlipDataUrl : undefined,
        thumbnailDataUrl: item.thumbnailDataUrl,
        mockupDataUrl: item.mockupDataUrl,
        designSnapshot: item.designSnapshot,
        laserSvgParams: item.laserSvgParams,
        rawImages: item.rawImages,
      };

      const order: OrderItem = {
        id,
        queueNo,
        createdAt: now,
        updatedAt: now,
        source: 'customer',
        productCategory: category,
        customerName,
        contact: (body.contact || '').trim(),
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
        paymentStatus: body.paymentStatus || 'unpaid',
        status: 'pending',
        notes: mergedNotes,
        deliveryMethod,
        shippingFee,
        shippingAddress,
        orderGroup,
        shapeId: blank?.id || item.shapeId,
        publicToken,
        hasPaymentSlip,
        ...(body.pdpaConsentAccepted
          ? {
              pdpaConsentAt: now,
              pdpaConsentVersion: body.pdpaConsentVersion || '2026-v1',
            }
          : {}),
        hasDesignFile: Boolean(item.designSnapshot),
        hasSvgFile: Boolean(item.laserSvgParams && tracedSvg !== null),
        rawFileCount: Array.isArray(item.rawImages) ? item.rawImages.length : 0,
        ...(selectedAddons.length > 0
          ? { selectedAddons: selectedAddons.map((a) => ({ id: a.id, label: a.label, price: a.price })) }
          : {}),
        ...(discountAmount > 0 ? { discountAmount, discountLabel } : {}),
        ...(hasDesignAssets
          ? {
              designs: [
                {
                  id: 'd-1',
                  label: 'แบบที่ 1',
                  copies: quantity,
                  woodShape,
                  styleType,
                  engravedText,
                  hasDesignFile: Boolean(item.designSnapshot),
                  hasSvgFile: Boolean(item.laserSvgParams && tracedSvg !== null),
                  rawFileCount: Array.isArray(item.rawImages) ? item.rawImages.length : 0,
                  updatedAt: now,
                },
              ],
            }
          : {}),
        sheetSynced: false,
        ...(hasSheetWebhook ? { syncPending: true } : {}),
      };

      await upsertOrderInTx(tx, order);
      preparedRecords.push({ order, input: createInput, tracedSvg });
    }

    return {
      preparedRecords,
      updatedStockMap,
      updatedAddonStockMap,
      nextNfcStock,
      totalShippingFee,
      hasSheetWebhook,
      now,
    };
  });

  // Step C: Post-commit memory cache sync, disk asset persistence, and SSE broadcast
  syncStockCacheFromValues(
    committed.updatedStockMap,
    committed.nextNfcStock,
    committed.updatedAddonStockMap,
  );

  const finalizedOrders: OrderItem[] = [];
  await ordersWriteQueue.runExclusive(async () => {
    for (const rec of committed.preparedRecords) {
      let finalOrder = rec.order;
      try {
        const assets = await writeOrderDiskAssetsAsync({
          id: rec.order.id,
          queueNo: rec.order.queueNo,
          customerName: rec.order.customerName,
          woodShape: rec.order.woodShape,
          styleType: rec.order.styleType,
          engravedText: rec.order.engravedText,
          quantity: rec.order.quantity,
          now: committed.now,
          input: rec.input,
          tracedSvg: rec.tracedSvg,
        });
        finalOrder = {
          ...rec.order,
          hasPaymentSlip: assets.hasPaymentSlip,
          thumbnailDataUrl: assets.storedThumbUrl,
          hasDesignFile: assets.hasDesignFile,
          hasSvgFile: assets.hasSvgFile,
          rawFileCount: assets.rawFileCount,
          ...(assets.initialDesigns ? { designs: assets.initialDesigns } : {}),
        };
        writePerOrderMeta(finalOrder);
        await persistOrderToDb(finalOrder);
      } catch {
        // DB transaction already committed; keep committed metadata
      }
      finalizedOrders.push(finalOrder);
    }

    const current = readOrdersFile();
    const reversedNew = [...finalizedOrders].reverse();
    writeOrdersFile([...reversedNew, ...current]);
  });

  if (committed.hasSheetWebhook) {
    for (const o of finalizedOrders) {
      enqueueOrderSync(o.id, true);
    }
  }

  publishCatalogUpdated('order_checkout');
  if (finalizedOrders[0]) {
    publishOrdersChanged({
      reason: 'order_created',
      orderId: finalizedOrders[0].id,
      queueNo: finalizedOrders[0].queueNo,
      customerName: finalizedOrders[0].customerName,
    });
  }

  const createdOrders = finalizedOrders.map((order) => ({
    id: order.id,
    queueNo: order.queueNo,
    createdAt: order.createdAt,
    customerName: order.customerName,
    woodShape: order.woodShape,
    engravedText: order.engravedText,
    hasNfc: order.hasNfc,
    quantity: order.quantity,
    unitPrice: order.unitPrice,
    totalPrice: order.totalPrice,
    shippingFee: order.shippingFee || 0,
    deliveryMethod: order.deliveryMethod || 'pickup',
    orderGroup: order.orderGroup,
    publicToken: order.publicToken,
    status: order.status,
    ...(order.selectedAddons ? { selectedAddons: order.selectedAddons } : {}),
    ...(order.discountAmount ? { discountAmount: order.discountAmount, discountLabel: order.discountLabel } : {}),
  }));

  const grandTotal = Number(createdOrders.reduce((sum, o) => sum + o.totalPrice, 0).toFixed(2));

  return {
    ok: true,
    order: createdOrders[0],
    orders: createdOrders,
    grandTotal,
    shippingFee: committed.totalShippingFee,
    deliveryMethod,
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
    filesCleanedAt: designs.some((d) => d.hasDesignFile || d.hasSvgFile) ? undefined : current.filesCleanedAt,
    updatedAt: now,
  };
}

export async function saveOrderDesign(
  orderId: string,
  input: SaveOrderDesignInput,
): Promise<{ order: OrderItem; design: OrderDesignVariant; summary: OrderSummary }> {
  if (!input?.designSnapshot) {
    throw new Error('ไม่พบข้อมูลแบบออกแบบสำหรับบันทึก');
  }

  await ensureLocalStorageQuotaForIncomingBytes(estimateOrderIncomingBytes(input));

  const tracedSvg = input.laserSvgParams ? await tracePngToLightBurnSvg(input.laserSvgParams) : null;

  const dataRoot = getDataRootPath();
  const preDisk = getDiskSpaceInfo(dataRoot);
  const { softFreeBytes } = getAutoPruneThresholds();
  if (preDisk && (preDisk.availableBytes < softFreeBytes || preDisk.usedPercent >= 90)) {
    await runAutoPruneIfNeeded('low-disk');
  }

  const result = await ordersWriteQueue.runExclusive(async () => {
    const executeSaveDesign = async () => {
      const orders = readOrdersFile();
      const idx = orders.findIndex((o) => o.id === orderId);
      if (idx === -1) {
        throw new Error('ไม่พบรายการออเดอร์นี้');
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
        if (tracedSvg !== null) {
          fs.writeFileSync(path.join(variantDir, 'laser.svg'), tracedSvg, 'utf8');
          hasSvgFile = true;
        }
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
      const storedVariantThumb = input.thumbnailDataUrl
        ? persistThumbnailFile(
            variantDir,
            input.thumbnailDataUrl,
            `/api/orders/${encodeURIComponent(current.id)}/designs/${encodeURIComponent(designId)}/thumb`,
          )
        : prevVariant?.thumbnailDataUrl;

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
        thumbnailDataUrl: storedVariantThumb,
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

      const summarized = summarizeOrderDesigns(current, nextDesigns, rawFileCount, now);
      rebuildOrderDesignMirrors(summarized, nextDesigns);

      const cfg = getConfig();
      const hasSheetWebhook = Boolean(cfg.sheetWebhookUrl);
      const updated: OrderItem = {
        ...summarized,
        ...(hasSheetWebhook ? { sheetSynced: false, syncPending: true, syncError: undefined } : {}),
      };

      const next = [...orders];
      next[idx] = updated;
      writeOrdersFile(next);
      writePerOrderMeta(updated);
      await persistOrderToDb(updated);

      return { order: updated, design: savedVariant, summary: computeOrderSummary(next), hasSheetWebhook };
    };

    try {
      return await executeSaveDesign();
    } catch (err) {
      if (err instanceof StorageQuotaError) throw err;
      if (isEnospcError(err)) {
        const pruned = await runAutoPruneUnlocked('enospc', true);
        if (pruned && pruned.cleanedOrders > 0) {
          try {
            return await executeSaveDesign();
          } catch (retryErr) {
            if (retryErr instanceof StorageQuotaError) throw retryErr;
            throw new Error(formatStorageAwareError(retryErr, 'บันทึกแบบลงออเดอร์ไม่สำเร็จ'));
          }
        }
      }
      throw new Error(formatStorageAwareError(err, 'บันทึกแบบลงออเดอร์ไม่สำเร็จ'));
    }
  });

  if (result.hasSheetWebhook) {
    enqueueOrderSync(result.order.id, true);
  }
  publishOrdersChanged({
    reason: 'order_design_saved',
    orderId: result.order.id,
    queueNo: result.order.queueNo,
  });

  return { order: result.order, design: result.design, summary: result.summary };
}

export async function updateOrderDesignMeta(
  orderId: string,
  designId: string,
  patch: { label?: string; copies?: number },
): Promise<{ order: OrderItem; design: OrderDesignVariant; summary: OrderSummary }> {
  const result = await ordersWriteQueue.runExclusive(async () => {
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

    const cfg = getConfig();
    const hasSheetWebhook = Boolean(cfg.sheetWebhookUrl);

    const updated: OrderItem = {
      ...current,
      designs,
      updatedAt: now,
      ...(hasSheetWebhook ? { sheetSynced: false, syncPending: true, syncError: undefined } : {}),
    };
    const next = [...orders];
    next[idx] = updated;
    writeOrdersFile(next);
    writePerOrderMeta(updated);
    await persistOrderToDb(updated);

    return { order: updated, design: updatedVariant, summary: computeOrderSummary(next), hasSheetWebhook };
  });

  if (result.hasSheetWebhook) {
    enqueueOrderSync(result.order.id, false);
  }
  publishOrdersChanged({
    reason: 'order_design_updated',
    orderId: result.order.id,
    queueNo: result.order.queueNo,
  });

  return { order: result.order, design: result.design, summary: result.summary };
}

export async function deleteOrderDesign(
  orderId: string,
  designId: string,
): Promise<{ order: OrderItem; summary: OrderSummary }> {
  const result = await ordersWriteQueue.runExclusive(async () => {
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
    const now = new Date().toISOString();
    const summarized = summarizeOrderDesigns(current, nextDesigns, current.rawFileCount || 0, now);
    if (nextDesigns.length === 0) {
      summarized.thumbnailDataUrl = undefined;
    }
    rebuildOrderDesignMirrors(summarized, nextDesigns);

    const cfg = getConfig();
    const hasSheetWebhook = Boolean(cfg.sheetWebhookUrl);
    const updated: OrderItem = {
      ...summarized,
      ...(hasSheetWebhook ? { sheetSynced: false, syncPending: true, syncError: undefined } : {}),
    };

    const next = [...orders];
    next[idx] = updated;
    writeOrdersFile(next);
    writePerOrderMeta(updated);
    await persistOrderToDb(updated);

    return { order: updated, summary: computeOrderSummary(next), hasSheetWebhook };
  });

  if (result.hasSheetWebhook) {
    enqueueOrderSync(result.order.id, true);
  }
  publishOrdersChanged({
    reason: 'order_design_deleted',
    orderId: result.order.id,
    queueNo: result.order.queueNo,
  });

  return { order: result.order, summary: result.summary };
}

export async function updateOrder(
  id: string,
  patch: Partial<CreateOrderInput> & {
    status?: OrderStatus;
    paymentStatus?: PaymentStatus;
    slipVerifiedAt?: string;
    slipTransRef?: string;
    slipVerifiedAmount?: number;
    slipProvider?: string;
  },
): Promise<{ order: OrderItem; summary: OrderSummary }> {
  const result = await ordersWriteQueue.runExclusive(async () => {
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
    let slipAdded = false;
    if (patch.paymentSlipDataUrl) {
      const parsedSlip = parseDataUrl(patch.paymentSlipDataUrl);
      if (!parsedSlip) {
        throw new Error('รูปแบบไฟล์สลิปโอนเงินไม่ถูกต้อง');
      }
      const dir = safeOrderDir(id);
      fs.mkdirSync(dir, { recursive: true });
      for (const ext of ['png', 'jpg', 'webp']) {
        removeIfExists(path.join(dir, `payment-slip.${ext}`));
      }
      const customDir = path.join(dir, '02_custom');
      if (fs.existsSync(customDir)) {
        for (const f of fs.readdirSync(customDir)) {
          if (f.includes('_payment_slip.')) {
            removeIfExists(path.join(customDir, f));
          }
        }
      }
      fs.writeFileSync(path.join(dir, `payment-slip.${parsedSlip.ext}`), parsedSlip.buffer);
      nextHasPaymentSlip = true;
      slipAdded = true;
    }

    const cfg = getConfig();
    const hasSheetWebhook = Boolean(cfg.sheetWebhookUrl);
    const now = new Date().toISOString();
    const nextStatus = patch.status ?? current.status;
    const transitioningToDone = current.status !== 'done' && nextStatus === 'done';
    const shouldRefundStock =
      current.status !== 'cancelled' && nextStatus === 'cancelled' && !current.stockRefundedAt;

    let refundCacheUpdate: {
      updatedStockMap: Map<string, number>;
      updatedAddonStockMap: Map<string, number>;
      nextNfcStock: number;
    } | null = null;
    let stockRefundedAt = current.stockRefundedAt;

    if (shouldRefundStock && isDbReady()) {
      const db = getDb();
      refundCacheUpdate = await db.transaction(async (tx) => {
        const kvRow = await tx.queryOne<{ value_json: string }>(
          `SELECT value_json FROM app_kv WHERE key_name = ?${buildForUpdateSuffix(tx.driver)}`,
          ['shop_settings'],
        );
        let txCfg: AppConfig = cfg;
        if (kvRow?.value_json) {
          try {
            txCfg = { ...cfg, ...(JSON.parse(kvRow.value_json) as Partial<AppConfig>) };
          } catch {
            txCfg = cfg;
          }
        }

        const upsertStockSql = buildUpsertStockSql(tx.driver);
        const updatedStockMap = new Map<string, number>();
        const updatedAddonStockMap = new Map<string, number>();
        const qtyToRestore = Math.max(1, Number(current.quantity) || 1);

        const targetBlank = (txCfg.blankCatalog || []).find(
          (b) => (current.shapeId && b.id === current.shapeId) || b.label === current.woodShape,
        );
        if (targetBlank) {
          const key = `blank:${targetBlank.id}`;
          const row = await tx.queryOne<{ stock_qty: number }>(
            `SELECT stock_qty FROM stock_items WHERE item_key = ?${buildForUpdateSuffix(tx.driver)}`,
            [key],
          );
          const before = row ? Number(row.stock_qty) : targetBlank.stock;
          if (before >= 0) {
            const after = before + qtyToRestore;
            updatedStockMap.set(key, after);
            await tx.execute(upsertStockSql, [key, after, now]);
            await tx.execute(
              `INSERT INTO stock_ledger (id, item_key, delta, balance_after, reason, order_id, actor, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                `led-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
                key,
                qtyToRestore,
                after,
                'order_cancelled_refund',
                current.queueNo,
                'system',
                now,
              ],
            );
          }
        }

        const nfcRow = await tx.queryOne<{ stock_qty: number }>(
          `SELECT stock_qty FROM stock_items WHERE item_key = ?${buildForUpdateSuffix(tx.driver)}`,
          ['addon:nfc'],
        );
        let nextNfcStock = nfcRow ? Number(nfcRow.stock_qty) : txCfg.nfcStock;
        if (current.hasNfc && nextNfcStock >= 0) {
          nextNfcStock = nextNfcStock + qtyToRestore;
          await tx.execute(upsertStockSql, ['addon:nfc', nextNfcStock, now]);
          await tx.execute(
            `INSERT INTO stock_ledger (id, item_key, delta, balance_after, reason, order_id, actor, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              `led-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
              'addon:nfc',
              qtyToRestore,
              nextNfcStock,
              'order_cancelled_refund',
              current.queueNo,
              'system',
              now,
            ],
          );
        }

        if (Array.isArray(current.selectedAddons)) {
          for (const sa of current.selectedAddons) {
            const key = `addon:${sa.id}`;
            const addonRow = await tx.queryOne<{ stock_qty: number }>(
              `SELECT stock_qty FROM stock_items WHERE item_key = ?${buildForUpdateSuffix(tx.driver)}`,
              [key],
            );
            const cfgAddon = (txCfg.customAddons || []).find((a) => a.id === sa.id);
            const before = addonRow ? Number(addonRow.stock_qty) : cfgAddon?.stock ?? -1;
            if (before >= 0) {
              const after = before + qtyToRestore;
              updatedAddonStockMap.set(key, after);
              await tx.execute(upsertStockSql, [key, after, now]);
              await tx.execute(
                `INSERT INTO stock_ledger (id, item_key, delta, balance_after, reason, order_id, actor, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                  `led-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
                  key,
                  qtyToRestore,
                  after,
                  'order_cancelled_refund',
                  current.queueNo,
                  'system',
                  now,
                ],
              );
            }
          }
        }

        if (
          updatedStockMap.size > 0 ||
          updatedAddonStockMap.size > 0 ||
          nextNfcStock !== txCfg.nfcStock
        ) {
          const nextBlankCatalog = txCfg.blankCatalog.map((b) => {
            const key = `blank:${b.id}`;
            return updatedStockMap.has(key) ? { ...b, stock: updatedStockMap.get(key)! } : b;
          });
          const nextCustomAddons = (txCfg.customAddons || []).map((a) => {
            const key = `addon:${a.id}`;
            return updatedAddonStockMap.has(key) ? { ...a, stock: updatedAddonStockMap.get(key)! } : a;
          });
          const nextTxCfg: AppConfig = {
            ...txCfg,
            nfcStock: nextNfcStock,
            blankCatalog: nextBlankCatalog,
            customAddons: nextCustomAddons,
          };
          await tx.execute(buildUpsertKvSql(tx.driver), [
            'shop_settings',
            JSON.stringify(nextTxCfg),
            now,
          ]);
        }

        return { updatedStockMap, updatedAddonStockMap, nextNfcStock };
      });
      stockRefundedAt = now;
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
      status: nextStatus,
      notes: patch.notes !== undefined ? patch.notes.trim() : current.notes,
      deliveryMethod: nextDeliveryMethod,
      shippingFee: nextShippingFee,
      shippingAddress: nextShippingAddress,
      hasPaymentSlip: nextHasPaymentSlip,
      ...(stockRefundedAt ? { stockRefundedAt } : {}),
      ...(patch.slipVerifiedAt ? { slipVerifiedAt: patch.slipVerifiedAt } : {}),
      ...(patch.slipTransRef ? { slipTransRef: patch.slipTransRef } : {}),
      ...(typeof patch.slipVerifiedAmount === 'number'
        ? { slipVerifiedAmount: patch.slipVerifiedAmount }
        : {}),
      ...(patch.slipProvider ? { slipProvider: patch.slipProvider } : {}),
      updatedAt: now,
      ...(hasSheetWebhook ? { sheetSynced: false, syncPending: true, syncError: undefined } : {}),
    };

    const next = [...orders];
    next[idx] = updated;
    writeOrdersFile(next);
    writePerOrderMeta(updated);
    await persistOrderToDb(updated);

    return {
      order: updated,
      summary: computeOrderSummary(next),
      hasSheetWebhook,
      slipAdded,
      refundCacheUpdate,
      transitioningToDone,
    };
  });

  if (result.refundCacheUpdate) {
    syncStockCacheFromValues(
      result.refundCacheUpdate.updatedStockMap,
      result.refundCacheUpdate.nextNfcStock,
      result.refundCacheUpdate.updatedAddonStockMap,
    );
    publishCatalogUpdated('order_cancelled_refund');
  }

  if (result.transitioningToDone) {
    void notifyOrderReady({
      id: result.order.id,
      queueNo: result.order.queueNo,
      customerName: result.order.customerName,
      woodShape: result.order.woodShape,
      publicToken: result.order.publicToken,
    });
  }

  if (result.hasSheetWebhook) {
    enqueueOrderSync(result.order.id, result.slipAdded);
  }
  publishOrdersChanged({
    reason: 'order_updated',
    orderId: result.order.id,
    queueNo: result.order.queueNo,
  });

  return { order: result.order, summary: result.summary };
}

export async function deleteOrder(id: string): Promise<{ orders: OrderItem[]; summary: OrderSummary }> {
  const { target, orders, summary } = await ordersWriteQueue.runExclusive(async () => {
    const currentOrders = readOrdersFile();
    const found = currentOrders.find((o) => o.id === id);
    const next = currentOrders.filter((o) => o.id !== id);
    writeOrdersFile(next);
    await deleteOrderFromDb(id);
    syncQueue.delete(id);

    try {
      const dir = safeOrderDir(id);
      if (fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    } catch {
      // ignore cleanup error
    }

    return { target: found, orders: next, summary: computeOrderSummary(next) };
  });

  const cfg = getConfig();
  if (target && cfg.sheetWebhookUrl) {
    await postToGoogleSheet(cfg.sheetWebhookUrl, {
      action: 'delete',
      queueNo: target.queueNo,
    });
  }
  publishOrdersChanged({
    reason: 'order_deleted',
    orderId: id,
    queueNo: target?.queueNo,
  });

  return { orders, summary };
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

  const ordersSnapshot = readOrdersFile();
  if (ordersSnapshot.length === 0) {
    return {
      ok: true,
      count: 0,
      message: 'ยังไม่มีรายการออเดอร์สำหรับซิงค์',
      orders: [],
    };
  }

  // Always send sequentially via upsert when Drive files are enabled or > 5 orders
  // so Google Apps Script does not exceed POST size or execution timeout limits.
  if (!cfg.saveFilesToDrive && ordersSnapshot.length <= 5) {
    const rows = [...ordersSnapshot].reverse().map((o) => toSheetRowObject(o, false));
    const res = await postToGoogleSheet(cfg.sheetWebhookUrl, {
      action: 'syncAll',
      orders: rows,
    });
    if (!res.ok) {
      throw new Error(res.message || 'ซิงค์ไปยัง Google Sheets ไม่สำเร็จ');
    }

    const resultsMap = (res.data?.results && typeof res.data.results === 'object' ? res.data.results : {}) as Record<
      string,
      { driveFolderUrl?: string; rawFolderUrl?: string; mockupUrl?: string; svgUrl?: string; driveError?: string }
    >;

    const updatedOrders = await ordersWriteQueue.runExclusive(() => {
      const latest = readOrdersFile();
      const next = latest.map((o) => {
        const a = resultsMap[o.queueNo];
        const driveError = a?.driveError ? String(a.driveError).trim() : '';
        const updated: OrderItem = {
          ...o,
          sheetSynced: true,
          syncPending: false,
          syncError: driveError ? `ซิงค์ชีตแล้ว แต่ Google Drive มีปัญหา: ${driveError}` : undefined,
          ...(a?.driveFolderUrl ? { driveFolderUrl: a.driveFolderUrl } : {}),
          ...(a?.rawFolderUrl ? { driveRawFolderUrl: a.rawFolderUrl } : {}),
          ...(a?.mockupUrl ? { driveMockupUrl: a.mockupUrl } : {}),
          ...(a?.svgUrl ? { driveSvgUrl: a.svgUrl } : {}),
        };
        writePerOrderMeta(updated);
        return updated;
      });
      writeOrdersFile(next);
      return next;
    });

    return {
      ok: true,
      count: updatedOrders.length,
      message: `ซิงค์ออเดอร์ทั้งหมด ${updatedOrders.length} รายการลง Google Sheets เรียบร้อย`,
      orders: updatedOrders,
    };
  }

  const chronological = [...ordersSnapshot].reverse();
  const patchMap = new Map<string, Partial<OrderItem>>();
  let syncedCount = 0;
  let driveWarningCount = 0;
  let failCount = 0;
  let firstError = '';

  for (const order of chronological) {
    const res = await postToGoogleSheet(cfg.sheetWebhookUrl, {
      action: 'upsert',
      order: toSheetRowObject(order, cfg.saveFilesToDrive),
    });

    if (res.ok) {
      syncedCount += 1;
      syncQueue.delete(order.id);
      const driveError =
        typeof res.data?.driveError === 'string' && res.data.driveError.trim()
          ? res.data.driveError.trim()
          : '';
      if (driveError) {
        driveWarningCount += 1;
        if (!firstError) firstError = driveError;
      }
      patchMap.set(order.id, {
        sheetSynced: true,
        syncPending: false,
        syncError: driveError ? `ซิงค์ชีตแล้ว แต่ Google Drive มีปัญหา: ${driveError}` : undefined,
        ...(typeof res.data?.driveFolderUrl === 'string' && res.data.driveFolderUrl
          ? { driveFolderUrl: res.data.driveFolderUrl }
          : {}),
        ...(typeof res.data?.rawFolderUrl === 'string' && res.data.rawFolderUrl
          ? { driveRawFolderUrl: res.data.rawFolderUrl }
          : {}),
        ...(typeof res.data?.mockupUrl === 'string' && res.data.mockupUrl
          ? { driveMockupUrl: res.data.mockupUrl }
          : {}),
        ...(typeof res.data?.svgUrl === 'string' && res.data.svgUrl
          ? { driveSvgUrl: res.data.svgUrl }
          : {}),
      });
    } else {
      failCount += 1;
      if (!firstError && res.message) firstError = res.message;
      patchMap.set(order.id, {
        sheetSynced: false,
        syncPending: false,
        syncError: res.message || 'ซิงค์ไม่สำเร็จ',
      });
    }
  }

  const finalOrders = await ordersWriteQueue.runExclusive(() => {
    const latest = readOrdersFile();
    const next = latest.map((o) => {
      const p = patchMap.get(o.id);
      if (!p) return o;
      const updated = { ...o, ...p };
      writePerOrderMeta(updated);
      return updated;
    });
    writeOrdersFile(next);
    return next;
  });

  if (syncedCount === 0 && failCount > 0) {
    throw new Error(firstError || 'ซิงค์ไปยัง Google Sheets ไม่สำเร็จ');
  }

  let message = `ซิงค์ออเดอร์ ${syncedCount}/${chronological.length} รายการลง Google Sheets เรียบร้อย`;
  if (cfg.saveFilesToDrive && driveWarningCount === 0 && failCount === 0) {
    message += ' (อัปโหลดไฟล์เข้า Google Drive ครบแล้ว)';
  } else if (driveWarningCount > 0) {
    message += ` — แต่ Google Drive มีปัญหา ${driveWarningCount} รายการ (${firstError})`;
  } else if (failCount > 0) {
    message += ` — ไม่สำเร็จ ${failCount} รายการ (${firstError})`;
  }

  return {
    ok: true,
    count: syncedCount,
    message,
    orders: finalOrders,
  };
}

const SHEET_CELL_MAX_CHARS = 45_000;

export async function prepareSettingsForSheetCell(
  settings: SettingsUpdatePayload,
): Promise<{ settings: SettingsUpdatePayload; qrOmitted: boolean }> {
  const out: SettingsUpdatePayload = { ...settings };
  if (JSON.stringify(out).length <= SHEET_CELL_MAX_CHARS) {
    return { settings: out, qrOmitted: false };
  }

  const rawQr = out.promptPayCustomQrDataUrl;
  if (typeof rawQr === 'string' && rawQr.startsWith('data:image/')) {
    const parsed = parseDataUrl(rawQr);
    if (parsed) {
      const candidates: string[] = [];
      try {
        const jpg420 = await sharp(parsed.buffer)
          .resize(420, 420, { fit: 'inside', withoutEnlargement: true })
          .flatten({ background: '#ffffff' })
          .jpeg({ quality: 78, mozjpeg: true })
          .toBuffer();
        candidates.push(`data:image/jpeg;base64,${jpg420.toString('base64')}`);
      } catch {
        // ignore
      }
      try {
        const png420 = await sharp(parsed.buffer)
          .resize(420, 420, { fit: 'inside', withoutEnlargement: true })
          .png({ compressionLevel: 9, palette: true, colors: 16 })
          .toBuffer();
        candidates.push(`data:image/png;base64,${png420.toString('base64')}`);
      } catch {
        // ignore
      }

      candidates.sort((a, b) => a.length - b.length);
      for (const cand of candidates) {
        const probe = { ...out, promptPayCustomQrDataUrl: cand };
        if (JSON.stringify(probe).length <= SHEET_CELL_MAX_CHARS) {
          return { settings: probe, qrOmitted: false };
        }
      }

      try {
        const jpg300 = await sharp(parsed.buffer)
          .resize(300, 300, { fit: 'inside', withoutEnlargement: true })
          .flatten({ background: '#ffffff' })
          .jpeg({ quality: 68, mozjpeg: true })
          .toBuffer();
        const cand300 = `data:image/jpeg;base64,${jpg300.toString('base64')}`;
        const probe300 = { ...out, promptPayCustomQrDataUrl: cand300 };
        if (JSON.stringify(probe300).length <= SHEET_CELL_MAX_CHARS) {
          return { settings: probe300, qrOmitted: false };
        }
      } catch {
        // ignore
      }
    }
  }

  // Fallback: omit oversized custom QR so Google Sheets 50,000-char cell limit is never exceeded
  out.promptPayCustomQrDataUrl = '';
  return { settings: out, qrOmitted: true };
}

export async function syncSettingsToGoogleSheet(): Promise<{ ok: boolean; message: string }> {
  const cfg = getConfig();
  if (!cfg.sheetWebhookUrl) {
    return { ok: false, message: 'ยังไม่ได้ตั้งค่า Google Apps Script Web App URL' };
  }
  const { settings, qrOmitted } = await prepareSettingsForSheetCell(getPortableSettingsSnapshot());
  const res = await postToGoogleSheet(cfg.sheetWebhookUrl, {
    action: 'saveSettings',
    settings,
    apiConfig: getApiSettingsSnapshot(),
  });
  if (!res.ok) {
    return { ok: false, message: res.message || 'ซิงค์การตั้งค่าขึ้น Google Sheets ไม่สำเร็จ' };
  }
  const baseMsg = res.message || 'ซิงค์การตั้งค่าร้านและ API ขึ้นชีต "Settings" แล้ว';
  return {
    ok: true,
    message: qrOmitted
      ? `${baseMsg} (ยกเว้นรูป QR PromptPay ขนาดใหญ่เกินลิมิตเซลล์ — ยังเก็บไว้ในเครื่องตามปกติ)`
      : baseMsg,
  };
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
    'promptPayCustomQrDataUrl',
  ] as const;
  for (const key of preserveIfBlankKeys) {
    const val = payload[key];
    if (typeof val === 'string' && !val.trim()) {
      delete payload[key];
    }
  }
  const updated = await saveSettingsAsync(payload);
  publishCatalogUpdated('settings_pulled');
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
  const versionNote =
    typeof res.data?.scriptVersion === 'number' && res.data.scriptVersion >= 2
      ? ''
      : ' (แนะนำอัปเดตโค้ด Apps Script เป็นเวอร์ชันล่าสุดเพื่อให้แจ้ง error ของ Drive ชัดเจน)';
  return {
    ok: true,
    message: `เชื่อมต่อ Google Sheets สำเร็จ! (สร้างหัวตารางอัตโนมัติในชีต "Orders" เรียบร้อย)${versionNote}`,
  };
}

export async function testDriveUpload(
  customWebhookUrl?: string,
  customFolderId?: string,
  customFolderName?: string,
): Promise<{ ok: boolean; message: string; folderName?: string; folderUrl?: string; error?: string }> {
  const cfg = getConfig();
  const url = (customWebhookUrl || cfg.sheetWebhookUrl || '').trim();
  if (!url) {
    return {
      ok: false,
      message: 'ยังไม่ได้ใส่ลิงก์ Google Apps Script Web App URL (ระบบอัปโหลดเข้า Drive ทำงานผ่าน Apps Script)',
      error: 'ยังไม่ได้ใส่ลิงก์ Google Apps Script Web App URL',
    };
  }

  const folderId = (customFolderId ?? cfg.driveRootFolderId ?? '').trim();
  const folderName = (customFolderName ?? cfg.driveRootFolderName ?? 'WoodLaser-Orders').trim() || 'WoodLaser-Orders';

  const res = await postToGoogleSheet(url, {
    action: 'testDrive',
    driveRootFolderId: folderId,
    driveRootFolderName: folderName,
  });

  if (!res.ok) {
    return {
      ok: false,
      message: res.message || 'ทดสอบอัปโหลดไฟล์ขึ้น Google Drive ไม่สำเร็จ',
      error: res.message || 'ทดสอบอัปโหลดไฟล์ขึ้น Google Drive ไม่สำเร็จ',
    };
  }

  if (typeof res.data?.folderUrl !== 'string' || !res.data.folderUrl) {
    return {
      ok: false,
      message:
        'โค้ด Google Apps Script ยังเป็นเวอร์ชันเก่า (ยังไม่รองรับคำสั่ง testDrive) กรุณาคัดลอกโค้ดใหม่จากหน้า "ลิงก์ Google Sheets" แล้ว Deploy New version',
      error: 'Apps Script เวอร์ชันเก่า',
    };
  }

  return {
    ok: true,
    message:
      typeof res.data.message === 'string' && res.data.message
        ? res.data.message
        : `ทดสอบสร้างไฟล์ใน Google Drive โฟลเดอร์ "${res.data.folderName || folderName}" สำเร็จ!`,
    folderName: typeof res.data.folderName === 'string' ? res.data.folderName : folderName,
    folderUrl: res.data.folderUrl,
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
    'วิธีรับสินค้า',
    'ค่าส่ง',
    'ที่อยู่จัดส่ง',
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
        row.deliveryMethod,
        row.shippingFee,
        row.shippingAddress,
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

      if (Array.isArray(order.designs) && order.designs.length > 0) {
        const prefixBase = `${order.queueNo}_${sanitizeCustomerFilePart(order.customerName)}`;
        const multi = order.designs.length > 1;
        let foundAnyVariantFile = false;
        for (let i = 0; i < order.designs.length; i++) {
          const d = order.designs[i];
          const vDir = safeOrderDesignDir(order.id, d.id);
          const tag = multi ? `_${`d${String(i + 1).padStart(2, '0')}`}` : '';
          if (fs.existsSync(path.join(vDir, 'laser-bw.png'))) {
            foundAnyVariantFile = true;
            entries.push({
              orderId: order.id,
              queueNo: order.queueNo,
              customerName: order.customerName,
              woodShape: d.woodShape || order.woodShape,
              designId: d.id,
              designLabel: d.label,
              fileName: `${prefixBase}${tag}_custom_laser_bw.png`,
              kind: 'laser-bw',
              localUrl: `/api/orders/${encodeURIComponent(order.id)}/designs/${encodeURIComponent(d.id)}/laser-bw`,
            });
          }
          if (fs.existsSync(path.join(vDir, 'mockup.png'))) {
            foundAnyVariantFile = true;
            entries.push({
              orderId: order.id,
              queueNo: order.queueNo,
              customerName: order.customerName,
              woodShape: d.woodShape || order.woodShape,
              designId: d.id,
              designLabel: d.label,
              fileName: `${prefixBase}${tag}_custom_preview.png`,
              kind: 'preview',
              localUrl: `/api/orders/${encodeURIComponent(order.id)}/designs/${encodeURIComponent(d.id)}/mockup`,
            });
          }
        }
        if (foundAnyVariantFile) continue;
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

const HEAVY_VARIANT_FILES = ['design.json', 'mockup.png', 'laser-bw.png', 'laser.svg'];
const HEAVY_ROOT_FILES = [
  'design.json',
  'mockup.png',
  'laser-bw.png',
  'laser.svg',
  'payment-slip.png',
  'payment-slip.jpg',
  'payment-slip.webp',
];

function collectCleanableTargetsForOrder(order: OrderItem): { files: string[]; dirs: string[]; totalBytes: number } {
  const files: string[] = [];
  const dirs: string[] = [];
  let totalBytes = 0;

  try {
    const dir = safeOrderDir(order.id);
    if (!fs.existsSync(dir)) return { files, dirs, totalBytes };

    for (const fName of HEAVY_ROOT_FILES) {
      const p = path.join(dir, fName);
      if (fs.existsSync(p)) {
        try {
          totalBytes += fs.statSync(p).size;
          files.push(p);
        } catch {
          // ignore
        }
      }
    }

    for (const sub of ['01_raw', '02_custom']) {
      const subDir = path.join(dir, sub);
      if (fs.existsSync(subDir)) {
        totalBytes += computeDirectorySizeBytes(subDir);
        dirs.push(subDir);
      }
    }

    for (const { dir: vDir } of getOrderedDesignDirs(order)) {
      if (!fs.existsSync(vDir)) continue;
      for (const fName of HEAVY_VARIANT_FILES) {
        const p = path.join(vDir, fName);
        if (fs.existsSync(p)) {
          try {
            totalBytes += fs.statSync(p).size;
            files.push(p);
          } catch {
            // ignore
          }
        }
      }
    }
  } catch {
    // ignore invalid dir
  }

  return { files, dirs, totalBytes };
}

function isOrderCleanable(order: OrderItem, options?: CleanupOrderFilesOptions): boolean {
  if (order.status !== 'done' && order.status !== 'cancelled') return false;
  if (options?.onlySynced && !order.sheetSynced) return false;
  if (options?.minAgeDays && options.minAgeDays > 0) {
    const refTs = Date.parse(order.updatedAt || order.createdAt || '');
    const cutoff = Date.now() - options.minAgeDays * 86_400_000;
    if (!Number.isFinite(refTs) || refTs > cutoff) return false;
  }
  return true;
}

function getDataRootPath(): string {
  return getDataDir() ? path.resolve(getDataDir()!) : path.resolve(process.cwd(), 'server');
}

function getAutoPruneThresholds() {
  const parseMb = (raw: string | undefined, fallbackMb: number): number => {
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : fallbackMb;
  };
  const softFreeMb = parseMb(process.env.AUTO_PRUNE_SOFT_FREE_MB, 1536);
  const targetFreeMb = Math.max(softFreeMb, parseMb(process.env.AUTO_PRUNE_TARGET_FREE_MB, 2048));
  const criticalFreeMb = Math.min(softFreeMb, parseMb(process.env.AUTO_PRUNE_CRITICAL_FREE_MB, 512));
  return {
    softFreeBytes: softFreeMb * 1024 * 1024,
    targetFreeBytes: targetFreeMb * 1024 * 1024,
    criticalFreeBytes: criticalFreeMb * 1024 * 1024,
  };
}

function pruneSingleOrderFilesInPlace(order: OrderItem, now: string): { updated: OrderItem; freedBytes: number } {
  const targets = collectCleanableTargetsForOrder(order);
  if (targets.totalBytes <= 0 && targets.files.length === 0 && targets.dirs.length === 0) {
    return { updated: order, freedBytes: 0 };
  }

  for (const f of targets.files) {
    try {
      fs.rmSync(f, { force: true });
    } catch {
      // ignore
    }
  }
  for (const d of targets.dirs) {
    try {
      fs.rmSync(d, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }

  const updatedDesigns = Array.isArray(order.designs)
    ? order.designs.map((v) => ({
        ...v,
        hasDesignFile: false,
        hasSvgFile: false,
        rawFileCount: 0,
      }))
    : undefined;

  const updated: OrderItem = {
    ...order,
    hasDesignFile: false,
    hasSvgFile: false,
    hasPaymentSlip: false,
    rawFileCount: 0,
    ...(updatedDesigns ? { designs: updatedDesigns } : {}),
    filesCleanedAt: now,
  };
  writePerOrderMeta(updated);
  return { updated, freedBytes: targets.totalBytes };
}

async function runAutoPruneUnlocked(
  reason: 'low-disk' | 'critical-disk' | 'enospc' | 'quota-limit',
  forceCritical = false,
  incomingNeededBytes = 0,
): Promise<AutoPruneEvent | null> {
  const disk = getDiskSpaceInfo(getDataRootPath());
  const { softFreeBytes, targetFreeBytes, criticalFreeBytes } = getAutoPruneThresholds();
  const isCritical =
    forceCritical || (disk !== null && (disk.availableBytes < criticalFreeBytes || disk.usedPercent >= 95));
  const isLow =
    isCritical || (disk !== null && (disk.availableBytes < softFreeBytes || disk.usedPercent >= 90));

  const localQuota = getLocalQuotaStatus();
  const quotaSoftBytes =
    localQuota.enabled && localQuota.quotaBytes !== null ? Math.floor(localQuota.quotaBytes * 0.85) : null;
  const quotaTargetBytes =
    localQuota.enabled && localQuota.quotaBytes !== null
      ? Math.max(0, Math.min(Math.floor(localQuota.quotaBytes * 0.7), localQuota.quotaBytes - incomingNeededBytes))
      : null;
  const quotaOverSoft =
    localQuota.enabled &&
    localQuota.policy === 'auto-prune' &&
    localQuota.quotaBytes !== null &&
    (reason === 'quota-limit' ||
      localQuota.usedBytes + incomingNeededBytes >= (quotaSoftBytes ?? localQuota.quotaBytes));

  if (!isLow && !quotaOverSoft) return null;

  const currentOrders = readOrdersFile();
  const now = new Date().toISOString();
  const candidates = currentOrders
    .filter((o) => o.status === 'done' || o.status === 'cancelled')
    .sort((a, b) =>
      String(a.createdAt || a.updatedAt || '').localeCompare(String(b.createdAt || b.updatedAt || '')),
    );

  const updatedById = new Map<string, OrderItem>();
  let availablePlusFreed = disk ? disk.availableBytes : 0;
  let currentQuotaUsed = localQuota.usedBytes;
  let totalCleaned = 0;
  let totalFreed = 0;
  let tier2Count = 0;

  const stillNeedsPruning = () => {
    const needsDisk = isLow && (forceCritical || availablePlusFreed < targetFreeBytes);
    const needsQuota =
      quotaOverSoft && quotaTargetBytes !== null && currentQuotaUsed > quotaTargetBytes;
    return needsDisk || needsQuota;
  };

  // Tier 1: oldest completed orders already safely synced to Google Sheets & Drive
  for (const order of candidates) {
    if (!stillNeedsPruning()) break;
    if (!(order.sheetSynced && Boolean(order.driveFolderUrl))) continue;
    const { updated, freedBytes } = pruneSingleOrderFilesInPlace(order, now);
    if (freedBytes > 0) {
      updatedById.set(order.id, updated);
      totalCleaned += 1;
      totalFreed += freedBytes;
      availablePlusFreed += freedBytes;
      currentQuotaUsed = Math.max(0, currentQuotaUsed - freedBytes);
    }
  }

  // Tier 2: in critical low-disk, ENOSPC, or quota-limit, clean remaining completed/cancelled orders
  if ((isCritical || quotaOverSoft) && stillNeedsPruning()) {
    for (const order of candidates) {
      if (!stillNeedsPruning()) break;
      if (updatedById.has(order.id)) continue;
      const { updated, freedBytes } = pruneSingleOrderFilesInPlace(order, now);
      if (freedBytes > 0) {
        updatedById.set(order.id, updated);
        totalCleaned += 1;
        tier2Count += 1;
        totalFreed += freedBytes;
        availablePlusFreed += freedBytes;
        currentQuotaUsed = Math.max(0, currentQuotaUsed - freedBytes);
      }
    }
  }

  if (totalCleaned === 0) return null;

  const nextOrders = currentOrders.map((o) => updatedById.get(o.id) ?? o);
  writeOrdersFile(nextOrders);
  if (isDbReady()) {
    const db = getDb();
    for (const touched of updatedById.values()) {
      await db
        .execute(`DELETE FROM order_assets WHERE order_id = ? AND storage_driver != 's3'`, [touched.id])
        .catch(() => {});
      await persistOrderToDb(touched).catch(() => {});
    }
  }

  const event: AutoPruneEvent = {
    at: now,
    reason: reason === 'quota-limit' ? 'quota-limit' : isCritical && reason === 'low-disk' ? 'critical-disk' : reason,
    cleanedOrders: totalCleaned,
    freedBytes: totalFreed,
    tier: tier2Count > 0 ? 'all-completed' : 'synced-only',
  };
  lastAutoPruneEvent = event;
  console.warn(
    `[storage] Auto-pruned ${event.cleanedOrders} completed order(s) (${(event.freedBytes / 1024 / 1024).toFixed(2)} MB, tier=${event.tier}, reason=${event.reason})`,
  );
  return event;
}

export async function runAutoPruneIfNeeded(
  reason: 'low-disk' | 'critical-disk' | 'enospc' | 'quota-limit' = 'low-disk',
  forceCritical = false,
  incomingNeededBytes = 0,
): Promise<AutoPruneEvent | null> {
  if (autoPruneInFlight) return autoPruneInFlight;
  autoPruneInFlight = ordersWriteQueue
    .runExclusive(() => runAutoPruneUnlocked(reason, forceCritical, incomingNeededBytes))
    .finally(() => {
      autoPruneInFlight = null;
    });
  return autoPruneInFlight;
}

export function startStorageWatchdog(): void {
  if (watchdogStarted) return;
  watchdogStarted = true;
  const bootTimer = setTimeout(() => {
    void purgeExpiredOrderAssets()
      .catch(() => {})
      .then(() => runAutoPruneIfNeeded('low-disk'));
  }, 2_000);
  if (typeof bootTimer.unref === 'function') bootTimer.unref();

  const interval = setInterval(() => {
    void purgeExpiredOrderAssets()
      .catch(() => {})
      .then(() => runAutoPruneIfNeeded('low-disk'));
  }, 10 * 60 * 1000);
  if (typeof interval.unref === 'function') interval.unref();
}

export function getStorageStatus(): StorageStatusResponse {
  const orders = readOrdersFile();
  const dataRoot = getDataRootPath();
  const disk = getDiskSpaceInfo(dataRoot);
  const localQuota = getLocalQuotaStatus();
  let ordersJsonBytes = 0;
  try {
    if (fs.existsSync(ORDERS_PATH)) {
      ordersJsonBytes = fs.statSync(ORDERS_PATH).size;
    }
  } catch {
    ordersJsonBytes = 0;
  }
  const orderDesignsBytes = computeDirectorySizeBytes(ORDER_DESIGNS_DIR);

  let cleanableOrderCount = 0;
  let cleanableBytes = 0;
  let cleanableSyncedOrderCount = 0;
  let cleanableSyncedBytes = 0;

  for (const order of orders) {
    if (!isOrderCleanable(order)) continue;
    const { totalBytes } = collectCleanableTargetsForOrder(order);
    if (totalBytes <= 0) continue;
    cleanableOrderCount += 1;
    cleanableBytes += totalBytes;
    if (order.sheetSynced) {
      cleanableSyncedOrderCount += 1;
      cleanableSyncedBytes += totalBytes;
    }
  }

  let warningLevel: 'ok' | 'warn' | 'critical' = 'ok';
  if (disk) {
    if (disk.availableBytes < 500 * 1024 * 1024 || disk.usedPercent >= 95) {
      warningLevel = 'critical';
    } else if (disk.availableBytes < 2 * 1024 * 1024 * 1024 || disk.usedPercent >= 85) {
      warningLevel = 'warn';
    }
  }
  if (localQuota.warningLevel === 'critical') {
    warningLevel = 'critical';
  } else if (localQuota.warningLevel === 'warn' && warningLevel === 'ok') {
    warningLevel = 'warn';
  }

  return {
    dataDir: dataRoot,
    disk,
    ordersJsonBytes,
    orderDesignsBytes,
    orderCount: orders.length,
    cleanableOrderCount,
    cleanableBytes,
    cleanableSyncedOrderCount,
    cleanableSyncedBytes,
    syncQueue: {
      pendingCount: syncQueue.size,
      activeOrderId: activeSyncOrderId,
      isRunning: syncWorkerRunning,
    },
    warningLevel,
    autoPruneEnabled: localQuota.policy !== 'reject',
    lastAutoPrune: lastAutoPruneEvent,
    localQuota,
  };
}

export async function cleanupOrderFiles(
  options: CleanupOrderFilesOptions = {},
): Promise<CleanupOrderFilesResult> {
  const { cleanedOrders, freedBytes, orders, summary } = await ordersWriteQueue.runExclusive(async () => {
    const currentOrders = readOrdersFile();
    const now = new Date().toISOString();
    let count = 0;
    let freed = 0;
    const touchedOrders: OrderItem[] = [];

    const nextOrders = currentOrders.map((order) => {
      if (!isOrderCleanable(order, options)) return order;
      const targets = collectCleanableTargetsForOrder(order);
      if (targets.totalBytes <= 0 && targets.files.length === 0 && targets.dirs.length === 0) {
        return order;
      }

      for (const f of targets.files) {
        try {
          fs.rmSync(f, { force: true });
        } catch {
          // ignore
        }
      }
      for (const d of targets.dirs) {
        try {
          fs.rmSync(d, { recursive: true, force: true });
        } catch {
          // ignore
        }
      }

      count += 1;
      freed += targets.totalBytes;

      const updatedDesigns = Array.isArray(order.designs)
        ? order.designs.map((v) => ({
            ...v,
            hasDesignFile: false,
            hasSvgFile: false,
            rawFileCount: 0,
          }))
        : undefined;

      const updated: OrderItem = {
        ...order,
        hasDesignFile: false,
        hasSvgFile: false,
        hasPaymentSlip: false,
        rawFileCount: 0,
        ...(updatedDesigns ? { designs: updatedDesigns } : {}),
        filesCleanedAt: now,
      };
      writePerOrderMeta(updated);
      touchedOrders.push(updated);
      return updated;
    });

    if (count > 0) {
      writeOrdersFile(nextOrders);
      for (const touched of touchedOrders) {
        await persistOrderToDb(touched);
      }
    }

    return {
      cleanedOrders: count,
      freedBytes: freed,
      orders: nextOrders,
      summary: computeOrderSummary(nextOrders),
    };
  });

  return {
    ok: true,
    cleanedOrders,
    freedBytes,
    orders,
    summary,
    storage: getStorageStatus(),
  };
}

export function initOrdersStorage(): {
  migratedThumbnails: number;
  deduplicatedOrders: number;
  orderCount: number;
} {
  const orders = readOrdersFile();
  let migratedThumbnails = 0;
  let deduplicatedOrders = 0;
  let listChanged = false;

  const nextOrders = orders.map((order) => {
    let changed = false;
    let nextOrder: OrderItem = { ...order };

    try {
      const dir = safeOrderDir(nextOrder.id);
      fs.mkdirSync(dir, { recursive: true });

      // Migrate legacy root design files into designs/d-primary if no designs[] exist yet
      if ((!nextOrder.designs || nextOrder.designs.length === 0) && (nextOrder.hasDesignFile || nextOrder.hasSvgFile)) {
        const hadInlineThumb = Boolean(nextOrder.thumbnailDataUrl && nextOrder.thumbnailDataUrl.startsWith('data:image/'));
        const migrated = ensureLegacyDesignMigrated(nextOrder);
        if (migrated.length > 0) {
          nextOrder.designs = migrated;
          if (migrated[0]?.thumbnailDataUrl) {
            nextOrder.thumbnailDataUrl = migrated[0].thumbnailDataUrl;
          }
          if (hadInlineThumb && nextOrder.thumbnailDataUrl && !nextOrder.thumbnailDataUrl.startsWith('data:image/')) {
            migratedThumbnails += 1;
          }
          changed = true;
        }
      }

      // Extract inline base64 thumbnails out of orders.json
      if (Array.isArray(nextOrder.designs) && nextOrder.designs.length > 0) {
        const updatedDesigns = nextOrder.designs.map((d) => {
          const vDir = safeOrderDesignDir(nextOrder.id, d.id);
          if (d.thumbnailDataUrl && d.thumbnailDataUrl.startsWith('data:image/')) {
            const url = persistThumbnailFile(
              vDir,
              d.thumbnailDataUrl,
              `/api/orders/${encodeURIComponent(nextOrder.id)}/designs/${encodeURIComponent(d.id)}/thumb`,
            );
            if (url) {
              migratedThumbnails += 1;
              changed = true;
              return { ...d, thumbnailDataUrl: url };
            }
          }
          return d;
        });
        nextOrder.designs = updatedDesigns;
        if (nextOrder.thumbnailDataUrl && nextOrder.thumbnailDataUrl.startsWith('data:image/')) {
          const firstUrl = updatedDesigns[0]?.thumbnailDataUrl;
          if (firstUrl && !firstUrl.startsWith('data:image/')) {
            nextOrder.thumbnailDataUrl = firstUrl;
          } else {
            const url = persistThumbnailFile(
              safeOrderDesignDir(nextOrder.id, updatedDesigns[0].id),
              nextOrder.thumbnailDataUrl,
              `/api/orders/${encodeURIComponent(nextOrder.id)}/designs/${encodeURIComponent(updatedDesigns[0].id)}/thumb`,
            );
            if (url) {
              nextOrder.thumbnailDataUrl = url;
              if (!updatedDesigns[0].thumbnailDataUrl) {
                updatedDesigns[0] = { ...updatedDesigns[0], thumbnailDataUrl: url };
                nextOrder.designs = updatedDesigns;
              }
            }
          }
          migratedThumbnails += 1;
          changed = true;
        }
      } else if (nextOrder.thumbnailDataUrl && nextOrder.thumbnailDataUrl.startsWith('data:image/')) {
        const url = persistThumbnailFile(
          dir,
          nextOrder.thumbnailDataUrl,
          `/api/orders/${encodeURIComponent(nextOrder.id)}/thumb`,
        );
        if (url) {
          nextOrder.thumbnailDataUrl = url;
          migratedThumbnails += 1;
          changed = true;
        }
      }

      // Safely remove legacy 3x duplicates only when canonical files exist in designs/
      const beforeRootExists =
        fs.existsSync(path.join(dir, 'design.json')) ||
        fs.existsSync(path.join(dir, 'mockup.png')) ||
        fs.existsSync(path.join(dir, 'laser-bw.png')) ||
        fs.existsSync(path.join(dir, 'laser.svg')) ||
        fs.existsSync(path.join(dir, '02_custom'));
      if (beforeRootExists) {
        removeObsoleteLegacyDesignCopies(nextOrder);
        const afterRootExists =
          fs.existsSync(path.join(dir, 'design.json')) ||
          fs.existsSync(path.join(dir, 'mockup.png')) ||
          fs.existsSync(path.join(dir, 'laser-bw.png')) ||
          fs.existsSync(path.join(dir, 'laser.svg')) ||
          fs.existsSync(path.join(dir, '02_custom'));
        if (!afterRootExists) {
          deduplicatedOrders += 1;
        }
      }

      const metaPath = path.join(dir, 'order.json');
      if (changed || !fs.existsSync(metaPath)) {
        writePerOrderMeta(nextOrder);
      }
    } catch {
      // ignore per-order migration error so startup never crashes
    }

    if (changed) listChanged = true;
    return nextOrder;
  });

  if (listChanged || !fs.existsSync(ORDERS_PATH)) {
    writeOrdersFile(nextOrders);
  } else {
    ordersCache = nextOrders;
  }

  // Re-queue any pending background syncs if sheetWebhookUrl is configured
  const cfg = getConfig();
  if (cfg.sheetWebhookUrl) {
    for (const o of nextOrders) {
      if (o.syncPending && !o.sheetSynced) {
        enqueueOrderSync(o.id, true);
      }
    }
  }

  return {
    migratedThumbnails,
    deduplicatedOrders,
    orderCount: nextOrders.length,
  };
}

export async function initOrdersFromDb(): Promise<{
  migratedThumbnails: number;
  deduplicatedOrders: number;
  orderCount: number;
}> {
  if (!isDbReady()) {
    return initOrdersStorage();
  }

  const db = getDb();
  const rows = await db.query<{ payload_json: string }>(
    'SELECT payload_json FROM orders ORDER BY created_at DESC',
  );

  if (rows.length > 0) {
    const parsed: OrderItem[] = [];
    for (const row of rows) {
      try {
        const item = JSON.parse(row.payload_json) as OrderItem;
        if (item && typeof item.id === 'string') {
          parsed.push(item);
        }
      } catch {
        // skip corrupted row
      }
    }
    parsed.sort((a, b) => {
      const timeDiff = String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
      if (timeDiff !== 0) return timeDiff;
      return String(b.queueNo || '').localeCompare(String(a.queueNo || ''));
    });
    ordersCache = parsed;

    const maxSeq = getMaxQueueNumber(parsed);
    const counterRow = await db.queryOne<{ current_value: number }>(
      'SELECT current_value FROM app_counters WHERE counter_key = ?',
      ['order_queue_seq'],
    );
    if (maxSeq > Number(counterRow?.current_value ?? 0)) {
      await db.execute(buildUpsertCounterSql(db.driver), [
        'order_queue_seq',
        maxSeq,
        new Date().toISOString(),
      ]);
    }

    const cfg = getConfig();
    if (cfg.sheetWebhookUrl) {
      for (const o of parsed) {
        if (o.syncPending && !o.sheetSynced) {
          enqueueOrderSync(o.id, true);
        }
      }
    }

    return {
      migratedThumbnails: 0,
      deduplicatedOrders: 0,
      orderCount: parsed.length,
    };
  }

  // First DB initialization: migrate legacy orders.json / order-designs into DB
  const legacyInfo = initOrdersStorage();
  const legacyOrders = readOrdersFile();
  if (legacyOrders.length > 0) {
    await db.transaction(async (tx) => {
      for (const o of legacyOrders) {
        await upsertOrderInTx(tx, o);
      }
      const maxSeq = getMaxQueueNumber(legacyOrders);
      await tx.execute(buildUpsertCounterSql(tx.driver), [
        'order_queue_seq',
        maxSeq,
        new Date().toISOString(),
      ]);
    });
  }

  return legacyInfo;
}

function maskCustomerDisplayName(rawName: string): string {
  const clean = (rawName || '').trim();
  if (!clean) return 'ลูกค้า';
  const parts = clean.split(/\s+/);
  const first = parts[0] || clean;
  return first.length > 16 ? `${first.slice(0, 14)}…` : first;
}

export function getPublicQueueSnapshot() {
  const cfg = getConfig();
  const orders = readOrdersFile();
  const active = orders
    .filter((o) => o.status !== 'cancelled')
    .sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));

  const toPublicItem = (o: OrderItem) => ({
    queueNo: o.queueNo,
    customerFirstName: maskCustomerDisplayName(o.customerName),
    woodShape: o.woodShape,
    quantity: o.quantity,
    status: o.status,
    updatedAt: o.updatedAt,
  });

  const preparing = active
    .filter((o) => o.status === 'pending' || o.status === 'lasering' || o.status === 'nfc')
    .slice(0, 24)
    .map(toPublicItem);

  const ready = active
    .filter((o) => o.status === 'done')
    .slice(-16)
    .reverse()
    .map(toPublicItem);

  return {
    shopName: cfg.branding?.appTitle || cfg.shopName,
    boothInfo: cfg.boothInfo,
    branding: cfg.branding,
    preparing,
    ready,
    updatedAt: new Date().toISOString(),
  };
}

export function getPublicOrderByToken(token: string) {
  const clean = (token || '').trim();
  if (!clean || clean.length < 8) return null;
  const orders = readOrdersFile();
  const order = orders.find((o) => o.publicToken === clean);
  if (!order) return null;

  const cfg = getConfig();
  return {
    queueNo: order.queueNo,
    customerFirstName: maskCustomerDisplayName(order.customerName),
    woodShape: order.woodShape,
    quantity: order.quantity,
    hasNfc: order.hasNfc,
    status: order.status,
    paymentStatus: order.paymentStatus,
    slipVerified: Boolean(order.slipVerifiedAt),
    deliveryMethod: order.deliveryMethod || 'pickup',
    totalPrice: order.totalPrice,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    shopName: cfg.branding?.appTitle || cfg.shopName,
    boothInfo: cfg.boothInfo,
    branding: cfg.branding,
  };
}

export async function reloadOrdersCacheFromDb(): Promise<number> {
  if (!isDbReady()) return readOrdersFile().length;
  const db = getDb();
  const rows = await db.query<{ payload_json: string }>('SELECT payload_json FROM orders');
  const parsed: OrderItem[] = [];
  for (const r of rows) {
    if (!r?.payload_json) continue;
    try {
      const o = JSON.parse(r.payload_json) as OrderItem;
      if (o && typeof o.id === 'string') parsed.push(o);
    } catch {
      // skip invalid row
    }
  }
  parsed.sort((a, b) => {
    const timeDiff = String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    if (timeDiff !== 0) return timeDiff;
    return String(b.queueNo || '').localeCompare(String(a.queueNo || ''));
  });
  ordersCache = parsed;
  try {
    atomicWriteFileSync(ORDERS_PATH, JSON.stringify(parsed, null, 2));
  } catch {
    // ignore file mirror failure
  }
  return parsed.length;
}

function getPdpaCountsInternal(retentionDays: number): {
  eligibleOrderCount: number;
  anonymizedOrderCount: number;
} {
  const orders = readOrdersFile();
  const cutoffMs = Date.now() - Math.max(0, retentionDays) * 86_400_000;
  let eligibleOrderCount = 0;
  let anonymizedOrderCount = 0;

  for (const o of orders) {
    if (o.pdpaAnonymizedAt) {
      anonymizedOrderCount += 1;
      continue;
    }
    if (o.status !== 'done' && o.status !== 'cancelled') continue;
    const refTs = Date.parse(o.updatedAt || o.createdAt || '');
    if (retentionDays === 0 || (Number.isFinite(refTs) && refTs <= cutoffMs)) {
      eligibleOrderCount += 1;
    }
  }
  return { eligibleOrderCount, anonymizedOrderCount };
}

export async function anonymizeOrdersForPdpa(opts: {
  retentionDays: number;
  forceAllCompleted?: boolean;
}): Promise<{ anonymizedOrders: number; deletedAssetFiles: number; freedBytes: number }> {
  return ordersWriteQueue.runExclusive(async () => {
    const orders = readOrdersFile();
    const now = new Date().toISOString();
    const cutoffMs = Date.now() - Math.max(0, opts.retentionDays) * 86_400_000;
    let anonymizedOrders = 0;
    let deletedAssetFiles = 0;
    let freedBytes = 0;
    const touchedOrders: OrderItem[] = [];

    const nextOrders = orders.map((order) => {
      if (order.pdpaAnonymizedAt) return order;
      if (order.status !== 'done' && order.status !== 'cancelled') return order;
      const refTs = Date.parse(order.updatedAt || order.createdAt || '');
      if (!opts.forceAllCompleted && opts.retentionDays > 0 && Number.isFinite(refTs) && refTs > cutoffMs) {
        return order;
      }

      try {
        const dir = safeOrderDir(order.id);
        if (fs.existsSync(dir)) {
          for (const ext of ['png', 'jpg', 'webp']) {
            const slipPath = path.join(dir, `payment-slip.${ext}`);
            if (fs.existsSync(slipPath)) {
              try {
                freedBytes += fs.statSync(slipPath).size;
                fs.rmSync(slipPath, { force: true });
                deletedAssetFiles += 1;
              } catch {
                // ignore
              }
            }
          }
          for (const sub of ['01_raw', '02_custom']) {
            const subDir = path.join(dir, sub);
            if (fs.existsSync(subDir)) {
              freedBytes += computeDirectorySizeBytes(subDir);
              deletedAssetFiles += fs.readdirSync(subDir).length;
              fs.rmSync(subDir, { recursive: true, force: true });
            }
          }
        }
      } catch {
        // ignore invalid order dir
      }

      const updatedDesigns = Array.isArray(order.designs)
        ? order.designs.map((d) => ({ ...d, rawFileCount: 0 }))
        : undefined;

      const updated: OrderItem = {
        ...order,
        customerName: 'ลูกค้า (ลบข้อมูลตาม PDPA)',
        contact: '',
        shippingAddress: '',
        notes: '',
        hasPaymentSlip: false,
        rawFileCount: 0,
        ...(updatedDesigns ? { designs: updatedDesigns } : {}),
        pdpaAnonymizedAt: now,
      };
      anonymizedOrders += 1;
      writePerOrderMeta(updated);
      touchedOrders.push(updated);
      return updated;
    });

    if (anonymizedOrders > 0) {
      writeOrdersFile(nextOrders);
      const db = isDbReady() ? getDb() : null;
      for (const touched of touchedOrders) {
        if (db) {
          await db
            .execute(
              `DELETE FROM order_assets WHERE order_id = ? AND storage_driver != 's3' AND (asset_kind LIKE 'raw_%' OR asset_kind = 'slip')`,
              [touched.id],
            )
            .catch(() => {});
        }
        await persistOrderToDb(touched).catch(() => {});
      }
    }

    return { anonymizedOrders, deletedAssetFiles, freedBytes };
  });
}

registerPdpaHandlers({
  anonymizeOrders: anonymizeOrdersForPdpa,
  countOrders: getPdpaCountsInternal,
});
