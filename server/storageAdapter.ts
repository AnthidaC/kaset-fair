import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { getDb, isDbReady } from './db/database.js';
import { getActiveFeatureFlags } from './packageConfig.js';
import { getDataDir } from './runtimePaths.js';
import { assertAssetFileSizeWithinLimit } from './storageQuota.js';

export type StorageDriver = 'local' | 'local+drive' | 's3';

export type OrderAssetKind =
  | 'raw_main'
  | 'raw_secondary'
  | 'raw_signature'
  | 'mockup'
  | 'laser_bw'
  | 'laser_svg'
  | 'thumb'
  | 'slip'
  | 'design_json';

export interface OrderAssetRecord {
  id: string;
  orderId: string;
  designId?: string;
  assetKind: OrderAssetKind;
  storageDriver: StorageDriver;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  cloudUrl?: string;
  expiresAt?: string;
  createdAt: string;
}

export interface S3Config {
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicUrl?: string;
}

export function getS3Config(): S3Config | null {
  const endpoint = (process.env.S3_ENDPOINT || '').trim().replace(/\/+$/, '');
  const bucket = (process.env.S3_BUCKET || '').trim();
  const region = (process.env.S3_REGION || 'auto').trim();
  const accessKeyId = (process.env.S3_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.S3_SECRET_ACCESS_KEY || '').trim();
  const publicUrl = (process.env.S3_PUBLIC_URL || '').trim().replace(/\/+$/, '');
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    return null;
  }
  return {
    endpoint,
    bucket,
    region,
    accessKeyId,
    secretAccessKey,
    ...(publicUrl ? { publicUrl } : {}),
  };
}

export function resolveStorageDriver(saveFilesToDrive = false): StorageDriver {
  const raw = (process.env.STORAGE_DRIVER || '').trim().toLowerCase();
  const flags = getActiveFeatureFlags();
  if (raw === 's3' && flags.s3Storage && getS3Config()) {
    return 's3';
  }
  if (raw === 'local+drive' && flags.googleSheetsSync) {
    return 'local+drive';
  }
  if (raw === 'local') {
    return 'local';
  }
  return saveFilesToDrive && flags.googleSheetsSync ? 'local+drive' : 'local';
}

function getRawAssetRetentionDays(): number {
  const parsed = Number(process.env.RAW_ASSET_RETENTION_DAYS);
  if (Number.isFinite(parsed) && parsed >= 0) {
    return Math.floor(parsed);
  }
  return 30;
}

export function computeAssetExpiresAt(kind: OrderAssetKind, nowMs = Date.now()): string | null {
  if (!kind.startsWith('raw_') && kind !== 'slip') {
    return null;
  }
  const days = getRawAssetRetentionDays();
  if (days <= 0) return null;
  return new Date(nowMs + days * 24 * 60 * 60 * 1000).toISOString();
}

export async function optimizeAssetBuffer(
  kind: OrderAssetKind,
  buffer: Buffer,
  mimeType: string,
): Promise<{ buffer: Buffer; mimeType: string; ext: string; optimized: boolean }> {
  const shouldCompress =
    (kind.startsWith('raw_') || kind === 'slip') &&
    process.env.COMPRESS_RAW_TO_WEBP !== 'false' &&
    mimeType.toLowerCase().startsWith('image/') &&
    !mimeType.toLowerCase().includes('svg');

  const fallbackExt =
    mimeType.includes('webp')
      ? 'webp'
      : mimeType.includes('jpeg') || mimeType.includes('jpg')
        ? 'jpg'
        : mimeType.includes('svg')
          ? 'svg'
          : mimeType.includes('json')
            ? 'json'
            : 'png';

  if (!shouldCompress) {
    return { buffer, mimeType, ext: fallbackExt, optimized: false };
  }

  try {
    const webpBuf = await sharp(buffer)
      .rotate()
      .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 85 })
      .toBuffer();
    if (webpBuf.length > 0) {
      return { buffer: webpBuf, mimeType: 'image/webp', ext: 'webp', optimized: true };
    }
  } catch {
    // Fall back to original buffer if sharp cannot decode synthetic/edge image
  }

  return { buffer, mimeType, ext: fallbackExt, optimized: false };
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function encodeS3Path(rawKey: string): string {
  return rawKey
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

export function buildS3SignedRequest(params: {
  method: 'PUT' | 'GET' | 'DELETE';
  endpoint: string;
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  key: string;
  body?: Buffer;
  contentType?: string;
  now?: Date;
}): { url: string; headers: Record<string, string> } {
  const now = params.now ?? new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);

  const cleanEndpoint = params.endpoint.replace(/\/+$/, '');
  const endpointUrl = new URL(cleanEndpoint);
  const encodedKey = encodeS3Path(params.key);
  const basePath = endpointUrl.pathname.replace(/\/+$/, '');
  const canonicalUri = `${basePath}/${encodeURIComponent(params.bucket)}/${encodedKey}`;
  const fullUrl = `${endpointUrl.origin}${canonicalUri}`;

  const payloadHash = params.body ? sha256Hex(params.body) : sha256Hex('');
  const host = endpointUrl.host;

  const signedHeaderMap: Record<string, string> = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (params.contentType && params.method === 'PUT') {
    signedHeaderMap['content-type'] = params.contentType;
  }

  const sortedKeys = Object.keys(signedHeaderMap).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${signedHeaderMap[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');

  const canonicalRequest = [
    params.method,
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${params.region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, params.region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  const authorization = `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return {
    url: fullUrl,
    headers: {
      ...signedHeaderMap,
      Authorization: authorization,
    },
  };
}

export async function putObjectToS3(
  cfg: S3Config,
  key: string,
  body: Buffer,
  contentType: string,
): Promise<string> {
  const signed = buildS3SignedRequest({
    method: 'PUT',
    endpoint: cfg.endpoint,
    bucket: cfg.bucket,
    region: cfg.region,
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    key,
    body,
    contentType,
  });
  const res = await fetch(signed.url, {
    method: 'PUT',
    headers: signed.headers,
    body: new Uint8Array(body),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`S3 upload failed (${res.status}): ${errText.slice(0, 160)}`);
  }
  return cfg.publicUrl ? `${cfg.publicUrl}/${encodeS3Path(key)}` : signed.url;
}

export async function recordOrderAsset(input: {
  orderId: string;
  designId?: string;
  assetKind: OrderAssetKind;
  storageDriver: StorageDriver;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  cloudUrl?: string;
  expiresAt?: string | null;
}): Promise<void> {
  if (!isDbReady()) return;
  const db = getDb();
  const id = `ast-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
  const now = new Date().toISOString();
  await db.execute(
    `INSERT INTO order_assets (
      id, order_id, design_id, asset_kind, storage_driver, storage_key,
      mime_type, size_bytes, sha256, cloud_url, expires_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.orderId,
      input.designId ?? null,
      input.assetKind,
      input.storageDriver,
      input.storageKey,
      input.mimeType,
      input.sizeBytes,
      input.sha256,
      input.cloudUrl ?? null,
      input.expiresAt ?? null,
      now,
    ],
  );
}

function toRelativeStorageKey(absPath: string): string {
  const dataRoot = getDataDir() || process.cwd();
  const rel = path.relative(dataRoot, absPath).replace(/\\/g, '/');
  return rel.startsWith('..') ? path.basename(absPath) : rel;
}

export async function storeOrderAssetBuffer(params: {
  orderId: string;
  designId?: string;
  assetKind: OrderAssetKind;
  localPath: string;
  buffer: Buffer;
  mimeType: string;
  saveFilesToDrive?: boolean;
}): Promise<{
  localPath: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  storageKey: string;
  cloudUrl?: string;
}> {
  const driver = resolveStorageDriver(Boolean(params.saveFilesToDrive));
  const optimized = await optimizeAssetBuffer(params.assetKind, params.buffer, params.mimeType);
  assertAssetFileSizeWithinLimit(optimized.buffer.length, params.assetKind);

  let finalLocalPath = params.localPath;
  if (optimized.optimized) {
    const parsed = path.parse(params.localPath);
    finalLocalPath = path.join(parsed.dir, `${parsed.name}.${optimized.ext}`);
  }

  fs.mkdirSync(path.dirname(finalLocalPath), { recursive: true });
  fs.writeFileSync(finalLocalPath, optimized.buffer);

  const hash = sha256Hex(optimized.buffer);
  const sizeBytes = optimized.buffer.length;
  let storageKey = toRelativeStorageKey(finalLocalPath);
  let cloudUrl: string | undefined;

  if (driver === 's3') {
    const s3Cfg = getS3Config();
    if (s3Cfg) {
      const s3Key = storageKey.replace(/^server\//, '');
      cloudUrl = await putObjectToS3(s3Cfg, s3Key, optimized.buffer, optimized.mimeType).catch(
        () => undefined,
      );
      if (cloudUrl) {
        storageKey = `s3://${s3Cfg.bucket}/${s3Key}`;
        if (process.env.S3_KEEP_LOCAL_CACHE === 'false') {
          try {
            fs.rmSync(finalLocalPath, { force: true });
          } catch {
            // ignore unlink error
          }
        }
      }
    }
  }

  await recordOrderAsset({
    orderId: params.orderId,
    designId: params.designId,
    assetKind: params.assetKind,
    storageDriver: driver,
    storageKey,
    mimeType: optimized.mimeType,
    sizeBytes,
    sha256: hash,
    cloudUrl,
    expiresAt: computeAssetExpiresAt(params.assetKind),
  }).catch(() => {});

  return {
    localPath: finalLocalPath,
    mimeType: optimized.mimeType,
    sizeBytes,
    sha256: hash,
    storageKey,
    cloudUrl,
  };
}

export async function listOrderAssets(orderId: string): Promise<OrderAssetRecord[]> {
  if (!isDbReady()) return [];
  const db = getDb();
  const rows = await db.query<{
    id: string;
    order_id: string;
    design_id: string | null;
    asset_kind: string;
    storage_driver: string;
    storage_key: string;
    mime_type: string;
    size_bytes: number;
    sha256: string;
    cloud_url: string | null;
    expires_at: string | null;
    created_at: string;
  }>(
    `SELECT * FROM order_assets WHERE order_id = ? ORDER BY created_at ASC`,
    [orderId],
  );
  return rows.map((r) => ({
    id: r.id,
    orderId: r.order_id,
    ...(r.design_id ? { designId: r.design_id } : {}),
    assetKind: r.asset_kind as OrderAssetKind,
    storageDriver: r.storage_driver as StorageDriver,
    storageKey: r.storage_key,
    mimeType: r.mime_type,
    sizeBytes: Number(r.size_bytes),
    sha256: r.sha256,
    ...(r.cloud_url ? { cloudUrl: r.cloud_url } : {}),
    ...(r.expires_at ? { expiresAt: r.expires_at } : {}),
    createdAt: r.created_at,
  }));
}

export async function getAssetStorageSummary(saveFilesToDrive = false): Promise<{
  storageDriver: StorageDriver;
  assetCount: number;
  totalAssetBytes: number;
  byKind: Record<string, { count: number; bytes: number }>;
}> {
  const storageDriver = resolveStorageDriver(saveFilesToDrive);
  if (!isDbReady()) {
    return { storageDriver, assetCount: 0, totalAssetBytes: 0, byKind: {} };
  }
  const db = getDb();
  const rows = await db.query<{
    asset_kind: string;
    cnt: number;
    total_bytes: number;
  }>(
    `SELECT asset_kind, COUNT(*) AS cnt, COALESCE(SUM(size_bytes), 0) AS total_bytes
     FROM order_assets
     GROUP BY asset_kind`,
  );

  let assetCount = 0;
  let totalAssetBytes = 0;
  const byKind: Record<string, { count: number; bytes: number }> = {};
  for (const r of rows) {
    const count = Number(r.cnt || 0);
    const bytes = Number(r.total_bytes || 0);
    assetCount += count;
    totalAssetBytes += bytes;
    byKind[r.asset_kind] = { count, bytes };
  }
  return { storageDriver, assetCount, totalAssetBytes, byKind };
}

export async function purgeExpiredOrderAssets(
  nowIso = new Date().toISOString(),
): Promise<{ purgedCount: number; freedBytes: number }> {
  if (!isDbReady()) return { purgedCount: 0, freedBytes: 0 };
  const db = getDb();
  const rows = await db.query<{
    id: string;
    storage_key: string;
    size_bytes: number;
    storage_driver: string;
  }>(
    `SELECT id, storage_key, size_bytes, storage_driver
     FROM order_assets
     WHERE expires_at IS NOT NULL AND expires_at <= ? AND storage_driver != 's3'`,
    [nowIso],
  );

  if (rows.length === 0) return { purgedCount: 0, freedBytes: 0 };

  const dataRoot = path.resolve(getDataDir() || process.cwd());
  let purgedCount = 0;
  let freedBytes = 0;

  for (const row of rows) {
    const relKey = String(row.storage_key || '').replace(/^\/+/, '');
    if (relKey && !relKey.startsWith('s3://')) {
      const resolved = path.resolve(dataRoot, relKey);
      const relCheck = path.relative(dataRoot, resolved);
      if (!relCheck.startsWith('..') && !path.isAbsolute(relCheck)) {
        try {
          if (fs.existsSync(resolved)) {
            const st = fs.statSync(resolved);
            fs.rmSync(resolved, { force: true });
            freedBytes += st.size || Number(row.size_bytes || 0);
          }
        } catch {
          // ignore unlink error
        }
      }
    }
    await db.execute(`DELETE FROM order_assets WHERE id = ?`, [row.id]).catch(() => {});
    purgedCount += 1;
  }

  return { purgedCount, freedBytes };
}
