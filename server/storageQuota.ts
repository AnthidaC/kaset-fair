import fs from 'node:fs';
import path from 'node:path';
import { resolveDataPath } from './runtimePaths.js';
import type { StorageDriver } from './storageAdapter.js';

export type LocalQuotaPolicy = 'auto-prune' | 'reject';

export interface LocalStorageQuotaConfig {
  quotaBytes: number | null;
  policy: LocalQuotaPolicy;
  maxAssetFileBytes: number;
  maxUploadTempBytes: number;
  lockedByEnv: boolean;
}

export interface LocalStorageQuotaStatus {
  enabled: boolean;
  quotaBytes: number | null;
  usedBytes: number;
  remainingBytes: number | null;
  usedPercent: number | null;
  policy: LocalQuotaPolicy;
  exceeded: boolean;
  warningLevel: 'ok' | 'warn' | 'critical';
  maxAssetFileBytes: number;
  maxUploadTempBytes: number;
  breakdown: {
    orderDesignsBytes: number;
    uploadTempBytes: number;
    bannersBytes: number;
  };
}

export class StorageQuotaError extends Error {
  status: number;
  code: 'STORAGE_QUOTA_EXCEEDED' | 'ASSET_TOO_LARGE';
  usedBytes: number;
  quotaBytes: number | null;

  constructor(
    message: string,
    opts: {
      status: number;
      code: 'STORAGE_QUOTA_EXCEEDED' | 'ASSET_TOO_LARGE';
      usedBytes: number;
      quotaBytes: number | null;
    },
  ) {
    super(message);
    this.name = 'StorageQuotaError';
    this.status = opts.status;
    this.code = opts.code;
    this.usedBytes = opts.usedBytes;
    this.quotaBytes = opts.quotaBytes;
  }
}

const MB = 1024 * 1024;

function parseMbEnv(name: string): number | null {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return null;
  const parsed = Number(raw.trim());
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.max(1024, Math.floor(parsed * MB));
}

export function getLocalStorageQuotaConfig(): LocalStorageQuotaConfig {
  const quotaBytes = parseMbEnv('LOCAL_STORAGE_QUOTA_MB');
  const rawPolicy = (process.env.LOCAL_STORAGE_QUOTA_POLICY || '').trim().toLowerCase();
  const policy: LocalQuotaPolicy = rawPolicy === 'reject' ? 'reject' : 'auto-prune';
  const maxAssetFileBytes = parseMbEnv('MAX_ASSET_FILE_MB') ?? 10 * MB;
  const maxUploadTempBytes = parseMbEnv('MAX_UPLOAD_TEMP_MB') ?? 100 * MB;
  return {
    quotaBytes,
    policy,
    maxAssetFileBytes,
    maxUploadTempBytes,
    lockedByEnv: process.env.LOCAL_STORAGE_QUOTA_MB !== undefined && process.env.LOCAL_STORAGE_QUOTA_MB.trim() !== '',
  };
}

export function computeDirBytesSafe(dirPath: string): number {
  let total = 0;
  try {
    if (!fs.existsSync(dirPath)) return 0;
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        total += computeDirBytesSafe(fullPath);
      } else if (entry.isFile()) {
        try {
          total += fs.statSync(fullPath).size;
        } catch {
          // ignore racing delete
        }
      }
    }
  } catch {
    return 0;
  }
  return total;
}

export function getLocalStorageDirs(): {
  orderDesignsDir: string;
  uploadTempDir: string;
  bannersDir: string;
} {
  return {
    orderDesignsDir: resolveDataPath(['server', 'order-designs'], ['order-designs']),
    uploadTempDir: resolveDataPath(['server', 'upload-temp'], ['upload-temp']),
    bannersDir: resolveDataPath(['promo-banners'], ['promo-banners']),
  };
}

export function getLocalQuotaStatus(): LocalStorageQuotaStatus {
  const cfg = getLocalStorageQuotaConfig();
  const dirs = getLocalStorageDirs();
  const orderDesignsBytes = computeDirBytesSafe(dirs.orderDesignsDir);
  const uploadTempBytes = computeDirBytesSafe(dirs.uploadTempDir);
  const bannersBytes = computeDirBytesSafe(dirs.bannersDir);
  const usedBytes = orderDesignsBytes + uploadTempBytes + bannersBytes;

  if (cfg.quotaBytes === null) {
    return {
      enabled: false,
      quotaBytes: null,
      usedBytes,
      remainingBytes: null,
      usedPercent: null,
      policy: cfg.policy,
      exceeded: false,
      warningLevel: 'ok',
      maxAssetFileBytes: cfg.maxAssetFileBytes,
      maxUploadTempBytes: cfg.maxUploadTempBytes,
      breakdown: { orderDesignsBytes, uploadTempBytes, bannersBytes },
    };
  }

  const remainingBytes = Math.max(0, cfg.quotaBytes - usedBytes);
  const usedPercent = Number(((usedBytes / cfg.quotaBytes) * 100).toFixed(1));
  const exceeded = usedBytes >= cfg.quotaBytes;
  const warningLevel: 'ok' | 'warn' | 'critical' =
    exceeded || usedPercent >= 95 ? 'critical' : usedPercent >= 80 ? 'warn' : 'ok';

  return {
    enabled: true,
    quotaBytes: cfg.quotaBytes,
    usedBytes,
    remainingBytes,
    usedPercent,
    policy: cfg.policy,
    exceeded,
    warningLevel,
    maxAssetFileBytes: cfg.maxAssetFileBytes,
    maxUploadTempBytes: cfg.maxUploadTempBytes,
    breakdown: { orderDesignsBytes, uploadTempBytes, bannersBytes },
  };
}

export function estimateDataUrlBytes(dataUrl?: string | null): number {
  if (!dataUrl || typeof dataUrl !== 'string') return 0;
  const trimmed = dataUrl.trim();
  if (!trimmed) return 0;
  const commaIdx = trimmed.indexOf(',');
  if (commaIdx === -1) {
    return trimmed.startsWith('data:') ? 0 : Buffer.byteLength(trimmed, 'utf8');
  }
  const meta = trimmed.slice(0, commaIdx).toLowerCase();
  const payload = trimmed.slice(commaIdx + 1);
  if (!meta.includes(';base64')) {
    return Buffer.byteLength(payload, 'utf8');
  }
  const padding = payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((payload.length * 3) / 4) - padding);
}

function formatMbText(bytes: number): string {
  if (bytes < MB) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / MB).toFixed(2)} MB`;
}

export function assertAssetFileSizeWithinLimit(byteLength: number, label?: string): void {
  const cfg = getLocalStorageQuotaConfig();
  if (byteLength > cfg.maxAssetFileBytes) {
    const tag = label ? ` (${label})` : '';
    throw new StorageQuotaError(
      `ไฟล์รูปภาพมีขนาดใหญ่เกินกำหนด${tag}: ${formatMbText(byteLength)} / สูงสุด ${formatMbText(cfg.maxAssetFileBytes)}`,
      {
        status: 413,
        code: 'ASSET_TOO_LARGE',
        usedBytes: byteLength,
        quotaBytes: cfg.maxAssetFileBytes,
      },
    );
  }
}

export async function assertWithinLocalQuota(
  incomingBytes: number,
  options?: {
    storageDriver?: StorageDriver;
    onAutoPrune?: (neededBytes: number) => Promise<void>;
  },
): Promise<LocalStorageQuotaStatus> {
  if (options?.storageDriver === 's3' && process.env.S3_KEEP_LOCAL_CACHE === 'false') {
    return getLocalQuotaStatus();
  }

  let status = getLocalQuotaStatus();
  if (!status.enabled || status.quotaBytes === null) {
    return status;
  }

  const safeIncoming = Math.max(0, Math.floor(incomingBytes));
  if (status.usedBytes + safeIncoming <= status.quotaBytes) {
    return status;
  }

  if (status.policy === 'auto-prune' && options?.onAutoPrune) {
    await options.onAutoPrune(safeIncoming);
    status = getLocalQuotaStatus();
  }

  if (status.quotaBytes !== null && status.usedBytes + safeIncoming > status.quotaBytes) {
    throw new StorageQuotaError(
      `พื้นที่เก็บข้อมูลร้านบนเซิร์ฟเวอร์เต็มโควตาแล้ว (${formatMbText(status.usedBytes)} / ${formatMbText(status.quotaBytes)}) กรุณาลบไฟล์ออเดอร์เก่าหรืออัปเกรดพื้นที่เก็บข้อมูล`,
      {
        status: 507,
        code: 'STORAGE_QUOTA_EXCEEDED',
        usedBytes: status.usedBytes,
        quotaBytes: status.quotaBytes,
      },
    );
  }

  return status;
}
