import { WOOD_PRESETS } from '../data/woodPresets';
import type {
  BackLogoAsset,
  BackLogoConfig,
  BackLogoProcessOptions,
  BackLogoSizeLayout,
  BackLogoVariant,
  BlankCatalogItem,
  SecondaryBackLogoPlacement,
  WoodConfig,
  WoodShapeId,
  WoodToneId,
} from '../types';

export const DEFAULT_BACK_LOGO_PROCESS_OPTIONS: BackLogoProcessOptions = {
  threshold: 170,
  lineWeight: 0,
  despeckle: true,
  invert: false,
  autoTrim: true,
};

export const JIG_SLOT_TO_SHAPE_ID: Record<string, WoodShapeId> = {
  sq: 'coaster-square',
  ci: 'coaster-round',
  k1l: 'rounded-rect',
  k1r: 'rounded-rect',
  k2l: 'rect-medium',
  k2r: 'rect-medium',
  k3l: 'circle',
  k3r: 'circle',
  b_sq: 'coaster-square',
  b_k1l: 'rounded-rect',
  b_k2l: 'rect-medium',
  b_k3l: 'circle',
};

export const SHAPE_ID_TO_JIG_SLOTS: Record<string, string[]> = {
  'rounded-rect': ['k1l', 'k1r', 'b_k1l'],
  'rect-medium': ['k2l', 'k2r', 'b_k2l'],
  oval: [],
  'rounded-square': [],
  circle: ['k3l', 'k3r', 'b_k3l'],
  heart: [],
  'coaster-square': ['sq', 'b_sq'],
  'coaster-round': ['ci'],
};

interface PresetBackGeometry {
  widthMm: number;
  heightMm: number;
  nfcCenterXMm: number;
  nfcCenterYMm: number;
  logoCenterXMm: number;
  logoCenterYMm: number;
  logoWidthMm: number;
  logoMaxHeightMm: number;
}

const PRESET_BACK_GEOMETRY: Partial<Record<string, PresetBackGeometry>> = {
  'rounded-rect': {
    widthMm: 30,
    heightMm: 50,
    nfcCenterXMm: 15,
    nfcCenterYMm: 16.5,
    logoCenterXMm: 15,
    logoCenterYMm: 39.5,
    logoWidthMm: 18,
    logoMaxHeightMm: 9,
  },
  'rect-medium': {
    widthMm: 28.5,
    heightMm: 43.2,
    nfcCenterXMm: 14.25,
    nfcCenterYMm: 15.5,
    logoCenterXMm: 14.25,
    logoCenterYMm: 35.6,
    logoWidthMm: 17,
    logoMaxHeightMm: 7,
  },
  oval: {
    widthMm: 32,
    heightMm: 48,
    nfcCenterXMm: 16,
    nfcCenterYMm: 17.5,
    logoCenterXMm: 16,
    logoCenterYMm: 38.5,
    logoWidthMm: 16,
    logoMaxHeightMm: 7.5,
  },
  'rounded-square': {
    widthMm: 35,
    heightMm: 40,
    nfcCenterXMm: 17.5,
    nfcCenterYMm: 15.0,
    logoCenterXMm: 17.5,
    logoCenterYMm: 33.8,
    logoWidthMm: 17,
    logoMaxHeightMm: 6.5,
  },
  circle: {
    widthMm: 40,
    heightMm: 40,
    nfcCenterXMm: 20,
    nfcCenterYMm: 15.5,
    logoCenterXMm: 20,
    logoCenterYMm: 33.8,
    logoWidthMm: 16,
    logoMaxHeightMm: 6,
  },
  heart: {
    widthMm: 42,
    heightMm: 40,
    nfcCenterXMm: 21,
    nfcCenterYMm: 18.0,
    logoCenterXMm: 21,
    logoCenterYMm: 34.0,
    logoWidthMm: 11,
    logoMaxHeightMm: 5,
  },
  'coaster-round': {
    widthMm: 90,
    heightMm: 90,
    nfcCenterXMm: 45,
    nfcCenterYMm: 45.0,
    logoCenterXMm: 45,
    logoCenterYMm: 69.0,
    logoWidthMm: 32,
    logoMaxHeightMm: 14,
  },
  'coaster-square': {
    widthMm: 90,
    heightMm: 90,
    nfcCenterXMm: 45,
    nfcCenterYMm: 45.0,
    logoCenterXMm: 45,
    logoCenterYMm: 69.0,
    logoWidthMm: 32,
    logoMaxHeightMm: 14,
  },
};

function round2(n: number): number {
  return Number(n.toFixed(2));
}

export function getFallbackBlankCatalog(): BlankCatalogItem[] {
  return WOOD_PRESETS.map((p) => ({
    id: p.id,
    category: p.category,
    label: p.label,
    enabled: true,
    widthMm: p.defaultConfig.widthMm,
    heightMm: p.defaultConfig.heightMm,
    cornerRadiusMm: p.defaultConfig.cornerRadiusMm,
    innerCircleDiameterMm: p.defaultConfig.innerCircleDiameterMm ?? 0,
    showHole: p.defaultConfig.showHole,
    stock: 50,
    priceOverride: null,
  }));
}

export function getDefaultBackLogoLayoutForBlank(
  blank: Pick<BlankCatalogItem, 'id' | 'category' | 'widthMm' | 'heightMm' | 'showHole'>,
  nfcDiameterMm = 25,
): BackLogoSizeLayout {
  const safeNfcDia = Math.max(8, Math.min(60, Number(nfcDiameterMm) || 25));
  const preset = PRESET_BACK_GEOMETRY[blank.id];
  const matchesPresetDims =
    preset &&
    Math.abs(blank.widthMm - preset.widthMm) < 0.6 &&
    Math.abs(blank.heightMm - preset.heightMm) < 0.6 &&
    Math.abs(safeNfcDia - 25) < 0.1;

  if (matchesPresetDims) {
    return {
      shapeId: blank.id,
      enabled: true,
      nfcEnabled: true,
      nfcDiameterMm: safeNfcDia,
      nfcCenterXMm: preset.nfcCenterXMm,
      nfcCenterYMm: preset.nfcCenterYMm,
      logoWidthMm: preset.logoWidthMm,
      logoMaxHeightMm: preset.logoMaxHeightMm,
      logoCenterXMm: preset.logoCenterXMm,
      logoCenterYMm: preset.logoCenterYMm,
      logoRotationDeg: 0,
      subtitleText: '',
      subtitleFontSizeMm: blank.category === 'coaster' ? 3.2 : 2.1,
      subtitleGapMm: blank.category === 'coaster' ? 2.0 : 1.0,
      engraveNfcGuideRing: false,
    };
  }

  // Dynamic geometry calculation for custom dimensions or non-25mm NFC diameter
  const w = Math.max(15, blank.widthMm);
  const h = Math.max(15, blank.heightMm);
  const cx = round2(w / 2);
  const nfcR = safeNfcDia / 2;

  let nfcCy = round2(h / 2);
  if (blank.category === 'keychain') {
    const holeBottomMm = blank.showHole
      ? blank.id === 'heart'
        ? Math.max(7.7, h * 0.26) + 1.6
        : 4.2 + 1.6
      : 2.5;
    const minNfcCy = holeBottomMm + 0.5 + nfcR;
    const maxNfcCy = Math.max(minNfcCy, h - nfcR - 7.0);
    nfcCy = round2(Math.min(maxNfcCy, Math.max(minNfcCy, h * 0.36)));
  }

  const nfcBottom = nfcCy + nfcR;
  const bottomEdgeLimit = h - (blank.category === 'coaster' ? 6 : 2.2);
  const availableBelow = Math.max(4, bottomEdgeLimit - nfcBottom);
  const logoMaxHeightMm = round2(
    Math.min(blank.category === 'coaster' ? 16 : 9, Math.max(3.5, availableBelow * 0.72)),
  );
  const logoWidthMm = round2(
    Math.min(w * (blank.id === 'heart' ? 0.3 : 0.56), blank.category === 'coaster' ? 36 : 22),
  );
  const logoCenterYMm = round2(Math.min(bottomEdgeLimit - logoMaxHeightMm / 2, nfcBottom + availableBelow * 0.5));

  return {
    shapeId: blank.id,
    enabled: true,
    nfcEnabled: true,
    nfcDiameterMm: safeNfcDia,
    nfcCenterXMm: cx,
    nfcCenterYMm: nfcCy,
    logoWidthMm,
    logoMaxHeightMm,
    logoCenterXMm: cx,
    logoCenterYMm,
    logoRotationDeg: 0,
    subtitleText: '',
    subtitleFontSizeMm: blank.category === 'coaster' ? 3.2 : 2.1,
    subtitleGapMm: blank.category === 'coaster' ? 2.0 : 1.0,
    engraveNfcGuideRing: false,
  };
}

interface PresetNoNfcGeometry {
  widthMm: number;
  heightMm: number;
  logoCenterXMm: number;
  logoCenterYMm: number;
  logoWidthMm: number;
  logoMaxHeightMm: number;
}

const PRESET_NO_NFC_GEOMETRY: Partial<Record<string, PresetNoNfcGeometry>> = {
  'rounded-rect': { widthMm: 30, heightMm: 50, logoCenterXMm: 15, logoCenterYMm: 25.0, logoWidthMm: 22, logoMaxHeightMm: 22 },
  'rect-medium': { widthMm: 28.5, heightMm: 43.2, logoCenterXMm: 14.25, logoCenterYMm: 21.6, logoWidthMm: 20.5, logoMaxHeightMm: 20 },
  oval: { widthMm: 32, heightMm: 48, logoCenterXMm: 16, logoCenterYMm: 24.0, logoWidthMm: 22, logoMaxHeightMm: 22 },
  'rounded-square': { widthMm: 35, heightMm: 40, logoCenterXMm: 17.5, logoCenterYMm: 20.0, logoWidthMm: 24, logoMaxHeightMm: 20 },
  circle: { widthMm: 40, heightMm: 40, logoCenterXMm: 20, logoCenterYMm: 20.0, logoWidthMm: 26, logoMaxHeightMm: 22 },
  heart: { widthMm: 42, heightMm: 40, logoCenterXMm: 21, logoCenterYMm: 19.5, logoWidthMm: 20, logoMaxHeightMm: 15 },
  'coaster-round': { widthMm: 90, heightMm: 90, logoCenterXMm: 45, logoCenterYMm: 45.0, logoWidthMm: 54, logoMaxHeightMm: 38 },
  'coaster-square': { widthMm: 90, heightMm: 90, logoCenterXMm: 45, logoCenterYMm: 45.0, logoWidthMm: 54, logoMaxHeightMm: 38 },
};

export function createDefaultBackLogoConfig(catalog?: BlankCatalogItem[]): BackLogoConfig {
  const blanks = catalog && catalog.length > 0 ? catalog : getFallbackBlankCatalog();
  const layouts: Record<string, BackLogoSizeLayout> = {};
  const noNfcLayouts: Record<string, BackLogoSizeLayout> = {};
  for (const blank of blanks) {
    layouts[blank.id] = getDefaultBackLogoLayoutForBlank(blank, 25);
    noNfcLayouts[blank.id] = getDefaultNoNfcLayoutForBlank(blank);
  }
  return {
    logoSourceDataUrl: '',
    logoProcessedBwDataUrl: '',
    logoProcessedAlphaDataUrl: '',
    logoAspectRatio: 2.2,
    logoFileName: '',
    processOptions: { ...DEFAULT_BACK_LOGO_PROCESS_OPTIONS },
    logoLibrary: [],
    activeLogoId: '',
    defaultNfcDiameterMm: 25,
    layouts,
    noNfcLayouts,
    updatedAt: '',
  };
}

export function getDefaultNoNfcLayoutForBlank(
  blank: Pick<BlankCatalogItem, 'id' | 'category' | 'widthMm' | 'heightMm' | 'showHole'>,
): BackLogoSizeLayout {
  const preset = PRESET_NO_NFC_GEOMETRY[blank.id];
  const matchesPreset =
    preset &&
    Math.abs(blank.widthMm - preset.widthMm) < 0.6 &&
    Math.abs(blank.heightMm - preset.heightMm) < 0.6;

  if (matchesPreset) {
    return {
      shapeId: blank.id,
      enabled: true,
      nfcEnabled: false,
      nfcDiameterMm: 25,
      nfcCenterXMm: round2(blank.widthMm / 2),
      nfcCenterYMm: round2(blank.heightMm / 2),
      logoWidthMm: preset.logoWidthMm,
      logoMaxHeightMm: preset.logoMaxHeightMm,
      logoCenterXMm: preset.logoCenterXMm,
      logoCenterYMm: preset.logoCenterYMm,
      logoRotationDeg: 0,
      subtitleText: '',
      subtitleFontSizeMm: blank.category === 'coaster' ? 4.0 : 2.5,
      subtitleGapMm: blank.category === 'coaster' ? 2.5 : 1.2,
      engraveNfcGuideRing: false,
    };
  }

  const w = Math.max(15, blank.widthMm);
  const h = Math.max(15, blank.heightMm);
  const holeBottom = blank.showHole
    ? (blank.id === 'heart' ? Math.max(7.7, h * 0.26) : 4.2) + 1.6
    : 2.5;
  const topBound = blank.category === 'keychain' ? holeBottom + (blank.showHole ? 2.0 : 0.5) : 12.0;
  const bottomBound = h - (blank.category === 'coaster' ? 12.0 : 3.0);
  const usableH = Math.max(8, bottomBound - topBound);

  return {
    shapeId: blank.id,
    enabled: true,
    nfcEnabled: false,
    nfcDiameterMm: 25,
    nfcCenterXMm: round2(w / 2),
    nfcCenterYMm: round2(h / 2),
    logoWidthMm: round2(w * (blank.category === 'coaster' ? 0.6 : blank.id === 'heart' ? 0.48 : 0.68)),
    logoMaxHeightMm: round2(usableH * 0.56),
    logoCenterXMm: round2(w / 2),
    logoCenterYMm: round2(blank.category === 'coaster' || !blank.showHole ? h / 2 : (topBound + bottomBound) / 2),
    logoRotationDeg: 0,
    subtitleText: '',
    subtitleFontSizeMm: blank.category === 'coaster' ? 4.0 : 2.5,
    subtitleGapMm: blank.category === 'coaster' ? 2.5 : 1.2,
    engraveNfcGuideRing: false,
  };
}

export function getDefaultLayoutForVariant(
  blank: Pick<BlankCatalogItem, 'id' | 'category' | 'widthMm' | 'heightMm' | 'showHole'>,
  variant: BackLogoVariant,
  nfcDiameterMm = 25,
): BackLogoSizeLayout {
  return variant === 'no-nfc'
    ? getDefaultNoNfcLayoutForBlank(blank)
    : getDefaultBackLogoLayoutForBlank(blank, nfcDiameterMm);
}

export function getLayoutsForVariant(
  config: BackLogoConfig,
  variant: BackLogoVariant,
): Record<string, BackLogoSizeLayout> {
  return (
    (variant === 'no-nfc' ? config?.noNfcLayouts : config?.layouts) ??
    ({} as Record<string, BackLogoSizeLayout>)
  );
}

export function normalizeBackLogoConfigClient(
  raw: Partial<BackLogoConfig> | null | undefined,
  catalog?: BlankCatalogItem[],
): BackLogoConfig {
  const blanks = catalog && catalog.length > 0 ? catalog : getFallbackBlankCatalog();
  const base = createDefaultBackLogoConfig(blanks);
  if (!raw || typeof raw !== 'object') return base;

  const defaultNfcDia =
    typeof raw.defaultNfcDiameterMm === 'number' && Number.isFinite(raw.defaultNfcDiameterMm)
      ? Math.max(8, Math.min(60, raw.defaultNfcDiameterMm))
      : base.defaultNfcDiameterMm;

  const rawLayouts = raw.layouts && typeof raw.layouts === 'object' ? raw.layouts : {};
  const rawNoNfcLayouts = raw.noNfcLayouts && typeof raw.noNfcLayouts === 'object' ? raw.noNfcLayouts : {};

  const layouts = { ...base.layouts };
  const noNfcLayouts = { ...base.noNfcLayouts };

  for (const blank of blanks) {
    const defWithNfc = getDefaultBackLogoLayoutForBlank(blank, defaultNfcDia);
    const patchWithNfc = (rawLayouts as Partial<Record<string, Partial<BackLogoSizeLayout>>>)[blank.id];
    layouts[blank.id] = patchWithNfc ? { ...defWithNfc, ...patchWithNfc, shapeId: blank.id } : defWithNfc;

    const defNoNfc = base.noNfcLayouts[blank.id] ?? getDefaultNoNfcLayoutForBlank(blank);
    const patchNoNfc = (rawNoNfcLayouts as Partial<Record<string, Partial<BackLogoSizeLayout>>>)[blank.id];
    noNfcLayouts[blank.id] = patchNoNfc
      ? { ...defNoNfc, ...patchNoNfc, shapeId: blank.id, nfcEnabled: false, engraveNfcGuideRing: false }
      : defNoNfc;
  }

  const rawLibrary = Array.isArray(raw.logoLibrary) ? raw.logoLibrary : [];
  const logoLibrary: BackLogoAsset[] = rawLibrary
    .filter((a): a is BackLogoAsset => Boolean(a && typeof a === 'object' && typeof a.id === 'string' && a.processedBwDataUrl))
    .map((a) => ({
      id: a.id,
      name: typeof a.name === 'string' && a.name.trim() ? a.name.trim() : 'โลโก้',
      sourceDataUrl: typeof a.sourceDataUrl === 'string' ? a.sourceDataUrl : a.processedBwDataUrl,
      processedBwDataUrl: a.processedBwDataUrl,
      processedAlphaDataUrl:
        typeof a.processedAlphaDataUrl === 'string' ? a.processedAlphaDataUrl : a.processedBwDataUrl,
      aspectRatio:
        typeof a.aspectRatio === 'number' && Number.isFinite(a.aspectRatio) && a.aspectRatio > 0.05
          ? a.aspectRatio
          : 2.0,
      processOptions: {
        ...base.processOptions,
        ...(a.processOptions && typeof a.processOptions === 'object' ? a.processOptions : {}),
      },
    }));

  const legacyBw = typeof raw.logoProcessedBwDataUrl === 'string' ? raw.logoProcessedBwDataUrl : '';
  if (logoLibrary.length === 0 && legacyBw) {
    logoLibrary.push({
      id: 'logo-1',
      name: typeof raw.logoFileName === 'string' && raw.logoFileName ? raw.logoFileName : 'โลโก้หลัก',
      sourceDataUrl: typeof raw.logoSourceDataUrl === 'string' && raw.logoSourceDataUrl ? raw.logoSourceDataUrl : legacyBw,
      processedBwDataUrl: legacyBw,
      processedAlphaDataUrl:
        typeof raw.logoProcessedAlphaDataUrl === 'string' && raw.logoProcessedAlphaDataUrl
          ? raw.logoProcessedAlphaDataUrl
          : legacyBw,
      aspectRatio:
        typeof raw.logoAspectRatio === 'number' && Number.isFinite(raw.logoAspectRatio) && raw.logoAspectRatio > 0.05
          ? raw.logoAspectRatio
          : base.logoAspectRatio,
      processOptions: {
        ...base.processOptions,
        ...(raw.processOptions && typeof raw.processOptions === 'object' ? raw.processOptions : {}),
      },
    });
  }

  let activeLogoId = typeof raw.activeLogoId === 'string' ? raw.activeLogoId : '';
  if (!logoLibrary.some((a) => a.id === activeLogoId)) {
    activeLogoId = logoLibrary[0]?.id ?? '';
  }
  const activeAsset = logoLibrary.find((a) => a.id === activeLogoId);

  return {
    logoSourceDataUrl:
      activeAsset?.sourceDataUrl ??
      (typeof raw.logoSourceDataUrl === 'string' ? raw.logoSourceDataUrl : base.logoSourceDataUrl),
    logoProcessedBwDataUrl:
      activeAsset?.processedBwDataUrl ??
      (typeof raw.logoProcessedBwDataUrl === 'string' ? raw.logoProcessedBwDataUrl : base.logoProcessedBwDataUrl),
    logoProcessedAlphaDataUrl:
      activeAsset?.processedAlphaDataUrl ??
      (typeof raw.logoProcessedAlphaDataUrl === 'string' ? raw.logoProcessedAlphaDataUrl : base.logoProcessedAlphaDataUrl),
    logoAspectRatio:
      activeAsset?.aspectRatio ??
      (typeof raw.logoAspectRatio === 'number' && Number.isFinite(raw.logoAspectRatio) && raw.logoAspectRatio > 0.05
        ? raw.logoAspectRatio
        : base.logoAspectRatio),
    logoFileName:
      activeAsset?.name ??
      (typeof raw.logoFileName === 'string' ? raw.logoFileName : base.logoFileName),
    processOptions: activeAsset?.processOptions ?? {
      ...base.processOptions,
      ...(raw.processOptions && typeof raw.processOptions === 'object' ? raw.processOptions : {}),
    },
    logoLibrary,
    activeLogoId,
    defaultNfcDiameterMm: defaultNfcDia,
    layouts,
    noNfcLayouts,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : base.updatedAt,
  };
}

export function resolveLogoFittedBoxMm(
  logoWidthMm: number,
  logoMaxHeightMm: number,
  aspectRatio: number,
): { widthMm: number; heightMm: number } {
  const safeRatio = Number.isFinite(aspectRatio) && aspectRatio > 0.05 ? aspectRatio : 1.8;
  const maxW = Math.max(1, Number(logoWidthMm) || 10);
  const maxH = Math.max(1, Number(logoMaxHeightMm) || 5);
  let widthMm = maxW;
  let heightMm = widthMm / safeRatio;
  if (heightMm > maxH) {
    heightMm = maxH;
    widthMm = heightMm * safeRatio;
  }
  return {
    widthMm: round2(widthMm),
    heightMm: round2(heightMm),
  };
}

export interface BackLogoClearanceInfo {
  fittedWidthMm: number;
  fittedHeightMm: number;
  holeToNfcGapMm: number | null;
  holeToLogoGapMm: number | null;
  nfcToLogoGapMm: number | null;
  logoToBottomGapMm: number;
  logoToEdgeGapMm: number;
  overlapsHole: boolean;
  overlapsNfc: boolean;
  nearEdge: boolean;
  status: 'ok' | 'warn';
}

export function computeBackLogoClearance(
  blank: Pick<BlankCatalogItem, 'id' | 'category' | 'widthMm' | 'heightMm' | 'showHole'>,
  layout: BackLogoSizeLayout,
  aspectRatio: number,
): BackLogoClearanceInfo {
  const { widthMm: fittedW, heightMm: fittedH } = resolveLogoFittedBoxMm(
    layout.logoWidthMm,
    layout.logoMaxHeightMm,
    aspectRatio,
  );
  const logoLeft = layout.logoCenterXMm - fittedW / 2;
  const logoRight = layout.logoCenterXMm + fittedW / 2;
  const logoTop = layout.logoCenterYMm - fittedH / 2;
  const subtitleExtra =
    layout.subtitleText && layout.subtitleText.trim()
      ? layout.subtitleGapMm + layout.subtitleFontSizeMm * 1.15
      : 0;
  const logoBottom = layout.logoCenterYMm + fittedH / 2 + subtitleExtra;

  const holeToNfcGapMm: number | null = null;
  const holeToLogoGapMm: number | null = null;
  const overlapsHole = false;

  let nfcToLogoGapMm: number | null = null;
  let overlapsNfc = false;
  if (layout.nfcEnabled) {
    // Exact 2D distance from NFC circle center to logo+subtitle AABB
    const closestX = Math.max(logoLeft, Math.min(layout.nfcCenterXMm, logoRight));
    const closestY = Math.max(logoTop, Math.min(layout.nfcCenterYMm, logoBottom));
    const distToBox = Math.hypot(layout.nfcCenterXMm - closestX, layout.nfcCenterYMm - closestY);
    nfcToLogoGapMm = round2(distToBox - layout.nfcDiameterMm / 2);
    if (nfcToLogoGapMm < 0) overlapsNfc = true;
  }

  const logoToBottomGapMm = round2(blank.heightMm - logoBottom);
  const logoToEdgeGapMm = round2(
    Math.min(logoLeft, blank.widthMm - logoRight, logoTop, blank.heightMm - logoBottom),
  );
  const nearEdge = logoToEdgeGapMm < 0.8;

  return {
    fittedWidthMm: fittedW,
    fittedHeightMm: fittedH,
    holeToNfcGapMm,
    holeToLogoGapMm,
    nfcToLogoGapMm,
    logoToBottomGapMm,
    logoToEdgeGapMm,
    overlapsHole,
    overlapsNfc,
    nearEdge,
    status: overlapsHole || overlapsNfc || nearEdge ? 'warn' : 'ok',
  };
}

export type BackLogoQuickPlacement = 'below-nfc' | 'above-nfc' | 'left-nfc' | 'right-nfc' | 'bottom-right';

/**
 * Places the small logo cleanly in a chosen empty space around the reserved NFC circle
 * without colliding with the NFC sticker, keychain hole, or blank edges.
 */
export function placeLogoInEmptySpace(
  blank: Pick<BlankCatalogItem, 'id' | 'category' | 'widthMm' | 'heightMm' | 'showHole'>,
  layout: BackLogoSizeLayout,
  aspectRatio: number,
  placement: BackLogoQuickPlacement,
): Partial<BackLogoSizeLayout> {
  const { widthMm: fittedW, heightMm: fittedH } = resolveLogoFittedBoxMm(
    layout.logoWidthMm,
    layout.logoMaxHeightMm,
    aspectRatio,
  );
  const margin = blank.category === 'coaster' ? 4.5 : 1.8;
  const gap = blank.category === 'coaster' ? 2.5 : 1.4;
  const nfcR = layout.nfcEnabled ? layout.nfcDiameterMm / 2 : 0;
  const holeBottom = blank.showHole
    ? (blank.id === 'heart' ? Math.max(7.7, blank.heightMm * 0.26) : 4.2) + 1.6
    : margin;

  let nfcX = layout.nfcCenterXMm;
  let nfcY = layout.nfcCenterYMm;
  let logoX = blank.widthMm / 2;
  let logoY = layout.logoCenterYMm;

  if (placement === 'below-nfc') {
    nfcX = blank.widthMm / 2;
    const maxNfcY = blank.heightMm - margin - fittedH - gap - nfcR;
    const minNfcY = holeBottom + (blank.showHole ? 1.0 : 0) + nfcR;
    if (layout.nfcEnabled) {
      nfcY = Math.max(minNfcY, Math.min(nfcY, maxNfcY));
    }
    logoX = blank.widthMm / 2;
    logoY = layout.nfcEnabled
      ? Math.min(blank.heightMm - margin - fittedH / 2, nfcY + nfcR + gap + fittedH / 2)
      : blank.heightMm - margin - fittedH / 2;
  } else if (placement === 'above-nfc') {
    nfcX = blank.widthMm / 2;
    const minNfcY = holeBottom + (blank.showHole ? 1.0 : 0) + fittedH + gap + nfcR;
    const maxNfcY = blank.heightMm - margin - nfcR;
    if (layout.nfcEnabled) {
      nfcY = Math.min(maxNfcY, Math.max(nfcY, minNfcY));
    }
    logoX = blank.widthMm / 2;
    logoY = layout.nfcEnabled
      ? Math.max(holeBottom + fittedH / 2, nfcY - nfcR - gap - fittedH / 2)
      : holeBottom + fittedH / 2;
  } else if (placement === 'left-nfc') {
    const maxNfcX = blank.widthMm - margin - nfcR;
    const minNfcX = margin + fittedW + gap + nfcR;
    if (layout.nfcEnabled) {
      nfcX = Math.min(maxNfcX, Math.max(nfcX, minNfcX));
    }
    logoX = layout.nfcEnabled
      ? Math.max(margin + fittedW / 2, nfcX - nfcR - gap - fittedW / 2)
      : margin + fittedW / 2;
    logoY = layout.nfcEnabled ? nfcY : blank.heightMm / 2;
  } else if (placement === 'right-nfc') {
    const minNfcX = margin + nfcR;
    const maxNfcX = blank.widthMm - margin - fittedW - gap - nfcR;
    if (layout.nfcEnabled) {
      nfcX = Math.max(minNfcX, Math.min(nfcX, maxNfcX));
    }
    logoX = layout.nfcEnabled
      ? Math.min(blank.widthMm - margin - fittedW / 2, nfcX + nfcR + gap + fittedW / 2)
      : blank.widthMm - margin - fittedW / 2;
    logoY = layout.nfcEnabled ? nfcY : blank.heightMm / 2;
  } else {
    // bottom-right corner empty space
    logoX = blank.widthMm - margin - fittedW / 2 - (blank.category === 'coaster' ? 4 : 0.8);
    logoY = blank.heightMm - margin - fittedH / 2 - (blank.category === 'coaster' ? 4 : 0.6);
  }

  return {
    nfcCenterXMm: round2(Math.max(nfcR, Math.min(blank.widthMm - nfcR, nfcX))),
    nfcCenterYMm: round2(Math.max(nfcR, Math.min(blank.heightMm - nfcR, nfcY))),
    logoCenterXMm: round2(Math.max(fittedW / 2, Math.min(blank.widthMm - fittedW / 2, logoX))),
    logoCenterYMm: round2(Math.max(fittedH / 2, Math.min(blank.heightMm - fittedH / 2, logoY))),
  };
}

export function buildWoodConfigFromBlank(
  blank: Pick<BlankCatalogItem, 'id' | 'widthMm' | 'heightMm' | 'cornerRadiusMm' | 'showHole'>,
  tone: WoodToneId = 'beech',
): WoodConfig {
  return {
    shape: blank.id,
    widthMm: blank.widthMm,
    heightMm: blank.heightMm,
    cornerRadiusMm: blank.cornerRadiusMm,
    // Back side of wood blanks has no drilled keychain hole
    showHole: false,
    holeDiameterMm: 3.2,
    holeTopOffsetMm: 4.2,
    // Back side of coasters is completely flat (no recessed front cup well)
    innerCircleDiameterMm: 0,
    tone,
  };
}

export function getEffectiveLayoutImages(
  config: BackLogoConfig,
  layout: BackLogoSizeLayout,
  overrideLogoId?: string,
): {
  sourceDataUrl: string;
  bwDataUrl: string;
  alphaDataUrl: string;
  aspectRatio: number;
  isCustomOverride: boolean;
  logoName: string;
} {
  const library = Array.isArray(config.logoLibrary) ? config.logoLibrary : [];

  if (overrideLogoId) {
    const picked = library.find((a) => a.id === overrideLogoId);
    if (picked) {
      return {
        sourceDataUrl: picked.sourceDataUrl,
        bwDataUrl: picked.processedBwDataUrl,
        alphaDataUrl: picked.processedAlphaDataUrl,
        aspectRatio: picked.aspectRatio || 1.8,
        isCustomOverride: false,
        logoName: picked.name,
      };
    }
  }

  if (layout.customLogoProcessedBwDataUrl && layout.customLogoProcessedAlphaDataUrl) {
    return {
      sourceDataUrl: layout.customLogoSourceDataUrl || layout.customLogoProcessedBwDataUrl,
      bwDataUrl: layout.customLogoProcessedBwDataUrl,
      alphaDataUrl: layout.customLogoProcessedAlphaDataUrl,
      aspectRatio: layout.customLogoAspectRatio || config.logoAspectRatio || 1.8,
      isCustomOverride: true,
      logoName: 'รูปเฉพาะขนาดนี้',
    };
  }

  if (layout.selectedLogoId) {
    const selectedAsset = library.find((a) => a.id === layout.selectedLogoId);
    if (selectedAsset) {
      return {
        sourceDataUrl: selectedAsset.sourceDataUrl,
        bwDataUrl: selectedAsset.processedBwDataUrl,
        alphaDataUrl: selectedAsset.processedAlphaDataUrl,
        aspectRatio: selectedAsset.aspectRatio || 1.8,
        isCustomOverride: false,
        logoName: selectedAsset.name,
      };
    }
  }

  const activeAsset = library.find((a) => a.id === config.activeLogoId) || library[0];
  if (activeAsset) {
    return {
      sourceDataUrl: activeAsset.sourceDataUrl,
      bwDataUrl: activeAsset.processedBwDataUrl,
      alphaDataUrl: activeAsset.processedAlphaDataUrl,
      aspectRatio: activeAsset.aspectRatio || 1.8,
      isCustomOverride: false,
      logoName: activeAsset.name,
    };
  }

  return {
    sourceDataUrl: config.logoSourceDataUrl,
    bwDataUrl: config.logoProcessedBwDataUrl,
    alphaDataUrl: config.logoProcessedAlphaDataUrl,
    aspectRatio: config.logoAspectRatio || 1.8,
    isCustomOverride: false,
    logoName: config.logoFileName || 'โลโก้หลัก',
  };
}

export function getSecondaryLogoEffectiveImages(
  config: BackLogoConfig,
  layout: BackLogoSizeLayout,
): {
  bwDataUrl: string;
  alphaDataUrl: string;
  aspectRatio: number;
  logoName: string;
} | null {
  const sec = layout.secondaryLogo;
  if (!sec || !sec.enabled) return null;
  const library = Array.isArray(config.logoLibrary) ? config.logoLibrary : [];
  const asset =
    (sec.logoId ? library.find((a) => a.id === sec.logoId) : undefined) ||
    library.find((a) => a.id === config.activeLogoId) ||
    library[0];
  if (asset) {
    return {
      bwDataUrl: asset.processedBwDataUrl,
      alphaDataUrl: asset.processedAlphaDataUrl,
      aspectRatio: asset.aspectRatio || 1.8,
      logoName: asset.name,
    };
  }
  if (config.logoProcessedBwDataUrl) {
    return {
      bwDataUrl: config.logoProcessedBwDataUrl,
      alphaDataUrl: config.logoProcessedAlphaDataUrl || config.logoProcessedBwDataUrl,
      aspectRatio: config.logoAspectRatio || 1.8,
      logoName: config.logoFileName || 'โลโก้',
    };
  }
  return null;
}

export function createDefaultSecondaryLogo(
  blank: Pick<BlankCatalogItem, 'id' | 'category' | 'widthMm' | 'heightMm'>,
  layout: BackLogoSizeLayout,
  defaultLogoId = '',
): SecondaryBackLogoPlacement {
  const w = blank.widthMm;
  const h = blank.heightMm;
  const isCoaster = blank.category === 'coaster';
  const widthMm = isCoaster ? 26 : Math.min(13, round2(w * 0.42));
  const maxHeightMm = isCoaster ? 11 : 5.5;
  let centerYMm = round2(h * 0.16);
  if (layout.nfcEnabled) {
    const spaceAbove = layout.nfcCenterYMm - layout.nfcDiameterMm / 2 - 2;
    centerYMm = spaceAbove >= 6 ? round2(Math.max(4.5, spaceAbove / 2 + 1)) : round2(Math.min(h - 4.5, layout.logoCenterYMm));
  } else {
    centerYMm = round2(Math.max(5.5, h * 0.18));
  }
  return {
    enabled: true,
    logoId: defaultLogoId,
    widthMm,
    maxHeightMm,
    centerXMm: round2(w / 2),
    centerYMm,
    rotationDeg: 0,
  };
}
