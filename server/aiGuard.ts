import type { NextFunction, Request, Response } from 'express';

export class AiGuardError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'AiGuardError';
    this.status = status;
  }
}

function getMaxConcurrentAiJobs(): number {
  const parsed = Number(process.env.AI_MAX_CONCURRENT);
  if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 10) {
    return Math.floor(parsed);
  }
  return 2;
}

export function getPublicAiLimitPerHour(): number {
  const parsed = Number(process.env.AI_PUBLIC_RATE_LIMIT_PER_HOUR);
  if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 500) {
    return Math.floor(parsed);
  }
  return 10;
}

const MAX_WAITING_QUEUE = 12;
let activeJobs = 0;
const waiters: Array<() => void> = [];

export async function runWithAiConcurrencyLimit<T>(fn: () => Promise<T>): Promise<T> {
  const maxConcurrent = getMaxConcurrentAiJobs();
  if (activeJobs >= maxConcurrent) {
    if (waiters.length >= MAX_WAITING_QUEUE) {
      throw new AiGuardError(
        'ขณะนี้มีลูกค้าใช้งานแปลงรูป AI พร้อมกันจำนวนมาก กรุณารอสักครู่แล้วกดลองใหม่อีกครั้ง',
        503,
      );
    }
    await new Promise<void>((resolve) => {
      waiters.push(resolve);
    });
  }

  activeJobs += 1;
  try {
    return await fn();
  } finally {
    activeJobs -= 1;
    const next = waiters.shift();
    if (next) next();
  }
}

const AI_WINDOW_MS = 60 * 60 * 1000;
const publicAiHits = new Map<string, number[]>();

export function checkPublicAiRateLimit(req: Request, res: Response, next: NextFunction): void {
  if (req.authUser) {
    next();
    return;
  }

  const maxHits = getPublicAiLimitPerHour();
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const cutoff = now - AI_WINDOW_MS;
  const existing = (publicAiHits.get(ip) || []).filter((ts) => ts > cutoff);

  if (existing.length >= maxHits) {
    const oldest = existing[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + AI_WINDOW_MS - now) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    res.status(429).json({
      error: `คุณใช้งานแปลงภาพ AI ครบโควตาชั่วคราวแล้ว (${maxHits} ครั้ง/ชั่วโมง) กรุณารอสักครู่หรือเลือกโหมดแปลงลายเส้นออฟไลน์แทน`,
      code: 'AI_RATE_LIMIT',
      retryAfterSec,
    });
    return;
  }

  existing.push(now);
  publicAiHits.set(ip, existing);
  if (publicAiHits.size > 1000) {
    for (const [k, stamps] of publicAiHits.entries()) {
      if (stamps.every((ts) => ts <= cutoff)) {
        publicAiHits.delete(k);
      }
    }
  }
  next();
}
