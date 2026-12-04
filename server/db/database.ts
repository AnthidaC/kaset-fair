import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import mysql from 'mysql2/promise';
import { resolveDataPath } from '../runtimePaths.js';
import { createWriteQueue } from '../safeStorage.js';
import { applySchema } from './schema.js';

export type DbDriver = 'sqlite' | 'mysql';

export interface DbExecutor {
  readonly driver: DbDriver;
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  queryOne<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | null>;
  execute(sql: string, params?: unknown[]): Promise<{ affectedRows: number }>;
}

export interface DbAdapter extends DbExecutor {
  transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  healthCheck(): Promise<{ ok: boolean; driver: DbDriver; target: string }>;
}

export interface MysqlResolvedConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

export function resolveDbDriver(): DbDriver {
  return process.env.DB_DRIVER?.trim().toLowerCase() === 'mysql' ? 'mysql' : 'sqlite';
}

export function sanitizeMysqlDbName(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_]/g, '');
  return cleaned || 'woodlaser_studio';
}

export function resolveMysqlConfig(): MysqlResolvedConfig {
  const rawUrl = process.env.MYSQL_URL?.trim();
  if (rawUrl) {
    const parsed = new URL(rawUrl);
    return {
      host: parsed.hostname || '127.0.0.1',
      port: Number(parsed.port) || 3306,
      user: decodeURIComponent(parsed.username || 'root'),
      password: decodeURIComponent(parsed.password || ''),
      database: sanitizeMysqlDbName(parsed.pathname.replace(/^\/+/, '') || 'woodlaser_studio'),
    };
  }
  const port = Number(process.env.MYSQL_PORT);
  return {
    host: process.env.MYSQL_HOST?.trim() || '127.0.0.1',
    port: Number.isFinite(port) && port > 0 ? Math.floor(port) : 3306,
    user: process.env.MYSQL_USER?.trim() || 'root',
    password: process.env.MYSQL_PASSWORD ?? '',
    database: sanitizeMysqlDbName(process.env.MYSQL_DATABASE || 'woodlaser_studio'),
  };
}

function toSqliteBindings(params: unknown[] = []): SQLInputValue[] {
  return params.map((val) => {
    if (val === undefined || val === null) return null;
    if (typeof val === 'boolean') return val ? 1 : 0;
    if (val instanceof Date) return val.toISOString();
    if (typeof val === 'number' || typeof val === 'string' || typeof val === 'bigint' || val instanceof Uint8Array) {
      return val;
    }
    return JSON.stringify(val);
  });
}

function toMysqlBindings(params: unknown[] = []): unknown[] {
  return params.map((val) => {
    if (val === undefined) return null;
    if (val instanceof Date) return val.toISOString();
    return val;
  });
}

function createSqliteAdapter(dbPath: string): DbAdapter {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const sqlite = new DatabaseSync(dbPath);
  sqlite.exec('PRAGMA journal_mode = WAL;');
  sqlite.exec('PRAGMA busy_timeout = 5000;');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec('PRAGMA synchronous = NORMAL;');

  const txQueue = createWriteQueue();

  const runOnConnection: DbExecutor = {
    driver: 'sqlite',
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      const stmt = sqlite.prepare(sql);
      return stmt.all(...toSqliteBindings(params)) as T[];
    },
    async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
      const stmt = sqlite.prepare(sql);
      const row = stmt.get(...toSqliteBindings(params)) as T | undefined;
      return row ?? null;
    },
    async execute(sql: string, params: unknown[] = []): Promise<{ affectedRows: number }> {
      if (params.length === 0 && /^(CREATE|PRAGMA|BEGIN|COMMIT|ROLLBACK|DROP)/i.test(sql.trim())) {
        sqlite.exec(sql);
        return { affectedRows: 0 };
      }
      const stmt = sqlite.prepare(sql);
      const res = stmt.run(...toSqliteBindings(params));
      return { affectedRows: Number(res.changes ?? 0) };
    },
  };

  return {
    driver: 'sqlite',
    query: (sql, params) => runOnConnection.query(sql, params),
    queryOne: (sql, params) => runOnConnection.queryOne(sql, params),
    execute: (sql, params) => runOnConnection.execute(sql, params),
    async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
      return txQueue.runExclusive(async () => {
        sqlite.exec('BEGIN IMMEDIATE;');
        try {
          const result = await fn(runOnConnection);
          sqlite.exec('COMMIT;');
          return result;
        } catch (err) {
          try {
            sqlite.exec('ROLLBACK;');
          } catch {
            // ignore rollback error if connection closed
          }
          throw err;
        }
      });
    },
    async close(): Promise<void> {
      sqlite.close();
    },
    async healthCheck() {
      await runOnConnection.queryOne('SELECT 1 AS ok');
      return { ok: true, driver: 'sqlite', target: path.basename(dbPath) };
    },
  };
}

async function createMysqlAdapter(cfg: MysqlResolvedConfig): Promise<DbAdapter> {
  const bootstrapConn = await mysql.createConnection({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    charset: 'utf8mb4',
  });
  try {
    await bootstrapConn.query(
      `CREATE DATABASE IF NOT EXISTS \`${cfg.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
  } finally {
    await bootstrapConn.end();
  }

  const pool = mysql.createPool({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    database: cfg.database,
    waitForConnections: true,
    connectionLimit: 10,
    charset: 'utf8mb4',
  });

  function wrapConn(conn: mysql.Pool | mysql.PoolConnection): DbExecutor {
    return {
      driver: 'mysql',
      async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
        const [rows] = await conn.query(sql, toMysqlBindings(params));
        return Array.isArray(rows) ? (rows as T[]) : [];
      },
      async queryOne<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | null> {
        const [rows] = await conn.query(sql, toMysqlBindings(params));
        if (!Array.isArray(rows) || rows.length === 0) return null;
        return rows[0] as T;
      },
      async execute(sql: string, params: unknown[] = []): Promise<{ affectedRows: number }> {
        const [result] = await conn.query(sql, toMysqlBindings(params));
        const header = result as mysql.ResultSetHeader;
        return { affectedRows: Number(header?.affectedRows ?? 0) };
      },
    };
  }

  const poolExec = wrapConn(pool);

  return {
    driver: 'mysql',
    query: (sql, params) => poolExec.query(sql, params),
    queryOne: (sql, params) => poolExec.queryOne(sql, params),
    execute: (sql, params) => poolExec.execute(sql, params),
    async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const result = await fn(wrapConn(conn));
        await conn.commit();
        return result;
      } catch (err) {
        try {
          await conn.rollback();
        } catch {
          // ignore rollback error
        }
        throw err;
      } finally {
        conn.release();
      }
    },
    async close(): Promise<void> {
      await pool.end();
    },
    async healthCheck() {
      await poolExec.queryOne('SELECT 1 AS ok');
      return { ok: true, driver: 'mysql', target: `${cfg.host}:${cfg.port}/${cfg.database}` };
    },
  };
}

let activeDb: DbAdapter | null = null;

export async function initDatabase(): Promise<DbAdapter> {
  if (activeDb) return activeDb;

  const driver = resolveDbDriver();
  let adapter: DbAdapter;
  if (driver === 'mysql') {
    adapter = await createMysqlAdapter(resolveMysqlConfig());
  } else {
    const sqlitePath =
      process.env.SQLITE_PATH?.trim() ||
      resolveDataPath(['server', 'woodlaser.sqlite'], ['woodlaser.sqlite']);
    adapter = createSqliteAdapter(sqlitePath);
  }

  await applySchema(adapter);
  activeDb = adapter;
  return adapter;
}

export function isDbReady(): boolean {
  return activeDb !== null;
}

export function getDb(): DbAdapter {
  if (!activeDb) {
    throw new Error('Database has not been initialized. Call initDatabase() first.');
  }
  return activeDb;
}

export async function closeDatabase(): Promise<void> {
  if (!activeDb) return;
  const current = activeDb;
  activeDb = null;
  await current.close();
}

// Dialect-portable SQL helpers
export function buildUpsertKvSql(driver: DbDriver): string {
  if (driver === 'mysql') {
    return `INSERT INTO app_kv (key_name, value_json, updated_at)
      VALUES (?, ?, ?)
      ON DUPLICATE KEY UPDATE value_json = VALUES(value_json), updated_at = VALUES(updated_at)`;
  }
  return `INSERT INTO app_kv (key_name, value_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key_name) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`;
}

export function buildUpsertCounterSql(driver: DbDriver): string {
  if (driver === 'mysql') {
    return `INSERT INTO app_counters (counter_key, current_value, updated_at)
      VALUES (?, ?, ?)
      ON DUPLICATE KEY UPDATE current_value = VALUES(current_value), updated_at = VALUES(updated_at)`;
  }
  return `INSERT INTO app_counters (counter_key, current_value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(counter_key) DO UPDATE SET current_value = excluded.current_value, updated_at = excluded.updated_at`;
}

export function buildUpsertStockSql(driver: DbDriver): string {
  if (driver === 'mysql') {
    return `INSERT INTO stock_items (item_key, stock_qty, updated_at)
      VALUES (?, ?, ?)
      ON DUPLICATE KEY UPDATE stock_qty = VALUES(stock_qty), updated_at = VALUES(updated_at)`;
  }
  return `INSERT INTO stock_items (item_key, stock_qty, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(item_key) DO UPDATE SET stock_qty = excluded.stock_qty, updated_at = excluded.updated_at`;
}

export function buildUpsertOrderSql(driver: DbDriver): string {
  if (driver === 'mysql') {
    return `INSERT INTO orders (
      id, queue_no, created_at, updated_at, source, product_category,
      customer_name, payment_status, status, total_price, order_group, sheet_synced, payload_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      queue_no = VALUES(queue_no),
      updated_at = VALUES(updated_at),
      source = VALUES(source),
      product_category = VALUES(product_category),
      customer_name = VALUES(customer_name),
      payment_status = VALUES(payment_status),
      status = VALUES(status),
      total_price = VALUES(total_price),
      order_group = VALUES(order_group),
      sheet_synced = VALUES(sheet_synced),
      payload_json = VALUES(payload_json)`;
  }
  return `INSERT INTO orders (
    id, queue_no, created_at, updated_at, source, product_category,
    customer_name, payment_status, status, total_price, order_group, sheet_synced, payload_json
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    queue_no = excluded.queue_no,
    updated_at = excluded.updated_at,
    source = excluded.source,
    product_category = excluded.product_category,
    customer_name = excluded.customer_name,
    payment_status = excluded.payment_status,
    status = excluded.status,
    total_price = excluded.total_price,
    order_group = excluded.order_group,
    sheet_synced = excluded.sheet_synced,
    payload_json = excluded.payload_json`;
}

export function buildUpsertUserSql(driver: DbDriver): string {
  if (driver === 'mysql') {
    return `INSERT INTO users (
      id, username, display_name, role, password_hash, pin_hash, active, created_at, updated_at, last_login_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON DUPLICATE KEY UPDATE
      username = VALUES(username),
      display_name = VALUES(display_name),
      role = VALUES(role),
      password_hash = VALUES(password_hash),
      pin_hash = VALUES(pin_hash),
      active = VALUES(active),
      updated_at = VALUES(updated_at),
      last_login_at = VALUES(last_login_at)`;
  }
  return `INSERT INTO users (
    id, username, display_name, role, password_hash, pin_hash, active, created_at, updated_at, last_login_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    username = excluded.username,
    display_name = excluded.display_name,
    role = excluded.role,
    password_hash = excluded.password_hash,
    pin_hash = excluded.pin_hash,
    active = excluded.active,
    updated_at = excluded.updated_at,
    last_login_at = excluded.last_login_at`;
}

export function buildForUpdateSuffix(driver: DbDriver): string {
  return driver === 'mysql' ? ' FOR UPDATE' : '';
}
