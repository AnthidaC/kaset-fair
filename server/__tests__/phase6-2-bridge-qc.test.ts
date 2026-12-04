import 'dotenv/config';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createLaserBridgeServer } from '../laser/bridge/bridgeServer.js';
import { GrblBridgeController } from '../laser/bridge/grblStreamer.js';
import { TcpGrblTransport } from '../laser/bridge/transports.js';
import type { MachineProfile } from '../laser/types.js';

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
      // retry until ready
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

interface MockTcpGrblHandle {
  port: number;
  receivedLines: string[];
  rawChars: string[];
  settings: Record<number, number>;
  injectDoorOnNextMove: boolean;
  close(): Promise<void>;
}

async function startMockTcpGrblServer(): Promise<MockTcpGrblHandle> {
  const sockets = new Set<net.Socket>();
  const handle: MockTcpGrblHandle = {
    port: 0,
    receivedLines: [],
    rawChars: [],
    settings: { 30: 1000, 31: 0, 32: 1, 110: 6000, 111: 6000, 130: 400, 131: 400 },
    injectDoorOnNextMove: false,
    async close() {
      for (const s of sockets) s.destroy();
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    },
  };

  const srv = net.createServer((sock) => {
    sockets.add(sock);
    sock.on('close', () => sockets.delete(sock));
    sock.write("Grbl 1.1h ['$' for help]\n");

    let buf = '';
    sock.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      for (const ch of text) {
        if (ch === '?') {
          handle.rawChars.push('?');
          sock.write('<Idle|MPos:0.000,0.000,0.000|FS:0,0>\n');
        } else if (ch === '!') {
          handle.rawChars.push('!');
        } else if (ch === '~') {
          handle.rawChars.push('~');
        } else if (ch === '\x18') {
          handle.rawChars.push('\x18');
          sock.write("Grbl 1.1h ['$' for help]\n");
        } else if (ch === '\n' || ch === '\r') {
          const line = buf.trim();
          buf = '';
          if (!line) continue;
          handle.receivedLines.push(line);

          if (line === '$$') {
            for (const [k, v] of Object.entries(handle.settings)) {
              sock.write(`$${k}=${v}\n`);
            }
            sock.write('ok\n');
          } else {
            if (handle.injectDoorOnNextMove && /^G1/i.test(line)) {
              handle.injectDoorOnNextMove = false;
              sock.write('Door:0\n');
              return;
            }
            setTimeout(() => {
              if (!sock.destroyed) sock.write('ok\n');
            }, 3);
          }
        } else {
          buf += ch;
        }
      }
    });
  });

  await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
  const addr = srv.address();
  assert.ok(addr && typeof addr !== 'string');
  handle.port = addr.port;
  return handle;
}

const TEST_MACHINE: MachineProfile = {
  id: 'bridge-test-mach',
  name: 'Bridge TCP/Serial Test Machine',
  brand: 'FluidNC',
  machineType: 'grblhal_net',
  bedWidthMm: 400,
  bedHeightMm: 400,
  originCorner: 'bottom-left',
  wattageW: 10,
  sMaxCeiling: 800,
  pointerMaxS: 20,
  maxFeedMmMin: 6000,
  requiresHoming: true,
  connection: {},
  isDefault: false,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

describe('Phase 6.2 Unit & TCP Protocol Tests: GrblBridgeController, RX<=127B & Safety Interlocks', () => {
  let mockGrbl: MockTcpGrblHandle;

  before(async () => {
    mockGrbl = await startMockTcpGrblServer();
  });

  after(async () => {
    await mockGrbl.close();
  });

  it('Hard-blocks framing/run when remote TCP GRBL reports $32=0', async () => {
    const ctrl = new GrblBridgeController();
    mockGrbl.settings[32] = 0;
    try {
      const status = await ctrl.connect(new TcpGrblTransport('127.0.0.1', mockGrbl.port), TEST_MACHINE);
      assert.equal(status.connected, true);
      assert.equal(status.firmwareCheck?.ok, false);
      await ctrl.home();
      await assert.rejects(() => ctrl.runFraming('G21\nG90\nG0 X10 Y10\nM4 S10\nG1 X30 Y10 S10 F1500\nM5 S0'), /FIRMWARE_LASER_MODE_OFF|Laser Mode/);
    } finally {
      mockGrbl.settings[32] = 1;
      await ctrl.disconnect();
    }
  });

  it('Streams G-code over real TCP socket respecting <=127B RX buffer, enforces E-STOP, Door:0 fault & Pointer Auto-Off', async () => {
    const ctrl = new GrblBridgeController();
    try {
      const status = await ctrl.connect(new TcpGrblTransport('127.0.0.1', mockGrbl.port), TEST_MACHINE);
      assert.equal(status.firmwareCheck?.ok, true);

      // Pointer auto-off test
      await ctrl.setPointer(true, TEST_MACHINE, 90);
      assert.equal(ctrl.getStatus().pointerOn, true);
      assert.equal(ctrl.getStatus().laserPowerS, 20);
      await new Promise((r) => setTimeout(r, 150));
      assert.equal(ctrl.getStatus().pointerOn, false);
      assert.equal(ctrl.getStatus().laserPowerS, 0);

      await ctrl.home();
      await ctrl.runFraming('G21\nG90\nM5 S0\nG0 X10 Y10\nM4 S15\nG1 X50 Y10 S15 F1500\nG1 X50 Y50 S15\nM5 S0');

      // Generate 30 lines (> 400 bytes total) to exercise RX character counting <= 127 bytes
      const lines = ['G21', 'G90', 'M5 S0', 'G0 X10 Y10', 'M4 S400'];
      for (let i = 0; i < 20; i++) {
        lines.push(`G1 X${20 + i} Y${20 + i} S400 F2000`);
      }
      lines.push('M5 S0');

      await ctrl.armAndRun({
        gcode: lines.join('\n'),
        safetyChecklistConfirmed: true,
        waitForCompletion: true,
      });

      assert.equal(ctrl.getStatus().state, 'COMPLETED');
      assert.equal(ctrl.getStatus().laserPowerS, 0);
      assert.ok(ctrl.getMaxObservedInFlightBytes() <= 127);

      // Mid-stream Door:0 safety fault test
      await ctrl.home();
      await ctrl.runFraming('G21\nG90\nG0 X10 Y10\nM4 S15\nG1 X30 Y10 S15 F1500\nM5 S0');
      mockGrbl.injectDoorOnNextMove = true;
      await assert.rejects(
        () =>
          ctrl.armAndRun({
            gcode: 'G21\nG90\nG0 X10 Y10\nM4 S400\nG1 X50 Y50 S400 F2000\nM5 S0',
            safetyChecklistConfirmed: true,
            waitForCompletion: true,
          }),
        /Door/,
      );
      assert.equal(ctrl.getStatus().state, 'ALARM');
      assert.equal(ctrl.getStatus().laserPowerS, 0);

      // E-STOP command sequence test
      const stopped = ctrl.estop('Bridge E-STOP unit check');
      assert.equal(stopped.state, 'ESTOP');
      assert.equal(stopped.laserPowerS, 0);
      for (let i = 0; i < 20 && !mockGrbl.rawChars.includes('\x18'); i++) {
        await new Promise((r) => setTimeout(r, 15));
      }
      assert.ok(mockGrbl.rawChars.includes('!'));
      assert.ok(mockGrbl.rawChars.includes('\x18'));
      assert.ok(mockGrbl.receivedLines.includes('M5 S0'));
    } finally {
      await ctrl.disconnect();
    }
  });
});

describe('Phase 6.2 HTTP/SSE Bridge Server & Physical Presence Gate Tests', () => {
  let mockGrbl: MockTcpGrblHandle;
  let bridge: Awaited<ReturnType<typeof createLaserBridgeServer>>;

  before(async () => {
    mockGrbl = await startMockTcpGrblServer();
    bridge = await createLaserBridgeServer({ port: 0, host: '127.0.0.1', pairingToken: 'PAIR-6262' });
  });

  after(async () => {
    await bridge.close();
    await mockGrbl.close();
  });

  it('Enforces Physical Pairing Token (401 without token), filters raw console, and streams live status over SSE', async () => {
    const base = `http://127.0.0.1:${bridge.port}`;

    const health = await fetch(`${base}/healthz`);
    assert.equal(health.status, 200);
    const hJson = (await health.json()) as Record<string, unknown>;
    assert.equal(hJson.pairingToken, undefined);

    const noToken = await fetch(`${base}/api/bridge/status`);
    assert.equal(noToken.status, 401);
    assert.equal(((await noToken.json()) as { code?: string }).code, 'BRIDGE_PAIRING_REQUIRED');

    const headers = { 'Content-Type': 'application/json', 'X-Bridge-Token': 'PAIR-6262' };

    const portsRes = await fetch(`${base}/api/bridge/ports`, { headers: { 'X-Bridge-Token': 'PAIR-6262' } });
    assert.equal(portsRes.status, 200);

    const connRes = await fetch(`${base}/api/bridge/connect`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ transport: 'tcp', host: '127.0.0.1', port: mockGrbl.port, machine: TEST_MACHINE }),
    });
    assert.equal(connRes.status, 200);

    // Block dangerous raw console commands
    const badConsole = await fetch(`${base}/api/bridge/console`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ command: 'M3 S800' }),
    });
    assert.equal(badConsole.status, 400);

    const okConsole = await fetch(`${base}/api/bridge/console`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ command: '$X' }),
    });
    assert.equal(okConsole.status, 200);

    // Subscribe briefly to /api/bridge/events SSE
    const sseRes = await fetch(`${base}/api/bridge/events?token=PAIR-6262`);
    assert.equal(sseRes.status, 200);
    const reader = sseRes.body!.getReader();
    const firstChunk = await reader.read();
    const sseText = new TextDecoder().decode(firstChunk.value);
    assert.ok(sseText.includes('event: status'));
    await reader.cancel();

    assert.equal((await fetch(`${base}/api/bridge/home`, { method: 'POST', headers })).status, 200);
    assert.equal(
      (
        await fetch(`${base}/api/bridge/frame`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ framingGcode: 'G21\nG90\nG0 X10 Y10\nM4 S10\nG1 X25 Y25 S10 F1500\nM5 S0' }),
        })
      ).status,
      200,
    );
    const runRes = await fetch(`${base}/api/bridge/run`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        gcode: 'G21\nG90\nM5 S0\nG0 X10 Y10\nM4 S300\nG1 X30 Y10 S300 F2000\nM5 S0',
        safetyChecklistConfirmed: true,
        waitForCompletion: true,
      }),
    });
    assert.equal(runRes.status, 200);
    const runJson = (await runRes.json()) as { status: { state: string } };
    assert.equal(runJson.status.state, 'COMPLETED');
  });
});

describe('Phase 6.2 E2E Tests: Closed-Loop Production QC & Order Status Transitions', () => {
  let port = 0;
  let baseUrl = '';
  let tempDataDir = '';
  let serverProc: ChildProcess | null = null;
  let ownerCookie = '';
  let staffCookie = '';
  let operatorCookie = '';

  before(async () => {
    tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wl-p6-2-'));
    port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    serverProc = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts', '--port', String(port)], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        DATA_DIR: tempDataDir,
        DB_DRIVER: 'sqlite',
        ADMIN_INIT_USER: 'owner',
        ADMIN_INIT_PASSWORD: 'ownerpass123',
        NODE_ENV: 'test',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await waitForHealth(baseUrl);

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'owner', password: 'ownerpass123' }),
    });
    ownerCookie = extractSessionCookie(loginRes);

    await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({ username: 'staff1', displayName: 'Staff', role: 'staff', password: 'staffpass123' }),
    });
    await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({ username: 'op1', displayName: 'Operator', role: 'operator', password: 'oppass1234', pin: '1234' }),
    });

    staffCookie = extractSessionCookie(
      await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'staff1', password: 'staffpass123' }),
      }),
    );
    operatorCookie = extractSessionCookie(
      await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'op1', password: 'oppass1234' }),
      }),
    );
  });

  after(async () => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 300));
    }
    fs.rmSync(tempDataDir, { recursive: true, force: true });
  });

  it('Transitions pending -> lasering on job start and updates done / nfc / pending (rework) on Closed-Loop QC', async () => {
    const createOrder = async (name: string, hasNfc: boolean) => {
      const r = await fetch(`${baseUrl}/api/public/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: name,
          contact: '0811112222',
          deliveryMethod: 'pickup',
          paymentStatus: 'cash',
          pdpaConsent: true,
          items: [{ productCategory: 'keychain', shapeId: 'rounded-rect', hasNfc, quantity: 1 }],
        }),
      });
      assert.equal(r.status, 200);
      const data = (await r.json()) as { order: { id: string; queueNo: string } };
      return data.order;
    };

    const ordDone = await createOrder('PassNoNfc', false);
    const ordNfc = await createOrder('PassWithNfc', true);
    const ordRework = await createOrder('FailRework', false);

    const assignments = [
      { slotId: 'k1l', slotName: 'k1l', orderId: ordDone.id, queueNo: ordDone.queueNo, customerName: 'PassNoNfc', woodShape: '3×5', rotate90: true, widthMm: 50.7, heightMm: 29.7 },
      { slotId: 'k1r', slotName: 'k1r', orderId: ordNfc.id, queueNo: ordNfc.queueNo, customerName: 'PassWithNfc', woodShape: '3×5', rotate90: true, widthMm: 52.2, heightMm: 30.7 },
      { slotId: 'k2l', slotName: 'k2l', orderId: ordRework.id, queueNo: ordRework.queueNo, customerName: 'FailRework', woodShape: '3×5', rotate90: true, widthMm: 43.2, heightMm: 28.5 },
    ];

    // Staff blocked with 403
    const staffStart = await fetch(`${baseUrl}/api/laser/jobs/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({ machineId: 'algolaser-5w', assignments, safetyChecklistConfirmed: true }),
    });
    assert.equal(staffStart.status, 403);

    // Operator starts job -> all 3 orders become 'lasering'
    const startRes = await fetch(`${baseUrl}/api/laser/jobs/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: operatorCookie },
      body: JSON.stringify({
        machineId: 'algolaser-5w',
        jigId: 'jig-icsec-a',
        materialId: 'wood-beech-diode-5w',
        driverType: 'bridge_tcp',
        assignments,
        safetyChecklistConfirmed: true,
      }),
    });
    assert.equal(startRes.status, 200);
    const startData = (await startRes.json()) as { job: { id: string }; transitionedOrderIds: string[] };
    assert.equal(startData.transitionedOrderIds.length, 3);

    const ordersAfterStart = (await (await fetch(`${baseUrl}/api/orders`, { headers: { Cookie: ownerCookie } })).json()) as {
      orders: Array<{ id: string; status: string }>;
    };
    for (const id of [ordDone.id, ordNfc.id, ordRework.id]) {
      assert.equal(ordersAfterStart.orders.find((o) => o.id === id)?.status, 'lasering');
    }

    // Closed-Loop QC: PassNoNfc -> pass (done), PassWithNfc -> pass (nfc), FailRework -> rework (pending)
    const qcRes = await fetch(`${baseUrl}/api/laser/jobs/${encodeURIComponent(startData.job.id)}/qc`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: operatorCookie },
      body: JSON.stringify({
        results: [
          { slotId: 'k1l', orderId: ordDone.id, outcome: 'pass' },
          { slotId: 'k1r', orderId: ordNfc.id, outcome: 'pass' },
          { slotId: 'k2l', orderId: ordRework.id, outcome: 'rework' },
        ],
        qcNotes: 'Slot k2l wood knot, retry',
      }),
    });
    assert.equal(qcRes.status, 200);
    const qcData = (await qcRes.json()) as {
      job: { status: string };
      reworkSlots: Array<{ slotId: string; orderId: string }>;
    };
    assert.equal(qcData.job.status, 'qc_rework');
    assert.equal(qcData.reworkSlots.length, 1);
    assert.equal(qcData.reworkSlots[0].slotId, 'k2l');

    const ordersAfterQc = (await (await fetch(`${baseUrl}/api/orders`, { headers: { Cookie: ownerCookie } })).json()) as {
      orders: Array<{ id: string; status: string }>;
    };
    assert.equal(ordersAfterQc.orders.find((o) => o.id === ordDone.id)?.status, 'done');
    assert.equal(ordersAfterQc.orders.find((o) => o.id === ordNfc.id)?.status, 'nfc');
    assert.equal(ordersAfterQc.orders.find((o) => o.id === ordRework.id)?.status, 'pending');

    // Audit log recorded laser.job.qc
    const auditRes = await fetch(`${baseUrl}/api/admin/audit-logs`, { headers: { Cookie: ownerCookie } });
    assert.equal(auditRes.status, 200);
    const auditJson = (await auditRes.json()) as { logs: Array<{ action: string }> };
    assert.ok(auditJson.logs.some((l) => l.action === 'laser.job.start'));
    assert.ok(auditJson.logs.some((l) => l.action === 'laser.job.qc'));
  });
});
