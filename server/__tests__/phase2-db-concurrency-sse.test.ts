import 'dotenv/config';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import mysql from 'mysql2/promise';
import {
  buildForUpdateSuffix,
  buildUpsertCounterSql,
  buildUpsertKvSql,
  buildUpsertOrderSql,
  buildUpsertStockSql,
  resolveMysqlConfig,
  sanitizeMysqlDbName,
} from '../db/database.js';
import { buildSchemaStatements } from '../db/schema.js';

const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
const TINY_PNG_DATA_URL = `data:image/png;base64,${TINY_PNG_BASE64}`;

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

async function readNextSseEvent(
  url: string,
  targetEvent: string,
  headers: Record<string, string> = {},
  timeoutMs = 8000,
): Promise<{
  waitForEvent: () => Promise<Record<string, unknown>>;
  close: () => void;
}> {
  const controller = new AbortController();
  const res = await fetch(url, { headers, signal: controller.signal });
  assert.equal(res.status, 200);
  assert.ok(res.body);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const waitForConnected = async () => {
    while (true) {
      const idx = buffer.indexOf('\n\n');
      if (idx !== -1) {
        const block = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        if (block.includes('event: connected') || block.includes(`event: ${targetEvent}`)) {
          if (block.includes(`event: ${targetEvent}`)) {
            buffer = `${block}\n\n${buffer}`;
          }
          return;
        }
      }
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
    }
  };

  await waitForConnected();

  const waitForEvent = async (): Promise<Record<string, unknown>> => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const idx = buffer.indexOf('\n\n');
      if (idx !== -1) {
        const block = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const lines = block.split(/\r?\n/);
        let eventName = '';
        let dataLine = '';
        for (const l of lines) {
          if (l.startsWith('event:')) eventName = l.slice(6).trim();
          if (l.startsWith('data:')) dataLine = l.slice(5).trim();
        }
        if (eventName === targetEvent && dataLine) {
          return JSON.parse(dataLine) as Record<string, unknown>;
        }
        continue;
      }
      const { done, value } = await reader.read();
      if (done) throw new Error(`SSE stream closed before ${targetEvent}`);
      buffer += decoder.decode(value, { stream: true });
    }
    throw new Error(`Timed out waiting for SSE event: ${targetEvent}`);
  };

  return {
    waitForEvent,
    close: () => {
      controller.abort();
      reader.cancel().catch(() => {});
    },
  };
}

describe('Phase 2 MySQL Dialect & Configuration Unit Tests', () => {
  it('Generates MySQL-compatible DDL without CREATE INDEX IF NOT EXISTS', () => {
    const mysqlStmts = buildSchemaStatements('mysql');
    assert.equal(mysqlStmts.length, 10);
    for (const stmt of mysqlStmts) {
      assert.equal(stmt.includes('CREATE INDEX IF NOT EXISTS'), false);
      assert.ok(stmt.includes('ENGINE=InnoDB'));
    }

    const sqliteStmts = buildSchemaStatements('sqlite');
    assert.ok(sqliteStmts.length >= 9);
  });

  it('Builds MySQL ON DUPLICATE KEY UPDATE and FOR UPDATE statements', () => {
    assert.ok(buildUpsertKvSql('mysql').includes('ON DUPLICATE KEY UPDATE'));
    assert.ok(buildUpsertCounterSql('mysql').includes('ON DUPLICATE KEY UPDATE'));
    assert.ok(buildUpsertStockSql('mysql').includes('ON DUPLICATE KEY UPDATE'));
    assert.ok(buildUpsertOrderSql('mysql').includes('ON DUPLICATE KEY UPDATE'));
    assert.equal(buildForUpdateSuffix('mysql'), ' FOR UPDATE');
    assert.equal(buildForUpdateSuffix('sqlite'), '');
  });

  it('Sanitizes MySQL database names and parses MYSQL_URL cleanly', () => {
    assert.equal(sanitizeMysqlDbName('woodlaser-test; DROP TABLE'), 'woodlasertestDROPTABLE');
    const prevUrl = process.env.MYSQL_URL;
    try {
      process.env.MYSQL_URL = 'mysql://shopuser:s3cr3t@127.0.0.1:3307/my_shop_db';
      const parsed = resolveMysqlConfig();
      assert.equal(parsed.host, '127.0.0.1');
      assert.equal(parsed.port, 3307);
      assert.equal(parsed.user, 'shopuser');
      assert.equal(parsed.password, 's3cr3t');
      assert.equal(parsed.database, 'my_shop_db');
    } finally {
      if (prevUrl === undefined) delete process.env.MYSQL_URL;
      else process.env.MYSQL_URL = prevUrl;
    }
  });
});

function definePhase2E2eSuite(
  label: string,
  driver: 'sqlite' | 'mysql',
  extraEnvProvider: () => Record<string, string>,
  onCleanup?: () => Promise<void>,
) {
  describe(`Phase 2 E2E (${label})`, () => {
    let port = 0;
    let baseUrl = '';
    let tempDataDir = '';
    let serverProc: ChildProcess | null = null;
    let ownerCookie = '';
    let extraEnv: Record<string, string> = {};

    async function spawnAppServer(targetPort: number) {
      const proc = spawn(
        process.execPath,
        ['--import', 'tsx', 'server/index.ts', '--port', String(targetPort)],
        {
          cwd: process.cwd(),
          env: {
            ...process.env,
            DATA_DIR: tempDataDir,
            DB_DRIVER: driver,
            ADMIN_INIT_USER: 'owner',
            ADMIN_INIT_PASSWORD: 'ownerpass123',
            NODE_ENV: 'test',
            ...extraEnv,
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      await waitForHealth(`http://127.0.0.1:${targetPort}`);
      return proc;
    }

    before(async () => {
      extraEnv = extraEnvProvider();
      port = await getFreePort();
      baseUrl = `http://127.0.0.1:${port}`;
      tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), `woodlaser-p2-${driver}-`));
      serverProc = await spawnAppServer(port);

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
        serverProc.kill();
        await new Promise((r) => setTimeout(r, 300));
      }
      if (tempDataDir && fs.existsSync(tempDataDir)) {
        fs.rmSync(tempDataDir, { recursive: true, force: true });
      }
      if (onCleanup) {
        await onCleanup();
      }
    });

    it('1. Reports active database driver health check when authenticated', async () => {
      const res = await fetch(`${baseUrl}/api/health`, { headers: { Cookie: ownerCookie } });
      assert.equal(res.status, 200);
      const data = (await res.json()) as { ok: boolean; db?: { ok: boolean; driver: string } };
      assert.equal(data.ok, true);
      assert.equal(data.db?.ok, true);
      assert.equal(data.db?.driver, driver);
    });

    it('2. Prevents stock overselling under 10 concurrent checkouts (heart=3, nfc=2 -> exactly 2 succeed)', async () => {
      const curRes = await fetch(`${baseUrl}/api/settings`, { headers: { Cookie: ownerCookie } });
      const { settings } = (await curRes.json()) as {
        settings: { blankCatalog: Array<{ id: string; stock: number }> };
      };
      const updatedBlankCatalog = settings.blankCatalog.map((b) =>
        b.id === 'heart' ? { ...b, stock: 3, enabled: true } : b,
      );
      const saveRes = await fetch(`${baseUrl}/api/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
        body: JSON.stringify({
          nfcStock: 2,
          enableNfc: true,
          blankCatalog: updatedBlankCatalog,
        }),
      });
      assert.equal(saveRes.status, 200);

      const results = await Promise.all(
        Array.from({ length: 10 }, (_, idx) =>
          fetch(`${baseUrl}/api/public/orders`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              customerName: `ลูกค้าคนที่ ${idx + 1}`,
              shapeId: 'heart',
              hasNfc: true,
              quantity: 1,
            }),
          }).then(async (r) => ({ status: r.status, body: (await r.json()) as Record<string, unknown> })),
        ),
      );

      const successes = results.filter((r) => r.status === 200);
      const failures = results.filter((r) => r.status === 400);
      assert.equal(successes.length, 2, `Expected exactly 2 checkouts to succeed, got ${successes.length}`);
      assert.equal(failures.length, 8);

      const catRes = await fetch(`${baseUrl}/api/public/catalog`);
      const cat = (await catRes.json()) as {
        nfcStock: number;
        blankCatalog: Array<{ id: string; stock: number }>;
      };
      assert.equal(cat.nfcStock, 0);
      const heartBlank = cat.blankCatalog.find((b) => b.id === 'heart');
      assert.equal(heartBlank?.stock, 1);
    });

    it('3. Allocates strictly consecutive queue numbers across 5 parallel 3-item multi-cart checkouts', async () => {
      const results = await Promise.all(
        Array.from({ length: 5 }, (_, idx) =>
          fetch(`${baseUrl}/api/public/orders`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              customerName: `กลุ่ม_${idx + 1}`,
              items: [
                { shapeId: 'rounded-rect', hasNfc: false, quantity: 1 },
                { shapeId: 'circle', hasNfc: false, quantity: 1 },
                { shapeId: 'oval', hasNfc: false, quantity: 1 },
              ],
            }),
          }).then(async (r) => ({
            status: r.status,
            body: (await r.json()) as {
              orders: Array<{ queueNo: string; orderGroup?: string }>;
            },
          })),
        ),
      );

      for (const res of results) {
        assert.equal(res.status, 200);
        assert.equal(res.body.orders.length, 3);
        const nums = res.body.orders.map((o) => Number(o.queueNo.replace(/\D/g, '')));
        assert.equal(nums[1], nums[0] + 1, `Expected consecutive queue numbers, got ${nums.join(',')}`);
        assert.equal(nums[2], nums[0] + 2, `Expected consecutive queue numbers, got ${nums.join(',')}`);
        assert.equal(res.body.orders[0].orderGroup, `${res.body.orders[0].queueNo} (1/3)`);
        assert.equal(res.body.orders[1].orderGroup, `${res.body.orders[0].queueNo} (2/3)`);
        assert.equal(res.body.orders[2].orderGroup, `${res.body.orders[0].queueNo} (3/3)`);
      }

      const allQueueNos = results.flatMap((r) => r.body.orders.map((o) => o.queueNo));
      assert.equal(new Set(allQueueNos).size, 15, 'All 15 queue numbers must be strictly unique');
    });

    it('4. Stores QR upload on disk, pushes SSE event immediately, and deletes temp file on /ack', async () => {
      const sessRes = await fetch(`${baseUrl}/api/upload-sessions`, { method: 'POST' });
      assert.equal(sessRes.status, 200);
      const { sessionId } = (await sessRes.json()) as { sessionId: string };

      const sse = await readNextSseEvent(
        `${baseUrl}/api/events/upload/${encodeURIComponent(sessionId)}`,
        'upload',
      );
      let uploadId = '';
      try {
        const subRes = await fetch(`${baseUrl}/api/upload-sessions/${encodeURIComponent(sessionId)}/image`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageDataUrl: TINY_PNG_DATA_URL, kind: 'photo' }),
        });
        assert.equal(subRes.status, 200);
        const subData = (await subRes.json()) as { ok: boolean; uploadId: string };
        uploadId = subData.uploadId;

        const evt = await sse.waitForEvent();
        assert.equal(evt.uploadId, uploadId);
        assert.equal(evt.imageDataUrl, TINY_PNG_DATA_URL);
      } finally {
        sse.close();
      }

      const uploadTempDir = path.join(tempDataDir, 'upload-temp');
      const expectedTempFile = path.join(uploadTempDir, `${sessionId}_${uploadId}.png`);
      assert.equal(fs.existsSync(expectedTempFile), true, 'Temp file must exist on disk before ack');

      const ackRes = await fetch(`${baseUrl}/api/upload-sessions/${encodeURIComponent(sessionId)}/ack`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uploadId }),
      });
      assert.equal(ackRes.status, 200);
      assert.equal(fs.existsSync(expectedTempFile), false, 'Temp file must be deleted from disk after ack');
    });

    it('5. Protects /api/events/orders (401) and broadcasts SSE catalog & admin order updates', async () => {
      const unauthRes = await fetch(`${baseUrl}/api/events/orders`);
      assert.equal(unauthRes.status, 401);

      const catSse = await readNextSseEvent(`${baseUrl}/api/events/catalog`, 'stock-updated');
      const ordSse = await readNextSseEvent(`${baseUrl}/api/events/orders`, 'orders-changed', {
        Cookie: ownerCookie,
      });
      try {
        const orderRes = await fetch(`${baseUrl}/api/public/orders`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            customerName: 'คุณทดสอบ SSE',
            shapeId: 'rounded-rect',
            hasNfc: false,
            quantity: 1,
          }),
        });
        assert.equal(orderRes.status, 200);

        const [catEvt, ordEvt] = await Promise.all([catSse.waitForEvent(), ordSse.waitForEvent()]);
        assert.equal(catEvt.reason, 'order_checkout');
        assert.equal(ordEvt.reason, 'order_created');
        assert.equal(ordEvt.customerName, 'คุณทดสอบ SSE');
      } finally {
        catSse.close();
        ordSse.close();
      }
    });

    it('6. Persists users, orders, stock, and audit logs across server restart', async () => {
      const ordersBeforeRes = await fetch(`${baseUrl}/api/orders`, { headers: { Cookie: ownerCookie } });
      assert.equal(ordersBeforeRes.status, 200);
      const ordersBefore = (await ordersBeforeRes.json()) as { orders: Array<{ id: string }> };
      const countBefore = ordersBefore.orders.length;
      assert.ok(countBefore >= 18);

      if (serverProc && !serverProc.killed) {
        serverProc.kill();
        await new Promise((r) => setTimeout(r, 350));
      }

      port = await getFreePort();
      baseUrl = `http://127.0.0.1:${port}`;
      serverProc = await spawnAppServer(port);

      // Existing session cookie must still work after restart
      const ordersAfterRes = await fetch(`${baseUrl}/api/orders`, { headers: { Cookie: ownerCookie } });
      assert.equal(ordersAfterRes.status, 200);
      const ordersAfter = (await ordersAfterRes.json()) as { orders: Array<{ id: string }> };
      assert.equal(ordersAfter.orders.length, countBefore);

      const catAfterRes = await fetch(`${baseUrl}/api/public/catalog`);
      const catAfter = (await catAfterRes.json()) as {
        nfcStock: number;
        blankCatalog: Array<{ id: string; stock: number }>;
      };
      assert.equal(catAfter.nfcStock, 0);
      assert.equal(catAfter.blankCatalog.find((b) => b.id === 'heart')?.stock, 1);

      const auditAfterRes = await fetch(`${baseUrl}/api/admin/audit-logs`, {
        headers: { Cookie: ownerCookie },
      });
      assert.equal(auditAfterRes.status, 200);
      const auditData = (await auditAfterRes.json()) as { logs: Array<{ action: string }> };
      assert.ok(auditData.logs.length > 0);
    });
  });
}

// Always run full E2E suite on SQLite
definePhase2E2eSuite('SQLite', 'sqlite', () => ({}));

// Conditionally run identical E2E suite on local MySQL (XAMPP) when credentials are valid
const mysqlProbeCfg = {
  host: process.env.TEST_MYSQL_HOST?.trim() || process.env.MYSQL_HOST?.trim() || '127.0.0.1',
  port: Number(process.env.TEST_MYSQL_PORT || process.env.MYSQL_PORT || 3306),
  user: process.env.TEST_MYSQL_USER?.trim() || process.env.MYSQL_USER?.trim() || 'root',
  password: process.env.TEST_MYSQL_PASSWORD ?? process.env.MYSQL_PASSWORD ?? '',
};
const testMysqlDbName = `woodlaser_test_${Date.now()}`;

let mysqlAvailable = false;
let mysqlSkipReason = '';
try {
  const conn = await mysql.createConnection({
    ...mysqlProbeCfg,
    connectTimeout: 2000,
  });
  await conn.query('SELECT 1');
  await conn.end();
  mysqlAvailable = true;
} catch (err) {
  mysqlSkipReason = err instanceof Error ? err.message : String(err);
}

if (mysqlAvailable) {
  definePhase2E2eSuite(
    'MySQL/XAMPP',
    'mysql',
    () => ({
      MYSQL_HOST: mysqlProbeCfg.host,
      MYSQL_PORT: String(mysqlProbeCfg.port),
      MYSQL_USER: mysqlProbeCfg.user,
      MYSQL_PASSWORD: mysqlProbeCfg.password,
      MYSQL_DATABASE: testMysqlDbName,
    }),
    async () => {
      const conn = await mysql.createConnection(mysqlProbeCfg);
      try {
        await conn.query(`DROP DATABASE IF EXISTS \`${testMysqlDbName}\``);
      } finally {
        await conn.end();
      }
    },
  );
} else {
  describe('Phase 2 E2E (MySQL/XAMPP)', () => {
    it(`Skipped live MySQL/XAMPP test (${mysqlSkipReason})`, { skip: mysqlSkipReason }, () => {});
  });
}
