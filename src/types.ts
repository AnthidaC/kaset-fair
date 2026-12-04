export type WoodShapeId =
  | 'rounded-rect'
  | 'rect-medium'
  | 'oval'
  | 'rounded-square'
  | 'circle'
  | 'heart'
  | 'coaster-square'
  | 'coaster-round';

export type AnyShapeId = WoodShapeId | (string & {});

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

export type PackageEdition = 'starter' | 'pro' | 'enterprise' | 'custom';
export type StorageDriver = 'local' | 'local+drive' | 's3';

export interface FeatureFlags {
  aiLineArt: boolean;
  nfcAddon: boolean;
  backLogo: boolean;
  laserJig: boolean;
  googleSheetsSync: boolean;
  bannerStudio: boolean;
  customAddons: boolean;
  whiteLabel: boolean;
  s3Storage: boolean;
  shipping: boolean;
}

export interface ShopAddonItem {
  id: string;
  label: string;
  description?: string;
  price: number;
  cost: number;
  stock: number; // -1 = unlimited, 0 = sold out, >0 = remaining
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

export interface OrderAssetRecord {
  id: string;
  orderId: string;
  designId?: string;
  assetKind: string;
  storageDriver: StorageDriver;
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  cloudUrl?: string;
  expiresAt?: string;
  createdAt: string;
}

export interface WoodConfig {
  shape: AnyShapeId;
  baseShape?: BlankBaseShape;
  customSvgPath?: string;
  widthMm: number;
  heightMm: number;
  cornerRadiusMm: number;
  showHole: boolean;
  holeDiameterMm: number;
  holeTopOffsetMm: number;
  innerCircleDiameterMm?: number; // For drink coasters with a recessed circular center well
  tone: WoodToneId;
}

export type ImageProcessMode = 'threshold' | 'signature' | 'sketch' | 'stamp';

export interface ImageProcessOptions {
  mode: ImageProcessMode;
  threshold: number; // 40..235
  signatureSensitivity: number; // 4..40 (for adaptive local threshold)
  lineWeight: number; // -2..+3
  despeckle: boolean;
  invert: boolean;
  autoTrim: boolean;
}

export interface BaseLayer {
  id: string;
  name: string;
  visible: boolean;
  xMm: number; // center X in mm relative to wood blank top-left
  yMm: number; // center Y in mm relative to wood blank top-left
  widthMm: number;
  heightMm: number;
  rotationDeg: number;
}

export interface ImageLayer extends BaseLayer {
  type: 'image';
  kind: 'artwork' | 'signature';
  sourceDataUrl: string; // raw photo, AI output, or signature drawing
  processedBwDataUrl: string; // pure #000000 on #FFFFFF
  processedAlphaDataUrl: string; // pure #000000 on transparent (for wood preview)
  processOptions: ImageProcessOptions;
  styleApplied?: string;
}

export interface TextLayer extends BaseLayer {
  type: 'text';
  text: string;
  fontFamily: string;
  fontSizeMm: number;
  bold: boolean;
  letterSpacingMm: number;
  arc: number; // -100..+100 (0 = straight)
}

export interface StickerLayer extends BaseLayer {
  type: 'sticker';
  stickerId: string;
  pathData: string;
  strokeOnly?: boolean;
}

export type Layer = ImageLayer | TextLayer | StickerLayer;

export type ViewMode = 'wood' | 'laser';

export type StyleId =
  | 'cute-doodle'
  | 'korean-outline'
  | 'chibi-sticker'
  | 'minimal-sketch'
  | 'full-sketch';

export interface StylePresetInfo {
  id: StyleId;
  name: string;
  badge: string;
  description: string;
  defaultPrompt: string;
  activePrompt: string;
}

export interface BlankCatalogItem {
  id: AnyShapeId;
  category: 'keychain' | 'coaster';
  label: string;
  enabled: boolean;
  widthMm: number;
  heightMm: number;
  cornerRadiusMm: number;
  innerCircleDiameterMm: number;
  showHole: boolean;
  stock: number; // -1 = unlimited, 0 = sold out, >0 = pieces left
  priceOverride: number | null;
  costOverride?: number | null;
  baseShape?: BlankBaseShape;
  customSvgPath?: string;
  materialTone?: WoodToneId;
}

export type AiProviderId = 'hf-kontext' | 'fal-kontext' | 'gemini' | 'openai';

export interface PublicSettings {
  provider: AiProviderId;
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
  packageEdition?: PackageEdition;
  packageLockedByEnv?: boolean;
  featureFlags?: FeatureFlags;
  featureFlagOverrides?: Partial<FeatureFlags>;
  storageDriver?: StorageDriver;
  customAddons?: ShopAddonItem[];
  volumeDiscounts?: VolumeDiscountTier[];
  branding?: ShopBrandingConfig;
}

export interface PublicCatalogResponse {
  shopName: string;
  shopTagline: string;
  boothInfo: string;
  lineId: string;
  lineAddUrl: string;
  publicBaseUrl: string;
  keychainLabel: string;
  coasterLabel: string;
  enableKeychains: boolean;
  enableCoasters: boolean;
  enableNfc: boolean;
  keychainPrice: number;
  nfcAddonPrice: number;
  coasterPrice: number;
  nfcStock: number;
  blankCatalog: BlankCatalogItem[];
  enableCustomerAi?: boolean;
  aiAvailable: boolean;
  enableShipping: boolean;
  shippingFee: number;
  promptPayId: string;
  promptPayName: string;
  promptPayCustomQrDataUrl: string;
  packageEdition?: PackageEdition;
  featureFlags?: FeatureFlags;
  customAddons?: ShopAddonItem[];
  volumeDiscounts?: VolumeDiscountTier[];
  branding?: ShopBrandingConfig;
  pdpaRetentionDays?: number;
  pdpaRequireConsent?: boolean;
  lanUrls?: string[];
  styles: Array<{
    id: StyleId;
    name: string;
    badge: string;
    description: string;
  }>;
}

export interface SavedDesignSnapshot {
  id: string;
  title: string;
  createdAt: number;
  thumbnailDataUrl: string;
  wood: WoodConfig;
  layers: Layer[];
}

export type OrderStatus = 'pending' | 'lasering' | 'nfc' | 'done' | 'cancelled';
export type PaymentStatus = 'unpaid' | 'transfer' | 'cash';
export type DeliveryMethod = 'pickup' | 'shipping';

export interface NfcLinkItem {
  label: string;
  url: string;
}

export interface OrderDesignVariant {
  id: string;
  label: string;
  copies: number;
  woodShape: string;
  styleType: string;
  engravedText: string;
  thumbnailDataUrl?: string;
  hasDesignFile: boolean;
  hasSvgFile: boolean;
  rawFileCount?: number;
  updatedAt: string;
}

export interface OrderItem {
  id: string;
  queueNo: string;
  createdAt: string;
  updatedAt: string;
  source?: 'admin' | 'customer';
  productCategory?: 'keychain' | 'coaster';
  customerName: string;
  contact: string;
  woodShape: string;
  styleType: string;
  engravedText: string;
  hasNfc: boolean;
  nfcLink: string;
  nfcLinks?: NfcLinkItem[];
  quantity: number;
  unitPrice: number;
  unitCost: number;
  totalPrice: number;
  totalCost: number;
  profit: number;
  paymentStatus: PaymentStatus;
  status: OrderStatus;
  notes: string;
  deliveryMethod?: DeliveryMethod;
  shippingFee?: number;
  shippingAddress?: string;
  hasPaymentSlip?: boolean;
  orderGroup?: string;
  thumbnailDataUrl?: string;
  hasDesignFile?: boolean;
  hasSvgFile?: boolean;
  rawFileCount?: number;
  designs?: OrderDesignVariant[];
  driveFolderUrl?: string;
  driveRawFolderUrl?: string;
  driveMockupUrl?: string;
  driveSvgUrl?: string;
  sheetSynced: boolean;
  syncPending?: boolean;
  syncError?: string;
  filesCleanedAt?: string;
  selectedAddons?: Array<{ id: string; label: string; price: number }>;
  discountAmount?: number;
  discountLabel?: string;
  shapeId?: string;
  publicToken?: string;
  stockRefundedAt?: string;
  slipVerifiedAt?: string;
  slipTransRef?: string;
  slipVerifiedAmount?: number;
  slipProvider?: string;
  pdpaConsentAt?: string;
  pdpaConsentVersion?: string;
  pdpaAnonymizedAt?: string;
}

export interface FinancialReportResponse {
  from: string | null;
  to: string | null;
  totals: {
    orderCount: number;
    cancelledCount: number;
    totalUnits: number;
    grossRevenue: number;
    discountTotal: number;
    shippingRevenue: number;
    netRevenue: number;
    totalCost: number;
    netProfit: number;
    marginPercent: number;
  };
  byPaymentMethod: {
    cash: number;
    transfer: number;
    unpaid: number;
  };
  byDay: Array<{
    date: string;
    orderCount: number;
    units: number;
    revenue: number;
    cost: number;
    profit: number;
  }>;
  byProduct: Array<{
    woodShape: string;
    orderCount: number;
    units: number;
    revenue: number;
    profit: number;
  }>;
}

export interface StockLedgerEntry {
  id: string;
  itemKey: string;
  delta: number;
  balanceAfter: number;
  reason: string;
  orderId?: string;
  actor?: string;
  createdAt: string;
}

export interface LicenseStatusResponse {
  active: boolean;
  valid: boolean;
  source: 'env' | 'db' | 'none';
  error?: string;
  packageEdition?: PackageEdition;
  packageLockedByEnv?: boolean;
  payload: {
    licenseId: string;
    shopName: string;
    edition: 'starter' | 'pro' | 'enterprise';
    issuedAt: string;
    expiresAt: string | null;
  } | null;
}

export interface CreditWalletResponse {
  balance: number;
  enforced: boolean;
  ledger: Array<{
    id: string;
    delta: number;
    balanceAfter: number;
    reason: string;
    refId?: string;
    actor?: string;
    note?: string;
    createdAt: string;
  }>;
}

export interface PublicQueueItem {
  queueNo: string;
  customerFirstName: string;
  woodShape: string;
  quantity: number;
  status: OrderStatus;
  updatedAt: string;
}

export interface PublicQueueResponse {
  shopName: string;
  boothInfo: string;
  branding?: ShopBrandingConfig;
  preparing: PublicQueueItem[];
  ready: PublicQueueItem[];
  updatedAt: string;
}

export interface PublicTrackOrderResponse {
  queueNo: string;
  customerFirstName: string;
  woodShape: string;
  quantity: number;
  hasNfc: boolean;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  slipVerified: boolean;
  deliveryMethod: DeliveryMethod;
  totalPrice: number;
  createdAt: string;
  updatedAt: string;
  shopName: string;
  boothInfo: string;
  branding?: ShopBrandingConfig;
}

export interface LocalStorageQuotaStatus {
  enabled: boolean;
  quotaBytes: number | null;
  usedBytes: number;
  remainingBytes: number | null;
  usedPercent: number | null;
  policy: 'auto-prune' | 'reject';
  exceeded: boolean;
  warningLevel: 'ok' | 'warn' | 'critical';
  maxAssetFileBytes: number;
  maxUploadTempBytes: number;
  breakdown: {
    orderDesignsBytes: number;
    uploadTempBytes: number;
    bannersBytes: number;
  };
}

export interface StorageStatusResponse {
  dataDir: string;
  disk: {
    totalBytes: number;
    freeBytes: number;
    availableBytes: number;
    usedBytes: number;
    usedPercent: number;
  } | null;
  ordersJsonBytes: number;
  orderDesignsBytes: number;
  orderCount: number;
  cleanableOrderCount: number;
  cleanableBytes: number;
  cleanableSyncedOrderCount: number;
  cleanableSyncedBytes: number;
  syncQueue: {
    pendingCount: number;
    activeOrderId: string | null;
    isRunning: boolean;
  };
  warningLevel: 'ok' | 'warn' | 'critical';
  autoPruneEnabled?: boolean;
  lastAutoPrune?: {
    at: string;
    reason: 'low-disk' | 'critical-disk' | 'enospc' | 'quota-limit';
    cleanedOrders: number;
    freedBytes: number;
    tier: 'synced-only' | 'all-completed';
  } | null;
  localQuota?: LocalStorageQuotaStatus;
  assets?: {
    storageDriver: StorageDriver;
    assetCount: number;
    totalAssetBytes: number;
    byKind: Record<string, { count: number; bytes: number }>;
  };
}

export interface OrderSummary {
  totalOrders: number;
  activeQueueCount: number;
  doneCount: number;
  totalUnits: number;
  totalRevenue: number;
  totalCost: number;
  totalProfit: number;
  paidRevenue: number;
}

export interface OrderDraftFromStudio {
  woodShape: string;
  styleType: string;
  engravedText: string;
  thumbnailDataUrl?: string;
  mockupDataUrl?: string;
  designSnapshot?: { wood: WoodConfig; layers: Layer[] };
  laserSvgParams?: {
    pngBase64: string;
    widthMm: number;
    heightMm: number;
    outlineSvgPath: string;
    holeCenterMm: { x: number; y: number; r: number } | null;
    innerCircleMm: { x: number; y: number; r: number } | null;
    includeCutOutline: boolean;
  };
  rawImages?: Array<{ role: 'main' | 'secondary' | 'signature'; label?: string; dataUrl: string }>;
}

export type BackLogoVariant = 'with-nfc' | 'no-nfc';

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
  shapeId: AnyShapeId;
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
  layouts: Record<string, BackLogoSizeLayout>;
  noNfcLayouts: Record<string, BackLogoSizeLayout>;
  updatedAt: string;
}

export interface PendingBackLogoJigItem {
  slotId: string;
  dataUrl: string;
  fileName: string;
  exactFit: boolean;
  autoRotateHorizontal: boolean;
  physW?: number;
  physH?: number;
  syncSlotSize?: boolean;
}

export interface PendingBackLogoJigBatch {
  items: PendingBackLogoJigItem[];
  label: string;
  nonce: number;
}

export type UserRole = 'owner' | 'staff' | 'operator';

export interface AuthUserInfo {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  hasPin: boolean;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

export interface AuthStatusResponse {
  initialized: boolean;
  authenticated: boolean;
  user: AuthUserInfo | null;
  hasPinUsers: boolean;
}

export interface AuditLogEntry {
  id: string;
  at: string;
  actorId: string | null;
  actorUsername: string;
  actorRole: string;
  action: string;
  target?: string;
  ip?: string;
  detail?: string;
}

export interface BackupMetadata {
  filename: string;
  sizeBytes: number;
  createdAt: string;
  driver: 'sqlite' | 'mysql';
  orderCount: number;
  sha256: string;
}

export interface PdpaStatusResponse {
  retentionDays: number;
  enforceConsentApi: boolean;
  consentVersion: string;
  eligibleOrderCount: number;
  anonymizedOrderCount: number;
  lastPurge: {
    at: string;
    retentionDays: number;
    anonymizedOrders: number;
    deletedAssetFiles: number;
    freedBytes: number;
  } | null;
}

export interface OpsStatusResponse {
  db: { ok: boolean; driver: 'sqlite' | 'mysql'; target: string };
  metrics: {
    startedAt: string;
    uptimeSeconds: number;
    activeRequests: number;
    totalRequests: number;
    error4xxCount: number;
    error5xxCount: number;
    avgLatencyMs: number;
    p95LatencyMs: number;
    memory: { rssMb: number; heapUsedMb: number };
    recentErrors: Array<{
      at: string;
      requestId: string;
      method: string;
      path: string;
      status: number;
      durationMs: number;
    }>;
  };
  backups: {
    count: number;
    lastBackupAt: string | null;
  };
  pdpa: PdpaStatusResponse;
  alerts: Array<{ level: 'warn' | 'critical'; code: string; message: string }>;
}
