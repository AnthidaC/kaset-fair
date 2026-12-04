import crypto from 'node:crypto';
import fs from 'node:fs';
import type { Request, Response } from 'express';
import { recordAudit } from './auditService.js';
import { buildUpsertKvSql, buildUpsertUserSql, getDb, isDbReady } from './db/database.js';
import { resolveDataPath } from './runtimePaths.js';
import { atomicWriteFileSync, createWriteQueue, readJsonWithBackupFallback } from './safeStorage.js';

export type UserRole = 'owner' | 'staff' | 'operator';

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  passwordHash: string;
  pinHash?: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

export interface PublicAuthUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  hasPin: boolean;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

interface StoredSession {
  id: string;
  tokenHash: string;
  userId: string;
  createdAt: string;
  expiresAt: string;
  userAgent?: string;
  ip?: string;
}

interface AuthStore {
  version: number;
  sessionSecret: string;
  users: AuthUser[];
  sessions: StoredSession[];
}

export class AuthError extends Error {
  status: number;
  code: string;
  retryAfterSec?: number;

  constructor(message: string, status = 400, code = 'AUTH_ERROR', retryAfterSec?: number) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
    this.code = code;
    this.retryAfterSec = retryAfterSec;
  }
}

export const SESSION_COOKIE_NAME = 'wl_session';

const AUTH_PATH = resolveDataPath(['server', 'auth.json'], ['auth.json']);
const authWriteQueue = createWriteQueue();

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MS = 15 * 60 * 1000;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000;

interface FailureRecord {
  count: number;
  firstAttemptAt: number;
  lockedUntil: number;
}

const failureMap = new Map<string, FailureRecord>();
let activeSetupCode: string | null = null;
let authStoreCache: AuthStore | null = null;

function getSessionTtlMs(): number {
  const hours = Number(process.env.AUTH_SESSION_TTL_HOURS);
  const safeHours = Number.isFinite(hours) && hours >= 1 && hours <= 720 ? hours : 24;
  return safeHours * 60 * 60 * 1000;
}

function hashSecret(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifySecret(plain: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(plain, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function hashSessionToken(rawToken: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(rawToken).digest('hex');
}

function timingSafeTextEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function generateSetupCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) {
    if (i === 4) out += '-';
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function isValidAuthStore(val: unknown): val is AuthStore {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return false;
  const obj = val as Partial<AuthStore>;
  return (
    typeof obj.sessionSecret === 'string' &&
    Array.isArray(obj.users) &&
    Array.isArray(obj.sessions)
  );
}

function readAuthStore(): AuthStore {
  if (authStoreCache) return authStoreCache;
  const fallbackSecret = process.env.AUTH_SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
  const fallback: AuthStore = {
    version: 1,
    sessionSecret: fallbackSecret,
    users: [],
    sessions: [],
  };
  const { value } = readJsonWithBackupFallback<AuthStore>(AUTH_PATH, isValidAuthStore, fallback);
  const envSecret = process.env.AUTH_SESSION_SECRET?.trim();
  const normalized: AuthStore = {
    version: 1,
    sessionSecret: envSecret || value.sessionSecret || fallbackSecret,
    users: Array.isArray(value.users) ? value.users : [],
    sessions: Array.isArray(value.sessions) ? value.sessions : [],
  };
  authStoreCache = normalized;
  return normalized;
}

async function persistAuthStoreToDb(store: AuthStore): Promise<AuthStore> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const prunedSessions = store.sessions.filter((s) => {
    const exp = Date.parse(s.expiresAt);
    return Number.isFinite(exp) && exp > nowMs;
  });
  const next: AuthStore = {
    ...store,
    sessions: prunedSessions,
  };

  if (isDbReady()) {
    const db = getDb();
    await db.transaction(async (tx) => {
      await tx.execute(buildUpsertKvSql(tx.driver), [
        'auth_meta',
        JSON.stringify({ version: 1, sessionSecret: next.sessionSecret }),
        nowIso,
      ]);

      await tx.execute('DELETE FROM user_sessions');
      await tx.execute('DELETE FROM users');

      const upsertUserSql = buildUpsertUserSql(tx.driver);
      for (const u of next.users) {
        await tx.execute(upsertUserSql, [
          u.id,
          u.username,
          u.displayName,
          u.role,
          u.passwordHash,
          u.pinHash ?? null,
          u.active ? 1 : 0,
          u.createdAt,
          u.updatedAt,
          u.lastLoginAt ?? null,
        ]);
      }

      for (const s of next.sessions) {
        await tx.execute(
          `INSERT INTO user_sessions (id, token_hash, user_id, created_at, expires_at, user_agent, ip)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            s.id,
            s.tokenHash,
            s.userId,
            s.createdAt,
            s.expiresAt,
            s.userAgent ?? null,
            s.ip ?? null,
          ],
        );
      }
    });
  } else {
    atomicWriteFileSync(AUTH_PATH, JSON.stringify(next, null, 2), 'utf8');
  }

  authStoreCache = next;
  return next;
}

export function toPublicUser(user: AuthUser): PublicAuthUser {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    hasPin: Boolean(user.pinHash),
    active: user.active,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    lastLoginAt: user.lastLoginAt,
  };
}

function checkLockout(key: string): void {
  const now = Date.now();
  const rec = failureMap.get(key);
  if (!rec) return;
  if (rec.lockedUntil > now) {
    const retryAfterSec = Math.max(1, Math.ceil((rec.lockedUntil - now) / 1000));
    throw new AuthError(
      `กรอกผิดเกินกำหนด กรุณารออีก ${Math.ceil(retryAfterSec / 60)} นาทีแล้วลองใหม่`,
      429,
      'RATE_LIMITED',
      retryAfterSec,
    );
  }
  if (now - rec.firstAttemptAt > LOCKOUT_WINDOW_MS) {
    failureMap.delete(key);
  }
}

function recordFailedAttempt(key: string): void {
  const now = Date.now();
  const existing = failureMap.get(key);
  if (!existing || now - existing.firstAttemptAt > LOCKOUT_WINDOW_MS) {
    failureMap.set(key, { count: 1, firstAttemptAt: now, lockedUntil: 0 });
    return;
  }
  const nextCount = existing.count + 1;
  failureMap.set(key, {
    count: nextCount,
    firstAttemptAt: existing.firstAttemptAt,
    lockedUntil: nextCount >= MAX_FAILED_ATTEMPTS ? now + LOCKOUT_DURATION_MS : 0,
  });
}

function clearFailedAttempts(key: string): void {
  failureMap.delete(key);
}

function assertPinUnique(users: AuthUser[], pin: string, excludeUserId?: string): void {
  for (const u of users) {
    if (excludeUserId && u.id === excludeUserId) continue;
    if (u.pinHash && verifySecret(pin, u.pinHash)) {
      throw new AuthError('PIN นี้ถูกใช้งานโดยผู้ใช้อื่นแล้ว กรุณาตั้ง PIN อื่น', 400, 'PIN_CONFLICT');
    }
  }
}

function createSessionInStore(
  store: AuthStore,
  user: AuthUser,
  meta?: { ip?: string; userAgent?: string },
): { store: AuthStore; rawToken: string; expiresAtMs: number } {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken, store.sessionSecret);
  const nowMs = Date.now();
  const expiresAtMs = nowMs + getSessionTtlMs();
  const session: StoredSession = {
    id: `sess-${crypto.randomBytes(6).toString('hex')}`,
    tokenHash,
    userId: user.id,
    createdAt: new Date(nowMs).toISOString(),
    expiresAt: new Date(expiresAtMs).toISOString(),
    ip: meta?.ip,
    userAgent: meta?.userAgent?.slice(0, 200),
  };

  const sameUser = store.sessions.filter((s) => s.userId === user.id);
  const otherUsers = store.sessions.filter((s) => s.userId !== user.id);
  const keptSameUser = sameUser.slice(-19);

  return {
    store: {
      ...store,
      sessions: [...otherUsers, ...keptSameUser, session],
    },
    rawToken,
    expiresAtMs,
  };
}

export async function initAuth(): Promise<{
  initialized: boolean;
  autoCreatedOwner: boolean;
  setupCode: string | null;
}> {
  if (isDbReady()) {
    const db = getDb();
    const metaRow = await db.queryOne<{ value_json: string }>(
      'SELECT value_json FROM app_kv WHERE key_name = ?',
      ['auth_meta'],
    );
    const userRows = await db.query<{
      id: string;
      username: string;
      display_name: string;
      role: string;
      password_hash: string;
      pin_hash: string | null;
      active: number;
      created_at: string;
      updated_at: string;
      last_login_at: string | null;
    }>('SELECT * FROM users');
    const sessRows = await db.query<{
      id: string;
      token_hash: string;
      user_id: string;
      created_at: string;
      expires_at: string;
      user_agent: string | null;
      ip: string | null;
    }>('SELECT * FROM user_sessions');

    const envSecret = process.env.AUTH_SESSION_SECRET?.trim();
    let metaSecret = '';
    if (metaRow?.value_json) {
      try {
        const parsed = JSON.parse(metaRow.value_json) as { sessionSecret?: string };
        metaSecret = parsed.sessionSecret || '';
      } catch {
        // ignore malformed meta
      }
    }

    if (userRows.length > 0 || metaRow) {
      const store: AuthStore = {
        version: 1,
        sessionSecret: envSecret || metaSecret || crypto.randomBytes(32).toString('hex'),
        users: userRows.map((r) => ({
          id: r.id,
          username: r.username,
          displayName: r.display_name,
          role: (r.role === 'owner' || r.role === 'staff' || r.role === 'operator' ? r.role : 'staff') as UserRole,
          passwordHash: r.password_hash,
          ...(r.pin_hash ? { pinHash: r.pin_hash } : {}),
          active: Boolean(r.active),
          createdAt: r.created_at,
          updatedAt: r.updated_at,
          ...(r.last_login_at ? { lastLoginAt: r.last_login_at } : {}),
        })),
        sessions: sessRows.map((s) => ({
          id: s.id,
          tokenHash: s.token_hash,
          userId: s.user_id,
          createdAt: s.created_at,
          expiresAt: s.expires_at,
          ...(s.user_agent ? { userAgent: s.user_agent } : {}),
          ...(s.ip ? { ip: s.ip } : {}),
        })),
      };
      authStoreCache = store;
    } else if (fs.existsSync(AUTH_PATH)) {
      const legacy = readAuthStore();
      await persistAuthStoreToDb(legacy);
    } else {
      const emptyStore: AuthStore = {
        version: 1,
        sessionSecret: envSecret || crypto.randomBytes(32).toString('hex'),
        users: [],
        sessions: [],
      };
      await persistAuthStoreToDb(emptyStore);
    }
  }

  const store = readAuthStore();
  if (store.users.length > 0) {
    activeSetupCode = null;
    await persistAuthStoreToDb(store);
    return { initialized: true, autoCreatedOwner: false, setupCode: null };
  }

  const initPassword = process.env.ADMIN_INIT_PASSWORD?.trim() || '';
  if (initPassword.length >= 6) {
    const rawUser = (process.env.ADMIN_INIT_USER?.trim() || 'admin').toLowerCase();
    const username = /^[a-z0-9_.-]{3,32}$/.test(rawUser) ? rawUser : 'admin';
    const now = new Date().toISOString();
    const owner: AuthUser = {
      id: `usr-${crypto.randomBytes(6).toString('hex')}`,
      username,
      displayName: 'เจ้าของร้าน (Admin)',
      role: 'owner',
      passwordHash: hashSecret(initPassword),
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    await persistAuthStoreToDb({ ...store, users: [owner] });
    activeSetupCode = null;
    recordAudit({
      actorId: owner.id,
      actorUsername: owner.username,
      actorRole: owner.role,
      action: 'auth.bootstrap_env',
      target: owner.username,
      detail: 'Auto-created initial owner account from ADMIN_INIT_PASSWORD',
    });
    return { initialized: true, autoCreatedOwner: true, setupCode: null };
  }

  const envSetup = process.env.ADMIN_SETUP_CODE?.trim();
  activeSetupCode = envSetup || generateSetupCode();
  return { initialized: false, autoCreatedOwner: false, setupCode: activeSetupCode };
}

export function isAuthInitialized(): boolean {
  return readAuthStore().users.length > 0;
}

export function getSetupCodeForLog(): string | null {
  return activeSetupCode;
}

export function hasAnyPinUser(): boolean {
  return readAuthStore().users.some((u) => u.active && Boolean(u.pinHash));
}

export async function completeFirstRunSetup(input: {
  setupCode: string;
  username: string;
  displayName?: string;
  password: string;
  pin?: string;
  ip?: string;
  userAgent?: string;
}): Promise<{ user: PublicAuthUser; token: string; maxAgeSec: number }> {
  return authWriteQueue.runExclusive(async () => {
    const store = readAuthStore();
    if (store.users.length > 0) {
      throw new AuthError('ระบบได้ตั้งค่าบัญชีเจ้าของร้านเรียบร้อยแล้ว กรุณาเข้าสู่ระบบปกติ', 409, 'ALREADY_INITIALIZED');
    }

    const expected = activeSetupCode || process.env.ADMIN_SETUP_CODE?.trim() || '';
    const provided = input.setupCode.trim();
    if (!expected || !timingSafeTextEqual(provided.toUpperCase(), expected.toUpperCase())) {
      recordAudit({
        actorId: null,
        actorUsername: input.username || 'unknown',
        actorRole: 'anonymous',
        action: 'auth.setup_failed',
        ip: input.ip,
        detail: 'Invalid first-run setup code',
      });
      throw new AuthError('รหัส Setup Code ไม่ถูกต้อง (ดูได้จากหน้าต่าง Terminal/Log ของเซิร์ฟเวอร์)', 403, 'INVALID_SETUP_CODE');
    }

    const username = input.username.trim().toLowerCase();
    const now = new Date().toISOString();
    const owner: AuthUser = {
      id: `usr-${crypto.randomBytes(6).toString('hex')}`,
      username,
      displayName: input.displayName?.trim() || 'เจ้าของร้าน',
      role: 'owner',
      passwordHash: hashSecret(input.password),
      ...(input.pin?.trim() ? { pinHash: hashSecret(input.pin.trim()) } : {}),
      active: true,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: now,
    };

    const withUser: AuthStore = { ...store, users: [owner] };
    const { store: nextStore, rawToken, expiresAtMs } = createSessionInStore(withUser, owner, {
      ip: input.ip,
      userAgent: input.userAgent,
    });
    await persistAuthStoreToDb(nextStore);
    activeSetupCode = null;

    recordAudit({
      actorId: owner.id,
      actorUsername: owner.username,
      actorRole: owner.role,
      action: 'auth.setup',
      target: owner.username,
      ip: input.ip,
      detail: 'Completed first-run owner setup',
    });

    return {
      user: toPublicUser(owner),
      token: rawToken,
      maxAgeSec: Math.floor((expiresAtMs - Date.now()) / 1000),
    };
  });
}

export async function loginWithPassword(input: {
  username: string;
  password: string;
  ip?: string;
  userAgent?: string;
}): Promise<{ user: PublicAuthUser; token: string; maxAgeSec: number }> {
  const username = input.username.trim().toLowerCase();
  const lockKey = `${input.ip || 'unknown'}::${username}`;
  checkLockout(lockKey);

  return authWriteQueue.runExclusive(async () => {
    const store = readAuthStore();
    if (store.users.length === 0) {
      throw new AuthError('กรุณาตั้งค่าบัญชีเจ้าของร้านครั้งแรกก่อนเข้าสู่ระบบ', 400, 'NOT_INITIALIZED');
    }

    const idx = store.users.findIndex((u) => u.username.toLowerCase() === username);
    const found = idx !== -1 ? store.users[idx] : null;
    if (!found || !found.active || !verifySecret(input.password, found.passwordHash)) {
      recordFailedAttempt(lockKey);
      recordAudit({
        actorId: found?.id ?? null,
        actorUsername: username || 'unknown',
        actorRole: found?.role ?? 'anonymous',
        action: 'auth.login_failed',
        target: username,
        ip: input.ip,
        detail: found && !found.active ? 'Inactive account' : 'Invalid credentials',
      });
      throw new AuthError('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง', 401, 'INVALID_CREDENTIALS');
    }

    clearFailedAttempts(lockKey);
    const now = new Date().toISOString();
    const updatedUser: AuthUser = { ...found, lastLoginAt: now };
    const nextUsers = [...store.users];
    nextUsers[idx] = updatedUser;

    const { store: nextStore, rawToken, expiresAtMs } = createSessionInStore(
      { ...store, users: nextUsers },
      updatedUser,
      { ip: input.ip, userAgent: input.userAgent },
    );
    await persistAuthStoreToDb(nextStore);

    recordAudit({
      actorId: updatedUser.id,
      actorUsername: updatedUser.username,
      actorRole: updatedUser.role,
      action: 'auth.login',
      target: updatedUser.username,
      ip: input.ip,
    });

    return {
      user: toPublicUser(updatedUser),
      token: rawToken,
      maxAgeSec: Math.floor((expiresAtMs - Date.now()) / 1000),
    };
  });
}

export async function loginWithPin(input: {
  pin: string;
  ip?: string;
  userAgent?: string;
}): Promise<{ user: PublicAuthUser; token: string; maxAgeSec: number }> {
  const lockKey = `${input.ip || 'unknown'}::pin`;
  checkLockout(lockKey);

  return authWriteQueue.runExclusive(async () => {
    const store = readAuthStore();
    if (store.users.length === 0) {
      throw new AuthError('กรุณาตั้งค่าบัญชีเจ้าของร้านครั้งแรกก่อนเข้าสู่ระบบ', 400, 'NOT_INITIALIZED');
    }

    const pin = input.pin.trim();
    const idx = store.users.findIndex((u) => u.active && u.pinHash && verifySecret(pin, u.pinHash));
    if (idx === -1) {
      recordFailedAttempt(lockKey);
      recordAudit({
        actorId: null,
        actorUsername: 'pin-attempt',
        actorRole: 'anonymous',
        action: 'auth.login_pin_failed',
        ip: input.ip,
      });
      throw new AuthError('รหัส PIN ไม่ถูกต้อง', 401, 'INVALID_PIN');
    }

    clearFailedAttempts(lockKey);
    const found = store.users[idx];
    const now = new Date().toISOString();
    const updatedUser: AuthUser = { ...found, lastLoginAt: now };
    const nextUsers = [...store.users];
    nextUsers[idx] = updatedUser;

    const { store: nextStore, rawToken, expiresAtMs } = createSessionInStore(
      { ...store, users: nextUsers },
      updatedUser,
      { ip: input.ip, userAgent: input.userAgent },
    );
    await persistAuthStoreToDb(nextStore);

    recordAudit({
      actorId: updatedUser.id,
      actorUsername: updatedUser.username,
      actorRole: updatedUser.role,
      action: 'auth.login_pin',
      target: updatedUser.username,
      ip: input.ip,
    });

    return {
      user: toPublicUser(updatedUser),
      token: rawToken,
      maxAgeSec: Math.floor((expiresAtMs - Date.now()) / 1000),
    };
  });
}

export function authenticateToken(rawToken: string): { user: PublicAuthUser; sessionId: string } | null {
  const trimmed = rawToken.trim();
  if (!trimmed) return null;
  const store = readAuthStore();
  const tokenHash = hashSessionToken(trimmed, store.sessionSecret);
  const sess = store.sessions.find((s) => s.tokenHash === tokenHash);
  if (!sess) return null;

  const exp = Date.parse(sess.expiresAt);
  if (!Number.isFinite(exp) || exp <= Date.now()) {
    return null;
  }

  const user = store.users.find((u) => u.id === sess.userId);
  if (!user || !user.active) return null;

  return { user: toPublicUser(user), sessionId: sess.id };
}

export async function logoutToken(rawToken: string): Promise<void> {
  if (!rawToken.trim()) return;
  await authWriteQueue.runExclusive(async () => {
    const store = readAuthStore();
    const tokenHash = hashSessionToken(rawToken.trim(), store.sessionSecret);
    const remaining = store.sessions.filter((s) => s.tokenHash !== tokenHash);
    if (remaining.length !== store.sessions.length) {
      await persistAuthStoreToDb({ ...store, sessions: remaining });
    }
  });
}

export async function logoutAllForUser(userId: string): Promise<void> {
  await authWriteQueue.runExclusive(async () => {
    const store = readAuthStore();
    const remaining = store.sessions.filter((s) => s.userId !== userId);
    await persistAuthStoreToDb({ ...store, sessions: remaining });
  });
}

export async function changePassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
  ip?: string,
): Promise<void> {
  await authWriteQueue.runExclusive(async () => {
    const store = readAuthStore();
    const idx = store.users.findIndex((u) => u.id === userId);
    if (idx === -1) throw new AuthError('ไม่พบบัญชีผู้ใช้', 404, 'NOT_FOUND');

    const user = store.users[idx];
    if (!verifySecret(currentPassword, user.passwordHash)) {
      throw new AuthError('รหัสผ่านปัจจุบันไม่ถูกต้อง', 401, 'INVALID_CREDENTIALS');
    }

    const nextUsers = [...store.users];
    nextUsers[idx] = {
      ...user,
      passwordHash: hashSecret(newPassword),
      updatedAt: new Date().toISOString(),
    };

    const remainingSessions = store.sessions.filter((s) => s.userId !== userId);
    await persistAuthStoreToDb({ ...store, users: nextUsers, sessions: remainingSessions });

    recordAudit({
      actorId: user.id,
      actorUsername: user.username,
      actorRole: user.role,
      action: 'auth.change_password',
      target: user.username,
      ip,
    });
  });
}

export function listUsers(): PublicAuthUser[] {
  return readAuthStore().users.map(toPublicUser);
}

export async function createUser(
  input: {
    username: string;
    displayName: string;
    role: UserRole;
    password: string;
    pin?: string;
  },
  actor: PublicAuthUser,
  ip?: string,
): Promise<PublicAuthUser> {
  return authWriteQueue.runExclusive(async () => {
    const store = readAuthStore();
    const username = input.username.trim().toLowerCase();
    if (store.users.some((u) => u.username.toLowerCase() === username)) {
      throw new AuthError(`ชื่อผู้ใช้ "${username}" มีอยู่ในระบบแล้ว`, 400, 'USERNAME_EXISTS');
    }

    const pin = input.pin?.trim();
    if (pin) {
      assertPinUnique(store.users, pin);
    }

    const now = new Date().toISOString();
    const created: AuthUser = {
      id: `usr-${crypto.randomBytes(6).toString('hex')}`,
      username,
      displayName: input.displayName.trim() || username,
      role: input.role,
      passwordHash: hashSecret(input.password),
      ...(pin ? { pinHash: hashSecret(pin) } : {}),
      active: true,
      createdAt: now,
      updatedAt: now,
    };

    await persistAuthStoreToDb({ ...store, users: [...store.users, created] });
    recordAudit({
      actorId: actor.id,
      actorUsername: actor.username,
      actorRole: actor.role,
      action: 'user.create',
      target: created.username,
      ip,
      detail: `role=${created.role}`,
    });

    return toPublicUser(created);
  });
}

export async function updateUser(
  targetId: string,
  patch: {
    displayName?: string;
    role?: UserRole;
    password?: string;
    pin?: string;
    clearPin?: boolean;
    active?: boolean;
  },
  actor: PublicAuthUser,
  ip?: string,
): Promise<PublicAuthUser> {
  return authWriteQueue.runExclusive(async () => {
    const store = readAuthStore();
    const idx = store.users.findIndex((u) => u.id === targetId);
    if (idx === -1) throw new AuthError('ไม่พบบัญชีผู้ใช้', 404, 'NOT_FOUND');

    const current = store.users[idx];
    const nextRole = patch.role ?? current.role;
    const nextActive = typeof patch.active === 'boolean' ? patch.active : current.active;

    if (current.role === 'owner' && current.active && (nextRole !== 'owner' || !nextActive)) {
      const otherActiveOwners = store.users.filter(
        (u) => u.id !== targetId && u.role === 'owner' && u.active,
      );
      if (otherActiveOwners.length === 0) {
        throw new AuthError('ไม่สามารถปิดการใช้งานหรือลดสิทธิ์เจ้าของร้านคนสุดท้ายได้', 400, 'LAST_OWNER');
      }
    }

    const pin = patch.pin?.trim();
    if (pin) {
      assertPinUnique(store.users, pin, targetId);
    }

    const updated: AuthUser = {
      ...current,
      displayName: patch.displayName?.trim() || current.displayName,
      role: nextRole,
      active: nextActive,
      passwordHash: patch.password ? hashSecret(patch.password) : current.passwordHash,
      pinHash: patch.clearPin ? undefined : pin ? hashSecret(pin) : current.pinHash,
      updatedAt: new Date().toISOString(),
    };

    const nextUsers = [...store.users];
    nextUsers[idx] = updated;

    const nextSessions =
      !updated.active || patch.password
        ? store.sessions.filter((s) => s.userId !== targetId)
        : store.sessions;

    await persistAuthStoreToDb({ ...store, users: nextUsers, sessions: nextSessions });
    recordAudit({
      actorId: actor.id,
      actorUsername: actor.username,
      actorRole: actor.role,
      action: 'user.update',
      target: updated.username,
      ip,
      detail: `role=${updated.role}, active=${updated.active}${patch.password ? ', passwordChanged' : ''}`,
    });

    return toPublicUser(updated);
  });
}

export async function deleteUser(targetId: string, actor: PublicAuthUser, ip?: string): Promise<void> {
  return authWriteQueue.runExclusive(async () => {
    if (targetId === actor.id) {
      throw new AuthError('ไม่สามารถลบบัญชีที่กำลังใช้งานอยู่ได้', 400, 'SELF_DELETE');
    }
    const store = readAuthStore();
    const target = store.users.find((u) => u.id === targetId);
    if (!target) throw new AuthError('ไม่พบบัญชีผู้ใช้', 404, 'NOT_FOUND');

    if (target.role === 'owner' && target.active) {
      const otherActiveOwners = store.users.filter(
        (u) => u.id !== targetId && u.role === 'owner' && u.active,
      );
      if (otherActiveOwners.length === 0) {
        throw new AuthError('ไม่สามารถลบเจ้าของร้านคนสุดท้ายได้', 400, 'LAST_OWNER');
      }
    }

    await persistAuthStoreToDb({
      ...store,
      users: store.users.filter((u) => u.id !== targetId),
      sessions: store.sessions.filter((s) => s.userId !== targetId),
    });

    recordAudit({
      actorId: actor.id,
      actorUsername: actor.username,
      actorRole: actor.role,
      action: 'user.delete',
      target: target.username,
      ip,
    });
  });
}

export function parseCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === name) {
      const val = part.slice(eqIdx + 1).trim();
      try {
        return decodeURIComponent(val);
      } catch {
        return val;
      }
    }
  }
  return null;
}

export function setSessionCookie(res: Response, req: Request, rawToken: string, maxAgeSec: number): void {
  const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';
  res.cookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: Boolean(isHttps),
    path: '/',
    maxAge: Math.max(60, maxAgeSec) * 1000,
  });
}

export function clearSessionCookie(res: Response, req: Request): void {
  const isHttps = req.secure || req.get('x-forwarded-proto') === 'https';
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: Boolean(isHttps),
    path: '/',
  });
}
