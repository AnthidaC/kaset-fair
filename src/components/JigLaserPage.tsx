import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Cloud,
  Crosshair,
  ExternalLink,
  FolderOpen,
  Image as ImageIcon,
  Link2,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  Stamp,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  BackLogoConfig,
  BackLogoVariant,
  BlankCatalogItem,
  OrderItem,
  PendingBackLogoJigBatch,
  PublicSettings,
  UserRole,
  WoodShapeId,
} from '../types';
import { LaserStudioV2 } from './LaserStudioV2';
import {
  buildWoodConfigFromBlank,
  getDefaultBackLogoLayoutForBlank,
  getDefaultLayoutForVariant,
  getDefaultNoNfcLayoutForBlank,
  getEffectiveLayoutImages,
  getFallbackBlankCatalog,
  getLayoutsForVariant,
  getSecondaryLogoEffectiveImages,
  JIG_SLOT_TO_SHAPE_ID,
  normalizeBackLogoConfigClient,
} from '../utils/backLogoLayout';
import { renderBackLogoExportPngDataUrl } from '../utils/backLogoRenderer';
import { fileToDataUrl, loadHtmlImage, processImageForLaser } from '../utils/imageProcessing';
import { withUrlBase } from '../utils/urlBase';

export interface JigSlotSummary {
  id: string;
  name: string;
  jig: string;
  shape: 'rect' | 'ellipse';
  w: number;
  h: number;
  on: boolean;
  hasImage: boolean;
}

interface JigLoadSlotOptions {
  exactFit?: boolean;
  forceRotateHorizontal?: boolean;
  mode?: 'thr' | 'gray' | 'dither';
  thr?: number;
  physW?: number;
  physH?: number;
  syncSlotSize?: boolean;
}

interface JigIframeApi {
  loadImageIntoSlot: (
    slotId: string,
    srcUrl: string,
    fileName?: string,
    autoRotateHorizontal?: boolean,
    options?: JigLoadSlotOptions,
  ) => Promise<{ ok: boolean; slotId?: string; slotName?: string; rotated?: boolean; error?: string }>;
  syncSlotDimensions: (sizeMap: Record<string, { w: number; h: number }>) => { ok: boolean; updated?: number };
  clearSlot: (slotId: string) => void;
  clearAllSlots: () => void;
  getSlotSummary: () => JigSlotSummary[];
  resetToDefaultCal: () => Promise<{ ok: boolean }>;
  selectSlot: (slotId: string) => void;
}

interface DriveFolderItem {
  folderName: string;
  folderUrl: string;
  updatedAt: string;
  files: Array<{
    id: string;
    name: string;
    mimeType: string;
    url: string;
  }>;
}

interface LocalCustomFileItem {
  orderId: string;
  queueNo: string;
  customerName: string;
  woodShape: string;
  designId?: string;
  designLabel?: string;
  fileName: string;
  kind: 'laser-bw' | 'preview';
  localUrl: string;
}

interface JigLaserPageProps {
  orders: OrderItem[];
  settings: PublicSettings | null;
  userRole?: UserRole;
  pendingOrderToLoad: {
    order: OrderItem;
    designId?: string;
    loadAllDesigns?: boolean;
    nonce: number;
  } | null;
  onConsumedPendingOrder: () => void;
  pendingBackLogoBatch: PendingBackLogoJigBatch | null;
  onConsumedPendingBackLogoBatch: () => void;
  onOpenBackLogoStudio: () => void;
  onRefreshOrders?: () => void;
  onShowToast: (msg: string) => void;
}

const DEFAULT_SLOT_LIST: JigSlotSummary[] = [
  { id: 'sq', name: 'สี่เหลี่ยมใหญ่', jig: 'A', shape: 'rect', w: 90, h: 90, on: true, hasImage: false },
  { id: 'ci', name: 'วงกลมใหญ่', jig: 'A', shape: 'ellipse', w: 88.5, h: 88.5, on: true, hasImage: false },
  { id: 'k1l', name: 'แถว 1 ซ้าย', jig: 'A', shape: 'rect', w: 50.7, h: 29.7, on: true, hasImage: false },
  { id: 'k1r', name: 'แถว 1 ขวา', jig: 'A', shape: 'rect', w: 52.2, h: 30.7, on: true, hasImage: false },
  { id: 'k2l', name: 'แถว 2 ซ้าย', jig: 'A', shape: 'rect', w: 43.2, h: 28.5, on: true, hasImage: false },
  { id: 'k2r', name: 'แถว 2 ขวา', jig: 'A', shape: 'rect', w: 43.2, h: 28.5, on: true, hasImage: false },
  { id: 'k3l', name: 'แถว 3 ซ้าย (กลม)', jig: 'A', shape: 'ellipse', w: 39.5, h: 39.5, on: true, hasImage: false },
  { id: 'k3r', name: 'แถว 3 ขวา (กลม)', jig: 'A', shape: 'ellipse', w: 39.5, h: 39.5, on: true, hasImage: false },
  { id: 'b_sq', name: 'จิ๊ก B · สี่เหลี่ยมใหญ่', jig: 'B', shape: 'rect', w: 92.5, h: 89.5, on: true, hasImage: false },
  { id: 'b_k1l', name: 'จิ๊ก B · แถว 1 ซ้าย', jig: 'B', shape: 'rect', w: 52.7, h: 30.2, on: true, hasImage: false },
  { id: 'b_k2l', name: 'จิ๊ก B · แถว 2 ซ้าย', jig: 'B', shape: 'rect', w: 44.7, h: 29, on: true, hasImage: false },
  { id: 'b_k3l', name: 'จิ๊ก B · แถว 3 ซ้าย (กลม)', jig: 'B', shape: 'ellipse', w: 39.5, h: 39.5, on: true, hasImage: false },
];

export function isPortraitWoodShape(shapeLabel: string): boolean {
  const s = (shapeLabel || '').toLowerCase();
  if (
    s.includes('ที่รองแก้ว') ||
    s.includes('coaster') ||
    s.includes('วงกลม') ||
    s.includes('ทรงกลม') ||
    s.includes('circle') ||
    s.includes('หัวใจ') ||
    s.includes('heart')
  ) {
    return false;
  }
  return true;
}

export function pickBestSlotForShape(shapeLabel: string, slots: JigSlotSummary[]): string {
  const s = (shapeLabel || '').toLowerCase();
  let preferred: string[];
  if (s.includes('ที่รองแก้วสี่เหลี่ยม') || s.includes('coaster-square')) {
    preferred = ['sq', 'b_sq'];
  } else if (s.includes('ที่รองแก้ววงกลม') || s.includes('ที่รองแก้วกลม') || s.includes('coaster-round')) {
    preferred = ['ci'];
  } else if (s.includes('กลาง') || s.includes('4.3') || s.includes('2.85') || s.includes('43.2') || s.includes('k2')) {
    preferred = ['k2l', 'k2r', 'b_k2l'];
  } else if (s.includes('วงกลม') || s.includes('ทรงกลม') || s.includes('circle') || s.includes('k3')) {
    preferred = ['k3l', 'k3r', 'b_k3l'];
  } else if (s.includes('3×5') || s.includes('3x5') || s.includes('5×3') || s.includes('มุมมน') || s.includes('k1')) {
    preferred = ['k1l', 'k1r', 'b_k1l'];
  } else {
    preferred = ['k1l', 'k1r', 'k2l', 'k2r', 'k3l', 'k3r', 'b_k1l', 'b_k2l', 'b_k3l', 'sq', 'ci', 'b_sq'];
  }

  for (const id of preferred) {
    const found = slots.find((item) => item.id === id);
    if (found && !found.hasImage) return id;
  }
  return preferred[0] || 'k1l';
}

export function JigLaserPage({
  orders,
  settings,
  userRole,
  pendingOrderToLoad,
  onConsumedPendingOrder,
  pendingBackLogoBatch,
  onConsumedPendingBackLogoBatch,
  onOpenBackLogoStudio,
  onRefreshOrders,
  onShowToast,
}: JigLaserPageProps) {
  const [studioMode, setStudioMode] = useState<'v2' | 'classic'>('v2');
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const localFileInputRef = useRef<HTMLInputElement | null>(null);
  const [jigReady, setJigReady] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sourceTab, setSourceTab] = useState<'orders' | 'drive' | 'local-logo'>('orders');
  const [autoRotateHorizontal, setAutoRotateHorizontal] = useState(true);
  const [slots, setSlots] = useState<JigSlotSummary[]>(DEFAULT_SLOT_LIST);

  // Local image & Back Logo NFC state
  const [localTargetSlot, setLocalTargetSlot] = useState('auto');
  const [localPlacementMode, setLocalPlacementMode] = useState<'full' | 'back-nfc' | 'back-no-nfc'>('full');
  const [savedBackLogoVariant, setSavedBackLogoVariant] = useState<BackLogoVariant>('with-nfc');
  const [selectedBackLogoId, setSelectedBackLogoId] = useState<string>('');
  const [localBusy, setLocalBusy] = useState(false);
  const [savedBackLogo, setSavedBackLogo] = useState<BackLogoConfig | null>(null);
  const [loadingBackLogo, setLoadingBackLogo] = useState(false);

  // Order picker state
  const [onlyPending, setOnlyPending] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [orderSlotChoice, setOrderSlotChoice] = useState<Record<string, string>>({});
  const [placedOrders, setPlacedOrders] = useState<Record<string, string>>({});
  const [loadingOrderId, setLoadingOrderId] = useState<string | null>(null);

  // Drive picker state
  const [driveUrlInput, setDriveUrlInput] = useState('');
  const [driveTargetSlot, setDriveTargetSlot] = useState('auto');
  const [fetchingDriveUrl, setFetchingDriveUrl] = useState(false);
  const [driveLoadingList, setDriveLoadingList] = useState(false);
  const [driveFolders, setDriveFolders] = useState<DriveFolderItem[]>([]);
  const [localFiles, setLocalFiles] = useState<LocalCustomFileItem[]>([]);
  const [driveNotice, setDriveNotice] = useState<string | null>(null);

  const getJigApi = useCallback((): JigIframeApi | null => {
    const win = iframeRef.current?.contentWindow as (Window & { __jig?: JigIframeApi }) | null;
    return win?.__jig ?? null;
  }, []);

  const syncSlotSummary = useCallback(() => {
    const api = getJigApi();
    if (!api?.getSlotSummary) return;
    setSlots(api.getSlotSummary());
  }, [getJigApi]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      if (e.data?.type === 'jig-ready') {
        setJigReady(true);
        syncSlotSummary();
      } else if (e.data?.type === 'jig-slots-changed') {
        syncSlotSummary();
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [syncSlotSummary]);

  const loadOrderIntoJig = useCallback(
    async (order: OrderItem, explicitSlotId?: string, designId?: string, silentToast = false) => {
      const api = getJigApi();
      if (!api) {
        onShowToast('หน้าควบคุมจิ๊กกำลังโหลด กรุณารอสักครู่แล้วลองอีกครั้ง');
        return null;
      }
      const variant = designId ? order.designs?.find((d) => d.id === designId) : undefined;
      const shapeForSlot = variant?.woodShape || order.woodShape;
      const choiceKey = designId ? `${order.id}::${designId}` : order.id;

      const currentSlots = api.getSlotSummary();
      const chosen = explicitSlotId || orderSlotChoice[choiceKey] || orderSlotChoice[order.id] || 'auto';
      const targetSlot = chosen === 'auto' ? pickBestSlotForShape(shapeForSlot, currentSlots) : chosen;

      setLoadingOrderId(choiceKey);
      try {
        let srcUrl = '';
        let usedFallbackThumb = false;
        const bwEndpoint = withUrlBase(
          designId
            ? `/api/orders/${encodeURIComponent(order.id)}/designs/${encodeURIComponent(designId)}/laser-bw`
            : `/api/orders/${encodeURIComponent(order.id)}/laser-bw`,
        );
        const mockEndpoint = withUrlBase(
          designId
            ? `/api/orders/${encodeURIComponent(order.id)}/designs/${encodeURIComponent(designId)}/mockup`
            : `/api/orders/${encodeURIComponent(order.id)}/mockup`,
        );

        const bwResp = await fetch(bwEndpoint);
        if (bwResp.ok) {
          srcUrl = `${bwEndpoint}?t=${Date.now()}`;
        } else if (order.hasDesignFile || variant?.hasDesignFile) {
          const mockResp = await fetch(mockEndpoint);
          if (mockResp.ok) srcUrl = `${mockEndpoint}?t=${Date.now()}`;
        }
        if (!srcUrl && (variant?.thumbnailDataUrl || order.thumbnailDataUrl)) {
          srcUrl = withUrlBase(variant?.thumbnailDataUrl || order.thumbnailDataUrl || '');
          usedFallbackThumb = true;
        }
        if (!srcUrl) {
          throw new Error('ออเดอร์นี้ยังไม่มีไฟล์ภาพ (กรุณาออกแบบหรือแนบภาพก่อน)');
        }

        const labelSuffix = variant ? `_${variant.label}` : '';
        const res = await api.loadImageIntoSlot(
          targetSlot,
          srcUrl,
          `${order.queueNo}_${order.customerName}${labelSuffix}`,
          autoRotateHorizontal,
          { forceRotateHorizontal: isPortraitWoodShape(shapeForSlot) },
        );
        if (!res.ok) throw new Error(res.error || 'วางลงจิ๊กไม่สำเร็จ');

        syncSlotSummary();
        setPlacedOrders((prev) => ({ ...prev, [choiceKey]: targetSlot }));
        if (!silentToast) {
          const thumbNote = usedFallbackThumb
            ? ' (ใช้ภาพพรีวิวเก่า — แนะนำกดออกแบบในสตูดิโอเพื่อสร้างไฟล์เลเซอร์คมชัด)'
            : '';
          onShowToast(
            `ส่งคิว ${order.queueNo}${variant ? ` (${variant.label})` : ` (${order.customerName})`} ลงช่อง "${res.slotName || targetSlot}"${res.rotated ? ' (หมุนแนวนอนให้อัตโนมัติ)' : ''} แล้ว${thumbNote}`,
          );
        }
        return targetSlot;
      } catch (err) {
        onShowToast(err instanceof Error ? err.message : 'ส่งเข้าจิ๊กไม่สำเร็จ');
        return null;
      } finally {
        setLoadingOrderId(null);
      }
    },
    [autoRotateHorizontal, getJigApi, onShowToast, orderSlotChoice, syncSlotSummary],
  );

  const loadAllOrderDesignsIntoJig = useCallback(
    async (order: OrderItem) => {
      const designs = order.designs || [];
      if (designs.length <= 1) {
        await loadOrderIntoJig(order, 'auto', designs[0]?.id);
        return;
      }
      let placedCount = 0;
      for (const d of designs) {
        const slot = await loadOrderIntoJig(order, 'auto', d.id, true);
        if (slot) placedCount += 1;
      }
      onShowToast(`วางครบ ${placedCount}/${designs.length} แบบของคิว ${order.queueNo} ลงจิ๊กแล้ว`);
    },
    [loadOrderIntoJig, onShowToast],
  );

  // Handle incoming 1-click order from OrderTracker
  useEffect(() => {
    if (!pendingOrderToLoad || !jigReady) return;
    const { order, designId, loadAllDesigns } = pendingOrderToLoad;
    onConsumedPendingOrder();
    if (loadAllDesigns && order.designs && order.designs.length > 1) {
      loadAllOrderDesignsIntoJig(order);
    } else {
      loadOrderIntoJig(order, 'auto', designId);
    }
  }, [pendingOrderToLoad, jigReady, loadOrderIntoJig, loadAllOrderDesignsIntoJig, onConsumedPendingOrder]);

  // Handle incoming Back-Logo batch from BackLogoPage
  useEffect(() => {
    if (!pendingBackLogoBatch || !jigReady) return;
    setStudioMode('classic');
    const batch = pendingBackLogoBatch;
    onConsumedPendingBackLogoBatch();
    (async () => {
      const api = getJigApi();
      if (!api) return;
      let count = 0;
      for (const item of batch.items) {
        const res = await api.loadImageIntoSlot(
          item.slotId,
          item.dataUrl,
          item.fileName,
          item.autoRotateHorizontal,
          {
            exactFit: item.exactFit,
            mode: 'thr',
            thr: 128,
            physW: item.physW,
            physH: item.physH,
            syncSlotSize: item.syncSlotSize ?? true,
          },
        );
        if (res.ok) count++;
      }
      syncSlotSummary();
      onShowToast(`ส่งโลโก้ด้านหลัง (${batch.label}) ลงจิ๊ก ${count} ช่องเรียบร้อยแล้ว`);
    })().catch((err) => {
      onShowToast(err instanceof Error ? err.message : 'ส่งโลโก้ด้านหลังลงจิ๊กไม่สำเร็จ');
    });
  }, [pendingBackLogoBatch, jigReady, getJigApi, onConsumedPendingBackLogoBatch, onShowToast, syncSlotSummary]);

  const blanksCatalog = useMemo<BlankCatalogItem[]>(() => {
    if (settings?.blankCatalog && settings.blankCatalog.length > 0) return settings.blankCatalog;
    return getFallbackBlankCatalog();
  }, [settings?.blankCatalog]);

  const fetchSavedBackLogo = useCallback(async () => {
    setLoadingBackLogo(true);
    try {
      const res = await fetch(withUrlBase('/api/admin/back-logo'));
      if (!res.ok) return;
      const data = (await res.json()) as { config?: BackLogoConfig };
      if (data.config) setSavedBackLogo(normalizeBackLogoConfigClient(data.config, blanksCatalog));
    } catch {
      // ignore
    } finally {
      setLoadingBackLogo(false);
    }
  }, [blanksCatalog]);

  useEffect(() => {
    if (sourceTab === 'local-logo') {
      fetchSavedBackLogo();
    }
  }, [sourceTab, fetchSavedBackLogo]);

  const handleUploadLocalFileToJig = async (file: File) => {
    const api = getJigApi();
    if (!api) {
      onShowToast('หน้าควบคุมจิ๊กกำลังโหลด กรุณารอสักครู่');
      return;
    }
    setLocalBusy(true);
    try {
      const rawUrl = await fileToDataUrl(file);
      const currentSlots = api.getSlotSummary();
      const targetSlot =
        localTargetSlot === 'auto'
          ? pickBestSlotForShape(file.name, currentSlots)
          : localTargetSlot;

      if (localPlacementMode === 'full') {
        const placed = await api.loadImageIntoSlot(targetSlot, rawUrl, file.name, autoRotateHorizontal);
        if (!placed.ok) throw new Error(placed.error || 'วางลงจิ๊กไม่สำเร็จ');
        syncSlotSummary();
        onShowToast(`วางรูปจากเครื่อง "${file.name}" ลงช่อง "${placed.slotName || targetSlot}" แล้ว`);
        return;
      }

      // Back-side logo placement ('back-nfc' or 'back-no-nfc')
      const shapeId: WoodShapeId = JIG_SLOT_TO_SHAPE_ID[targetSlot] || 'rounded-rect';
      const blank = blanksCatalog.find((b) => b.id === shapeId) || blanksCatalog[0];
      const baseLayout =
        localPlacementMode === 'back-no-nfc'
          ? savedBackLogo?.noNfcLayouts?.[shapeId] || getDefaultNoNfcLayoutForBlank(blank)
          : savedBackLogo?.layouts?.[shapeId] || getDefaultBackLogoLayoutForBlank(blank, 25);
      const processed = await processImageForLaser(rawUrl, {
        mode: 'threshold',
        threshold: savedBackLogo?.processOptions?.threshold ?? 170,
        signatureSensitivity: 18,
        lineWeight: savedBackLogo?.processOptions?.lineWeight ?? 0,
        despeckle: savedBackLogo?.processOptions?.despeckle ?? true,
        invert: savedBackLogo?.processOptions?.invert ?? false,
        autoTrim: savedBackLogo?.processOptions?.autoTrim ?? true,
      });
      const aspectRatio = processed.width / Math.max(1, processed.height);
      const img = await loadHtmlImage(processed.bwDataUrl);
      const wood = buildWoodConfigFromBlank(blank, 'beech');
      const composedUrl = renderBackLogoExportPngDataUrl(wood, baseLayout, img, aspectRatio, 14);
      const placed = await api.loadImageIntoSlot(
        targetSlot,
        composedUrl,
        `${localPlacementMode}-${file.name}`,
        autoRotateHorizontal,
        {
          exactFit: true,
          mode: 'thr',
          thr: 128,
          physW: blank.widthMm,
          physH: blank.heightMm,
          syncSlotSize: true,
        },
      );
      if (!placed.ok) throw new Error(placed.error || 'วางลงจิ๊กไม่สำเร็จ');
      syncSlotSummary();
      onShowToast(
        localPlacementMode === 'back-no-nfc'
          ? `วางโลโก้ใหญ่ตรงกลาง (ไม่แปะ NFC) ลงช่อง "${placed.slotName || targetSlot}" แล้ว`
          : `วางโลโก้เล็กใต้ NFC Ø${baseLayout.nfcDiameterMm}mm ลงช่อง "${placed.slotName || targetSlot}" แล้ว`,
      );
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'วางรูปจากเครื่องไม่สำเร็จ');
    } finally {
      setLocalBusy(false);
    }
  };

  const handleApplySavedBackLogoToSlots = async (slotIds: string[], label: string) => {
    const api = getJigApi();
    if (!api) {
      onShowToast('หน้าควบคุมจิ๊กกำลังโหลด กรุณารอสักครู่');
      return;
    }
    const cfg = savedBackLogo;
    if (!cfg) {
      onShowToast('กำลังโหลดข้อมูลโลโก้ด้านหลัง กรุณารอสักครู่');
      return;
    }
    setLocalBusy(true);
    try {
      const variantMap = getLayoutsForVariant(cfg, savedBackLogoVariant);
      let count = 0;
      for (const slotId of slotIds) {
        const shapeId = JIG_SLOT_TO_SHAPE_ID[slotId];
        if (!shapeId) continue;
        const blank = blanksCatalog.find((b) => b.id === shapeId);
        if (!blank) continue;
        const layout =
          variantMap?.[shapeId] ||
          getDefaultLayoutForVariant(blank, savedBackLogoVariant, cfg.defaultNfcDiameterMm || 25);
        const eff = getEffectiveLayoutImages(cfg, layout, selectedBackLogoId || undefined);
        const secEff = getSecondaryLogoEffectiveImages(cfg, layout);
        if (!eff.bwDataUrl && !secEff?.bwDataUrl && !layout.subtitleText.trim() && !layout.engraveNfcGuideRing) continue;
        const img = eff.bwDataUrl ? await loadHtmlImage(eff.bwDataUrl) : null;
        const secImg = secEff?.bwDataUrl ? await loadHtmlImage(secEff.bwDataUrl) : null;
        const wood = buildWoodConfigFromBlank(blank, 'beech');
        const composedUrl = renderBackLogoExportPngDataUrl(
          wood,
          layout,
          img,
          eff.aspectRatio,
          14,
          secImg,
          secEff?.aspectRatio ?? 1.8,
        );
        const res = await api.loadImageIntoSlot(
          slotId,
          composedUrl,
          `back-logo-${savedBackLogoVariant}-${shapeId}-${slotId}`,
          autoRotateHorizontal,
          {
            exactFit: true,
            mode: 'thr',
            thr: 128,
            physW: blank.widthMm,
            physH: blank.heightMm,
            syncSlotSize: true,
          },
        );
        if (res.ok) count++;
      }
      if (count === 0) {
        onShowToast('ยังไม่มีโลโก้ด้านหลังที่บันทึกไว้ กรุณาอัปโหลดในหน้า "โลโก้ด้านหลัง (NFC)" ก่อน');
        return;
      }
      syncSlotSummary();
      const variantText = savedBackLogoVariant === 'no-nfc' ? 'ไม่แปะ NFC' : 'แปะ NFC';
      onShowToast(`เติมโลโก้ด้านหลัง (${variantText} · ${label}) ลงจิ๊ก ${count} ช่องแล้ว`);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'เติมโลโก้ด้านหลังไม่สำเร็จ');
    } finally {
      setLocalBusy(false);
    }
  };

  const handleSyncAllSlotSizes = useCallback(() => {
    const api = getJigApi();
    if (!api) {
      onShowToast('หน้าควบคุมจิ๊กกำลังโหลด กรุณารอสักครู่');
      return;
    }
    const currentSlots = api.getSlotSummary();
    const sizeMap: Record<string, { w: number; h: number }> = {};
    for (const s of currentSlots) {
      const shapeId = JIG_SLOT_TO_SHAPE_ID[s.id];
      if (!shapeId) continue;
      const blank = blanksCatalog.find((b) => b.id === shapeId);
      if (!blank) continue;
      const isHoriz = s.w > s.h * 1.1;
      const w = isHoriz ? Math.max(blank.widthMm, blank.heightMm) : blank.widthMm;
      const h = isHoriz ? Math.min(blank.widthMm, blank.heightMm) : blank.heightMm;
      sizeMap[s.id] = { w, h };
    }
    const res = api.syncSlotDimensions(sizeMap);
    syncSlotSummary();
    onShowToast(`ซิงค์ขนาดช่องจิ๊ก ${res.updated ?? Object.keys(sizeMap).length} ช่องตรงกับหน้าตั้งค่าขนาดสินค้าแล้ว`);
  }, [blanksCatalog, getJigApi, onShowToast, syncSlotSummary]);

  const handleFetchDriveList = useCallback(async () => {
    setDriveLoadingList(true);
    setDriveNotice(null);
    try {
      const res = await fetch(withUrlBase('/api/jig/drive-files'));
      const data = (await res.json()) as {
        driveConnected?: boolean;
        folders?: DriveFolderItem[];
        localFiles?: LocalCustomFileItem[];
        message?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'ดึงรายการไม่สำเร็จ');
      setDriveFolders(data.folders || []);
      setLocalFiles(data.localFiles || []);
      if (data.message) setDriveNotice(data.message);
    } catch (err) {
      setDriveNotice(err instanceof Error ? err.message : 'โหลดรายการไม่สำเร็จ');
    } finally {
      setDriveLoadingList(false);
    }
  }, []);

  useEffect(() => {
    if (sourceTab === 'drive') {
      handleFetchDriveList();
    }
  }, [sourceTab, handleFetchDriveList]);

  const handleLoadFromDriveUrl = async () => {
    const api = getJigApi();
    if (!api) {
      onShowToast('หน้าควบคุมจิ๊กกำลังโหลด กรุณารอสักครู่');
      return;
    }
    if (!driveUrlInput.trim()) {
      onShowToast('กรุณาวางลิงก์ไฟล์รูปหรือ File ID จาก Google Drive');
      return;
    }
    setFetchingDriveUrl(true);
    try {
      const res = await fetch(withUrlBase('/api/jig/drive-fetch'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileIdOrUrl: driveUrlInput.trim() }),
      });
      const data = (await res.json()) as { ok?: boolean; dataUrl?: string; fileName?: string; error?: string };
      if (!res.ok || !data.dataUrl) {
        throw new Error(data.error || 'โหลดรูปจาก Google Drive ไม่สำเร็จ');
      }
      const currentSlots = api.getSlotSummary();
      const targetSlot =
        driveTargetSlot === 'auto'
          ? pickBestSlotForShape(data.fileName || '', currentSlots)
          : driveTargetSlot;
      const placed = await api.loadImageIntoSlot(
        targetSlot,
        data.dataUrl,
        data.fileName || 'drive-image',
        autoRotateHorizontal,
      );
      if (!placed.ok) throw new Error(placed.error || 'วางลงจิ๊กไม่สำเร็จ');
      syncSlotSummary();
      setDriveUrlInput('');
      onShowToast(`ดึงรูปจาก Drive ลงช่อง "${placed.slotName || targetSlot}" แล้ว`);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'ดึงรูปจาก Drive ไม่สำเร็จ');
    } finally {
      setFetchingDriveUrl(false);
    }
  };

  const handleLoadDriveFolderFile = async (file: { id: string; name: string }, folderLabel: string) => {
    const api = getJigApi();
    if (!api) return;
    setFetchingDriveUrl(true);
    try {
      const res = await fetch(withUrlBase('/api/jig/drive-fetch'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileIdOrUrl: file.id }),
      });
      const data = (await res.json()) as { dataUrl?: string; fileName?: string; error?: string };
      if (!res.ok || !data.dataUrl) throw new Error(data.error || 'โหลดไฟล์จาก Drive ไม่สำเร็จ');

      const currentSlots = api.getSlotSummary();
      const targetSlot =
        driveTargetSlot === 'auto'
          ? pickBestSlotForShape(`${folderLabel} ${file.name}`, currentSlots)
          : driveTargetSlot;
      const placed = await api.loadImageIntoSlot(targetSlot, data.dataUrl, file.name, autoRotateHorizontal);
      if (!placed.ok) throw new Error(placed.error || 'วางลงจิ๊กไม่สำเร็จ');
      syncSlotSummary();
      onShowToast(`วาง "${file.name}" ลงช่อง "${placed.slotName || targetSlot}" แล้ว`);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'โหลดไฟล์จาก Drive ไม่สำเร็จ');
    } finally {
      setFetchingDriveUrl(false);
    }
  };

  const handleLoadLocalCustomFile = async (item: LocalCustomFileItem) => {
    const api = getJigApi();
    if (!api) return;
    const currentSlots = api.getSlotSummary();
    const targetSlot =
      driveTargetSlot === 'auto'
        ? pickBestSlotForShape(item.woodShape, currentSlots)
        : driveTargetSlot;
    try {
      const placed = await api.loadImageIntoSlot(
        targetSlot,
        withUrlBase(`${item.localUrl}?t=${Date.now()}`),
        item.fileName,
        autoRotateHorizontal,
      );
      if (!placed.ok) throw new Error(placed.error || 'วางลงจิ๊กไม่สำเร็จ');
      syncSlotSummary();
      setPlacedOrders((prev) => ({ ...prev, [item.orderId]: targetSlot }));
      onShowToast(`วาง "${item.fileName}" ลงช่อง "${placed.slotName || targetSlot}" แล้ว`);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'วางไฟล์ไม่สำเร็จ');
    }
  };

  const occupiedCount = slots.filter((s) => s.hasImage).length;

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      if (o.status === 'cancelled') return false;
      if (onlyPending && o.status === 'done') return false;
      if (!q) return true;
      return (
        o.queueNo.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.woodShape.toLowerCase().includes(q) ||
        o.engravedText.toLowerCase().includes(q)
      );
    });
  }, [orders, onlyPending, searchQuery]);

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-stone-900">
      <div className="flex items-center justify-between border-b border-stone-700 bg-stone-950 px-4 py-1.5 text-xs text-stone-200">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setStudioMode('v2')}
            className={`rounded-lg px-3 py-1 font-bold transition ${
              studioMode === 'v2' ? 'bg-amber-600 text-white shadow-xs' : 'bg-stone-800 text-stone-300 hover:bg-stone-700'
            }`}
          >
            Laser Studio v2 (Dynamic Jig &amp; Safety)
          </button>
          <button
            type="button"
            onClick={() => setStudioMode('classic')}
            className={`rounded-lg px-3 py-1 font-bold transition ${
              studioMode === 'classic' ? 'bg-amber-600 text-white shadow-xs' : 'bg-stone-800 text-stone-300 hover:bg-stone-700'
            }`}
          >
            Classic Jig Tool (Legacy Web Serial)
          </button>
        </div>
        <span className="hidden text-[11px] text-stone-400 md:inline">
          {studioMode === 'v2'
            ? 'โหมดใหม่: Auto-Nesting, Pre-Flight Safety Interlocks, LightBurn .lbrn2 & Virtual GRBL Simulator'
            : 'โหมด Classic เดิม (public/jig-tool.html)'}
        </span>
      </div>

      {studioMode === 'v2' && (
        <LaserStudioV2
          orders={orders}
          settings={settings}
          userRole={userRole}
          onRefreshOrders={onRefreshOrders}
          onShowToast={onShowToast}
        />
      )}

      <div className={studioMode === 'classic' ? 'flex flex-1 overflow-hidden bg-stone-900' : 'hidden'}>
        {/* Left Admin Order & Drive Picker Sidebar */}
      {sidebarOpen ? (
        <aside className="flex w-86 shrink-0 flex-col border-r border-stone-200 bg-white">
          <div className="border-b border-stone-200 bg-amber-50/70 px-3.5 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Crosshair className="h-4 w-4 text-amber-800" />
                <span className="text-xs font-extrabold text-stone-900">ส่งลายลงช่องจิ๊ก (Admin เท่านั้น)</span>
              </div>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="rounded-lg p-1 text-stone-500 hover:bg-amber-100"
                title="พับแถบข้างเพื่อขยายหน้าจอจิ๊กเต็มจอ"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
              <span className="rounded-full bg-amber-800 px-2.5 py-0.5 font-bold text-white">
                วางแล้ว {occupiedCount} / {slots.length} ช่อง
              </span>
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={handleSyncAllSlotSizes}
                  className="flex items-center gap-1 rounded-lg border border-blue-300 bg-blue-50 px-2 py-1 font-semibold text-blue-800 hover:bg-blue-100"
                  title="ปรับขนาดกว้าง×สูงของทุกช่องจิ๊กให้ตรงกับหน้าตั้งค่าร้าน (คงตำแหน่งศูนย์ Calibrate เดิม)"
                >
                  <RefreshCw className="h-3 w-3" />
                  ซิงค์ขนาดช่อง
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const api = getJigApi();
                    if (!api) return;
                    await api.resetToDefaultCal();
                    syncSlotSummary();
                    onShowToast('โหลดค่า Calibrate จิ๊กจริงเรียบร้อยแล้ว');
                  }}
                  className="flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2 py-1 font-semibold text-stone-700 hover:bg-stone-50"
                  title="รีเซ็ตค่า Calibrate 4 มุม & ขนาดช่องตรงกับไฟล์ JSON ของร้าน"
                >
                  <RotateCcw className="h-3 w-3" />
                  ค่า Cal จริง
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const api = getJigApi();
                    if (!api) return;
                    api.clearAllSlots();
                    setPlacedOrders({});
                    syncSlotSummary();
                    onShowToast('ล้างรูปทุกช่องบนจิ๊กแล้ว');
                  }}
                  className="flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 font-semibold text-rose-700 hover:bg-rose-100"
                  title="ล้างภาพทุกช่องบนจิ๊ก"
                >
                  <Trash2 className="h-3 w-3" />
                  ล้างช่อง
                </button>
              </div>
            </div>

            <label className="mt-2 flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-stone-700">
              <input
                type="checkbox"
                checked={autoRotateHorizontal}
                onChange={(e) => setAutoRotateHorizontal(e.target.checked)}
                className="h-3.5 w-3.5 accent-amber-700"
              />
              <RotateCw className="h-3 w-3 text-amber-700" />
              หมุนพวงกุญแจเป็นแนวนอน 90° ให้ตรงจิ๊กอัตโนมัติ
            </label>
          </div>

          {/* Source Switcher */}
          <div className="grid grid-cols-3 border-b border-stone-200 bg-stone-100 p-1 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setSourceTab('orders')}
              className={`flex items-center justify-center gap-1 rounded-lg py-1.5 transition ${
                sourceTab === 'orders' ? 'bg-white text-amber-900 shadow-xs' : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              <ClipboardList className="h-3.5 w-3.5" />
              คิว ({filteredOrders.length})
            </button>
            <button
              type="button"
              onClick={() => setSourceTab('drive')}
              className={`flex items-center justify-center gap-1 rounded-lg py-1.5 transition ${
                sourceTab === 'drive' ? 'bg-white text-emerald-900 shadow-xs' : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              <Cloud className="h-3.5 w-3.5" />
              Drive
            </button>
            <button
              type="button"
              onClick={() => setSourceTab('local-logo')}
              className={`flex items-center justify-center gap-1 rounded-lg py-1.5 transition ${
                sourceTab === 'local-logo' ? 'bg-white text-blue-900 shadow-xs' : 'text-stone-500 hover:text-stone-800'
              }`}
            >
              <Stamp className="h-3.5 w-3.5" />
              จากเครื่อง/NFC
            </button>
          </div>

          {sourceTab === 'orders' ? (
            <div className="flex flex-1 flex-col overflow-hidden">
              <div className="space-y-2 border-b border-stone-200 p-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="ค้นหาเลขคิว ชื่อลูกค้า ทรงไม้..."
                    className="w-full rounded-lg border border-stone-300 py-1.5 pl-8 pr-2.5 text-xs outline-none focus:border-amber-600"
                  />
                </div>
                <div className="flex items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setOnlyPending(true)}
                    className={`flex-1 rounded-lg py-1 font-semibold ${
                      onlyPending ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600'
                    }`}
                  >
                    เฉพาะคิวรอทำ
                  </button>
                  <button
                    type="button"
                    onClick={() => setOnlyPending(false)}
                    className={`flex-1 rounded-lg py-1 font-semibold ${
                      !onlyPending ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-600'
                    }`}
                  >
                    ทั้งหมด
                  </button>
                </div>
              </div>

              <div className="flex-1 space-y-2 overflow-y-auto p-3 text-xs">
                {filteredOrders.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-stone-300 p-6 text-center text-[11px] text-stone-500">
                    ยังไม่มีคิวในกลุ่มนี้
                    <br />
                    สลับไปแท็บ "จาก Google Drive" หรือ "ทั้งหมด" ได้ครับ
                  </div>
                ) : (
                  filteredOrders.map((order) => {
                    const orderDesigns = order.designs ?? [];
                    const isMultiDesign = orderDesigns.length > 1;
                    const placedSlot = placedOrders[order.id];
                    const selectedSlot = orderSlotChoice[order.id] || 'auto';
                    const hasArt = Boolean(
                      order.hasSvgFile ||
                        order.hasDesignFile ||
                        order.thumbnailDataUrl ||
                        orderDesigns.length > 0 ||
                        (order.filesCleanedAt && (order.driveFolderUrl || order.sheetSynced)),
                    );

                    return (
                      <div
                        key={order.id}
                        className={`rounded-xl border p-2.5 transition ${
                          placedSlot ? 'border-emerald-300 bg-emerald-50/40' : 'border-stone-200 bg-white'
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
                          {order.thumbnailDataUrl ? (
                            <img
                              src={withUrlBase(order.thumbnailDataUrl)}
                              alt={order.queueNo}
                              className="h-11 w-11 shrink-0 rounded-lg border border-stone-200 bg-stone-50 object-contain"
                            />
                          ) : (
                            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-stone-200 bg-stone-100 text-stone-400">
                              <ImageIcon className="h-5 w-5" />
                            </div>
                          )}

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate font-bold text-stone-900">
                                <span className="mr-1 font-mono text-amber-800">{order.queueNo}</span>
                                {order.customerName}
                              </span>
                              {placedSlot && !isMultiDesign && (
                                <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                                  <CheckCircle2 className="h-2.5 w-2.5" />
                                  {placedSlot}
                                </span>
                              )}
                              {!hasArt && (
                                <span className="shrink-0 rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                  ยังไม่ออกแบบ
                                </span>
                              )}
                            </div>
                            <div className="truncate text-[11px] text-stone-500">
                              {order.woodShape} • {order.quantity} ชิ้น
                              {isMultiDesign ? ` (${orderDesigns.length} แบบ)` : ''}
                            </div>
                            {order.engravedText && (
                              <div className="truncate text-[10px] font-semibold text-amber-900">
                                &ldquo;{order.engravedText}&rdquo;
                              </div>
                            )}
                          </div>
                        </div>

                        {isMultiDesign ? (
                          <div className="mt-2 space-y-1.5 border-t border-stone-100 pt-2">
                            <button
                              type="button"
                              disabled={Boolean(loadingOrderId)}
                              onClick={() => loadAllOrderDesignsIntoJig(order)}
                              className="flex w-full items-center justify-center gap-1 rounded-lg bg-violet-700 py-1 text-[11px] font-bold text-white hover:bg-violet-800 disabled:opacity-45"
                            >
                              <Crosshair className="h-3 w-3" />
                              วางครบทั้ง {orderDesigns.length} แบบลงจิ๊ก
                            </button>
                            {orderDesigns.map((d) => {
                              const dKey = `${order.id}::${d.id}`;
                              const dPlaced = placedOrders[dKey];
                              const dChoice = orderSlotChoice[dKey] || 'auto';
                              return (
                                <div key={d.id} className="rounded-lg border border-stone-200 bg-stone-50/70 p-1.5">
                                  <div className="flex items-center justify-between gap-1 text-[10px]">
                                    <span className="truncate font-bold text-stone-800">
                                      {d.label} (×{d.copies})
                                    </span>
                                    {dPlaced && (
                                      <span className="inline-flex items-center gap-0.5 rounded bg-emerald-600 px-1.5 py-0.5 font-bold text-white">
                                        <CheckCircle2 className="h-2.5 w-2.5" />
                                        {dPlaced}
                                      </span>
                                    )}
                                  </div>
                                  <div className="mt-1 flex items-center gap-1">
                                    <select
                                      value={dChoice}
                                      onChange={(e) => setOrderSlotChoice((p) => ({ ...p, [dKey]: e.target.value }))}
                                      className="min-w-0 flex-1 rounded border border-stone-300 bg-white px-1.5 py-0.5 text-[10px]"
                                    >
                                      <option value="auto">อัตโนมัติ</option>
                                      {slots.map((s) => (
                                        <option key={s.id} value={s.id}>
                                          {s.hasImage ? '✓ ' : ''}
                                          {s.name}
                                        </option>
                                      ))}
                                    </select>
                                    <button
                                      type="button"
                                      disabled={loadingOrderId === dKey}
                                      onClick={() => loadOrderIntoJig(order, undefined, d.id)}
                                      className="shrink-0 rounded bg-amber-700 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-amber-800 disabled:opacity-45"
                                    >
                                      ลงจิ๊ก
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="mt-2 flex items-center gap-1.5">
                            <select
                              value={selectedSlot}
                              onChange={(e) => setOrderSlotChoice((p) => ({ ...p, [order.id]: e.target.value }))}
                              className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-2 py-1 text-[11px]"
                            >
                              <option value="auto">เลือกช่องอัตโนมัติตามทรง</option>
                              {slots.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.hasImage ? '✓ ' : ''}
                                  {s.name} ({s.w.toFixed(0)}×{s.h.toFixed(0)})
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={!hasArt || loadingOrderId === order.id}
                              onClick={() => loadOrderIntoJig(order)}
                              className="flex shrink-0 items-center gap-1 rounded-lg bg-amber-700 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-amber-800 disabled:opacity-45"
                            >
                              {loadingOrderId === order.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Crosshair className="h-3 w-3" />
                              )}
                              วางลงจิ๊ก
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          ) : sourceTab === 'drive' ? (
            <div className="flex flex-1 flex-col overflow-hidden">
              <div className="space-y-2.5 border-b border-stone-200 p-3 text-xs">
                <div>
                  <label className="text-[11px] font-bold text-stone-700">ช่องที่จะวางบนจิ๊ก:</label>
                  <select
                    value={driveTargetSlot}
                    onChange={(e) => setDriveTargetSlot(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="auto">เลือกช่องว่างอัตโนมัติตามชื่อไฟล์/ทรง</option>
                    {slots.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.hasImage ? '✓ ' : ''}
                        {s.name} ({s.w.toFixed(0)}×{s.h.toFixed(0)} มม.)
                      </option>
                    ))}
                  </select>
                </div>

                {/* Direct Google Drive link input */}
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-2.5">
                  <label className="flex items-center gap-1 text-[11px] font-bold text-emerald-950">
                    <Link2 className="h-3.5 w-3.5 text-emerald-700" />
                    วางลิงก์รูปจาก Google Drive โดยตรง
                  </label>
                  <input
                    type="text"
                    value={driveUrlInput}
                    onChange={(e) => setDriveUrlInput(e.target.value)}
                    placeholder="https://drive.google.com/file/d/... หรือ File ID"
                    className="mt-1 w-full rounded-lg border border-emerald-200 bg-white px-2.5 py-1.5 font-mono text-[11px] outline-none focus:border-emerald-600"
                  />
                  <button
                    type="button"
                    disabled={fetchingDriveUrl || !driveUrlInput.trim()}
                    onClick={handleLoadFromDriveUrl}
                    className="mt-1.5 flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-700 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    {fetchingDriveUrl ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Cloud className="h-3.5 w-3.5" />}
                    ดึงรูปจากลิงก์ Drive ลงจิ๊ก
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={driveLoadingList}
                    onClick={handleFetchDriveList}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-stone-300 bg-white py-1.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-50"
                  >
                    {driveLoadingList ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    รีเฟรชรายการไฟล์จาก Drive
                  </button>
                  {settings?.driveRootFolderId && (
                    <a
                      href={`https://drive.google.com/drive/folders/${settings.driveRootFolderId}`}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                      title="เปิดโฟลเดอร์ WoodLaser-Orders ใน Google Drive"
                    >
                      <ExternalLink className="h-3 w-3" />
                      เปิด Drive
                    </a>
                  )}
                </div>

                {driveNotice && (
                  <p className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900">{driveNotice}</p>
                )}
              </div>

              <div className="flex-1 space-y-2.5 overflow-y-auto p-3 text-xs">
                {driveFolders.map((folder) => (
                  <div key={folder.folderName} className="rounded-xl border border-emerald-200 bg-emerald-50/30 p-2.5">
                    <div className="flex items-center justify-between gap-1">
                      <span className="flex items-center gap-1 truncate font-bold text-stone-900">
                        <FolderOpen className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                        {folder.folderName}
                      </span>
                      <a
                        href={folder.folderUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[10px] font-semibold text-emerald-700 hover:underline"
                      >
                        เปิดโฟลเดอร์
                      </a>
                    </div>
                    <div className="mt-1.5 space-y-1">
                      {folder.files.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          disabled={fetchingDriveUrl}
                          onClick={() => handleLoadDriveFolderFile(f, folder.folderName)}
                          className="flex w-full items-center justify-between gap-2 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-left text-[11px] hover:border-amber-500 hover:bg-amber-50/40"
                        >
                          <span className="truncate font-medium text-stone-800">{f.name}</span>
                          <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                            วางลงจิ๊ก
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}

                {localFiles.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-bold text-stone-600">ไฟล์คัสตอมที่บันทึกไว้ในเครื่อง (02_custom):</div>
                    {localFiles.map((item) => (
                      <button
                        key={`${item.orderId}-${item.fileName}`}
                        type="button"
                        onClick={() => handleLoadLocalCustomFile(item)}
                        className="flex w-full items-center justify-between gap-2 rounded-xl border border-stone-200 bg-white px-2.5 py-2 text-left hover:border-amber-500 hover:bg-amber-50/40"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[11px] font-bold text-stone-900">{item.fileName}</div>
                          <div className="truncate text-[10px] text-stone-500">
                            {item.woodShape} • {item.kind === 'laser-bw' ? 'ไฟล์ลายเส้นขาว-ดำ' : 'ภาพพรีวิว'}
                          </div>
                        </div>
                        <span className="shrink-0 rounded-lg bg-amber-700 px-2 py-1 text-[10px] font-bold text-white">
                          ลงจิ๊ก
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {driveFolders.length === 0 && localFiles.length === 0 && !driveLoadingList && (
                  <div className="rounded-xl border border-dashed border-stone-300 p-5 text-center text-[11px] text-stone-500">
                    ยังไม่มีไฟล์คัสตอมใน Drive หรือโฟลเดอร์เครื่อง
                    <br />
                    สามารถวางลิงก์รูป Drive ด้านบนได้ทันทีครับ
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-1 flex-col space-y-3 overflow-y-auto p-3 text-xs">
              {/* Direct local image upload to Jig slot */}
              <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-2.5 space-y-2">
                <div className="flex items-center gap-1.5 font-bold text-amber-950">
                  <Upload className="h-3.5 w-3.5 text-amber-700" />
                  วางรูปจากเครื่องลงช่องจิ๊กโดยตรง
                </div>

                <div>
                  <label className="text-[10px] font-semibold text-stone-600">ช่องที่จะวาง:</label>
                  <select
                    value={localTargetSlot}
                    onChange={(e) => setLocalTargetSlot(e.target.value)}
                    className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2 py-1 text-[11px]"
                  >
                    <option value="auto">เลือกช่องว่างอัตโนมัติ</option>
                    {slots.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.hasImage ? '✓ ' : ''}
                        {s.name} ({s.w.toFixed(0)}×{s.h.toFixed(0)} มม.)
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-3 gap-1 rounded-lg bg-stone-100 p-0.5 text-[10px] font-bold">
                  <button
                    type="button"
                    onClick={() => setLocalPlacementMode('full')}
                    className={`rounded-md py-1 transition ${
                      localPlacementMode === 'full' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-500'
                    }`}
                  >
                    เต็มช่อง (หน้า)
                  </button>
                  <button
                    type="button"
                    onClick={() => setLocalPlacementMode('back-nfc')}
                    className={`rounded-md py-1 transition ${
                      localPlacementMode === 'back-nfc' ? 'bg-white text-blue-900 shadow-xs' : 'text-stone-500'
                    }`}
                  >
                    หลัง: แปะ NFC
                  </button>
                  <button
                    type="button"
                    onClick={() => setLocalPlacementMode('back-no-nfc')}
                    className={`rounded-md py-1 transition ${
                      localPlacementMode === 'back-no-nfc' ? 'bg-white text-amber-900 shadow-xs' : 'text-stone-500'
                    }`}
                  >
                    หลัง: ใหญ่กลาง
                  </button>
                </div>

                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={async (e) => {
                    e.preventDefault();
                    const file = e.dataTransfer.files?.[0];
                    if (file && file.type.startsWith('image/')) {
                      await handleUploadLocalFileToJig(file);
                    }
                  }}
                  onClick={() => localFileInputRef.current?.click()}
                  className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-amber-300 bg-white p-3 text-center transition hover:border-amber-600 hover:bg-amber-50/40"
                >
                  {localBusy ? (
                    <Loader2 className="h-5 w-5 animate-spin text-amber-700" />
                  ) : (
                    <Upload className="h-5 w-5 text-amber-700" />
                  )}
                  <span className="mt-1 text-[11px] font-bold text-stone-800">
                    คลิกเลือกไฟล์รูป หรือลากมาวางที่นี่
                  </span>
                  <span className="text-[10px] text-stone-500">
                    {localPlacementMode === 'back-nfc'
                      ? 'แปลงขาว-ดำและย่อวางในพื้นที่ว่างรอบ NFC Ø25mm'
                      : localPlacementMode === 'back-no-nfc'
                        ? 'แปลงขาว-ดำและวางโลโก้ใหญ่ตรงกลาง (ไม่แปะ NFC)'
                        : 'รองรับ PNG / JPG / SVG / WebP'}
                  </span>
                  <input
                    ref={localFileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) await handleUploadLocalFileToJig(file);
                    }}
                  />
                </div>
              </div>

              {/* Saved Back Logo NFC 25mm quick batch loader */}
              <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-2.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1 font-bold text-blue-950">
                    <Stamp className="h-3.5 w-3.5 text-blue-700" />
                    โลโก้ด้านหลัง (NFC Ø25mm)
                  </span>
                  <button
                    type="button"
                    onClick={fetchSavedBackLogo}
                    className="rounded p-1 text-blue-700 hover:bg-blue-100"
                    title="รีเฟรชโลโก้ที่บันทึกไว้"
                  >
                    <RefreshCw className={`h-3 w-3 ${loadingBackLogo ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                {savedBackLogo?.logoProcessedBwDataUrl ? (
                  <div className="flex items-center gap-2 rounded-lg border border-blue-200 bg-white p-2">
                    <img
                      src={savedBackLogo.logoProcessedBwDataUrl}
                      alt="โลโก้ด้านหลัง"
                      className="h-10 w-14 shrink-0 rounded border border-stone-200 object-contain p-0.5"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[11px] font-bold text-stone-900">
                        {savedBackLogo.logoFileName || 'โลโก้ร้าน'}
                      </div>
                      <div className="text-[10px] text-stone-500">
                        NFC Ø{savedBackLogo.defaultNfcDiameterMm}mm • พร้อมเติมลงจิ๊ก 1:1
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-lg border border-dashed border-blue-200 bg-white/80 p-2 text-center text-[10px] text-stone-500">
                    ยังไม่ได้บันทึกโลโก้หลักด้านหลัง
                  </div>
                )}

                {(savedBackLogo?.logoLibrary ?? []).length > 0 && (
                  <div>
                    <label className="text-[10px] font-semibold text-blue-950">เลือกแบบโลโก้จากคลัง:</label>
                    <select
                      value={selectedBackLogoId}
                      onChange={(e) => setSelectedBackLogoId(e.target.value)}
                      className="mt-0.5 w-full rounded-lg border border-blue-200 bg-white px-2 py-1 text-[11px]"
                    >
                      <option value="">ตามที่ตั้งค่าไว้ในแต่ละขนาด (ค่าเริ่มต้น)</option>
                      {(savedBackLogo?.logoLibrary ?? []).map((asset) => (
                        <option key={asset.id} value={asset.id}>
                          {asset.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-1 rounded-lg bg-blue-100/70 p-0.5 text-[10px] font-bold">
                  <button
                    type="button"
                    onClick={() => setSavedBackLogoVariant('with-nfc')}
                    className={`rounded-md py-1 transition ${
                      savedBackLogoVariant === 'with-nfc'
                        ? 'bg-blue-700 text-white shadow-xs'
                        : 'text-blue-900 hover:bg-white/60'
                    }`}
                  >
                    แบบแปะ NFC Ø{savedBackLogo?.defaultNfcDiameterMm || 25}mm
                  </button>
                  <button
                    type="button"
                    onClick={() => setSavedBackLogoVariant('no-nfc')}
                    className={`rounded-md py-1 transition ${
                      savedBackLogoVariant === 'no-nfc'
                        ? 'bg-amber-700 text-white shadow-xs'
                        : 'text-amber-900 hover:bg-white/60'
                    }`}
                  >
                    ไม่แปะ NFC (ใหญ่กลาง)
                  </button>
                </div>

                <div className="space-y-1.5">
                  <button
                    type="button"
                    disabled={localBusy}
                    onClick={() =>
                      handleApplySavedBackLogoToSlots(
                        ['sq', 'ci', 'k1l', 'k1r', 'k2l', 'k2r', 'k3l', 'k3r'],
                        'จิ๊ก A (8 ช่อง)',
                      )
                    }
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-stone-900 py-1.5 text-[11px] font-bold text-amber-300 hover:bg-stone-800 disabled:opacity-50"
                  >
                    <Crosshair className="h-3.5 w-3.5" />
                    เติมโลโก้ด้านหลัง จิ๊ก A (8 ช่อง)
                  </button>
                  <button
                    type="button"
                    disabled={localBusy}
                    onClick={() =>
                      handleApplySavedBackLogoToSlots(
                        ['sq', 'ci', 'k1l', 'k1r', 'k2l', 'k2r', 'k3l', 'k3r', 'b_sq', 'b_k1l', 'b_k2l', 'b_k3l'],
                        'จิ๊ก A+B (12 ช่อง)',
                      )
                    }
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-stone-800 bg-white py-1.5 text-[11px] font-bold text-stone-900 hover:bg-stone-100 disabled:opacity-50"
                  >
                    เติมโลโก้ด้านหลัง จิ๊ก A+B (12 ช่อง)
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1 pt-0.5 text-[10px]">
                  <button
                    type="button"
                    disabled={localBusy}
                    onClick={() => handleApplySavedBackLogoToSlots(['k1l', 'k1r', 'b_k1l'], '3×5 (k1)')}
                    className="rounded border border-blue-200 bg-white py-1 font-semibold text-blue-900 hover:bg-blue-100"
                  >
                    เฉพาะ 3×5 (k1)
                  </button>
                  <button
                    type="button"
                    disabled={localBusy}
                    onClick={() => handleApplySavedBackLogoToSlots(['k2l', 'k2r', 'b_k2l'], 'กลาง (k2)')}
                    className="rounded border border-blue-200 bg-white py-1 font-semibold text-blue-900 hover:bg-blue-100"
                  >
                    เฉพาะ กลาง (k2)
                  </button>
                  <button
                    type="button"
                    disabled={localBusy}
                    onClick={() => handleApplySavedBackLogoToSlots(['k3l', 'k3r', 'b_k3l'], 'กลม 4×4 (k3)')}
                    className="rounded border border-blue-200 bg-white py-1 font-semibold text-blue-900 hover:bg-blue-100"
                  >
                    เฉพาะ กลม 4×4 (k3)
                  </button>
                  <button
                    type="button"
                    disabled={localBusy}
                    onClick={() => handleApplySavedBackLogoToSlots(['ci', 'sq', 'b_sq'], 'ที่รองแก้ว')}
                    className="rounded border border-blue-200 bg-white py-1 font-semibold text-blue-900 hover:bg-blue-100"
                  >
                    เฉพาะ ที่รองแก้ว
                  </button>
                </div>

                <button
                  type="button"
                  onClick={onOpenBackLogoStudio}
                  className="flex w-full items-center justify-center gap-1 rounded-lg border border-amber-300 bg-amber-50 py-1.5 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                >
                  <Stamp className="h-3.5 w-3.5" />
                  เปิดหน้าตั้งค่าโลโก้ด้านหลัง (NFC)
                </button>
              </div>
            </div>
          )}
        </aside>
      ) : (
        <button
          type="button"
          onClick={() => setSidebarOpen(true)}
          className="flex flex-col items-center gap-1 border-r border-stone-700 bg-stone-950 px-2 py-4 text-[11px] font-bold text-amber-300 hover:bg-stone-900"
          title="เปิดแถบเลือกออเดอร์และไฟล์ Google Drive"
        >
          <PanelLeftOpen className="h-4 w-4" />
          <span className="writing-mode-vertical">ออเดอร์/Drive</span>
        </button>
      )}

      {/* Embedded ICSEC Jig Tool Controller */}
      <div className="relative flex-1 bg-stone-950">
        <iframe
          ref={iframeRef}
          src={withUrlBase('/jig-tool.html?v=4')}
          title="ICSEC Jig Tool Controller"
          allow="serial"
          className="h-full w-full border-0"
        />
      </div>
      </div>
    </div>
  );
}
