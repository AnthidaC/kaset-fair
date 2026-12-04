import express from 'express';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { z } from 'zod';
import {
  getConfig,
  getFullSettingsExport,
  getPortableSettingsSnapshot,
  getPublicSettings,
  initConfigFromDb,
  saveSettingsAsync,
  type SettingsUpdatePayload,
} from './config.js';
import { getDb, initDatabase } from './db/database.js';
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
import { initAuditFromDb, listAuditLogsAsync, recordAudit } from './auditService.js';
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
  atomicPublicCheckout,
  cleanupOrderFiles,
  createOrder,
  createOrdersBatch,
  deleteOrder,
  deleteOrderDesign,
  ensureLocalStorageQuotaForIncomingBytes,
  fetchDriveFileDataUrl,
  formatStorageAwareError,
  getOrderDesignJsonWithDriveFallback,
  getOrderLaserBwFileWithDriveFallback,
  getOrderMockupFileWithDriveFallback,
  getOrderPaymentSlipFileWithDriveFallback,
  getOrderSvgFileWithDriveFallback,
  getOrderThumbFile,
  getPublicOrderByToken,
  getPublicQueueSnapshot,
  getStorageStatus,
  initOrdersFromDb,
  listDriveOrderFilesForJig,
  listOrders,
  ordersToCsv,
  pullSettingsFromGoogleSheet,
  reloadOrdersCacheFromDb,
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
  type PublicCheckoutInput,
  type SaveOrderDesignInput,
} from './ordersService.js';

import {
  ackUploadSession,
  createUploadSession,
  getUploadSessionState,
  initUploadSessionsFromDb,
  submitUploadToSession,
  type UploadKind,
  type UploadPurpose,
} from './uploadSessionService.js';
import {
  publishCatalogUpdated,
  publishOrdersChanged,
  subscribeCatalogEvents,
  subscribeOrderEvents,
  subscribePublicQueueEvents,
  subscribeUploadEvents,
} from './sseService.js';
import { buildPublicAppUrl, getUrlBase, resolveDataPath } from './runtimePaths.js';
import { isPackageLockedByEnv, requireFeature } from './packageConfig.js';
import { getAssetStorageSummary, listOrderAssets, purgeExpiredOrderAssets } from './storageAdapter.js';
import { estimateDataUrlBytes, StorageQuotaError } from './storageQuota.js';
import { activateLicenseKey, getLicenseStatus, initLicenseFromDb } from './licenseService.js';
import {
  consumeCredits,
  CreditWalletError,
  getCreditBalance,
  isCreditWalletEnforced,
  listCreditLedger,
  refundCredits,
  topUpCredits,
} from './creditWalletService.js';
import {
  getOrderSlipVerification,
  getSlipVerifyProvider,
  SlipVerifyError,
  verifyPaymentSlip,
} from './slipVerifyService.js';
import { financialReportToCsv, getFinancialReport, listStockLedger } from './reportService.js';
import {
  createObservabilityMiddleware,
  evaluateOpsAlerts,
  getObservabilityMetrics,
} from './observabilityService.js';
import {
  createDatabaseBackup,
  getBackupFilePath,
  getLastBackupAt,
  listBackups,
  restoreDatabaseBackup,
  startBackupScheduler,
} from './backupService.js';
import {
  getPdpaConfig,
  getPdpaStatus,
  PdpaError,
  runPdpaRetentionPurge,
  startPdpaScheduler,
} from './pdpaService.js';
import { computeCalibrationMatrix, parseSvgJigSlots } from './laser/calibration.js';
import { LaserSafetyError, virtualGrblManager } from './laser/drivers/virtualGrblDriver.js';
import { compileJobGcode, compileSlotFramingGcode } from './laser/gcodeCompiler.js';
import {
  createLaserJob,
  deleteJig,
  deleteMachine,
  deleteMaterial,
  getJig,
  getLaserJob,
  getMachine,
  getMaterial,
  initLaserProfilesFromDb,
  listJigs,
  listLaserJobs,
  listMachines,
  listMaterials,
  updateLaserJob,
  upsertJig,
  upsertMachine,
  upsertMaterial,
} from './laser/laserProfileService.js';
import { exportJobToLightBurnLbrn2, writeToWatchFolder } from './laser/lbrn2Exporter.js';
import { autoNestOrdersToJig } from './laser/nestingService.js';
import { validateGcodeSafety } from './laser/safetyValidator.js';
import type { LaserSlotAssignment } from './laser/types.js';

function sendStorageError(res: express.Response, error: unknown, fallbackMsg: string): void {
  if (error instanceof StorageQuotaError) {
    res.status(error.status).json({
      error: error.message,
      code: error.code,
      usedBytes: error.usedBytes,
      quotaBytes: error.quotaBytes,
    });
    return;
  }
  const message = formatStorageAwareError(error, fallbackMsg);
  res.status(400).json({ error: message });
}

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
app.use(createObservabilityMiddleware());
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

appRouter.get('/api/health', async (req, res) => {
  const dbHealth = req.authUser ? await getDb().healthCheck().catch(() => null) : null;
  res.json({
    ok: true,
    port: PORT,
    urlBase: URL_BASE,
    ...(req.authUser ? { lanUrls: getLanUrls(PORT), ...(dbHealth ? { db: dbHealth } : {}) } : {}),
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

appRouter.get('/api/admin/audit-logs', requireRole('owner'), async (req, res) => {
  const limit = Number(req.query.limit) || 100;
  const logs = await listAuditLogsAsync(limit);
  res.json({ logs });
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
    const updated = await saveSettingsAsync(body);
    recordAudit({
      actorId: req.authUser!.id,
      actorUsername: req.authUser!.username,
      actorRole: req.authUser!.role,
      action: 'settings.update',
      ip: req.ip,
      detail: `keys=${Object.keys(body || {}).slice(0, 12).join(',')}`,
    });
    publishCatalogUpdated('settings_updated');
    let cloudSynced = false;
    if (getConfig().sheetWebhookUrl && getConfig().featureFlags.googleSheetsSync) {
      const sync = await syncSettingsToGoogleSheet().catch(() => ({ ok: false }));
      cloudSynced = sync.ok;
    }
    res.json({ settings: updated, cloudSynced });
  } catch (error) {
    const message = formatStorageAwareError(error, 'บันทึกการตั้งค่าไม่สำเร็จ');
    res.status(400).json({ error: message });
  }
});

appRouter.post('/api/settings/push-sheet', requireRole('owner'), requireFeature('googleSheetsSync'), async (_req, res) => {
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

appRouter.post('/api/settings/pull-sheet', requireRole('owner'), requireFeature('googleSheetsSync'), async (_req, res) => {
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
  requireFeature('aiLineArt'),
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

      const creditActor = req.authUser?.username || 'customer';
      let chargedCredit = false;
      if (isCreditWalletEnforced()) {
        await consumeCredits(1, 'ai_convert', undefined, creditActor);
        chargedCredit = true;
      }

      try {
        const result = await runWithAiConcurrencyLimit(() =>
          generateLineArt({
            imageDataUrl,
            styleId: styleId || 'cute-doodle',
            extraHint,
          }),
        );
        res.json(result);
      } catch (aiErr) {
        if (chargedCredit) {
          await refundCredits(1, 'ai_convert_failed_refund', undefined, creditActor).catch(() => {});
        }
        throw aiErr;
      }
    } catch (error) {
      if (error instanceof CreditWalletError) {
        res.status(error.status).json({
          error: error.message,
          code: error.code,
          balance: error.balance,
        });
        return;
      }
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

appRouter.get('/api/admin/back-logo', requireRole('owner', 'staff', 'operator'), requireFeature('backLogo'), (_req, res) => {
  try {
    res.json({ config: getBackLogoConfig() });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'โหลดการตั้งค่าโลโก้ด้านหลังไม่สำเร็จ';
    res.status(500).json({ error: message });
  }
});

appRouter.post('/api/admin/back-logo', requireRole('owner', 'staff'), requireFeature('backLogo'), (req, res) => {
  try {
    const body = req.body as Partial<BackLogoConfig>;
    const config = saveBackLogoConfig(body || {});
    res.json({ ok: true, config });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'บันทึกโลโก้ด้านหลังไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.post('/api/export/back-logo-sheet-svg', requireRole('owner', 'staff', 'operator'), requireFeature('backLogo'), async (req, res) => {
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

appRouter.post('/api/banners/save', requireRole('owner', 'staff'), requireFeature('bannerStudio'), async (req, res) => {
  try {
    const body = req.body as { files?: Array<{ filename?: string; pngBase64?: string }> };
    const files = body?.files;
    if (!Array.isArray(files) || files.length === 0) {
      res.status(400).json({ error: 'ไม่มีไฟล์แบนเนอร์สำหรับบันทึก' });
      return;
    }

    let totalIncomingBytes = 0;
    for (const item of files) {
      totalIncomingBytes += estimateDataUrlBytes(item.pngBase64);
    }
    await ensureLocalStorageQuotaForIncomingBytes(totalIncomingBytes);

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
    if (error instanceof StorageQuotaError) {
      sendStorageError(res, error, 'บันทึกไฟล์แบนเนอร์ไม่สำเร็จ');
      return;
    }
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
    sendStorageError(res, error, 'บันทึกออเดอร์ไม่สำเร็จ');
  }
});

appRouter.post('/api/orders/batch', requireRole('owner', 'staff'), async (req, res) => {
  try {
    const body = (req.body || {}) as { items?: CreateOrderInput[] };
    const result = await createOrdersBatch(body.items || []);
    res.json(result);
  } catch (error) {
    sendStorageError(res, error, 'บันทึกหลายรายการไม่สำเร็จ');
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

appRouter.post('/api/orders/sync-sheet', requireRole('owner', 'staff'), requireFeature('googleSheetsSync'), async (_req, res) => {
  try {
    const result = await syncAllOrdersToSheet();
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ซิงค์ Google Sheets ไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.post('/api/orders/test-sheet', requireRole('owner'), requireFeature('googleSheetsSync'), async (req, res) => {
  try {
    const body = req.body as { webhookUrl?: string };
    const result = await testSheetWebhook(body?.webhookUrl);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ทดสอบเชื่อมต่อ Google Sheets ไม่สำเร็จ';
    res.status(400).json({ ok: false, error: message });
  }
});

appRouter.post('/api/orders/test-drive', requireRole('owner'), requireFeature('googleSheetsSync'), async (req, res) => {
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

appRouter.get('/api/storage/status', requireRole('owner', 'staff'), async (_req, res) => {
  try {
    const status = getStorageStatus();
    const assets = await getAssetStorageSummary(getConfig().saveFilesToDrive);
    res.json({ ...status, assets });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ตรวจสอบพื้นที่เก็บข้อมูลไม่สำเร็จ';
    res.status(500).json({ error: message });
  }
});

appRouter.post('/api/storage/cleanup', requireRole('owner'), async (req, res) => {
  try {
    const body = (req.body || {}) as CleanupOrderFilesOptions;
    const expiredRes = await purgeExpiredOrderAssets().catch(() => ({ purgedCount: 0, freedBytes: 0 }));
    const result = await cleanupOrderFiles(body);
    recordAudit({
      actorId: req.authUser!.id,
      actorUsername: req.authUser!.username,
      actorRole: req.authUser!.role,
      action: 'storage.cleanup',
      ip: req.ip,
      detail: `cleanedOrders=${result.cleanedOrders}, freedBytes=${result.freedBytes}, expiredAssets=${expiredRes.purgedCount}`,
    });
    res.json({ ...result, purgedExpiredAssets: expiredRes.purgedCount });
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

appRouter.get('/api/orders/:id/assets', requireRole('owner', 'staff', 'operator'), async (req, res) => {
  try {
    const assets = await listOrderAssets(routeParam(req.params.id));
    res.json({ assets });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'โหลดรายการไฟล์ออเดอร์ไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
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
    sendStorageError(res, error, 'บันทึกแบบลงออเดอร์ไม่สำเร็จ');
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
    sendStorageError(res, error, 'อัปเดตแบบออกแบบไม่สำเร็จ');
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

appRouter.get('/api/jig/drive-files', requireRole('owner', 'staff', 'operator'), requireFeature('laserJig'), async (_req, res) => {
  try {
    const result = await listDriveOrderFilesForJig();
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ดึงรายการไฟล์ Google Drive ไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.post('/api/jig/drive-fetch', requireRole('owner', 'staff', 'operator'), requireFeature('laserJig'), async (req, res) => {
  try {
    const body = req.body as { fileIdOrUrl?: string };
    const result = await fetchDriveFileDataUrl(body?.fileIdOrUrl || '');
    res.json({ ok: true, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'โหลดรูปจาก Google Drive ไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

// Phase 6.1: Dynamic Jig, Machine Profiles, Safety Compiler, LightBurn .lbrn2 & Virtual GRBL Simulator
const machineSchema = z.object({
  id: z.string().max(64).optional(),
  name: z.string().trim().min(1).max(160),
  brand: z.string().trim().max(120).optional(),
  machineType: z.enum(['diode_grbl', 'grblhal_net', 'co2_lightburn', 'xtool_export', 'fiber_galvo', 'virtual_sim']).optional(),
  bedWidthMm: z.number().min(20).max(3000),
  bedHeightMm: z.number().min(20).max(3000),
  originCorner: z.enum(['bottom-left', 'top-left']).optional(),
  wattageW: z.number().min(0.5).max(500).optional(),
  sMaxCeiling: z.number().int().min(10).max(10000),
  pointerMaxS: z.number().int().min(1).max(200).optional(),
  maxFeedMmMin: z.number().int().min(100).max(60000).optional(),
  requiresHoming: z.boolean().optional(),
  bridgeUrl: z.string().max(255).optional(),
  watchFolderPath: z.string().max(512).optional(),
  connection: z.record(z.string(), z.unknown()).optional(),
  isDefault: z.boolean().optional(),
});

const materialSchema = z.object({
  id: z.string().max(64).optional(),
  name: z.string().trim().min(1).max(160),
  woodToneId: z.string().max(64).optional(),
  machineType: z.enum(['diode_grbl', 'grblhal_net', 'co2_lightburn', 'xtool_export', 'fiber_galvo', 'virtual_sim']).optional(),
  mode: z.enum(['raster', 'vector_engrave', 'cut']).optional(),
  speedMmMin: z.number().int().min(50).max(60000),
  powerPct: z.number().min(1).max(100),
  passes: z.number().int().min(1).max(20).optional(),
  dpi: z.number().int().min(72).max(1200).optional(),
  airAssist: z.boolean().optional(),
  lineIntervalMm: z.number().min(0.02).max(1).optional(),
  overscanMm: z.number().min(0).max(20).optional(),
  ditherMode: z.string().max(32).optional(),
});

const jigSlotSchema = z.object({
  id: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(120),
  shape: z.enum(['rect', 'ellipse']),
  x: z.number().min(-500).max(3000),
  y: z.number().min(-500).max(3000),
  w: z.number().min(2).max(3000),
  h: z.number().min(2).max(3000),
  rotation: z.number().min(-360).max(360).default(0),
  compatibleShapes: z.array(z.string().max(80)).default([]),
  enabled: z.boolean().default(true),
});

const jigSchema = z.object({
  id: z.string().max(64).optional(),
  name: z.string().trim().min(1).max(160),
  machineId: z.string().max(64).optional(),
  plateWidthMm: z.number().min(20).max(3000),
  plateHeightMm: z.number().min(20).max(3000),
  calibrationPoints: z
    .array(
      z.object({
        refX: z.number(),
        refY: z.number(),
        measuredX: z.number(),
        measuredY: z.number(),
      }),
    )
    .optional(),
  slots: z.array(jigSlotSchema),
  referenceSvg: z.string().max(500000).optional(),
  isDefault: z.boolean().optional(),
});

const slotAssignmentSchema = z.object({
  slotId: z.string().min(1).max(64),
  slotName: z.string().min(1).max(120),
  orderId: z.string().min(1).max(64),
  queueNo: z.string().min(1).max(32),
  customerName: z.string().max(255),
  designId: z.string().max(64).optional(),
  designLabel: z.string().max(120).optional(),
  woodShape: z.string().max(120),
  rotate90: z.boolean().default(false),
  widthMm: z.number().min(1).max(3000),
  heightMm: z.number().min(1).max(3000),
});

async function loadSlotImageBuffers(assignments: LaserSlotAssignment[]): Promise<Map<string, Buffer>> {
  const map = new Map<string, Buffer>();
  for (const a of assignments) {
    let filePath: string | null = null;
    try {
      filePath = await getOrderLaserBwFileWithDriveFallback(a.orderId, a.designId);
    } catch {
      try {
        filePath = await getOrderMockupFileWithDriveFallback(a.orderId, a.designId);
      } catch {
        filePath = null;
      }
    }
    if (filePath && fs.existsSync(filePath)) {
      const buf = fs.readFileSync(filePath);
      map.set(a.slotId, buf);
      map.set(a.designId ? `${a.orderId}::${a.designId}` : a.orderId, buf);
    }
  }
  return map;
}

appRouter.get('/api/laser/profiles', requireRole('owner', 'staff', 'operator'), requireFeature('laserJig'), async (_req, res) => {
  try {
    const [machines, materials, jigs] = await Promise.all([listMachines(), listMaterials(), listJigs()]);
    res.json({ machines, materials, jigs });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'โหลดข้อมูลโปรไฟล์เลเซอร์ไม่สำเร็จ';
    res.status(500).json({ error: message });
  }
});

appRouter.post('/api/laser/machines', requireRole('owner'), requireFeature('laserJig'), async (req, res) => {
  try {
    const parsed = machineSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'ข้อมูลเครื่องเลเซอร์ไม่ถูกต้อง' });
      return;
    }
    const machine = await upsertMachine(parsed.data);
    recordAudit({
      actorId: req.authUser!.id,
      actorUsername: req.authUser!.username,
      actorRole: req.authUser!.role,
      action: 'laser.machine.save',
      target: machine.id,
      ip: req.ip,
      detail: `${machine.name} (${machine.machineType}, sMax=${machine.sMaxCeiling})`,
    });
    res.json({ ok: true, machine });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'บันทึกโปรไฟล์เครื่องไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.delete('/api/laser/machines/:id', requireRole('owner'), requireFeature('laserJig'), async (req, res) => {
  const id = routeParam(req.params.id);
  const ok = await deleteMachine(id);
  if (!ok) {
    res.status(404).json({ error: 'ไม่พบโปรไฟล์เครื่องนี้' });
    return;
  }
  recordAudit({
    actorId: req.authUser!.id,
    actorUsername: req.authUser!.username,
    actorRole: req.authUser!.role,
    action: 'laser.machine.delete',
    target: id,
    ip: req.ip,
  });
  res.json({ ok: true });
});

appRouter.post('/api/laser/materials', requireRole('owner', 'staff'), requireFeature('laserJig'), async (req, res) => {
  const parsed = materialSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'ข้อมูล Material Preset ไม่ถูกต้อง' });
    return;
  }
  const material = await upsertMaterial(parsed.data);
  res.json({ ok: true, material });
});

appRouter.delete('/api/laser/materials/:id', requireRole('owner', 'staff'), requireFeature('laserJig'), async (req, res) => {
  const ok = await deleteMaterial(routeParam(req.params.id));
  if (!ok) {
    res.status(404).json({ error: 'ไม่พบ Material Preset นี้' });
    return;
  }
  res.json({ ok: true });
});

appRouter.post('/api/laser/jigs', requireRole('owner', 'staff'), requireFeature('laserJig'), async (req, res) => {
  const parsed = jigSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'ข้อมูล Jig Profile ไม่ถูกต้อง' });
    return;
  }
  const jig = await upsertJig(parsed.data);
  res.json({ ok: true, jig });
});

appRouter.delete('/api/laser/jigs/:id', requireRole('owner', 'staff'), requireFeature('laserJig'), async (req, res) => {
  const ok = await deleteJig(routeParam(req.params.id));
  if (!ok) {
    res.status(404).json({ error: 'ไม่พบ Jig Profile นี้' });
    return;
  }
  res.json({ ok: true });
});

appRouter.post('/api/laser/jigs/calibrate', requireRole('owner', 'staff', 'operator'), requireFeature('laserJig'), (req, res) => {
  const body = req.body as { points?: Array<{ refX: number; refY: number; measuredX: number; measuredY: number }> };
  const matrix = computeCalibrationMatrix(Array.isArray(body?.points) ? body.points : []);
  res.json({ ok: true, affineMatrix: matrix });
});

appRouter.post('/api/laser/jigs/import-svg', requireRole('owner', 'staff'), requireFeature('laserJig'), (req, res) => {
  const body = req.body as { svgText?: string };
  if (!body?.svgText || typeof body.svgText !== 'string') {
    res.status(400).json({ error: 'กรุณาแนบโค้ด SVG ของจิ๊ก' });
    return;
  }
  const slots = parseSvgJigSlots(body.svgText);
  if (slots.length === 0) {
    res.status(400).json({ error: 'ไม่พบองค์ประกอบ <rect>, <circle> หรือ <ellipse> ใน SVG' });
    return;
  }
  res.json({ ok: true, slots });
});

appRouter.post('/api/laser/auto-nest', requireRole('owner', 'staff', 'operator'), requireFeature('laserJig'), async (req, res) => {
  try {
    const body = req.body as { jigId?: string; existingOccupiedSlots?: string[]; onlyPending?: boolean };
    const jigs = await listJigs();
    const jig = body?.jigId ? jigs.find((j) => j.id === body.jigId) : jigs[0];
    if (!jig) {
      res.status(404).json({ error: 'ไม่พบ Jig Profile' });
      return;
    }
    const { orders } = listOrders();
    const nested = autoNestOrdersToJig(jig, orders, {
      existingOccupiedSlots: Array.isArray(body?.existingOccupiedSlots) ? body.existingOccupiedSlots : [],
      onlyPending: body?.onlyPending !== false,
    });
    res.json({ ok: true, jigId: jig.id, ...nested });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Auto-Nest ไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.post('/api/laser/compile', requireRole('owner', 'staff', 'operator'), requireFeature('laserJig'), async (req, res) => {
  try {
    const body = req.body as {
      machineId?: string;
      jigId?: string;
      materialId?: string;
      assignments?: LaserSlotAssignment[];
      rawGcodeOverride?: string;
    };
    const [machine, jig, material] = await Promise.all([
      body.machineId ? getMachine(body.machineId) : listMachines().then((m) => m[0] || null),
      body.jigId ? getJig(body.jigId) : listJigs().then((j) => j[0] || null),
      body.materialId ? getMaterial(body.materialId) : listMaterials().then((m) => m[0] || null),
    ]);
    if (!machine || !jig || !material) {
      res.status(404).json({ error: 'ไม่พบข้อมูล Machine / Jig / Material Preset ที่เลือก' });
      return;
    }

    if (typeof body.rawGcodeOverride === 'string' && body.rawGcodeOverride.trim()) {
      const preflight = validateGcodeSafety(body.rawGcodeOverride, { machine });
      res.json({
        ok: preflight.passed,
        preflight,
        framingGcode: compileSlotFramingGcode(jig, [], machine),
        gcode: body.rawGcodeOverride,
        gcodePreview: body.rawGcodeOverride.split(/\r?\n/).slice(0, 60).join('\n'),
      });
      return;
    }

    const parsedAssignments = z.array(slotAssignmentSchema).safeParse(body.assignments || []);
    if (!parsedAssignments.success || parsedAssignments.data.length === 0) {
      res.status(400).json({ error: 'กรุณาจัดวางออเดอร์ลงช่องจิ๊กอย่างน้อย 1 ช่องก่อนตรวจความปลอดภัย' });
      return;
    }

    const slotImages = await loadSlotImageBuffers(parsedAssignments.data);
    const compiled = await compileJobGcode({
      machine,
      jig,
      material,
      assignments: parsedAssignments.data,
      slotImages,
    });

    res.json({
      ok: compiled.preflight.passed,
      preflight: compiled.preflight,
      framingGcode: compiled.framingGcode,
      gcode: compiled.gcode,
      gcodePreview: compiled.gcode.split(/\r?\n/).slice(0, 80).join('\n'),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'คอมไพล์ G-code ไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.post('/api/laser/export/lbrn2', requireRole('owner', 'staff', 'operator'), requireFeature('laserJig'), async (req, res) => {
  try {
    const body = req.body as {
      machineId?: string;
      jigId?: string;
      materialId?: string;
      assignments?: LaserSlotAssignment[];
      includeJigFrame?: boolean;
      sendToWatchFolder?: boolean;
    };
    const [machine, jig, material] = await Promise.all([
      body.machineId ? getMachine(body.machineId) : listMachines().then((m) => m[0] || null),
      body.jigId ? getJig(body.jigId) : listJigs().then((j) => j[0] || null),
      body.materialId ? getMaterial(body.materialId) : listMaterials().then((m) => m[0] || null),
    ]);
    if (!machine || !jig || !material) {
      res.status(404).json({ error: 'ไม่พบข้อมูล Machine / Jig / Material Preset ที่เลือก' });
      return;
    }
    const parsedAssignments = z.array(slotAssignmentSchema).safeParse(body.assignments || []);
    if (!parsedAssignments.success) {
      res.status(400).json({ error: 'รูปแบบรายการช่องจิ๊กไม่ถูกต้อง' });
      return;
    }

    const slotImages = await loadSlotImageBuffers(parsedAssignments.data);
    const exported = await exportJobToLightBurnLbrn2({
      machine,
      jig,
      material,
      assignments: parsedAssignments.data,
      slotImages,
      includeJigFrame: body.includeJigFrame !== false,
    });

    if (body.sendToWatchFolder) {
      if (!machine.watchFolderPath) {
        res.status(400).json({ error: 'เครื่องนี้ยังไม่ได้ตั้งค่า Watch Folder Path' });
        return;
      }
      const written = writeToWatchFolder(machine.watchFolderPath, exported.filename, exported.xml);
      const job = await createLaserJob({
        machineId: machine.id,
        jigProfileId: jig.id,
        materialPresetId: material.id,
        operatorUserId: req.authUser?.id,
        operatorUsername: req.authUser?.username,
        driverType: 'lightburn_watch_folder',
        status: 'completed',
        slotAssignments: parsedAssignments.data,
        gcodeStats: { bitmapCount: exported.bitmapCount, bytes: written.sizeBytes, writtenPath: written.writtenPath },
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
      });
      recordAudit({
        actorId: req.authUser!.id,
        actorUsername: req.authUser!.username,
        actorRole: req.authUser!.role,
        action: 'laser.lbrn2.watch_folder',
        target: job.id,
        ip: req.ip,
        detail: `${exported.filename} -> ${written.writtenPath}`,
      });
      res.json({ ok: true, filename: exported.filename, bitmapCount: exported.bitmapCount, ...written, job });
      return;
    }

    if (req.query.format === 'json') {
      res.json({ ok: true, ...exported });
      return;
    }

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    res.send(exported.xml);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ส่งออกไฟล์ LightBurn .lbrn2 ไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.get('/api/laser/jobs', requireRole('owner', 'staff', 'operator'), requireFeature('laserJig'), async (_req, res) => {
  try {
    const jobs = await listLaserJobs(40);
    res.json({ jobs });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'โหลดประวัติงานเลเซอร์ไม่สำเร็จ';
    res.status(500).json({ error: message });
  }
});

function handleLaserSafetyError(res: express.Response, error: unknown, fallback: string): void {
  if (error instanceof LaserSafetyError) {
    res.status(400).json({ error: error.message, code: error.code, details: error.details });
    return;
  }
  const message = error instanceof Error ? error.message : fallback;
  res.status(400).json({ error: message });
}

appRouter.get('/api/laser/sim/:machineId/status', requireRole('owner', 'staff', 'operator'), requireFeature('laserJig'), async (req, res) => {
  const machine = await getMachine(routeParam(req.params.machineId));
  if (!machine) {
    res.status(404).json({ error: 'ไม่พบเครื่องที่ระบุ' });
    return;
  }
  const driver = virtualGrblManager.getOrCreate(machine);
  res.json({ ok: true, status: driver.getStatus() });
});

appRouter.post('/api/laser/sim/:machineId/connect', requireRole('owner', 'operator'), requireFeature('laserJig'), async (req, res) => {
  try {
    const machine = await getMachine(routeParam(req.params.machineId));
    if (!machine) {
      res.status(404).json({ error: 'ไม่พบเครื่องที่ระบุ' });
      return;
    }
    const body = (req.body || {}) as { firmwareSettings?: Record<number, number> };
    const driver = virtualGrblManager.getOrCreate(machine);
    const status = driver.connect(machine, body.firmwareSettings);
    res.json({ ok: true, status });
  } catch (error) {
    handleLaserSafetyError(res, error, 'เชื่อมต่อ Virtual GRBL ไม่สำเร็จ');
  }
});

appRouter.post('/api/laser/sim/:machineId/home', requireRole('owner', 'operator'), requireFeature('laserJig'), async (req, res) => {
  try {
    const machine = await getMachine(routeParam(req.params.machineId));
    if (!machine) {
      res.status(404).json({ error: 'ไม่พบเครื่องที่ระบุ' });
      return;
    }
    const driver = virtualGrblManager.getOrCreate(machine);
    const status = driver.home(machine);
    res.json({ ok: true, status });
  } catch (error) {
    handleLaserSafetyError(res, error, 'สั่ง Home ไม่สำเร็จ');
  }
});

appRouter.post('/api/laser/sim/:machineId/frame', requireRole('owner', 'operator'), requireFeature('laserJig'), async (req, res) => {
  try {
    const machine = await getMachine(routeParam(req.params.machineId));
    if (!machine) {
      res.status(404).json({ error: 'ไม่พบเครื่องที่ระบุ' });
      return;
    }
    const body = (req.body || {}) as { jigId?: string; assignments?: LaserSlotAssignment[]; framingGcode?: string };
    let framingGcode = typeof body.framingGcode === 'string' ? body.framingGcode : '';
    if (!framingGcode) {
      const jig = body.jigId ? await getJig(body.jigId) : await listJigs().then((j) => j[0] || null);
      if (!jig) {
        res.status(404).json({ error: 'ไม่พบ Jig Profile สำหรับทำ Framing' });
        return;
      }
      framingGcode = compileSlotFramingGcode(jig, Array.isArray(body.assignments) ? body.assignments : [], machine);
    }
    const driver = virtualGrblManager.getOrCreate(machine);
    const result = driver.runFraming(framingGcode, machine);
    res.json({ ok: true, ...result });
  } catch (error) {
    handleLaserSafetyError(res, error, 'Framing Preview ไม่สำเร็จ');
  }
});

appRouter.post('/api/laser/sim/:machineId/run', requireRole('owner', 'operator'), requireFeature('laserJig'), async (req, res) => {
  try {
    const machine = await getMachine(routeParam(req.params.machineId));
    if (!machine) {
      res.status(404).json({ error: 'ไม่พบเครื่องที่ระบุ' });
      return;
    }
    const body = (req.body || {}) as {
      jigId?: string;
      materialId?: string;
      assignments?: LaserSlotAssignment[];
      gcode?: string;
      safetyChecklistConfirmed?: boolean;
      transitionOrdersToLasering?: boolean;
      tickMs?: number;
    };

    const driver = virtualGrblManager.getOrCreate(machine);
    const assignments = Array.isArray(body.assignments) ? body.assignments : [];
    let gcode = typeof body.gcode === 'string' ? body.gcode : '';

    if (!gcode) {
      const [jig, material] = await Promise.all([
        body.jigId ? getJig(body.jigId) : listJigs().then((j) => j[0] || null),
        body.materialId ? getMaterial(body.materialId) : listMaterials().then((m) => m[0] || null),
      ]);
      if (!jig || !material) {
        res.status(404).json({ error: 'ไม่พบ Jig / Material Preset สำหรับรัน Dry-Run' });
        return;
      }
      const slotImages = await loadSlotImageBuffers(assignments);
      const compiled = await compileJobGcode({ machine, jig, material, assignments, slotImages });
      gcode = compiled.gcode;
    }

    const createdJob = await createLaserJob({
      machineId: machine.id,
      jigProfileId: body.jigId,
      materialPresetId: body.materialId,
      operatorUserId: req.authUser?.id,
      operatorUsername: req.authUser?.username,
      driverType: 'virtual_sim',
      status: 'running',
      slotAssignments: assignments,
      safetyCheck: { safetyChecklistConfirmed: Boolean(body.safetyChecklistConfirmed) },
      startedAt: new Date().toISOString(),
    });

    const result = driver.armAndRun({
      gcode,
      machine,
      safetyChecklistConfirmed: Boolean(body.safetyChecklistConfirmed),
      tickMs: typeof body.tickMs === 'number' ? body.tickMs : 25,
      onComplete: (finalState, reason) => {
        const mappedStatus =
          finalState === 'COMPLETED' ? 'completed' : finalState === 'ESTOP' ? 'estop' : 'aborted';
        void updateLaserJob(createdJob.id, {
          status: mappedStatus,
          finishedAt: new Date().toISOString(),
          abortReason: reason,
        }).catch(() => {});
      },
    });

    await updateLaserJob(createdJob.id, {
      gcodeStats: {
        lineCount: result.preflight.lineCount,
        estimatedSeconds: result.preflight.estimatedSeconds,
        maxPowerS: result.preflight.maxPowerS,
      },
    });

    const transitionedOrderIds = body.transitionOrdersToLasering
      ? await transitionAssignedOrdersToLasering(assignments)
      : [];

    recordAudit({
      actorId: req.authUser!.id,
      actorUsername: req.authUser!.username,
      actorRole: req.authUser!.role,
      action: 'laser.sim.run',
      target: createdJob.id,
      ip: req.ip,
      detail: `machine=${machine.id}, slots=${assignments.length}, maxS=${result.preflight.maxPowerS}`,
    });

    res.json({ ok: true, jobId: createdJob.id, transitionedOrderIds, ...result });
  } catch (error) {
    handleLaserSafetyError(res, error, 'ไม่สามารถเริ่มรัน Virtual Simulator ได้');
  }
});

appRouter.post('/api/laser/sim/:machineId/pause', requireRole('owner', 'operator'), requireFeature('laserJig'), async (req, res) => {
  try {
    const machine = await getMachine(routeParam(req.params.machineId));
    if (!machine) {
      res.status(404).json({ error: 'ไม่พบเครื่องที่ระบุ' });
      return;
    }
    const status = virtualGrblManager.getOrCreate(machine).pause();
    res.json({ ok: true, status });
  } catch (error) {
    handleLaserSafetyError(res, error, 'หยุดชั่วคราวไม่สำเร็จ');
  }
});

appRouter.post('/api/laser/sim/:machineId/resume', requireRole('owner', 'operator'), requireFeature('laserJig'), async (req, res) => {
  try {
    const machine = await getMachine(routeParam(req.params.machineId));
    if (!machine) {
      res.status(404).json({ error: 'ไม่พบเครื่องที่ระบุ' });
      return;
    }
    const status = virtualGrblManager.getOrCreate(machine).resume();
    res.json({ ok: true, status });
  } catch (error) {
    handleLaserSafetyError(res, error, 'ทำงานต่อไม่สำเร็จ');
  }
});

appRouter.post('/api/laser/sim/:machineId/estop', requireRole('owner', 'operator'), requireFeature('laserJig'), async (req, res) => {
  const machine = await getMachine(routeParam(req.params.machineId));
  if (!machine) {
    res.status(404).json({ error: 'ไม่พบเครื่องที่ระบุ' });
    return;
  }
  const body = (req.body || {}) as { reason?: string };
  const status = virtualGrblManager.getOrCreate(machine).estop(body.reason || 'Operator triggered E-STOP');
  recordAudit({
    actorId: req.authUser!.id,
    actorUsername: req.authUser!.username,
    actorRole: req.authUser!.role,
    action: 'laser.sim.estop',
    target: machine.id,
    ip: req.ip,
    detail: status.lastError || 'E-STOP',
  });
  res.json({ ok: true, status });
});

appRouter.post('/api/laser/sim/:machineId/fault', requireRole('owner', 'operator'), requireFeature('laserJig'), async (req, res) => {
  const machine = await getMachine(routeParam(req.params.machineId));
  if (!machine) {
    res.status(404).json({ error: 'ไม่พบเครื่องที่ระบุ' });
    return;
  }
  const body = (req.body || {}) as { fault?: 'ALARM:1' | 'Door:0' | 'DISCONNECT' };
  const fault = body.fault === 'Door:0' || body.fault === 'DISCONNECT' ? body.fault : 'ALARM:1';
  const status = virtualGrblManager.getOrCreate(machine).injectFault(fault);
  res.json({ ok: true, status });
});

async function transitionAssignedOrdersToLasering(assignments: LaserSlotAssignment[]): Promise<string[]> {
  const { orders: currentOrders } = listOrders();
  const orderMap = new Map(currentOrders.map((o) => [o.id, o]));
  const uniqueIds = Array.from(new Set(assignments.map((a) => a.orderId).filter(Boolean)));
  const transitioned: string[] = [];

  for (const orderId of uniqueIds) {
    const order = orderMap.get(orderId);
    if (order && order.status === 'pending') {
      await updateOrder(orderId, { status: 'lasering' }).catch(() => {});
      transitioned.push(orderId);
    }
  }
  return transitioned;
}

const jobStartSchema = z.object({
  machineId: z.string().min(1).max(64),
  jigId: z.string().max(64).optional(),
  materialId: z.string().max(64).optional(),
  driverType: z.string().min(1).max(32).default('local_bridge'),
  assignments: z.array(slotAssignmentSchema).min(1),
  safetyChecklistConfirmed: z.boolean(),
  gcodeStats: z.record(z.string(), z.unknown()).optional(),
});

appRouter.post('/api/laser/jobs/start', requireRole('owner', 'operator'), requireFeature('laserJig'), async (req, res) => {
  try {
    const parsed = jobStartSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'ข้อมูลเริ่มงานไม่ถูกต้อง' });
      return;
    }
    if (!parsed.data.safetyChecklistConfirmed) {
      res.status(400).json({ error: 'ต้องยืนยันเช็กลิสต์ความปลอดภัยก่อนเริ่มงาน', code: 'SAFETY_CHECKLIST_REQUIRED' });
      return;
    }

    const job = await createLaserJob({
      machineId: parsed.data.machineId,
      jigProfileId: parsed.data.jigId,
      materialPresetId: parsed.data.materialId,
      operatorUserId: req.authUser?.id,
      operatorUsername: req.authUser?.username,
      driverType: parsed.data.driverType,
      status: 'running',
      slotAssignments: parsed.data.assignments,
      safetyCheck: { safetyChecklistConfirmed: true },
      gcodeStats: parsed.data.gcodeStats,
      startedAt: new Date().toISOString(),
    });

    const transitionedOrderIds = await transitionAssignedOrdersToLasering(parsed.data.assignments);

    recordAudit({
      actorId: req.authUser!.id,
      actorUsername: req.authUser!.username,
      actorRole: req.authUser!.role,
      action: 'laser.job.start',
      target: job.id,
      ip: req.ip,
      detail: `driver=${job.driverType}, slots=${job.slotAssignments.length}, laseringOrders=${transitionedOrderIds.length}`,
    });

    res.json({ ok: true, job, transitionedOrderIds });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'บันทึกการเริ่มงานเลเซอร์ไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

const jobStatusPatchSchema = z.object({
  status: z.enum(['running', 'paused', 'completed', 'aborted', 'estop']),
  abortReason: z.string().max(500).optional(),
});

appRouter.patch('/api/laser/jobs/:id/status', requireRole('owner', 'operator'), requireFeature('laserJig'), async (req, res) => {
  const parsed = jobStatusPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'สถานะงานไม่ถูกต้อง' });
    return;
  }
  const updated = await updateLaserJob(routeParam(req.params.id), {
    status: parsed.data.status,
    abortReason: parsed.data.abortReason,
    finishedAt:
      parsed.data.status === 'completed' || parsed.data.status === 'aborted' || parsed.data.status === 'estop'
        ? new Date().toISOString()
        : undefined,
  });
  if (!updated) {
    res.status(404).json({ error: 'ไม่พบประวัติงานเลเซอร์นี้' });
    return;
  }
  res.json({ ok: true, job: updated });
});

const jobQcSchema = z.object({
  results: z
    .array(
      z.object({
        slotId: z.string().min(1).max(64),
        orderId: z.string().min(1).max(64),
        outcome: z.enum(['pass', 'rework']),
        note: z.string().max(300).optional(),
      }),
    )
    .min(1),
  qcNotes: z.string().max(1000).optional(),
});

appRouter.post('/api/laser/jobs/:id/qc', requireRole('owner', 'operator'), requireFeature('laserJig'), async (req, res) => {
  try {
    const jobId = routeParam(req.params.id);
    const existing = await getLaserJob(jobId);
    if (!existing) {
      res.status(404).json({ error: 'ไม่พบประวัติงานเลเซอร์นี้' });
      return;
    }

    const parsed = jobQcSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'ข้อมูลผลการตรวจ QC ไม่ถูกต้อง' });
      return;
    }

    const { orders: currentOrders } = listOrders();
    const orderMap = new Map(currentOrders.map((o) => [o.id, o]));

    const orderOutcomes = new Map<string, { hasRework: boolean; allPass: boolean }>();
    const reworkSlotIds = new Set<string>();
    for (const item of parsed.data.results) {
      const entry = orderOutcomes.get(item.orderId) || { hasRework: false, allPass: true };
      if (item.outcome === 'rework') {
        entry.hasRework = true;
        entry.allPass = false;
        reworkSlotIds.add(item.slotId);
      }
      orderOutcomes.set(item.orderId, entry);
    }

    const updatedOrders: Array<{ orderId: string; nextStatus: string }> = [];
    for (const [orderId, outcome] of orderOutcomes.entries()) {
      const order = orderMap.get(orderId);
      if (!order || order.status === 'cancelled') continue;
      const nextStatus = outcome.hasRework ? 'pending' : order.hasNfc ? 'nfc' : 'done';
      await updateOrder(orderId, { status: nextStatus });
      updatedOrders.push({ orderId, nextStatus });
    }

    const reworkSlots = existing.slotAssignments.filter((s) => reworkSlotIds.has(s.slotId));
    const finalJobStatus = reworkSlots.length > 0 ? 'qc_rework' : 'qc_passed';
    const updatedJob = await updateLaserJob(jobId, {
      status: finalJobStatus,
      finishedAt: existing.finishedAt || new Date().toISOString(),
      qcNotes: parsed.data.qcNotes,
    });

    recordAudit({
      actorId: req.authUser!.id,
      actorUsername: req.authUser!.username,
      actorRole: req.authUser!.role,
      action: 'laser.job.qc',
      target: jobId,
      ip: req.ip,
      detail: `status=${finalJobStatus}, updatedOrders=${updatedOrders.length}, reworkSlots=${reworkSlots.length}`,
    });

    res.json({ ok: true, job: updatedJob, updatedOrders, reworkSlots });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'บันทึกผล QC ไม่สำเร็จ';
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
  const effectiveCustomerAi = Boolean(cfg.enableCustomerAi && cfg.featureFlags.aiLineArt);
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
    enableNfc: Boolean(cfg.enableNfc && cfg.featureFlags.nfcAddon),
    keychainPrice: cfg.keychainPrice,
    nfcAddonPrice: cfg.nfcAddonPrice,
    coasterPrice: cfg.coasterPrice,
    nfcStock: cfg.nfcStock,
    blankCatalog: cfg.blankCatalog,
    enableCustomerAi: effectiveCustomerAi,
    aiAvailable: Boolean(effectiveCustomerAi && hasActiveKey),
    enableShipping: Boolean(cfg.enableShipping && cfg.featureFlags.shipping),
    shippingFee: cfg.shippingFee,
    promptPayId: cfg.promptPayId,
    promptPayName: cfg.promptPayName,
    promptPayCustomQrDataUrl: cfg.promptPayCustomQrDataUrl,
    packageEdition: cfg.packageEdition,
    featureFlags: cfg.featureFlags,
    customAddons: cfg.featureFlags.customAddons ? cfg.customAddons.filter((a) => a.enabled) : [],
    volumeDiscounts: cfg.volumeDiscounts,
    branding: cfg.branding,
    pdpaRetentionDays: getPdpaConfig().retentionDays,
    pdpaRequireConsent: true,
    ...(req.authUser ? { lanUrls: getLanUrls(PORT) } : {}),
    styles: STYLE_PRESETS.map((s) => ({
      id: s.id,
      name: s.name,
      badge: s.badge,
      description: s.description,
    })),
  });
});

// Real-time Server-Sent Events (SSE)
appRouter.get('/api/events/upload/:sessionId', async (req, res) => {
  const sessionId = routeParam(req.params.sessionId);
  const state = await getUploadSessionState(sessionId);
  if (!state.exists) {
    res.status(404).json({ error: 'Upload session not found or expired' });
    return;
  }
  const initialReady =
    state.ready && state.uploadId && state.imageDataUrl
      ? {
          uploadId: state.uploadId,
          kind: state.kind,
          imageDataUrl: state.imageDataUrl,
        }
      : null;
  subscribeUploadEvents(sessionId, req, res, initialReady);
});

appRouter.get('/api/events/catalog', (req, res) => {
  subscribeCatalogEvents(req, res);
});

appRouter.get('/api/events/orders', requireRole('owner', 'staff', 'operator'), (req, res) => {
  subscribeOrderEvents(req, res);
});

appRouter.get('/api/events/queue', (req, res) => {
  subscribePublicQueueEvents(req, res);
});

// Phase 4: Public Queue Display & Token Tracking (safe, no contact/address/cost PII)
appRouter.get('/api/public/queue', (_req, res) => {
  res.json(getPublicQueueSnapshot());
});

appRouter.get('/api/public/track/:token', (req, res) => {
  const item = getPublicOrderByToken(routeParam(req.params.token));
  if (!item) {
    res.status(404).json({ error: 'ไม่พบข้อมูลคิวงานนี้' });
    return;
  }
  res.json({ order: item });
});

// Phase 4: Slip Verification & Anti-Replay
appRouter.get('/api/orders/:id/slip-verification', requireRole('owner', 'staff'), async (req, res) => {
  try {
    const verification = await getOrderSlipVerification(routeParam(req.params.id));
    res.json({ verification, provider: getSlipVerifyProvider() });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'โหลดผลตรวจสลิปไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.post('/api/orders/:id/verify-slip', requireRole('owner', 'staff'), async (req, res) => {
  const orderId = routeParam(req.params.id);
  const body = (req.body || {}) as {
    slipDataUrl?: string;
    mockMeta?: {
      transRef?: string;
      amount?: number;
      senderName?: string;
      receiverName?: string;
      receiverAccount?: string;
    };
  };

  let chargedCredit = false;
  const actor = req.authUser?.username || 'staff';
  try {
    const ordersResp = listOrders();
    const targetOrder = ordersResp.orders.find((o) => o.id === orderId);
    if (!targetOrder) {
      res.status(404).json({ error: 'ไม่พบออเดอร์นี้' });
      return;
    }

    let slipBuffer: Buffer | null = null;
    if (body.slipDataUrl && body.slipDataUrl.startsWith('data:image/')) {
      const base64Part = body.slipDataUrl.split(',')[1] || '';
      slipBuffer = Buffer.from(base64Part, 'base64');
    } else {
      const slipPath = await getOrderPaymentSlipFileWithDriveFallback(orderId).catch(() => null);
      if (slipPath && fs.existsSync(slipPath)) {
        slipBuffer = fs.readFileSync(slipPath);
      }
    }

    if (!slipBuffer || slipBuffer.length === 0) {
      res.status(404).json({ error: 'ไม่พบไฟล์สลิปโอนเงินของออเดอร์นี้', code: 'SLIP_NOT_FOUND' });
      return;
    }

    if (isCreditWalletEnforced() && getSlipVerifyProvider() !== 'none') {
      await consumeCredits(1, 'slip_verify', orderId, actor);
      chargedCredit = true;
    }

    const verifRes = await verifyPaymentSlip({
      orderId,
      slipBuffer,
      expectedAmount: targetOrder.totalPrice,
      mockMeta: body.mockMeta,
    });

    const updated = await updateOrder(orderId, {
      paymentStatus: 'transfer',
      slipVerifiedAt: verifRes.record.verifiedAt,
      slipTransRef: verifRes.record.transRef,
      slipVerifiedAmount: verifRes.record.amount,
      slipProvider: verifRes.record.provider,
    });

    recordAudit({
      actorId: req.authUser!.id,
      actorUsername: actor,
      actorRole: req.authUser!.role,
      action: 'order.verify_slip',
      target: orderId,
      ip: req.ip,
      detail: `provider=${verifRes.record.provider}, ref=${verifRes.record.transRef}, amount=${verifRes.record.amount}`,
    });

    res.json({
      ok: true,
      verification: verifRes.record,
      order: updated.order,
      summary: updated.summary,
    });
  } catch (error) {
    if (chargedCredit) {
      await refundCredits(1, 'slip_verify_failed_refund', orderId, actor).catch(() => {});
    }
    if (error instanceof CreditWalletError) {
      res.status(error.status).json({ error: error.message, code: error.code, balance: error.balance });
      return;
    }
    if (error instanceof SlipVerifyError) {
      res.status(error.status).json({ error: error.message, code: error.code });
      return;
    }
    const message = error instanceof Error ? error.message : 'ตรวจสอบสลิปโอนเงินไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

// Phase 4: Financial Reports & Stock Ledger
appRouter.get('/api/reports/financial', requireRole('owner', 'staff'), (req, res) => {
  const from = typeof req.query.from === 'string' ? req.query.from : undefined;
  const to = typeof req.query.to === 'string' ? req.query.to : undefined;
  const { orders } = listOrders();
  res.json(getFinancialReport(orders, { from, to }));
});

appRouter.get('/api/reports/financial/csv', requireRole('owner', 'staff'), (req, res) => {
  const from = typeof req.query.from === 'string' ? req.query.from : undefined;
  const to = typeof req.query.to === 'string' ? req.query.to : undefined;
  const { orders } = listOrders();
  const report = getFinancialReport(orders, { from, to });
  const csv = financialReportToCsv(report);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="woodlaser-financial-report.csv"');
  res.send(csv);
});

appRouter.get('/api/reports/stock-ledger', requireRole('owner', 'staff'), async (req, res) => {
  try {
    const limit = Number(req.query.limit) || 100;
    const entries = await listStockLedger(limit);
    res.json({ entries });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'โหลดประวัติสต็อกไม่สำเร็จ';
    res.status(500).json({ error: message });
  }
});

// Phase 4: Ed25519 Signed License Keys & Credit Wallet
appRouter.get('/api/license/status', requireRole('owner', 'staff'), (_req, res) => {
  const cfg = getConfig();
  res.json({
    ...getLicenseStatus(),
    packageEdition: cfg.packageEdition,
    packageLockedByEnv: isPackageLockedByEnv(),
    featureFlags: cfg.featureFlags,
  });
});

appRouter.post('/api/license/activate', requireRole('owner'), async (req, res) => {
  try {
    const body = (req.body || {}) as { licenseKey?: string };
    const status = await activateLicenseKey(body.licenseKey || '');
    await initConfigFromDb();
    publishCatalogUpdated('license_activated');
    recordAudit({
      actorId: req.authUser!.id,
      actorUsername: req.authUser!.username,
      actorRole: req.authUser!.role,
      action: 'license.activate',
      target: status.payload?.licenseId,
      ip: req.ip,
      detail: `edition=${status.payload?.edition}`,
    });
    const cfg = getConfig();
    res.json({
      ok: true,
      ...status,
      packageEdition: cfg.packageEdition,
      featureFlags: cfg.featureFlags,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'เปิดใช้งาน License Key ไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.get('/api/credits', requireRole('owner', 'staff'), async (_req, res) => {
  try {
    const [balance, ledger] = await Promise.all([getCreditBalance(), listCreditLedger(50)]);
    res.json({
      balance,
      enforced: isCreditWalletEnforced(),
      ledger,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'โหลดข้อมูลเครดิตไม่สำเร็จ';
    res.status(500).json({ error: message });
  }
});

appRouter.post('/api/credits/topup', requireRole('owner'), async (req, res) => {
  try {
    const expectedSecret = (process.env.CREDIT_TOPUP_SECRET || '').trim();
    if (expectedSecret) {
      const provided = String(req.headers['x-credit-topup-secret'] || '');
      if (provided !== expectedSecret) {
        res.status(403).json({ error: 'รหัสยืนยันการเติมเครดิตไม่ถูกต้อง', code: 'FORBIDDEN' });
        return;
      }
    }
    const body = (req.body || {}) as { amount?: number; note?: string; refId?: string };
    const result = await topUpCredits(
      Number(body.amount || 0),
      req.authUser!.username,
      body.note,
      body.refId,
    );
    recordAudit({
      actorId: req.authUser!.id,
      actorUsername: req.authUser!.username,
      actorRole: req.authUser!.role,
      action: 'credits.topup',
      ip: req.ip,
      detail: `amount=${body.amount}, balance=${result.balance}`,
    });
    res.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof CreditWalletError) {
      res.status(error.status).json({ error: error.message, code: error.code, balance: error.balance });
      return;
    }
    const message = error instanceof Error ? error.message : 'เติมเครดิตไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

// Phase 5: Observability, Backups/Restore & PDPA Data Retention
appRouter.get('/api/ops/status', requireRole('owner', 'staff'), async (_req, res) => {
  try {
    const dbHealth = await getDb().healthCheck().catch(() => ({ ok: false, driver: 'sqlite' as const, target: 'unknown' }));
    const metrics = getObservabilityMetrics();
    const storage = getStorageStatus();
    const backups = listBackups();
    const lastBackupAt = getLastBackupAt();
    const pdpa = getPdpaStatus();
    const alerts = evaluateOpsAlerts({
      dbOk: dbHealth.ok,
      storageWarning: storage.warningLevel,
      error5xxCount: metrics.error5xxCount,
      lastBackupAt,
    });
    res.json({
      db: dbHealth,
      metrics,
      storage,
      backups: {
        count: backups.length,
        lastBackupAt,
      },
      pdpa,
      alerts,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ตรวจสอบสถานะระบบไม่สำเร็จ';
    res.status(500).json({ error: message });
  }
});

appRouter.get('/api/backups', requireRole('owner'), (_req, res) => {
  try {
    res.json({ backups: listBackups() });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'โหลดรายการสำรองข้อมูลไม่สำเร็จ';
    res.status(500).json({ error: message });
  }
});

appRouter.post('/api/backups', requireRole('owner'), async (req, res) => {
  try {
    const backup = await createDatabaseBackup({ prefix: 'manual', includeSqliteCopy: true });
    recordAudit({
      actorId: req.authUser!.id,
      actorUsername: req.authUser!.username,
      actorRole: req.authUser!.role,
      action: 'backup.create',
      target: backup.filename,
      ip: req.ip,
      detail: `orders=${backup.orderCount}, bytes=${backup.sizeBytes}`,
    });
    res.json({ ok: true, backup });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'สำรองข้อมูลไม่สำเร็จ';
    res.status(500).json({ error: message });
  }
});

appRouter.get('/api/backups/:filename/download', requireRole('owner'), (req, res) => {
  try {
    const filePath = getBackupFilePath(routeParam(req.params.filename));
    res.download(filePath);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่พบไฟล์สำรองข้อมูล';
    res.status(404).json({ error: message });
  }
});

appRouter.post('/api/backups/:filename/restore', requireRole('owner'), async (req, res) => {
  try {
    const filename = routeParam(req.params.filename);
    const result = await restoreDatabaseBackup(filename, async () => {
      await initLicenseFromDb();
      await initConfigFromDb();
      await initAuth();
      await reloadOrdersCacheFromDb();
      await initLaserProfilesFromDb();
      publishCatalogUpdated('backup_restored');
      publishOrdersChanged({ reason: 'backup_restored' });
    });
    recordAudit({
      actorId: req.authUser!.id,
      actorUsername: req.authUser!.username,
      actorRole: req.authUser!.role,
      action: 'backup.restore',
      target: filename,
      ip: req.ip,
      detail: `restoredOrders=${result.restoredOrders}, safety=${result.safetyBackupFilename}`,
    });
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'กู้คืนข้อมูลไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.get('/api/pdpa/status', requireRole('owner', 'staff'), (_req, res) => {
  res.json(getPdpaStatus());
});

appRouter.post('/api/pdpa/purge', requireRole('owner'), async (req, res) => {
  try {
    const body = (req.body || {}) as { retentionDays?: number; forceAllCompleted?: boolean };
    const result = await runPdpaRetentionPurge({
      retentionDays: body.retentionDays,
      forceAllCompleted: Boolean(body.forceAllCompleted),
    });
    recordAudit({
      actorId: req.authUser!.id,
      actorUsername: req.authUser!.username,
      actorRole: req.authUser!.role,
      action: 'pdpa.purge',
      ip: req.ip,
      detail: `anonymized=${result.anonymizedOrders}, deletedAssets=${result.deletedAssetFiles}`,
    });
    res.json({ ok: true, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ล้างข้อมูลตาม PDPA ไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

// QR Phone-to-Kiosk Ephemeral Photo Upload Sessions (Disk-backed + DB metadata + SSE)
appRouter.post('/api/upload-sessions', uploadSessionLimiter, async (req, res) => {
  try {
    const cfg = getConfig();
    const body = (req.body || {}) as { purpose?: UploadPurpose };
    const requestedPurpose: UploadPurpose = body?.purpose === 'slip' ? 'slip' : 'design';
    const { sessionId, expiresAt, purpose } = await createUploadSession(requestedPurpose);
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
  } catch (error) {
    const message = error instanceof Error ? error.message : 'สร้าง QR session ไม่สำเร็จ';
    res.status(500).json({ error: message });
  }
});

appRouter.get('/api/upload-sessions/:sessionId', async (req, res) => {
  const state = await getUploadSessionState(routeParam(req.params.sessionId));
  res.json(state);
});

appRouter.post('/api/upload-sessions/:sessionId/image', async (req, res) => {
  try {
    const body = req.body as { imageDataUrl?: string; kind?: UploadKind };
    const result = await submitUploadToSession(routeParam(req.params.sessionId), {
      imageDataUrl: body?.imageDataUrl || '',
      kind: body?.kind,
    });
    res.json(result);
  } catch (error) {
    sendStorageError(res, error, 'ส่งรูปไม่สำเร็จ');
  }
});

appRouter.post('/api/upload-sessions/:sessionId/ack', async (req, res) => {
  const body = req.body as { uploadId?: string };
  const result = await ackUploadSession(routeParam(req.params.sessionId), body?.uploadId);
  res.json(result);
});

appRouter.post('/api/public/orders', async (req, res) => {
  try {
    const body = (req.body || {}) as PublicCheckoutInput;
    const result = await atomicPublicCheckout(body);
    res.json(result);
  } catch (error) {
    if (error instanceof PdpaError) {
      res.status(error.status).json({ error: error.message, code: error.code });
      return;
    }
    if (error instanceof SlipVerifyError) {
      res.status(error.status).json({ error: error.message, code: error.code });
      return;
    }
    sendStorageError(res, error, 'ส่งคำสั่งทำไม่สำเร็จ');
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

async function startServer() {
  const db = await initDatabase();
  const dbHealth = await db.healthCheck();
  await initLicenseFromDb();
  await initConfigFromDb();
  await initAuditFromDb();
  const authInit = await initAuth();
  const migrationInfo = await initOrdersFromDb();
  await initLaserProfilesFromDb();
  await initUploadSessionsFromDb();
  startStorageWatchdog();
  startBackupScheduler();
  startPdpaScheduler();

  app.listen(PORT, '0.0.0.0', () => {
    const lanUrls = getLanUrls(PORT);
    const basePathSuffix = URL_BASE || '/';
    console.log(`\n  WoodLaser Studio API running at: http://localhost:${PORT}${basePathSuffix}`);
    console.log(`  Database active (${dbHealth.driver}):      ${dbHealth.target}`);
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
}

startServer().catch((err) => {
  console.error('Failed to start WoodLaser Studio server:', err);
  process.exit(1);
});
