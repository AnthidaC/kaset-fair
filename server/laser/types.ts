export type MachineType =
  | 'diode_grbl'
  | 'grblhal_net'
  | 'co2_lightburn'
  | 'xtool_export'
  | 'fiber_galvo'
  | 'virtual_sim';

export type OriginCorner = 'bottom-left' | 'top-left';

export interface MachineProfile {
  id: string;
  name: string;
  brand: string;
  machineType: MachineType;
  bedWidthMm: number;
  bedHeightMm: number;
  originCorner: OriginCorner;
  wattageW: number;
  sMaxCeiling: number;
  pointerMaxS: number;
  maxFeedMmMin: number;
  requiresHoming: boolean;
  bridgeUrl?: string;
  watchFolderPath?: string;
  connection: Record<string, unknown>;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export type MaterialLaserMode = 'raster' | 'vector_engrave' | 'cut';

export interface MaterialPreset {
  id: string;
  name: string;
  woodToneId?: string;
  machineType: MachineType;
  mode: MaterialLaserMode;
  speedMmMin: number;
  powerPct: number;
  passes: number;
  dpi: number;
  airAssist: boolean;
  lineIntervalMm: number;
  overscanMm: number;
  ditherMode: string;
  createdAt: string;
  updatedAt: string;
}

export interface JigSlot {
  id: string;
  name: string;
  shape: 'rect' | 'ellipse';
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  compatibleShapes: string[];
  enabled: boolean;
}

export interface JigCalibrationPoint {
  refX: number;
  refY: number;
  measuredX: number;
  measuredY: number;
}

export interface AffineMatrix2D {
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;
}

export interface JigProfile {
  id: string;
  name: string;
  machineId?: string;
  plateWidthMm: number;
  plateHeightMm: number;
  calibrationPoints: JigCalibrationPoint[];
  affineMatrix: AffineMatrix2D;
  slots: JigSlot[];
  referenceSvg?: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LaserSlotAssignment {
  slotId: string;
  slotName: string;
  orderId: string;
  queueNo: string;
  customerName: string;
  designId?: string;
  designLabel?: string;
  woodShape: string;
  rotate90: boolean;
  widthMm: number;
  heightMm: number;
}

export type GcodeViolationCode =
  | 'PREFLIGHT_EMPTY_GCODE'
  | 'PREFLIGHT_DANGEROUS_COMMAND'
  | 'PREFLIGHT_OUT_OF_BOUNDS'
  | 'PREFLIGHT_POWER_EXCEEDED'
  | 'PREFLIGHT_STATIONARY_M3_HIGH_POWER'
  | 'PREFLIGHT_FEED_EXCEEDED';

export interface GcodeSafetyViolation {
  code: GcodeViolationCode;
  severity: 'error' | 'warning';
  line: number;
  command?: string;
  message: string;
}

export interface GcodeBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface GcodePreflightReport {
  passed: boolean;
  lineCount: number;
  motionLines: number;
  bounds: GcodeBounds;
  maxPowerS: number;
  effectiveSMaxCeiling: number;
  maxFeed: number;
  estimatedSeconds: number;
  usesDynamicM4: boolean;
  violations: GcodeSafetyViolation[];
}

export type FirmwareViolationCode = 'FIRMWARE_LASER_MODE_OFF' | 'FIRMWARE_BED_MISMATCH';

export interface FirmwareCheckResult {
  ok: boolean;
  effectiveSMax: number;
  laserModeEnabled: boolean;
  bedTravelX?: number;
  bedTravelY?: number;
  violations: Array<{ code: FirmwareViolationCode; message: string }>;
}

export type LaserMachineState =
  | 'DISCONNECTED'
  | 'IDLE'
  | 'HOMING'
  | 'FRAMING'
  | 'ARMED'
  | 'RUNNING'
  | 'PAUSED'
  | 'COMPLETED'
  | 'ALARM'
  | 'ESTOP';

export type LaserJobStatus =
  | 'draft'
  | 'preflight_failed'
  | 'framing'
  | 'running'
  | 'paused'
  | 'completed'
  | 'aborted'
  | 'estop'
  | 'qc_passed'
  | 'qc_rework';

export interface LaserJobRecord {
  id: string;
  machineId: string;
  jigProfileId?: string;
  materialPresetId?: string;
  operatorUserId?: string;
  operatorUsername?: string;
  driverType: string;
  status: LaserJobStatus;
  slotAssignments: LaserSlotAssignment[];
  safetyCheck?: Record<string, unknown>;
  gcodeStats?: Record<string, unknown>;
  startedAt?: string;
  finishedAt?: string;
  abortReason?: string;
  qcNotes?: string;
  createdAt: string;
  updatedAt: string;
}
