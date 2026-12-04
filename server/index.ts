import express from 'express';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { z } from 'zod';
import {
  decrementStockOnOrder,
  getConfig,
  getFullSettingsExport,
  getPortableSettingsSnapshot,
  getPublicSettings,
  saveSettings,
  type SettingsUpdatePayload,
} from './config.js';
import {
  AuthError,
  changePassword,
  clearSessionCookie,
  completeFirstRunSetup,
  createUser,
  deleteUser,
  getSetupCodeForLog,
  hasAnyPinUser,
  initAuth,
  isAuthInitialized,
  listUsers,
  loginWithPassword,
  loginWithPin,
  logoutAllForUser,
  logoutToken,
  setSessionCookie,
  updateUser,
} from './authService.js';
import { listAuditLogs, recordAudit } from './auditService.js';
import { AiGuardError, checkPublicAiRateLimit, runWithAiConcurrencyLimit } from './aiGuard.js';
import {
  attachAuthContext,
  createCorsMiddleware,
  createDynamicJsonMiddleware,
  createHelmetMiddleware,
  createIpRateLimiter,
  requireAuth,
  requireRole,
} from './securityMiddleware.js';
import { getBackLogoConfig, saveBackLogoConfig, type BackLogoConfig } from './backLogoService.js';
import { STYLE_PRESETS } from './styles.js';
import { generateLineArt, testApiConnection } from './aiService.js';
import {
  traceBackLogoSheetToLightBurnSvg,
  tracePngToLightBurnSvg,
  type BackLogoSheetItem,
  type ExportSvgParams,
} from './exportService.js';
import {
  cleanupOrderFiles,
  createOrder,
  createOrdersBatch,
  deleteOrder,
  deleteOrderDesign,
  fetchDriveFileDataUrl,
  formatStorageAwareError,
  getOrderDesignJsonWithDriveFallback,
  getOrderLaserBwFileWithDriveFallback,
  getOrderMockupFileWithDriveFallback,
  getOrderPaymentSlipFileWithDriveFallback,
  getOrderSvgFileWithDriveFallback,
  getOrderThumbFile,
  getStorageStatus,
  initOrdersStorage,
  listDriveOrderFilesForJig,
  listOrders,
  ordersToCsv,
  peekNextQueueNo,
  pullSettingsFromGoogleSheet,
  saveOrderDesign,
  startStorageWatchdog,
  syncAllOrdersToSheet,
  syncSettingsToGoogleSheet,
  testDriveUpload,
  testSheetWebhook,
  updateOrder,
  updateOrderDesignMeta,
  type CleanupOrderFilesOptions,
  type CreateOrderInput,
  type RawOrderImageInput,
  type SaveOrderDesignInput,
} from './ordersService.js';

import {
  ackUploadSession,
  createUploadSession,
  getUploadSessionState,
  submitUploadToSession,
  type UploadKind,
  type UploadPurpose,
} from './uploadSessionService.js';
import { buildPublicAppUrl, getUrlBase, resolveDataPath } from './runtimePaths.js';

function resolvePort(): number {
  const portArgIdx = process.argv.indexOf('--port');
  if (portArgIdx !== -1 && process.argv[portArgIdx + 1]) {
    const parsed = Number(process.argv[portArgIdx + 1]);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  const envPort = Number(process.env.PORT);
  if (Number.isFinite(envPort) && envPort > 0) return envPort;
  return 3000;
}

function getLanUrls(port: number): string[] {
  const nets = os.networkInterfaces();
  const prioritized: Array<{ url: string; score: number }> = [];
  for (const name of Object.keys(nets)) {
    const lowerName = name.toLowerCase();
    const isVirtual =
      lowerName.includes('vethernet') ||
      lowerName.includes('wsl') ||
      lowerName.includes('virtual') ||
      lowerName.includes('vmware') ||
      lowerName.includes('docker');
    for (const net of nets[name] ?? []) {
      if (net.family === 'IPv4' && !net.internal) {
        let score = 0;
        if (!isVirtual) score += 10;
        if (lowerName.includes('wi-fi') || lowerName.includes('wifi') || lowerName.includes('wlan')) score += 5;
        if (net.address.startsWith('192.168.') || net.address.startsWith('10.')) score += 3;
        prioritized.push({ url: `http://${net.address}:${port}`, score });
      }
    }
  }
  prioritized.sort((a, b) => b.score - a.score);
  return prioritized.map((p) => p.url);
}

const app = express();
const PORT = resolvePort();
const URL_BASE = getUrlBase();

app.set('trust proxy', true);
app.use(createHelmetMiddleware());
app.use(createCorsMiddleware());
app.use(createDynamicJsonMiddleware());
app.use(attachAuthContext);

const uploadSessionLimiter = createIpRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 40,
  keyPrefix: 'upload-session',
  message: 'สร้าง QR อัปโหลดบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่',
});

const setupBodySchema = z.object({
  setupCode: z.string().trim().min(4, 'กรุณากรอก Setup Code'),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_.-]{3,32}$/, 'ชื่อผู้ใช้ต้องเป็นภาษาอังกฤษ ตัวเลข หรือ . _ - ความยาว 3-32 ตัวอักษร'),
  displayName: z.string().trim().max(60).optional(),
  password: z.string().min(6, 'รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร').max(128),
  pin: z
    .string()
    .trim()
    .regex(/^\d{4,6}$/, 'PIN ต้องเป็นตัวเลข 4-6 หลัก')
    .optional()
    .or(z.literal('')),
});

const loginBodySchema = z.union([
  z.object({
    username: z.string().trim().min(1, 'กรุณากรอกชื่อผู้ใช้'),
    password: z.string().min(1, 'กรุณากรอกรหัสผ่าน'),
  }),
  z.object({
    pin: z.string().trim().regex(/^\d{4,6}$/, 'PIN ต้องเป็นตัวเลข 4-6 หลัก'),
  }),
]);

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'กรุณากรอกรหัสผ่านปัจจุบัน'),
  newPassword: z.string().min(6, 'รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร').max(128),
});

const createUserSchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9_.-]{3,32}$/, 'ชื่อผู้ใช้ต้องเป็นภาษาอังกฤษ ตัวเลข หรือ . _ - ความยาว 3-32 ตัวอักษร'),
  displayName: z.string().trim().min(1, 'กรุณากรอกชื่อที่แสดง').max(60),
  role: z.enum(['owner', 'staff', 'operator']),
  password: z.string().min(6, 'รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร').max(128),
  pin: z
    .string()
    .trim()
    .regex(/^\d{4,6}$/, 'PIN ต้องเป็นตัวเลข 4-6 หลัก')
    .optional()
    .or(z.literal('')),
});

const updateUserSchema = z.object({
  displayName: z.string().trim().min(1).max(60).optional(),
  role: z.enum(['owner', 'staff', 'operator']).optional(),
  password: z.string().min(6, 'รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร').max(128).optional().or(z.literal('')),
  pin: z
    .string()
    .trim()
    .regex(/^\d{4,6}$/, 'PIN ต้องเป็นตัวเลข 4-6 หลัก')
    .optional()
    .or(z.literal('')),
  clearPin: z.boolean().optional(),
  active: z.boolean().optional(),
});

function formatZodError(error: z.ZodError): string {
  return error.issues[0]?.message || 'ข้อมูลไม่ถูกต้อง';
}

function routeParam(val: string | string[] | undefined): string {
  return Array.isArray(val) ? (val[0] ?? '') : (val ?? '');
}

app.get('/healthz', (_req, res) => {
  res.json({
    ok: true,
    port: PORT,
    urlBase: URL_BASE,
  });
});

const appRouter = express.Router();

appRouter.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    port: PORT,
    urlBase: URL_BASE,
    ...(req.authUser ? { lanUrls: getLanUrls(PORT) } : {}),
  });
});

// --- Authentication, First-Run Setup, User Management & Audit Logs ---
appRouter.get('/api/auth/status', (req, res) => {
  res.json({
    initialized: isAuthInitialized(),
    authenticated: Boolean(req.authUser),
    user: req.authUser || null,
    hasPinUsers: hasAnyPinUser(),
  });
});

appRouter.post('/api/auth/setup', async (req, res) => {
  try {
    const parsed = setupBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }
    const result = await completeFirstRunSetup({
      setupCode: parsed.data.setupCode,
      username: parsed.data.username,
      displayName: parsed.data.displayName,
      password: parsed.data.password,
      pin: parsed.data.pin || undefined,
      ip: req.ip,
      userAgent: req.get('user-agent'),
    });
    setSessionCookie(res, req, result.token, result.maxAgeSec);
    res.json({ ok: true, user: result.user });
  } catch (error) {
    if (error instanceof AuthError) {
      res.status(error.status).json({ error: error.message, code: error.code });
      return;
    }
    res.status(500).json({ error: 'ตั้งค่าบัญชีเจ้าของร้านไม่สำเร็จ' });
  }
});

appRouter.post('/api/auth/login', async (req, res) => {
  try {
    const parsed = loginBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }
    const result =
      'pin' in parsed.data
        ? await loginWithPin({
            pin: parsed.data.pin,
            ip: req.ip,
            userAgent: req.get('user-agent'),
          })
        : await loginWithPassword({
            username: parsed.data.username,
            password: parsed.data.password,
            ip: req.ip,
            userAgent: req.get('user-agent'),
          });
    setSessionCookie(res, req, result.token, result.maxAgeSec);
    res.json({ ok: true, user: result.user });
  } catch (error) {
    if (error instanceof AuthError) {
      if (error.retryAfterSec) {
        res.setHeader('Retry-After', String(error.retryAfterSec));
      }
      res.status(error.status).json({
        error: error.message,
        code: error.code,
        ...(error.retryAfterSec ? { retryAfterSec: error.retryAfterSec } : {}),
      });
      return;
    }
    res.status(500).json({ error: 'เข้าสู่ระบบไม่สำเร็จ' });
  }
});

appRouter.post('/api/auth/logout', async (req, res) => {
  if (req.rawAuthToken) {
    await logoutToken(req.rawAuthToken);
  }
  if (req.authUser) {
    recordAudit({
      actorId: req.authUser.id,
      actorUsername: req.authUser.username,
      actorRole: req.authUser.role,
      action: 'auth.logout',
      ip: req.ip,
    });
  }
  clearSessionCookie(res, req);
  res.json({ ok: true });
});

appRouter.post('/api/auth/logout-all', requireAuth, async (req, res) => {
  if (req.authUser) {
    await logoutAllForUser(req.authUser.id);
    recordAudit({
      actorId: req.authUser.id,
      actorUsername: req.authUser.username,
      actorRole: req.authUser.role,
      action: 'auth.logout_all',
      ip: req.ip,
    });
  }
  clearSessionCookie(res, req);
  res.json({ ok: true });
});

appRouter.post('/api/auth/change-password', requireAuth, async (req, res) => {
  try {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }
    await changePassword(req.authUser!.id, parsed.data.currentPassword, parsed.data.newPassword, req.ip);
    clearSessionCookie(res, req);
    res.json({ ok: true });
  } catch (error) {
    if (error instanceof AuthError) {
      res.status(error.status).json({ error: error.message, code: error.code });
      return;
    }
    res.status(500).json({ error: 'เปลี่ยนรหัสผ่านไม่สำเร็จ' });
  }
});

appRouter.get('/api/admin/users', requireRole('owner'), (_req, res) => {
  res.json({ users: listUsers() });
});

appRouter.post('/api/admin/users', requireRole('owner'), async (req, res) => {
  try {
    const parsed = createUserSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }
    const user = await createUser(
      {
        username: parsed.data.username,
        displayName: parsed.data.displayName,
        role: parsed.data.role,
        password: parsed.data.password,
        pin: parsed.data.pin || undefined,
      },
      req.authUser!,
      req.ip,
    );
    res.json({ ok: true, user });
  } catch (error) {
    if (error instanceof AuthError) {
      res.status(error.status).json({ error: error.message, code: error.code });
      return;
    }
    res.status(500).json({ error: 'สร้างบัญชีผู้ใช้ไม่สำเร็จ' });
  }
});

appRouter.patch('/api/admin/users/:id', requireRole('owner'), async (req, res) => {
  try {
    const parsed = updateUserSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: formatZodError(parsed.error) });
      return;
    }
    const user = await updateUser(
      routeParam(req.params.id),
      {
        displayName: parsed.data.displayName,
        role: parsed.data.role,
        password: parsed.data.password || undefined,
        pin: parsed.data.pin || undefined,
        clearPin: parsed.data.clearPin,
        active: parsed.data.active,
      },
      req.authUser!,
      req.ip,
    );
    res.json({ ok: true, user });
  } catch (error) {
    if (error instanceof AuthError) {
      res.status(error.status).json({ error: error.message, code: error.code });
      return;
    }
    res.status(500).json({ error: 'แก้ไขบัญชีผู้ใช้ไม่สำเร็จ' });
  }
});

appRouter.delete('/api/admin/users/:id', requireRole('owner'), async (req, res) => {
  try {
    await deleteUser(routeParam(req.params.id), req.authUser!, req.ip);
    res.json({ ok: true });
  } catch (error) {
    if (error instanceof AuthError) {
      res.status(error.status).json({ error: error.message, code: error.code });
      return;
    }
    res.status(500).json({ error: 'ลบบัญชีผู้ใช้ไม่สำเร็จ' });
  }
});

appRouter.get('/api/admin/audit-logs', requireRole('owner'), (req, res) => {
  const limit = Number(req.query.limit) || 100;
  res.json({ logs: listAuditLogs(limit) });
});

appRouter.get('/api/styles', requireRole('owner', 'staff', 'operator'), (_req, res) => {
  const settings = getPublicSettings();
  const styles = STYLE_PRESETS.map((preset) => ({
    ...preset,
    activePrompt: settings.customPrompts[preset.id]?.trim() || preset.defaultPrompt,
  }));
  res.json({ styles });
});

appRouter.get('/api/settings', requireRole('owner', 'staff', 'operator'), (_req, res) => {
  res.json({ settings: getPublicSettings() });
});

appRouter.get('/api/settings/export', requireRole('owner'), (req, res) => {
  const includeSecrets = req.query.includeSecrets === '1';
  recordAudit({
    actorId: req.authUser!.id,
    actorUsername: req.authUser!.username,
    actorRole: req.authUser!.role,
    action: 'settings.export',
    ip: req.ip,
    detail: `includeSecrets=${includeSecrets}`,
  });
  if (includeSecrets) {
    res.json(getFullSettingsExport());
    return;
  }
  res.json({
    exportedAt: new Date().toISOString(),
    ...getPortableSettingsSnapshot(),
  });
});

appRouter.post('/api/settings', requireRole('owner'), async (req, res) => {
  try {
    const body = req.body as SettingsUpdatePayload;
    const updated = saveSettings(body);
    recordAudit({
      actorId: req.authUser!.id,
      actorUsername: req.authUser!.username,
      actorRole: req.authUser!.role,
      action: 'settings.update',
      ip: req.ip,
      detail: `keys=${Object.keys(body || {}).slice(0, 12).join(',')}`,
    });
    let cloudSynced = false;
    if (getConfig().sheetWebhookUrl) {
      const sync = await syncSettingsToGoogleSheet().catch(() => ({ ok: false }));
      cloudSynced = sync.ok;
    }
    res.json({ settings: updated, cloudSynced });
  } catch (error) {
    const message = formatStorageAwareError(error, 'บันทึกการตั้งค่าไม่สำเร็จ');
    res.status(400).json({ error: message });
  }
});

appRouter.post('/api/settings/push-sheet', requireRole('owner'), async (_req, res) => {
  try {
    const result = await syncSettingsToGoogleSheet();
    if (!result.ok) {
      res.status(400).json({ error: result.message });
      return;
    }
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ซิงค์การตั้งค่าไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.post('/api/settings/pull-sheet', requireRole('owner'), async (_req, res) => {
  try {
    const result = await pullSettingsFromGoogleSheet();
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ดึงการตั้งค่าจาก Google Sheet ไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.post('/api/settings/test', requireRole('owner'), async (_req, res) => {
  try {
    const result = await testApiConnection();
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ทดสอบการเชื่อมต่อไม่สำเร็จ';
    res.status(400).json({ ok: false, error: message });
  }
});

appRouter.post(
  '/api/ai/convert',
  (req, res, next) => {
    if (!req.authUser && !getConfig().enableCustomerAi) {
      res.status(403).json({
        error: 'ขณะนี้ร้านปิดระบบแปลงภาพการ์ตูน AI ชั่วคราว กรุณาใช้โหมดปรับเส้นปกติหรือติดต่อพนักงาน',
        code: 'CUSTOMER_AI_DISABLED',
      });
      return;
    }
    next();
  },
  checkPublicAiRateLimit,
  async (req, res) => {
    try {
      const { imageDataUrl, styleId, extraHint } = req.body as {
        imageDataUrl?: string;
        styleId?: string;
        extraHint?: string;
      };

      if (!imageDataUrl) {
        res.status(400).json({ error: 'กรุณาอัปโหลดรูปภาพก่อนแปลงลายเส้น' });
        return;
      }

      const result = await runWithAiConcurrencyLimit(() =>
        generateLineArt({
          imageDataUrl,
          styleId: styleId || 'cute-doodle',
          extraHint,
        }),
      );
      res.json(result);
    } catch (error) {
      if (error instanceof AiGuardError) {
        res.status(error.status).json({ error: error.message });
        return;
      }
      const message = error instanceof Error ? error.message : 'แปลงภาพด้วย AI ไม่สำเร็จ';
      res.status(500).json({ error: message });
    }
  },
);

appRouter.post('/api/export/svg', requireRole('owner', 'staff', 'operator'), async (req, res) => {
  try {
    const body = req.body as ExportSvgParams;
    if (!body?.pngBase64 || !body?.widthMm || !body?.heightMm) {
      res.status(400).json({ error: 'ข้อมูลสำหรับสร้างไฟล์ SVG ไม่ครบถ้วน' });
      return;
    }
    const svg = await tracePngToLightBurnSvg(body);
    res.json({ svg });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'สร้างไฟล์ SVG ไม่สำเร็จ';
    res.status(500).json({ error: message });
  }
});

appRouter.get('/api/admin/back-logo', requireRole('owner', 'staff', 'operator'), (_req, res) => {
  try {
    res.json({ config: getBackLogoConfig() });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'โหลดการตั้งค่าโลโก้ด้านหลังไม่สำเร็จ';
    res.status(500).json({ error: message });
  }
});

appRouter.post('/api/admin/back-logo', requireRole('owner', 'staff'), (req, res) => {
  try {
    const body = req.body as Partial<BackLogoConfig>;
    const config = saveBackLogoConfig(body || {});
    res.json({ ok: true, config });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'บันทึกโลโก้ด้านหลังไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.post('/api/export/back-logo-sheet-svg', requireRole('owner', 'staff', 'operator'), async (req, res) => {
  try {
    const body = req.body as { items?: BackLogoSheetItem[] };
    if (!body?.items || !Array.isArray(body.items) || body.items.length === 0) {
      res.status(400).json({ error: 'กรุณาเลือกอย่างน้อย 1 ขนาดสินค้าสำหรับส่งออก' });
      return;
    }
    const svg = await traceBackLogoSheetToLightBurnSvg(body.items);
    res.json({ svg });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'สร้างไฟล์แผ่นรวม SVG ไม่สำเร็จ';
    res.status(500).json({ error: message });
  }
});

appRouter.post('/api/banners/save', requireRole('owner', 'staff'), (req, res) => {
  try {
    const body = req.body as { files?: Array<{ filename?: string; pngBase64?: string }> };
    const files = body?.files;
    if (!Array.isArray(files) || files.length === 0) {
      res.status(400).json({ error: 'ไม่มีไฟล์แบนเนอร์สำหรับบันทึก' });
      return;
    }

    const outputDir = resolveDataPath(['promo-banners'], ['promo-banners']);
    fs.mkdirSync(outputDir, { recursive: true });

    const savedFiles: string[] = [];
    for (const item of files) {
      const filename = item.filename?.trim() || '';
      if (!/^[a-zA-Z0-9._-]+\.png$/.test(filename)) {
        res.status(400).json({ error: `ชื่อไฟล์ไม่ถูกต้อง: ${filename}` });
        return;
      }
      if (!item.pngBase64) {
        res.status(400).json({ error: `ไม่พบข้อมูลรูปภาพสำหรับ ${filename}` });
        return;
      }
      const cleanBase64 = item.pngBase64.replace(/^data:image\/png;base64,/, '');
      const outPath = path.join(outputDir, filename);
      fs.writeFileSync(outPath, Buffer.from(cleanBase64, 'base64'));
      savedFiles.push(filename);
    }

    res.json({ ok: true, outputDir, savedFiles });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'บันทึกไฟล์แบนเนอร์ไม่สำเร็จ';
    res.status(500).json({ error: message });
  }
});

// Orders & Google Sheets Sync API
appRouter.get('/api/orders', requireRole('owner', 'staff', 'operator'), (_req, res) => {
  res.json(listOrders());
});

appRouter.post('/api/orders', requireRole('owner', 'staff'), async (req, res) => {
  try {
    const body = req.body as CreateOrderInput;
    const result = await createOrder(body);
    res.json(result);
  } catch (error) {
    const message = formatStorageAwareError(error, 'บันทึกออเดอร์ไม่สำเร็จ');
    res.status(400).json({ error: message });
  }
});

appRouter.post('/api/orders/batch', requireRole('owner', 'staff'), async (req, res) => {
  try {
    const body = (req.body || {}) as { items?: CreateOrderInput[] };
    const result = await createOrdersBatch(body.items || []);
    res.json(result);
  } catch (error) {
    const message = formatStorageAwareError(error, 'บันทึกหลายรายการไม่สำเร็จ');
    res.status(400).json({ error: message });
  }
});

const OPERATOR_ALLOWED_STATUSES = new Set(['pending', 'lasering', 'nfc', 'done']);

appRouter.patch('/api/orders/:id', requireRole('owner', 'staff', 'operator'), async (req, res) => {
  try {
    const body = (req.body || {}) as Record<string, unknown>;
    if (req.authUser!.role === 'operator') {
      const keys = Object.keys(body);
      const statusVal = typeof body.status === 'string' ? body.status : '';
      if (keys.length !== 1 || keys[0] !== 'status' || !OPERATOR_ALLOWED_STATUSES.has(statusVal)) {
        res.status(403).json({
          error: 'สิทธิ์ช่างเลเซอร์สามารถอัปเดตได้เฉพาะสถานะคิวงาน (pending/lasering/nfc/done)',
          code: 'FORBIDDEN',
        });
        return;
      }
    }
    const orderId = routeParam(req.params.id);
    const result = await updateOrder(orderId, body);
    res.json(result);
  } catch (error) {
    const message = formatStorageAwareError(error, 'อัปเดตออเดอร์ไม่สำเร็จ');
    res.status(400).json({ error: message });
  }
});

appRouter.delete('/api/orders/:id', requireRole('owner'), async (req, res) => {
  try {
    const orderId = routeParam(req.params.id);
    const result = await deleteOrder(orderId);
    recordAudit({
      actorId: req.authUser!.id,
      actorUsername: req.authUser!.username,
      actorRole: req.authUser!.role,
      action: 'order.delete',
      target: orderId,
      ip: req.ip,
    });
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ลบออเดอร์ไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.post('/api/orders/sync-sheet', requireRole('owner', 'staff'), async (_req, res) => {
  try {
    const result = await syncAllOrdersToSheet();
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ซิงค์ Google Sheets ไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.post('/api/orders/test-sheet', requireRole('owner'), async (req, res) => {
  try {
    const body = req.body as { webhookUrl?: string };
    const result = await testSheetWebhook(body?.webhookUrl);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ทดสอบเชื่อมต่อ Google Sheets ไม่สำเร็จ';
    res.status(400).json({ ok: false, error: message });
  }
});

appRouter.post('/api/orders/test-drive', requireRole('owner'), async (req, res) => {
  try {
    const body = (req.body || {}) as {
      webhookUrl?: string;
      driveRootFolderId?: string;
      driveRootFolderName?: string;
    };
    const result = await testDriveUpload(
      body.webhookUrl,
      body.driveRootFolderId,
      body.driveRootFolderName,
    );
    if (!result.ok) {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ทดสอบ Google Drive ไม่สำเร็จ';
    res.status(400).json({ ok: false, error: message, message });
  }
});

appRouter.get('/api/storage/status', requireRole('owner', 'staff'), (_req, res) => {
  try {
    res.json(getStorageStatus());
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ตรวจสอบพื้นที่เก็บข้อมูลไม่สำเร็จ';
    res.status(500).json({ error: message });
  }
});

appRouter.post('/api/storage/cleanup', requireRole('owner'), async (req, res) => {
  try {
    const body = (req.body || {}) as CleanupOrderFilesOptions;
    const result = await cleanupOrderFiles(body);
    recordAudit({
      actorId: req.authUser!.id,
      actorUsername: req.authUser!.username,
      actorRole: req.authUser!.role,
      action: 'storage.cleanup',
      ip: req.ip,
      detail: `cleanedOrders=${result.cleanedOrders}, freedBytes=${result.freedBytes}`,
    });
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ล้างไฟล์รูปออเดอร์ไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.get('/api/orders/export-csv', requireRole('owner', 'staff'), (_req, res) => {
  const csv = ordersToCsv();
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="woodlaser-orders.csv"');
  res.send(csv);
});

appRouter.get('/api/orders/:id/design', requireRole('owner', 'staff', 'operator'), async (req, res) => {
  try {
    const design = await getOrderDesignJsonWithDriveFallback(routeParam(req.params.id));
    res.json({ design });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่พบไฟล์ออกแบบ';
    res.status(404).json({ error: message });
  }
});

appRouter.get('/api/orders/:id/svg', requireRole('owner', 'staff', 'operator'), async (req, res) => {
  try {
    const { path: svgPath, filename } = await getOrderSvgFileWithDriveFallback(routeParam(req.params.id));
    res.download(svgPath, filename);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่พบไฟล์ SVG';
    res.status(404).json({ error: message });
  }
});

appRouter.get('/api/orders/:id/mockup', requireRole('owner', 'staff', 'operator'), async (req, res) => {
  try {
    const mockupPath = await getOrderMockupFileWithDriveFallback(routeParam(req.params.id));
    res.sendFile(mockupPath);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่พบภาพพรีวิว';
    res.status(404).json({ error: message });
  }
});

appRouter.get('/api/orders/:id/thumb', requireRole('owner', 'staff', 'operator'), (req, res) => {
  try {
    const thumbPath = getOrderThumbFile(routeParam(req.params.id));
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(thumbPath);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่พบภาพตัวอย่าง';
    res.status(404).json({ error: message });
  }
});

appRouter.get('/api/orders/:id/laser-bw', requireRole('owner', 'staff', 'operator'), async (req, res) => {
  try {
    const bwPath = await getOrderLaserBwFileWithDriveFallback(routeParam(req.params.id));
    res.sendFile(bwPath);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่พบภาพลายเส้นสำหรับยิงเลเซอร์';
    res.status(404).json({ error: message });
  }
});

appRouter.get('/api/orders/:id/slip', requireRole('owner', 'staff', 'operator'), async (req, res) => {
  try {
    const slipPath = await getOrderPaymentSlipFileWithDriveFallback(routeParam(req.params.id));
    res.sendFile(slipPath);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่พบสลิปโอนเงิน';
    res.status(404).json({ error: message });
  }
});

// Multi-design variants per order (late designing & quantity > 1 variations)
appRouter.post('/api/orders/:id/designs', requireRole('owner', 'staff'), async (req, res) => {
  try {
    const body = req.body as SaveOrderDesignInput;
    const result = await saveOrderDesign(routeParam(req.params.id), body);
    res.json(result);
  } catch (error) {
    const message = formatStorageAwareError(error, 'บันทึกแบบลงออเดอร์ไม่สำเร็จ');
    res.status(400).json({ error: message });
  }
});

appRouter.put('/api/orders/:id/designs/:designId', requireRole('owner', 'staff'), async (req, res) => {
  try {
    const body = (req.body || {}) as SaveOrderDesignInput;
    const result = await saveOrderDesign(routeParam(req.params.id), {
      ...body,
      designId: routeParam(req.params.designId),
    });
    res.json(result);
  } catch (error) {
    const message = formatStorageAwareError(error, 'อัปเดตแบบออกแบบไม่สำเร็จ');
    res.status(400).json({ error: message });
  }
});

appRouter.patch('/api/orders/:id/designs/:designId', requireRole('owner', 'staff'), async (req, res) => {
  try {
    const body = (req.body || {}) as { label?: string; copies?: number };
    const result = await updateOrderDesignMeta(
      routeParam(req.params.id),
      routeParam(req.params.designId),
      body,
    );
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'แก้ไขข้อมูลแบบไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.delete('/api/orders/:id/designs/:designId', requireRole('owner', 'staff'), async (req, res) => {
  try {
    const result = await deleteOrderDesign(routeParam(req.params.id), routeParam(req.params.designId));
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ลบแบบออกแบบไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.get('/api/orders/:id/designs/:designId/design', requireRole('owner', 'staff', 'operator'), async (req, res) => {
  try {
    const design = await getOrderDesignJsonWithDriveFallback(
      routeParam(req.params.id),
      routeParam(req.params.designId),
    );
    res.json({ design });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่พบไฟล์ออกแบบ';
    res.status(404).json({ error: message });
  }
});

appRouter.get('/api/orders/:id/designs/:designId/svg', requireRole('owner', 'staff', 'operator'), async (req, res) => {
  try {
    const { path: svgPath, filename } = await getOrderSvgFileWithDriveFallback(
      routeParam(req.params.id),
      routeParam(req.params.designId),
    );
    res.download(svgPath, filename);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่พบไฟล์ SVG';
    res.status(404).json({ error: message });
  }
});

appRouter.get('/api/orders/:id/designs/:designId/mockup', requireRole('owner', 'staff', 'operator'), async (req, res) => {
  try {
    const mockupPath = await getOrderMockupFileWithDriveFallback(
      routeParam(req.params.id),
      routeParam(req.params.designId),
    );
    res.sendFile(mockupPath);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่พบภาพพรีวิว';
    res.status(404).json({ error: message });
  }
});

appRouter.get('/api/orders/:id/designs/:designId/thumb', requireRole('owner', 'staff', 'operator'), (req, res) => {
  try {
    const thumbPath = getOrderThumbFile(routeParam(req.params.id), routeParam(req.params.designId));
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(thumbPath);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่พบภาพตัวอย่าง';
    res.status(404).json({ error: message });
  }
});

appRouter.get('/api/orders/:id/designs/:designId/laser-bw', requireRole('owner', 'staff', 'operator'), async (req, res) => {
  try {
    const bwPath = await getOrderLaserBwFileWithDriveFallback(
      routeParam(req.params.id),
      routeParam(req.params.designId),
    );
    res.sendFile(bwPath);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่พบภาพลายเส้นสำหรับยิงเลเซอร์';
    res.status(404).json({ error: message });
  }
});

appRouter.get('/api/jig/drive-files', requireRole('owner', 'staff', 'operator'), async (_req, res) => {
  try {
    const result = await listDriveOrderFilesForJig();
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ดึงรายการไฟล์ Google Drive ไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.post('/api/jig/drive-fetch', requireRole('owner', 'staff', 'operator'), async (req, res) => {
  try {
    const body = req.body as { fileIdOrUrl?: string };
    const result = await fetchDriveFileDataUrl(body?.fileIdOrUrl || '');
    res.json({ ok: true, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'โหลดรูปจาก Google Drive ไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

// Public Customer Storefront API (safe: never exposes API keys, computes authoritative prices server-side)
appRouter.get('/api/public/catalog', (req, res) => {
  const cfg = getConfig();
  const hasActiveKey =
    cfg.provider === 'hf-kontext'
      ? true
      : cfg.provider === 'fal-kontext'
        ? Boolean(cfg.falApiKey.trim())
        : cfg.provider === 'openai'
          ? Boolean(cfg.openaiApiKey.trim())
          : Boolean(cfg.geminiApiKey.trim());
  res.json({
    shopName: cfg.shopName,
    shopTagline: cfg.shopTagline,
    boothInfo: cfg.boothInfo,
    lineId: cfg.lineId,
    lineAddUrl: cfg.lineAddUrl,
    publicBaseUrl: cfg.publicBaseUrl,
    keychainLabel: cfg.keychainLabel,
    coasterLabel: cfg.coasterLabel,
    enableKeychains: cfg.enableKeychains,
    enableCoasters: cfg.enableCoasters,
    enableNfc: cfg.enableNfc,
    keychainPrice: cfg.keychainPrice,
    nfcAddonPrice: cfg.nfcAddonPrice,
    coasterPrice: cfg.coasterPrice,
    nfcStock: cfg.nfcStock,
    blankCatalog: cfg.blankCatalog,
    enableCustomerAi: cfg.enableCustomerAi,
    aiAvailable: Boolean(cfg.enableCustomerAi && hasActiveKey),
    enableShipping: cfg.enableShipping,
    shippingFee: cfg.shippingFee,
    promptPayId: cfg.promptPayId,
    promptPayName: cfg.promptPayName,
    promptPayCustomQrDataUrl: cfg.promptPayCustomQrDataUrl,
    ...(req.authUser ? { lanUrls: getLanUrls(PORT) } : {}),
    styles: STYLE_PRESETS.map((s) => ({
      id: s.id,
      name: s.name,
      badge: s.badge,
      description: s.description,
    })),
  });
});

// QR Phone-to-Kiosk Ephemeral Photo Upload Sessions
appRouter.post('/api/upload-sessions', uploadSessionLimiter, (req, res) => {
  const cfg = getConfig();
  const body = (req.body || {}) as { purpose?: UploadPurpose };
  const requestedPurpose: UploadPurpose = body?.purpose === 'slip' ? 'slip' : 'design';
  const { sessionId, expiresAt, purpose } = createUploadSession(requestedPurpose);
  const lanUrls = getLanUrls(PORT);
  const hostHeader = req.get('host') || `localhost:${PORT}`;
  const isLocalHost = hostHeader.startsWith('localhost') || hostHeader.startsWith('127.0.0.1');

  let baseUrl = '';
  if (cfg.publicBaseUrl) {
    baseUrl = cfg.publicBaseUrl;
  } else if (!isLocalHost) {
    baseUrl = `${req.protocol}://${hostHeader}`;
  } else if (lanUrls.length > 0) {
    baseUrl = lanUrls[0];
  } else {
    baseUrl = `http://${hostHeader}`;
  }

  res.json({
    sessionId,
    expiresAt,
    purpose,
    uploadUrl: buildPublicAppUrl(baseUrl, URL_BASE, `/upload/${sessionId}`),
    lanUploadUrls: lanUrls.map((u) => buildPublicAppUrl(u, URL_BASE, `/upload/${sessionId}`)),
  });
});

appRouter.get('/api/upload-sessions/:sessionId', (req, res) => {
  res.json(getUploadSessionState(req.params.sessionId));
});

appRouter.post('/api/upload-sessions/:sessionId/image', (req, res) => {
  try {
    const body = req.body as { imageDataUrl?: string; kind?: UploadKind };
    const result = submitUploadToSession(req.params.sessionId, {
      imageDataUrl: body?.imageDataUrl || '',
      kind: body?.kind,
    });
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ส่งรูปไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.post('/api/upload-sessions/:sessionId/ack', (req, res) => {
  const body = req.body as { uploadId?: string };
  res.json(ackUploadSession(req.params.sessionId, body?.uploadId));
});

interface PublicOrderItemInput {
  productCategory?: 'keychain' | 'coaster';
  shapeId?: string;
  woodShape?: string;
  styleType?: string;
  engravedText?: string;
  hasNfc?: boolean;
  nfcLink?: string;
  nfcLinks?: Array<{ label: string; url: string }>;
  quantity?: number;
  thumbnailDataUrl?: string;
  mockupDataUrl?: string;
  designSnapshot?: { wood: unknown; layers: unknown[] };
  laserSvgParams?: ExportSvgParams;
  rawImages?: RawOrderImageInput[];
}

appRouter.post('/api/public/orders', async (req, res) => {
  try {
    const cfg = getConfig();
    const body = req.body as PublicOrderItemInput & {
      customerName?: string;
      contact?: string;
      paymentStatus?: 'unpaid' | 'transfer' | 'cash';
      notes?: string;
      deliveryMethod?: 'pickup' | 'shipping';
      shippingAddress?: string;
      paymentSlipDataUrl?: string;
      items?: PublicOrderItemInput[];
    };

    if (!body?.customerName?.trim()) {
      res.status(400).json({ error: 'กรุณากรอกชื่อของคุณลูกค้าก่อนยืนยันสั่งทำ' });
      return;
    }

    const deliveryMethod = body.deliveryMethod === 'shipping' ? 'shipping' : 'pickup';
    if (deliveryMethod === 'shipping') {
      if (!cfg.enableShipping) {
        res.status(400).json({ error: 'ขณะนี้ปิดบริการจัดส่งกลับบ้านชั่วคราว' });
        return;
      }
      if (!body.shippingAddress?.trim()) {
        res.status(400).json({ error: 'กรุณากรอกที่อยู่สำหรับจัดส่งกลับบ้าน' });
        return;
      }
    }

    const rawItems: PublicOrderItemInput[] =
      Array.isArray(body.items) && body.items.length > 0 ? body.items.slice(0, 20) : [body];

    // Atomic pre-validation across all cart items (category, enabled, blank stock, and total NFC stock)
    const shapeQtyMap = new Map<string, number>();
    let totalNfcQty = 0;

    const prepared = rawItems.map((item) => {
      const blank = item.shapeId ? cfg.blankCatalog.find((b) => b.id === item.shapeId) : undefined;
      const category = blank ? blank.category : item.productCategory === 'coaster' ? 'coaster' : 'keychain';

      if (category === 'coaster' && !cfg.enableCoasters) {
        throw new Error('ขณะนี้ปิดรับสั่งทำที่รองแก้วไม้ชั่วคราว');
      }
      if (category === 'keychain' && !cfg.enableKeychains) {
        throw new Error('ขณะนี้ปิดรับสั่งทำพวงกุญแจไม้ชั่วคราว');
      }
      if (blank && !blank.enabled) {
        throw new Error(`รูปทรง "${blank.label}" ปิดจำหน่ายชั่วคราว`);
      }

      const quantity = Math.max(1, Math.min(99, Math.floor(Number(item.quantity) || 1)));
      const shapeKey = blank?.id || item.shapeId || '';
      if (shapeKey) {
        shapeQtyMap.set(shapeKey, (shapeQtyMap.get(shapeKey) || 0) + quantity);
      }

      const hasNfc = category === 'keychain' ? Boolean(item.hasNfc) : false;
      if (hasNfc && !cfg.enableNfc) {
        throw new Error('ขณะนี้ปิดตัวเลือกชิป NFC ชั่วคราว');
      }
      if (hasNfc) {
        totalNfcQty += quantity;
      }

      const basePrice =
        blank && typeof blank.priceOverride === 'number'
          ? blank.priceOverride
          : category === 'coaster'
            ? cfg.coasterPrice
            : cfg.keychainPrice;
      const unitPrice = basePrice + (hasNfc ? cfg.nfcAddonPrice : 0);
      const unitCost =
        category === 'coaster' ? cfg.coasterCost : cfg.keychainCost + (hasNfc ? cfg.nfcChipCost : 0);

      return { item, blank, category, quantity, hasNfc, unitPrice, unitCost };
    });

    for (const [shapeId, totalNeeded] of shapeQtyMap.entries()) {
      const blank = cfg.blankCatalog.find((b) => b.id === shapeId);
      if (blank && blank.stock >= 0 && blank.stock < totalNeeded) {
        throw new Error(
          blank.stock === 0
            ? `ไม้รูปทรง "${blank.label}" หมดชั่วคราว`
            : `ไม้รูปทรง "${blank.label}" เหลือเพียง ${blank.stock} ชิ้น ไม่พอสำหรับยอดสั่งรวม ${totalNeeded} ชิ้น`,
        );
      }
    }

    if (totalNfcQty > 0 && cfg.nfcStock >= 0 && cfg.nfcStock < totalNfcQty) {
      throw new Error(
        cfg.nfcStock === 0
          ? 'ชิป NFC หมดชั่วคราว กรุณาสั่งแบบไม่มี NFC หรือเลือกแบบอื่น'
          : `ชิป NFC เหลือเพียง ${cfg.nfcStock} ชิ้น ไม่พอสำหรับยอดสั่งรวม ${totalNfcQty} ชิ้น`,
      );
    }

    const totalShippingFee = deliveryMethod === 'shipping' ? cfg.shippingFee : 0;
    const leadQueueNo = prepared.length > 1 ? peekNextQueueNo() : '';

    const createdOrders = [];
    for (let idx = 0; idx < prepared.length; idx++) {
      const { item, blank, category, quantity, hasNfc, unitPrice, unitCost } = prepared[idx];
      const isFirst = idx === 0;
      const orderGroup = prepared.length > 1 ? `${leadQueueNo} (${idx + 1}/${prepared.length})` : undefined;

      const { order } = await createOrder({
        source: 'customer',
        productCategory: category,
        customerName: body.customerName,
        contact: body.contact,
        woodShape: item.woodShape || blank?.label || (category === 'coaster' ? 'ที่รองแก้วไม้' : 'พวงกุญแจไม้'),
        styleType: item.styleType || 'ออกแบบเองหน้าเว็บ',
        engravedText: item.engravedText,
        hasNfc,
        nfcLink: item.nfcLink,
        nfcLinks: item.nfcLinks,
        quantity,
        unitPrice,
        unitCost,
        paymentStatus: body.paymentStatus || 'unpaid',
        status: 'pending',
        notes: body.notes,
        deliveryMethod,
        shippingFee: isFirst ? totalShippingFee : 0,
        shippingAddress: deliveryMethod === 'shipping' ? body.shippingAddress?.trim() : '',
        orderGroup,
        paymentSlipDataUrl: isFirst ? body.paymentSlipDataUrl : undefined,
        thumbnailDataUrl: item.thumbnailDataUrl,
        mockupDataUrl: item.mockupDataUrl,
        designSnapshot: item.designSnapshot,
        laserSvgParams: item.laserSvgParams,
        rawImages: item.rawImages,
      });

      decrementStockOnOrder(blank?.id || item.shapeId, order.quantity, hasNfc);
      createdOrders.push({
        id: order.id,
        queueNo: order.queueNo,
        createdAt: order.createdAt,
        customerName: order.customerName,
        woodShape: order.woodShape,
        engravedText: order.engravedText,
        hasNfc: order.hasNfc,
        quantity: order.quantity,
        unitPrice: order.unitPrice,
        totalPrice: order.totalPrice,
        shippingFee: order.shippingFee || 0,
        deliveryMethod: order.deliveryMethod || 'pickup',
        orderGroup: order.orderGroup,
        status: order.status,
      });
    }

    const grandTotal = Number(createdOrders.reduce((sum, o) => sum + o.totalPrice, 0).toFixed(2));

    res.json({
      ok: true,
      order: createdOrders[0],
      orders: createdOrders,
      grandTotal,
      shippingFee: totalShippingFee,
      deliveryMethod,
    });
  } catch (error) {
    const message = formatStorageAwareError(error, 'ส่งคำสั่งทำไม่สำเร็จ');
    res.status(400).json({ error: message });
  }
});

appRouter.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

const distDir = path.resolve(process.cwd(), 'dist');
let cachedIndexTemplate: string | null = null;

function renderIndexHtml(): string {
  const indexPath = path.join(distDir, 'index.html');
  if (!cachedIndexTemplate || process.env.NODE_ENV !== 'production') {
    cachedIndexTemplate = fs.readFileSync(indexPath, 'utf8');
  }
  const basePrefix = URL_BASE || '';
  const rewrittenAssets = cachedIndexTemplate
    .replace(/(src|href)="\.?\/assets\//g, `$1="${basePrefix}/assets/`)
    .replace(/<script>window\.__URL_BASE__=.*?<\/script>/g, '');
  const runtimeScript = `<script>window.__URL_BASE__=${JSON.stringify(URL_BASE)};</script>`;
  return rewrittenAssets.includes('</head>')
    ? rewrittenAssets.replace('</head>', `  ${runtimeScript}\n  </head>`)
    : `${runtimeScript}${rewrittenAssets}`;
}

if (fs.existsSync(distDir)) {
  appRouter.use(express.static(distDir, { index: false }));
  appRouter.get('*', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.type('html').send(renderIndexHtml());
  });
}

if (URL_BASE) {
  app.use(URL_BASE, appRouter);
}
app.use('/', appRouter);

const authInit = initAuth();
const migrationInfo = initOrdersStorage();
startStorageWatchdog();

app.listen(PORT, '0.0.0.0', () => {
  const lanUrls = getLanUrls(PORT);
  const basePathSuffix = URL_BASE || '/';
  console.log(`\n  WoodLaser Studio API running at: http://localhost:${PORT}${basePathSuffix}`);
  console.log(
    `  Orders storage ready:           ${migrationInfo.orderCount} orders (migrated ${migrationInfo.migratedThumbnails} thumbs, deduped ${migrationInfo.deduplicatedOrders} legacy dirs)`,
  );
  if (authInit.autoCreatedOwner) {
    console.log('  Admin auth initialized:         Owner account auto-created from ADMIN_INIT_PASSWORD');
  } else if (!authInit.initialized) {
    const code = getSetupCodeForLog() || authInit.setupCode || '';
    console.log('  ============================================================');
    console.log('  FIRST-RUN ADMIN SETUP REQUIRED');
    console.log(`  Open Admin UI and enter Setup Code: ${code}`);
    console.log('  ============================================================');
  } else {
    console.log('  Admin auth active:              Protected by session login');
  }
  if (URL_BASE) {
    console.log(`  URL_BASE active:                ${URL_BASE}`);
  }
  for (const url of lanUrls) {
    console.log(`  Booth Tablet / LAN URL:         ${url}${URL_BASE}`);
  }
  console.log('');
});
