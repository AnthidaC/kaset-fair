import fs from 'node:fs';
import path from 'node:path';

export interface DiskSpaceInfo {
  totalBytes: number;
  freeBytes: number;
  availableBytes: number;
  usedBytes: number;
  usedPercent: number;
}

const RETRYABLE_RENAME_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);

function sleepSync(ms: number): void {
  const buf = new SharedArrayBuffer(4);
  const arr = new Int32Array(buf);
  Atomics.wait(arr, 0, 0, ms);
}

/**
 * Atomically write a file by writing to a unique temp file first, backing up the
 * existing file to `.bak` (best effort), and renaming the temp file into place.
 * If disk is full (`ENOSPC`), temp write fails before touching existing files.
 */
export function atomicWriteFileSync(
  filePath: string,
  data: string | Buffer,
  encoding: BufferEncoding = 'utf8',
): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });

  const rand = Math.random().toString(36).slice(2, 8);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${rand}.tmp`;

  try {
    if (typeof data === 'string') {
      fs.writeFileSync(tmpPath, data, encoding);
    } else {
      fs.writeFileSync(tmpPath, data);
    }

    if (fs.existsSync(filePath)) {
      try {
        fs.copyFileSync(filePath, `${filePath}.bak`);
      } catch {
        // Backup copy is best-effort; do not block primary write if disk is tight
      }
    }

    let lastErr: unknown;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        fs.renameSync(tmpPath, filePath);
        lastErr = undefined;
        break;
      } catch (err) {
        lastErr = err;
        const code = (err as NodeJS.ErrnoException)?.code;
        if (!code || !RETRYABLE_RENAME_CODES.has(code) || attempt === 3) {
          throw err;
        }
        sleepSync(20 * (attempt + 1));
      }
    }
    if (lastErr) throw lastErr;
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) {
        fs.rmSync(tmpPath, { force: true });
      }
    } catch {
      // ignore temp cleanup failure
    }
    throw err;
  }
}

/**
 * Read and validate JSON from `filePath`, falling back to `${filePath}.bak`
 * if the primary file is missing, unreadable, or corrupt.
 */
export function readJsonWithBackupFallback<T>(
  filePath: string,
  isValid: (val: unknown) => val is T,
  fallback: T,
): { value: T; source: 'primary' | 'backup' | 'fallback' } {
  const tryRead = (target: string): T | null => {
    try {
      if (!fs.existsSync(target)) return null;
      const raw = fs.readFileSync(target, 'utf8');
      if (!raw.trim()) return null;
      const parsed: unknown = JSON.parse(raw);
      return isValid(parsed) ? parsed : null;
    } catch {
      return null;
    }
  };

  const primary = tryRead(filePath);
  if (primary !== null) {
    return { value: primary, source: 'primary' };
  }

  const backup = tryRead(`${filePath}.bak`);
  if (backup !== null) {
    return { value: backup, source: 'backup' };
  }

  return { value: fallback, source: 'fallback' };
}

/**
 * Create a promise-chained FIFO mutex so concurrent async mutations execute
 * sequentially without clobbering each other's read-modify-write cycle.
 */
export function createWriteQueue() {
  let tail: Promise<void> = Promise.resolve();

  function runExclusive<T>(fn: () => Promise<T> | T): Promise<T> {
    const run = tail.then(() => fn());
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  return { runExclusive };
}

/**
 * Inspect disk free/total space for the volume containing `targetDir`.
 */
export function getDiskSpaceInfo(targetDir: string): DiskSpaceInfo | null {
  try {
    let probe = path.resolve(targetDir);
    while (!fs.existsSync(probe)) {
      const parent = path.dirname(probe);
      if (parent === probe) break;
      probe = parent;
    }
    if (!fs.existsSync(probe) || typeof fs.statfsSync !== 'function') {
      return null;
    }
    const stat = fs.statfsSync(probe);
    const bsize = Number(stat.bsize);
    const blocks = Number(stat.blocks);
    const bfree = Number(stat.bfree);
    const bavail = Number(stat.bavail);
    if (!Number.isFinite(bsize) || !Number.isFinite(blocks) || bsize <= 0 || blocks <= 0) {
      return null;
    }
    const totalBytes = blocks * bsize;
    const freeBytes = Math.max(0, (Number.isFinite(bfree) ? bfree : 0) * bsize);
    const availableBytes = Math.max(0, (Number.isFinite(bavail) ? bavail : freeBytes / bsize) * bsize);
    const usedBytes = Math.max(0, totalBytes - freeBytes);
    const usedPercent = totalBytes > 0 ? Number(((usedBytes / totalBytes) * 100).toFixed(1)) : 0;
    return {
      totalBytes,
      freeBytes,
      availableBytes,
      usedBytes,
      usedPercent,
    };
  } catch {
    return null;
  }
}

/**
 * Recursively sum all file sizes inside `dirPath`.
 */
export function computeDirectorySizeBytes(dirPath: string): number {
  try {
    if (!fs.existsSync(dirPath)) return 0;
    const stat = fs.statSync(dirPath);
    if (!stat.isDirectory()) return stat.isFile() ? stat.size : 0;

    let total = 0;
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        total += computeDirectorySizeBytes(fullPath);
      } else if (entry.isFile()) {
        try {
          total += fs.statSync(fullPath).size;
        } catch {
          // ignore disappearing file
        }
      }
    }
    return total;
  } catch {
    return 0;
  }
}
