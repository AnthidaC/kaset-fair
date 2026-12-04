import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getDb, isDbReady } from './db/database.js';
import { resolveDataPath } from './runtimePaths.js';
import { createWriteQueue } from './safeStorage.js';

export interface AuditEntry {
  id: string;
  at: string;
  actorId: string | null;
  actorUsername: string;
  actorRole: string;
  action: string;
  target?: string;
  ip?: string;
  detail?: string;
}

const AUDIT_LOG_PATH = resolveDataPath(['server', 'audit-log.jsonl'], ['audit-log.jsonl']);
const auditQueue = createWriteQueue();

function cleanString(val: unknown, maxLen: number): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (!trimmed) return undefined;
  return trimmed.length > maxLen ? `${trimmed.slice(0, maxLen - 3)}...` : trimmed;
}

async function insertAuditRow(entry: AuditEntry): Promise<void> {
  const db = getDb();
  const insertSql =
    db.driver === 'mysql'
      ? `INSERT IGNORE INTO audit_logs (id, at, actor_id, actor_username, actor_role, action, target, ip, detail)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      : `INSERT OR IGNORE INTO audit_logs (id, at, actor_id, actor_username, actor_role, action, target, ip, detail)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`;
  await db.execute(insertSql, [
    entry.id,
    entry.at,
    entry.actorId ?? null,
    entry.actorUsername,
    entry.actorRole,
    entry.action,
    entry.target ?? null,
    entry.ip ?? null,
    entry.detail ?? null,
  ]);
}

export async function initAuditFromDb(): Promise<void> {
  if (!isDbReady()) return;
  const db = getDb();
  const row = await db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM audit_logs');
  const existingCount = Number(row?.cnt ?? 0);
  if (existingCount === 0 && fs.existsSync(AUDIT_LOG_PATH)) {
    const legacy = listAuditLogs(500).reverse();
    for (const entry of legacy) {
      await insertAuditRow(entry).catch(() => {});
    }
  }
}

export function recordAudit(input: Omit<AuditEntry, 'id' | 'at'>): void {
  const entry: AuditEntry = {
    id: `aud-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`,
    at: new Date().toISOString(),
    actorId: input.actorId ?? null,
    actorUsername: cleanString(input.actorUsername, 80) || 'system',
    actorRole: cleanString(input.actorRole, 32) || 'system',
    action: cleanString(input.action, 80) || 'unknown',
    target: cleanString(input.target, 160),
    ip: cleanString(input.ip, 80),
    detail: cleanString(input.detail, 500),
  };

  if (isDbReady()) {
    void auditQueue.runExclusive(async () => {
      try {
        await insertAuditRow(entry);
      } catch {
        // Non-fatal
      }
    });
    return;
  }

  try {
    fs.mkdirSync(path.dirname(AUDIT_LOG_PATH), { recursive: true });
    fs.appendFileSync(AUDIT_LOG_PATH, `${JSON.stringify(entry)}\n`, 'utf8');
  } catch {
    // Non-fatal: never block business operations if audit disk append fails
  }
}

export function listAuditLogs(limit = 100): AuditEntry[] {
  const safeLimit = Math.max(1, Math.min(500, Math.floor(limit) || 100));
  try {
    if (!fs.existsSync(AUDIT_LOG_PATH)) return [];
    const raw = fs.readFileSync(AUDIT_LOG_PATH, 'utf8');
    if (!raw.trim()) return [];
    const lines = raw.trim().split(/\r?\n/);
    const entries: AuditEntry[] = [];
    for (let i = lines.length - 1; i >= 0 && entries.length < safeLimit; i--) {
      const line = lines[i].trim();
      if (!line) continue;
      try {
        const parsed = JSON.parse(line) as AuditEntry;
        if (parsed && typeof parsed.id === 'string' && typeof parsed.action === 'string') {
          entries.push(parsed);
        }
      } catch {
        // Skip malformed line
      }
    }
    return entries;
  } catch {
    return [];
  }
}

export async function listAuditLogsAsync(limit = 100): Promise<AuditEntry[]> {
  const safeLimit = Math.max(1, Math.min(500, Math.floor(limit) || 100));
  if (!isDbReady()) {
    return listAuditLogs(safeLimit);
  }
  await auditQueue.runExclusive(() => undefined);
  const db = getDb();
  const rows = await db.query<{
    id: string;
    at: string;
    actor_id: string | null;
    actor_username: string;
    actor_role: string;
    action: string;
    target: string | null;
    ip: string | null;
    detail: string | null;
  }>(
    `SELECT id, at, actor_id, actor_username, actor_role, action, target, ip, detail
     FROM audit_logs
     ORDER BY at DESC
     LIMIT ?`,
    [safeLimit],
  );
  return rows.map((r) => ({
    id: r.id,
    at: r.at,
    actorId: r.actor_id,
    actorUsername: r.actor_username,
    actorRole: r.actor_role,
    action: r.action,
    ...(r.target ? { target: r.target } : {}),
    ...(r.ip ? { ip: r.ip } : {}),
    ...(r.detail ? { detail: r.detail } : {}),
  }));
}
