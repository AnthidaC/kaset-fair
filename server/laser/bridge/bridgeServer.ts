import crypto from 'node:crypto';
import type http from 'node:http';
import express from 'express';
import { LaserSafetyError } from '../drivers/virtualGrblDriver.js';
import type { MachineProfile } from '../types.js';
import { GrblBridgeController } from './grblStreamer.js';
import {
  listAvailableSerialPorts,
  SerialGrblTransport,
  TcpGrblTransport,
  VirtualBridgeTransport,
  type GrblTransport,
} from './transports.js';

export interface CreateBridgeServerOptions {
  port?: number;
  host?: string;
  pairingToken?: string;
  allowedOrigins?: string[];
  watchdogTimeoutMs?: number;
}

export interface RunningLaserBridge {
  app: express.Express;
  server: http.Server;
  port: number;
  host: string;
  pairingToken: string;
  controller: GrblBridgeController;
  close(): Promise<void>;
}

function generatePairingToken(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += chars[bytes[i] % chars.length];
    if (i === 3) out += '-';
  }
  return out;
}

function isOriginAllowed(origin: string, allowedOrigins: string[]): boolean {
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;
  return allowedOrigins.includes(origin);
}

/**
 * Starts the Local Laser Bridge HTTP + SSE Agent bound to 127.0.0.1 by default.
 * Enforces Physical Presence via a local pairing token (`X-Bridge-Token`) on all control endpoints.
 */
export async function createLaserBridgeServer(options: CreateBridgeServerOptions = {}): Promise<RunningLaserBridge> {
  const requestedHost = options.host || process.env.BRIDGE_HOST || '127.0.0.1';
  const allowLan = process.env.BRIDGE_ALLOW_LAN === 'true';
  if (!allowLan && requestedHost !== '127.0.0.1' && requestedHost !== 'localhost') {
    throw new Error('เพื่อความปลอดภัย Local Laser Bridge ต้อง Bind ที่ 127.0.0.1 เท่านั้น (เว้นแต่ตั้งค่า BRIDGE_ALLOW_LAN=true)');
  }

  const pairingToken = options.pairingToken || process.env.BRIDGE_PAIRING_TOKEN || generatePairingToken();
  const allowedOrigins = options.allowedOrigins || [];
  const controller = new GrblBridgeController();
  if (typeof options.watchdogTimeoutMs === 'number') {
    controller.setWatchdogTimeoutMs(options.watchdogTimeoutMs);
  }

  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && isOriginAllowed(origin, allowedOrigins)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Bridge-Token');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/healthz', (_req, res) => {
    res.json({ ok: true, bind: requestedHost, version: '6.2' });
  });

  // Physical Presence Pairing Token Guard
  app.use('/api/bridge', (req, res, next) => {
    const supplied =
      String(req.headers['x-bridge-token'] || '').trim() ||
      (typeof req.query.token === 'string' ? req.query.token.trim() : '');
    if (!supplied || supplied !== pairingToken) {
      res.status(401).json({
        error: 'ต้องระบุ Pairing Token จากหน้าต่าง Local Laser Bridge บนเครื่องที่ต่อสายเลเซอร์',
        code: 'BRIDGE_PAIRING_REQUIRED',
      });
      return;
    }
    next();
  });

  function sendBridgeError(res: express.Response, err: unknown, fallback: string): void {
    if (err instanceof LaserSafetyError) {
      res.status(400).json({ error: err.message, code: err.code, details: err.details });
      return;
    }
    res.status(400).json({ error: err instanceof Error ? err.message : fallback });
  }

  app.get('/api/bridge/ports', async (_req, res) => {
    const result = await listAvailableSerialPorts();
    res.json(result);
  });

  app.get('/api/bridge/status', (_req, res) => {
    res.json({ ok: true, status: controller.getStatus() });
  });

  app.get('/api/bridge/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (data: unknown) => {
      res.write(`event: status\ndata: ${JSON.stringify(data)}\n\n`);
    };

    writeEvent(controller.getStatus());
    const unsub = controller.subscribe((snap) => writeEvent(snap));
    const keepalive = setInterval(() => {
      res.write(': ping\n\n');
    }, 15_000);

    req.on('close', () => {
      clearInterval(keepalive);
      unsub();
    });
  });

  app.post('/api/bridge/connect', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        transport?: 'serial' | 'tcp' | 'virtual';
        path?: string;
        baudRate?: number;
        host?: string;
        port?: number;
        machine?: MachineProfile;
      };
      const machine = body.machine;
      if (!machine || !machine.id) {
        res.status(400).json({ error: 'กรุณาส่งข้อมูล MachineProfile' });
        return;
      }

      let transport: GrblTransport;
      if (body.transport === 'tcp') {
        transport = new TcpGrblTransport(body.host || '127.0.0.1', Number(body.port) || 23);
      } else if (body.transport === 'serial') {
        transport = new SerialGrblTransport(body.path || '', Number(body.baudRate) || 115200);
      } else {
        transport = new VirtualBridgeTransport(machine.bedWidthMm, machine.bedHeightMm);
      }

      const status = await controller.connect(transport, machine);
      res.json({ ok: true, status });
    } catch (err) {
      sendBridgeError(res, err, 'เชื่อมต่อผ่าน Bridge ไม่สำเร็จ');
    }
  });

  app.post('/api/bridge/disconnect', async (_req, res) => {
    const status = await controller.disconnect();
    res.json({ ok: true, status });
  });

  app.post('/api/bridge/home', async (_req, res) => {
    try {
      const status = await controller.home();
      res.json({ ok: true, status });
    } catch (err) {
      sendBridgeError(res, err, 'สั่ง Home ไม่สำเร็จ');
    }
  });

  app.post('/api/bridge/frame', async (req, res) => {
    try {
      const body = (req.body || {}) as { framingGcode?: string };
      if (!body.framingGcode) {
        res.status(400).json({ error: 'กรุณาส่ง framingGcode' });
        return;
      }
      const result = await controller.runFraming(body.framingGcode);
      res.json({ ok: true, ...result });
    } catch (err) {
      sendBridgeError(res, err, 'ทำ Framing Preview ไม่สำเร็จ');
    }
  });

  app.post('/api/bridge/run', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        gcode?: string;
        safetyChecklistConfirmed?: boolean;
        requireHomed?: boolean;
        requireFramed?: boolean;
        waitForCompletion?: boolean;
      };
      if (!body.gcode) {
        res.status(400).json({ error: 'กรุณาส่งคำสั่ง G-code' });
        return;
      }
      const result = await controller.armAndRun({
        gcode: body.gcode,
        safetyChecklistConfirmed: Boolean(body.safetyChecklistConfirmed),
        requireHomed: body.requireHomed,
        requireFramed: body.requireFramed,
        waitForCompletion: Boolean(body.waitForCompletion),
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      sendBridgeError(res, err, 'สั่งเริ่มยิงผ่าน Bridge ไม่สำเร็จ');
    }
  });

  app.post('/api/bridge/pause', (_req, res) => {
    try {
      const status = controller.pause();
      res.json({ ok: true, status });
    } catch (err) {
      sendBridgeError(res, err, 'Pause ไม่สำเร็จ');
    }
  });

  app.post('/api/bridge/resume', (_req, res) => {
    try {
      const status = controller.resume();
      res.json({ ok: true, status });
    } catch (err) {
      sendBridgeError(res, err, 'Resume ไม่สำเร็จ');
    }
  });

  app.post('/api/bridge/estop', (req, res) => {
    const body = (req.body || {}) as { reason?: string };
    const status = controller.estop(body.reason || 'Operator triggered Bridge E-STOP');
    res.json({ ok: true, status });
  });

  app.post('/api/bridge/pointer', async (req, res) => {
    try {
      const body = (req.body || {}) as { on?: boolean; timeoutMs?: number };
      const status = await controller.setPointer(Boolean(body.on), undefined, body.timeoutMs);
      res.json({ ok: true, status });
    } catch (err) {
      sendBridgeError(res, err, 'สั่งงาน Pointer ไม่สำเร็จ');
    }
  });

  app.post('/api/bridge/console', async (req, res) => {
    try {
      const body = (req.body || {}) as { command?: string };
      const status = await controller.sendRawCommand(body.command || '');
      res.json({ ok: true, status });
    } catch (err) {
      sendBridgeError(res, err, 'ส่งคำสั่ง Console ไม่สำเร็จ');
    }
  });

  app.post('/api/bridge/heartbeat', (_req, res) => {
    controller.recordHeartbeat();
    res.json({ ok: true });
  });

  const targetPort = options.port ?? 3880;
  const server = await new Promise<http.Server>((resolve, reject) => {
    const srv = app.listen(targetPort, requestedHost, () => resolve(srv));
    srv.on('error', reject);
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : targetPort;

  return {
    app,
    server,
    port: actualPort,
    host: requestedHost,
    pairingToken,
    controller,
    async close() {
      await controller.disconnect();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
