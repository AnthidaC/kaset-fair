import crypto from 'node:crypto';
import { buildUpsertKvSql, getDb, isDbReady } from './db/database.js';
import { registerLicenseOverrideGetter, type FeatureFlags } from './packageConfig.js';

export type LicensedEdition = 'starter' | 'pro' | 'enterprise';

export interface LicensePayload {
  licenseId: string;
  shopName: string;
  edition: LicensedEdition;
  features?: Partial<FeatureFlags>;
  maxStorageMb?: number;
  issuedAt: string;
  expiresAt: string | null;
}

export interface LicenseStatus {
  active: boolean;
  valid: boolean;
  source: 'env' | 'db' | 'none';
  payload: LicensePayload | null;
  error?: string;
}

let cachedStatus: LicenseStatus = {
  active: false,
  valid: false,
  source: 'none',
  payload: null,
};

registerLicenseOverrideGetter(() => {
  if (!cachedStatus.active || !cachedStatus.valid || !cachedStatus.payload) {
    return null;
  }
  return {
    edition: cachedStatus.payload.edition,
    features: cachedStatus.payload.features,
  };
});

function toBase64Url(buf: Buffer | string): string {
  return Buffer.from(buf).toString('base64url');
}

function fromBase64Url(str: string): Buffer {
  return Buffer.from(str, 'base64url');
}

export function generateLicenseKeyPair(): { publicKeyPem: string; privateKeyPem: string } {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  return { publicKeyPem: publicKey, privateKeyPem: privateKey };
}

export function signLicensePayload(payload: LicensePayload, privateKeyPem: string): string {
  const payloadB64 = toBase64Url(JSON.stringify(payload));
  const signature = crypto.sign(null, Buffer.from(payloadB64, 'utf8'), privateKeyPem);
  return `WL1.${payloadB64}.${toBase64Url(signature)}`;
}

function normalizePublicKeyPem(raw?: string): string {
  return (raw || process.env.LICENSE_PUBLIC_KEY || '').replace(/\\n/g, '\n').trim();
}

export function verifyLicenseKey(
  token: string,
  publicKeyPem?: string,
): { valid: boolean; payload: LicensePayload | null; error?: string } {
  const trimmed = (token || '').trim();
  if (!trimmed) {
    return { valid: false, payload: null, error: 'ไม่พบ License Key' };
  }

  const parts = trimmed.split('.');
  if (parts.length !== 3 || parts[0] !== 'WL1') {
    return { valid: false, payload: null, error: 'รูปแบบ License Key ไม่ถูกต้อง (ต้องขึ้นต้นด้วย WL1.)' };
  }

  const pubPem = normalizePublicKeyPem(publicKeyPem);
  if (!pubPem) {
    return { valid: false, payload: null, error: 'ยังไม่ได้ตั้งค่า LICENSE_PUBLIC_KEY ในระบบ' };
  }

  const [, payloadB64, sigB64] = parts;
  let signatureOk = false;
  try {
    signatureOk = crypto.verify(null, Buffer.from(payloadB64, 'utf8'), pubPem, fromBase64Url(sigB64));
  } catch {
    return { valid: false, payload: null, error: 'ไม่สามารถตรวจสอบลายเซ็น License Key ได้' };
  }

  if (!signatureOk) {
    return { valid: false, payload: null, error: 'ลายเซ็น License Key ไม่ถูกต้องหรือถูกแก้ไข' };
  }

  let payload: LicensePayload;
  try {
    payload = JSON.parse(fromBase64Url(payloadB64).toString('utf8')) as LicensePayload;
  } catch {
    return { valid: false, payload: null, error: 'ข้อมูลภายใน License Key เสียหาย' };
  }

  if (
    !payload ||
    typeof payload.licenseId !== 'string' ||
    (payload.edition !== 'starter' && payload.edition !== 'pro' && payload.edition !== 'enterprise')
  ) {
    return { valid: false, payload: null, error: 'ข้อมูลแพ็กเกจใน License Key ไม่ถูกต้อง' };
  }

  if (payload.expiresAt) {
    const expMs = Date.parse(payload.expiresAt);
    if (!Number.isFinite(expMs) || Date.now() > expMs) {
      return { valid: false, payload, error: 'License Key หมดอายุแล้ว กรุณาต่ออายุการใช้งาน' };
    }
  }

  return { valid: true, payload };
}

export async function initLicenseFromDb(): Promise<LicenseStatus> {
  const envToken = (process.env.LICENSE_KEY || '').trim();
  if (envToken) {
    const checked = verifyLicenseKey(envToken);
    cachedStatus = {
      active: checked.valid,
      valid: checked.valid,
      source: 'env',
      payload: checked.payload,
      ...(checked.error ? { error: checked.error } : {}),
    };
    return cachedStatus;
  }

  if (isDbReady()) {
    const db = getDb();
    const row = await db.queryOne<{ value_json: string }>(
      'SELECT value_json FROM app_kv WHERE key_name = ?',
      ['license_key'],
    );
    if (row?.value_json) {
      try {
        const parsed = JSON.parse(row.value_json) as { token?: string };
        if (parsed?.token) {
          const checked = verifyLicenseKey(parsed.token);
          cachedStatus = {
            active: checked.valid,
            valid: checked.valid,
            source: 'db',
            payload: checked.payload,
            ...(checked.error ? { error: checked.error } : {}),
          };
          return cachedStatus;
        }
      } catch {
        // ignore invalid stored license JSON
      }
    }
  }

  cachedStatus = {
    active: false,
    valid: false,
    source: 'none',
    payload: null,
  };
  return cachedStatus;
}

export function getLicenseStatus(): LicenseStatus {
  return cachedStatus;
}

export async function activateLicenseKey(token: string): Promise<LicenseStatus> {
  const checked = verifyLicenseKey(token);
  if (!checked.valid || !checked.payload) {
    throw new Error(checked.error || 'License Key ไม่ถูกต้อง');
  }

  const cleanToken = token.trim();
  if (isDbReady()) {
    const db = getDb();
    await db.execute(buildUpsertKvSql(db.driver), [
      'license_key',
      JSON.stringify({ token: cleanToken, activatedAt: new Date().toISOString() }),
      new Date().toISOString(),
    ]);
  }

  cachedStatus = {
    active: true,
    valid: true,
    source: 'db',
    payload: checked.payload,
  };
  return cachedStatus;
}
