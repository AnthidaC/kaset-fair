import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Flame,
  ImagePlus,
  Loader2,
  Maximize2,
  Minus,
  PenTool,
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
  const [sourcePhotoUrl, setSourcePhotoUrl] = useState<string | null>(null);
  const [aiHint, setAiHint] = useState('');
  const [aiLoadingStyle, setAiLoadingStyle] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [generatedStyleCache, setGeneratedStyleCache] = useState<
    Record<string, { dataUrl: string; modelUsed?: string }>
  >({});
  const [activeAiStyleKey, setActiveAiStyleKey] = useState<string | null>(null);
  const [rerolledStyleKeys, setRerolledStyleKeys] = useState<Record<string, number>>({});
  const [showSignaturePad, setShowSignaturePad] = useState(false);
  const [textInput, setTextInput] = useState('');
  const [selectedFont, setSelectedFont] = useState('Mali');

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
  const [qrReceivedToast, setQrReceivedToast] = useState<string | null>(null);
  const lastHandledUploadIdRef = useRef<string | null>(null);
  const [slipQrSession, setSlipQrSession] = useState<{ sessionId: string; uploadUrl: string; qrDataUrl: string } | null>(
    null,
  );
  const [slipQrLoading, setSlipQrLoading] = useState(false);
  const [slipQrReceivedToast, setSlipQrReceivedToast] = useState<string | null>(null);
  const lastHandledSlipUploadIdRef = useRef<string | null>(null);
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const sigInputRef = useRef<HTMLInputElement | null>(null);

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
    setSourcePhotoUrl(sampleImg);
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

  function prepareFreshCanvasState() {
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
    seedInitialDesign();
  }

  function resetForNewOrder() {
    setCartItems([]);
    setCustomerName('');
    setContact('');
    setDeliveryMethod('pickup');
    setShippingAddress('');
    setPaymentSlipDataUrl('');
    setSlipQrSession(null);
    setSlipQrReceivedToast(null);
    lastHandledSlipUploadIdRef.current = null;
    setNotes('');
    prepareFreshCanvasState();
    refreshCatalog();
    setStep(1);
  }

  const createQrUploadSession = useCallback(async () => {
    setQrLoading(true);
    try {
      const res = await fetch(withUrlBase('/api/upload-sessions'), { method: 'POST' });
      const data = (await res.json()) as { sessionId?: string; uploadUrl?: string };
      if (!res.ok || !data.sessionId || !data.uploadUrl) return;
      const qrDataUrl = await QRCode.toDataURL(data.uploadUrl, {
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
  }, []);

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
      const qrDataUrl = await QRCode.toDataURL(data.uploadUrl, {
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
  }, []);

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

  async function addOrReplaceImageLayer(
    rawUrl: string,
    kind: 'artwork' | 'signature',
    mode: ImageProcessMode,
    label: string,
    replaceArtwork: boolean,
  ) {
    const opts = defaultProcessOptions(mode);
    const processed = await processImageForLaser(rawUrl, opts);
    const aspect = processed.width / Math.max(1, processed.height);

    const refSpan = (wood.innerCircleDiameterMm ?? 0) > 0 ? wood.innerCircleDiameterMm! : wood.widthMm;
    const maxW = kind === 'signature' ? refSpan * 0.68 : refSpan * 0.64;
    const maxH = kind === 'signature' ? wood.heightMm * 0.28 : wood.heightMm * 0.46;
    let widthMm = maxW;
    let heightMm = widthMm / aspect;
    if (heightMm > maxH) {
      heightMm = maxH;
      widthMm = heightMm * aspect;
    }

    const defaultY = kind === 'signature' ? wood.heightMm * 0.72 : wood.heightMm * 0.44;

    setLayers((prev) => {
      const idx = replaceArtwork ? prev.findIndex((l) => l.type === 'image' && l.kind === 'artwork') : -1;
      if (idx !== -1) {
        const existing = prev[idx] as ImageLayer;
        const updated: ImageLayer = {
          ...existing,
          name: label,
          sourceDataUrl: rawUrl,
          processedBwDataUrl: processed.bwDataUrl,
          processedAlphaDataUrl: processed.alphaDataUrl,
          widthMm: Number(widthMm.toFixed(2)),
          heightMm: Number(heightMm.toFixed(2)),
          processOptions: opts,
        };
        const next = [...prev];
        next[idx] = updated;
        setSelectedLayerId(updated.id);
        return next;
      }

      const layer: ImageLayer = {
        id: uid(kind),
        type: 'image',
        kind,
        name: label,
        visible: true,
        xMm: wood.widthMm / 2,
        yMm: Number(defaultY.toFixed(2)),
        widthMm: Number(widthMm.toFixed(2)),
        heightMm: Number(heightMm.toFixed(2)),
        rotationDeg: 0,
        sourceDataUrl: rawUrl,
        processedBwDataUrl: processed.bwDataUrl,
        processedAlphaDataUrl: processed.alphaDataUrl,
        processOptions: opts,
      };
      setSelectedLayerId(layer.id);
      return [...prev, layer];
    });
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>, forSig: boolean) {
    const file = e.target.files?.[0];
    if (!file) return;
    const raw = await fileToDataUrl(file);
    const resized = await resizeImageForUpload(raw, 1024);
    e.target.value = '';

    if (forSig) {
      await addOrReplaceImageLayer(resized, 'signature', 'signature', 'ลายเซ็นของฉัน', false);
    } else {
      setSourcePhotoUrl(resized);
      setGeneratedStyleCache({});
      setActiveAiStyleKey(null);
      setRerolledStyleKeys({});
      setAiError(null);
      await addOrReplaceImageLayer(resized, 'artwork', 'sketch', 'รูปภาพของฉัน', true);
    }
  }

  const MAX_CUSTOMER_REROLLS_PER_STYLE = 1;

  async function handleRunCustomerAi(styleId: string, forceRegenerate = false) {
    if (!sourcePhotoUrl) {
      setAiError('กรุณาอัปโหลดรูปภาพก่อนกดแปลงลายเส้น');
      return;
    }
    if (!catalog.aiAvailable) {
      setAiError(
        'ยังไม่ได้ตั้งค่า AI API Key ที่ฝั่งร้าน (Admin → ปุ่ม "ตั้งค่า AI API" มุมขวาบน) — สามารถใช้โหมดสเก็ตช์ออฟไลน์ด้านล่างได้ทันทีครับ',
      );
      return;
    }
    const cacheKey = `${styleId}::${aiHint.trim()}`;
    const cached = generatedStyleCache[cacheKey];
    if (!forceRegenerate && cached) {
      setAiError(null);
      await addOrReplaceImageLayer(cached.dataUrl, 'artwork', 'threshold', `การ์ตูน (${styleId})`, true);
      setActiveAiStyleKey(cacheKey);
      return;
    }
    if (forceRegenerate && (rerolledStyleKeys[cacheKey] ?? 0) >= MAX_CUSTOMER_REROLLS_PER_STYLE) {
      return;
    }
    setAiLoadingStyle(styleId);
    setAiError(null);
    try {
      const res = await fetch(withUrlBase('/api/ai/convert'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageDataUrl: sourcePhotoUrl,
          styleId,
          extraHint: aiHint.trim() || undefined,
        }),
      });
      const data = (await res.json()) as { imageDataUrl?: string; modelUsed?: string; error?: string };
      if (!res.ok || !data.imageDataUrl) {
        throw new Error(data.error || 'ไม่สามารถแปลงภาพได้ในขณะนี้ ลองใช้โหมดสเก็ตช์ออฟไลน์ด้านล่าง');
      }
      const resultUrl = data.imageDataUrl;
      setGeneratedStyleCache((prev) => ({
        ...prev,
        [cacheKey]: { dataUrl: resultUrl, modelUsed: data.modelUsed },
      }));
      if (forceRegenerate) {
        setRerolledStyleKeys((prev) => ({
          ...prev,
          [cacheKey]: (prev[cacheKey] ?? 0) + 1,
        }));
      }
      setActiveAiStyleKey(cacheKey);
      await addOrReplaceImageLayer(resultUrl, 'artwork', 'threshold', `การ์ตูน (${styleId})`, true);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'แปลงภาพไม่สำเร็จ');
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
          next.name = `ข้อความ: ${next.text || '(ว่าง)'}`;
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
      name: `ข้อความ: ${val}`,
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
      name: `ไอคอน: ${sticker.label}`,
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
    if (sourcePhotoUrl && sourcePhotoUrl.startsWith('data:image/')) {
      rawImages.push({ role: 'main', label: 'main', dataUrl: sourcePhotoUrl });
    }
    for (const layer of layers) {
      if (layer.type !== 'image' || !layer.sourceDataUrl?.startsWith('data:image/')) continue;
      if (layer.kind === 'signature') {
        rawImages.push({ role: 'signature', label: layer.name || 'signature', dataUrl: layer.sourceDataUrl });
      } else if (layer.sourceDataUrl !== sourcePhotoUrl) {
        rawImages.push({ role: 'secondary', label: layer.name || 'secondary', dataUrl: layer.sourceDataUrl });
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
      if (e.key === 'Escape') setExpandedQrModal(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [expandedQrModal]);

  async function handleSubmitOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!customerName.trim()) {
      setSubmitError('กรุณากรอกชื่อของคุณลูกค้า');
      return;
    }
    if (deliveryMethod === 'shipping' && !shippingAddress.trim()) {
      setSubmitError('กรุณากรอกที่อยู่สำหรับจัดส่งกลับบ้าน');
      return;
    }
    if (checkoutItems.length === 0) {
      setSubmitError('กรุณาออกแบบสินค้าอย่างน้อย 1 ชิ้นก่อนสั่งทำ');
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
        throw new Error(data.error || 'ส่งคำสั่งทำไม่สำเร็จ กรุณาลองอีกครั้ง');
      }

      refreshCatalog();
      setCartItems([]);
      setPaymentSlipDataUrl('');
      setSlipQrSession(null);
      setSlipQrReceivedToast(null);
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
          mockupPreviewUrl: materializedItems[idx]?.mockupDataUrl || step3MockupUrl,
        })),
      });
      setStep('success');
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'ส่งคำสั่งทำไม่สำเร็จ');
    } finally {
      setSubmitting(false);
    }
  }

  const handleIncomingMobileUploadRef = useRef<
    (data: { uploadId: string; imageDataUrl: string; kind: 'photo' | 'signature' | 'signature-draw' }) => void
  >(() => {});
  handleIncomingMobileUploadRef.current = (data) => {
    if (data.kind === 'signature-draw') {
      addOrReplaceImageLayer(data.imageDataUrl, 'signature', 'threshold', 'ลายเซ็นสดจากมือถือ', false);
      setDesignTab('signature');
    } else if (data.kind === 'signature') {
      addOrReplaceImageLayer(data.imageDataUrl, 'signature', 'signature', 'ลายเซ็นจากมือถือ', false);
      setDesignTab('signature');
    } else {
      setSourcePhotoUrl(data.imageDataUrl);
      setGeneratedStyleCache({});
      setActiveAiStyleKey(null);
      setRerolledStyleKeys({});
      setAiError(null);
      addOrReplaceImageLayer(data.imageDataUrl, 'artwork', 'sketch', 'รูปจากมือถือ', true);
    }
    setQrReceivedToast('รับรูปจากมือถือแล้ว!');
    window.setTimeout(() => {
      setQrReceivedToast((prev) => (prev === 'รับรูปจากมือถือแล้ว!' ? null : prev));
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
          setSlipQrReceivedToast('รับสลิปจากมือถือแล้ว!');
          window.setTimeout(() => {
            setSlipQrReceivedToast((prev) => (prev === 'รับสลิปจากมือถือแล้ว!' ? null : prev));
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

  const selectedLayer = layers.find((l) => l.id === selectedLayerId) ?? null;

  const lineIdDisplay = (() => {
    const raw = (catalog.lineAddUrl || '').trim();
    const tilde = raw.match(/~([^/?#]+)/);
    if (tilde?.[1]) return decodeURIComponent(tilde[1]);
    return '@woodcraft.nfc';
  })();

  return (
    <div
      className={`bg-[#FBF6EE] text-stone-900 ${
        step === 'landing' ? 'min-h-screen lg:h-screen lg:overflow-hidden' : 'min-h-screen'
      }`}
    >
      {/* Clean Customer Header (shown during Steps 1-3 & Success) */}
      {step !== 'landing' && (
        <header className="sticky top-0 z-30 border-b border-amber-200/70 bg-white/90 px-4 py-3 backdrop-blur-md">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setStep('landing')}
              className="flex items-center gap-2.5 text-left"
            >
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-700 text-white shadow-xs">
                <Flame className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-stone-900">{catalog.shopName}</div>
                <div className="text-[11px] text-stone-500">{catalog.boothInfo}</div>
              </div>
            </button>

            {step !== 'success' && (
              <div className="flex items-center gap-1.5 text-xs">
                {(
                  [
                    [1, '1. เลือกทรงไม้'],
                    [2, '2. ออกแบบ'],
                    [3, '3. ยืนยันสั่งทำ'],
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

            <div className="flex items-center gap-2">
              {step !== 'success' && cartItems.length > 0 && step !== 3 && (
                <button
                  type="button"
                  onClick={goToStep3}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-emerald-800"
                >
                  <ShoppingBag className="h-3.5 w-3.5" />
                  ตะกร้า ({cartItems.length} แบบ)
                </button>
              )}
              {step !== 'success' && (
                <div className="rounded-xl bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-900 ring-1 ring-amber-200">
                  รวม: ฿{(step === 3 ? grandTotal : subtotalPrice).toLocaleString()}
                </div>
              )}
            </div>
          </div>
        </header>
      )}

      {/* VIEW 0: SINGLE-SCREEN KIOSK WELCOME SCREEN */}
      {step === 'landing' && (
        <main className="mx-auto grid min-h-screen max-w-7xl items-center gap-6 px-5 py-5 lg:h-screen lg:grid-cols-12 lg:gap-8 lg:px-10 lg:py-6">
          {/* Left: Brand, Prices, Single CTA Button & Scannable LINE QR */}
          <div className="flex flex-col justify-center space-y-4 lg:col-span-6">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-700 text-white shadow-sm">
                <Flame className="h-6 w-6" />
              </div>
              <div>
                <div className="text-base font-extrabold text-stone-900">{catalog.shopName}</div>
                <div className="text-xs font-medium text-amber-800">{catalog.boothInfo}</div>
              </div>
            </div>

            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-[11px] font-bold text-amber-900">
                <Sparkles className="h-3.5 w-3.5" />
                ออกแบบเองง่ายๆ ใน 3 ขั้นตอน • รอรับได้ทันที
              </span>
              <h1 className="mt-2.5 text-2xl font-extrabold leading-snug text-stone-900 sm:text-3xl xl:text-4xl">
                {catalog.shopTagline}
              </h1>
              <p className="mt-2 text-xs leading-relaxed text-stone-600 sm:text-sm">
                เลือกรูปถ่าย วาดการ์ตูน เซ็นชื่อสด หรือใส่ข้อความได้เองบนจอ แล้วส่งเข้าคิวเครื่องเลเซอร์ทันที
              </p>
            </div>

            {/* Compact 3-Product Price Strip */}
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-2xl border border-stone-200 bg-white p-3 shadow-2xs">
                <div className="text-[11px] font-semibold text-stone-500">พวงกุญแจไม้</div>
                <div className="mt-0.5 text-lg font-extrabold text-stone-900 sm:text-xl">฿{catalog.keychainPrice}</div>
                <div className="text-[10px] text-stone-400">เลือกได้ 5 ทรง</div>
              </div>
              <div className="relative rounded-2xl border-2 border-amber-600 bg-amber-50/70 p-3 shadow-xs">
                <span className="absolute -top-2.5 right-2 rounded-full bg-amber-700 px-2 py-0.5 text-[9px] font-bold text-white">
                  ขายดี
                </span>
                <div className="text-[11px] font-bold text-amber-900">พวงกุญแจ + NFC</div>
                <div className="mt-0.5 text-lg font-extrabold text-amber-800 sm:text-xl">
                  ฿{catalog.keychainPrice + catalog.nfcAddonPrice}
                </div>
                <div className="text-[10px] text-amber-700">แตะมือถือเปิดลิงก์</div>
              </div>
              <div className="rounded-2xl border border-stone-200 bg-white p-3 shadow-2xs">
                <div className="text-[11px] font-semibold text-stone-500">ที่รองแก้วไม้</div>
                <div className="mt-0.5 text-lg font-extrabold text-stone-900 sm:text-xl">฿{catalog.coasterPrice}</div>
                <div className="text-[10px] text-stone-400">หลุมกลม 9 ซม.</div>
              </div>
            </div>

            {/* ONE Single Primary Tactile Button */}
            <button
              type="button"
              onClick={() => startFromLanding('keychain', true)}
              className="flex w-full items-center justify-center gap-2.5 rounded-2xl bg-amber-700 px-6 py-4 text-base font-extrabold text-white shadow-lg transition hover:bg-amber-800 active:scale-[0.99] sm:text-lg"
            >
              แตะเพื่อเริ่มออกแบบเลย
              <ArrowRight className="h-5 w-5" />
            </button>

            {/* Scannable Add LINE QR Code Card (no outbound click away from kiosk) */}
            <div className="flex items-center gap-4 rounded-2xl border border-emerald-200 bg-white p-3.5 shadow-xs">
              <div className="flex h-22 w-22 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-white p-1">
                {lineQrDataUrl ? (
                  <img src={lineQrDataUrl} alt="QR Code Add LINE" className="h-full w-full object-contain" />
                ) : (
                  <div className="h-full w-full rounded bg-stone-100" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <span className="inline-flex items-center rounded-full bg-[#06C755] px-2.5 py-0.5 text-[10px] font-bold text-white">
                  LINE • SCAN TO ADD
                </span>
                <div className="mt-1 text-sm font-bold text-stone-900">
                  สแกน QR ด้วยมือถือเพื่อ Add LINE ร้าน ({lineIdDisplay})
                </div>
                <p className="mt-0.5 text-[11px] text-stone-500">
                  ส่งรูปถ่ายจากมือถือเข้าแชทร้าน หรือสอบถามคิวงานเพิ่มเติมได้ทันที
                </p>
              </div>
            </div>
          </div>

          {/* Right: Viewport-Fitted Product Showcase Bento */}
          <div className="grid h-80 grid-cols-2 grid-rows-3 gap-3 sm:h-96 lg:col-span-6 lg:h-[calc(100vh-4rem)] lg:max-h-[720px]">
            <div className="relative col-span-2 row-span-2 overflow-hidden rounded-3xl border border-amber-200/70 bg-white shadow-sm">
              <img
                src={withUrlBase('/promo/hero-keychains.jpg')}
                alt="พวงกุญแจไม้เลเซอร์การ์ตูน"
                className="h-full w-full object-cover"
              />
              <span className="absolute bottom-3 left-3 rounded-full bg-white/90 px-3 py-1 text-xs font-bold text-stone-900 shadow-xs backdrop-blur-xs">
                พวงกุญแจไม้การ์ตูน & ลายเซ็น
              </span>
            </div>

            <div className="relative overflow-hidden rounded-2xl border border-amber-200/70 bg-white shadow-xs">
              <img
                src={withUrlBase('/promo/nfc-keychain-tap.jpg')}
                alt="แตะชิป NFC กับมือถือ"
                className="h-full w-full object-cover"
              />
              <span className="absolute bottom-2 left-2 rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-bold text-stone-900 shadow-xs">
                แตะ NFC เปิดลิงก์
              </span>
            </div>

            <div className="relative overflow-hidden rounded-2xl border border-amber-200/70 bg-white shadow-xs">
              <img
                src={withUrlBase('/promo/product-coaster-square.jpg')}
                alt="ที่รองแก้วไม้หลุมวงกลม"
                className="h-full w-full object-cover"
              />
              <span className="absolute bottom-2 left-2 rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-bold text-stone-900 shadow-xs">
                ที่รองแก้วหลุมกลม
              </span>
            </div>
          </div>
        </main>
      )}

      {/* STEP 1: CHOOSE PRODUCT & WOOD BLANK */}
      {step === 1 && (
        <main className="mx-auto max-w-4xl space-y-6 px-4 py-8">
          <div>
            <h1 className="text-2xl font-bold text-stone-900">ขั้นตอนที่ 1: เลือกสินค้าและทรงแผ่นไม้</h1>
            <p className="text-sm text-stone-500">เลือกประเภทสินค้า ทรงไม้ และตัวเลือก NFC ตามต้องการ</p>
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
                <div className="text-sm font-bold text-stone-900">{catalog.keychainLabel}</div>
                <div className="mt-1 text-xs text-stone-500">เริ่มต้น ฿{catalog.keychainPrice}</div>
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
                <div className="text-sm font-bold text-stone-900">{catalog.coasterLabel}</div>
                <div className="mt-1 text-xs text-stone-500">฿{catalog.coasterPrice}</div>
              </button>
            )}
          </div>

          {/* Presets Grid from Admin blankCatalog */}
          <div className="rounded-2xl border border-stone-200 bg-white p-5">
            <h2 className="mb-3 text-sm font-bold text-stone-800">เลือกรูปทรงแผ่นไม้และสต็อกคงเหลือ</h2>
            <div className="grid gap-2.5 sm:grid-cols-2">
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
                      ? `${(blank.widthMm / 10).toFixed(1)}×${(blank.heightMm / 10).toFixed(1)} ซม. • หลุม Ø ${(blank.innerCircleDiameterMm / 10).toFixed(1)} ซม.`
                      : `${(blank.widthMm / 10).toFixed(1)}×${(blank.heightMm / 10).toFixed(1)} ซม.`;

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
                          <span className="text-sm font-bold">{blank.label}</span>
                          {soldOut ? (
                            <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                              หมดชั่วคราว
                            </span>
                          ) : blank.stock > 0 ? (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                blank.stock <= 5
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              เหลือ {blank.stock} ชิ้น
                            </span>
                          ) : (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                              พร้อมทำ
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-xs text-stone-500">
                          {sizeText} • ฿{shapePrice}
                          {preset?.subtitle ? ` (${preset.subtitle})` : ''}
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
              className={`flex items-center justify-between gap-4 rounded-2xl border-2 p-5 ${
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
                    <span>ฝังชิป NFC อัจฉริยะ (+฿{catalog.nfcAddonPrice})</span>
                    {catalog.nfcStock === 0 ? (
                      <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                        ชิป NFC หมดชั่วคราว
                      </span>
                    ) : catalog.nfcStock > 0 ? (
                      <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-800">
                        เหลือ {catalog.nfcStock} ชิป
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-xs text-sky-800">
                    แตะพวงกุญแจกับหลังมือถือเพื่อเปิด IG, LINE, เพลง Spotify หรือรูปความทรงจำได้ทันที
                  </p>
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

          {/* Wood Tone */}
          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => setStep('landing')}
              className="flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
            >
              <ArrowLeft className="h-4 w-4" />
              กลับหน้าแรก
            </button>
            <button
              type="button"
              disabled={selectedBlankSoldOut}
              onClick={() => setStep(2)}
              className="flex items-center gap-2 rounded-xl bg-amber-700 px-6 py-3 text-sm font-bold text-white shadow-sm hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {selectedBlankSoldOut ? 'ทรงนี้หมดชั่วคราว กรุณาเลือกทรงอื่น' : `ถัดไป: ออกแบบลายเส้น (฿${unitPrice})`}
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </main>
      )}

      {/* STEP 2: GUIDED CUSTOMIZER */}
      {step === 2 && (
        <div className="mx-auto flex max-w-6xl flex-col gap-4 p-4 lg:flex-row">
          {/* Interactive Preview Canvas */}
          <div className="flex flex-1 flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs">
            <KeychainCanvas
              wood={wood}
              layers={layers}
              selectedLayerId={selectedLayerId}
              viewMode="wood"
              imageCache={imageCacheRef.current}
              renderTick={renderTick}
              onSelectLayer={handleSelectLayer}
              onUpdateLayer={(id, patch) =>
                setLayers((prev) => prev.map((l) => (l.id === id ? ({ ...l, ...patch } as Layer) : l)))
              }
              onDeleteLayer={(id) => {
                setLayers((prev) => prev.filter((l) => l.id !== id));
                if (selectedLayerId === id) setSelectedLayerId(null);
              }}
            />
          </div>

          {/* Simplified Customer Toolbox */}
          <aside className="flex w-full shrink-0 flex-col rounded-2xl border border-stone-200 bg-white shadow-xs lg:w-96">
            <div className="grid grid-cols-3 border-b border-stone-200 bg-stone-50 p-1">
              {(
                [
                  ['photo', 'รูป / การ์ตูน', <ImagePlus className="h-4 w-4" />],
                  ['signature', 'เซ็นชื่อสด', <PenTool className="h-4 w-4" />],
                  ['text', 'ชื่อ & ไอคอน', <Type className="h-4 w-4" />],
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
                      <img src={qrSession.qrDataUrl} alt="QR ส่งรูปจากมือถือ" className="h-full w-full object-contain" />
                    ) : (
                      <QrCode className="h-7 w-7 text-stone-400" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-700 px-2 py-0.5 text-[10px] font-bold text-white">
                        <Smartphone className="h-3 w-3" />
                        สแกนส่งรูปจากมือถือ
                      </span>
                      <button
                        type="button"
                        onClick={createQrUploadSession}
                        className="flex items-center gap-1 text-[10px] font-semibold text-emerald-800 hover:underline"
                        title="สร้าง QR ใหม่"
                      >
                        <RefreshCw className="h-3 w-3" />
                        QR ใหม่
                      </button>
                    </div>
                    <p className="mt-1 text-[11px] font-semibold leading-snug text-stone-800">
                      เปิดกล้องมือถือสแกนเพื่อส่งรูปหรือลายเซ็นเข้าจอนี้ทันที (ไม่ต้องต่อสาย)
                    </p>
                    {qrReceivedToast && (
                      <div className="mt-1.5 inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                        <Check className="h-3 w-3" />
                        {qrReceivedToast}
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
                    อัปโหลดรูปของคุณ (คน / สัตว์เลี้ยง / โลโก้)
                  </button>
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handlePhotoUpload(e, false)}
                  />

                  {catalog.enableCustomerAi !== false && (
                    <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/50 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1 font-bold text-stone-900">
                          <Sparkles className="h-3.5 w-3.5 text-amber-700" />
                          แปลงภาพเป็นการ์ตูนอัตโนมัติ (AI)
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            catalog.aiAvailable
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {catalog.aiAvailable ? 'AI การ์ตูนพร้อมใช้งาน' : 'รอตั้งค่า AI ที่หน้า Admin'}
                        </span>
                      </div>

                      <input
                        type="text"
                        value={aiHint}
                        onChange={(e) => setAiHint(e.target.value)}
                        placeholder="คำสั่งเพิ่มเติมให้ AI (ไม่บังคับ) เช่น ใส่แว่น / ยิ้มกว้าง / วาดเฉพาะหน้า"
                        className="w-full rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-[11px] outline-none focus:border-amber-600"
                      />

                      {Object.keys(generatedStyleCache).length > 0 && (
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800">
                          เซฟภาพที่เจนไว้แล้ว — กดสลับดูสไตล์ที่เจนแล้วได้ฟรี ไม่เสียเครดิตเพิ่ม
                        </div>
                      )}

                      <div className="space-y-1.5">
                        {catalog.styles.map((s) => {
                          const styleCacheKey = `${s.id}::${aiHint.trim()}`;
                          const isCached = Boolean(generatedStyleCache[styleCacheKey]);
                          const isActive = activeAiStyleKey === styleCacheKey && isCached;
                          const isLoading = aiLoadingStyle === s.id;
                          const rerollsRemaining = Math.max(
                            0,
                            MAX_CUSTOMER_REROLLS_PER_STYLE - (rerolledStyleKeys[styleCacheKey] ?? 0),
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
                                    ✓ กำลังใช้แบบนี้อยู่
                                  </span>
                                ) : isCached ? (
                                  <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                                    ✓ เจนแล้ว • กดสลับฟรี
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
                                    {rerollsRemaining > 0
                                      ? 'ยังไม่ถูกใจ? ลองวาดใหม่ได้ 1 ครั้ง'
                                      : 'เซฟภาพล่าสุดของรูปนี้ไว้แล้ว'}
                                  </span>
                                  {rerollsRemaining > 0 && (
                                    <button
                                      type="button"
                                      disabled={Boolean(aiLoadingStyle)}
                                      onClick={() => handleRunCustomerAi(s.id, true)}
                                      className="inline-flex items-center gap-1 rounded-md border border-stone-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-stone-700 hover:border-amber-500 hover:text-amber-800 disabled:opacity-50"
                                    >
                                      <RotateCcw className="h-2.5 w-2.5" />
                                      วาดใหม่ (เหลือ {rerollsRemaining} ครั้ง)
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
                    <div className="font-bold text-stone-700">ปรับลายเส้นทันที (ไม่ต้องรอ AI):</div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          ['sketch', 'สเก็ตช์รูปถ่าย'],
                          ['threshold', 'โลโก้คมชัด'],
                          ['stamp', 'ตรายางเข้ม'],
                        ] as const
                      ).map(([mode, label]) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => {
                            if (sourcePhotoUrl) {
                              addOrReplaceImageLayer(sourcePhotoUrl, 'artwork', mode, label, true);
                            }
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
                    เปิดกระดานเซ็นชื่อสดบนหน้าจอ
                  </button>
                  <button
                    type="button"
                    onClick={() => sigInputRef.current?.click()}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white py-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                  >
                    <Upload className="h-4 w-4" />
                    อัปโหลดรูปลายเซ็นที่เขียนบนกระดาษ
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
                    <label className="font-bold text-stone-800">เพิ่มชื่อ / ข้อความ</label>
                    <div className="mt-1.5 flex gap-2">
                      <input
                        type="text"
                        value={textInput}
                        onChange={(e) => setTextInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleAddText();
                        }}
                        placeholder="พิมพ์ชื่อ เช่น Pim ♡"
                        className="flex-1 rounded-xl border border-stone-300 px-3 py-2 outline-none focus:border-amber-600"
                      />
                      <button
                        type="button"
                        onClick={handleAddText}
                        className="flex items-center gap-1 rounded-xl bg-amber-700 px-3.5 font-bold text-white hover:bg-amber-800"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        เพิ่ม
                      </button>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-1">
                      <label className="font-bold text-stone-800">เลือกฟอนต์</label>
                      {selectedLayer?.type === 'text' && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                          กดเปลี่ยนฟอนต์ได้ทันที
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 grid max-h-36 grid-cols-2 gap-1.5 overflow-y-auto">
                      {FONT_OPTIONS.map((f) => {
                        const activeFont =
                          selectedLayer?.type === 'text' ? selectedLayer.fontFamily : selectedFont;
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
                            <div className="truncate text-[10px] text-stone-500">{f.label}</div>
                            <div className="truncate text-sm" style={{ fontFamily: `"${f.fontFamily}", sans-serif` }}>
                              {f.sample}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="flex items-center gap-1 font-bold text-stone-800">
                      <Smile className="h-3.5 w-3.5 text-amber-600" />
                      เพิ่มไอคอนน่ารัก
                    </label>
                    <div className="mt-1.5 grid grid-cols-5 gap-1.5">
                      {LASER_STICKERS.slice(0, 15).map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          title={st.label}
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
                    <span className="font-bold text-amber-950">กำลังเลือก: {selectedLayer.name}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setLayers((prev) => prev.filter((l) => l.id !== selectedLayer.id));
                        setSelectedLayerId(null);
                      }}
                      className="flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:underline"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      ลบชิ้นนี้
                    </button>
                  </div>
                  {selectedLayer.type === 'text' && (
                    <div className="space-y-2.5 border-t border-amber-200/80 pt-2">
                      <div>
                        <label className="text-[10px] font-semibold text-stone-600">ข้อความบนไม้</label>
                        <input
                          type="text"
                          value={selectedLayer.text}
                          onChange={(e) => handleUpdateSelectedTextLayer({ text: e.target.value })}
                          className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-amber-600"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between text-[10px] font-semibold text-stone-600">
                          <span>เปลี่ยนฟอนต์</span>
                          <select
                            value={selectedLayer.fontFamily}
                            onChange={(e) => handleUpdateSelectedTextLayer({ fontFamily: e.target.value })}
                            className="max-w-44 rounded-lg border border-stone-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-stone-800 outline-none focus:border-amber-600"
                          >
                            {FONT_OPTIONS.map((f) => (
                              <option key={f.id} value={f.fontFamily}>
                                {f.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="mt-1.5 flex gap-1.5 overflow-x-auto pb-1">
                          {FONT_OPTIONS.map((f) => (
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
                              <div className="text-[9px] text-stone-500">{f.label.split(' ')[0]}</div>
                              <div className="text-xs" style={{ fontFamily: `"${f.fontFamily}", sans-serif` }}>
                                {selectedLayer.text || f.sample}
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <div className="flex justify-between text-[10px] text-stone-600">
                            <span>ขนาดตัวอักษร</span>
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
                            <span>ดัดโค้งข้อความ</span>
                            <span className="font-mono font-bold">
                              {selectedLayer.arc === 0 ? 'ตรง' : `${selectedLayer.arc > 0 ? '+' : ''}${selectedLayer.arc}%`}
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
                        ตัวหนา (เส้นเข้มขึ้น)
                      </label>
                    </div>
                  )}
                  {selectedLayer.type === 'image' && (
                    <div className="space-y-2 border-t border-amber-200/80 pt-2">
                      <div className="flex items-center gap-1 text-[11px] font-bold text-amber-900">
                        <Sliders className="h-3.5 w-3.5" />
                        ปรับความคมเข้มลายเส้น
                      </div>
                      {selectedLayer.processOptions.mode === 'signature' ? (
                        <div>
                          <div className="flex justify-between text-[10px] text-stone-600">
                            <span>ความไวเส้นปากกา (Threshold)</span>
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
                            <span>ความเข้มลายเส้น</span>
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
                          <span>ความหนาเส้น</span>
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

            <div className="space-y-2 border-t border-stone-200 bg-stone-50 p-4">
              <button
                type="button"
                disabled={layers.length === 0}
                onClick={handleAddCurrentToCartAndContinue}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                ใส่ตะกร้า &amp; ออกแบบอีกแบบ{cartItems.length > 0 ? ` (มีแล้ว ${cartItems.length} แบบ)` : ''}
              </button>
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="flex items-center gap-1 rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  เปลี่ยนทรง
                </button>
                <button
                  type="button"
                  disabled={checkoutItems.length === 0}
                  onClick={goToStep3}
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-700 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-amber-800 disabled:opacity-50"
                >
                  ถัดไป: ยืนยันสั่งทำ{checkoutItems.length > 1 ? ` (${checkoutItems.length} แบบ)` : ''}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* STEP 3: REVIEW & SUBMIT ORDER */}
      {step === 3 && (
        <main className="mx-auto grid max-w-5xl gap-6 px-4 py-8 lg:grid-cols-12">
          {/* LEFT: CART DESIGNS & SUMMARY */}
          <div className="space-y-4 lg:col-span-6">
            <div className="rounded-3xl border border-stone-200 bg-white p-5 shadow-xs">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-stone-900">
                    รายการในตะกร้า ({checkoutItems.length} แบบ)
                  </h2>
                  <p className="text-[11px] text-stone-500">
                    ปรับจำนวนหรือเพิ่มลิงก์ชิป NFC ได้แยกตามแต่ละแบบ
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAddCurrentToCartAndContinue}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100"
                >
                  <Plus className="h-3.5 w-3.5" />
                  เพิ่มแบบอื่นอีกชิ้น
                </button>
              </div>

              {checkoutItems.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-stone-300 bg-stone-50 p-6 text-center text-xs text-stone-500">
                  ยังไม่มีชิ้นงานในรายการ กรุณากลับไปออกแบบอย่างน้อย 1 ชิ้น
                </div>
              ) : (
                <div className="space-y-3">
                  {checkoutItems.map((item, itemIdx) => {
                    const isActiveItem = item.id === '__active__';
                    const totalBytes = estimateTotalNtag213Bytes(item.nfcLinks);
                    const overBytes = totalBytes > NTAG213_MAX_BYTES;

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
                        setNfcLinks([{ label: 'Instagram', url: '' }]);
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
                            alt={item.woodShape}
                            className="h-20 w-20 shrink-0 rounded-xl border border-stone-200 bg-white object-contain p-1"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="rounded-md bg-stone-200 px-1.5 py-0.5 text-[10px] font-bold text-stone-700">
                                    แบบที่ {itemIdx + 1}
                                  </span>
                                  <span className="text-sm font-bold text-stone-900">{item.woodShape}</span>
                                </div>
                                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-stone-500">
                                  <span>฿{item.unitPrice.toLocaleString()} / ชิ้น</span>
                                  <span>•</span>
                                  <span className={item.hasNfc ? 'font-semibold text-sky-700' : ''}>
                                    {item.hasNfc ? 'มีชิป NFC' : 'ไม่มี NFC'}
                                  </span>
                                </div>
                                {item.engravedText && (
                                  <div className="mt-0.5 truncate text-[11px] text-stone-500">
                                    ข้อความ: "{item.engravedText}"
                                  </div>
                                )}
                              </div>
                              {checkoutItems.length > 1 && (
                                <button
                                  type="button"
                                  onClick={removeItem}
                                  className="rounded-lg p-1.5 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                                  title="ลบแบบนี้ออกจากตะกร้า"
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
                              <span className="text-[11px] font-bold text-sky-950">
                                ลิงก์ชิป NFC (NTAG213 • เพิ่มได้หลายลิงก์)
                              </span>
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
                                  เพิ่มลิงก์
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
                                          {preset}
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
                                      placeholder="https://instagram.com/... หรือ LINE / Spotify"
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
                                        title="ลบลิงก์นี้"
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
                                ความจุชิป NTAG213: <strong>{totalBytes}</strong> / {NTAG213_MAX_BYTES} bytes
                              </span>
                              {overBytes && <span>เกิน 1 ชิป NTAG213 แนะนำย่อลิงก์หรือแยกหลายชิ้น</span>}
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
                    ค่าสินค้า ({checkoutItems.reduce((sum, i) => sum + i.quantity, 0)} ชิ้น •{' '}
                    {checkoutItems.length} แบบ):
                  </span>
                  <span className="font-semibold text-stone-900">฿{subtotalPrice.toLocaleString()}</span>
                </div>
                {deliveryMethod === 'shipping' && activeShippingFee > 0 && (
                  <div className="flex justify-between text-sky-800">
                    <span>ค่าจัดส่งกลับบ้าน:</span>
                    <span className="font-semibold">+฿{activeShippingFee.toLocaleString()}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-stone-200 pt-2 text-base">
                  <span className="font-bold text-stone-900">ยอดชำระรวมทั้งหมด:</span>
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
            <h1 className="text-xl font-bold text-stone-900">ขั้นตอนที่ 3: กรอกรายละเอียด & ชำระเงิน</h1>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="font-bold text-stone-700">ชื่อของคุณลูกค้า *</label>
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="เช่น คุณพิม / น้องมิน"
                  className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm outline-none focus:border-amber-600"
                />
              </div>

              <div>
                <label className="font-bold text-stone-700">เบอร์โทร หรือ LINE ID</label>
                <input
                  type="text"
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder="เช่น 08x-xxx-xxxx หรือ @line"
                  className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 text-sm outline-none focus:border-amber-600"
                />
              </div>
            </div>

            {/* Delivery Method Selector */}
            <div className="space-y-2 rounded-2xl border border-stone-200 bg-stone-50/70 p-3.5">
              <label className="flex items-center gap-1.5 font-bold text-stone-800">
                <Truck className="h-4 w-4 text-amber-700" />
                วิธีรับสินค้า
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
                    <div className="font-bold">รับที่บูธหน้าร้าน</div>
                    <div className="text-[11px] text-stone-500">รอรับฟรี ไม่มีค่าจัดส่ง</div>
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
                    <div className="font-bold">ส่งกลับบ้าน (+฿{catalog.shippingFee})</div>
                    <div className="text-[11px] text-stone-500">จัดส่งพัสดุถึงหน้าบ้าน</div>
                  </button>
                </div>
              ) : (
                <div className="rounded-xl border border-stone-200 bg-white px-3 py-2 text-stone-700">
                  รับสินค้าที่บูธหน้าร้าน (ฟรี)
                </div>
              )}

              {catalog.enableShipping && deliveryMethod === 'shipping' && (
                <div className="pt-1">
                  <label className="font-bold text-stone-700">ที่อยู่สำหรับจัดส่ง *</label>
                  <textarea
                    required
                    rows={3}
                    value={shippingAddress}
                    onChange={(e) => setShippingAddress(e.target.value)}
                    placeholder="ชื่อผู้รับ • เบอร์โทร • บ้านเลขที่ ถนน แขวง/ตำบล เขต/อำเภอ จังหวัด รหัสไปรษณีย์"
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
                  วิธีชำระเงิน
                </label>
                <select
                  value={paymentStatus}
                  onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                  className="rounded-xl border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-800"
                >
                  <option value="transfer">สแกนโอน / PromptPay</option>
                  <option value="cash">เงินสดหน้าร้าน</option>
                  <option value="unpaid">ชำระตอนรับของ</option>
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
                      สแกนโอนผ่าน PromptPay ยอดสุทธิ ฿{grandTotal.toLocaleString()}
                    </div>
                    <div className="flex flex-col items-center gap-3 rounded-xl border border-emerald-100 bg-emerald-50/40 p-3 sm:flex-row">
                      {promptPayQrDataUrl ? (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedQrModal({
                              title: 'สแกนจ่ายผ่าน PromptPay',
                              subtitle: 'เปิดแอปธนาคารแล้วสแกน QR นี้เพื่อโอนเงิน',
                              qrDataUrl: promptPayQrDataUrl,
                              amount: grandTotal,
                              accountName: catalog.promptPayName || undefined,
                              promptPayId: catalog.promptPayId || undefined,
                            })
                          }
                          className="group relative shrink-0 rounded-2xl border border-stone-200 bg-white p-2 text-center transition hover:border-emerald-400 hover:shadow-sm"
                          title="คลิกเพื่อขยาย QR เต็มจอ"
                        >
                          <img
                            src={promptPayQrDataUrl}
                            alt="PromptPay QR"
                            className="h-36 w-36 rounded-lg object-contain"
                          />
                          <span className="mt-1.5 inline-flex items-center justify-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-900 group-hover:bg-emerald-200">
                            <Maximize2 className="h-3 w-3" />
                            ขยาย QR (฿{grandTotal.toLocaleString()})
                          </span>
                        </button>
                      ) : (
                        <div className="flex h-32 w-32 shrink-0 items-center justify-center rounded-2xl border border-dashed border-stone-300 bg-stone-50 p-3 text-center text-[11px] text-stone-500">
                          สอบถาม QR พร้อมเพย์จากพนักงานที่บูธ
                        </div>
                      )}

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-xs font-bold text-stone-900">
                          เปิดแอปธนาคารสแกน QR เพื่อชำระเงิน
                        </div>
                        {catalog.promptPayName && (
                          <div className="text-[11px] text-stone-600">
                            ชื่อบัญชี: <strong className="text-stone-900">{catalog.promptPayName}</strong>
                          </div>
                        )}
                        {catalog.promptPayId && (
                          <div className="font-mono text-[11px] text-stone-600">
                            พร้อมเพย์: <strong className="text-stone-900">{formatPromptPayIdDisplay(catalog.promptPayId)}</strong>
                          </div>
                        )}
                        <p className="text-[11px] text-stone-500">
                          หลังโอนสำเร็จ บันทึกภาพสลิปไว้แล้วแนบในขั้นที่ 2 ด้านล่าง
                        </p>
                        {promptPayQrDataUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedQrModal({
                                title: 'สแกนจ่ายผ่าน PromptPay',
                                subtitle: 'เปิดแอปธนาคารแล้วสแกน QR นี้เพื่อโอนเงิน',
                                qrDataUrl: promptPayQrDataUrl,
                                amount: grandTotal,
                                accountName: catalog.promptPayName || undefined,
                                promptPayId: catalog.promptPayId || undefined,
                              })
                            }
                            className="mt-1 inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100"
                          >
                            <Maximize2 className="h-3 w-3" />
                            ขยาย QR เต็มจอ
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
                      แนบสลิปโอนเงิน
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
                                  title: 'สแกนแนบสลิปโอนเงินจากมือถือ',
                                  subtitle: 'เปิดกล้องมือถือสแกน QR นี้เพื่ออัปโหลดภาพสลิปเข้าหน้าจอทันที',
                                  qrDataUrl: slipQrSession.qrDataUrl,
                                })
                              }
                              className="h-full w-full cursor-zoom-in"
                              title="คลิกเพื่อขยาย QR"
                            >
                              <img
                                src={slipQrSession.qrDataUrl}
                                alt="QR สแกนส่งสลิปจากมือถือ"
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
                              สแกนแนบสลิปจากมือถือ
                            </span>
                            <button
                              type="button"
                              onClick={createSlipQrUploadSession}
                              className="flex items-center gap-1 text-[10px] font-semibold text-sky-800 hover:underline"
                              title="สร้าง QR แนบสลิปใหม่"
                            >
                              <RefreshCw className="h-3 w-3" />
                              QR ใหม่
                            </button>
                          </div>
                          <p className="mt-1 text-[11px] font-semibold leading-snug text-stone-800">
                            โอนเสร็จแล้ว เปิดกล้องมือถือสแกน QR นี้เพื่อส่งรูปสลิปเข้าหน้าจอนี้ทันที
                          </p>
                          {slipQrReceivedToast && (
                            <div className="mt-1.5 inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                              <Check className="h-3 w-3" />
                              {slipQrReceivedToast}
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
                        {paymentSlipDataUrl ? 'เปลี่ยนรูปสลิป' : 'แนบสลิปจากเครื่องนี้'}
                      </button>
                      {paymentSlipDataUrl && (
                        <button
                          type="button"
                          onClick={() => setPaymentSlipDataUrl('')}
                          className="rounded-xl border border-stone-300 px-2.5 py-2 text-[11px] font-semibold text-stone-600 hover:bg-stone-50"
                        >
                          ลบรูปสลิป
                        </button>
                      )}
                    </div>

                    {paymentSlipDataUrl && (
                      <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5">
                        <img
                          src={paymentSlipDataUrl}
                          alt="สลิปโอนเงิน"
                          className="h-14 w-14 rounded-lg border border-emerald-200 bg-white object-cover"
                        />
                        <div className="text-[11px] font-semibold text-emerald-900">
                          แนบสลิปเรียบร้อยแล้ว จะส่งให้แอดมินตรวจสอบพร้อมออเดอร์อัตโนมัติ
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div>
              <label className="font-bold text-stone-700">หมายเหตุถึงช่าง (ไม่บังคับ)</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="เช่น ขอถุงของขวัญ / มารับอีก 15 นาที"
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
                ← แก้แบบ
              </button>
              <button
                type="submit"
                disabled={submitting || checkoutItems.length === 0}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-amber-700 py-3 text-sm font-bold text-white shadow-sm hover:bg-amber-800 disabled:opacity-50"
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                ยืนยันส่งแบบสั่งทำ (฿{grandTotal.toLocaleString()})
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
            <h1 className="mt-3 text-2xl font-extrabold text-stone-900">ส่งแบบเข้าคิวเรียบร้อยแล้ว!</h1>
            <p className="mt-1 text-xs text-stone-500">
              {receipt.deliveryMethod === 'shipping'
                ? 'ร้านได้รับออเดอร์และที่อยู่จัดส่งแล้ว เตรียมผลิตและแจ้งเลขพัสดุให้ทราบครับ'
                : 'แจ้งหมายเลขคิวด้านล่างกับพนักงานที่บูธได้เลยครับ'}
            </p>

            <div className="my-5 rounded-2xl bg-amber-50 px-4 py-4 ring-1 ring-amber-200">
              <div className="text-xs font-semibold text-amber-800">
                หมายเลขคิวของคุณ
                {receipt.queueNumbers.length > 1 ? ` (${receipt.queueNumbers.length} แบบ)` : ''}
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
                      <span className="truncate font-bold text-stone-900">{item.woodShape}</span>
                    </div>
                    <div className="text-[11px] text-stone-500">
                      {item.quantity} ชิ้น {item.hasNfc ? '• มีชิป NFC' : ''}
                    </div>
                  </div>
                  <div className="font-bold text-stone-900">฿{item.totalPrice.toLocaleString()}</div>
                </div>
              ))}
            </div>

            <div className="space-y-1.5 rounded-2xl bg-stone-50 p-4 text-left text-xs">
              <div className="flex justify-between">
                <span className="text-stone-500">ชื่อลูกค้า:</span>
                <span className="font-bold text-stone-900">{receipt.customerName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">วิธีรับสินค้า:</span>
                <span className="font-semibold text-stone-800">
                  {receipt.deliveryMethod === 'shipping'
                    ? `ส่งกลับบ้าน (+฿${receipt.shippingFee.toLocaleString()})`
                    : 'รับที่บูธหน้าร้าน'}
                </span>
              </div>
              {receipt.deliveryMethod === 'shipping' && receipt.shippingAddress && (
                <div className="rounded-xl bg-white p-2.5 text-[11px] text-stone-600 ring-1 ring-stone-200">
                  <strong className="text-stone-800">ที่อยู่จัดส่ง:</strong> {receipt.shippingAddress}
                </div>
              )}
              <div className="flex justify-between border-t border-stone-200 pt-2 text-sm font-bold text-amber-800">
                <span>ยอดรวมทั้งหมด:</span>
                <span>฿{receipt.grandTotal.toLocaleString()}</span>
              </div>
            </div>

            <div className="mt-6 flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={resetForNewOrder}
                className="flex-1 rounded-xl bg-amber-700 py-3 text-xs font-bold text-white hover:bg-amber-800"
              >
                ออกแบบชิ้นต่อไป
              </button>
              <button
                type="button"
                onClick={() => setStep('landing')}
                className="rounded-xl border border-stone-300 px-4 py-3 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                กลับหน้าแรก
              </button>
            </div>
          </div>
        </main>
      )}

      <SignaturePadModal
        open={showSignaturePad}
        onClose={() => setShowSignaturePad(false)}
        onConfirmSignature={(dataUrl) => {
          addOrReplaceImageLayer(dataUrl, 'signature', 'threshold', 'ลายเซ็นสด', false);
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
                title="ปิดหน้าต่าง"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex flex-col items-center bg-stone-50 px-6 py-6 text-center">
              {typeof expandedQrModal.amount === 'number' && (
                <div className="mb-3 rounded-full bg-emerald-100 px-4 py-1 text-sm font-black text-emerald-900">
                  ยอดชำระ ฿{expandedQrModal.amount.toLocaleString()}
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
                      ชื่อบัญชี: <strong className="text-stone-950">{expandedQrModal.accountName}</strong>
                    </div>
                  )}
                  {expandedQrModal.promptPayId && (
                    <div className="font-mono">
                      พร้อมเพย์:{' '}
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
                ปิดหน้าต่าง QR
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
