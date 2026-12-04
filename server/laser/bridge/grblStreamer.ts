import { LaserSafetyError } from '../drivers/virtualGrblDriver.js';
import { validateFirmwareSettings, validateGcodeSafety, validateRawConsoleCommand } from '../safetyValidator.js';
import type { FirmwareCheckResult, GcodePreflightReport, LaserMachineState, MachineProfile } from '../types.js';
import type { GrblTransport } from './transports.js';

const GRBL_RX_BUFFER_BYTES = 127;

export interface BridgeStatusSnapshot {
  machineId: string | null;
  transportKind: string | null;
  state: LaserMachineState;
  connected: boolean;
  homed: boolean;
  framed: boolean;
  pointerOn: boolean;
  position: { x: number; y: number };
  laserPowerS: number;
  inFlightBytes: number;
  progressPct: number;
  currentLine: number;
  totalLines: number;
  firmwareSettings: Record<number, number>;
  firmwareCheck: FirmwareCheckResult | null;
  lastError: string | null;
  logs: string[];
  updatedAt: string;
}

interface PendingWaiter {
  match: (line: string) => boolean;
  resolve: (line: string) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

/**
 * Production GRBL 1.1 controller over USB Serial, TCP Telnet (grblHAL/FluidNC), or Virtual transport.
 * Implements official 127-byte character-counting RX streaming, firmware handshake (`$$`),
 * pointer auto-off safety timer, heartbeat watchdog, and sub-millisecond E-STOP/Fault interlocks.
 */
export class GrblBridgeController {
  private transport: GrblTransport | null = null;
  private machine: MachineProfile | null = null;
  private state: LaserMachineState = 'DISCONNECTED';
  private homed = false;
  private framed = false;
  private pointerOn = false;
  private position = { x: 0, y: 0 };
  private laserPowerS = 0;

  private firmwareSettings: Record<number, number> = {};
  private firmwareCheck: FirmwareCheckResult | null = null;
  private lastError: string | null = null;
  private logs: string[] = [];
  private updatedAt = new Date().toISOString();

  // Character-counting RX streamer state
  private streamQueue: string[] = [];
  private streamTotal = 0;
  private streamSentCount = 0;
  private streamAckedCount = 0;
  private sentLineLengths: number[] = [];
  private inFlightBytes = 0;
  private maxObservedInFlightBytes = 0;
  private streamMode: 'none' | 'framing' | 'running' = 'none';
  private streamResolve: (() => void) | null = null;
  private streamReject: ((err: Error) => void) | null = null;

  private statusPollTimer: NodeJS.Timeout | null = null;
  private pointerTimer: NodeJS.Timeout | null = null;
  private watchdogTimer: NodeJS.Timeout | null = null;
  private lastHeartbeatAt = Date.now();
  private watchdogTimeoutMs = 0;

  private waiters: PendingWaiter[] = [];
  private subscribers = new Set<(snap: BridgeStatusSnapshot) => void>();

  private addLog(msg: string): void {
    this.logs.push(msg);
    if (this.logs.length > 100) this.logs.shift();
    this.updatedAt = new Date().toISOString();
    this.notify();
  }

  private notify(): void {
    const snap = this.getStatus();
    for (const cb of this.subscribers) {
      try {
        cb(snap);
      } catch {
        // ignore subscriber callback error
      }
    }
  }

  subscribe(cb: (snap: BridgeStatusSnapshot) => void): () => void {
    this.subscribers.add(cb);
    return () => {
      this.subscribers.delete(cb);
    };
  }

  getMaxObservedInFlightBytes(): number {
    return this.maxObservedInFlightBytes;
  }

  getStatus(): BridgeStatusSnapshot {
    const progressPct =
      this.streamTotal > 0 ? Math.min(100, Math.round((this.streamAckedCount / this.streamTotal) * 100)) : 0;
    return {
      machineId: this.machine?.id ?? null,
      transportKind: this.transport?.kind ?? null,
      state: this.state,
      connected: Boolean(this.transport?.isConnected()) && this.state !== 'DISCONNECTED',
      homed: this.homed,
      framed: this.framed,
      pointerOn: this.pointerOn,
      position: { ...this.position },
      laserPowerS: this.laserPowerS,
      inFlightBytes: this.inFlightBytes,
      progressPct,
      currentLine: this.streamAckedCount,
      totalLines: this.streamTotal,
      firmwareSettings: { ...this.firmwareSettings },
      firmwareCheck: this.firmwareCheck,
      lastError: this.lastError,
      logs: [...this.logs],
      updatedAt: this.updatedAt,
    };
  }

  setWatchdogTimeoutMs(ms: number): void {
    this.watchdogTimeoutMs = Math.max(0, ms);
    this.lastHeartbeatAt = Date.now();
    this.clearWatchdogTimer();
    if (this.watchdogTimeoutMs > 0 && this.state === 'RUNNING') {
      this.startWatchdogTimer();
    }
  }

  recordHeartbeat(): void {
    this.lastHeartbeatAt = Date.now();
  }

  private clearTimers(): void {
    if (this.statusPollTimer) {
      clearInterval(this.statusPollTimer);
      this.statusPollTimer = null;
    }
    this.clearPointerTimer();
    this.clearWatchdogTimer();
  }

  private clearPointerTimer(): void {
    if (this.pointerTimer) {
      clearTimeout(this.pointerTimer);
      this.pointerTimer = null;
    }
  }

  private clearWatchdogTimer(): void {
    if (this.watchdogTimer) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }

  private startWatchdogTimer(): void {
    this.clearWatchdogTimer();
    if (this.watchdogTimeoutMs <= 0) return;
    this.watchdogTimer = setInterval(() => {
      if (this.state === 'RUNNING' && Date.now() - this.lastHeartbeatAt > this.watchdogTimeoutMs) {
        this.estop('UI Heartbeat timeout — auto-halted by Bridge watchdog');
      }
    }, Math.max(50, Math.min(500, Math.floor(this.watchdogTimeoutMs / 3))));
    if (typeof this.watchdogTimer.unref === 'function') this.watchdogTimer.unref();
  }

  private handleIncomingLine(line: string): void {
    // Parse real-time GRBL status report: <Idle|MPos:0.000,0.000,0.000|FS:0,0>
    if (line.startsWith('<') && line.endsWith('>')) {
      const inner = line.slice(1, -1);
      const parts = inner.split('|');
      const rawState = parts[0] || '';
      if (rawState.startsWith('Door')) {
        this.handleSafetyFault(`Door sensor triggered (${rawState})`);
        return;
      }
      if (rawState.startsWith('Alarm')) {
        this.handleSafetyFault(`Controller Alarm (${rawState})`);
        return;
      }
      for (const part of parts.slice(1)) {
        if (part.startsWith('MPos:') || part.startsWith('WPos:')) {
          const coords = part.slice(5).split(',').map(Number);
          if (Number.isFinite(coords[0])) this.position.x = coords[0];
          if (Number.isFinite(coords[1])) this.position.y = coords[1];
        } else if (part.startsWith('FS:')) {
          const fsVals = part.slice(3).split(',').map(Number);
          if (Number.isFinite(fsVals[1]) && this.state === 'RUNNING') {
            this.laserPowerS = fsVals[1];
          }
        }
      }
      this.notify();
      return;
    }

    // Check firmware settings lines: $32=1
    const settingMatch = line.match(/^\$(\d+)=(\d+(?:\.\d+)?)$/);
    if (settingMatch) {
      this.firmwareSettings[Number(settingMatch[1])] = Number(settingMatch[2]);
      if (this.machine) {
        this.firmwareCheck = validateFirmwareSettings(this.firmwareSettings, this.machine);
      }
      return;
    }

    // Real-time ALARM: or Door: message
    if (/^ALARM:/i.test(line) || /\bDoor:/i.test(line)) {
      this.handleSafetyFault(line);
      return;
    }

    // Wake explicit command waiters first when idle (not streaming RX queue)
    if (this.streamMode === 'none' && this.waiters.length > 0) {
      for (let i = 0; i < this.waiters.length; i++) {
        const w = this.waiters[i];
        if (w.match(line)) {
          this.waiters.splice(i, 1);
          clearTimeout(w.timer);
          w.resolve(line);
          return;
        }
      }
    }

    // RX character-counting acknowledgment during active stream
    if (this.streamMode !== 'none' && (line === 'ok' || /^error:\d+/i.test(line))) {
      const ackLen = this.sentLineLengths.shift() ?? 0;
      this.inFlightBytes = Math.max(0, this.inFlightBytes - ackLen);
      this.streamAckedCount++;

      if (/^error:/i.test(line)) {
        this.handleSafetyFault(`Controller rejected G-code line (${line})`);
        return;
      }

      this.pumpStream();
      this.notify();

      if (this.streamQueue.length === 0 && this.sentLineLengths.length === 0) {
        const prevMode = this.streamMode;
        const resolveFn = this.streamResolve;
        this.streamMode = 'none';
        this.streamResolve = null;
        this.streamReject = null;
        this.laserPowerS = 0;
        this.clearWatchdogTimer();
        if (prevMode === 'framing') {
          this.framed = true;
          this.state = 'IDLE';
          this.addLog('FRAME PREVIEW DONE (M5 S0)');
        } else if (prevMode === 'running') {
          this.state = 'COMPLETED';
          this.addLog('JOB COMPLETED (M5 S0)');
        }
        resolveFn?.();
      }
    }
  }

  private handleSafetyFault(reason: string): void {
    this.clearPointerTimer();
    this.clearWatchdogTimer();
    this.pointerOn = false;
    this.laserPowerS = 0;
    this.homed = false;
    this.framed = false;
    this.lastError = reason;

    const rejectFn = this.streamReject;
    this.resetStreamState();

    if (this.transport?.isConnected()) {
      this.transport.write('!');
      this.transport.write('M5 S0\n');
      this.transport.write('\x18');
    }
    this.state = 'ALARM';
    this.addLog(`SAFETY HALT (${reason}) -> ! -> M5 S0 -> 0x18`);
    rejectFn?.(new LaserSafetyError('LASER_SAFETY_FAULT', reason));
  }

  private resetStreamState(): void {
    this.streamMode = 'none';
    this.streamQueue = [];
    this.sentLineLengths = [];
    this.inFlightBytes = 0;
    this.streamResolve = null;
    this.streamReject = null;
  }

  private sendAndWaitOk(line: string, timeoutMs = 4000): Promise<string> {
    if (!this.transport?.isConnected()) {
      return Promise.reject(new LaserSafetyError('LASER_NOT_CONNECTED', 'เครื่องยังไม่ได้เชื่อมต่อ'));
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.waiters.findIndex((w) => w.timer === timer);
        if (idx !== -1) this.waiters.splice(idx, 1);
        reject(new Error(`Timeout waiting for ok on "${line}"`));
      }, timeoutMs);
      this.waiters.push({
        match: (resp) => resp === 'ok' || /^error:/i.test(resp),
        resolve: (resp) => {
          if (/^error:/i.test(resp)) reject(new Error(resp));
          else resolve(resp);
        },
        reject,
        timer,
      });
      this.transport!.write(`${line}\n`);
    });
  }

  private pumpStream(): void {
    if (!this.transport?.isConnected()) return;
    while (this.streamQueue.length > 0) {
      const next = this.streamQueue[0];
      const byteLen = Buffer.byteLength(`${next}\n`, 'utf8');
      if (this.inFlightBytes + byteLen > GRBL_RX_BUFFER_BYTES) {
        break;
      }
      this.streamQueue.shift();
      this.sentLineLengths.push(byteLen);
      this.inFlightBytes += byteLen;
      if (this.inFlightBytes > this.maxObservedInFlightBytes) {
        this.maxObservedInFlightBytes = this.inFlightBytes;
      }
      this.streamSentCount++;

      // Track current position/S for live bed telemetry
      const upper = next.toUpperCase();
      const xM = upper.match(/X\s*(-?\d+(?:\.\d+)?)/);
      const yM = upper.match(/Y\s*(-?\d+(?:\.\d+)?)/);
      const sM = upper.match(/S\s*(\d+(?:\.\d+)?)/);
      if (xM) this.position.x = Number(xM[1]);
      if (yM) this.position.y = Number(yM[1]);
      if (/\bM0?5\b/.test(upper)) this.laserPowerS = 0;
      else if (sM && this.streamMode === 'running') this.laserPowerS = Number(sM[1]);

      this.transport.write(`${next}\n`);
    }
  }

  async connect(transport: GrblTransport, machine: MachineProfile): Promise<BridgeStatusSnapshot> {
    await this.disconnect();

    this.transport = transport;
    this.machine = machine;
    this.firmwareSettings = {};
    this.firmwareCheck = null;
    this.lastError = null;
    this.homed = !machine.requiresHoming;
    this.framed = false;
    this.pointerOn = false;
    this.laserPowerS = 0;

    transport.onLine((line) => this.handleIncomingLine(line));
    transport.onDisconnect((reason) => {
      if (this.state !== 'DISCONNECTED') {
        const rejectFn = this.streamReject;
        this.clearTimers();
        this.resetStreamState();
        this.laserPowerS = 0;
        this.pointerOn = false;
        this.homed = false;
        this.framed = false;
        this.state = 'DISCONNECTED';
        this.lastError = `Disconnected: ${reason}`;
        this.addLog(`DISCONNECTED (${reason})`);
        rejectFn?.(new LaserSafetyError('LASER_DISCONNECTED', this.lastError));
      }
    });

    await transport.connect();
    this.state = 'IDLE';

    // Query firmware parameters $$ to verify $32=1, $30, $130, $131
    try {
      await this.sendAndWaitOk('$$', 3000);
    } catch {
      // Allow handshake check below to report missing firmware settings if needed
    }
    this.firmwareCheck = validateFirmwareSettings(this.firmwareSettings, machine);
    if (!this.firmwareCheck.ok) {
      this.lastError = this.firmwareCheck.violations[0]?.message || 'Firmware check failed';
    }

    this.statusPollTimer = setInterval(() => {
      if (this.transport?.isConnected()) {
        this.transport.write('?');
      }
    }, 250);
    if (typeof this.statusPollTimer.unref === 'function') this.statusPollTimer.unref();

    this.addLog(`CONNECTED (${transport.kind}) -> $$ verified ($32=${this.firmwareSettings[32] ?? '?'})`);
    return this.getStatus();
  }

  async disconnect(): Promise<BridgeStatusSnapshot> {
    this.clearTimers();
    const rejectFn = this.streamReject;
    this.resetStreamState();
    this.laserPowerS = 0;
    this.pointerOn = false;
    this.homed = false;
    this.framed = false;
    this.state = 'DISCONNECTED';

    if (this.transport) {
      if (this.transport.isConnected()) {
        try {
          this.transport.write('M5 S0\n');
        } catch {
          // ignore
        }
      }
      await this.transport.disconnect().catch(() => {});
      this.transport = null;
    }
    rejectFn?.(new LaserSafetyError('LASER_DISCONNECTED', 'Disconnected'));
    this.notify();
    return this.getStatus();
  }

  async home(): Promise<BridgeStatusSnapshot> {
    if (!this.transport?.isConnected() || !this.machine) {
      throw new LaserSafetyError('LASER_NOT_CONNECTED', 'กรุณาเชื่อมต่อเครื่องก่อนสั่ง Home ($H)');
    }
    if (this.streamMode !== 'none') {
      throw new LaserSafetyError('LASER_BUSY', 'ไม่สามารถสั่ง Home ขณะเครื่องกำลังทำงานได้');
    }
    this.state = 'HOMING';
    this.laserPowerS = 0;
    this.notify();
    await this.sendAndWaitOk('$H', 20_000);
    this.position = { x: 0, y: 0 };
    this.homed = true;
    this.state = 'IDLE';
    this.lastError = null;
    this.addLog('$H -> Homed (0.00, 0.00)');
    return this.getStatus();
  }

  async runFraming(framingGcode: string): Promise<{ status: BridgeStatusSnapshot; preflight: GcodePreflightReport }> {
    if (!this.transport?.isConnected() || !this.machine) {
      throw new LaserSafetyError('LASER_NOT_CONNECTED', 'กรุณาเชื่อมต่อเครื่องก่อนทำ Framing Preview');
    }
    if (this.streamMode !== 'none') {
      throw new LaserSafetyError('LASER_BUSY', 'เครื่องกำลังทำงานอื่นอยู่');
    }

    this.firmwareCheck = validateFirmwareSettings(this.firmwareSettings, this.machine);
    if (!this.firmwareCheck.ok) {
      const first = this.firmwareCheck.violations[0];
      throw new LaserSafetyError(first?.code || 'FIRMWARE_CHECK_FAILED', first?.message || 'ตรวจเฟิร์มแวร์ไม่ผ่าน', this.firmwareCheck);
    }

    const preflight = validateGcodeSafety(framingGcode, {
      machine: this.machine,
      firmwareSettings: this.firmwareSettings,
      materialMaxPowerS: this.machine.pointerMaxS,
      allowPointerM3: true,
    });
    if (!preflight.passed) {
      throw new LaserSafetyError(
        preflight.violations[0]?.code || 'PREFLIGHT_FAILED',
        preflight.violations[0]?.message || 'Framing G-code ไม่ผ่านเกณฑ์ความปลอดภัย',
        preflight,
      );
    }

    await this.streamLines(framingGcode, 'framing');
    return { status: this.getStatus(), preflight };
  }

  async armAndRun(params: {
    gcode: string;
    safetyChecklistConfirmed: boolean;
    requireHomed?: boolean;
    requireFramed?: boolean;
    waitForCompletion?: boolean;
  }): Promise<{ status: BridgeStatusSnapshot; preflight: GcodePreflightReport }> {
    if (!this.transport?.isConnected() || !this.machine) {
      throw new LaserSafetyError('LASER_NOT_CONNECTED', 'กรุณาเชื่อมต่อเครื่องผ่าน Bridge ก่อน');
    }
    if (this.state === 'ALARM' || this.state === 'ESTOP') {
      throw new LaserSafetyError('LASER_LOCKED_STATE', `เครื่องติดสถานะ ${this.state} กรุณาเคลียร์เหตุฉุกเฉินและสั่ง Home ใหม่`);
    }
    if (this.streamMode !== 'none') {
      throw new LaserSafetyError('LASER_BUSY', 'กำลังรันงานอื่นอยู่');
    }

    this.firmwareCheck = validateFirmwareSettings(this.firmwareSettings, this.machine);
    if (!this.firmwareCheck.ok) {
      const first = this.firmwareCheck.violations[0];
      throw new LaserSafetyError(first?.code || 'FIRMWARE_CHECK_FAILED', first?.message || 'ตรวจเฟิร์มแวร์ไม่ผ่าน', this.firmwareCheck);
    }

    const requireHomed = params.requireHomed ?? this.machine.requiresHoming;
    const requireFramed = params.requireFramed ?? true;
    if (requireHomed && !this.homed) {
      throw new LaserSafetyError('SAFETY_HOMING_REQUIRED', 'ต้องสั่ง Home ($H) ก่อนเริ่มยิงเลเซอร์');
    }
    if (requireFramed && !this.framed) {
      throw new LaserSafetyError('SAFETY_FRAMING_REQUIRED', 'ต้องทดสอบ Framing Preview ก่อนเริ่มยิงเลเซอร์');
    }
    if (!params.safetyChecklistConfirmed) {
      throw new LaserSafetyError('SAFETY_CHECKLIST_REQUIRED', 'กรุณายืนยันเช็กลิสต์ความปลอดภัยหน้างานก่อน');
    }

    const preflight = validateGcodeSafety(params.gcode, {
      machine: this.machine,
      firmwareSettings: this.firmwareSettings,
    });
    if (!preflight.passed) {
      throw new LaserSafetyError(
        preflight.violations[0]?.code || 'PREFLIGHT_FAILED',
        preflight.violations[0]?.message || 'Pre-flight G-code ไม่ผ่านเกณฑ์ความปลอดภัย',
        preflight,
      );
    }

    this.setPointer(false, this.machine).catch(() => {});
    this.lastHeartbeatAt = Date.now();
    this.startWatchdogTimer();

    const promise = this.streamLines(params.gcode, 'running');
    if (params.waitForCompletion) {
      await promise;
    } else {
      promise.catch(() => {});
    }

    return { status: this.getStatus(), preflight };
  }

  private streamLines(gcode: string, mode: 'framing' | 'running'): Promise<void> {
    const cleanLines = gcode
      .split(/\r?\n/)
      .map((l) => l.replace(/;.*$/g, '').replace(/\([^)]*\)/g, '').trim())
      .filter(Boolean);

    if (cleanLines.length === 0) {
      return Promise.reject(new LaserSafetyError('PREFLIGHT_EMPTY_GCODE', 'ไม่พบคำสั่ง G-code'));
    }

    this.streamQueue = cleanLines;
    this.streamTotal = cleanLines.length;
    this.streamSentCount = 0;
    this.streamAckedCount = 0;
    this.sentLineLengths = [];
    this.inFlightBytes = 0;
    this.streamMode = mode;
    this.state = mode === 'framing' ? 'FRAMING' : 'RUNNING';
    this.lastError = null;

    this.addLog(mode === 'framing' ? 'FRAME PREVIEW START' : `JOB START (${cleanLines.length} lines, RX<=127B)`);

    return new Promise<void>((resolve, reject) => {
      this.streamResolve = resolve;
      this.streamReject = reject;
      this.pumpStream();
    });
  }

  async setPointer(on: boolean, machine?: MachineProfile, timeoutMs = 60_000): Promise<BridgeStatusSnapshot> {
    const activeMach = machine || this.machine;
    if (!this.transport?.isConnected() || !activeMach) {
      throw new LaserSafetyError('LASER_NOT_CONNECTED', 'กรุณาเชื่อมต่อเครื่องก่อนใช้งาน Pointer');
    }
    this.clearPointerTimer();

    if (!on) {
      this.transport.write('M5 S0\n');
      this.pointerOn = false;
      this.laserPowerS = 0;
      this.addLog('POINTER OFF (M5 S0)');
      return this.getStatus();
    }

    if (this.streamMode !== 'none') {
      throw new LaserSafetyError('LASER_BUSY', 'ไม่สามารถเปิด Pointer ระหว่างกำลังยิงงานได้');
    }

    const ptrS = Math.max(1, Math.min(activeMach.pointerMaxS, 20));
    this.transport.write(`M3 S${ptrS}\n`);
    this.pointerOn = true;
    this.laserPowerS = ptrS;
    this.addLog(`POINTER ON (M3 S${ptrS}, auto-off ${timeoutMs}ms)`);

    this.pointerTimer = setTimeout(() => {
      if (this.pointerOn && this.transport?.isConnected()) {
        this.transport.write('M5 S0\n');
        this.pointerOn = false;
        this.laserPowerS = 0;
        this.addLog('POINTER AUTO-OFF TIMEOUT (M5 S0)');
      }
    }, Math.max(20, timeoutMs));
    if (typeof this.pointerTimer.unref === 'function') this.pointerTimer.unref();

    return this.getStatus();
  }

  async sendRawCommand(command: string): Promise<BridgeStatusSnapshot> {
    if (!this.transport?.isConnected() || !this.machine) {
      throw new LaserSafetyError('LASER_NOT_CONNECTED', 'กรุณาเชื่อมต่อเครื่องก่อน');
    }
    const check = validateRawConsoleCommand(command, this.machine);
    if (!check.allowed) {
      throw new LaserSafetyError('RAW_COMMAND_BLOCKED', check.reason || 'คำสั่งถูกบล็อกเพื่อความปลอดภัย');
    }
    await this.sendAndWaitOk(command.trim(), 4000);
    this.addLog(`CONSOLE > ${command.trim()}`);
    return this.getStatus();
  }

  pause(): BridgeStatusSnapshot {
    if (this.state !== 'RUNNING') {
      throw new LaserSafetyError('LASER_NOT_RUNNING', 'เครื่องไม่ได้กำลังรันงาน');
    }
    this.transport?.write('!');
    this.laserPowerS = 0;
    this.state = 'PAUSED';
    this.addLog('! (Feed Hold)');
    return this.getStatus();
  }

  resume(): BridgeStatusSnapshot {
    if (this.state !== 'PAUSED') {
      throw new LaserSafetyError('LASER_NOT_PAUSED', 'สามารถ Resume ได้เฉพาะขณะหยุดชั่วคราว');
    }
    this.lastHeartbeatAt = Date.now();
    this.transport?.write('~');
    this.state = 'RUNNING';
    this.addLog('~ (Resume)');
    return this.getStatus();
  }

  estop(reason = 'Operator triggered Bridge E-STOP'): BridgeStatusSnapshot {
    this.clearPointerTimer();
    this.clearWatchdogTimer();
    this.pointerOn = false;
    this.laserPowerS = 0;
    this.homed = false;
    this.framed = false;
    this.lastError = reason;

    const rejectFn = this.streamReject;
    this.resetStreamState();

    if (this.transport?.isConnected()) {
      this.transport.write('!');
      this.transport.write('M5 S0\n');
      this.transport.write('\x18');
    }

    this.state = 'ESTOP';
    this.addLog(`E-STOP (${reason}) -> ! -> M5 S0 -> 0x18`);
    rejectFn?.(new LaserSafetyError('LASER_ESTOP', reason));
    return this.getStatus();
  }
}
