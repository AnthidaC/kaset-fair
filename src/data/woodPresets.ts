import type { BlankCatalogItem, WoodConfig, WoodShapeId, WoodToneId } from '../types';

export interface WoodPreset {
  id: WoodShapeId;
  category: 'keychain' | 'coaster';
  label: string;
  subtitle: string;
  defaultConfig: Omit<WoodConfig, 'tone' | 'holeDiameterMm' | 'holeTopOffsetMm'>;
}

export const WOOD_PRESETS: WoodPreset[] = [
  {
    id: 'rounded-rect',
    category: 'keychain',
    label: 'สี่เหลี่ยมมุมมน',
    subtitle: '30 × 50 mm (3 × 5 ซม.)',
    defaultConfig: {
      shape: 'rounded-rect',
      widthMm: 30,
      heightMm: 50,
      cornerRadiusMm: 7,
      showHole: false,
      innerCircleDiameterMm: 0,
    },
  },
  {
    id: 'rect-medium',
    category: 'keychain',
    label: 'สี่เหลี่ยมกลาง (ช่องจิ๊ก k2)',
    subtitle: '28.5 × 43.2 mm (2.85 × 4.3 ซม.)',
    defaultConfig: {
      shape: 'rect-medium',
      widthMm: 28.5,
      heightMm: 43.2,
      cornerRadiusMm: 5,
      showHole: false,
      innerCircleDiameterMm: 0,
    },
  },
  {
    id: 'oval',
    category: 'keychain',
    label: 'ทรงวงรี',
    subtitle: '32 × 48 mm (คลาสสิก)',
    defaultConfig: {
      shape: 'oval',
      widthMm: 32,
      heightMm: 48,
      cornerRadiusMm: 0,
      showHole: false,
      innerCircleDiameterMm: 0,
    },
  },
  {
    id: 'rounded-square',
    category: 'keychain',
    label: 'สี่เหลี่ยมป้อม',
    subtitle: '35 × 40 mm (น่ารักกะทัดรัด)',
    defaultConfig: {
      shape: 'rounded-square',
      widthMm: 35,
      heightMm: 40,
      cornerRadiusMm: 10,
      showHole: false,
      innerCircleDiameterMm: 0,
    },
  },
  {
    id: 'circle',
    category: 'keychain',
    label: 'วงกลม',
    subtitle: '40 × 40 mm',
    defaultConfig: {
      shape: 'circle',
      widthMm: 40,
      heightMm: 40,
      cornerRadiusMm: 0,
      showHole: false,
      innerCircleDiameterMm: 0,
    },
  },
  {
    id: 'heart',
    category: 'keychain',
    label: 'ทรงหัวใจ',
    subtitle: '42 × 40 mm',
    defaultConfig: {
      shape: 'heart',
      widthMm: 42,
      heightMm: 40,
      cornerRadiusMm: 0,
      showHole: false,
      innerCircleDiameterMm: 0,
    },
  },
  {
    id: 'coaster-square',
    category: 'coaster',
    label: 'ที่รองแก้วสี่เหลี่ยม (หลุมกลมตรงกลาง)',
    subtitle: '90 × 90 mm (9 × 9 ซม.) • ขอบ 5 mm / หลุม Ø 80 mm',
    defaultConfig: {
      shape: 'coaster-square',
      widthMm: 90,
      heightMm: 90,
      cornerRadiusMm: 6,
      showHole: false,
      innerCircleDiameterMm: 80,
    },
  },
  {
    id: 'coaster-round',
    category: 'coaster',
    label: 'ที่รองแก้ววงกลม (หลุมกลมตรงกลาง)',
    subtitle: 'Ø 90 mm (9 ซม.) • ขอบ 5 mm / หลุม Ø 80 mm',
    defaultConfig: {
      shape: 'coaster-round',
      widthMm: 90,
      heightMm: 90,
      cornerRadiusMm: 0,
      showHole: false,
      innerCircleDiameterMm: 80,
    },
  },
];

export const WOOD_TONES: Record<
  WoodToneId,
  {
    label: string;
    baseLight: string;
    baseMid: string;
    baseDark: string;
    grainColor: string;
    burnColor: string;
    bevelEdge: string;
  }
> = {
  beech: {
    label: 'ไม้บีช (สีนวลมาตรฐาน)',
    baseLight: '#e8c499',
    baseMid: '#ddb17e',
    baseDark: '#cfa06b',
    grainColor: 'rgba(138, 86, 40, 0.14)',
    burnColor: '#4c280e',
    bevelEdge: '#b88652',
  },
  maple: {
    label: 'ไม้เมเปิ้ล (สว่างคลีน)',
    baseLight: '#f3dec2',
    baseMid: '#ead0ac',
    baseDark: '#dcbe94',
    grainColor: 'rgba(166, 120, 74, 0.11)',
    burnColor: '#542d12',
    bevelEdge: '#c7a477',
  },
  walnut: {
    label: 'ไม้วอลนัท (โทนเข้ม)',
    baseLight: '#9e704c',
    baseMid: '#8a5d3b',
    baseDark: '#744b2c',
    grainColor: 'rgba(46, 24, 10, 0.22)',
    burnColor: '#261205',
    bevelEdge: '#5b391f',
  },
  'acrylic-black': {
    label: 'อะคริลิกดำเงา (เลเซอร์ขาว)',
    baseLight: '#292524',
    baseMid: '#1c1917',
    baseDark: '#0c0a09',
    grainColor: 'rgba(255, 255, 255, 0.04)',
    burnColor: '#f5f5f4',
    bevelEdge: '#44403c',
  },
  'acrylic-clear': {
    label: 'อะคริลิกใส (เลเซอร์ขาวฝ้า)',
    baseLight: '#f0f9ff',
    baseMid: '#e0f2fe',
    baseDark: '#bae6fd',
    grainColor: 'rgba(255, 255, 255, 0.35)',
    burnColor: '#64748b',
    bevelEdge: '#7dd3fc',
  },
  'leather-tan': {
    label: 'หนัง PU สีแทน (เลเซอร์น้ำตาลเข้ม)',
    baseLight: '#c27b48',
    baseMid: '#ab6636',
    baseDark: '#8c4e24',
    grainColor: 'rgba(69, 26, 3, 0.14)',
    burnColor: '#3b1704',
    bevelEdge: '#78350f',
  },
  'metal-silver': {
    label: 'โลหะ/สแตนเลสเงิน (มาร์กดำ)',
    baseLight: '#e4e4e7',
    baseMid: '#d4d4d8',
    baseDark: '#a1a1aa',
    grainColor: 'rgba(63, 63, 70, 0.10)',
    burnColor: '#18181b',
    bevelEdge: '#71717a',
  },
};

export function createDefaultWoodConfig(): WoodConfig {
  return {
    shape: 'rounded-rect',
    widthMm: 30,
    heightMm: 50,
    cornerRadiusMm: 7,
    showHole: false,
    holeDiameterMm: 3.2,
    holeTopOffsetMm: 4.2,
    innerCircleDiameterMm: 0,
    tone: 'beech',
  };
}

export function createWoodConfigFromShapeLabel(
  shapeLabel: string,
  blankCatalog?: BlankCatalogItem[],
): WoodConfig {
  const raw = (shapeLabel || '').trim();
  const norm = raw.toLowerCase();

  let matchedBlank = blankCatalog?.find((b) => b.label === raw || b.id === norm);
  if (!matchedBlank && blankCatalog && blankCatalog.length > 0) {
    let targetId: WoodShapeId | undefined;
    if (norm.includes('ที่รองแก้วสี่เหลี่ยม') || norm.includes('coaster-square')) {
      targetId = 'coaster-square';
    } else if (norm.includes('ที่รองแก้ววงกลม') || norm.includes('ที่รองแก้วกลม') || norm.includes('coaster-round')) {
      targetId = 'coaster-round';
    } else if (norm.includes('สี่เหลี่ยมกลาง') || norm.includes('k2') || norm.includes('43.2') || norm.includes('2.85')) {
      targetId = 'rect-medium';
    } else if (norm.includes('ทรงวงรี') || norm.includes('วงรี') || norm.includes('oval')) {
      targetId = 'oval';
    } else if (norm.includes('สี่เหลี่ยมป้อม') || norm.includes('rounded-square')) {
      targetId = 'rounded-square';
    } else if (norm.includes('วงกลม') || norm.includes('circle')) {
      targetId = 'circle';
    } else if (norm.includes('ทรงหัวใจ') || norm.includes('หัวใจ') || norm.includes('heart')) {
      targetId = 'heart';
    } else if (norm.includes('สี่เหลี่ยมมุมมน') || norm.includes('rounded-rect')) {
      targetId = 'rounded-rect';
    }
    if (targetId) {
      matchedBlank = blankCatalog.find((b) => b.id === targetId);
    }
  }

  if (matchedBlank) {
    return {
      shape: matchedBlank.id,
      baseShape: matchedBlank.baseShape,
      customSvgPath: matchedBlank.customSvgPath,
      widthMm: matchedBlank.widthMm,
      heightMm: matchedBlank.heightMm,
      cornerRadiusMm: matchedBlank.cornerRadiusMm,
      showHole: matchedBlank.showHole,
      holeDiameterMm: 3.2,
      holeTopOffsetMm: 4.2,
      innerCircleDiameterMm: matchedBlank.innerCircleDiameterMm,
      tone: matchedBlank.materialTone ?? 'beech',
    };
  }

  let matchedPreset = WOOD_PRESETS.find((p) => p.label === raw || p.id === norm);
  if (!matchedPreset) {
    let targetId: WoodShapeId | undefined;
    if (norm.includes('ที่รองแก้วสี่เหลี่ยม') || norm.includes('coaster-square')) {
      targetId = 'coaster-square';
    } else if (norm.includes('ที่รองแก้ววงกลม') || norm.includes('ที่รองแก้วกลม') || norm.includes('coaster-round')) {
      targetId = 'coaster-round';
    } else if (norm.includes('สี่เหลี่ยมกลาง') || norm.includes('k2') || norm.includes('43.2') || norm.includes('2.85')) {
      targetId = 'rect-medium';
    } else if (norm.includes('ทรงวงรี') || norm.includes('วงรี') || norm.includes('oval')) {
      targetId = 'oval';
    } else if (norm.includes('สี่เหลี่ยมป้อม') || norm.includes('rounded-square')) {
      targetId = 'rounded-square';
    } else if (norm.includes('วงกลม') || norm.includes('circle')) {
      targetId = 'circle';
    } else if (norm.includes('ทรงหัวใจ') || norm.includes('หัวใจ') || norm.includes('heart')) {
      targetId = 'heart';
    } else if (norm.includes('สี่เหลี่ยมมุมมน') || norm.includes('rounded-rect')) {
      targetId = 'rounded-rect';
    }
    if (targetId) {
      matchedPreset = WOOD_PRESETS.find((p) => p.id === targetId);
    }
  }

  if (matchedPreset) {
    return {
      ...matchedPreset.defaultConfig,
      holeDiameterMm: 3.2,
      holeTopOffsetMm: 4.2,
      tone: 'beech',
    };
  }

  return createDefaultWoodConfig();
}

function scaleNormalizedSvgPath(d: string, widthMm: number, heightMm: number): string {
  const sx = widthMm / 100;
  const sy = heightMm / 100;
  let expectX = true;
  return d.replace(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi, (numStr) => {
    const val = Number(numStr);
    if (!Number.isFinite(val)) return numStr;
    const scaled = expectX ? val * sx : val * sy;
    expectX = !expectX;
    return scaled.toFixed(3);
  });
}

export function getWoodSvgOutlinePath(wood: WoodConfig): string {
  const w = wood.widthMm;
  const h = wood.heightMm;
  const effectiveShape = wood.baseShape ?? wood.shape;

  if (effectiveShape === 'custom-svg' && wood.customSvgPath?.trim()) {
    return scaleNormalizedSvgPath(wood.customSvgPath.trim(), w, h);
  }

  if (effectiveShape === 'oval' || effectiveShape === 'circle' || effectiveShape === 'coaster-round') {
    const rx = w / 2;
    const ry = h / 2;
    return `M ${rx} 0 A ${rx} ${ry} 0 1 0 ${rx} ${h} A ${rx} ${ry} 0 1 0 ${rx} 0 Z`;
  }

  if (effectiveShape === 'heart') {
    const p = (nx: number, ny: number) => `${(nx * w).toFixed(3)} ${(ny * h).toFixed(3)}`;
    return [
      `M ${p(0.5, 0.22)}`,
      `C ${p(0.38, 0.02)} ${p(0.04, 0.04)} ${p(0.04, 0.34)}`,
      `C ${p(0.04, 0.58)} ${p(0.28, 0.78)} ${p(0.5, 0.96)}`,
      `C ${p(0.72, 0.78)} ${p(0.96, 0.58)} ${p(0.96, 0.34)}`,
      `C ${p(0.96, 0.04)} ${p(0.62, 0.02)} ${p(0.5, 0.22)} Z`,
    ].join(' ');
  }

  // rounded-rect, rounded-square, or coaster-square
  const r = Math.min(wood.cornerRadiusMm, w / 2, h / 2);
  if (r <= 0.01) {
    return `M 0 0 H ${w} V ${h} H 0 Z`;
  }
  return [
    `M ${r} 0`,
    `H ${w - r}`,
    `A ${r} ${r} 0 0 1 ${w} ${r}`,
    `V ${h - r}`,
    `A ${r} ${r} 0 0 1 ${w - r} ${h}`,
    `H ${r}`,
    `A ${r} ${r} 0 0 1 0 ${h - r}`,
    `V ${r}`,
    `A ${r} ${r} 0 0 1 ${r} 0 Z`,
  ].join(' ');
}

export function getWoodHoleGeometry(wood: WoodConfig): { x: number; y: number; r: number } | null {
  if (!wood.showHole || wood.holeDiameterMm <= 0) return null;
  const effectiveShape = wood.baseShape ?? wood.shape;
  const y = effectiveShape === 'heart' ? Math.max(wood.holeTopOffsetMm + 3.5, wood.heightMm * 0.26) : wood.holeTopOffsetMm;
  return {
    x: wood.widthMm / 2,
    y,
    r: wood.holeDiameterMm / 2,
  };
}

export function getWoodInnerCircleGeometry(wood: WoodConfig): { x: number; y: number; r: number } | null {
  const dia = wood.innerCircleDiameterMm ?? 0;
  if (dia <= 0) return null;
  const maxDia = Math.min(wood.widthMm, wood.heightMm) - 2;
  const effectiveDia = Math.min(dia, Math.max(4, maxDia));
  return {
    x: wood.widthMm / 2,
    y: wood.heightMm / 2,
    r: effectiveDia / 2,
  };
}

export function createWoodPath2D(wood: WoodConfig, pxPerMm: number): Path2D {
  const w = wood.widthMm * pxPerMm;
  const h = wood.heightMm * pxPerMm;
  const path = new Path2D();
  const effectiveShape = wood.baseShape ?? wood.shape;

  if (effectiveShape === 'custom-svg' && wood.customSvgPath?.trim()) {
    try {
      const raw = new Path2D(wood.customSvgPath.trim());
      if (typeof DOMMatrix !== 'undefined') {
        path.addPath(raw, new DOMMatrix().scale(w / 100, h / 100));
        return path;
      }
    } catch {
      // fall through to rounded-rect if invalid SVG path
    }
  }

  if (effectiveShape === 'oval' || effectiveShape === 'circle' || effectiveShape === 'coaster-round') {
    path.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
    return path;
  }

  if (effectiveShape === 'heart') {
    path.moveTo(w * 0.5, h * 0.22);
    path.bezierCurveTo(w * 0.38, h * 0.02, w * 0.04, h * 0.04, w * 0.04, h * 0.34);
    path.bezierCurveTo(w * 0.04, h * 0.58, w * 0.28, h * 0.78, w * 0.5, h * 0.96);
    path.bezierCurveTo(w * 0.72, h * 0.78, w * 0.96, h * 0.58, w * 0.96, h * 0.34);
    path.bezierCurveTo(w * 0.96, h * 0.04, w * 0.62, h * 0.02, w * 0.5, h * 0.22);
    path.closePath();
    return path;
  }

  const r = Math.min(wood.cornerRadiusMm * pxPerMm, w / 2, h / 2);
  path.roundRect(0, 0, w, h, r);
  return path;
}
