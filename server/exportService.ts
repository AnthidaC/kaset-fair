import potrace from 'potrace';

export interface ExportSvgParams {
  pngBase64: string;
  widthMm: number;
  heightMm: number;
  outlineSvgPath?: string;
  holeCenterMm?: { x: number; y: number; r: number } | null;
  innerCircleMm?: { x: number; y: number; r: number } | null;
  nfcGuideCircleMm?: { x: number; y: number; r: number } | null;
  includeCutOutline?: boolean;
}

export interface BackLogoSheetItem {
  shapeId: string;
  label: string;
  pngBase64: string;
  widthMm: number;
  heightMm: number;
  outlineSvgPath: string;
  holeCenterMm?: { x: number; y: number; r: number } | null;
  nfcGuideCircleMm?: { x: number; y: number; r: number } | null;
}

function readPngDimensions(buffer: Buffer): { width: number; height: number } {
  // PNG signature is 8 bytes, followed by IHDR chunk length (4), type "IHDR" (4), width (4), height (4)
  if (buffer.length < 24 || buffer.toString('ascii', 12, 16) !== 'IHDR') {
    throw new Error('ไฟล์ PNG ไม่ถูกต้อง (ไม่พบข้อมูล IHDR)');
  }
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (!width || !height) {
    throw new Error('ขนาดภาพ PNG ไม่ถูกต้อง');
  }
  return { width, height };
}

function traceWithPotrace(buffer: Buffer): Promise<string> {
  return new Promise((resolve, reject) => {
    potrace.trace(
      buffer,
      {
        threshold: 128,
        turdSize: 2,
        optCurve: true,
        optTolerance: 0.2,
        blackOnWhite: true,
        color: '#000000',
        background: 'transparent',
      },
      (err, svg) => {
        if (err) {
          reject(err);
          return;
        }
        resolve(svg);
      },
    );
  });
}

function extractPathElements(potraceSvg: string): string {
  const matches = potraceSvg.match(/<path\b[^>]*>/gi);
  if (!matches || matches.length === 0) {
    return '';
  }
  // Remove inline fill/stroke attrs from individual paths so parent <g id="C00-Engrave"> controls LightBurn color cleanly
  return matches
    .map((tag) => tag.replace(/\s+(fill|stroke|stroke-width|fill-rule)="[^"]*"/gi, ''))
    .join('\n    ');
}

export async function tracePngToLightBurnSvg(params: ExportSvgParams): Promise<string> {
  const cleanBase64 = params.pngBase64.replace(/^data:image\/png;base64,/, '');
  const pngBuffer = Buffer.from(cleanBase64, 'base64');
  const { width: pxW, height: pxH } = readPngDimensions(pngBuffer);

  const rawSvg = await traceWithPotrace(pngBuffer);
  const pathTags = extractPathElements(rawSvg);

  const widthMm = Number(params.widthMm.toFixed(3));
  const heightMm = Number(params.heightMm.toFixed(3));
  const scaleX = (widthMm / pxW).toFixed(6);
  const scaleY = (heightMm / pxH).toFixed(6);

  const cutLines: string[] = [];
  if (params.includeCutOutline && params.outlineSvgPath) {
    cutLines.push(`    <path d="${params.outlineSvgPath}" />`);
    if (params.holeCenterMm && params.holeCenterMm.r > 0) {
      cutLines.push(
        `    <circle cx="${params.holeCenterMm.x.toFixed(3)}" cy="${params.holeCenterMm.y.toFixed(3)}" r="${params.holeCenterMm.r.toFixed(3)}" />`,
      );
    }
    if (params.innerCircleMm && params.innerCircleMm.r > 0) {
      cutLines.push(
        `    <circle cx="${params.innerCircleMm.x.toFixed(3)}" cy="${params.innerCircleMm.y.toFixed(3)}" r="${params.innerCircleMm.r.toFixed(3)}" />`,
      );
    }
  }

  const cutGroup =
    cutLines.length > 0
      ? `\n  <!-- LightBurn Layer C02 (Red): Wood Blank Alignment / Cut Outline -->\n  <g id="C02-CutOutline" fill="none" stroke="#FF0000" stroke-width="0.2">\n${cutLines.join('\n')}\n  </g>`
      : '';

  const nfcGuideGroup =
    params.includeCutOutline && params.nfcGuideCircleMm && params.nfcGuideCircleMm.r > 0
      ? `\n  <!-- LightBurn Layer T1 (Blue): NFC Placement Guide -->\n  <g id="T1-NfcGuide" fill="none" stroke="#2563EB" stroke-width="0.2" stroke-dasharray="1.2 0.8">\n    <circle cx="${params.nfcGuideCircleMm.x.toFixed(3)}" cy="${params.nfcGuideCircleMm.y.toFixed(3)}" r="${params.nfcGuideCircleMm.r.toFixed(3)}" />\n  </g>`
      : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${widthMm}mm" height="${heightMm}mm" viewBox="0 0 ${widthMm} ${heightMm}">
  <!-- LightBurn Layer C00 (Black): Laser Engrave / Fill -->
  <g id="C00-Engrave" fill="#000000" stroke="none" fill-rule="evenodd" transform="scale(${scaleX}, ${scaleY})">
    ${pathTags}
  </g>${cutGroup}${nfcGuideGroup}
</svg>
`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export async function traceBackLogoSheetToLightBurnSvg(items: BackLogoSheetItem[]): Promise<string> {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('ไม่มีรายการขนาดสินค้าสำหรับสร้างไฟล์แผ่นรวม SVG');
  }

  const outerMarginMm = 8;
  const gapMm = 8;
  const labelSpaceMm = 6;
  const maxRowWidthMm = 220;

  let cursorX = outerMarginMm;
  let cursorY = outerMarginMm;
  let rowMaxH = 0;
  let sheetMaxX = outerMarginMm;
  let sheetMaxY = outerMarginMm;

  const engraveGroups: string[] = [];
  const cutGroups: string[] = [];
  const guideGroups: string[] = [];

  for (const item of items) {
    const wMm = Number(item.widthMm.toFixed(3));
    const hMm = Number(item.heightMm.toFixed(3));

    if (cursorX > outerMarginMm && cursorX + wMm + outerMarginMm > maxRowWidthMm) {
      cursorX = outerMarginMm;
      cursorY += rowMaxH + gapMm + labelSpaceMm;
      rowMaxH = 0;
    }

    const x = Number(cursorX.toFixed(3));
    const y = Number(cursorY.toFixed(3));

    const cleanBase64 = item.pngBase64.replace(/^data:image\/png;base64,/, '');
    const pngBuffer = Buffer.from(cleanBase64, 'base64');
    const { width: pxW, height: pxH } = readPngDimensions(pngBuffer);
    const rawSvg = await traceWithPotrace(pngBuffer);
    const pathTags = extractPathElements(rawSvg);

    const scaleX = (wMm / pxW).toFixed(6);
    const scaleY = (hMm / pxH).toFixed(6);

    if (pathTags) {
      engraveGroups.push(
        `    <g id="engrave-${escapeXml(item.shapeId)}" transform="translate(${x}, ${y}) scale(${scaleX}, ${scaleY})">\n      ${pathTags}\n    </g>`,
      );
    }

    const cutInner: string[] = [];
    if (item.outlineSvgPath) {
      cutInner.push(`      <path d="${item.outlineSvgPath}" />`);
    }
    if (item.holeCenterMm && item.holeCenterMm.r > 0) {
      cutInner.push(
        `      <circle cx="${item.holeCenterMm.x.toFixed(3)}" cy="${item.holeCenterMm.y.toFixed(3)}" r="${item.holeCenterMm.r.toFixed(3)}" />`,
      );
    }
    if (cutInner.length > 0) {
      cutGroups.push(
        `    <g id="cut-${escapeXml(item.shapeId)}" transform="translate(${x}, ${y})">\n${cutInner.join('\n')}\n    </g>`,
      );
    }

    const nfcEl =
      item.nfcGuideCircleMm && item.nfcGuideCircleMm.r > 0
        ? `\n      <circle cx="${item.nfcGuideCircleMm.x.toFixed(3)}" cy="${item.nfcGuideCircleMm.y.toFixed(3)}" r="${item.nfcGuideCircleMm.r.toFixed(3)}" stroke-dasharray="1.2 0.8" />`
        : '';
    const labelText = `${item.label} (${wMm}×${hMm}mm)`;
    guideGroups.push(
      `    <g id="guide-${escapeXml(item.shapeId)}" transform="translate(${x}, ${y})">${nfcEl}\n      <text x="${(wMm / 2).toFixed(3)}" y="${(hMm + 4).toFixed(3)}" fill="#2563EB" stroke="none" font-family="sans-serif" font-size="2.6" text-anchor="middle">${escapeXml(labelText)}</text>\n    </g>`,
    );

    cursorX += wMm + gapMm;
    rowMaxH = Math.max(rowMaxH, hMm);
    sheetMaxX = Math.max(sheetMaxX, x + wMm + outerMarginMm);
    sheetMaxY = Math.max(sheetMaxY, y + hMm + labelSpaceMm + outerMarginMm);
  }

  const totalW = Number(sheetMaxX.toFixed(3));
  const totalH = Number(sheetMaxY.toFixed(3));

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}mm" height="${totalH}mm" viewBox="0 0 ${totalW} ${totalH}">
  <!-- LightBurn Layer C00 (Black): Back Logo Laser Engrave -->
  <g id="C00-Engrave" fill="#000000" stroke="none" fill-rule="evenodd">
${engraveGroups.join('\n')}
  </g>
  <!-- LightBurn Layer C02 (Red): Blank Outlines & Holes -->
  <g id="C02-CutOutline" fill="none" stroke="#FF0000" stroke-width="0.2">
${cutGroups.join('\n')}
  </g>
  <!-- LightBurn Layer T1 (Blue): NFC Placement Guides & Size Labels (Do Not Engrave) -->
  <g id="T1-NfcGuide" fill="none" stroke="#2563EB" stroke-width="0.2">
${guideGroups.join('\n')}
  </g>
</svg>
`;
}
