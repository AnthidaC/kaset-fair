import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { getDb, isDbReady, type DbDriver } from './db/database.js';
import { resolveDataPath } from './runtimePaths.js';
import { atomicWriteFileSync } from './safeStorage.js';
import { logStructured } from './observabilityService.js';

export interface BackupMetadata {
  filename: string;
  sizeBytes: number;
  createdAt: string;
  driver: DbDriver;
  orderCount: number;
  sha256: string;
}

interface BackupEnvelope {
  format: 'woodlaser-backup-v1';
  createdAt: string;
  driver: DbDriver;
  tables: Record<string, Array<Record<string, unknown>>>;
  sha256: string;
}

const TABLE_COLUMNS: Record<string, string[]> = {
  app_kv: ['key_name', 'value_json', 'updated_at'],
  app_counters: ['counter_key', 'current_value', 'updated_at'],
  stock_items: ['item_key', 'stock_qty', 'updated_at'],
  stock_ledger: ['id', 'item_key', 'delta', 'balance_after', 'reason', 'order_id', 'actor', 'created_at'],
  orders: [
    'id',
    'queue_no',
    'created_at',
    'updated_at',
    'source',
    'product_category',
    'customer_name',
    'payment_status',
    'status',
    'total_price',
    'order_group',
    'sheet_synced',
    'payload_json',
  ],
  users: [
    'id',
    'username',
    'display_name',
    'role',
    'password_hash',
    'pin_hash',
    'active',
    'created_at',
    'updated_at',
    'last_login_at',
  ],
  order_assets: [
    'id',
    'order_id',
    'design_id',
    'asset_kind',
    'storage_driver',
    'storage_key',
    'mime_type',
    'size_bytes',
    'sha256',
    'cloud_url',
    'expires_at',
    'created_at',
  ],
  slip_verifications: [
    'trans_ref',
    'order_id',
    'provider',
    'amount',
    'sender_name',
    'receiver_name',
    'receiver_account',
    'slip_hash',
    'status',
    'raw_json',
    'verified_at',
  ],
  credit_ledger: ['id', 'delta', 'balance_after', 'reason', 'ref_id', 'actor', 'note', 'created_at'],
  machine_profiles: [
    'id',
    'name',
    'brand',
    'machine_type',
    'bed_width_mm',
    'bed_height_mm',
    'origin_corner',
    'wattage_w',
    's_max_ceiling',
    'pointer_max_s',
    'max_feed_mm_min',
    'requires_homing',
    'bridge_url',
    'watch_folder_path',
    'connection_json',
    'is_default',
    'created_at',
    'updated_at',
  ],
  material_presets: [
    'id',
    'name',
    'wood_tone_id',
    'machine_type',
    'mode',
    'speed_mm_min',
    'power_pct',
    'passes',
    'dpi',
    'air_assist',
    'line_interval_mm',
    'overscan_mm',
    'dither_mode',
    'created_at',
    'updated_at',
  ],
  jig_profiles: [
    'id',
    'name',
    'machine_id',
    'plate_width_mm',
    'plate_height_mm',
    'calibration_points_json',
    'affine_matrix_json',
    'slots_json',
    'reference_svg',
    'is_default',
    'created_at',
    'updated_at',
  ],
  laser_jobs: [
    'id',
    'machine_id',
    'jig_profile_id',
    'material_preset_id',
    'operator_user_id',
    'operator_username',
    'driver_type',
    'status',
    'slot_assignments_json',
    'safety_check_json',
    'gcode_stats_json',
    'started_at',
    'finished_at',
    'abort_reason',
    'qc_notes',
    'created_at',
    'updated_at',
  ],
};

const READ_ONLY_TABLES = ['audit_logs'];
const RESTORE_CLEAR_ORDER = [
  'laser_jobs',
  'jig_profiles',
  'material_presets',
  'machine_profiles',
  'credit_ledger',
  'slip_verifications',
  'order_assets',
  'stock_ledger',
  'stock_items',
  'orders',
  'users',
  'app_counters',
  'app_kv',
];
const RESTORE_INSERT_ORDER = [
  'app_kv',
  'app_counters',
  'users',
  'stock_items',
  'stock_ledger',
  'orders',
  'order_assets',
  'slip_verifications',
  'credit_ledger',
  'machine_profiles',
  'material_presets',
  'jig_profiles',
  'laser_jobs',
];

let lastBackupAt: string | null = null;
let backupTimerStarted = false;

export function getBackupsDir(): string {
  return resolveDataPath(['server', 'backups'], ['backups']);
}

export function getLastBackupAt(): string | null {
  if (lastBackupAt) return lastBackupAt;
  const list = listBackups();
  if (list[0]) {
    lastBackupAt = list[0].createdAt;
  }
  return lastBackupAt;
}

function parseEnvelope(filePath: string): BackupEnvelope {
  const gz = fs.readFileSync(filePath);
  const jsonStr = zlib.gunzipSync(gz).toString('utf8');
  return JSON.parse(jsonStr) as BackupEnvelope;
}

export function listBackups(): BackupMetadata[] {
  const dir = getBackupsDir();
  if (!fs.existsSync(dir)) return [];

  const entries = fs.readdirSync(dir);
  const out: BackupMetadata[] = [];
  for (const name of entries) {
    if (!name.endsWith('.json.gz')) continue;
    const fullPath = path.join(dir, name);
    try {
      const stat = fs.statSync(fullPath);
      const env = parseEnvelope(fullPath);
      if (env?.format !== 'woodlaser-backup-v1') continue;
      out.push({
        filename: name,
        sizeBytes: stat.size,
        createdAt: env.createdAt || stat.mtime.toISOString(),
        driver: env.driver || 'sqlite',
        orderCount: Array.isArray(env.tables?.orders) ? env.tables.orders.length : 0,
        sha256: env.sha256 || '',
      });
    } catch {
      // skip unreadable/corrupt listing entry
    }
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getBackupFilePath(filename: string): string {
  const clean = (filename || '').trim();
  if (!/^[a-zA-Z0-9._-]+\.json\.gz$/.test(clean)) {
    throw new Error('ชื่อไฟล์สำรองข้อมูลไม่ถูกต้อง');
  }
  const fullPath = path.join(getBackupsDir(), clean);
  if (!fs.existsSync(fullPath)) {
    throw new Error('ไม่พบไฟล์สำรองข้อมูลนี้');
  }
  return fullPath;
}

export async function createDatabaseBackup(options?: {
  prefix?: string;
  includeSqliteCopy?: boolean;
}): Promise<BackupMetadata> {
  if (!isDbReady()) {
    throw new Error('ฐานข้อมูลยังไม่พร้อมสำหรับสำรองข้อมูล');
  }

  const db = getDb();
  const dir = getBackupsDir();
  fs.mkdirSync(dir, { recursive: true });

  const tables: Record<string, Array<Record<string, unknown>>> = {};
  for (const table of [...Object.keys(TABLE_COLUMNS), ...READ_ONLY_TABLES]) {
    tables[table] = await db.query<Record<string, unknown>>(`SELECT * FROM ${table}`);
  }

  const now = new Date();
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const prefix = (options?.prefix || 'backup').replace(/[^a-zA-Z0-9_-]/g, '') || 'backup';
  const filename = `${prefix}-${stamp}.json.gz`;
  const targetPath = path.join(dir, filename);

  const sha256 = crypto.createHash('sha256').update(JSON.stringify(tables)).digest('hex');
  const envelope: BackupEnvelope = {
    format: 'woodlaser-backup-v1',
    createdAt: now.toISOString(),
    driver: db.driver,
    tables,
    sha256,
  };

  const gzBuf = zlib.gzipSync(Buffer.from(JSON.stringify(envelope), 'utf8'));
  atomicWriteFileSync(targetPath, gzBuf);

  if (db.driver === 'sqlite' && options?.includeSqliteCopy) {
    const sqliteCopyPath = path.join(dir, `${prefix}-${stamp}.sqlite`).replace(/'/g, "''");
    await db.execute(`VACUUM INTO '${sqliteCopyPath}'`).catch(() => {});
  }

  if (prefix === 'auto') {
    const keepRaw = Number(process.env.AUTO_BACKUP_KEEP_COUNT);
    const keepCount = Number.isFinite(keepRaw) && keepRaw > 0 ? Math.floor(keepRaw) : 7;
    const autoFiles = listBackups().filter((b) => b.filename.startsWith('auto-'));
    for (const old of autoFiles.slice(keepCount)) {
      try {
        fs.rmSync(path.join(dir, old.filename), { force: true });
      } catch {
        // ignore cleanup failure
      }
    }
  }

  lastBackupAt = envelope.createdAt;
  return {
    filename,
    sizeBytes: gzBuf.length,
    createdAt: envelope.createdAt,
    driver: db.driver,
    orderCount: tables.orders.length,
    sha256,
  };
}

export async function restoreDatabaseBackup(
  filename: string,
  onReloadCaches: () => Promise<void>,
): Promise<{ ok: true; filename: string; restoredOrders: number; safetyBackupFilename: string }> {
  const filePath = getBackupFilePath(filename);
  const envelope = parseEnvelope(filePath);
  if (envelope?.format !== 'woodlaser-backup-v1' || !envelope.tables) {
    throw new Error('ไฟล์สำรองข้อมูลไม่ถูกต้องหรือเสียหาย');
  }

  const computedHash = crypto
    .createHash('sha256')
    .update(JSON.stringify(envelope.tables))
    .digest('hex');
  if (!envelope.sha256 || computedHash !== envelope.sha256) {
    throw new Error('ตรวจสอบความสมบูรณ์ไฟล์สำรอง (SHA-256) ไม่ผ่าน ไฟล์อาจถูกแก้ไขหรือเสียหาย');
  }

  const safety = await createDatabaseBackup({ prefix: 'pre-restore' });
  const db = getDb();

  await db.transaction(async (tx) => {
    for (const table of RESTORE_CLEAR_ORDER) {
      await tx.execute(`DELETE FROM ${table}`);
    }

    for (const table of RESTORE_INSERT_ORDER) {
      const cols = TABLE_COLUMNS[table];
      const rows = Array.isArray(envelope.tables[table]) ? envelope.tables[table] : [];
      if (!cols || rows.length === 0) continue;

      const placeholders = cols.map(() => '?').join(', ');
      const sql = `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`;
      for (const row of rows) {
        const values = cols.map((c) => (row[c] === undefined ? null : row[c]));
        await tx.execute(sql, values);
      }
    }
  });

  await onReloadCaches();

  logStructured('info', 'backup_restored', {
    filename,
    safetyBackupFilename: safety.filename,
    restoredOrders: Array.isArray(envelope.tables.orders) ? envelope.tables.orders.length : 0,
  });

  return {
    ok: true,
    filename,
    restoredOrders: Array.isArray(envelope.tables.orders) ? envelope.tables.orders.length : 0,
    safetyBackupFilename: safety.filename,
  };
}

export function startBackupScheduler(): void {
  if (backupTimerStarted) return;
  backupTimerStarted = true;

  const hoursRaw = process.env.AUTO_BACKUP_INTERVAL_HOURS;
  const hours = hoursRaw !== undefined && hoursRaw.trim() !== '' ? Number(hoursRaw) : 24;
  if (!Number.isFinite(hours) || hours <= 0) return;

  const intervalMs = Math.max(60_000, Math.floor(hours * 3600 * 1000));
  const timer = setInterval(() => {
    void createDatabaseBackup({ prefix: 'auto' }).catch((err) => {
      logStructured('error', 'auto_backup_failed', {
        error: err instanceof Error ? err.message : String(err),
      });
    });
  }, intervalMs);
  if (typeof timer.unref === 'function') timer.unref();
}
