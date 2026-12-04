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
  generateLicenseKeyPair,
  signLicensePayload,
  verifyLicenseKey,
} from '../licenseService.js';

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

async function makePngDataUrl(r = 120, g = 180, b = 90): Promise<string> {
  const buf = await sharp({
    create: { width: 24, height: 24, channels: 3, background: { r, g, b } },
  })
    .png()
    .toBuffer();
  return `data:image/png;base64,${buf.toString('base64')}`;
}

async function subscribeQueueSse(url: string): Promise<{
  waitForQueueUpdated: (timeoutMs?: number) => Promise<Record<string, unknown>>;
  close: () => void;
}> {
  const controller = new AbortController();
  const res = await fetch(url, { signal: controller.signal });
  assert.equal(res.status, 200);
  assert.ok(res.body);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const readBlock = async (timeoutMs: number): Promise<string> => {
    const deadline = Date.now() + timeoutMs;
    while (true) {
      const idx = buffer.indexOf('\n\n');
      if (idx !== -1) {
        const block = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        if (!block.trim() || block.startsWith(':')) continue;
        return block;
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error('SSE timeout');
      const chunk = await Promise.race([
        reader.read(),
        new Promise<never>((_, rej) => setTimeout(() => rej(new Error('SSE read timeout')), remaining)),
      ]);
      if (chunk.done) throw new Error('SSE stream closed early');
      buffer += decoder.decode(chunk.value, { stream: true });
    }
  };

  // Consume initial connected event
  await readBlock(5000);

  return {
    waitForQueueUpdated: async (timeoutMs = 5000) => {
      while (true) {
        const block = await readBlock(timeoutMs);
        if (block.includes('event: queue-updated')) {
          const dataLine = block.split('\n').find((l) => l.startsWith('data:'));
          return dataLine ? (JSON.parse(dataLine.slice(5).trim()) as Record<string, unknown>) : {};
        }
      }
    },
    close: () => controller.abort(),
  };
}

describe('Phase 4 Ed25519 License Signing Unit Tests', () => {
  it('Signs, verifies, rejects tampered payload, and rejects expired license keys', () => {
    const { publicKeyPem, privateKeyPem } = generateLicenseKeyPair();
    const validToken = signLicensePayload(
      {
        licenseId: 'LIC-TEST-001',
        shopName: 'Test Craft Shop',
        edition: 'pro',
        issuedAt: '2026-01-01T00:00:00.000Z',
        expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
      },
      privateKeyPem,
    );

    const verified = verifyLicenseKey(validToken, publicKeyPem);
    assert.equal(verified.valid, true);
    assert.equal(verified.payload?.edition, 'pro');

    // Tamper payload portion
    const parts = validToken.split('.');
    const tamperedPayload = Buffer.from(
      JSON.stringify({
        licenseId: 'LIC-TEST-001',
        shopName: 'Hacked Shop',
        edition: 'enterprise',
        issuedAt: '2026-01-01T00:00:00.000Z',
        expiresAt: null,
      }),
    ).toString('base64url');
    const tampered = `${parts[0]}.${tamperedPayload}.${parts[2]}`;
    assert.equal(verifyLicenseKey(tampered, publicKeyPem).valid, false);

    // Expired license
    const expiredToken = signLicensePayload(
      {
        licenseId: 'LIC-EXPIRED',
        shopName: 'Old Shop',
        edition: 'starter',
        issuedAt: '2024-01-01T00:00:00.000Z',
        expiresAt: '2024-02-01T00:00:00.000Z',
      },
      privateKeyPem,
    );
    const expCheck = verifyLicenseKey(expiredToken, publicKeyPem);
    assert.equal(expCheck.valid, false);
    assert.ok(expCheck.error?.includes('หมดอายุ'));
  });
});

describe('Phase 4 E2E: Licensing, Credit Wallet, Slip Anti-Replay, Queue/Track SSE, Refund & Reports', () => {
  let port = 0;
  let baseUrl = '';
  let tempDataDir = '';
  let serverProc: ChildProcess | null = null;
  let ownerCookie = '';
  let publicKeyPem = '';
  let privateKeyPem = '';
  let order1Id = '';
  let order1Token = '';
  let order2Id = '';

  before(async () => {
    tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wl-p4-pos-'));
    port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    const keys = generateLicenseKeyPair();
    publicKeyPem = keys.publicKeyPem;
    privateKeyPem = keys.privateKeyPem;

    const cleanEnv = { ...process.env };
    delete cleanEnv.APP_PACKAGE;

    serverProc = spawn(
      process.execPath,
      ['--import', 'tsx', 'server/index.ts', '--port', String(port)],
      {
        cwd: process.cwd(),
        env: {
          ...cleanEnv,
          DATA_DIR: tempDataDir,
          DB_DRIVER: 'sqlite',
          SLIP_VERIFY_PROVIDER: 'mock',
          CREDIT_WALLET_ENFORCED: 'true',
          LICENSE_PUBLIC_KEY: publicKeyPem,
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

  it('Activates signed Ed25519 license key and switches edition cleanly', async () => {
    const proLicense = signLicensePayload(
      {
        licenseId: 'LIC-E2E-PRO',
        shopName: 'Kaset Pro Shop',
        edition: 'pro',
        issuedAt: new Date().toISOString(),
        expiresAt: null,
      },
      privateKeyPem,
    );

    const actRes = await fetch(`${baseUrl}/api/license/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({ licenseKey: proLicense }),
    });
    assert.equal(actRes.status, 200);
    const actBody = (await actRes.json()) as {
      ok: boolean;
      valid: boolean;
      packageEdition: string;
      payload?: { licenseId: string };
    };
    assert.equal(actBody.ok, true);
    assert.equal(actBody.valid, true);
    assert.equal(actBody.packageEdition, 'pro');

    const statusRes = await fetch(`${baseUrl}/api/license/status`, {
      headers: { Cookie: ownerCookie },
    });
    assert.equal(statusRes.status, 200);
    const statusBody = (await statusRes.json()) as {
      active: boolean;
      payload?: { licenseId: string };
    };
    assert.equal(statusBody.active, true);
    assert.equal(statusBody.payload?.licenseId, 'LIC-E2E-PRO');
  });

  it('Enforces Credit Wallet on AI (402 at 0 credits) and allows owner top-up', async () => {
    const imgUrl = await makePngDataUrl();
    const aiBlockedRes = await fetch(`${baseUrl}/api/ai/convert`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({ imageDataUrl: imgUrl }),
    });
    assert.equal(aiBlockedRes.status, 402);
    const blockedBody = (await aiBlockedRes.json()) as { code?: string };
    assert.equal(blockedBody.code, 'INSUFFICIENT_CREDITS');

    const topupRes = await fetch(`${baseUrl}/api/credits/topup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({ amount: 5, note: 'Test pack' }),
    });
    assert.equal(topupRes.status, 200);
    const topupBody = (await topupRes.json()) as { balance: number };
    assert.equal(topupBody.balance, 5);
  });

  it('Verifies payment slip, deducts credit, blocks replay (409) and amount mismatch (400)', async () => {
    const slip1 = await makePngDataUrl(10, 200, 100);
    const slip2 = await makePngDataUrl(200, 30, 80);

    const chk1Res = await fetch(`${baseUrl}/api/public/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Alice Somchai',
        contact: '0891112222',
        deliveryMethod: 'pickup',
        paymentStatus: 'transfer',
        paymentSlipDataUrl: slip1,
        items: [{ productCategory: 'keychain', shapeId: 'heart', hasNfc: false, quantity: 2 }],
      }),
    });
    assert.equal(chk1Res.status, 200);
    const chk1 = (await chk1Res.json()) as {
      orders: Array<{ id: string; totalPrice: number; publicToken?: string }>;
    };
    order1Id = chk1.orders[0].id;
    order1Token = chk1.orders[0].publicToken || '';
    assert.ok(order1Token.length >= 8);

    // Order 2 with a different slip
    const chk2Res = await fetch(`${baseUrl}/api/public/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Bob Suda',
        contact: '0893334444',
        deliveryMethod: 'pickup',
        paymentStatus: 'unpaid',
        items: [{ productCategory: 'keychain', shapeId: 'heart', hasNfc: false, quantity: 2 }],
      }),
    });
    assert.equal(chk2Res.status, 200);
    const chk2 = (await chk2Res.json()) as {
      orders: Array<{ id: string; totalPrice: number }>;
    };
    order2Id = chk2.orders[0].id;

    // Verify order 1 slip cleanly -> charges 1 credit (5 -> 4)
    const ver1Res = await fetch(`${baseUrl}/api/orders/${order1Id}/verify-slip`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({
        mockMeta: {
          transRef: 'REF-UNIQUE-001',
          amount: chk1.orders[0].totalPrice,
          senderName: 'Alice',
        },
      }),
    });
    assert.equal(ver1Res.status, 200);
    const ver1 = (await ver1Res.json()) as {
      verification: { transRef: string };
      order: { slipVerifiedAt?: string; slipTransRef?: string };
    };
    assert.equal(ver1.verification.transRef, 'REF-UNIQUE-001');
    assert.ok(ver1.order.slipVerifiedAt);

    // Replay same slip image at public checkout -> 409 SLIP_REPLAY_DETECTED
    const replayCheckoutRes = await fetch(`${baseUrl}/api/public/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Fraud User',
        contact: '0800000000',
        deliveryMethod: 'pickup',
        paymentStatus: 'transfer',
        paymentSlipDataUrl: slip1,
        items: [{ productCategory: 'keychain', shapeId: 'heart', hasNfc: false, quantity: 1 }],
      }),
    });
    assert.equal(replayCheckoutRes.status, 409);
    assert.equal(((await replayCheckoutRes.json()) as { code?: string }).code, 'SLIP_REPLAY_DETECTED');

    // Replay same transRef on order 2 -> 409 SLIP_REPLAY_DETECTED (and credit refunded!)
    const replayRefRes = await fetch(`${baseUrl}/api/orders/${order2Id}/verify-slip`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({
        slipDataUrl: slip2,
        mockMeta: { transRef: 'REF-UNIQUE-001', amount: chk2.orders[0].totalPrice },
      }),
    });
    assert.equal(replayRefRes.status, 409);
    assert.equal(((await replayRefRes.json()) as { code?: string }).code, 'SLIP_REPLAY_DETECTED');

    // Amount mismatch on order 2 -> 400 SLIP_AMOUNT_MISMATCH
    const mismatchRes = await fetch(`${baseUrl}/api/orders/${order2Id}/verify-slip`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({
        slipDataUrl: slip2,
        mockMeta: { transRef: 'REF-WRONG-AMT', amount: 1 },
      }),
    });
    assert.equal(mismatchRes.status, 400);
    assert.equal(((await mismatchRes.json()) as { code?: string }).code, 'SLIP_AMOUNT_MISMATCH');

    const crdAfter = (await (
      await fetch(`${baseUrl}/api/credits`, { headers: { Cookie: ownerCookie } })
    ).json()) as { balance: number };
    assert.equal(crdAfter.balance, 4);
  });

  it('Streams /api/events/queue and exposes /api/public/queue and /api/public/track/:token without PII', async () => {
    const sse = await subscribeQueueSse(`${baseUrl}/api/events/queue`);
    try {
      const doneRes = await fetch(`${baseUrl}/api/orders/${order1Id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
        body: JSON.stringify({ status: 'done' }),
      });
      assert.equal(doneRes.status, 200);

      const evt = await sse.waitForQueueUpdated(5000);
      assert.equal(evt.orderId, order1Id);
    } finally {
      sse.close();
    }

    const qRes = await fetch(`${baseUrl}/api/public/queue`);
    assert.equal(qRes.status, 200);
    const qBody = (await qRes.json()) as {
      ready: Array<{ queueNo: string; customerFirstName: string; contact?: string }>;
      preparing: Array<{ queueNo: string }>;
    };
    assert.equal(qBody.ready.length, 1);
    assert.equal(qBody.ready[0].customerFirstName, 'Alice');
    assert.equal((qBody.ready[0] as Record<string, unknown>).contact, undefined);
    assert.equal(qBody.preparing.length, 1);

    const trkRes = await fetch(`${baseUrl}/api/public/track/${order1Token}`);
    assert.equal(trkRes.status, 200);
    const trk = (await trkRes.json()) as {
      order: { status: string; slipVerified: boolean; contact?: string };
    };
    assert.equal(trk.order.status, 'done');
    assert.equal(trk.order.slipVerified, true);
    assert.equal((trk.order as Record<string, unknown>).contact, undefined);
  });

  it('Refunds stock automatically on order cancel and generates financial reports + CSV', async () => {
    const catBefore = (await (await fetch(`${baseUrl}/api/public/catalog`)).json()) as {
      blankCatalog: Array<{ id: string; stock: number }>;
    };
    const heartBeforeCancel = catBefore.blankCatalog.find((b) => b.id === 'heart')!.stock; // 50 - 2 - 2 = 46

    // Cancel order 2 (qty 2) twice to ensure idempotent single refund (+2)
    const cancelRes = await fetch(`${baseUrl}/api/orders/${order2Id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({ status: 'cancelled' }),
    });
    assert.equal(cancelRes.status, 200);
    await fetch(`${baseUrl}/api/orders/${order2Id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({ status: 'cancelled' }),
    });

    const catAfter = (await (await fetch(`${baseUrl}/api/public/catalog`)).json()) as {
      blankCatalog: Array<{ id: string; stock: number }>;
    };
    const heartAfterCancel = catAfter.blankCatalog.find((b) => b.id === 'heart')!.stock;
    assert.equal(heartAfterCancel, heartBeforeCancel + 2);

    const ledgerRes = await fetch(`${baseUrl}/api/reports/stock-ledger`, {
      headers: { Cookie: ownerCookie },
    });
    assert.equal(ledgerRes.status, 200);
    const ledgerBody = (await ledgerRes.json()) as {
      entries: Array<{ itemKey: string; delta: number; reason: string }>;
    };
    assert.ok(
      ledgerBody.entries.some(
        (e) => e.itemKey === 'blank:heart' && e.delta === 2 && e.reason === 'order_cancelled_refund',
      ),
    );

    const repRes = await fetch(`${baseUrl}/api/reports/financial`, {
      headers: { Cookie: ownerCookie },
    });
    assert.equal(repRes.status, 200);
    const rep = (await repRes.json()) as {
      totals: { orderCount: number; cancelledCount: number; netRevenue: number };
      byPaymentMethod: { transfer: number };
    };
    assert.equal(rep.totals.orderCount, 1);
    assert.equal(rep.totals.cancelledCount, 1);
    assert.ok(rep.totals.netRevenue > 0);
    assert.equal(rep.byPaymentMethod.transfer, rep.totals.netRevenue);

    const csvRes = await fetch(`${baseUrl}/api/reports/financial/csv`, {
      headers: { Cookie: ownerCookie },
    });
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.ok(csvText.includes('ยอดขายรวม'));
  });
});
