import crypto from 'node:crypto';
import { getDb, isDbReady } from '../db/database.js';
import { computeCalibrationMatrix, identityAffine } from './calibration.js';
import type {
  AffineMatrix2D,
  JigCalibrationPoint,
  JigProfile,
  JigSlot,
  LaserJobRecord,
  LaserJobStatus,
  LaserSlotAssignment,
  MachineProfile,
  MaterialPreset,
} from './types.js';

function nowIso(): string {
  return new Date().toISOString();
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function rowToMachine(row: Record<string, unknown>): MachineProfile {
  return {
    id: String(row.id),
    name: String(row.name),
    brand: String(row.brand),
    machineType: String(row.machine_type) as MachineProfile['machineType'],
    bedWidthMm: Number(row.bed_width_mm),
    bedHeightMm: Number(row.bed_height_mm),
    originCorner: (row.origin_corner === 'top-left' ? 'top-left' : 'bottom-left'),
    wattageW: Number(row.wattage_w),
    sMaxCeiling: Number(row.s_max_ceiling),
    pointerMaxS: Number(row.pointer_max_s),
    maxFeedMmMin: Number(row.max_feed_mm_min),
    requiresHoming: Boolean(Number(row.requires_homing)),
    bridgeUrl: row.bridge_url ? String(row.bridge_url) : undefined,
    watchFolderPath: row.watch_folder_path ? String(row.watch_folder_path) : undefined,
    connection: safeJsonParse<Record<string, unknown>>(row.connection_json, {}),
    isDefault: Boolean(Number(row.is_default)),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function rowToMaterial(row: Record<string, unknown>): MaterialPreset {
  return {
    id: String(row.id),
    name: String(row.name),
    woodToneId: row.wood_tone_id ? String(row.wood_tone_id) : undefined,
    machineType: String(row.machine_type) as MaterialPreset['machineType'],
    mode: (row.mode === 'cut' || row.mode === 'vector_engrave' ? row.mode : 'raster'),
    speedMmMin: Number(row.speed_mm_min),
    powerPct: Number(row.power_pct),
    passes: Number(row.passes),
    dpi: Number(row.dpi),
    airAssist: Boolean(Number(row.air_assist)),
    lineIntervalMm: Number(row.line_interval_mm),
    overscanMm: Number(row.overscan_mm),
    ditherMode: String(row.dither_mode || 'threshold'),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function rowToJig(row: Record<string, unknown>): JigProfile {
  return {
    id: String(row.id),
    name: String(row.name),
    machineId: row.machine_id ? String(row.machine_id) : undefined,
    plateWidthMm: Number(row.plate_width_mm),
    plateHeightMm: Number(row.plate_height_mm),
    calibrationPoints: safeJsonParse<JigCalibrationPoint[]>(row.calibration_points_json, []),
    affineMatrix: safeJsonParse<AffineMatrix2D>(row.affine_matrix_json, identityAffine()),
    slots: safeJsonParse<JigSlot[]>(row.slots_json, []),
    referenceSvg: row.reference_svg ? String(row.reference_svg) : undefined,
    isDefault: Boolean(Number(row.is_default)),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function rowToLaserJob(row: Record<string, unknown>): LaserJobRecord {
  return {
    id: String(row.id),
    machineId: String(row.machine_id),
    jigProfileId: row.jig_profile_id ? String(row.jig_profile_id) : undefined,
    materialPresetId: row.material_preset_id ? String(row.material_preset_id) : undefined,
    operatorUserId: row.operator_user_id ? String(row.operator_user_id) : undefined,
    operatorUsername: row.operator_username ? String(row.operator_username) : undefined,
    driverType: String(row.driver_type),
    status: String(row.status) as LaserJobStatus,
    slotAssignments: safeJsonParse<LaserSlotAssignment[]>(row.slot_assignments_json, []),
    safetyCheck: safeJsonParse<Record<string, unknown> | undefined>(row.safety_check_json, undefined),
    gcodeStats: safeJsonParse<Record<string, unknown> | undefined>(row.gcode_stats_json, undefined),
    startedAt: row.started_at ? String(row.started_at) : undefined,
    finishedAt: row.finished_at ? String(row.finished_at) : undefined,
    abortReason: row.abort_reason ? String(row.abort_reason) : undefined,
    qcNotes: row.qc_notes ? String(row.qc_notes) : undefined,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

const DEFAULT_JIG_A_SLOTS: JigSlot[] = [
  { id: 'sq', name: 'ที่รองแก้วสี่เหลี่ยม (A)', shape: 'rect', x: 18, y: 18, w: 90, h: 90, rotation: 0, compatibleShapes: ['coaster-square', 'ที่รองแก้วสี่เหลี่ยม'], enabled: true },
  { id: 'ci', name: 'ที่รองแก้ววงกลม (A)', shape: 'ellipse', x: 122, y: 18, w: 88.5, h: 88.5, rotation: 0, compatibleShapes: ['coaster-round', 'ที่รองแก้ววงกลม', 'ที่รองแก้วกลม'], enabled: true },
  { id: 'k1l', name: 'แถว 1 ซ้าย 3×5 ซม.', shape: 'rect', x: 18, y: 120, w: 50.7, h: 29.7, rotation: 0, compatibleShapes: ['rounded-rect', '3×5', '5×3', 'มุมมน', 'หัวใจ', 'heart'], enabled: true },
  { id: 'k1r', name: 'แถว 1 ขวา 3×5 ซม.', shape: 'rect', x: 80, y: 120, w: 52.2, h: 30.7, rotation: 0, compatibleShapes: ['rounded-rect', '3×5', '5×3', 'มุมมน', 'สี่เหลี่ยมใหญ่', 'rounded-square'], enabled: true },
  { id: 'k2l', name: 'แถว 2 ซ้าย กลาง (วงรี)', shape: 'rect', x: 18, y: 158, w: 43.2, h: 28.5, rotation: 0, compatibleShapes: ['rect-medium', 'oval', 'กลาง', 'วงรี'], enabled: true },
  { id: 'k2r', name: 'แถว 2 ขวา กลาง (วงรี)', shape: 'rect', x: 75, y: 158, w: 43.2, h: 28.5, rotation: 0, compatibleShapes: ['rect-medium', 'oval', 'กลาง', 'วงรี'], enabled: true },
  { id: 'k3l', name: 'แถว 3 ซ้าย วงกลม', shape: 'ellipse', x: 145, y: 120, w: 39.5, h: 39.5, rotation: 0, compatibleShapes: ['circle', 'วงกลม', 'ทรงกลม'], enabled: true },
  { id: 'k3r', name: 'แถว 3 ขวา วงกลม', shape: 'ellipse', x: 195, y: 120, w: 39.5, h: 39.5, rotation: 0, compatibleShapes: ['circle', 'วงกลม', 'ทรงกลม'], enabled: true },
];

const DEFAULT_JIG_B_SLOTS: JigSlot[] = [
  { id: 'b_sq', name: 'จิ๊ก B · สี่เหลี่ยมใหญ่', shape: 'rect', x: 15, y: 15, w: 92.5, h: 89.5, rotation: 0, compatibleShapes: ['coaster-square', 'ที่รองแก้วสี่เหลี่ยม'], enabled: true },
  { id: 'b_k1l', name: 'จิ๊ก B · แถว 1 ซ้าย', shape: 'rect', x: 15, y: 118, w: 52.7, h: 30.2, rotation: 0, compatibleShapes: ['rounded-rect', '3×5', 'มุมมน'], enabled: true },
  { id: 'b_k2l', name: 'จิ๊ก B · แถว 2 ซ้าย', shape: 'rect', x: 78, y: 118, w: 44.7, h: 29, rotation: 0, compatibleShapes: ['rect-medium', 'oval', 'กลาง', 'วงรี'], enabled: true },
  { id: 'b_k3l', name: 'จิ๊ก B · แถว 3 กลม', shape: 'ellipse', x: 135, y: 118, w: 39.5, h: 39.5, rotation: 0, compatibleShapes: ['circle', 'วงกลม', 'ทรงกลม'], enabled: true },
];

/** Seeds default Machine Profiles, Material Presets, and Jig Profiles if empty. */
export async function initLaserProfilesFromDb(): Promise<void> {
  if (!isDbReady()) return;
  const db = getDb();
  const ts = nowIso();

  const existingMachines = await db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM machine_profiles');
  if (Number(existingMachines?.cnt ?? 0) === 0) {
    const defaults: Array<Omit<MachineProfile, 'createdAt' | 'updatedAt'>> = [
      {
        id: 'virtual-grbl-sim',
        name: 'Virtual GRBL 1.1 Simulator (Dry-Run)',
        brand: 'WoodLaser Virtual',
        machineType: 'virtual_sim',
        bedWidthMm: 400,
        bedHeightMm: 400,
        originCorner: 'bottom-left',
        wattageW: 5,
        sMaxCeiling: 800,
        pointerMaxS: 20,
        maxFeedMmMin: 6000,
        requiresHoming: true,
        connection: { baudRate: 115200 },
        isDefault: true,
      },
      {
        id: 'algolaser-5w',
        name: 'AlgoLaser DIY Kit 5W (GRBL USB)',
        brand: 'AlgoLaser',
        machineType: 'diode_grbl',
        bedWidthMm: 400,
        bedHeightMm: 400,
        originCorner: 'bottom-left',
        wattageW: 5,
        sMaxCeiling: 800,
        pointerMaxS: 15,
        maxFeedMmMin: 6000,
        requiresHoming: true,
        bridgeUrl: 'ws://127.0.0.1:3880',
        connection: { baudRate: 115200 },
        isDefault: false,
      },
      {
        id: 'co2-lightburn-60w',
        name: 'CO2 60W (LightBurn .lbrn2 / Ruida)',
        brand: 'Ruida / LightBurn',
        machineType: 'co2_lightburn',
        bedWidthMm: 600,
        bedHeightMm: 400,
        originCorner: 'top-left',
        wattageW: 60,
        sMaxCeiling: 1000,
        pointerMaxS: 20,
        maxFeedMmMin: 18000,
        requiresHoming: false,
        connection: { mode: 'lbrn2-export' },
        isDefault: false,
      },
    ];
    for (const m of defaults) {
      await upsertMachine({ ...m, createdAt: ts, updatedAt: ts });
    }
  }

  const existingMaterials = await db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM material_presets');
  if (Number(existingMaterials?.cnt ?? 0) === 0) {
    const defaults: Array<Omit<MaterialPreset, 'createdAt' | 'updatedAt'>> = [
      {
        id: 'wood-beech-diode-5w',
        name: 'ไม้บีช / เมเปิ้ล (Diode 5W)',
        woodToneId: 'beech',
        machineType: 'diode_grbl',
        mode: 'raster',
        speedMmMin: 2000,
        powerPct: 75,
        passes: 1,
        dpi: 254,
        airAssist: false,
        lineIntervalMm: 0.1,
        overscanMm: 2,
        ditherMode: 'threshold',
      },
      {
        id: 'wood-walnut-diode-5w',
        name: 'ไม้วอลนัต (Diode 5W)',
        woodToneId: 'walnut',
        machineType: 'diode_grbl',
        mode: 'raster',
        speedMmMin: 2200,
        powerPct: 65,
        passes: 1,
        dpi: 254,
        airAssist: false,
        lineIntervalMm: 0.1,
        overscanMm: 2,
        ditherMode: 'threshold',
      },
      {
        id: 'wood-co2-60w',
        name: 'ไม้พวงกุญแจ (CO2 60W)',
        woodToneId: 'beech',
        machineType: 'co2_lightburn',
        mode: 'raster',
        speedMmMin: 12000,
        powerPct: 28,
        passes: 1,
        dpi: 300,
        airAssist: true,
        lineIntervalMm: 0.085,
        overscanMm: 3,
        ditherMode: 'jarvis',
      },
      {
        id: 'acrylic-black-co2',
        name: 'อะคริลิกดำ (CO2 60W)',
        woodToneId: 'acrylic-black',
        machineType: 'co2_lightburn',
        mode: 'raster',
        speedMmMin: 10000,
        powerPct: 22,
        passes: 1,
        dpi: 300,
        airAssist: true,
        lineIntervalMm: 0.085,
        overscanMm: 2.5,
        ditherMode: 'stucki',
      },
      {
        id: 'leather-diode-5w',
        name: 'หนังแท้ / หนังเทียม PU (Diode 5W)',
        woodToneId: 'leather-tan',
        machineType: 'diode_grbl',
        mode: 'raster',
        speedMmMin: 2500,
        powerPct: 45,
        passes: 1,
        dpi: 254,
        airAssist: false,
        lineIntervalMm: 0.1,
        overscanMm: 2,
        ditherMode: 'threshold',
      },
    ];
    for (const mat of defaults) {
      await upsertMaterial({ ...mat, createdAt: ts, updatedAt: ts });
    }
  }

  const existingJigs = await db.queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM jig_profiles');
  if (Number(existingJigs?.cnt ?? 0) === 0) {
    await upsertJig({
      id: 'jig-icsec-a',
      name: 'ICSEC Jig A (8 ช่องมาตรฐาน)',
      machineId: 'virtual-grbl-sim',
      plateWidthMm: 260,
      plateHeightMm: 210,
      calibrationPoints: [],
      affineMatrix: identityAffine(),
      slots: DEFAULT_JIG_A_SLOTS,
      isDefault: true,
      createdAt: ts,
      updatedAt: ts,
    });
    await upsertJig({
      id: 'jig-icsec-b',
      name: 'ICSEC Jig B (4 ช่องเสริม)',
      machineId: 'virtual-grbl-sim',
      plateWidthMm: 220,
      plateHeightMm: 180,
      calibrationPoints: [],
      affineMatrix: identityAffine(),
      slots: DEFAULT_JIG_B_SLOTS,
      isDefault: false,
      createdAt: ts,
      updatedAt: ts,
    });
  }
}

export async function listMachines(): Promise<MachineProfile[]> {
  const rows = await getDb().query<Record<string, unknown>>(
    'SELECT * FROM machine_profiles ORDER BY is_default DESC, name ASC',
  );
  return rows.map(rowToMachine);
}

export async function getMachine(id: string): Promise<MachineProfile | null> {
  const row = await getDb().queryOne<Record<string, unknown>>('SELECT * FROM machine_profiles WHERE id = ?', [id]);
  return row ? rowToMachine(row) : null;
}

export async function upsertMachine(input: Partial<MachineProfile> & { name: string }): Promise<MachineProfile> {
  const db = getDb();
  const id = (input.id || `mach-${crypto.randomUUID().slice(0, 8)}`).replace(/[^a-zA-Z0-9_-]/g, '-');
  const existing = await getMachine(id);
  const ts = nowIso();
  const rec: MachineProfile = {
    id,
    name: input.name.trim(),
    brand: (input.brand || 'Generic').trim(),
    machineType: input.machineType || 'diode_grbl',
    bedWidthMm: Math.max(20, Number(input.bedWidthMm) || 400),
    bedHeightMm: Math.max(20, Number(input.bedHeightMm) || 400),
    originCorner: input.originCorner === 'top-left' ? 'top-left' : 'bottom-left',
    wattageW: Math.max(0.5, Number(input.wattageW) || 5),
    sMaxCeiling: Math.max(10, Math.min(10000, Math.round(Number(input.sMaxCeiling) || 800))),
    pointerMaxS: Math.max(1, Math.min(200, Math.round(Number(input.pointerMaxS) || 20))),
    maxFeedMmMin: Math.max(100, Math.round(Number(input.maxFeedMmMin) || 6000)),
    requiresHoming: input.requiresHoming !== undefined ? Boolean(input.requiresHoming) : true,
    bridgeUrl: input.bridgeUrl?.trim() || undefined,
    watchFolderPath: input.watchFolderPath?.trim() || undefined,
    connection: input.connection || {},
    isDefault: Boolean(input.isDefault),
    createdAt: existing?.createdAt || input.createdAt || ts,
    updatedAt: ts,
  };

  if (rec.isDefault) {
    await db.execute('UPDATE machine_profiles SET is_default = 0');
  }

  await db.execute('DELETE FROM machine_profiles WHERE id = ?', [id]);
  await db.execute(
    `INSERT INTO machine_profiles (
      id, name, brand, machine_type, bed_width_mm, bed_height_mm, origin_corner,
      wattage_w, s_max_ceiling, pointer_max_s, max_feed_mm_min, requires_homing,
      bridge_url, watch_folder_path, connection_json, is_default, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      rec.id,
      rec.name,
      rec.brand,
      rec.machineType,
      rec.bedWidthMm,
      rec.bedHeightMm,
      rec.originCorner,
      rec.wattageW,
      rec.sMaxCeiling,
      rec.pointerMaxS,
      rec.maxFeedMmMin,
      rec.requiresHoming ? 1 : 0,
      rec.bridgeUrl ?? null,
      rec.watchFolderPath ?? null,
      JSON.stringify(rec.connection),
      rec.isDefault ? 1 : 0,
      rec.createdAt,
      rec.updatedAt,
    ],
  );
  return rec;
}

export async function deleteMachine(id: string): Promise<boolean> {
  const res = await getDb().execute('DELETE FROM machine_profiles WHERE id = ?', [id]);
  return res.affectedRows > 0;
}

export async function listMaterials(): Promise<MaterialPreset[]> {
  const rows = await getDb().query<Record<string, unknown>>('SELECT * FROM material_presets ORDER BY name ASC');
  return rows.map(rowToMaterial);
}

export async function getMaterial(id: string): Promise<MaterialPreset | null> {
  const row = await getDb().queryOne<Record<string, unknown>>('SELECT * FROM material_presets WHERE id = ?', [id]);
  return row ? rowToMaterial(row) : null;
}

export async function upsertMaterial(input: Partial<MaterialPreset> & { name: string }): Promise<MaterialPreset> {
  const db = getDb();
  const id = (input.id || `mat-${crypto.randomUUID().slice(0, 8)}`).replace(/[^a-zA-Z0-9_-]/g, '-');
  const existing = await getMaterial(id);
  const ts = nowIso();
  const rec: MaterialPreset = {
    id,
    name: input.name.trim(),
    woodToneId: input.woodToneId?.trim() || undefined,
    machineType: input.machineType || 'diode_grbl',
    mode: input.mode === 'cut' || input.mode === 'vector_engrave' ? input.mode : 'raster',
    speedMmMin: Math.max(50, Math.round(Number(input.speedMmMin) || 2000)),
    powerPct: Math.max(1, Math.min(100, Number(input.powerPct) || 60)),
    passes: Math.max(1, Math.min(20, Math.round(Number(input.passes) || 1))),
    dpi: Math.max(72, Math.min(1200, Math.round(Number(input.dpi) || 254))),
    airAssist: Boolean(input.airAssist),
    lineIntervalMm: Math.max(0.02, Math.min(1, Number(input.lineIntervalMm) || 0.1)),
    overscanMm: Math.max(0, Math.min(20, Number(input.overscanMm ?? 2))),
    ditherMode: (input.ditherMode || 'threshold').trim(),
    createdAt: existing?.createdAt || input.createdAt || ts,
    updatedAt: ts,
  };

  await db.execute('DELETE FROM material_presets WHERE id = ?', [id]);
  await db.execute(
    `INSERT INTO material_presets (
      id, name, wood_tone_id, machine_type, mode, speed_mm_min, power_pct,
      passes, dpi, air_assist, line_interval_mm, overscan_mm, dither_mode, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      rec.id,
      rec.name,
      rec.woodToneId ?? null,
      rec.machineType,
      rec.mode,
      rec.speedMmMin,
      rec.powerPct,
      rec.passes,
      rec.dpi,
      rec.airAssist ? 1 : 0,
      rec.lineIntervalMm,
      rec.overscanMm,
      rec.ditherMode,
      rec.createdAt,
      rec.updatedAt,
    ],
  );
  return rec;
}

export async function deleteMaterial(id: string): Promise<boolean> {
  const res = await getDb().execute('DELETE FROM material_presets WHERE id = ?', [id]);
  return res.affectedRows > 0;
}

export async function listJigs(): Promise<JigProfile[]> {
  const rows = await getDb().query<Record<string, unknown>>(
    'SELECT * FROM jig_profiles ORDER BY is_default DESC, name ASC',
  );
  return rows.map(rowToJig);
}

export async function getJig(id: string): Promise<JigProfile | null> {
  const row = await getDb().queryOne<Record<string, unknown>>('SELECT * FROM jig_profiles WHERE id = ?', [id]);
  return row ? rowToJig(row) : null;
}

export async function upsertJig(input: Partial<JigProfile> & { name: string }): Promise<JigProfile> {
  const db = getDb();
  const id = (input.id || `jig-${crypto.randomUUID().slice(0, 8)}`).replace(/[^a-zA-Z0-9_-]/g, '-');
  const existing = await getJig(id);
  const ts = nowIso();
  const calibrationPoints = Array.isArray(input.calibrationPoints) ? input.calibrationPoints : [];
  const affineMatrix =
    calibrationPoints.length > 0
      ? computeCalibrationMatrix(calibrationPoints)
      : input.affineMatrix || existing?.affineMatrix || identityAffine();

  const rec: JigProfile = {
    id,
    name: input.name.trim(),
    machineId: input.machineId?.trim() || undefined,
    plateWidthMm: Math.max(20, Number(input.plateWidthMm) || 260),
    plateHeightMm: Math.max(20, Number(input.plateHeightMm) || 210),
    calibrationPoints,
    affineMatrix,
    slots: Array.isArray(input.slots) ? input.slots : [],
    referenceSvg: input.referenceSvg || undefined,
    isDefault: Boolean(input.isDefault),
    createdAt: existing?.createdAt || input.createdAt || ts,
    updatedAt: ts,
  };

  if (rec.isDefault) {
    await db.execute('UPDATE jig_profiles SET is_default = 0');
  }

  await db.execute('DELETE FROM jig_profiles WHERE id = ?', [id]);
  await db.execute(
    `INSERT INTO jig_profiles (
      id, name, machine_id, plate_width_mm, plate_height_mm,
      calibration_points_json, affine_matrix_json, slots_json, reference_svg,
      is_default, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      rec.id,
      rec.name,
      rec.machineId ?? null,
      rec.plateWidthMm,
      rec.plateHeightMm,
      JSON.stringify(rec.calibrationPoints),
      JSON.stringify(rec.affineMatrix),
      JSON.stringify(rec.slots),
      rec.referenceSvg ?? null,
      rec.isDefault ? 1 : 0,
      rec.createdAt,
      rec.updatedAt,
    ],
  );
  return rec;
}

export async function deleteJig(id: string): Promise<boolean> {
  const res = await getDb().execute('DELETE FROM jig_profiles WHERE id = ?', [id]);
  return res.affectedRows > 0;
}

export async function listLaserJobs(limit = 30): Promise<LaserJobRecord[]> {
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
  const rows = await getDb().query<Record<string, unknown>>(
    `SELECT * FROM laser_jobs ORDER BY created_at DESC LIMIT ${safeLimit}`,
  );
  return rows.map(rowToLaserJob);
}

export async function getLaserJob(id: string): Promise<LaserJobRecord | null> {
  const row = await getDb().queryOne<Record<string, unknown>>('SELECT * FROM laser_jobs WHERE id = ?', [id]);
  return row ? rowToLaserJob(row) : null;
}

export async function createLaserJob(
  input: Omit<LaserJobRecord, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
): Promise<LaserJobRecord> {
  const ts = nowIso();
  const id = input.id || `job-${crypto.randomUUID().slice(0, 12)}`;
  const rec: LaserJobRecord = {
    id,
    machineId: input.machineId,
    jigProfileId: input.jigProfileId,
    materialPresetId: input.materialPresetId,
    operatorUserId: input.operatorUserId,
    operatorUsername: input.operatorUsername,
    driverType: input.driverType,
    status: input.status,
    slotAssignments: input.slotAssignments || [],
    safetyCheck: input.safetyCheck,
    gcodeStats: input.gcodeStats,
    startedAt: input.startedAt,
    finishedAt: input.finishedAt,
    abortReason: input.abortReason,
    qcNotes: input.qcNotes,
    createdAt: ts,
    updatedAt: ts,
  };

  await getDb().execute(
    `INSERT INTO laser_jobs (
      id, machine_id, jig_profile_id, material_preset_id, operator_user_id,
      operator_username, driver_type, status, slot_assignments_json,
      safety_check_json, gcode_stats_json, started_at, finished_at,
      abort_reason, qc_notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      rec.id,
      rec.machineId,
      rec.jigProfileId ?? null,
      rec.materialPresetId ?? null,
      rec.operatorUserId ?? null,
      rec.operatorUsername ?? null,
      rec.driverType,
      rec.status,
      JSON.stringify(rec.slotAssignments),
      rec.safetyCheck ? JSON.stringify(rec.safetyCheck) : null,
      rec.gcodeStats ? JSON.stringify(rec.gcodeStats) : null,
      rec.startedAt ?? null,
      rec.finishedAt ?? null,
      rec.abortReason ?? null,
      rec.qcNotes ?? null,
      rec.createdAt,
      rec.updatedAt,
    ],
  );
  return rec;
}

export async function updateLaserJob(
  id: string,
  patch: Partial<Pick<LaserJobRecord, 'status' | 'finishedAt' | 'abortReason' | 'qcNotes' | 'gcodeStats'>>,
): Promise<LaserJobRecord | null> {
  const existing = await getLaserJob(id);
  if (!existing) return null;
  const updated: LaserJobRecord = {
    ...existing,
    ...patch,
    updatedAt: nowIso(),
  };
  await getDb().execute(
    `UPDATE laser_jobs
     SET status = ?, finished_at = ?, abort_reason = ?, qc_notes = ?, gcode_stats_json = ?, updated_at = ?
     WHERE id = ?`,
    [
      updated.status,
      updated.finishedAt ?? null,
      updated.abortReason ?? null,
      updated.qcNotes ?? null,
      updated.gcodeStats ? JSON.stringify(updated.gcodeStats) : null,
      updated.updatedAt,
      id,
    ],
  );
  return updated;
}
