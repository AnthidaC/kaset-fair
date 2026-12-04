import type {
  FirmwareCheckResult,
  GcodePreflightReport,
  GcodeSafetyViolation,
  MachineProfile,
} from './types.js';

const BOUNDS_TOLERANCE_MM = 0.05;

/**
 * Verifies GRBL firmware parameters (`$32` Laser Mode, `$30` S-Max, `$130`/`$131` Bed Travel)
 * against the configured MachineProfile before arming.
 */
export function validateFirmwareSettings(
  grblSettings: Record<number, number>,
  machine: MachineProfile,
): FirmwareCheckResult {
  const violations: FirmwareCheckResult['violations'] = [];

  const laserMode = grblSettings[32];
  const laserModeEnabled = laserMode === 1;
  if (!laserModeEnabled) {
    violations.push({
      code: 'FIRMWARE_LASER_MODE_OFF',
      message: `เฟิร์มแวร์ปิด Laser Mode อยู่ ($32=${laserMode ?? 'ไม่ทราบ'}) กรุณาตั้งค่า $32=1 เพื่อป้องกันหัวเลเซอร์ยิงค้างตอนเข้าโค้ง/ชะลอ`,
    });
  }

  const grblSMax = Number.isFinite(grblSettings[30]) && grblSettings[30] > 0 ? grblSettings[30] : machine.sMaxCeiling;
  const effectiveSMax = Math.min(machine.sMaxCeiling, grblSMax);

  const bedTravelX = Number.isFinite(grblSettings[130]) && grblSettings[130] > 0 ? grblSettings[130] : undefined;
  const bedTravelY = Number.isFinite(grblSettings[131]) && grblSettings[131] > 0 ? grblSettings[131] : undefined;

  if (
    (bedTravelX !== undefined && machine.bedWidthMm > bedTravelX + 0.5) ||
    (bedTravelY !== undefined && machine.bedHeightMm > bedTravelY + 0.5)
  ) {
    violations.push({
      code: 'FIRMWARE_BED_MISMATCH',
      message: `ขนาดเตียงในโปรไฟล์ (${machine.bedWidthMm}×${machine.bedHeightMm}mm) ใหญ่กว่าขอบเขตเฟิร์มแวร์จริง ($130=${bedTravelX ?? '?'}, $131=${bedTravelY ?? '?'}mm)`,
    });
  }

  return {
    ok: violations.length === 0,
    effectiveSMax,
    laserModeEnabled,
    bedTravelX,
    bedTravelY,
    violations,
  };
}

function stripGcodeComments(raw: string): string {
  return raw
    .replace(/;.*$/g, '')
    .replace(/\([^)]*\)/g, '')
    .trim();
}

function extractWord(line: string, letter: string): number | null {
  const re = new RegExp(`(?:^|\\s)${letter}\\s*(-?\\d+(?:\\.\\d+)?)`, 'i');
  const m = line.match(re);
  if (!m) {
    // Also support compact G-code words without spaces like G1X10Y20S500
    const compactRe = new RegExp(`${letter}(-?\\d+(?:\\.\\d+)?)`, 'i');
    const cm = line.match(compactRe);
    if (!cm) return null;
    const val = Number(cm[1]);
    return Number.isFinite(val) ? val : null;
  }
  const val = Number(m[1]);
  return Number.isFinite(val) ? val : null;
}

/**
 * Performs strict static pre-flight safety analysis on every G-code line.
 * Hard-blocks out-of-bounds moves, over-power S values, `$32=0`/`$RST`/`G20`, and stationary high-power M3.
 */
export function validateGcodeSafety(
  gcode: string,
  opts: {
    machine: MachineProfile;
    firmwareSettings?: Record<number, number>;
    materialMaxPowerS?: number;
    allowPointerM3?: boolean;
  },
): GcodePreflightReport {
  const { machine, firmwareSettings, materialMaxPowerS, allowPointerM3 = false } = opts;

  let effectiveSMaxCeiling = machine.sMaxCeiling;
  if (firmwareSettings && Number.isFinite(firmwareSettings[30]) && firmwareSettings[30] > 0) {
    effectiveSMaxCeiling = Math.min(effectiveSMaxCeiling, firmwareSettings[30]);
  }
  if (Number.isFinite(materialMaxPowerS) && (materialMaxPowerS ?? 0) > 0) {
    effectiveSMaxCeiling = Math.min(effectiveSMaxCeiling, materialMaxPowerS!);
  }

  const lines = String(gcode || '').split(/\r?\n/);
  const violations: GcodeSafetyViolation[] = [];

  let isRelative = false;
  let spindleMode: 'M3' | 'M4' | 'M5' = 'M5';
  let motionMode: 'G0' | 'G1' | 'G2' | 'G3' = 'G0';
  let curX = 0;
  let curY = 0;
  let curS = 0;
  let curF = 1000;

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let maxPowerS = 0;
  let maxFeed = 0;
  let totalSeconds = 0;
  let motionLines = 0;
  let usesDynamicM4 = false;

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const clean = stripGcodeComments(lines[i]);
    if (!clean) continue;
    const upper = clean.toUpperCase();

    if (/\$32\s*=\s*0\b/.test(upper) || /\$RST/i.test(upper)) {
      violations.push({
        code: 'PREFLIGHT_DANGEROUS_COMMAND',
        severity: 'error',
        line: lineNo,
        command: clean,
        message: `พบคำสั่งต้องห้ามระดับเฟิร์มแวร์ (${clean}) ที่อาจปิดระบบความปลอดภัยเลเซอร์`,
      });
      continue;
    }
    if (/\bG20\b/.test(upper)) {
      violations.push({
        code: 'PREFLIGHT_DANGEROUS_COMMAND',
        severity: 'error',
        line: lineNo,
        command: clean,
        message: 'ไม่อนุญาตให้ใช้โหมดหน่วยนิ้ว (G20) เพื่อป้องกันความผิดพลาดของสเกลพิกัด ต้องใช้ G21 (mm) เท่านั้น',
      });
      continue;
    }

    if (/\bG90\b/.test(upper)) isRelative = false;
    if (/\bG91\b/.test(upper)) isRelative = true;

    if (/\bM3\b/.test(upper) || /\bM03\b/.test(upper)) spindleMode = 'M3';
    if (/\bM4\b/.test(upper) || /\bM04\b/.test(upper)) {
      spindleMode = 'M4';
      usesDynamicM4 = true;
    }
    if (/\bM5\b/.test(upper) || /\bM05\b/.test(upper)) {
      spindleMode = 'M5';
      curS = 0;
    }

    if (/\bG0+\b/.test(upper)) motionMode = 'G0';
    else if (/\bG0*1\b/.test(upper)) motionMode = 'G1';
    else if (/\bG0*2\b/.test(upper)) motionMode = 'G2';
    else if (/\bG0*3\b/.test(upper)) motionMode = 'G3';

    const sVal = extractWord(upper, 'S');
    if (sVal !== null) {
      curS = sVal;
      if (sVal > maxPowerS) maxPowerS = sVal;
      if (sVal > effectiveSMaxCeiling) {
        violations.push({
          code: 'PREFLIGHT_POWER_EXCEEDED',
          severity: 'error',
          line: lineNo,
          command: clean,
          message: `กำลังไฟ S${sVal} เกินเพดานความปลอดภัยสูงสุด (${effectiveSMaxCeiling})`,
        });
      }
    }

    const fVal = extractWord(upper, 'F');
    if (fVal !== null) {
      curF = fVal;
      if (fVal > maxFeed) maxFeed = fVal;
      if (fVal > machine.maxFeedMmMin * 1.05) {
        violations.push({
          code: 'PREFLIGHT_FEED_EXCEEDED',
          severity: 'warning',
          line: lineNo,
          command: clean,
          message: `ความเร็ว F${fVal} เกินค่าแนะนำสูงสุดของเครื่อง (${machine.maxFeedMmMin} mm/min)`,
        });
      }
    }

    const xWord = extractWord(upper, 'X');
    const yWord = extractWord(upper, 'Y');
    const hasMotionCoords = xWord !== null || yWord !== null;

    if (spindleMode === 'M3' && curS > machine.pointerMaxS) {
      if (!allowPointerM3 || curS > machine.pointerMaxS) {
        violations.push({
          code: 'PREFLIGHT_STATIONARY_M3_HIGH_POWER',
          severity: 'error',
          line: lineNo,
          command: clean,
          message: `ห้ามใช้ M3 (Constant Power) ที่กำลังไฟ S${curS} เกินโหมด Pointer (${machine.pointerMaxS}) กรุณาใช้ M4 Dynamic Mode`,
        });
      }
    } else if (spindleMode === 'M3' && curS > 0 && !hasMotionCoords && !allowPointerM3) {
      violations.push({
        code: 'PREFLIGHT_STATIONARY_M3_HIGH_POWER',
        severity: 'error',
        line: lineNo,
        command: clean,
        message: 'ตรวจพบคำสั่งเปิดแสง M3 อยู่กับที่โดยไม่มีการเคลื่อนที่',
      });
    }

    if (hasMotionCoords) {
      motionLines++;
      const nextX = xWord !== null ? (isRelative ? curX + xWord : xWord) : curX;
      const nextY = yWord !== null ? (isRelative ? curY + yWord : yWord) : curY;

      const dist = Math.hypot(nextX - curX, nextY - curY);
      const feed = motionMode === 'G0' ? machine.maxFeedMmMin : Math.max(100, curF);
      totalSeconds += (dist / feed) * 60;

      curX = nextX;
      curY = nextY;

      minX = Math.min(minX, curX);
      maxX = Math.max(maxX, curX);
      minY = Math.min(minY, curY);
      maxY = Math.max(maxY, curY);

      if (
        curX < -BOUNDS_TOLERANCE_MM ||
        curX > machine.bedWidthMm + BOUNDS_TOLERANCE_MM ||
        curY < -BOUNDS_TOLERANCE_MM ||
        curY > machine.bedHeightMm + BOUNDS_TOLERANCE_MM
      ) {
        violations.push({
          code: 'PREFLIGHT_OUT_OF_BOUNDS',
          severity: 'error',
          line: lineNo,
          command: clean,
          message: `พิกัด (${curX.toFixed(2)}, ${curY.toFixed(2)}) หลุดขอบเขตเตียงเครื่อง (0..${machine.bedWidthMm} × 0..${machine.bedHeightMm} mm)`,
        });
      }
    }
  }

  if (motionLines === 0) {
    violations.push({
      code: 'PREFLIGHT_EMPTY_GCODE',
      severity: 'error',
      line: 1,
      message: 'ไม่พบคำสั่งเคลื่อนที่ G-code ที่พร้อมใช้งาน',
    });
  }

  const bounds = Number.isFinite(minX)
    ? {
        minX: Number(minX.toFixed(2)),
        maxX: Number(maxX.toFixed(2)),
        minY: Number(minY.toFixed(2)),
        maxY: Number(maxY.toFixed(2)),
      }
    : { minX: 0, maxX: 0, minY: 0, maxY: 0 };

  return {
    passed: violations.every((v) => v.severity !== 'error'),
    lineCount: lines.filter((l) => stripGcodeComments(l).length > 0).length,
    motionLines,
    bounds,
    maxPowerS,
    effectiveSMaxCeiling,
    maxFeed,
    estimatedSeconds: Math.max(1, Math.round(totalSeconds)),
    usesDynamicM4,
    violations,
  };
}

/** Filters dangerous raw terminal console commands before dispatching to hardware/bridge. */
export function validateRawConsoleCommand(cmd: string, machine: MachineProfile): { allowed: boolean; reason?: string } {
  const upper = stripGcodeComments(cmd).toUpperCase();
  if (!upper) return { allowed: false, reason: 'คำสั่งว่างเปล่า' };
  if (/\$32\s*=\s*0\b/.test(upper) || /\$RST/i.test(upper)) {
    return { allowed: false, reason: 'ไม่อนุญาตให้ปิด Laser Mode ($32=0) หรือรีเซ็ตค่าโรงงานผ่านหน้าเว็บ' };
  }
  if (/\bM0?3\b/.test(upper)) {
    const s = extractWord(upper, 'S') ?? machine.sMaxCeiling;
    if (s > machine.pointerMaxS) {
      return {
        allowed: false,
        reason: `ห้ามสั่ง M3 กำลังสูง (S${s} > Pointer Limit S${machine.pointerMaxS}) ผ่าน Raw Console`,
      };
    }
  }
  return { allowed: true };
}
