import type { DbAdapter, DbDriver } from './database.js';

export function buildSchemaStatements(driver: DbDriver): string[] {
  if (driver === 'mysql') {
    return [
      `CREATE TABLE IF NOT EXISTS app_kv (
        key_name VARCHAR(120) PRIMARY KEY,
        value_json LONGTEXT NOT NULL,
        updated_at VARCHAR(40) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS app_counters (
        counter_key VARCHAR(80) PRIMARY KEY,
        current_value INT NOT NULL,
        updated_at VARCHAR(40) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS stock_items (
        item_key VARCHAR(120) PRIMARY KEY,
        stock_qty INT NOT NULL,
        updated_at VARCHAR(40) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS stock_ledger (
        id VARCHAR(64) PRIMARY KEY,
        item_key VARCHAR(120) NOT NULL,
        delta INT NOT NULL,
        balance_after INT NOT NULL,
        reason VARCHAR(80) NOT NULL,
        order_id VARCHAR(64) NULL,
        actor VARCHAR(80) NULL,
        created_at VARCHAR(40) NOT NULL,
        INDEX idx_stock_ledger_item_time (item_key, created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS orders (
        id VARCHAR(64) PRIMARY KEY,
        queue_no VARCHAR(32) NOT NULL,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        source VARCHAR(24) NULL,
        product_category VARCHAR(32) NULL,
        customer_name VARCHAR(255) NOT NULL,
        payment_status VARCHAR(32) NOT NULL,
        status VARCHAR(32) NOT NULL,
        total_price DOUBLE NOT NULL DEFAULT 0,
        order_group VARCHAR(64) NULL,
        sheet_synced TINYINT(1) NOT NULL DEFAULT 0,
        payload_json LONGTEXT NOT NULL,
        INDEX idx_orders_created (created_at),
        INDEX idx_orders_queue (queue_no),
        INDEX idx_orders_status (status)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS users (
        id VARCHAR(64) PRIMARY KEY,
        username VARCHAR(64) NOT NULL UNIQUE,
        display_name VARCHAR(120) NOT NULL,
        role VARCHAR(24) NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        pin_hash VARCHAR(255) NULL,
        active TINYINT(1) NOT NULL DEFAULT 1,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        last_login_at VARCHAR(40) NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS user_sessions (
        id VARCHAR(64) PRIMARY KEY,
        token_hash VARCHAR(128) NOT NULL UNIQUE,
        user_id VARCHAR(64) NOT NULL,
        created_at VARCHAR(40) NOT NULL,
        expires_at VARCHAR(40) NOT NULL,
        user_agent VARCHAR(255) NULL,
        ip VARCHAR(80) NULL,
        INDEX idx_user_sessions_user (user_id),
        INDEX idx_user_sessions_exp (expires_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS audit_logs (
        id VARCHAR(64) PRIMARY KEY,
        at VARCHAR(40) NOT NULL,
        actor_id VARCHAR(64) NULL,
        actor_username VARCHAR(80) NOT NULL,
        actor_role VARCHAR(32) NOT NULL,
        action VARCHAR(80) NOT NULL,
        target VARCHAR(160) NULL,
        ip VARCHAR(80) NULL,
        detail TEXT NULL,
        INDEX idx_audit_logs_at (at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS upload_sessions (
        id VARCHAR(64) PRIMARY KEY,
        purpose VARCHAR(24) NOT NULL,
        kind VARCHAR(32) NOT NULL,
        ready TINYINT(1) NOT NULL DEFAULT 0,
        upload_id VARCHAR(64) NULL,
        file_path VARCHAR(512) NULL,
        mime_type VARCHAR(64) NULL,
        created_at BIGINT NOT NULL,
        expires_at BIGINT NOT NULL,
        INDEX idx_upload_sessions_exp (expires_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS order_assets (
        id VARCHAR(64) PRIMARY KEY,
        order_id VARCHAR(64) NOT NULL,
        design_id VARCHAR(64) NULL,
        asset_kind VARCHAR(32) NOT NULL,
        storage_driver VARCHAR(24) NOT NULL,
        storage_key VARCHAR(512) NOT NULL,
        mime_type VARCHAR(64) NOT NULL,
        size_bytes BIGINT NOT NULL,
        sha256 VARCHAR(64) NOT NULL,
        cloud_url TEXT NULL,
        expires_at VARCHAR(40) NULL,
        created_at VARCHAR(40) NOT NULL,
        INDEX idx_order_assets_order (order_id),
        INDEX idx_order_assets_exp (expires_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS slip_verifications (
        trans_ref VARCHAR(128) PRIMARY KEY,
        order_id VARCHAR(64) NOT NULL,
        provider VARCHAR(32) NOT NULL,
        amount DOUBLE NOT NULL,
        sender_name VARCHAR(191) NULL,
        receiver_name VARCHAR(191) NULL,
        receiver_account VARCHAR(128) NULL,
        slip_hash VARCHAR(64) NOT NULL,
        status VARCHAR(32) NOT NULL,
        raw_json LONGTEXT NULL,
        verified_at VARCHAR(40) NOT NULL,
        INDEX idx_slip_verif_order (order_id),
        INDEX idx_slip_verif_hash (slip_hash)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS credit_ledger (
        id VARCHAR(64) PRIMARY KEY,
        delta INT NOT NULL,
        balance_after INT NOT NULL,
        reason VARCHAR(64) NOT NULL,
        ref_id VARCHAR(128) NULL,
        actor VARCHAR(128) NULL,
        note TEXT NULL,
        created_at VARCHAR(40) NOT NULL,
        INDEX idx_credit_ledger_at (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS machine_profiles (
        id VARCHAR(64) PRIMARY KEY,
        name VARCHAR(160) NOT NULL,
        brand VARCHAR(120) NOT NULL,
        machine_type VARCHAR(32) NOT NULL,
        bed_width_mm DOUBLE NOT NULL,
        bed_height_mm DOUBLE NOT NULL,
        origin_corner VARCHAR(24) NOT NULL,
        wattage_w DOUBLE NOT NULL DEFAULT 5,
        s_max_ceiling INT NOT NULL DEFAULT 1000,
        pointer_max_s INT NOT NULL DEFAULT 20,
        max_feed_mm_min INT NOT NULL DEFAULT 6000,
        requires_homing TINYINT(1) NOT NULL DEFAULT 1,
        bridge_url VARCHAR(255) NULL,
        watch_folder_path VARCHAR(512) NULL,
        connection_json LONGTEXT NOT NULL,
        is_default TINYINT(1) NOT NULL DEFAULT 0,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS material_presets (
        id VARCHAR(64) PRIMARY KEY,
        name VARCHAR(160) NOT NULL,
        wood_tone_id VARCHAR(64) NULL,
        machine_type VARCHAR(32) NOT NULL,
        mode VARCHAR(24) NOT NULL,
        speed_mm_min INT NOT NULL,
        power_pct DOUBLE NOT NULL,
        passes INT NOT NULL DEFAULT 1,
        dpi INT NOT NULL DEFAULT 254,
        air_assist TINYINT(1) NOT NULL DEFAULT 0,
        line_interval_mm DOUBLE NOT NULL DEFAULT 0.1,
        overscan_mm DOUBLE NOT NULL DEFAULT 2,
        dither_mode VARCHAR(32) NOT NULL DEFAULT 'threshold',
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS jig_profiles (
        id VARCHAR(64) PRIMARY KEY,
        name VARCHAR(160) NOT NULL,
        machine_id VARCHAR(64) NULL,
        plate_width_mm DOUBLE NOT NULL,
        plate_height_mm DOUBLE NOT NULL,
        calibration_points_json LONGTEXT NOT NULL,
        affine_matrix_json LONGTEXT NOT NULL,
        slots_json LONGTEXT NOT NULL,
        reference_svg LONGTEXT NULL,
        is_default TINYINT(1) NOT NULL DEFAULT 0,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

      `CREATE TABLE IF NOT EXISTS laser_jobs (
        id VARCHAR(64) PRIMARY KEY,
        machine_id VARCHAR(64) NOT NULL,
        jig_profile_id VARCHAR(64) NULL,
        material_preset_id VARCHAR(64) NULL,
        operator_user_id VARCHAR(64) NULL,
        operator_username VARCHAR(80) NULL,
        driver_type VARCHAR(32) NOT NULL,
        status VARCHAR(32) NOT NULL,
        slot_assignments_json LONGTEXT NOT NULL,
        safety_check_json LONGTEXT NULL,
        gcode_stats_json LONGTEXT NULL,
        started_at VARCHAR(40) NULL,
        finished_at VARCHAR(40) NULL,
        abort_reason TEXT NULL,
        qc_notes TEXT NULL,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        INDEX idx_laser_jobs_created (created_at),
        INDEX idx_laser_jobs_status (status)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
    ];
  }

  return [
    `CREATE TABLE IF NOT EXISTS app_kv (
      key_name TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,

    `CREATE TABLE IF NOT EXISTS app_counters (
      counter_key TEXT PRIMARY KEY,
      current_value INTEGER NOT NULL,
      updated_at TEXT NOT NULL
    )`,

    `CREATE TABLE IF NOT EXISTS stock_items (
      item_key TEXT PRIMARY KEY,
      stock_qty INTEGER NOT NULL,
      updated_at TEXT NOT NULL
    )`,

    `CREATE TABLE IF NOT EXISTS stock_ledger (
      id TEXT PRIMARY KEY,
      item_key TEXT NOT NULL,
      delta INTEGER NOT NULL,
      balance_after INTEGER NOT NULL,
      reason TEXT NOT NULL,
      order_id TEXT,
      actor TEXT,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_stock_ledger_item_time ON stock_ledger (item_key, created_at)`,

    `CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      queue_no TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      source TEXT,
      product_category TEXT,
      customer_name TEXT NOT NULL,
      payment_status TEXT NOT NULL,
      status TEXT NOT NULL,
      total_price REAL NOT NULL DEFAULT 0,
      order_group TEXT,
      sheet_synced INTEGER NOT NULL DEFAULT 0,
      payload_json TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_orders_created ON orders (created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_orders_queue ON orders (queue_no)`,
    `CREATE INDEX IF NOT EXISTS idx_orders_status ON orders (status)`,

    `CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      pin_hash TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_login_at TEXT
    )`,

    `CREATE TABLE IF NOT EXISTS user_sessions (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      user_agent TEXT,
      ip TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS idx_user_sessions_user ON user_sessions (user_id)`,
    `CREATE INDEX IF NOT EXISTS idx_user_sessions_exp ON user_sessions (expires_at)`,

    `CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      at TEXT NOT NULL,
      actor_id TEXT,
      actor_username TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      target TEXT,
      ip TEXT,
      detail TEXT
    )`,
    `CREATE INDEX IF NOT EXISTS idx_audit_logs_at ON audit_logs (at)`,

    `CREATE TABLE IF NOT EXISTS upload_sessions (
      id TEXT PRIMARY KEY,
      purpose TEXT NOT NULL,
      kind TEXT NOT NULL,
      ready INTEGER NOT NULL DEFAULT 0,
      upload_id TEXT,
      file_path TEXT,
      mime_type TEXT,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_upload_sessions_exp ON upload_sessions (expires_at)`,

    `CREATE TABLE IF NOT EXISTS order_assets (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      design_id TEXT,
      asset_kind TEXT NOT NULL,
      storage_driver TEXT NOT NULL,
      storage_key TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      cloud_url TEXT,
      expires_at TEXT,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_order_assets_order ON order_assets (order_id)`,
    `CREATE INDEX IF NOT EXISTS idx_order_assets_exp ON order_assets (expires_at)`,

    `CREATE TABLE IF NOT EXISTS slip_verifications (
      trans_ref TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      provider TEXT NOT NULL,
      amount REAL NOT NULL,
      sender_name TEXT,
      receiver_name TEXT,
      receiver_account TEXT,
      slip_hash TEXT NOT NULL,
      status TEXT NOT NULL,
      raw_json TEXT,
      verified_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_slip_verif_order ON slip_verifications (order_id)`,
    `CREATE INDEX IF NOT EXISTS idx_slip_verif_hash ON slip_verifications (slip_hash)`,

    `CREATE TABLE IF NOT EXISTS credit_ledger (
      id TEXT PRIMARY KEY,
      delta INTEGER NOT NULL,
      balance_after INTEGER NOT NULL,
      reason TEXT NOT NULL,
      ref_id TEXT,
      actor TEXT,
      note TEXT,
      created_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_credit_ledger_at ON credit_ledger (created_at)`,

    `CREATE TABLE IF NOT EXISTS machine_profiles (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      brand TEXT NOT NULL,
      machine_type TEXT NOT NULL,
      bed_width_mm REAL NOT NULL,
      bed_height_mm REAL NOT NULL,
      origin_corner TEXT NOT NULL,
      wattage_w REAL NOT NULL DEFAULT 5,
      s_max_ceiling INTEGER NOT NULL DEFAULT 1000,
      pointer_max_s INTEGER NOT NULL DEFAULT 20,
      max_feed_mm_min INTEGER NOT NULL DEFAULT 6000,
      requires_homing INTEGER NOT NULL DEFAULT 1,
      bridge_url TEXT,
      watch_folder_path TEXT,
      connection_json TEXT NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,

    `CREATE TABLE IF NOT EXISTS material_presets (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      wood_tone_id TEXT,
      machine_type TEXT NOT NULL,
      mode TEXT NOT NULL,
      speed_mm_min INTEGER NOT NULL,
      power_pct REAL NOT NULL,
      passes INTEGER NOT NULL DEFAULT 1,
      dpi INTEGER NOT NULL DEFAULT 254,
      air_assist INTEGER NOT NULL DEFAULT 0,
      line_interval_mm REAL NOT NULL DEFAULT 0.1,
      overscan_mm REAL NOT NULL DEFAULT 2,
      dither_mode TEXT NOT NULL DEFAULT 'threshold',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,

    `CREATE TABLE IF NOT EXISTS jig_profiles (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      machine_id TEXT,
      plate_width_mm REAL NOT NULL,
      plate_height_mm REAL NOT NULL,
      calibration_points_json TEXT NOT NULL,
      affine_matrix_json TEXT NOT NULL,
      slots_json TEXT NOT NULL,
      reference_svg TEXT,
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,

    `CREATE TABLE IF NOT EXISTS laser_jobs (
      id TEXT PRIMARY KEY,
      machine_id TEXT NOT NULL,
      jig_profile_id TEXT,
      material_preset_id TEXT,
      operator_user_id TEXT,
      operator_username TEXT,
      driver_type TEXT NOT NULL,
      status TEXT NOT NULL,
      slot_assignments_json TEXT NOT NULL,
      safety_check_json TEXT,
      gcode_stats_json TEXT,
      started_at TEXT,
      finished_at TEXT,
      abort_reason TEXT,
      qc_notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_laser_jobs_created ON laser_jobs (created_at)`,
    `CREATE INDEX IF NOT EXISTS idx_laser_jobs_status ON laser_jobs (status)`,
  ];
}

export async function applySchema(db: DbAdapter): Promise<void> {
  const statements = buildSchemaStatements(db.driver);
  for (const sql of statements) {
    await db.execute(sql);
  }
}
