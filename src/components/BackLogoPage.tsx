import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Crosshair,
  Download,
  Eye,
  FileCode2,
  Image as ImageIcon,
  Layers,
  Loader2,
  Printer,
  RotateCcw,
  Save,
  Sliders,
  Sparkles,
  Stamp,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import { getWoodHoleGeometry, getWoodSvgOutlinePath } from '../data/woodPresets';
import type {
  BackLogoAsset,
  BackLogoConfig,
  BackLogoProcessOptions,
  BackLogoSizeLayout,
  BackLogoVariant,
  BlankCatalogItem,
  PendingBackLogoJigBatch,
  PendingBackLogoJigItem,
  PublicSettings,
  WoodShapeId,
  WoodToneId,
} from '../types';
import {
  buildWoodConfigFromBlank,
  computeBackLogoClearance,
  createDefaultBackLogoConfig,
  createDefaultSecondaryLogo,
  getDefaultBackLogoLayoutForBlank,
  getDefaultLayoutForVariant,
  getDefaultNoNfcLayoutForBlank,
  getEffectiveLayoutImages,
  getFallbackBlankCatalog,
  getLayoutsForVariant,
  getSecondaryLogoEffectiveImages,
  JIG_SLOT_TO_SHAPE_ID,
  normalizeBackLogoConfigClient,
  placeLogoInEmptySpace,
  resolveLogoFittedBoxMm,
  SHAPE_ID_TO_JIG_SLOTS,
  type BackLogoQuickPlacement,
} from '../utils/backLogoLayout';
import {
  createSampleShopLogoDataUrl,
  createStoreZipBlob,
  renderBackLogoCanvas,
  renderBackLogoExportCanvas,
  renderBackLogoExportPngDataUrl,
} from '../utils/backLogoRenderer';
import { fileToDataUrl, loadHtmlImage, processImageForLaser } from '../utils/imageProcessing';
import { addPngDpiMetadata } from '../utils/pngDpi';
import { withUrlBase } from '../utils/urlBase';

interface BackLogoPageProps {
  settings: PublicSettings | null;
  onShowToast: (msg: string) => void;
  onSendBatchToJig: (batch: PendingBackLogoJigBatch) => void;
}

const JIG_A_SLOT_ORDER = ['sq', 'ci', 'k1l', 'k1r', 'k2l', 'k2r', 'k3l', 'k3r'];
const JIG_ALL_SLOT_ORDER = [...JIG_A_SLOT_ORDER, 'b_sq', 'b_k1l', 'b_k2l', 'b_k3l'];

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

interface SizePreviewCanvasProps {
  blank: BlankCatalogItem;
  layout: BackLogoSizeLayout;
  logoImg: HTMLImageElement | null;
  logoAspectRatio: number;
  secondaryLogoImg?: HTMLImageElement | null;
  secondaryLogoAspectRatio?: number;
  mode: 'wood' | 'laser';
  tone: WoodToneId;
  width: number;
  height: number;
  showDimensions?: boolean;
  interactive?: boolean;
  onDragLogo?: (xMm: number, yMm: number) => void;
  onDragSecondaryLogo?: (xMm: number, yMm: number) => void;
  onDragNfc?: (xMm: number, yMm: number) => void;
}

function SizePreviewCanvas({
  blank,
  layout,
  logoImg,
  logoAspectRatio,
  secondaryLogoImg = null,
  secondaryLogoAspectRatio = 1.8,
  mode,
  tone,
  width,
  height,
  showDimensions = false,
  interactive = false,
  onDragLogo,
  onDragSecondaryLogo,
  onDragNfc,
}: SizePreviewCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [dragTarget, setDragTarget] = useState<'logo' | 'secondary' | 'nfc' | null>(null);
  const dragOffsetRef = useRef<{ dxMm: number; dyMm: number }>({ dxMm: 0, dyMm: 0 });

  const padX = showDimensions ? 24 : 18;
  const padY = showDimensions ? 26 : 16;
  const pxPerMm = Math.min(
    (width - padX) / Math.max(10, blank.widthMm),
    (height - padY) / Math.max(10, blank.heightMm),
  );
  const offsetX = (width - blank.widthMm * pxPerMm) / 2;
  const offsetY = (height - blank.heightMm * pxPerMm) / 2;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);

    const wood = buildWoodConfigFromBlank(blank, tone);

    renderBackLogoCanvas(ctx, width, height, {
      wood,
      layout,
      logoImg,
      logoAspectRatio,
      secondaryLogoImg,
      secondaryLogoAspectRatio,
      mode,
      pxPerMm,
      showNfcOverlay: true,
      showDimensions,
    });
    ctx.restore();
  }, [
    blank,
    layout,
    logoImg,
    logoAspectRatio,
    secondaryLogoImg,
    secondaryLogoAspectRatio,
    mode,
    tone,
    width,
    height,
    showDimensions,
    pxPerMm,
  ]);

  const clientToMm = (clientX: number, clientY: number): { xMm: number; yMm: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const cssX = ((clientX - rect.left) / Math.max(1, rect.width)) * width;
    const cssY = ((clientY - rect.top) / Math.max(1, rect.height)) * height;
    return {
      xMm: (cssX - offsetX) / pxPerMm,
      yMm: (cssY - offsetY) / pxPerMm,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!interactive) return;
    const pt = clientToMm(e.clientX, e.clientY);
    if (!pt) return;

    const hitPad = 2.0;

    if (layout.secondaryLogo?.enabled && onDragSecondaryLogo) {
      const sec = layout.secondaryLogo;
      const secFitted = resolveLogoFittedBoxMm(sec.widthMm, sec.maxHeightMm, secondaryLogoAspectRatio);
      const inSec =
        Math.abs(pt.xMm - sec.centerXMm) <= secFitted.widthMm / 2 + hitPad &&
        Math.abs(pt.yMm - sec.centerYMm) <= secFitted.heightMm / 2 + hitPad;
      if (inSec) {
        dragOffsetRef.current = { dxMm: sec.centerXMm - pt.xMm, dyMm: sec.centerYMm - pt.yMm };
        setDragTarget('secondary');
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
    }

    const fitted = resolveLogoFittedBoxMm(layout.logoWidthMm, layout.logoMaxHeightMm, logoAspectRatio);
    const inLogo =
      Math.abs(pt.xMm - layout.logoCenterXMm) <= fitted.widthMm / 2 + hitPad &&
      Math.abs(pt.yMm - layout.logoCenterYMm) <= fitted.heightMm / 2 + hitPad;

    if (inLogo && onDragLogo) {
      dragOffsetRef.current = { dxMm: layout.logoCenterXMm - pt.xMm, dyMm: layout.logoCenterYMm - pt.yMm };
      setDragTarget('logo');
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    if (layout.nfcEnabled && onDragNfc) {
      const distNfc = Math.hypot(pt.xMm - layout.nfcCenterXMm, pt.yMm - layout.nfcCenterYMm);
      if (distNfc <= layout.nfcDiameterMm / 2 + 1.0) {
        dragOffsetRef.current = { dxMm: layout.nfcCenterXMm - pt.xMm, dyMm: layout.nfcCenterYMm - pt.yMm };
        setDragTarget('nfc');
        e.currentTarget.setPointerCapture(e.pointerId);
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!interactive || !dragTarget) return;
    const pt = clientToMm(e.clientX, e.clientY);
    if (!pt) return;

    const rawX = pt.xMm + dragOffsetRef.current.dxMm;
    const rawY = pt.yMm + dragOffsetRef.current.dyMm;
    const centerX = blank.widthMm / 2;
    const snappedX = Math.abs(rawX - centerX) <= 0.8 ? centerX : rawX;
    const clampedX = Number(Math.max(1, Math.min(blank.widthMm - 1, snappedX)).toFixed(2));
    const clampedY = Number(Math.max(1, Math.min(blank.heightMm - 1, rawY)).toFixed(2));

    if (dragTarget === 'logo' && onDragLogo) {
      onDragLogo(clampedX, clampedY);
    } else if (dragTarget === 'secondary' && onDragSecondaryLogo) {
      onDragSecondaryLogo(clampedX, clampedY);
    } else if (dragTarget === 'nfc' && onDragNfc) {
      onDragNfc(clampedX, clampedY);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragTarget) return;
    setDragTarget(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  return (
    <canvas
      ref={canvasRef}
      style={{ width, height }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className={`mx-auto block rounded-lg touch-none ${
        interactive ? (dragTarget ? 'cursor-grabbing' : 'cursor-grab') : ''
      }`}
    />
  );
}

export function BackLogoPage({ settings, onShowToast, onSendBatchToJig }: BackLogoPageProps) {
  const blanks = useMemo<BlankCatalogItem[]>(() => {
    if (settings?.blankCatalog && settings.blankCatalog.length > 0) {
      return settings.blankCatalog;
    }
    return getFallbackBlankCatalog();
  }, [settings?.blankCatalog]);

  const [config, setConfig] = useState<BackLogoConfig>(() => createDefaultBackLogoConfig(blanks));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  const [selectedShapeId, setSelectedShapeId] = useState<WoodShapeId>('rounded-rect');
  const [activeVariant, setActiveVariant] = useState<BackLogoVariant>('with-nfc');
  const [previewMode, setPreviewMode] = useState<'wood' | 'laser'>('wood');
  const woodTone: WoodToneId = 'beech';
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [selectedJigSlot, setSelectedJigSlot] = useState<string>('auto');

  const mainFileInputRef = useRef<HTMLInputElement | null>(null);
  const perSizeFileInputRef = useRef<HTMLInputElement | null>(null);

  // Image cache for loaded dataURLs -> HTMLImageElement
  const [imageMap, setImageMap] = useState<Record<string, HTMLImageElement>>({});

  const ensureLoadedImage = useCallback((src: string) => {
    if (!src) return;
    setImageMap((prev) => {
      if (prev[src]) return prev;
      const img = new Image();
      img.onload = () => {
        setImageMap((curr) => ({ ...curr, [src]: img }));
      };
      img.src = src;
      return prev;
    });
  }, []);

  useEffect(() => {
    if (config.logoProcessedBwDataUrl) ensureLoadedImage(config.logoProcessedBwDataUrl);
    if (config.logoProcessedAlphaDataUrl) ensureLoadedImage(config.logoProcessedAlphaDataUrl);
    for (const asset of config.logoLibrary ?? []) {
      if (asset.processedBwDataUrl) ensureLoadedImage(asset.processedBwDataUrl);
      if (asset.processedAlphaDataUrl) ensureLoadedImage(asset.processedAlphaDataUrl);
    }
    for (const layout of [...Object.values(config.layouts ?? {}), ...Object.values(config.noNfcLayouts ?? {})]) {
      if (layout?.customLogoProcessedBwDataUrl) ensureLoadedImage(layout.customLogoProcessedBwDataUrl);
      if (layout?.customLogoProcessedAlphaDataUrl) ensureLoadedImage(layout.customLogoProcessedAlphaDataUrl);
    }
  }, [config, ensureLoadedImage]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(withUrlBase('/api/admin/back-logo'))
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { config?: BackLogoConfig } | null) => {
        if (!active) return;
        if (data?.config) {
          setConfig(normalizeBackLogoConfigClient(data.config, blanks));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [blanks]);

  // Add a new logo to Multi-Logo Library and select it as active
  const addLogoToLibrary = useCallback(
    async (rawDataUrl: string, fileName: string, opts: BackLogoProcessOptions) => {
      const processed = await processImageForLaser(rawDataUrl, {
        mode: 'threshold',
        threshold: opts.threshold,
        signatureSensitivity: 18,
        lineWeight: opts.lineWeight,
        despeckle: opts.despeckle,
        invert: opts.invert,
        autoTrim: opts.autoTrim,
      });
      const aspect = Number((processed.width / Math.max(1, processed.height)).toFixed(3));
      const cleanName = (fileName || 'logo').replace(/\.[^.]+$/, '') || 'โลโก้';
      const newAsset: BackLogoAsset = {
        id: `logo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        name: cleanName,
        sourceDataUrl: rawDataUrl,
        processedBwDataUrl: processed.bwDataUrl,
        processedAlphaDataUrl: processed.alphaDataUrl,
        aspectRatio: aspect,
        processOptions: { ...opts },
      };
      setConfig((prev) => ({
        ...prev,
        logoLibrary: [...(prev.logoLibrary ?? []), newAsset],
        activeLogoId: newAsset.id,
        logoSourceDataUrl: rawDataUrl,
        logoProcessedBwDataUrl: processed.bwDataUrl,
        logoProcessedAlphaDataUrl: processed.alphaDataUrl,
        logoAspectRatio: aspect,
        logoFileName: cleanName,
        processOptions: { ...opts },
      }));
      setDirty(true);
    },
    [],
  );

  // Handle Ctrl+V clipboard paste anywhere on this page
  useEffect(() => {
    const onPaste = async (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (!file) continue;
          const dataUrl = await fileToDataUrl(file);
          await addLogoToLibrary(dataUrl, file.name || `clipboard-${(config.logoLibrary?.length ?? 0) + 1}.png`, config.processOptions);
          onShowToast('เพิ่มโลโก้จากคลิปบอร์ดเข้าคลังเรียบร้อยแล้ว');
          break;
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [addLogoToLibrary, config.logoLibrary?.length, config.processOptions, onShowToast]);

  const handleUploadMainFile = async (file: File) => {
    try {
      const dataUrl = await fileToDataUrl(file);
      await addLogoToLibrary(dataUrl, file.name, config.processOptions);
      onShowToast(`เพิ่มโลโก้ "${file.name}" เข้าคลังแล้ว`);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'อัปโหลดโลโก้ไม่สำเร็จ');
    }
  };

  const handleUseSampleLogo = async () => {
    const sampleUrl = createSampleShopLogoDataUrl(settings?.shopName || 'WoodCraft NFC');
    await addLogoToLibrary(sampleUrl, `${settings?.shopName || 'WoodCraft'}-sample`, config.processOptions);
    onShowToast('สร้างโลโก้ตัวอย่างเพิ่มเข้าคลังแล้ว');
  };

  const handleSelectActiveLogo = (assetId: string) => {
    const asset = (config.logoLibrary ?? []).find((a) => a.id === assetId);
    if (!asset) return;
    setDirty(true);
    setConfig((prev) => ({
      ...prev,
      activeLogoId: asset.id,
      logoSourceDataUrl: asset.sourceDataUrl,
      logoProcessedBwDataUrl: asset.processedBwDataUrl,
      logoProcessedAlphaDataUrl: asset.processedAlphaDataUrl,
      logoAspectRatio: asset.aspectRatio,
      logoFileName: asset.name,
      processOptions: { ...asset.processOptions },
    }));
  };

  const handleDeleteLibraryLogo = (assetId: string) => {
    setDirty(true);
    setConfig((prev) => {
      const remaining = (prev.logoLibrary ?? []).filter((a) => a.id !== assetId);
      const nextActive =
        prev.activeLogoId === assetId ? remaining[0] : remaining.find((a) => a.id === prev.activeLogoId) || remaining[0];
      const cleanMap = (m: Record<WoodShapeId, BackLogoSizeLayout>) => {
        const out = { ...m };
        for (const k of Object.keys(out) as WoodShapeId[]) {
          const lay = out[k];
          if (!lay) continue;
          const patch: Partial<BackLogoSizeLayout> = {};
          if (lay.selectedLogoId === assetId) patch.selectedLogoId = undefined;
          if (lay.secondaryLogo?.logoId === assetId) {
            patch.secondaryLogo = { ...lay.secondaryLogo, logoId: nextActive?.id || '' };
          }
          if (Object.keys(patch).length > 0) out[k] = { ...lay, ...patch };
        }
        return out;
      };
      return {
        ...prev,
        logoLibrary: remaining,
        activeLogoId: nextActive?.id || '',
        logoSourceDataUrl: nextActive?.sourceDataUrl || '',
        logoProcessedBwDataUrl: nextActive?.processedBwDataUrl || '',
        logoProcessedAlphaDataUrl: nextActive?.processedAlphaDataUrl || '',
        logoAspectRatio: nextActive?.aspectRatio || 2.2,
        logoFileName: nextActive?.name || '',
        processOptions: nextActive?.processOptions || prev.processOptions,
        layouts: cleanMap(prev.layouts),
        noNfcLayouts: cleanMap(prev.noNfcLayouts),
      };
    });
  };

  const handleUpdateProcessOption = async (patch: Partial<BackLogoProcessOptions>) => {
    const nextOpts = { ...config.processOptions, ...patch };
    setConfig((prev) => ({ ...prev, processOptions: nextOpts }));
    setDirty(true);
    const activeAsset = (config.logoLibrary ?? []).find((a) => a.id === config.activeLogoId);
    const sourceToProcess = activeAsset?.sourceDataUrl || config.logoSourceDataUrl;
    if (!sourceToProcess) return;
    try {
      const processed = await processImageForLaser(sourceToProcess, {
        mode: 'threshold',
        threshold: nextOpts.threshold,
        signatureSensitivity: 18,
        lineWeight: nextOpts.lineWeight,
        despeckle: nextOpts.despeckle,
        invert: nextOpts.invert,
        autoTrim: nextOpts.autoTrim,
      });
      const aspect = Number((processed.width / Math.max(1, processed.height)).toFixed(3));
      setConfig((prev) => ({
        ...prev,
        logoSourceDataUrl: sourceToProcess,
        logoProcessedBwDataUrl: processed.bwDataUrl,
        logoProcessedAlphaDataUrl: processed.alphaDataUrl,
        logoAspectRatio: aspect,
        processOptions: nextOpts,
        logoLibrary: (prev.logoLibrary ?? []).map((a) =>
          a.id === prev.activeLogoId
            ? {
                ...a,
                processedBwDataUrl: processed.bwDataUrl,
                processedAlphaDataUrl: processed.alphaDataUrl,
                aspectRatio: aspect,
                processOptions: nextOpts,
              }
            : a,
        ),
      }));
    } catch {
      // ignore transient error
    }
  };

  const activeLayoutsMap = getLayoutsForVariant(config, activeVariant);

  const getActiveLayoutForBlank = useCallback(
    (blank: BlankCatalogItem): BackLogoSizeLayout => {
      return (
        activeLayoutsMap[blank.id] ||
        getDefaultLayoutForVariant(blank, activeVariant, config.defaultNfcDiameterMm)
      );
    },
    [activeLayoutsMap, activeVariant, config.defaultNfcDiameterMm],
  );

  const updateLayout = (shapeId: WoodShapeId, patch: Partial<BackLogoSizeLayout>) => {
    setDirty(true);
    setConfig((prev) => {
      const mapKey = activeVariant === 'no-nfc' ? 'noNfcLayouts' : 'layouts';
      const currentMap = prev[mapKey] ?? ({} as Record<WoodShapeId, BackLogoSizeLayout>);
      const blank = blanks.find((b) => b.id === shapeId) || blanks[0];
      const currentLayout =
        currentMap[shapeId] ||
        getDefaultLayoutForVariant(blank, activeVariant, prev.defaultNfcDiameterMm);
      return {
        ...prev,
        [mapKey]: {
          ...currentMap,
          [shapeId]: {
            ...currentLayout,
            ...patch,
            nfcEnabled: activeVariant === 'no-nfc' ? false : (patch.nfcEnabled ?? currentLayout.nfcEnabled),
          },
        },
      };
    });
  };

  const handleApplyDefaultNfcToAll = () => {
    const dia = Math.max(8, Math.min(60, Number(config.defaultNfcDiameterMm) || 25));
    setDirty(true);
    setConfig((prev) => {
      const nextLayouts = { ...(prev.layouts ?? {}) } as Record<WoodShapeId, BackLogoSizeLayout>;
      for (const blank of blanks) {
        const cur = nextLayouts[blank.id] || getDefaultBackLogoLayoutForBlank(blank, dia);
        nextLayouts[blank.id] = {
          ...cur,
          nfcDiameterMm: dia,
        };
      }
      return { ...prev, defaultNfcDiameterMm: dia, layouts: nextLayouts };
    });
    onShowToast(`ตั้งขนาด NFC Ø${dia} mm ให้สินค้าทุกขนาดแล้ว`);
  };

  const handleAutoArrangeAllBelowNfc = () => {
    const dia = Math.max(8, Math.min(60, Number(config.defaultNfcDiameterMm) || 25));
    setDirty(true);
    setConfig((prev) => {
      const nextLayouts = { ...(prev.layouts ?? {}) } as Record<WoodShapeId, BackLogoSizeLayout>;
      for (const blank of blanks) {
        const cur = nextLayouts[blank.id];
        const fresh = getDefaultBackLogoLayoutForBlank(blank, dia);
        nextLayouts[blank.id] = {
          ...fresh,
          enabled: cur?.enabled ?? true,
          nfcEnabled: cur?.nfcEnabled ?? true,
          subtitleText: cur?.subtitleText ?? '',
          engraveNfcGuideRing: cur?.engraveNfcGuideRing ?? false,
          customLogoSourceDataUrl: cur?.customLogoSourceDataUrl,
          customLogoProcessedBwDataUrl: cur?.customLogoProcessedBwDataUrl,
          customLogoProcessedAlphaDataUrl: cur?.customLogoProcessedAlphaDataUrl,
          customLogoAspectRatio: cur?.customLogoAspectRatio,
        };
      }
      return { ...prev, layouts: nextLayouts };
    });
    onShowToast(`จัดตำแหน่งโลโก้ใต้ NFC Ø${dia} mm ใหม่ทุกขนาดแล้ว`);
  };

  const handleAutoCenterAllNoNfc = () => {
    setDirty(true);
    setConfig((prev) => {
      const nextNoNfc = { ...(prev.noNfcLayouts ?? {}) } as Record<WoodShapeId, BackLogoSizeLayout>;
      for (const blank of blanks) {
        const cur = nextNoNfc[blank.id];
        const fresh = getDefaultNoNfcLayoutForBlank(blank);
        nextNoNfc[blank.id] = {
          ...fresh,
          enabled: cur?.enabled ?? true,
          subtitleText: cur?.subtitleText ?? '',
          customLogoSourceDataUrl: cur?.customLogoSourceDataUrl,
          customLogoProcessedBwDataUrl: cur?.customLogoProcessedBwDataUrl,
          customLogoProcessedAlphaDataUrl: cur?.customLogoProcessedAlphaDataUrl,
          customLogoAspectRatio: cur?.customLogoAspectRatio,
        };
      }
      return { ...prev, noNfcLayouts: nextNoNfc };
    });
    onShowToast('จัดโลโก้ใหญ่ตรงกลางใหม่ทุกขนาดแล้ว (แบบไม่แปะ NFC)');
  };

  const handleSaveConfig = async () => {
    setSaving(true);
    try {
      const res = await fetch(withUrlBase('/api/admin/back-logo'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config),
      });
      const data = (await res.json()) as { config?: BackLogoConfig; error?: string };
      if (!res.ok || !data.config) throw new Error(data.error || 'บันทึกไม่สำเร็จ');
      setConfig(normalizeBackLogoConfigClient(data.config, blanks));
      setDirty(false);
      onShowToast('บันทึกตั้งค่าโลโก้ด้านหลัง (NFC 25mm) ถาวรแล้ว');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadPerSizeCustomLogo = async (shapeId: WoodShapeId, file: File) => {
    try {
      const rawUrl = await fileToDataUrl(file);
      const processed = await processImageForLaser(rawUrl, {
        mode: 'threshold',
        threshold: config.processOptions.threshold,
        signatureSensitivity: 18,
        lineWeight: config.processOptions.lineWeight,
        despeckle: config.processOptions.despeckle,
        invert: config.processOptions.invert,
        autoTrim: config.processOptions.autoTrim,
      });
      const aspect = Number((processed.width / Math.max(1, processed.height)).toFixed(3));
      updateLayout(shapeId, {
        customLogoSourceDataUrl: rawUrl,
        customLogoProcessedBwDataUrl: processed.bwDataUrl,
        customLogoProcessedAlphaDataUrl: processed.alphaDataUrl,
        customLogoAspectRatio: aspect,
      });
      onShowToast(`อัปโหลดรูปเฉพาะขนาด "${blanks.find((b) => b.id === shapeId)?.label || shapeId}" แล้ว`);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'อัปโหลดรูปเฉพาะขนาดไม่สำเร็จ');
    }
  };

  const getLogoImgForLayout = useCallback(
    async (
      layout: BackLogoSizeLayout,
      mode: 'wood' | 'export-bw',
    ): Promise<{
      img: HTMLImageElement | null;
      aspectRatio: number;
      secImg: HTMLImageElement | null;
      secAspectRatio: number;
    }> => {
      const eff = getEffectiveLayoutImages(config, layout);
      const src = mode === 'wood' ? eff.alphaDataUrl : eff.bwDataUrl;
      let img: HTMLImageElement | null = null;
      if (src) {
        const cached = imageMap[src];
        img = cached && cached.complete && cached.naturalWidth > 0 ? cached : await loadHtmlImage(src);
      }

      let secImg: HTMLImageElement | null = null;
      let secAspectRatio = 1.8;
      const secEff = getSecondaryLogoEffectiveImages(config, layout);
      if (secEff) {
        secAspectRatio = secEff.aspectRatio;
        const secSrc = mode === 'wood' ? secEff.alphaDataUrl : secEff.bwDataUrl;
        if (secSrc) {
          const cachedSec = imageMap[secSrc];
          secImg =
            cachedSec && cachedSec.complete && cachedSec.naturalWidth > 0
              ? cachedSec
              : await loadHtmlImage(secSrc);
        }
      }
      return { img, aspectRatio: eff.aspectRatio, secImg, secAspectRatio };
    },
    [config, imageMap],
  );

  const selectedBlank = blanks.find((b) => b.id === selectedShapeId) || blanks[0];
  const selectedLayout = getActiveLayoutForBlank(selectedBlank);

  useEffect(() => {
    const mappedSlots = SHAPE_ID_TO_JIG_SLOTS[selectedBlank.id] || [];
    setSelectedJigSlot(mappedSlots[0] || 'k1l');
  }, [selectedBlank.id]);

  const selectedEffective = getEffectiveLayoutImages(config, selectedLayout);
  const selectedSecondaryEff = getSecondaryLogoEffectiveImages(config, selectedLayout);
  const selectedClearance = computeBackLogoClearance(selectedBlank, selectedLayout, selectedEffective.aspectRatio);

  const hasAnyLogoForLayout = (layout: BackLogoSizeLayout) => {
    const eff = getEffectiveLayoutImages(config, layout);
    const sec = getSecondaryLogoEffectiveImages(config, layout);
    return Boolean(eff.bwDataUrl || sec?.bwDataUrl);
  };

  const variantSlug = activeVariant === 'no-nfc' ? 'no-nfc' : `nfc${config.defaultNfcDiameterMm}mm`;

  // Single-size exports
  const handleExportSingleSvg = async (blank: BlankCatalogItem) => {
    const layout = getActiveLayoutForBlank(blank);
    if (!hasAnyLogoForLayout(layout) && !layout.subtitleText.trim() && !layout.engraveNfcGuideRing) {
      onShowToast('กรุณาอัปโหลดรูปโลโก้ก่อนส่งออก');
      return;
    }
    setBusyAction(`svg-${blank.id}`);
    try {
      await document.fonts.ready;
      const wood = buildWoodConfigFromBlank(blank, woodTone);
      const { img, aspectRatio, secImg, secAspectRatio } = await getLogoImgForLayout(layout, 'export-bw');
      const canvas = renderBackLogoExportCanvas(wood, layout, img, aspectRatio, 32, secImg, secAspectRatio);
      const pngBase64 = canvas.toDataURL('image/png');
      const outlineSvgPath = getWoodSvgOutlinePath(wood);
      const holeCenterMm = getWoodHoleGeometry(wood);
      const nfcGuideCircleMm =
        activeVariant === 'with-nfc' && layout.nfcEnabled && layout.nfcDiameterMm > 0
          ? { x: layout.nfcCenterXMm, y: layout.nfcCenterYMm, r: layout.nfcDiameterMm / 2 }
          : null;

      const res = await fetch(withUrlBase('/api/export/svg'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pngBase64,
          widthMm: wood.widthMm,
          heightMm: wood.heightMm,
          outlineSvgPath,
          holeCenterMm,
          innerCircleMm: null,
          nfcGuideCircleMm,
          includeCutOutline: true,
        }),
      });
      const data = (await res.json()) as { svg?: string; error?: string };
      if (!res.ok || !data.svg) throw new Error(data.error || 'สร้างไฟล์ SVG ไม่สำเร็จ');
      downloadBlob(
        new Blob([data.svg], { type: 'image/svg+xml;charset=utf-8' }),
        `back-logo-${blank.id}-${activeVariant === 'no-nfc' ? 'no-nfc' : `nfc${layout.nfcDiameterMm}mm`}.svg`,
      );
      onShowToast(`ส่งออก SVG ด้านหลัง (${blank.label}) เรียบร้อยแล้ว`);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'ส่งออก SVG ไม่สำเร็จ');
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportSinglePng = async (blank: BlankCatalogItem) => {
    const layout = getActiveLayoutForBlank(blank);
    if (!hasAnyLogoForLayout(layout) && !layout.subtitleText.trim() && !layout.engraveNfcGuideRing) {
      onShowToast('กรุณาอัปโหลดรูปโลโก้ก่อนส่งออก');
      return;
    }
    setBusyAction(`png-${blank.id}`);
    try {
      await document.fonts.ready;
      const wood = buildWoodConfigFromBlank(blank, woodTone);
      const { img, aspectRatio, secImg, secAspectRatio } = await getLogoImgForLayout(layout, 'export-bw');
      const pxPerMm600Dpi = 600 / 25.4;
      const canvas = renderBackLogoExportCanvas(
        wood,
        layout,
        img,
        aspectRatio,
        pxPerMm600Dpi,
        secImg,
        secAspectRatio,
      );
      const rawBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('สร้างไฟล์ PNG ไม่สำเร็จ'))), 'image/png');
      });
      const dpiBlob = await addPngDpiMetadata(rawBlob, 600);
      downloadBlob(dpiBlob, `back-logo-${blank.id}-${variantSlug}-600dpi.png`);
      onShowToast(`ส่งออก PNG 600 DPI (${blank.label}) เรียบร้อยแล้ว`);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'ส่งออก PNG ไม่สำเร็จ');
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportSingleMockup = async (blank: BlankCatalogItem) => {
    const layout = getActiveLayoutForBlank(blank);
    setBusyAction(`mockup-${blank.id}`);
    try {
      await document.fonts.ready;
      const wood = buildWoodConfigFromBlank(blank, woodTone);
      const { img, aspectRatio, secImg, secAspectRatio } = await getLogoImgForLayout(layout, 'wood');
      const canvas = document.createElement('canvas');
      canvas.width = 760;
      canvas.height = 840;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#f5f5f4';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const pxPerMm = Math.min(13, 620 / Math.max(20, wood.widthMm, wood.heightMm));
      renderBackLogoCanvas(ctx, canvas.width, canvas.height, {
        wood,
        layout,
        logoImg: img,
        logoAspectRatio: aspectRatio,
        secondaryLogoImg: secImg,
        secondaryLogoAspectRatio: secAspectRatio,
        mode: 'wood',
        pxPerMm,
        showNfcOverlay: activeVariant === 'with-nfc',
        showDimensions: true,
      });
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('สร้างภาพพรีวิวไม่สำเร็จ'))), 'image/png');
      });
      downloadBlob(blob, `back-logo-${blank.id}-${variantSlug}-mockup.png`);
      onShowToast(`บันทึกรูปพรีวิวด้านหลัง (${blank.label}) แล้ว`);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'บันทึกภาพพรีวิวไม่สำเร็จ');
    } finally {
      setBusyAction(null);
    }
  };

  // Batch exports
  const enabledBlanks = useMemo(
    () => blanks.filter((b) => activeLayoutsMap[b.id]?.enabled !== false),
    [blanks, activeLayoutsMap],
  );

  const handleExportAllSizesSheetSvg = async () => {
    if (enabledBlanks.length === 0) {
      onShowToast('กรุณาเปิดใช้งานอย่างน้อย 1 ขนาดสินค้า');
      return;
    }
    const anyLogo = enabledBlanks.some((b) => {
      const l = activeLayoutsMap[b.id];
      return l && (hasAnyLogoForLayout(l) || l.subtitleText.trim() || l.engraveNfcGuideRing);
    });
    if (!anyLogo) {
      onShowToast('กรุณาอัปโหลดรูปโลโก้ก่อนส่งออกแผ่นรวม');
      return;
    }
    setBusyAction('batch-svg');
    try {
      await document.fonts.ready;
      const items = [];
      for (const blank of enabledBlanks) {
        const layout = getActiveLayoutForBlank(blank);
        const wood = buildWoodConfigFromBlank(blank, woodTone);
        const { img, aspectRatio, secImg, secAspectRatio } = await getLogoImgForLayout(layout, 'export-bw');
        const canvas = renderBackLogoExportCanvas(wood, layout, img, aspectRatio, 20, secImg, secAspectRatio);
        items.push({
          shapeId: blank.id,
          label: blank.label,
          pngBase64: canvas.toDataURL('image/png'),
          widthMm: wood.widthMm,
          heightMm: wood.heightMm,
          outlineSvgPath: getWoodSvgOutlinePath(wood),
          holeCenterMm: getWoodHoleGeometry(wood),
          nfcGuideCircleMm:
            activeVariant === 'with-nfc' && layout.nfcEnabled && layout.nfcDiameterMm > 0
              ? { x: layout.nfcCenterXMm, y: layout.nfcCenterYMm, r: layout.nfcDiameterMm / 2 }
              : null,
        });
      }
      const res = await fetch(withUrlBase('/api/export/back-logo-sheet-svg'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
      });
      const data = (await res.json()) as { svg?: string; error?: string };
      if (!res.ok || !data.svg) throw new Error(data.error || 'สร้างไฟล์แผ่นรวม SVG ไม่สำเร็จ');
      downloadBlob(
        new Blob([data.svg], { type: 'image/svg+xml;charset=utf-8' }),
        `back-logo-all-sizes-${variantSlug}-lightburn.svg`,
      );
      onShowToast(`ส่งออกแผ่นรวมทุกขนาด (${items.length} ขนาด) สำหรับ LightBurn แล้ว!`);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'ส่งออกแผ่นรวม SVG ไม่สำเร็จ');
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportAllSizesZip = async () => {
    if (enabledBlanks.length === 0) {
      onShowToast('กรุณาเปิดใช้งานอย่างน้อย 1 ขนาดสินค้า');
      return;
    }
    const anyLogo = enabledBlanks.some((b) => {
      const l = activeLayoutsMap[b.id];
      return l && (hasAnyLogoForLayout(l) || l.subtitleText.trim() || l.engraveNfcGuideRing);
    });
    if (!anyLogo) {
      onShowToast('กรุณาอัปโหลดรูปโลโก้ก่อนดาวน์โหลด ZIP');
      return;
    }
    setBusyAction('batch-zip');
    try {
      await document.fonts.ready;
      const entries: Array<{ name: string; data: Uint8Array }> = [];
      const pxPerMm600Dpi = 600 / 25.4;
      for (const blank of enabledBlanks) {
        const layout = getActiveLayoutForBlank(blank);
        const wood = buildWoodConfigFromBlank(blank, woodTone);
        const { img, aspectRatio, secImg, secAspectRatio } = await getLogoImgForLayout(layout, 'export-bw');
        const canvas = renderBackLogoExportCanvas(
          wood,
          layout,
          img,
          aspectRatio,
          pxPerMm600Dpi,
          secImg,
          secAspectRatio,
        );
        const rawBlob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('สร้าง PNG ไม่สำเร็จ'))), 'image/png');
        });
        const dpiBlob = await addPngDpiMetadata(rawBlob, 600);
        const bytes = new Uint8Array(await dpiBlob.arrayBuffer());
        entries.push({
          name: `back-logo-${blank.id}-${variantSlug}-${blank.widthMm}x${blank.heightMm}mm-600dpi.png`,
          data: bytes,
        });
      }
      const zipBlob = createStoreZipBlob(entries);
      downloadBlob(zipBlob, `back-logo-all-sizes-${variantSlug}-600dpi.zip`);
      onShowToast(`ดาวน์โหลด PNG 600 DPI ครบ ${entries.length} ขนาดเป็นไฟล์ .zip แล้ว`);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'สร้างไฟล์ ZIP ไม่สำเร็จ');
    } finally {
      setBusyAction(null);
    }
  };

  const handlePrintActualScaleProof = async () => {
    if (enabledBlanks.length === 0) {
      onShowToast('กรุณาเปิดใช้งานอย่างน้อย 1 ขนาดสินค้า');
      return;
    }
    setBusyAction('print-proof');
    try {
      await document.fonts.ready;
      const cardsHtml: string[] = [];
      for (const blank of enabledBlanks) {
        const layout = getActiveLayoutForBlank(blank);
        const wood = buildWoodConfigFromBlank(blank, woodTone);
        const { img, aspectRatio, secImg, secAspectRatio } = await getLogoImgForLayout(layout, 'export-bw');
        const dataUrl = renderBackLogoExportPngDataUrl(
          wood,
          layout,
          img,
          aspectRatio,
          18,
          secImg,
          secAspectRatio,
        );
        const outlinePath = getWoodSvgOutlinePath(wood);
        const hole = getWoodHoleGeometry(wood);
        const nfcCircle =
          activeVariant === 'with-nfc' && layout.nfcEnabled && layout.nfcDiameterMm > 0
            ? `<circle cx="${layout.nfcCenterXMm}" cy="${layout.nfcCenterYMm}" r="${layout.nfcDiameterMm / 2}" fill="none" stroke="#2563EB" stroke-width="0.25" stroke-dasharray="1.2 0.8" />`
            : '';
        const holeEl = hole
          ? `<circle cx="${hole.x}" cy="${hole.y}" r="${hole.r}" fill="none" stroke="#EF4444" stroke-width="0.25" />`
          : '';
        const nfcCap =
          activeVariant === 'with-nfc' && layout.nfcEnabled
            ? `NFC Ø${layout.nfcDiameterMm} mm`
            : 'ไม่แปะ NFC (ใหญ่กลาง)';
        cardsHtml.push(`
          <div class="item">
            <svg width="${wood.widthMm}mm" height="${wood.heightMm}mm" viewBox="0 0 ${wood.widthMm} ${wood.heightMm}" xmlns="http://www.w3.org/2000/svg">
              <image href="${dataUrl}" x="0" y="0" width="${wood.widthMm}" height="${wood.heightMm}" />
              <path d="${outlinePath}" fill="none" stroke="#EF4444" stroke-width="0.25" />
              ${holeEl}
              ${nfcCircle}
            </svg>
            <div class="cap"><b>${blank.label}</b><br/>${blank.widthMm}×${blank.heightMm} mm · ${nfcCap}</div>
          </div>
        `);
      }

      const printWin = window.open('', '_blank', 'width=960,height=780');
      if (!printWin) {
        onShowToast('เบราว์เซอร์บล็อกหน้าต่างพิมพ์ กรุณาอนุญาต Pop-up');
        return;
      }
      const modeTitle =
        activeVariant === 'no-nfc'
          ? 'แบบไม่แปะ NFC (โลโก้ใหญ่ตรงกลาง)'
          : `แบบแปะ NFC Ø${config.defaultNfcDiameterMm}mm`;
      printWin.document.write(`<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8" />
<title>พิมพ์เทียบขนาดจริง 1:1 — โลโก้ด้านหลัง (${modeTitle})</title>
<style>
  @page { size: A4 portrait; margin: 10mm; }
  body { font-family: system-ui, "Prompt", sans-serif; margin: 0; padding: 12px; color: #1c1917; }
  h1 { font-size: 14px; margin: 0 0 4px; }
  p { font-size: 11px; color: #57534e; margin: 0 0 12px; }
  .grid { display: flex; flex-wrap: wrap; gap: 8mm; align-items: flex-start; }
  .item { display: inline-flex; flex-direction: column; align-items: center; break-inside: avoid; }
  .cap { margin-top: 2mm; font-size: 9px; text-align: center; color: #44403c; line-height: 1.3; }
  @media print { .no-print { display: none; } body { padding: 0; } }
</style>
</head>
<body>
  <div class="no-print" style="margin-bottom:10px;padding:8px 12px;background:#fef3c7;border:1px solid #f59e0b;border-radius:8px;font-size:12px;">
    <b>โหมดพิมพ์ขนาดจริง 1:1 (100% Scale)</b> — ตั้งค่า Scale = 100% / Actual Size ในหน้าพิมพ์ของเบราว์เซอร์เพื่อเทียบขนาดจริงบนกระดาษ
    <button onclick="window.print()" style="margin-left:10px;padding:4px 10px;background:#b45309;color:#fff;border:0;border-radius:6px;cursor:pointer;">พิมพ์เลย</button>
  </div>
  <h1>แผ่นเทียบขนาดจริง 1:1 — โลโก้ด้านหลัง (${modeTitle})</h1>
  <p>เส้นแดง = ขอบไม้จริง${activeVariant === 'with-nfc' ? ' · เส้นประน้ำเงิน = ตำแหน่งชิป NFC' : ''} · สีดำ = ตำแหน่งยิงเลเซอร์โลโก้</p>
  <div class="grid">${cardsHtml.join('\n')}</div>
  <script>setTimeout(() => window.print(), 350);</script>
</body>
</html>`);
      printWin.document.close();
    } finally {
      setBusyAction(null);
    }
  };

  // Send to Jig
  const handleSendSlotsToJig = async (slotIds: string[], batchLabel: string) => {
    setBusyAction(`jig-${batchLabel}`);
    try {
      await document.fonts.ready;
      const items: PendingBackLogoJigItem[] = [];
      for (const slotId of slotIds) {
        const shapeId = JIG_SLOT_TO_SHAPE_ID[slotId];
        if (!shapeId) continue;
        const blank = blanks.find((b) => b.id === shapeId);
        if (!blank) continue;
        const layout = getActiveLayoutForBlank(blank);
        if (!layout.enabled) continue;
        if (!hasAnyLogoForLayout(layout) && !layout.subtitleText.trim() && !layout.engraveNfcGuideRing) {
          continue;
        }
        const wood = buildWoodConfigFromBlank(blank, woodTone);
        const { img, aspectRatio, secImg, secAspectRatio } = await getLogoImgForLayout(layout, 'export-bw');
        const dataUrl = renderBackLogoExportPngDataUrl(
          wood,
          layout,
          img,
          aspectRatio,
          14,
          secImg,
          secAspectRatio,
        );
        items.push({
          slotId,
          dataUrl,
          fileName: `back-logo-${shapeId}-${variantSlug}-${slotId}`,
          exactFit: true,
          autoRotateHorizontal: true,
          physW: blank.widthMm,
          physH: blank.heightMm,
          syncSlotSize: true,
        });
      }

      if (items.length === 0) {
        onShowToast('ยังไม่มีรูปโลโก้สำหรับช่องจิ๊กที่เลือก (กรุณาอัปโหลดรูปโลโก้ก่อน)');
        return;
      }

      onSendBatchToJig({
        items,
        label: `${activeVariant === 'no-nfc' ? 'ไม่แปะ NFC' : 'แปะ NFC'} · ${batchLabel}`,
        nonce: Date.now(),
      });
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'ส่งลงจิ๊กไม่สำเร็จ');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendSelectedToJig = async () => {
    const slotId = selectedJigSlot === 'auto' ? (SHAPE_ID_TO_JIG_SLOTS[selectedBlank.id]?.[0] || 'k1l') : selectedJigSlot;
    await handleSendSlotsToJig([slotId], `${selectedBlank.label} -> ${slotId}`);
  };

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center bg-stone-100 p-12 text-stone-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-amber-700" />
        กำลังโหลดระบบพิมพ์โลโก้ด้านหลัง (NFC Ø25mm)...
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col overflow-hidden bg-stone-100 lg:flex-row">
      {/* Left Sidebar: Upload Local Logo & Global Controls */}
      <aside className="flex w-full shrink-0 flex-col border-b border-stone-200 bg-white lg:w-86 lg:border-b-0 lg:border-r">
        <div className="border-b border-stone-200 bg-amber-50/70 px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Stamp className="h-4 w-4 text-amber-800" />
              <h2 className="text-sm font-bold text-stone-900">โลโก้ด้านหลัง (NFC Ø25mm)</h2>
            </div>
            {dirty && (
              <span className="rounded-full bg-amber-600 px-2 py-0.5 text-[10px] font-bold text-white">
                ยังไม่บันทึก
              </span>
            )}
          </div>
          <p className="mt-1 text-[11px] text-stone-600">
            อัปโหลดรูปโลโก้จากเครื่อง จัดวางใต้โซนติดชิป NFC Ø25mm อัตโนมัติสำหรับสินค้าทุกขนาด (เฉพาะ Admin)
          </p>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
          {/* Multi-Logo Library */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="font-bold text-stone-800">
                1. คลังโลโก้ ({(config.logoLibrary ?? []).length} แบบ)
              </span>
              <span className="flex items-center gap-1 text-[10px] text-stone-500">
                <ClipboardPaste className="h-3 w-3" />
                วาง Ctrl+V ได้
              </span>
            </div>

            {(config.logoLibrary ?? []).length > 0 && (
              <div className="mb-2 max-h-48 space-y-1.5 overflow-y-auto pr-0.5">
                {(config.logoLibrary ?? []).map((asset) => {
                  const isActive = asset.id === config.activeLogoId;
                  return (
                    <div
                      key={asset.id}
                      onClick={() => handleSelectActiveLogo(asset.id)}
                      className={`flex cursor-pointer items-center gap-2 rounded-xl border p-1.5 transition ${
                        isActive
                          ? 'border-amber-600 bg-amber-50/70 ring-1 ring-amber-500/40'
                          : 'border-stone-200 bg-white hover:border-amber-300'
                      }`}
                    >
                      <img
                        src={asset.processedBwDataUrl}
                        alt={asset.name}
                        className="h-10 w-14 shrink-0 rounded-lg border border-stone-200 bg-white object-contain p-0.5"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1">
                          <span className="truncate text-[11px] font-bold text-stone-900">{asset.name}</span>
                          {isActive && (
                            <span className="shrink-0 rounded bg-amber-700 px-1.5 py-0.5 text-[9px] font-bold text-white">
                              หลัก
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-stone-500">
                          สัดส่วน {asset.aspectRatio.toFixed(2)} : 1
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteLibraryLogo(asset.id);
                        }}
                        className="shrink-0 rounded-lg p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                        title="ลบโลโก้นี้"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={async (e) => {
                e.preventDefault();
                const file = e.dataTransfer.files?.[0];
                if (file && file.type.startsWith('image/')) {
                  await handleUploadMainFile(file);
                }
              }}
              onClick={() => mainFileInputRef.current?.click()}
              className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/40 p-2.5 text-center transition hover:border-amber-500 hover:bg-amber-50"
            >
              <Upload className="h-5 w-5 text-amber-700" />
              <span className="mt-1 text-[11px] font-semibold text-stone-800">
                + เพิ่มโลโก้จากเครื่อง (PNG / JPG / SVG)
              </span>
              <span className="text-[10px] text-stone-500">เพิ่มได้หลายแบบ แล้วเลือกใช้แต่ละขนาดหรือวางซ้อน 2 โลโก้</span>
              <input
                ref={mainFileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) await handleUploadMainFile(file);
                }}
              />
            </div>

            <div className="mt-2 flex gap-1.5">
              <button
                type="button"
                onClick={handleUseSampleLogo}
                className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-stone-300 bg-white py-1.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-50"
              >
                <Wand2 className="h-3.5 w-3.5 text-amber-700" />
                + โลโก้ตัวอย่างร้าน
              </button>
            </div>
          </div>

          {/* Laser B&W Processing Controls */}
          <div className="rounded-xl border border-stone-200 bg-stone-50 p-3">
            <div className="mb-2 flex items-center gap-1.5 font-bold text-stone-800">
              <Sliders className="h-3.5 w-3.5 text-amber-700" />
              2. ปรับความคมชัดลายเส้นเลเซอร์
            </div>

            <div className="space-y-2.5">
              <div>
                <div className="flex justify-between text-[11px] text-stone-600">
                  <span>ความเข้มขาว-ดำ (Threshold)</span>
                  <span className="font-mono font-bold">{config.processOptions.threshold}</span>
                </div>
                <input
                  type="range"
                  min={40}
                  max={235}
                  value={config.processOptions.threshold}
                  onChange={(e) => handleUpdateProcessOption({ threshold: Number(e.target.value) })}
                  className="w-full accent-amber-700"
                />
              </div>

              <div>
                <div className="flex justify-between text-[11px] text-stone-600">
                  <span>ความหนาเส้น (Line Weight)</span>
                  <span className="font-mono font-bold">
                    {config.processOptions.lineWeight > 0
                      ? `+${config.processOptions.lineWeight}`
                      : config.processOptions.lineWeight}
                  </span>
                </div>
                <input
                  type="range"
                  min={-2}
                  max={3}
                  step={1}
                  value={config.processOptions.lineWeight}
                  onChange={(e) => handleUpdateProcessOption({ lineWeight: Number(e.target.value) })}
                  className="w-full accent-amber-700"
                />
              </div>

              <div className="grid grid-cols-3 gap-1.5 pt-0.5 text-[11px]">
                <label className="flex cursor-pointer items-center gap-1 font-medium text-stone-700">
                  <input
                    type="checkbox"
                    checked={config.processOptions.autoTrim}
                    onChange={(e) => handleUpdateProcessOption({ autoTrim: e.target.checked })}
                    className="h-3.5 w-3.5 accent-amber-700"
                  />
                  ตัดขอบขาว
                </label>
                <label className="flex cursor-pointer items-center gap-1 font-medium text-stone-700">
                  <input
                    type="checkbox"
                    checked={config.processOptions.despeckle}
                    onChange={(e) => handleUpdateProcessOption({ despeckle: e.target.checked })}
                    className="h-3.5 w-3.5 accent-amber-700"
                  />
                  ลดจุดรบกวน
                </label>
                <label className="flex cursor-pointer items-center gap-1 font-medium text-stone-700">
                  <input
                    type="checkbox"
                    checked={config.processOptions.invert}
                    onChange={(e) => handleUpdateProcessOption({ invert: e.target.checked })}
                    className="h-3.5 w-3.5 accent-amber-700"
                  />
                  กลับสี
                </label>
              </div>
            </div>
          </div>

          {/* Global NFC / Center-Logo Settings */}
          {activeVariant === 'with-nfc' ? (
            <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-bold text-blue-950">3. ขนาดวงกลม NFC มาตรฐาน</span>
                <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white">
                  Ø {config.defaultNfcDiameterMm} mm
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={8}
                  max={60}
                  step={0.5}
                  value={config.defaultNfcDiameterMm}
                  onChange={(e) => {
                    setDirty(true);
                    setConfig((prev) => ({
                      ...prev,
                      defaultNfcDiameterMm: Math.max(8, Math.min(60, Number(e.target.value) || 25)),
                    }));
                  }}
                  className="w-20 rounded-lg border border-blue-300 bg-white px-2 py-1 font-mono text-xs font-bold text-blue-950"
                />
                {[20, 25, 30].map((presetDia) => (
                  <button
                    key={presetDia}
                    type="button"
                    onClick={() => {
                      setDirty(true);
                      setConfig((prev) => ({ ...prev, defaultNfcDiameterMm: presetDia }));
                    }}
                    className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                      config.defaultNfcDiameterMm === presetDia
                        ? 'bg-blue-700 text-white'
                        : 'border border-blue-200 bg-white text-blue-800 hover:bg-blue-100'
                    }`}
                  >
                    {presetDia}mm
                  </button>
                ))}
              </div>

              <div className="mt-2.5 space-y-1.5">
                <button
                  type="button"
                  onClick={handleApplyDefaultNfcToAll}
                  className="w-full rounded-lg border border-blue-300 bg-white py-1.5 text-[11px] font-bold text-blue-900 hover:bg-blue-100"
                >
                  ใช้ Ø{config.defaultNfcDiameterMm}mm กับทุกขนาดสินค้า
                </button>
                <button
                  type="button"
                  onClick={handleAutoArrangeAllBelowNfc}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-blue-700 py-1.5 text-[11px] font-bold text-white hover:bg-blue-800"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  จัดโลโก้ใต้ NFC อัตโนมัติทุกขนาด
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-amber-950">3. โหมดไม่แปะ NFC (ใหญ่ตรงกลาง)</span>
                <span className="rounded-full bg-amber-700 px-2 py-0.5 text-[10px] font-bold text-white">
                  ไม่เผื่อ NFC
                </span>
              </div>
              <p className="text-[11px] text-stone-600">
                โลโก้จะขยายใหญ่และจัดอยู่กึ่งกลางแผ่นด้านหลังสำหรับสินค้าทุกขนาด เหมาะกับชิ้นที่ลูกค้าไม่ใส่ชิป NFC
              </p>
              <button
                type="button"
                onClick={handleAutoCenterAllNoNfc}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-700 py-1.5 text-[11px] font-bold text-white hover:bg-amber-800"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                จัดโลโก้ใหญ่ตรงกลางอัตโนมัติทุกขนาด
              </button>
            </div>
          )}
        </div>

        {/* Save Footer */}
        <div className="border-t border-stone-200 bg-stone-50 p-3">
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveConfig}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-amber-700 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-amber-800 disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            บันทึกโลโก้และตำแหน่งถาวร
          </button>
        </div>
      </aside>

      {/* Center Panel: All Product Sizes Grid & Batch Print/Engrave Toolbar */}
      <main className="flex flex-1 flex-col overflow-hidden">
        {/* 2-Variant Switcher Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-stone-50 px-4 py-2">
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-200/70 p-1">
            <button
              type="button"
              onClick={() => setActiveVariant('with-nfc')}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                activeVariant === 'with-nfc'
                  ? 'bg-blue-700 text-white shadow-xs'
                  : 'text-stone-700 hover:bg-white/70'
              }`}
            >
              แบบแปะ NFC (Ø{config.defaultNfcDiameterMm}mm) — โลโก้เล็กในพื้นที่ว่าง
            </button>
            <button
              type="button"
              onClick={() => setActiveVariant('no-nfc')}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                activeVariant === 'no-nfc'
                  ? 'bg-amber-700 text-white shadow-xs'
                  : 'text-stone-700 hover:bg-white/70'
              }`}
            >
              แบบไม่แปะ NFC — โลโก้ใหญ่ตรงกลาง
            </button>
          </div>
          <span className="text-[11px] text-stone-500">
            บันทึกแยกทั้ง 2 แบบพร้อมกัน • เลือกส่งออกหรือส่งลงจิ๊กได้ทีละแบบ
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-white px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-lg bg-stone-100 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setPreviewMode('wood')}
                className={`flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition ${
                  previewMode === 'wood' ? 'bg-white text-amber-900 shadow-xs' : 'text-stone-600'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                พรีวิวด้านหลังไม้จริง
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('laser')}
                className={`flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition ${
                  previewMode === 'laser' ? 'bg-white text-stone-900 shadow-xs' : 'text-stone-600'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                โหมดไฟล์เลเซอร์
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => handleSendSlotsToJig(JIG_A_SLOT_ORDER, 'จิ๊ก A (8 ช่อง)')}
              className="flex items-center gap-1 rounded-lg bg-stone-900 px-2.5 py-1.5 text-[11px] font-bold text-amber-300 hover:bg-stone-800 disabled:opacity-50"
            >
              <Crosshair className="h-3.5 w-3.5" />
              ส่งลงจิ๊ก A (8 ช่อง)
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => handleSendSlotsToJig(JIG_ALL_SLOT_ORDER, 'จิ๊ก A+B (12 ช่อง)')}
              className="flex items-center gap-1 rounded-lg border border-stone-800 bg-white px-2.5 py-1.5 text-[11px] font-bold text-stone-900 hover:bg-stone-100 disabled:opacity-50"
            >
              <Layers className="h-3.5 w-3.5" />
              จิ๊ก A+B (12 ช่อง)
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleExportAllSizesSheetSvg}
              className="flex items-center gap-1 rounded-lg bg-amber-700 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-amber-800 disabled:opacity-50"
            >
              {busyAction === 'batch-svg' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileCode2 className="h-3.5 w-3.5" />
              )}
              แผ่นรวมทุกขนาด (LightBurn SVG)
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleExportAllSizesZip}
              className="flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
            >
              {busyAction === 'batch-zip' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Archive className="h-3.5 w-3.5" />
              )}
              PNG 600 DPI (.zip)
            </button>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handlePrintActualScaleProof}
              className="flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50"
            >
              <Printer className="h-3.5 w-3.5" />
              พิมพ์เทียบ 1:1
            </button>
          </div>
        </div>

        {/* All Product Sizes Cards */}
        <div className="flex-1 overflow-y-auto p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-600">
            <span>
              แสดงครบทุกขนาดสินค้า ({blanks.length} แบบ) • คลิกการ์ดเพื่อปรับตำแหน่งทางขวา
            </span>
            {activeVariant === 'with-nfc' ? (
              <span className="rounded-full bg-blue-50 px-2.5 py-0.5 font-semibold text-blue-800">
                เส้นประน้ำเงิน = โซนติดสติกเกอร์ NFC Ø{config.defaultNfcDiameterMm}mm (ไม่ถูกยิงเลเซอร์ เว้นแต่เปิดแกะวงกลมไกด์)
              </span>
            ) : (
              <span className="rounded-full bg-amber-50 px-2.5 py-0.5 font-semibold text-amber-900">
                แบบไม่แปะ NFC = ขยายโลโก้ใหญ่จัดกึ่งกลางแผ่นโดยไม่เว้นที่ NFC
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {blanks.map((blank) => {
              const layout = getActiveLayoutForBlank(blank);
              const eff = getEffectiveLayoutImages(config, layout);
              const imgSrc = previewMode === 'wood' ? eff.alphaDataUrl : eff.bwDataUrl;
              const logoImg = imgSrc ? imageMap[imgSrc] ?? null : null;
              const secEff = getSecondaryLogoEffectiveImages(config, layout);
              const secSrc = secEff ? (previewMode === 'wood' ? secEff.alphaDataUrl : secEff.bwDataUrl) : '';
              const secImg = secSrc ? imageMap[secSrc] ?? null : null;
              const clearance = computeBackLogoClearance(blank, layout, eff.aspectRatio);
              const isSelected = selectedBlank.id === blank.id;
              const jigSlots = SHAPE_ID_TO_JIG_SLOTS[blank.id] || [];

              return (
                <div
                  key={blank.id}
                  onClick={() => setSelectedShapeId(blank.id)}
                  className={`flex cursor-pointer flex-col rounded-2xl border bg-white p-3 transition ${
                    isSelected
                      ? 'border-amber-600 ring-2 ring-amber-500/30 shadow-sm'
                      : 'border-stone-200 hover:border-amber-300'
                  } ${!layout.enabled ? 'opacity-60' : ''}`}
                >
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-bold text-stone-900">{blank.label}</span>
                        {eff.isCustomOverride && (
                          <span className="shrink-0 rounded bg-purple-100 px-1.5 py-0.5 text-[9px] font-bold text-purple-800">
                            รูปเฉพาะขนาด
                          </span>
                        )}
                        {layout.secondaryLogo?.enabled && (
                          <span className="shrink-0 rounded bg-indigo-100 px-1.5 py-0.5 text-[9px] font-bold text-indigo-800">
                            +2 โลโก้
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-stone-500">
                        {blank.widthMm}×{blank.heightMm} mm •{' '}
                        {activeVariant === 'with-nfc' && layout.nfcEnabled
                          ? `NFC Ø${layout.nfcDiameterMm}mm • `
                          : 'ไม่แปะ NFC • '}
                        {clearance.fittedWidthMm}×{clearance.fittedHeightMm}mm
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={layout.enabled}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => updateLayout(blank.id, { enabled: e.target.checked })}
                      title="รวมขนาดนี้ในการพิมพ์/ส่งออกทั้งหมด"
                      className="mt-0.5 h-4 w-4 shrink-0 accent-amber-700"
                    />
                  </div>

                  <div className="flex items-center justify-center rounded-xl bg-stone-50 py-2">
                    <SizePreviewCanvas
                      blank={blank}
                      layout={layout}
                      logoImg={logoImg}
                      logoAspectRatio={eff.aspectRatio}
                      secondaryLogoImg={secImg}
                      secondaryLogoAspectRatio={secEff?.aspectRatio ?? 1.8}
                      mode={previewMode}
                      tone={woodTone}
                      width={184}
                      height={160}
                    />
                  </div>

                  <div className="mt-2 flex items-center justify-between gap-1 text-[10px]">
                    {clearance.status === 'ok' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
                        <CheckCircle2 className="h-3 w-3" />
                        {activeVariant === 'with-nfc'
                          ? `พอดีพื้นที่ว่าง${clearance.nfcToLogoGapMm !== null ? ` (+${clearance.nfcToLogoGapMm}mm)` : ''}`
                          : 'กึ่งกลางพอดี'}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">
                        <AlertTriangle className="h-3 w-3" />
                        {clearance.overlapsNfc ? 'ชน NFC' : 'ชิดขอบไม้'}
                      </span>
                    )}

                    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => handleExportSingleSvg(blank)}
                        className="rounded border border-stone-200 bg-white px-1.5 py-0.5 font-semibold text-stone-700 hover:bg-stone-100"
                        title="ส่งออก SVG (LightBurn)"
                      >
                        SVG
                      </button>
                      <button
                        type="button"
                        onClick={() => handleExportSinglePng(blank)}
                        className="rounded border border-stone-200 bg-white px-1.5 py-0.5 font-semibold text-stone-700 hover:bg-stone-100"
                        title="ส่งออก PNG 600 DPI"
                      >
                        PNG
                      </button>
                      {jigSlots.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleSendSlotsToJig([jigSlots[0]], `${blank.label} -> ${jigSlots[0]}`)}
                          className="rounded bg-stone-900 px-1.5 py-0.5 font-semibold text-amber-300 hover:bg-stone-800"
                          title={`ส่งลงช่องจิ๊ก ${jigSlots[0]}`}
                        >
                          ลงจิ๊ก
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </main>

      {/* Right Inspector: Selected Product Size Detail */}
      <aside className="flex w-full shrink-0 flex-col border-t border-stone-200 bg-white lg:w-96 lg:border-l lg:border-t-0">
        <div className="border-b border-stone-200 bg-stone-50 px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold text-stone-900">ปรับแต่ง: {selectedBlank.label}</h3>
              <p className="text-[11px] text-stone-500">
                ขนาดแผ่นไม้ {selectedBlank.widthMm} × {selectedBlank.heightMm} mm
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                const reset = getDefaultLayoutForVariant(selectedBlank, activeVariant, config.defaultNfcDiameterMm);
                updateLayout(selectedBlank.id, {
                  ...reset,
                  enabled: selectedLayout.enabled,
                  customLogoSourceDataUrl: selectedLayout.customLogoSourceDataUrl,
                  customLogoProcessedBwDataUrl: selectedLayout.customLogoProcessedBwDataUrl,
                  customLogoProcessedAlphaDataUrl: selectedLayout.customLogoProcessedAlphaDataUrl,
                  customLogoAspectRatio: selectedLayout.customLogoAspectRatio,
                });
                onShowToast(`รีเซ็ตตำแหน่ง "${selectedBlank.label}" แล้ว`);
              }}
              className="flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-100"
            >
              <RotateCcw className="h-3 w-3" />
              {activeVariant === 'with-nfc' ? 'จัดใต้ NFC อัตโนมัติ' : 'จัดกึ่งกลางแผ่นอัตโนมัติ'}
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-3.5 overflow-y-auto p-4 text-xs">
          {/* Zoomed Inspector Preview */}
          <div className="rounded-2xl border border-stone-200 bg-stone-50 p-3">
            <SizePreviewCanvas
              blank={selectedBlank}
              layout={selectedLayout}
              logoImg={
                (previewMode === 'wood' ? selectedEffective.alphaDataUrl : selectedEffective.bwDataUrl)
                  ? imageMap[previewMode === 'wood' ? selectedEffective.alphaDataUrl : selectedEffective.bwDataUrl] ?? null
                  : null
              }
              logoAspectRatio={selectedEffective.aspectRatio}
              secondaryLogoImg={
                selectedSecondaryEff
                  ? imageMap[previewMode === 'wood' ? selectedSecondaryEff.alphaDataUrl : selectedSecondaryEff.bwDataUrl] ??
                    null
                  : null
              }
              secondaryLogoAspectRatio={selectedSecondaryEff?.aspectRatio ?? 1.8}
              mode={previewMode}
              tone={woodTone}
              width={290}
              height={240}
              showDimensions
              interactive
              onDragLogo={(xMm, yMm) =>
                updateLayout(selectedBlank.id, { logoCenterXMm: xMm, logoCenterYMm: yMm })
              }
              onDragSecondaryLogo={(xMm, yMm) => {
                if (!selectedLayout.secondaryLogo) return;
                updateLayout(selectedBlank.id, {
                  secondaryLogo: { ...selectedLayout.secondaryLogo, centerXMm: xMm, centerYMm: yMm },
                });
              }}
              onDragNfc={(xMm, yMm) =>
                updateLayout(selectedBlank.id, { nfcCenterXMm: xMm, nfcCenterYMm: yMm })
              }
            />
            <p className="mt-1 text-center text-[10px] text-stone-500">
              {activeVariant === 'with-nfc'
                ? `ลากโลโก้หรือวงกลม NFC Ø${selectedLayout.nfcDiameterMm}mm บนภาพเพื่อย้ายไปวางในพื้นที่ว่างได้อิสระ`
                : 'ลากโลโก้บนภาพเพื่อจัดตำแหน่งได้อิสระ (ดูดติดกึ่งกลาง X อัตโนมัติ)'}
            </p>

            {/* Clearance Readout */}
            <div className="mt-2 grid grid-cols-3 gap-1.5 text-center text-[10px]">
              <div className="rounded-lg border border-stone-200 bg-white px-1.5 py-1">
                <div className="text-stone-500">ขนาดโลโก้จริง</div>
                <div className="font-mono font-bold text-stone-900">
                  {selectedClearance.fittedWidthMm}×{selectedClearance.fittedHeightMm}
                </div>
              </div>
              <div className="rounded-lg border border-stone-200 bg-white px-1.5 py-1">
                <div className="text-stone-500">
                  {activeVariant === 'with-nfc' ? 'NFC → โลโก้' : 'กึ่งกลาง (X, Y)'}
                </div>
                <div
                  className={`font-mono font-bold ${
                    activeVariant === 'with-nfc' && selectedClearance.overlapsNfc
                      ? 'text-rose-600'
                      : 'text-emerald-700'
                  }`}
                >
                  {activeVariant === 'with-nfc'
                    ? selectedClearance.nfcToLogoGapMm !== null
                      ? `${selectedClearance.nfcToLogoGapMm} mm`
                      : '—'
                    : `${selectedLayout.logoCenterXMm}, ${selectedLayout.logoCenterYMm}`}
                </div>
              </div>
              <div className="rounded-lg border border-stone-200 bg-white px-1.5 py-1">
                <div className="text-stone-500">โลโก้ → ขอบใกล้สุด</div>
                <div className={`font-mono font-bold ${selectedClearance.nearEdge ? 'text-amber-700' : 'text-stone-900'}`}>
                  {selectedClearance.logoToEdgeGapMm} mm
                </div>
              </div>
            </div>

            {selectedClearance.status === 'warn' && (
              <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-950">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                <span>
                  {selectedClearance.overlapsNfc && 'โลโก้ซ้อนทับวงกลม NFC Ø' + selectedLayout.nfcDiameterMm + 'mm '}
                  {selectedClearance.nearEdge && 'โลโก้ชิดขอบแผ่นไม้เกินไป (<0.8mm) '}
                </span>
              </div>
            )}
          </div>

          {/* NFC Zone Controls (only in with-nfc mode) */}
          {activeVariant === 'with-nfc' && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <label className="flex cursor-pointer items-center gap-1.5 font-bold text-blue-950">
                  <input
                    type="checkbox"
                    checked={selectedLayout.nfcEnabled}
                    onChange={(e) => updateLayout(selectedBlank.id, { nfcEnabled: e.target.checked })}
                    className="h-3.5 w-3.5 accent-blue-700"
                  />
                  โซนชิป NFC (ไม่ยิงทับ)
                </label>
                <button
                  type="button"
                  onClick={() => updateLayout(selectedBlank.id, { nfcCenterXMm: Number((selectedBlank.widthMm / 2).toFixed(2)) })}
                  className="rounded border border-blue-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-blue-800 hover:bg-blue-100"
                >
                  จัดกลาง X
                </button>
              </div>

              {selectedLayout.nfcEnabled && (
                <>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-[10px] text-stone-600">เส้นผ่านศูนย์กลาง</label>
                      <input
                        type="number"
                        min={8}
                        max={60}
                        step={0.5}
                        value={selectedLayout.nfcDiameterMm}
                        onChange={(e) =>
                          updateLayout(selectedBlank.id, { nfcDiameterMm: Math.max(8, Number(e.target.value) || 25) })
                        }
                        className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2 py-1 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-stone-600">กลาง X (mm)</label>
                      <input
                        type="number"
                        step={0.2}
                        value={selectedLayout.nfcCenterXMm}
                        onChange={(e) =>
                          updateLayout(selectedBlank.id, { nfcCenterXMm: Number(e.target.value) || 0 })
                        }
                        className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2 py-1 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-stone-600">กลาง Y (mm)</label>
                      <input
                        type="number"
                        step={0.2}
                        value={selectedLayout.nfcCenterYMm}
                        onChange={(e) =>
                          updateLayout(selectedBlank.id, { nfcCenterYMm: Number(e.target.value) || 0 })
                        }
                        className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2 py-1 font-mono text-xs"
                      />
                    </div>
                  </div>
                  <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-blue-900">
                    <input
                      type="checkbox"
                      checked={selectedLayout.engraveNfcGuideRing}
                      onChange={(e) => updateLayout(selectedBlank.id, { engraveNfcGuideRing: e.target.checked })}
                      className="h-3.5 w-3.5 accent-blue-700"
                    />
                    แกะเส้นวงกลมไกด์ NFC บางๆ บนไม้ (ช่วยเล็งตอนติดสติกเกอร์)
                  </label>
                </>
              )}
            </div>
          )}

          {/* Logo Placement & Controls */}
          <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-amber-950">
                {activeVariant === 'with-nfc'
                  ? `วางโลโก้ในพื้นที่ว่าง (รอบ NFC Ø${selectedLayout.nfcDiameterMm}mm)`
                  : 'ขนาดโลโก้ใหญ่ตรงกลาง (ไม่แปะ NFC)'}
              </span>
              <button
                type="button"
                onClick={() => updateLayout(selectedBlank.id, { logoCenterXMm: Number((selectedBlank.widthMm / 2).toFixed(2)) })}
                className="rounded border border-amber-300 bg-white px-2 py-0.5 text-[10px] font-semibold text-amber-900 hover:bg-amber-100"
              >
                จัดกลาง X
              </button>
            </div>

            {activeVariant === 'with-nfc' && (
              <div className="grid grid-cols-5 gap-1">
                {(
                  [
                    { id: 'below-nfc', label: 'ล่าง NFC' },
                    { id: 'above-nfc', label: 'บน NFC' },
                    { id: 'left-nfc', label: 'ซ้าย NFC' },
                    { id: 'right-nfc', label: 'ขวา NFC' },
                    { id: 'bottom-right', label: 'มุมล่างขวา' },
                  ] as Array<{ id: BackLogoQuickPlacement; label: string }>
                ).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      const patch = placeLogoInEmptySpace(
                        selectedBlank,
                        selectedLayout,
                        selectedEffective.aspectRatio,
                        preset.id,
                      );
                      updateLayout(selectedBlank.id, patch);
                    }}
                    className="rounded-lg border border-amber-300 bg-white px-1 py-1 text-[10px] font-semibold text-amber-950 hover:bg-amber-100"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <div className="flex justify-between text-[10px] text-stone-600">
                  <span>กว้างสูงสุด</span>
                  <span className="font-mono font-bold">{selectedLayout.logoWidthMm} mm</span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={Math.max(
                    20,
                    Math.round(selectedBlank.widthMm * (activeVariant === 'no-nfc' ? 0.9 : 0.85)),
                  )}
                  step={0.5}
                  value={selectedLayout.logoWidthMm}
                  onChange={(e) => updateLayout(selectedBlank.id, { logoWidthMm: Number(e.target.value) })}
                  className="w-full accent-amber-700"
                />
              </div>
              <div>
                <div className="flex justify-between text-[10px] text-stone-600">
                  <span>สูงสูงสุด</span>
                  <span className="font-mono font-bold">{selectedLayout.logoMaxHeightMm} mm</span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={Math.max(
                    12,
                    Math.round(selectedBlank.heightMm * (activeVariant === 'no-nfc' ? 0.75 : 0.45)),
                  )}
                  step={0.5}
                  value={selectedLayout.logoMaxHeightMm}
                  onChange={(e) => updateLayout(selectedBlank.id, { logoMaxHeightMm: Number(e.target.value) })}
                  className="w-full accent-amber-700"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-[10px] text-stone-600">กลาง X (mm)</label>
                <input
                  type="number"
                  step={0.2}
                  value={selectedLayout.logoCenterXMm}
                  onChange={(e) => updateLayout(selectedBlank.id, { logoCenterXMm: Number(e.target.value) || 0 })}
                  className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2 py-1 font-mono text-xs"
                />
              </div>
              <div>
                <label className="text-[10px] text-stone-600">กลาง Y (mm)</label>
                <input
                  type="number"
                  step={0.2}
                  value={selectedLayout.logoCenterYMm}
                  onChange={(e) => updateLayout(selectedBlank.id, { logoCenterYMm: Number(e.target.value) || 0 })}
                  className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2 py-1 font-mono text-xs"
                />
              </div>
              <div>
                <label className="text-[10px] text-stone-600">หมุน (°)</label>
                <input
                  type="number"
                  min={-180}
                  max={180}
                  step={1}
                  value={selectedLayout.logoRotationDeg}
                  onChange={(e) => updateLayout(selectedBlank.id, { logoRotationDeg: Number(e.target.value) || 0 })}
                  className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2 py-1 font-mono text-xs"
                />
              </div>
            </div>

            {/* Optional Subtitle */}
            <div className="border-t border-amber-200/70 pt-2">
              <label className="text-[10px] font-semibold text-stone-600">ข้อความเล็กใต้โลโก้ (ไม่บังคับ เช่น IG / @shop)</label>
              <input
                type="text"
                value={selectedLayout.subtitleText}
                onChange={(e) => updateLayout(selectedBlank.id, { subtitleText: e.target.value })}
                placeholder="เช่น @woodcraft.nfc"
                className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs"
              />
              {selectedLayout.subtitleText.trim() && (
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] text-stone-600">ขนาดตัวอักษร ({selectedLayout.subtitleFontSizeMm} mm)</label>
                    <input
                      type="range"
                      min={1.4}
                      max={6}
                      step={0.1}
                      value={selectedLayout.subtitleFontSizeMm}
                      onChange={(e) => updateLayout(selectedBlank.id, { subtitleFontSizeMm: Number(e.target.value) })}
                      className="w-full accent-amber-700"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-stone-600">ระยะห่าง ({selectedLayout.subtitleGapMm} mm)</label>
                    <input
                      type="range"
                      min={0.2}
                      max={5}
                      step={0.2}
                      value={selectedLayout.subtitleGapMm}
                      onChange={(e) => updateLayout(selectedBlank.id, { subtitleGapMm: Number(e.target.value) })}
                      className="w-full accent-amber-700"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Multi-Logo selector & per-size custom image override */}
            <div className="border-t border-amber-200/70 pt-2 space-y-2">
              {(config.logoLibrary ?? []).length > 0 && (
                <div>
                  <label className="text-[10px] font-semibold text-stone-700">เลือกแบบโลโก้สำหรับขนาดนี้</label>
                  <select
                    value={selectedLayout.selectedLogoId || ''}
                    onChange={(e) =>
                      updateLayout(selectedBlank.id, {
                        selectedLogoId: e.target.value || undefined,
                      })
                    }
                    className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2 py-1 text-[11px]"
                  >
                    <option value="">
                      ใช้โลโก้หลัก ({(config.logoLibrary ?? []).find((a) => a.id === config.activeLogoId)?.name || 'หลัก'})
                    </option>
                    {(config.logoLibrary ?? []).map((asset) => (
                      <option key={asset.id} value={asset.id}>
                        {asset.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold text-stone-700">รูปเฉพาะขนาดนี้ (กรณีอัปโหลดแยก)</span>
                </div>
                <div className="mt-1 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => perSizeFileInputRef.current?.click()}
                    className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-stone-300 bg-white py-1.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-50"
                  >
                    <ImageIcon className="h-3.5 w-3.5 text-amber-700" />
                    อัปโหลดรูปเฉพาะขนาดนี้
                  </button>
                  {selectedEffective.isCustomOverride && (
                    <button
                      type="button"
                      onClick={() =>
                        updateLayout(selectedBlank.id, {
                          customLogoSourceDataUrl: undefined,
                          customLogoProcessedBwDataUrl: undefined,
                          customLogoProcessedAlphaDataUrl: undefined,
                          customLogoAspectRatio: undefined,
                        })
                      }
                      className="flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-100"
                    >
                      <Check className="h-3 w-3 text-emerald-600" />
                      ใช้จากคลัง
                    </button>
                  )}
                </div>
              </div>
              <input
                ref={perSizeFileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) await handleUploadPerSizeCustomLogo(selectedBlank.id, file);
                }}
              />
            </div>

            {/* Optional 2nd Logo on same blank */}
            <div className="border-t border-amber-200/70 pt-2 space-y-2">
              <label className="flex cursor-pointer items-center justify-between gap-2 font-bold text-purple-950">
                <span className="flex items-center gap-1.5 text-[11px]">
                  <input
                    type="checkbox"
                    checked={Boolean(selectedLayout.secondaryLogo?.enabled)}
                    onChange={(e) => {
                      if (e.target.checked) {
                        const existing = selectedLayout.secondaryLogo;
                        const defSec = createDefaultSecondaryLogo(
                          selectedBlank,
                          selectedLayout,
                          config.activeLogoId || config.logoLibrary?.[0]?.id || '',
                        );
                        updateLayout(selectedBlank.id, {
                          secondaryLogo: existing ? { ...existing, enabled: true } : defSec,
                        });
                      } else if (selectedLayout.secondaryLogo) {
                        updateLayout(selectedBlank.id, {
                          secondaryLogo: { ...selectedLayout.secondaryLogo, enabled: false },
                        });
                      }
                    }}
                    className="h-3.5 w-3.5 accent-purple-700"
                  />
                  วางโลโก้ชิ้นที่ 2 เพิ่มบนแผ่นนี้ (ไม่บังคับ)
                </span>
              </label>

              {selectedLayout.secondaryLogo?.enabled && (
                <div className="space-y-2 rounded-lg border border-purple-200 bg-purple-50/50 p-2">
                  {(config.logoLibrary ?? []).length > 0 && (
                    <div>
                      <label className="text-[10px] text-stone-600">เลือกแบบโลโก้ชิ้นที่ 2</label>
                      <select
                        value={selectedLayout.secondaryLogo.logoId}
                        onChange={(e) =>
                          updateLayout(selectedBlank.id, {
                            secondaryLogo: { ...selectedLayout.secondaryLogo!, logoId: e.target.value },
                          })
                        }
                        className="mt-0.5 w-full rounded-lg border border-purple-200 bg-white px-2 py-1 text-[11px]"
                      >
                        {(config.logoLibrary ?? []).map((asset) => (
                          <option key={asset.id} value={asset.id}>
                            {asset.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <div className="flex justify-between text-[10px] text-stone-600">
                        <span>กว้าง</span>
                        <span className="font-mono font-bold">{selectedLayout.secondaryLogo.widthMm} mm</span>
                      </div>
                      <input
                        type="range"
                        min={3}
                        max={Math.max(15, Math.round(selectedBlank.widthMm * 0.8))}
                        step={0.5}
                        value={selectedLayout.secondaryLogo.widthMm}
                        onChange={(e) =>
                          updateLayout(selectedBlank.id, {
                            secondaryLogo: { ...selectedLayout.secondaryLogo!, widthMm: Number(e.target.value) },
                          })
                        }
                        className="w-full accent-purple-700"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[10px] text-stone-600">
                        <span>สูงสูงสุด</span>
                        <span className="font-mono font-bold">{selectedLayout.secondaryLogo.maxHeightMm} mm</span>
                      </div>
                      <input
                        type="range"
                        min={2}
                        max={Math.max(10, Math.round(selectedBlank.heightMm * 0.45))}
                        step={0.5}
                        value={selectedLayout.secondaryLogo.maxHeightMm}
                        onChange={(e) =>
                          updateLayout(selectedBlank.id, {
                            secondaryLogo: { ...selectedLayout.secondaryLogo!, maxHeightMm: Number(e.target.value) },
                          })
                        }
                        className="w-full accent-purple-700"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    <div>
                      <label className="text-[10px] text-stone-600">X (mm)</label>
                      <input
                        type="number"
                        step={0.2}
                        value={selectedLayout.secondaryLogo.centerXMm}
                        onChange={(e) =>
                          updateLayout(selectedBlank.id, {
                            secondaryLogo: {
                              ...selectedLayout.secondaryLogo!,
                              centerXMm: Number(e.target.value) || 0,
                            },
                          })
                        }
                        className="mt-0.5 w-full rounded border border-stone-300 bg-white px-1.5 py-0.5 font-mono text-[11px]"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-stone-600">Y (mm)</label>
                      <input
                        type="number"
                        step={0.2}
                        value={selectedLayout.secondaryLogo.centerYMm}
                        onChange={(e) =>
                          updateLayout(selectedBlank.id, {
                            secondaryLogo: {
                              ...selectedLayout.secondaryLogo!,
                              centerYMm: Number(e.target.value) || 0,
                            },
                          })
                        }
                        className="mt-0.5 w-full rounded border border-stone-300 bg-white px-1.5 py-0.5 font-mono text-[11px]"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-stone-600">หมุน (°)</label>
                      <input
                        type="number"
                        min={-180}
                        max={180}
                        value={selectedLayout.secondaryLogo.rotationDeg}
                        onChange={(e) =>
                          updateLayout(selectedBlank.id, {
                            secondaryLogo: {
                              ...selectedLayout.secondaryLogo!,
                              rotationDeg: Number(e.target.value) || 0,
                            },
                          })
                        }
                        className="mt-0.5 w-full rounded border border-stone-300 bg-white px-1.5 py-0.5 font-mono text-[11px]"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Single-size Export & Jig Actions */}
          <div className="space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-3">
            <div className="font-bold text-stone-800">ส่งออก / ยิงเลเซอร์เฉพาะขนาดนี้</div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => handleExportSingleSvg(selectedBlank)}
                className="flex items-center justify-center gap-1 rounded-lg bg-amber-700 py-2 text-[11px] font-bold text-white hover:bg-amber-800 disabled:opacity-50"
              >
                <FileCode2 className="h-3.5 w-3.5" />
                SVG (LightBurn)
              </button>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => handleExportSinglePng(selectedBlank)}
                className="flex items-center justify-center gap-1 rounded-lg border border-stone-300 bg-white py-2 text-[11px] font-bold text-stone-800 hover:bg-stone-100 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                PNG 600 DPI
              </button>
            </div>
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => handleExportSingleMockup(selectedBlank)}
              className="flex w-full items-center justify-center gap-1 rounded-lg border border-stone-300 bg-white py-1.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-100 disabled:opacity-50"
            >
              <ImageIcon className="h-3.5 w-3.5" />
              บันทึกพรีวิวด้านหลัง (.png)
            </button>

            <div className="flex items-center gap-1.5 pt-1">
              <select
                value={selectedJigSlot}
                onChange={(e) => setSelectedJigSlot(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-[11px]"
              >
                <option value="auto">
                  ช่องตรงกัน ({SHAPE_ID_TO_JIG_SLOTS[selectedBlank.id]?.[0] || 'k1l'})
                </option>
                {JIG_ALL_SLOT_ORDER.map((sid) => (
                  <option key={sid} value={sid}>
                    ช่อง {sid} ({JIG_SLOT_TO_SHAPE_ID[sid]})
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={handleSendSelectedToJig}
                className="flex shrink-0 items-center gap-1 rounded-lg bg-stone-900 px-3 py-1.5 text-[11px] font-bold text-amber-300 hover:bg-stone-800 disabled:opacity-50"
              >
                <Crosshair className="h-3.5 w-3.5" />
                ส่งลงจิ๊ก
              </button>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}
