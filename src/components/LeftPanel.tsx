import { useRef, useState } from 'react';
import {
  Camera,
  ImagePlus,
  Loader2,
  PenTool,
  RefreshCw,
  RotateCcw,
  Shapes,
  Smile,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Wand2,
} from 'lucide-react';
import { FONT_OPTIONS } from '../data/fonts';
import { LASER_STICKERS, type LaserSticker } from '../data/stickers';
import { WOOD_PRESETS } from '../data/woodPresets';
import type { ImageLayer, ImageProcessMode, StylePresetInfo, WoodConfig } from '../types';
import { fileToDataUrl } from '../utils/imageProcessing';

export type LeftTab = 'image' | 'signature' | 'text' | 'wood';

interface LeftPanelProps {
  activeTab: LeftTab;
  onChangeTab: (tab: LeftTab) => void;
  // Image & AI
  artworkLayers: ImageLayer[];
  activeArtworkLayerId: string | null;
  styles: StylePresetInfo[];
  aiLoadingStyle: string | null;
  aiError: string | null;
  generatedStyleCache: Record<string, { dataUrl: string; modelUsed?: string }>;
  activeAiStyleKey: string | null;
  onAddArtworkPhotos: (dataUrls: string[]) => void;
  onReplaceArtworkPhoto: (layerId: string, dataUrl: string) => void;
  onSelectArtworkLayer: (layerId: string) => void;
  onDeleteArtworkLayer: (layerId: string) => void;
  onUseSamplePhoto: () => void;
  onRunAiConvert: (styleId: string, extraHint: string, forceRegenerate?: boolean) => void;
  onApplyOfflineMode: (mode: ImageProcessMode) => void;
  // Signature
  onOpenSignaturePad: () => void;
  onUploadSignaturePhoto: (dataUrl: string) => void;
  onUseSampleSignature: () => void;
  // Text & Stickers
  onAddText: (payload: { text: string; fontFamily: string }) => void;
  onAddSticker: (sticker: LaserSticker) => void;
  // Wood Blank
  wood: WoodConfig;
  onUpdateWood: (next: WoodConfig) => void;
}

export function LeftPanel({
  activeTab,
  onChangeTab,
  artworkLayers,
  activeArtworkLayerId,
  styles,
  aiLoadingStyle,
  aiError,
  generatedStyleCache,
  activeAiStyleKey,
  onAddArtworkPhotos,
  onReplaceArtworkPhoto,
  onSelectArtworkLayer,
  onDeleteArtworkLayer,
  onUseSamplePhoto,
  onRunAiConvert,
  onApplyOfflineMode,
  onOpenSignaturePad,
  onUploadSignaturePhoto,
  onUseSampleSignature,
  onAddText,
  onAddSticker,
  wood,
  onUpdateWood,
}: LeftPanelProps) {
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const replacePhotoInputRef = useRef<HTMLInputElement | null>(null);
  const replaceTargetIdRef = useRef<string | null>(null);
  const sigInputRef = useRef<HTMLInputElement | null>(null);

  const [extraHint, setExtraHint] = useState('');
  const [textInput, setTextInput] = useState('Mom');
  const [selectedFont, setSelectedFont] = useState('Mali');
  const [stickerCat, setStickerCat] = useState<'ทั้งหมด' | LaserSticker['category']>('ทั้งหมด');

  const activeArtworkIndex = artworkLayers.findIndex((l) => l.id === activeArtworkLayerId);
  const activeArtwork = activeArtworkIndex !== -1 ? artworkLayers[activeArtworkIndex] : null;
  const activePreviewUrl = activeArtwork ? activeArtwork.originalPhotoDataUrl || activeArtwork.sourceDataUrl : null;
  const hasRealArtwork = artworkLayers.some((l) => l.id !== 'demo-art');

  async function handleFileSelect(
    e: React.ChangeEvent<HTMLInputElement>,
    cb: (dataUrl: string) => void,
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await fileToDataUrl(file);
    cb(dataUrl);
    e.target.value = '';
  }

  async function handleMultiPhotoSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []).filter((f) => f.type.startsWith('image/'));
    e.target.value = '';
    if (files.length === 0) return;
    const dataUrls = await Promise.all(files.map((f) => fileToDataUrl(f)));
    onAddArtworkPhotos(dataUrls);
  }

  async function handleDrop(e: React.DragEvent, cb: (dataUrl: string) => void) {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      const dataUrl = await fileToDataUrl(file);
      cb(dataUrl);
    }
  }

  async function handleMultiDrop(e: React.DragEvent) {
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files ?? []).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;
    const dataUrls = await Promise.all(files.map((f) => fileToDataUrl(f)));
    onAddArtworkPhotos(dataUrls);
  }

  const tabs: Array<{ id: LeftTab; label: string; icon: React.ReactNode }> = [
    { id: 'image', label: 'รูป & AI', icon: <Wand2 className="h-4 w-4" /> },
    { id: 'signature', label: 'ลายเซ็น', icon: <PenTool className="h-4 w-4" /> },
    { id: 'text', label: 'อักษร/อิโมจิ', icon: <Type className="h-4 w-4" /> },
    { id: 'wood', label: 'แผ่นไม้', icon: <Shapes className="h-4 w-4" /> },
  ];

  const filteredStickers =
    stickerCat === 'ทั้งหมด'
      ? LASER_STICKERS
      : LASER_STICKERS.filter((s) => s.category === stickerCat);

  return (
    <aside className="flex w-full shrink-0 flex-col border-b border-stone-200 bg-white lg:w-88 lg:border-b-0 lg:border-r">
      {/* 4 Navigation Tabs */}
      <div className="grid grid-cols-4 border-b border-stone-200 bg-stone-50/80 p-1">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChangeTab(tab.id)}
            className={`flex flex-col items-center justify-center gap-1 rounded-lg py-2 text-[11px] font-semibold transition ${
              activeTab === tab.id
                ? 'bg-white text-amber-800 shadow-xs ring-1 ring-stone-200'
                : 'text-stone-500 hover:text-stone-800'
            }`}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* Tab Content */}
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {/* TAB 1: IMAGE & 3 LOCKED AI STYLES */}
        {activeTab === 'image' && (
          <>
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wide text-stone-700">
                  1. เลือกรูปลูกค้า (คน / สัตว์ / โลโก้)
                </h2>
                <button
                  type="button"
                  onClick={onUseSamplePhoto}
                  className="text-[11px] font-semibold text-amber-700 hover:underline"
                >
                  ลองภาพตัวอย่าง
                </button>
              </div>

              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleMultiDrop}
                onClick={() => photoInputRef.current?.click()}
                className="group flex cursor-pointer items-center gap-3 rounded-xl border-2 border-dashed border-stone-300 bg-stone-50 p-3 transition hover:border-amber-500 hover:bg-amber-50/40"
              >
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={handleMultiPhotoSelect}
                />
                <input
                  ref={replacePhotoInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) =>
                    handleFileSelect(e, (dataUrl) => {
                      const targetId = replaceTargetIdRef.current;
                      replaceTargetIdRef.current = null;
                      if (targetId) onReplaceArtworkPhoto(targetId, dataUrl);
                    })
                  }
                />
                {activePreviewUrl ? (
                  <img
                    src={activePreviewUrl}
                    alt="ต้นฉบับ"
                    className="h-14 w-14 shrink-0 rounded-lg border border-stone-200 bg-white object-cover"
                  />
                ) : (
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg bg-white text-stone-400 ring-1 ring-stone-200 group-hover:text-amber-600">
                    <ImagePlus className="h-6 w-6" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-stone-800">
                    {hasRealArtwork
                      ? '+ เพิ่มรูปลงแผ่นไม้ (เลือกหลายรูปได้)'
                      : 'คลิกอัปโหลด / ลากรูปมาวาง (เลือกได้หลายรูป)'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-stone-500">
                    หรือกด <kbd className="rounded bg-stone-200 px-1 py-0.5 font-mono text-[10px]">Ctrl+V</kbd>{' '}
                    วางรูปเพิ่มจาก LINE ได้ทันที
                  </p>
                </div>
              </div>

              {artworkLayers.length > 0 && (
                <div className="mt-2.5 rounded-xl border border-stone-200 bg-stone-50/70 p-2">
                  <div className="mb-1.5 flex items-center justify-between px-0.5">
                    <span className="text-[11px] font-bold text-stone-700">
                      รูปบนแผ่นไม้ ({artworkLayers.length} รูป)
                    </span>
                    <span className="text-[10px] text-stone-500">แตะเลือกรูปที่จะแต่ง AI / ปรับเส้น</span>
                  </div>
                  <div className="space-y-1.5">
                    {artworkLayers.map((layer, idx) => {
                      const isSel = layer.id === activeArtworkLayerId;
                      const thumbUrl = layer.originalPhotoDataUrl || layer.sourceDataUrl;
                      return (
                        <div
                          key={layer.id}
                          onClick={() => onSelectArtworkLayer(layer.id)}
                          className={`flex cursor-pointer items-center gap-2 rounded-lg border p-1.5 transition ${
                            isSel
                              ? 'border-amber-500 bg-amber-50/90 ring-1 ring-amber-300'
                              : 'border-stone-200 bg-white hover:bg-stone-50'
                          }`}
                        >
                          <img
                            src={thumbUrl}
                            alt={layer.name}
                            className="h-9 w-9 shrink-0 rounded-md border border-stone-200 bg-white object-cover"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1">
                              <span className="rounded bg-stone-200/80 px-1 py-0.2 text-[9px] font-bold text-stone-700">
                                #{idx + 1}
                              </span>
                              <span className="truncate text-[11px] font-semibold text-stone-800">
                                {layer.name}
                              </span>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => {
                                replaceTargetIdRef.current = layer.id;
                                replacePhotoInputRef.current?.click();
                              }}
                              title="เปลี่ยนรูปนี้"
                              className="inline-flex items-center gap-0.5 rounded-md border border-stone-200 bg-white px-1.5 py-1 text-[10px] font-semibold text-stone-600 hover:border-amber-500 hover:text-amber-800"
                            >
                              <RefreshCw className="h-2.5 w-2.5" />
                              เปลี่ยน
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteArtworkLayer(layer.id)}
                              title="ลบรูปนี้"
                              className="rounded-md p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* 3 Locked AI Styles */}
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-stone-700">
                  <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                  2. กดเลือกสไตล์การ์ตูน (ล็อกสไตล์อัตโนมัติ)
                </h2>
                {artworkLayers.length > 1 && activeArtworkIndex !== -1 && (
                  <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                    กำลังแต่ง: รูปที่ {activeArtworkIndex + 1}
                  </span>
                )}
              </div>

              <input
                type="text"
                value={extraHint}
                onChange={(e) => setExtraHint(e.target.value)}
                placeholder="หมายเหตุสั้นๆ (ไม่ใส่ก็ได้ เช่น ใส่แว่น, วาดคู่ 2 คน)"
                className="mb-2.5 w-full rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1.5 text-xs outline-none focus:border-amber-600 focus:bg-white"
              />

              {Object.keys(generatedStyleCache).length > 0 && (
                <div className="mb-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800">
                  เซฟภาพที่เจนไว้แล้ว — กดสลับดูสไตล์ที่เจนแล้วได้ฟรี ไม่เสียเครดิตเพิ่ม
                </div>
              )}

              <div className="space-y-2">
                {styles.map((style) => {
                  const isLoading = aiLoadingStyle === style.id;
                  const cacheKey = `${style.id}::${extraHint.trim()}`;
                  const isCached = Boolean(generatedStyleCache[cacheKey]);
                  const isActive = activeAiStyleKey === cacheKey && isCached;
                  return (
                    <div
                      key={style.id}
                      className={`overflow-hidden rounded-xl border shadow-2xs transition ${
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
                        onClick={() => onRunAiConvert(style.id, extraHint)}
                        className="flex w-full flex-col p-3 text-left transition hover:bg-amber-50/40 disabled:cursor-wait disabled:opacity-60"
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span className="text-xs font-bold text-stone-900">{style.name}</span>
                          {isLoading ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                              <Loader2 className="h-3 w-3 animate-spin" />
                              กำลังวาด...
                            </span>
                          ) : isActive ? (
                            <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                              ✓ กำลังใช้แบบนี้อยู่
                            </span>
                          ) : isCached ? (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                              ✓ เจนแล้ว • กดสลับฟรี
                            </span>
                          ) : (
                            <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[10px] font-medium text-stone-600">
                              {style.badge}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-[11px] leading-relaxed text-stone-500">{style.description}</p>
                      </button>
                      {isCached && !isLoading && (
                        <div className="flex items-center justify-between border-t border-emerald-100 bg-white/70 px-3 py-1.5">
                          <span className="text-[10px] text-emerald-700">บันทึกภาพสไตล์นี้ไว้แล้ว</span>
                          <button
                            type="button"
                            disabled={Boolean(aiLoadingStyle)}
                            onClick={() => onRunAiConvert(style.id, extraHint, true)}
                            className="inline-flex items-center gap-1 rounded-md border border-stone-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-stone-700 hover:border-amber-500 hover:text-amber-800 disabled:opacity-50"
                          >
                            <RotateCcw className="h-2.5 w-2.5" />
                            วาดใหม่
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {aiError && (
                <div className="mt-2.5 rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-[11px] leading-relaxed text-rose-800">
                  {aiError}
                </div>
              )}
            </div>

            {/* Offline Quick Modes */}
            <div className="rounded-xl border border-stone-200 bg-stone-50/70 p-3">
              <h3 className="text-xs font-bold text-stone-800">โหมดแปลงลายเส้นออฟไลน์ (ฟรี • ทันที)</h3>
              <p className="mt-0.5 text-[11px] text-stone-500">
                เหมาะกับโลโก้ ภาพการ์ตูนที่มีอยู่แล้ว หรือแปลงภาพถ่ายเป็นลายเส้นด่วน
              </p>
              <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => onApplyOfflineMode('threshold')}
                  className="rounded-lg border border-stone-200 bg-white px-2 py-2 text-[11px] font-semibold text-stone-700 hover:border-amber-500 hover:text-amber-800"
                >
                  โลโก้คมชัด
                </button>
                <button
                  type="button"
                  onClick={() => onApplyOfflineMode('sketch')}
                  className="rounded-lg border border-stone-200 bg-white px-2 py-2 text-[11px] font-semibold text-stone-700 hover:border-amber-500 hover:text-amber-800"
                >
                  สเก็ตช์ออฟไลน์
                </button>
                <button
                  type="button"
                  onClick={() => onApplyOfflineMode('stamp')}
                  className="rounded-lg border border-stone-200 bg-white px-2 py-2 text-[11px] font-semibold text-stone-700 hover:border-amber-500 hover:text-amber-800"
                >
                  ตรายางเข้ม
                </button>
              </div>
            </div>
          </>
        )}

        {/* TAB 2: SIGNATURE & HANDWRITING */}
        {activeTab === 'signature' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5">
              <h2 className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
                <PenTool className="h-4 w-4 text-amber-700" />
                วิธีที่ 1: ให้ลูกค้าเซ็นชื่อสดบนหน้าจอ
              </h2>
              <p className="mt-1 text-[11px] leading-relaxed text-amber-900/80">
                เปิดกระดานเซ็นชื่อบนแท็บเล็ตหรือคอม ใช้นิ้ว/ปากกาเซ็นได้ทันที เส้นคมพร้อมยิงเลเซอร์
              </p>
              <button
                type="button"
                onClick={onOpenSignaturePad}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-amber-700 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-amber-800"
              >
                <PenTool className="h-4 w-4" />
                เปิดกระดานเซ็นชื่อสด
              </button>
            </div>

            <div className="rounded-xl border border-stone-200 bg-white p-3.5">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 text-xs font-bold text-stone-800">
                  <Camera className="h-4 w-4 text-stone-600" />
                  วิธีที่ 2: ถ่ายรูปลายเซ็น / ลายมือจากกระดาษ
                </h2>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-stone-500">
                ระบบจะตัดพื้นหลังกระดาษและเงามืดออกให้อัตโนมัติ เหลือเฉพาะลายเส้นปากกาดำล้วน
                ปรับความเข้มและความหนาเส้นได้ในแถบด้านขวา
              </p>

              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => handleDrop(e, onUploadSignaturePhoto)}
                onClick={() => sigInputRef.current?.click()}
                className="mt-3 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-stone-300 bg-stone-50 p-4 text-center transition hover:border-amber-500 hover:bg-amber-50/30"
              >
                <input
                  ref={sigInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleFileSelect(e, onUploadSignaturePhoto)}
                />
                <Upload className="h-6 w-6 text-stone-400" />
                <span className="mt-1.5 text-xs font-semibold text-stone-700">
                  อัปโหลดรูปลายเซ็น / ภาพวาดบนกระดาษ
                </span>
                <span className="mt-0.5 text-[11px] text-stone-400">
                  วางทับรูปการ์ตูนได้เป็นคนละเลเยอร์
                </span>
              </div>

              <button
                type="button"
                onClick={onUseSampleSignature}
                className="mt-2.5 w-full rounded-lg border border-stone-200 py-1.5 text-[11px] font-medium text-stone-600 hover:bg-stone-50"
              >
                ทดลองด้วยภาพถ่ายลายเซ็นตัวอย่าง
              </button>
            </div>
          </div>
        )}

        {/* TAB 3: TEXT, FONTS & VECTOR EMOJIS */}
        {activeTab === 'text' && (
          <div className="space-y-4">
            <div>
              <h2 className="mb-1.5 text-xs font-bold text-stone-800">เพิ่มข้อความ / ชื่อ / เบอร์โทร</h2>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && textInput.trim()) {
                      onAddText({ text: textInput.trim(), fontFamily: selectedFont });
                    }
                  }}
                  placeholder="พิมพ์ชื่อ เช่น Mom, น้ำฝน ♡"
                  className="flex-1 rounded-xl border border-stone-300 px-3 py-2 text-xs outline-none focus:border-amber-600"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (textInput.trim()) {
                      onAddText({ text: textInput.trim(), fontFamily: selectedFont });
                    }
                  }}
                  className="rounded-xl bg-amber-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-800"
                >
                  + เพิ่ม
                </button>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {['Mom', 'Dad', 'Me', '♡', '★', '2026'].map((quick) => (
                  <button
                    key={quick}
                    type="button"
                    onClick={() => setTextInput((prev) => (prev ? `${prev} ${quick}` : quick))}
                    className="rounded-md bg-stone-100 px-2 py-0.5 text-[11px] text-stone-600 hover:bg-stone-200"
                  >
                    {quick}
                  </button>
                ))}
              </div>
            </div>

            {/* Font Picker */}
            <div>
              <h3 className="mb-1.5 text-xs font-bold text-stone-800">เลือกฟอนต์สำหรับเลเซอร์</h3>
              <div className="grid max-h-48 grid-cols-2 gap-1.5 overflow-y-auto pr-1">
                {FONT_OPTIONS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setSelectedFont(f.fontFamily)}
                    className={`rounded-xl border p-2 text-left transition ${
                      selectedFont === f.fontFamily
                        ? 'border-amber-600 bg-amber-50 ring-1 ring-amber-600/30'
                        : 'border-stone-200 hover:bg-stone-50'
                    }`}
                  >
                    <div className="truncate text-[10px] font-medium text-stone-500">{f.label}</div>
                    <div
                      className="mt-0.5 truncate text-sm text-stone-900"
                      style={{ fontFamily: `"${f.fontFamily}", sans-serif` }}
                    >
                      {f.sample}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Vector Laser Emojis / Stickers */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <h3 className="flex items-center gap-1 text-xs font-bold text-stone-800">
                  <Smile className="h-3.5 w-3.5 text-amber-600" />
                  อิโมจิ & ไอคอนลายเส้น (ยิงคม)
                </h3>
              </div>
              <div className="mb-2 flex flex-wrap gap-1">
                {(['ทั้งหมด', 'ความรัก', 'น่ารัก', 'ธรรมชาติ', 'ไอคอน'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setStickerCat(cat)}
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold transition ${
                      stickerCat === cat
                        ? 'bg-amber-700 text-white'
                        : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {filteredStickers.map((sticker) => (
                  <button
                    key={sticker.id}
                    type="button"
                    title={sticker.label}
                    onClick={() => onAddSticker(sticker)}
                    className="flex flex-col items-center justify-center rounded-xl border border-stone-200 bg-white p-2 text-stone-800 transition hover:border-amber-500 hover:bg-amber-50/50"
                  >
                    <svg viewBox="0 0 24 24" className="h-6 w-6">
                      <path
                        d={sticker.pathData}
                        fill={sticker.strokeOnly ? 'none' : 'currentColor'}
                        stroke={sticker.strokeOnly ? 'currentColor' : 'none'}
                        strokeWidth={1.9}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                    <span className="mt-1 w-full truncate text-center text-[9px] text-stone-500">
                      {sticker.label}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: WOOD BLANK */}
        {activeTab === 'wood' && (
          <div className="space-y-4">
            <div>
              <h2 className="mb-2 text-xs font-bold text-stone-800">พวงกุญแจไม้ (Keychains)</h2>
              <div className="space-y-1.5">
                {WOOD_PRESETS.filter((p) => p.category === 'keychain').map((preset) => {
                  const active = wood.shape === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        onUpdateWood({
                          ...wood,
                          ...preset.defaultConfig,
                        })
                      }
                      className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left transition ${
                        active
                          ? 'border-amber-600 bg-amber-50 text-amber-950'
                          : 'border-stone-200 bg-white hover:bg-stone-50'
                      }`}
                    >
                      <div>
                        <div className="text-xs font-bold">{preset.label}</div>
                        <div className="text-[11px] text-stone-500">{preset.subtitle}</div>
                      </div>
                      {active && <span className="h-2.5 w-2.5 rounded-full bg-amber-600" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <h2 className="mb-2 text-xs font-bold text-amber-900">ที่รองแก้วไม้ (ตรงกลางเป็นหลุมวงกลม)</h2>
              <div className="space-y-1.5">
                {WOOD_PRESETS.filter((p) => p.category === 'coaster').map((preset) => {
                  const active = wood.shape === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        onUpdateWood({
                          ...wood,
                          ...preset.defaultConfig,
                        })
                      }
                      className={`flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left transition ${
                        active
                          ? 'border-amber-600 bg-amber-50 text-amber-950 ring-1 ring-amber-600/20'
                          : 'border-stone-200 bg-white hover:bg-stone-50'
                      }`}
                    >
                      <div>
                        <div className="text-xs font-bold">{preset.label}</div>
                        <div className="text-[11px] text-stone-500">{preset.subtitle}</div>
                      </div>
                      {active && <span className="h-2.5 w-2.5 rounded-full bg-amber-600" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2.5 rounded-xl border border-stone-200 bg-stone-50/70 p-3">
              <h3 className="text-xs font-bold text-stone-800">กำหนดขนาดแผ่นไม้จริง (มิลลิเมตร)</h3>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] text-stone-600">กว้าง (mm)</label>
                  <input
                    type="number"
                    min={15}
                    max={150}
                    step={0.5}
                    value={wood.widthMm}
                    onChange={(e) => onUpdateWood({ ...wood, widthMm: Math.max(15, Number(e.target.value) || 32) })}
                    className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-stone-600">สูง (mm)</label>
                  <input
                    type="number"
                    min={15}
                    max={150}
                    step={0.5}
                    value={wood.heightMm}
                    onChange={(e) => onUpdateWood({ ...wood, heightMm: Math.max(15, Number(e.target.value) || 50) })}
                    className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>

              {(wood.shape === 'rounded-rect' || wood.shape === 'rounded-square' || wood.shape === 'coaster-square') && (
                <div>
                  <label className="text-[11px] text-stone-600">ความโค้งมุม: {wood.cornerRadiusMm} mm</label>
                  <input
                    type="range"
                    min={0}
                    max={Math.floor(Math.min(wood.widthMm, wood.heightMm) / 2)}
                    step={0.5}
                    value={wood.cornerRadiusMm}
                    onChange={(e) => onUpdateWood({ ...wood, cornerRadiusMm: Number(e.target.value) })}
                    className="w-full accent-amber-700"
                  />
                </div>
              )}

              <label className="flex items-center gap-2 pt-1 text-xs font-medium text-stone-700">
                <input
                  type="checkbox"
                  checked={(wood.innerCircleDiameterMm ?? 0) > 0}
                  onChange={(e) =>
                    onUpdateWood({
                      ...wood,
                      innerCircleDiameterMm: e.target.checked
                        ? Math.max(30, Math.round(Math.min(wood.widthMm, wood.heightMm) * 0.84))
                        : 0,
                    })
                  }
                  className="h-4 w-4 rounded accent-amber-700"
                />
                มีหลุมวงกลมตรงกลาง (สำหรับที่รองแก้ว)
              </label>

              {(wood.innerCircleDiameterMm ?? 0) > 0 && (
                <div>
                  <div className="flex justify-between text-[11px] text-stone-600">
                    <span>เส้นผ่านศูนย์กลางวงกลมตรงกลาง</span>
                    <span className="font-semibold">{wood.innerCircleDiameterMm} mm</span>
                  </div>
                  <input
                    type="range"
                    min={30}
                    max={Math.max(34, Math.floor(Math.min(wood.widthMm, wood.heightMm) - 4))}
                    step={1}
                    value={wood.innerCircleDiameterMm ?? 74}
                    onChange={(e) => onUpdateWood({ ...wood, innerCircleDiameterMm: Number(e.target.value) })}
                    className="w-full accent-amber-700"
                  />
                </div>
              )}

              <label className="flex items-center gap-2 pt-1 text-xs font-medium text-stone-700">
                <input
                  type="checkbox"
                  checked={wood.showHole}
                  onChange={(e) => onUpdateWood({ ...wood, showHole: e.target.checked })}
                  className="h-4 w-4 rounded accent-amber-700"
                />
                มีรูห่วงพวงกุญแจด้านบน
              </label>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
