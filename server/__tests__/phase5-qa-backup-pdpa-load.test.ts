import 'dotenv/config';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import sharp from 'sharp';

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

async function makePngDataUrl(r = 90, g = 140, b = 210): Promise<string> {
  const buf = await sharp({
    create: { width: 24, height: 24, channels: 3, background: { r, g, b } },
  })
    .png()
    .toBuffer();
  return `data:image/png;base64,${buf.toString('base64')}`;
}

describe('Phase 5 E2E: Observability, Backup/1-Click Restore, PDPA & 50-Client Concurrency', () => {
  let port = 0;
  let baseUrl = '';
  let tempDataDir = '';
  let serverProc: ChildProcess | null = null;
  let ownerCookie = '';

  before(async () => {
    tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wl-p5-ops-'));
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
          PDPA_ENFORCE_CONSENT_API: 'true',
          PDPA_RETENTION_DAYS: '30',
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

  it('Enforces PDPA consent on checkout and anonymizes PII + removes raw/slip files on PDPA purge while keeping financial totals', async () => {
    const imgUrl = await makePngDataUrl(210, 60, 40);
    const slipUrl = await makePngDataUrl(40, 200, 120);

    // Checkout without PDPA consent -> 400 PDPA_CONSENT_REQUIRED
    const deniedRes = await fetch(`${baseUrl}/api/public/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'NoConsent User',
        contact: '0811111111',
        deliveryMethod: 'pickup',
        paymentStatus: 'cash',
        items: [{ productCategory: 'keychain', shapeId: 'oval', hasNfc: false, quantity: 1 }],
      }),
    });
    assert.equal(deniedRes.status, 400);
    assert.equal(((await deniedRes.json()) as { code?: string }).code, 'PDPA_CONSENT_REQUIRED');

    // Checkout WITH PDPA consent + PII + raw + slip
    const okRes = await fetch(`${baseUrl}/api/public/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Somying SecretName',
        contact: '0899887766',
        deliveryMethod: 'shipping',
        shippingAddress: '123 Secret Road Bangkok',
        paymentStatus: 'transfer',
        paymentSlipDataUrl: slipUrl,
        notes: 'Deliver privately',
        pdpaConsentAccepted: true,
        items: [
          {
            productCategory: 'keychain',
            shapeId: 'oval',
            hasNfc: false,
            quantity: 1,
            rawImages: [{ role: 'main', label: 'face', dataUrl: imgUrl }],
          },
        ],
      }),
    });
    assert.equal(okRes.status, 200);
    const created = (await okRes.json()) as { orders: Array<{ id: string }> };
    const orderId = created.orders[0].id;

    // Mark order done so it is eligible for PDPA purge
    const patchRes = await fetch(`${baseUrl}/api/orders/${orderId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({ status: 'done' }),
    });
    assert.equal(patchRes.status, 200);

    const purgeRes = await fetch(`${baseUrl}/api/pdpa/purge`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({ forceAllCompleted: true }),
    });
    assert.equal(purgeRes.status, 200);
    const purgeBody = (await purgeRes.json()) as { ok: boolean; anonymizedOrders: number };
    assert.equal(purgeBody.ok, true);
    assert.ok(purgeBody.anonymizedOrders >= 1);

    const ordersList = (await (
      await fetch(`${baseUrl}/api/orders`, { headers: { Cookie: ownerCookie } })
    ).json()) as {
      orders: Array<{
        id: string;
        customerName: string;
        contact: string;
        shippingAddress?: string;
        hasPaymentSlip?: boolean;
        pdpaAnonymizedAt?: string;
        totalPrice: number;
      }>;
    };
    const scrubbed = ordersList.orders.find((o) => o.id === orderId)!;
    assert.equal(scrubbed.customerName, 'ลูกค้า (ลบข้อมูลตาม PDPA)');
    assert.equal(scrubbed.contact, '');
    assert.equal(scrubbed.shippingAddress, '');
    assert.equal(scrubbed.hasPaymentSlip, false);
    assert.ok(scrubbed.pdpaAnonymizedAt);
    assert.ok(scrubbed.totalPrice > 0);
  });

  it('Creates verified gzip backup, downloads it, and executes 1-click restore after destructive changes', async () => {
    const reqIdRes = await fetch(`${baseUrl}/api/public/catalog`);
    assert.ok(reqIdRes.headers.get('x-request-id'));

    // Mutate shopName & create an order before snapshot
    await fetch(`${baseUrl}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({ shopName: 'BeforeBackupShop' }),
    });

    const preOrderRes = await fetch(`${baseUrl}/api/public/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Snapshot Customer',
        deliveryMethod: 'pickup',
        paymentStatus: 'cash',
        pdpaConsentAccepted: true,
        items: [{ productCategory: 'keychain', shapeId: 'oval', hasNfc: false, quantity: 1 }],
      }),
    });
    assert.equal(preOrderRes.status, 200);
    const preOrderId = ((await preOrderRes.json()) as { orders: Array<{ id: string }> }).orders[0].id;

    // Create backup
    const bkpRes = await fetch(`${baseUrl}/api/backups`, {
      method: 'POST',
      headers: { Cookie: ownerCookie },
    });
    assert.equal(bkpRes.status, 200);
    const { backup } = (await bkpRes.json()) as {
      backup: { filename: string; sizeBytes: number; sha256: string };
    };
    assert.ok(backup.filename.endsWith('.json.gz'));
    assert.ok(backup.sizeBytes > 100);
    assert.equal(backup.sha256.length, 64);

    // Download backup works
    const dlRes = await fetch(`${baseUrl}/api/backups/${encodeURIComponent(backup.filename)}/download`, {
      headers: { Cookie: ownerCookie },
    });
    assert.equal(dlRes.status, 200);

    // Simulate destructive edits: delete preOrder and rename shop
    await fetch(`${baseUrl}/api/orders/${preOrderId}`, {
      method: 'DELETE',
      headers: { Cookie: ownerCookie },
    });
    await fetch(`${baseUrl}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({ shopName: 'BrokenAfterDisaster' }),
    });

    // Execute 1-click restore
    const restoreRes = await fetch(
      `${baseUrl}/api/backups/${encodeURIComponent(backup.filename)}/restore`,
      {
        method: 'POST',
        headers: { Cookie: ownerCookie },
      },
    );
    assert.equal(restoreRes.status, 200);
    const restoreBody = (await restoreRes.json()) as { ok: boolean; safetyBackupFilename: string };
    assert.equal(restoreBody.ok, true);
    assert.ok(restoreBody.safetyBackupFilename.startsWith('pre-restore-'));

    // Verify shopName AND deleted order are restored cleanly
    const catAfter = (await (await fetch(`${baseUrl}/api/public/catalog`)).json()) as {
      shopName: string;
    };
    assert.equal(catAfter.shopName, 'BeforeBackupShop');

    const ordersAfter = (await (
      await fetch(`${baseUrl}/api/orders`, { headers: { Cookie: ownerCookie } })
    ).json()) as { orders: Array<{ id: string }> };
    assert.ok(ordersAfter.orders.some((o) => o.id === preOrderId));
  });

  it('Handles 50+ concurrent storefront reads and 40 concurrent checkouts without 5xx errors or overselling', async () => {
    const settingsRes = await fetch(`${baseUrl}/api/settings`, {
      headers: { Cookie: ownerCookie },
    });
    const { settings } = (await settingsRes.json()) as {
      settings: { blankCatalog: Array<Record<string, unknown> & { id: string }> };
    };
    const updatedCatalog = settings.blankCatalog.map((b) => {
      if (b.id === 'heart' || b.id === 'rounded-rect') {
        return { ...b, enabled: true, stock: 15 };
      }
      return b;
    });
    await fetch(`${baseUrl}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({ blankCatalog: updatedCatalog }),
    });

    // 50 concurrent read requests + 5 QR sessions + 40 concurrent checkouts
    const readTasks = Array.from({ length: 50 }, (_, idx) =>
      fetch(`${baseUrl}${idx % 2 === 0 ? '/api/public/catalog' : '/api/public/queue'}`),
    );
    const qrTasks = Array.from({ length: 5 }, () =>
      fetch(`${baseUrl}/api/upload-sessions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ purpose: 'design' }),
      }),
    );
    const checkoutTasks = Array.from({ length: 40 }, (_, i) => {
      const shapeId = i < 20 ? 'heart' : 'rounded-rect';
      return fetch(`${baseUrl}/api/public/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: `LoadUser-${i + 1}`,
          deliveryMethod: 'pickup',
          paymentStatus: 'cash',
          pdpaConsentAccepted: true,
          items: [{ productCategory: 'keychain', shapeId, hasNfc: false, quantity: 1 }],
        }),
      });
    });

    const [readResponses, qrResponses, checkoutResponses] = await Promise.all([
      Promise.all(readTasks),
      Promise.all(qrTasks),
      Promise.all(checkoutTasks),
    ]);

    for (const r of [...readResponses, ...qrResponses]) {
      assert.equal(r.status, 200);
    }

    let heartOk = 0;
    let rectOk = 0;
    const queueNos = new Set<string>();

    for (let i = 0; i < checkoutResponses.length; i++) {
      const r = checkoutResponses[i];
      assert.ok(r.status < 500, `Unexpected 5xx status ${r.status}`);
      if (r.status === 200) {
        const body = (await r.json()) as { orders: Array<{ queueNo: string }> };
        queueNos.add(body.orders[0].queueNo);
        if (i < 20) heartOk += 1;
        else rectOk += 1;
      }
    }

    assert.equal(heartOk, 15, `Expected 15 heart orders, got ${heartOk}`);
    assert.equal(rectOk, 15, `Expected 15 rounded-rect orders, got ${rectOk}`);
    assert.equal(queueNos.size, 30, 'All 30 queue numbers must be strictly unique');

    const opsRes = await fetch(`${baseUrl}/api/ops/status`, {
      headers: { Cookie: ownerCookie },
    });
    assert.equal(opsRes.status, 200);
    const ops = (await opsRes.json()) as {
      db: { ok: boolean };
      metrics: { totalRequests: number; error5xxCount: number };
    };
    assert.equal(ops.db.ok, true);
    assert.equal(ops.metrics.error5xxCount, 0);
    assert.ok(ops.metrics.totalRequests >= 95);
  });
});
