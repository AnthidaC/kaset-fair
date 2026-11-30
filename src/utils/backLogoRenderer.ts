import { createWoodPath2D, getWoodHoleGeometry, WOOD_TONES } from '../data/woodPresets';
import type { BackLogoSizeLayout, WoodConfig } from '../types';
import { resolveLogoFittedBoxMm } from './backLogoLayout';

export type BackLogoRenderMode = 'wood' | 'laser' | 'export-bw';

export interface BackLogoRenderOptions {
  wood: WoodConfig;
  layout: BackLogoSizeLayout;
  logoImg: HTMLImageElement | null;
  logoAspectRatio: number;
  secondaryLogoImg?: HTMLImageElement | null;
  secondaryLogoAspectRatio?: number;
  mode: BackLogoRenderMode;
  pxPerMm: number;
  showNfcOverlay?: boolean;
  showDimensions?: boolean;
}

function drawWoodGrainBackground(ctx: CanvasRenderingContext2D, wood: WoodConfig, pxPerMm: number): void {
  const w = wood.widthMm * pxPerMm;
  const h = wood.heightMm * pxPerMm;
  const tone = WOOD_TONES[wood.tone];

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, tone.baseLight);
  grad.addColorStop(0.5, tone.baseMid);
  grad.addColorStop(1, tone.baseDark);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.strokeStyle = tone.grainColor;
  const step = Math.max(2, pxPerMm * 0.75);
  for (let x = -step * 2; x < w + step * 2; x += step) {
    const seed = Math.sin(x * 0.13) * 1.8;
    ctx.lineWidth = Math.max(0.8, (0.35 + Math.abs(Math.cos(x * 0.21)) * 0.55) * (pxPerMm / 8));
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(
      x + seed * pxPerMm * 0.5,
      h * 0.33,
      x - seed * pxPerMm * 0.5,
      h * 0.66,
      x + seed * pxPerMm * 0.2,
      h,
    );
    ctx.stroke();
  }
  ctx.restore();
}

function drawNfcZoneOverlay(
  ctx: CanvasRenderingContext2D,
  layout: BackLogoSizeLayout,
  pxPerMm: number,
  mode: 'wood' | 'laser',
): void {
  if (!layout.nfcEnabled || layout.nfcDiameterMm <= 0) return;

  const cx = layout.nfcCenterXMm * pxPerMm;
  const cy = layout.nfcCenterYMm * pxPerMm;
  const r = (layout.nfcDiameterMm / 2) * pxPerMm;

  ctx.save();
  if (mode === 'wood') {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.setLineDash([Math.max(2, 1.1 * pxPerMm), Math.max(1.5, 0.8 * pxPerMm)]);
    ctx.strokeStyle = 'rgba(30, 64, 175, 0.72)';
    ctx.lineWidth = Math.max(1, 0.35 * pxPerMm);
    ctx.stroke();
    ctx.setLineDash([]);

    // Contactless wave arcs inside NFC circle
    ctx.strokeStyle = 'rgba(30, 64, 175, 0.48)';
    ctx.lineWidth = Math.max(1, 0.38 * pxPerMm);
    for (const frac of [0.22, 0.38, 0.54]) {
      ctx.beginPath();
      ctx.arc(cx - r * 0.08, cy - r * 0.05, r * frac, -Math.PI * 0.28, Math.PI * 0.28);
      ctx.stroke();
    }

    const fontPx = Math.max(8, Math.min(18, 2.3 * pxPerMm));
    ctx.fillStyle = 'rgba(30, 58, 138, 0.82)';
    ctx.font = `700 ${fontPx}px "Prompt", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`NFC Ø${layout.nfcDiameterMm}mm`, cx, cy + r * 0.42);
  } else {
    ctx.setLineDash([Math.max(2, 1.2 * pxPerMm), Math.max(1.5, 0.8 * pxPerMm)]);
    ctx.strokeStyle = '#2563EB';
    ctx.lineWidth = Math.max(1, 0.35 * pxPerMm);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    const fontPx = Math.max(8, Math.min(18, 2.2 * pxPerMm));
    ctx.fillStyle = 'rgba(37, 99, 235, 0.85)';
    ctx.font = `700 ${fontPx}px "Prompt", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`NFC Ø${layout.nfcDiameterMm}mm`, cx, cy);
  }
  ctx.restore();
}

export function renderBackLogoCanvas(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  options: BackLogoRenderOptions,
): { offsetX: number; offsetY: number } {
  const {
    wood,
    layout,
    logoImg,
    logoAspectRatio,
    secondaryLogoImg = null,
    secondaryLogoAspectRatio = 1.8,
    mode,
    pxPerMm,
    showNfcOverlay = true,
    showDimensions = false,
  } = options;

  const woodW = wood.widthMm * pxPerMm;
  const woodH = wood.heightMm * pxPerMm;
  const offsetX = mode === 'export-bw' ? 0 : (canvasWidth - woodW) / 2;
  const offsetY = mode === 'export-bw' ? 0 : (canvasHeight - woodH) / 2;

  ctx.clearRect(0, 0, canvasWidth, canvasHeight);
  if (mode === 'export-bw' || mode === 'laser') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);
  }

  const woodPath = createWoodPath2D({ ...wood, innerCircleDiameterMm: 0 }, pxPerMm);
  const hole = getWoodHoleGeometry(wood);
  const tone = WOOD_TONES[wood.tone];
  const inkColor = mode === 'wood' ? tone.burnColor : '#000000';

  ctx.save();
  ctx.translate(offsetX, offsetY);

  if (mode === 'wood') {
    ctx.save();
    ctx.shadowColor = 'rgba(41, 24, 10, 0.24)';
    ctx.shadowBlur = 3.0 * pxPerMm;
    ctx.shadowOffsetX = 0.6 * pxPerMm;
    ctx.shadowOffsetY = 1.8 * pxPerMm;
    ctx.fillStyle = tone.baseMid;
    ctx.fill(woodPath);
    ctx.restore();

    ctx.save();
    ctx.clip(woodPath);
    drawWoodGrainBackground(ctx, wood, pxPerMm);
  } else {
    ctx.save();
    ctx.clip(woodPath);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, woodW, woodH);
  }

  // Optional engraved thin NFC placement ring (burned onto wood if enabled)
  if (layout.engraveNfcGuideRing && layout.nfcEnabled && layout.nfcDiameterMm > 0) {
    ctx.save();
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = Math.max(0.8, 0.25 * pxPerMm);
    ctx.beginPath();
    ctx.arc(
      layout.nfcCenterXMm * pxPerMm,
      layout.nfcCenterYMm * pxPerMm,
      (layout.nfcDiameterMm / 2) * pxPerMm,
      0,
      Math.PI * 2,
    );
    ctx.stroke();
    ctx.restore();
  }

  // Non-engraved NFC visual reference overlay
  if (mode !== 'export-bw' && showNfcOverlay) {
    drawNfcZoneOverlay(ctx, layout, pxPerMm, mode);
  }

  // Draw small logo below NFC
  const fitted = resolveLogoFittedBoxMm(layout.logoWidthMm, layout.logoMaxHeightMm, logoAspectRatio);
  const logoWpx = fitted.widthMm * pxPerMm;
  const logoHpx = fitted.heightMm * pxPerMm;
  const logoCx = layout.logoCenterXMm * pxPerMm;
  const logoCy = layout.logoCenterYMm * pxPerMm;

  if (logoImg && logoImg.complete && logoImg.naturalWidth > 0) {
    ctx.save();
    ctx.translate(logoCx, logoCy);
    ctx.rotate((layout.logoRotationDeg * Math.PI) / 180);

    if (mode === 'wood') {
      const off = document.createElement('canvas');
      off.width = Math.max(1, Math.round(logoWpx));
      off.height = Math.max(1, Math.round(logoHpx));
      const offCtx = off.getContext('2d')!;
      offCtx.drawImage(logoImg, 0, 0, off.width, off.height);
      offCtx.globalCompositeOperation = 'source-in';
      offCtx.fillStyle = tone.burnColor;
      offCtx.fillRect(0, 0, off.width, off.height);

      ctx.globalAlpha = 0.92;
      ctx.drawImage(off, -logoWpx / 2, -logoHpx / 2, logoWpx, logoHpx);
    } else {
      if (mode === 'export-bw') {
        ctx.imageSmoothingEnabled = false;
      }
      ctx.globalCompositeOperation = 'multiply';
      ctx.drawImage(logoImg, -logoWpx / 2, -logoHpx / 2, logoWpx, logoHpx);
    }
    ctx.restore();
  } else if (mode !== 'export-bw') {
    // Placeholder guide box when no logo uploaded yet
    ctx.save();
    ctx.translate(logoCx, logoCy);
    ctx.rotate((layout.logoRotationDeg * Math.PI) / 180);
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = mode === 'wood' ? 'rgba(120, 53, 15, 0.5)' : 'rgba(120, 113, 108, 0.7)';
    ctx.lineWidth = 1;
    ctx.strokeRect(-logoWpx / 2, -logoHpx / 2, logoWpx, logoHpx);
    const phFont = Math.max(7, Math.min(12, 1.8 * pxPerMm));
    ctx.fillStyle = mode === 'wood' ? 'rgba(92, 45, 18, 0.75)' : '#78716c';
    ctx.font = `600 ${phFont}px "Prompt", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('LOGO', 0, 0);
    ctx.restore();
  }

  // Optional 2nd logo placement on the same piece
  if (layout.secondaryLogo?.enabled) {
    const sec = layout.secondaryLogo;
    const secFitted = resolveLogoFittedBoxMm(sec.widthMm, sec.maxHeightMm, secondaryLogoAspectRatio);
    const secWpx = secFitted.widthMm * pxPerMm;
    const secHpx = secFitted.heightMm * pxPerMm;
    const secCx = sec.centerXMm * pxPerMm;
    const secCy = sec.centerYMm * pxPerMm;

    if (secondaryLogoImg && secondaryLogoImg.complete && secondaryLogoImg.naturalWidth > 0) {
      ctx.save();
      ctx.translate(secCx, secCy);
      ctx.rotate((sec.rotationDeg * Math.PI) / 180);
      if (mode === 'wood') {
        const off2 = document.createElement('canvas');
        off2.width = Math.max(1, Math.round(secWpx));
        off2.height = Math.max(1, Math.round(secHpx));
        const off2Ctx = off2.getContext('2d')!;
        off2Ctx.drawImage(secondaryLogoImg, 0, 0, off2.width, off2.height);
        off2Ctx.globalCompositeOperation = 'source-in';
        off2Ctx.fillStyle = tone.burnColor;
        off2Ctx.fillRect(0, 0, off2.width, off2.height);
        ctx.globalAlpha = 0.92;
        ctx.drawImage(off2, -secWpx / 2, -secHpx / 2, secWpx, secHpx);
      } else {
        if (mode === 'export-bw') {
          ctx.imageSmoothingEnabled = false;
        }
        ctx.globalCompositeOperation = 'multiply';
        ctx.drawImage(secondaryLogoImg, -secWpx / 2, -secHpx / 2, secWpx, secHpx);
      }
      ctx.restore();
    } else if (mode !== 'export-bw') {
      ctx.save();
      ctx.translate(secCx, secCy);
      ctx.rotate((sec.rotationDeg * Math.PI) / 180);
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = mode === 'wood' ? 'rgba(147, 51, 234, 0.55)' : 'rgba(147, 51, 234, 0.75)';
      ctx.lineWidth = 1;
      ctx.strokeRect(-secWpx / 2, -secHpx / 2, secWpx, secHpx);
      const phFont = Math.max(6, Math.min(11, 1.6 * pxPerMm));
      ctx.fillStyle = 'rgba(126, 34, 206, 0.8)';
      ctx.font = `600 ${phFont}px "Prompt", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('LOGO 2', 0, 0);
      ctx.restore();
    }
  }

  // Optional small subtitle below the logo
  if (layout.subtitleText && layout.subtitleText.trim()) {
    const subY = (layout.logoCenterYMm + fitted.heightMm / 2 + layout.subtitleGapMm + layout.subtitleFontSizeMm * 0.5) * pxPerMm;
    const subFontPx = Math.max(4, layout.subtitleFontSizeMm * pxPerMm);
    ctx.save();
    ctx.fillStyle = inkColor;
    ctx.font = `600 ${subFontPx}px "Prompt", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(layout.subtitleText.trim(), logoCx, subY);
    ctx.restore();
  }

  if (mode === 'wood') {
    ctx.strokeStyle = tone.bevelEdge;
    ctx.lineWidth = 0.85 * pxPerMm;
    ctx.stroke(woodPath);
  }

  ctx.restore(); // end wood clip

  // Keychain hole punch (outside clip)
  if (hole && mode !== 'export-bw') {
    ctx.save();
    ctx.beginPath();
    ctx.arc(hole.x * pxPerMm, hole.y * pxPerMm, hole.r * pxPerMm, 0, Math.PI * 2);
    if (mode === 'wood') {
      ctx.fillStyle = '#f5f5f4';
      ctx.fill();
      ctx.strokeStyle = '#8b5e34';
      ctx.lineWidth = 0.45 * pxPerMm;
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#EF4444';
      ctx.lineWidth = 0.35 * pxPerMm;
      ctx.stroke();
    }
    ctx.restore();
  }

  // Laser cut outline
  if (mode === 'laser') {
    ctx.save();
    ctx.strokeStyle = '#EF4444';
    ctx.lineWidth = Math.max(1, 0.35 * pxPerMm);
    ctx.stroke(woodPath);
    ctx.restore();
  }

  // Optional dimension annotation in zoomed inspector
  if (showDimensions && mode !== 'export-bw') {
    ctx.save();
    ctx.fillStyle = '#57534e';
    ctx.font = `600 10px "Prompt", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(`${wood.widthMm} × ${wood.heightMm} mm`, woodW / 2, woodH + 14);
    ctx.restore();
  }

  ctx.restore();
  return { offsetX, offsetY };
}

export function renderBackLogoExportCanvas(
  wood: WoodConfig,
  layout: BackLogoSizeLayout,
  logoImg: HTMLImageElement | null,
  logoAspectRatio: number,
  pxPerMm: number,
  secondaryLogoImg: HTMLImageElement | null = null,
  secondaryLogoAspectRatio = 1.8,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(wood.widthMm * pxPerMm));
  canvas.height = Math.max(1, Math.round(wood.heightMm * pxPerMm));
  const ctx = canvas.getContext('2d')!;
  renderBackLogoCanvas(ctx, canvas.width, canvas.height, {
    wood,
    layout,
    logoImg,
    logoAspectRatio,
    secondaryLogoImg,
    secondaryLogoAspectRatio,
    mode: 'export-bw',
    pxPerMm,
    showNfcOverlay: false,
    showDimensions: false,
  });
  return canvas;
}

export function renderBackLogoExportPngDataUrl(
  wood: WoodConfig,
  layout: BackLogoSizeLayout,
  logoImg: HTMLImageElement | null,
  logoAspectRatio: number,
  pxPerMm = 14,
  secondaryLogoImg: HTMLImageElement | null = null,
  secondaryLogoAspectRatio = 1.8,
): string {
  return renderBackLogoExportCanvas(
    wood,
    layout,
    logoImg,
    logoAspectRatio,
    pxPerMm,
    secondaryLogoImg,
    secondaryLogoAspectRatio,
  ).toDataURL('image/png');
}

export function createSampleShopLogoDataUrl(shopName = 'WoodCraft NFC'): string {
  const cleanTitle = (shopName || 'WoodCraft NFC').trim().slice(0, 22);
  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 240;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Clean emblem icon + bold wordmark in pure black on white for crisp laser engraving
  ctx.strokeStyle = '#000000';
  ctx.fillStyle = '#000000';
  ctx.lineWidth = 10;

  // Rounded badge frame
  ctx.beginPath();
  ctx.roundRect(18, 18, canvas.width - 36, canvas.height - 36, 36);
  ctx.stroke();

  // Small NFC / flame mark on left
  ctx.beginPath();
  ctx.arc(98, 120, 40, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(98, 120, 14, 0, Math.PI * 2);
  ctx.fill();

  // Shop name text
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = '700 54px "Prompt", system-ui, sans-serif';
  ctx.fillText(cleanTitle, 165, 102);

  ctx.font = '600 26px "Prompt", system-ui, sans-serif';
  ctx.fillText('HANDCRAFTED WOOD • TAP NFC', 168, 162);

  return canvas.toDataURL('image/png');
}

// Pure JS Store ZIP builder (CRC32 + uncompressed ZIP) for bundling multi-size PNG exports
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    c = CRC_TABLE[(c ^ data[i]) & 255] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function createStoreZipBlob(entries: Array<{ name: string; data: Uint8Array }>): Blob {
  const enc = new TextEncoder();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;

  const u16 = (v: number) => [v & 255, (v >>> 8) & 255];
  const u32 = (v: number) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];

  for (const entry of entries) {
    const nameBytes = enc.encode(entry.name);
    const crc = crc32(entry.data);
    const size = entry.data.length;

    const localHeader = new Uint8Array([
      ...u32(0x04034b50),
      ...u16(20),
      ...u16(0x0800),
      ...u16(0),
      ...u16(0),
      ...u16(0x21),
      ...u32(crc),
      ...u32(size),
      ...u32(size),
      ...u16(nameBytes.length),
      ...u16(0),
    ]);
    const payload = new Uint8Array(entry.data);
    parts.push(localHeader, new Uint8Array(nameBytes), payload);

    central.push(
      new Uint8Array([
        ...u32(0x02014b50),
        ...u16(20),
        ...u16(20),
        ...u16(0x0800),
        ...u16(0),
        ...u16(0),
        ...u16(0x21),
        ...u32(crc),
        ...u32(size),
        ...u32(size),
        ...u16(nameBytes.length),
        ...u16(0),
        ...u16(0),
        ...u16(0),
        ...u16(0),
        ...u32(0),
        ...u32(offset),
      ]),
      new Uint8Array(nameBytes),
    );
    offset += localHeader.length + nameBytes.length + size;
  }

  const centralSize = central.reduce((sum, arr) => sum + arr.length, 0);
  const endHeader = new Uint8Array([
    ...u32(0x06054b50),
    ...u16(0),
    ...u16(0),
    ...u16(entries.length),
    ...u16(entries.length),
    ...u32(centralSize),
    ...u32(offset),
    ...u16(0),
  ]);

  return new Blob([...parts, ...central, endHeader], { type: 'application/zip' });
}
