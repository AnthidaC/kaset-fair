import net from 'node:net';

export interface GrblTransport {
  readonly kind: 'serial' | 'tcp' | 'virtual';
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  write(data: string): void;
  onLine(cb: (line: string) => void): void;
  onDisconnect(cb: (reason: string) => void): void;
  isConnected(): boolean;
}

export interface SerialPortSummary {
  path: string;
  manufacturer?: string;
  serialNumber?: string;
  vendorId?: string;
  productId?: string;
}

type DynamicSerialPortModule = {
  SerialPort: {
    new (opts: { path: string; baudRate: number; autoOpen: boolean }): {
      isOpen: boolean;
      open(cb: (err?: Error | null) => void): void;
      close(cb?: (err?: Error | null) => void): void;
      write(data: string, cb?: (err?: Error | null) => void): void;
      on(event: 'data', cb: (chunk: Buffer) => void): void;
      on(event: 'close', cb: () => void): void;
      on(event: 'error', cb: (err: Error) => void): void;
    };
    list(): Promise<SerialPortSummary[]>;
  };
};

async function loadSerialPortModule(): Promise<DynamicSerialPortModule | null> {
  try {
    const modName = 'serialport';
    const mod = (await import(modName)) as DynamicSerialPortModule;
    if (mod && typeof mod.SerialPort === 'function') return mod;
    return null;
  } catch {
    return null;
  }
}

/**
 * Enumerates USB Serial/COM ports if `serialport` is installed on the laser host machine.
 * Never throws when `serialport` is absent on cloud/CI servers.
 */
export async function listAvailableSerialPorts(): Promise<{
  available: boolean;
  ports: SerialPortSummary[];
  installHint?: string;
}> {
  const mod = await loadSerialPortModule();
  if (!mod) {
    return {
      available: false,
      ports: [],
      installHint: 'ติดตั้ง "npm install serialport" บนเครื่องคอมที่ต่อสาย USB เลเซอร์เพื่อเปิดใช้ COM Port',
    };
  }
  try {
    const ports = await mod.SerialPort.list();
    return { available: true, ports };
  } catch (err) {
    return {
      available: false,
      ports: [],
      installHint: err instanceof Error ? err.message : 'ไม่สามารถสแกน COM Port ได้',
    };
  }
}

function attachLineSplitter(onChunk: (cb: (chunk: Buffer | string) => void) => void, emitLine: (line: string) => void) {
  let buf = '';
  onChunk((chunk) => {
    buf += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
    const parts = buf.split(/\r?\n/);
    buf = parts.pop() ?? '';
    for (const part of parts) {
      const trimmed = part.trim();
      if (trimmed) emitLine(trimmed);
    }
  });
}

/** TCP Telnet transport for grblHAL / FluidNC controllers (default port 23). */
export class TcpGrblTransport implements GrblTransport {
  readonly kind = 'tcp' as const;
  private socket: net.Socket | null = null;
  private connected = false;
  private lineListeners: Array<(line: string) => void> = [];
  private disconnectListeners: Array<(reason: string) => void> = [];

  constructor(
    private readonly host: string,
    private readonly port = 23,
  ) {}

  connect(): Promise<void> {
    if (this.connected && this.socket) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const sock = new net.Socket();
      let settled = false;
      sock.setNoDelay(true);

      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          sock.destroy();
          reject(new Error(`เชื่อมต่อ TCP ${this.host}:${this.port} เกินเวลา`));
        }
      }, 5000);

      attachLineSplitter(
        (fn) => sock.on('data', fn),
        (line) => {
          for (const cb of this.lineListeners) cb(line);
        },
      );

      sock.on('connect', () => {
        clearTimeout(timeout);
        this.socket = sock;
        this.connected = true;
        if (!settled) {
          settled = true;
          resolve();
        }
      });

      sock.on('error', (err) => {
        clearTimeout(timeout);
        const msg = err.message || 'TCP error';
        if (!settled) {
          settled = true;
          reject(new Error(`ไม่สามารถเชื่อมต่อ TCP ${this.host}:${this.port}: ${msg}`));
          return;
        }
        if (this.connected) {
          this.connected = false;
          for (const cb of this.disconnectListeners) cb(msg);
        }
      });

      sock.on('close', () => {
        if (this.connected) {
          this.connected = false;
          for (const cb of this.disconnectListeners) cb('TCP connection closed');
        }
      });

      sock.connect(this.port, this.host);
    });
  }

  async disconnect(): Promise<void> {
    this.connected = false;
    if (this.socket) {
      this.socket.destroy();
      this.socket = null;
    }
  }

  write(data: string): void {
    if (this.socket && this.connected && !this.socket.destroyed) {
      this.socket.write(data);
    }
  }

  onLine(cb: (line: string) => void): void {
    this.lineListeners.push(cb);
  }

  onDisconnect(cb: (reason: string) => void): void {
    this.disconnectListeners.push(cb);
  }

  isConnected(): boolean {
    return this.connected;
  }
}

/** USB Serial transport powered by optional `serialport` package. */
export class SerialGrblTransport implements GrblTransport {
  readonly kind = 'serial' as const;
  private serial: InstanceType<DynamicSerialPortModule['SerialPort']> | null = null;
  private connected = false;
  private lineListeners: Array<(line: string) => void> = [];
  private disconnectListeners: Array<(reason: string) => void> = [];

  constructor(
    private readonly portPath: string,
    private readonly baudRate = 115200,
  ) {}

  async connect(): Promise<void> {
    if (this.connected && this.serial) return;
    const mod = await loadSerialPortModule();
    if (!mod) {
      throw new Error('ยังไม่ได้ติดตั้งแพ็กเกจ "serialport" บนเครื่องนี้ (รัน npm install serialport สำหรับต่อ USB COM Port)');
    }
    if (!this.portPath.trim()) {
      throw new Error('กรุณาระบุชื่อ Serial Port (เช่น COM3 หรือ /dev/ttyUSB0)');
    }

    await new Promise<void>((resolve, reject) => {
      const sp = new mod.SerialPort({ path: this.portPath.trim(), baudRate: this.baudRate, autoOpen: false });
      attachLineSplitter(
        (fn) => sp.on('data', fn),
        (line) => {
          for (const cb of this.lineListeners) cb(line);
        },
      );
      sp.on('error', (err) => {
        if (this.connected) {
          this.connected = false;
          for (const cb of this.disconnectListeners) cb(err.message);
        }
      });
      sp.on('close', () => {
        if (this.connected) {
          this.connected = false;
          for (const cb of this.disconnectListeners) cb('USB Serial port closed');
        }
      });
      sp.open((err) => {
        if (err) {
          reject(new Error(`เปิดพอร์ต ${this.portPath} ไม่สำเร็จ: ${err.message}`));
          return;
        }
        this.serial = sp;
        this.connected = true;
        resolve();
      });
    });
  }

  async disconnect(): Promise<void> {
    this.connected = false;
    const sp = this.serial;
    this.serial = null;
    if (sp && sp.isOpen) {
      await new Promise<void>((resolve) => sp.close(() => resolve()));
    }
  }

  write(data: string): void {
    if (this.serial && this.connected) {
      this.serial.write(data);
    }
  }

  onLine(cb: (line: string) => void): void {
    this.lineListeners.push(cb);
  }

  onDisconnect(cb: (reason: string) => void): void {
    this.disconnectListeners.push(cb);
  }

  isConnected(): boolean {
    return this.connected;
  }
}

/** In-process GRBL 1.1 protocol transport for safe Bridge testing without real hardware. */
export class VirtualBridgeTransport implements GrblTransport {
  readonly kind = 'virtual' as const;
  private connected = false;
  private lineListeners: Array<(line: string) => void> = [];
  private disconnectListeners: Array<(reason: string) => void> = [];
  private settings: Record<number, number>;
  private mPos = { x: 0, y: 0 };
  private currentS = 0;
  private currentF = 0;
  private state = 'Idle';
  private rxBuf = '';

  constructor(bedWidthMm = 400, bedHeightMm = 400) {
    this.settings = {
      30: 1000,
      31: 0,
      32: 1,
      110: 6000,
      111: 6000,
      130: bedWidthMm,
      131: bedHeightMm,
    };
  }

  private emit(line: string): void {
    for (const cb of this.lineListeners) cb(line);
  }

  async connect(): Promise<void> {
    this.connected = true;
    this.state = 'Idle';
    this.rxBuf = '';
    setTimeout(() => {
      if (this.connected) this.emit("Grbl 1.1h ['$' for help]");
    }, 5);
  }

  async disconnect(): Promise<void> {
    this.connected = false;
  }

  setSetting(id: number, value: number): void {
    this.settings[id] = value;
  }

  injectFault(fault: 'ALARM:1' | 'Door:0' | 'DISCONNECT'): void {
    if (!this.connected) return;
    if (fault === 'DISCONNECT') {
      this.connected = false;
      for (const cb of this.disconnectListeners) cb('Simulated disconnect');
      return;
    }
    this.currentS = 0;
    this.state = fault.startsWith('Door') ? 'Door:0' : 'Alarm';
    this.emit(fault);
  }

  write(data: string): void {
    if (!this.connected) return;
    for (const ch of data) {
      if (ch === '?') {
        this.emit(`<${this.state}|MPos:${this.mPos.x.toFixed(3)},${this.mPos.y.toFixed(3)},0.000|FS:${this.currentF},${this.currentS}>`);
      } else if (ch === '!') {
        this.state = 'Hold:0';
        this.currentS = 0;
      } else if (ch === '~') {
        this.state = 'Run';
      } else if (ch === '\x18') {
        this.state = 'Idle';
        this.currentS = 0;
        this.rxBuf = '';
        this.emit("Grbl 1.1h ['$' for help]");
      } else if (ch === '\n' || ch === '\r') {
        const line = this.rxBuf.trim();
        this.rxBuf = '';
        if (line) this.handleCommandLine(line);
      } else {
        this.rxBuf += ch;
      }
    }
  }

  private handleCommandLine(line: string): void {
    if (line === '$$') {
      for (const [k, v] of Object.entries(this.settings)) {
        this.emit(`$${k}=${v}`);
      }
      this.emit('ok');
      return;
    }
    if (line === '$H') {
      this.mPos = { x: 0, y: 0 };
      this.currentS = 0;
      this.state = 'Idle';
      this.emit('ok');
      return;
    }
    if (line === '$X') {
      this.state = 'Idle';
      this.emit('ok');
      return;
    }
    const settingMatch = line.match(/^\$(\d+)=(\d+(?:\.\d+)?)$/);
    if (settingMatch) {
      this.settings[Number(settingMatch[1])] = Number(settingMatch[2]);
      this.emit('ok');
      return;
    }
    const upper = line.toUpperCase();
    const xM = upper.match(/X\s*(-?\d+(?:\.\d+)?)/);
    const yM = upper.match(/Y\s*(-?\d+(?:\.\d+)?)/);
    const sM = upper.match(/S\s*(\d+(?:\.\d+)?)/);
    const fM = upper.match(/F\s*(\d+(?:\.\d+)?)/);
    if (xM) this.mPos.x = Number(xM[1]);
    if (yM) this.mPos.y = Number(yM[1]);
    if (fM) this.currentF = Number(fM[1]);
    if (/\bM0?5\b/.test(upper)) this.currentS = 0;
    else if (sM) this.currentS = Number(sM[1]);

    setTimeout(() => {
      if (this.connected) this.emit('ok');
    }, 2);
  }

  onLine(cb: (line: string) => void): void {
    this.lineListeners.push(cb);
  }

  onDisconnect(cb: (reason: string) => void): void {
    this.disconnectListeners.push(cb);
  }

  isConnected(): boolean {
    return this.connected;
  }
}
