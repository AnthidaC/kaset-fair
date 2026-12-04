import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import {
  authenticateToken,
  parseCookie,
  SESSION_COOKIE_NAME,
  type PublicAuthUser,
  type UserRole,
} from './authService.js';

declare global {
  namespace Express {
    interface Request {
      authUser?: PublicAuthUser | null;
      authSessionId?: string | null;
      rawAuthToken?: string | null;
    }
  }
}

export function createHelmetMiddleware() {
  return helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    frameguard: { action: 'sameorigin' },
  });
}

function getAllowedCorsOrigins(): Set<string> {
  const raw = process.env.CORS_ALLOWED_ORIGINS?.trim() || '';
  const origins = new Set<string>();
  for (const part of raw.split(',')) {
    const cleaned = part.trim().replace(/\/+$/, '');
    if (cleaned) origins.add(cleaned);
  }
  return origins;
}

export function createCorsMiddleware() {
  const allowList = getAllowedCorsOrigins();
  return (req: Request, res: Response, next: NextFunction) => {
    const origin = req.get('origin');
    const host = req.get('host');
    const expectedSameOrigins = new Set<string>();
    if (host) {
      expectedSameOrigins.add(`http://${host}`);
      expectedSameOrigins.add(`https://${host}`);
    }

    const isAllowed =
      !origin ||
      expectedSameOrigins.has(origin) ||
      allowList.has(origin);

    return cors({
      origin: isAllowed ? origin || true : false,
      credentials: true,
    })(req, res, next);
  };
}

const smallJsonParser = express.json({ limit: '64kb' });
const standardJsonParser = express.json({ limit: '2mb' });
const mediaJsonParser = express.json({ limit: '35mb' });

export function createDynamicJsonMiddleware() {
  return (req: Request, res: Response, next: NextFunction) => {
    const p = req.path || '';
    if (p.includes('/api/auth/') || p.includes('/api/admin/users')) {
      smallJsonParser(req, res, next);
      return;
    }
    if (
      p.includes('/api/ai/convert') ||
      p.includes('/api/export/') ||
      p.includes('/api/orders') ||
      p.includes('/api/public/orders') ||
      p.includes('/api/upload-sessions/') ||
      p.includes('/api/banners/save') ||
      p.includes('/api/settings') ||
      p.includes('/api/admin/back-logo')
    ) {
      mediaJsonParser(req, res, next);
      return;
    }
    standardJsonParser(req, res, next);
  };
}

export function attachAuthContext(req: Request, _res: Response, next: NextFunction): void {
  const cookieToken = parseCookie(req.headers.cookie, SESSION_COOKIE_NAME);
  const authHeader = req.get('authorization');
  const bearerToken =
    authHeader && authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : null;

  const rawToken = cookieToken || bearerToken;
  if (!rawToken) {
    req.authUser = null;
    req.authSessionId = null;
    req.rawAuthToken = null;
    next();
    return;
  }

  const verified = authenticateToken(rawToken);
  if (!verified) {
    req.authUser = null;
    req.authSessionId = null;
    req.rawAuthToken = null;
    next();
    return;
  }

  req.authUser = verified.user;
  req.authSessionId = verified.sessionId;
  req.rawAuthToken = rawToken;
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({
      error: 'กรุณาเข้าสู่ระบบแอดมินก่อนใช้งาน',
      code: 'AUTH_REQUIRED',
    });
    return;
  }
  next();
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({
        error: 'กรุณาเข้าสู่ระบบแอดมินก่อนใช้งาน',
        code: 'AUTH_REQUIRED',
      });
      return;
    }
    if (!roles.includes(req.authUser.role)) {
      res.status(403).json({
        error: 'บัญชีของคุณไม่มีสิทธิ์ใช้งานส่วนนี้',
        code: 'FORBIDDEN',
      });
      return;
    }
    next();
  };
}

export function createIpRateLimiter(opts: {
  windowMs: number;
  max: number;
  keyPrefix: string;
  message: string;
}) {
  const hits = new Map<string, number[]>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${opts.keyPrefix}::${ip}`;
    const now = Date.now();
    const cutoff = now - opts.windowMs;
    const recent = (hits.get(key) || []).filter((ts) => ts > cutoff);

    if (recent.length >= opts.max) {
      const oldest = recent[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + opts.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: opts.message,
        code: 'RATE_LIMITED',
        retryAfterSec,
      });
      return;
    }

    recent.push(now);
    hits.set(key, recent);
    if (hits.size > 2000) {
      for (const [k, stamps] of hits.entries()) {
        if (stamps.every((ts) => ts <= cutoff)) {
          hits.delete(k);
        }
      }
    }
    next();
  };
}
