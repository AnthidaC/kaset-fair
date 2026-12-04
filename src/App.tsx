import { useCallback, useEffect, useRef, useState } from 'react';
import { BackLogoPage } from './components/BackLogoPage';
import { BannerStudio } from './components/BannerStudio';
import { CustomerPortal } from './components/CustomerPortal';
import { CustomerPreviewModal } from './components/CustomerPreviewModal';
import { Header, type AppPage } from './components/Header';
import { JigLaserPage } from './components/JigLaserPage';
import { KeychainCanvas } from './components/KeychainCanvas';
import { LeftPanel, type LeftTab } from './components/LeftPanel';
import { MobileUploadPage } from './components/MobileUploadPage';
import { OrderDesignBar } from './components/OrderDesignBar';
import { OrderTracker } from './components/OrderTracker';
import { RightPanel } from './components/RightPanel';
import { SettingsModal } from './components/SettingsModal';
import { ShopSettingsPage } from './components/ShopSettingsPage';
import { SignaturePadModal } from './components/SignaturePadModal';
import type { LaserSticker } from './data/stickers';
import {
  createDefaultWoodConfig,
  createWoodConfigFromShapeLabel,
  getWoodHoleGeometry,
  getWoodInnerCircleGeometry,
  getWoodSvgOutlinePath,
  WOOD_PRESETS,
} from './data/woodPresets';
import type {
  ImageLayer,
  ImageProcessMode,
  ImageProcessOptions,
  Layer,
  OrderDraftFromStudio,
  OrderItem,
  OrderSummary,
  PendingBackLogoJigBatch,
  PublicSettings,
  SavedDesignSnapshot,
  StickerLayer,
  StylePresetInfo,
  TextLayer,
  ViewMode,
  WoodConfig,
} from './types';
import { renderKeychainCanvas } from './utils/canvasRenderer';
import {
  createSamplePortraitDataUrl,
  createSampleSignatureDataUrl,
  fileToDataUrl,
  processImageForLaser,
  resizeImageForUpload,
} from './utils/imageProcessing';
import { addPngDpiMetadata } from './utils/pngDpi';
import { getAppPath, withUrlBase } from './utils/urlBase';

const STORAGE_KEY_SAVED = 'woodlaser_saved_designs_v1';

const FALLBACK_STYLES: StylePresetInfo[] = [
  {
    id: 'cute-doodle',
    name: 'จิบิแก้มป่องน่ารัก',
    badge: 'ขายดี • คน/สัตว์/วิว',
    description: 'หน้ากลมตาโตน่ารัก ขีดแก้ม ผมดำคม เก็บเอกลักษณ์ครบ ถ้าเป็นรูปวิว/สิ่งของจะวาดเป็นการ์ตูนน่ารักให้เอง',
    defaultPrompt: '',
    activePrompt: '',
  },
  {
    id: 'korean-outline',
    name: 'มินิมอลเกาหลีเส้นขาว',
    badge: 'ผมขาวคลีน • เลเซอร์ไว',
    description: 'เส้นขอบล้วนไม่ถมดำ ตาจุดจิ๋ว ไร้รูจมูก ทั้งคน สัตว์เลี้ยง และรูปวิว ยิงเลเซอร์ไวและคลีนบนไม้',
    defaultPrompt: '',
    activePrompt: '',
  },
  {
    id: 'chibi-sticker',
    name: 'สติกเกอร์ไลน์เส้นหนา',
    badge: 'เส้นหนา • ชัดแม้ 3 ซม.',
    description: 'หน้ากลมแก้มป่อง เส้นหนาอวบ เห็นชัดแม้บนพวงกุญแจจิ๋ว 3 ซม. ใช้ได้ทั้งคน สัตว์ และวิว',
    defaultPrompt: '',
    activePrompt: '',
  },
  {
    id: 'minimal-sketch',
    name: 'มินิมอลพอร์ตเทรต & วิว',
    badge: 'เรียบหรู • รูปคู่/วิว/รับปริญญา',
    description: 'คงสัดส่วนสมจริงขึ้น ลายเส้นสะอาดเรียบหรู เหมาะกับรูปคู่ ครอบครัว วิวทิวทัศน์ รับปริญญา และโลโก้',
    defaultPrompt: '',
    activePrompt: '',
  },
  {
    id: 'full-sketch',
    name: 'สเก็ตช์เต็มภาพ (ปรับแสงเงา)',
    badge: 'ครบทั้งภาพ • มีมิติแสงเงา',
    description: 'เก็บองค์ประกอบเต็มทั้งภาพ (คน + ฉากหลัง/วิว) ปรับแสงเงาให้สมดุลเป็นลายเส้นปากกาสำหรับเลเซอร์ไม้',
    defaultPrompt: '',
    activePrompt: '',
  },
];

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

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function App() {
  const path = typeof window !== 'undefined' ? getAppPath() : '/';
  const uploadMatch = path.match(/^\/upload\/([a-zA-Z0-9_-]+)/);
  if (uploadMatch) {
    return <MobileUploadPage sessionId={uploadMatch[1]} />;
  }
  if (path.startsWith('/shop') || path.startsWith('/customer')) {
    return <CustomerPortal />;
  }
  return <AdminStudioApp />;
}

function AdminStudioApp() {
  const [activePage, setActivePage] = useState<AppPage>('studio');
  const [jigMounted, setJigMounted] = useState(false);
  const [pendingJigOrder, setPendingJigOrder] = useState<{
    order: OrderItem;
    designId?: string;
    loadAllDesigns?: boolean;
    nonce: number;
  } | null>(null);
  const [pendingBackLogoBatch, setPendingBackLogoBatch] = useState<PendingBackLogoJigBatch | null>(null);
  const [wood, setWood] = useState<WoodConfig>(() => createDefaultWoodConfig());
  const [layers, setLayers] = useState<Layer[]>([]);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('wood');
  const [activeTab, setActiveTab] = useState<LeftTab>('image');

  const [styles, setStyles] = useState<StylePresetInfo[]>(FALLBACK_STYLES);
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [lanUrls, setLanUrls] = useState<string[]>([]);

  const [aiLoadingStyle, setAiLoadingStyle] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [generatedStyleCacheByLayer, setGeneratedStyleCacheByLayer] = useState<
    Record<string, Record<string, { dataUrl: string; modelUsed?: string }>>
  >({});
  const [activeAiStyleKeyByLayer, setActiveAiStyleKeyByLayer] = useState<Record<string, string | null>>({});

  const [exportName, setExportName] = useState('Mom-keychain');
  const [includeCutOutline, setIncludeCutOutline] = useState(true);
  const [exportingType, setExportingType] = useState<'svg' | 'png' | 'mockup' | null>(null);

  const [showSettings, setShowSettings] = useState(false);
  const [showCustomerPreview, setShowCustomerPreview] = useState(false);
  const [showSignaturePad, setShowSignaturePad] = useState(false);
  const [openSheetModalNonce, setOpenSheetModalNonce] = useState(0);

  const [savedDesigns, setSavedDesigns] = useState<SavedDesignSnapshot[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_SAVED);
      return raw ? (JSON.parse(raw) as SavedDesignSnapshot[]) : [];
    } catch {
      return [];
    }
  });

  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [orderSummary, setOrderSummary] = useState<OrderSummary>({
    totalOrders: 0,
    activeQueueCount: 0,
    doneCount: 0,
    totalUnits: 0,
    totalRevenue: 0,
    totalCost: 0,
    totalProfit: 0,
    paidRevenue: 0,
  });
  const [orderDraft, setOrderDraft] = useState<OrderDraftFromStudio | null>(null);
  const [activeOrderId, setActiveOrderId] = useState<string | null>(null);
  const [activeOrderDesignId, setActiveOrderDesignId] = useState<string | null>(null);
  const [activeDesignLabel, setActiveDesignLabel] = useState('แบบที่ 1');
  const [activeDesignCopies, setActiveDesignCopies] = useState(1);
  const [savingOrderDesign, setSavingOrderDesign] = useState(false);

  const activeOrder = activeOrderId ? orders.find((o) => o.id === activeOrderId) ?? null : null;

  const artworkLayers = layers.filter((l): l is ImageLayer => l.type === 'image' && l.kind === 'artwork');
  const selectedLayer = layers.find((l) => l.id === selectedLayerId) ?? null;
  const activeArtworkLayer: ImageLayer | null =
    selectedLayer?.type === 'image' && selectedLayer.kind === 'artwork'
      ? selectedLayer
      : (artworkLayers[artworkLayers.length - 1] ?? null);
  const activeGeneratedStyleCache = activeArtworkLayer
    ? (generatedStyleCacheByLayer[activeArtworkLayer.id] ?? {})
    : {};
  const activeAiStyleKey = activeArtworkLayer
    ? (activeAiStyleKeyByLayer[activeArtworkLayer.id] ?? null)
    : null;

  const [toast, setToast] = useState<string | null>(null);
  const [renderTick, setRenderTick] = useState(0);
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  // Cache images for synchronous canvas rendering
  const ensureCachedImages = useCallback((layerList: Layer[]) => {
    const cache = imageCacheRef.current;
    for (const layer of layerList) {
      if (layer.type !== 'image') continue;
      for (const src of [layer.processedBwDataUrl, layer.processedAlphaDataUrl]) {
        if (!src || cache.has(src)) continue;
        const img = new Image();
        img.onload = () => setRenderTick((t) => t + 1);
        img.src = src;
        cache.set(src, img);
      }
    }
  }, []);

  useEffect(() => {
    ensureCachedImages(layers);
  }, [layers, ensureCachedImages]);

  // Trigger canvas re-render once Google Fonts finish loading
  useEffect(() => {
    let mounted = true;
    document.fonts.ready.then(() => {
      if (mounted) setRenderTick((t) => t + 1);
    });
    const onFontsDone = () => setRenderTick((t) => t + 1);
    document.fonts.addEventListener('loadingdone', onFontsDone);
    return () => {
      mounted = false;
      document.fonts.removeEventListener('loadingdone', onFontsDone);
    };
  }, []);

  const knownOrderIdsRef = useRef<Set<string> | null>(null);

  const refreshOrders = useCallback(
    async (notifyNew: boolean) => {
      try {
        const res = await fetch(withUrlBase('/api/orders'));
        if (!res.ok) return;
        const d = (await res.json()) as { orders?: OrderItem[]; summary?: OrderSummary };
        if (d.orders) {
          const incomingIds = new Set(d.orders.map((o) => o.id));
          if (notifyNew && knownOrderIdsRef.current) {
            const newCustomerOrders = d.orders.filter((o) => !knownOrderIdsRef.current!.has(o.id));
            if (newCustomerOrders.length > 0) {
              const latest = newCustomerOrders[0];
              showToast(`มีออเดอร์ใหม่เข้าคิว ${latest.queueNo} (${latest.customerName})!`);
            }
          }
          knownOrderIdsRef.current = incomingIds;
          setOrders(d.orders);
        }
        if (d.summary) setOrderSummary(d.summary);
      } catch {
        // ignore poll error
      }
    },
    [showToast],
  );

  // Load backend config, styles, LAN info, and auto-poll orders every 5s
  useEffect(() => {
    fetch(withUrlBase('/api/styles'))
      .then((r) => r.json())
      .then((d: { styles?: StylePresetInfo[] }) => {
        if (d.styles?.length) setStyles(d.styles);
      })
      .catch(() => {});

    fetch(withUrlBase('/api/settings'))
      .then((r) => r.json())
      .then((d: { settings?: PublicSettings }) => {
        if (d.settings) setSettings(d.settings);
      })
      .catch(() => {});

    fetch(withUrlBase('/api/health'))
      .then((r) => r.json())
      .then((d: { lanUrls?: string[] }) => {
        if (d.lanUrls) setLanUrls(d.lanUrls);
      })
      .catch(() => {});

    refreshOrders(false);
    const timer = window.setInterval(() => {
      refreshOrders(true);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [refreshOrders]);

  const addOrReplaceProcessedImageLayer = useCallback(
    async (options: {
      rawUrl: string;
      kind: 'artwork' | 'signature';
      mode: ImageProcessMode;
      label: string;
      targetLayerId?: string;
      replaceDemoIfOnlyArtwork?: boolean;
      originalPhotoDataUrl?: string;
      preserveBox?: boolean;
    }): Promise<string> => {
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

      const defaultY = kind === 'signature' ? wood.heightMm * 0.73 : wood.heightMm * 0.42;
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
            const maxW = kind === 'signature' ? wood.widthMm * 0.72 : wood.widthMm * 0.85;
            const maxH = kind === 'signature' ? wood.heightMm * 0.35 : wood.heightMm * 0.85;
            const span = preserveBox
              ? Math.max(existing.widthMm, existing.heightMm, 6)
              : Math.max(maxW, maxH);
            const size = preserveBox
              ? fitBox(Math.min(span, maxW), Math.min(span, maxH))
              : fitBox(
                  kind === 'signature' ? wood.widthMm * 0.72 : wood.widthMm * 0.68,
                  kind === 'signature' ? wood.heightMm * 0.28 : wood.heightMm * 0.48,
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

        // Case B: adding artwork
        if (kind === 'artwork') {
          const demoIdx = replaceDemoIfOnlyArtwork ? prev.findIndex((l) => l.id === 'demo-art') : -1;
          const nonDemoArtworks = prev.filter(
            (l) => l.type === 'image' && l.kind === 'artwork' && l.id !== 'demo-art',
          );

          if (demoIdx !== -1 && nonDemoArtworks.length === 0) {
            const size = fitBox(wood.widthMm * 0.68, wood.heightMm * 0.48);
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
            ? fitBox(wood.widthMm * 0.68, wood.heightMm * 0.48)
            : fitBox(wood.widthMm * 0.48, wood.heightMm * 0.36);

          let xMm = wood.widthMm / 2;
          let yMm = defaultY;
          if (!isFirst) {
            const stepX = Math.min(wood.widthMm * 0.16, 6);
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

          const genericLabels = new Set(['รูปต้นฉบับ (พรีวิวเส้น)', 'รูปภาพที่วาง (ออฟไลน์)']);
          const finalLabel =
            !isFirst && genericLabels.has(label) ? `รูปที่ ${nonDemoArtworks.length + 1}` : label;

          const newId = uid('artwork');
          resolvedId = newId;
          const newLayer: ImageLayer = {
            id: newId,
            type: 'image',
            kind: 'artwork',
            name: finalLabel,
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
          return [...prev, newLayer];
        }

        // Case C: signature append
        const size = fitBox(wood.widthMm * 0.72, wood.heightMm * 0.28);
        const newId = uid('signature');
        resolvedId = newId;
        const newLayer: ImageLayer = {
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
        return [...prev, newLayer];
      });

      setSelectedLayerId(resolvedId);
      return resolvedId;
    },
    [wood.widthMm, wood.heightMm],
  );

  // Initialize workspace with sample Mom keychain design on first boot
  useEffect(() => {
    let active = true;
    async function seedDemo() {
      const sampleImg = createSamplePortraitDataUrl();
      if (!active) return;
      const processed = await processImageForLaser(sampleImg, defaultProcessOptions('threshold'));
      if (!active) return;

      const artLayer: ImageLayer = {
        id: 'demo-art',
        type: 'image',
        kind: 'artwork',
        name: 'ภาพการ์ตูน (ตัวอย่าง)',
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
        id: 'demo-text',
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
      setSelectedLayerId('demo-art');
    }
    seedDemo();
    return () => {
      active = false;
    };
  }, []);

  const handleAddArtworkPhotos = useCallback(
    async (dataUrls: string[], sourceLabel = 'รูปต้นฉบับ (พรีวิวเส้น)') => {
      if (dataUrls.length === 0) return;
      setAiError(null);
      for (const rawUrl of dataUrls) {
        const resized = await resizeImageForUpload(rawUrl, 1024);
        await addOrReplaceProcessedImageLayer({
          rawUrl: resized,
          kind: 'artwork',
          mode: 'sketch',
          label: sourceLabel,
          replaceDemoIfOnlyArtwork: true,
          originalPhotoDataUrl: resized,
        });
      }
      showToast(
        dataUrls.length > 1
          ? `เพิ่มรูปภาพ ${dataUrls.length} รูปลงแผ่นไม้แล้ว — แตะเลือกรูปเพื่อแปลงการ์ตูน AI แยกแต่ละรูปได้เลย`
          : 'เพิ่มรูปภาพแล้ว — กดเลือกสไตล์การ์ตูน AI หรือเพิ่มรูปอีกใบได้ทันที',
      );
    },
    [addOrReplaceProcessedImageLayer, showToast],
  );

  const handleReplaceArtworkPhoto = useCallback(
    async (layerId: string, dataUrl: string) => {
      const resized = await resizeImageForUpload(dataUrl, 1024);
      setAiError(null);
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
      await addOrReplaceProcessedImageLayer({
        rawUrl: resized,
        kind: 'artwork',
        mode: 'sketch',
        label: 'รูปต้นฉบับ (พรีวิวเส้น)',
        targetLayerId: layerId,
        originalPhotoDataUrl: resized,
        preserveBox: true,
      });
      showToast('เปลี่ยนรูปภาพเรียบร้อยแล้ว');
    },
    [addOrReplaceProcessedImageLayer, showToast],
  );

  // Global Ctrl+V image paste support
  useEffect(() => {
    async function handlePaste(e: ClipboardEvent) {
      const items = e.clipboardData?.items;
      if (!items) return;
      const pastedDataUrls: string[] = [];
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (!blob) continue;
          const dataUrl = await fileToDataUrl(blob);
          pastedDataUrls.push(dataUrl);
        }
      }
      if (pastedDataUrls.length === 0) return;

      if (activeTab === 'signature') {
        for (const rawUrl of pastedDataUrls) {
          const resized = await resizeImageForUpload(rawUrl, 1024);
          await addOrReplaceProcessedImageLayer({
            rawUrl: resized,
            kind: 'signature',
            mode: 'signature',
            label: 'ลายเซ็นจากภาพถ่าย',
          });
        }
        showToast('วางภาพลายเซ็นและตัดพื้นกระดาษให้แล้ว');
      } else {
        await handleAddArtworkPhotos(pastedDataUrls, 'รูปภาพที่วาง (ออฟไลน์)');
      }
    }
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [activeTab, addOrReplaceProcessedImageLayer, handleAddArtworkPhotos, showToast]);

  async function handleUseSamplePhoto() {
    const sample = createSamplePortraitDataUrl();
    setAiError(null);
    await addOrReplaceProcessedImageLayer({
      rawUrl: sample,
      kind: 'artwork',
      mode: 'threshold',
      label: 'ภาพการ์ตูน (ตัวอย่าง)',
      replaceDemoIfOnlyArtwork: true,
      originalPhotoDataUrl: sample,
    });
    showToast('โหลดภาพตัวอย่างแล้ว');
  }

  async function handleRunAiConvert(styleId: string, extraHint: string, forceRegenerate = false) {
    if (!activeArtworkLayer) {
      setAiError('กรุณาอัปโหลดรูปลูกค้าก่อนกดแปลงลายเส้น');
      return;
    }
    const targetLayerId = activeArtworkLayer.id;
    const originalPhoto = activeArtworkLayer.originalPhotoDataUrl || activeArtworkLayer.sourceDataUrl;
    const cacheKey = `${styleId}::${extraHint.trim()}`;
    const styleInfo = styles.find((s) => s.id === styleId);
    const layerLabel = `การ์ตูน: ${styleInfo?.name.split(' ')[0] || styleId}`;
    const cachedForLayer = generatedStyleCacheByLayer[targetLayerId]?.[cacheKey];

    if (!forceRegenerate && cachedForLayer) {
      setAiError(null);
      await addOrReplaceProcessedImageLayer({
        rawUrl: cachedForLayer.dataUrl,
        kind: 'artwork',
        mode: 'threshold',
        label: layerLabel,
        targetLayerId,
        originalPhotoDataUrl: originalPhoto,
        preserveBox: true,
      });
      setActiveAiStyleKeyByLayer((prev) => ({ ...prev, [targetLayerId]: cacheKey }));
      showToast('สลับไปใช้ภาพที่เจนไว้แล้ว (ฟรี ไม่เสียเครดิตเพิ่ม)');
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
          extraHint,
        }),
      });
      const data = (await res.json()) as {
        imageDataUrl?: string;
        modelUsed?: string;
        error?: string;
      };
      if (!res.ok || !data.imageDataUrl) {
        throw new Error(data.error || 'แปลงรูปด้วย AI ไม่สำเร็จ');
      }
      const resultUrl = data.imageDataUrl;
      setGeneratedStyleCacheByLayer((prev) => ({
        ...prev,
        [targetLayerId]: {
          ...(prev[targetLayerId] ?? {}),
          [cacheKey]: { dataUrl: resultUrl, modelUsed: data.modelUsed },
        },
      }));
      setActiveAiStyleKeyByLayer((prev) => ({ ...prev, [targetLayerId]: cacheKey }));
      await addOrReplaceProcessedImageLayer({
        rawUrl: resultUrl,
        kind: 'artwork',
        mode: 'threshold',
        label: layerLabel,
        targetLayerId,
        originalPhotoDataUrl: originalPhoto,
        preserveBox: true,
      });
      showToast('แปลงภาพเป็นลายเส้นการ์ตูนสำเร็จ!');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการเรียก AI');
    } finally {
      setAiLoadingStyle(null);
    }
  }

  async function handleApplyOfflineMode(mode: ImageProcessMode) {
    if (!activeArtworkLayer) {
      setAiError('กรุณาอัปโหลดรูปภาพก่อน');
      return;
    }
    const targetLayerId = activeArtworkLayer.id;
    const originalPhoto = activeArtworkLayer.originalPhotoDataUrl || activeArtworkLayer.sourceDataUrl;
    setAiError(null);
    const labelMap: Record<ImageProcessMode, string> = {
      threshold: 'โลโก้/ลายเส้นคมชัด',
      sketch: 'ภาพสเก็ตช์ออฟไลน์',
      stamp: 'ภาพตรายางขาว-ดำ',
      signature: 'ลายเซ็นตัดพื้นกระดาษ',
    };
    setActiveAiStyleKeyByLayer((prev) => ({ ...prev, [targetLayerId]: null }));
    await addOrReplaceProcessedImageLayer({
      rawUrl: originalPhoto,
      kind: 'artwork',
      mode,
      label: labelMap[mode],
      targetLayerId,
      originalPhotoDataUrl: originalPhoto,
      preserveBox: true,
    });
    showToast(`แปลงเป็น${labelMap[mode]}แล้ว`);
  }

  async function handleUploadSignaturePhoto(dataUrl: string) {
    const resized = await resizeImageForUpload(dataUrl, 1200);
    await addOrReplaceProcessedImageLayer({
      rawUrl: resized,
      kind: 'signature',
      mode: 'signature',
      label: 'ลายเซ็นจากภาพถ่าย',
    });
    showToast('แปลงลายเซ็นและตัดพื้นกระดาษเรียบร้อย! ปรับความเข้มได้ทางขวา');
  }

  async function handleUseSampleSignature() {
    const sig = createSampleSignatureDataUrl();
    await addOrReplaceProcessedImageLayer({
      rawUrl: sig,
      kind: 'signature',
      mode: 'signature',
      label: 'ลายเซ็นตัวอย่าง',
    });
    showToast('เพิ่มลายเซ็นตัวอย่างลงแผ่นไม้แล้ว');
  }

  async function handleConfirmSignaturePad(dataUrl: string) {
    await addOrReplaceProcessedImageLayer({
      rawUrl: dataUrl,
      kind: 'signature',
      mode: 'threshold',
      label: 'ลายเซ็นสด',
    });
    showToast('เพิ่มลายเซ็นสดลงบนพวงกุญแจแล้ว');
  }

  function handleAddText({ text, fontFamily }: { text: string; fontFamily: string }) {
    const newLayer: TextLayer = {
      id: uid('text'),
      type: 'text',
      name: `ข้อความ: ${text}`,
      visible: true,
      xMm: wood.widthMm / 2,
      yMm: Number((wood.heightMm * 0.78).toFixed(2)),
      widthMm: 18,
      heightMm: 6,
      rotationDeg: 0,
      text,
      fontFamily,
      fontSizeMm: 6.5,
      bold: false,
      letterSpacingMm: 0.2,
      arc: 0,
    };
    setLayers((prev) => [...prev, newLayer]);
    setSelectedLayerId(newLayer.id);
    if (exportName === 'Mom-keychain' || !exportName.trim()) {
      setExportName(`${text.replace(/[^a-zA-Z0-9ก-๙_-]/g, '') || 'keychain'}-${wood.widthMm}x${wood.heightMm}mm`);
    }
  }

  function handleAddSticker(sticker: LaserSticker) {
    const newLayer: StickerLayer = {
      id: uid('sticker'),
      type: 'sticker',
      name: `ไอคอน: ${sticker.label}`,
      visible: true,
      xMm: wood.widthMm / 2,
      yMm: wood.heightMm * 0.62,
      widthMm: 7.5,
      heightMm: 7.5,
      rotationDeg: 0,
      stickerId: sticker.id,
      pathData: sticker.pathData,
      strokeOnly: sticker.strokeOnly,
    };
    setLayers((prev) => [...prev, newLayer]);
    setSelectedLayerId(newLayer.id);
  }

  function handleUpdateLayer(id: string, patch: Partial<Layer>) {
    setLayers((prev) =>
      prev.map((l) => {
        if (l.id !== id) return l;
        const next = { ...l, ...patch } as Layer;
        if (next.type === 'text' && 'text' in patch) {
          next.name = `ข้อความ: ${next.text || '(ว่าง)'}`;
        }
        return next;
      }),
    );
  }

  async function handleUpdateImageProcess(id: string, patch: Partial<ImageProcessOptions>) {
    const target = layers.find((l) => l.id === id);
    if (!target || target.type !== 'image') return;
    const nextOpts = { ...target.processOptions, ...patch };
    const processed = await processImageForLaser(target.sourceDataUrl, nextOpts);
    setLayers((prev) =>
      prev.map((l) => {
        if (l.id !== id || l.type !== 'image') return l;
        return {
          ...l,
          processOptions: nextOpts,
          processedBwDataUrl: processed.bwDataUrl,
          processedAlphaDataUrl: processed.alphaDataUrl,
        };
      }),
    );
  }

  function handleMoveLayer(id: string, dir: 'up' | 'down') {
    setLayers((prev) => {
      const idx = prev.findIndex((l) => l.id === id);
      if (idx === -1) return prev;
      const targetIdx = dir === 'up' ? idx + 1 : idx - 1;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(targetIdx, 0, item);
      return copy;
    });
  }

  function handleDuplicateLayer(id: string) {
    const target = layers.find((l) => l.id === id);
    if (!target) return;
    const copy: Layer = {
      ...target,
      id: uid(target.type),
      name: `${target.name} (สำเนา)`,
      xMm: Number((target.xMm + 2).toFixed(2)),
      yMm: Number((target.yMm + 2).toFixed(2)),
    };
    setLayers((prev) => [...prev, copy]);
    setSelectedLayerId(copy.id);
  }

  function handleDeleteLayer(id: string) {
    setLayers((prev) => prev.filter((l) => l.id !== id));
    if (selectedLayerId === id) setSelectedLayerId(null);
    setGeneratedStyleCacheByLayer((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setActiveAiStyleKeyByLayer((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }

  function renderCompositeExportCanvas(pxPerMm: number): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(wood.widthMm * pxPerMm);
    canvas.height = Math.round(wood.heightMm * pxPerMm);
    const ctx = canvas.getContext('2d')!;
    renderKeychainCanvas(ctx, canvas.width, canvas.height, {
      wood,
      layers,
      selectedLayerId: null,
      pxPerMm,
      mode: 'export-bw',
      showSafeGuide: false,
      showSelection: false,
      imageCache: imageCacheRef.current,
    });
    return canvas;
  }

  function safeFilename(ext: string): string {
    const clean = (exportName || 'keychain').trim().replace(/[\\/:*?"<>|]/g, '-') || 'keychain';
    return `${clean}.${ext}`;
  }

  async function handleExportSvg() {
    setExportingType('svg');
    try {
      await document.fonts.ready;
      const canvas = renderCompositeExportCanvas(32); // 32 px/mm ≈ 812 DPI for crisp Potrace curves
      const pngBase64 = canvas.toDataURL('image/png');
      const outlineSvgPath = getWoodSvgOutlinePath(wood);
      const holeCenterMm = getWoodHoleGeometry(wood);
      const innerCircleMm = getWoodInnerCircleGeometry(wood);

      const res = await fetch(withUrlBase('/api/export/svg'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pngBase64,
          widthMm: wood.widthMm,
          heightMm: wood.heightMm,
          outlineSvgPath,
          holeCenterMm,
          innerCircleMm,
          includeCutOutline,
        }),
      });
      const data = (await res.json()) as { svg?: string; error?: string };
      if (!res.ok || !data.svg) {
        throw new Error(data.error || 'สร้างไฟล์ SVG ไม่สำเร็จ');
      }
      downloadBlob(new Blob([data.svg], { type: 'image/svg+xml;charset=utf-8' }), safeFilename('svg'));
      showToast('ส่งออกไฟล์ SVG Vector สำหรับ LightBurn เรียบร้อย!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'ส่งออก SVG ไม่สำเร็จ');
    } finally {
      setExportingType(null);
    }
  }

  async function handleExportPng() {
    setExportingType('png');
    try {
      await document.fonts.ready;
      const pxPerMm600Dpi = 600 / 25.4; // 23.622 px/mm
      const canvas = renderCompositeExportCanvas(pxPerMm600Dpi);
      const rawBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('สร้างไฟล์ PNG ไม่สำเร็จ'))), 'image/png');
      });
      const dpiBlob = await addPngDpiMetadata(rawBlob, 600);
      downloadBlob(dpiBlob, safeFilename('png'));
      showToast('ส่งออกไฟล์ PNG ขาว-ดำ 600 DPI ขนาดจริงเรียบร้อย!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'ส่งออก PNG ไม่สำเร็จ');
    } finally {
      setExportingType(null);
    }
  }

  async function handleExportMockup() {
    setExportingType('mockup');
    try {
      await document.fonts.ready;
      const canvas = document.createElement('canvas');
      canvas.width = 900;
      canvas.height = 1050;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#f5f5f4';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const pxPerMm = Math.min(14, 700 / Math.max(20, wood.widthMm, wood.heightMm));
      renderKeychainCanvas(ctx, canvas.width, canvas.height, {
        wood,
        layers,
        selectedLayerId: null,
        pxPerMm,
        mode: 'wood',
        showSafeGuide: false,
        showSelection: false,
        imageCache: imageCacheRef.current,
      });
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('สร้างรูปพรีวิวไม่สำเร็จ'))), 'image/png');
      });
      downloadBlob(blob, `${(exportName || 'preview').trim()}-mockup.png`);
      showToast('บันทึกรูปพรีวิวไม้สำหรับส่งให้ลูกค้าแล้ว');
    } finally {
      setExportingType(null);
    }
  }

  function handleSaveDesignSnapshot() {
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = 220;
    thumbCanvas.height = 240;
    const ctx = thumbCanvas.getContext('2d')!;
    const pxPerMm = Math.min(3.1, 155 / Math.max(20, wood.widthMm, wood.heightMm));
    renderKeychainCanvas(ctx, thumbCanvas.width, thumbCanvas.height, {
      wood,
      layers,
      selectedLayerId: null,
      pxPerMm,
      mode: 'wood',
      showSafeGuide: false,
      showSelection: false,
      imageCache: imageCacheRef.current,
    });

    const firstText = layers.find((l) => l.type === 'text') as TextLayer | undefined;
    const title = firstText?.text || exportName || 'พวงกุญแจ';
    const snap: SavedDesignSnapshot = {
      id: uid('snap'),
      title,
      createdAt: Date.now(),
      thumbnailDataUrl: thumbCanvas.toDataURL('image/png'),
      wood: structuredClone(wood),
      layers: structuredClone(layers),
    };
    const next = [snap, ...savedDesigns].slice(0, 12);
    setSavedDesigns(next);
    try {
      localStorage.setItem(STORAGE_KEY_SAVED, JSON.stringify(next));
    } catch {
      // ignore storage quota overflow
    }
    showToast(`บันทึกแบบ "${title}" แล้ว`);
  }

  function handleLoadDesignSnapshot(snap: SavedDesignSnapshot) {
    setWood(structuredClone(snap.wood));
    setLayers(structuredClone(snap.layers));
    setSelectedLayerId(snap.layers[0]?.id ?? null);
    setGeneratedStyleCacheByLayer({});
    setActiveAiStyleKeyByLayer({});
    setAiError(null);
    setExportName(snap.title);
    showToast(`โหลดแบบ "${snap.title}" แล้ว`);
  }

  function handleDeleteDesignSnapshot(id: string) {
    const next = savedDesigns.filter((s) => s.id !== id);
    setSavedDesigns(next);
    try {
      localStorage.setItem(STORAGE_KEY_SAVED, JSON.stringify(next));
    } catch {
      // ignore
    }
  }

  function handleUpdateWood(nextWood: WoodConfig) {
    // When switching between significantly different blank sizes (e.g. 32x50 keychain <-> 88x88 coaster),
    // proportionally re-center and scale layers so artwork fits cleanly inside the new blank!
    const oldCx = wood.widthMm / 2;
    const oldCy = wood.heightMm / 2;
    const newCx = nextWood.widthMm / 2;
    const newCy = nextWood.heightMm / 2;
    const oldSpan =
      (wood.innerCircleDiameterMm ?? 0) > 0
        ? wood.innerCircleDiameterMm! * 0.72
        : Math.max(wood.widthMm, wood.heightMm) * 0.85;
    const newSpan =
      (nextWood.innerCircleDiameterMm ?? 0) > 0
        ? nextWood.innerCircleDiameterMm! * 0.72
        : Math.max(nextWood.widthMm, nextWood.heightMm) * 0.85;
    const scale = newSpan / Math.max(10, oldSpan);

    if (Math.abs(scale - 1) > 0.15 || Math.abs(oldCx - newCx) > 2 || Math.abs(oldCy - newCy) > 2) {
      setLayers((prev) =>
        prev.map((layer) => {
          const dx = (layer.xMm - oldCx) * scale;
          const dy = (layer.yMm - oldCy) * scale;
          const basePatch = {
            xMm: Number((newCx + dx).toFixed(2)),
            yMm: Number((newCy + dy).toFixed(2)),
            widthMm: Number((layer.widthMm * scale).toFixed(2)),
            heightMm: Number((layer.heightMm * scale).toFixed(2)),
          };
          if (layer.type === 'text') {
            return {
              ...layer,
              ...basePatch,
              fontSizeMm: Number((layer.fontSizeMm * scale).toFixed(2)),
            };
          }
          return { ...layer, ...basePatch };
        }),
      );
    }
    setWood(nextWood);
  }

  async function ensureImagesLoadedIntoCache(layerList: Layer[]): Promise<void> {
    const cache = imageCacheRef.current;
    const tasks: Array<Promise<void>> = [];
    for (const layer of layerList) {
      if (layer.type !== 'image') continue;
      for (const src of [layer.processedBwDataUrl, layer.processedAlphaDataUrl]) {
        if (!src) continue;
        const existing = cache.get(src);
        if (existing && existing.complete && existing.naturalWidth > 0) continue;
        tasks.push(
          new Promise<void>((resolve) => {
            const img = existing ?? new Image();
            img.onload = () => resolve();
            img.onerror = () => resolve();
            if (!existing) {
              img.src = src;
              cache.set(src, img);
            } else if (img.complete) {
              resolve();
            }
          }),
        );
      }
    }
    if (tasks.length > 0) {
      await Promise.all(tasks);
    }
  }

  async function buildCurrentDesignPayload() {
    await document.fonts.ready;
    await ensureImagesLoadedIntoCache(layers);

    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = 180;
    thumbCanvas.height = 200;
    const thumbCtx = thumbCanvas.getContext('2d')!;
    const thumbPxPerMm = Math.min(2.5, 130 / Math.max(20, wood.widthMm, wood.heightMm));
    renderKeychainCanvas(thumbCtx, thumbCanvas.width, thumbCanvas.height, {
      wood,
      layers,
      selectedLayerId: null,
      pxPerMm: thumbPxPerMm,
      mode: 'wood',
      showSafeGuide: false,
      showSelection: false,
      imageCache: imageCacheRef.current,
    });

    const mockupCanvas = document.createElement('canvas');
    mockupCanvas.width = 640;
    mockupCanvas.height = 720;
    const mockupCtx = mockupCanvas.getContext('2d')!;
    mockupCtx.fillStyle = '#f5f5f4';
    mockupCtx.fillRect(0, 0, mockupCanvas.width, mockupCanvas.height);
    const mockupPxPerMm = Math.min(10, 480 / Math.max(20, wood.widthMm, wood.heightMm));
    renderKeychainCanvas(mockupCtx, mockupCanvas.width, mockupCanvas.height, {
      wood,
      layers,
      selectedLayerId: null,
      pxPerMm: mockupPxPerMm,
      mode: 'wood',
      showSafeGuide: false,
      showSelection: false,
      imageCache: imageCacheRef.current,
    });

    const bwCanvas = renderCompositeExportCanvas(32);
    const pngBase64 = bwCanvas.toDataURL('image/png');

    const matchedBlank = settings?.blankCatalog?.find((b) => b.id === wood.shape);
    const preset = WOOD_PRESETS.find((p) => p.id === wood.shape);
    const hasSig = layers.some((l) => l.type === 'image' && l.kind === 'signature');
    const hasArt = layers.some((l) => l.type === 'image' && l.kind === 'artwork');
    const textLayers = layers.filter((l): l is TextLayer => l.type === 'text');
    const engravedText = textLayers.map((t) => t.text).join(' ').trim();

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
      woodShape: matchedBlank?.label || preset?.label || 'สี่เหลี่ยมมุมมน',
      styleType: hasSig ? 'ลายเซ็นลูกค้า' : hasArt ? 'การ์ตูน AI มินิมอล' : 'ข้อความ / ไอคอน',
      engravedText,
      thumbnailDataUrl: thumbCanvas.toDataURL('image/png'),
      mockupDataUrl: mockupCanvas.toDataURL('image/png'),
      designSnapshot: {
        wood: structuredClone(wood),
        layers: structuredClone(layers),
      },
      laserSvgParams: {
        pngBase64,
        widthMm: wood.widthMm,
        heightMm: wood.heightMm,
        outlineSvgPath: getWoodSvgOutlinePath(wood),
        holeCenterMm: getWoodHoleGeometry(wood),
        innerCircleMm: getWoodInnerCircleGeometry(wood),
        includeCutOutline: true,
      },
      rawImages,
    };
  }

  function prepareBlankCanvasForOrder(order: OrderItem, prefillText: boolean, nextIndex: number, remainingCopies: number) {
    const nextWood = createWoodConfigFromShapeLabel(order.woodShape, settings?.blankCatalog);
    setWood(nextWood);
    setGeneratedStyleCacheByLayer({});
    setActiveAiStyleKeyByLayer({});
    setAiError(null);

    if (prefillText && order.engravedText.trim()) {
      const initialText: TextLayer = {
        id: uid('text'),
        type: 'text',
        name: `ข้อความ: ${order.engravedText.trim()}`,
        visible: true,
        xMm: nextWood.widthMm / 2,
        yMm: Number((nextWood.heightMm * 0.65).toFixed(2)),
        widthMm: Number((nextWood.widthMm * 0.72).toFixed(2)),
        heightMm: 7,
        rotationDeg: 0,
        text: order.engravedText.trim(),
        fontFamily: 'Caveat',
        fontSizeMm: 6.5,
        bold: false,
        letterSpacingMm: 0.2,
        arc: 0,
      };
      setLayers([initialText]);
      setSelectedLayerId(initialText.id);
    } else {
      setLayers([]);
      setSelectedLayerId(null);
    }

    setExportName(`${order.queueNo}-${order.customerName}-d${nextIndex}`);
    setActiveOrderId(order.id);
    setActiveOrderDesignId(null);
    setActiveDesignLabel(`แบบที่ ${nextIndex}`);
    setActiveDesignCopies(Math.max(1, remainingCopies));
  }

  async function handleOpenOrderInStudio(
    orderId: string,
    options?: { designId?: string; createNew?: boolean },
  ) {
    try {
      let targetOrder = orders.find((o) => o.id === orderId);
      if (!targetOrder) {
        const ordRes = await fetch(withUrlBase('/api/orders'));
        const ordData = (await ordRes.json()) as { orders?: OrderItem[]; summary?: OrderSummary };
        if (ordData.orders) {
          knownOrderIdsRef.current = new Set(ordData.orders.map((o) => o.id));
          setOrders(ordData.orders);
          if (ordData.summary) setOrderSummary(ordData.summary);
          targetOrder = ordData.orders.find((o) => o.id === orderId);
        }
      }
      if (!targetOrder) {
        throw new Error('ไม่พบข้อมูลออเดอร์นี้');
      }

      const existingDesigns =
        targetOrder.designs && targetOrder.designs.length > 0
          ? targetOrder.designs
          : targetOrder.hasDesignFile ||
              Boolean(targetOrder.filesCleanedAt && (targetOrder.driveFolderUrl || targetOrder.sheetSynced))
            ? [
                {
                  id: 'd-primary',
                  label: 'แบบที่ 1',
                  copies: targetOrder.quantity,
                  woodShape: targetOrder.woodShape,
                  styleType: targetOrder.styleType,
                  engravedText: targetOrder.engravedText,
                  hasDesignFile: true,
                  hasSvgFile: Boolean(targetOrder.hasSvgFile),
                  updatedAt: targetOrder.updatedAt,
                },
              ]
            : [];

      if (options?.createNew || existingDesigns.length === 0) {
        const allocated = existingDesigns.reduce((sum, d) => sum + Math.max(1, d.copies || 1), 0);
        const remaining = Math.max(1, targetOrder.quantity - allocated);
        const shouldPrefillText = existingDesigns.length === 0;
        prepareBlankCanvasForOrder(targetOrder, shouldPrefillText, existingDesigns.length + 1, remaining);
        setActivePage('studio');
        showToast(
          existingDesigns.length === 0
            ? `เปิดห้องออกแบบสำหรับคิว ${targetOrder.queueNo} (${targetOrder.customerName}) แล้ว`
            : `เริ่มออกแบบแบบใหม่ในคิว ${targetOrder.queueNo} แล้ว`,
        );
        return;
      }

      const targetDesignId = options?.designId || existingDesigns[0].id;
      const targetMeta = existingDesigns.find((d) => d.id === targetDesignId) || existingDesigns[0];
      const designUrl =
        targetDesignId === 'd-primary'
          ? `/api/orders/${encodeURIComponent(orderId)}/design`
          : `/api/orders/${encodeURIComponent(orderId)}/designs/${encodeURIComponent(targetDesignId)}/design`;

      const res = await fetch(withUrlBase(designUrl));
      const data = (await res.json()) as { design?: { wood: WoodConfig; layers: Layer[] }; error?: string };
      if (!res.ok || !data.design) {
        throw new Error(data.error || 'ไม่พบไฟล์ออกแบบของออเดอร์นี้');
      }

      setWood(data.design.wood);
      setLayers(data.design.layers);
      setSelectedLayerId(data.design.layers[0]?.id ?? null);
      setGeneratedStyleCacheByLayer({});
      setActiveAiStyleKeyByLayer({});
      setAiError(null);

      const firstText = data.design.layers.find((l) => l.type === 'text') as TextLayer | undefined;
      setExportName(firstText?.text || `${targetOrder.queueNo}-${targetOrder.customerName}`);
      setActiveOrderId(targetOrder.id);
      setActiveOrderDesignId(targetMeta.id);
      setActiveDesignLabel(targetMeta.label || 'แบบที่ 1');
      setActiveDesignCopies(Math.max(1, targetMeta.copies || 1));
      setActivePage('studio');
      showToast(`โหลด "${targetMeta.label}" จากคิว ${targetOrder.queueNo} เข้าห้องออกแบบแล้ว`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'เปิดไฟล์ออกแบบไม่สำเร็จ');
    }
  }

  async function handleSaveDesignToActiveOrder(afterAction: 'stay' | 'next-blank' = 'stay') {
    if (!activeOrder) return;
    if (layers.length === 0) {
      showToast('กรุณาเพิ่มรูป ลายเซ็น หรือข้อความบนแผ่นไม้ก่อนบันทึก');
      return;
    }

    setSavingOrderDesign(true);
    try {
      const payload = await buildCurrentDesignPayload();
      const res = await fetch(withUrlBase(`/api/orders/${encodeURIComponent(activeOrder.id)}/designs`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          designId: activeOrderDesignId ?? undefined,
          label: activeDesignLabel.trim() || undefined,
          copies: Math.max(1, activeDesignCopies),
          ...payload,
        }),
      });
      const data = (await res.json()) as {
        order?: OrderItem;
        design?: { id: string; label: string; copies: number };
        summary?: OrderSummary;
        error?: string;
      };
      if (!res.ok || !data.order || !data.summary || !data.design) {
        throw new Error(data.error || 'บันทึกแบบลงออเดอร์ไม่สำเร็จ');
      }

      const nextOrders = orders.map((o) => (o.id === data.order!.id ? data.order! : o));
      knownOrderIdsRef.current = new Set(nextOrders.map((o) => o.id));
      setOrders(nextOrders);
      setOrderSummary(data.summary);

      if (afterAction === 'next-blank') {
        const designs = data.order.designs || [];
        const allocated = designs.reduce((sum, d) => sum + Math.max(1, d.copies || 1), 0);
        const remaining = Math.max(1, data.order.quantity - allocated);
        prepareBlankCanvasForOrder(data.order, false, designs.length + 1, remaining);
        showToast(`บันทึก "${data.design.label}" ลงคิว ${data.order.queueNo} แล้ว — พร้อมออกแบบแบบถัดไป!`);
      } else {
        setActiveOrderDesignId(data.design.id);
        setActiveDesignLabel(data.design.label);
        setActiveDesignCopies(data.design.copies);
        showToast(`บันทึก "${data.design.label}" ลงคิว ${data.order.queueNo} เรียบร้อย!`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'บันทึกแบบลงออเดอร์ไม่สำเร็จ');
    } finally {
      setSavingOrderDesign(false);
    }
  }

  function handleStartBlankNewDesign() {
    if (!activeOrder) return;
    const designs = activeOrder.designs || [];
    const allocated = designs.reduce((sum, d) => sum + Math.max(1, d.copies || 1), 0);
    const remaining = Math.max(1, activeOrder.quantity - allocated);
    prepareBlankCanvasForOrder(activeOrder, false, designs.length + 1, remaining);
    showToast(`เริ่มออกแบบแบบที่ ${designs.length + 1} (หน้าว่าง)`);
  }

  function handleDuplicateCurrentAsNewDesign() {
    if (!activeOrder) return;
    const designs = activeOrder.designs || [];
    const allocated = designs.reduce((sum, d) => sum + Math.max(1, d.copies || 1), 0);
    const remaining = Math.max(1, activeOrder.quantity - allocated);
    setLayers((prev) => prev.map((l) => ({ ...l, id: uid(l.type) })));
    setActiveOrderDesignId(null);
    setActiveDesignLabel(`แบบที่ ${designs.length + 1}`);
    setActiveDesignCopies(remaining);
    showToast('คัดลอกเลย์เอาต์เป็นแบบใหม่แล้ว — เปลี่ยนรูป/ข้อความแล้วกดบันทึกได้เลย');
  }

  async function handleDeleteActiveOrderDesign(designId: string) {
    if (!activeOrder) return;
    try {
      const res = await fetch(
        withUrlBase(`/api/orders/${encodeURIComponent(activeOrder.id)}/designs/${encodeURIComponent(designId)}`),
        { method: 'DELETE' },
      );
      const data = (await res.json()) as { order?: OrderItem; summary?: OrderSummary; error?: string };
      if (!res.ok || !data.order || !data.summary) {
        throw new Error(data.error || 'ลบแบบไม่สำเร็จ');
      }
      const nextOrders = orders.map((o) => (o.id === data.order!.id ? data.order! : o));
      knownOrderIdsRef.current = new Set(nextOrders.map((o) => o.id));
      setOrders(nextOrders);
      setOrderSummary(data.summary);

      if (activeOrderDesignId === designId) {
        const remainingDesigns = data.order.designs || [];
        if (remainingDesigns.length > 0) {
          await handleOpenOrderInStudio(data.order.id, { designId: remainingDesigns[0].id });
        } else {
          prepareBlankCanvasForOrder(data.order, false, 1, data.order.quantity);
        }
      }
      showToast('ลบแบบออกจากคิวแล้ว');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'ลบแบบไม่สำเร็จ');
    }
  }

  async function handleSyncActiveOrderQuantity(nextQty: number) {
    if (!activeOrder) return;
    try {
      const res = await fetch(withUrlBase(`/api/orders/${encodeURIComponent(activeOrder.id)}`), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quantity: nextQty }),
      });
      const data = (await res.json()) as { order?: OrderItem; summary?: OrderSummary; error?: string };
      if (!res.ok || !data.order || !data.summary) {
        throw new Error(data.error || 'อัปเดตจำนวนออเดอร์ไม่สำเร็จ');
      }
      const nextOrders = orders.map((o) => (o.id === data.order!.id ? data.order! : o));
      knownOrderIdsRef.current = new Set(nextOrders.map((o) => o.id));
      setOrders(nextOrders);
      setOrderSummary(data.summary);
      showToast(`อัปเดตจำนวนคิว ${data.order.queueNo} เป็น ${nextQty} ชิ้นแล้ว`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'อัปเดตจำนวนไม่สำเร็จ');
    }
  }

  function handleExitOrderDesignMode(returnToOrders: boolean) {
    setActiveOrderId(null);
    setActiveOrderDesignId(null);
    if (returnToOrders) {
      setActivePage('orders');
    }
  }

  async function handleSendToOrderQueue() {
    const payload = await buildCurrentDesignPayload();
    setOrderDraft({
      woodShape: payload.woodShape,
      styleType: payload.styleType,
      engravedText: payload.engravedText,
      thumbnailDataUrl: payload.thumbnailDataUrl,
      mockupDataUrl: payload.mockupDataUrl,
      designSnapshot: payload.designSnapshot,
      laserSvgParams: payload.laserSvgParams,
      rawImages: payload.rawImages,
    });
    setActivePage('orders');
    showToast('ส่งแบบพวงกุญแจเข้าฟอร์มจดออเดอร์แล้ว');
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-stone-100">
      <Header
        activePage={activePage}
        onChangePage={(p) => {
          if (p === 'jig') setJigMounted(true);
          setActivePage(p);
        }}
        pendingOrdersCount={orderSummary.activeQueueCount}
        viewMode={viewMode}
        onChangeViewMode={setViewMode}
        onOpenCustomerPreview={() => setShowCustomerPreview(true)}
        onOpenSettings={() => setShowSettings(true)}
        settings={settings}
      />

      {jigMounted && (
        <div className={activePage === 'jig' ? 'flex flex-1 overflow-hidden' : 'hidden'}>
          <JigLaserPage
            orders={orders}
            settings={settings}
            pendingOrderToLoad={pendingJigOrder}
            onConsumedPendingOrder={() => setPendingJigOrder(null)}
            pendingBackLogoBatch={pendingBackLogoBatch}
            onConsumedPendingBackLogoBatch={() => setPendingBackLogoBatch(null)}
            onOpenBackLogoStudio={() => setActivePage('back-logo')}
            onShowToast={showToast}
          />
        </div>
      )}

      {activePage === 'jig' ? null : activePage === 'back-logo' ? (
        <BackLogoPage
          settings={settings}
          onShowToast={showToast}
          onSendBatchToJig={(batch) => {
            setJigMounted(true);
            setPendingBackLogoBatch(batch);
            setActivePage('jig');
          }}
        />
      ) : activePage === 'store-settings' ? (
        <ShopSettingsPage
          settings={settings}
          onSettingsSaved={(nextSettings) => setSettings(nextSettings)}
          onShowToast={showToast}
          onOpenAiModal={() => setShowSettings(true)}
          onOpenSheetSetup={() => {
            setActivePage('orders');
            setOpenSheetModalNonce((n) => n + 1);
          }}
        />
      ) : activePage === 'banners' ? (
        <BannerStudio onShowToast={showToast} settings={settings} />
      ) : activePage === 'orders' ? (
        <OrderTracker
          orders={orders}
          summary={orderSummary}
          settings={settings}
          draft={orderDraft}
          openSheetModalNonce={openSheetModalNonce}
          onClearDraft={() => setOrderDraft(null)}
          onOrdersChanged={(nextOrders, nextSummary) => {
            knownOrderIdsRef.current = new Set(nextOrders.map((o) => o.id));
            setOrders(nextOrders);
            setOrderSummary(nextSummary);
          }}
          onRefreshOrders={() => refreshOrders(true)}
          onSettingsUpdated={(nextSettings) => setSettings(nextSettings)}
          onOpenOrderInStudio={handleOpenOrderInStudio}
          onOpenStoreSettings={() => setActivePage('store-settings')}
          onSendOrderToJig={(order, options) => {
            setJigMounted(true);
            setPendingJigOrder({
              order,
              designId: options?.designId,
              loadAllDesigns: options?.loadAllDesigns,
              nonce: Date.now(),
            });
            setActivePage('jig');
          }}
          onShowToast={showToast}
        />
      ) : (
        <div className="flex flex-1 flex-col overflow-hidden">
          {activeOrder && (
            <OrderDesignBar
              order={activeOrder}
              activeDesignId={activeOrderDesignId}
              designLabel={activeDesignLabel}
              designCopies={activeDesignCopies}
              saving={savingOrderDesign}
              hasLayers={layers.length > 0}
              onChangeDesignLabel={setActiveDesignLabel}
              onChangeDesignCopies={setActiveDesignCopies}
              onSelectDesign={(designId) => handleOpenOrderInStudio(activeOrder.id, { designId })}
              onStartBlankNewDesign={handleStartBlankNewDesign}
              onDuplicateCurrentAsNew={handleDuplicateCurrentAsNewDesign}
              onSaveDesign={(afterAction) => handleSaveDesignToActiveOrder(afterAction)}
              onDeleteDesign={handleDeleteActiveOrderDesign}
              onSyncOrderQuantity={handleSyncActiveOrderQuantity}
              onBackToOrders={() => handleExitOrderDesignMode(true)}
              onExitOrderMode={() => handleExitOrderDesignMode(false)}
            />
          )}
          <div className="flex flex-1 flex-col overflow-hidden lg:flex-row">
            <LeftPanel
              activeTab={activeTab}
              onChangeTab={setActiveTab}
              artworkLayers={artworkLayers}
              activeArtworkLayerId={activeArtworkLayer?.id ?? null}
              styles={styles}
              aiLoadingStyle={aiLoadingStyle}
              aiError={aiError}
              generatedStyleCache={activeGeneratedStyleCache}
              activeAiStyleKey={activeAiStyleKey}
              onAddArtworkPhotos={handleAddArtworkPhotos}
              onReplaceArtworkPhoto={handleReplaceArtworkPhoto}
              onSelectArtworkLayer={setSelectedLayerId}
              onDeleteArtworkLayer={handleDeleteLayer}
              onUseSamplePhoto={handleUseSamplePhoto}
              onRunAiConvert={handleRunAiConvert}
              onApplyOfflineMode={handleApplyOfflineMode}
              onOpenSignaturePad={() => setShowSignaturePad(true)}
              onUploadSignaturePhoto={handleUploadSignaturePhoto}
              onUseSampleSignature={handleUseSampleSignature}
              onAddText={handleAddText}
              onAddSticker={handleAddSticker}
              wood={wood}
              onUpdateWood={handleUpdateWood}
            />

            <KeychainCanvas
              wood={wood}
              layers={layers}
              selectedLayerId={selectedLayerId}
              viewMode={viewMode}
              imageCache={imageCacheRef.current}
              renderTick={renderTick}
              onSelectLayer={setSelectedLayerId}
              onUpdateLayer={handleUpdateLayer}
              onDeleteLayer={handleDeleteLayer}
            />

            <RightPanel
              layers={layers}
              selectedLayerId={selectedLayerId}
              onSelectLayer={setSelectedLayerId}
              onUpdateLayer={handleUpdateLayer}
              onUpdateImageProcess={handleUpdateImageProcess}
              onMoveLayer={handleMoveLayer}
              onDuplicateLayer={handleDuplicateLayer}
              onDeleteLayer={handleDeleteLayer}
              exportName={exportName}
              onChangeExportName={setExportName}
              includeCutOutline={includeCutOutline}
              onToggleCutOutline={setIncludeCutOutline}
              exportingType={exportingType}
              onExportSvg={handleExportSvg}
              onExportPng={handleExportPng}
              onExportMockup={handleExportMockup}
              onSendToOrderQueue={handleSendToOrderQueue}
              activeOrderQueueNo={activeOrder?.queueNo}
              savingOrderDesign={savingOrderDesign}
              onSaveDesignToActiveOrder={() => handleSaveDesignToActiveOrder('stay')}
              savedDesigns={savedDesigns}
              onSaveDesignSnapshot={handleSaveDesignSnapshot}
              onLoadDesignSnapshot={handleLoadDesignSnapshot}
              onDeleteDesignSnapshot={handleDeleteDesignSnapshot}
            />
          </div>
        </div>
      )}

      {/* Modals */}
      <SignaturePadModal
        open={showSignaturePad}
        onClose={() => setShowSignaturePad(false)}
        onConfirmSignature={handleConfirmSignaturePad}
      />

      <CustomerPreviewModal
        open={showCustomerPreview}
        onClose={() => setShowCustomerPreview(false)}
        wood={wood}
        layers={layers}
        imageCache={imageCacheRef.current}
      />

      <SettingsModal
        open={showSettings}
        onClose={() => setShowSettings(false)}
        settings={settings}
        styles={styles}
        lanUrls={lanUrls}
        onSaved={(nextSettings, nextStyles) => {
          setSettings(nextSettings);
          setStyles(nextStyles);
        }}
      />

      {/* Toast Notification */}
      {toast && (
        <div className="pointer-events-none fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-full bg-stone-900 px-4 py-2 text-xs font-medium text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}
export default App;
