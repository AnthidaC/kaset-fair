import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close();
        reject(new Error('Failed to bind ephemeral port'));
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
      // keep polling until server binds
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Server did not become healthy within ${timeoutMs}ms`);
}

function extractSessionCookie(res: Response): string {
  const setCookie = res.headers.get('set-cookie') || '';
  const match = setCookie.match(/wl_session=([^;]+)/);
  assert.ok(match && match[1], `Expected wl_session cookie in response, got: ${setCookie}`);
  assert.ok(setCookie.toLowerCase().includes('httponly'), 'Session cookie must be HttpOnly');
  return `wl_session=${match[1]}`;
}

describe('Phase 1 Security, Hybrid Auth, RBAC & Guardrails', () => {
  let port = 0;
  let baseUrl = '';
  let tempDataDir = '';
  let serverProc: ChildProcess | null = null;
  let ownerCookie = '';
  let staffCookie = '';
  let operatorCookie = '';
  let createdOrderId = '';

  before(async () => {
    port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'woodlaser-p1-test-'));

    serverProc = spawn(
      process.execPath,
      ['--import', 'tsx', 'server/index.ts', '--port', String(port)],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          DATA_DIR: tempDataDir,
          ADMIN_SETUP_CODE: 'TEST-9999',
          ADMIN_INIT_PASSWORD: '',
          AI_PUBLIC_RATE_LIMIT_PER_HOUR: '2',
          AI_MAX_CONCURRENT: '2',
          GEMINI_API_KEY: 'secret-gemini-test-key',
          OPENAI_API_KEY: 'secret-openai-test-key',
          NODE_ENV: 'test',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );

    await waitForHealth(baseUrl);
  });

  after(async () => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill();
      await new Promise((r) => setTimeout(r, 250));
    }
    if (tempDataDir && fs.existsSync(tempDataDir)) {
      fs.rmSync(tempDataDir, { recursive: true, force: true });
    }
  });

  it('1. Blocks unauthenticated access to all Admin endpoints (401)', async () => {
    const protectedEndpoints: Array<{ method: string; path: string }> = [
      { method: 'GET', path: '/api/orders' },
      { method: 'GET', path: '/api/settings' },
      { method: 'GET', path: '/api/settings/export' },
      { method: 'GET', path: '/api/admin/users' },
      { method: 'GET', path: '/api/admin/audit-logs' },
      { method: 'POST', path: '/api/storage/cleanup' },
    ];

    for (const ep of protectedEndpoints) {
      const res = await fetch(`${baseUrl}${ep.path}`, { method: ep.method });
      assert.equal(res.status, 401, `${ep.method} ${ep.path} should return 401`);
    }
  });

  it('2. Allows public Storefront & Upload Session APIs without leaking lanUrls', async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = (await healthRes.json()) as Record<string, unknown>;
    assert.equal(healthJson.ok, true);
    assert.equal('lanUrls' in healthJson, false, 'Unauthenticated /api/health must not expose lanUrls');

    const catRes = await fetch(`${baseUrl}/api/public/catalog`);
    assert.equal(catRes.status, 200);
    const catJson = (await catRes.json()) as Record<string, unknown>;
    assert.equal('lanUrls' in catJson, false, 'Unauthenticated /api/public/catalog must not expose lanUrls');
    assert.equal('geminiApiKey' in catJson, false);

    const sessRes = await fetch(`${baseUrl}/api/upload-sessions`, { method: 'POST' });
    assert.equal(sessRes.status, 200);
    const sessJson = (await sessRes.json()) as { sessionId?: string };
    assert.ok(sessJson.sessionId);

    const statusRes = await fetch(`${baseUrl}/api/auth/status`);
    assert.equal(statusRes.status, 200);
    const statusJson = (await statusRes.json()) as { initialized: boolean; authenticated: boolean };
    assert.equal(statusJson.initialized, false);
    assert.equal(statusJson.authenticated, false);
  });

  it('3. First-Run Setup Wizard enforces Setup Code and cannot run twice', async () => {
    const badRes = await fetch(`${baseUrl}/api/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        setupCode: 'WRONG-CODE',
        username: 'owner1',
        displayName: 'เจ้าของร้านทดสอบ',
        password: 'password123',
      }),
    });
    assert.equal(badRes.status, 403);

    const okRes = await fetch(`${baseUrl}/api/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        setupCode: 'TEST-9999',
        username: 'owner1',
        displayName: 'เจ้าของร้านทดสอบ',
        password: 'password123',
        pin: '1111',
      }),
    });
    assert.equal(okRes.status, 200);
    ownerCookie = extractSessionCookie(okRes);

    const secondRes = await fetch(`${baseUrl}/api/auth/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        setupCode: 'TEST-9999',
        username: 'attacker',
        password: 'password123',
      }),
    });
    assert.equal(secondRes.status, 409);
  });

  it('4. Enforces Brute-Force Lockout (5 wrong logins -> 429 on 6th attempt)', async () => {
    for (let i = 0; i < 5; i++) {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'owner1', password: `wrong-${i}` }),
      });
      assert.equal(res.status, 401);
    }

    const lockedRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'owner1', password: 'password123' }),
    });
    assert.equal(lockedRes.status, 429);
    const body = (await lockedRes.json()) as { retryAfterSec?: number };
    assert.ok((body.retryAfterSec || 0) > 0);
  });

  it('5. Owner can manage users, export settings safely without secrets by default, and view audit logs', async () => {
    const createStaffRes = await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({
        username: 'staff1',
        displayName: 'พนักงานหน้าร้าน',
        role: 'staff',
        password: 'staffpass123',
      }),
    });
    assert.equal(createStaffRes.status, 200);

    const createOperatorRes = await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({
        username: 'laser1',
        displayName: 'ช่างเลเซอร์',
        role: 'operator',
        password: 'laserpass123',
        pin: '2222',
      }),
    });
    assert.equal(createOperatorRes.status, 200);

    const exportSafeRes = await fetch(`${baseUrl}/api/settings/export`, {
      headers: { Cookie: ownerCookie },
    });
    assert.equal(exportSafeRes.status, 200);
    const safeExport = (await exportSafeRes.json()) as Record<string, unknown>;
    assert.equal('geminiApiKey' in safeExport, false, 'Default settings export must NOT include geminiApiKey');
    assert.equal('openaiApiKey' in safeExport, false, 'Default settings export must NOT include openaiApiKey');

    const exportFullRes = await fetch(`${baseUrl}/api/settings/export?includeSecrets=1`, {
      headers: { Cookie: ownerCookie },
    });
    assert.equal(exportFullRes.status, 200);
    const fullExport = (await exportFullRes.json()) as Record<string, unknown>;
    assert.equal(fullExport.geminiApiKey, 'secret-gemini-test-key');

    const auditRes = await fetch(`${baseUrl}/api/admin/audit-logs`, {
      headers: { Cookie: ownerCookie },
    });
    assert.equal(auditRes.status, 200);
    const auditBody = (await auditRes.json()) as { logs: Array<{ action: string }> };
    const actions = new Set(auditBody.logs.map((l) => l.action));
    assert.ok(actions.has('auth.setup'));
    assert.ok(actions.has('user.create'));
    assert.ok(actions.has('settings.export'));
  });

  it('6. Staff RBAC allows orders/design but blocks settings/users/delete (403)', async () => {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'staff1', password: 'staffpass123' }),
    });
    assert.equal(loginRes.status, 200);
    staffCookie = extractSessionCookie(loginRes);

    const createOrderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({
        customerName: 'คุณสมชาย ทดสอบ',
        woodShape: 'สี่เหลี่ยมมุมมน',
        styleType: 'ลายเส้น',
        hasNfc: false,
        quantity: 1,
        unitPrice: 79,
        unitCost: 10,
        paymentStatus: 'cash',
      }),
    });
    assert.equal(createOrderRes.status, 200);
    const orderData = (await createOrderRes.json()) as { order: { id: string } };
    createdOrderId = orderData.order.id;

    const forbiddenForStaff = [
      { method: 'POST', path: '/api/settings', body: { shopName: 'Hacked' } },
      { method: 'GET', path: '/api/settings/export' },
      { method: 'GET', path: '/api/admin/users' },
      { method: 'DELETE', path: `/api/orders/${createdOrderId}` },
    ];
    for (const reqInfo of forbiddenForStaff) {
      const res = await fetch(`${baseUrl}${reqInfo.path}`, {
        method: reqInfo.method,
        headers: {
          Cookie: staffCookie,
          ...(reqInfo.body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: reqInfo.body ? JSON.stringify(reqInfo.body) : undefined,
      });
      assert.equal(res.status, 403, `Staff should get 403 on ${reqInfo.method} ${reqInfo.path}`);
    }
  });

  it('7. Operator PIN login allows status updates only and blocks price/payment edits (403)', async () => {
    const pinLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '2222' }),
    });
    assert.equal(pinLoginRes.status, 200);
    operatorCookie = extractSessionCookie(pinLoginRes);

    const statusPatchRes = await fetch(`${baseUrl}/api/orders/${createdOrderId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: operatorCookie },
      body: JSON.stringify({ status: 'lasering' }),
    });
    assert.equal(statusPatchRes.status, 200);

    const illegalPricePatch = await fetch(`${baseUrl}/api/orders/${createdOrderId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: operatorCookie },
      body: JSON.stringify({ unitPrice: 1 }),
    });
    assert.equal(illegalPricePatch.status, 403);

    const illegalDelete = await fetch(`${baseUrl}/api/orders/${createdOrderId}`, {
      method: 'DELETE',
      headers: { Cookie: operatorCookie },
    });
    assert.equal(illegalDelete.status, 403);
  });

  it('8. Enforces AI enableCustomerAi toggle, public AI rate limit, and QR upload size limit', async () => {
    // Disable customer AI as owner -> unauthenticated /api/ai/convert returns 403
    const disableRes = await fetch(`${baseUrl}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({ enableCustomerAi: false }),
    });
    assert.equal(disableRes.status, 200);

    const blockedAiRes = await fetch(`${baseUrl}/api/ai/convert`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ styleId: 'cute-doodle' }),
    });
    assert.equal(blockedAiRes.status, 403);

    // Re-enable customer AI -> rate limiter allows 2 hits then returns 429 on 3rd hit
    const enableRes = await fetch(`${baseUrl}/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({ enableCustomerAi: true }),
    });
    assert.equal(enableRes.status, 200);

    for (let i = 0; i < 2; i++) {
      const r = await fetch(`${baseUrl}/api/ai/convert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ styleId: 'cute-doodle' }), // missing imageDataUrl -> 400 after passing rate limiter
      });
      assert.equal(r.status, 400);
    }

    const rateLimitedRes = await fetch(`${baseUrl}/api/ai/convert`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ styleId: 'cute-doodle' }),
    });
    assert.equal(rateLimitedRes.status, 429);

    // QR Upload session rejects oversized >14MB base64 image
    const sessRes = await fetch(`${baseUrl}/api/upload-sessions`, { method: 'POST' });
    const { sessionId } = (await sessRes.json()) as { sessionId: string };
    const hugeImage = `data:image/png;base64,${'A'.repeat(14_000_050)}`;
    const uploadRes = await fetch(`${baseUrl}/api/upload-sessions/${sessionId}/image`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageDataUrl: hugeImage }),
    });
    assert.equal(uploadRes.status, 400);
  });
});
