import type { AffineMatrix2D, JigCalibrationPoint, JigSlot } from './types.js';

/** Returns the 2D identity affine transform matrix. */
export function identityAffine(): AffineMatrix2D {
  return { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
}

/** Applies a 2D affine matrix transform to a reference coordinate. */
export function applyAffine(m: AffineMatrix2D, x: number, y: number): { x: number; y: number } {
  return {
    x: m.a * x + m.b * y + m.tx,
    y: m.c * x + m.d * y + m.ty,
  };
}

function computeSimilarityTransform(p1: JigCalibrationPoint, p2: JigCalibrationPoint): AffineMatrix2D {
  const dxRef = p2.refX - p1.refX;
  const dyRef = p2.refY - p1.refY;
  const dxMeas = p2.measuredX - p1.measuredX;
  const dyMeas = p2.measuredY - p1.measuredY;

  const denom = dxRef * dxRef + dyRef * dyRef;
  if (denom < 1e-8) {
    return {
      a: 1,
      b: 0,
      c: 0,
      d: 1,
      tx: p1.measuredX - p1.refX,
      ty: p1.measuredY - p1.refY,
    };
  }

  // Orthogonal similarity matrix: [a, -c; c, a]
  const a = (dxRef * dxMeas + dyRef * dyMeas) / denom;
  const c = (dxRef * dyMeas - dyRef * dxMeas) / denom;
  const b = -c;
  const d = a;
  const tx = p1.measuredX - (a * p1.refX + b * p1.refY);
  const ty = p1.measuredY - (c * p1.refX + d * p1.refY);
  return { a, b, c, d, tx, ty };
}

function solveLinear3x3(A: number[][], rhs: number[]): [number, number, number] | null {
  const m = A.map((row, idx) => [...row, rhs[idx]]);
  for (let col = 0; col < 3; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(m[col][col]);
    for (let r = col + 1; r < 3; r++) {
      if (Math.abs(m[r][col]) > maxVal) {
        maxVal = Math.abs(m[r][col]);
        pivotRow = r;
      }
    }
    if (maxVal < 1e-9) return null;
    if (pivotRow !== col) {
      [m[col], m[pivotRow]] = [m[pivotRow], m[col]];
    }
    const pivot = m[col][col];
    for (let j = col; j < 4; j++) m[col][j] /= pivot;
    for (let r = 0; r < 3; r++) {
      if (r === col) continue;
      const factor = m[r][col];
      for (let j = col; j < 4; j++) m[r][j] -= factor * m[col][j];
    }
  }
  return [m[0][3], m[1][3], m[2][3]];
}

/**
 * Computes an affine calibration matrix from 0-4+ fiducial points.
 * Falls back gracefully to translation (1 pt) or similarity (2 pts / collinear points).
 */
export function computeCalibrationMatrix(points: JigCalibrationPoint[]): AffineMatrix2D {
  const valid = (points || []).filter(
    (p) =>
      Number.isFinite(p.refX) &&
      Number.isFinite(p.refY) &&
      Number.isFinite(p.measuredX) &&
      Number.isFinite(p.measuredY),
  );
  if (valid.length === 0) return identityAffine();
  if (valid.length === 1) {
    return {
      a: 1,
      b: 0,
      c: 0,
      d: 1,
      tx: valid[0].measuredX - valid[0].refX,
      ty: valid[0].measuredY - valid[0].refY,
    };
  }
  if (valid.length === 2) {
    return computeSimilarityTransform(valid[0], valid[1]);
  }

  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  let sx = 0;
  let sy = 0;
  const n = valid.length;

  let bx0 = 0;
  let bx1 = 0;
  let bx2 = 0;
  let by0 = 0;
  let by1 = 0;
  let by2 = 0;

  for (const p of valid) {
    sxx += p.refX * p.refX;
    sxy += p.refX * p.refY;
    syy += p.refY * p.refY;
    sx += p.refX;
    sy += p.refY;

    bx0 += p.refX * p.measuredX;
    bx1 += p.refY * p.measuredX;
    bx2 += p.measuredX;

    by0 += p.refX * p.measuredY;
    by1 += p.refY * p.measuredY;
    by2 += p.measuredY;
  }

  const normalMatrix = [
    [sxx, sxy, sx],
    [sxy, syy, sy],
    [sx, sy, n],
  ];

  const solX = solveLinear3x3(normalMatrix, [bx0, bx1, bx2]);
  const solY = solveLinear3x3(normalMatrix, [by0, by1, by2]);
  if (!solX || !solY) {
    return computeSimilarityTransform(valid[0], valid[valid.length - 1]);
  }

  return {
    a: Number(solX[0].toFixed(6)),
    b: Number(solX[1].toFixed(6)),
    tx: Number(solX[2].toFixed(4)),
    c: Number(solY[0].toFixed(6)),
    d: Number(solY[1].toFixed(6)),
    ty: Number(solY[2].toFixed(4)),
  };
}

function parseSvgNum(raw?: string | null): number | null {
  if (!raw) return null;
  const match = raw.trim().match(/^(-?\d+(?:\.\d+)?)/);
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isFinite(n) ? n : null;
}

function parseAttrMap(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([a-zA-Z0-9_-]+)\s*=\s*["']([^"']*)["']/g;
  let m: RegExpExecArray | null;
  while ((m = attrRe.exec(tag)) !== null) {
    attrs[m[1].toLowerCase()] = m[2];
  }
  return attrs;
}

/**
 * Parses `<rect>`, `<circle>`, and `<ellipse>` elements from an SVG jig template into normalized JigSlot objects.
 */
export function parseSvgJigSlots(svgText: string): JigSlot[] {
  const slots: JigSlot[] = [];
  const tagRe = /<(rect|circle|ellipse)\b[^>]*>/gi;
  let match: RegExpExecArray | null;
  let idx = 1;

  while ((match = tagRe.exec(svgText)) !== null) {
    const tagName = match[1].toLowerCase();
    const attrs = parseAttrMap(match[0]);
    const id = (attrs.id || `slot_${idx}`).replace(/[^a-zA-Z0-9_-]/g, '_');
    const name = attrs['data-name'] || attrs.id || `Slot ${idx}`;
    const compatibleRaw = attrs['data-shapes'] || '';
    const compatibleShapes = compatibleRaw
      ? compatibleRaw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

    if (tagName === 'rect') {
      const w = parseSvgNum(attrs.width);
      const h = parseSvgNum(attrs.height);
      const x = parseSvgNum(attrs.x) ?? 0;
      const y = parseSvgNum(attrs.y) ?? 0;
      if (w && h && w > 2 && h > 2) {
        slots.push({
          id,
          name,
          shape: 'rect',
          x: Number(x.toFixed(2)),
          y: Number(y.toFixed(2)),
          w: Number(w.toFixed(2)),
          h: Number(h.toFixed(2)),
          rotation: 0,
          compatibleShapes,
          enabled: true,
        });
        idx++;
      }
    } else if (tagName === 'circle') {
      const r = parseSvgNum(attrs.r);
      const cx = parseSvgNum(attrs.cx) ?? 0;
      const cy = parseSvgNum(attrs.cy) ?? 0;
      if (r && r > 1) {
        const d = Number((r * 2).toFixed(2));
        slots.push({
          id,
          name,
          shape: 'ellipse',
          x: Number((cx - r).toFixed(2)),
          y: Number((cy - r).toFixed(2)),
          w: d,
          h: d,
          rotation: 0,
          compatibleShapes,
          enabled: true,
        });
        idx++;
      }
    } else if (tagName === 'ellipse') {
      const rx = parseSvgNum(attrs.rx);
      const ry = parseSvgNum(attrs.ry);
      const cx = parseSvgNum(attrs.cx) ?? 0;
      const cy = parseSvgNum(attrs.cy) ?? 0;
      if (rx && ry && rx > 1 && ry > 1) {
        slots.push({
          id,
          name,
          shape: 'ellipse',
          x: Number((cx - rx).toFixed(2)),
          y: Number((cy - ry).toFixed(2)),
          w: Number((rx * 2).toFixed(2)),
          h: Number((ry * 2).toFixed(2)),
          rotation: 0,
          compatibleShapes,
          enabled: true,
        });
        idx++;
      }
    }
  }

  return slots;
}
