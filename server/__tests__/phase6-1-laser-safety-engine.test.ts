import 'dotenv/config';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import sharp from 'sharp';
import { applyAffine, computeCalibrationMatrix, parseSvgJigSlots } from '../laser/calibration.js';
import { VirtualGrblDriver } from '../laser/drivers/virtualGrblDriver.js';
import { compileJobGcode, compileSlotFramingGcode } from '../laser/gcodeCompiler.js';
import { exportJobToLightBurnLbrn2, writeToWatchFolder } from '../laser/lbrn2Exporter.js';
import { autoNestOrdersToJig } from '../laser/nestingService.js';
import { validateFirmwareSettings, validateGcodeSafety, validateRawConsoleCommand } from '../laser/safetyValidator.js';
import type { JigProfile, MachineProfile, MaterialPreset } from '../laser/types.js';
import type { OrderItem } from '../ordersService.js';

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

async function makePngBuffer(r = 20, g = 20, b = 20): Promise<Buffer> {
  return sharp({
    create: { width: 32, height: 24, channels: 3, background: { r, g, b } },
  })
    .png()
    .toBuffer();
}

const TEST_MACHINE: MachineProfile = {
  id: 'test-diode',
  name: 'Test AlgoLaser 5W',
  brand: 'AlgoLaser',
  machineType: 'virtual_sim',
  bedWidthMm: 400,
  bedHeightMm: 400,
  originCorner: 'bottom-left',
  wattageW: 5,
  sMaxCeiling: 800,
  pointerMaxS: 20,
  maxFeedMmMin: 6000,
  requiresHoming: true,
  connection: {},
  isDefault: true,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const TEST_MATERIAL: MaterialPreset = {
  id: 'test-wood',
  name: 'Beech Test',
  machineType: 'diode_grbl',
  mode: 'raster',
  speedMmMin: 2000,
  powerPct: 70,
  passes: 1,
  dpi: 254,
  airAssist: false,
  lineIntervalMm: 0.25,
  overscanMm: 2,
  ditherMode: 'threshold',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const TEST_JIG: JigProfile = {
  id: 'test-jig',
  name: 'Test Jig',
  plateWidthMm: 260,
  plateHeightMm: 200,
  calibrationPoints: [],
  affineMatrix: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 },
  slots: [
    {
      id: 'k1l',
      name: 'Keychain 3x5 Left',
      shape: 'rect',
      x: 20,
      y: 20,
      w: 50,
      h: 30,
      rotation: 0,
      compatibleShapes: ['rounded-rect', '3×5'],
      enabled: true,
    },
    {
      id: 'ci',
      name: 'Coaster Round',
      shape: 'ellipse',
      x: 100,
      y: 20,
      w: 88.5,
      h: 88.5,
      rotation: 0,
      compatibleShapes: ['coaster-round', 'ที่รองแก้ววงกลม'],
      enabled: true,
    },
  ],
  isDefault: true,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

describe('Phase 6.1 Unit Tests: Calibration, Auto-Nesting, Safety Pre-Flight, LightBurn .lbrn2 & Virtual GRBL', () => {
  it('Computes 2-point similarity and 4-point affine calibration transforms & parses SVG slots', () => {
    const sim = computeCalibrationMatrix([
      { refX: 0, refY: 0, measuredX: 5, measuredY: 10 },
      { refX: 100, refY: 0, measuredX: 105, measuredY: 10 },
    ]);
    const p = applyAffine(sim, 40, 25);
    assert.ok(Math.abs(p.x - 45) < 0.01);
    assert.ok(Math.abs(p.y - 35) < 0.01);

    const affine = computeCalibrationMatrix([
      { refX: 0, refY: 0, measuredX: 2, measuredY: 3 },
      { refX: 100, refY: 0, measuredX: 102, measuredY: 3 },
      { refX: 100, refY: 100, measuredX: 102, measuredY: 103 },
      { refX: 0, refY: 100, measuredX: 2, measuredY: 103 },
    ]);
    const p4 = applyAffine(affine, 50, 50);
    assert.ok(Math.abs(p4.x - 52) < 0.01);
    assert.ok(Math.abs(p4.y - 53) < 0.01);

    const slots = parseSvgJigSlots(
      `<svg><rect id="r1" x="10mm" y="15mm" width="50mm" height="30mm" data-shapes="oval,3x5" /><circle id="c1" cx="120" cy="60" r="20" /></svg>`,
    );
    assert.equal(slots.length, 2);
    assert.equal(slots[0].id, 'r1');
    assert.deepEqual(slots[0].compatibleShapes, ['oval', '3x5']);
    assert.equal(slots[1].shape, 'ellipse');
    assert.equal(slots[1].w, 40);
  });

  it('Auto-nests pending orders by shape compatibility & reports unassigned overflow', () => {
    const baseOrder = {
      createdAt: '',
      updatedAt: '',
      contact: '',
      styleType: '',
      engravedText: '',
      hasNfc: false,
      nfcLink: '',
      unitPrice: 100,
      unitCost: 20,
      totalPrice: 100,
      totalCost: 20,
      profit: 80,
      paymentStatus: 'cash' as const,
      notes: '',
      sheetSynced: false,
    };
    const fakeOrders: OrderItem[] = [
      {
        ...baseOrder,
        id: 'o1',
        queueNo: 'Q001',
        customerName: 'Alice',
        woodShape: 'ทรง 3×5 ซม.',
        shapeId: 'rounded-rect',
        quantity: 1,
        status: 'pending',
      },
      {
        ...baseOrder,
        id: 'o2',
        queueNo: 'Q002',
        customerName: 'Bob',
        woodShape: 'ที่รองแก้ววงกลม',
        shapeId: 'coaster-round',
        quantity: 2,
        status: 'pending',
      },
      {
        ...baseOrder,
        id: 'o3',
        queueNo: 'Q003',
        customerName: 'DoneUser',
        woodShape: 'ทรง 3×5 ซม.',
        quantity: 1,
        status: 'done',
      },
    ];

    const res = autoNestOrdersToJig(TEST_JIG, fakeOrders);
    assert.equal(res.assignments.length, 2);
    assert.equal(res.assignments[0].slotId, 'k1l');
    assert.equal(res.assignments[0].rotate90, true); // 3x5 portrait rotates to 50x30 slot
    assert.equal(res.assignments[1].slotId, 'ci');
    assert.equal(res.unassigned.length, 1); // 2nd coaster copy overflows since ci occupied & doneUser skipped
    assert.equal(res.unassigned[0].orderId, 'o2');
  });

  it('Hard-blocks dangerous G-code (out-of-bounds, over-power, stationary M3, G20, $32=0) and accepts valid M4 G-code', () => {
    const fwBad = validateFirmwareSettings({ 30: 1000, 32: 0, 130: 400, 131: 400 }, TEST_MACHINE);
    assert.equal(fwBad.ok, false);
    assert.equal(fwBad.violations[0].code, 'FIRMWARE_LASER_MODE_OFF');

    const fwBedBad = validateFirmwareSettings({ 30: 1000, 32: 1, 130: 200, 131: 200 }, TEST_MACHINE);
    assert.equal(fwBedBad.ok, false);
    assert.equal(fwBedBad.violations[0].code, 'FIRMWARE_BED_MISMATCH');

    const outOfBounds = validateGcodeSafety('G21\nG90\nM4 S100\nG1 X450 Y10 F1000\nM5 S0', { machine: TEST_MACHINE });
    assert.equal(outOfBounds.passed, false);
    assert.ok(outOfBounds.violations.some((v) => v.code === 'PREFLIGHT_OUT_OF_BOUNDS'));

    const overPower = validateGcodeSafety('G21\nG90\nM4 S950\nG1 X50 Y50 F1000\nM5 S0', { machine: TEST_MACHINE });
    assert.equal(overPower.passed, false);
    assert.ok(overPower.violations.some((v) => v.code === 'PREFLIGHT_POWER_EXCEEDED'));

    const stationaryM3 = validateGcodeSafety('G21\nG90\nM3 S400\nG1 X50 Y50 F1000\nM5 S0', { machine: TEST_MACHINE });
    assert.equal(stationaryM3.passed, false);
    assert.ok(stationaryM3.violations.some((v) => v.code === 'PREFLIGHT_STATIONARY_M3_HIGH_POWER'));

    const inchesMode = validateGcodeSafety('G20\nG1 X5 Y5\nM5 S0', { machine: TEST_MACHINE });
    assert.equal(inchesMode.passed, false);
    assert.ok(inchesMode.violations.some((v) => v.code === 'PREFLIGHT_DANGEROUS_COMMAND'));

    assert.equal(validateRawConsoleCommand('M3 S500', TEST_MACHINE).allowed, false);
    assert.equal(validateRawConsoleCommand('$32=0', TEST_MACHINE).allowed, false);
    assert.equal(validateRawConsoleCommand('?', TEST_MACHINE).allowed, true);

    const safe = validateGcodeSafety('G21\nG90\nM5 S0\nG0 X10 Y10\nM4 S500\nG1 X40 Y10 S500 F2000\nM5 S0', {
      machine: TEST_MACHINE,
    });
    assert.equal(safe.passed, true);
    assert.equal(safe.usesDynamicM4, true);
    assert.equal(safe.maxPowerS, 500);
  });

  it('Compiles raster PNG + exports valid LightBurn .lbrn2 XML and writes Watch Folder safely', async () => {
    const pngBuf = await makePngBuffer(10, 10, 10);
    const assignments = [
      {
        slotId: 'k1l',
        slotName: 'Left',
        orderId: 'ord-1',
        queueNo: 'Q009',
        customerName: 'Somchai & Co',
        woodShape: '3×5',
        rotate90: false,
        widthMm: 50,
        heightMm: 30,
      },
    ];
    const slotImages = new Map<string, Buffer>([['k1l', pngBuf]]);

    const compiled = await compileJobGcode({
      machine: TEST_MACHINE,
      jig: TEST_JIG,
      material: TEST_MATERIAL,
      assignments,
      slotImages,
    });
    assert.equal(compiled.preflight.passed, true);
    assert.ok(compiled.gcode.includes('M4 S0'));
    assert.ok(compiled.gcode.includes('M5 S0'));

    const lbrn = await exportJobToLightBurnLbrn2({
      machine: TEST_MACHINE,
      jig: TEST_JIG,
      material: TEST_MATERIAL,
      assignments,
      slotImages,
    });
    assert.equal(lbrn.bitmapCount, 1);
    assert.ok(lbrn.xml.includes('<LightBurnProject'));
    assert.ok(lbrn.xml.includes('<CutSetting type="Image">'));
    assert.ok(lbrn.xml.includes('<Shape Type="Bitmap"'));
    assert.ok(lbrn.xml.includes('Q009 Somchai &amp; Co'));

    const tmpWatch = fs.mkdtempSync(path.join(os.tmpdir(), 'wl-watch-'));
    try {
      assert.throws(() => writeToWatchFolder(tmpWatch, '../evil.lbrn2', lbrn.xml));
      const written = writeToWatchFolder(tmpWatch, lbrn.filename, lbrn.xml);
      assert.ok(fs.existsSync(written.writtenPath));
    } finally {
      fs.rmSync(tmpWatch, { recursive: true, force: true });
    }
  });

  it('Enforces Virtual GRBL gates (Homing, Framing, Checklist, $32=1) and halts instantaneously on E-STOP / Door:0 / ALARM:1', async () => {
    const drv = new VirtualGrblDriver(TEST_MACHINE.id, 400, 400);
    const safeGcode = 'G21\nG90\nM5 S0\nG0 X10 Y10\nM4 S400\nG1 X60 Y10 S400 F2000\nG1 X60 Y40 S400\nM5 S0';
    const framing = compileSlotFramingGcode(TEST_JIG, [], TEST_MACHINE);

    // Block before connect
    assert.throws(() =>
      drv.armAndRun({ gcode: safeGcode, machine: TEST_MACHINE, safetyChecklistConfirmed: true }),
    );

    // Connect with $32=0 -> block
    drv.connect(TEST_MACHINE, { 32: 0 });
    drv.home(TEST_MACHINE);
    assert.throws(() => drv.runFraming(framing, TEST_MACHINE), /FIRMWARE_LASER_MODE_OFF|Laser Mode/);

    // Fix $32=1, test missing framing / missing checklist
    drv.setFirmwareSetting(32, 1);
    assert.throws(() =>
      drv.armAndRun({ gcode: safeGcode, machine: TEST_MACHINE, safetyChecklistConfirmed: true }),
    );
    drv.runFraming(framing, TEST_MACHINE);
    assert.throws(() =>
      drv.armAndRun({ gcode: safeGcode, machine: TEST_MACHINE, safetyChecklistConfirmed: false }),
    );

    // Start run then E-STOP immediately
    drv.armAndRun({ gcode: safeGcode, machine: TEST_MACHINE, safetyChecklistConfirmed: true, tickMs: 40 });
    assert.equal(drv.getStatus().state, 'RUNNING');

    const t0 = Date.now();
    const stopped = drv.estop('Unit test E-STOP');
    const elapsedMs = Date.now() - t0;
    assert.ok(elapsedMs < 100);
    assert.equal(stopped.state, 'ESTOP');
    assert.equal(stopped.laserPowerS, 0);
    assert.ok(stopped.txLog.includes('M5 S0'));
    assert.ok(stopped.txLog.includes('0x18 (Ctrl-X Soft Reset)'));

    // Re-home, re-frame, test Door:0 fault injection
    drv.home(TEST_MACHINE);
    drv.runFraming(framing, TEST_MACHINE);
    drv.armAndRun({ gcode: safeGcode, machine: TEST_MACHINE, safetyChecklistConfirmed: true, tickMs: 40 });
    const doorFault = drv.injectFault('Door:0');
    assert.equal(doorFault.state, 'ALARM');
    assert.equal(doorFault.laserPowerS, 0);

    // Full clean completion
    drv.home(TEST_MACHINE);
    drv.runFraming(framing, TEST_MACHINE);
    drv.armAndRun({ gcode: safeGcode, machine: TEST_MACHINE, safetyChecklistConfirmed: true, tickMs: 10 });
    for (let i = 0; i < 40 && drv.getStatus().state === 'RUNNING'; i++) {
      await new Promise((r) => setTimeout(r, 25));
    }
    const done = drv.getStatus();
    assert.equal(done.state, 'COMPLETED');
    assert.equal(done.laserPowerS, 0);
    assert.equal(done.progressPct, 100);
  });
});

describe('Phase 6.1 Integration Tests: Laser APIs, RBAC, LightBurn Watch Folder & Virtual Simulator', () => {
  let port = 0;
  let baseUrl = '';
  let tempDataDir = '';
  let watchDir = '';
  let serverProc: ChildProcess | null = null;
  let ownerCookie = '';
  let staffCookie = '';
  let operatorCookie = '';

  before(async () => {
    tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wl-p6-1-'));
    watchDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wl-p6-watch-'));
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
    assert.equal(loginRes.status, 200);
    ownerCookie = extractSessionCookie(loginRes);

    // Create staff and operator accounts to verify RBAC enforcement
    const createStaff = await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({
        username: 'staff1',
        displayName: 'Staff User',
        role: 'staff',
        password: 'staffpass123',
      }),
    });
    assert.equal(createStaff.status, 200);

    const createOp = await fetch(`${baseUrl}/api/admin/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({
        username: 'op1',
        displayName: 'Laser Operator',
        role: 'operator',
        password: 'oppass1234',
        pin: '1234',
      }),
    });
    assert.equal(createOp.status, 200);

    const staffLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'staff1', password: 'staffpass123' }),
    });
    staffCookie = extractSessionCookie(staffLogin);

    const opLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'op1', password: 'oppass1234' }),
    });
    operatorCookie = extractSessionCookie(opLogin);
  });

  after(async () => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill('SIGTERM');
      await new Promise((r) => setTimeout(r, 300));
    }
    fs.rmSync(tempDataDir, { recursive: true, force: true });
    fs.rmSync(watchDir, { recursive: true, force: true });
  });

  it('Seeds default profiles, enforces RBAC on Machine editing & Virtual Simulator, and exports .lbrn2 to Watch Folder', async () => {
    const profRes = await fetch(`${baseUrl}/api/laser/profiles`, {
      headers: { Cookie: ownerCookie },
    });
    assert.equal(profRes.status, 200);
    const profData = (await profRes.json()) as {
      machines: MachineProfile[];
      materials: MaterialPreset[];
      jigs: JigProfile[];
    };
    assert.ok(profData.machines.length >= 3);
    assert.ok(profData.materials.length >= 5);
    assert.ok(profData.jigs.length >= 2);

    // Staff CANNOT save machines (403) or run simulator (403)
    const staffMach = await fetch(`${baseUrl}/api/laser/machines`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: staffCookie },
      body: JSON.stringify({
        name: 'Unauthorized Machine',
        bedWidthMm: 300,
        bedHeightMm: 300,
        sMaxCeiling: 500,
      }),
    });
    assert.equal(staffMach.status, 403);

    const staffRun = await fetch(`${baseUrl}/api/laser/sim/virtual-grbl-sim/connect`, {
      method: 'POST',
      headers: { Cookie: staffCookie },
    });
    assert.equal(staffRun.status, 403);

    // Owner creates machine with Watch Folder
    const ownerMach = await fetch(`${baseUrl}/api/laser/machines`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: ownerCookie },
      body: JSON.stringify({
        id: 'co2-watch-test',
        name: 'CO2 Watch Folder Test',
        machineType: 'co2_lightburn',
        bedWidthMm: 600,
        bedHeightMm: 400,
        sMaxCeiling: 1000,
        watchFolderPath: watchDir,
      }),
    });
    assert.equal(ownerMach.status, 200);

    // Create order, auto-nest, compile preflight, and export .lbrn2 to Watch Folder
    const orderRes = await fetch(`${baseUrl}/api/public/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Phase 6 Customer',
        contact: '0899999999',
        deliveryMethod: 'pickup',
        paymentStatus: 'cash',
        pdpaConsent: true,
        items: [{ productCategory: 'keychain', shapeId: 'rounded-rect', hasNfc: false, quantity: 1 }],
      }),
    });
    assert.equal(orderRes.status, 200);

    const nestRes = await fetch(`${baseUrl}/api/laser/auto-nest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: operatorCookie },
      body: JSON.stringify({ jigId: 'jig-icsec-a' }),
    });
    assert.equal(nestRes.status, 200);
    const nested = (await nestRes.json()) as { assignments: Array<Record<string, unknown>> };
    assert.equal(nested.assignments.length, 1);

    const compileRes = await fetch(`${baseUrl}/api/laser/compile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: operatorCookie },
      body: JSON.stringify({
        machineId: 'virtual-grbl-sim',
        jigId: 'jig-icsec-a',
        materialId: 'wood-beech-diode-5w',
        assignments: nested.assignments,
      }),
    });
    assert.equal(compileRes.status, 200);
    const compiled = (await compileRes.json()) as { ok: boolean; preflight: { passed: boolean }; framingGcode: string };
    assert.equal(compiled.ok, true);
    assert.equal(compiled.preflight.passed, true);

    const exportWatchRes = await fetch(`${baseUrl}/api/laser/export/lbrn2`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: operatorCookie },
      body: JSON.stringify({
        machineId: 'co2-watch-test',
        jigId: 'jig-icsec-a',
        materialId: 'wood-co2-60w',
        assignments: nested.assignments,
        sendToWatchFolder: true,
      }),
    });
    assert.equal(exportWatchRes.status, 200);
    const watchData = (await exportWatchRes.json()) as { ok: boolean; writtenPath: string };
    assert.equal(watchData.ok, true);
    assert.ok(fs.existsSync(watchData.writtenPath));

    // Operator runs full Virtual GRBL Simulator flow
    assert.equal(
      (
        await fetch(`${baseUrl}/api/laser/sim/virtual-grbl-sim/connect`, {
          method: 'POST',
          headers: { Cookie: operatorCookie },
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/laser/sim/virtual-grbl-sim/home`, {
          method: 'POST',
          headers: { Cookie: operatorCookie },
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/laser/sim/virtual-grbl-sim/frame`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: operatorCookie },
          body: JSON.stringify({ jigId: 'jig-icsec-a', assignments: nested.assignments }),
        })
      ).status,
      200,
    );
    const simRunRes = await fetch(`${baseUrl}/api/laser/sim/virtual-grbl-sim/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: operatorCookie },
      body: JSON.stringify({
        jigId: 'jig-icsec-a',
        materialId: 'wood-beech-diode-5w',
        assignments: nested.assignments,
        safetyChecklistConfirmed: true,
        tickMs: 10,
      }),
    });
    assert.equal(simRunRes.status, 200);

    await new Promise((r) => setTimeout(r, 150));

    const jobsRes = await fetch(`${baseUrl}/api/laser/jobs`, { headers: { Cookie: ownerCookie } });
    assert.equal(jobsRes.status, 200);
    const jobsJson = (await jobsRes.json()) as { jobs: Array<{ status: string; driverType: string }> };
    assert.ok(jobsJson.jobs.some((j) => j.driverType === 'lightburn_watch_folder'));
    assert.ok(jobsJson.jobs.some((j) => j.driverType === 'virtual_sim'));
  });
});
