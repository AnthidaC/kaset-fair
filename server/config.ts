import dotenv from 'dotenv';
import { buildUpsertKvSql, buildUpsertStockSql, getDb, isDbReady } from './db/database.js';
import {
  isPackageLockedByEnv,
  normalizePackageEdition,
  registerFeatureFlagsGetter,
  resolveEffectiveFeatureFlags,
  resolvePackageEdition,
  type FeatureFlags,
  type PackageEdition,
} from './packageConfig.js';
import { resolveDataPath } from './runtimePaths.js';
import { atomicWriteFileSync, readJsonWithBackupFallback } from './safeStorage.js';
import { resolveStorageDriver, type StorageDriver } from './storageAdapter.js';

dotenv.config();

export type AiProvider = 'hf-kontext' | 'fal-kontext' | 'gemini' | 'openai';

export type BuiltInWoodShapeId =
  | 'rounded-rect'
  | 'rect-medium'
  | 'oval'
  | 'rounded-square'
  | 'circle'
  | 'heart'
  | 'coaster-square'
  | 'coaster-round';

export type WoodShapeId = BuiltInWoodShapeId | (string & {});

export type BlankBaseShape =
  | 'rounded-rect'
  | 'oval'
  | 'circle'
  | 'heart'
  | 'coaster-square'
  | 'coaster-round'
  | 'custom-svg';

export type WoodToneId =
  | 'beech'
  | 'maple'
  | 'walnut'
  | 'acrylic-black'
  | 'acrylic-clear'
  | 'leather-tan'
  | 'metal-silver';

export interface ShopAddonItem {
  id: string;
  label: string;
  description?: string;
  price: number;
  cost: number;
  stock: number;
  enabled: boolean;
  appliesTo: 'all' | 'keychain' | 'coaster';
}

export interface VolumeDiscountTier {
  minQty: number;
  discountPercent: number;
  label?: string;
}

export interface ShopBrandingConfig {
  appTitle: string;
  logoDataUrl: string;
  primaryColor: string;
  accentColor: string;
  footerText: string;
  hidePoweredBy: boolean;
}

export const DEFAULT_BRANDING: ShopBrandingConfig = {
  appTitle: 'WoodLaser Studio',
  logoDataUrl: '',
  primaryColor: '#b45309',
  accentColor: '#047857',
  footerText: '',
  hidePoweredBy: false,
};

export interface BlankCatalogItem {
  id: WoodShapeId;
  category: 'keychain' | 'coaster';
  label: string;
  enabled: boolean;
  widthMm: number;
  heightMm: number;
  cornerRadiusMm: number;
  innerCircleDiameterMm: number;
  showHole: boolean;
  stock: number; // -1 = unlimited, 0 = sold out, >0 = remaining pieces
  priceOverride: number | null;
  costOverride?: number | null;
  baseShape?: BlankBaseShape;
  customSvgPath?: string;
  materialTone?: WoodToneId;
}

export const DEFAULT_BLANK_CATALOG: BlankCatalogItem[] = [
  {
    id: 'rounded-rect',
    category: 'keychain',
    label: 'สี่เหลี่ยมมุมมน (3×5 ซม.)',
    enabled: true,
    widthMm: 30,
    heightMm: 50,
    cornerRadiusMm: 7,
    innerCircleDiameterMm: 0,
    showHole: false,
    stock: 50,
    priceOverride: null,
  },
  {
    id: 'rect-medium',
    category: 'keychain',
    label: 'สี่เหลี่ยมกลาง (2.85×4.3 ซม.)',
    enabled: true,
    widthMm: 28.5,
    heightMm: 43.2,
    cornerRadiusMm: 5,
    innerCircleDiameterMm: 0,
    showHole: false,
    stock: 50,
    priceOverride: null,
  },
  {
    id: 'oval',
    category: 'keychain',
    label: 'ทรงวงรี',
    enabled: true,
    widthMm: 32,
    heightMm: 48,
    cornerRadiusMm: 16,
    innerCircleDiameterMm: 0,
    showHole: false,
    stock: 50,
    priceOverride: null,
  },
  {
    id: 'rounded-square',
    category: 'keychain',
    label: 'จัตุรัสมุมมน',
    enabled: true,
    widthMm: 35,
    heightMm: 40,
    cornerRadiusMm: 10,
    innerCircleDiameterMm: 0,
    showHole: false,
    stock: 50,
    priceOverride: null,
  },
  {
    id: 'circle',
    category: 'keychain',
    label: 'ทรงกลม',
    enabled: true,
    widthMm: 40,
    heightMm: 40,
    cornerRadiusMm: 20,
    innerCircleDiameterMm: 0,
    showHole: false,
    stock: 50,
    priceOverride: null,
  },
  {
    id: 'heart',
    category: 'keychain',
    label: 'ทรงหัวใจ',
    enabled: true,
    widthMm: 42,
    heightMm: 40,
    cornerRadiusMm: 10,
    innerCircleDiameterMm: 0,
    showHole: false,
    stock: 50,
    priceOverride: null,
  },
  {
    id: 'coaster-round',
    category: 'coaster',
    label: 'ที่รองแก้วกลม (Ø 9 ซม.)',
    enabled: true,
    widthMm: 90,
    heightMm: 90,
    cornerRadiusMm: 45,
    innerCircleDiameterMm: 80,
    showHole: false,
    stock: 50,
    priceOverride: null,
  },
  {
    id: 'coaster-square',
    category: 'coaster',
    label: 'ที่รองแก้วสี่เหลี่ยม หลุมกลม',
    enabled: true,
    widthMm: 90,
    heightMm: 90,
    cornerRadiusMm: 6,
    innerCircleDiameterMm: 80,
    showHole: false,
    stock: 50,
    priceOverride: null,
  },
];

export interface AppConfig {
  provider: AiProvider;
  hfApiToken: string;
  hfSpace: string;
  falApiKey: string;
  falModel: string;
  enableFalFallback: boolean;
  geminiApiKey: string;
  geminiModel: string;
  openaiApiKey: string;
  openaiModel: string;
  customPrompts: Record<string, string>;
  sheetWebhookUrl: string;
  sheetViewUrl: string;
  defaultUnitPrice: number;
  defaultUnitCost: number;
  // Storefront & product defaults controlled by Admin
  shopName: string;
  shopTagline: string;
  boothInfo: string;
  lineId: string;
  lineAddUrl: string;
  publicBaseUrl: string;
  driveRootFolderId: string;
  driveRootFolderName: string;
  keychainLabel: string;
  coasterLabel: string;
  enableKeychains: boolean;
  enableCoasters: boolean;
  enableNfc: boolean;
  keychainPrice: number;
  nfcAddonPrice: number;
  coasterPrice: number;
  keychainCost: number;
  nfcChipCost: number;
  coasterCost: number;
  nfcStock: number;
  enableCustomerAi: boolean;
  saveFilesToDrive: boolean;
  enableShipping: boolean;
  shippingFee: number;
  promptPayId: string;
  promptPayName: string;
  promptPayCustomQrDataUrl: string;
  blankCatalog: BlankCatalogItem[];
  packageEdition: PackageEdition;
  featureFlagOverrides: Partial<FeatureFlags>;
  featureFlags: FeatureFlags;
  customAddons: ShopAddonItem[];
  volumeDiscounts: VolumeDiscountTier[];
  branding: ShopBrandingConfig;
}

export interface PublicSettings {
  provider: AiProvider;
  hfSpace: string;
  hasHfToken: boolean;
  hfTokenPreview: string;
  falModel: string;
  hasFalKey: boolean;
  falKeyPreview: string;
  enableFalFallback: boolean;
  geminiModel: string;
  openaiModel: string;
  hasGeminiKey: boolean;
  geminiKeyPreview: string;
  hasOpenAiKey: boolean;
  openaiKeyPreview: string;
  customPrompts: Record<string, string>;
  sheetWebhookUrl: string;
  sheetViewUrl: string;
  defaultUnitPrice: number;
  defaultUnitCost: number;
  shopName: string;
  shopTagline: string;
  boothInfo: string;
  lineId: string;
  lineAddUrl: string;
  publicBaseUrl: string;
  driveRootFolderId: string;
  driveRootFolderName: string;
  keychainLabel: string;
  coasterLabel: string;
  enableKeychains: boolean;
  enableCoasters: boolean;
  enableNfc: boolean;
  keychainPrice: number;
  nfcAddonPrice: number;
  coasterPrice: number;
  keychainCost: number;
  nfcChipCost: number;
  coasterCost: number;
  nfcStock: number;
  enableCustomerAi: boolean;
  saveFilesToDrive: boolean;
  enableShipping: boolean;
  shippingFee: number;
  promptPayId: string;
  promptPayName: string;
  promptPayCustomQrDataUrl: string;
  blankCatalog: BlankCatalogItem[];
  packageEdition: PackageEdition;
  packageLockedByEnv: boolean;
  featureFlags: FeatureFlags;
  featureFlagOverrides: Partial<FeatureFlags>;
  storageDriver: StorageDriver;
  customAddons: ShopAddonItem[];
  volumeDiscounts: VolumeDiscountTier[];
  branding: ShopBrandingConfig;
}

const CONFIG_PATH = resolveDataPath(['server', 'local-config.json'], ['local-config.json']);

function maskKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

function isPlainObject(val: unknown): val is Partial<AppConfig> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

let configCache: Partial<AppConfig> | null = null;

function readLocalFile(): Partial<AppConfig> {
  if (configCache !== null) return configCache;
  const { value } = readJsonWithBackupFallback<Partial<AppConfig>>(CONFIG_PATH, isPlainObject, {});
  configCache = value;
  return value;
}

export async function initConfigFromDb(): Promise<void> {
  if (!isDbReady()) return;
  const db = getDb();
  const row = await db.queryOne<{ value_json: string }>(
    'SELECT value_json FROM app_kv WHERE key_name = ?',
    ['shop_settings'],
  );

  let base: Partial<AppConfig> = {};
  if (row?.value_json) {
    try {
      const parsed = JSON.parse(row.value_json) as unknown;
      if (isPlainObject(parsed)) {
        base = parsed;
      }
    } catch {
      base = {};
    }
  } else {
    base = readJsonWithBackupFallback<Partial<AppConfig>>(CONFIG_PATH, isPlainObject, {}).value;
  }

  configCache = base;
  const resolved = getConfig();
  const stockRows = await db.query<{ item_key: string; stock_qty: number }>(
    'SELECT item_key, stock_qty FROM stock_items',
  );
  const stockMap = new Map(stockRows.map((r) => [r.item_key, Number(r.stock_qty)]));

  const now = new Date().toISOString();
  const upsertKvSql = buildUpsertKvSql(db.driver);
  const upsertStockSql = buildUpsertStockSql(db.driver);

  const syncedBlankCatalog = resolved.blankCatalog.map((item) => {
    const key = `blank:${item.id}`;
    if (stockMap.has(key)) {
      return { ...item, stock: normalizeStock(stockMap.get(key), item.stock) };
    }
    return item;
  });

  const syncedNfcStock = stockMap.has('addon:nfc')
    ? normalizeStock(stockMap.get('addon:nfc'), resolved.nfcStock)
    : resolved.nfcStock;

  const syncedAddons = resolved.customAddons.map((addon) => {
    const key = `addon:${addon.id}`;
    if (stockMap.has(key)) {
      return { ...addon, stock: normalizeStock(stockMap.get(key), addon.stock) };
    }
    return addon;
  });

  const finalResolved: AppConfig = {
    ...resolved,
    nfcStock: syncedNfcStock,
    blankCatalog: syncedBlankCatalog,
    customAddons: syncedAddons,
  };

  await db.transaction(async (tx) => {
    if (!row) {
      await tx.execute(upsertKvSql, ['shop_settings', JSON.stringify(finalResolved), now]);
    }
    for (const item of finalResolved.blankCatalog) {
      const key = `blank:${item.id}`;
      if (!stockMap.has(key)) {
        await tx.execute(upsertStockSql, [key, item.stock, now]);
      }
    }
    if (!stockMap.has('addon:nfc')) {
      await tx.execute(upsertStockSql, ['addon:nfc', finalResolved.nfcStock, now]);
    }
    for (const addon of finalResolved.customAddons) {
      const key = `addon:${addon.id}`;
      if (!stockMap.has(key)) {
        await tx.execute(upsertStockSql, [key, addon.stock, now]);
      }
    }
  });

  configCache = finalResolved;
}

export function syncStockCacheFromValues(
  blankStocks: Map<string, number>,
  nfcStock: number,
  addonStocks?: Map<string, number>,
): void {
  const current = getConfig();
  const nextCatalog = current.blankCatalog.map((item) => {
    const key = `blank:${item.id}`;
    if (blankStocks.has(key)) {
      return { ...item, stock: normalizeStock(blankStocks.get(key), item.stock) };
    }
    return item;
  });
  const nextAddons = current.customAddons.map((addon) => {
    const key = `addon:${addon.id}`;
    if (addonStocks && addonStocks.has(key)) {
      return { ...addon, stock: normalizeStock(addonStocks.get(key), addon.stock) };
    }
    return addon;
  });
  configCache = {
    ...current,
    nfcStock: normalizeStock(nfcStock, current.nfcStock),
    blankCatalog: nextCatalog,
    customAddons: nextAddons,
  };
}

export function getConfig(): AppConfig {
  const file = readLocalFile();
  const providerEnv: AiProvider =
    process.env.AI_PROVIDER === 'openai'
      ? 'openai'
      : process.env.AI_PROVIDER === 'gemini'
        ? 'gemini'
        : process.env.AI_PROVIDER === 'fal-kontext'
          ? 'fal-kontext'
          : 'hf-kontext';
  const rawProvider = file.provider as string | undefined;
  const normalizedProvider: AiProvider =
    rawProvider === 'hf-kontext' ||
    rawProvider === 'fal-kontext' ||
    rawProvider === 'gemini' ||
    rawProvider === 'openai'
      ? rawProvider
      : providerEnv;
  return {
    provider: normalizedProvider,
    hfApiToken: file.hfApiToken ?? process.env.HF_TOKEN ?? '',
    hfSpace: file.hfSpace ?? process.env.HF_SPACE ?? 'black-forest-labs/FLUX.1-Kontext-Dev',
    falApiKey: file.falApiKey ?? process.env.FAL_KEY ?? '',
    falModel: file.falModel ?? process.env.FAL_MODEL ?? 'fal-ai/flux-kontext/dev',
    enableFalFallback:
      typeof file.enableFalFallback === 'boolean'
        ? file.enableFalFallback
        : process.env.ENABLE_FAL_FALLBACK !== 'false',
    geminiApiKey: file.geminiApiKey ?? process.env.GEMINI_API_KEY ?? '',
    geminiModel: file.geminiModel ?? process.env.GEMINI_MODEL ?? 'gemini-2.5-flash-image',
    openaiApiKey: file.openaiApiKey ?? process.env.OPENAI_API_KEY ?? '',
    openaiModel: file.openaiModel ?? process.env.OPENAI_MODEL ?? 'gpt-image-1',
    customPrompts: file.customPrompts ?? {},
    sheetWebhookUrl: file.sheetWebhookUrl ?? process.env.SHEET_WEBHOOK_URL ?? '',
    sheetViewUrl: file.sheetViewUrl ?? process.env.SHEET_VIEW_URL ?? '',
    defaultUnitPrice: typeof file.defaultUnitPrice === 'number' ? file.defaultUnitPrice : 100,
    defaultUnitCost: typeof file.defaultUnitCost === 'number' ? file.defaultUnitCost : 19,
    shopName: file.shopName ?? process.env.SHOP_NAME ?? 'WoodCraft NFC Studio',
    shopTagline: file.shopTagline ?? 'พวงกุญแจไม้เลเซอร์ & ที่รองแก้วไม้ คัสตอมลายเส้น + ชิป NFC ชิ้นเดียวในโลก',
    boothInfo: file.boothInfo ?? 'บูธงานเกษตรแฟร์ • ออกแบบเองได้ใน 3 ขั้นตอน รอรับใน 5 นาที',
    lineId: file.lineId ?? process.env.LINE_ID ?? '@woodcraft.nfc',
    lineAddUrl: file.lineAddUrl ?? process.env.LINE_ADD_URL ?? 'https://line.me/ti/p/~@woodcraft.nfc',
    publicBaseUrl: (file.publicBaseUrl ?? process.env.PUBLIC_BASE_URL ?? '').trim().replace(/\/+$/, ''),
    driveRootFolderId: file.driveRootFolderId ?? process.env.DRIVE_ROOT_FOLDER_ID ?? '',
    driveRootFolderName: file.driveRootFolderName ?? 'WoodLaser-Orders',
    keychainLabel: file.keychainLabel ?? 'พวงกุญแจไม้เลเซอร์',
    coasterLabel: file.coasterLabel ?? 'ที่รองแก้วไม้ (หลุมกลมตรงกลาง)',
    enableKeychains: typeof file.enableKeychains === 'boolean' ? file.enableKeychains : true,
    enableCoasters: typeof file.enableCoasters === 'boolean' ? file.enableCoasters : true,
    enableNfc: typeof file.enableNfc === 'boolean' ? file.enableNfc : true,
    keychainPrice: typeof file.keychainPrice === 'number' ? file.keychainPrice : 79,
    nfcAddonPrice: typeof file.nfcAddonPrice === 'number' ? file.nfcAddonPrice : 21,
    coasterPrice: typeof file.coasterPrice === 'number' ? file.coasterPrice : 149,
    keychainCost: typeof file.keychainCost === 'number' ? file.keychainCost : 10,
    nfcChipCost: typeof file.nfcChipCost === 'number' ? file.nfcChipCost : 9,
    coasterCost: typeof file.coasterCost === 'number' ? file.coasterCost : 45,
    nfcStock: normalizeStock(file.nfcStock, -1),
    enableCustomerAi: typeof file.enableCustomerAi === 'boolean' ? file.enableCustomerAi : true,
    saveFilesToDrive: typeof file.saveFilesToDrive === 'boolean' ? file.saveFilesToDrive : true,
    enableShipping: typeof file.enableShipping === 'boolean' ? file.enableShipping : true,
    shippingFee: typeof file.shippingFee === 'number' ? Math.max(0, file.shippingFee) : 50,
    promptPayId: typeof file.promptPayId === 'string' ? file.promptPayId : (process.env.PROMPTPAY_ID ?? ''),
    promptPayName: typeof file.promptPayName === 'string' ? file.promptPayName : (process.env.PROMPTPAY_NAME ?? ''),
    promptPayCustomQrDataUrl:
      typeof file.promptPayCustomQrDataUrl === 'string' ? file.promptPayCustomQrDataUrl : '',
    blankCatalog: normalizeBlankCatalog(file.blankCatalog),
    ...(() => {
      const packageEdition = resolvePackageEdition(file.packageEdition);
      const featureFlagOverrides = normalizeFeatureFlagOverrides(file.featureFlagOverrides);
      const featureFlags = resolveEffectiveFeatureFlags(packageEdition, featureFlagOverrides);
      return {
        packageEdition,
        featureFlagOverrides,
        featureFlags,
      };
    })(),
    customAddons: normalizeCustomAddons(file.customAddons),
    volumeDiscounts: normalizeVolumeDiscounts(file.volumeDiscounts),
    branding: normalizeBranding(file.branding),
  };
}

registerFeatureFlagsGetter(() => getConfig().featureFlags);

function normalizeStock(val: unknown, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  if (val < 0) return -1;
  return Math.floor(val);
}

const VALID_BASE_SHAPES = new Set<BlankBaseShape>([
  'rounded-rect',
  'oval',
  'circle',
  'heart',
  'coaster-square',
  'coaster-round',
  'custom-svg',
]);

const VALID_MATERIAL_TONES = new Set<WoodToneId>([
  'beech',
  'maple',
  'walnut',
  'acrylic-black',
  'acrylic-clear',
  'leather-tan',
  'metal-silver',
]);

function normalizeBlankItemFields(patch: Partial<BlankCatalogItem>, def?: BlankCatalogItem): BlankCatalogItem {
  const id = (patch.id || def?.id || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const category = patch.category === 'coaster' ? 'coaster' : patch.category === 'keychain' ? 'keychain' : (def?.category ?? 'keychain');
  const priceOverride =
    patch.priceOverride === null
      ? null
      : typeof patch.priceOverride === 'number' && Number.isFinite(patch.priceOverride) && patch.priceOverride >= 0
        ? patch.priceOverride
        : (def?.priceOverride ?? null);
  const costOverride =
    patch.costOverride === null
      ? null
      : typeof patch.costOverride === 'number' && Number.isFinite(patch.costOverride) && patch.costOverride >= 0
        ? patch.costOverride
        : (def?.costOverride ?? null);
  const baseShape =
    patch.baseShape && VALID_BASE_SHAPES.has(patch.baseShape)
      ? patch.baseShape
      : def?.baseShape;
  const materialTone =
    patch.materialTone && VALID_MATERIAL_TONES.has(patch.materialTone)
      ? patch.materialTone
      : def?.materialTone;
  const customSvgPath =
    typeof patch.customSvgPath === 'string' ? patch.customSvgPath.trim() : def?.customSvgPath;

  return {
    id,
    category,
    label: typeof patch.label === 'string' && patch.label.trim() ? patch.label.trim() : (def?.label || id),
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : (def?.enabled ?? true),
    widthMm: typeof patch.widthMm === 'number' && patch.widthMm >= 10 ? patch.widthMm : (def?.widthMm ?? 35),
    heightMm: typeof patch.heightMm === 'number' && patch.heightMm >= 10 ? patch.heightMm : (def?.heightMm ?? 45),
    cornerRadiusMm:
      typeof patch.cornerRadiusMm === 'number' && patch.cornerRadiusMm >= 0
        ? patch.cornerRadiusMm
        : (def?.cornerRadiusMm ?? 6),
    innerCircleDiameterMm:
      typeof patch.innerCircleDiameterMm === 'number' && patch.innerCircleDiameterMm >= 0
        ? patch.innerCircleDiameterMm
        : (def?.innerCircleDiameterMm ?? (category === 'coaster' ? 80 : 0)),
    showHole: typeof patch.showHole === 'boolean' ? patch.showHole : (def?.showHole ?? false),
    stock: normalizeStock(patch.stock, def?.stock ?? 50),
    priceOverride,
    ...(costOverride !== null && costOverride !== undefined ? { costOverride } : {}),
    ...(baseShape ? { baseShape } : {}),
    ...(customSvgPath ? { customSvgPath } : {}),
    ...(materialTone ? { materialTone } : {}),
  };
}

function normalizeBlankCatalog(raw: unknown, base: BlankCatalogItem[] = DEFAULT_BLANK_CATALOG): BlankCatalogItem[] {
  const inputList = Array.isArray(raw) ? raw : [];
  const byId = new Map<string, Partial<BlankCatalogItem>>();
  for (const item of inputList) {
    if (item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string') {
      const id = (item as { id: string }).id.trim().toLowerCase();
      if (id) byId.set(id, item as Partial<BlankCatalogItem>);
    }
  }

  const builtInIds = new Set(DEFAULT_BLANK_CATALOG.map((d) => d.id));
  const result: BlankCatalogItem[] = DEFAULT_BLANK_CATALOG.map((def) => {
    const patch = byId.get(def.id) ?? base.find((b) => b.id === def.id);
    return patch ? normalizeBlankItemFields(patch, def) : { ...def };
  });

  // Preserve user-created custom products/shapes
  const customSource = inputList.length > 0 ? inputList : base;
  const seenCustom = new Set<string>();
  for (const item of customSource) {
    if (!item || typeof item !== 'object' || typeof (item as { id?: unknown }).id !== 'string') continue;
    const rawId = (item as { id: string }).id.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (rawId.length < 2 || rawId.length > 48 || builtInIds.has(rawId) || seenCustom.has(rawId)) continue;
    seenCustom.add(rawId);
    result.push(normalizeBlankItemFields({ ...(item as Partial<BlankCatalogItem>), id: rawId }));
  }

  return result;
}

function normalizeFeatureFlagOverrides(raw: unknown): Partial<FeatureFlags> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const obj = raw as Record<string, unknown>;
  const allowed: Array<keyof FeatureFlags> = [
    'aiLineArt',
    'nfcAddon',
    'backLogo',
    'laserJig',
    'googleSheetsSync',
    'bannerStudio',
    'customAddons',
    'whiteLabel',
    's3Storage',
    'shipping',
  ];
  const out: Partial<FeatureFlags> = {};
  for (const key of allowed) {
    if (typeof obj[key] === 'boolean') {
      out[key] = obj[key] as boolean;
    }
  }
  return out;
}

function normalizeCustomAddons(raw: unknown): ShopAddonItem[] {
  if (!Array.isArray(raw)) return [];
  const out: ShopAddonItem[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<ShopAddonItem>;
    const cleanId = typeof obj.id === 'string' ? obj.id.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') : '';
    if (cleanId.length < 2 || cleanId.length > 48 || cleanId === 'nfc' || seen.has(cleanId)) continue;
    seen.add(cleanId);
    const label = typeof obj.label === 'string' && obj.label.trim() ? obj.label.trim() : cleanId;
    out.push({
      id: cleanId,
      label,
      ...(typeof obj.description === 'string' && obj.description.trim()
        ? { description: obj.description.trim() }
        : {}),
      price: typeof obj.price === 'number' && Number.isFinite(obj.price) && obj.price >= 0 ? obj.price : 0,
      cost: typeof obj.cost === 'number' && Number.isFinite(obj.cost) && obj.cost >= 0 ? obj.cost : 0,
      stock: normalizeStock(obj.stock, -1),
      enabled: typeof obj.enabled === 'boolean' ? obj.enabled : true,
      appliesTo: obj.appliesTo === 'keychain' || obj.appliesTo === 'coaster' ? obj.appliesTo : 'all',
    });
  }
  return out;
}

function normalizeVolumeDiscounts(raw: unknown): VolumeDiscountTier[] {
  if (!Array.isArray(raw)) return [];
  const byQty = new Map<number, VolumeDiscountTier>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<VolumeDiscountTier>;
    const minQty = Math.floor(Number(obj.minQty) || 0);
    const discountPercent = Math.min(90, Math.max(0, Number(obj.discountPercent) || 0));
    if (minQty < 2 || discountPercent <= 0) continue;
    byQty.set(minQty, {
      minQty,
      discountPercent,
      ...(typeof obj.label === 'string' && obj.label.trim() ? { label: obj.label.trim() } : {}),
    });
  }
  return Array.from(byQty.values()).sort((a, b) => a.minQty - b.minQty);
}

function normalizeBranding(raw: unknown, fallback: ShopBrandingConfig = DEFAULT_BRANDING): ShopBrandingConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...fallback };
  const obj = raw as Partial<ShopBrandingConfig>;
  const isHex = (v: unknown) => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.trim());
  return {
    appTitle: typeof obj.appTitle === 'string' && obj.appTitle.trim() ? obj.appTitle.trim().slice(0, 60) : fallback.appTitle,
    logoDataUrl: typeof obj.logoDataUrl === 'string' ? obj.logoDataUrl.trim() : fallback.logoDataUrl,
    primaryColor: isHex(obj.primaryColor) ? obj.primaryColor!.trim() : fallback.primaryColor,
    accentColor: isHex(obj.accentColor) ? obj.accentColor!.trim() : fallback.accentColor,
    footerText: typeof obj.footerText === 'string' ? obj.footerText.trim().slice(0, 140) : fallback.footerText,
    hidePoweredBy: typeof obj.hidePoweredBy === 'boolean' ? obj.hidePoweredBy : fallback.hidePoweredBy,
  };
}

export function getPublicSettings(): PublicSettings {
  const cfg = getConfig();
  return {
    provider: cfg.provider,
    hfSpace: cfg.hfSpace,
    hasHfToken: Boolean(cfg.hfApiToken.trim()),
    hfTokenPreview: maskKey(cfg.hfApiToken),
    falModel: cfg.falModel,
    hasFalKey: Boolean(cfg.falApiKey.trim()),
    falKeyPreview: maskKey(cfg.falApiKey),
    enableFalFallback: cfg.enableFalFallback,
    geminiModel: cfg.geminiModel,
    openaiModel: cfg.openaiModel,
    hasGeminiKey: Boolean(cfg.geminiApiKey.trim()),
    geminiKeyPreview: maskKey(cfg.geminiApiKey),
    hasOpenAiKey: Boolean(cfg.openaiApiKey.trim()),
    openaiKeyPreview: maskKey(cfg.openaiApiKey),
    customPrompts: cfg.customPrompts,
    sheetWebhookUrl: cfg.sheetWebhookUrl,
    sheetViewUrl: cfg.sheetViewUrl,
    defaultUnitPrice: cfg.defaultUnitPrice,
    defaultUnitCost: cfg.defaultUnitCost,
    shopName: cfg.shopName,
    shopTagline: cfg.shopTagline,
    boothInfo: cfg.boothInfo,
    lineId: cfg.lineId,
    lineAddUrl: cfg.lineAddUrl,
    publicBaseUrl: cfg.publicBaseUrl,
    driveRootFolderId: cfg.driveRootFolderId,
    driveRootFolderName: cfg.driveRootFolderName,
    keychainLabel: cfg.keychainLabel,
    coasterLabel: cfg.coasterLabel,
    enableKeychains: cfg.enableKeychains,
    enableCoasters: cfg.enableCoasters,
    enableNfc: cfg.enableNfc,
    keychainPrice: cfg.keychainPrice,
    nfcAddonPrice: cfg.nfcAddonPrice,
    coasterPrice: cfg.coasterPrice,
    keychainCost: cfg.keychainCost,
    nfcChipCost: cfg.nfcChipCost,
    coasterCost: cfg.coasterCost,
    nfcStock: cfg.nfcStock,
    enableCustomerAi: cfg.enableCustomerAi,
    saveFilesToDrive: cfg.saveFilesToDrive,
    enableShipping: cfg.enableShipping,
    shippingFee: cfg.shippingFee,
    promptPayId: cfg.promptPayId,
    promptPayName: cfg.promptPayName,
    promptPayCustomQrDataUrl: cfg.promptPayCustomQrDataUrl,
    blankCatalog: cfg.blankCatalog,
    packageEdition: cfg.packageEdition,
    packageLockedByEnv: isPackageLockedByEnv(),
    featureFlags: cfg.featureFlags,
    featureFlagOverrides: cfg.featureFlagOverrides,
    storageDriver: resolveStorageDriver(cfg.saveFilesToDrive),
    customAddons: cfg.customAddons,
    volumeDiscounts: cfg.volumeDiscounts,
    branding: cfg.branding,
  };
}

export interface SettingsUpdatePayload {
  provider?: AiProvider;
  hfApiToken?: string;
  clearHfToken?: boolean;
  hfSpace?: string;
  falApiKey?: string;
  clearFalKey?: boolean;
  falModel?: string;
  enableFalFallback?: boolean;
  geminiApiKey?: string;
  clearGeminiKey?: boolean;
  geminiModel?: string;
  openaiApiKey?: string;
  clearOpenAiKey?: boolean;
  openaiModel?: string;
  customPrompts?: Record<string, string>;
  sheetWebhookUrl?: string;
  sheetViewUrl?: string;
  defaultUnitPrice?: number;
  defaultUnitCost?: number;
  shopName?: string;
  shopTagline?: string;
  boothInfo?: string;
  lineId?: string;
  lineAddUrl?: string;
  publicBaseUrl?: string;
  driveRootFolderId?: string;
  driveRootFolderName?: string;
  keychainLabel?: string;
  coasterLabel?: string;
  enableKeychains?: boolean;
  enableCoasters?: boolean;
  enableNfc?: boolean;
  keychainPrice?: number;
  nfcAddonPrice?: number;
  coasterPrice?: number;
  keychainCost?: number;
  nfcChipCost?: number;
  coasterCost?: number;
  nfcStock?: number;
  enableCustomerAi?: boolean;
  saveFilesToDrive?: boolean;
  enableShipping?: boolean;
  shippingFee?: number;
  promptPayId?: string;
  promptPayName?: string;
  promptPayCustomQrDataUrl?: string;
  blankCatalog?: BlankCatalogItem[];
  packageEdition?: PackageEdition;
  featureFlagOverrides?: Partial<FeatureFlags>;
  customAddons?: ShopAddonItem[];
  volumeDiscounts?: VolumeDiscountTier[];
  branding?: Partial<ShopBrandingConfig>;
}

function numOrCurrent(val: unknown, current: number): number {
  return typeof val === 'number' && Number.isFinite(val) ? Math.max(0, val) : current;
}

export function extractDriveFolderId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const urlMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (urlMatch?.[1]) return urlMatch[1];
  const idParamMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idParamMatch?.[1]) return idParamMatch[1];
  return trimmed.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function getApiSettingsSnapshot(): SettingsUpdatePayload {
  const cfg = getConfig();
  return {
    provider: cfg.provider,
    hfApiToken: cfg.hfApiToken,
    hfSpace: cfg.hfSpace,
    falApiKey: cfg.falApiKey,
    falModel: cfg.falModel,
    enableFalFallback: cfg.enableFalFallback,
    geminiApiKey: cfg.geminiApiKey,
    geminiModel: cfg.geminiModel,
    openaiApiKey: cfg.openaiApiKey,
    openaiModel: cfg.openaiModel,
    customPrompts: cfg.customPrompts,
    sheetWebhookUrl: cfg.sheetWebhookUrl,
    sheetViewUrl: cfg.sheetViewUrl,
  };
}

export function getFullSettingsExport(): SettingsUpdatePayload & { exportedAt: string } {
  return {
    exportedAt: new Date().toISOString(),
    ...getPortableSettingsSnapshot(),
    ...getApiSettingsSnapshot(),
  };
}

export function getPortableSettingsSnapshot(): SettingsUpdatePayload {
  const cfg = getConfig();
  return {
    shopName: cfg.shopName,
    shopTagline: cfg.shopTagline,
    boothInfo: cfg.boothInfo,
    lineId: cfg.lineId,
    lineAddUrl: cfg.lineAddUrl,
    publicBaseUrl: cfg.publicBaseUrl,
    driveRootFolderId: cfg.driveRootFolderId,
    driveRootFolderName: cfg.driveRootFolderName,
    keychainLabel: cfg.keychainLabel,
    coasterLabel: cfg.coasterLabel,
    enableKeychains: cfg.enableKeychains,
    enableCoasters: cfg.enableCoasters,
    enableNfc: cfg.enableNfc,
    keychainPrice: cfg.keychainPrice,
    nfcAddonPrice: cfg.nfcAddonPrice,
    coasterPrice: cfg.coasterPrice,
    keychainCost: cfg.keychainCost,
    nfcChipCost: cfg.nfcChipCost,
    coasterCost: cfg.coasterCost,
    nfcStock: cfg.nfcStock,
    enableCustomerAi: cfg.enableCustomerAi,
    saveFilesToDrive: cfg.saveFilesToDrive,
    enableShipping: cfg.enableShipping,
    shippingFee: cfg.shippingFee,
    promptPayId: cfg.promptPayId,
    promptPayName: cfg.promptPayName,
    promptPayCustomQrDataUrl: cfg.promptPayCustomQrDataUrl,
    defaultUnitPrice: cfg.defaultUnitPrice,
    defaultUnitCost: cfg.defaultUnitCost,
    blankCatalog: cfg.blankCatalog,
    packageEdition: cfg.packageEdition,
    featureFlagOverrides: cfg.featureFlagOverrides,
    customAddons: cfg.customAddons,
    volumeDiscounts: cfg.volumeDiscounts,
    branding: cfg.branding,
  };
}

function computeNextConfig(update: SettingsUpdatePayload): AppConfig {
  const current = getConfig();
  const nextEdition = isPackageLockedByEnv()
    ? current.packageEdition
    : normalizePackageEdition(update.packageEdition) ?? current.packageEdition;
  const nextOverrides =
    update.featureFlagOverrides !== undefined
      ? normalizeFeatureFlagOverrides(update.featureFlagOverrides)
      : current.featureFlagOverrides;
  const nextFlags = resolveEffectiveFeatureFlags(nextEdition, nextOverrides);
  return {
    provider:
      update.provider === 'hf-kontext' ||
      update.provider === 'fal-kontext' ||
      update.provider === 'openai' ||
      update.provider === 'gemini'
        ? update.provider
        : current.provider,
    hfApiToken: update.clearHfToken
      ? ''
      : typeof update.hfApiToken === 'string' && update.hfApiToken.trim()
        ? update.hfApiToken.trim()
        : current.hfApiToken,
    hfSpace:
      typeof update.hfSpace === 'string' && update.hfSpace.trim()
        ? update.hfSpace.trim()
        : current.hfSpace,
    falApiKey: update.clearFalKey
      ? ''
      : typeof update.falApiKey === 'string' && update.falApiKey.trim()
        ? update.falApiKey.trim()
        : current.falApiKey,
    falModel:
      typeof update.falModel === 'string' && update.falModel.trim()
        ? update.falModel.trim()
        : current.falModel,
    enableFalFallback:
      typeof update.enableFalFallback === 'boolean' ? update.enableFalFallback : current.enableFalFallback,
    geminiApiKey: update.clearGeminiKey
      ? ''
      : typeof update.geminiApiKey === 'string' && update.geminiApiKey.trim()
        ? update.geminiApiKey.trim()
        : current.geminiApiKey,
    geminiModel:
      typeof update.geminiModel === 'string' && update.geminiModel.trim()
        ? update.geminiModel.trim()
        : current.geminiModel,
    openaiApiKey: update.clearOpenAiKey
      ? ''
      : typeof update.openaiApiKey === 'string' && update.openaiApiKey.trim()
        ? update.openaiApiKey.trim()
        : current.openaiApiKey,
    openaiModel:
      typeof update.openaiModel === 'string' && update.openaiModel.trim()
        ? update.openaiModel.trim()
        : current.openaiModel,
    customPrompts: update.customPrompts !== undefined ? update.customPrompts : current.customPrompts,
    sheetWebhookUrl:
      typeof update.sheetWebhookUrl === 'string' ? update.sheetWebhookUrl.trim() : current.sheetWebhookUrl,
    sheetViewUrl: typeof update.sheetViewUrl === 'string' ? update.sheetViewUrl.trim() : current.sheetViewUrl,
    defaultUnitPrice: numOrCurrent(update.defaultUnitPrice, current.defaultUnitPrice),
    defaultUnitCost: numOrCurrent(update.defaultUnitCost, current.defaultUnitCost),
    shopName: typeof update.shopName === 'string' && update.shopName.trim() ? update.shopName.trim() : current.shopName,
    shopTagline:
      typeof update.shopTagline === 'string' && update.shopTagline.trim()
        ? update.shopTagline.trim()
        : current.shopTagline,
    boothInfo:
      typeof update.boothInfo === 'string' && update.boothInfo.trim() ? update.boothInfo.trim() : current.boothInfo,
    lineId: typeof update.lineId === 'string' && update.lineId.trim() ? update.lineId.trim() : current.lineId,
    lineAddUrl: typeof update.lineAddUrl === 'string' ? update.lineAddUrl.trim() : current.lineAddUrl,
    publicBaseUrl:
      typeof update.publicBaseUrl === 'string' ? update.publicBaseUrl.trim().replace(/\/+$/, '') : current.publicBaseUrl,
    driveRootFolderId:
      typeof update.driveRootFolderId === 'string'
        ? extractDriveFolderId(update.driveRootFolderId)
        : current.driveRootFolderId,
    driveRootFolderName:
      typeof update.driveRootFolderName === 'string' && update.driveRootFolderName.trim()
        ? update.driveRootFolderName.trim()
        : current.driveRootFolderName,
    keychainLabel:
      typeof update.keychainLabel === 'string' && update.keychainLabel.trim()
        ? update.keychainLabel.trim()
        : current.keychainLabel,
    coasterLabel:
      typeof update.coasterLabel === 'string' && update.coasterLabel.trim()
        ? update.coasterLabel.trim()
        : current.coasterLabel,
    enableKeychains: typeof update.enableKeychains === 'boolean' ? update.enableKeychains : current.enableKeychains,
    enableCoasters: typeof update.enableCoasters === 'boolean' ? update.enableCoasters : current.enableCoasters,
    enableNfc: typeof update.enableNfc === 'boolean' ? update.enableNfc : current.enableNfc,
    keychainPrice: numOrCurrent(update.keychainPrice, current.keychainPrice),
    nfcAddonPrice: numOrCurrent(update.nfcAddonPrice, current.nfcAddonPrice),
    coasterPrice: numOrCurrent(update.coasterPrice, current.coasterPrice),
    keychainCost: numOrCurrent(update.keychainCost, current.keychainCost),
    nfcChipCost: numOrCurrent(update.nfcChipCost, current.nfcChipCost),
    coasterCost: numOrCurrent(update.coasterCost, current.coasterCost),
    nfcStock: normalizeStock(update.nfcStock, current.nfcStock),
    enableCustomerAi: typeof update.enableCustomerAi === 'boolean' ? update.enableCustomerAi : current.enableCustomerAi,
    saveFilesToDrive: typeof update.saveFilesToDrive === 'boolean' ? update.saveFilesToDrive : current.saveFilesToDrive,
    enableShipping: typeof update.enableShipping === 'boolean' ? update.enableShipping : current.enableShipping,
    shippingFee: numOrCurrent(update.shippingFee, current.shippingFee),
    promptPayId:
      typeof update.promptPayId === 'string' ? update.promptPayId.trim() : current.promptPayId,
    promptPayName:
      typeof update.promptPayName === 'string' ? update.promptPayName.trim() : current.promptPayName,
    promptPayCustomQrDataUrl:
      typeof update.promptPayCustomQrDataUrl === 'string'
        ? update.promptPayCustomQrDataUrl.trim()
        : current.promptPayCustomQrDataUrl,
    blankCatalog:
      update.blankCatalog !== undefined
        ? normalizeBlankCatalog(update.blankCatalog, DEFAULT_BLANK_CATALOG)
        : current.blankCatalog,
    packageEdition: nextEdition,
    featureFlagOverrides: nextOverrides,
    featureFlags: nextFlags,
    customAddons:
      update.customAddons !== undefined ? normalizeCustomAddons(update.customAddons) : current.customAddons,
    volumeDiscounts:
      update.volumeDiscounts !== undefined
        ? normalizeVolumeDiscounts(update.volumeDiscounts)
        : current.volumeDiscounts,
    branding: update.branding !== undefined ? normalizeBranding(update.branding, current.branding) : current.branding,
  };
}

async function persistAppConfigToDb(next: AppConfig): Promise<void> {
  const db = getDb();
  const now = new Date().toISOString();
  const upsertKvSql = buildUpsertKvSql(db.driver);
  const upsertStockSql = buildUpsertStockSql(db.driver);
  await db.transaction(async (tx) => {
    await tx.execute(upsertKvSql, ['shop_settings', JSON.stringify(next), now]);
    for (const item of next.blankCatalog) {
      await tx.execute(upsertStockSql, [`blank:${item.id}`, item.stock, now]);
    }
    await tx.execute(upsertStockSql, ['addon:nfc', next.nfcStock, now]);
    for (const addon of next.customAddons) {
      await tx.execute(upsertStockSql, [`addon:${addon.id}`, addon.stock, now]);
    }
  });
}

export async function saveSettingsAsync(update: SettingsUpdatePayload): Promise<PublicSettings> {
  const next = computeNextConfig(update);
  configCache = next;
  if (isDbReady()) {
    await persistAppConfigToDb(next);
  } else {
    atomicWriteFileSync(CONFIG_PATH, JSON.stringify(next, null, 2), 'utf8');
  }
  return getPublicSettings();
}

export function saveSettings(update: SettingsUpdatePayload): PublicSettings {
  const next = computeNextConfig(update);
  configCache = next;
  if (isDbReady()) {
    void persistAppConfigToDb(next).catch(() => {});
  } else {
    atomicWriteFileSync(CONFIG_PATH, JSON.stringify(next, null, 2), 'utf8');
  }
  return getPublicSettings();
}

/**
 * Decrement remaining blank stock (and NFC chip stock if ordered) after a confirmed order.
 * Unlimited items (-1) stay untouched; finite items clamp at 0.
 */
export function decrementStockOnOrder(shapeId?: string, quantity = 1, hasNfc = false): void {
  const qty = Math.max(1, Math.floor(quantity || 1));
  const current = getConfig();
  let changed = false;

  const nextCatalog = current.blankCatalog.map((item) => {
    if (shapeId && item.id === shapeId && item.stock > 0) {
      changed = true;
      return { ...item, stock: Math.max(0, item.stock - qty) };
    }
    return item;
  });

  let nextNfcStock = current.nfcStock;
  if (hasNfc && current.nfcStock > 0) {
    nextNfcStock = Math.max(0, current.nfcStock - qty);
    changed = true;
  }

  if (!changed) return;
  const next: AppConfig = {
    ...current,
    nfcStock: nextNfcStock,
    blankCatalog: nextCatalog,
  };
  configCache = next;
  if (isDbReady()) {
    void persistAppConfigToDb(next).catch(() => {});
  } else {
    atomicWriteFileSync(CONFIG_PATH, JSON.stringify(next, null, 2), 'utf8');
  }
}
