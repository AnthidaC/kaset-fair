import crypto from 'node:crypto';

export type UploadPurpose = 'design' | 'slip';
export type UploadKind = 'photo' | 'signature' | 'signature-draw' | 'slip';

interface UploadSession {
  id: string;
  createdAt: number;
  expiresAt: number;
  ready: boolean;
  uploadId: string | null;
  imageDataUrl: string | null;
  purpose: UploadPurpose;
  kind: UploadKind;
}

const SESSION_TTL_MS = 15 * 60 * 1000;
const MAX_ACTIVE_SESSIONS = 100;
const MAX_UPLOAD_DATAURL_CHARS = 14_000_000;
const sessions = new Map<string, UploadSession>();

function purgeExpired() {
  const now = Date.now();
  for (const [id, sess] of sessions.entries()) {
    if (sess.expiresAt <= now) {
      sessions.delete(id);
    }
  }
}

setInterval(purgeExpired, 60_000).unref();

export function createUploadSession(purpose: UploadPurpose = 'design'): {
  sessionId: string;
  expiresAt: number;
  purpose: UploadPurpose;
} {
  purgeExpired();
  if (sessions.size >= MAX_ACTIVE_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (oldestKey) {
      sessions.delete(oldestKey);
    }
  }
  const normalizedPurpose: UploadPurpose = purpose === 'slip' ? 'slip' : 'design';
  const sessionId = crypto.randomBytes(6).toString('hex');
  const now = Date.now();
  const sess: UploadSession = {
    id: sessionId,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
    ready: false,
    uploadId: null,
    imageDataUrl: null,
    purpose: normalizedPurpose,
    kind: normalizedPurpose === 'slip' ? 'slip' : 'photo',
  };
  sessions.set(sessionId, sess);
  return { sessionId, expiresAt: sess.expiresAt, purpose: sess.purpose };
}

export function getUploadSessionState(sessionId: string): {
  exists: boolean;
  ready: boolean;
  uploadId: string | null;
  imageDataUrl: string | null;
  purpose: UploadPurpose;
  kind: UploadKind;
} {
  purgeExpired();
  const sess = sessions.get(sessionId);
  if (!sess) {
    return { exists: false, ready: false, uploadId: null, imageDataUrl: null, purpose: 'design', kind: 'photo' };
  }
  return {
    exists: true,
    ready: sess.ready,
    uploadId: sess.uploadId,
    imageDataUrl: sess.imageDataUrl,
    purpose: sess.purpose,
    kind: sess.kind,
  };
}

export function submitUploadToSession(
  sessionId: string,
  payload: { imageDataUrl: string; kind?: UploadKind },
): { ok: boolean; uploadId: string } {
  purgeExpired();
  const sess = sessions.get(sessionId);
  if (!sess) {
    throw new Error('QR Code หมดอายุแล้ว กรุณากดสร้าง QR ใหม่บนหน้าจอหน้าร้าน');
  }
  if (!payload.imageDataUrl || !payload.imageDataUrl.startsWith('data:image/')) {
    throw new Error('ไฟล์รูปภาพไม่ถูกต้อง');
  }
  if (payload.imageDataUrl.length > MAX_UPLOAD_DATAURL_CHARS) {
    throw new Error('ไฟล์รูปภาพมีขนาดใหญ่เกินไป (สูงสุดไม่เกิน 10 MB)');
  }

  const uploadId = crypto.randomBytes(4).toString('hex');
  sess.ready = true;
  sess.uploadId = uploadId;
  sess.imageDataUrl = payload.imageDataUrl;
  sess.kind =
    sess.purpose === 'slip' || payload.kind === 'slip'
      ? 'slip'
      : payload.kind === 'signature-draw'
        ? 'signature-draw'
        : payload.kind === 'signature'
          ? 'signature'
          : 'photo';
  sess.expiresAt = Date.now() + SESSION_TTL_MS;
  return { ok: true, uploadId };
}

export function ackUploadSession(sessionId: string, uploadId?: string): { ok: boolean } {
  const sess = sessions.get(sessionId);
  if (!sess) return { ok: false };
  if (!uploadId || sess.uploadId === uploadId) {
    sess.ready = false;
    sess.imageDataUrl = null;
  }
  return { ok: true };
}
