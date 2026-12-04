import { BarChart3, ClipboardList, Crosshair, ExternalLink, Eye, Flame, LayoutGrid, LogOut, MonitorPlay, PenTool, Settings2, SlidersHorizontal, Sparkles, Stamp, Store, Tv, User } from 'lucide-react';
import type { AuthUserInfo, FeatureFlags, PublicSettings, UserRole, ViewMode } from '../types';
import { withUrlBase } from '../utils/urlBase';

export type AppPage = 'studio' | 'orders' | 'banners' | 'store-settings' | 'back-logo' | 'jig' | 'reports';

const ROLE_SHORT: Record<UserRole, string> = {
  owner: 'เจ้าของร้าน',
  staff: 'พนักงาน',
  operator: 'ช่างเลเซอร์',
};

export function getAllowedPagesForRole(role?: UserRole, featureFlags?: FeatureFlags): AppPage[] {
  let pages: AppPage[];
  if (role === 'operator') pages = ['orders', 'back-logo', 'jig'];
  else if (role === 'staff') pages = ['studio', 'orders', 'banners', 'back-logo', 'jig', 'reports'];
  else pages = ['studio', 'orders', 'banners', 'store-settings', 'back-logo', 'jig', 'reports'];

  if (featureFlags) {
    pages = pages.filter((p) => {
      if (p === 'banners' && !featureFlags.bannerStudio) return false;
      if (p === 'back-logo' && !featureFlags.backLogo) return false;
      if (p === 'jig' && !featureFlags.laserJig) return false;
      return true;
    });
  }
  return pages;
}

interface HeaderProps {
  activePage: AppPage;
  onChangePage: (page: AppPage) => void;
  pendingOrdersCount: number;
  viewMode: ViewMode;
  onChangeViewMode: (mode: ViewMode) => void;
  onOpenCustomerPreview: () => void;
  onOpenSettings: () => void;
  settings: PublicSettings | null;
  currentUser?: AuthUserInfo | null;
  onLogout?: () => void;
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
  currentUser,
  onLogout,
}: HeaderProps) {
  const allowedPages = getAllowedPagesForRole(currentUser?.role, settings?.featureFlags);
  const canUsePage = (p: AppPage) => allowedPages.includes(p);
  const isOwner = !currentUser || currentUser.role === 'owner';
  const showSettingsBtn =
    isOwner &&
    (!settings?.featureFlags || settings.featureFlags.aiLineArt || settings.featureFlags.googleSheetsSync);
  const branding = settings?.branding;
  const brandTitle = branding?.appTitle || 'WoodLaser Studio';
  const primaryColor = branding?.primaryColor || '#b45309';
  const packageBadge = settings?.packageEdition ? settings.packageEdition.toUpperCase() : null;
  const aiReady = settings
    ? settings.provider === 'hf-kontext'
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
          {branding?.logoDataUrl ? (
            <img
              src={branding.logoDataUrl}
              alt={brandTitle}
              className="h-9 w-9 rounded-xl object-cover shadow-xs"
            />
          ) : (
            <div
              className="flex h-9 w-9 items-center justify-center rounded-xl text-amber-50 shadow-xs"
              style={{ backgroundColor: primaryColor }}
            >
              <Flame className="h-5 w-5" />
            </div>
          )}
          <div>
            <div className="flex items-center gap-1.5">
              <h1 className="text-base font-bold leading-tight text-stone-900">{brandTitle}</h1>
              {packageBadge && (
                <span className="rounded-md bg-stone-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-stone-600">
                  {packageBadge}
                </span>
              )}
            </div>
            <p className="text-[11px] text-stone-500">
              {branding?.footerText || 'ออกแบบพวงกุญแจไม้เลเซอร์ • จดคิว • จัดการสต็อก'}
            </p>
          </div>
        </div>

        {/* Top Page Switcher */}
        <div className="flex items-center rounded-xl border border-stone-200 bg-stone-100 p-1">
          {canUsePage('studio') && (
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
          )}
          {canUsePage('orders') && (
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
          )}
          {canUsePage('banners') && (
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
          )}
          {canUsePage('store-settings') && (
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
          )}
          {canUsePage('back-logo') && (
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
          )}
          {canUsePage('jig') && (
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
          )}
          {canUsePage('reports') && (
            <button
              type="button"
              onClick={() => onChangePage('reports')}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activePage === 'reports'
                  ? 'bg-amber-700 text-white shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              รายงาน & บัญชี
            </button>
          )}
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
        <a
          href={withUrlBase('/display')}
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-1.5 rounded-xl border border-stone-300 bg-stone-50 px-2.5 py-1.5 text-xs font-semibold text-stone-800 transition hover:bg-stone-100"
          title="เปิดจอแสดงคิวหน้าร้าน (/display) สำหรับขึ้นจอทีวีหรือมอนิเตอร์"
        >
          <Tv className="h-3.5 w-3.5" />
          จอคิว (/display)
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
        {showSettingsBtn && (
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
        )}
        {currentUser && (
          <div className="flex items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs">
            <User className="h-3.5 w-3.5 text-amber-700" />
            <span className="font-semibold text-stone-800">{currentUser.displayName}</span>
            <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
              {ROLE_SHORT[currentUser.role]}
            </span>
            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="ml-1 inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-[11px] font-medium text-stone-500 hover:bg-rose-50 hover:text-rose-700"
                title="ออกจากระบบ"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
