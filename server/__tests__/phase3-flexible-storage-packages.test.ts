import 'dotenv/config';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import sharp from 'sharp';
import { buildS3SignedRequest, optimizeAssetBuffer } from '../storageAdapter.js';

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close();
        reject(new Error('Failed to bind free port'));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForHealth(baseUrl: string, timeoutMs = 15_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/healthz`);
      if (res.ok) return;
    } catch {
      // retry until server listens
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Server did not become healthy within ${timeoutMs}ms`);
}

function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie') || '';
  const match = setCookie.match(/wl_session=([^;]+)/);
  assert.ok(match && match[1], `Expected wl_session cookie, got: ${setCookie}`);
  return `wl_session=${match[1]}`;
}

async function makeRealPngDataUrl(r = 200, g = 100, b = 50): Promise<{ buf: Buffer; dataUrl: string }> {
  const buf = await sharp({
    create: {
      width: 32,
      height: 32,
      channels: 3,
      background: { r, g, b },
    },
  })
    .png()
    .toBuffer();
  return {
    buf,
    dataUrl: `data:image/png;base64,${buf.toString('base64')}`,
  };
}

describe('Phase 3 Storage & SigV4 Unit Tests', () => {
  it('Signs S3/R2 PUT requests with AWS4-HMAC-SHA256', () => {
    const body = Buffer.from('hello-s3');
    const signed = buildS3SignedRequest({
      method: 'PUT',
      endpoint: 'https://r2.example.com',
      bucket: 'woodlaser-bucket',
      region: 'auto',
      accessKeyId: 'AKIAEXAMPLE',
      secretAccessKey: 'secret-key-example',
      key: 'orders/Q-001/raw_main.webp',
      body,
      contentType: 'image/webp',
      now: new Date('2026-12-04T00:00:00.000Z'),
    });

    assert.equal(signed.url, 'https://r2.example.com/woodlaser-bucket/orders/Q-001/raw_main.webp');
    assert.ok(signed.headers.Authorization.startsWith('AWS4-HMAC-SHA256 Credential=AKIAEXAMPLE/20261204/auto/s3/aws4_request,'));
    assert.equal(signed.headers['x-amz-date'], '20261204T000000Z');
    assert.equal(signed.headers['x-amz-content-sha256']?.length, 64);
  });

  it('Compresses raw_main & slip to WebP while keeping laser_bw lossless PNG', async () => {
    const { buf } = await makeRealPngDataUrl();

    const rawOpt = await optimizeAssetBuffer('raw_main', buf, 'image/png');
    assert.equal(rawOpt.mimeType, 'image/webp');
    assert.equal(rawOpt.ext, 'webp');
    assert.equal(rawOpt.optimized, true);

    const slipOpt = await optimizeAssetBuffer('slip', buf, 'image/png');
    assert.equal(slipOpt.mimeType, 'image/webp');
    assert.equal(slipOpt.ext, 'webp');
    assert.equal(slipOpt.optimized, true);

    const bwOpt = await optimizeAssetBuffer('laser_bw', buf, 'image/png');
    assert.equal(bwOpt.mimeType, 'image/png');
    assert.equal(bwOpt.ext, 'png');
    assert.equal(bwOpt.optimized, false);
    assert.equal(Buffer.compare(bwOpt.buffer, buf), 0);
  });
});

describe('Phase 3 E2E Suite A: APP_PACKAGE=starter Feature Gates', () => {
  let port = 0;
  let baseUrl = '';
  let tempDataDir = '';
  let serverProc: ChildProcess | null = null;
  let ownerCookie = '';

  before(async () => {
    tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wl-p3-starter-'));
    port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    serverProc = spawn(
      process.execPath,
      ['--import', 'tsx', 'server/index.ts', '--port', String(port)],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          DATA_DIR: tempDataDir,
          DB_DRIVER: 'sqlite',
          APP_PACKAGE: 'starter',
          ADMIN_INIT_USER: 'owner',
          ADMIN_INIT_PASSWORD: 'ownerpass123',
          NODE_ENV: 'test',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    await waitForHealth(baseUrl);

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'owner', password: 'ownerpass123' }),
    });
    assert.equal(loginRes.status, 200);
    ownerCookie = extractSessionCookie(loginRes);
  });

  after(async () => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 300));
    }
    if (tempDataDir) {
      fs.rmSync(tempDataDir, { recursive: true, force: true });
    }
  });

  it('Exposes starter featureFlags and returns 403 FEATURE_DISABLED on gated routes', async () => {
    const catRes = await fetch(`${baseUrl}/api/public/catalog`);
    assert.equal(catRes.status, 200);
    const catalog = (await catRes.json()) as {
      packageEdition: string;
      featureFlags: Record<string, boolean>;
    };
    assert.equal(catalog.packageEdition, 'starter');
    assert.equal(catalog.featureFlags.aiLineArt, false);
    assert.equal(catalog.featureFlags.backLogo, false);
    assert.equal(catalog.featureFlags.laserJig, false);
    assert.equal(catalog.featureFlags.googleSheetsSync, false);

    const aiRes = await fetch(`${baseUrl}/api/ai/convert`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({ imageDataUrl: 'data:image/png;base64,AAAA' }),
    });
    assert.equal(aiRes.status, 403);
    const aiBody = (await aiRes.json()) as { code?: string };
    assert.equal(aiBody.code, 'FEATURE_DISABLED');

    const backRes = await fetch(`${baseUrl}/api/admin/back-logo`, {
      headers: { Cookie: ownerCookie },
    });
    assert.equal(backRes.status, 403);
    assert.equal(((await backRes.json()) as { code?: string }).code, 'FEATURE_DISABLED');

    const jigRes = await fetch(`${baseUrl}/api/jig/drive-files`, {
      headers: { Cookie: ownerCookie },
    });
    assert.equal(jigRes.status, 403);
    assert.equal(((await jigRes.json()) as { code?: string }).code, 'FEATURE_DISABLED');

    const sheetRes = await fetch(`${baseUrl}/api/orders/sync-sheet`, {
      method: 'POST',
      headers: { Cookie: ownerCookie },
    });
    assert.equal(sheetRes.status, 403);
    assert.equal(((await sheetRes.json()) as { code?: string }).code, 'FEATURE_DISABLED');
  });
});

describe('Phase 3 E2E Suite B: Dynamic Catalog, Add-ons, WebP Assets, Volume Discounts & Restart Persistence', () => {
  let port = 0;
  let baseUrl = '';
  let tempDataDir = '';
  let serverProc: ChildProcess | null = null;
  let ownerCookie = '';
  let createdOrderId = '';

  async function spawnEnterpriseServer(targetPort: number) {
    const proc = spawn(
      process.execPath,
      ['--import', 'tsx', 'server/index.ts', '--port', String(targetPort)],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          DATA_DIR: tempDataDir,
          DB_DRIVER: 'sqlite',
          APP_PACKAGE: 'enterprise',
          STORAGE_DRIVER: 'local',
          ADMIN_INIT_USER: 'owner',
          ADMIN_INIT_PASSWORD: 'ownerpass123',
          NODE_ENV: 'test',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    await waitForHealth(`http://127.0.0.1:${targetPort}`);
    return proc;
  }

  before(async () => {
    tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wl-p3-ent-'));
    port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    serverProc = await spawnEnterpriseServer(port);

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'owner', password: 'ownerpass123' }),
    });
    assert.equal(loginRes.status, 200);
    ownerCookie = extractSessionCookie(loginRes);
  });

  after(async () => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 300));
    }
    if (tempDataDir) {
      fs.rmSync(tempDataDir, { recursive: true, force: true });
    }
  });

  it('Configures custom blank shape, custom add-on, volume discount & branding and exposes them on catalog', async () => {
    const settingsRes = await fetch(`${baseUrl}/api/settings`, {
      headers: { Cookie: ownerCookie },
    });
    assert.equal(settingsRes.status, 200);
    const { settings } = (await settingsRes.json()) as {
      settings: { blankCatalog: Array<Record<string, unknown>> };
    };

    const customBlank = {
      id: 'custom-dogtag',
      category: 'keychain',
      label: 'DogTag อะคริลิกดำ',
      enabled: true,
      baseShape: 'rounded-rect',
      materialTone: 'acrylic-black',
      widthMm: 35,
      heightMm: 55,
      cornerRadiusMm: 6,
      innerCircleDiameterMm: 0,
      showHole: true,
      stock: 5,
      priceOverride: 120,
      costOverride: 30,
    };

    const updateRes = await fetch(`${baseUrl}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({
        blankCatalog: [...settings.blankCatalog, customBlank],
        customAddons: [
          {
            id: 'gift-box',
            label: 'กล่องของขวัญ',
            price: 35,
            cost: 12,
            stock: 2,
            enabled: true,
            appliesTo: 'all',
          },
        ],
        volumeDiscounts: [
          { minQty: 2, discountPercent: 10, label: 'ลด 10% เมื่อสั่ง 2 ชิ้นขึ้นไป' },
        ],
        branding: {
          appTitle: 'CraftBox Pro',
          primaryColor: '#1d4ed8',
          accentColor: '#2563eb',
          footerText: 'Powered by CraftBox',
          hidePoweredBy: true,
        },
      }),
    });
    assert.equal(updateRes.status, 200);

    const catRes = await fetch(`${baseUrl}/api/public/catalog`);
    assert.equal(catRes.status, 200);
    const cat = (await catRes.json()) as {
      blankCatalog: Array<{ id: string; priceOverride: number | null; stock: number }>;
      customAddons: Array<{ id: string; stock: number }>;
      volumeDiscounts: Array<{ minQty: number; discountPercent: number }>;
      branding: { appTitle: string };
    };
    assert.ok(cat.blankCatalog.some((b) => b.id === 'custom-dogtag' && b.priceOverride === 120));
    assert.ok(cat.customAddons.some((a) => a.id === 'gift-box' && a.stock === 2));
    assert.equal(cat.volumeDiscounts[0]?.discountPercent, 10);
    assert.equal(cat.branding.appTitle, 'CraftBox Pro');
  });

  it('Enforces atomic add-on stock on concurrent checkouts and compresses raw/slip images to WebP in order_assets', async () => {
    const { dataUrl: pngUrl } = await makeRealPngDataUrl(220, 80, 60);
    const { dataUrl: slipUrl } = await makeRealPngDataUrl(40, 180, 120);

    const requests = Array.from({ length: 4 }, (_, i) =>
      fetch(`${baseUrl}/api/public/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: `Buyer-${i + 1}`,
          contact: '0812345678',
          deliveryMethod: 'pickup',
          paymentStatus: 'transfer',
          paymentSlipDataUrl: slipUrl,
          items: [
            {
              productCategory: 'keychain',
              shapeId: 'custom-dogtag',
              woodShape: 'DogTag อะคริลิกดำ',
              hasNfc: false,
              selectedAddonIds: ['gift-box'],
              quantity: 1,
              rawImages: [{ role: 'main', label: 'portrait', dataUrl: pngUrl }],
            },
          ],
        }),
      }),
    );

    const responses = await Promise.all(requests);
    const succeeded: Array<{ orders: Array<{ id: string; unitPrice: number }> }> = [];
    const failed: number[] = [];

    for (const r of responses) {
      if (r.status === 200) {
        succeeded.push((await r.json()) as { orders: Array<{ id: string; unitPrice: number }> });
      } else {
        failed.push(r.status);
      }
    }

    assert.equal(succeeded.length, 2, `Expected 2 successes, got ${succeeded.length}`);
    assert.equal(failed.length, 2, `Expected 2 failures, got ${failed.length}`);
    assert.equal(succeeded[0].orders[0].unitPrice, 155);
    createdOrderId = succeeded[0].orders[0].id;

    const catAfterRes = await fetch(`${baseUrl}/api/public/catalog`);
    const catAfter = (await catAfterRes.json()) as {
      blankCatalog: Array<{ id: string; stock: number }>;
      customAddons: Array<{ id: string; stock: number }>;
    };
    const dogtag = catAfter.blankCatalog.find((b) => b.id === 'custom-dogtag');
    const giftBox = catAfter.customAddons.find((a) => a.id === 'gift-box');
    assert.equal(dogtag?.stock, 3);
    assert.equal(giftBox?.stock, 0);

    const assetsRes = await fetch(`${baseUrl}/api/orders/${createdOrderId}/assets`, {
      headers: { Cookie: ownerCookie },
    });
    assert.equal(assetsRes.status, 200);
    const { assets } = (await assetsRes.json()) as {
      assets: Array<{ assetKind: string; mimeType: string; sha256: string; expiresAt: string | null }>;
    };
    const rawMain = assets.find((a) => a.assetKind === 'raw_main');
    const slipAsset = assets.find((a) => a.assetKind === 'slip');
    assert.ok(rawMain, 'Expected raw_main asset record');
    assert.ok(slipAsset, 'Expected slip asset record');
    assert.equal(rawMain.mimeType, 'image/webp');
    assert.equal(slipAsset.mimeType, 'image/webp');
    assert.ok(rawMain.sha256.length >= 16);
    assert.ok(rawMain.expiresAt !== null);

    const storageRes = await fetch(`${baseUrl}/api/storage/status`, {
      headers: { Cookie: ownerCookie },
    });
    assert.equal(storageRes.status, 200);
    const storageBody = (await storageRes.json()) as {
      assets?: { storageDriver: string; assetCount: number };
    };
    assert.equal(storageBody.assets?.storageDriver, 'local');
    assert.ok((storageBody.assets?.assetCount ?? 0) >= 2);
  });

  it('Applies server-authoritative volume discount for multi-unit orders', async () => {
    const res = await fetch(`${baseUrl}/api/public/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Bulk-Buyer',
        contact: '0899998888',
        deliveryMethod: 'pickup',
        paymentStatus: 'cash',
        items: [
          {
            productCategory: 'keychain',
            shapeId: 'custom-dogtag',
            woodShape: 'DogTag อะคริลิกดำ',
            hasNfc: false,
            quantity: 2,
          },
        ],
      }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      orders: Array<{ unitPrice: number; totalPrice: number; discountAmount?: number }>;
    };
    assert.equal(body.orders[0].unitPrice, 120);
    assert.equal(body.orders[0].discountAmount, 24);
    assert.equal(body.orders[0].totalPrice, 216);
  });

  it('Persists custom catalog, add-ons, branding, and order_assets across server restart', async () => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 350));
    }

    port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    serverProc = await spawnEnterpriseServer(port);

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'owner', password: 'ownerpass123' }),
    });
    assert.equal(loginRes.status, 200);
    ownerCookie = extractSessionCookie(loginRes);

    const catRes = await fetch(`${baseUrl}/api/public/catalog`);
    assert.equal(catRes.status, 200);
    const cat = (await catRes.json()) as {
      blankCatalog: Array<{ id: string; stock: number }>;
      customAddons: Array<{ id: string; stock: number }>;
      volumeDiscounts: Array<{ minQty: number; discountPercent: number }>;
      branding: { appTitle: string };
    };
    assert.equal(cat.branding.appTitle, 'CraftBox Pro');
    assert.equal(cat.volumeDiscounts[0]?.discountPercent, 10);
    assert.equal(cat.blankCatalog.find((b) => b.id === 'custom-dogtag')?.stock, 1);
    assert.equal(cat.customAddons.find((a) => a.id === 'gift-box')?.stock, 0);

    const assetsRes = await fetch(`${baseUrl}/api/orders/${createdOrderId}/assets`, {
      headers: { Cookie: ownerCookie },
    });
    assert.equal(assetsRes.status, 200);
    const { assets } = (await assetsRes.json()) as { assets: Array<{ assetKind: string }> };
    assert.ok(assets.some((a) => a.assetKind === 'raw_main'));
  });
});
