import { createWoodPath2D, getWoodHoleGeometry, getWoodInnerCircleGeometry, WOOD_TONES } from '../data/woodPresets';
import type { ImageLayer, Layer, StickerLayer, TextLayer, WoodConfig } from '../types';

export type RenderMode = 'wood' | 'laser' | 'export-bw';

export interface RenderOptions {
  wood: WoodConfig;
  layers: Layer[];
  selectedLayerId: string | null;
  pxPerMm: number;
  mode: RenderMode;
  showSafeGuide?: boolean;
  showSelection?: boolean;
  snapGuides?: { xCenter: boolean; yCenter: boolean };
  imageCache: Map<string, HTMLImageElement>;
}

function drawWoodTexture(ctx: CanvasRenderingContext2D, wood: WoodConfig, pxPerMm: number): void {
  const w = wood.widthMm * pxPerMm;
  const h = wood.heightMm * pxPerMm;
  const tone = WOOD_TONES[wood.tone];

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, tone.baseLight);
  grad.addColorStop(0.5, tone.baseMid);
  grad.addColorStop(1, tone.baseDark);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle vertical organic wood grain lines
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

function drawMetalKeychainHardware(
  ctx: CanvasRenderingContext2D,
  holeX: number,
  holeY: number,
  holeR: number,
  pxPerMm: number,
): void {
  ctx.save();
  const ringRadius = 11.5 * pxPerMm;
  const ringCenterY = holeY - 12.5 * pxPerMm;

  // Outer metal split ring shadow + metallic gradient
  const metalGrad = ctx.createLinearGradient(
    holeX - ringRadius,
    ringCenterY - ringRadius,
    holeX + ringRadius,
    ringCenterY + ringRadius,
  );
  metalGrad.addColorStop(0, '#f4f4f5');
  metalGrad.addColorStop(0.35, '#a1a1aa');
  metalGrad.addColorStop(0.65, '#e4e4e7');
  metalGrad.addColorStop(1, '#71717a');

  ctx.shadowColor = 'rgba(0,0,0,0.22)';
  ctx.shadowBlur = 1.6 * pxPerMm;
  ctx.shadowOffsetY = 0.8 * pxPerMm;

  // Main key ring
  ctx.strokeStyle = metalGrad;
  ctx.lineWidth = 2.1 * pxPerMm;
  ctx.beginPath();
  ctx.arc(holeX, ringCenterY, ringRadius, 0, Math.PI * 2);
  ctx.stroke();

  // Inner groove of split ring
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(82, 82, 91, 0.45)';
  ctx.lineWidth = 0.45 * pxPerMm;
  ctx.beginPath();
  ctx.arc(holeX, ringCenterY, ringRadius - 0.3 * pxPerMm, 0.2, Math.PI * 1.9);
  ctx.stroke();

  // Small jump ring + metal stud connecting ring to hole
  ctx.strokeStyle = '#a1a1aa';
  ctx.lineWidth = 1.3 * pxPerMm;
  ctx.beginPath();
  ctx.moveTo(holeX, holeY);
  ctx.lineTo(holeX, ringCenterY + ringRadius - 0.5 * pxPerMm);
  ctx.stroke();

  const studGrad = ctx.createRadialGradient(
    holeX - 0.6 * pxPerMm,
    holeY - 1.8 * pxPerMm,
    0.2 * pxPerMm,
    holeX,
    holeY - 1.2 * pxPerMm,
    2.4 * pxPerMm,
  );
  studGrad.addColorStop(0, '#ffffff');
  studGrad.addColorStop(0.5, '#d4d4d8');
  studGrad.addColorStop(1, '#52525b');
  ctx.fillStyle = studGrad;
  ctx.beginPath();
  ctx.arc(holeX, holeY - 1.2 * pxPerMm, Math.max(holeR + 0.5 * pxPerMm, 1.9 * pxPerMm), 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawCurvedOrStraightText(
  ctx: CanvasRenderingContext2D,
  layer: TextLayer,
  pxPerMm: number,
  color: string,
): void {
  const text = layer.text;
  if (!text) return;

  const fontSizePx = layer.fontSizeMm * pxPerMm;
  const weight = layer.bold ? '700' : '500';
  ctx.font = `${weight} ${fontSizePx}px "${layer.fontFamily}", "Prompt", sans-serif`;
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  const spacingPx = layer.letterSpacingMm * pxPerMm;

  if (Math.abs(layer.arc) < 2) {
    if (Math.abs(spacingPx) < 0.2) {
      ctx.fillText(text, 0, 0);
      return;
    }
    const chars = Array.from(text);
    const widths = chars.map((ch) => ctx.measureText(ch).width);
    const totalW = widths.reduce((a, b) => a + b, 0) + spacingPx * Math.max(0, chars.length - 1);
    let cursor = -totalW / 2;
    for (let i = 0; i < chars.length; i++) {
      ctx.fillText(chars[i], cursor + widths[i] / 2, 0);
      cursor += widths[i] + spacingPx;
    }
    return;
  }

  // Curved arc text (positive arc = smile/upward curve at bottom; negative = rainbow arch)
  // Note: For Thai text with combining marks, split into grapheme clusters via Intl.Segmenter when available
  const segmenter =
    typeof Intl !== 'undefined' && 'Segmenter' in Intl
      ? new Intl.Segmenter('th', { granularity: 'grapheme' })
      : null;
  const graphemes = segmenter
    ? Array.from(segmenter.segment(text), (s) => s.segment)
    : Array.from(text);

  const widths = graphemes.map((g) => Math.max(fontSizePx * 0.2, ctx.measureText(g).width));
  const totalW = widths.reduce((a, b) => a + b, 0) + spacingPx * Math.max(0, graphemes.length - 1);

  const absArc = Math.abs(layer.arc); // 2..100
  // Radius shrinks as arc increases
  const radius = Math.max(totalW * 0.45, (140 / absArc) * pxPerMm * 4.5);
  const totalAngle = totalW / radius;
  const upwardArch = layer.arc < 0; // rainbow arch

  let angleCursor = -totalAngle / 2;
  for (let i = 0; i < graphemes.length; i++) {
    const charW = widths[i];
    const charAngle = charW / radius;
    const midAngle = angleCursor + charAngle / 2;

    ctx.save();
    if (upwardArch) {
      ctx.translate(0, radius);
      ctx.rotate(midAngle);
      ctx.translate(0, -radius);
    } else {
      ctx.translate(0, -radius);
      ctx.rotate(-midAngle);
      ctx.translate(0, radius);
    }
    ctx.fillText(graphemes[i], 0, 0);
    ctx.restore();

    angleCursor += charAngle + spacingPx / radius;
  }
}

export function measureLayerBoundsMm(
  ctx: CanvasRenderingContext2D,
  layer: Layer,
  pxPerMm: number,
): { widthMm: number; heightMm: number } {
  if (layer.type !== 'text') {
    return { widthMm: layer.widthMm, heightMm: layer.heightMm };
  }
  const fontSizePx = layer.fontSizeMm * pxPerMm;
  const weight = layer.bold ? '700' : '500';
  ctx.font = `${weight} ${fontSizePx}px "${layer.fontFamily}", "Prompt", sans-serif`;
  const metrics = ctx.measureText(layer.text || ' ');
  const charCount = Math.max(1, Array.from(layer.text).length);
  const extraSpace = Math.max(0, charCount - 1) * layer.letterSpacingMm;
  const widthMm = Math.max(6, metrics.width / pxPerMm + extraSpace + 2);
  const heightMm = Math.max(4, layer.fontSizeMm * 1.35 + (Math.abs(layer.arc) > 5 ? layer.fontSizeMm * 0.4 : 0));
  return { widthMm, heightMm };
}

function drawStickerLayer(
  ctx: CanvasRenderingContext2D,
  layer: StickerLayer,
  pxPerMm: number,
  color: string,
): void {
  const wPx = layer.widthMm * pxPerMm;
  const hPx = layer.heightMm * pxPerMm;
  const scaleX = wPx / 24;
  const scaleY = hPx / 24;
  const path = new Path2D(layer.pathData);

  ctx.save();
  ctx.translate(-wPx / 2, -hPx / 2);
  ctx.scale(scaleX, scaleY);
  if (layer.strokeOnly) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.9;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke(path);
  } else {
    ctx.fillStyle = color;
    ctx.fill(path);
  }
  ctx.restore();
}

function drawImageLayer(
  ctx: CanvasRenderingContext2D,
  layer: ImageLayer,
  pxPerMm: number,
  mode: RenderMode,
  burnColor: string,
  imageCache: Map<string, HTMLImageElement>,
): void {
  const src = mode === 'wood' ? layer.processedAlphaDataUrl : layer.processedBwDataUrl;
  const img = imageCache.get(src);
  if (!img || !img.complete || img.naturalWidth === 0) return;

  const wPx = layer.widthMm * pxPerMm;
  const hPx = layer.heightMm * pxPerMm;

  if (mode === 'wood') {
    // Tint pure black alpha artwork into realistic warm dark-brown laser burn
    const off = document.createElement('canvas');
    off.width = Math.max(1, Math.round(wPx));
    off.height = Math.max(1, Math.round(hPx));
    const offCtx = off.getContext('2d')!;
    offCtx.drawImage(img, 0, 0, off.width, off.height);
    offCtx.globalCompositeOperation = 'source-in';
    offCtx.fillStyle = burnColor;
    offCtx.fillRect(0, 0, off.width, off.height);

    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.drawImage(off, -wPx / 2, -hPx / 2, wPx, hPx);
    ctx.restore();
  } else {
    ctx.save();
    if (mode === 'export-bw') {
      ctx.imageSmoothingEnabled = false;
    }
    ctx.globalCompositeOperation = 'multiply';
    ctx.drawImage(img, -wPx / 2, -hPx / 2, wPx, hPx);
    ctx.restore();
  }
}

export function renderKeychainCanvas(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  options: RenderOptions,
): { offsetX: number; offsetY: number } {
  const { wood, layers, selectedLayerId, pxPerMm, mode, showSafeGuide, showSelection, snapGuides, imageCache } =
    options;

  const woodW = wood.widthMm * pxPerMm;
  const woodH = wood.heightMm * pxPerMm;

  // In export-bw mode, canvas matches exact wood bounding box with zero padding
  const offsetX = mode === 'export-bw' ? 0 : (canvasWidth - woodW) / 2;
  const offsetY = mode === 'export-bw' ? 0 : (canvasHeight - woodH) / 2 + (wood.showHole ? 9 * pxPerMm : 0);

  ctx.clearRect(0, 0, canvasWidth, canvasHeight);
  if (mode === 'export-bw' || mode === 'laser') {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);
  }

  const woodPath = createWoodPath2D(wood, pxPerMm);
  const hole = getWoodHoleGeometry(wood);
  const innerCircle = getWoodInnerCircleGeometry(wood);
  const tone = WOOD_TONES[wood.tone];
  const inkColor = mode === 'wood' ? tone.burnColor : '#000000';

  ctx.save();
  ctx.translate(offsetX, offsetY);

  if (mode === 'wood') {
    // Draw hardware behind/top of wood
    if (hole) {
      drawMetalKeychainHardware(ctx, hole.x * pxPerMm, hole.y * pxPerMm, hole.r * pxPerMm, pxPerMm);
    }

    // Wood blank drop shadow
    ctx.save();
    ctx.shadowColor = 'rgba(41, 24, 10, 0.28)';
    ctx.shadowBlur = 3.5 * pxPerMm;
    ctx.shadowOffsetX = 0.8 * pxPerMm;
    ctx.shadowOffsetY = 2.2 * pxPerMm;
    ctx.fillStyle = tone.baseMid;
    ctx.fill(woodPath);
    ctx.restore();

    // Clip to wood blank and draw realistic wood grain + layers
    ctx.save();
    ctx.clip(woodPath);
    drawWoodTexture(ctx, wood, pxPerMm);

    // For coasters with a recessed circular center well, draw carved sunken pocket & clip engraving inside it
    if (innerCircle) {
      const cx = innerCircle.x * pxPerMm;
      const cy = innerCircle.y * pxPerMm;
      const cr = innerCircle.r * pxPerMm;

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, cr, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(72, 38, 14, 0.08)';
      ctx.fill();

      // Inner carved rim bevel (darker top-left inner shadow + warm bottom-right catchlight)
      const bevelGrad = ctx.createLinearGradient(cx - cr, cy - cr, cx + cr, cy + cr);
      bevelGrad.addColorStop(0, 'rgba(54, 27, 9, 0.42)');
      bevelGrad.addColorStop(0.5, 'rgba(138, 86, 40, 0.14)');
      bevelGrad.addColorStop(1, 'rgba(255, 244, 224, 0.45)');
      ctx.strokeStyle = bevelGrad;
      ctx.lineWidth = Math.max(1.5, 1.3 * pxPerMm);
      ctx.stroke();

      ctx.clip();
    }
  } else {
    // Laser or Export-BW mode: clip engraving strictly inside wood blank (or inner circular coaster well)
    ctx.save();
    ctx.clip(woodPath);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, woodW, woodH);

    if (innerCircle) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(innerCircle.x * pxPerMm, innerCircle.y * pxPerMm, innerCircle.r * pxPerMm, 0, Math.PI * 2);
      ctx.clip();
    }
  }

  // Draw all visible layers
  for (const layer of layers) {
    if (!layer.visible) continue;
    ctx.save();
    ctx.translate(layer.xMm * pxPerMm, layer.yMm * pxPerMm);
    ctx.rotate((layer.rotationDeg * Math.PI) / 180);

    if (layer.type === 'image') {
      drawImageLayer(ctx, layer, pxPerMm, mode, tone.burnColor, imageCache);
    } else if (layer.type === 'text') {
      drawCurvedOrStraightText(ctx, layer, pxPerMm, inkColor);
    } else if (layer.type === 'sticker') {
      drawStickerLayer(ctx, layer, pxPerMm, inkColor);
    }

    ctx.restore();
  }

  if (innerCircle) {
    ctx.restore(); // end innerCircle clip
  }

  // Subtle wood inner bevel highlight
  if (mode === 'wood') {
    ctx.strokeStyle = tone.bevelEdge;
    ctx.lineWidth = 0.9 * pxPerMm;
    ctx.stroke(woodPath);
  }

  ctx.restore(); // end wood clip

  // Punch keychain hole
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

  // Laser preview cut outline & safe zone guides (never shown in export-bw)
  if (mode === 'laser') {
    ctx.save();
    ctx.strokeStyle = '#EF4444';
    ctx.lineWidth = Math.max(1, 0.35 * pxPerMm);
    ctx.stroke(woodPath);
    if (innerCircle) {
      ctx.beginPath();
      ctx.arc(innerCircle.x * pxPerMm, innerCircle.y * pxPerMm, innerCircle.r * pxPerMm, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (showSafeGuide && mode !== 'export-bw') {
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = mode === 'wood' ? 'rgba(120, 53, 15, 0.28)' : 'rgba(239, 68, 68, 0.35)';
    ctx.lineWidth = 1;
    if (innerCircle) {
      ctx.beginPath();
      ctx.arc(
        innerCircle.x * pxPerMm,
        innerCircle.y * pxPerMm,
        Math.max(2, innerCircle.r - 2.5) * pxPerMm,
        0,
        Math.PI * 2,
      );
      ctx.stroke();
    } else {
      const inset = 2.5 * pxPerMm;
      ctx.strokeRect(
        inset,
        wood.showHole ? 7.5 * pxPerMm : inset,
        woodW - inset * 2,
        woodH - (wood.showHole ? 10 * pxPerMm : inset * 2),
      );
    }
    ctx.restore();
  }

  // Magnetic snap guide lines
  if (snapGuides && mode !== 'export-bw') {
    ctx.save();
    ctx.strokeStyle = '#0ea5e9';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    if (snapGuides.xCenter) {
      ctx.beginPath();
      ctx.moveTo(woodW / 2, 0);
      ctx.lineTo(woodW / 2, woodH);
      ctx.stroke();
    }
    if (snapGuides.yCenter) {
      ctx.beginPath();
      ctx.moveTo(0, woodH / 2);
      ctx.lineTo(woodW, woodH / 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Selection bounding box + resize & rotate handles
  if (showSelection && selectedLayerId && mode !== 'export-bw') {
    const selected = layers.find((l) => l.id === selectedLayerId && l.visible);
    if (selected) {
      const bounds = measureLayerBoundsMm(ctx, selected, pxPerMm);
      const bw = bounds.widthMm * pxPerMm;
      const bh = bounds.heightMm * pxPerMm;

      ctx.save();
      ctx.translate(selected.xMm * pxPerMm, selected.yMm * pxPerMm);
      ctx.rotate((selected.rotationDeg * Math.PI) / 180);

      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(-bw / 2, -bh / 2, bw, bh);
      ctx.setLineDash([]);

      // Bottom-right resize handle
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(bw / 2, bh / 2, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Top rotation handle
      ctx.beginPath();
      ctx.moveTo(0, -bh / 2);
      ctx.lineTo(0, -bh / 2 - 18);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -bh / 2 - 18, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.restore();
    }
  }

  ctx.restore();
  return { offsetX, offsetY };
}
