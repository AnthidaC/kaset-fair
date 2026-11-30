import { ClipboardList, Crosshair, ExternalLink, Eye, Flame, LayoutGrid, MonitorPlay, PenTool, Settings2, SlidersHorizontal, Sparkles, Stamp, Store } from 'lucide-react';
import type { PublicSettings, ViewMode } from '../types';
import { withUrlBase } from '../utils/urlBase';

export type AppPage = 'studio' | 'orders' | 'banners' | 'store-settings' | 'back-logo' | 'jig';

interface HeaderProps {
  activePage: AppPage;
  onChangePage: (page: AppPage) => void;
  pendingOrdersCount: number;
  viewMode: ViewMode;
  onChangeViewMode: (mode: ViewMode) => void;
  onOpenCustomerPreview: () => void;
  onOpenSettings: () => void;
  settings: PublicSettings | null;
}

export function Header({
  activePage,
  onChangePage,
  pendingOrdersCount,
  viewMode,
  onChangeViewMode,
  onOpenCustomerPreview,
  onOpenSettings,
  settings,
}: HeaderProps) {
  const aiReady = settings
    ? settings.provider === 'hf-kontext' || settings.provider === 'local-onnx'
      ? true
      : settings.provider === 'fal-kontext'
        ? settings.hasFalKey
        : settings.provider === 'gemini'
          ? settings.hasGeminiKey
          : settings.hasOpenAiKey
    : false;

  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-white px-4 py-2.5 shadow-xs">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-700 text-amber-50 shadow-xs">
            <Flame className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-bold leading-tight text-stone-900">WoodLaser Studio</h1>
            <p className="text-[11px] text-stone-500">
              ออกแบบพวงกุญแจไม้เลเซอร์ • จดคิว Google Sheets • แบนเนอร์ร้าน
            </p>
          </div>
        </div>

        {/* Top Page Switcher */}
        <div className="flex items-center rounded-xl border border-stone-200 bg-stone-100 p-1">
          <button
            type="button"
            onClick={() => onChangePage('studio')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              activePage === 'studio'
                ? 'bg-amber-700 text-white shadow-xs'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            <PenTool className="h-3.5 w-3.5" />
            ออกแบบพวงกุญแจ
          </button>
          <button
            type="button"
            onClick={() => onChangePage('orders')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              activePage === 'orders'
                ? 'bg-amber-700 text-white shadow-xs'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            <ClipboardList className="h-3.5 w-3.5" />
            จดออเดอร์
            {pendingOrdersCount > 0 && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                  activePage === 'orders' ? 'bg-white text-amber-900' : 'bg-amber-600 text-white'
                }`}
              >
                {pendingOrdersCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => onChangePage('banners')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              activePage === 'banners'
                ? 'bg-amber-700 text-white shadow-xs'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            แบนเนอร์โปรโมทร้าน
          </button>
          <button
            type="button"
            onClick={() => onChangePage('store-settings')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              activePage === 'store-settings'
                ? 'bg-amber-700 text-white shadow-xs'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            ตั้งค่าร้าน & สต็อก
          </button>
          <button
            type="button"
            onClick={() => onChangePage('back-logo')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              activePage === 'back-logo'
                ? 'bg-amber-700 text-white shadow-xs'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            <Stamp className="h-3.5 w-3.5" />
            โลโก้ด้านหลัง (NFC)
          </button>
          <button
            type="button"
            onClick={() => onChangePage('jig')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              activePage === 'jig'
                ? 'bg-stone-900 text-amber-300 shadow-xs'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            <Crosshair className="h-3.5 w-3.5" />
            ยิงเลเซอร์ (Jig)
          </button>
        </div>
      </div>

      {/* Studio View Mode Switch */}
      {activePage === 'studio' && (
        <div className="flex items-center rounded-xl bg-stone-100 p-1">
          <button
            type="button"
            onClick={() => onChangeViewMode('wood')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              viewMode === 'wood'
                ? 'bg-white text-amber-900 shadow-xs'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            พรีวิวไม้จริง
          </button>
          <button
            type="button"
            onClick={() => onChangeViewMode('laser')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              viewMode === 'laser'
                ? 'bg-white text-stone-900 shadow-xs'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            โหมดไฟล์เลเซอร์ (ขาว-ดำ)
          </button>
        </div>
      )}

      {/* Actions */}
      <div className="flex items-center gap-2">
        <a
          href={withUrlBase('/shop')}
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 transition hover:bg-emerald-100"
          title="เปิดหน้าจอลูกค้า (/shop) สำหรับแท็บเล็ตหรือมือถือหน้าร้าน"
        >
          <Store className="h-3.5 w-3.5" />
          หน้าลูกค้า (/shop)
          <ExternalLink className="h-3 w-3 opacity-70" />
        </a>
        {activePage === 'studio' && (
          <button
            type="button"
            onClick={onOpenCustomerPreview}
            className="flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 transition hover:bg-amber-100"
          >
            <MonitorPlay className="h-4 w-4" />
            โหมดโชว์ลูกค้า
          </button>
        )}
        <button
          type="button"
          onClick={onOpenSettings}
          className="flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 transition hover:bg-stone-50"
        >
          <Settings2 className="h-4 w-4" />
          ตั้งค่า AI API
          <span
            className={`inline-block h-2 w-2 rounded-full ${aiReady ? 'bg-emerald-500' : 'bg-amber-400'}`}
            title={aiReady ? 'ตั้งค่าคีย์ AI พร้อมใช้งานแล้ว' : 'ยังไม่ได้ใส่คีย์ AI (ใช้โหมดออฟไลน์ได้)'}
          />
        </button>
      </div>
    </header>
  );
}
