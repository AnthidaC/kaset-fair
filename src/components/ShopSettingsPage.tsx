import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Cloud,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FolderTree,
  Globe,
  HardDrive,
  Infinity as InfinityIcon,
  Layers,
  Loader2,
  MessageCircle,
  Minus,
  Package,
  Palette,
  Percent,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  Sparkles,
  Store,
  Tag,
  Trash2,
  Truck,
  Upload,
  Wallet,
  Wifi,
} from 'lucide-react';
import { WOOD_TONES } from '../data/woodPresets';
import type {
  AuthUserInfo,
  BlankBaseShape,
  BlankCatalogItem,
  FeatureFlags,
  PackageEdition,
  PublicSettings,
  ShopAddonItem,
  StorageStatusResponse,
  VolumeDiscountTier,
  WoodToneId,
} from '../types';
import { fileToDataUrl, resizeImageForUpload } from '../utils/imageProcessing';
import { buildPromptPayPayload, formatPromptPayIdDisplay } from '../utils/promptPay';
import { withUrlBase } from '../utils/urlBase';
import { UserManagementPanel } from './UserManagementPanel';

interface ShopSettingsPageProps {
  settings: PublicSettings | null;
  onSettingsSaved: (next: PublicSettings) => void;
  onShowToast: (msg: string) => void;
  onOpenAiModal: () => void;
  onOpenSheetSetup?: () => void;
  currentUser?: AuthUserInfo | null;
  onRefreshAuth?: () => Promise<void>;
}

const BUILT_IN_SHAPE_IDS = new Set([
  'rounded-rect',
  'rect-medium',
  'oval',
  'rounded-square',
  'circle',
  'heart',
  'coaster-round',
  'coaster-square',
]);

const FEATURE_FLAG_LABELS: Array<{ key: keyof FeatureFlags; label: string }> = [
  { key: 'aiLineArt', label: 'แปลงภาพ AI (aiLineArt)' },
  { key: 'nfcAddon', label: 'แท็ก NFC (nfcAddon)' },
  { key: 'backLogo', label: 'โลโก้ด้านหลัง (backLogo)' },
  { key: 'laserJig', label: 'จิ๊กเลเซอร์ (laserJig)' },
  { key: 'googleSheetsSync', label: 'ซิงค์ Sheets/Drive' },
  { key: 'bannerStudio', label: 'สตูดิโอแบนเนอร์' },
  { key: 'customAddons', label: 'อุปกรณ์เสริม (Add-ons)' },
  { key: 'whiteLabel', label: 'White-Label แบรนด์' },
  { key: 's3Storage', label: 'S3 / Cloudflare R2' },
  { key: 'shipping', label: 'จัดส่งพัสดุ (Shipping)' },
];

const SHAPE_HINTS: Record<string, string> = {
  'rounded-rect': 'ช่องจิ๊ก k1 (3×5 ซม.)',
  'rect-medium': 'ช่องจิ๊ก k2 (2.85×4.3 ซม.)',
  oval: 'ทรงโค้งเรียบหรู',
  'rounded-square': 'หน้ากว้าง ใส่รูปคู่สวย',
  circle: 'ช่องจิ๊ก k3 (4×4 ซม.)',
  heart: 'ของขวัญ/คู่รัก',
  'coaster-round': 'ช่องจิ๊ก ci (Ø 9 ซม.)',
  'coaster-square': 'ช่องจิ๊ก sq (9×9 ซม.)',
};

export function ShopSettingsPage({
  settings,
  onSettingsSaved,
  onShowToast,
  onOpenAiModal,
  onOpenSheetSetup,
  currentUser,
  onRefreshAuth,
}: ShopSettingsPageProps) {
  const [form, setForm] = useState<PublicSettings | null>(settings);
  const [lanUrls, setLanUrls] = useState<string[]>([]);
  const [storageStatus, setStorageStatus] = useState<StorageStatusResponse | null>(null);
  const [saving, setSaving] = useState(false);
  const [cloudBusy, setCloudBusy] = useState<'push' | 'pull' | null>(null);
  const [dirty, setDirty] = useState(false);
  const [testingDrive, setTestingDrive] = useState(false);
  const [driveTestFeedback, setDriveTestFeedback] = useState<{
    ok: boolean;
    message: string;
    folderUrl?: string;
  } | null>(null);
  const [promptPayPreviewQr, setPromptPayPreviewQr] = useState<string>('');
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const promptPayQrInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (settings && !dirty) {
      setForm(settings);
    }
  }, [settings, dirty]);

  useEffect(() => {
    if (!form) return;
    if (form.promptPayCustomQrDataUrl) {
      setPromptPayPreviewQr(form.promptPayCustomQrDataUrl);
      return;
    }
    const payload = buildPromptPayPayload(form.promptPayId, 150);
    if (!payload) {
      setPromptPayPreviewQr('');
      return;
    }
    QRCode.toDataURL(payload, { width: 220, margin: 1 })
      .then((url) => setPromptPayPreviewQr(url))
      .catch(() => setPromptPayPreviewQr(''));
  }, [form?.promptPayCustomQrDataUrl, form?.promptPayId]);

  useEffect(() => {
    fetch(withUrlBase('/api/public/catalog'))
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.lanUrls) setLanUrls(data.lanUrls);
      })
      .catch(() => {});
    fetch(withUrlBase('/api/storage/status'))
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.dataDir) setStorageStatus(data as StorageStatusResponse);
      })
      .catch(() => {});
  }, []);

  if (!form) {
    return (
      <div className="flex flex-1 items-center justify-center p-12 text-stone-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-amber-700" />
        กำลังโหลดการตั้งค่าร้าน & สต็อก...
      </div>
    );
  }

  const updateField = <K extends keyof PublicSettings>(key: K, value: PublicSettings[K]) => {
    setDirty(true);
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const updateBlankItem = (id: BlankCatalogItem['id'], patch: Partial<BlankCatalogItem>) => {
    setDirty(true);
    setForm((prev) =>
      prev
        ? {
            ...prev,
            blankCatalog: prev.blankCatalog.map((b) => (b.id === id ? { ...b, ...patch } : b)),
          }
        : prev,
    );
  };

  const handleSaveAll = async () => {
    setSaving(true);
    try {
      const res = await fetch(withUrlBase('/api/settings'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shopName: form.shopName,
          shopTagline: form.shopTagline,
          boothInfo: form.boothInfo,
          lineId: form.lineId,
          lineAddUrl: form.lineAddUrl,
          publicBaseUrl: form.publicBaseUrl,
          driveRootFolderId: form.driveRootFolderId,
          driveRootFolderName: form.driveRootFolderName,
          keychainLabel: form.keychainLabel,
          coasterLabel: form.coasterLabel,
          enableKeychains: form.enableKeychains,
          enableCoasters: form.enableCoasters,
          enableNfc: form.enableNfc,
          keychainPrice: form.keychainPrice,
          nfcAddonPrice: form.nfcAddonPrice,
          coasterPrice: form.coasterPrice,
          keychainCost: form.keychainCost,
          nfcChipCost: form.nfcChipCost,
          coasterCost: form.coasterCost,
          nfcStock: form.nfcStock,
          enableCustomerAi: form.enableCustomerAi,
          saveFilesToDrive: form.saveFilesToDrive,
          enableShipping: form.enableShipping,
          shippingFee: form.shippingFee,
          promptPayId: form.promptPayId,
          promptPayName: form.promptPayName,
          promptPayCustomQrDataUrl: form.promptPayCustomQrDataUrl,
          defaultUnitPrice: form.keychainPrice + (form.enableNfc ? form.nfcAddonPrice : 0),
          defaultUnitCost: form.keychainCost + (form.enableNfc ? form.nfcChipCost : 0),
          blankCatalog: form.blankCatalog,
          packageEdition: form.packageEdition,
          featureFlagOverrides: form.featureFlagOverrides,
          customAddons: form.customAddons,
          volumeDiscounts: form.volumeDiscounts,
          branding: form.branding,
        }),
      });
      const data = (await res.json()) as { settings?: PublicSettings; cloudSynced?: boolean; error?: string };
      if (!res.ok || !data.settings) throw new Error(data?.error || 'บันทึกไม่สำเร็จ');
      setDirty(false);
      setForm(data.settings);
      onSettingsSaved(data.settings);
      onShowToast(
        data.cloudSynced
          ? 'บันทึกถาวรในเครื่อง + ซิงค์ขึ้น Google Sheet เรียบร้อยแล้ว'
          : 'บันทึกตั้งค่าร้าน, Drive และสต็อกถาวรในเครื่องเรียบร้อยแล้ว',
      );
    } catch (error) {
      onShowToast(error instanceof Error ? error.message : 'เกิดข้อผิดพลาดในการบันทึก');
    } finally {
      setSaving(false);
    }
  };

  const handleTestDriveUpload = async () => {
    if (!form) return;
    setTestingDrive(true);
    setDriveTestFeedback(null);
    try {
      const res = await fetch(withUrlBase('/api/orders/test-drive'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          webhookUrl: form.sheetWebhookUrl,
          driveRootFolderId: form.driveRootFolderId,
          driveRootFolderName: form.driveRootFolderName,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        error?: string;
        folderUrl?: string;
      };
      if (!res.ok || !data.ok) {
        setDriveTestFeedback({
          ok: false,
          message: data.message || data.error || 'ทดสอบอัปโหลดขึ้น Google Drive ไม่สำเร็จ',
        });
        return;
      }
      setDriveTestFeedback({
        ok: true,
        message: data.message || 'ทดสอบอัปโหลดขึ้น Google Drive สำเร็จ!',
        folderUrl: data.folderUrl,
      });
    } catch (err) {
      setDriveTestFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'เชื่อมต่อ Google Drive ไม่สำเร็จ',
      });
    } finally {
      setTestingDrive(false);
    }
  };

  const handleExportSettingsJson = async (includeSecrets = false) => {
    let portable: Record<string, unknown> = {
      exportedAt: new Date().toISOString(),
      shopName: form.shopName,
      shopTagline: form.shopTagline,
      boothInfo: form.boothInfo,
      lineId: form.lineId,
      lineAddUrl: form.lineAddUrl,
      publicBaseUrl: form.publicBaseUrl,
      driveRootFolderId: form.driveRootFolderId,
      driveRootFolderName: form.driveRootFolderName,
      keychainLabel: form.keychainLabel,
      coasterLabel: form.coasterLabel,
      enableKeychains: form.enableKeychains,
      enableCoasters: form.enableCoasters,
      enableNfc: form.enableNfc,
      keychainPrice: form.keychainPrice,
      nfcAddonPrice: form.nfcAddonPrice,
      coasterPrice: form.coasterPrice,
      keychainCost: form.keychainCost,
      nfcChipCost: form.nfcChipCost,
      coasterCost: form.coasterCost,
      nfcStock: form.nfcStock,
      enableCustomerAi: form.enableCustomerAi,
      saveFilesToDrive: form.saveFilesToDrive,
      enableShipping: form.enableShipping,
      shippingFee: form.shippingFee,
      promptPayId: form.promptPayId,
      promptPayName: form.promptPayName,
      promptPayCustomQrDataUrl: form.promptPayCustomQrDataUrl,
      defaultUnitPrice: form.defaultUnitPrice,
      defaultUnitCost: form.defaultUnitCost,
      blankCatalog: form.blankCatalog,
    };
    try {
      const endpoint = includeSecrets ? '/api/settings/export?includeSecrets=1' : '/api/settings/export';
      const res = await fetch(withUrlBase(endpoint), { credentials: 'same-origin' });
      if (res.ok) {
        portable = (await res.json()) as Record<string, unknown>;
      }
    } catch {
      // fallback to local form snapshot if server export fails
    }
    const blob = new Blob([JSON.stringify(portable, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = includeSecrets ? 'woodlaser-settings-full-secrets.json' : 'woodlaser-settings-backup.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onShowToast(
      includeSecrets
        ? 'ส่งออกไฟล์สำรองรวม API Keys แล้ว (โปรดเก็บรักษาไฟล์นี้อย่างปลอดภัย)'
        : 'ส่งออกไฟล์สำรองตั้งค่าร้าน (.json • ไม่รวม API Keys) เรียบร้อยแล้ว',
    );
  };

  const handleImportSettingsJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSaving(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      delete parsed.clearGeminiKey;
      delete parsed.clearOpenAiKey;
      delete parsed.clearHfToken;
      delete parsed.clearFalKey;
      const preserveIfBlankKeys = [
        'geminiApiKey',
        'openaiApiKey',
        'hfApiToken',
        'falApiKey',
        'sheetWebhookUrl',
        'sheetViewUrl',
      ];
      for (const key of preserveIfBlankKeys) {
        const val = parsed[key];
        if (typeof val === 'string' && !val.trim()) {
          delete parsed[key];
        }
      }
      const res = await fetch(withUrlBase('/api/settings'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed),
      });
      const data = (await res.json()) as { settings?: PublicSettings; error?: string };
      if (!res.ok || !data.settings) throw new Error(data?.error || 'ไฟล์ตั้งค่าไม่ถูกต้อง');
      setDirty(false);
      setForm(data.settings);
      onSettingsSaved(data.settings);
      onShowToast('นำเข้าไฟล์ตั้งค่าร้านและบันทึกถาวรเรียบร้อยแล้ว');
    } catch (error) {
      onShowToast(error instanceof Error ? error.message : 'นำเข้าไฟล์ตั้งค่าไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  const handlePushToSheet = async () => {
    setCloudBusy('push');
    try {
      const res = await fetch(withUrlBase('/api/settings/push-sheet'), { method: 'POST' });
      const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
      if (!res.ok) throw new Error(data?.error || 'ซิงค์ตั้งค่าขึ้น Sheet ไม่สำเร็จ');
      onShowToast(data.message || 'ซิงค์การตั้งค่าขึ้น Google Sheet แล้ว');
    } catch (error) {
      onShowToast(error instanceof Error ? error.message : 'ซิงค์ขึ้น Sheet ไม่สำเร็จ');
    } finally {
      setCloudBusy(null);
    }
  };

  const handlePullFromSheet = async () => {
    setCloudBusy('pull');
    try {
      const res = await fetch(withUrlBase('/api/settings/pull-sheet'), { method: 'POST' });
      const data = (await res.json()) as { settings?: PublicSettings; message?: string; error?: string };
      if (!res.ok || !data.settings) throw new Error(data?.error || 'ดึงตั้งค่าจาก Sheet ไม่สำเร็จ');
      setDirty(false);
      setForm(data.settings);
      onSettingsSaved(data.settings);
      onShowToast(data.message || 'ดึงตั้งค่าร้านจาก Google Sheet เรียบร้อยแล้ว');
    } catch (error) {
      onShowToast(error instanceof Error ? error.message : 'ดึงตั้งค่าจาก Sheet ไม่สำเร็จ');
    } finally {
      setCloudBusy(null);
    }
  };

  const handleResetAllStock = (amount: number) => {
    setDirty(true);
    setForm((prev) =>
      prev
        ? {
            ...prev,
            blankCatalog: prev.blankCatalog.map((b) => ({ ...b, stock: amount })),
          }
        : prev,
    );
  };

  const totalKeychainStock = form.blankCatalog
    .filter((b) => b.category === 'keychain' && b.enabled && b.stock >= 0)
    .reduce((sum, b) => sum + b.stock, 0);
  const totalCoasterStock = form.blankCatalog
    .filter((b) => b.category === 'coaster' && b.enabled && b.stock >= 0)
    .reduce((sum, b) => sum + b.stock, 0);

  return (
    <div className="flex flex-1 flex-col overflow-y-auto bg-stone-100">
      {/* Sticky Top Action Bar */}
      <div className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 bg-white/95 px-6 py-3 backdrop-blur-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
            <Store className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-stone-900">ตั้งค่าร้าน, ราคา, ขนาด, LINE OA & สต็อกไม้</h2>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                <HardDrive className="h-3 w-3" />
                บันทึกถาวรในเครื่อง (server/local-config.json)
              </span>
            </div>
            <p className="text-xs text-stone-500">
              ตั้งค่าครั้งเดียวจำถาวร • อัปเดตตรงไปยังหน้าลูกค้า (/shop), แบนเนอร์ และการตัดสต็อกอัตโนมัติ
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleExportSettingsJson(false)}
            className="flex items-center gap-1 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
            title="สำรองการตั้งค่าร้านเป็นไฟล์ JSON (ไม่รวม API Keys เพื่อความปลอดภัย)"
          >
            <Download className="h-3.5 w-3.5 text-stone-600" />
            Export .json
          </button>
          <button
            type="button"
            onClick={() => handleExportSettingsJson(true)}
            className="flex items-center gap-1 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
            title="ส่งออกไฟล์สำรองรวม API Keys & Webhook (ใช้ย้ายเครื่อง)"
          >
            <Download className="h-3.5 w-3.5 text-amber-700" />
            Export + Keys
          </button>
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="flex items-center gap-1 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
            title="นำเข้าการตั้งค่าจากไฟล์ JSON"
          >
            <Upload className="h-3.5 w-3.5 text-stone-600" />
            Import .json
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={handleImportSettingsJson}
          />
          {form.sheetWebhookUrl && (
            <>
              <button
                type="button"
                disabled={cloudBusy !== null}
                onClick={handlePushToSheet}
                className="flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                title="ซิงค์ค่าตั้งค่าร้านเก็บไว้บน Google Sheet แท็บ Settings"
              >
                {cloudBusy === 'push' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Cloud className="h-3.5 w-3.5" />}
                ซิงค์ขึ้น Sheet
              </button>
              <button
                type="button"
                disabled={cloudBusy !== null}
                onClick={handlePullFromSheet}
                className="flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-900 hover:bg-sky-100 disabled:opacity-50"
                title="ดึงค่าตั้งค่าร้านที่เคยซิงค์ไว้จาก Google Sheet"
              >
                {cloudBusy === 'pull' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                ดึงจาก Sheet
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onOpenAiModal}
            className="flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-700" />
            ตั้งค่า AI & Google Sheet
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveAll}
            className={`flex items-center gap-2 rounded-xl px-5 py-2 text-xs font-bold text-white shadow-sm transition ${
              dirty
                ? 'bg-amber-700 hover:bg-amber-800 ring-2 ring-amber-300'
                : 'bg-emerald-700 hover:bg-emerald-800'
            } disabled:opacity-60`}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {dirty ? 'บันทึกการเปลี่ยนแปลง*' : 'บันทึกการตั้งค่า'}
          </button>
        </div>
      </div>

      <div className="mx-auto w-full max-w-6xl space-y-6 p-6">
        {/* SECTION 1: SHOP & LINE OA & TUNNEL */}
        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex items-center justify-between border-b border-stone-100 pb-3">
            <div className="flex items-center gap-2">
              <MessageCircle className="h-4 w-4 text-[#06C755]" />
              <h3 className="text-sm font-bold text-stone-900">1. ข้อมูลร้าน, LINE OA & ลิงก์สแกนมือถือหน้าบูธ</h3>
            </div>
            <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-medium text-stone-600">
              แสดงผลหน้าลูกค้า /shop & โปสเตอร์
            </span>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="text-xs font-semibold text-stone-700">ชื่อร้าน / แบรนด์</label>
              <input
                type="text"
                value={form.shopName}
                onChange={(e) => updateField('shopName', e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-stone-700">พิกัดบูธ / เวลาทำ</label>
              <input
                type="text"
                value={form.boothInfo}
                onChange={(e) => updateField('boothInfo', e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
              />
            </div>

            <div className="md:col-span-2">
              <label className="text-xs font-semibold text-stone-700">คำโปรยหน้าร้าน (Tagline)</label>
              <input
                type="text"
                value={form.shopTagline}
                onChange={(e) => updateField('shopTagline', e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm outline-none focus:border-amber-600"
              />
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5">
              <label className="text-xs font-bold text-emerald-950">LINE OA ID</label>
              <input
                type="text"
                value={form.lineId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  const clean = nextId.trim();
                  const shouldAutoUrl =
                    !form.lineAddUrl || form.lineAddUrl.startsWith('https://line.me/ti/p/~');
                  setDirty(true);
                  setForm((prev) =>
                    prev
                      ? {
                          ...prev,
                          lineId: nextId,
                          lineAddUrl: shouldAutoUrl && clean ? `https://line.me/ti/p/~${encodeURIComponent(clean)}` : prev.lineAddUrl,
                        }
                      : prev,
                  );
                }}
                placeholder="@woodcraft.nfc"
                className="mt-1 w-full rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-sm outline-none focus:border-[#06C755]"
              />
              <label className="mt-2.5 block text-xs font-bold text-emerald-950">
                ลิงก์เพิ่มเพื่อน LINE (ใช้เจน QR หน้า /shop)
              </label>
              <input
                type="url"
                value={form.lineAddUrl}
                onChange={(e) => updateField('lineAddUrl', e.target.value)}
                placeholder="https://lin.ee/xxxx หรือ https://line.me/ti/p/~@..."
                className="mt-1 w-full rounded-lg border border-emerald-200 bg-white px-3 py-1.5 font-mono text-xs outline-none focus:border-[#06C755]"
              />
            </div>

            <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-3.5">
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-1.5 text-xs font-bold text-sky-950">
                  <Globe className="h-3.5 w-3.5 text-sky-700" />
                  Public Base URL (สำหรับ QR ส่งรูปจากมือถือ)
                </label>
              </div>
              <input
                type="url"
                value={form.publicBaseUrl}
                onChange={(e) => updateField('publicBaseUrl', e.target.value)}
                placeholder="ว่างไว้ = ใช้ Wi-Fi LAN อัตโนมัติ หรือใส่ลิงก์ Tunnel / Domain"
                className="mt-1 w-full rounded-lg border border-sky-200 bg-white px-3 py-1.5 font-mono text-xs outline-none focus:border-sky-600"
              />
              <div className="mt-2 flex items-start gap-1.5 text-[11px] text-sky-900">
                <Wifi className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-700" />
                <div>
                  <span className="font-semibold">LAN IP ที่ระบบตรวจเจอ: </span>
                  {lanUrls.length > 0 ? (
                    <span className="font-mono">{lanUrls.join(', ')}</span>
                  ) : (
                    <span>ไม่พบ LAN IP (จะใช้ host ปัจจุบัน)</span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 2: PRICING, NFC STOCK & SYSTEM TOGGLES */}
        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex items-center justify-between border-b border-stone-100 pb-3">
            <div className="flex items-center gap-2">
              <Tag className="h-4 w-4 text-amber-700" />
              <h3 className="text-sm font-bold text-stone-900">2. ตั้งค่าราคากลาง, ต้นทุน, ชิป NFC & การสำรองไฟล์</h3>
            </div>
            <span className="text-xs font-medium text-stone-500">
              ราคาฝั่งลูกค้าถูกคำนวณบนเซิร์ฟเวอร์ ป้องกันการแก้ตัวเลขฝั่งเบราว์เซอร์
            </span>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            {/* Keychain Defaults */}
            <div className="space-y-2.5 rounded-xl border border-stone-200 bg-stone-50/70 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-stone-900">หมวดพวงกุญแจไม้</span>
                <label className="flex items-center gap-1.5 text-xs font-medium text-stone-700">
                  <input
                    type="checkbox"
                    checked={form.enableKeychains}
                    onChange={(e) => updateField('enableKeychains', e.target.checked)}
                    className="h-4 w-4 accent-amber-700"
                  />
                  เปิดขาย
                </label>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-stone-600">ชื่อแสดงหน้าลูกค้า</label>
                <input
                  type="text"
                  value={form.keychainLabel}
                  onChange={(e) => updateField('keychainLabel', e.target.value)}
                  className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-semibold text-stone-600">ราคาขายปกติ (฿)</label>
                  <input
                    type="number"
                    min={0}
                    value={form.keychainPrice}
                    onChange={(e) => updateField('keychainPrice', Math.max(0, Number(e.target.value) || 0))}
                    className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm font-bold text-amber-900"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-stone-600">ต้นทุน/ชิ้น (฿)</label>
                  <input
                    type="number"
                    min={0}
                    value={form.keychainCost}
                    onChange={(e) => updateField('keychainCost', Math.max(0, Number(e.target.value) || 0))}
                    className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm"
                  />
                </div>
              </div>
            </div>

            {/* Coaster Defaults */}
            <div className="space-y-2.5 rounded-xl border border-stone-200 bg-stone-50/70 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-stone-900">หมวดที่รองแก้วไม้</span>
                <label className="flex items-center gap-1.5 text-xs font-medium text-stone-700">
                  <input
                    type="checkbox"
                    checked={form.enableCoasters}
                    onChange={(e) => updateField('enableCoasters', e.target.checked)}
                    className="h-4 w-4 accent-amber-700"
                  />
                  เปิดขาย
                </label>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-stone-600">ชื่อแสดงหน้าลูกค้า</label>
                <input
                  type="text"
                  value={form.coasterLabel}
                  onChange={(e) => updateField('coasterLabel', e.target.value)}
                  className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-semibold text-stone-600">ราคาขายปกติ (฿)</label>
                  <input
                    type="number"
                    min={0}
                    value={form.coasterPrice}
                    onChange={(e) => updateField('coasterPrice', Math.max(0, Number(e.target.value) || 0))}
                    className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm font-bold text-amber-900"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-stone-600">ต้นทุน/ชิ้น (฿)</label>
                  <input
                    type="number"
                    min={0}
                    value={form.coasterCost}
                    onChange={(e) => updateField('coasterCost', Math.max(0, Number(e.target.value) || 0))}
                    className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm"
                  />
                </div>
              </div>
            </div>

            {/* NFC Add-on & Stock */}
            <div className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50/50 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-amber-950">ชิป NFC (ตัวเลือกเสริม)</span>
                <label className="flex items-center gap-1.5 text-xs font-medium text-amber-900">
                  <input
                    type="checkbox"
                    checked={form.enableNfc}
                    onChange={(e) => updateField('enableNfc', e.target.checked)}
                    className="h-4 w-4 accent-amber-700"
                  />
                  เปิดให้สั่ง
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-semibold text-stone-600">บวกเพิ่ม (฿)</label>
                  <input
                    type="number"
                    min={0}
                    value={form.nfcAddonPrice}
                    onChange={(e) => updateField('nfcAddonPrice', Math.max(0, Number(e.target.value) || 0))}
                    className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm font-bold text-amber-900"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-stone-600">ต้นทุนชิป (฿)</label>
                  <input
                    type="number"
                    min={0}
                    value={form.nfcChipCost}
                    onChange={(e) => updateField('nfcChipCost', Math.max(0, Number(e.target.value) || 0))}
                    className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm"
                  />
                </div>
              </div>

              <div className="rounded-lg border border-amber-200 bg-white p-2.5">
                <div className="flex items-center justify-between text-[11px] font-bold text-stone-800">
                  <span>สต็อกชิป NFC คงเหลือ</span>
                  <label className="flex items-center gap-1 font-medium text-stone-600">
                    <input
                      type="checkbox"
                      checked={form.nfcStock < 0}
                      onChange={(e) => updateField('nfcStock', e.target.checked ? -1 : 50)}
                      className="h-3.5 w-3.5 accent-amber-700"
                    />
                    ไม่จำกัด
                  </label>
                </div>
                {form.nfcStock >= 0 ? (
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateField('nfcStock', Math.max(0, form.nfcStock - 1))}
                      className="rounded-lg border border-stone-200 px-2 py-1 text-xs font-bold hover:bg-stone-100"
                    >
                      <Minus className="h-3 w-3" />
                    </button>
                    <input
                      type="number"
                      min={0}
                      value={form.nfcStock}
                      onChange={(e) => updateField('nfcStock', Math.max(0, Number(e.target.value) || 0))}
                      className="w-20 rounded-lg border border-stone-300 px-2 py-1 text-center text-xs font-bold"
                    />
                    <button
                      type="button"
                      onClick={() => updateField('nfcStock', form.nfcStock + 10)}
                      className="rounded-lg border border-stone-200 bg-emerald-50 px-2 py-1 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                    >
                      +10
                    </button>
                    <span
                      className={`ml-auto text-[11px] font-bold ${
                        form.nfcStock === 0 ? 'text-rose-600' : 'text-emerald-700'
                      }`}
                    >
                      {form.nfcStock === 0 ? 'หมดแล้ว' : `${form.nfcStock} ชิ้น`}
                    </span>
                  </div>
                ) : (
                  <div className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                    <InfinityIcon className="h-3.5 w-3.5" />
                    ไม่จำกัดจำนวน
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Feature & Storage Toggles */}
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 hover:bg-stone-100/70">
              <div className="flex items-center gap-3">
                <Sparkles className="h-5 w-5 text-amber-700" />
                <div>
                  <div className="text-xs font-bold text-stone-900">เปิดให้ลูกค้าใช้ AI วาดลายเส้นหน้า /shop</div>
                  <div className="text-[11px] text-stone-500">ต้องใส่ Gemini/OpenAI Key ใน "ตั้งค่า AI" ด้วย</div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={form.enableCustomerAi}
                onChange={(e) => updateField('enableCustomerAi', e.target.checked)}
                className="h-4 w-4 accent-amber-700"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-stone-200 bg-stone-50 px-4 py-3 hover:bg-stone-100/70">
              <div className="flex items-center gap-3">
                {form.saveFilesToDrive ? (
                  <Cloud className="h-5 w-5 text-emerald-700" />
                ) : (
                  <HardDrive className="h-5 w-5 text-stone-600" />
                )}
                <div>
                  <div className="text-xs font-bold text-stone-900">
                    อัปโหลดรูป Raw + Custom + LightBurn SVG ขึ้น Google Drive อัตโนมัติ (แชร์ให้ Staff หลายคนเช็คง่าย)
                  </div>
                  <div className="text-[11px] text-stone-500">
                    แยกโฟลเดอร์ตามเลขคิว + ชื่อลูกค้า พร้อมแยกรูปต้นฉบับ (01_raw) และรูปคัสตอม (02_custom)
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={form.saveFilesToDrive}
                onChange={(e) => updateField('saveFilesToDrive', e.target.checked)}
                className="h-4 w-4 accent-emerald-700"
              />
            </label>
          </div>

          {/* Google Drive Shared Folder Structure for Multi-Staff */}
          {form.saveFilesToDrive && (
            <div className="mt-3 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-950">
                  <FolderTree className="h-4 w-4 text-emerald-700" />
                  ตั้งค่าโฟลเดอร์ Google Drive กลาง (สำหรับ Staff หลายคนเปิดดูและเช็ครูปพร้อมกัน)
                </div>

                {form.sheetWebhookUrl ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      เชื่อม Apps Script แล้ว
                    </span>
                    <button
                      type="button"
                      disabled={testingDrive}
                      onClick={handleTestDriveUpload}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-900 hover:bg-emerald-50 disabled:opacity-50"
                    >
                      {testingDrive ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      {testingDrive ? 'กำลังทดสอบ Drive...' : 'ทดสอบอัปโหลดขึ้น Drive'}
                    </button>
                  </div>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    ยังไม่เชื่อม Apps Script
                  </span>
                )}
              </div>

              {!form.sheetWebhookUrl && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    <div className="leading-relaxed">
                      <div className="font-bold">รูปจะยังไม่ Auto ลง Google Drive จนกว่าจะใส่ลิงก์ Apps Script</div>
                      <div className="text-[11px] text-amber-900/90">
                        ระบบอัปโหลดเข้า Drive ผ่าน Google Apps Script (`sheetWebhookUrl`) ตอนนี้ไฟล์ทั้งหมดยังถูกบันทึกไว้ในเครื่อง Server เท่านั้น
                      </div>
                    </div>
                  </div>
                  {onOpenSheetSetup && (
                    <button
                      type="button"
                      onClick={onOpenSheetSetup}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-800"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      ตั้งค่าลิงก์ Google Sheets / Apps Script
                    </button>
                  )}
                </div>
              )}

              {driveTestFeedback && (
                <div
                  className={`mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                    driveTestFeedback.ok
                      ? 'border-emerald-300 bg-emerald-100/70 text-emerald-950'
                      : 'border-rose-300 bg-rose-50 text-rose-900'
                  }`}
                >
                  <span>{driveTestFeedback.message}</span>
                  {driveTestFeedback.folderUrl && (
                    <a
                      href={driveTestFeedback.folderUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-400 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-900 hover:bg-emerald-50"
                    >
                      <ExternalLink className="h-3 w-3" />
                      เปิดโฟลเดอร์ Drive
                    </a>
                  )}
                </div>
              )}

              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <div>
                  <label className="text-[11px] font-bold text-stone-700">ชื่อโฟลเดอร์หลักบน Google Drive</label>
                  <input
                    type="text"
                    value={form.driveRootFolderName}
                    onChange={(e) => updateField('driveRootFolderName', e.target.value)}
                    placeholder="WoodLaser-Orders"
                    className="mt-1 w-full rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-emerald-600"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-stone-700">
                    ลิงก์หรือ ID โฟลเดอร์แชร์ให้ Staff (ไม่ใส่ = สร้างใน My Drive อัตโนมัติ)
                  </label>
                  <input
                    type="text"
                    value={form.driveRootFolderId}
                    onChange={(e) => updateField('driveRootFolderId', e.target.value)}
                    placeholder="วาง URL https://drive.google.com/drive/folders/... หรือ ID โฟลเดอร์"
                    className="mt-1 w-full rounded-lg border border-emerald-200 bg-white px-3 py-1.5 font-mono text-[11px] outline-none focus:border-emerald-600"
                  />
                </div>
              </div>

              <div className="mt-3 rounded-xl border border-emerald-200/80 bg-white p-3 font-mono text-[11px] leading-relaxed text-stone-700">
                <div className="font-sans text-[11px] font-bold text-emerald-900">
                  โครงสร้างโฟลเดอร์และชื่อไฟล์อัตโนมัติ (ค้นหาชื่อลูกค้าได้ทันที):
                </div>
                <div className="mt-1">
                  📁 {form.driveRootFolderName || 'WoodLaser-Orders'}/
                  <span className="ml-2 font-sans text-[10px] text-stone-400">
                    (แชร์โฟลเดอร์นี้ให้ Staff ทุกคนครั้งเดียว)
                  </span>
                </div>
                <div className="pl-4">└─ 📁 Q001_คุณพิม/</div>
                <div className="pl-10">
                  ├─ 📁 <span className="font-bold text-amber-800">01_raw/</span> → Q001_คุณพิม_raw_01_main.jpg, Q001_คุณพิม_raw_02_signature.png
                </div>
                <div className="pl-10">
                  └─ 📁 <span className="font-bold text-emerald-800">02_custom/</span> → Q001_คุณพิม_custom_preview.png, _custom_laser_bw.png, _custom_lightburn.svg
                </div>
              </div>
            </div>
          )}

          {/* Shipping & PromptPay QR Settings */}
          <div className="mt-4 grid gap-4 rounded-2xl border border-sky-200 bg-sky-50/40 p-4 md:grid-cols-2">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-bold text-sky-950">
                  <Truck className="h-4 w-4 text-sky-700" />
                  บริการส่งกลับบ้าน (พัสดุ / ไปรษณีย์)
                </span>
                <label className="flex cursor-pointer items-center gap-1.5 text-xs font-medium text-stone-700">
                  <input
                    type="checkbox"
                    checked={form.enableShipping}
                    onChange={(e) => updateField('enableShipping', e.target.checked)}
                    className="h-4 w-4 accent-sky-700"
                  />
                  เปิดให้ลูกค้าเลือกส่ง
                </label>
              </div>
              <div>
                <label className="text-[11px] font-semibold text-stone-700">ค่าจัดส่งเหมาจ่ายต่อคำสั่งซื้อ (บาท)</label>
                <input
                  type="number"
                  min={0}
                  value={form.shippingFee}
                  onChange={(e) => updateField('shippingFee', Math.max(0, Number(e.target.value) || 0))}
                  className="mt-1 w-full rounded-lg border border-sky-200 bg-white px-3 py-1.5 text-sm font-bold text-sky-950"
                />
                <p className="mt-1 text-[10px] text-stone-500">
                  ลูกค้าสามารถกรอกที่อยู่จัดส่งในขั้นตอนที่ 3 และสั่งหลายแบบรวมบิลจ่ายค่าส่งครั้งเดียวได้
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-sky-950">
                <Wallet className="h-4 w-4 text-sky-700" />
                รับโอนพร้อมเพย์ (PromptPay QR หน้า /shop)
              </div>
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1 space-y-2">
                  <div>
                    <label className="text-[11px] font-semibold text-stone-700">
                      เบอร์โทร (10 หลัก) หรือ เลขบัตร/นิติบุคคล (13 หลัก)
                    </label>
                    <input
                      type="text"
                      value={form.promptPayId}
                      onChange={(e) => updateField('promptPayId', e.target.value)}
                      placeholder="เช่น 0812345678 (เจน QR ตามยอดบิลอัตโนมัติ)"
                      className="mt-0.5 w-full rounded-lg border border-sky-200 bg-white px-2.5 py-1.5 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-stone-700">ชื่อบัญชีรับเงิน (โชว์ใต้ QR)</label>
                    <input
                      type="text"
                      value={form.promptPayName}
                      onChange={(e) => updateField('promptPayName', e.target.value)}
                      placeholder="เช่น น.ส. พิมพ์... / บจก. วู้ดคราฟท์"
                      className="mt-0.5 w-full rounded-lg border border-sky-200 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => promptPayQrInputRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-sky-900 hover:bg-sky-50"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      {form.promptPayCustomQrDataUrl ? 'เปลี่ยนรูป QR ร้าน' : 'หรืออัปโหลดรูป QR จากแอปธนาคาร'}
                    </button>
                    {form.promptPayCustomQrDataUrl && (
                      <button
                        type="button"
                        onClick={() => updateField('promptPayCustomQrDataUrl', '')}
                        className="rounded-lg px-2 py-1 text-[11px] text-rose-700 hover:bg-rose-50"
                      >
                        ลบรูป / ใช้เจนอัตโนมัติ
                      </button>
                    )}
                    <input
                      ref={promptPayQrInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        try {
                          const raw = await fileToDataUrl(file);
                          const resized = await resizeImageForUpload(raw, 640);
                          updateField('promptPayCustomQrDataUrl', resized);
                        } catch {
                          onShowToast('ไม่สามารถอ่านรูป QR นี้ได้');
                        }
                      }}
                    />
                  </div>
                </div>

                <div className="flex w-28 shrink-0 flex-col items-center rounded-xl border border-sky-200 bg-white p-2 text-center">
                  {promptPayPreviewQr ? (
                    <img src={promptPayPreviewQr} alt="PromptPay QR Preview" className="h-24 w-24 object-contain" />
                  ) : (
                    <div className="flex h-24 w-24 flex-col items-center justify-center text-[10px] text-stone-400">
                      <QrCode className="mb-1 h-6 w-6" />
                      ยังไม่ตั้ง QR
                    </div>
                  )}
                  <div className="mt-1 truncate text-[9px] font-semibold text-stone-600">
                    {form.promptPayCustomQrDataUrl
                      ? 'รูป QR ที่อัปโหลด'
                      : promptPayPreviewQr
                        ? `ตัวอย่าง ฿150 • ${formatPromptPayIdDisplay(form.promptPayId)}`
                        : 'ใส่เลขหรืออัปโหลดรูป'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 3: BLANK CATALOG, DIMENSIONS & STOCK PER SHAPE */}
        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 pb-3">
            <div className="flex items-center gap-2">
              <Package className="h-4 w-4 text-amber-700" />
              <div>
                <h3 className="text-sm font-bold text-stone-900">3. คลังไม้, ขนาด (มม.), ราคาเฉพาะทรง & สต็อกคงเหลือรายแบบ</h3>
                <p className="text-[11px] text-stone-500">
                  พวงกุญแจที่นับสต็อกรวม {totalKeychainStock} ชิ้น • ที่รองแก้วรวม {totalCoasterStock} ชิ้น • ระบบตัดสต็อกให้อัตโนมัติทุกออเดอร์จาก /shop
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const newId = `custom-${Date.now().toString(36).slice(-5)}`;
                  const newItem: BlankCatalogItem = {
                    id: newId,
                    category: 'keychain',
                    label: 'สินค้าใหม่ (Custom)',
                    enabled: true,
                    baseShape: 'rounded-rect',
                    materialTone: 'maple',
                    widthMm: 45,
                    heightMm: 60,
                    cornerRadiusMm: 6,
                    innerCircleDiameterMm: 0,
                    showHole: true,
                    stock: 20,
                    priceOverride: form.keychainPrice,
                    costOverride: form.keychainCost,
                  };
                  setDirty(true);
                  setForm((prev) =>
                    prev ? { ...prev, blankCatalog: [...prev.blankCatalog, newItem] } : prev,
                  );
                  onShowToast('เพิ่มสินค้า/รูปทรงใหม่แล้ว (ตั้งค่าและกดบันทึก)');
                }}
                className="flex items-center gap-1 rounded-xl bg-amber-700 px-3 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-amber-800"
              >
                <Plus className="h-3.5 w-3.5" />
                เพิ่มสินค้า/รูปทรงใหม่
              </button>
              <button
                type="button"
                onClick={() => {
                  const jigShapes = new Set(['rounded-rect', 'rect-medium', 'circle', 'coaster-round', 'coaster-square']);
                  setDirty(true);
                  setForm((prev) =>
                    prev
                      ? {
                          ...prev,
                          blankCatalog: prev.blankCatalog.map((b) => ({ ...b, enabled: jigShapes.has(b.id) })),
                        }
                      : prev,
                  );
                  onShowToast('เปิดเฉพาะ 5 ทรงที่วางลงแผ่นจิ๊กได้แล้ว (กดบันทึกเพื่อยืนยัน)');
                }}
                className="flex items-center gap-1 rounded-xl border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-semibold text-violet-900 hover:bg-violet-100"
                title="เปิดขายเฉพาะทรงที่วางลงแผ่นจิ๊ก ICSEC ได้ (k1, k2, k3, sq, ci)"
              >
                เปิดเฉพาะ 5 ทรงที่ลงจิ๊กได้
              </button>
              <button
                type="button"
                onClick={() => handleResetAllStock(50)}
                className="flex items-center gap-1 rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs font-semibold text-stone-700 hover:bg-stone-100"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                เติมทุกทรงเป็น 50 ชิ้น
              </button>
              <button
                type="button"
                onClick={() => handleResetAllStock(-1)}
                className="flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                <InfinityIcon className="h-3.5 w-3.5" />
                ตั้งทั้งหมดเป็นไม่จำกัด
              </button>
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {form.blankCatalog.map((item) => {
              const isUnlimited = item.stock < 0;
              const isSoldOut = item.stock === 0;
              const effectiveBasePrice =
                item.priceOverride !== null
                  ? item.priceOverride
                  : item.category === 'coaster'
                    ? form.coasterPrice
                    : form.keychainPrice;

              return (
                <div
                  key={item.id}
                  className={`rounded-2xl border p-4 transition ${
                    !item.enabled
                      ? 'border-stone-200 bg-stone-50 opacity-75'
                      : isSoldOut
                        ? 'border-rose-200 bg-rose-50/40'
                        : 'border-stone-200 bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${
                          item.category === 'coaster'
                            ? 'bg-sky-100 text-sky-900'
                            : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {item.category === 'coaster' ? 'ที่รองแก้ว' : 'พวงกุญแจ'}
                      </span>
                      <span className="font-mono text-[11px] text-stone-500">{item.id}</span>
                      {SHAPE_HINTS[item.id] && (
                        <span className="text-[11px] text-stone-400">• {SHAPE_HINTS[item.id]}</span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {!BUILT_IN_SHAPE_IDS.has(item.id) && (
                        <button
                          type="button"
                          onClick={() => {
                            setDirty(true);
                            setForm((prev) =>
                              prev
                                ? { ...prev, blankCatalog: prev.blankCatalog.filter((b) => b.id !== item.id) }
                                : prev,
                            );
                          }}
                          className="rounded-lg border border-rose-200 bg-rose-50 p-1 text-rose-700 hover:bg-rose-100"
                          title="ลบสินค้านี้"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <label className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-stone-700">
                        <input
                          type="checkbox"
                          checked={item.enabled}
                          onChange={(e) => updateBlankItem(item.id, { enabled: e.target.checked })}
                          className="h-4 w-4 accent-amber-700"
                        />
                        {item.enabled ? 'เปิดขาย' : 'ซ่อน'}
                      </label>
                    </div>
                  </div>

                  {/* Label + Custom Price + Cost */}
                  <div className="mt-2.5 grid grid-cols-4 gap-2">
                    <div className="col-span-2">
                      <label className="text-[10px] font-semibold text-stone-500">ชื่อแสดงในหน้าลูกค้า</label>
                      <input
                        type="text"
                        value={item.label}
                        onChange={(e) => updateBlankItem(item.id, { label: e.target.value })}
                        className="mt-0.5 w-full rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs font-semibold outline-none focus:border-amber-600"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold text-stone-500">
                        ราคา ({effectiveBasePrice}฿)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={item.priceOverride ?? ''}
                        placeholder={`กลาง ${item.category === 'coaster' ? form.coasterPrice : form.keychainPrice}`}
                        onChange={(e) => {
                          const v = e.target.value.trim();
                          updateBlankItem(item.id, {
                            priceOverride: v === '' ? null : Math.max(0, Number(v) || 0),
                          });
                        }}
                        className="mt-0.5 w-full rounded-lg border border-stone-300 px-2 py-1.5 text-xs outline-none focus:border-amber-600"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold text-stone-500">ต้นทุน (฿)</label>
                      <input
                        type="number"
                        min={0}
                        value={item.costOverride ?? ''}
                        placeholder="อัตโนมัติ"
                        onChange={(e) => {
                          const v = e.target.value.trim();
                          updateBlankItem(item.id, {
                            costOverride: v === '' ? null : Math.max(0, Number(v) || 0),
                          });
                        }}
                        className="mt-0.5 w-full rounded-lg border border-stone-300 px-2 py-1.5 text-xs outline-none focus:border-amber-600"
                      />
                    </div>
                  </div>

                  {/* Category / BaseShape / MaterialTone */}
                  <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <label className="text-[10px] text-stone-500">หมวดสินค้า</label>
                      <select
                        value={item.category}
                        onChange={(e) =>
                          updateBlankItem(item.id, {
                            category: e.target.value as 'keychain' | 'coaster',
                          })
                        }
                        className="mt-0.5 w-full rounded-lg border border-stone-200 bg-white px-2 py-1 text-xs"
                      >
                        <option value="keychain">พวงกุญแจ</option>
                        <option value="coaster">ที่รองแก้ว</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[10px] text-stone-500">รูปทรงพื้นฐาน</label>
                      <select
                        value={item.baseShape || (item.id === 'circle' || item.id === 'coaster-round' ? 'circle' : item.id === 'heart' ? 'heart' : item.id === 'oval' ? 'oval' : 'rounded-rect')}
                        onChange={(e) =>
                          updateBlankItem(item.id, { baseShape: e.target.value as BlankBaseShape })
                        }
                        className="mt-0.5 w-full rounded-lg border border-stone-200 bg-white px-2 py-1 text-xs"
                      >
                        <option value="rounded-rect">สี่เหลี่ยมมุมมน</option>
                        <option value="circle">วงกลม</option>
                        <option value="oval">วงรี</option>
                        <option value="heart">หัวใจ</option>
                        <option value="coaster-square">จัตุรัส/สี่เหลี่ยมรองแก้ว</option>
                        <option value="coaster-round">วงกลมรองแก้ว</option>
                        <option value="custom-svg">Custom SVG Path</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[10px] text-stone-500">วัสดุ / โทนสี</label>
                      <select
                        value={item.materialTone || 'maple'}
                        onChange={(e) =>
                          updateBlankItem(item.id, { materialTone: e.target.value as WoodToneId })
                        }
                        className="mt-0.5 w-full rounded-lg border border-stone-200 bg-white px-2 py-1 text-xs"
                      >
                        {(Object.keys(WOOD_TONES) as WoodToneId[]).map((t) => (
                          <option key={t} value={t}>
                            {WOOD_TONES[t].label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  {item.baseShape === 'custom-svg' && (
                    <div className="mt-2">
                      <label className="text-[10px] text-stone-500">SVG Path (กรอบ 0-100)</label>
                      <input
                        type="text"
                        value={item.customSvgPath || ''}
                        placeholder="M10 10 H90 V90 H10 Z"
                        onChange={(e) => updateBlankItem(item.id, { customSvgPath: e.target.value })}
                        className="mt-0.5 w-full rounded-lg border border-stone-200 px-2 py-1 font-mono text-[11px]"
                      />
                    </div>
                  )}

                  {/* Dimensions */}
                  <div className="mt-2.5 grid grid-cols-4 gap-2 text-xs">
                    <div>
                      <label className="text-[10px] text-stone-500">กว้าง (mm)</label>
                      <input
                        type="number"
                        min={15}
                        max={200}
                        value={item.widthMm}
                        onChange={(e) =>
                          updateBlankItem(item.id, { widthMm: Math.max(15, Number(e.target.value) || 30) })
                        }
                        className="mt-0.5 w-full rounded-lg border border-stone-200 px-2 py-1 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-stone-500">สูง (mm)</label>
                      <input
                        type="number"
                        min={15}
                        max={200}
                        value={item.heightMm}
                        onChange={(e) =>
                          updateBlankItem(item.id, { heightMm: Math.max(15, Number(e.target.value) || 50) })
                        }
                        className="mt-0.5 w-full rounded-lg border border-stone-200 px-2 py-1 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-stone-500">มุมมน (mm)</label>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={item.cornerRadiusMm}
                        onChange={(e) =>
                          updateBlankItem(item.id, { cornerRadiusMm: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className="mt-0.5 w-full rounded-lg border border-stone-200 px-2 py-1 text-xs"
                      />
                    </div>
                    {item.category === 'coaster' ? (
                      <div>
                        <label className="text-[10px] text-stone-500">หลุมกลม (mm)</label>
                        <input
                          type="number"
                          min={20}
                          max={150}
                          value={item.innerCircleDiameterMm}
                          onChange={(e) =>
                            updateBlankItem(item.id, {
                              innerCircleDiameterMm: Math.max(20, Number(e.target.value) || 80),
                            })
                          }
                          className="mt-0.5 w-full rounded-lg border border-stone-200 px-2 py-1 text-xs"
                        />
                      </div>
                    ) : (
                      <div className="flex items-end pb-1">
                        <label className="flex items-center gap-1 text-[11px] text-stone-600">
                          <input
                            type="checkbox"
                            checked={item.showHole}
                            onChange={(e) => updateBlankItem(item.id, { showHole: e.target.checked })}
                            className="h-3.5 w-3.5 accent-amber-700"
                          />
                          เจาะรูห่วง
                        </label>
                      </div>
                    )}
                  </div>

                  {/* Stock Controls */}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-stone-100/80 px-3 py-2">
                    <div className="flex items-center gap-2">
                      <Layers className="h-3.5 w-3.5 text-stone-500" />
                      <span className="text-[11px] font-bold text-stone-700">สต็อกคงเหลือ:</span>
                      {isUnlimited ? (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                          ไม่จำกัด
                        </span>
                      ) : isSoldOut ? (
                        <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-700">
                          หมดชั่วคราว (0)
                        </span>
                      ) : (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                          เหลือ {item.stock} ชิ้น
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <label className="mr-1 flex cursor-pointer items-center gap-1 text-[11px] text-stone-600">
                        <input
                          type="checkbox"
                          checked={isUnlimited}
                          onChange={(e) => updateBlankItem(item.id, { stock: e.target.checked ? -1 : 50 })}
                          className="h-3.5 w-3.5 accent-amber-700"
                        />
                        ไม่จำกัด
                      </label>

                      {!isUnlimited && (
                        <>
                          <button
                            type="button"
                            onClick={() => updateBlankItem(item.id, { stock: Math.max(0, item.stock - 1) })}
                            className="flex h-7 w-7 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-700 hover:bg-stone-50"
                            title="ลด 1 ชิ้น"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <input
                            type="number"
                            min={0}
                            value={item.stock}
                            onChange={(e) =>
                              updateBlankItem(item.id, { stock: Math.max(0, Number(e.target.value) || 0) })
                            }
                            className="h-7 w-14 rounded-lg border border-stone-300 bg-white px-1.5 text-center text-xs font-bold"
                          />
                          <button
                            type="button"
                            onClick={() => updateBlankItem(item.id, { stock: item.stock + 1 })}
                            className="flex h-7 w-7 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-700 hover:bg-stone-50"
                            title="เพิ่ม 1 ชิ้น"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => updateBlankItem(item.id, { stock: item.stock + 10 })}
                            className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
                          >
                            +10
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* SECTION 4A: PACKAGE EDITION & FEATURE FLAGS */}
        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-violet-100 text-violet-800">
                <Shield className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-stone-900">4. แพ็กเกจเชิงพาณิชย์ & Feature Flags</h3>
                <p className="text-[11px] text-stone-500">
                  เปิด-ปิดโมดูลตามแพ็กเกจ (Starter / Pro / Enterprise / Custom) • Storage Driver ปัจจุบัน:{' '}
                  <strong className="font-mono text-stone-800">{form.storageDriver || 'local'}</strong>
                  {storageStatus?.localQuota && (
                    <>
                      {' '}
                      • โควตา Local:{' '}
                      <strong className="font-mono text-stone-800">
                        {storageStatus.localQuota.enabled && storageStatus.localQuota.quotaBytes
                          ? `${(storageStatus.localQuota.usedBytes / (1024 * 1024)).toFixed(1)} / ${(storageStatus.localQuota.quotaBytes / (1024 * 1024)).toFixed(0)} MB (${storageStatus.localQuota.policy})`
                          : 'ไม่จำกัด (On-Premise)'}
                      </strong>
                    </>
                  )}
                </p>
              </div>
            </div>
            {form.packageLockedByEnv && (
              <span className="rounded-full bg-amber-100 px-3 py-1 text-[11px] font-bold text-amber-900">
                ล็อกแพ็กเกจด้วย APP_PACKAGE ใน .env
              </span>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            {(['starter', 'pro', 'enterprise', 'custom'] as PackageEdition[]).map((pkg) => (
              <button
                key={pkg}
                type="button"
                disabled={Boolean(form.packageLockedByEnv)}
                onClick={() => updateField('packageEdition', pkg)}
                className={`rounded-xl border-2 px-3 py-2 text-left text-xs transition ${
                  (form.packageEdition || 'enterprise') === pkg
                    ? 'border-violet-700 bg-violet-50 font-bold text-violet-950'
                    : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                } disabled:cursor-not-allowed disabled:opacity-60`}
              >
                <div className="uppercase">{pkg}</div>
              </button>
            ))}
          </div>

          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {FEATURE_FLAG_LABELS.map(({ key, label }) => {
              const checked = form.featureFlagOverrides?.[key] ?? form.featureFlags?.[key] ?? true;
              return (
                <label
                  key={key}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-stone-200 bg-stone-50/70 px-3 py-2 text-[11px] font-medium text-stone-700"
                >
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    disabled={Boolean(form.packageLockedByEnv)}
                    checked={Boolean(checked)}
                    onChange={(e) => {
                      setDirty(true);
                      setForm((prev) =>
                        prev
                          ? {
                              ...prev,
                              packageEdition: prev.packageEdition === 'custom' ? 'custom' : prev.packageEdition,
                              featureFlagOverrides: {
                                ...(prev.featureFlagOverrides || {}),
                                [key]: e.target.checked,
                              },
                            }
                          : prev,
                      );
                    }}
                    className="h-4 w-4 accent-violet-700"
                  />
                </label>
              );
            })}
          </div>
        </section>

        {/* SECTION 4B: WHITE-LABEL BRANDING */}
        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-100 text-sky-800">
              <Palette className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-stone-900">5. White-Label Branding (ชื่อโปรแกรม โลโก้ และธีมสี)</h3>
              <p className="text-[11px] text-stone-500">ปรับแบรนด์หน้าลูกค้า (/shop) และ Header สำหรับขายต่อหรือแฟรนไชส์</p>
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <div>
              <label className="text-xs font-semibold text-stone-700">ชื่อแบรนด์ / Title</label>
              <input
                type="text"
                value={form.branding?.appTitle || ''}
                placeholder="WoodLaser Studio"
                onChange={(e) =>
                  updateField('branding', {
                    appTitle: e.target.value,
                    logoDataUrl: form.branding?.logoDataUrl || '',
                    primaryColor: form.branding?.primaryColor || '#b45309',
                    accentColor: form.branding?.accentColor || '#d97706',
                    footerText: form.branding?.footerText || '',
                    hidePoweredBy: Boolean(form.branding?.hidePoweredBy),
                  })
                }
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-xs outline-none focus:border-sky-600"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-stone-700">สีหลัก (Primary Color)</label>
              <div className="mt-1 flex items-center gap-2">
                <input
                  type="color"
                  value={form.branding?.primaryColor || '#b45309'}
                  onChange={(e) =>
                    updateField('branding', {
                      appTitle: form.branding?.appTitle || 'WoodLaser Studio',
                      logoDataUrl: form.branding?.logoDataUrl || '',
                      primaryColor: e.target.value,
                      accentColor: form.branding?.accentColor || '#d97706',
                      footerText: form.branding?.footerText || '',
                      hidePoweredBy: Boolean(form.branding?.hidePoweredBy),
                    })
                  }
                  className="h-9 w-12 cursor-pointer rounded-lg border border-stone-300 bg-white p-0.5"
                />
                <input
                  type="text"
                  value={form.branding?.primaryColor || '#b45309'}
                  onChange={(e) =>
                    updateField('branding', {
                      appTitle: form.branding?.appTitle || 'WoodLaser Studio',
                      logoDataUrl: form.branding?.logoDataUrl || '',
                      primaryColor: e.target.value,
                      accentColor: form.branding?.accentColor || '#d97706',
                      footerText: form.branding?.footerText || '',
                      hidePoweredBy: Boolean(form.branding?.hidePoweredBy),
                    })
                  }
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 font-mono text-xs"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-stone-700">โลโก้ร้าน (Logo Image)</label>
              <div className="mt-1 flex items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-100">
                  <Upload className="h-3.5 w-3.5" />
                  อัปโหลดโลโก้
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      const raw = await fileToDataUrl(file);
                      const resized = await resizeImageForUpload(raw, 256).catch(() => raw);
                      updateField('branding', {
                        appTitle: form.branding?.appTitle || 'WoodLaser Studio',
                        logoDataUrl: resized,
                        primaryColor: form.branding?.primaryColor || '#b45309',
                        accentColor: form.branding?.accentColor || '#d97706',
                        footerText: form.branding?.footerText || '',
                        hidePoweredBy: Boolean(form.branding?.hidePoweredBy),
                      });
                    }}
                  />
                </label>
                {form.branding?.logoDataUrl && (
                  <>
                    <img
                      src={form.branding.logoDataUrl}
                      alt="Brand logo"
                      className="h-9 w-9 rounded-lg border border-stone-200 object-cover"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateField('branding', {
                          appTitle: form.branding?.appTitle || 'WoodLaser Studio',
                          logoDataUrl: '',
                          primaryColor: form.branding?.primaryColor || '#b45309',
                          accentColor: form.branding?.accentColor || '#d97706',
                          footerText: form.branding?.footerText || '',
                          hidePoweredBy: Boolean(form.branding?.hidePoweredBy),
                        })
                      }
                      className="text-xs font-semibold text-rose-700 hover:underline"
                    >
                      ลบโลโก้
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="mt-3 grid gap-3 md:grid-cols-3">
            <div className="md:col-span-2">
              <label className="text-xs font-semibold text-stone-700">ข้อความท้ายหน้า (Footer Text)</label>
              <input
                type="text"
                value={form.branding?.footerText || ''}
                placeholder="เช่น Powered by YourShop • เปิดบริการทุกวัน"
                onChange={(e) =>
                  updateField('branding', {
                    appTitle: form.branding?.appTitle || 'WoodLaser Studio',
                    logoDataUrl: form.branding?.logoDataUrl || '',
                    primaryColor: form.branding?.primaryColor || '#b45309',
                    accentColor: form.branding?.accentColor || '#d97706',
                    footerText: e.target.value,
                    hidePoweredBy: Boolean(form.branding?.hidePoweredBy),
                  })
                }
                className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2 text-xs"
              />
            </div>
            <label className="flex items-center gap-2 self-end rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs font-semibold text-stone-700">
              <input
                type="checkbox"
                checked={Boolean(form.branding?.hidePoweredBy)}
                onChange={(e) =>
                  updateField('branding', {
                    appTitle: form.branding?.appTitle || 'WoodLaser Studio',
                    logoDataUrl: form.branding?.logoDataUrl || '',
                    primaryColor: form.branding?.primaryColor || '#b45309',
                    accentColor: form.branding?.accentColor || '#d97706',
                    footerText: form.branding?.footerText || '',
                    hidePoweredBy: e.target.checked,
                  })
                }
                className="h-4 w-4 accent-sky-700"
              />
              ซ่อนป้าย Powered By
            </label>
          </div>
        </section>

        {/* SECTION 4C: CUSTOM ADD-ONS & VOLUME DISCOUNTS */}
        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
                <Percent className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-stone-900">6. อุปกรณ์เสริม (Add-ons) & โปรส่วนลดตามจำนวน</h3>
                <p className="text-[11px] text-stone-500">
                  Add-on มีระบบตัดสต็อก Atomic แยกรายการ ส่วนโปรส่วนลดคำนวณอัตโนมัติทั้งตะกร้าฝั่ง Server
                </p>
              </div>
            </div>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            {/* Custom Add-ons */}
            <div className="space-y-2.5 rounded-xl border border-stone-200 bg-stone-50/60 p-3.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-stone-800">อุปกรณ์เสริม (Custom Add-ons)</h4>
                <button
                  type="button"
                  onClick={() => {
                    const next: ShopAddonItem = {
                      id: `addon-${Date.now().toString(36).slice(-5)}`,
                      label: 'กล่องของขวัญ / พวงคล้องพิเศษ',
                      price: 29,
                      cost: 10,
                      stock: 30,
                      enabled: true,
                      appliesTo: 'all',
                    };
                    updateField('customAddons', [...(form.customAddons || []), next]);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-800"
                >
                  <Plus className="h-3 w-3" />
                  เพิ่ม Add-on
                </button>
              </div>
              {(form.customAddons || []).length === 0 && (
                <p className="text-[11px] text-stone-500">ยังไม่มีอุปกรณ์เสริมเพิ่มเติม</p>
              )}
              {(form.customAddons || []).map((addon) => (
                <div key={addon.id} className="rounded-xl border border-stone-200 bg-white p-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      value={addon.label}
                      onChange={(e) =>
                        updateField(
                          'customAddons',
                          (form.customAddons || []).map((a) =>
                            a.id === addon.id ? { ...a, label: e.target.value } : a,
                          ),
                        )
                      }
                      className="w-full rounded-lg border border-stone-300 px-2 py-1 text-xs font-semibold"
                    />
                    <label className="flex shrink-0 items-center gap-1 text-[11px]">
                      <input
                        type="checkbox"
                        checked={addon.enabled}
                        onChange={(e) =>
                          updateField(
                            'customAddons',
                            (form.customAddons || []).map((a) =>
                              a.id === addon.id ? { ...a, enabled: e.target.checked } : a,
                            ),
                          )
                        }
                        className="h-3.5 w-3.5 accent-emerald-700"
                      />
                      ขาย
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        updateField(
                          'customAddons',
                          (form.customAddons || []).filter((a) => a.id !== addon.id),
                        )
                      }
                      className="rounded-lg border border-rose-200 bg-rose-50 p-1 text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="mt-2 grid grid-cols-4 gap-2">
                    <div>
                      <label className="text-[10px] text-stone-500">ราคา (+฿)</label>
                      <input
                        type="number"
                        min={0}
                        value={addon.price}
                        onChange={(e) =>
                          updateField(
                            'customAddons',
                            (form.customAddons || []).map((a) =>
                              a.id === addon.id ? { ...a, price: Math.max(0, Number(e.target.value) || 0) } : a,
                            ),
                          )
                        }
                        className="mt-0.5 w-full rounded-lg border border-stone-200 px-2 py-1 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-stone-500">ต้นทุน (฿)</label>
                      <input
                        type="number"
                        min={0}
                        value={addon.cost}
                        onChange={(e) =>
                          updateField(
                            'customAddons',
                            (form.customAddons || []).map((a) =>
                              a.id === addon.id ? { ...a, cost: Math.max(0, Number(e.target.value) || 0) } : a,
                            ),
                          )
                        }
                        className="mt-0.5 w-full rounded-lg border border-stone-200 px-2 py-1 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-stone-500">สต็อก (-1=ไม่อั้น)</label>
                      <input
                        type="number"
                        value={addon.stock}
                        onChange={(e) =>
                          updateField(
                            'customAddons',
                            (form.customAddons || []).map((a) =>
                              a.id === addon.id ? { ...a, stock: Math.round(Number(e.target.value) || 0) } : a,
                            ),
                          )
                        }
                        className="mt-0.5 w-full rounded-lg border border-stone-200 px-2 py-1 text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-stone-500">ใช้กับสินค้า</label>
                      <select
                        value={addon.appliesTo}
                        onChange={(e) =>
                          updateField(
                            'customAddons',
                            (form.customAddons || []).map((a) =>
                              a.id === addon.id
                                ? { ...a, appliesTo: e.target.value as ShopAddonItem['appliesTo'] }
                                : a,
                            ),
                          )
                        }
                        className="mt-0.5 w-full rounded-lg border border-stone-200 bg-white px-2 py-1 text-xs"
                      >
                        <option value="all">ทั้งหมด</option>
                        <option value="keychain">พวงกุญแจ</option>
                        <option value="coaster">ที่รองแก้ว</option>
                      </select>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Volume Discounts */}
            <div className="space-y-2.5 rounded-xl border border-stone-200 bg-stone-50/60 p-3.5">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-stone-800">โปรโมชั่นส่วนลดตามจำนวน (Volume Discounts)</h4>
                <button
                  type="button"
                  onClick={() => {
                    const next: VolumeDiscountTier = {
                      minQty: 5,
                      discountPercent: 10,
                      label: 'สั่ง 5 ชิ้นขึ้นไป ลด 10%',
                    };
                    updateField('volumeDiscounts', [...(form.volumeDiscounts || []), next]);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-amber-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-amber-800"
                >
                  <Plus className="h-3 w-3" />
                  เพิ่มโปรส่วนลด
                </button>
              </div>
              {(form.volumeDiscounts || []).length === 0 && (
                <p className="text-[11px] text-stone-500">ยังไม่มีขั้นส่วนลดตามจำนวนสั่งซื้อ</p>
              )}
              {(form.volumeDiscounts || []).map((tier, idx) => (
                <div key={idx} className="grid grid-cols-12 items-end gap-2 rounded-xl border border-stone-200 bg-white p-2.5 text-xs">
                  <div className="col-span-3">
                    <label className="text-[10px] text-stone-500">ขั้นต่ำ (ชิ้น)</label>
                    <input
                      type="number"
                      min={2}
                      value={tier.minQty}
                      onChange={(e) =>
                        updateField(
                          'volumeDiscounts',
                          (form.volumeDiscounts || []).map((t, i) =>
                            i === idx ? { ...t, minQty: Math.max(2, Number(e.target.value) || 2) } : t,
                          ),
                        )
                      }
                      className="mt-0.5 w-full rounded-lg border border-stone-200 px-2 py-1 text-xs"
                    />
                  </div>
                  <div className="col-span-3">
                    <label className="text-[10px] text-stone-500">ลด (%)</label>
                    <input
                      type="number"
                      min={1}
                      max={80}
                      value={tier.discountPercent}
                      onChange={(e) =>
                        updateField(
                          'volumeDiscounts',
                          (form.volumeDiscounts || []).map((t, i) =>
                            i === idx
                              ? { ...t, discountPercent: Math.min(80, Math.max(1, Number(e.target.value) || 1)) }
                              : t,
                          ),
                        )
                      }
                      className="mt-0.5 w-full rounded-lg border border-stone-200 px-2 py-1 text-xs"
                    />
                  </div>
                  <div className="col-span-5">
                    <label className="text-[10px] text-stone-500">ป้ายโปรโมชั่น</label>
                    <input
                      type="text"
                      value={tier.label || ''}
                      onChange={(e) =>
                        updateField(
                          'volumeDiscounts',
                          (form.volumeDiscounts || []).map((t, i) =>
                            i === idx ? { ...t, label: e.target.value } : t,
                          ),
                        )
                      }
                      className="mt-0.5 w-full rounded-lg border border-stone-200 px-2 py-1 text-xs"
                    />
                  </div>
                  <div className="col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        updateField(
                          'volumeDiscounts',
                          (form.volumeDiscounts || []).filter((_, i) => i !== idx),
                        )
                      }
                      className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Bottom Save Confirmation Bar */}
        <div className="flex items-center justify-end gap-3 pb-2">
          {!dirty && (
            <span className="flex items-center gap-1 text-xs font-medium text-emerald-700">
              <Check className="h-4 w-4" />
              ข้อมูลตรงกับระบบล่าสุดแล้ว
            </span>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveAll}
            className="flex items-center gap-2 rounded-xl bg-amber-700 px-6 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-amber-800 disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            บันทึกการตั้งค่าร้าน & สต็อกทั้งหมด
          </button>
        </div>

        {/* SECTION 5: USER MANAGEMENT & AUDIT LOGS (Owner only) */}
        {currentUser && currentUser.role === 'owner' && onRefreshAuth && (
          <div className="pb-6">
            <UserManagementPanel
              currentUser={currentUser}
              onShowToast={onShowToast}
              onRefreshAuth={onRefreshAuth}
            />
          </div>
        )}
      </div>
    </div>
  );
}
