import express from 'express';
import cors from 'cors';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import {
  decrementStockOnOrder,
  getConfig,
  getFullSettingsExport,
  getPublicSettings,
  saveSettings,
  type SettingsUpdatePayload,
} from './config.js';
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
app.use(cors());
app.use(express.json({ limit: '50mb' }));

app.get('/healthz', (_req, res) => {
  res.json({
    ok: true,
    port: PORT,
    urlBase: URL_BASE,
  });
});

const appRouter = express.Router();

appRouter.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    port: PORT,
    urlBase: URL_BASE,
    lanUrls: getLanUrls(PORT),
  });
});

appRouter.get('/api/styles', (_req, res) => {
  const settings = getPublicSettings();
  const styles = STYLE_PRESETS.map((preset) => ({
    ...preset,
    activePrompt: settings.customPrompts[preset.id]?.trim() || preset.defaultPrompt,
  }));
  res.json({ styles });
});

appRouter.get('/api/settings', (_req, res) => {
  res.json({ settings: getPublicSettings() });
});

appRouter.get('/api/settings/export', (_req, res) => {
  res.json(getFullSettingsExport());
});

appRouter.post('/api/settings', async (req, res) => {
  try {
    const body = req.body as SettingsUpdatePayload;
    const updated = saveSettings(body);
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

appRouter.post('/api/settings/push-sheet', async (_req, res) => {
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

appRouter.post('/api/settings/pull-sheet', async (_req, res) => {
  try {
    const result = await pullSettingsFromGoogleSheet();
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ดึงการตั้งค่าจาก Google Sheet ไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.post('/api/settings/test', async (_req, res) => {
  try {
    const result = await testApiConnection();
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ทดสอบการเชื่อมต่อไม่สำเร็จ';
    res.status(400).json({ ok: false, error: message });
  }
});

appRouter.post('/api/ai/convert', async (req, res) => {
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

    const result = await generateLineArt({
      imageDataUrl,
      styleId: styleId || 'cute-doodle',
      extraHint,
    });
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'แปลงภาพด้วย AI ไม่สำเร็จ';
    res.status(500).json({ error: message });
  }
});

appRouter.post('/api/export/svg', async (req, res) => {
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

appRouter.get('/api/admin/back-logo', (_req, res) => {
  try {
    res.json({ config: getBackLogoConfig() });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'โหลดการตั้งค่าโลโก้ด้านหลังไม่สำเร็จ';
    res.status(500).json({ error: message });
  }
});

appRouter.post('/api/admin/back-logo', (req, res) => {
  try {
    const body = req.body as Partial<BackLogoConfig>;
    const config = saveBackLogoConfig(body || {});
    res.json({ ok: true, config });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'บันทึกโลโก้ด้านหลังไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.post('/api/export/back-logo-sheet-svg', async (req, res) => {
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

appRouter.post('/api/banners/save', (req, res) => {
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
appRouter.get('/api/orders', (_req, res) => {
  res.json(listOrders());
});

appRouter.post('/api/orders', async (req, res) => {
  try {
    const body = req.body as CreateOrderInput;
    const result = await createOrder(body);
    res.json(result);
  } catch (error) {
    const message = formatStorageAwareError(error, 'บันทึกออเดอร์ไม่สำเร็จ');
    res.status(400).json({ error: message });
  }
});

appRouter.post('/api/orders/batch', async (req, res) => {
  try {
    const body = (req.body || {}) as { items?: CreateOrderInput[] };
    const result = await createOrdersBatch(body.items || []);
    res.json(result);
  } catch (error) {
    const message = formatStorageAwareError(error, 'บันทึกหลายรายการไม่สำเร็จ');
    res.status(400).json({ error: message });
  }
});

appRouter.patch('/api/orders/:id', async (req, res) => {
  try {
    const result = await updateOrder(req.params.id, req.body);
    res.json(result);
  } catch (error) {
    const message = formatStorageAwareError(error, 'อัปเดตออเดอร์ไม่สำเร็จ');
    res.status(400).json({ error: message });
  }
});

appRouter.delete('/api/orders/:id', async (req, res) => {
  try {
    const result = await deleteOrder(req.params.id);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ลบออเดอร์ไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.post('/api/orders/sync-sheet', async (_req, res) => {
  try {
    const result = await syncAllOrdersToSheet();
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ซิงค์ Google Sheets ไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.post('/api/orders/test-sheet', async (req, res) => {
  try {
    const body = req.body as { webhookUrl?: string };
    const result = await testSheetWebhook(body?.webhookUrl);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ทดสอบเชื่อมต่อ Google Sheets ไม่สำเร็จ';
    res.status(400).json({ ok: false, error: message });
  }
});

appRouter.post('/api/orders/test-drive', async (req, res) => {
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

appRouter.get('/api/storage/status', (_req, res) => {
  try {
    res.json(getStorageStatus());
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ตรวจสอบพื้นที่เก็บข้อมูลไม่สำเร็จ';
    res.status(500).json({ error: message });
  }
});

appRouter.post('/api/storage/cleanup', async (req, res) => {
  try {
    const body = (req.body || {}) as CleanupOrderFilesOptions;
    const result = await cleanupOrderFiles(body);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ล้างไฟล์รูปออเดอร์ไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.get('/api/orders/export-csv', (_req, res) => {
  const csv = ordersToCsv();
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="woodlaser-orders.csv"');
  res.send(csv);
});

appRouter.get('/api/orders/:id/design', async (req, res) => {
  try {
    const design = await getOrderDesignJsonWithDriveFallback(req.params.id);
    res.json({ design });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่พบไฟล์ออกแบบ';
    res.status(404).json({ error: message });
  }
});

appRouter.get('/api/orders/:id/svg', async (req, res) => {
  try {
    const { path: svgPath, filename } = await getOrderSvgFileWithDriveFallback(req.params.id);
    res.download(svgPath, filename);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่พบไฟล์ SVG';
    res.status(404).json({ error: message });
  }
});

appRouter.get('/api/orders/:id/mockup', async (req, res) => {
  try {
    const mockupPath = await getOrderMockupFileWithDriveFallback(req.params.id);
    res.sendFile(mockupPath);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่พบภาพพรีวิว';
    res.status(404).json({ error: message });
  }
});

appRouter.get('/api/orders/:id/thumb', (req, res) => {
  try {
    const thumbPath = getOrderThumbFile(req.params.id);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(thumbPath);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่พบภาพตัวอย่าง';
    res.status(404).json({ error: message });
  }
});

appRouter.get('/api/orders/:id/laser-bw', async (req, res) => {
  try {
    const bwPath = await getOrderLaserBwFileWithDriveFallback(req.params.id);
    res.sendFile(bwPath);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่พบภาพลายเส้นสำหรับยิงเลเซอร์';
    res.status(404).json({ error: message });
  }
});

appRouter.get('/api/orders/:id/slip', async (req, res) => {
  try {
    const slipPath = await getOrderPaymentSlipFileWithDriveFallback(req.params.id);
    res.sendFile(slipPath);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่พบสลิปโอนเงิน';
    res.status(404).json({ error: message });
  }
});

// Multi-design variants per order (late designing & quantity > 1 variations)
appRouter.post('/api/orders/:id/designs', async (req, res) => {
  try {
    const body = req.body as SaveOrderDesignInput;
    const result = await saveOrderDesign(req.params.id, body);
    res.json(result);
  } catch (error) {
    const message = formatStorageAwareError(error, 'บันทึกแบบลงออเดอร์ไม่สำเร็จ');
    res.status(400).json({ error: message });
  }
});

appRouter.put('/api/orders/:id/designs/:designId', async (req, res) => {
  try {
    const body = (req.body || {}) as SaveOrderDesignInput;
    const result = await saveOrderDesign(req.params.id, {
      ...body,
      designId: req.params.designId,
    });
    res.json(result);
  } catch (error) {
    const message = formatStorageAwareError(error, 'อัปเดตแบบออกแบบไม่สำเร็จ');
    res.status(400).json({ error: message });
  }
});

appRouter.patch('/api/orders/:id/designs/:designId', async (req, res) => {
  try {
    const body = (req.body || {}) as { label?: string; copies?: number };
    const result = await updateOrderDesignMeta(req.params.id, req.params.designId, body);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'แก้ไขข้อมูลแบบไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.delete('/api/orders/:id/designs/:designId', async (req, res) => {
  try {
    const result = await deleteOrderDesign(req.params.id, req.params.designId);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ลบแบบออกแบบไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.get('/api/orders/:id/designs/:designId/design', async (req, res) => {
  try {
    const design = await getOrderDesignJsonWithDriveFallback(req.params.id, req.params.designId);
    res.json({ design });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่พบไฟล์ออกแบบ';
    res.status(404).json({ error: message });
  }
});

appRouter.get('/api/orders/:id/designs/:designId/svg', async (req, res) => {
  try {
    const { path: svgPath, filename } = await getOrderSvgFileWithDriveFallback(req.params.id, req.params.designId);
    res.download(svgPath, filename);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่พบไฟล์ SVG';
    res.status(404).json({ error: message });
  }
});

appRouter.get('/api/orders/:id/designs/:designId/mockup', async (req, res) => {
  try {
    const mockupPath = await getOrderMockupFileWithDriveFallback(req.params.id, req.params.designId);
    res.sendFile(mockupPath);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่พบภาพพรีวิว';
    res.status(404).json({ error: message });
  }
});

appRouter.get('/api/orders/:id/designs/:designId/thumb', (req, res) => {
  try {
    const thumbPath = getOrderThumbFile(req.params.id, req.params.designId);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(thumbPath);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่พบภาพตัวอย่าง';
    res.status(404).json({ error: message });
  }
});

appRouter.get('/api/orders/:id/designs/:designId/laser-bw', async (req, res) => {
  try {
    const bwPath = await getOrderLaserBwFileWithDriveFallback(req.params.id, req.params.designId);
    res.sendFile(bwPath);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ไม่พบภาพลายเส้นสำหรับยิงเลเซอร์';
    res.status(404).json({ error: message });
  }
});

appRouter.get('/api/jig/drive-files', async (_req, res) => {
  try {
    const result = await listDriveOrderFilesForJig();
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ดึงรายการไฟล์ Google Drive ไม่สำเร็จ';
    res.status(400).json({ error: message });
  }
});

appRouter.post('/api/jig/drive-fetch', async (req, res) => {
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
appRouter.get('/api/public/catalog', (_req, res) => {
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
    lanUrls: getLanUrls(PORT),
    styles: STYLE_PRESETS.map((s) => ({
      id: s.id,
      name: s.name,
      badge: s.badge,
      description: s.description,
    })),
  });
});

// QR Phone-to-Kiosk Ephemeral Photo Upload Sessions
appRouter.post('/api/upload-sessions', (req, res) => {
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

const migrationInfo = initOrdersStorage();
startStorageWatchdog();

app.listen(PORT, '0.0.0.0', () => {
  const lanUrls = getLanUrls(PORT);
  const basePathSuffix = URL_BASE || '/';
  console.log(`\n  WoodLaser Studio API running at: http://localhost:${PORT}${basePathSuffix}`);
  console.log(
    `  Orders storage ready:           ${migrationInfo.orderCount} orders (migrated ${migrationInfo.migratedThumbnails} thumbs, deduped ${migrationInfo.deduplicatedOrders} legacy dirs)`,
  );
  if (URL_BASE) {
    console.log(`  URL_BASE active:                ${URL_BASE}`);
  }
  for (const url of lanUrls) {
    console.log(`  Booth Tablet / LAN URL:         ${url}${URL_BASE}`);
  }
  console.log('');
});
