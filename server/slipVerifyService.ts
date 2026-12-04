import crypto from 'node:crypto';
import { getDb, isDbReady } from './db/database.js';
import { optimizeAssetBuffer } from './storageAdapter.js';

export type SlipVerifyProvider = 'none' | 'slipok' | 'easyslip' | 'mock';

export interface SlipVerificationRecord {
  transRef: string;
  orderId: string;
  provider: SlipVerifyProvider;
  amount: number;
  senderName?: string;
  receiverName?: string;
  receiverAccount?: string;
  slipHash: string;
  status: string;
  verifiedAt: string;
}

export class SlipVerifyError extends Error {
  status: number;
  code: 'SLIP_REPLAY_DETECTED' | 'SLIP_AMOUNT_MISMATCH' | 'SLIP_PROVIDER_ERROR' | 'SLIP_NOT_FOUND';

  constructor(
    message: string,
    opts: {
      status: number;
      code: 'SLIP_REPLAY_DETECTED' | 'SLIP_AMOUNT_MISMATCH' | 'SLIP_PROVIDER_ERROR' | 'SLIP_NOT_FOUND';
    },
  ) {
    super(message);
    this.name = 'SlipVerifyError';
    this.status = opts.status;
    this.code = opts.code;
  }
}

export function getSlipVerifyProvider(): SlipVerifyProvider {
  const raw = (process.env.SLIP_VERIFY_PROVIDER || '').trim().toLowerCase();
  if (raw === 'slipok' || raw === 'easyslip' || raw === 'mock') {
    return raw;
  }
  return 'none';
}

export function computeSlipSha256(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export async function checkSlipHashDuplicate(slipBuffer: Buffer, excludeOrderId?: string): Promise<void> {
  if (!isDbReady()) return;
  const rawHash = computeSlipSha256(slipBuffer);
  const opt = await optimizeAssetBuffer('slip', slipBuffer, 'image/png').catch(() => null);
  const optHash = opt ? computeSlipSha256(opt.buffer) : rawHash;

  const db = getDb();
  const existing = await db.queryOne<{ order_id: string; trans_ref: string }>(
    'SELECT order_id, trans_ref FROM slip_verifications WHERE slip_hash = ? OR slip_hash = ?',
    [rawHash, optHash],
  );
  if (existing && (!excludeOrderId || existing.order_id !== excludeOrderId)) {
    throw new SlipVerifyError(
      `ตรวจพบสลิปโอนเงินซ้ำกับออเดอร์อื่นแล้ว (Ref: ${existing.trans_ref})`,
      {
        status: 409,
        code: 'SLIP_REPLAY_DETECTED',
      },
    );
  }
}

interface ProviderResult {
  transRef: string;
  amount: number;
  senderName?: string;
  receiverName?: string;
  receiverAccount?: string;
  rawJson: unknown;
}

async function verifyViaSlipOk(slipBuffer: Buffer): Promise<ProviderResult> {
  const branchId = (process.env.SLIPOK_BRANCH_ID || '').trim();
  const apiKey = (process.env.SLIPOK_API_KEY || '').trim();
  if (!branchId || !apiKey) {
    throw new SlipVerifyError('ยังไม่ได้ตั้งค่า SLIPOK_BRANCH_ID และ SLIPOK_API_KEY', {
      status: 400,
      code: 'SLIP_PROVIDER_ERROR',
    });
  }

  const form = new FormData();
  form.append('files', new Blob([new Uint8Array(slipBuffer)], { type: 'image/png' }), 'slip.png');
  form.append('log', 'true');

  const resp = await fetch(`https://api.slipok.com/api/line/apikey/${encodeURIComponent(branchId)}`, {
    method: 'POST',
    headers: { 'x-authorization': apiKey },
    body: form,
  });

  const data = (await resp.json().catch(() => ({}))) as {
    success?: boolean;
    message?: string;
    data?: {
      transRef?: string;
      amount?: number;
      sender?: { displayName?: string; name?: string };
      receiver?: { displayName?: string; name?: string; account?: { value?: string } };
    };
  };

  if (!resp.ok || !data?.success || !data.data?.transRef) {
    throw new SlipVerifyError(data?.message || 'SlipOK ตรวจสอบสลิปไม่สำเร็จ', {
      status: 400,
      code: 'SLIP_PROVIDER_ERROR',
    });
  }

  return {
    transRef: String(data.data.transRef),
    amount: Number(data.data.amount || 0),
    senderName: data.data.sender?.displayName || data.data.sender?.name,
    receiverName: data.data.receiver?.displayName || data.data.receiver?.name,
    receiverAccount: data.data.receiver?.account?.value,
    rawJson: data,
  };
}

async function verifyViaEasySlip(slipBuffer: Buffer): Promise<ProviderResult> {
  const apiKey = (process.env.EASYSLIP_API_KEY || '').trim();
  if (!apiKey) {
    throw new SlipVerifyError('ยังไม่ได้ตั้งค่า EASYSLIP_API_KEY', {
      status: 400,
      code: 'SLIP_PROVIDER_ERROR',
    });
  }

  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(slipBuffer)], { type: 'image/png' }), 'slip.png');

  const resp = await fetch('https://developer.easyslip.com/api/v1/verify', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  });

  const body = (await resp.json().catch(() => ({}))) as {
    status?: number;
    message?: string;
    data?: {
      transRef?: string;
      amount?: { amount?: number };
      sender?: { account?: { name?: { th?: string; en?: string } } };
      receiver?: {
        account?: {
          name?: { th?: string; en?: string };
          bank?: { account?: string };
          proxy?: { account?: string };
        };
      };
    };
  };

  if (!resp.ok || !body?.data?.transRef) {
    throw new SlipVerifyError(body?.message || 'EasySlip ตรวจสอบสลิปไม่สำเร็จ', {
      status: 400,
      code: 'SLIP_PROVIDER_ERROR',
    });
  }

  return {
    transRef: String(body.data.transRef),
    amount: Number(body.data.amount?.amount || 0),
    senderName: body.data.sender?.account?.name?.th || body.data.sender?.account?.name?.en,
    receiverName: body.data.receiver?.account?.name?.th || body.data.receiver?.account?.name?.en,
    receiverAccount:
      body.data.receiver?.account?.proxy?.account || body.data.receiver?.account?.bank?.account,
    rawJson: body,
  };
}

export async function verifyPaymentSlip(params: {
  orderId: string;
  slipBuffer: Buffer;
  expectedAmount: number;
  mockMeta?: {
    transRef?: string;
    amount?: number;
    senderName?: string;
    receiverName?: string;
    receiverAccount?: string;
  };
}): Promise<{ ok: true; verified: boolean; record: SlipVerificationRecord }> {
  const provider = getSlipVerifyProvider();
  const slipHash = computeSlipSha256(params.slipBuffer);

  await checkSlipHashDuplicate(params.slipBuffer, params.orderId);

  let result: ProviderResult;
  let statusStr = 'verified';

  if (provider === 'slipok') {
    result = await verifyViaSlipOk(params.slipBuffer);
  } else if (provider === 'easyslip') {
    result = await verifyViaEasySlip(params.slipBuffer);
  } else if (provider === 'mock') {
    const meta = params.mockMeta || {};
    result = {
      transRef: (meta.transRef || `MOCK-${slipHash.slice(0, 12)}`).trim(),
      amount:
        typeof meta.amount === 'number' && Number.isFinite(meta.amount)
          ? meta.amount
          : params.expectedAmount,
      senderName: meta.senderName || 'Mock Sender',
      receiverName: meta.receiverName || 'Mock Shop',
      receiverAccount: meta.receiverAccount || 'PROMPTPAY',
      rawJson: { mock: true, transRef: meta.transRef, amount: meta.amount },
    };
  } else {
    statusStr = 'manual_confirmed';
    result = {
      transRef: `MANUAL-${slipHash.slice(0, 16)}`,
      amount: params.expectedAmount,
      rawJson: { mode: 'manual' },
    };
  }

  const db = getDb();
  const existingRef = await db.queryOne<{ order_id: string }>(
    'SELECT order_id FROM slip_verifications WHERE trans_ref = ?',
    [result.transRef],
  );
  if (existingRef && existingRef.order_id !== params.orderId) {
    throw new SlipVerifyError(
      `ตรวจพบสลิปเลขที่อ้างอิงซ้ำ (Ref: ${result.transRef}) ถูกใช้กับออเดอร์อื่นแล้ว`,
      {
        status: 409,
        code: 'SLIP_REPLAY_DETECTED',
      },
    );
  }

  const tolerance = Math.max(0, Number(process.env.SLIP_AMOUNT_TOLERANCE ?? 1) || 1);
  if (Math.abs(result.amount - params.expectedAmount) > tolerance) {
    throw new SlipVerifyError(
      `ยอดเงินในสลิปไม่ตรงกับยอดออเดอร์ (ในสลิป ฿${result.amount.toLocaleString()}, ยอดออเดอร์ ฿${params.expectedAmount.toLocaleString()})`,
      {
        status: 400,
        code: 'SLIP_AMOUNT_MISMATCH',
      },
    );
  }

  const now = new Date().toISOString();
  const upsertSql =
    db.driver === 'mysql'
      ? `INSERT INTO slip_verifications (
          trans_ref, order_id, provider, amount, sender_name, receiver_name, receiver_account,
          slip_hash, status, raw_json, verified_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          order_id = VALUES(order_id), provider = VALUES(provider), amount = VALUES(amount),
          sender_name = VALUES(sender_name), receiver_name = VALUES(receiver_name),
          receiver_account = VALUES(receiver_account), slip_hash = VALUES(slip_hash),
          status = VALUES(status), raw_json = VALUES(raw_json), verified_at = VALUES(verified_at)`
      : `INSERT INTO slip_verifications (
          trans_ref, order_id, provider, amount, sender_name, receiver_name, receiver_account,
          slip_hash, status, raw_json, verified_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(trans_ref) DO UPDATE SET
          order_id = excluded.order_id, provider = excluded.provider, amount = excluded.amount,
          sender_name = excluded.sender_name, receiver_name = excluded.receiver_name,
          receiver_account = excluded.receiver_account, slip_hash = excluded.slip_hash,
          status = excluded.status, raw_json = excluded.raw_json, verified_at = excluded.verified_at`;

  await db.execute(upsertSql, [
    result.transRef,
    params.orderId,
    provider,
    result.amount,
    result.senderName ?? null,
    result.receiverName ?? null,
    result.receiverAccount ?? null,
    slipHash,
    statusStr,
    JSON.stringify(result.rawJson),
    now,
  ]);

  const record: SlipVerificationRecord = {
    transRef: result.transRef,
    orderId: params.orderId,
    provider,
    amount: result.amount,
    ...(result.senderName ? { senderName: result.senderName } : {}),
    ...(result.receiverName ? { receiverName: result.receiverName } : {}),
    ...(result.receiverAccount ? { receiverAccount: result.receiverAccount } : {}),
    slipHash,
    status: statusStr,
    verifiedAt: now,
  };

  return { ok: true, verified: provider !== 'none', record };
}

export async function getOrderSlipVerification(
  orderId: string,
): Promise<SlipVerificationRecord | null> {
  if (!isDbReady()) return null;
  const db = getDb();
  const row = await db.queryOne<{
    trans_ref: string;
    order_id: string;
    provider: string;
    amount: number;
    sender_name: string | null;
    receiver_name: string | null;
    receiver_account: string | null;
    slip_hash: string;
    status: string;
    verified_at: string;
  }>(
    'SELECT * FROM slip_verifications WHERE order_id = ? ORDER BY verified_at DESC LIMIT 1',
    [orderId],
  );
  if (!row) return null;
  return {
    transRef: row.trans_ref,
    orderId: row.order_id,
    provider: row.provider as SlipVerifyProvider,
    amount: Number(row.amount),
    ...(row.sender_name ? { senderName: row.sender_name } : {}),
    ...(row.receiver_name ? { receiverName: row.receiver_name } : {}),
    ...(row.receiver_account ? { receiverAccount: row.receiver_account } : {}),
    slipHash: row.slip_hash,
    status: row.status,
    verifiedAt: row.verified_at,
  };
}
