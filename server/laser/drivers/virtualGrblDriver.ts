import { validateFirmwareSettings, validateGcodeSafety } from '../safetyValidator.js';
import type { FirmwareCheckResult, GcodePreflightReport, LaserMachineState, MachineProfile } from '../types.js';

export class LaserSafetyError extends Error {
  readonly code: string;
  readonly details?: unknown;

  constructor(code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'LaserSafetyError';
    this.code = code;
    this.details = details;
  }
}

export interface VirtualGrblStatusSnapshot {
  machineId: string;
  state: LaserMachineState;
  connected: boolean;
  homed: boolean;
  framed: boolean;
  position: { x: number; y: number };
  laserPowerS: number;
  progressPct: number;
  currentLine: number;
  totalLines: number;
  firmwareSettings: Record<number, number>;
  firmwareCheck: FirmwareCheckResult | null;
  lastError: string | null;
  txLog: string[];
  updatedAt: string;
}

/**
 * Built-in Virtual GRBL 1.1 Simulator implementing strict pre-flight safety gates,
 * E-Stop halt (`!`, `M5 S0`, `0x18`), and fault injection (`Door:0`, `ALARM:1`, `DISCONNECT`).
 */
export class VirtualGrblDriver {
  readonly machineId: string;
  private state: LaserMachineState = 'DISCONNECTED';
  private homed = false;
  private framed = false;
  private position = { x: 0, y: 0 };
  private laserPowerS = 0;
  private currentLine = 0;
  private totalLines = 0;
  private lines: string[] = [];
  private firmwareSettings: Record<number, number>;
  private firmwareCheck: FirmwareCheckResult | null = null;
  private lastError: string | null = null;
  private txLog: string[] = [];
  private timer: NodeJS.Timeout | null = null;
  private updatedAt = new Date().toISOString();
  private machineSnapshot: MachineProfile | null = null;
  private onCompleteCallback: ((finalStatus: LaserMachineState, reason?: string) => void) | null = null;

  constructor(machineId: string, bedW = 400, bedH = 400) {
    this.machineId = machineId;
    this.firmwareSettings = {
      30: 1000,
      31: 0,
      32: 1,
      110: 6000,
      111: 6000,
      130: bedW,
      131: bedH,
    };
  }

  private appendLog(entry: string): void {
    this.txLog.push(entry);
    if (this.txLog.length > 80) this.txLog.shift();
    this.updatedAt = new Date().toISOString();
  }

  private clearTimer(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  connect(machine: MachineProfile, overrideFirmware?: Record<number, number>): VirtualGrblStatusSnapshot {
    this.clearTimer();
    this.machineSnapshot = machine;
    this.firmwareSettings = {
      ...this.firmwareSettings,
      130: machine.bedWidthMm,
      131: machine.bedHeightMm,
      ...(overrideFirmware || {}),
    };
    this.firmwareCheck = validateFirmwareSettings(this.firmwareSettings, machine);
    this.state = 'IDLE';
    this.homed = !machine.requiresHoming;
    this.framed = false;
    this.laserPowerS = 0;
    this.lastError = this.firmwareCheck.ok ? null : this.firmwareCheck.violations[0]?.message || 'Firmware check failed';
    this.appendLog(`CONNECT -> $$ ($32=${this.firmwareSettings[32]}, $30=${this.firmwareSettings[30]})`);
    return this.getStatus();
  }

  disconnect(): VirtualGrblStatusSnapshot {
    this.clearTimer();
    this.laserPowerS = 0;
    this.state = 'DISCONNECTED';
    this.homed = false;
    this.framed = false;
    this.appendLog('DISCONNECT (M5 S0)');
    return this.getStatus();
  }

  setFirmwareSetting(id: number, value: number): VirtualGrblStatusSnapshot {
    this.firmwareSettings[id] = value;
    if (this.machineSnapshot) {
      this.firmwareCheck = validateFirmwareSettings(this.firmwareSettings, this.machineSnapshot);
    }
    this.appendLog(`$${id}=${value}`);
    return this.getStatus();
  }

  home(machine: MachineProfile): VirtualGrblStatusSnapshot {
    if (this.state === 'DISCONNECTED') {
      throw new LaserSafetyError('LASER_NOT_CONNECTED', 'กรุณาเชื่อมต่อเครื่องก่อนสั่ง Home ($H)');
    }
    if (this.state === 'RUNNING' || this.state === 'FRAMING') {
      throw new LaserSafetyError('LASER_BUSY', 'ไม่สามารถสั่ง Home ขณะเครื่องกำลังทำงานได้');
    }
    this.machineSnapshot = machine;
    this.state = 'HOMING';
    this.laserPowerS = 0;
    this.appendLog('$H');
    this.position = { x: 0, y: 0 };
    this.homed = true;
    this.state = 'IDLE';
    this.lastError = null;
    this.appendLog('ok (Homed at 0.00, 0.00)');
    return this.getStatus();
  }

  runFraming(framingGcode: string, machine: MachineProfile): {
    status: VirtualGrblStatusSnapshot;
    preflight: GcodePreflightReport;
  } {
    if (this.state === 'DISCONNECTED') {
      throw new LaserSafetyError('LASER_NOT_CONNECTED', 'กรุณาเชื่อมต่อเครื่องก่อนทำ Framing Preview');
    }
    this.machineSnapshot = machine;
    this.firmwareCheck = validateFirmwareSettings(this.firmwareSettings, machine);
    if (!this.firmwareCheck.ok) {
      const first = this.firmwareCheck.violations[0];
      throw new LaserSafetyError(first?.code || 'FIRMWARE_CHECK_FAILED', first?.message || 'ตรวจเฟิร์มแวร์ไม่ผ่าน', this.firmwareCheck);
    }

    const preflight = validateGcodeSafety(framingGcode, {
      machine,
      firmwareSettings: this.firmwareSettings,
      materialMaxPowerS: machine.pointerMaxS,
      allowPointerM3: true,
    });
    if (!preflight.passed) {
      throw new LaserSafetyError(
        preflight.violations[0]?.code || 'PREFLIGHT_FAILED',
        preflight.violations[0]?.message || 'Framing G-code ไม่ผ่านเกณฑ์ความปลอดภัย',
        preflight,
      );
    }

    this.state = 'FRAMING';
    this.appendLog('FRAME PREVIEW START (Low Power)');
    this.position = {
      x: preflight.bounds.maxX,
      y: preflight.bounds.maxY,
    };
    this.laserPowerS = 0;
    this.position = { x: 0, y: 0 };
    this.framed = true;
    this.state = 'IDLE';
    this.appendLog('FRAME PREVIEW DONE (M5 S0)');
    return { status: this.getStatus(), preflight };
  }

  armAndRun(params: {
    gcode: string;
    machine: MachineProfile;
    safetyChecklistConfirmed: boolean;
    requireHomed?: boolean;
    requireFramed?: boolean;
    tickMs?: number;
    onComplete?: (finalStatus: LaserMachineState, reason?: string) => void;
  }): { status: VirtualGrblStatusSnapshot; preflight: GcodePreflightReport } {
    const {
      gcode,
      machine,
      safetyChecklistConfirmed,
      requireHomed = machine.requiresHoming,
      requireFramed = true,
      tickMs = 25,
      onComplete,
    } = params;

    if (this.state === 'DISCONNECTED') {
      throw new LaserSafetyError('LASER_NOT_CONNECTED', 'เครื่องยังไม่ได้เชื่อมต่อ');
    }
    if (this.state === 'ALARM' || this.state === 'ESTOP') {
      throw new LaserSafetyError('LASER_LOCKED_STATE', `เครื่องติดสถานะ ${this.state} กรุณาเคลียร์เหตุฉุกเฉินและ Home ใหม่`);
    }
    if (this.state === 'RUNNING') {
      throw new LaserSafetyError('LASER_BUSY', 'กำลังรันงานอื่นอยู่');
    }

    this.machineSnapshot = machine;
    this.firmwareCheck = validateFirmwareSettings(this.firmwareSettings, machine);
    if (!this.firmwareCheck.ok) {
      const first = this.firmwareCheck.violations[0];
      throw new LaserSafetyError(first?.code || 'FIRMWARE_CHECK_FAILED', first?.message || 'ตรวจเฟิร์มแวร์ไม่ผ่าน', this.firmwareCheck);
    }

    if (requireHomed && !this.homed) {
      throw new LaserSafetyError('SAFETY_HOMING_REQUIRED', 'ต้องสั่ง Home ($H) ก่อนเริ่มยิงเลเซอร์');
    }
    if (requireFramed && !this.framed) {
      throw new LaserSafetyError('SAFETY_FRAMING_REQUIRED', 'ต้องทดสอบ Framing Preview ก่อนเริ่มยิงเลเซอร์');
    }
    if (!safetyChecklistConfirmed) {
      throw new LaserSafetyError('SAFETY_CHECKLIST_REQUIRED', 'กรุณายืนยันเช็กลิสต์ความปลอดภัยหน้างานก่อนกดเริ่ม');
    }

    const preflight = validateGcodeSafety(gcode, {
      machine,
      firmwareSettings: this.firmwareSettings,
    });
    if (!preflight.passed) {
      throw new LaserSafetyError(
        preflight.violations[0]?.code || 'PREFLIGHT_FAILED',
        preflight.violations[0]?.message || 'Pre-flight G-code ไม่ผ่านเกณฑ์ความปลอดภัย',
        preflight,
      );
    }

    this.lines = gcode
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith(';'));
    this.currentLine = 0;
    this.totalLines = this.lines.length;
    this.onCompleteCallback = onComplete || null;
    this.state = 'ARMED';
    this.appendLog('ARMED -> START RUNNING');
    this.state = 'RUNNING';
    this.lastError = null;

    this.startStepping(Math.max(5, tickMs));
    return { status: this.getStatus(), preflight };
  }

  private startStepping(tickMs: number): void {
    this.clearTimer();
    const linesPerTick = Math.max(1, Math.ceil(this.totalLines / 40));

    this.timer = setInterval(() => {
      if (this.state !== 'RUNNING') return;

      for (let i = 0; i < linesPerTick && this.currentLine < this.totalLines; i++) {
        const line = this.lines[this.currentLine++];
        const xM = line.match(/\bX\s*(-?\d+(?:\.\d+)?)/i);
        const yM = line.match(/\bY\s*(-?\d+(?:\.\d+)?)/i);
        const sM = line.match(/\bS\s*(\d+(?:\.\d+)?)/i);
        if (xM) this.position.x = Number(xM[1]);
        if (yM) this.position.y = Number(yM[1]);
        if (/\bM5\b/i.test(line)) this.laserPowerS = 0;
        else if (sM) this.laserPowerS = Number(sM[1]);
      }
      this.updatedAt = new Date().toISOString();

      if (this.currentLine >= this.totalLines) {
        this.clearTimer();
        this.laserPowerS = 0;
        this.state = 'COMPLETED';
        this.appendLog('COMPLETED (M5 S0)');
        const cb = this.onCompleteCallback;
        this.onCompleteCallback = null;
        cb?.('COMPLETED');
      }
    }, tickMs);
    if (typeof this.timer.unref === 'function') this.timer.unref();
  }

  pause(): VirtualGrblStatusSnapshot {
    if (this.state !== 'RUNNING') {
      throw new LaserSafetyError('LASER_NOT_RUNNING', 'เครื่องไม่ได้กำลังทำงานอยู่');
    }
    this.clearTimer();
    this.laserPowerS = 0;
    this.state = 'PAUSED';
    this.appendLog('! (Feed Hold) + M5 S0');
    return this.getStatus();
  }

  resume(): VirtualGrblStatusSnapshot {
    if (this.state !== 'PAUSED') {
      throw new LaserSafetyError('LASER_NOT_PAUSED', 'สามารถ Resume ได้เฉพาะขณะเครื่องหยุดชั่วคราว');
    }
    this.state = 'RUNNING';
    this.appendLog('~ (Cycle Start / Resume)');
    this.startStepping(25);
    return this.getStatus();
  }

  /** Instant hardware-equivalent Emergency Stop (`!`, `M5 S0`, `0x18`). */
  estop(reason = 'Operator triggered E-STOP'): VirtualGrblStatusSnapshot {
    this.clearTimer();
    this.laserPowerS = 0;
    this.state = 'ESTOP';
    this.homed = false;
    this.framed = false;
    this.lastError = reason;
    this.appendLog('!');
    this.appendLog('M5 S0');
    this.appendLog('0x18 (Ctrl-X Soft Reset)');
    const cb = this.onCompleteCallback;
    this.onCompleteCallback = null;
    cb?.('ESTOP', reason);
    return this.getStatus();
  }

  /** Simulates safety faults (Door sensor open, Hard Limit ALARM:1, or USB Disconnect). */
  injectFault(fault: 'ALARM:1' | 'Door:0' | 'DISCONNECT'): VirtualGrblStatusSnapshot {
    this.clearTimer();
    this.laserPowerS = 0;
    this.homed = false;
    this.framed = false;

    if (fault === 'DISCONNECT') {
      this.state = 'DISCONNECTED';
      this.lastError = 'USB / Bridge connection lost — auto halted with M5 S0';
      this.appendLog('FAULT: DISCONNECT -> M5 S0');
    } else {
      this.state = 'ALARM';
      this.lastError = fault === 'Door:0' ? 'Safety enclosure door opened (Door:0)' : 'Hard limit triggered (ALARM:1)';
      this.appendLog(`FAULT: ${fault} -> ! -> M5 S0 -> 0x18`);
    }
    const cb = this.onCompleteCallback;
    this.onCompleteCallback = null;
    cb?.(this.state, this.lastError || fault);
    return this.getStatus();
  }

  getStatus(): VirtualGrblStatusSnapshot {
    const progressPct =
      this.totalLines > 0 ? Math.min(100, Math.round((this.currentLine / this.totalLines) * 100)) : 0;
    return {
      machineId: this.machineId,
      state: this.state,
      connected: this.state !== 'DISCONNECTED',
      homed: this.homed,
      framed: this.framed,
      position: { ...this.position },
      laserPowerS: this.laserPowerS,
      progressPct,
      currentLine: this.currentLine,
      totalLines: this.totalLines,
      firmwareSettings: { ...this.firmwareSettings },
      firmwareCheck: this.firmwareCheck,
      lastError: this.lastError,
      txLog: [...this.txLog],
      updatedAt: this.updatedAt,
    };
  }
}

class VirtualGrblManager {
  private readonly drivers = new Map<string, VirtualGrblDriver>();

  getOrCreate(machine: MachineProfile): VirtualGrblDriver {
    let drv = this.drivers.get(machine.id);
    if (!drv) {
      drv = new VirtualGrblDriver(machine.id, machine.bedWidthMm, machine.bedHeightMm);
      this.drivers.set(machine.id, drv);
    }
    return drv;
  }

  getIfExists(machineId: string): VirtualGrblDriver | null {
    return this.drivers.get(machineId) ?? null;
  }
}

export const virtualGrblManager = new VirtualGrblManager();
