import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const REDACT_KEYS = new Set([
  'password',
  'pin',
  'token',
  'secret',
  'apikey',
  'authorization',
  'cookie',
  'licensekey',
  'privatekey',
]);

function redactObject(val: unknown): unknown {
  if (Array.isArray(val)) return val.map(redactObject);
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (REDACT_KEYS.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactObject(v);
      }
    }
    return out;
  }
  return val;
}

export function logStructured(
  level: 'info' | 'warn' | 'error',
  event: string,
  meta: Record<string, unknown> = {},
): void {
  const cleanMeta = redactObject(meta) as Record<string, unknown>;
  const entry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...cleanMeta,
  };

  if (process.env.LOG_FORMAT?.trim().toLowerCase() === 'json') {
    const line = JSON.stringify(entry);
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else console.log(line);
    return;
  }

  if (level === 'error') {
    console.error(`[${event}]`, cleanMeta);
  } else if (level === 'warn') {
    console.warn(`[${event}]`, cleanMeta);
  }
}

const startedAt = new Date().toISOString();
const startedAtMs = Date.now();
let activeRequests = 0;
let totalRequests = 0;
let error4xxCount = 0;
let error5xxCount = 0;
const latencyRing: number[] = [];
const recentErrors: Array<{
  at: string;
  requestId: string;
  method: string;
  path: string;
  status: number;
  durationMs: number;
}> = [];

function recordLatency(ms: number): void {
  latencyRing.push(ms);
  if (latencyRing.length > 500) {
    latencyRing.shift();
  }
}

export function createObservabilityMiddleware() {
  return (req: Request, res: Response, next: NextFunction): void => {
    const incomingId = req.headers['x-request-id'];
    const requestId =
      typeof incomingId === 'string' && incomingId.trim()
        ? incomingId.trim().slice(0, 64)
        : crypto.randomBytes(8).toString('hex');

    res.setHeader('X-Request-Id', requestId);
    const startNs = process.hrtime.bigint();
    activeRequests += 1;
    totalRequests += 1;

    let finished = false;
    const onDone = () => {
      if (finished) return;
      finished = true;
      activeRequests = Math.max(0, activeRequests - 1);

      const durationMs = Number((Number(process.hrtime.bigint() - startNs) / 1_000_000).toFixed(2));
      recordLatency(durationMs);

      const status = res.statusCode || 200;
      if (status >= 500) {
        error5xxCount += 1;
        recentErrors.unshift({
          at: new Date().toISOString(),
          requestId,
          method: req.method,
          path: req.originalUrl || req.url,
          status,
          durationMs,
        });
        if (recentErrors.length > 25) {
          recentErrors.length = 25;
        }
        logStructured('error', 'http_5xx', {
          requestId,
          method: req.method,
          path: req.originalUrl || req.url,
          status,
          durationMs,
        });
      } else if (status >= 400) {
        error4xxCount += 1;
      }

      if (durationMs > 2500) {
        logStructured('warn', 'http_slow_request', {
          requestId,
          method: req.method,
          path: req.originalUrl || req.url,
          status,
          durationMs,
        });
      }
    };

    res.on('finish', onDone);
    res.on('close', onDone);
    next();
  };
}

export function getObservabilityMetrics() {
  const mem = process.memoryUsage();
  const sorted = [...latencyRing].sort((a, b) => a - b);
  const avgLatencyMs =
    sorted.length > 0
      ? Number((sorted.reduce((sum, v) => sum + v, 0) / sorted.length).toFixed(2))
      : 0;
  const p95Index = sorted.length > 0 ? Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95)) : 0;
  const p95LatencyMs = sorted.length > 0 ? sorted[p95Index] : 0;

  return {
    startedAt,
    uptimeSeconds: Math.max(0, Math.floor((Date.now() - startedAtMs) / 1000)),
    activeRequests,
    totalRequests,
    error4xxCount,
    error5xxCount,
    avgLatencyMs,
    p95LatencyMs,
    memory: {
      rssMb: Number((mem.rss / (1024 * 1024)).toFixed(1)),
      heapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(1)),
    },
    recentErrors: [...recentErrors],
  };
}

export interface OpsAlertItem {
  level: 'warn' | 'critical';
  code: string;
  message: string;
}

export function evaluateOpsAlerts(params: {
  dbOk: boolean;
  storageWarning: 'ok' | 'warn' | 'critical';
  error5xxCount: number;
  lastBackupAt: string | null;
}): OpsAlertItem[] {
  const alerts: OpsAlertItem[] = [];
  if (!params.dbOk) {
    alerts.push({
      level: 'critical',
      code: 'DB_UNHEALTHY',
      message: 'ฐานข้อมูลไม่ตอบสนอง กรุณาตรวจสอบการเชื่อมต่อ',
    });
  }
  if (params.storageWarning === 'critical') {
    alerts.push({
      level: 'critical',
      code: 'STORAGE_CRITICAL',
      message: 'พื้นที่เก็บข้อมูลใกล้เต็มวิกฤตหรือเกินโควตา',
    });
  } else if (params.storageWarning === 'warn') {
    alerts.push({
      level: 'warn',
      code: 'STORAGE_WARN',
      message: 'พื้นที่เก็บข้อมูลเหลือน้อยกว่าเกณฑ์แนะนำ',
    });
  }
  if (params.error5xxCount > 0) {
    alerts.push({
      level: 'warn',
      code: 'HTTP_5XX_DETECTED',
      message: `ตรวจพบข้อผิดพลาดฝั่งเซิร์ฟเวอร์ (5xx) จำนวน ${params.error5xxCount} ครั้ง`,
    });
  }
  if (!params.lastBackupAt) {
    alerts.push({
      level: 'warn',
      code: 'NO_BACKUP_YET',
      message: 'ยังไม่มีการสำรองฐานข้อมูล แนะนำกดสำรองข้อมูล 1 ครั้ง',
    });
  }
  return alerts;
}
