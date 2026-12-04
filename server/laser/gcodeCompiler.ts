import sharp from 'sharp';
import { applyAffine } from './calibration.js';
import { validateGcodeSafety } from './safetyValidator.js';
import type {
  GcodePreflightReport,
  JigProfile,
  JigSlot,
  LaserSlotAssignment,
  MachineProfile,
  MaterialPreset,
} from './types.js';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function fmt(n: number): string {
  return n.toFixed(2);
}

/**
 * Generates a safe low-power (`<= pointerMaxS`) GRBL framing G-code loop around all assigned slots
 * (or the entire jig plate if no slots are assigned).
 */
export function compileSlotFramingGcode(
  jig: JigProfile,
  assignments: LaserSlotAssignment[],
  machine: MachineProfile,
): string {
  const slotMap = new Map(jig.slots.map((s) => [s.id, s]));
  const activeSlots = assignments.map((a) => slotMap.get(a.slotId)).filter((s): s is JigSlot => Boolean(s));

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  if (activeSlots.length > 0) {
    for (const s of activeSlots) {
      minX = Math.min(minX, s.x);
      minY = Math.min(minY, s.y);
      maxX = Math.max(maxX, s.x + s.w);
      maxY = Math.max(maxY, s.y + s.h);
    }
  } else {
    minX = 0;
    minY = 0;
    maxX = jig.plateWidthMm;
    maxY = jig.plateHeightMm;
  }

  const corners = [
    applyAffine(jig.affineMatrix, minX, minY),
    applyAffine(jig.affineMatrix, maxX, minY),
    applyAffine(jig.affineMatrix, maxX, maxY),
    applyAffine(jig.affineMatrix, minX, maxY),
  ].map((p) => ({
    x: clamp(p.x, 0, machine.bedWidthMm),
    y: clamp(p.y, 0, machine.bedHeightMm),
  }));

  const pointerS = Math.max(1, Math.min(machine.pointerMaxS, Math.round(machine.sMaxCeiling * 0.03)));
  const frameFeed = Math.min(machine.maxFeedMmMin, 2400);

  return [
    '; WoodLaser Studio Framing Preview (Safe Pointer Power)',
    'G21 ; mm mode',
    'G90 ; absolute coordinates',
    'M5 S0 ; laser off before rapid move',
    `G0 X${fmt(corners[0].x)} Y${fmt(corners[0].y)} F${Math.min(machine.maxFeedMmMin, 4000)}`,
    `M4 S${pointerS}`,
    `G1 X${fmt(corners[1].x)} Y${fmt(corners[1].y)} S${pointerS} F${frameFeed}`,
    `G1 X${fmt(corners[2].x)} Y${fmt(corners[2].y)} S${pointerS} F${frameFeed}`,
    `G1 X${fmt(corners[3].x)} Y${fmt(corners[3].y)} S${pointerS} F${frameFeed}`,
    `G1 X${fmt(corners[0].x)} Y${fmt(corners[0].y)} S${pointerS} F${frameFeed}`,
    'M5 S0 ; framing finished',
    'G0 X0.00 Y0.00',
  ].join('\n');
}

async function compileSlotRasterLines(params: {
  pngBuffer: Buffer;
  slot: JigSlot;
  rotate90: boolean;
  jig: JigProfile;
  machine: MachineProfile;
  material: MaterialPreset;
  targetPowerS: number;
}): Promise<string[]> {
  const { pngBuffer, slot, rotate90, jig, machine, material, targetPowerS } = params;
  const lineStepMm = clamp(material.lineIntervalMm || 0.2, 0.08, 0.5);
  // Clamp raster grid density to keep compile fast while remaining crisp
  const targetPxW = Math.max(12, Math.min(180, Math.round(slot.w / Math.max(0.25, lineStepMm))));
  const targetPxH = Math.max(12, Math.min(180, Math.round(slot.h / Math.max(0.25, lineStepMm))));

  let img = sharp(pngBuffer);
  if (rotate90) img = img.rotate(90);
  const { data, info } = await img
    .grayscale()
    .resize(targetPxW, targetPxH, { fit: 'inside', background: { r: 255, g: 255, b: 255 } })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const wPx = info.width;
  const hPx = info.height;
  const out: string[] = [];
  const stepX = slot.w / Math.max(1, wPx);
  const stepY = slot.h / Math.max(1, hPx);
  const feed = Math.min(machine.maxFeedMmMin, material.speedMmMin);
  const overscan = Math.max(0, Math.min(material.overscanMm || 0, 5));

  for (let row = 0; row < hPx; row++) {
    const localY = slot.y + (row + 0.5) * stepY;
    // Find contiguous dark runs (< 180 brightness)
    let firstBlack = -1;
    let lastBlack = -1;
    for (let col = 0; col < wPx; col++) {
      const lum = data[row * wPx + col];
      if (lum < 180) {
        if (firstBlack === -1) firstBlack = col;
        lastBlack = col;
      }
    }
    if (firstBlack === -1) continue;

    const reverse = row % 2 === 1;
    const startCol = reverse ? lastBlack : firstBlack;
    const endCol = reverse ? firstBlack : lastBlack;

    const rawStartX = slot.x + startCol * stepX + (reverse ? overscan : -overscan);
    const startPt = applyAffine(jig.affineMatrix, rawStartX, localY);
    out.push(`G0 X${fmt(clamp(startPt.x, 0, machine.bedWidthMm))} Y${fmt(clamp(startPt.y, 0, machine.bedHeightMm))}`);

    // Emit segmented dark runs along the row
    let col = startCol;
    const dir = reverse ? -1 : 1;
    while (reverse ? col >= endCol : col <= endCol) {
      const lum = data[row * wPx + col];
      const isDark = lum < 180;
      let runEnd = col;
      while (reverse ? runEnd + dir >= endCol : runEnd + dir <= endCol) {
        const nextLum = data[row * wPx + (runEnd + dir)];
        if ((nextLum < 180) !== isDark) break;
        runEnd += dir;
      }

      const edgeX = slot.x + (runEnd + (dir > 0 ? 1 : 0)) * stepX;
      const pt = applyAffine(jig.affineMatrix, edgeX, localY);
      const s = isDark ? targetPowerS : 0;
      out.push(`G1 X${fmt(clamp(pt.x, 0, machine.bedWidthMm))} Y${fmt(clamp(pt.y, 0, machine.bedHeightMm))} S${s} F${feed}`);
      col = runEnd + dir;
    }

    const rawEndX = slot.x + (endCol + (reverse ? 0 : 1)) * stepX + (reverse ? -overscan : overscan);
    const endPt = applyAffine(jig.affineMatrix, rawEndX, localY);
    out.push(`G1 X${fmt(clamp(endPt.x, 0, machine.bedWidthMm))} Y${fmt(clamp(endPt.y, 0, machine.bedHeightMm))} S0 F${feed}`);
  }

  return out;
}

/**
 * Compiles assigned jig slots into calibrated GRBL G-code using `M4` dynamic laser mode
 * and runs strict `validateGcodeSafety()` pre-flight verification before returning.
 */
export async function compileJobGcode(params: {
  machine: MachineProfile;
  jig: JigProfile;
  material: MaterialPreset;
  assignments: LaserSlotAssignment[];
  slotImages?: Map<string, Buffer>;
  firmwareSettings?: Record<number, number>;
}): Promise<{
  gcode: string;
  framingGcode: string;
  preflight: GcodePreflightReport;
}> {
  const { machine, jig, material, assignments, slotImages, firmwareSettings } = params;
  const slotMap = new Map(jig.slots.map((s) => [s.id, s]));

  const targetPowerS = Math.max(
    1,
    Math.min(machine.sMaxCeiling, Math.round((material.powerPct / 100) * machine.sMaxCeiling)),
  );
  const feed = Math.min(machine.maxFeedMmMin, material.speedMmMin);
  const rapidFeed = Math.min(machine.maxFeedMmMin, 5000);

  const lines: string[] = [
    `; WoodLaser Studio Compiled Job (${machine.name})`,
    `; Jig: ${jig.name} | Material: ${material.name} | Power: ${material.powerPct}% (S${targetPowerS})`,
    'G21 ; millimeters',
    'G90 ; absolute positioning',
    'M5 S0 ; safety laser off',
    `G0 F${rapidFeed}`,
    'M4 S0 ; enable GRBL dynamic laser mode',
  ];

  for (const assign of assignments) {
    const slot = slotMap.get(assign.slotId);
    if (!slot) continue;

    lines.push(`; --- Slot ${slot.id} (${assign.queueNo} ${assign.customerName}) ---`);
    const imgKey = assign.designId ? `${assign.orderId}::${assign.designId}` : assign.orderId;
    const pngBuf = slotImages?.get(assign.slotId) || slotImages?.get(imgKey) || slotImages?.get(assign.orderId);

    for (let pass = 1; pass <= Math.max(1, material.passes); pass++) {
      if (pngBuf) {
        try {
          const rasterLines = await compileSlotRasterLines({
            pngBuffer: pngBuf,
            slot,
            rotate90: assign.rotate90,
            jig,
            machine,
            material,
            targetPowerS,
          });
          if (rasterLines.length > 0) {
            lines.push(...rasterLines);
            continue;
          }
        } catch {
          // Fallback to calibrated perimeter pass below if PNG decoding fails
        }
      }

      // Calibrated slot outline engraving fallback
      const margin = 2;
      const p0 = applyAffine(jig.affineMatrix, slot.x + margin, slot.y + margin);
      const p1 = applyAffine(jig.affineMatrix, slot.x + slot.w - margin, slot.y + margin);
      const p2 = applyAffine(jig.affineMatrix, slot.x + slot.w - margin, slot.y + slot.h - margin);
      const p3 = applyAffine(jig.affineMatrix, slot.x + margin, slot.y + slot.h - margin);
      lines.push(`G0 X${fmt(p0.x)} Y${fmt(p0.y)}`);
      lines.push(`G1 X${fmt(p1.x)} Y${fmt(p1.y)} S${targetPowerS} F${feed}`);
      lines.push(`G1 X${fmt(p2.x)} Y${fmt(p2.y)} S${targetPowerS} F${feed}`);
      lines.push(`G1 X${fmt(p3.x)} Y${fmt(p3.y)} S${targetPowerS} F${feed}`);
      lines.push(`G1 X${fmt(p0.x)} Y${fmt(p0.y)} S${targetPowerS} F${feed}`);
      lines.push('G1 S0');
    }
  }

  lines.push('M5 S0 ; job complete, laser off');
  lines.push('G0 X0.00 Y0.00 ; return to origin');

  const gcode = lines.join('\n');
  const framingGcode = compileSlotFramingGcode(jig, assignments, machine);
  const preflight = validateGcodeSafety(gcode, {
    machine,
    firmwareSettings,
    materialMaxPowerS: targetPowerS,
  });

  return { gcode, framingGcode, preflight };
}
