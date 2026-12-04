import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Flame,
  Globe,
  ImagePlus,
  Loader2,
  Maximize2,
  Minus,
  Pause,
  PenTool,
  Play,
  Plus,
  QrCode,
  Receipt,
  RefreshCw,
  RotateCcw,
  ShoppingBag,
  Sliders,
  Smartphone,
  Smile,
  Sparkles,
  Trash2,
  Truck,
  Type,
  Upload,
  Wallet,
  Wifi,
  X,
} from 'lucide-react';
import { FONT_OPTIONS } from '../data/fonts';
import { LASER_STICKERS, type LaserSticker } from '../data/stickers';
import {
  createDefaultWoodConfig,
  getWoodHoleGeometry,
  getWoodInnerCircleGeometry,
  getWoodSvgOutlinePath,
  WOOD_PRESETS,
} from '../data/woodPresets';
import type {
  DeliveryMethod,
  ImageLayer,
  ImageProcessMode,
  ImageProcessOptions,
  Layer,
  NfcLinkItem,
  PaymentStatus,
  PublicCatalogResponse,
  StickerLayer,
  TextLayer,
  WoodConfig,
  WoodShapeId,
} from '../types';
import {
  NFC_LABEL_PRESETS,
  NTAG213_MAX_BYTES,
  estimateNdefUriBytes,
  estimateTotalNtag213Bytes,
  formatNfcLinksSummary,
} from '../utils/nfcHelpers';
import { buildPromptPayPayload, formatPromptPayIdDisplay } from '../utils/promptPay';
import { renderKeychainCanvas } from '../utils/canvasRenderer';
import {
  createSamplePortraitDataUrl,
  fileToDataUrl,
  processImageForLaser,
  resizeImageForUpload,
} from '../utils/imageProcessing';
import { KeychainCanvas } from './KeychainCanvas';
import { SignaturePadModal } from './SignaturePadModal';
import {
  CUSTOMER_COPY,
  CUSTOMER_LANG_META,
  CUSTOMER_LANG_ORDER,
  CUSTOMER_LANG_STORAGE_KEY,
  appendLangToUrl,
  detectInitialLang,
  getLocalizedBlankLabel,
  getLocalizedCategoryLabel,
  getLocalizedFontOption,
  getLocalizedLayerDisplayName,
  getLocalizedNfcPresetLabel,
  getLocalizedPresetSubtitle,
  getLocalizedStickerLabel,
  getLocalizedStyle,
  type CustomerLang,
} from '../i18n/customerI18n';
import { withUrlBase } from '../utils/urlBase';

type CustomerStep = 'landing' | 1 | 2 | 3 | 'success';
type DesignSubTab = 'photo' | 'signature' | 'text';

interface CartDesignItem {
  id: string;
  category: 'keychain' | 'coaster';
  shapeId: WoodShapeId;
  woodShape: string;
  wood: WoodConfig;
  layers: Layer[];
  hasNfc: boolean;
  nfcLinks: NfcLinkItem[];
  quantity: number;
  maxQty: number;
  unitPrice: number;
  styleType: string;
  engravedText: string;
  mockupDataUrl: string;
  thumbnailDataUrl: string;
  rawImages: Array<{ role: 'main' | 'secondary' | 'signature'; label?: string; dataUrl: string }>;
  laserSvgParams: {
    pngBase64: string;
    widthMm: number;
    heightMm: number;
    outlineSvgPath: string;
    holeCenterMm: { x: number; y: number; r: number } | null;
    innerCircleMm: { x: number; y: number; r: number } | null;
    includeCutOutline: boolean;
  };
}

interface SubmittedReceiptItem {
  id: string;
  queueNo: string;
  shapeId?: WoodShapeId;
  woodShape: string;
  hasNfc: boolean;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  mockupPreviewUrl: string;
}

interface SubmittedReceipt {
  queueNo: string;
  queueNumbers: string[];
  customerName: string;
  deliveryMethod: DeliveryMethod;
  shippingFee: number;
  shippingAddress: string;
  grandTotal: number;
  items: SubmittedReceiptItem[];
}

const FALLBACK_CATALOG: PublicCatalogResponse = {
  shopName: 'WoodCraft NFC Studio',
  shopTagline: 'พวงกุญแจไม้เลเซอร์ & ที่รองแก้วไม้ คัสตอมลายเส้น + ชิป NFC ชิ้นเดียวในโลก',
  boothInfo: 'บูธงานเกษตรแฟร์ • ออกแบบเองได้ใน 3 ขั้นตอน รอรับใน 5 นาที',
  lineId: '@woodcraft.nfc',
  lineAddUrl: 'https://line.me/ti/p/~@woodcraft.nfc',
  publicBaseUrl: '',
  keychainLabel: 'พวงกุญแจไม้เลเซอร์',
  coasterLabel: 'ที่รองแก้วไม้ (หลุมกลมตรงกลาง)',
  enableKeychains: true,
  enableCoasters: true,
  enableNfc: true,
  keychainPrice: 79,
  nfcAddonPrice: 21,
  coasterPrice: 149,
  nfcStock: -1,
  blankCatalog: WOOD_PRESETS.map((p) => ({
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
  })),
  enableCustomerAi: true,
  aiAvailable: false,
  enableShipping: true,
  shippingFee: 50,
  promptPayId: '',
  promptPayName: '',
  promptPayCustomQrDataUrl: '',
  styles: [
    {
      id: 'cute-doodle',
      name: 'จิบิแก้มป่องน่ารัก',
      badge: 'ขายดี • คน/สัตว์/วิว',
      description: 'หน้ากลมตาโตน่ารัก ขีดแก้ม ผมดำคม เก็บเอกลักษณ์ครบ ถ้าเป็นรูปวิว/สิ่งของจะวาดเป็นการ์ตูนน่ารักให้เอง',
    },
    {
      id: 'korean-outline',
      name: 'มินิมอลเกาหลีเส้นขาว',
      badge: 'ผมขาวคลีน • เลเซอร์ไว',
      description: 'เส้นขอบล้วนไม่ถมดำ ตาจุดจิ๋ว ไร้รูจมูก ทั้งคน สัตว์เลี้ยง และรูปวิว ยิงเลเซอร์ไวและคลีนบนไม้',
    },
    {
      id: 'chibi-sticker',
      name: 'สติกเกอร์ไลน์เส้นหนา',
      badge: 'เส้นหนา • ชัดแม้ 3 ซม.',
      description: 'หน้ากลมแก้มป่อง เส้นหนาอวบ เห็นชัดแม้บนพวงกุญแจจิ๋ว 3 ซม. ใช้ได้ทั้งคน สัตว์ และวิว',
    },
    {
      id: 'minimal-sketch',
      name: 'มินิมอลพอร์ตเทรต & วิว',
      badge: 'เรียบหรู • รูปคู่/วิว/รับปริญญา',
      description: 'คงสัดส่วนสมจริงขึ้น ลายเส้นสะอาดเรียบหรู เหมาะกับรูปคู่ ครอบครัว วิวทิวทัศน์ รับปริญญา และโลโก้',
    },
    {
      id: 'full-sketch',
      name: 'สเก็ตช์เต็มภาพ (ปรับแสงเงา)',
      badge: 'ครบทั้งภาพ • มีมิติแสงเงา',
      description: 'เก็บองค์ประกอบเต็มทั้งภาพ (คน + ฉากหลัง/วิว) ปรับแสงเงาให้สมดุลเป็นลายเส้นปากกาสำหรับเลเซอร์ไม้',
    },
  ],
};

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function defaultProcessOptions(mode: ImageProcessMode = 'threshold'): ImageProcessOptions {
  return {
    mode,
    threshold: mode === 'sketch' ? 165 : 175,
    signatureSensitivity: 18,
    lineWeight: 0,
    despeckle: true,
    invert: false,
    autoTrim: true,
  };
}

export function CustomerPortal() {
  const [initialLangInfo] = useState(() => detectInitialLang(false));
  const [lang, setLang] = useState<CustomerLang>(initialLangInfo.lang);
  const [autoCycle, setAutoCycle] = useState<boolean>(() => !initialLangInfo.explicit);
  const [landingPaused, setLandingPaused] = useState(false);
  const [activeDemoSocial, setActiveDemoSocial] = useState<'facebook' | 'instagram' | 'tiktok' | 'spotify'>('facebook');
  const [confirmResetDesign, setConfirmResetDesign] = useState(false);
  const [confirmStartOver, setConfirmStartOver] = useState(false);
  const [resetNotice, setResetNotice] = useState(false);

  const copy = CUSTOMER_COPY[lang];

  const [catalog, setCatalog] = useState<PublicCatalogResponse>(FALLBACK_CATALOG);
  const [step, setStep] = useState<CustomerStep>('landing');

  // Product & design state
  const [category, setCategory] = useState<'keychain' | 'coaster'>('keychain');
  const [wood, setWood] = useState<WoodConfig>(() => createDefaultWoodConfig());
  const [hasNfc, setHasNfc] = useState(true);
  const [layers, setLayers] = useState<Layer[]>([]);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);

  // Step 2 toolbox state
  const [designTab, setDesignTab] = useState<DesignSubTab>('photo');
  const [aiHint, setAiHint] = useState('');
  const [aiLoadingStyle, setAiLoadingStyle] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [generatedStyleCacheByLayer, setGeneratedStyleCacheByLayer] = useState<
    Record<string, Record<string, { dataUrl: string; modelUsed?: string }>>
  >({});
  const [activeAiStyleKeyByLayer, setActiveAiStyleKeyByLayer] = useState<Record<string, string | null>>({});
  const [rerolledStyleKeysByLayer, setRerolledStyleKeysByLayer] = useState<Record<string, Record<string, number>>>({});
  const [showSignaturePad, setShowSignaturePad] = useState(false);
  const [textInput, setTextInput] = useState('');
  const [selectedFont, setSelectedFont] = useState('Mali');

  const selectedLayer = layers.find((l) => l.id === selectedLayerId) ?? null;
  const artworkLayers = layers.filter((l): l is ImageLayer => l.type === 'image' && l.kind === 'artwork');
  const activeArtworkLayer: ImageLayer | null =
    selectedLayer?.type === 'image' && selectedLayer.kind === 'artwork'
      ? selectedLayer
      : (artworkLayers[artworkLayers.length - 1] ?? null);
  const activeArtworkIndex = activeArtworkLayer
    ? artworkLayers.findIndex((l) => l.id === activeArtworkLayer.id)
    : -1;
  const activeGeneratedStyleCache = activeArtworkLayer
    ? (generatedStyleCacheByLayer[activeArtworkLayer.id] ?? {})
    : {};
  const activeAiStyleKey = activeArtworkLayer
    ? (activeAiStyleKeyByLayer[activeArtworkLayer.id] ?? null)
    : null;
  const activeRerolledStyleKeys = activeArtworkLayer
    ? (rerolledStyleKeysByLayer[activeArtworkLayer.id] ?? {})
    : {};
  const hasRealArtwork = artworkLayers.some((l) => l.id !== 'cust-art');

  // Step 3 checkout state
  const [step3MockupUrl, setStep3MockupUrl] = useState<string>('');
  const [customerName, setCustomerName] = useState('');
  const [contact, setContact] = useState('');
  const [nfcLinks, setNfcLinks] = useState<NfcLinkItem[]>([{ label: 'IG', url: '' }]);
  const [quantity, setQuantity] = useState(1);
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('transfer');
  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryMethod>('pickup');
  const [shippingAddress, setShippingAddress] = useState('');
  const [paymentSlipDataUrl, setPaymentSlipDataUrl] = useState<string>('');
  const [promptPayQrDataUrl, setPromptPayQrDataUrl] = useState<string>('');
  const [expandedQrModal, setExpandedQrModal] = useState<{
    title: string;
    subtitle?: string;
    qrDataUrl: string;
    amount?: number;
    accountName?: string;
    promptPayId?: string;
  } | null>(null);
  const [cartItems, setCartItems] = useState<CartDesignItem[]>([]);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<SubmittedReceipt | null>(null);
  const slipInputRef = useRef<HTMLInputElement | null>(null);

  const [renderTick, setRenderTick] = useState(0);
  const [lineQrDataUrl, setLineQrDataUrl] = useState<string>('');
  const [qrSession, setQrSession] = useState<{ sessionId: string; uploadUrl: string; qrDataUrl: string } | null>(null);
  const [qrLoading, setQrLoading] = useState(false);
  const [qrReceivedNotice, setQrReceivedNotice] = useState(false);
  const lastHandledUploadIdRef = useRef<string | null>(null);
  const [slipQrSession, setSlipQrSession] = useState<{ sessionId: string; uploadUrl: string; qrDataUrl: string } | null>(
    null,
  );
  const [slipQrLoading, setSlipQrLoading] = useState(false);
  const [slipQrReceivedNotice, setSlipQrReceivedNotice] = useState(false);
  const lastHandledSlipUploadIdRef = useRef<string | null>(null);
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const replacePhotoInputRef = useRef<HTMLInputElement | null>(null);
  const replaceTargetLayerIdRef = useRef<string | null>(null);
  const sigInputRef = useRef<HTMLInputElement | null>(null);

  const selectLanguage = useCallback((nextLang: CustomerLang) => {
    setLang(nextLang);
    setAutoCycle(false);
    try {
      window.localStorage.setItem(CUSTOMER_LANG_STORAGE_KEY, nextLang);
    } catch {
      // ignore storage errors
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = CUSTOMER_COPY[lang].pageTitle;
  }, [lang]);

  useEffect(() => {
    if (!confirmResetDesign) return;
    const t = window.setTimeout(() => setConfirmResetDesign(false), 4500);
    return () => window.clearTimeout(t);
  }, [confirmResetDesign]);

  useEffect(() => {
    if (!confirmStartOver) return;
    const t = window.setTimeout(() => setConfirmStartOver(false), 4500);
    return () => window.clearTimeout(t);
  }, [confirmStartOver]);

  useEffect(() => {
    if (!resetNotice) return;
    const t = window.setTimeout(() => setResetNotice(false), 3000);
    return () => window.clearTimeout(t);
  }, [resetNotice]);

  // Attract-mode language cycling on landing screen
  useEffect(() => {
    if (step !== 'landing' || !autoCycle || landingPaused) return;
    const timer = window.setInterval(() => {
      setLang((prev) => {
        const idx = CUSTOMER_LANG_ORDER.indexOf(prev);
        return CUSTOMER_LANG_ORDER[(idx + 1) % CUSTOMER_LANG_ORDER.length];
      });
    }, 4800);
    return () => window.clearInterval(timer);
  }, [step, autoCycle, landingPaused]);

  // Interactive NFC social button showcase auto-cycle on landing screen
  useEffect(() => {
    if (step !== 'landing' || landingPaused) return;
    const order: Array<'facebook' | 'instagram' | 'tiktok' | 'spotify'> = [
      'facebook',
      'instagram',
      'tiktok',
      'spotify',
    ];
    const timer = window.setInterval(() => {
      setActiveDemoSocial((prev) => order[(order.indexOf(prev) + 1) % order.length]);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [step, landingPaused]);

  // Gentle idle auto-resume on landing screen for unattended kiosk
  useEffect(() => {
    if (step !== 'landing' || autoCycle) return;
    let idleTimer: number | undefined;
    const scheduleResume = () => {
      if (idleTimer !== undefined) window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(() => {
        setAutoCycle(true);
      }, 60000);
    };
    scheduleResume();
    window.addEventListener('pointerdown', scheduleResume);
    window.addEventListener('keydown', scheduleResume);
    return () => {
      if (idleTimer !== undefined) window.clearTimeout(idleTimer);
      window.removeEventListener('pointerdown', scheduleResume);
      window.removeEventListener('keydown', scheduleResume);
    };
  }, [step, autoCycle]);

  const refreshCatalog = useCallback(() => {
    fetch(withUrlBase('/api/public/catalog'))
      .then((r) => r.json())
      .then((d: PublicCatalogResponse) => {
        if (d?.shopName) setCatalog(d);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    refreshCatalog();
  }, [refreshCatalog]);

  useEffect(() => {
    const url = (catalog.lineAddUrl || 'https://line.me/ti/p/~@woodcraft.nfc').trim();
    QRCode.toDataURL(url, {
      width: 240,
      margin: 1,
      color: { dark: '#111111', light: '#FFFFFF' },
    })
      .then((dataUrl) => setLineQrDataUrl(dataUrl))
      .catch(() => setLineQrDataUrl(''));
  }, [catalog.lineAddUrl]);

  // Cache images for canvas
  useEffect(() => {
    const cache = imageCacheRef.current;
    for (const layer of layers) {
      if (layer.type !== 'image') continue;
      for (const src of [layer.processedBwDataUrl, layer.processedAlphaDataUrl]) {
        if (!src || cache.has(src)) continue;
        const img = new Image();
        img.onload = () => setRenderTick((t) => t + 1);
        img.src = src;
        cache.set(src, img);
      }
    }
  }, [layers]);

  useEffect(() => {
    let active = true;
    document.fonts.ready.then(() => {
      if (active) setRenderTick((t) => t + 1);
    });
    const onDone = () => setRenderTick((t) => t + 1);
    document.fonts.addEventListener('loadingdone', onDone);
    return () => {
      active = false;
      document.fonts.removeEventListener('loadingdone', onDone);
    };
  }, []);

  // Seed initial demo design once
  const seedInitialDesign = useCallback(async () => {
    const sampleImg = createSamplePortraitDataUrl();
    const processed = await processImageForLaser(sampleImg, defaultProcessOptions('threshold'));
    const artLayer: ImageLayer = {
      id: 'cust-art',
      type: 'image',
      kind: 'artwork',
      name: 'ภาพการ์ตูน',
      visible: true,
      xMm: 15,
      yMm: 22.5,
      widthMm: 20,
      heightMm: 20,
      rotationDeg: 0,
      sourceDataUrl: sampleImg,
      originalPhotoDataUrl: sampleImg,
      processedBwDataUrl: processed.bwDataUrl,
      processedAlphaDataUrl: processed.alphaDataUrl,
      processOptions: defaultProcessOptions('threshold'),
    };
    const textLayer: TextLayer = {
      id: 'cust-text',
      type: 'text',
      name: 'ข้อความ: Mom',
      visible: true,
      xMm: 15,
      yMm: 39.5,
      widthMm: 18,
      heightMm: 7,
      rotationDeg: 0,
      text: 'Mom',
      fontFamily: 'Caveat',
      fontSizeMm: 7.5,
      bold: true,
      letterSpacingMm: 0.2,
      arc: 0,
    };
    setLayers([artLayer, textLayer]);
    setSelectedLayerId('cust-art');
    setGeneratedStyleCacheByLayer({});
    setActiveAiStyleKeyByLayer({});
    setRerolledStyleKeysByLayer({});
  }, []);

  useEffect(() => {
    seedInitialDesign();
  }, [seedInitialDesign]);

  const blankCatalog = catalog.blankCatalog?.length ? catalog.blankCatalog : FALLBACK_CATALOG.blankCatalog;
  const activeBlank = blankCatalog.find((b) => b.id === wood.shape);
  const nfcAllowed = category === 'keychain' && catalog.enableNfc && catalog.nfcStock !== 0;
  const effectiveHasNfc = nfcAllowed && hasNfc;
  const baseUnitPrice =
    activeBlank && typeof activeBlank.priceOverride === 'number'
      ? activeBlank.priceOverride
      : category === 'coaster'
        ? catalog.coasterPrice
        : catalog.keychainPrice;
  const unitPrice = baseUnitPrice + (effectiveHasNfc ? catalog.nfcAddonPrice : 0);
  const maxOrderQty = Math.max(
    1,
    Math.min(
      50,
      activeBlank && activeBlank.stock > 0 ? activeBlank.stock : 50,
      effectiveHasNfc && catalog.nfcStock > 0 ? catalog.nfcStock : 50,
    ),
  );
  const selectedBlankSoldOut = Boolean(activeBlank && activeBlank.stock === 0) || Boolean(activeBlank && !activeBlank.enabled);

  function applyWoodPreset(presetId: string) {
    const preset = WOOD_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const catBlank = blankCatalog.find((b) => b.id === presetId);
    const nextWood: WoodConfig = {
      ...wood,
      ...preset.defaultConfig,
      ...(catBlank
        ? {
            widthMm: catBlank.widthMm,
            heightMm: catBlank.heightMm,
            cornerRadiusMm: catBlank.cornerRadiusMm,
            innerCircleDiameterMm: catBlank.innerCircleDiameterMm,
            showHole: catBlank.showHole,
          }
        : {}),
    };

    const oldSpan =
      (wood.innerCircleDiameterMm ?? 0) > 0
        ? wood.innerCircleDiameterMm! * 0.72
        : Math.max(wood.widthMm, wood.heightMm) * 0.85;
    const newSpan =
      (nextWood.innerCircleDiameterMm ?? 0) > 0
        ? nextWood.innerCircleDiameterMm! * 0.72
        : Math.max(nextWood.widthMm, nextWood.heightMm) * 0.85;
    const scale = newSpan / Math.max(10, oldSpan);

    if (Math.abs(scale - 1) > 0.12 || Math.abs(wood.widthMm - nextWood.widthMm) > 2) {
      const oldCx = wood.widthMm / 2;
      const oldCy = wood.heightMm / 2;
      const newCx = nextWood.widthMm / 2;
      const newCy = nextWood.heightMm / 2;
      setLayers((prev) =>
        prev.map((layer) => {
          const dx = (layer.xMm - oldCx) * scale;
          const dy = (layer.yMm - oldCy) * scale;
          const patch = {
            xMm: Number((newCx + dx).toFixed(2)),
            yMm: Number((newCy + dy).toFixed(2)),
            widthMm: Number((layer.widthMm * scale).toFixed(2)),
            heightMm: Number((layer.heightMm * scale).toFixed(2)),
          };
          if (layer.type === 'text') {
            return { ...layer, ...patch, fontSizeMm: Number((layer.fontSizeMm * scale).toFixed(2)) };
          }
          return { ...layer, ...patch };
        }),
      );
    }

    setCategory(preset.category);
    if (preset.category === 'coaster') setHasNfc(false);
    setWood(nextWood);
  }

  function startFromLanding(targetCategory: 'keychain' | 'coaster', withNfc: boolean) {
    setAutoCycle(false);
    const enabledCategory =
      targetCategory === 'coaster' && !catalog.enableCoasters && catalog.enableKeychains
        ? 'keychain'
        : targetCategory === 'keychain' && !catalog.enableKeychains && catalog.enableCoasters
          ? 'coaster'
          : targetCategory;
    const firstAvailable =
      blankCatalog.find((b) => b.category === enabledCategory && b.enabled && b.stock !== 0) ??
      blankCatalog.find((b) => b.enabled && b.stock !== 0) ??
      blankCatalog[0];
    setCategory(firstAvailable?.category ?? enabledCategory);
    setHasNfc(
      (firstAvailable?.category ?? enabledCategory) === 'keychain' &&
        catalog.enableNfc &&
        catalog.nfcStock !== 0 &&
        withNfc,
    );
    applyWoodPreset(firstAvailable?.id ?? (enabledCategory === 'coaster' ? 'coaster-square' : 'rounded-rect'));
    setStep(1);
  }

  function prepareFreshCanvasState(withDemo = true) {
    const firstKeychain = blankCatalog.find(
      (b) => b.category === 'keychain' && b.enabled && (b.stock < 0 || b.stock > 0),
    );
    const firstFallback =
      blankCatalog.find((b) => b.enabled && (b.stock < 0 || b.stock > 0)) ?? blankCatalog[0];
    const target = firstKeychain ?? firstFallback;
    const nextCategory = target?.category ?? 'keychain';
    const defWood = createDefaultWoodConfig();
    setCategory(nextCategory);
    setHasNfc(nextCategory === 'keychain' && catalog.enableNfc && catalog.nfcStock !== 0);
    setWood(
      target
        ? {
            ...defWood,
            shape: target.id,
            widthMm: target.widthMm,
            heightMm: target.heightMm,
            cornerRadiusMm: target.cornerRadiusMm,
            innerCircleDiameterMm: target.innerCircleDiameterMm,
            showHole: target.showHole,
          }
        : defWood,
    );
    setNfcLinks([{ label: 'IG', url: '' }]);
    setQuantity(1);
    setSubmitError(null);
    if (withDemo) {
      seedInitialDesign();
    } else {
      setLayers([]);
      setSelectedLayerId(null);
      setAiHint('');
      setAiError(null);
      setGeneratedStyleCacheByLayer({});
      setActiveAiStyleKeyByLayer({});
      setRerolledStyleKeysByLayer({});
      setTextInput('');
      setQrReceivedNotice(false);
    }
  }

  function handleResetCurrentDesign() {
    setLayers([]);
    setSelectedLayerId(null);
    setAiHint('');
    setAiError(null);
    setGeneratedStyleCacheByLayer({});
    setActiveAiStyleKeyByLayer({});
    setRerolledStyleKeysByLayer({});
    setTextInput('');
    setQrReceivedNotice(false);
    setConfirmResetDesign(false);
    setResetNotice(true);
  }

  function handleStartOverAll() {
    setCartItems([]);
    setCustomerName('');
    setContact('');
    setDeliveryMethod('pickup');
    setShippingAddress('');
    setPaymentSlipDataUrl('');
    setSlipQrSession(null);
    setSlipQrReceivedNotice(false);
    lastHandledSlipUploadIdRef.current = null;
    setNotes('');
    setConfirmStartOver(false);
    setConfirmResetDesign(false);
    setResetNotice(false);
    prepareFreshCanvasState(false);
    refreshCatalog();
    setStep(1);
  }

  function resetForNewOrder() {
    setCartItems([]);
    setCustomerName('');
    setContact('');
    setDeliveryMethod('pickup');
    setShippingAddress('');
    setPaymentSlipDataUrl('');
    setSlipQrSession(null);
    setSlipQrReceivedNotice(false);
    lastHandledSlipUploadIdRef.current = null;
    setNotes('');
    setConfirmStartOver(false);
    setConfirmResetDesign(false);
    prepareFreshCanvasState(true);
    refreshCatalog();
    setStep(1);
  }

  const createQrUploadSession = useCallback(async () => {
    setQrLoading(true);
    try {
      const res = await fetch(withUrlBase('/api/upload-sessions'), { method: 'POST' });
      const data = (await res.json()) as { sessionId?: string; uploadUrl?: string };
      if (!res.ok || !data.sessionId || !data.uploadUrl) return;
      const qrDataUrl = await QRCode.toDataURL(appendLangToUrl(data.uploadUrl, lang), {
        width: 220,
        margin: 1,
        color: { dark: '#111111', light: '#FFFFFF' },
      });
      lastHandledUploadIdRef.current = null;
      setQrSession({ sessionId: data.sessionId, uploadUrl: data.uploadUrl, qrDataUrl });
    } catch {
      // ignore session create failure offline
    } finally {
      setQrLoading(false);
    }
  }, [lang]);

  const createSlipQrUploadSession = useCallback(async () => {
    setSlipQrLoading(true);
    try {
      const res = await fetch(withUrlBase('/api/upload-sessions'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ purpose: 'slip' }),
      });
      const data = (await res.json()) as { sessionId?: string; uploadUrl?: string };
      if (!res.ok || !data.sessionId || !data.uploadUrl) return;
      const qrDataUrl = await QRCode.toDataURL(appendLangToUrl(data.uploadUrl, lang), {
        width: 220,
        margin: 1,
        color: { dark: '#111111', light: '#FFFFFF' },
      });
      lastHandledSlipUploadIdRef.current = null;
      setSlipQrSession({ sessionId: data.sessionId, uploadUrl: data.uploadUrl, qrDataUrl });
    } catch {
      // ignore session create failure offline
    } finally {
      setSlipQrLoading(false);
    }
  }, [lang]);

  // Keep existing QR upload URLs synced with the active UI language
  useEffect(() => {
    if (!qrSession?.uploadUrl) return;
    let active = true;
    QRCode.toDataURL(appendLangToUrl(qrSession.uploadUrl, lang), {
      width: 220,
      margin: 1,
      color: { dark: '#111111', light: '#FFFFFF' },
    })
      .then((qrDataUrl) => {
        if (!active) return;
        setQrSession((prev) => (prev && prev.qrDataUrl !== qrDataUrl ? { ...prev, qrDataUrl } : prev));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [qrSession?.uploadUrl, lang]);

  useEffect(() => {
    if (!slipQrSession?.uploadUrl) return;
    let active = true;
    QRCode.toDataURL(appendLangToUrl(slipQrSession.uploadUrl, lang), {
      width: 220,
      margin: 1,
      color: { dark: '#111111', light: '#FFFFFF' },
    })
      .then((qrDataUrl) => {
        if (!active) return;
        setSlipQrSession((prev) => (prev && prev.qrDataUrl !== qrDataUrl ? { ...prev, qrDataUrl } : prev));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [slipQrSession?.uploadUrl, lang]);

  useEffect(() => {
    if (step === 2 && !qrSession && !qrLoading) {
      createQrUploadSession();
    }
  }, [step, qrSession, qrLoading, createQrUploadSession]);

  useEffect(() => {
    if (step === 3 && paymentStatus === 'transfer' && !slipQrSession && !slipQrLoading) {
      createSlipQrUploadSession();
    }
  }, [step, paymentStatus, slipQrSession, slipQrLoading, createSlipQrUploadSession]);

  function clearPerLayerAiCaches(layerId: string) {
    setGeneratedStyleCacheByLayer((prev) => {
      if (!(layerId in prev)) return prev;
      const next = { ...prev };
      delete next[layerId];
      return next;
    });
    setActiveAiStyleKeyByLayer((prev) => {
      if (!(layerId in prev)) return prev;
      const next = { ...prev };
      delete next[layerId];
      return next;
    });
    setRerolledStyleKeysByLayer((prev) => {
      if (!(layerId in prev)) return prev;
      const next = { ...prev };
      delete next[layerId];
      return next;
    });
  }

  function deleteLayerAndCaches(layerId: string) {
    setLayers((prev) => prev.filter((l) => l.id !== layerId));
    if (selectedLayerId === layerId) setSelectedLayerId(null);
    clearPerLayerAiCaches(layerId);
  }

  async function addOrReplaceImageLayer(options: {
    rawUrl: string;
    kind: 'artwork' | 'signature';
    mode: ImageProcessMode;
    label: string;
    targetLayerId?: string;
    replaceDemoIfOnlyArtwork?: boolean;
    originalPhotoDataUrl?: string;
    preserveBox?: boolean;
  }): Promise<string> {
    const {
      rawUrl,
      kind,
      mode,
      label,
      targetLayerId,
      replaceDemoIfOnlyArtwork = false,
      originalPhotoDataUrl,
      preserveBox = false,
    } = options;
    const opts = defaultProcessOptions(mode);
    const processed = await processImageForLaser(rawUrl, opts);
    const aspect = processed.width / Math.max(1, processed.height);

    const refSpan = (wood.innerCircleDiameterMm ?? 0) > 0 ? wood.innerCircleDiameterMm! : wood.widthMm;
    const defaultY = kind === 'signature' ? wood.heightMm * 0.72 : wood.heightMm * 0.44;
    let resolvedId = uid(kind);

    const fitBox = (maxW: number, maxH: number) => {
      let w = maxW;
      let h = w / aspect;
      if (h > maxH) {
        h = maxH;
        w = h * aspect;
      }
      return {
        widthMm: Number(w.toFixed(2)),
        heightMm: Number(h.toFixed(2)),
      };
    };

    setLayers((prev) => {
      // Case A: update a specific layer in-place
      if (targetLayerId) {
        const idx = prev.findIndex((l) => l.id === targetLayerId);
        if (idx !== -1 && prev[idx].type === 'image') {
          const existing = prev[idx] as ImageLayer;
          const maxW = kind === 'signature' ? refSpan * 0.68 : refSpan * 0.85;
          const maxH = kind === 'signature' ? wood.heightMm * 0.35 : wood.heightMm * 0.85;
          const span = Math.max(existing.widthMm, existing.heightMm, 6);
          const size = preserveBox
            ? fitBox(Math.min(span, maxW), Math.min(span, maxH))
            : fitBox(
                kind === 'signature' ? refSpan * 0.68 : refSpan * 0.64,
                kind === 'signature' ? wood.heightMm * 0.28 : wood.heightMm * 0.46,
              );
          const updated: ImageLayer = {
            ...existing,
            name: label,
            sourceDataUrl: rawUrl,
            originalPhotoDataUrl: originalPhotoDataUrl ?? existing.originalPhotoDataUrl ?? existing.sourceDataUrl,
            processedBwDataUrl: processed.bwDataUrl,
            processedAlphaDataUrl: processed.alphaDataUrl,
            widthMm: size.widthMm,
            heightMm: size.heightMm,
            processOptions: opts,
          };
          resolvedId = existing.id;
          const next = [...prev];
          next[idx] = updated;
          return next;
        }
      }

      // Case B: artwork upload / add
      if (kind === 'artwork') {
        const demoIdx = replaceDemoIfOnlyArtwork ? prev.findIndex((l) => l.id === 'cust-art') : -1;
        const nonDemoArtworks = prev.filter(
          (l) => l.type === 'image' && l.kind === 'artwork' && l.id !== 'cust-art',
        );

        if (demoIdx !== -1 && nonDemoArtworks.length === 0) {
          const size = fitBox(refSpan * 0.64, wood.heightMm * 0.46);
          const newId = uid('artwork');
          resolvedId = newId;
          const replacement: ImageLayer = {
            id: newId,
            type: 'image',
            kind: 'artwork',
            name: label,
            visible: true,
            xMm: Number((wood.widthMm / 2).toFixed(2)),
            yMm: Number(defaultY.toFixed(2)),
            widthMm: size.widthMm,
            heightMm: size.heightMm,
            rotationDeg: 0,
            sourceDataUrl: rawUrl,
            originalPhotoDataUrl: originalPhotoDataUrl ?? rawUrl,
            processedBwDataUrl: processed.bwDataUrl,
            processedAlphaDataUrl: processed.alphaDataUrl,
            processOptions: opts,
          };
          const next = [...prev];
          next[demoIdx] = replacement;
          return next;
        }

        const isFirst = nonDemoArtworks.length === 0;
        const size = isFirst
          ? fitBox(refSpan * 0.64, wood.heightMm * 0.46)
          : fitBox(refSpan * 0.46, wood.heightMm * 0.35);

        let xMm = wood.widthMm / 2;
        let yMm = defaultY;
        if (!isFirst) {
          const stepX = Math.min(refSpan * 0.16, 6);
          const stepY = Math.min(wood.heightMm * 0.12, 6);
          const offsets: Array<[number, number]> = [
            [stepX, stepY],
            [-stepX, stepY],
            [stepX, -stepY],
            [-stepX, -stepY],
          ];
          const [ox, oy] = offsets[(nonDemoArtworks.length - 1) % offsets.length];
          const padX = Math.min(wood.widthMm / 2, size.widthMm / 2 + 1.5);
          const padY = Math.min(wood.heightMm / 2, size.heightMm / 2 + 1.5);
          xMm = Math.max(padX, Math.min(wood.widthMm - padX, wood.widthMm / 2 + ox));
          yMm = Math.max(padY, Math.min(wood.heightMm - padY, defaultY + oy));
        }

        const newId = uid('artwork');
        resolvedId = newId;
        const layer: ImageLayer = {
          id: newId,
          type: 'image',
          kind: 'artwork',
          name: label,
          visible: true,
          xMm: Number(xMm.toFixed(2)),
          yMm: Number(yMm.toFixed(2)),
          widthMm: size.widthMm,
          heightMm: size.heightMm,
          rotationDeg: 0,
          sourceDataUrl: rawUrl,
          originalPhotoDataUrl: originalPhotoDataUrl ?? rawUrl,
          processedBwDataUrl: processed.bwDataUrl,
          processedAlphaDataUrl: processed.alphaDataUrl,
          processOptions: opts,
        };
        return [...prev, layer];
      }

      // Case C: signature append
      const size = fitBox(refSpan * 0.68, wood.heightMm * 0.28);
      const newId = uid('signature');
      resolvedId = newId;
      const layer: ImageLayer = {
        id: newId,
        type: 'image',
        kind: 'signature',
        name: label,
        visible: true,
        xMm: Number((wood.widthMm / 2).toFixed(2)),
        yMm: Number(defaultY.toFixed(2)),
        widthMm: size.widthMm,
        heightMm: size.heightMm,
        rotationDeg: 0,
        sourceDataUrl: rawUrl,
        originalPhotoDataUrl: originalPhotoDataUrl ?? rawUrl,
        processedBwDataUrl: processed.bwDataUrl,
        processedAlphaDataUrl: processed.alphaDataUrl,
        processOptions: opts,
      };
      return [...prev, layer];
    });

    setSelectedLayerId(resolvedId);
    return resolvedId;
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>, forSig: boolean) {
    const files = Array.from(e.target.files ?? []).filter((f) => f.type.startsWith('image/'));
    e.target.value = '';
    if (files.length === 0) return;

    if (!forSig) {
      setAiError(null);
    }
    for (const file of files) {
      const raw = await fileToDataUrl(file);
      const resized = await resizeImageForUpload(raw, 1024);
      if (forSig) {
        await addOrReplaceImageLayer({
          rawUrl: resized,
          kind: 'signature',
          mode: 'signature',
          label: copy.step2.defaultNames.signature,
        });
      } else {
        await addOrReplaceImageLayer({
          rawUrl: resized,
          kind: 'artwork',
          mode: 'sketch',
          label: copy.step2.defaultNames.artwork,
          replaceDemoIfOnlyArtwork: true,
          originalPhotoDataUrl: resized,
        });
      }
    }
  }

  async function handleReplaceArtworkFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    const targetId = replaceTargetLayerIdRef.current;
    replaceTargetLayerIdRef.current = null;
    if (!file || !targetId) return;
    const raw = await fileToDataUrl(file);
    const resized = await resizeImageForUpload(raw, 1024);
    setAiError(null);
    clearPerLayerAiCaches(targetId);
    await addOrReplaceImageLayer({
      rawUrl: resized,
      kind: 'artwork',
      mode: 'sketch',
      label: copy.step2.defaultNames.artwork,
      targetLayerId: targetId,
      originalPhotoDataUrl: resized,
      preserveBox: true,
    });
  }

  const MAX_CUSTOMER_REROLLS_PER_STYLE = 1;

  async function handleRunCustomerAi(styleId: string, forceRegenerate = false) {
    if (!activeArtworkLayer) {
      setAiError(copy.step2.aiErrNoPhoto);
      return;
    }
    if (!catalog.aiAvailable) {
      setAiError(copy.step2.aiErrNoKey);
      return;
    }
    const targetLayerId = activeArtworkLayer.id;
    const originalPhoto = activeArtworkLayer.originalPhotoDataUrl || activeArtworkLayer.sourceDataUrl;
    const cacheKey = `${styleId}::${aiHint.trim()}`;
    const cached = generatedStyleCacheByLayer[targetLayerId]?.[cacheKey];
    if (!forceRegenerate && cached) {
      setAiError(null);
      await addOrReplaceImageLayer({
        rawUrl: cached.dataUrl,
        kind: 'artwork',
        mode: 'threshold',
        label: `${copy.step2.defaultNames.cartoonPrefix} (${styleId})`,
        targetLayerId,
        originalPhotoDataUrl: originalPhoto,
        preserveBox: true,
      });
      setActiveAiStyleKeyByLayer((prev) => ({ ...prev, [targetLayerId]: cacheKey }));
      return;
    }
    const currentRerolls = rerolledStyleKeysByLayer[targetLayerId]?.[cacheKey] ?? 0;
    if (forceRegenerate && currentRerolls >= MAX_CUSTOMER_REROLLS_PER_STYLE) {
      return;
    }
    setAiLoadingStyle(styleId);
    setAiError(null);
    try {
      const res = await fetch(withUrlBase('/api/ai/convert'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageDataUrl: originalPhoto,
          styleId,
          extraHint: aiHint.trim() || undefined,
        }),
      });
      const data = (await res.json()) as { imageDataUrl?: string; modelUsed?: string; error?: string };
      if (!res.ok || !data.imageDataUrl) {
        throw new Error(data.error || copy.step2.aiErrFailed);
      }
      const resultUrl = data.imageDataUrl;
      setGeneratedStyleCacheByLayer((prev) => ({
        ...prev,
        [targetLayerId]: {
          ...(prev[targetLayerId] ?? {}),
          [cacheKey]: { dataUrl: resultUrl, modelUsed: data.modelUsed },
        },
      }));
      if (forceRegenerate) {
        setRerolledStyleKeysByLayer((prev) => ({
          ...prev,
          [targetLayerId]: {
            ...(prev[targetLayerId] ?? {}),
            [cacheKey]: ((prev[targetLayerId]?.[cacheKey] ?? 0) + 1),
          },
        }));
      }
      setActiveAiStyleKeyByLayer((prev) => ({ ...prev, [targetLayerId]: cacheKey }));
      await addOrReplaceImageLayer({
        rawUrl: resultUrl,
        kind: 'artwork',
        mode: 'threshold',
        label: `${copy.step2.defaultNames.cartoonPrefix} (${styleId})`,
        targetLayerId,
        originalPhotoDataUrl: originalPhoto,
        preserveBox: true,
      });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : copy.step2.aiErrFailed);
    } finally {
      setAiLoadingStyle(null);
    }
  }

  function handleSelectLayer(id: string | null) {
    setSelectedLayerId(id);
    if (!id) return;
    const target = layers.find((l) => l.id === id);
    if (target?.type === 'text') {
      setSelectedFont(target.fontFamily);
    }
  }

  function handleUpdateSelectedTextLayer(patch: Partial<TextLayer>) {
    if (!selectedLayer || selectedLayer.type !== 'text') return;
    setLayers((prev) =>
      prev.map((l) => {
        if (l.id !== selectedLayer.id || l.type !== 'text') return l;
        const next: TextLayer = { ...l, ...patch };
        if ('text' in patch) {
          next.name = `${copy.step2.defaultNames.textPrefix} ${next.text || copy.step2.defaultNames.emptyText}`;
        }
        return next;
      }),
    );
    if (patch.fontFamily) {
      setSelectedFont(patch.fontFamily);
    }
  }

  function handleAddText() {
    const val = textInput.trim();
    if (!val) return;
    const scaleFactor = category === 'coaster' ? 1.45 : 1;
    const layer: TextLayer = {
      id: uid('text'),
      type: 'text',
      name: `${copy.step2.defaultNames.textPrefix} ${val}`,
      visible: true,
      xMm: wood.widthMm / 2,
      yMm: Number((wood.heightMm * 0.76).toFixed(2)),
      widthMm: 18 * scaleFactor,
      heightMm: 6 * scaleFactor,
      rotationDeg: 0,
      text: val,
      fontFamily: selectedFont,
      fontSizeMm: 6.5 * scaleFactor,
      bold: false,
      letterSpacingMm: 0.2,
      arc: 0,
    };
    setLayers((prev) => [...prev, layer]);
    setSelectedLayerId(layer.id);
    setTextInput('');
  }

  function handleAddSticker(sticker: LaserSticker) {
    const size = category === 'coaster' ? 12 : 7.5;
    const layer: StickerLayer = {
      id: uid('sticker'),
      type: 'sticker',
      name: `${copy.step2.defaultNames.iconPrefix} ${getLocalizedStickerLabel(sticker.id, sticker.label, lang)}`,
      visible: true,
      xMm: wood.widthMm / 2,
      yMm: Number((wood.heightMm * 0.62).toFixed(2)),
      widthMm: size,
      heightMm: size,
      rotationDeg: 0,
      stickerId: sticker.id,
      pathData: sticker.pathData,
      strokeOnly: sticker.strokeOnly,
    };
    setLayers((prev) => [...prev, layer]);
    setSelectedLayerId(layer.id);
  }

  function renderWoodMockupDataUrl(sizePx = 560): string {
    const c = document.createElement('canvas');
    c.width = sizePx;
    c.height = sizePx;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#faf7f2';
    ctx.fillRect(0, 0, sizePx, sizePx);
    const pxPerMm = Math.min(sizePx * 0.74 / Math.max(20, wood.widthMm, wood.heightMm), 9.5);
    renderKeychainCanvas(ctx, sizePx, sizePx, {
      wood,
      layers,
      selectedLayerId: null,
      pxPerMm,
      mode: 'wood',
      showSafeGuide: false,
      showSelection: false,
      imageCache: imageCacheRef.current,
    });
    return c.toDataURL('image/png');
  }

  function renderBwPngBase64ForSvg(): string {
    const pxPerMm = 32;
    const c = document.createElement('canvas');
    c.width = Math.round(wood.widthMm * pxPerMm);
    c.height = Math.round(wood.heightMm * pxPerMm);
    const ctx = c.getContext('2d')!;
    renderKeychainCanvas(ctx, c.width, c.height, {
      wood,
      layers,
      selectedLayerId: null,
      pxPerMm,
      mode: 'export-bw',
      showSafeGuide: false,
      showSelection: false,
      imageCache: imageCacheRef.current,
    });
    return c.toDataURL('image/png');
  }

  function snapshotCurrentDesignToCartItem(): CartDesignItem {
    const mockupDataUrl = renderWoodMockupDataUrl(640);
    const thumbnailDataUrl = renderWoodMockupDataUrl(180);
    const pngBase64 = renderBwPngBase64ForSvg();

    const preset = WOOD_PRESETS.find((p) => p.id === wood.shape);
    const hasSig = layers.some((l) => l.type === 'image' && l.kind === 'signature');
    const hasArt = layers.some((l) => l.type === 'image' && l.kind === 'artwork');
    const engravedText = layers
      .filter((l): l is TextLayer => l.type === 'text')
      .map((t) => t.text)
      .join(' ')
      .trim();

    const rawImages: Array<{ role: 'main' | 'secondary' | 'signature'; label?: string; dataUrl: string }> = [];
    const seenRawUrls = new Set<string>();
    let addedFirstArtwork = false;
    for (const layer of layers) {
      if (layer.type !== 'image') continue;
      if (layer.kind === 'signature') {
        if (!layer.sourceDataUrl?.startsWith('data:image/') || seenRawUrls.has(layer.sourceDataUrl)) continue;
        seenRawUrls.add(layer.sourceDataUrl);
        rawImages.push({ role: 'signature', label: layer.name || 'signature', dataUrl: layer.sourceDataUrl });
      } else {
        const orig = layer.originalPhotoDataUrl || layer.sourceDataUrl;
        if (!orig?.startsWith('data:image/') || seenRawUrls.has(orig)) continue;
        seenRawUrls.add(orig);
        rawImages.push({
          role: addedFirstArtwork ? 'secondary' : 'main',
          label: layer.name || (addedFirstArtwork ? 'secondary' : 'main'),
          dataUrl: orig,
        });
        addedFirstArtwork = true;
      }
    }

    return {
      id: uid('cart'),
      category,
      shapeId: wood.shape,
      woodShape: activeBlank?.label || preset?.label || (category === 'coaster' ? 'ที่รองแก้วไม้' : 'พวงกุญแจไม้'),
      wood: { ...wood },
      layers: [...layers],
      hasNfc: effectiveHasNfc,
      nfcLinks: nfcLinks.map((l) => ({ ...l })),
      quantity,
      maxQty: maxOrderQty,
      unitPrice,
      styleType: hasSig ? 'ลายเซ็นลูกค้า' : hasArt ? 'การ์ตูน / รูปภาพ' : 'ข้อความ / ไอคอน',
      engravedText,
      mockupDataUrl,
      thumbnailDataUrl,
      rawImages,
      laserSvgParams: {
        pngBase64,
        widthMm: wood.widthMm,
        heightMm: wood.heightMm,
        outlineSvgPath: getWoodSvgOutlinePath(wood),
        holeCenterMm: getWoodHoleGeometry(wood),
        innerCircleMm: getWoodInnerCircleGeometry(wood),
        includeCutOutline: true,
      },
    };
  }

  async function handleAddCurrentToCartAndContinue() {
    await document.fonts.ready;
    if (layers.length > 0) {
      const snapped = snapshotCurrentDesignToCartItem();
      setCartItems((prev) => [...prev, snapped]);
    }
    prepareFreshCanvasState();
    setStep(1);
  }

  async function goToStep3() {
    await document.fonts.ready;
    setStep3MockupUrl(renderWoodMockupDataUrl(560));
    setSubmitError(null);
    setStep(3);
  }

  const activeCartDraft: CartDesignItem | null =
    layers.length > 0
      ? {
          id: '__active__',
          category,
          shapeId: wood.shape,
          woodShape: activeBlank?.label || WOOD_PRESETS.find((p) => p.id === wood.shape)?.label || 'พวงกุญแจไม้',
          wood,
          layers,
          hasNfc: effectiveHasNfc,
          nfcLinks,
          quantity,
          maxQty: maxOrderQty,
          unitPrice,
          styleType: layers.some((l) => l.type === 'image' && l.kind === 'signature')
            ? 'ลายเซ็นลูกค้า'
            : layers.some((l) => l.type === 'image' && l.kind === 'artwork')
              ? 'การ์ตูน / รูปภาพ'
              : 'ข้อความ / ไอคอน',
          engravedText: layers
            .filter((l): l is TextLayer => l.type === 'text')
            .map((t) => t.text)
            .join(' ')
            .trim(),
          mockupDataUrl: step3MockupUrl,
          thumbnailDataUrl: step3MockupUrl,
          rawImages: [],
          laserSvgParams: {
            pngBase64: '',
            widthMm: wood.widthMm,
            heightMm: wood.heightMm,
            outlineSvgPath: '',
            holeCenterMm: null,
            innerCircleMm: null,
            includeCutOutline: true,
          },
        }
      : null;

  const checkoutItems: CartDesignItem[] = activeCartDraft ? [...cartItems, activeCartDraft] : cartItems;
  const subtotalPrice = checkoutItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const activeShippingFee = catalog.enableShipping && deliveryMethod === 'shipping' ? catalog.shippingFee : 0;
  const grandTotal = subtotalPrice + activeShippingFee;

  useEffect(() => {
    if (step !== 3 || paymentStatus !== 'transfer') {
      return;
    }
    if (catalog.promptPayCustomQrDataUrl) {
      setPromptPayQrDataUrl(catalog.promptPayCustomQrDataUrl);
      return;
    }
    const payload = buildPromptPayPayload(catalog.promptPayId, grandTotal);
    if (!payload) {
      setPromptPayQrDataUrl('');
      return;
    }
    QRCode.toDataURL(payload, {
      width: 480,
      margin: 1,
      color: { dark: '#111111', light: '#FFFFFF' },
    })
      .then((url) => setPromptPayQrDataUrl(url))
      .catch(() => setPromptPayQrDataUrl(''));
  }, [step, paymentStatus, grandTotal, catalog.promptPayCustomQrDataUrl, catalog.promptPayId]);

  useEffect(() => {
    if (!expandedQrModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExpandedQrModal(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [expandedQrModal]);

  async function handleSubmitOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!customerName.trim()) {
      setSubmitError(copy.step3.errMissingName);
      return;
    }
    if (deliveryMethod === 'shipping' && !shippingAddress.trim()) {
      setSubmitError(copy.step3.errMissingAddress);
      return;
    }
    if (checkoutItems.length === 0) {
      setSubmitError(copy.step3.errEmptyCart);
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      await document.fonts.ready;

      const materializedItems = checkoutItems.map((item) => {
        if (item.id === '__active__') {
          return snapshotCurrentDesignToCartItem();
        }
        return item;
      });

      const res = await fetch(withUrlBase('/api/public/orders'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: customerName.trim(),
          contact: contact.trim(),
          deliveryMethod,
          shippingAddress: deliveryMethod === 'shipping' ? shippingAddress.trim() : '',
          paymentStatus,
          paymentSlipDataUrl: paymentSlipDataUrl || undefined,
          notes: notes.trim(),
          items: materializedItems.map((item) => {
            const cleanedNfc = item.hasNfc
              ? item.nfcLinks
                  .map((l) => ({ label: l.label.trim(), url: l.url.trim() }))
                  .filter((l) => l.url.length > 0)
              : [];
            return {
              productCategory: item.category,
              shapeId: item.shapeId,
              woodShape: item.woodShape,
              styleType: item.styleType,
              engravedText: item.engravedText,
              hasNfc: item.hasNfc,
              nfcLinks: cleanedNfc,
              nfcLink: formatNfcLinksSummary(cleanedNfc),
              quantity: item.quantity,
              thumbnailDataUrl: item.thumbnailDataUrl,
              mockupDataUrl: item.mockupDataUrl,
              designSnapshot: { wood: item.wood, layers: item.layers },
              laserSvgParams: item.laserSvgParams,
              rawImages: item.rawImages,
            };
          }),
        }),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        order?: Omit<SubmittedReceiptItem, 'mockupPreviewUrl'>;
        orders?: Array<Omit<SubmittedReceiptItem, 'mockupPreviewUrl'>>;
        grandTotal?: number;
        shippingFee?: number;
        deliveryMethod?: DeliveryMethod;
        error?: string;
      };
      const returnedOrders = data.orders?.length ? data.orders : data.order ? [data.order] : [];
      if (!res.ok || returnedOrders.length === 0) {
        throw new Error(data.error || copy.step3.errSubmitFailed);
      }

      refreshCatalog();
      setCartItems([]);
      setPaymentSlipDataUrl('');
      setSlipQrSession(null);
      setSlipQrReceivedNotice(false);
      lastHandledSlipUploadIdRef.current = null;
      setReceipt({
        queueNo: returnedOrders.map((o) => o.queueNo).join(', '),
        queueNumbers: returnedOrders.map((o) => o.queueNo),
        customerName: customerName.trim(),
        deliveryMethod: data.deliveryMethod || deliveryMethod,
        shippingFee: data.shippingFee ?? activeShippingFee,
        shippingAddress: deliveryMethod === 'shipping' ? shippingAddress.trim() : '',
        grandTotal: data.grandTotal ?? grandTotal,
        items: returnedOrders.map((o, idx) => ({
          ...o,
          shapeId: materializedItems[idx]?.shapeId,
          mockupPreviewUrl: materializedItems[idx]?.mockupDataUrl || step3MockupUrl,
        })),
      });
      setStep('success');
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : copy.step3.errSubmitFailed);
    } finally {
      setSubmitting(false);
    }
  }

  const handleIncomingMobileUploadRef = useRef<
    (data: { uploadId: string; imageDataUrl: string; kind: 'photo' | 'signature' | 'signature-draw' }) => void
  >(() => {});
  handleIncomingMobileUploadRef.current = (data) => {
    if (data.kind === 'signature-draw') {
      addOrReplaceImageLayer({
        rawUrl: data.imageDataUrl,
        kind: 'signature',
        mode: 'threshold',
        label: copy.step2.defaultNames.liveSigFromMobile,
      });
      setDesignTab('signature');
    } else if (data.kind === 'signature') {
      addOrReplaceImageLayer({
        rawUrl: data.imageDataUrl,
        kind: 'signature',
        mode: 'signature',
        label: copy.step2.defaultNames.sigFromMobile,
      });
      setDesignTab('signature');
    } else {
      setAiError(null);
      addOrReplaceImageLayer({
        rawUrl: data.imageDataUrl,
        kind: 'artwork',
        mode: 'sketch',
        label: copy.step2.defaultNames.photoFromMobile,
        replaceDemoIfOnlyArtwork: true,
        originalPhotoDataUrl: data.imageDataUrl,
      });
      setDesignTab('photo');
    }
    setQrReceivedNotice(true);
    window.setTimeout(() => {
      setQrReceivedNotice(false);
    }, 4000);
  };

  useEffect(() => {
    if (step !== 2 || !qrSession?.sessionId) return;
    const sessionId = qrSession.sessionId;
    const timer = window.setInterval(async () => {
      try {
        const res = await fetch(withUrlBase(`/api/upload-sessions/${encodeURIComponent(sessionId)}`));
        if (!res.ok) return;
        const data = (await res.json()) as {
          exists?: boolean;
          ready?: boolean;
          uploadId?: string;
          imageDataUrl?: string;
          kind?: 'photo' | 'signature' | 'signature-draw';
        };
        if (data.exists === false) {
          setQrSession(null);
          return;
        }
        if (data.ready && data.uploadId && data.imageDataUrl && data.uploadId !== lastHandledUploadIdRef.current) {
          lastHandledUploadIdRef.current = data.uploadId;
          await fetch(withUrlBase(`/api/upload-sessions/${encodeURIComponent(sessionId)}/ack`), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ uploadId: data.uploadId }),
          }).catch(() => {});
          handleIncomingMobileUploadRef.current({
            uploadId: data.uploadId,
            imageDataUrl: data.imageDataUrl,
            kind:
              data.kind === 'signature-draw'
                ? 'signature-draw'
                : data.kind === 'signature'
                  ? 'signature'
                  : 'photo',
          });
        }
      } catch {
        // ignore transient poll errors
      }
    }, 1500);
    return () => window.clearInterval(timer);
  }, [step, qrSession?.sessionId]);

  useEffect(() => {
    if (step !== 3 || paymentStatus !== 'transfer' || !slipQrSession?.sessionId) return;
    const sessionId = slipQrSession.sessionId;
    const timer = window.setInterval(async () => {
      try {
        const res = await fetch(withUrlBase(`/api/upload-sessions/${encodeURIComponent(sessionId)}`));
        if (!res.ok) return;
        const data = (await res.json()) as {
          exists?: boolean;
          ready?: boolean;
          uploadId?: string;
          imageDataUrl?: string;
        };
        if (data.exists === false) {
          setSlipQrSession(null);
          return;
        }
        if (data.ready && data.uploadId && data.imageDataUrl && data.uploadId !== lastHandledSlipUploadIdRef.current) {
          lastHandledSlipUploadIdRef.current = data.uploadId;
          await fetch(withUrlBase(`/api/upload-sessions/${encodeURIComponent(sessionId)}/ack`), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ uploadId: data.uploadId }),
          }).catch(() => {});
          setPaymentSlipDataUrl(data.imageDataUrl);
          setSlipQrReceivedNotice(true);
          window.setTimeout(() => {
            setSlipQrReceivedNotice(false);
          }, 4000);
        }
      } catch {
        // ignore transient poll errors
      }
    }, 1500);
    return () => window.clearInterval(timer);
  }, [step, paymentStatus, slipQrSession?.sessionId]);

  async function handleUpdateSelectedImageOptions(patch: Partial<ImageProcessOptions>) {
    if (!selectedLayer || selectedLayer.type !== 'image') return;
    const nextOpts: ImageProcessOptions = {
      ...selectedLayer.processOptions,
      ...patch,
    };
    const processed = await processImageForLaser(selectedLayer.sourceDataUrl, nextOpts);
    setLayers((prev) =>
      prev.map((l) =>
        l.id === selectedLayer.id && l.type === 'image'
          ? {
              ...l,
              processOptions: nextOpts,
              processedBwDataUrl: processed.bwDataUrl,
              processedAlphaDataUrl: processed.alphaDataUrl,
            }
          : l,
      ),
    );
  }

  const lineIdDisplay = (() => {
    const raw = (catalog.lineAddUrl || '').trim();
    const tilde = raw.match(/~([^/?#]+)/);
    if (tilde?.[1]) return decodeURIComponent(tilde[1]);
    return '@woodcraft.nfc';
  })();

  const renderLanguageSwitcher = (showAutoToggle: boolean) => (
    <div
      className="inline-flex items-center gap-1 rounded-full border border-stone-200/90 bg-white/95 p-1 shadow-2xs backdrop-blur-xs"
      onMouseEnter={showAutoToggle ? () => setLandingPaused(true) : undefined}
      onMouseLeave={showAutoToggle ? () => setLandingPaused(false) : undefined}
    >
      <Globe className="ml-1.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
      {CUSTOMER_LANG_ORDER.map((code) => {
        const isActive = lang === code;
        return (
          <button
            key={code}
            type="button"
            onClick={() => selectLanguage(code)}
            className={`relative overflow-hidden rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
              isActive
                ? 'bg-amber-700 text-white shadow-2xs'
                : 'text-stone-600 hover:bg-stone-100 hover:text-stone-900'
            }`}
          >
            <span>{CUSTOMER_LANG_META[code].shortLabel}</span>
            {showAutoToggle && isActive && autoCycle && !landingPaused && (
              <span
                key={`cycle-${lang}`}
                className="animate-lang-cycle-bar pointer-events-none absolute inset-x-1.5 bottom-0.5 h-[2px] rounded-full bg-amber-200"
              />
            )}
          </button>
        );
      })}
      {showAutoToggle && (
        <button
          type="button"
          onClick={() => setAutoCycle((prev) => !prev)}
          title={autoCycle ? copy.header.autoCycleOn : copy.header.autoCycleOff}
          aria-label={autoCycle ? copy.header.autoCycleOn : copy.header.autoCycleOff}
          className={`flex h-6 w-6 items-center justify-center rounded-full transition ${
            autoCycle
              ? 'bg-amber-50 text-amber-800 hover:bg-amber-100'
              : 'text-stone-400 hover:bg-stone-100 hover:text-stone-700'
          }`}
        >
          {autoCycle ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
        </button>
      )}
    </div>
  );

  const nfcTotalPrice = catalog.keychainPrice + catalog.nfcAddonPrice;
  const activeSocialPreview = copy.landing.socialPreviews[activeDemoSocial];

  return (
    <div
      className={`bg-[#FBF6EE] text-stone-900 ${
        step === 'landing'
          ? 'relative min-h-dvh lg:h-dvh lg:overflow-x-hidden lg:overflow-y-auto'
          : 'min-h-dvh'
      }`}
    >
      {/* Clean Customer Header (shown during Steps 1-3 & Success) */}
      {step !== 'landing' && (
        <header className="sticky top-0 z-30 border-b border-amber-200/70 bg-white/90 px-4 py-2 backdrop-blur-md lg:px-8">
          <div className="mx-auto flex w-full flex-wrap items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={() => setStep('landing')}
              className="flex items-center gap-2.5 text-left"
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-700 text-white shadow-xs">
                <Flame className="h-4 w-4" />
              </div>
              <div>
                <div className="text-sm font-bold text-stone-900">{catalog.shopName}</div>
                <div className="text-[11px] text-stone-500">
                  {lang === 'th' ? catalog.boothInfo : copy.landing.boothLine}
                </div>
              </div>
            </button>

            {step !== 'success' && (
              <div className="flex items-center gap-1.5 text-xs">
                {(
                  [
                    [1, copy.header.step1],
                    [2, copy.header.step2],
                    [3, copy.header.step3],
                  ] as const
                ).map(([num, label]) => (
                  <div
                    key={num}
                    className={`flex items-center gap-1 rounded-full px-3 py-1 font-semibold transition ${
                      step === num
                        ? 'bg-amber-700 text-white shadow-xs'
                        : Number(step) > num
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-stone-100 text-stone-500'
                    }`}
                  >
                    {Number(step) > num && <Check className="h-3 w-3" />}
                    <span>{label}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {renderLanguageSwitcher(false)}
              {step !== 'success' && (
                confirmStartOver ? (
                  <div className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px]">
                    <span className="font-bold text-rose-800">{copy.header.startOverConfirm}</span>
                    <button
                      type="button"
                      onClick={handleStartOverAll}
                      className="rounded-lg bg-rose-600 px-2 py-0.5 font-bold text-white hover:bg-rose-700"
                    >
                      {copy.header.confirmYes}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmStartOver(false)}
                      className="rounded-lg bg-white px-2 py-0.5 font-semibold text-stone-600 ring-1 ring-stone-200 hover:bg-stone-50"
                    >
                      {copy.header.confirmCancel}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmStartOver(true)}
                    className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-stone-600 transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{copy.header.startOverBtn}</span>
                  </button>
                )
              )}
              {step !== 'success' && cartItems.length > 0 && step !== 3 && (
                <button
                  type="button"
                  onClick={goToStep3}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-emerald-800"
                >
                  <ShoppingBag className="h-3.5 w-3.5" />
                  {copy.header.cartCount(cartItems.length)}
                </button>
              )}
              {step !== 'success' && (
                <div className="rounded-xl bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 ring-1 ring-amber-200">
                  {copy.header.totalPrefix} ฿{(step === 3 ? grandTotal : subtotalPrice).toLocaleString()}
                </div>
              )}
            </div>
          </div>
        </header>
      )}

      {/* VIEW 0: BALANCED 2-COLUMN KIOSK LANDING WITH POSTER PROMOTION */}
      {step === 'landing' && (
        <>
          {/* Subtle decorative concentric NFC arcs in top-right background */}
          <div className="pointer-events-none absolute -right-24 -top-24 hidden h-96 w-96 rounded-full border border-dashed border-[#DFCBB3]/70 lg:block" />
          <div className="pointer-events-none absolute -right-10 -top-10 hidden h-64 w-64 rounded-full border border-[#DFCBB3]/50 lg:block" />

          <main className="relative mx-auto grid min-h-dvh w-full items-center gap-5 px-5 py-3 lg:h-dvh lg:grid-cols-12 lg:gap-6 lg:px-7 lg:py-4 xl:gap-8 xl:px-10 xl:py-5">
            {/* LEFT: Brand, Language Switcher, Poster Hero, 3-Price Strip, Big CTA & LINE QR */}
            <div className="flex flex-col justify-center space-y-3 lg:col-span-6 xl:space-y-4 2xl:space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#2B1D14] text-amber-200 shadow-sm xl:h-12 xl:w-12">
                    <Flame className="h-5 w-5 xl:h-6 xl:w-6" />
                  </div>
                  <div>
                    <div className="text-sm font-extrabold text-[#2B1D14] sm:text-base xl:text-lg">
                      {catalog.shopName}
                    </div>
                    <div className="text-[11px] font-medium text-[#9E4F1B] xl:text-sm">
                      {lang === 'th' ? catalog.boothInfo : copy.landing.boothLine}
                    </div>
                  </div>
                </div>
                {renderLanguageSwitcher(true)}
              </div>

              <div
                className="min-h-[112px] sm:min-h-[120px] xl:min-h-[148px]"
                onMouseEnter={() => setLandingPaused(true)}
                onMouseLeave={() => setLandingPaused(false)}
              >
                <div key={lang} className="animate-lang-swap">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-[#9E4F1B] xl:text-xs">
                      <span>⚡</span>
                      <span>{copy.landing.nfcSpotlightPill}</span>
                    </span>
                    <span className="inline-flex items-center rounded-full border border-[#E5D3BC] bg-white px-2.5 py-0.5 text-[11px] font-bold text-[#5A4232] xl:text-xs">
                      {copy.landing.freeBackLogoPill}
                    </span>
                  </div>
                  <h1 className="mt-1.5 text-2xl font-black leading-[1.08] tracking-tight text-[#2B1D14] sm:text-3xl xl:text-[44px] 2xl:text-[52px]">
                    {copy.landing.heroTitleLead}{' '}
                    <span className="text-[#C96A2B]">{copy.landing.heroTitleAccent}</span>
                  </h1>
                  <div className="mt-1 text-sm font-extrabold text-[#4A3222] xl:text-lg 2xl:text-xl">
                    {copy.landing.heroSubHeadline}
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs leading-snug text-stone-600 xl:text-sm 2xl:text-base">
                    {copy.landing.heroSubtitle}
                  </p>
                </div>
              </div>

              {/* Compact 3-Product Price Strip */}
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-2xl border border-stone-200 bg-white px-3.5 py-2.5 shadow-2xs xl:px-4 xl:py-3.5">
                  <div
                    key={`kc-t-${lang}`}
                    className="animate-lang-swap text-[11px] font-semibold text-stone-500 xl:text-sm"
                  >
                    {copy.landing.keychainTitle}
                  </div>
                  <div className="mt-0.5 text-xl font-extrabold text-stone-900 xl:text-2xl 2xl:text-3xl">
                    ฿{catalog.keychainPrice}
                  </div>
                  <div
                    key={`kc-s-${lang}`}
                    className="animate-lang-swap text-[10px] text-stone-400 xl:text-xs"
                  >
                    {copy.landing.keychainSub}
                  </div>
                </div>
                <div className="relative rounded-2xl border-2 border-[#C96A2B] bg-amber-50/80 px-3.5 py-2.5 shadow-xs xl:px-4 xl:py-3.5">
                  <span
                    key={`nfc-b-${lang}`}
                    className="animate-lang-swap absolute -top-2.5 right-2 rounded-full bg-[#C96A2B] px-2 py-0.5 text-[9px] font-bold text-white xl:text-[10px]"
                  >
                    {copy.landing.nfcBestSeller}
                  </span>
                  <div
                    key={`nfc-t-${lang}`}
                    className="animate-lang-swap text-[11px] font-bold text-[#6E3611] xl:text-sm"
                  >
                    {copy.landing.nfcCardTitle}
                  </div>
                  <div className="mt-0.5 text-xl font-extrabold text-[#A94E18] xl:text-2xl 2xl:text-3xl">
                    ฿{nfcTotalPrice}
                  </div>
                  <div
                    key={`nfc-s-${lang}`}
                    className="animate-lang-swap text-[10px] text-[#9E4F1B] xl:text-xs"
                  >
                    {copy.landing.nfcCardSub}
                  </div>
                </div>
                <div className="rounded-2xl border border-stone-200 bg-white px-3.5 py-2.5 shadow-2xs xl:px-4 xl:py-3.5">
                  <div
                    key={`co-t-${lang}`}
                    className="animate-lang-swap text-[11px] font-semibold text-stone-500 xl:text-sm"
                  >
                    {copy.landing.coasterTitle}
                  </div>
                  <div className="mt-0.5 text-xl font-extrabold text-stone-900 xl:text-2xl 2xl:text-3xl">
                    ฿{catalog.coasterPrice}
                  </div>
                  <div
                    key={`co-s-${lang}`}
                    className="animate-lang-swap text-[10px] text-stone-400 xl:text-xs"
                  >
                    {copy.landing.coasterSub}
                  </div>
                </div>
              </div>

              {/* ONE Single Primary Tactile Button */}
              <button
                type="button"
                onClick={() => startFromLanding('keychain', true)}
                className="flex w-full items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-r from-[#C96A2B] to-[#A94E18] px-6 py-3.5 text-base font-extrabold text-white shadow-lg transition hover:from-[#D67534] hover:to-[#B8571D] active:scale-[0.99] xl:py-4 xl:text-xl 2xl:py-5"
              >
                <span key={`cta-${lang}`} className="animate-lang-swap">
                  {copy.landing.startCta}
                </span>
                <ArrowRight className="h-5 w-5 xl:h-6 xl:w-6" />
              </button>

              {/* Scannable Add LINE QR Code Card */}
              <div className="flex items-center gap-3.5 rounded-2xl border border-emerald-200 bg-white p-3 shadow-xs xl:p-4">
                <div className="flex h-[76px] w-[76px] shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-white p-1 xl:h-24 xl:w-24">
                  {lineQrDataUrl ? (
                    <img src={lineQrDataUrl} alt="QR Code Add LINE" className="h-full w-full object-contain" />
                  ) : (
                    <div className="h-full w-full rounded bg-stone-100" />
                  )}
                </div>
                <div key={`line-${lang}`} className="animate-lang-swap min-w-0 flex-1">
                  <span className="inline-flex items-center rounded-full bg-[#06C755] px-2.5 py-0.5 text-[10px] font-bold text-white xl:text-[11px]">
                    {copy.landing.lineBadge}
                  </span>
                  <div className="mt-1 text-sm font-bold text-stone-900 xl:text-base">
                    {copy.landing.lineTitle(lineIdDisplay)}
                  </div>
                  <p className="mt-0.5 text-xs text-stone-500 xl:text-sm">{copy.landing.lineSub}</p>
                </div>
              </div>
            </div>

            {/* RIGHT: Full-Height 3-Card Photo Bento + Compact Floating Live NFC Profile Card */}
            <div
              className="grid gap-3 sm:grid-cols-2 lg:col-span-6 lg:h-[calc(100dvh-2rem)] lg:grid-rows-12 xl:h-[calc(100dvh-2.5rem)] xl:gap-4"
              onMouseEnter={() => setLandingPaused(true)}
              onMouseLeave={() => setLandingPaused(false)}
            >
              {/* Top Hero Bento Card: NFC Tap Photo + Floating Live Tap & Pop Card */}
              <div className="relative min-h-[240px] overflow-hidden rounded-3xl border border-[#DFCBB3] bg-[#1B120C] shadow-md sm:col-span-2 lg:row-span-7 lg:min-h-0">
                <img
                  src={withUrlBase('/promo/nfc-keychain-tap.jpg')}
                  alt={copy.landing.step1Title}
                  className="absolute inset-0 h-full w-full object-cover opacity-90"
                />
                <div className="absolute inset-0 bg-gradient-to-r from-[#18100B]/75 via-[#18100B]/25 to-[#18100B]/85" />
                <div className="absolute inset-0 bg-gradient-to-t from-[#18100B]/85 via-transparent to-[#18100B]/35" />

                {/* Left Side: Pulsing NFC Wave Pill + Caption */}
                <div className="relative z-10 flex h-full flex-col justify-between p-4 sm:pr-[244px] xl:p-5 xl:pr-[295px] 2xl:pr-[325px]">
                  <div className="flex items-center gap-2">
                    <div className="relative flex h-8 w-8 shrink-0 items-center justify-center">
                      <span className="animate-nfc-ripple absolute inset-0 rounded-full border-2 border-amber-300/75" />
                      <span className="animate-nfc-ripple-delayed absolute inset-0 rounded-full border border-amber-200/50" />
                      <span className="relative flex h-6 w-6 items-center justify-center rounded-full bg-[#C96A2B] text-white shadow-sm">
                        <Wifi className="h-3.5 w-3.5" />
                      </span>
                    </div>
                    <span
                      key={`pop-${lang}`}
                      className="animate-lang-swap rounded-full bg-[#C96A2B] px-2.5 py-1 text-[11px] font-extrabold text-white shadow-sm xl:text-xs"
                    >
                      ⚡ {copy.landing.popIn1s}
                    </span>
                  </div>

                  <div key={`s1-${lang}`} className="animate-lang-swap max-w-xs text-white xl:max-w-sm">
                    <div className="text-sm font-extrabold text-amber-100 sm:text-base xl:text-lg">
                      {copy.landing.step1Title}
                    </div>
                    <div className="mt-0.5 text-[11px] font-medium text-stone-200 xl:text-xs">
                      {copy.landing.step1Sub}
                    </div>
                  </div>
                </div>

                {/* Right Side: Sleek Compact Floating NFC Profile Card (content-sized, zero clipping) */}
                <div className="absolute bottom-2.5 right-2.5 top-2.5 z-10 hidden w-[216px] flex-col justify-center sm:flex xl:right-3.5 xl:w-[265px] 2xl:w-[295px]">
                  <div className="overflow-hidden rounded-2xl border border-white/25 bg-white/95 p-2.5 shadow-2xl backdrop-blur-md xl:p-3">
                    <div className="flex items-center justify-between gap-1.5 rounded-xl bg-[#2B1D14] px-2 py-1 text-white">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <Wifi className="h-3 w-3 shrink-0 text-amber-300" />
                        <span className="truncate text-[9px] font-bold">{copy.landing.phoneNotifTitle}</span>
                      </div>
                      <span className="shrink-0 rounded-full bg-[#C96A2B] px-1.5 py-0.5 text-[8px] font-extrabold text-white">
                        {copy.landing.phoneNotifBadge}
                      </span>
                    </div>

                    <div className="mt-1.5 flex items-center gap-2 px-0.5">
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-amber-200 bg-[#FBE8D3]">
                        <svg viewBox="0 0 40 40" className="h-5 w-5">
                          <circle cx="20" cy="21" r="10" fill="#FFD9C0" />
                          <path d="M10 19c0-7 5-12 10-12s10 5 10 12c-2-4-5-6-10-6s-8 2-10 6z" fill="#3B2417" />
                          <circle cx="16.5" cy="21" r="1.3" fill="#2B1D14" />
                          <circle cx="23.5" cy="21" r="1.3" fill="#2B1D14" />
                          <path d="M17.5 24.5c1.5 1.5 3.5 1.5 5 0" stroke="#2B1D14" strokeWidth="1.4" fill="none" strokeLinecap="round" />
                        </svg>
                      </div>
                      <div className="min-w-0">
                        <div
                          key={`fpn-${lang}`}
                          className="animate-lang-swap truncate text-[10.5px] font-extrabold text-stone-900"
                        >
                          {copy.landing.phoneProfileName}
                        </div>
                        <div className="truncate font-mono text-[8px] text-stone-500">woodcraft.nfc/pim</div>
                      </div>
                    </div>

                    <div className="mt-1.5 space-y-1">
                      {(
                        [
                          { id: 'facebook', label: 'Facebook', badge: 'f', color: 'bg-[#1877F2]' },
                          { id: 'instagram', label: 'Instagram', badge: 'IG', color: 'bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF]' },
                          { id: 'tiktok', label: 'TikTok', badge: '♪', color: 'bg-stone-900' },
                          { id: 'spotify', label: 'Spotify', badge: '♫', color: 'bg-[#1DB954]' },
                        ] as const
                      ).map((item) => {
                        const isSelected = activeDemoSocial === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setActiveDemoSocial(item.id)}
                            className={`flex w-full items-center justify-between rounded-lg border px-2 py-0.5 text-left transition ${
                              isSelected
                                ? 'border-[#1877F2] bg-sky-50 ring-1 ring-[#1877F2]/30'
                                : 'border-stone-200 bg-white hover:bg-stone-50'
                            }`}
                          >
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`flex h-4 w-4 items-center justify-center rounded text-[9px] font-black text-white ${item.color}`}
                              >
                                {item.badge}
                              </span>
                              <span className="text-[10px] font-bold text-stone-900">{item.label}</span>
                            </div>
                            {isSelected ? (
                              <span className="rounded-full bg-[#1877F2] px-1.5 py-0.5 text-[7.5px] font-extrabold text-white">
                                {copy.landing.phoneTapPill}
                              </span>
                            ) : (
                              <span className="text-[9.5px] text-stone-400">↗</span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <div
                      key={`fprev-${lang}-${activeDemoSocial}`}
                      className="animate-lang-swap mt-1.5 flex items-center justify-between gap-1 rounded-lg border border-sky-200 bg-sky-50/90 px-2 py-1"
                    >
                      <span className="truncate text-[9px] font-bold text-sky-950">
                        {activeSocialPreview.title}
                      </span>
                      <span className="shrink-0 rounded bg-sky-600 px-1.5 py-0.5 text-[7.5px] font-bold text-white">
                        {activeSocialPreview.cta}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Bottom-Left Bento Card: Real Cartoon & Signature Keychains */}
              <div className="relative min-h-[140px] overflow-hidden rounded-2xl border border-amber-200/80 bg-white shadow-xs lg:row-span-5 lg:min-h-0">
                <img
                  src={withUrlBase('/promo/hero-keychains.jpg')}
                  alt={copy.landing.showcaseKeychainLabel}
                  className="h-full w-full object-cover"
                />
                <span
                  key={`b1t-${lang}`}
                  className="animate-lang-swap absolute right-2.5 top-2.5 rounded-full bg-[#2B1D14]/85 px-2.5 py-0.5 text-[10px] font-bold text-amber-200 backdrop-blur-xs"
                >
                  {copy.landing.freeBackBadgeShort}
                </span>
                <span
                  key={`b1b-${lang}`}
                  className="animate-lang-swap absolute bottom-2.5 left-2.5 rounded-full bg-white/95 px-3 py-1 text-[11px] font-bold text-stone-900 shadow-xs backdrop-blur-xs"
                >
                  {copy.landing.showcaseKeychainLabel}
                </span>
              </div>

              {/* Bottom-Right Bento Card: Recessed Wood Coaster */}
              <div className="relative min-h-[140px] overflow-hidden rounded-2xl border border-amber-200/80 bg-white shadow-xs lg:row-span-5 lg:min-h-0">
                <img
                  src={withUrlBase('/promo/product-coaster-square.jpg')}
                  alt={copy.landing.showcaseCoasterLabel}
                  className="h-full w-full object-cover"
                />
                <span
                  key={`b2t-${lang}`}
                  className="animate-lang-swap absolute right-2.5 top-2.5 rounded-full bg-[#C96A2B]/90 px-2.5 py-0.5 text-[10px] font-bold text-white backdrop-blur-xs"
                >
                  {copy.landing.readyBadgeShort}
                </span>
                <span
                  key={`b2b-${lang}`}
                  className="animate-lang-swap absolute bottom-2.5 left-2.5 rounded-full bg-white/95 px-3 py-1 text-[11px] font-bold text-stone-900 shadow-xs backdrop-blur-xs"
                >
                  {copy.landing.showcaseCoasterLabel}
                </span>
              </div>
            </div>
          </main>
        </>
      )}

      {/* STEP 1: CHOOSE PRODUCT & WOOD BLANK */}
      {step === 1 && (
        <main className="mx-auto w-full space-y-4 px-5 py-5 lg:px-8 lg:py-6">
          <div>
            <h1 className="text-2xl font-bold text-stone-900">{copy.step1.title}</h1>
            <p className="text-sm text-stone-500">{copy.step1.subtitle}</p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {catalog.enableKeychains && (
              <button
                type="button"
                onClick={() => {
                  const firstKc = blankCatalog.find((b) => b.category === 'keychain' && b.enabled && b.stock !== 0)
                    ?? blankCatalog.find((b) => b.category === 'keychain' && b.enabled);
                  applyWoodPreset(firstKc?.id || 'rounded-rect');
                }}
                className={`rounded-2xl border-2 p-4 text-left transition ${
                  category === 'keychain'
                    ? 'border-amber-700 bg-amber-50 shadow-xs'
                    : 'border-stone-200 bg-white hover:bg-stone-50'
                }`}
              >
                <div className="text-sm font-bold text-stone-900">
                  {getLocalizedCategoryLabel('keychain', catalog.keychainLabel, lang)}
                </div>
                <div className="mt-1 text-xs text-stone-500">{copy.step1.startingFrom(catalog.keychainPrice)}</div>
              </button>
            )}
            {catalog.enableCoasters && (
              <button
                type="button"
                onClick={() => {
                  const firstCoaster = blankCatalog.find((b) => b.category === 'coaster' && b.enabled && b.stock !== 0)
                    ?? blankCatalog.find((b) => b.category === 'coaster' && b.enabled);
                  applyWoodPreset(firstCoaster?.id || 'coaster-square');
                }}
                className={`rounded-2xl border-2 p-4 text-left transition ${
                  category === 'coaster'
                    ? 'border-amber-700 bg-amber-50 shadow-xs'
                    : 'border-stone-200 bg-white hover:bg-stone-50'
                }`}
              >
                <div className="text-sm font-bold text-stone-900">
                  {getLocalizedCategoryLabel('coaster', catalog.coasterLabel, lang)}
                </div>
                <div className="mt-1 text-xs text-stone-500">฿{catalog.coasterPrice}</div>
              </button>
            )}
          </div>

          {/* Presets Grid from Admin blankCatalog */}
          <div className="rounded-2xl border border-stone-200 bg-white p-4">
            <h2 className="mb-3 text-sm font-bold text-stone-800">{copy.step1.shapesHeading}</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {blankCatalog
                .filter((b) => b.category === category && b.enabled)
                .map((blank) => {
                  const preset = WOOD_PRESETS.find((p) => p.id === blank.id);
                  const active = wood.shape === blank.id;
                  const soldOut = blank.stock === 0;
                  const shapePrice =
                    typeof blank.priceOverride === 'number'
                      ? blank.priceOverride
                      : blank.category === 'coaster'
                        ? catalog.coasterPrice
                        : catalog.keychainPrice;
                  const sizeText =
                    blank.category === 'coaster' && blank.innerCircleDiameterMm > 0
                      ? `${(blank.widthMm / 10).toFixed(1)}×${(blank.heightMm / 10).toFixed(1)} ${copy.step1.cmUnit} • ${copy.step1.recessLabel} ${(blank.innerCircleDiameterMm / 10).toFixed(1)} ${copy.step1.cmUnit}`
                      : `${(blank.widthMm / 10).toFixed(1)}×${(blank.heightMm / 10).toFixed(1)} ${copy.step1.cmUnit}`;
                  const displayLabel = getLocalizedBlankLabel(blank.id, blank.label, lang);
                  const displaySub = preset?.subtitle
                    ? getLocalizedPresetSubtitle(blank.id, preset.subtitle, lang)
                    : '';

                  return (
                    <button
                      key={blank.id}
                      type="button"
                      disabled={soldOut}
                      onClick={() => applyWoodPreset(blank.id)}
                      className={`flex items-center justify-between gap-2 rounded-xl border-2 px-4 py-3 text-left transition ${
                        soldOut
                          ? 'cursor-not-allowed border-stone-200 bg-stone-100 opacity-60'
                          : active
                            ? 'border-amber-600 bg-amber-50 text-amber-950'
                            : 'border-stone-200 bg-white hover:bg-stone-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-bold">{displayLabel}</span>
                          {soldOut ? (
                            <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                              {copy.step1.soldOut}
                            </span>
                          ) : blank.stock > 0 ? (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                blank.stock <= 5
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              {copy.step1.remaining(blank.stock)}
                            </span>
                          ) : (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                              {copy.step1.readyToMake}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-xs text-stone-500">
                          {sizeText} • ฿{shapePrice}
                          {displaySub ? ` (${displaySub})` : ''}
                        </div>
                      </div>
                      {active && !soldOut && <CheckCircle2 className="h-5 w-5 shrink-0 text-amber-700" />}
                    </button>
                  );
                })}
            </div>
          </div>

          {/* NFC Add-on (Keychain only) */}
          {category === 'keychain' && catalog.enableNfc && (
            <label
              className={`flex items-center justify-between gap-4 rounded-2xl border-2 p-4 ${
                catalog.nfcStock === 0
                  ? 'cursor-not-allowed border-stone-200 bg-stone-100 opacity-65'
                  : 'cursor-pointer border-sky-200 bg-sky-50/70'
              }`}
            >
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-600 text-white">
                  <Wifi className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-sky-950">
                    <span>{copy.step1.nfcAddonTitle(catalog.nfcAddonPrice)}</span>
                    {catalog.nfcStock === 0 ? (
                      <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                        {copy.step1.nfcSoldOut}
                      </span>
                    ) : catalog.nfcStock > 0 ? (
                      <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-800">
                        {copy.step1.nfcRemaining(catalog.nfcStock)}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-xs text-sky-800">{copy.step1.nfcDesc}</p>
                </div>
              </div>
              <input
                type="checkbox"
                disabled={catalog.nfcStock === 0}
                checked={effectiveHasNfc}
                onChange={(e) => setHasNfc(e.target.checked)}
                className="h-5 w-5 accent-sky-600"
              />
            </label>
          )}

          {/* Bottom Nav */}
          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => setStep('landing')}
              className="flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
            >
              <ArrowLeft className="h-4 w-4" />
              {copy.step1.backHome}
            </button>
            <button
              type="button"
              disabled={selectedBlankSoldOut}
              onClick={() => setStep(2)}
              className="flex items-center gap-2 rounded-xl bg-amber-700 px-6 py-3 text-sm font-bold text-white shadow-sm hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {selectedBlankSoldOut ? copy.step1.nextSoldOut : copy.step1.nextBtn(unitPrice)}
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </main>
      )}

      {/* STEP 2: GUIDED CUSTOMIZER */}
      {step === 2 && (
        <div className="mx-auto flex w-full flex-col gap-3 px-3 py-3 lg:h-[calc(100dvh-58px)] lg:flex-row lg:overflow-hidden lg:px-5">
          {/* Interactive Preview Canvas */}
          <div className="flex min-h-[360px] flex-1 flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs lg:min-h-0">
            <KeychainCanvas
              wood={wood}
              layers={layers}
              selectedLayerId={selectedLayerId}
              viewMode="wood"
              imageCache={imageCacheRef.current}
              renderTick={renderTick}
              lang={lang}
              onSelectLayer={handleSelectLayer}
              onUpdateLayer={(id, patch) =>
                setLayers((prev) => prev.map((l) => (l.id === id ? ({ ...l, ...patch } as Layer) : l)))
              }
              onDeleteLayer={deleteLayerAndCaches}
            />
          </div>

          {/* Simplified Customer Toolbox */}
          <aside className="flex min-h-0 w-full shrink-0 flex-col rounded-2xl border border-stone-200 bg-white shadow-xs lg:w-[390px] xl:w-[430px]">
            <div className="grid grid-cols-3 border-b border-stone-200 bg-stone-50 p-1">
              {(
                [
                  ['photo', copy.step2.tabPhoto, <ImagePlus className="h-4 w-4" />],
                  ['signature', copy.step2.tabSignature, <PenTool className="h-4 w-4" />],
                  ['text', copy.step2.tabText, <Type className="h-4 w-4" />],
                ] as const
              ).map(([id, label, icon]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setDesignTab(id)}
                  className={`flex flex-col items-center gap-1 rounded-lg py-2 text-[11px] font-semibold transition ${
                    designTab === id ? 'bg-white text-amber-800 shadow-xs' : 'text-stone-500 hover:text-stone-900'
                  }`}
                >
                  {icon}
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
              {/* QR Phone-to-Kiosk Photo Drop Card */}
              <div className="rounded-2xl border border-emerald-200 bg-gradient-to-br from-emerald-50/90 to-white p-3">
                <div className="flex items-start gap-3">
                  <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-white p-1">
                    {qrLoading ? (
                      <Loader2 className="h-5 w-5 animate-spin text-emerald-700" />
                    ) : qrSession?.qrDataUrl ? (
                      <img src={qrSession.qrDataUrl} alt={copy.step2.qrBadge} className="h-full w-full object-contain" />
                    ) : (
                      <QrCode className="h-7 w-7 text-stone-400" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-700 px-2 py-0.5 text-[10px] font-bold text-white">
                        <Smartphone className="h-3 w-3" />
                        {copy.step2.qrBadge}
                      </span>
                      <button
                        type="button"
                        onClick={createQrUploadSession}
                        className="flex items-center gap-1 text-[10px] font-semibold text-emerald-800 hover:underline"
                        title={copy.step2.qrNewTitle}
                      >
                        <RefreshCw className="h-3 w-3" />
                        {copy.step2.qrNewBtn}
                      </button>
                    </div>
                    <p className="mt-1 text-[11px] font-semibold leading-snug text-stone-800">{copy.step2.qrHint}</p>
                    {qrReceivedNotice && (
                      <div className="mt-1.5 inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                        <Check className="h-3 w-3" />
                        {copy.step2.qrReceived}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {designTab === 'photo' && (
                <>
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-amber-400 bg-amber-50/50 py-3.5 text-xs font-bold text-amber-900 hover:bg-amber-50"
                  >
                    <Upload className="h-4 w-4" />
                    {hasRealArtwork ? copy.step2.addMorePhotoBtn : copy.step2.uploadPhotoBtn}
                  </button>
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => handlePhotoUpload(e, false)}
                  />
                  <input
                    ref={replacePhotoInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleReplaceArtworkFile}
                  />

                  {artworkLayers.length > 0 && (
                    <div className="space-y-2 rounded-xl border border-stone-200 bg-stone-50/80 p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-stone-800">
                          {copy.step2.photoListHeading(artworkLayers.length)}
                        </span>
                        <span className="text-[10px] text-stone-500">{copy.step2.photoSelectHint}</span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {artworkLayers.map((layer, idx) => {
                          const isSel = layer.id === activeArtworkLayer?.id;
                          const thumbUrl = layer.originalPhotoDataUrl || layer.sourceDataUrl;
                          return (
                            <div
                              key={layer.id}
                              onClick={() => handleSelectLayer(layer.id)}
                              className={`flex cursor-pointer items-center gap-2 rounded-lg border p-1.5 transition ${
                                isSel
                                  ? 'border-amber-500 bg-amber-50 ring-1 ring-amber-300'
                                  : 'border-stone-200 bg-white hover:bg-stone-50'
                              }`}
                            >
                              <img
                                src={thumbUrl}
                                alt={getLocalizedLayerDisplayName(layer, lang)}
                                className="h-10 w-10 shrink-0 rounded-md border border-stone-200 bg-white object-cover"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-[10px] font-bold text-stone-800">
                                  {copy.step2.photoIndexBadge(idx + 1)}
                                </div>
                                <div className="mt-1 flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      replaceTargetLayerIdRef.current = layer.id;
                                      replacePhotoInputRef.current?.click();
                                    }}
                                    className="rounded border border-stone-200 bg-white px-1.5 py-0.5 text-[9px] font-semibold text-stone-600 hover:border-amber-500 hover:text-amber-800"
                                  >
                                    {copy.step2.replacePhotoBtn}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => deleteLayerAndCaches(layer.id)}
                                    title={copy.step2.deleteLayerBtn}
                                    className="rounded p-0.5 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {catalog.enableCustomerAi !== false && (
                    <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/50 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="flex items-center gap-1 font-bold text-stone-900">
                          <Sparkles className="h-3.5 w-3.5 text-amber-700" />
                          {copy.step2.aiTitle}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {artworkLayers.length > 1 && activeArtworkIndex !== -1 && (
                            <span className="rounded-full bg-amber-200/80 px-2 py-0.5 text-[10px] font-bold text-amber-950">
                              {copy.step2.applyingToPhoto(activeArtworkIndex + 1)}
                            </span>
                          )}
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              catalog.aiAvailable
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-900'
                            }`}
                          >
                            {catalog.aiAvailable ? copy.step2.aiReady : copy.step2.aiNotConfigured}
                          </span>
                        </div>
                      </div>

                      <input
                        type="text"
                        value={aiHint}
                        onChange={(e) => setAiHint(e.target.value)}
                        placeholder={copy.step2.aiHintPlaceholder}
                        className="w-full rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-[11px] outline-none focus:border-amber-600"
                      />

                      {Object.keys(activeGeneratedStyleCache).length > 0 && (
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800">
                          {copy.step2.aiCachedNotice}
                        </div>
                      )}

                      <div className="space-y-1.5">
                        {catalog.styles.map((rawStyle) => {
                          const s = getLocalizedStyle(rawStyle, lang);
                          const styleCacheKey = `${s.id}::${aiHint.trim()}`;
                          const isCached = Boolean(activeGeneratedStyleCache[styleCacheKey]);
                          const isActive = activeAiStyleKey === styleCacheKey && isCached;
                          const isLoading = aiLoadingStyle === s.id;
                          const rerollsRemaining = Math.max(
                            0,
                            MAX_CUSTOMER_REROLLS_PER_STYLE - (activeRerolledStyleKeys[styleCacheKey] ?? 0),
                          );
                          return (
                            <div
                              key={s.id}
                              className={`overflow-hidden rounded-xl border transition ${
                                isActive
                                  ? 'border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-300'
                                  : isCached
                                    ? 'border-emerald-200 bg-emerald-50/25'
                                    : 'border-stone-200 bg-white'
                              }`}
                            >
                              <button
                                type="button"
                                disabled={Boolean(aiLoadingStyle)}
                                onClick={() => handleRunCustomerAi(s.id)}
                                className="flex w-full items-center justify-between px-3 py-2 text-left transition hover:bg-amber-50/40 disabled:opacity-50"
                              >
                                <div className="min-w-0 pr-2">
                                  <div className="font-bold text-stone-900">{s.name}</div>
                                  <div className="text-[11px] text-stone-500">{s.description}</div>
                                </div>
                                {isLoading ? (
                                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-amber-700" />
                                ) : isActive ? (
                                  <span className="shrink-0 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                                    {copy.step2.aiActivePill}
                                  </span>
                                ) : isCached ? (
                                  <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                                    {copy.step2.aiCachedPill}
                                  </span>
                                ) : (
                                  <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                                    {s.badge}
                                  </span>
                                )}
                              </button>
                              {isCached && !isLoading && (
                                <div className="flex items-center justify-between border-t border-emerald-100 bg-white/75 px-3 py-1.5">
                                  <span className="text-[10px] text-emerald-700">
                                    {rerollsRemaining > 0 ? copy.step2.aiRerollReady : copy.step2.aiRerollDone}
                                  </span>
                                  {rerollsRemaining > 0 && (
                                    <button
                                      type="button"
                                      disabled={Boolean(aiLoadingStyle)}
                                      onClick={() => handleRunCustomerAi(s.id, true)}
                                      className="inline-flex items-center gap-1 rounded-md border border-stone-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-stone-700 hover:border-amber-500 hover:text-amber-800 disabled:opacity-50"
                                    >
                                      <RotateCcw className="h-2.5 w-2.5" />
                                      {copy.step2.aiRerollBtn(rerollsRemaining)}
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                      {aiError && <p className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">{aiError}</p>}
                    </div>
                  )}

                  <div className="space-y-2 rounded-xl bg-stone-50 p-3">
                    <div className="font-bold text-stone-700">{copy.step2.instantTitle}</div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          ['sketch', copy.step2.instantModes.sketch],
                          ['threshold', copy.step2.instantModes.threshold],
                          ['stamp', copy.step2.instantModes.stamp],
                        ] as const
                      ).map(([mode, label]) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => {
                            if (!activeArtworkLayer) return;
                            const targetLayerId = activeArtworkLayer.id;
                            const originalPhoto =
                              activeArtworkLayer.originalPhotoDataUrl || activeArtworkLayer.sourceDataUrl;
                            setActiveAiStyleKeyByLayer((prev) => ({ ...prev, [targetLayerId]: null }));
                            addOrReplaceImageLayer({
                              rawUrl: originalPhoto,
                              kind: 'artwork',
                              mode,
                              label,
                              targetLayerId,
                              originalPhotoDataUrl: originalPhoto,
                              preserveBox: true,
                            });
                          }}
                          className="rounded-lg border border-stone-200 bg-white py-2 text-[11px] font-semibold text-stone-700 hover:border-amber-500"
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {designTab === 'signature' && (
                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={() => setShowSignaturePad(true)}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-700 py-3 text-xs font-bold text-white hover:bg-amber-800"
                  >
                    <PenTool className="h-4 w-4" />
                    {copy.step2.openSigPadBtn}
                  </button>
                  <button
                    type="button"
                    onClick={() => sigInputRef.current?.click()}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white py-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                  >
                    <Upload className="h-4 w-4" />
                    {copy.step2.uploadSigBtn}
                  </button>
                  <input
                    ref={sigInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handlePhotoUpload(e, true)}
                  />
                </div>
              )}

              {designTab === 'text' && (
                <div className="space-y-4">
                  <div>
                    <label className="font-bold text-stone-800">{copy.step2.addTextLabel}</label>
                    <div className="mt-1.5 flex gap-2">
                      <input
                        type="text"
                        value={textInput}
                        onChange={(e) => setTextInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleAddText();
                        }}
                        placeholder={copy.step2.textPlaceholder}
                        className="flex-1 rounded-xl border border-stone-300 px-3 py-2 outline-none focus:border-amber-600"
                      />
                      <button
                        type="button"
                        onClick={handleAddText}
                        className="flex items-center gap-1 rounded-xl bg-amber-700 px-3.5 font-bold text-white hover:bg-amber-800"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {copy.step2.addBtn}
                      </button>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-1">
                      <label className="font-bold text-stone-800">{copy.step2.fontLabel}</label>
                      {selectedLayer?.type === 'text' && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                          {copy.step2.fontQuickTip}
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 grid max-h-36 grid-cols-2 gap-1.5 overflow-y-auto">
                      {FONT_OPTIONS.map((f) => {
                        const activeFont =
                          selectedLayer?.type === 'text' ? selectedLayer.fontFamily : selectedFont;
                        const locFont = getLocalizedFontOption(f, lang);
                        return (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => {
                              setSelectedFont(f.fontFamily);
                              if (selectedLayer?.type === 'text') {
                                handleUpdateSelectedTextLayer({ fontFamily: f.fontFamily });
                              }
                            }}
                            className={`rounded-lg border p-2 text-left transition ${
                              activeFont === f.fontFamily
                                ? 'border-amber-600 bg-amber-50 ring-1 ring-amber-400'
                                : 'border-stone-200 hover:bg-stone-50'
                            }`}
                          >
                            <div className="truncate text-[10px] text-stone-500">{locFont.label}</div>
                            <div className="truncate text-sm" style={{ fontFamily: `"${f.fontFamily}", sans-serif` }}>
                              {locFont.sample}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="flex items-center gap-1 font-bold text-stone-800">
                      <Smile className="h-3.5 w-3.5 text-amber-600" />
                      {copy.step2.stickerLabel}
                    </label>
                    <div className="mt-1.5 grid grid-cols-5 gap-1.5">
                      {LASER_STICKERS.slice(0, 15).map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          title={getLocalizedStickerLabel(st.id, st.label, lang)}
                          onClick={() => handleAddSticker(st)}
                          className="flex items-center justify-center rounded-lg border border-stone-200 p-2 hover:border-amber-500 hover:bg-amber-50"
                        >
                          <svg viewBox="0 0 24 24" className="h-5 w-5">
                            <path
                              d={st.pathData}
                              fill={st.strokeOnly ? 'none' : 'currentColor'}
                              stroke={st.strokeOnly ? 'currentColor' : 'none'}
                              strokeWidth={1.9}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Active Selected Layer Quick Controls */}
              {selectedLayer && (
                <div className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-amber-950">
                      {copy.step2.selectedPrefix} {getLocalizedLayerDisplayName(selectedLayer, lang)}
                    </span>
                    <button
                      type="button"
                      onClick={() => deleteLayerAndCaches(selectedLayer.id)}
                      className="flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:underline"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {copy.step2.deleteLayerBtn}
                    </button>
                  </div>
                  {selectedLayer.type === 'text' && (
                    <div className="space-y-2.5 border-t border-amber-200/80 pt-2">
                      <div>
                        <label className="text-[10px] font-semibold text-stone-600">
                          {copy.step2.textOnWoodLabel}
                        </label>
                        <input
                          type="text"
                          value={selectedLayer.text}
                          onChange={(e) => handleUpdateSelectedTextLayer({ text: e.target.value })}
                          className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-amber-600"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between text-[10px] font-semibold text-stone-600">
                          <span>{copy.step2.changeFontLabel}</span>
                          <select
                            value={selectedLayer.fontFamily}
                            onChange={(e) => handleUpdateSelectedTextLayer({ fontFamily: e.target.value })}
                            className="max-w-44 rounded-lg border border-stone-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-stone-800 outline-none focus:border-amber-600"
                          >
                            {FONT_OPTIONS.map((f) => {
                              const locFont = getLocalizedFontOption(f, lang);
                              return (
                                <option key={f.id} value={f.fontFamily}>
                                  {locFont.label}
                                </option>
                              );
                            })}
                          </select>
                        </div>
                        <div className="mt-1.5 flex gap-1.5 overflow-x-auto pb-1">
                          {FONT_OPTIONS.map((f) => {
                            const locFont = getLocalizedFontOption(f, lang);
                            return (
                              <button
                                key={f.id}
                                type="button"
                                onClick={() => handleUpdateSelectedTextLayer({ fontFamily: f.fontFamily })}
                                className={`shrink-0 rounded-lg border px-2.5 py-1 text-left transition ${
                                  selectedLayer.fontFamily === f.fontFamily
                                    ? 'border-amber-600 bg-white font-bold text-amber-950 ring-1 ring-amber-400'
                                    : 'border-stone-200 bg-white/70 text-stone-700 hover:bg-white'
                                }`}
                              >
                                <div className="text-[9px] text-stone-500">{locFont.shortLabel}</div>
                                <div className="text-xs" style={{ fontFamily: `"${f.fontFamily}", sans-serif` }}>
                                  {selectedLayer.text || locFont.sample}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <div className="flex justify-between text-[10px] text-stone-600">
                            <span>{copy.step2.textSizeLabel}</span>
                            <span className="font-mono font-bold">{selectedLayer.fontSizeMm.toFixed(1)} mm</span>
                          </div>
                          <input
                            type="range"
                            min={2.5}
                            max={18}
                            step={0.5}
                            value={selectedLayer.fontSizeMm}
                            onChange={(e) => handleUpdateSelectedTextLayer({ fontSizeMm: Number(e.target.value) })}
                            className="w-full accent-amber-700"
                          />
                        </div>
                        <div>
                          <div className="flex justify-between text-[10px] text-stone-600">
                            <span>{copy.step2.textCurveLabel}</span>
                            <span className="font-mono font-bold">
                              {selectedLayer.arc === 0
                                ? copy.step2.textStraight
                                : `${selectedLayer.arc > 0 ? '+' : ''}${selectedLayer.arc}%`}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={-80}
                            max={80}
                            step={2}
                            value={selectedLayer.arc}
                            onChange={(e) => handleUpdateSelectedTextLayer({ arc: Number(e.target.value) })}
                            className="w-full accent-amber-700"
                          />
                        </div>
                      </div>

                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-stone-700">
                        <input
                          type="checkbox"
                          checked={selectedLayer.bold}
                          onChange={(e) => handleUpdateSelectedTextLayer({ bold: e.target.checked })}
                          className="h-3.5 w-3.5 accent-amber-700"
                        />
                        {copy.step2.textBoldLabel}
                      </label>
                    </div>
                  )}
                  {selectedLayer.type === 'image' && (
                    <div className="space-y-2 border-t border-amber-200/80 pt-2">
                      <div className="flex items-center gap-1 text-[11px] font-bold text-amber-900">
                        <Sliders className="h-3.5 w-3.5" />
                        {copy.step2.adjustLineTitle}
                      </div>
                      {selectedLayer.processOptions.mode === 'signature' ? (
                        <div>
                          <div className="flex justify-between text-[10px] text-stone-600">
                            <span>{copy.step2.sigSensitivityLabel}</span>
                            <span className="font-mono font-bold">{selectedLayer.processOptions.signatureSensitivity}</span>
                          </div>
                          <input
                            type="range"
                            min={5}
                            max={45}
                            value={selectedLayer.processOptions.signatureSensitivity}
                            onChange={(e) =>
                              handleUpdateSelectedImageOptions({ signatureSensitivity: Number(e.target.value) })
                            }
                            className="w-full accent-amber-700"
                          />
                        </div>
                      ) : (
                        <div>
                          <div className="flex justify-between text-[10px] text-stone-600">
                            <span>{copy.step2.lineIntensityLabel}</span>
                            <span className="font-mono font-bold">{selectedLayer.processOptions.threshold}</span>
                          </div>
                          <input
                            type="range"
                            min={80}
                            max={235}
                            value={selectedLayer.processOptions.threshold}
                            onChange={(e) =>
                              handleUpdateSelectedImageOptions({ threshold: Number(e.target.value) })
                            }
                            className="w-full accent-amber-700"
                          />
                        </div>
                      )}
                      <div>
                        <div className="flex justify-between text-[10px] text-stone-600">
                          <span>{copy.step2.lineThicknessLabel}</span>
                          <span className="font-mono font-bold">
                            {selectedLayer.processOptions.lineWeight > 0
                              ? `+${selectedLayer.processOptions.lineWeight}`
                              : selectedLayer.processOptions.lineWeight}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={-2}
                          max={3}
                          step={1}
                          value={selectedLayer.processOptions.lineWeight}
                          onChange={(e) =>
                            handleUpdateSelectedImageOptions({ lineWeight: Number(e.target.value) })
                          }
                          className="w-full accent-amber-700"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="space-y-2 border-t border-stone-200 bg-stone-50 p-3.5">
              {resetNotice && (
                <div className="flex items-center justify-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-bold text-emerald-800">
                  <Check className="h-3.5 w-3.5" />
                  <span>{copy.step2.resetDesignDone}</span>
                </div>
              )}

              {confirmResetDesign ? (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px]">
                  <span className="font-bold text-rose-800">{copy.step2.resetDesignConfirm}</span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleResetCurrentDesign}
                      className="rounded-lg bg-rose-600 px-2.5 py-1 font-bold text-white hover:bg-rose-700"
                    >
                      {copy.header.confirmYes}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmResetDesign(false)}
                      className="rounded-lg bg-white px-2.5 py-1 font-semibold text-stone-600 ring-1 ring-stone-200 hover:bg-stone-50"
                    >
                      {copy.header.confirmCancel}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={layers.length === 0}
                    onClick={() => setConfirmResetDesign(true)}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-stone-300 bg-white py-2 text-xs font-semibold text-stone-700 transition hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-45"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {copy.step2.resetDesignBtn}
                  </button>
                  {layers.length === 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setResetNotice(false);
                        seedInitialDesign();
                      }}
                      className="flex items-center justify-center gap-1 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {copy.step2.loadDemoBtn}
                    </button>
                  )}
                </div>
              )}

              <button
                type="button"
                disabled={layers.length === 0}
                onClick={handleAddCurrentToCartAndContinue}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                {copy.step2.addCartContinue(cartItems.length)}
              </button>
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="flex items-center gap-1 rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  {copy.step2.changeShapeBtn}
                </button>
                <button
                  type="button"
                  disabled={checkoutItems.length === 0}
                  onClick={goToStep3}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-700 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-amber-800 disabled:opacity-50"
                >
                  {copy.step2.nextCheckoutBtn(checkoutItems.length)}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* STEP 3: REVIEW & SUBMIT ORDER */}
      {step === 3 && (
        <main className="mx-auto grid w-full gap-5 px-5 py-5 lg:grid-cols-12 lg:px-8 lg:py-6">
          {/* LEFT: CART DESIGNS & SUMMARY */}
          <div className="space-y-4 lg:col-span-6">
            <div className="rounded-3xl border border-stone-200 bg-white p-5 shadow-xs">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-stone-900">
                    {copy.step3.cartHeading(checkoutItems.length)}
                  </h2>
                  <p className="text-[11px] text-stone-500">{copy.step3.cartSubheading}</p>
                </div>
                <button
                  type="button"
                  onClick={handleAddCurrentToCartAndContinue}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {copy.step3.addAnotherBtn}
                </button>
              </div>

              {checkoutItems.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-stone-300 bg-stone-50 p-6 text-center text-xs text-stone-500">
                  {copy.step3.emptyCart}
                </div>
              ) : (
                <div className="space-y-3">
                  {checkoutItems.map((item, itemIdx) => {
                    const isActiveItem = item.id === '__active__';
                    const totalBytes = estimateTotalNtag213Bytes(item.nfcLinks);
                    const overBytes = totalBytes > NTAG213_MAX_BYTES;
                    const displayShape = getLocalizedBlankLabel(item.shapeId, item.woodShape, lang);

                    const updateItemQty = (nextQty: number) => {
                      const clamped = Math.min(item.maxQty, Math.max(1, nextQty));
                      if (isActiveItem) {
                        setQuantity(clamped);
                      } else {
                        setCartItems((prev) =>
                          prev.map((row) => (row.id === item.id ? { ...row, quantity: clamped } : row)),
                        );
                      }
                    };

                    const updateItemLinks = (updater: (prev: NfcLinkItem[]) => NfcLinkItem[]) => {
                      if (isActiveItem) {
                        setNfcLinks(updater);
                      } else {
                        setCartItems((prev) =>
                          prev.map((row) =>
                            row.id === item.id ? { ...row, nfcLinks: updater(row.nfcLinks) } : row,
                          ),
                        );
                      }
                    };

                    const removeItem = () => {
                      if (checkoutItems.length <= 1) return;
                      if (isActiveItem) {
                        setLayers([]);
                        setNfcLinks([{ label: 'IG', url: '' }]);
                      } else {
                        setCartItems((prev) => prev.filter((row) => row.id !== item.id));
                      }
                    };

                    return (
                      <div
                        key={item.id}
                        className="space-y-3 rounded-2xl border border-stone-200 bg-stone-50/70 p-3.5"
                      >
                        <div className="flex items-start gap-3">
                          <img
                            src={item.thumbnailDataUrl || item.mockupDataUrl}
                            alt={displayShape}
                            className="h-20 w-20 shrink-0 rounded-xl border border-stone-200 bg-white object-contain p-1"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="rounded-md bg-stone-200 px-1.5 py-0.5 text-[10px] font-bold text-stone-700">
                                    {copy.step3.designBadge(itemIdx + 1)}
                                  </span>
                                  <span className="text-sm font-bold text-stone-900">{displayShape}</span>
                                </div>
                                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-stone-500">
                                  <span>{copy.step3.perPiece(item.unitPrice)}</span>
                                  <span>•</span>
                                  <span className={item.hasNfc ? 'font-semibold text-sky-700' : ''}>
                                    {item.hasNfc ? copy.step3.withNfc : copy.step3.noNfc}
                                  </span>
                                </div>
                                {item.engravedText && (
                                  <div className="mt-0.5 truncate text-[11px] text-stone-500">
                                    {copy.step3.engravedTextPrefix} "{item.engravedText}"
                                  </div>
                                )}
                              </div>
                              {checkoutItems.length > 1 && (
                                <button
                                  type="button"
                                  onClick={removeItem}
                                  className="rounded-lg p-1.5 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                                  title={copy.step3.removeDesignTitle}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              )}
                            </div>

                            <div className="mt-2.5 flex items-center justify-between gap-2">
                              <div className="inline-flex items-center rounded-xl border border-stone-300 bg-white">
                                <button
                                  type="button"
                                  onClick={() => updateItemQty(item.quantity - 1)}
                                  disabled={item.quantity <= 1}
                                  className="px-2.5 py-1.5 text-stone-600 hover:bg-stone-50 disabled:opacity-40"
                                >
                                  <Minus className="h-3.5 w-3.5" />
                                </button>
                                <span className="min-w-8 text-center text-xs font-bold text-stone-900">
                                  {item.quantity}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => updateItemQty(item.quantity + 1)}
                                  disabled={item.quantity >= item.maxQty}
                                  className="px-2.5 py-1.5 text-stone-600 hover:bg-stone-50 disabled:opacity-40"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </button>
                              </div>
                              <div className="text-sm font-extrabold text-amber-800">
                                ฿{(item.unitPrice * item.quantity).toLocaleString()}
                              </div>
                            </div>
                          </div>
                        </div>

                        {item.hasNfc && (
                          <div className="space-y-2 rounded-xl border border-sky-200 bg-sky-50/70 p-3">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-bold text-sky-950">{copy.step3.nfcLinksTitle}</span>
                              {item.nfcLinks.length < 10 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateItemLinks((prev) => [
                                      ...prev,
                                      {
                                        label:
                                          NFC_LABEL_PRESETS[Math.min(prev.length, NFC_LABEL_PRESETS.length - 1)],
                                        url: '',
                                      },
                                    ])
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-sky-700"
                                >
                                  <Plus className="h-3 w-3" />
                                  {copy.step3.addNfcLinkBtn}
                                </button>
                              )}
                            </div>

                            <div className="space-y-1.5">
                              {item.nfcLinks.map((linkRow, linkIdx) => {
                                const rowBytes = estimateNdefUriBytes(linkRow.url);
                                return (
                                  <div key={linkIdx} className="flex items-center gap-1.5">
                                    <select
                                      value={linkRow.label}
                                      onChange={(e) =>
                                        updateItemLinks((prev) =>
                                          prev.map((row, i) =>
                                            i === linkIdx ? { ...row, label: e.target.value } : row,
                                          ),
                                        )
                                      }
                                      className="w-24 shrink-0 rounded-lg border border-sky-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-stone-800 outline-none focus:border-sky-500"
                                    >
                                      {NFC_LABEL_PRESETS.map((preset) => (
                                        <option key={preset} value={preset}>
                                          {getLocalizedNfcPresetLabel(preset, lang)}
                                        </option>
                                      ))}
                                    </select>
                                    <input
                                      type="text"
                                      value={linkRow.url}
                                      onChange={(e) =>
                                        updateItemLinks((prev) =>
                                          prev.map((row, i) =>
                                            i === linkIdx ? { ...row, url: e.target.value } : row,
                                          ),
                                        )
                                      }
                                      placeholder={copy.step3.nfcUrlPlaceholder}
                                      className="min-w-0 flex-1 rounded-lg border border-sky-200 bg-white px-2.5 py-1.5 text-[11px] outline-none focus:border-sky-500"
                                    />
                                    {rowBytes > 0 && (
                                      <span className="shrink-0 font-mono text-[10px] text-sky-800">
                                        {rowBytes}B
                                      </span>
                                    )}
                                    {item.nfcLinks.length > 1 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateItemLinks((prev) => prev.filter((_, i) => i !== linkIdx))
                                        }
                                        className="rounded-lg p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                                        title={copy.step3.removeLinkTitle}
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </div>
                                );
                              })}
                            </div>

                            <div
                              className={`flex flex-wrap items-center justify-between gap-1 text-[10px] font-medium ${
                                overBytes ? 'text-amber-800' : 'text-emerald-800'
                              }`}
                            >
                              <span>
                                {copy.step3.nfcCapacityPrefix} <strong>{totalBytes}</strong> / {NTAG213_MAX_BYTES} bytes
                              </span>
                              {overBytes && <span>{copy.step3.nfcOverflowWarning}</span>}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Order Total Breakdown */}
              <div className="mt-4 space-y-1.5 rounded-2xl bg-stone-50 p-4 text-xs">
                <div className="flex justify-between text-stone-600">
                  <span>
                    {copy.step3.subtotalLabel(
                      checkoutItems.reduce((sum, i) => sum + i.quantity, 0),
                      checkoutItems.length,
                    )}
                  </span>
                  <span className="font-semibold text-stone-900">฿{subtotalPrice.toLocaleString()}</span>
                </div>
                {deliveryMethod === 'shipping' && activeShippingFee > 0 && (
                  <div className="flex justify-between text-sky-800">
                    <span>{copy.step3.shippingLabel}</span>
                    <span className="font-semibold">+฿{activeShippingFee.toLocaleString()}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-stone-200 pt-2 text-base">
                  <span className="font-bold text-stone-900">{copy.step3.grandTotalLabel}</span>
                  <span className="font-black text-amber-800">฿{grandTotal.toLocaleString()}</span>
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT: CUSTOMER DETAILS, DELIVERY, PROMPTPAY & SUBMIT */}
          <form
            onSubmit={handleSubmitOrder}
            className="space-y-4 rounded-3xl border border-stone-200 bg-white p-6 shadow-xs text-xs lg:col-span-6"
          >
            <h1 className="text-xl font-bold text-stone-900">{copy.step3.formTitle}</h1>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="font-bold text-stone-700">{copy.step3.nameLabel}</label>
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder={copy.step3.namePlaceholder}
                  className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm outline-none focus:border-amber-600"
                />
              </div>

              <div>
                <label className="font-bold text-stone-700">{copy.step3.contactLabel}</label>
                <input
                  type="text"
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder={copy.step3.contactPlaceholder}
                  className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm outline-none focus:border-amber-600"
                />
              </div>
            </div>

            {/* Delivery Method Selector */}
            <div className="space-y-2 rounded-2xl border border-stone-200 bg-stone-50/70 p-3.5">
              <label className="flex items-center gap-1.5 font-bold text-stone-800">
                <Truck className="h-4 w-4 text-amber-700" />
                {copy.step3.deliveryLabel}
              </label>

              {catalog.enableShipping ? (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setDeliveryMethod('pickup')}
                    className={`rounded-xl border px-3 py-2.5 text-left transition ${
                      deliveryMethod === 'pickup'
                        ? 'border-amber-600 bg-amber-50 text-amber-950 ring-1 ring-amber-600'
                        : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                    }`}
                  >
                    <div className="font-bold">{copy.step3.pickupTitle}</div>
                    <div className="text-[11px] text-stone-500">{copy.step3.pickupSub}</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeliveryMethod('shipping')}
                    className={`rounded-xl border px-3 py-2.5 text-left transition ${
                      deliveryMethod === 'shipping'
                        ? 'border-sky-600 bg-sky-50 text-sky-950 ring-1 ring-sky-600'
                        : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                    }`}
                  >
                    <div className="font-bold">{copy.step3.shippingTitle(catalog.shippingFee)}</div>
                    <div className="text-[11px] text-stone-500">{copy.step3.shippingSub}</div>
                  </button>
                </div>
              ) : (
                <div className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-stone-700">
                  {copy.step3.pickupOnlyNote}
                </div>
              )}

              {catalog.enableShipping && deliveryMethod === 'shipping' && (
                <div className="pt-1">
                  <label className="font-bold text-stone-700">{copy.step3.addressLabel}</label>
                  <textarea
                    required
                    rows={3}
                    value={shippingAddress}
                    onChange={(e) => setShippingAddress(e.target.value)}
                    placeholder={copy.step3.addressPlaceholder}
                    className="mt-1 w-full rounded-xl border border-sky-300 bg-white px-3 py-2 text-xs outline-none focus:border-sky-600"
                  />
                </div>
              )}
            </div>

            {/* Payment Method + PromptPay QR & Slip */}
            <div className="space-y-3 rounded-2xl border border-stone-200 bg-stone-50/70 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 font-bold text-stone-800">
                  <Wallet className="h-4 w-4 text-emerald-700" />
                  {copy.step3.paymentLabel}
                </label>
                <select
                  value={paymentStatus}
                  onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                  className="rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800"
                >
                  <option value="transfer">{copy.step3.paymentTransfer}</option>
                  <option value="cash">{copy.step3.paymentCash}</option>
                  <option value="unpaid">{copy.step3.paymentUnpaid}</option>
                </select>
              </div>

              {paymentStatus === 'transfer' && (
                <div className="space-y-3 rounded-2xl border border-emerald-200 bg-white p-3.5">
                  {/* Step 1: PromptPay QR */}
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-900">
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-[11px] font-black text-white">
                        1
                      </span>
                      {copy.step3.promptPayStep1Title(grandTotal)}
                    </div>
                    <div className="flex flex-col items-center gap-3 rounded-xl border border-emerald-100 bg-emerald-50/40 p-3 sm:flex-row">
                      {promptPayQrDataUrl ? (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedQrModal({
                              title: copy.step3.promptPayModalTitle,
                              subtitle: copy.step3.promptPayModalSubtitle,
                              qrDataUrl: promptPayQrDataUrl,
                              amount: grandTotal,
                              accountName: catalog.promptPayName || undefined,
                              promptPayId: catalog.promptPayId || undefined,
                            })
                          }
                          className="group relative shrink-0 rounded-2xl border border-stone-200 bg-white p-2 text-center transition hover:border-emerald-400 hover:shadow-sm"
                          title={copy.step3.expandQrTitle}
                        >
                          <img
                            src={promptPayQrDataUrl}
                            alt="PromptPay QR"
                            className="h-36 w-36 rounded-lg object-contain"
                          />
                          <span className="mt-1.5 inline-flex items-center justify-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-900 group-hover:bg-emerald-200">
                            <Maximize2 className="h-3 w-3" />
                            {copy.step3.expandQrAmount(grandTotal)}
                          </span>
                        </button>
                      ) : (
                        <div className="flex h-32 w-32 shrink-0 items-center justify-center rounded-2xl border border-dashed border-stone-300 bg-stone-50 p-3 text-center text-[11px] text-stone-500">
                          {copy.step3.noPromptPayQr}
                        </div>
                      )}

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-xs font-bold text-stone-900">{copy.step3.promptPayDesc}</div>
                        {catalog.promptPayName && (
                          <div className="text-[11px] text-stone-600">
                            {copy.step3.accountNamePrefix}{' '}
                            <strong className="text-stone-900">{catalog.promptPayName}</strong>
                          </div>
                        )}
                        {catalog.promptPayId && (
                          <div className="font-mono text-[11px] text-stone-600">
                            {copy.step3.promptPayIdPrefix}{' '}
                            <strong className="text-stone-900">{formatPromptPayIdDisplay(catalog.promptPayId)}</strong>
                          </div>
                        )}
                        <p className="text-[11px] text-stone-500">{copy.step3.promptPayAfterTransfer}</p>
                        {promptPayQrDataUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedQrModal({
                                title: copy.step3.promptPayModalTitle,
                                subtitle: copy.step3.promptPayModalSubtitle,
                                qrDataUrl: promptPayQrDataUrl,
                                amount: grandTotal,
                                accountName: catalog.promptPayName || undefined,
                                promptPayId: catalog.promptPayId || undefined,
                              })
                            }
                            className="mt-1 inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100"
                          >
                            <Maximize2 className="h-3 w-3" />
                            {copy.step3.expandQrFullBtn}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Step 2: Slip Attachment via QR Scan or Local File */}
                  <div className="space-y-2.5 border-t border-stone-200 pt-3">
                    <div className="flex items-center gap-1.5 text-xs font-extrabold text-sky-950">
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-sky-600 text-[11px] font-black text-white">
                        2
                      </span>
                      {copy.step3.slipStep2Title}
                    </div>

                    {/* QR Phone-to-Kiosk Slip Drop Card */}
                    <div className="rounded-2xl border border-sky-200 bg-gradient-to-br from-sky-50/90 to-white p-3">
                      <div className="flex items-start gap-3">
                        <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl border border-sky-200 bg-white p-1">
                          {slipQrLoading ? (
                            <Loader2 className="h-5 w-5 animate-spin text-sky-700" />
                          ) : slipQrSession?.qrDataUrl ? (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedQrModal({
                                  title: copy.step3.slipQrModalTitle,
                                  subtitle: copy.step3.slipQrModalSubtitle,
                                  qrDataUrl: slipQrSession.qrDataUrl,
                                })
                              }
                              className="h-full w-full cursor-zoom-in"
                              title={copy.step3.expandQrTitle}
                            >
                              <img
                                src={slipQrSession.qrDataUrl}
                                alt={copy.step3.slipQrBadge}
                                className="h-full w-full object-contain"
                              />
                            </button>
                          ) : (
                            <QrCode className="h-7 w-7 text-stone-400" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="inline-flex items-center gap-1 rounded-full bg-sky-700 px-2 py-0.5 text-[10px] font-bold text-white">
                              <Smartphone className="h-3 w-3" />
                              {copy.step3.slipQrBadge}
                            </span>
                            <button
                              type="button"
                              onClick={createSlipQrUploadSession}
                              className="flex items-center gap-1 text-[10px] font-semibold text-sky-800 hover:underline"
                              title={copy.step3.slipQrNewTitle}
                            >
                              <RefreshCw className="h-3 w-3" />
                              {copy.step3.slipQrNewBtn}
                            </button>
                          </div>
                          <p className="mt-1 text-[11px] font-semibold leading-snug text-stone-800">
                            {copy.step3.slipQrHint}
                          </p>
                          {slipQrReceivedNotice && (
                            <div className="mt-1.5 inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                              <Check className="h-3 w-3" />
                              {copy.step3.slipQrReceived}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    <input
                      ref={slipInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        try {
                          const raw = await fileToDataUrl(file);
                          try {
                            const resized = await resizeImageForUpload(raw, 1440);
                            setPaymentSlipDataUrl(resized);
                          } catch {
                            setPaymentSlipDataUrl(raw);
                          }
                        } catch {
                          // ignore unreadable file
                        } finally {
                          e.target.value = '';
                        }
                      }}
                    />

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => slipInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-[11px] font-bold text-white hover:bg-emerald-700"
                      >
                        <Receipt className="h-3.5 w-3.5" />
                        {paymentSlipDataUrl ? copy.step3.changeSlipBtn : copy.step3.attachSlipBtn}
                      </button>
                      {paymentSlipDataUrl && (
                        <button
                          type="button"
                          onClick={() => setPaymentSlipDataUrl('')}
                          className="rounded-xl border border-stone-300 px-2.5 py-2 text-[11px] font-semibold text-stone-600 hover:bg-stone-50"
                        >
                          {copy.step3.removeSlipBtn}
                        </button>
                      )}
                    </div>

                    {paymentSlipDataUrl && (
                      <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5">
                        <img
                          src={paymentSlipDataUrl}
                          alt={copy.step3.slipStep2Title}
                          className="h-14 w-14 rounded-lg border border-emerald-200 bg-white object-cover"
                        />
                        <div className="text-[11px] font-semibold text-emerald-900">
                          {copy.step3.slipAttachedNote}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div>
              <label className="font-bold text-stone-700">{copy.step3.notesLabel}</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={copy.step3.notesPlaceholder}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 outline-none focus:border-amber-600"
              />
            </div>

            {submitError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800">{submitError}</div>
            )}

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setStep(layers.length > 0 ? 2 : 1)}
                className="rounded-xl border border-stone-300 px-4 py-3 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                {copy.step3.backEditBtn}
              </button>
              <button
                type="submit"
                disabled={submitting || checkoutItems.length === 0}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-amber-700 py-3 text-sm font-bold text-white shadow-sm hover:bg-amber-800 disabled:opacity-50"
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                {copy.step3.submitOrderBtn(grandTotal)}
              </button>
            </div>
          </form>
        </main>
      )}

      {/* VIEW 4: ORDER QUEUE RECEIPT */}
      {step === 'success' && receipt && (
        <main className="mx-auto max-w-lg px-4 py-10">
          <div className="rounded-3xl border border-emerald-200 bg-white p-7 text-center shadow-md">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <h1 className="mt-3 text-2xl font-extrabold text-stone-900">{copy.receipt.title}</h1>
            <p className="mt-1 text-xs text-stone-500">
              {receipt.deliveryMethod === 'shipping' ? copy.receipt.subtitleShipping : copy.receipt.subtitlePickup}
            </p>

            <div className="my-5 rounded-2xl bg-amber-50 px-4 py-4 ring-1 ring-amber-200">
              <div className="text-xs font-semibold text-amber-800">
                {copy.receipt.queueLabel}
                {receipt.queueNumbers.length > 1 ? copy.receipt.designsSuffix(receipt.queueNumbers.length) : ''}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center justify-center gap-2">
                {receipt.queueNumbers.map((q) => (
                  <span
                    key={q}
                    className="rounded-xl bg-white px-3 py-1 font-mono text-2xl font-black text-amber-900 shadow-2xs ring-1 ring-amber-200"
                  >
                    {q}
                  </span>
                ))}
              </div>
            </div>

            <div className="mb-4 space-y-2 text-left">
              {receipt.items.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center gap-3 rounded-2xl border border-stone-200 bg-stone-50/70 p-2.5 text-xs"
                >
                  <img
                    src={item.mockupPreviewUrl}
                    alt={item.queueNo}
                    className="h-14 w-14 shrink-0 rounded-xl border border-stone-200 bg-white object-contain p-0.5"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-bold text-amber-900">{item.queueNo}</span>
                      <span className="truncate font-bold text-stone-900">
                        {item.shapeId ? getLocalizedBlankLabel(item.shapeId, item.woodShape, lang) : item.woodShape}
                      </span>
                    </div>
                    <div className="text-[11px] text-stone-500">
                      {copy.receipt.piecesText(item.quantity)} {item.hasNfc ? copy.receipt.withNfc : ''}
                    </div>
                  </div>
                  <div className="font-bold text-stone-900">฿{item.totalPrice.toLocaleString()}</div>
                </div>
              ))}
            </div>

            <div className="space-y-1.5 rounded-2xl bg-stone-50 p-4 text-left text-xs">
              <div className="flex justify-between">
                <span className="text-stone-500">{copy.receipt.customerNameLabel}</span>
                <span className="font-bold text-stone-900">{receipt.customerName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">{copy.receipt.deliveryLabel}</span>
                <span className="font-semibold text-stone-800">
                  {receipt.deliveryMethod === 'shipping'
                    ? copy.receipt.deliveryShipping(receipt.shippingFee)
                    : copy.receipt.deliveryPickup}
                </span>
              </div>
              {receipt.deliveryMethod === 'shipping' && receipt.shippingAddress && (
                <div className="rounded-xl bg-white p-2.5 text-[11px] text-stone-600 ring-1 ring-stone-200">
                  <strong className="text-stone-800">{copy.receipt.shippingAddressLabel}</strong>{' '}
                  {receipt.shippingAddress}
                </div>
              )}
              <div className="flex justify-between border-t border-stone-200 pt-2 text-sm font-bold text-amber-800">
                <span>{copy.receipt.grandTotalLabel}</span>
                <span>฿{receipt.grandTotal.toLocaleString()}</span>
              </div>
            </div>

            <div className="mt-6 flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={resetForNewOrder}
                className="flex-1 rounded-xl bg-amber-700 py-3 text-xs font-bold text-white hover:bg-amber-800"
              >
                {copy.receipt.designNextBtn}
              </button>
              <button
                type="button"
                onClick={() => setStep('landing')}
                className="rounded-xl border border-stone-300 px-4 py-3 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                {copy.receipt.backHomeBtn}
              </button>
            </div>
          </div>
        </main>
      )}

      <SignaturePadModal
        open={showSignaturePad}
        lang={lang}
        onClose={() => setShowSignaturePad(false)}
        onConfirmSignature={(dataUrl) => {
          addOrReplaceImageLayer({
            rawUrl: dataUrl,
            kind: 'signature',
            mode: 'threshold',
            label: copy.step2.defaultNames.liveSig,
          });
        }}
      />

      {/* Expanded QR Modal */}
      {expandedQrModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/80 p-4 backdrop-blur-xs"
          onClick={() => setExpandedQrModal(null)}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-stone-200 px-5 py-3.5">
              <div>
                <h3 className="text-base font-extrabold text-stone-900">{expandedQrModal.title}</h3>
                {expandedQrModal.subtitle && (
                  <p className="text-xs text-stone-500">{expandedQrModal.subtitle}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setExpandedQrModal(null)}
                className="rounded-xl p-1.5 text-stone-500 hover:bg-stone-100"
                title={copy.step3.modalCloseBtn}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex flex-col items-center bg-stone-50 px-6 py-6 text-center">
              {typeof expandedQrModal.amount === 'number' && (
                <div className="mb-3 rounded-full bg-emerald-100 px-4 py-1 text-sm font-black text-emerald-900">
                  {copy.step3.modalAmountBadge(expandedQrModal.amount)}
                </div>
              )}
              <div className="rounded-3xl border border-stone-200 bg-white p-4 shadow-sm">
                <img
                  src={expandedQrModal.qrDataUrl}
                  alt={expandedQrModal.title}
                  className="h-72 w-72 rounded-xl object-contain sm:h-80 sm:w-80"
                />
              </div>
              {(expandedQrModal.accountName || expandedQrModal.promptPayId) && (
                <div className="mt-4 space-y-0.5 text-xs text-stone-700">
                  {expandedQrModal.accountName && (
                    <div>
                      {copy.step3.accountNamePrefix}{' '}
                      <strong className="text-stone-950">{expandedQrModal.accountName}</strong>
                    </div>
                  )}
                  {expandedQrModal.promptPayId && (
                    <div className="font-mono">
                      {copy.step3.promptPayIdPrefix}{' '}
                      <strong className="text-stone-950">
                        {formatPromptPayIdDisplay(expandedQrModal.promptPayId)}
                      </strong>
                    </div>
                  )}
                </div>
              )}
              <button
                type="button"
                onClick={() => setExpandedQrModal(null)}
                className="mt-5 w-full rounded-2xl bg-stone-900 py-2.5 text-xs font-bold text-white hover:bg-stone-800"
              >
                {copy.step3.modalCloseBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
