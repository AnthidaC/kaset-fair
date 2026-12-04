import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { resolveDataPath } from './runtimePaths.js';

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

function cleanString(val: unknown, maxLen: number): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.trim();
  if (!trimmed) return undefined;
  return trimmed.length > maxLen ? `${trimmed.slice(0, maxLen - 3)}...` : trimmed;
}

export function recordAudit(input: Omit<AuditEntry, 'id' | 'at'>): void {
  try {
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
