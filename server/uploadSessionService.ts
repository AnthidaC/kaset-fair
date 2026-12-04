import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getDb, isDbReady } from './db/database.js';
import { resolveDataPath } from './runtimePaths.js';
import { publishUploadReady } from './sseService.js';
import {
  assertAssetFileSizeWithinLimit,
  assertWithinLocalQuota,
  computeDirBytesSafe,
  getLocalStorageQuotaConfig,
  StorageQuotaError,
} from './storageQuota.js';

export type UploadPurpose = 'design' | 'slip';
export type UploadKind = 'photo' | 'signature' | 'signature-draw' | 'slip';

interface UploadSessionRow {
  id: string;
  purpose: string;
  kind: string;
  ready: number;
  upload_id: string | null;
  file_path: string | null;
  mime_type: string | null;
  created_at: number;
  expires_at: number;
}

const SESSION_TTL_MS = 15 * 60 * 1000;
const MAX_ACTIVE_SESSIONS = 100;
const MAX_UPLOAD_DATAURL_CHARS = 14_000_000;
const UPLOAD_TEMP_DIR = resolveDataPath(['server', 'upload-temp'], ['upload-temp']);

function removeTempFile(filePath?: string | null): void {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) {
      fs.rmSync(filePath, { force: true });
    }
  } catch {
    // ignore cleanup error
  }
}

function parseImageDataUrl(dataUrl: string): { mimeType: string; ext: string; buffer: Buffer } {
  const match = dataUrl.match(/^data:(image\/(png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) {
    throw new Error('ไฟล์รูปภาพไม่ถูกต้อง');
  }
  const mimeType = match[1].toLowerCase();
  const rawExt = match[2].toLowerCase();
  const ext = rawExt === 'jpeg' ? 'jpg' : rawExt;
  const buffer = Buffer.from(match[3], 'base64');
  if (buffer.length === 0) {
    throw new Error('ไฟล์รูปภาพว่างเปล่า');
  }
  return { mimeType, ext, buffer };
}

function readTempDataUrl(filePath?: string | null, mimeType?: string | null): string | null {
  if (!filePath) return null;
  try {
    if (!fs.existsSync(filePath)) return null;
    const buf = fs.readFileSync(filePath);
    if (buf.length === 0) return null;
    return `data:${mimeType || 'image/png'};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

export async function purgeExpiredUploadSessions(): Promise<void> {
  if (!isDbReady()) return;
  const db = getDb();
  const now = Date.now();
  const expired = await db.query<{ id: string; file_path: string | null }>(
    'SELECT id, file_path FROM upload_sessions WHERE expires_at <= ?',
    [now],
  );
  for (const row of expired) {
    removeTempFile(row.file_path);
  }
  if (expired.length > 0) {
    await db.execute('DELETE FROM upload_sessions WHERE expires_at <= ?', [now]);
  }
}

let cleanupTimerStarted = false;

export async function initUploadSessionsFromDb(): Promise<void> {
  fs.mkdirSync(UPLOAD_TEMP_DIR, { recursive: true });
  await purgeExpiredUploadSessions();

  if (!cleanupTimerStarted) {
    cleanupTimerStarted = true;
    setInterval(() => {
      void purgeExpiredUploadSessions().catch(() => {});
    }, 60_000).unref();
  }
}

export async function createUploadSession(purpose: UploadPurpose = 'design'): Promise<{
  sessionId: string;
  expiresAt: number;
  purpose: UploadPurpose;
}> {
  fs.mkdirSync(UPLOAD_TEMP_DIR, { recursive: true });
  await purgeExpiredUploadSessions();

  const db = getDb();
  const countRow = await db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM upload_sessions');
  if (Number(countRow?.cnt ?? 0) >= MAX_ACTIVE_SESSIONS) {
    const oldest = await db.queryOne<{ id: string; file_path: string | null }>(
      'SELECT id, file_path FROM upload_sessions ORDER BY created_at ASC LIMIT 1',
    );
    if (oldest) {
      removeTempFile(oldest.file_path);
      await db.execute('DELETE FROM upload_sessions WHERE id = ?', [oldest.id]);
    }
  }

  const normalizedPurpose: UploadPurpose = purpose === 'slip' ? 'slip' : 'design';
  const defaultKind: UploadKind = normalizedPurpose === 'slip' ? 'slip' : 'photo';
  const sessionId = crypto.randomBytes(6).toString('hex');
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;

  await db.execute(
    `INSERT INTO upload_sessions (id, purpose, kind, ready, upload_id, file_path, mime_type, created_at, expires_at)
     VALUES (?, ?, ?, 0, NULL, NULL, NULL, ?, ?)`,
    [sessionId, normalizedPurpose, defaultKind, now, expiresAt],
  );

  return { sessionId, expiresAt, purpose: normalizedPurpose };
}

export async function getUploadSessionState(sessionId: string): Promise<{
  exists: boolean;
  ready: boolean;
  uploadId: string | null;
  imageDataUrl: string | null;
  purpose: UploadPurpose;
  kind: UploadKind;
}> {
  await purgeExpiredUploadSessions();
  const db = getDb();
  const row = await db.queryOne<UploadSessionRow>(
    'SELECT * FROM upload_sessions WHERE id = ?',
    [sessionId],
  );
  if (!row || row.expires_at <= Date.now()) {
    return {
      exists: false,
      ready: false,
      uploadId: null,
      imageDataUrl: null,
      purpose: 'design',
      kind: 'photo',
    };
  }

  const imageDataUrl = row.ready ? readTempDataUrl(row.file_path, row.mime_type) : null;
  return {
    exists: true,
    ready: Boolean(row.ready && imageDataUrl),
    uploadId: row.upload_id,
    imageDataUrl,
    purpose: row.purpose === 'slip' ? 'slip' : 'design',
    kind: (row.kind as UploadKind) || 'photo',
  };
}

export async function submitUploadToSession(
  sessionId: string,
  payload: { imageDataUrl: string; kind?: UploadKind },
): Promise<{ ok: boolean; uploadId: string }> {
  await purgeExpiredUploadSessions();
  const db = getDb();
  const row = await db.queryOne<UploadSessionRow>(
    'SELECT * FROM upload_sessions WHERE id = ?',
    [sessionId],
  );
  if (!row || row.expires_at <= Date.now()) {
    throw new Error('QR Code หมดอายุแล้ว กรุณากดสร้าง QR ใหม่บนหน้าจอหน้าร้าน');
  }
  if (!payload.imageDataUrl || !payload.imageDataUrl.startsWith('data:image/')) {
    throw new Error('ไฟล์รูปภาพไม่ถูกต้อง');
  }
  if (payload.imageDataUrl.length > MAX_UPLOAD_DATAURL_CHARS) {
    throw new Error('ไฟล์รูปภาพมีขนาดใหญ่เกินไป (สูงสุดไม่เกิน 10 MB)');
  }

  const parsed = parseImageDataUrl(payload.imageDataUrl);
  assertAssetFileSizeWithinLimit(parsed.buffer.length, 'upload');

  const quotaCfg = getLocalStorageQuotaConfig();
  if (computeDirBytesSafe(UPLOAD_TEMP_DIR) + parsed.buffer.length > quotaCfg.maxUploadTempBytes) {
    await purgeExpiredUploadSessions();
    const afterUsed = computeDirBytesSafe(UPLOAD_TEMP_DIR);
    if (afterUsed + parsed.buffer.length > quotaCfg.maxUploadTempBytes) {
      throw new StorageQuotaError(
        'พื้นที่พักไฟล์อัปโหลดชั่วคราวเต็ม กรุณารอสักครู่แล้วลองใหม่',
        {
          status: 507,
          code: 'STORAGE_QUOTA_EXCEEDED',
          usedBytes: afterUsed,
          quotaBytes: quotaCfg.maxUploadTempBytes,
        },
      );
    }
  }

  await assertWithinLocalQuota(parsed.buffer.length, {
    onAutoPrune: async () => {
      await purgeExpiredUploadSessions();
    },
  });

  const uploadId = crypto.randomBytes(4).toString('hex');
  const nextKind: UploadKind =
    row.purpose === 'slip' || payload.kind === 'slip'
      ? 'slip'
      : payload.kind === 'signature-draw'
        ? 'signature-draw'
        : payload.kind === 'signature'
          ? 'signature'
          : 'photo';

  fs.mkdirSync(UPLOAD_TEMP_DIR, { recursive: true });
  const filePath = path.join(UPLOAD_TEMP_DIR, `${sessionId}_${uploadId}.${parsed.ext}`);
  fs.writeFileSync(filePath, parsed.buffer);
  if (row.file_path && row.file_path !== filePath) {
    removeTempFile(row.file_path);
  }

  const nextExpiresAt = Date.now() + SESSION_TTL_MS;
  await db.execute(
    `UPDATE upload_sessions
     SET ready = 1, upload_id = ?, file_path = ?, mime_type = ?, kind = ?, expires_at = ?
     WHERE id = ?`,
    [uploadId, filePath, parsed.mimeType, nextKind, nextExpiresAt, sessionId],
  );

  publishUploadReady(sessionId, {
    uploadId,
    kind: nextKind,
    imageDataUrl: payload.imageDataUrl,
  });

  return { ok: true, uploadId };
}

export async function ackUploadSession(sessionId: string, uploadId?: string): Promise<{ ok: boolean }> {
  const db = getDb();
  const row = await db.queryOne<UploadSessionRow>(
    'SELECT * FROM upload_sessions WHERE id = ?',
    [sessionId],
  );
  if (!row) return { ok: false };
  if (!uploadId || row.upload_id === uploadId) {
    removeTempFile(row.file_path);
    await db.execute(
      `UPDATE upload_sessions
       SET ready = 0, file_path = NULL, mime_type = NULL
       WHERE id = ?`,
      [sessionId],
    );
  }
  return { ok: true };
}
