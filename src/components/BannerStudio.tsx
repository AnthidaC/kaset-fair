import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  Download,
  FolderOutput,
  ImagePlus,
  Loader2,
  Maximize2,
  MessageCircle,
  Palette,
  QrCode,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  BANNER_SIZES,
  BANNER_THEMES,
  DEFAULT_BANNER_CONTENT,
  STUDIO_PRODUCT_GALLERY,
  renderPromoBanner,
  type BannerContent,
  type BannerSizeId,
  type BannerSizeSpec,
  type BannerThemeId,
} from '../utils/bannerRenderer';
import { fileToDataUrl } from '../utils/imageProcessing';
import type { PublicSettings } from '../types';
import { withUrlBase } from '../utils/urlBase';

const STORAGE_KEY_BANNER = 'woodlaser_banner_content_v2';

interface BannerStudioProps {
  onShowToast: (msg: string) => void;
  settings?: PublicSettings | null;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`โหลดรูปไม่สำเร็จ: ${src}`));
    img.src = withUrlBase(src);
  });
}

function buildLineAddUrlFromId(lineId: string): string {
  const clean = lineId.trim();
  if (!clean) return 'https://line.me/ti/p/~@woodcraft.nfc';
  return `https://line.me/ti/p/~${encodeURIComponent(clean)}`;
}

export function BannerStudio({ onShowToast, settings }: BannerStudioProps) {
  const [content, setContent] = useState<BannerContent>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_BANNER);
      if (raw) {
        return { ...DEFAULT_BANNER_CONTENT, ...(JSON.parse(raw) as Partial<BannerContent>) };
      }
    } catch {
      // ignore invalid storage
    }
    return DEFAULT_BANNER_CONTENT;
  });

  const [images, setImages] = useState<{
    hero?: HTMLImageElement;
    secondary?: HTMLImageElement;
    third?: HTMLImageElement;
    lineQr?: HTMLImageElement;
  }>({});
  const [activePhotoSlot, setActivePhotoSlot] = useState<'heroPhotoUrl' | 'secondaryPhotoUrl' | 'thirdPhotoUrl'>(
    'heroPhotoUrl',
  );
  const [fontsTick, setFontsTick] = useState(0);
  const [savingDisk, setSavingDisk] = useState(false);
  const [downloadingAll, setDownloadingAll] = useState(false);
  const [zoomSpec, setZoomSpec] = useState<BannerSizeSpec | null>(null);

  const heroInputRef = useRef<HTMLInputElement | null>(null);
  const secInputRef = useRef<HTMLInputElement | null>(null);
  const thirdInputRef = useRef<HTMLInputElement | null>(null);
  const qrInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_BANNER, JSON.stringify(content));
    } catch {
      // ignore storage quota
    }
  }, [content]);

  useEffect(() => {
    let active = true;
    document.fonts.ready.then(() => {
      if (active) setFontsTick((t) => t + 1);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    async function loadAllAssets() {
      let qrSrc = content.customLineQrUrl;
      if (!qrSrc && content.showLineQr) {
        qrSrc = await QRCode.toDataURL(content.lineAddUrl || buildLineAddUrlFromId(content.lineId), {
          width: 340,
          margin: 1,
          color: { dark: '#111111', light: '#FFFFFF' },
        }).catch(() => '');
      }

      const [hero, secondary, third, lineQr] = await Promise.all([
        loadImageElement(content.heroPhotoUrl).catch(() => undefined),
        loadImageElement(content.secondaryPhotoUrl).catch(() => undefined),
        loadImageElement(content.thirdPhotoUrl).catch(() => undefined),
        qrSrc ? loadImageElement(qrSrc).catch(() => undefined) : Promise.resolve(undefined),
      ]);
      if (active) setImages({ hero, secondary, third, lineQr });
    }
    loadAllAssets();
    return () => {
      active = false;
    };
  }, [
    content.heroPhotoUrl,
    content.secondaryPhotoUrl,
    content.thirdPhotoUrl,
    content.showLineQr,
    content.lineAddUrl,
    content.lineId,
    content.customLineQrUrl,
  ]);

  async function renderBannerToPngDataUrl(size: BannerSizeSpec): Promise<string> {
    await document.fonts.ready;
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext('2d')!;
    renderPromoBanner(ctx, size.id, content, images);
    return canvas.toDataURL('image/png');
  }

  async function handleDownloadSingle(size: BannerSizeSpec) {
    const dataUrl = await renderBannerToPngDataUrl(size);
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = size.filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    onShowToast(`ดาวน์โหลด ${size.filename} เรียบร้อย`);
  }

  async function handleDownloadAllBrowser() {
    setDownloadingAll(true);
    try {
      for (const size of BANNER_SIZES) {
        await handleDownloadSingle(size);
        await new Promise((r) => setTimeout(r, 140));
      }
      onShowToast(`ดาวน์โหลดโปสเตอร์และแบนเนอร์ครบทั้ง ${BANNER_SIZES.length} ขนาดแล้ว!`);
    } finally {
      setDownloadingAll(false);
    }
  }

  async function handleSaveAllToFolder() {
    setSavingDisk(true);
    try {
      const files: Array<{ filename: string; pngBase64: string }> = [];
      for (const size of BANNER_SIZES) {
        const pngBase64 = await renderBannerToPngDataUrl(size);
        files.push({ filename: size.filename, pngBase64 });
      }
      const res = await fetch(withUrlBase('/api/banners/save'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ files }),
      });
      const data = (await res.json()) as { ok?: boolean; outputDir?: string; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'บันทึกไฟล์แบนเนอร์ไม่สำเร็จ');
      }
      onShowToast(`บันทึกโปสเตอร์และแบนเนอร์ทั้ง ${BANNER_SIZES.length} ขนาดไว้ที่โฟลเดอร์ promo-banners/ แล้ว!`);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ');
    } finally {
      setSavingDisk(false);
    }
  }

  async function handleReplacePhoto(
    e: React.ChangeEvent<HTMLInputElement>,
    field: 'heroPhotoUrl' | 'secondaryPhotoUrl' | 'thirdPhotoUrl' | 'customLineQrUrl',
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await fileToDataUrl(file);
    setContent((prev) => ({ ...prev, [field]: dataUrl }));
    e.target.value = '';
  }

  function handleLineIdChange(nextId: string) {
    setContent((prev) => {
      const wasDefaultUrl =
        !prev.lineAddUrl || prev.lineAddUrl === buildLineAddUrlFromId(prev.lineId) || prev.lineAddUrl.startsWith('https://line.me/ti/p/~');
      return {
        ...prev,
        lineId: nextId,
        lineAddUrl: wasDefaultUrl ? buildLineAddUrlFromId(nextId) : prev.lineAddUrl,
      };
    });
  }

  function updateFeature(index: 0 | 1 | 2, value: string) {
    setContent((prev) => {
      const next: [string, string, string] = [...prev.features] as [string, string, string];
      next[index] = value;
      return { ...prev, features: next };
    });
  }

  return (
    <div className="flex flex-1 flex-col overflow-hidden lg:flex-row">
      {/* Left Editor Sidebar */}
      <aside className="flex w-full shrink-0 flex-col border-b border-stone-200 bg-white lg:w-92 lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-amber-700" />
            <h2 className="text-xs font-bold text-stone-900">แต่งโปสเตอร์ & แบนเนอร์ + Add LINE</h2>
          </div>
          <div className="flex items-center gap-2">
            {settings && (
              <button
                type="button"
                onClick={() => {
                  const cleanLine = settings.lineId || content.lineId;
                  const nextAddUrl = settings.lineAddUrl || buildLineAddUrlFromId(cleanLine);
                  setContent((prev) => ({
                    ...prev,
                    shopName: settings.shopName || prev.shopName,
                    lineId: cleanLine,
                    lineAddUrl: nextAddUrl,
                    contactLine: settings.boothInfo || prev.contactLine,
                    priceLabel: `เริ่มต้น ${settings.keychainPrice}฿ • +NFC ${settings.keychainPrice + settings.nfcAddonPrice}฿`,
                  }));
                  onShowToast('ดึงชื่อร้าน, ราคา, พิกัดบูธ และ LINE OA จากหน้าตั้งค่าร้านแล้ว');
                }}
                className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                title="ซิงค์ชื่อร้าน, ราคา และ LINE OA จากเมนูตั้งค่าร้าน"
              >
                ดึงข้อมูลจากตั้งค่าร้าน
              </button>
            )}
            <button
              type="button"
              onClick={() => setContent(DEFAULT_BANNER_CONTENT)}
              className="flex items-center gap-1 text-[11px] font-medium text-stone-500 hover:text-amber-700"
              title="รีเซ็ตข้อความและรูปเป็นค่าเริ่มต้น"
            >
              <RotateCcw className="h-3 w-3" />
              รีเซ็ต
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-3.5 overflow-y-auto p-4 text-xs">
          {/* Add LINE QR Code Setup */}
          <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-1.5 text-xs font-bold text-emerald-950">
                <MessageCircle className="h-4 w-4 text-[#06C755]" />
                ปุ่ม & QR Code Add LINE
              </label>
              <input
                type="checkbox"
                checked={content.showLineQr}
                onChange={(e) => setContent((p) => ({ ...p, showLineQr: e.target.checked }))}
                className="h-4 w-4 accent-[#06C755]"
              />
            </div>

            {content.showLineQr && (
              <div className="space-y-2 pt-1">
                <div>
                  <label className="text-[11px] font-semibold text-emerald-900">LINE ID (โชว์ใต้ QR Code)</label>
                  <input
                    type="text"
                    value={content.lineId}
                    onChange={(e) => handleLineIdChange(e.target.value)}
                    placeholder="@woodcraft.nfc"
                    className="mt-0.5 w-full rounded-lg border border-emerald-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[#06C755]"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-emerald-900">
                    ลิงก์เพิ่มเพื่อน LINE (สร้าง QR สแกนจริง)
                  </label>
                  <input
                    type="url"
                    value={content.lineAddUrl}
                    onChange={(e) => setContent((p) => ({ ...p, lineAddUrl: e.target.value }))}
                    placeholder="https://lin.ee/xxxx หรือ https://line.me/ti/p/~@..."
                    className="mt-0.5 w-full rounded-lg border border-emerald-200 bg-white px-2.5 py-1.5 font-mono text-[11px] outline-none focus:border-[#06C755]"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => qrInputRef.current?.click()}
                    className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-emerald-300 bg-white py-1.5 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-100/60"
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    {content.customLineQrUrl ? 'เปลี่ยนรูป QR ร้าน' : 'อัปโหลดรูป QR จากแอป LINE'}
                  </button>
                  {content.customLineQrUrl && (
                    <button
                      type="button"
                      onClick={() => setContent((p) => ({ ...p, customLineQrUrl: '' }))}
                      className="rounded-lg px-2 py-1.5 text-[11px] text-stone-600 hover:bg-white"
                    >
                      ใช้ QR อัตโนมัติ
                    </button>
                  )}
                  <input
                    ref={qrInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleReplacePhoto(e, 'customLineQrUrl')}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Theme Palette */}
          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold text-stone-700">
              <Palette className="h-3.5 w-3.5 text-amber-700" />
              โทนสีโปสเตอร์ & แบนเนอร์
            </label>
            <div className="space-y-1.5">
              {(Object.keys(BANNER_THEMES) as BannerThemeId[]).map((tid) => {
                const t = BANNER_THEMES[tid];
                const active = content.theme === tid;
                return (
                  <button
                    key={tid}
                    type="button"
                    onClick={() => setContent((p) => ({ ...p, theme: tid }))}
                    className={`flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-left text-[11px] transition ${
                      active
                        ? 'border-amber-600 bg-amber-50 font-semibold text-amber-950'
                        : 'border-stone-200 hover:bg-stone-50'
                    }`}
                  >
                    <span className="flex shrink-0 -space-x-1">
                      <span className="h-3.5 w-3.5 rounded-full border border-black/15" style={{ background: t.bg }} />
                      <span className="h-3.5 w-3.5 rounded-full border border-black/15" style={{ background: t.accent }} />
                      <span className="h-3.5 w-3.5 rounded-full border border-black/15" style={{ background: t.ink }} />
                    </span>
                    <span className="truncate">{t.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="text-[11px] font-semibold text-stone-700">ชื่อร้าน / แบรนด์</label>
            <input
              type="text"
              value={content.shopName}
              onChange={(e) => setContent((p) => ({ ...p, shopName: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs outline-none focus:border-amber-600"
            />
          </div>

          <div>
            <label className="text-[11px] font-semibold text-stone-700">พาดหัวหลัก (Headline)</label>
            <textarea
              rows={2}
              value={content.headline}
              onChange={(e) => setContent((p) => ({ ...p, headline: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs outline-none focus:border-amber-600"
            />
          </div>

          <div>
            <label className="text-[11px] font-semibold text-stone-700">คำโปรยรอง (Subheadline)</label>
            <textarea
              rows={2}
              value={content.subheadline}
              onChange={(e) => setContent((p) => ({ ...p, subheadline: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs outline-none focus:border-amber-600"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[11px] font-semibold text-stone-700">ป้ายราคา</label>
              <input
                type="text"
                value={content.priceLabel}
                onChange={(e) => setContent((p) => ({ ...p, priceLabel: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs outline-none focus:border-amber-600"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-stone-700">ปุ่มชวนคลิก (CTA)</label>
              <input
                type="text"
                value={content.ctaText}
                onChange={(e) => setContent((p) => ({ ...p, ctaText: e.target.value }))}
                className="mt-1 w-full rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs outline-none focus:border-amber-600"
              />
            </div>
          </div>

          <div>
            <label className="text-[11px] font-semibold text-stone-700">จุดเด่น 3 ข้อ</label>
            <div className="mt-1 space-y-1.5">
              {([0, 1, 2] as const).map((i) => (
                <input
                  key={i}
                  type="text"
                  value={content.features[i]}
                  onChange={(e) => updateFeature(i, e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs outline-none focus:border-amber-600"
                />
              ))}
            </div>
          </div>

          <div>
            <label className="text-[11px] font-semibold text-stone-700">พิกัดบูธ / รายละเอียดเพิ่มเติม</label>
            <input
              type="text"
              value={content.contactLine}
              onChange={(e) => setContent((p) => ({ ...p, contactLine: e.target.value }))}
              className="mt-1 w-full rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs outline-none focus:border-amber-600"
            />
          </div>

          {/* 6-Photo Studio Product Gallery Picker */}
          <div className="rounded-xl border border-stone-200 bg-stone-50 p-3">
            <label className="text-[11px] font-bold text-stone-800">เลือกรูปสินค้าจากคลัง 6 รูป (หรืออัปโหลดเอง)</label>
            <div className="mt-2 grid grid-cols-3 gap-1">
              {(
                [
                  ['heroPhotoUrl', 'รูปหลัก (1)'],
                  ['secondaryPhotoUrl', 'รูป NFC (2)'],
                  ['thirdPhotoUrl', 'รูปโปสเตอร์ (3)'],
                ] as const
              ).map(([slot, label]) => (
                <button
                  key={slot}
                  type="button"
                  onClick={() => setActivePhotoSlot(slot)}
                  className={`rounded-lg py-1 text-[10px] font-semibold transition ${
                    activePhotoSlot === slot
                      ? 'bg-amber-700 text-white'
                      : 'bg-white text-stone-600 ring-1 ring-stone-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {STUDIO_PRODUCT_GALLERY.map((photo) => {
                const selected = content[activePhotoSlot] === photo.url;
                return (
                  <button
                    key={photo.id}
                    type="button"
                    onClick={() => setContent((p) => ({ ...p, [activePhotoSlot]: photo.url }))}
                    className={`overflow-hidden rounded-lg border p-0.5 text-left transition ${
                      selected ? 'border-amber-600 ring-2 ring-amber-500/30' : 'border-stone-200 bg-white'
                    }`}
                  >
                    <img src={withUrlBase(photo.url)} alt={photo.label} className="h-12 w-full rounded object-cover" />
                    <div className="truncate px-1 py-0.5 text-[9px] font-medium text-stone-700">{photo.label}</div>
                  </button>
                );
              })}
            </div>

            <div className="mt-2 grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => heroInputRef.current?.click()}
                className="flex items-center justify-center gap-1 rounded-lg border border-stone-300 bg-white py-1 text-[10px] font-medium text-stone-700 hover:bg-stone-100"
              >
                <ImagePlus className="h-3 w-3" />
                อัปฯ รูป 1
              </button>
              <button
                type="button"
                onClick={() => secInputRef.current?.click()}
                className="flex items-center justify-center gap-1 rounded-lg border border-stone-300 bg-white py-1 text-[10px] font-medium text-stone-700 hover:bg-stone-100"
              >
                <ImagePlus className="h-3 w-3" />
                อัปฯ รูป 2
              </button>
              <button
                type="button"
                onClick={() => thirdInputRef.current?.click()}
                className="flex items-center justify-center gap-1 rounded-lg border border-stone-300 bg-white py-1 text-[10px] font-medium text-stone-700 hover:bg-stone-100"
              >
                <ImagePlus className="h-3 w-3" />
                อัปฯ รูป 3
              </button>
              <input
                ref={heroInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleReplacePhoto(e, 'heroPhotoUrl')}
              />
              <input
                ref={secInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleReplacePhoto(e, 'secondaryPhotoUrl')}
              />
              <input
                ref={thirdInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleReplacePhoto(e, 'thirdPhotoUrl')}
              />
            </div>
          </div>
        </div>

        {/* Bulk Export Actions */}
        <div className="space-y-2 border-t border-stone-200 bg-stone-50 p-4">
          <button
            type="button"
            disabled={savingDisk || downloadingAll}
            onClick={handleSaveAllToFolder}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-700 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-amber-800 disabled:opacity-50"
          >
            {savingDisk ? <Loader2 className="h-4 w-4 animate-spin" /> : <FolderOutput className="h-4 w-4" />}
            บันทึกทั้ง {BANNER_SIZES.length} ขนาดลงโฟลเดอร์ promo-banners/
          </button>
          <button
            type="button"
            disabled={downloadingAll || savingDisk}
            onClick={handleDownloadAllBrowser}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white py-2 text-xs font-semibold text-stone-800 transition hover:bg-stone-100 disabled:opacity-50"
          >
            {downloadingAll ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            ดาวน์โหลดทั้งหมด (PNG {BANNER_SIZES.length} ไฟล์)
          </button>
        </div>
      </aside>

      {/* Main Gallery Grid of Poster + All 6 Banner Sizes */}
      <main className="flex-1 overflow-y-auto bg-stone-100 p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-stone-900">
              โปสเตอร์หน้าร้าน (A4/A3) & ชุดแบนเนอร์โปรโมท {BANNER_SIZES.length} ขนาด
            </h2>
            <p className="text-xs text-stone-500">
              ใส่ LINE ID หรืออัปโหลด QR ร้านทางซ้ายเพื่อสร้าง QR สแกนแอดไลน์จริงบนทุกขนาดทันที
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          {BANNER_SIZES.map((spec) => (
            <BannerPreviewCard
              key={spec.id}
              spec={spec}
              content={content}
              images={images}
              fontsTick={fontsTick}
              onZoom={() => setZoomSpec(spec)}
              onDownload={() => handleDownloadSingle(spec)}
            />
          ))}
        </div>
      </main>

      {/* Lightbox Modal */}
      {zoomSpec && (
        <BannerLightboxModal
          spec={zoomSpec}
          content={content}
          images={images}
          fontsTick={fontsTick}
          onClose={() => setZoomSpec(null)}
          onDownload={() => handleDownloadSingle(zoomSpec)}
        />
      )}
    </div>
  );
}

function BannerPreviewCard({
  spec,
  content,
  images,
  fontsTick,
  onZoom,
  onDownload,
}: {
  spec: BannerSizeSpec;
  content: BannerContent;
  images: {
    hero?: HTMLImageElement;
    secondary?: HTMLImageElement;
    third?: HTMLImageElement;
    lineQr?: HTMLImageElement;
  };
  fontsTick: number;
  onZoom: () => void;
  onDownload: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    renderPromoBanner(ctx, spec.id, content, images);
  }, [spec.id, content, images, fontsTick]);

  const isTall = spec.height > spec.width;

  return (
    <div className="flex flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-xs">
      <div className="flex items-center justify-between gap-2 border-b border-stone-100 px-4 py-2.5">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-stone-900">{spec.label}</span>
            <span className="rounded-md bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-900">
              {spec.width}×{spec.height}px
            </span>
          </div>
          <p className="text-[11px] text-stone-500">{spec.usage}</p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onZoom}
            className="rounded-lg border border-stone-200 p-1.5 text-stone-600 hover:bg-stone-100 hover:text-stone-900"
            title="ขยายดูขนาดใหญ่"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onDownload}
            className="flex items-center gap-1 rounded-lg bg-stone-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-stone-800"
          >
            <Download className="h-3.5 w-3.5" />
            PNG
          </button>
        </div>
      </div>

      <div className="flex flex-1 items-center justify-center bg-stone-50/70 p-4">
        <canvas
          ref={canvasRef}
          width={spec.width}
          height={spec.height}
          onClick={onZoom}
          className={`cursor-zoom-in rounded-xl border border-stone-200/80 shadow-sm ${
            isTall ? 'max-h-96 w-auto' : 'max-h-80 w-full object-contain'
          }`}
        />
      </div>
    </div>
  );
}

function BannerLightboxModal({
  spec,
  content,
  images,
  fontsTick,
  onClose,
  onDownload,
}: {
  spec: BannerSizeSpec;
  content: BannerContent;
  images: {
    hero?: HTMLImageElement;
    secondary?: HTMLImageElement;
    third?: HTMLImageElement;
    lineQr?: HTMLImageElement;
  };
  fontsTick: number;
  onClose: () => void;
  onDownload: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    renderPromoBanner(ctx, spec.id as BannerSizeId, content, images);
  }, [spec.id, content, images, fontsTick]);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-stone-950/80 p-6 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] max-w-[92vw] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-stone-200 px-5 py-3">
          <div>
            <span className="text-sm font-bold text-stone-900">{spec.label}</span>
            <span className="ml-2 rounded bg-amber-100 px-2 py-0.5 font-mono text-xs font-semibold text-amber-900">
              {spec.width} × {spec.height} px
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onDownload}
              className="flex items-center gap-1.5 rounded-xl bg-amber-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-amber-800"
            >
              <Download className="h-3.5 w-3.5" />
              ดาวน์โหลด {spec.filename}
            </button>
            <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100">
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
        <div className="flex items-center justify-center overflow-auto bg-stone-100 p-4">
          <canvas
            ref={canvasRef}
            width={spec.width}
            height={spec.height}
            className="max-h-[78vh] max-w-full rounded-lg shadow-md"
          />
        </div>
      </div>
    </div>
  );
}
