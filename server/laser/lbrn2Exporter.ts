import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { atomicWriteFileSync } from '../safeStorage.js';
import { applyAffine } from './calibration.js';
import type { JigProfile, LaserSlotAssignment, MachineProfile, MaterialPreset } from './types.js';

function escapeXml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildXForm(cx: number, cy: number, rotate90: boolean): string {
  if (rotate90) {
    return `0 1 -1 0 ${cx.toFixed(4)} ${cy.toFixed(4)}`;
  }
  return `1 0 0 1 ${cx.toFixed(4)} ${cy.toFixed(4)}`;
}

/**
 * Generates a LightBurn `.lbrn2` XML project containing calibrated slot bitmaps,
 * pre-configured `<CutSetting>` parameters, and Tool (`T1`) alignment/queue guides.
 */
export async function exportJobToLightBurnLbrn2(params: {
  machine: MachineProfile;
  jig: JigProfile;
  material: MaterialPreset;
  assignments: LaserSlotAssignment[];
  slotImages?: Map<string, Buffer>;
  includeJigFrame?: boolean;
}): Promise<{ xml: string; filename: string; bitmapCount: number }> {
  const { machine, jig, material, assignments, slotImages, includeJigFrame = true } = params;
  const speedMmPerSec = Math.max(0.5, material.speedMmMin / 60).toFixed(2);
  const slotMap = new Map(jig.slots.map((s) => [s.id, s]));

  const shapes: string[] = [];

  if (includeJigFrame) {
    const plateCenter = applyAffine(jig.affineMatrix, jig.plateWidthMm / 2, jig.plateHeightMm / 2);
    shapes.push(
      `  <Shape Type="Rect" CutIndex="29" W="${jig.plateWidthMm.toFixed(3)}" H="${jig.plateHeightMm.toFixed(3)}" Cr="0">
    <XForm>${buildXForm(plateCenter.x, plateCenter.y, false)}</XForm>
  </Shape>`,
    );

    for (const slot of jig.slots) {
      const c = applyAffine(jig.affineMatrix, slot.x + slot.w / 2, slot.y + slot.h / 2);
      const shapeType = slot.shape === 'ellipse' ? 'Ellipse' : 'Rect';
      const sizeAttrs =
        slot.shape === 'ellipse'
          ? `Rx="${(slot.w / 2).toFixed(3)}" Ry="${(slot.h / 2).toFixed(3)}"`
          : `W="${slot.w.toFixed(3)}" H="${slot.h.toFixed(3)}" Cr="2"`;
      shapes.push(
        `  <Shape Type="${shapeType}" CutIndex="29" ${sizeAttrs}>
    <XForm>${buildXForm(c.x, c.y, false)}</XForm>
  </Shape>`,
      );
    }
  }

  let bitmapCount = 0;
  for (const assign of assignments) {
    const slot = slotMap.get(assign.slotId);
    if (!slot) continue;

    const c = applyAffine(jig.affineMatrix, slot.x + slot.w / 2, slot.y + slot.h / 2);
    const labelY = c.y + slot.h / 2 + 3.5;
    shapes.push(
      `  <Shape Type="Text" CutIndex="29" Font="Arial,-1,4,5,50,0,0,0,0,0" Str="${escapeXml(`${assign.queueNo} ${assign.customerName}`)}" H="3.2" AlignH="1" AlignV="1">
    <XForm>${buildXForm(c.x, labelY, false)}</XForm>
  </Shape>`,
    );

    const imgKey = assign.designId ? `${assign.orderId}::${assign.designId}` : assign.orderId;
    const pngBuf = slotImages?.get(assign.slotId) || slotImages?.get(imgKey) || slotImages?.get(assign.orderId);
    if (pngBuf) {
      let prepared = pngBuf;
      let wMm = slot.w;
      let hMm = slot.h;
      try {
        const meta = await sharp(pngBuf).metadata();
        if (meta.width && meta.height) {
          prepared = await sharp(pngBuf).png().toBuffer();
        }
      } catch {
        // Keep raw buffer if metadata check fails
      }
      if (assign.rotate90) {
        wMm = slot.h;
        hMm = slot.w;
      }
      const b64 = prepared.toString('base64');
      shapes.push(
        `  <Shape Type="Bitmap" CutIndex="0" W="${wMm.toFixed(3)}" H="${hMm.toFixed(3)}" File="${escapeXml(`${assign.queueNo}_${assign.slotId}.png`)}" Data="${b64}" Dither="${escapeXml(material.ditherMode)}">
    <XForm>${buildXForm(c.x, c.y, assign.rotate90)}</XForm>
  </Shape>`,
      );
      bitmapCount++;
    }
  }

  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const safeJigId = jig.id.replace(/[^a-zA-Z0-9_-]/g, '-');
  const filename = `woodlaser-${safeJigId}-${stamp}.lbrn2`;

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<LightBurnProject AppVersion="1.6.00" FormatVersion="1" MaterialHeight="0" MirrorX="False" MirrorY="False">
  <VariableText>
    <Start Value="0"/>
    <Current Value="0"/>
  </VariableText>
  <Notes>${escapeXml(`Machine: ${machine.name} | Material: ${material.name} | Slots: ${assignments.length}`)}</Notes>
  <CutSetting type="Image">
    <index Value="0"/>
    <name Value="${escapeXml(`C00-${material.name}`)}" />
    <priority Value="0"/>
    <speed Value="${speedMmPerSec}"/>
    <maxPower Value="${material.powerPct}"/>
    <minPower Value="0"/>
    <numPasses Value="${material.passes}"/>
    <DPI Value="${material.dpi}"/>
    <airAssist Value="${material.airAssist ? 1 : 0}"/>
    <overscan Value="${material.overscanMm}"/>
    <ditherMode Value="${escapeXml(material.ditherMode || 'threshold')}"/>
  </CutSetting>
  <CutSetting type="Cut">
    <index Value="2"/>
    <name Value="C02-CutOutline"/>
    <doOutput Value="0"/>
    <speed Value="10"/>
    <maxPower Value="80"/>
    <minPower Value="10"/>
  </CutSetting>
  <CutSetting type="Tool">
    <index Value="29"/>
    <name Value="T1-JigFrame"/>
    <doOutput Value="0"/>
  </CutSetting>
${shapes.join('\n')}
</LightBurnProject>
`;

  return { xml, filename, bitmapCount };
}

/**
 * Safely writes an exported LightBurn `.lbrn2` project into a machine's configured Watch Folder.
 * Rejects path traversal tokens inside `filename`.
 */
export function writeToWatchFolder(
  watchFolderPath: string,
  filename: string,
  content: string,
): { writtenPath: string; sizeBytes: number } {
  const cleanDir = path.resolve(watchFolderPath.trim());
  if (!watchFolderPath.trim()) {
    throw new Error('ยังไม่ได้กำหนด Watch Folder Path ในโปรไฟล์เครื่อง');
  }
  if (!filename || filename.includes('..') || filename.includes('/') || filename.includes('\\')) {
    throw new Error('ชื่อไฟล์ไม่ปลอดภัย');
  }
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '-');
  if (!safeName.toLowerCase().endsWith('.lbrn2')) {
    throw new Error('Watch Folder รองรับเฉพาะไฟล์ .lbrn2');
  }

  fs.mkdirSync(cleanDir, { recursive: true });
  const targetPath = path.join(cleanDir, safeName);
  const resolvedTarget = path.resolve(targetPath);
  if (!resolvedTarget.startsWith(cleanDir)) {
    throw new Error('ไม่อนุญาตให้เขียนไฟล์ออกนอก Watch Folder');
  }

  const buf = Buffer.from(content, 'utf8');
  atomicWriteFileSync(resolvedTarget, buf);
  return { writtenPath: resolvedTarget, sizeBytes: buf.length };
}
