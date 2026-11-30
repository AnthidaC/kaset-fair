import {
  ArrowDown,
  ArrowUp,
  ClipboardPlus,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FolderClock,
  Image as ImageIcon,
  Layers,
  Loader2,
  Save,
  Trash2,
} from 'lucide-react';
import { FONT_OPTIONS } from '../data/fonts';
import type { ImageLayer, ImageProcessOptions, Layer, SavedDesignSnapshot } from '../types';

interface RightPanelProps {
  layers: Layer[];
  selectedLayerId: string | null;
  onSelectLayer: (id: string) => void;
  onUpdateLayer: (id: string, patch: Partial<Layer>) => void;
  onUpdateImageProcess: (id: string, patch: Partial<ImageProcessOptions>) => void;
  onMoveLayer: (id: string, dir: 'up' | 'down') => void;
  onDuplicateLayer: (id: string) => void;
  onDeleteLayer: (id: string) => void;
  // Export
  exportName: string;
  onChangeExportName: (name: string) => void;
  includeCutOutline: boolean;
  onToggleCutOutline: (val: boolean) => void;
  exportingType: 'svg' | 'png' | 'mockup' | null;
  onExportSvg: () => void;
  onExportPng: () => void;
  onExportMockup: () => void;
  onSendToOrderQueue: () => void;
  activeOrderQueueNo?: string;
  savingOrderDesign?: boolean;
  onSaveDesignToActiveOrder?: () => void;
  // Recent saved snapshots
  savedDesigns: SavedDesignSnapshot[];
  onSaveDesignSnapshot: () => void;
  onLoadDesignSnapshot: (snapshot: SavedDesignSnapshot) => void;
  onDeleteDesignSnapshot: (id: string) => void;
}

export function RightPanel({
  layers,
  selectedLayerId,
  onSelectLayer,
  onUpdateLayer,
  onUpdateImageProcess,
  onMoveLayer,
  onDuplicateLayer,
  onDeleteLayer,
  exportName,
  onChangeExportName,
  includeCutOutline,
  onToggleCutOutline,
  exportingType,
  onExportSvg,
  onExportPng,
  onExportMockup,
  onSendToOrderQueue,
  activeOrderQueueNo,
  savingOrderDesign,
  onSaveDesignToActiveOrder,
  savedDesigns,
  onSaveDesignSnapshot,
  onLoadDesignSnapshot,
  onDeleteDesignSnapshot,
}: RightPanelProps) {
  const selected = layers.find((l) => l.id === selectedLayerId) ?? null;

  return (
    <aside className="flex w-full shrink-0 flex-col border-t border-stone-200 bg-white lg:w-88 lg:border-l lg:border-t-0">
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {/* Selected Layer Properties */}
        {selected && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold text-amber-950">ปรับแต่ง: {selected.name}</span>
              <span className="text-[10px] text-amber-700">
                {selected.xMm.toFixed(1)}, {selected.yMm.toFixed(1)} mm
              </span>
            </div>

            {selected.type === 'text' && (
              <div className="space-y-2.5 text-xs">
                <input
                  type="text"
                  value={selected.text}
                  onChange={(e) => onUpdateLayer(selected.id, { text: e.target.value })}
                  className="w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-amber-600"
                />
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-stone-600">ฟอนต์</label>
                    <select
                      value={selected.fontFamily}
                      onChange={(e) => onUpdateLayer(selected.id, { fontFamily: e.target.value })}
                      className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2 py-1 text-[11px]"
                    >
                      {FONT_OPTIONS.map((f) => (
                        <option key={f.id} value={f.fontFamily}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] text-stone-600">ขนาด ({selected.fontSizeMm.toFixed(1)} mm)</label>
                    <input
                      type="range"
                      min={2.5}
                      max={20}
                      step={0.5}
                      value={selected.fontSizeMm}
                      onChange={(e) => onUpdateLayer(selected.id, { fontSizeMm: Number(e.target.value) })}
                      className="mt-1.5 w-full accent-amber-700"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-[11px] text-stone-600">
                    <span>ดัดโค้งข้อความ</span>
                    <span>{selected.arc === 0 ? 'ตรง' : `${selected.arc > 0 ? 'โค้งหงาย' : 'โค้งคว่ำ'} ${Math.abs(selected.arc)}%`}</span>
                  </div>
                  <input
                    type="range"
                    min={-80}
                    max={80}
                    step={2}
                    value={selected.arc}
                    onChange={(e) => onUpdateLayer(selected.id, { arc: Number(e.target.value) })}
                    className="w-full accent-amber-700"
                  />
                </div>

                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-[11px] font-medium text-stone-700">
                    <input
                      type="checkbox"
                      checked={selected.bold}
                      onChange={(e) => onUpdateLayer(selected.id, { bold: e.target.checked })}
                      className="h-3.5 w-3.5 accent-amber-700"
                    />
                    ตัวหนา
                  </label>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-stone-600">ระยะห่าง:</span>
                    <input
                      type="range"
                      min={-0.5}
                      max={3}
                      step={0.1}
                      value={selected.letterSpacingMm}
                      onChange={(e) => onUpdateLayer(selected.id, { letterSpacingMm: Number(e.target.value) })}
                      className="w-20 accent-amber-700"
                    />
                  </div>
                </div>
              </div>
            )}

            {selected.type === 'image' && <ImageLayerControls layer={selected} onChange={onUpdateImageProcess} />}

            {selected.type === 'sticker' && (
              <div className="space-y-2 text-xs">
                <div>
                  <label className="text-[11px] text-stone-600">ขนาดไอคอน ({selected.widthMm.toFixed(1)} mm)</label>
                  <input
                    type="range"
                    min={3}
                    max={30}
                    step={0.5}
                    value={selected.widthMm}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      onUpdateLayer(selected.id, { widthMm: val, heightMm: val });
                    }}
                    className="w-full accent-amber-700"
                  />
                </div>
              </div>
            )}

            <div className="mt-2.5">
              <div className="flex justify-between text-[11px] text-stone-600">
                <span>หมุนองศา</span>
                <span>{selected.rotationDeg}°</span>
              </div>
              <input
                type="range"
                min={-180}
                max={180}
                value={selected.rotationDeg}
                onChange={(e) => onUpdateLayer(selected.id, { rotationDeg: Number(e.target.value) })}
                className="w-full accent-amber-700"
              />
            </div>
          </div>
        )}

        {/* Layer List */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <h2 className="flex items-center gap-1.5 text-xs font-bold text-stone-800">
              <Layers className="h-3.5 w-3.5 text-stone-500" />
              เลเยอร์บนพวงกุญแจ ({layers.length})
            </h2>
          </div>
          {layers.length === 0 ? (
            <p className="rounded-xl border border-dashed border-stone-200 py-4 text-center text-xs text-stone-400">
              ยังไม่มีองค์ประกอบ เพิ่มรูป ลายเซ็น หรือข้อความทางซ้าย
            </p>
          ) : (
            <div className="space-y-1">
              {[...layers].reverse().map((layer) => {
                const isSel = layer.id === selectedLayerId;
                return (
                  <div
                    key={layer.id}
                    onClick={() => onSelectLayer(layer.id)}
                    className={`flex cursor-pointer items-center justify-between gap-1 rounded-xl border px-2.5 py-1.5 text-xs transition ${
                      isSel
                        ? 'border-amber-500 bg-amber-50/70 font-semibold text-amber-950'
                        : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                    }`}
                  >
                    <span className="truncate">{layer.name}</span>
                    <div className="flex shrink-0 items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => onUpdateLayer(layer.id, { visible: !layer.visible })}
                        className="rounded p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                        title="ซ่อน/แสดง"
                      >
                        {layer.visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => onMoveLayer(layer.id, 'up')}
                        className="rounded p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                        title="เลื่อนขึ้นบน"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onMoveLayer(layer.id, 'down')}
                        className="rounded p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                        title="เลื่อนลงล่าง"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDuplicateLayer(layer.id)}
                        className="rounded p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                        title="ทำสำเนา"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteLayer(layer.id)}
                        className="rounded p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                        title="ลบ"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* LightBurn Export Section */}
        <div className="rounded-2xl border border-stone-200 bg-stone-50 p-3.5">
          <h2 className="text-xs font-bold text-stone-900">ส่งออกไฟล์เข้าโปรแกรมเลเซอร์ (LightBurn)</h2>
          <div className="mt-2">
            <label className="text-[11px] font-medium text-stone-600">ชื่อไฟล์ลูกค้า</label>
            <input
              type="text"
              value={exportName}
              onChange={(e) => onChangeExportName(e.target.value)}
              placeholder="keychain-design"
              className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-amber-600"
            />
          </div>

          <label className="mt-2.5 flex items-start gap-2 text-[11px] text-stone-700">
            <input
              type="checkbox"
              checked={includeCutOutline}
              onChange={(e) => onToggleCutOutline(e.target.checked)}
              className="mt-0.5 h-3.5 w-3.5 accent-amber-700"
            />
            <span>รวมเส้นกรอบแผ่นไม้ + รูห่วง (Layer สีแดง C02 สำหรับจัดตำแหน่งใน LightBurn)</span>
          </label>

          <div className="mt-3 space-y-2">
            <button
              type="button"
              disabled={Boolean(exportingType) || layers.length === 0}
              onClick={onExportSvg}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-700 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-amber-800 disabled:opacity-50"
            >
              {exportingType === 'svg' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileCode2 className="h-4 w-4" />
              )}
              ส่งออก SVG (Vector สำหรับ LightBurn)
            </button>

            <button
              type="button"
              disabled={Boolean(exportingType) || layers.length === 0}
              onClick={onExportPng}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-stone-300 bg-white py-2 text-xs font-semibold text-stone-800 transition hover:bg-stone-100 disabled:opacity-50"
            >
              {exportingType === 'png' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              ส่งออก PNG ขาว-ดำ (600 DPI ขนาดจริง)
            </button>

            <button
              type="button"
              disabled={Boolean(exportingType)}
              onClick={onExportMockup}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-amber-200 bg-amber-50 py-2 text-xs font-semibold text-amber-900 transition hover:bg-amber-100 disabled:opacity-50"
            >
              <ImageIcon className="h-4 w-4" />
              บันทึกรูปพรีวิวไม้ (ส่งให้ลูกค้าดู)
            </button>

            {activeOrderQueueNo && onSaveDesignToActiveOrder ? (
              <button
                type="button"
                disabled={Boolean(savingOrderDesign) || layers.length === 0}
                onClick={onSaveDesignToActiveOrder}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-800 disabled:opacity-50"
              >
                {savingOrderDesign ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                บันทึกแบบลงคิว {activeOrderQueueNo}
              </button>
            ) : (
              <button
                type="button"
                onClick={onSendToOrderQueue}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 py-2 text-xs font-bold text-emerald-900 transition hover:bg-emerald-100"
              >
                <ClipboardPlus className="h-4 w-4" />
                ส่งเข้าคิวออเดอร์ (จดรายการ)
              </button>
            )}
          </div>
        </div>

        {/* Saved Recent Designs */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-bold text-stone-800">
              <FolderClock className="h-3.5 w-3.5 text-stone-500" />
              แบบที่บันทึกไว้ ({savedDesigns.length})
            </h3>
            <button
              type="button"
              onClick={onSaveDesignSnapshot}
              className="flex items-center gap-1 rounded-lg bg-stone-100 px-2 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-200"
            >
              <Save className="h-3 w-3" />
              บันทึกแบบปัจจุบัน
            </button>
          </div>

          {savedDesigns.length > 0 && (
            <div className="grid grid-cols-3 gap-1.5">
              {savedDesigns.map((snap) => (
                <div
                  key={snap.id}
                  onClick={() => onLoadDesignSnapshot(snap)}
                  className="group relative cursor-pointer overflow-hidden rounded-xl border border-stone-200 bg-stone-50 p-1 hover:border-amber-500"
                >
                  <img
                    src={snap.thumbnailDataUrl}
                    alt={snap.title}
                    className="h-16 w-full rounded-lg object-contain"
                  />
                  <div className="mt-0.5 truncate px-0.5 text-center text-[10px] font-medium text-stone-700">
                    {snap.title}
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteDesignSnapshot(snap.id);
                    }}
                    className="absolute right-1 top-1 hidden rounded bg-white/90 p-0.5 text-rose-600 shadow group-hover:block"
                    title="ลบแบบ"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}

function ImageLayerControls({
  layer,
  onChange,
}: {
  layer: ImageLayer;
  onChange: (id: string, patch: Partial<ImageProcessOptions>) => void;
}) {
  const opts = layer.processOptions;
  return (
    <div className="space-y-2 text-xs">
      <div>
        <label className="text-[11px] font-medium text-stone-600">โหมดแปลงขาว-ดำ</label>
        <select
          value={opts.mode}
          onChange={(e) => onChange(layer.id, { mode: e.target.value as ImageProcessOptions['mode'] })}
          className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2 py-1 text-[11px]"
        >
          <option value="threshold">ลายเส้นการ์ตูน / โลโก้ (Threshold)</option>
          <option value="signature">ลายเซ็น / ลายมือบนกระดาษ (ตัดเงากระดาษ)</option>
          <option value="sketch">สเก็ตช์ออฟไลน์ (ดึงขอบภาพถ่าย)</option>
          <option value="stamp">ตรายางขาว-ดำเข้ม</option>
        </select>
      </div>

      {opts.mode === 'signature' ? (
        <div>
          <div className="flex justify-between text-[11px] text-stone-600">
            <span>ความไวตัดพื้นกระดาษ</span>
            <span>{opts.signatureSensitivity}</span>
          </div>
          <input
            type="range"
            min={5}
            max={40}
            value={opts.signatureSensitivity}
            onChange={(e) => onChange(layer.id, { signatureSensitivity: Number(e.target.value) })}
            className="w-full accent-amber-700"
          />
        </div>
      ) : (
        <div>
          <div className="flex justify-between text-[11px] text-stone-600">
            <span>ความเข้มเส้น (Threshold)</span>
            <span>{opts.threshold}</span>
          </div>
          <input
            type="range"
            min={50}
            max={235}
            value={opts.threshold}
            onChange={(e) => onChange(layer.id, { threshold: Number(e.target.value) })}
            className="w-full accent-amber-700"
          />
        </div>
      )}

      <div>
        <div className="flex justify-between text-[11px] text-stone-600">
          <span>ความหนาเส้นเลเซอร์</span>
          <span>{opts.lineWeight > 0 ? `+${opts.lineWeight}` : opts.lineWeight}</span>
        </div>
        <input
          type="range"
          min={-2}
          max={3}
          step={1}
          value={opts.lineWeight}
          onChange={(e) => onChange(layer.id, { lineWeight: Number(e.target.value) })}
          className="w-full accent-amber-700"
        />
      </div>

      <div className="flex flex-wrap gap-3 pt-0.5">
        <label className="flex items-center gap-1 text-[11px] text-stone-700">
          <input
            type="checkbox"
            checked={opts.despeckle}
            onChange={(e) => onChange(layer.id, { despeckle: e.target.checked })}
            className="h-3.5 w-3.5 accent-amber-700"
          />
          ลบจุดฝุ่น
        </label>
        <label className="flex items-center gap-1 text-[11px] text-stone-700">
          <input
            type="checkbox"
            checked={opts.autoTrim}
            onChange={(e) => onChange(layer.id, { autoTrim: e.target.checked })}
            className="h-3.5 w-3.5 accent-amber-700"
          />
          ตัดขอบขาว
        </label>
        <label className="flex items-center gap-1 text-[11px] text-stone-700">
          <input
            type="checkbox"
            checked={opts.invert}
            onChange={(e) => onChange(layer.id, { invert: e.target.checked })}
            className="h-3.5 w-3.5 accent-amber-700"
          />
          กลับขาว-ดำ
        </label>
      </div>
    </div>
  );
}
