import 'dotenv/config';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import sharp from 'sharp';
import {
  assertAssetFileSizeWithinLimit,
  estimateDataUrlBytes,
  StorageQuotaError,
} from '../storageQuota.js';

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

async function makeDeterministicNoisePng(width = 115, height = 115): Promise<{ buf: Buffer; dataUrl: string }> {
  const raw = Buffer.alloc(width * height * 3);
  let seed = 0x12345678;
  for (let i = 0; i < raw.length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    raw[i] = (seed >>> 16) & 0xff;
  }
  const buf = await sharp(raw, { raw: { width, height, channels: 3 } })
    .png({ compressionLevel: 9 })
    .toBuffer();
  return {
    buf,
    dataUrl: `data:image/png;base64,${buf.toString('base64')}`,
  };
}

describe('Phase 3 Local Storage Quota Unit Tests', () => {
  it('Estimates DataURL byte size and enforces per-asset file limit (413 ASSET_TOO_LARGE)', () => {
    const raw = Buffer.alloc(1024, 0xab);
    const dataUrl = `data:image/png;base64,${raw.toString('base64')}`;
    assert.equal(estimateDataUrlBytes(dataUrl), 1024);
    assert.equal(estimateDataUrlBytes(''), 0);

    const prevMax = process.env.MAX_ASSET_FILE_MB;
    try {
      process.env.MAX_ASSET_FILE_MB = '0.01'; // ~10 KB
      assertAssetFileSizeWithinLimit(4096, 'small');
      assert.throws(
        () => assertAssetFileSizeWithinLimit(32 * 1024, 'oversized'),
        (err: unknown) =>
          err instanceof StorageQuotaError && err.status === 413 && err.code === 'ASSET_TOO_LARGE',
      );
    } finally {
      if (prevMax === undefined) delete process.env.MAX_ASSET_FILE_MB;
      else process.env.MAX_ASSET_FILE_MB = prevMax;
    }
  });
});

describe('Phase 3 Storage Quota E2E (reject & upload-temp limit)', () => {
  let port = 0;
  let baseUrl = '';
  let tempDataDir = '';
  let serverProc: ChildProcess | null = null;
  let ownerCookie = '';

  before(async () => {
    tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wl-p3-quota-reject-'));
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
          STORAGE_DRIVER: 'local',
          COMPRESS_RAW_TO_WEBP: 'false',
          LOCAL_STORAGE_QUOTA_MB: '0.06', // ~61.4 KB hard cap
          LOCAL_STORAGE_QUOTA_POLICY: 'reject',
          MAX_UPLOAD_TEMP_MB: '0.02', // ~20.4 KB upload temp cap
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

  it('Exposes localQuota on /api/storage/status, rejects over-quota checkout with 507 without losing stock', async () => {
    const statusRes = await fetch(`${baseUrl}/api/storage/status`, {
      headers: { Cookie: ownerCookie },
    });
    assert.equal(statusRes.status, 200);
    const statusBody = (await statusRes.json()) as {
      localQuota?: { enabled: boolean; policy: string; quotaBytes: number | null };
    };
    assert.equal(statusBody.localQuota?.enabled, true);
    assert.equal(statusBody.localQuota?.policy, 'reject');
    assert.ok((statusBody.localQuota?.quotaBytes ?? 0) > 50_000);

    const catBefore = (await (await fetch(`${baseUrl}/api/public/catalog`)).json()) as {
      blankCatalog: Array<{ id: string; stock: number }>;
    };
    const heartStockBefore = catBefore.blankCatalog.find((b) => b.id === 'heart')?.stock ?? 50;

    // ~40 KB PNG fits inside 61.4 KB quota for order 1
    const { dataUrl, buf } = await makeDeterministicNoisePng(115, 115);
    assert.ok(buf.length > 30_000 && buf.length < 52_000, `Unexpected PNG size: ${buf.length}`);

    const order1Res = await fetch(`${baseUrl}/api/public/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Quota-1',
        contact: '0811111111',
        deliveryMethod: 'pickup',
        paymentStatus: 'cash',
        items: [
          {
            productCategory: 'keychain',
            shapeId: 'heart',
            woodShape: 'ทรงหัวใจ',
            hasNfc: false,
            quantity: 1,
            rawImages: [{ role: 'main', label: 'p1', dataUrl }],
          },
        ],
      }),
    });
    assert.equal(order1Res.status, 200);

    // Order 2 with another ~40 KB PNG exceeds 61.4 KB -> must fail with 507 and NOT deduct stock
    const order2Res = await fetch(`${baseUrl}/api/public/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Quota-2-Blocked',
        contact: '0822222222',
        deliveryMethod: 'pickup',
        paymentStatus: 'cash',
        items: [
          {
            productCategory: 'keychain',
            shapeId: 'heart',
            woodShape: 'ทรงหัวใจ',
            hasNfc: false,
            quantity: 1,
            rawImages: [{ role: 'main', label: 'p2', dataUrl }],
          },
        ],
      }),
    });
    assert.equal(order2Res.status, 507);
    const errBody = (await order2Res.json()) as { code?: string };
    assert.equal(errBody.code, 'STORAGE_QUOTA_EXCEEDED');

    const catAfter = (await (await fetch(`${baseUrl}/api/public/catalog`)).json()) as {
      blankCatalog: Array<{ id: string; stock: number }>;
    };
    const heartStockAfter = catAfter.blankCatalog.find((b) => b.id === 'heart')?.stock ?? 50;
    assert.equal(heartStockAfter, heartStockBefore - 1);
  });

  it('Enforces MAX_UPLOAD_TEMP_MB (507) on QR mobile upload sessions', async () => {
    const sessRes = await fetch(`${baseUrl}/api/upload-sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ purpose: 'design', kind: 'photo' }),
    });
    assert.equal(sessRes.status, 200);
    const { sessionId } = (await sessRes.json()) as { sessionId: string };

    const { dataUrl } = await makeDeterministicNoisePng(115, 115); // > 20.4 KB temp limit
    const upRes = await fetch(`${baseUrl}/api/upload-sessions/${sessionId}/image`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageDataUrl: dataUrl, kind: 'photo' }),
    });
    assert.equal(upRes.status, 507);
    const body = (await upRes.json()) as { code?: string };
    assert.equal(body.code, 'STORAGE_QUOTA_EXCEEDED');
  });
});

describe('Phase 3 Storage Quota E2E (auto-prune policy)', () => {
  let port = 0;
  let baseUrl = '';
  let tempDataDir = '';
  let serverProc: ChildProcess | null = null;
  let ownerCookie = '';

  before(async () => {
    tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wl-p3-quota-prune-'));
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
          STORAGE_DRIVER: 'local',
          COMPRESS_RAW_TO_WEBP: 'false',
          LOCAL_STORAGE_QUOTA_MB: '0.065', // ~66.5 KB cap: holds 1 order (~40 KB), triggers prune before 2nd
          LOCAL_STORAGE_QUOTA_POLICY: 'auto-prune',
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

  it('Auto-prunes completed order files when quota-limit triggers so new checkout succeeds', async () => {
    const { dataUrl } = await makeDeterministicNoisePng(115, 115);

    const order1Res = await fetch(`${baseUrl}/api/public/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Prune-First',
        contact: '0833333333',
        deliveryMethod: 'pickup',
        paymentStatus: 'cash',
        items: [
          {
            productCategory: 'keychain',
            shapeId: 'circle',
            woodShape: 'ทรงกลม',
            hasNfc: false,
            quantity: 1,
            rawImages: [{ role: 'main', label: 'p1', dataUrl }],
          },
        ],
      }),
    });
    assert.equal(order1Res.status, 200);
    const { orders: orders1 } = (await order1Res.json()) as { orders: Array<{ id: string }> };
    const order1Id = orders1[0].id;

    // Mark order 1 as done so it is eligible for auto-prune
    const patchRes = await fetch(`${baseUrl}/api/orders/${order1Id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({ status: 'done' }),
    });
    assert.equal(patchRes.status, 200);

    // Order 2 (~40 KB) pushes total > 66.5 KB -> auto-prunes order 1 and succeeds!
    const order2Res = await fetch(`${baseUrl}/api/public/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Prune-Second',
        contact: '0844444444',
        deliveryMethod: 'pickup',
        paymentStatus: 'cash',
        items: [
          {
            productCategory: 'keychain',
            shapeId: 'circle',
            woodShape: 'ทรงกลม',
            hasNfc: false,
            quantity: 1,
            rawImages: [{ role: 'main', label: 'p2', dataUrl }],
          },
        ],
      }),
    });
    assert.equal(order2Res.status, 200);

    const statusRes = await fetch(`${baseUrl}/api/storage/status`, {
      headers: { Cookie: ownerCookie },
    });
    assert.equal(statusRes.status, 200);
    const statusBody = (await statusRes.json()) as {
      lastAutoPrune?: { reason: string; cleanedOrders: number };
    };
    assert.equal(statusBody.lastAutoPrune?.reason, 'quota-limit');
    assert.ok((statusBody.lastAutoPrune?.cleanedOrders ?? 0) >= 1);
  });
});
