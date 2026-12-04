import crypto from 'node:crypto';
import { buildForUpdateSuffix, buildUpsertCounterSql, getDb, isDbReady } from './db/database.js';

export interface CreditLedgerEntry {
  id: string;
  delta: number;
  balanceAfter: number;
  reason: string;
  refId?: string;
  actor?: string;
  note?: string;
  createdAt: string;
}

export class CreditWalletError extends Error {
  status: number;
  code: 'INSUFFICIENT_CREDITS' | 'INVALID_AMOUNT';
  balance: number;

  constructor(
    message: string,
    opts: { status: number; code: 'INSUFFICIENT_CREDITS' | 'INVALID_AMOUNT'; balance: number },
  ) {
    super(message);
    this.name = 'CreditWalletError';
    this.status = opts.status;
    this.code = opts.code;
    this.balance = opts.balance;
  }
}

export function isCreditWalletEnforced(): boolean {
  return process.env.CREDIT_WALLET_ENFORCED === 'true';
}

export async function getCreditBalance(): Promise<number> {
  if (!isDbReady()) return 0;
  const db = getDb();
  const row = await db.queryOne<{ current_value: number }>(
    'SELECT current_value FROM app_counters WHERE counter_key = ?',
    ['credit_balance'],
  );
  return row ? Math.max(0, Number(row.current_value) || 0) : 0;
}

export async function topUpCredits(
  amount: number,
  actor: string,
  note?: string,
  refId?: string,
): Promise<{ balance: number; entryId: string }> {
  const safeAmount = Math.floor(Number(amount) || 0);
  if (safeAmount <= 0) {
    throw new CreditWalletError('จำนวนเครดิตที่เติมต้องมากกว่า 0', {
      status: 400,
      code: 'INVALID_AMOUNT',
      balance: await getCreditBalance(),
    });
  }

  const db = getDb();
  return db.transaction(async (tx) => {
    const row = await tx.queryOne<{ current_value: number }>(
      `SELECT current_value FROM app_counters WHERE counter_key = ?${buildForUpdateSuffix(tx.driver)}`,
      ['credit_balance'],
    );
    const current = row ? Math.max(0, Number(row.current_value) || 0) : 0;
    const nextBalance = current + safeAmount;
    const now = new Date().toISOString();
    const entryId = `crd-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;

    await tx.execute(buildUpsertCounterSql(tx.driver), ['credit_balance', nextBalance, now]);
    await tx.execute(
      `INSERT INTO credit_ledger (id, delta, balance_after, reason, ref_id, actor, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [entryId, safeAmount, nextBalance, 'topup', refId ?? null, actor, note ?? null, now],
    );

    return { balance: nextBalance, entryId };
  });
}

export async function consumeCredits(
  amount: number,
  reason: string,
  refId?: string,
  actor?: string,
  note?: string,
): Promise<{ balance: number; entryId: string }> {
  const safeAmount = Math.max(1, Math.floor(Number(amount) || 1));
  const db = getDb();

  return db.transaction(async (tx) => {
    const row = await tx.queryOne<{ current_value: number }>(
      `SELECT current_value FROM app_counters WHERE counter_key = ?${buildForUpdateSuffix(tx.driver)}`,
      ['credit_balance'],
    );
    const current = row ? Math.max(0, Number(row.current_value) || 0) : 0;
    if (current < safeAmount) {
      throw new CreditWalletError(
        `เครดิตบริการเสริมไม่เพียงพอ (คงเหลือ ${current} เครดิต, ต้องการ ${safeAmount} เครดิต)`,
        {
          status: 402,
          code: 'INSUFFICIENT_CREDITS',
          balance: current,
        },
      );
    }

    const nextBalance = current - safeAmount;
    const now = new Date().toISOString();
    const entryId = `crd-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;

    await tx.execute(buildUpsertCounterSql(tx.driver), ['credit_balance', nextBalance, now]);
    await tx.execute(
      `INSERT INTO credit_ledger (id, delta, balance_after, reason, ref_id, actor, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [entryId, -safeAmount, nextBalance, reason, refId ?? null, actor ?? null, note ?? null, now],
    );

    return { balance: nextBalance, entryId };
  });
}

export async function refundCredits(
  amount: number,
  reason: string,
  refId?: string,
  actor?: string,
): Promise<{ balance: number }> {
  const safeAmount = Math.max(1, Math.floor(Number(amount) || 1));
  if (!isDbReady()) return { balance: 0 };
  const db = getDb();
  return db.transaction(async (tx) => {
    const row = await tx.queryOne<{ current_value: number }>(
      `SELECT current_value FROM app_counters WHERE counter_key = ?${buildForUpdateSuffix(tx.driver)}`,
      ['credit_balance'],
    );
    const current = row ? Math.max(0, Number(row.current_value) || 0) : 0;
    const nextBalance = current + safeAmount;
    const now = new Date().toISOString();
    const entryId = `crd-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    await tx.execute(buildUpsertCounterSql(tx.driver), ['credit_balance', nextBalance, now]);
    await tx.execute(
      `INSERT INTO credit_ledger (id, delta, balance_after, reason, ref_id, actor, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [entryId, safeAmount, nextBalance, reason, refId ?? null, actor ?? null, 'auto-refund', now],
    );
    return { balance: nextBalance };
  });
}

export async function listCreditLedger(limit = 100): Promise<CreditLedgerEntry[]> {
  if (!isDbReady()) return [];
  const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
  const db = getDb();
  const rows = await db.query<{
    id: string;
    delta: number;
    balance_after: number;
    reason: string;
    ref_id: string | null;
    actor: string | null;
    note: string | null;
    created_at: string;
  }>(
    `SELECT id, delta, balance_after, reason, ref_id, actor, note, created_at
     FROM credit_ledger
     ORDER BY created_at DESC
     LIMIT ${safeLimit}`,
  );
  return rows.map((r) => ({
    id: r.id,
    delta: Number(r.delta),
    balanceAfter: Number(r.balance_after),
    reason: r.reason,
    ...(r.ref_id ? { refId: r.ref_id } : {}),
    ...(r.actor ? { actor: r.actor } : {}),
    ...(r.note ? { note: r.note } : {}),
    createdAt: r.created_at,
  }));
}
