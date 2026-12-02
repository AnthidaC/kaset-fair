import { getConfig, type BlankCatalogItem, type WoodShapeId } from './config.js';
import { resolveDataPath } from './runtimePaths.js';
import { atomicWriteFileSync, readJsonWithBackupFallback } from './safeStorage.js';

export interface BackLogoProcessOptions {
  threshold: number;
  lineWeight: number;
  despeckle: boolean;
  invert: boolean;
  autoTrim: boolean;
}

export interface BackLogoAsset {
  id: string;
  name: string;
  sourceDataUrl: string;
  processedBwDataUrl: string;
  processedAlphaDataUrl: string;
  aspectRatio: number;
  processOptions: BackLogoProcessOptions;
}

export interface SecondaryBackLogoPlacement {
  enabled: boolean;
  logoId: string;
  widthMm: number;
  maxHeightMm: number;
  centerXMm: number;
  centerYMm: number;
  rotationDeg: number;
}

export interface BackLogoSizeLayout {
  shapeId: WoodShapeId;
  enabled: boolean;
  nfcEnabled: boolean;
  nfcDiameterMm: number;
  nfcCenterXMm: number;
  nfcCenterYMm: number;
  logoWidthMm: number;
  logoMaxHeightMm: number;
  logoCenterXMm: number;
  logoCenterYMm: number;
  logoRotationDeg: number;
  subtitleText: string;
  subtitleFontSizeMm: number;
  subtitleGapMm: number;
  engraveNfcGuideRing: boolean;
  selectedLogoId?: string;
  secondaryLogo?: SecondaryBackLogoPlacement | null;
  customLogoSourceDataUrl?: string;
  customLogoProcessedBwDataUrl?: string;
  customLogoProcessedAlphaDataUrl?: string;
  customLogoAspectRatio?: number;
}

export interface BackLogoConfig {
  logoSourceDataUrl: string;
  logoProcessedBwDataUrl: string;
  logoProcessedAlphaDataUrl: string;
  logoAspectRatio: number;
  logoFileName: string;
  processOptions: BackLogoProcessOptions;
  logoLibrary: BackLogoAsset[];
  activeLogoId: string;
  defaultNfcDiameterMm: number;
  layouts: Record<WoodShapeId, BackLogoSizeLayout>;
  noNfcLayouts: Record<WoodShapeId, BackLogoSizeLayout>;
  updatedAt: string;
}

const BACK_LOGO_CONFIG_PATH = resolveDataPath(
  ['server', 'back-logo-config.json'],
  ['back-logo-config.json'],
);

const DEFAULT_PROCESS_OPTIONS: BackLogoProcessOptions = {
  threshold: 170,
  lineWeight: 0,
  despeckle: true,
  invert: false,
  autoTrim: true,
};

const PRESET_BACK_GEOMETRY: Record<
  WoodShapeId,
  {
    widthMm: number;
    heightMm: number;
    nfcCenterXMm: number;
    nfcCenterYMm: number;
    logoCenterXMm: number;
    logoCenterYMm: number;
    logoWidthMm: number;
    logoMaxHeightMm: number;
  }
> = {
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

function numOr(val: unknown, fallback: number, min = -1000, max = 1000): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function buildDefaultLayoutForBlank(blank: BlankCatalogItem, nfcDiameterMm = 25): BackLogoSizeLayout {
  const safeNfcDia = numOr(nfcDiameterMm, 25, 8, 60);
  const preset = PRESET_BACK_GEOMETRY[blank.id];
  const matchesPreset =
    preset &&
    Math.abs(blank.widthMm - preset.widthMm) < 0.6 &&
    Math.abs(blank.heightMm - preset.heightMm) < 0.6 &&
    Math.abs(safeNfcDia - 25) < 0.1;

  if (matchesPreset) {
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
      : 2.0;
    const minNfcCy = holeBottomMm + 1.2 + nfcR;
    const maxNfcCy = Math.max(minNfcCy, h - nfcR - 6.5);
    nfcCy = round2(Math.min(maxNfcCy, Math.max(minNfcCy, h * 0.42)));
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

const PRESET_NO_NFC_GEOMETRY: Record<
  WoodShapeId,
  {
    widthMm: number;
    heightMm: number;
    logoCenterXMm: number;
    logoCenterYMm: number;
    logoWidthMm: number;
    logoMaxHeightMm: number;
  }
> = {
  'rounded-rect': { widthMm: 30, heightMm: 50, logoCenterXMm: 15, logoCenterYMm: 25.0, logoWidthMm: 22, logoMaxHeightMm: 22 },
  'rect-medium': { widthMm: 28.5, heightMm: 43.2, logoCenterXMm: 14.25, logoCenterYMm: 21.6, logoWidthMm: 20.5, logoMaxHeightMm: 20 },
  oval: { widthMm: 32, heightMm: 48, logoCenterXMm: 16, logoCenterYMm: 24.0, logoWidthMm: 22, logoMaxHeightMm: 22 },
  'rounded-square': { widthMm: 35, heightMm: 40, logoCenterXMm: 17.5, logoCenterYMm: 20.0, logoWidthMm: 24, logoMaxHeightMm: 20 },
  circle: { widthMm: 40, heightMm: 40, logoCenterXMm: 20, logoCenterYMm: 20.0, logoWidthMm: 26, logoMaxHeightMm: 22 },
  heart: { widthMm: 42, heightMm: 40, logoCenterXMm: 21, logoCenterYMm: 19.5, logoWidthMm: 20, logoMaxHeightMm: 15 },
  'coaster-round': { widthMm: 90, heightMm: 90, logoCenterXMm: 45, logoCenterYMm: 45.0, logoWidthMm: 54, logoMaxHeightMm: 38 },
  'coaster-square': { widthMm: 90, heightMm: 90, logoCenterXMm: 45, logoCenterYMm: 45.0, logoWidthMm: 54, logoMaxHeightMm: 38 },
};

function buildDefaultNoNfcLayoutForBlank(blank: BlankCatalogItem): BackLogoSizeLayout {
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
    : 2.0;
  const topBound = blank.category === 'keychain' ? holeBottom + 2.0 : 12.0;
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
    logoCenterYMm: round2(blank.category === 'coaster' ? h / 2 : (topBound + bottomBound) / 2),
    logoRotationDeg: 0,
    subtitleText: '',
    subtitleFontSizeMm: blank.category === 'coaster' ? 4.0 : 2.5,
    subtitleGapMm: blank.category === 'coaster' ? 2.5 : 1.2,
    engraveNfcGuideRing: false,
  };
}

function normalizeProcessOptions(raw: unknown): BackLogoProcessOptions {
  const obj = raw && typeof raw === 'object' ? (raw as Partial<BackLogoProcessOptions>) : {};
  return {
    threshold: numOr(obj.threshold, DEFAULT_PROCESS_OPTIONS.threshold, 40, 235),
    lineWeight: numOr(obj.lineWeight, DEFAULT_PROCESS_OPTIONS.lineWeight, -2, 3),
    despeckle: typeof obj.despeckle === 'boolean' ? obj.despeckle : DEFAULT_PROCESS_OPTIONS.despeckle,
    invert: typeof obj.invert === 'boolean' ? obj.invert : DEFAULT_PROCESS_OPTIONS.invert,
    autoTrim: typeof obj.autoTrim === 'boolean' ? obj.autoTrim : DEFAULT_PROCESS_OPTIONS.autoTrim,
  };
}

function normalizeLayout(
  blank: BlankCatalogItem,
  raw: unknown,
  defaultNfcDiameterMm: number,
  variant: 'with-nfc' | 'no-nfc' = 'with-nfc',
): BackLogoSizeLayout {
  const def =
    variant === 'no-nfc'
      ? buildDefaultNoNfcLayoutForBlank(blank)
      : buildDefaultLayoutForBlank(blank, defaultNfcDiameterMm);
  if (!raw || typeof raw !== 'object') return def;
  const p = raw as Partial<BackLogoSizeLayout>;

  const layout: BackLogoSizeLayout = {
    shapeId: blank.id,
    enabled: typeof p.enabled === 'boolean' ? p.enabled : def.enabled,
    nfcEnabled:
      variant === 'no-nfc'
        ? false
        : typeof p.nfcEnabled === 'boolean'
          ? p.nfcEnabled
          : def.nfcEnabled,
    nfcDiameterMm: numOr(p.nfcDiameterMm, def.nfcDiameterMm, 8, 60),
    nfcCenterXMm: numOr(p.nfcCenterXMm, def.nfcCenterXMm, 0, blank.widthMm),
    nfcCenterYMm: numOr(p.nfcCenterYMm, def.nfcCenterYMm, 0, blank.heightMm),
    logoWidthMm: numOr(p.logoWidthMm, def.logoWidthMm, 2, blank.widthMm),
    logoMaxHeightMm: numOr(p.logoMaxHeightMm, def.logoMaxHeightMm, 1.5, blank.heightMm),
    logoCenterXMm: numOr(p.logoCenterXMm, def.logoCenterXMm, 0, blank.widthMm),
    logoCenterYMm: numOr(p.logoCenterYMm, def.logoCenterYMm, 0, blank.heightMm),
    logoRotationDeg: numOr(p.logoRotationDeg, def.logoRotationDeg, -180, 180),
    subtitleText: typeof p.subtitleText === 'string' ? p.subtitleText.slice(0, 60) : def.subtitleText,
    subtitleFontSizeMm: numOr(p.subtitleFontSizeMm, def.subtitleFontSizeMm, 1.2, 12),
    subtitleGapMm: numOr(p.subtitleGapMm, def.subtitleGapMm, 0, 10),
    engraveNfcGuideRing:
      variant === 'no-nfc'
        ? false
        : typeof p.engraveNfcGuideRing === 'boolean'
          ? p.engraveNfcGuideRing
          : def.engraveNfcGuideRing,
  };

  if (typeof p.selectedLogoId === 'string' && p.selectedLogoId.trim()) {
    layout.selectedLogoId = p.selectedLogoId.trim();
  }
  if (p.secondaryLogo && typeof p.secondaryLogo === 'object') {
    const s = p.secondaryLogo as Partial<SecondaryBackLogoPlacement>;
    layout.secondaryLogo = {
      enabled: Boolean(s.enabled),
      logoId: typeof s.logoId === 'string' ? s.logoId : '',
      widthMm: numOr(s.widthMm, blank.category === 'coaster' ? 26 : 12, 2, blank.widthMm),
      maxHeightMm: numOr(s.maxHeightMm, blank.category === 'coaster' ? 11 : 5.5, 1.5, blank.heightMm),
      centerXMm: numOr(s.centerXMm, blank.widthMm / 2, 0, blank.widthMm),
      centerYMm: numOr(s.centerYMm, blank.heightMm * 0.16, 0, blank.heightMm),
      rotationDeg: numOr(s.rotationDeg, 0, -180, 180),
    };
  }
  if (typeof p.customLogoProcessedBwDataUrl === 'string' && p.customLogoProcessedBwDataUrl.startsWith('data:image/')) {
    layout.customLogoProcessedBwDataUrl = p.customLogoProcessedBwDataUrl;
  }
  if (typeof p.customLogoProcessedAlphaDataUrl === 'string' && p.customLogoProcessedAlphaDataUrl.startsWith('data:image/')) {
    layout.customLogoProcessedAlphaDataUrl = p.customLogoProcessedAlphaDataUrl;
  }
  if (typeof p.customLogoSourceDataUrl === 'string' && p.customLogoSourceDataUrl.startsWith('data:image/')) {
    layout.customLogoSourceDataUrl = p.customLogoSourceDataUrl;
  }
  if (typeof p.customLogoAspectRatio === 'number' && Number.isFinite(p.customLogoAspectRatio) && p.customLogoAspectRatio > 0.05) {
    layout.customLogoAspectRatio = p.customLogoAspectRatio;
  }

  return layout;
}

function isPlainObject(val: unknown): val is Partial<BackLogoConfig> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function readRawFile(): Partial<BackLogoConfig> {
  const { value } = readJsonWithBackupFallback<Partial<BackLogoConfig>>(
    BACK_LOGO_CONFIG_PATH,
    isPlainObject,
    {},
  );
  return value;
}

function normalizeBackLogoConfig(raw: Partial<BackLogoConfig>, current?: BackLogoConfig): BackLogoConfig {
  const catalog = getConfig().blankCatalog;
  const defaultNfcDiameterMm = numOr(
    raw.defaultNfcDiameterMm ?? current?.defaultNfcDiameterMm,
    25,
    8,
    60,
  );

  const rawLayouts =
    raw.layouts && typeof raw.layouts === 'object'
      ? (raw.layouts as Partial<Record<WoodShapeId, Partial<BackLogoSizeLayout>>>)
      : {};
  const rawNoNfcLayouts =
    raw.noNfcLayouts && typeof raw.noNfcLayouts === 'object'
      ? (raw.noNfcLayouts as Partial<Record<WoodShapeId, Partial<BackLogoSizeLayout>>>)
      : {};

  const layouts = {} as Record<WoodShapeId, BackLogoSizeLayout>;
  const noNfcLayouts = {} as Record<WoodShapeId, BackLogoSizeLayout>;
  for (const blank of catalog) {
    const mergedRaw = rawLayouts[blank.id] ?? current?.layouts?.[blank.id];
    layouts[blank.id] = normalizeLayout(blank, mergedRaw, defaultNfcDiameterMm, 'with-nfc');

    const mergedNoNfc = rawNoNfcLayouts[blank.id] ?? current?.noNfcLayouts?.[blank.id];
    noNfcLayouts[blank.id] = normalizeLayout(blank, mergedNoNfc, defaultNfcDiameterMm, 'no-nfc');
  }

  const pickString = (nextVal: unknown, curVal: string | undefined, fallback = ''): string => {
    if (typeof nextVal === 'string') return nextVal;
    if (typeof curVal === 'string') return curVal;
    return fallback;
  };

  const rawLibSource =
    raw.logoLibrary !== undefined ? raw.logoLibrary : current?.logoLibrary ?? [];
  const logoLibrary: BackLogoAsset[] = Array.isArray(rawLibSource)
    ? rawLibSource
        .filter((a): a is BackLogoAsset => Boolean(a && typeof a === 'object' && typeof a.id === 'string' && typeof a.processedBwDataUrl === 'string' && a.processedBwDataUrl))
        .map((a) => ({
          id: a.id,
          name: typeof a.name === 'string' && a.name.trim() ? a.name.trim() : 'โลโก้',
          sourceDataUrl: typeof a.sourceDataUrl === 'string' && a.sourceDataUrl ? a.sourceDataUrl : a.processedBwDataUrl,
          processedBwDataUrl: a.processedBwDataUrl,
          processedAlphaDataUrl:
            typeof a.processedAlphaDataUrl === 'string' && a.processedAlphaDataUrl
              ? a.processedAlphaDataUrl
              : a.processedBwDataUrl,
          aspectRatio: numOr(a.aspectRatio, 2.0, 0.05, 20),
          processOptions: normalizeProcessOptions(a.processOptions),
        }))
    : [];

  const fallbackBw = pickString(raw.logoProcessedBwDataUrl, current?.logoProcessedBwDataUrl);
  if (logoLibrary.length === 0 && fallbackBw) {
    logoLibrary.push({
      id: 'logo-1',
      name: pickString(raw.logoFileName, current?.logoFileName, 'โลโก้หลัก'),
      sourceDataUrl: pickString(raw.logoSourceDataUrl, current?.logoSourceDataUrl, fallbackBw),
      processedBwDataUrl: fallbackBw,
      processedAlphaDataUrl: pickString(raw.logoProcessedAlphaDataUrl, current?.logoProcessedAlphaDataUrl, fallbackBw),
      aspectRatio: numOr(raw.logoAspectRatio ?? current?.logoAspectRatio, 2.2, 0.05, 20),
      processOptions: normalizeProcessOptions(raw.processOptions ?? current?.processOptions),
    });
  }

  let activeLogoId = pickString(raw.activeLogoId, current?.activeLogoId);
  if (!logoLibrary.some((a) => a.id === activeLogoId)) {
    activeLogoId = logoLibrary[0]?.id ?? '';
  }
  const activeAsset = logoLibrary.find((a) => a.id === activeLogoId);

  return {
    logoSourceDataUrl: activeAsset?.sourceDataUrl ?? pickString(raw.logoSourceDataUrl, current?.logoSourceDataUrl),
    logoProcessedBwDataUrl: activeAsset?.processedBwDataUrl ?? fallbackBw,
    logoProcessedAlphaDataUrl:
      activeAsset?.processedAlphaDataUrl ??
      pickString(raw.logoProcessedAlphaDataUrl, current?.logoProcessedAlphaDataUrl),
    logoAspectRatio:
      activeAsset?.aspectRatio ?? numOr(raw.logoAspectRatio ?? current?.logoAspectRatio, 2.2, 0.05, 20),
    logoFileName: activeAsset?.name ?? pickString(raw.logoFileName, current?.logoFileName),
    processOptions: activeAsset?.processOptions ?? normalizeProcessOptions(raw.processOptions ?? current?.processOptions),
    logoLibrary,
    activeLogoId,
    defaultNfcDiameterMm,
    layouts,
    noNfcLayouts,
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : current?.updatedAt ?? '',
  };
}

export function getBackLogoConfig(): BackLogoConfig {
  const file = readRawFile();
  return normalizeBackLogoConfig(file);
}

export function saveBackLogoConfig(payload: Partial<BackLogoConfig>): BackLogoConfig {
  const current = getBackLogoConfig();
  const next = normalizeBackLogoConfig(
    {
      ...payload,
      updatedAt: new Date().toISOString(),
    },
    current,
  );
  atomicWriteFileSync(BACK_LOGO_CONFIG_PATH, JSON.stringify(next, null, 2), 'utf8');
  return next;
}
