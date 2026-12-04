import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCopy,
  Cloud,
  CloudOff,
  Copy,
  Crosshair,
  Download,
  ExternalLink,
  Eye,
  FileCode2,
  FileSpreadsheet,
  HardDrive,
  Layers,
  Loader2,
  Maximize2,
  Pencil,
  PenTool,
  Plus,
  QrCode,
  Receipt,
  RefreshCw,
  Search,
  Sparkles,
  Store,
  Tag,
  Trash2,
  Truck,
  Upload,
  Wifi,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { GOOGLE_APPS_SCRIPT_CODE } from '../data/appsScriptTemplate';
import type {
  DeliveryMethod,
  NfcLinkItem,
  OrderDraftFromStudio,
  OrderItem,
  OrderStatus,
  OrderSummary,
  PaymentStatus,
  PublicSettings,
  StorageStatusResponse,
  UserRole,
} from '../types';
import { fileToDataUrl, resizeImageForUpload } from '../utils/imageProcessing';
import {
  NFC_LABEL_PRESETS,
  NTAG213_MAX_BYTES,
  estimateNdefUriBytes,
  estimateTotalNtag213Bytes,
  formatNfcLinksSummary,
  normalizeOrderNfcLinks,
} from '../utils/nfcHelpers';
import { buildPromptPayPayload, formatPromptPayIdDisplay } from '../utils/promptPay';
import { withUrlBase } from '../utils/urlBase';

interface OrderTrackerProps {
  orders: OrderItem[];
  summary: OrderSummary;
  settings: PublicSettings | null;
  draft: OrderDraftFromStudio | null;
  onClearDraft: () => void;
  onOrdersChanged: (orders: OrderItem[], summary: OrderSummary) => void;
  onRefreshOrders: () => Promise<void> | void;
  onSettingsUpdated: (settings: PublicSettings) => void;
  onOpenOrderInStudio: (orderId: string, options?: { designId?: string; createNew?: boolean }) => void;
  onOpenStoreSettings: () => void;
  onSendOrderToJig: (order: OrderItem, options?: { designId?: string; loadAllDesigns?: boolean }) => void;
  onShowToast: (msg: string) => void;
  openSheetModalNonce?: number;
  userRole?: UserRole;
}

const STATUS_META: Record<OrderStatus, { label: string; badge: string; next?: OrderStatus; nextLabel?: string }> = {
  pending: {
    label: 'รอทำ',
    badge: 'bg-amber-100 text-amber-900 border-amber-200',
    next: 'lasering',
    nextLabel: 'เริ่มยิงเลเซอร์',
  },
  lasering: {
    label: 'กำลังยิงเลเซอร์',
    badge: 'bg-sky-100 text-sky-900 border-sky-200',
    next: 'nfc',
    nextLabel: 'ไปเขียน NFC',
  },
  nfc: {
    label: 'รอเขียน NFC',
    badge: 'bg-violet-100 text-violet-900 border-violet-200',
    next: 'done',
    nextLabel: 'เสร็จส่งลูกค้า',
  },
  done: {
    label: 'เสร็จแล้ว',
    badge: 'bg-emerald-100 text-emerald-900 border-emerald-200',
  },
  cancelled: {
    label: 'ยกเลิก',
    badge: 'bg-stone-200 text-stone-600 border-stone-300',
  },
};

const PAYMENT_META: Record<PaymentStatus, { label: string; badge: string }> = {
  unpaid: { label: 'ยังไม่จ่าย', badge: 'bg-rose-50 text-rose-700 border-rose-200' },
  transfer: { label: 'โอน/QR แล้ว', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  cash: { label: 'เงินสดแล้ว', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
};

const WOOD_SHAPE_OPTIONS = [
  'สี่เหลี่ยมมุมมน',
  'สี่เหลี่ยมกลาง (ช่องจิ๊ก k2)',
  'ทรงวงรี',
  'สี่เหลี่ยมป้อม',
  'วงกลม',
  'ทรงหัวใจ',
  'ที่รองแก้วสี่เหลี่ยม (หลุมกลมตรงกลาง)',
  'ที่รองแก้ววงกลม (หลุมกลมตรงกลาง)',
];

const STYLE_TYPE_OPTIONS = [
  'การ์ตูน AI มินิมอล',
  'การ์ตูน AI จิบิ',
  'ลายเส้นสเก็ตช์',
  'ลายเซ็นลูกค้า',
  'ข้อความ / ไอคอน',
  'โลโก้ร้าน / อื่นๆ',
];

interface NewOrderItemDraft {
  localId: string;
  woodShape: string;
  styleType: string;
  engravedText: string;
  hasNfc: boolean;
  nfcLinks: NfcLinkItem[];
  quantity: number;
  unitPrice: number;
  unitCost: number;
  thumbnailDataUrl?: string;
  draftAssets?: Pick<
    OrderDraftFromStudio,
    'mockupDataUrl' | 'designSnapshot' | 'laserSvgParams' | 'rawImages'
  >;
}

function makeOrderItemId(): string {
  return `item-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function OrderTracker({
  orders,
  summary,
  settings,
  draft,
  onClearDraft,
  onOrdersChanged,
  onRefreshOrders,
  onSettingsUpdated,
  onOpenOrderInStudio,
  onOpenStoreSettings,
  onSendOrderToJig,
  onShowToast,
  openSheetModalNonce,
  userRole = 'owner',
}: OrderTrackerProps) {
  const isOwner = userRole === 'owner';
  const canEditDetails = userRole === 'owner' || userRole === 'staff';
  const defaultPrice = settings?.defaultUnitPrice ?? 100;
  const defaultCost = settings?.defaultUnitCost ?? 19;

  function computeShapePriceAndCost(shape: string, nfc: boolean, cfg: PublicSettings | null) {
    const isCoaster = shape.includes('ที่รองแก้ว');
    const kcPrice = cfg?.keychainPrice ?? 79;
    const nfcPrice = cfg?.nfcAddonPrice ?? 21;
    const csPrice = cfg?.coasterPrice ?? 149;
    const kcCost = cfg?.keychainCost ?? 10;
    const chipCost = cfg?.nfcChipCost ?? 9;
    const csCost = cfg?.coasterCost ?? 45;
    const matchedBlank = cfg?.blankCatalog?.find((b) => b.label === shape);

    const basePrice =
      matchedBlank && typeof matchedBlank.priceOverride === 'number'
        ? matchedBlank.priceOverride
        : isCoaster
          ? csPrice
          : kcPrice;

    return {
      isCoaster,
      price: basePrice + (!isCoaster && nfc ? nfcPrice : 0),
      cost: isCoaster ? csCost : kcCost + (nfc ? chipCost : 0),
    };
  }

  function createBlankOrderItem(cfg: PublicSettings | null): NewOrderItemDraft {
    const defaultShape = cfg?.blankCatalog?.[0]?.label || 'สี่เหลี่ยมมุมมน';
    const isCoaster = defaultShape.includes('ที่รองแก้ว');
    const defaultNfc = !isCoaster;
    const { price, cost } = computeShapePriceAndCost(defaultShape, defaultNfc, cfg);
    return {
      localId: makeOrderItemId(),
      woodShape: defaultShape,
      styleType: 'การ์ตูน AI มินิมอล',
      engravedText: '',
      hasNfc: defaultNfc,
      nfcLinks: [{ label: 'IG', url: '' }],
      quantity: 1,
      unitPrice: price,
      unitCost: cost,
    };
  }

  // Form state
  const [customerName, setCustomerName] = useState('');
  const [contact, setContact] = useState('');
  const [orderItems, setOrderItems] = useState<NewOrderItemDraft[]>(() => [createBlankOrderItem(settings)]);
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('transfer');
  const [paymentSlipDataUrl, setPaymentSlipDataUrl] = useState<string>('');
  const [promptPayQrDataUrl, setPromptPayQrDataUrl] = useState<string>('');
  const [showQrModal, setShowQrModal] = useState(false);
  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryMethod>('pickup');
  const [shippingAddress, setShippingAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const formSlipInputRef = useRef<HTMLInputElement | null>(null);
  const detailSlipInputRef = useRef<HTMLInputElement | null>(null);

  // Filter / Search / Sync state
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | OrderStatus>('all');
  const [quickFilter, setQuickFilter] = useState<'all' | 'no_design' | 'has_slip' | 'unpaid' | 'shipping'>('all');
  const [syncingAll, setSyncingAll] = useState(false);
  const [refreshingList, setRefreshingList] = useState(false);
  const [showSheetModal, setShowSheetModal] = useState(false);
  const [storageStatus, setStorageStatus] = useState<StorageStatusResponse | null>(null);
  const [showCleanupModal, setShowCleanupModal] = useState(false);
  const [cleanupOnlySynced, setCleanupOnlySynced] = useState(false);
  const [cleaningStorage, setCleaningStorage] = useState(false);
  const [viewingOrderId, setViewingOrderId] = useState<string | null>(null);
  const [viewingSlipOrder, setViewingSlipOrder] = useState<OrderItem | null>(null);
  const [slipZoomed, setSlipZoomed] = useState(false);
  const [detailSlipUploading, setDetailSlipUploading] = useState(false);
  const [updatingSlipPayment, setUpdatingSlipPayment] = useState(false);
  const [editingNfcOrderId, setEditingNfcOrderId] = useState<string | null>(null);
  const [editingNfcLinks, setEditingNfcLinks] = useState<NfcLinkItem[]>([]);
  const [savingNfcEdit, setSavingNfcEdit] = useState(false);

  const viewingOrder = useMemo(
    () => (viewingOrderId ? orders.find((o) => o.id === viewingOrderId) ?? null : null),
    [orders, viewingOrderId],
  );

  // Inline order details editor state
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<{
    customerName: string;
    contact: string;
    woodShape: string;
    styleType: string;
    engravedText: string;
    quantity: number;
    unitPrice: number;
    unitCost: number;
    notes: string;
  }>({
    customerName: '',
    contact: '',
    woodShape: 'สี่เหลี่ยมมุมมน',
    styleType: 'การ์ตูน AI มินิมอล',
    engravedText: '',
    quantity: 1,
    unitPrice: defaultPrice,
    unitCost: defaultCost,
    notes: '',
  });
  const [savingOrderEdit, setSavingOrderEdit] = useState(false);

  const woodShapeOptions = useMemo(() => {
    const base =
      settings?.blankCatalog && settings.blankCatalog.length > 0
        ? settings.blankCatalog.map((b) => b.label)
        : WOOD_SHAPE_OPTIONS;
    const extra: string[] = [];
    const seen = new Set(base);
    for (const item of orderItems) {
      if (item.woodShape && !seen.has(item.woodShape)) {
        seen.add(item.woodShape);
        extra.push(item.woodShape);
      }
    }
    return [...extra, ...base];
  }, [settings?.blankCatalog, orderItems]);

  // Apply pre-filled draft when coming from Keychain Studio
  useEffect(() => {
    if (!draft) return;
    setOrderItems((prev) => {
      const first = prev[0] ?? createBlankOrderItem(settings);
      const isCoaster = draft.woodShape.includes('ที่รองแก้ว');
      const nextNfc = isCoaster ? false : first.hasNfc;
      const { price, cost } = computeShapePriceAndCost(draft.woodShape, nextNfc, settings);
      const updatedFirst: NewOrderItemDraft = {
        ...first,
        woodShape: draft.woodShape,
        styleType: draft.styleType,
        engravedText: draft.engravedText,
        hasNfc: nextNfc,
        unitPrice: price,
        unitCost: cost,
        thumbnailDataUrl: draft.thumbnailDataUrl,
        draftAssets: {
          mockupDataUrl: draft.mockupDataUrl,
          designSnapshot: draft.designSnapshot,
          laserSvgParams: draft.laserSvgParams,
          rawImages: draft.rawImages,
        },
      };
      return [updatedFirst, ...prev.slice(1)];
    });
  }, [draft]);

  useEffect(() => {
    if (!settings) return;
    setOrderItems((prev) =>
      prev.map((item) => {
        const { price, cost } = computeShapePriceAndCost(item.woodShape, item.hasNfc, settings);
        return { ...item, unitPrice: price, unitCost: cost };
      }),
    );
  }, [
    settings?.keychainPrice,
    settings?.nfcAddonPrice,
    settings?.coasterPrice,
    settings?.keychainCost,
    settings?.nfcChipCost,
    settings?.coasterCost,
  ]);

  function updateOrderItem(localId: string, updater: (item: NewOrderItemDraft) => NewOrderItemDraft) {
    setOrderItems((prev) => prev.map((it) => (it.localId === localId ? updater(it) : it)));
  }

  function handleChangeItemWoodShape(localId: string, nextShape: string) {
    updateOrderItem(localId, (item) => {
      const isCoaster = nextShape.includes('ที่รองแก้ว');
      const nextNfc = isCoaster ? false : item.hasNfc;
      const { price, cost } = computeShapePriceAndCost(nextShape, nextNfc, settings);
      return {
        ...item,
        woodShape: nextShape,
        hasNfc: nextNfc,
        unitPrice: price,
        unitCost: cost,
      };
    });
  }

  function handleToggleItemNfc(localId: string, checked: boolean) {
    updateOrderItem(localId, (item) => {
      const { price, cost } = computeShapePriceAndCost(item.woodShape, checked, settings);
      return {
        ...item,
        hasNfc: checked,
        unitPrice: price,
        unitCost: cost,
      };
    });
  }

  function handleAddOrderItem() {
    setOrderItems((prev) => [...prev, createBlankOrderItem(settings)]);
  }

  function handleDuplicateOrderItem(localId: string) {
    setOrderItems((prev) => {
      const src = prev.find((it) => it.localId === localId);
      if (!src) return prev;
      const copy: NewOrderItemDraft = {
        ...src,
        localId: makeOrderItemId(),
        nfcLinks: src.nfcLinks.map((l) => ({ ...l })),
        thumbnailDataUrl: undefined,
        draftAssets: undefined,
      };
      const idx = prev.findIndex((it) => it.localId === localId);
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
  }

  function handleRemoveOrderItem(localId: string) {
    setOrderItems((prev) => (prev.length > 1 ? prev.filter((it) => it.localId !== localId) : prev));
  }

  async function handleManualRefresh() {
    setRefreshingList(true);
    try {
      await onRefreshOrders();
    } finally {
      setRefreshingList(false);
    }
  }

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const shippingFeeVal = deliveryMethod === 'shipping' ? (settings?.shippingFee ?? 50) : 0;
      const resolvedName = customerName.trim() || 'ลูกค้าหน้าร้าน';
      const resolvedAddr = deliveryMethod === 'shipping' ? shippingAddress.trim() : '';

      const payloads = orderItems.map((item, idx) => {
        const cleanedNfcLinks = item.hasNfc
          ? item.nfcLinks.map((l) => ({ label: l.label.trim(), url: l.url.trim() })).filter((l) => l.url.length > 0)
          : [];
        return {
          customerName: resolvedName,
          contact,
          woodShape: item.woodShape,
          styleType: item.styleType,
          engravedText: item.engravedText,
          hasNfc: item.hasNfc,
          nfcLinks: cleanedNfcLinks,
          nfcLink: formatNfcLinksSummary(cleanedNfcLinks),
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          unitCost: item.unitCost,
          paymentStatus,
          paymentSlipDataUrl: idx === 0 && paymentStatus === 'transfer' && paymentSlipDataUrl ? paymentSlipDataUrl : undefined,
          deliveryMethod,
          shippingFee: idx === 0 ? shippingFeeVal : 0,
          shippingAddress: resolvedAddr,
          notes,
          thumbnailDataUrl: item.thumbnailDataUrl,
          mockupDataUrl: item.draftAssets?.mockupDataUrl,
          designSnapshot: item.draftAssets?.designSnapshot,
          laserSvgParams: item.draftAssets?.laserSvgParams,
          rawImages: item.draftAssets?.rawImages,
        };
      });

      let createdOrders: OrderItem[] = [];
      let nextAllOrders: OrderItem[] = orders;
      let nextSummary: OrderSummary = summary;

      if (payloads.length === 1) {
        const res = await fetch(withUrlBase('/api/orders'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payloads[0]),
        });
        const data = (await res.json()) as { order?: OrderItem; summary?: OrderSummary; error?: string };
        if (!res.ok || !data.order || !data.summary) {
          throw new Error(data.error || 'บันทึกออเดอร์ไม่สำเร็จ');
        }
        createdOrders = [data.order];
        nextAllOrders = [data.order, ...orders];
        nextSummary = data.summary;
      } else {
        const res = await fetch(withUrlBase('/api/orders/batch'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: payloads }),
        });

        if (res.status === 404) {
          // Fallback if live server hasn't restarted yet
          let leadQueueNo = '';
          for (let i = 0; i < payloads.length; i++) {
            const p = {
              ...payloads[i],
              ...(i > 0 && leadQueueNo ? { orderGroup: `${leadQueueNo} (${i + 1}/${payloads.length})` } : {}),
            };
            const singleRes = await fetch(withUrlBase('/api/orders'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(p),
            });
            const singleData = (await singleRes.json()) as {
              order?: OrderItem;
              summary?: OrderSummary;
              error?: string;
            };
            if (!singleRes.ok || !singleData.order || !singleData.summary) {
              throw new Error(singleData.error || 'บันทึกรายการไม่สำเร็จ');
            }
            if (i === 0) leadQueueNo = singleData.order.queueNo;
            createdOrders.push(singleData.order);
            nextAllOrders = [singleData.order, ...nextAllOrders];
            nextSummary = singleData.summary;
          }
        } else {
          const data = (await res.json()) as {
            created?: OrderItem[];
            orders?: OrderItem[];
            summary?: OrderSummary;
            error?: string;
          };
          if (!res.ok || !data.created || !data.orders || !data.summary) {
            throw new Error(data.error || 'บันทึกหลายรายการไม่สำเร็จ');
          }
          createdOrders = data.created;
          nextAllOrders = data.orders;
          nextSummary = data.summary;
        }
      }

      onOrdersChanged(nextAllOrders, nextSummary);
      setCustomerName('');
      setContact('');
      setOrderItems([createBlankOrderItem(settings)]);
      setPaymentSlipDataUrl('');
      setDeliveryMethod('pickup');
      setShippingAddress('');
      setNotes('');
      onClearDraft();

      const qLabel = createdOrders.map((o) => o.queueNo).join(', ');
      const anySyncFail = createdOrders.find((o) => settings?.sheetWebhookUrl && o.syncError);
      const anySyncPending = createdOrders.some((o) => settings?.sheetWebhookUrl && o.syncPending);
      const allSynced = createdOrders.length > 0 && createdOrders.every((o) => o.sheetSynced && !o.syncError);
      if (anySyncFail) {
        onShowToast(`จดคิว ${qLabel} แล้ว (ซิงค์ชีตไม่สำเร็จ: ${anySyncFail.syncError || 'ตรวจสอบลิงก์'})`);
      } else if (anySyncPending) {
        onShowToast(`จดคิว ${qLabel} แล้ว (กำลังซิงค์ชีต/Drive เบื้องหลัง...)`);
      } else if (allSynced) {
        onShowToast(`จดคิว ${qLabel} และส่งขึ้น Google Sheets แล้ว!`);
      } else {
        onShowToast(
          createdOrders.length > 1
            ? `จดครบทั้ง ${createdOrders.length} แบบ (${qLabel}) เรียบร้อย`
            : `จดคิว ${qLabel} เรียบร้อย`,
        );
      }
      void fetchStorageStatus();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUpdateOrder(
    id: string,
    patch: {
      status?: OrderStatus;
      paymentStatus?: PaymentStatus;
      paymentSlipDataUrl?: string;
      nfcLinks?: NfcLinkItem[];
      customerName?: string;
      contact?: string;
      woodShape?: string;
      styleType?: string;
      engravedText?: string;
      quantity?: number;
      unitPrice?: number;
      unitCost?: number;
      notes?: string;
    },
  ) {
    try {
      const res = await fetch(withUrlBase(`/api/orders/${encodeURIComponent(id)}`), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = (await res.json()) as { order?: OrderItem; summary?: OrderSummary; error?: string };
      if (!res.ok || !data.order || !data.summary) {
        throw new Error(data.error || 'อัปเดตไม่สำเร็จ');
      }
      onOrdersChanged(
        orders.map((o) => (o.id === id ? data.order! : o)),
        data.summary,
      );
      if (viewingSlipOrder?.id === id) {
        setViewingSlipOrder(data.order);
      }
      return true;
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'อัปเดตไม่สำเร็จ');
      return false;
    }
  }

  async function handleUploadSlipForOrder(orderId: string, file: File) {
    setDetailSlipUploading(true);
    try {
      const raw = await fileToDataUrl(file);
      let payloadUrl = raw;
      try {
        payloadUrl = await resizeImageForUpload(raw, 1440);
      } catch {
        // use raw data url if resize fails
      }
      const ok = await handleUpdateOrder(orderId, { paymentSlipDataUrl: payloadUrl });
      if (ok) {
        onShowToast('แนบรูปสลิปโอนเงินเข้าออเดอร์แล้ว');
      }
    } catch {
      onShowToast('ไม่สามารถอ่านไฟล์รูปสลิปนี้ได้');
    } finally {
      setDetailSlipUploading(false);
    }
  }

  function getOrderGroupSiblings(targetOrder: OrderItem): OrderItem[] {
    const prefix = targetOrder.orderGroup?.split(' ')[0];
    if (!prefix) return [targetOrder];
    const matched = orders.filter((o) => o.orderGroup?.split(' ')[0] === prefix);
    return matched.length > 0 ? matched : [targetOrder];
  }

  async function handleSetGroupPaymentStatus(targetOrder: OrderItem, nextPayment: PaymentStatus) {
    const targets = getOrderGroupSiblings(targetOrder);
    setUpdatingSlipPayment(true);
    try {
      const updatedMap = new Map<string, OrderItem>();
      let latestSummary: OrderSummary = summary;
      for (const ord of targets) {
        const res = await fetch(withUrlBase(`/api/orders/${encodeURIComponent(ord.id)}`), {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ paymentStatus: nextPayment }),
        });
        const data = (await res.json()) as { order?: OrderItem; summary?: OrderSummary; error?: string };
        if (!res.ok || !data.order || !data.summary) {
          throw new Error(data.error || 'อัปเดตสถานะชำระเงินไม่สำเร็จ');
        }
        updatedMap.set(ord.id, data.order);
        latestSummary = data.summary;
      }

      onOrdersChanged(
        orders.map((o) => updatedMap.get(o.id) ?? o),
        latestSummary,
      );
      const refreshedTarget = updatedMap.get(targetOrder.id);
      if (refreshedTarget) {
        setViewingSlipOrder(refreshedTarget);
      }
      const qLabel = targets.map((t) => t.queueNo).join(', ');
      onShowToast(
        nextPayment === 'transfer'
          ? `ยืนยันยอดโอนคิว ${qLabel} แล้ว ✓`
          : `เปลี่ยนสถานะคิว ${qLabel} เป็นยังไม่จ่ายแล้ว`,
      );
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'อัปเดตไม่สำเร็จ');
    } finally {
      setUpdatingSlipPayment(false);
    }
  }

  async function handleSaveInlineNfc(orderId: string) {
    setSavingNfcEdit(true);
    try {
      const cleaned = editingNfcLinks
        .map((l) => ({ label: l.label.trim(), url: l.url.trim() }))
        .filter((l) => l.url.length > 0);
      const ok = await handleUpdateOrder(orderId, { nfcLinks: cleaned });
      if (ok) {
        setEditingNfcOrderId(null);
        setEditingNfcLinks([]);
        onShowToast('บันทึกลิงก์ NFC ใหม่เรียบร้อยแล้ว');
      }
    } finally {
      setSavingNfcEdit(false);
    }
  }

  function startEditingOrder(order: OrderItem) {
    if (editingOrderId === order.id) {
      setEditingOrderId(null);
      return;
    }
    setEditingOrderId(order.id);
    setEditForm({
      customerName: order.customerName,
      contact: order.contact || '',
      woodShape: order.woodShape,
      styleType: order.styleType,
      engravedText: order.engravedText || '',
      quantity: order.quantity,
      unitPrice: order.unitPrice,
      unitCost: order.unitCost,
      notes: order.notes || '',
    });
  }

  async function handleSaveOrderEdit(orderId: string) {
    setSavingOrderEdit(true);
    try {
      const ok = await handleUpdateOrder(orderId, {
        customerName: editForm.customerName.trim() || 'ลูกค้าหน้าร้าน',
        contact: editForm.contact.trim(),
        woodShape: editForm.woodShape,
        styleType: editForm.styleType,
        engravedText: editForm.engravedText.trim(),
        quantity: Math.max(1, Math.round(Number(editForm.quantity) || 1)),
        unitPrice: Math.max(0, Number(editForm.unitPrice) || 0),
        unitCost: Math.max(0, Number(editForm.unitCost) || 0),
        notes: editForm.notes.trim(),
      });
      if (ok) {
        setEditingOrderId(null);
        onShowToast('แก้ไขข้อมูลออเดอร์เรียบร้อยแล้ว');
      }
    } finally {
      setSavingOrderEdit(false);
    }
  }

  async function handleDeleteOrder(id: string, queueNo: string) {
    try {
      const res = await fetch(withUrlBase(`/api/orders/${encodeURIComponent(id)}`), { method: 'DELETE' });
      const data = (await res.json()) as { orders?: OrderItem[]; summary?: OrderSummary; error?: string };
      if (!res.ok || !data.orders || !data.summary) {
        throw new Error(data.error || 'ลบรายการไม่สำเร็จ');
      }
      onOrdersChanged(data.orders, data.summary);
      onShowToast(`ลบคิว ${queueNo} แล้ว`);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'ลบไม่สำเร็จ');
    }
  }

  async function handleDeleteOrderDesignVariant(orderId: string, designId: string, label: string) {
    try {
      const res = await fetch(
        withUrlBase(`/api/orders/${encodeURIComponent(orderId)}/designs/${encodeURIComponent(designId)}`),
        { method: 'DELETE' },
      );
      const data = (await res.json()) as { order?: OrderItem; summary?: OrderSummary; error?: string };
      if (!res.ok || !data.order || !data.summary) {
        throw new Error(data.error || 'ลบแบบไม่สำเร็จ');
      }
      onOrdersChanged(
        orders.map((o) => (o.id === data.order!.id ? data.order! : o)),
        data.summary,
      );
      onShowToast(`ลบ "${label}" ออกจากคิว ${data.order.queueNo} แล้ว`);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'ลบแบบไม่สำเร็จ');
    }
  }

  async function handleSyncAllToSheet() {
    if (!settings?.sheetWebhookUrl) {
      setShowSheetModal(true);
      return;
    }
    setSyncingAll(true);
    try {
      const res = await fetch(withUrlBase('/api/orders/sync-sheet'), { method: 'POST' });
      const data = (await res.json()) as { orders?: OrderItem[]; message?: string; error?: string };
      if (!res.ok || !data.orders) {
        throw new Error(data.error || 'ซิงค์ชีตไม่สำเร็จ');
      }
      onOrdersChanged(data.orders, summary);
      onShowToast(data.message || 'ซิงค์ลง Google Sheets เรียบร้อย!');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'ซิงค์ชีตไม่สำเร็จ');
    } finally {
      setSyncingAll(false);
    }
  }

  function handleCycleStatus(order: OrderItem) {
    const meta = STATUS_META[order.status];
    let nextStatus = meta.next;
    // Skip NFC step if order has no NFC chip
    if (nextStatus === 'nfc' && !order.hasNfc) {
      nextStatus = 'done';
    }
    if (nextStatus) {
      handleUpdateOrder(order.id, { status: nextStatus });
    }
  }

  function handleCyclePayment(order: OrderItem) {
    const cycle: Record<PaymentStatus, PaymentStatus> = {
      unpaid: 'transfer',
      transfer: 'cash',
      cash: 'unpaid',
    };
    handleUpdateOrder(order.id, { paymentStatus: cycle[order.paymentStatus] });
  }

  const noDesignCount = useMemo(
    () => orders.filter((o) => o.status !== 'cancelled' && !o.hasDesignFile && !(o.designs && o.designs.length > 0)).length,
    [orders],
  );
  const slipOrders = useMemo(() => orders.filter((o) => Boolean(o.hasPaymentSlip)), [orders]);
  const unpaidCount = useMemo(() => orders.filter((o) => o.paymentStatus === 'unpaid').length, [orders]);
  const shippingCount = useMemo(() => orders.filter((o) => o.deliveryMethod === 'shipping').length, [orders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (quickFilter === 'no_design' && (o.hasDesignFile || (o.designs && o.designs.length > 0))) return false;
      if (quickFilter === 'has_slip' && !o.hasPaymentSlip) return false;
      if (quickFilter === 'unpaid' && o.paymentStatus !== 'unpaid') return false;
      if (quickFilter === 'shipping' && o.deliveryMethod !== 'shipping') return false;
      if (!q) return true;
      return (
        o.queueNo.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.contact.toLowerCase().includes(q) ||
        o.engravedText.toLowerCase().includes(q) ||
        o.nfcLink.toLowerCase().includes(q) ||
        (o.shippingAddress || '').toLowerCase().includes(q) ||
        Boolean(o.nfcLinks?.some((l) => l.label.toLowerCase().includes(q) || l.url.toLowerCase().includes(q)))
      );
    });
  }, [orders, searchQuery, statusFilter, quickFilter]);

  function formatStorageBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
    const gb = bytes / (1024 * 1024 * 1024);
    if (gb >= 1) return `${gb.toFixed(1)} GB`;
    const mb = bytes / (1024 * 1024);
    if (mb >= 0.1) return `${mb.toFixed(1)} MB`;
    const kb = Math.max(1, Math.round(bytes / 1024));
    return `${kb} KB`;
  }

  async function fetchStorageStatus() {
    if (!canEditDetails) return;
    try {
      const res = await fetch(withUrlBase('/api/storage/status'));
      if (!res.ok) return;
      const data = (await res.json()) as StorageStatusResponse;
      setStorageStatus(data);
    } catch {
      // ignore background status check failure
    }
  }

  const sheetLinked = Boolean(settings?.sheetWebhookUrl);

  useEffect(() => {
    void fetchStorageStatus();
  }, [orders.length]);

  useEffect(() => {
    if (openSheetModalNonce && openSheetModalNonce > 0) {
      setShowSheetModal(true);
    }
  }, [openSheetModalNonce]);

  useEffect(() => {
    if (!sheetLinked) {
      setCleanupOnlySynced(false);
    }
  }, [sheetLinked]);

  async function handleCleanupStorage() {
    setCleaningStorage(true);
    try {
      const res = await fetch(withUrlBase('/api/storage/cleanup'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ onlySynced: sheetLinked && cleanupOnlySynced }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        cleanedOrders?: number;
        freedBytes?: number;
        orders?: OrderItem[];
        summary?: OrderSummary;
        storage?: StorageStatusResponse;
        error?: string;
      };
      if (!res.ok || !data.orders || !data.summary) {
        throw new Error(data.error || 'ล้างไฟล์รูปไม่สำเร็จ');
      }
      onOrdersChanged(data.orders, data.summary);
      if (data.storage) setStorageStatus(data.storage);
      setShowCleanupModal(false);
      onShowToast(
        data.cleanedOrders && data.cleanedOrders > 0
          ? `ล้างไฟล์รูปคิวที่เสร็จแล้ว ${data.cleanedOrders} คิว คืนพื้นที่ ${formatStorageBytes(data.freedBytes || 0)}`
          : 'ไม่มีไฟล์รูปที่เข้าเงื่อนไขสำหรับล้างในขณะนี้',
      );
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'ล้างไฟล์รูปไม่สำเร็จ');
    } finally {
      setCleaningStorage(false);
    }
  }
  const totalPieces = orderItems.reduce((sum, it) => sum + Math.max(1, it.quantity || 1), 0);
  const itemsSubtotal = orderItems.reduce(
    (sum, it) => sum + Math.max(1, it.quantity || 1) * Math.max(0, it.unitPrice || 0),
    0,
  );
  const itemsCost = orderItems.reduce(
    (sum, it) => sum + Math.max(1, it.quantity || 1) * Math.max(0, it.unitCost || 0),
    0,
  );
  const shippingFeeVal = deliveryMethod === 'shipping' ? (settings?.shippingFee ?? 50) : 0;
  const grandTotal = itemsSubtotal + shippingFeeVal;
  const grandProfit = itemsSubtotal - itemsCost;
  const firstDraftItem = orderItems[0];

  useEffect(() => {
    if (paymentStatus !== 'transfer') return;
    if (settings?.promptPayCustomQrDataUrl) {
      setPromptPayQrDataUrl(settings.promptPayCustomQrDataUrl);
      return;
    }
    const payload = buildPromptPayPayload(settings?.promptPayId || '', grandTotal);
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
  }, [paymentStatus, grandTotal, settings?.promptPayCustomQrDataUrl, settings?.promptPayId]);

  useEffect(() => {
    if (!viewingOrderId && !viewingSlipOrder && !showQrModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (showQrModal) setShowQrModal(false);
      else if (viewingSlipOrder) {
        setViewingSlipOrder(null);
        setSlipZoomed(false);
      } else if (viewingOrderId) setViewingOrderId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewingOrderId, viewingSlipOrder, showQrModal]);

  return (
    <div className="flex flex-1 flex-col overflow-hidden lg:flex-row">
      {/* Left: Quick New Order Form */}
      <aside className="flex w-full shrink-0 flex-col border-b border-stone-200 bg-white lg:w-96 lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3">
          <div>
            <h2 className="text-sm font-bold text-stone-900">จดออเดอร์ใหม่</h2>
            <p className="text-[11px] text-stone-500">
              บันทึกคิวงานหน้าบูธ {sheetLinked ? '• ซิงค์ Google Sheets อัตโนมัติ' : '• เก็บในเครื่อง + ส่งออก CSV'}
            </p>
          </div>
          {firstDraftItem?.thumbnailDataUrl && (
            <button
              type="button"
              onClick={() => {
                updateOrderItem(firstDraftItem.localId, (it) => ({
                  ...it,
                  thumbnailDataUrl: undefined,
                  draftAssets: undefined,
                }));
                onClearDraft();
              }}
              className="text-[11px] text-stone-500 hover:text-rose-600"
            >
              ล้างแบบที่แนบ
            </button>
          )}
        </div>

        <form onSubmit={handleCreateOrder} className="flex-1 space-y-3 overflow-y-auto p-4 text-xs">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="font-semibold text-stone-700">ชื่อลูกค้า / คิว</label>
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="เช่น คุณเมย์ / น้องมิน"
                className="mt-1 w-full rounded-lg border border-stone-300 px-2.5 py-2 outline-none focus:border-amber-600"
              />
            </div>
            <div>
              <label className="font-semibold text-stone-700">เบอร์โทร / LINE / IG</label>
              <input
                type="text"
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                placeholder="เช่น 08x หรือ @line"
                className="mt-1 w-full rounded-lg border border-stone-300 px-2.5 py-2 outline-none focus:border-amber-600"
              />
            </div>
          </div>

          {/* Order Items Header */}
          <div className="flex items-center justify-between border-t border-stone-100 pt-2">
            <span className="font-bold text-stone-800">
              รายการในบิล ({orderItems.length} แบบ • {totalPieces} ชิ้น)
            </span>
            {orderItems.length < 20 && (
              <button
                type="button"
                onClick={handleAddOrderItem}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-950 hover:bg-amber-200"
              >
                <Plus className="h-3.5 w-3.5" />
                เพิ่มแบบอื่น
              </button>
            )}
          </div>

          <div className="space-y-3">
            {orderItems.map((item, itemIdx) => (
              <div
                key={item.localId}
                className={`space-y-2.5 ${
                  orderItems.length > 1 ? 'rounded-2xl border border-stone-200 bg-stone-50/50 p-3' : ''
                }`}
              >
                {orderItems.length > 1 && (
                  <div className="flex items-center justify-between border-b border-stone-200/80 pb-1.5">
                    <span className="font-bold text-amber-950">
                      แบบที่ {itemIdx + 1} ({item.quantity} ชิ้น • ฿{(item.quantity * item.unitPrice).toLocaleString()})
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleDuplicateOrderItem(item.localId)}
                        className="inline-flex items-center gap-0.5 rounded-md border border-stone-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-stone-700 hover:bg-stone-100"
                        title="คัดลอกรายการนี้เพื่อแก้ชื่อหรือทรง"
                      >
                        <Copy className="h-3 w-3" />
                        คัดลอก
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveOrderItem(item.localId)}
                        className="rounded-md p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                        title="ลบรายการนี้"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {item.thumbnailDataUrl && (
                  <div className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-2.5">
                    <img
                      src={withUrlBase(item.thumbnailDataUrl)}
                      alt="แบบพวงกุญแจ"
                      className="h-14 w-14 rounded-lg border border-amber-200 bg-white object-contain"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-bold text-amber-950">แนบแบบจากห้องออกแบบแล้ว</div>
                      <div className="truncate text-[11px] text-amber-800">
                        {item.woodShape} {item.engravedText ? `• "${item.engravedText}"` : ''}
                      </div>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="font-semibold text-stone-700">ทรงแผ่นไม้</label>
                    <select
                      value={item.woodShape}
                      onChange={(e) => handleChangeItemWoodShape(item.localId, e.target.value)}
                      className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 outline-none focus:border-amber-600"
                    >
                      {woodShapeOptions.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="font-semibold text-stone-700">สไตล์งาน</label>
                    <select
                      value={item.styleType}
                      onChange={(e) =>
                        updateOrderItem(item.localId, (it) => ({ ...it, styleType: e.target.value }))
                      }
                      className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 outline-none focus:border-amber-600"
                    >
                      {STYLE_TYPE_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="font-semibold text-stone-700">ข้อความ/ชื่อที่สลักบนไม้</label>
                  <input
                    type="text"
                    value={item.engravedText}
                    onChange={(e) =>
                      updateOrderItem(item.localId, (it) => ({ ...it, engravedText: e.target.value }))
                    }
                    placeholder="เช่น Mom ♡, ชื่อเล่น, วันครบรอบ"
                    className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-2 outline-none focus:border-amber-600"
                  />
                </div>

                {/* NFC Toggle + Multi-Link */}
                <div className="rounded-xl border border-stone-200 bg-stone-50/80 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex cursor-pointer items-center gap-1.5 font-semibold text-stone-800">
                      <input
                        type="checkbox"
                        checked={item.hasNfc}
                        onChange={(e) => handleToggleItemNfc(item.localId, e.target.checked)}
                        className="h-4 w-4 accent-amber-700"
                      />
                      <Wifi className="h-3.5 w-3.5 text-amber-700" />
                      ฝังชิป NFC (NTAG213)
                    </label>
                    {item.hasNfc && item.nfcLinks.length < 10 && (
                      <button
                        type="button"
                        onClick={() =>
                          updateOrderItem(item.localId, (it) => ({
                            ...it,
                            nfcLinks: [
                              ...it.nfcLinks,
                              {
                                label:
                                  NFC_LABEL_PRESETS[Math.min(it.nfcLinks.length, NFC_LABEL_PRESETS.length - 1)],
                                url: '',
                              },
                            ],
                          }))
                        }
                        className="inline-flex items-center gap-0.5 rounded-lg bg-amber-700 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-amber-800"
                      >
                        <Plus className="h-3 w-3" />
                        เพิ่มลิงก์
                      </button>
                    )}
                  </div>
                  {item.hasNfc && (
                    <div className="mt-2 space-y-1.5">
                      {item.nfcLinks.map((lnk, idx) => {
                        const rowBytes = estimateNdefUriBytes(lnk.url);
                        return (
                          <div key={idx} className="flex items-center gap-1">
                            <select
                              value={lnk.label}
                              onChange={(e) =>
                                updateOrderItem(item.localId, (it) => ({
                                  ...it,
                                  nfcLinks: it.nfcLinks.map((row, i) =>
                                    i === idx ? { ...row, label: e.target.value } : row,
                                  ),
                                }))
                              }
                              className="w-20 shrink-0 rounded-lg border border-stone-300 bg-white px-1.5 py-1.5 text-[11px] font-semibold outline-none focus:border-amber-600"
                            >
                              {NFC_LABEL_PRESETS.map((p) => (
                                <option key={p} value={p}>
                                  {p}
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              value={lnk.url}
                              onChange={(e) =>
                                updateOrderItem(item.localId, (it) => ({
                                  ...it,
                                  nfcLinks: it.nfcLinks.map((row, i) =>
                                    i === idx ? { ...row, url: e.target.value } : row,
                                  ),
                                }))
                              }
                              placeholder="https://... (IG / LINE / Spotify)"
                              className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-xs outline-none focus:border-amber-600"
                            />
                            {rowBytes > 0 && (
                              <span className="shrink-0 font-mono text-[10px] text-stone-500">{rowBytes}B</span>
                            )}
                            {item.nfcLinks.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateOrderItem(item.localId, (it) => ({
                                    ...it,
                                    nfcLinks: it.nfcLinks.filter((_, i) => i !== idx),
                                  }))
                                }
                                className="rounded p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                                title="ลบลิงก์นี้"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                      {(() => {
                        const totalBytes = estimateTotalNtag213Bytes(item.nfcLinks);
                        const over = totalBytes > NTAG213_MAX_BYTES;
                        return (
                          <div
                            className={`flex items-center justify-between text-[10px] font-medium ${
                              over ? 'text-rose-700' : 'text-stone-500'
                            }`}
                          >
                            <span>
                              รวม {totalBytes} / {NTAG213_MAX_BYTES} B (NTAG213)
                            </span>
                            {over && <span>เกิน 1 ชิป! แนะนำย่อลิงก์</span>}
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </div>

                {/* Quantity / Price / Cost */}
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="font-semibold text-stone-700">จำนวน (ชิ้น)</label>
                    <input
                      type="number"
                      min={1}
                      value={item.quantity}
                      onChange={(e) =>
                        updateOrderItem(item.localId, (it) => ({
                          ...it,
                          quantity: Math.max(1, Number(e.target.value) || 1),
                        }))
                      }
                      className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-stone-700">ขาย/ชิ้น (฿)</label>
                    <input
                      type="number"
                      min={0}
                      value={item.unitPrice}
                      onChange={(e) =>
                        updateOrderItem(item.localId, (it) => ({
                          ...it,
                          unitPrice: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-stone-700">ทุน/ชิ้น (฿)</label>
                    <input
                      type="number"
                      min={0}
                      value={item.unitCost}
                      onChange={(e) =>
                        updateOrderItem(item.localId, (it) => ({
                          ...it,
                          unitCost: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          {orderItems.length < 20 && (
            <button
              type="button"
              onClick={handleAddOrderItem}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/40 py-2 text-[11px] font-bold text-amber-900 transition hover:bg-amber-50"
            >
              <Plus className="h-3.5 w-3.5" />
              เพิ่มแบบอื่นในบิลนี้ (คนละทรง/คนละข้อความ)
            </button>
          )}

          <div className="flex items-center justify-between rounded-lg bg-emerald-50 px-3 py-2 text-[11px] font-semibold text-emerald-900">
            <span>
              ยอดรวม{orderItems.length > 1 ? ` (${orderItems.length} แบบ / ${totalPieces} ชิ้น)` : ''}: ฿
              {grandTotal.toLocaleString()}
            </span>
            <span>กำไรสุทธิ: ฿{grandProfit.toLocaleString()}</span>
          </div>

          {/* Delivery Method */}
          <div className="space-y-1.5 rounded-xl border border-stone-200 bg-stone-50/70 p-2.5">
            <label className="font-semibold text-stone-700">วิธีรับสินค้า</label>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setDeliveryMethod('pickup')}
                className={`rounded-lg border py-1.5 text-[11px] font-semibold transition ${
                  deliveryMethod === 'pickup'
                    ? 'border-amber-600 bg-amber-50 text-amber-950'
                    : 'border-stone-200 bg-white text-stone-600'
                }`}
              >
                รับที่บูธหน้าร้าน
              </button>
              <button
                type="button"
                onClick={() => setDeliveryMethod('shipping')}
                className={`rounded-lg border py-1.5 text-[11px] font-semibold transition ${
                  deliveryMethod === 'shipping'
                    ? 'border-sky-600 bg-sky-50 text-sky-950'
                    : 'border-stone-200 bg-white text-stone-600'
                }`}
              >
                ส่งกลับบ้าน (+฿{settings?.shippingFee ?? 50})
              </button>
            </div>
            {deliveryMethod === 'shipping' && (
              <textarea
                rows={2}
                value={shippingAddress}
                onChange={(e) => setShippingAddress(e.target.value)}
                placeholder="ชื่อผู้รับ, ที่อยู่จัดส่ง, รหัสไปรษณีย์, เบอร์โทร..."
                className="w-full rounded-lg border border-sky-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-sky-500"
              />
            )}
          </div>

          <div>
            <label className="font-semibold text-stone-700">สถานะการชำระเงิน</label>
            <div className="mt-1 grid grid-cols-3 gap-1.5">
              {(['transfer', 'cash', 'unpaid'] as PaymentStatus[]).map((pm) => (
                <button
                  key={pm}
                  type="button"
                  onClick={() => setPaymentStatus(pm)}
                  className={`rounded-lg border py-1.5 text-[11px] font-semibold transition ${
                    paymentStatus === pm
                      ? 'border-amber-600 bg-amber-50 text-amber-950'
                      : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                  }`}
                >
                  {PAYMENT_META[pm].label}
                </button>
              ))}
            </div>

            {paymentStatus === 'transfer' && (
              <div className="mt-2 space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/40 p-2.5">
                {promptPayQrDataUrl && (
                  <div className="flex items-center gap-2.5 rounded-lg border border-emerald-200 bg-white p-2">
                    <button
                      type="button"
                      onClick={() => setShowQrModal(true)}
                      className="shrink-0 cursor-zoom-in rounded-lg border border-stone-200 bg-white p-1 hover:border-emerald-400"
                      title="คลิกเพื่อขยาย QR รับเงินให้ลูกค้าสแกน"
                    >
                      <img
                        src={promptPayQrDataUrl}
                        alt="PromptPay QR"
                        className="h-16 w-16 object-contain"
                      />
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1 text-[11px] font-bold text-emerald-900">
                        <QrCode className="h-3.5 w-3.5" />
                        QR พร้อมเพย์ ฿{grandTotal.toLocaleString()}
                      </div>
                      {settings?.promptPayName && (
                        <div className="truncate text-[10px] text-stone-600">{settings.promptPayName}</div>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowQrModal(true)}
                        className="mt-1 inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-emerald-800"
                      >
                        <Maximize2 className="h-3 w-3" />
                        ขยาย QR ให้ลูกค้าสแกน
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1 text-[11px] font-semibold text-stone-700">
                    <Receipt className="h-3.5 w-3.5 text-sky-700" />
                    แนบภาพสลิปโอนเงิน (ถ้ามี)
                  </span>
                  <div className="flex items-center gap-1.5">
                    {paymentSlipDataUrl && (
                      <button
                        type="button"
                        onClick={() => setPaymentSlipDataUrl('')}
                        className="text-[10px] font-semibold text-rose-600 hover:underline"
                      >
                        ลบรูป
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => formSlipInputRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-white px-2 py-1 text-[11px] font-semibold text-sky-900 hover:bg-sky-50"
                    >
                      <Upload className="h-3 w-3" />
                      {paymentSlipDataUrl ? 'เปลี่ยนสลิป' : 'เลือกรูปสลิป'}
                    </button>
                  </div>
                  <input
                    ref={formSlipInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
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
                        onShowToast('ไม่สามารถอ่านไฟล์รูปสลิปนี้ได้');
                      }
                    }}
                  />
                </div>
                {paymentSlipDataUrl && (
                  <div className="flex items-center gap-2 rounded-lg border border-sky-200 bg-white p-1.5">
                    <img
                      src={paymentSlipDataUrl}
                      alt="พรีวิวสลิป"
                      className="h-12 w-12 rounded border border-stone-200 object-cover"
                    />
                    <span className="text-[11px] font-medium text-emerald-800">
                      แนบรูปสลิปพร้อมบันทึกเข้าออเดอร์แล้ว ✓
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          <div>
            <label className="font-semibold text-stone-700">หมายเหตุเพิ่มเติม</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="เช่น รอรับ 15 นาที / ขอถุงของขวัญ"
              className="mt-1 w-full rounded-lg border border-stone-300 px-2.5 py-1.5 outline-none focus:border-amber-600"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-700 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-amber-800 disabled:opacity-50"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            {orderItems.length > 1
              ? `บันทึกครบทั้ง ${orderItems.length} รายการเข้าคิว`
              : 'บันทึกเข้าคิวออเดอร์'}
          </button>
        </form>
      </aside>

      {/* Right: Summary KPIs + Google Sheets Bar + Order Queue List */}
      <main className="flex flex-1 flex-col overflow-hidden bg-stone-100">
        {/* Top Summary & Google Sheet Bar */}
        <div className="space-y-3 border-b border-stone-200 bg-white p-4">
          {/* 4 KPI Cards */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-stone-200 bg-stone-50/70 px-3.5 py-2.5">
              <div className="text-[11px] text-stone-500">คิวที่กำลังทำ</div>
              <div className="mt-0.5 text-xl font-bold text-amber-800">
                {summary.activeQueueCount} <span className="text-xs font-medium text-stone-500">คิว</span>
              </div>
            </div>
            <div className="rounded-xl border border-stone-200 bg-stone-50/70 px-3.5 py-2.5">
              <div className="text-[11px] text-stone-500">ยอดทำแล้วทั้งหมด</div>
              <div className="mt-0.5 text-xl font-bold text-stone-900">
                {summary.totalUnits} <span className="text-xs font-medium text-stone-500">ชิ้น ({summary.totalOrders} บิล)</span>
              </div>
            </div>
            <div className="rounded-xl border border-stone-200 bg-stone-50/70 px-3.5 py-2.5">
              <div className="text-[11px] text-stone-500">ยอดขายรวม</div>
              <div className="mt-0.5 text-xl font-bold text-stone-900">฿{summary.totalRevenue.toLocaleString()}</div>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-3.5 py-2.5">
              <div className="text-[11px] text-emerald-700">กำไรสุทธิ (หักทุนแล้ว)</div>
              <div className="mt-0.5 text-xl font-bold text-emerald-800">฿{summary.totalProfit.toLocaleString()}</div>
            </div>
          </div>

          {/* Search, Filters & Google Sheets Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ค้นหาคิว ชื่อ ลิงก์..."
                  className="w-44 rounded-lg border border-stone-300 bg-white py-1.5 pl-8 pr-2.5 text-xs outline-none focus:border-amber-600"
                />
              </div>

              <div className="flex flex-wrap gap-1">
                {(['all', 'pending', 'lasering', 'nfc', 'done'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                      statusFilter === st
                        ? 'bg-stone-900 text-white'
                        : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                    }`}
                  >
                    {st === 'all' ? 'ทั้งหมด' : STATUS_META[st].label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1 border-l border-stone-200 pl-2">
                <button
                  type="button"
                  onClick={() => setQuickFilter((f) => (f === 'no_design' ? 'all' : 'no_design'))}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                    quickFilter === 'no_design'
                      ? 'border-amber-700 bg-amber-700 text-white'
                      : noDesignCount > 0
                        ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                        : 'border-stone-200 bg-white text-stone-500 hover:bg-stone-50'
                  }`}
                >
                  <Sparkles className="h-3 w-3" />
                  ยังไม่ออกแบบ ({noDesignCount})
                </button>
                <button
                  type="button"
                  onClick={() => setQuickFilter((f) => (f === 'has_slip' ? 'all' : 'has_slip'))}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                    quickFilter === 'has_slip'
                      ? 'border-sky-700 bg-sky-700 text-white'
                      : slipOrders.length > 0
                        ? 'border-sky-300 bg-sky-50 text-sky-900 hover:bg-sky-100'
                        : 'border-stone-200 bg-white text-stone-500 hover:bg-stone-50'
                  }`}
                >
                  <Receipt className="h-3 w-3" />
                  มีสลิปโอน ({slipOrders.length})
                </button>
                <button
                  type="button"
                  onClick={() => setQuickFilter((f) => (f === 'unpaid' ? 'all' : 'unpaid'))}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                    quickFilter === 'unpaid'
                      ? 'border-rose-700 bg-rose-700 text-white'
                      : 'border-stone-200 bg-white text-stone-600 hover:bg-rose-50 hover:text-rose-800'
                  }`}
                >
                  ยังไม่จ่าย ({unpaidCount})
                </button>
                <button
                  type="button"
                  onClick={() => setQuickFilter((f) => (f === 'shipping' ? 'all' : 'shipping'))}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                    quickFilter === 'shipping'
                      ? 'border-amber-700 bg-amber-700 text-white'
                      : 'border-stone-200 bg-white text-stone-600 hover:bg-amber-50 hover:text-amber-900'
                  }`}
                >
                  <Truck className="h-3 w-3" />
                  ส่งกลับบ้าน ({shippingCount})
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={refreshingList}
                onClick={handleManualRefresh}
                className="flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
                title="ดึงรายการคิวล่าสุดจากเซิร์ฟเวอร์"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshingList ? 'animate-spin' : ''}`} />
                รีเฟรชคิว
              </button>

              {isOwner && (
                <button
                  type="button"
                  onClick={onOpenStoreSettings}
                  className="flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-900 transition hover:bg-sky-100"
                >
                  <Tag className="h-3.5 w-3.5" />
                  ตั้งค่าราคา & สต็อก
                </button>
              )}

              {isOwner && (
                <button
                  type="button"
                  onClick={() => setShowSheetModal(true)}
                  className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                    sheetLinked
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                      : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                  }`}
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  {sheetLinked ? 'เชื่อมต่อ Google Sheets แล้ว' : 'ลิงก์ Google Sheets'}
                </button>
              )}

              {canEditDetails && sheetLinked && (
                <button
                  type="button"
                  disabled={syncingAll || orders.length === 0}
                  onClick={handleSyncAllToSheet}
                  className="flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
                  title="ดันออเดอร์ทั้งหมดขึ้น Google Sheets"
                >
                  {syncingAll ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                  ซิงค์ทั้งหมด
                </button>
              )}

              {settings?.sheetViewUrl && (
                <a
                  href={settings.sheetViewUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  เปิดชีต
                </a>
              )}

              {canEditDetails && (
                <a
                  href={withUrlBase('/api/orders/export-csv')}
                  download="woodlaser-orders.csv"
                  className="flex items-center gap-1 rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-stone-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  ส่งออก CSV
                </a>
              )}
            </div>
          </div>

          {storageStatus && (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11px] ${
                storageStatus.warningLevel === 'critical'
                  ? 'border-rose-300 bg-rose-50 text-rose-950'
                  : storageStatus.warningLevel === 'warn'
                    ? 'border-amber-300 bg-amber-50 text-amber-950'
                    : 'border-stone-200 bg-stone-50/80 text-stone-700'
              }`}
            >
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  {storageStatus.warningLevel === 'critical' ? (
                    <AlertTriangle className="h-3.5 w-3.5 text-rose-600" />
                  ) : (
                    <HardDrive className="h-3.5 w-3.5 text-stone-500" />
                  )}
                  {storageStatus.localQuota?.enabled && storageStatus.localQuota.quotaBytes ? (
                    <span className="inline-flex items-center gap-2">
                      <span>
                        โควตาพื้นที่ร้าน: {formatStorageBytes(storageStatus.localQuota.usedBytes)} /{' '}
                        {formatStorageBytes(storageStatus.localQuota.quotaBytes)} (
                        {storageStatus.localQuota.usedPercent ?? 0}%)
                      </span>
                      <span className="inline-block h-1.5 w-20 overflow-hidden rounded-full bg-stone-200">
                        <span
                          className={`block h-full rounded-full ${
                            (storageStatus.localQuota.usedPercent ?? 0) >= 95
                              ? 'bg-rose-600'
                              : (storageStatus.localQuota.usedPercent ?? 0) >= 80
                                ? 'bg-amber-500'
                                : 'bg-emerald-600'
                          }`}
                          style={{
                            width: `${Math.min(100, Math.max(2, storageStatus.localQuota.usedPercent ?? 0))}%`,
                          }}
                        />
                      </span>
                      <span className="rounded bg-stone-200/80 px-1.5 py-0.5 text-[10px] font-mono text-stone-700">
                        {storageStatus.localQuota.policy === 'reject' ? 'Hard cap' : 'Auto-prune'}
                      </span>
                    </span>
                  ) : storageStatus.disk ? (
                    `ดิสก์ว่าง ${formatStorageBytes(storageStatus.disk.availableBytes)} / ${formatStorageBytes(storageStatus.disk.totalBytes)}`
                  ) : (
                    'พื้นที่เก็บข้อมูลเซิร์ฟเวอร์'
                  )}
                </span>
                <span className="text-stone-500">
                  ไฟล์ออเดอร์ {formatStorageBytes(storageStatus.orderDesignsBytes)} • orders.json{' '}
                  {formatStorageBytes(storageStatus.ordersJsonBytes)}
                </span>
                {storageStatus.autoPruneEnabled && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100/80 px-2 py-0.5 text-[10px] font-semibold text-emerald-900">
                    ล้างอัตโนมัติเมื่อดิสก์ใกล้เต็ม
                  </span>
                )}
                {storageStatus.lastAutoPrune && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                    ล้างอัตโนมัติล่าสุด: {storageStatus.lastAutoPrune.cleanedOrders} คิว •{' '}
                    {formatStorageBytes(storageStatus.lastAutoPrune.freedBytes)}
                  </span>
                )}
                {storageStatus.syncQueue.pendingCount > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-900">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    กำลังซิงค์คิวเบื้องหลัง ({storageStatus.syncQueue.pendingCount})
                  </span>
                )}
              </div>

              {isOwner && (
                <button
                  type="button"
                  disabled={storageStatus.cleanableOrderCount === 0}
                  onClick={() => setShowCleanupModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-800 hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-50"
                  title="ลบเฉพาะไฟล์รูป/SVG ของออเดอร์ที่เสร็จแล้วหรือยกเลิกบนเซิร์ฟเวอร์ ไม่ลบข้อมูลใน Google Sheets"
                >
                  <Trash2 className="h-3.5 w-3.5 text-stone-600" />
                  ล้างไฟล์รูปคิวที่เสร็จแล้ว
                  {storageStatus.cleanableOrderCount > 0 && (
                    <span className="rounded bg-stone-200 px-1.5 py-0.2 font-mono text-[10px] font-bold text-stone-800">
                      {storageStatus.cleanableOrderCount} คิว • ~{formatStorageBytes(storageStatus.cleanableBytes)}
                    </span>
                  )}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Order List */}
        <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
          {filteredOrders.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-stone-300 bg-white/70 py-14 text-center">
              <FileSpreadsheet className="h-10 w-10 text-stone-300" />
              <p className="mt-2 text-sm font-semibold text-stone-600">ยังไม่มีรายการออเดอร์</p>
              <p className="mt-0.5 text-xs text-stone-400">
                กรอกข้อมูลลูกค้าด้านซ้าย หรือกดปุ่ม &ldquo;ส่งเข้าคิวออเดอร์&rdquo; จากหน้าออกแบบพวงกุญแจได้เลย
              </p>
            </div>
          ) : (
            filteredOrders.map((order) => {
              const stMeta = STATUS_META[order.status];
              const pmMeta = PAYMENT_META[order.paymentStatus];
              const orderDesigns = order.designs ?? [];
              const hasAnyDesign = Boolean(order.hasDesignFile || order.hasSvgFile || orderDesigns.length > 0);
              const canPullFromDrive = Boolean(
                order.filesCleanedAt && (order.driveFolderUrl || (sheetLinked && order.sheetSynced)),
              );
              const allocatedCopies = orderDesigns.reduce((sum, d) => sum + Math.max(1, d.copies || 1), 0);
              return (
                <div
                  key={order.id}
                  className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-2xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      {/* Queue Number + Optional Thumbnail (click for full details) */}
                      <button
                        type="button"
                        onClick={() => setViewingOrderId(order.id)}
                        className="flex flex-col items-center justify-center rounded-xl bg-amber-50 px-3 py-2 text-amber-900 ring-1 ring-amber-200 transition hover:bg-amber-100"
                        title="คลิกดูรายละเอียดออเดอร์เต็ม"
                      >
                        <span className="font-mono text-sm font-bold">{order.queueNo}</span>
                        <span className="text-[10px] text-amber-700">{order.quantity} ชิ้น</span>
                      </button>

                      {order.thumbnailDataUrl && (
                        <button
                          type="button"
                          onClick={() => setViewingOrderId(order.id)}
                          className="shrink-0 overflow-hidden rounded-lg border border-stone-200 bg-stone-50 hover:border-amber-400"
                          title="คลิกดูรายละเอียดและพรีวิวเต็ม"
                        >
                          <img
                            src={withUrlBase(order.thumbnailDataUrl)}
                            alt={order.queueNo}
                            className="h-12 w-12 object-contain"
                          />
                        </button>
                      )}

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-stone-900">{order.customerName}</span>
                          {canPullFromDrive ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-900">
                              <Cloud className="h-3 w-3" />
                              เก็บใน Drive (ดึงกลับอัตโนมัติ)
                            </span>
                          ) : !hasAnyDesign ? (
                            <span
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                                order.filesCleanedAt
                                  ? 'border-stone-200 bg-stone-100 text-stone-600'
                                  : 'border-amber-300 bg-amber-50 text-amber-900'
                              }`}
                            >
                              {order.filesCleanedAt ? (
                                <>
                                  <HardDrive className="h-3 w-3" />
                                  ล้างไฟล์รูปแล้ว
                                </>
                              ) : (
                                <>
                                  <Sparkles className="h-3 w-3" />
                                  {order.thumbnailDataUrl ? 'ยังไม่มีไฟล์แบบ' : 'ยังไม่ออกแบบ'}
                                </>
                              )}
                            </span>
                          ) : null}
                          {orderDesigns.length > 1 && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-violet-300 bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-900">
                              <Layers className="h-3 w-3" />
                              {orderDesigns.length} แบบ ({allocatedCopies}/{order.quantity} ชิ้น)
                            </span>
                          )}
                          {orderDesigns.length === 1 && order.quantity > 1 && (
                            <span className="inline-flex items-center gap-1 rounded-md border border-stone-200 bg-stone-100 px-2 py-0.5 text-[10px] font-semibold text-stone-700">
                              1 แบบ ({allocatedCopies}/{order.quantity} ชิ้น)
                            </span>
                          )}
                          {order.source === 'customer' && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-900">
                              <Store className="h-3 w-3" />
                              สั่งจากหน้าลูกค้า
                            </span>
                          )}
                        {order.orderGroup && (
                          <span className="rounded-md bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-900">
                            ชุด {order.orderGroup}
                          </span>
                        )}
                        {order.deliveryMethod === 'shipping' && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-900">
                            <Truck className="h-3 w-3" />
                            ส่งกลับบ้าน{order.shippingFee ? ` (+฿${order.shippingFee})` : ''}
                          </span>
                        )}
                        {order.contact && (
                          <span className="text-xs text-stone-500">({order.contact})</span>
                        )}
                        <span className="rounded-md bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-700">
                          {order.woodShape} • {order.styleType}
                        </span>
                        {order.engravedText && (
                          <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                            &ldquo;{order.engravedText}&rdquo;
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-stone-500">
                        <span>{new Date(order.createdAt).toLocaleString('th-TH', { hour12: false })}</span>
                        {order.hasNfc && (() => {
                          const links = normalizeOrderNfcLinks(order);
                          const totalBytes = estimateTotalNtag213Bytes(links);
                          const isEditing = editingNfcOrderId === order.id;
                          return (
                            <>
                              {links.length === 0 ? (
                                <span className="inline-flex items-center gap-1 rounded bg-sky-50 px-1.5 py-0.5 font-medium text-sky-800">
                                  <Wifi className="h-3 w-3" />
                                  NFC (ยังไม่ระบุลิงก์)
                                </span>
                              ) : (
                                links.map((lnk, i) => {
                                  const b = estimateNdefUriBytes(lnk.url);
                                  return (
                                    <span
                                      key={`${order.id}-nfc-${i}`}
                                      className="inline-flex max-w-full items-center gap-1 rounded bg-sky-50 px-1.5 py-0.5 font-medium text-sky-900"
                                    >
                                      <Wifi className="h-3 w-3 shrink-0 text-sky-600" />
                                      {lnk.label && <strong className="text-sky-700">{lnk.label}:</strong>}
                                      <span className="max-w-52 truncate">{lnk.url}</span>
                                      <span className="font-mono text-[9px] text-sky-600">({b}B)</span>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          navigator.clipboard.writeText(lnk.url);
                                          onShowToast(`คัดลอกลิงก์ ${lnk.label || `#${i + 1}`} คิว ${order.queueNo} แล้ว`);
                                        }}
                                        className="ml-0.5 text-sky-700 hover:text-sky-950"
                                        title="คัดลอกลิงก์นี้ไปเขียนชิป NFC"
                                      >
                                        <ClipboardCopy className="h-3 w-3" />
                                      </button>
                                    </span>
                                  );
                                })
                              )}
                              {links.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard.writeText(links.map((l) => l.url).join('\n'));
                                    onShowToast(`คัดลอกครบทั้ง ${links.length} ลิงก์ (${totalBytes}/${NTAG213_MAX_BYTES}B) แล้ว`);
                                  }}
                                  className="inline-flex items-center gap-1 rounded border border-sky-200 bg-white px-1.5 py-0.5 text-[10px] font-bold text-sky-800 hover:bg-sky-50"
                                >
                                  <ClipboardCopy className="h-2.5 w-2.5" />
                                  คัดลอกทั้งหมด ({totalBytes}B)
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  if (isEditing) {
                                    setEditingNfcOrderId(null);
                                  } else {
                                    setEditingNfcOrderId(order.id);
                                    setEditingNfcLinks(
                                      links.length > 0 ? links.map((l) => ({ ...l })) : [{ label: 'IG', url: '' }],
                                    );
                                  }
                                }}
                                className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 hover:bg-amber-50"
                              >
                                {isEditing ? 'ปิดแก้ไข' : 'แก้ลิงก์ NFC'}
                              </button>
                            </>
                          );
                        })()}
                        {order.notes && <span className="text-stone-600">หมายเหตุ: {order.notes}</span>}
                        {sheetLinked && (
                          <span
                            className={`inline-flex items-center gap-1 ${
                              order.syncError
                                ? 'rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800'
                                : order.syncPending
                                  ? 'text-sky-700'
                                  : order.sheetSynced
                                    ? 'text-emerald-700'
                                    : 'text-amber-700'
                            }`}
                            title={order.syncError || ''}
                          >
                            {order.syncError ? (
                              <>
                                <AlertTriangle className="h-3 w-3 shrink-0" />
                                <span className="max-w-xs truncate">{order.syncError}</span>
                              </>
                            ) : order.syncPending ? (
                              <>
                                <Loader2 className="h-3 w-3 animate-spin" /> กำลังซิงค์ชีต/Drive...
                              </>
                            ) : order.sheetSynced ? (
                              <>
                                <Cloud className="h-3 w-3" /> ซิงค์ชีตแล้ว
                              </>
                            ) : (
                              <>
                                <CloudOff className="h-3 w-3" /> รอซิงค์ชีต
                              </>
                            )}
                          </span>
                        )}
                      </div>

                      {editingNfcOrderId === order.id && (
                        <div className="mt-2 space-y-1.5 rounded-xl border border-sky-200 bg-sky-50/70 p-2.5 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-sky-950">
                              แก้ไขลิงก์ NFC คิว {order.queueNo} (รวม {estimateTotalNtag213Bytes(editingNfcLinks)} /{' '}
                              {NTAG213_MAX_BYTES} B)
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setEditingNfcLinks((prev) => [
                                  ...prev,
                                  {
                                    label: NFC_LABEL_PRESETS[Math.min(prev.length, NFC_LABEL_PRESETS.length - 1)],
                                    url: '',
                                  },
                                ])
                              }
                              className="inline-flex items-center gap-0.5 rounded bg-sky-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-sky-700"
                            >
                              <Plus className="h-2.5 w-2.5" />
                              เพิ่มลิงก์
                            </button>
                          </div>
                          {editingNfcLinks.map((row, idx) => (
                            <div key={idx} className="flex items-center gap-1">
                              <select
                                value={row.label}
                                onChange={(e) =>
                                  setEditingNfcLinks((prev) =>
                                    prev.map((r, i) => (i === idx ? { ...r, label: e.target.value } : r)),
                                  )
                                }
                                className="w-20 shrink-0 rounded border border-sky-200 bg-white px-1.5 py-1 text-[11px] font-semibold"
                              >
                                {NFC_LABEL_PRESETS.map((p) => (
                                  <option key={p} value={p}>
                                    {p}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="text"
                                value={row.url}
                                onChange={(e) =>
                                  setEditingNfcLinks((prev) =>
                                    prev.map((r, i) => (i === idx ? { ...r, url: e.target.value } : r)),
                                  )
                                }
                                placeholder="https://..."
                                className="min-w-0 flex-1 rounded border border-sky-200 bg-white px-2 py-1 text-[11px]"
                              />
                              <button
                                type="button"
                                onClick={() => setEditingNfcLinks((prev) => prev.filter((_, i) => i !== idx))}
                                className="rounded p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          ))}
                          <div className="flex justify-end gap-1.5 pt-1">
                            <button
                              type="button"
                              onClick={() => setEditingNfcOrderId(null)}
                              className="rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-700"
                            >
                              ยกเลิก
                            </button>
                            <button
                              type="button"
                              disabled={savingNfcEdit}
                              onClick={() => handleSaveInlineNfc(order.id)}
                              className="rounded-lg bg-sky-700 px-3 py-1 text-[11px] font-bold text-white hover:bg-sky-800 disabled:opacity-50"
                            >
                              {savingNfcEdit ? 'กำลังบันทึก...' : 'บันทึกลิงก์'}
                            </button>
                          </div>
                        </div>
                      )}
                      {order.deliveryMethod === 'shipping' && order.shippingAddress && (
                        <div className="mt-1.5 flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50/70 px-2.5 py-1 text-[11px] text-sky-950">
                          <Truck className="h-3.5 w-3.5 shrink-0 text-sky-700" />
                          <span className="min-w-0 flex-1 truncate">ที่อยู่: {order.shippingAddress}</span>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(order.shippingAddress || '');
                              onShowToast(`คัดลอกที่อยู่จัดส่งคิว ${order.queueNo} แล้ว`);
                            }}
                            className="shrink-0 font-bold text-sky-700 hover:underline"
                          >
                            คัดลอกที่อยู่
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right Controls: Design files, Price, Payment, Status Stepper, Delete */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setViewingOrderId(order.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-800 hover:bg-stone-50"
                      title="ดูรายละเอียดทั้งหมดของออเดอร์ รูปแบบงาน ที่อยู่ และภาพสลิปโอนเงิน"
                    >
                      <Eye className="h-3.5 w-3.5 text-amber-700" />
                      รายละเอียด
                    </button>
                    {order.hasPaymentSlip && (
                      <button
                        type="button"
                        onClick={() => {
                          setSlipZoomed(false);
                          setViewingSlipOrder(order);
                        }}
                        className="flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 py-0.5 pl-1 pr-2.5 text-[11px] font-bold text-sky-900 hover:bg-sky-100"
                        title="คลิกดูรูปสลิปโอนเงินและยืนยันยอด"
                      >
                        <img
                          src={withUrlBase(`/api/orders/${encodeURIComponent(order.id)}/slip?v=${encodeURIComponent(order.updatedAt)}`)}
                          alt="สลิป"
                          className="h-7 w-7 rounded border border-sky-200 bg-white object-cover"
                        />
                        <Receipt className="h-3.5 w-3.5" />
                        <span>ตรวจสลิป</span>
                      </button>
                    )}
                    {order.driveFolderUrl && (
                      <a
                        href={order.driveFolderUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100"
                        title="เปิดโฟลเดอร์รูป Raw & Custom ของออเดอร์นี้บน Google Drive"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        โฟลเดอร์ Drive
                      </a>
                    )}
                    {!hasAnyDesign && !canPullFromDrive ? (
                      <button
                        type="button"
                        onClick={() => onOpenOrderInStudio(order.id, { createNew: true })}
                        className="flex items-center gap-1 rounded-lg bg-amber-700 px-3 py-1.5 text-[11px] font-bold text-white shadow-2xs hover:bg-amber-800"
                        title="ออกแบบลายพวงกุญแจสำหรับออเดอร์นี้ในสตูดิโอ"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        ออกแบบในสตูดิโอ
                      </button>
                    ) : orderDesigns.length <= 1 ? (
                      <>
                        {(order.hasSvgFile || canPullFromDrive) && (
                          <a
                            href={withUrlBase(`/api/orders/${encodeURIComponent(order.id)}/svg`)}
                            className="flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                            title="ดาวน์โหลด SVG ของลูกค้าเข้า LightBurn ทันที"
                          >
                            <FileCode2 className="h-3.5 w-3.5" />
                            โหลด SVG
                          </a>
                        )}
                        {(order.hasDesignFile || canPullFromDrive) && (
                          <button
                            type="button"
                            onClick={() => onOpenOrderInStudio(order.id)}
                            className="flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-50"
                            title="เปิดแบบที่ออกแบบไว้แก้ไขในห้องออกแบบ"
                          >
                            <PenTool className="h-3.5 w-3.5" />
                            เปิดแก้ในห้องออกแบบ
                          </button>
                        )}
                        {order.quantity > 1 && (
                          <button
                            type="button"
                            onClick={() => onOpenOrderInStudio(order.id, { createNew: true })}
                            className="flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                            title="เพิ่มแบบลายที่ 2, 3 สำหรับออเดอร์นี้"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            เพิ่มแบบอื่น
                          </button>
                        )}
                        {(order.hasSvgFile || order.hasDesignFile || order.thumbnailDataUrl || canPullFromDrive) && (
                          <button
                            type="button"
                            onClick={() => onSendOrderToJig(order)}
                            className="flex items-center gap-1 rounded-lg border border-violet-300 bg-violet-50 px-2.5 py-1 text-[11px] font-bold text-violet-900 hover:bg-violet-100"
                            title="ส่งภาพขาว-ดำของคิวนี้ลงช่องจิ๊กในหน้ายิงเลเซอร์อัตโนมัติ"
                          >
                            <Crosshair className="h-3.5 w-3.5" />
                            ส่งลงจิ๊กเลเซอร์
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onOpenOrderInStudio(order.id, { createNew: true })}
                          className="flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          เพิ่มแบบใหม่
                        </button>
                        <button
                          type="button"
                          onClick={() => onSendOrderToJig(order, { loadAllDesigns: true })}
                          className="flex items-center gap-1 rounded-lg border border-violet-300 bg-violet-50 px-2.5 py-1 text-[11px] font-bold text-violet-900 hover:bg-violet-100"
                          title="ส่งทุกแบบของคิวนี้ลงช่องจิ๊กอัตโนมัติ"
                        >
                          <Crosshair className="h-3.5 w-3.5" />
                          ส่งครบ {orderDesigns.length} แบบลงจิ๊ก
                        </button>
                      </>
                    )}

                    <div className="text-right">
                      <div className="text-sm font-bold text-stone-900">฿{order.totalPrice.toLocaleString()}</div>
                      <div className="text-[10px] font-medium text-emerald-700">กำไร +฿{order.profit}</div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleCyclePayment(order)}
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${pmMeta.badge}`}
                      title="คลิกเพื่อสลับสถานะชำระเงิน"
                    >
                      {pmMeta.label}
                    </button>

                    <span className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${stMeta.badge}`}>
                      {stMeta.label}
                    </span>

                    {stMeta.next && (
                      <button
                        type="button"
                        onClick={() => handleCycleStatus(order)}
                        className="rounded-lg bg-amber-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-800"
                      >
                        {order.status === 'lasering' && !order.hasNfc ? 'เสร็จส่งลูกค้า' : stMeta.nextLabel}
                      </button>
                    )}

                    {canEditDetails && (
                      <button
                        type="button"
                        onClick={() => startEditingOrder(order)}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                          editingOrderId === order.id
                            ? 'border-amber-500 bg-amber-100 text-amber-950'
                            : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                        }`}
                        title="แก้ไขข้อมูลออเดอร์ (ชื่อ ทรงไม้ ข้อความ จำนวน ราคา)"
                      >
                        <Pencil className="h-3 w-3" />
                        แก้ข้อมูล
                      </button>
                    )}

                    {isOwner && (
                      <button
                        type="button"
                        onClick={() => handleDeleteOrder(order.id, order.queueNo)}
                        className="rounded-lg p-1.5 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                        title="ลบออเดอร์"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  </div>

                  {/* Inline Order Details Editor */}
                  {editingOrderId === order.id && (
                    <div className="mt-2.5 space-y-2 rounded-xl border border-amber-200 bg-amber-50/50 p-3 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-amber-950">
                          แก้ไขข้อมูลคิว {order.queueNo}
                        </span>
                        <button
                          type="button"
                          onClick={() => setEditingOrderId(null)}
                          className="text-[11px] font-semibold text-stone-500 hover:text-stone-800"
                        >
                          ปิด
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <div>
                          <label className="text-[10px] font-semibold text-stone-600">ชื่อลูกค้า</label>
                          <input
                            type="text"
                            value={editForm.customerName}
                            onChange={(e) => setEditForm((f) => ({ ...f, customerName: e.target.value }))}
                            className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs outline-none focus:border-amber-600"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-semibold text-stone-600">ติดต่อ</label>
                          <input
                            type="text"
                            value={editForm.contact}
                            onChange={(e) => setEditForm((f) => ({ ...f, contact: e.target.value }))}
                            className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs outline-none focus:border-amber-600"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-semibold text-stone-600">ทรงไม้</label>
                          <select
                            value={editForm.woodShape}
                            onChange={(e) => setEditForm((f) => ({ ...f, woodShape: e.target.value }))}
                            className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs outline-none focus:border-amber-600"
                          >
                            {(woodShapeOptions.includes(editForm.woodShape)
                              ? woodShapeOptions
                              : [editForm.woodShape, ...woodShapeOptions]
                            ).map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="text-[10px] font-semibold text-stone-600">สไตล์งาน</label>
                          <select
                            value={editForm.styleType}
                            onChange={(e) => setEditForm((f) => ({ ...f, styleType: e.target.value }))}
                            className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs outline-none focus:border-amber-600"
                          >
                            {(STYLE_TYPE_OPTIONS.includes(editForm.styleType)
                              ? STYLE_TYPE_OPTIONS
                              : [editForm.styleType, ...STYLE_TYPE_OPTIONS]
                            ).map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                        <div className="sm:col-span-2">
                          <label className="text-[10px] font-semibold text-stone-600">ข้อความสลัก</label>
                          <input
                            type="text"
                            value={editForm.engravedText}
                            onChange={(e) => setEditForm((f) => ({ ...f, engravedText: e.target.value }))}
                            className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs outline-none focus:border-amber-600"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-semibold text-stone-600">จำนวน (ชิ้น)</label>
                          <input
                            type="number"
                            min={1}
                            value={editForm.quantity}
                            onChange={(e) =>
                              setEditForm((f) => ({ ...f, quantity: Math.max(1, Number(e.target.value) || 1) }))
                            }
                            className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs outline-none focus:border-amber-600"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-semibold text-stone-600">ขาย/ชิ้น (฿)</label>
                          <input
                            type="number"
                            min={0}
                            value={editForm.unitPrice}
                            onChange={(e) =>
                              setEditForm((f) => ({ ...f, unitPrice: Math.max(0, Number(e.target.value) || 0) }))
                            }
                            className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs outline-none focus:border-amber-600"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-semibold text-stone-600">ทุน/ชิ้น (฿)</label>
                          <input
                            type="number"
                            min={0}
                            value={editForm.unitCost}
                            onChange={(e) =>
                              setEditForm((f) => ({ ...f, unitCost: Math.max(0, Number(e.target.value) || 0) }))
                            }
                            className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs outline-none focus:border-amber-600"
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap items-end justify-between gap-2">
                        <div className="min-w-48 flex-1">
                          <label className="text-[10px] font-semibold text-stone-600">หมายเหตุ</label>
                          <input
                            type="text"
                            value={editForm.notes}
                            onChange={(e) => setEditForm((f) => ({ ...f, notes: e.target.value }))}
                            className="mt-0.5 w-full rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs outline-none focus:border-amber-600"
                          />
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingOrderId(null)}
                            className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-50"
                          >
                            ยกเลิก
                          </button>
                          <button
                            type="button"
                            disabled={savingOrderEdit}
                            onClick={() => handleSaveOrderEdit(order.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-amber-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-800 disabled:opacity-50"
                          >
                            {savingOrderEdit ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Check className="h-3 w-3" />
                            )}
                            บันทึกการแก้ไข
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Multi-Design Variants Strip */}
                  {orderDesigns.length > 1 && (
                    <div className="mt-2.5 grid gap-2 border-t border-stone-100 pt-2.5 sm:grid-cols-2 xl:grid-cols-3">
                      {orderDesigns.map((d) => (
                        <div
                          key={d.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 bg-stone-50/70 p-2"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            {d.thumbnailDataUrl && (
                              <img
                                src={withUrlBase(d.thumbnailDataUrl)}
                                alt={d.label}
                                className="h-10 w-10 shrink-0 rounded-lg border border-stone-200 bg-white object-contain"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate text-xs font-bold text-stone-900">{d.label}</span>
                                <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-900">
                                  ×{d.copies} ชิ้น
                                </span>
                              </div>
                              <div className="truncate text-[10px] text-stone-500">
                                {d.woodShape}
                                {d.engravedText ? ` • "${d.engravedText}"` : ''}
                              </div>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onOpenOrderInStudio(order.id, { designId: d.id })}
                              className="rounded-lg border border-stone-300 bg-white px-2 py-1 text-[10px] font-semibold text-stone-700 hover:bg-stone-100"
                              title="แก้แบบนี้ในสตูดิโอ"
                            >
                              แก้แบบ
                            </button>
                            {d.hasSvgFile && (
                              <a
                                href={withUrlBase(
                                  `/api/orders/${encodeURIComponent(order.id)}/designs/${encodeURIComponent(d.id)}/svg`,
                                )}
                                className="rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-900 hover:bg-amber-100"
                                title="ดาวน์โหลด SVG ของแบบนี้"
                              >
                                SVG
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => onSendOrderToJig(order, { designId: d.id })}
                              className="rounded-lg border border-violet-300 bg-violet-50 px-2 py-1 text-[10px] font-bold text-violet-900 hover:bg-violet-100"
                              title="ส่งแบบนี้ลงจิ๊กเลเซอร์"
                            >
                              ลงจิ๊ก
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (window.confirm(`ลบ "${d.label}" ออกจากคิว ${order.queueNo}?`)) {
                                  handleDeleteOrderDesignVariant(order.id, d.id, d.label);
                                }
                              }}
                              className="rounded p-1 text-stone-400 hover:bg-rose-50 hover:text-rose-600"
                              title="ลบแบบนี้"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </main>

      {/* Full Order Details Modal */}
      {viewingOrder && (() => {
        const stMeta = STATUS_META[viewingOrder.status];
        const pmMeta = PAYMENT_META[viewingOrder.paymentStatus];
        const nfcList = normalizeOrderNfcLinks(viewingOrder);
        const totalNfcBytes = estimateTotalNtag213Bytes(nfcList);
        const designsList = viewingOrder.designs ?? [];
        const hasDesignAssets = Boolean(
          viewingOrder.hasDesignFile || viewingOrder.hasSvgFile || designsList.length > 0,
        );
        const detailCanPullFromDrive = Boolean(
          viewingOrder.filesCleanedAt && (viewingOrder.driveFolderUrl || (sheetLinked && viewingOrder.sheetSynced)),
        );
        const detailSiblings = getOrderGroupSiblings(viewingOrder);
        const slipOwnerOrder = viewingOrder.hasPaymentSlip
          ? viewingOrder
          : (detailSiblings.find((s) => s.hasPaymentSlip) ?? null);
        const slipUrl = slipOwnerOrder
          ? withUrlBase(
              `/api/orders/${encodeURIComponent(slipOwnerOrder.id)}/slip?v=${encodeURIComponent(slipOwnerOrder.updatedAt)}`,
            )
          : '';
        const mockupUrl = withUrlBase(
          `/api/orders/${encodeURIComponent(viewingOrder.id)}/mockup?v=${encodeURIComponent(viewingOrder.updatedAt)}`,
        );
        const laserBwUrl = withUrlBase(
          `/api/orders/${encodeURIComponent(viewingOrder.id)}/laser-bw?v=${encodeURIComponent(viewingOrder.updatedAt)}`,
        );
        const itemsRevenue = Number((viewingOrder.quantity * viewingOrder.unitPrice).toFixed(2));

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/75 p-4 backdrop-blur-xs"
            onClick={() => setViewingOrderId(null)}
          >
            <div
              className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-stone-50 px-5 py-3.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="rounded-xl bg-amber-700 px-3 py-1 font-mono text-sm font-black text-white">
                    {viewingOrder.queueNo}
                  </span>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-extrabold text-stone-900">
                        {viewingOrder.customerName}
                      </h3>
                      {viewingOrder.source === 'customer' && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-900">
                          <Store className="h-3 w-3" />
                          สั่งจากหน้าลูกค้า
                        </span>
                      )}
                      {viewingOrder.orderGroup && (
                        <span className="rounded-md bg-violet-100 px-2 py-0.5 text-[10px] font-bold text-violet-900">
                          ชุด {viewingOrder.orderGroup}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-stone-500">
                      สร้างเมื่อ {new Date(viewingOrder.createdAt).toLocaleString('th-TH', { hour12: false })}
                      {' • '}
                      อัปเดตล่าสุด {new Date(viewingOrder.updatedAt).toLocaleString('th-TH', { hour12: false })}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${pmMeta.badge}`}>
                    {pmMeta.label}
                  </span>
                  <span className={`rounded-lg border px-2.5 py-1 text-xs font-bold ${stMeta.badge}`}>
                    {stMeta.label}
                  </span>
                  <button
                    type="button"
                    onClick={() => setViewingOrderId(null)}
                    className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-200"
                    title="ปิด"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>

              {/* Modal Body */}
              <div className="flex-1 space-y-5 overflow-y-auto p-5 text-xs">
                <div className="grid gap-5 lg:grid-cols-2">
                  {/* Left Column: Customer, Product, NFC & Pricing */}
                  <div className="space-y-4">
                    <section className="space-y-2 rounded-xl border border-stone-200 bg-stone-50/70 p-3.5">
                      <h4 className="font-bold text-stone-900">ข้อมูลลูกค้า & การจัดส่ง</h4>
                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <div>
                          <span className="text-stone-500">ชื่อลูกค้า:</span>{' '}
                          <strong className="text-stone-900">{viewingOrder.customerName}</strong>
                        </div>
                        <div>
                          <span className="text-stone-500">ติดต่อ:</span>{' '}
                          <strong className="text-stone-900">{viewingOrder.contact || '-'}</strong>
                        </div>
                        <div>
                          <span className="text-stone-500">วิธีรับสินค้า:</span>{' '}
                          <strong className="text-stone-900">
                            {viewingOrder.deliveryMethod === 'shipping' ? 'ส่งกลับบ้าน' : 'รับที่บูธหน้าร้าน'}
                          </strong>
                        </div>
                        <div>
                          <span className="text-stone-500">ค่าส่ง:</span>{' '}
                          <strong className="text-stone-900">
                            ฿{(viewingOrder.shippingFee || 0).toLocaleString()}
                          </strong>
                        </div>
                      </div>
                      {viewingOrder.deliveryMethod === 'shipping' && (
                        <div className="rounded-lg border border-sky-200 bg-white p-2.5 text-[11px] text-sky-950">
                          <strong>ที่อยู่จัดส่ง:</strong> {viewingOrder.shippingAddress || 'ยังไม่ระบุที่อยู่'}
                        </div>
                      )}
                      {viewingOrder.notes && (
                        <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-2.5 text-[11px] text-amber-950">
                          <strong>หมายเหตุ:</strong> {viewingOrder.notes}
                        </div>
                      )}
                    </section>

                    <section className="space-y-2 rounded-xl border border-stone-200 bg-white p-3.5">
                      <h4 className="font-bold text-stone-900">รายละเอียดชิ้นงาน & ชิป NFC</h4>
                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <div>
                          <span className="text-stone-500">ทรงไม้:</span>{' '}
                          <strong className="text-stone-900">{viewingOrder.woodShape}</strong>
                        </div>
                        <div>
                          <span className="text-stone-500">สไตล์งาน:</span>{' '}
                          <strong className="text-stone-900">{viewingOrder.styleType}</strong>
                        </div>
                        <div>
                          <span className="text-stone-500">ข้อความสลัก:</span>{' '}
                          <strong className="text-stone-900">{viewingOrder.engravedText || '-'}</strong>
                        </div>
                        <div>
                          <span className="text-stone-500">จำนวน:</span>{' '}
                          <strong className="text-stone-900">{viewingOrder.quantity} ชิ้น</strong>
                        </div>
                      </div>

                      <div className="border-t border-stone-100 pt-2">
                        <div className="mb-1 flex items-center justify-between">
                          <span className="inline-flex items-center gap-1 font-semibold text-sky-900">
                            <Wifi className="h-3.5 w-3.5 text-sky-600" />
                            {viewingOrder.hasNfc
                              ? `ฝังชิป NFC (${nfcList.length} ลิงก์ • ${totalNfcBytes}/${NTAG213_MAX_BYTES} B)`
                              : 'ไม่มีชิป NFC'}
                          </span>
                          {viewingOrder.hasNfc && nfcList.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(nfcList.map((l) => l.url).join('\n'));
                                onShowToast(`คัดลอกลิงก์ NFC คิว ${viewingOrder.queueNo} แล้ว`);
                              }}
                              className="inline-flex items-center gap-1 rounded border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-900 hover:bg-sky-100"
                            >
                              <ClipboardCopy className="h-3 w-3" />
                              คัดลอกทั้งหมด
                            </button>
                          )}
                        </div>
                        {viewingOrder.hasNfc && nfcList.length > 0 && (
                          <div className="space-y-1">
                            {nfcList.map((lnk, idx) => (
                              <div
                                key={idx}
                                className="flex items-center justify-between gap-2 rounded-lg bg-sky-50/70 px-2.5 py-1.5 text-[11px]"
                              >
                                <div className="min-w-0 flex-1 truncate text-sky-950">
                                  {lnk.label && <strong className="mr-1">{lnk.label}:</strong>}
                                  <span className="font-mono">{lnk.url}</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard.writeText(lnk.url);
                                    onShowToast(`คัดลอกลิงก์ ${lnk.label || idx + 1} แล้ว`);
                                  }}
                                  className="shrink-0 text-sky-700 hover:text-sky-950"
                                >
                                  <ClipboardCopy className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </section>

                    <section className="space-y-2.5 rounded-xl border border-stone-200 bg-stone-50/70 p-3.5">
                      <h4 className="font-bold text-stone-900">สรุปยอดเงิน & สถานะการชำระเงิน</h4>
                      <div className="space-y-1 text-[11px]">
                        <div className="flex justify-between">
                          <span className="text-stone-600">
                            ค่าสินค้า ({viewingOrder.quantity} × ฿{viewingOrder.unitPrice.toLocaleString()}):
                          </span>
                          <span className="font-semibold text-stone-900">฿{itemsRevenue.toLocaleString()}</span>
                        </div>
                        {(viewingOrder.shippingFee || 0) > 0 && (
                          <div className="flex justify-between">
                            <span className="text-stone-600">ค่าจัดส่ง:</span>
                            <span className="font-semibold text-stone-900">
                              ฿{(viewingOrder.shippingFee || 0).toLocaleString()}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between border-t border-stone-200 pt-1 text-sm font-black text-amber-800">
                          <span>ยอดรวมทั้งสิ้น:</span>
                          <span>฿{viewingOrder.totalPrice.toLocaleString()}</span>
                        </div>
                        <div className="flex justify-between text-[11px] text-stone-500">
                          <span>ต้นทุนรวม (฿{viewingOrder.totalCost.toLocaleString()}):</span>
                          <span className="font-bold text-emerald-700">
                            กำไร +฿{viewingOrder.profit.toLocaleString()}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-1.5 border-t border-stone-200 pt-2">
                        {(['transfer', 'cash', 'unpaid'] as PaymentStatus[]).map((pm) => (
                          <button
                            key={pm}
                            type="button"
                            onClick={() => handleUpdateOrder(viewingOrder.id, { paymentStatus: pm })}
                            className={`flex-1 rounded-lg border py-1.5 text-[11px] font-semibold transition ${
                              viewingOrder.paymentStatus === pm
                                ? PAYMENT_META[pm].badge
                                : 'border-stone-200 bg-white text-stone-600 hover:bg-stone-50'
                            }`}
                          >
                            {PAYMENT_META[pm].label}
                          </button>
                        ))}
                      </div>
                    </section>
                  </div>

                  {/* Right Column: Payment Slip + Design Previews + Drive */}
                  <div className="space-y-4">
                    {/* Payment Slip Section */}
                    <section className="space-y-2.5 rounded-xl border border-sky-200 bg-sky-50/40 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="flex items-center gap-1.5 font-bold text-sky-950">
                          <Receipt className="h-4 w-4 text-sky-700" />
                          ภาพหลักฐานการจ่ายเงิน (สลิปโอน)
                        </h4>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={detailSlipUploading}
                            onClick={() => detailSlipInputRef.current?.click()}
                            className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-white px-2.5 py-1 text-[11px] font-bold text-sky-900 hover:bg-sky-50 disabled:opacity-50"
                          >
                            {detailSlipUploading ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Upload className="h-3 w-3" />
                            )}
                            {viewingOrder.hasPaymentSlip ? 'เปลี่ยนรูปสลิป' : 'แนบรูปสลิป'}
                          </button>
                          <input
                            ref={detailSlipInputRef}
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (file) handleUploadSlipForOrder(viewingOrder.id, file);
                            }}
                          />
                        </div>
                      </div>

                      {slipOwnerOrder ? (
                        <div className="space-y-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSlipZoomed(false);
                              setViewingSlipOrder(slipOwnerOrder);
                            }}
                            className="group relative block w-full overflow-hidden rounded-xl border border-sky-200 bg-white p-2 text-center"
                            title="คลิกเพื่อขยายดูสลิปเต็มจอและตรวจยอด"
                          >
                            <img
                              src={slipUrl}
                              alt="สลิปโอนเงิน"
                              className="mx-auto max-h-60 rounded-lg object-contain"
                            />
                            <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 text-[10px] font-bold text-sky-900 group-hover:bg-sky-200">
                              <Maximize2 className="h-3 w-3" />
                              ขยายดูสลิปเต็ม / ยืนยันยอดโอน
                            </span>
                          </button>
                        </div>
                      ) : (
                        <div className="rounded-xl border border-dashed border-sky-200 bg-white/80 py-6 text-center text-[11px] text-stone-500">
                          ยังไม่มีภาพสลิปโอนเงินแนบในออเดอร์นี้ (กดปุ่ม &ldquo;แนบรูปสลิป&rdquo; ด้านบนเพื่อเพิ่มได้)
                        </div>
                      )}
                    </section>

                    {/* Design Preview Images */}
                    <section className="space-y-2.5 rounded-xl border border-stone-200 bg-white p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="font-bold text-stone-900">ภาพแบบงาน & ไฟล์เลเซอร์</h4>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {viewingOrder.driveFolderUrl && (
                            <a
                              href={viewingOrder.driveFolderUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-900 hover:bg-emerald-100"
                            >
                              <ExternalLink className="h-3 w-3" />
                              Drive
                            </a>
                          )}
                          {(viewingOrder.hasSvgFile || detailCanPullFromDrive) && (
                            <a
                              href={withUrlBase(`/api/orders/${encodeURIComponent(viewingOrder.id)}/svg`)}
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-900 hover:bg-amber-100"
                            >
                              <FileCode2 className="h-3 w-3" />
                              โหลด SVG
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              const target = viewingOrder;
                              setViewingOrderId(null);
                              onOpenOrderInStudio(
                                target.id,
                                hasDesignAssets || detailCanPullFromDrive ? undefined : { createNew: true },
                              );
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2 py-1 text-[10px] font-semibold text-stone-700 hover:bg-stone-50"
                          >
                            <PenTool className="h-3 w-3" />
                            {hasDesignAssets || detailCanPullFromDrive ? 'แก้ในสตูดิโอ' : 'ออกแบบ'}
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        {(viewingOrder.hasDesignFile || viewingOrder.thumbnailDataUrl || detailCanPullFromDrive) && (
                          <div className="rounded-xl border border-stone-200 bg-stone-50 p-2 text-center">
                            <div className="mb-1 text-[10px] font-semibold text-stone-500">พรีวิวไม้จริง</div>
                            <img
                              src={
                                viewingOrder.hasDesignFile || detailCanPullFromDrive
                                  ? mockupUrl
                                  : viewingOrder.thumbnailDataUrl
                                    ? withUrlBase(viewingOrder.thumbnailDataUrl)
                                    : undefined
                              }
                              onError={(e) => {
                                const fallbackThumb = viewingOrder.thumbnailDataUrl
                                  ? withUrlBase(viewingOrder.thumbnailDataUrl)
                                  : '';
                                if (fallbackThumb && e.currentTarget.src !== fallbackThumb) {
                                  e.currentTarget.src = fallbackThumb;
                                }
                              }}
                              alt="Mockup"
                              className="mx-auto h-36 w-full rounded-lg bg-white object-contain"
                            />
                          </div>
                        )}
                        {(viewingOrder.hasDesignFile || viewingOrder.hasSvgFile || detailCanPullFromDrive) && (
                          <div className="rounded-xl border border-stone-200 bg-stone-50 p-2 text-center">
                            <div className="mb-1 text-[10px] font-semibold text-stone-500">ไฟล์ลายเส้นยิงเลเซอร์ (ขาว-ดำ)</div>
                            <img
                              src={laserBwUrl}
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                              }}
                              alt="Laser B&W"
                              className="mx-auto h-36 w-full rounded-lg bg-white object-contain"
                            />
                          </div>
                        )}
                      </div>

                      {!hasDesignAssets && !viewingOrder.thumbnailDataUrl && !detailCanPullFromDrive && (
                        <div className="rounded-xl border border-dashed border-stone-200 bg-stone-50 py-5 text-center text-[11px] text-stone-500">
                          ออเดอร์นี้ยังไม่มีภาพแบบออกแบบ
                        </div>
                      )}

                      {designsList.length > 1 && (
                        <div className="space-y-1.5 border-t border-stone-100 pt-2">
                          <div className="text-[11px] font-bold text-stone-700">
                            แบบแยกย่อย ({designsList.length} แบบ)
                          </div>
                          {designsList.map((d) => (
                            <div
                              key={d.id}
                              className="flex items-center justify-between gap-2 rounded-lg border border-stone-200 bg-stone-50 p-2"
                            >
                              <div className="flex min-w-0 items-center gap-2">
                                {d.thumbnailDataUrl && (
                                  <img
                                    src={withUrlBase(d.thumbnailDataUrl)}
                                    alt={d.label}
                                    className="h-9 w-9 rounded border border-stone-200 bg-white object-contain"
                                  />
                                )}
                                <div className="min-w-0">
                                  <div className="truncate text-[11px] font-bold text-stone-900">
                                    {d.label} (×{d.copies})
                                  </div>
                                  <div className="truncate text-[10px] text-stone-500">
                                    {d.woodShape} {d.engravedText ? `• "${d.engravedText}"` : ''}
                                  </div>
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const targetId = viewingOrder.id;
                                    setViewingOrderId(null);
                                    onOpenOrderInStudio(targetId, { designId: d.id });
                                  }}
                                  className="rounded border border-stone-300 bg-white px-2 py-0.5 text-[10px] font-semibold"
                                >
                                  แก้แบบ
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const ord = viewingOrder;
                                    setViewingOrderId(null);
                                    onSendOrderToJig(ord, { designId: d.id });
                                  }}
                                  className="rounded border border-violet-300 bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-900"
                                >
                                  ลงจิ๊ก
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Payment Slip Verification Modal */}
      {viewingSlipOrder && (() => {
        const currentIdx = slipOrders.findIndex((o) => o.id === viewingSlipOrder.id);
        const prevSlip = currentIdx > 0 ? slipOrders[currentIdx - 1] : null;
        const nextSlip = currentIdx >= 0 && currentIdx < slipOrders.length - 1 ? slipOrders[currentIdx + 1] : null;
        const siblings = getOrderGroupSiblings(viewingSlipOrder);
        const groupGrandTotal = siblings.reduce((sum, s) => sum + s.totalPrice, 0);
        const slipUrl = withUrlBase(
          `/api/orders/${encodeURIComponent(viewingSlipOrder.id)}/slip?v=${encodeURIComponent(viewingSlipOrder.updatedAt)}`,
        );
        const isConfirmedTransfer = viewingSlipOrder.paymentStatus === 'transfer';

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/75 p-4 backdrop-blur-xs"
            onClick={() => {
              setViewingSlipOrder(null);
              setSlipZoomed(false);
            }}
          >
            <div
              className={`flex max-h-[92vh] w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ${
                slipZoomed ? 'max-w-3xl' : 'max-w-lg'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header + Prev/Next */}
              <div className="flex items-center justify-between border-b border-stone-200 px-4 py-3">
                <div className="flex min-w-0 items-center gap-2">
                  <Receipt className="h-4 w-4 shrink-0 text-sky-700" />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-bold text-stone-900">
                      ตรวจสลิปโอน • {siblings.map((s) => s.queueNo).join(', ')} ({viewingSlipOrder.customerName})
                    </div>
                    {slipOrders.length > 1 && currentIdx >= 0 && (
                      <div className="text-[11px] text-stone-500">
                        สลิปที่ {currentIdx + 1} จาก {slipOrders.length}
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setSlipZoomed((z) => !z)}
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-2 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-100"
                    title={slipZoomed ? 'ย่อขนาดรูปสลิป' : 'ขยายรูปสลิปให้ใหญ่ขึ้น'}
                  >
                    {slipZoomed ? <ZoomOut className="h-3.5 w-3.5" /> : <ZoomIn className="h-3.5 w-3.5" />}
                    {slipZoomed ? 'ย่อ' : 'ขยาย'}
                  </button>
                  {slipOrders.length > 1 && (
                    <>
                      <button
                        type="button"
                        disabled={!prevSlip}
                        onClick={() => prevSlip && setViewingSlipOrder(prevSlip)}
                        className="rounded-lg border border-stone-200 p-1.5 text-stone-600 hover:bg-stone-100 disabled:opacity-35"
                        title="สลิปก่อนหน้า"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        disabled={!nextSlip}
                        onClick={() => nextSlip && setViewingSlipOrder(nextSlip)}
                        className="rounded-lg border border-stone-200 p-1.5 text-stone-600 hover:bg-stone-100 disabled:opacity-35"
                        title="สลิปถัดไป"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setViewingSlipOrder(null);
                      setSlipZoomed(false);
                    }}
                    className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Order & Amount Summary Bar */}
              <div className="space-y-2 border-b border-stone-200 bg-stone-50 px-4 py-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-stone-500">
                      ยอดโอน{siblings.length > 1 ? `รวมทั้งชุด (${siblings.length} แบบ)` : ''}:
                    </span>{' '}
                    <span className="text-lg font-black text-amber-800">฿{groupGrandTotal.toLocaleString()}</span>
                    {viewingSlipOrder.deliveryMethod === 'shipping' && (
                      <span className="ml-2 inline-flex items-center gap-1 rounded bg-sky-100 px-2 py-0.5 text-[10px] font-bold text-sky-900">
                        <Truck className="h-3 w-3" />
                        รวมค่าส่งกลับบ้าน
                      </span>
                    )}
                  </div>
                  <span
                    className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold ${
                      PAYMENT_META[viewingSlipOrder.paymentStatus].badge
                    }`}
                  >
                    {PAYMENT_META[viewingSlipOrder.paymentStatus].label}
                  </span>
                </div>
                {viewingSlipOrder.contact && (
                  <div className="text-[11px] text-stone-600">ติดต่อ: {viewingSlipOrder.contact}</div>
                )}
                {viewingSlipOrder.deliveryMethod === 'shipping' && viewingSlipOrder.shippingAddress && (
                  <div className="rounded-lg border border-sky-200 bg-white px-2.5 py-1.5 text-[11px] text-sky-950">
                    <strong>ที่อยู่จัดส่ง:</strong> {viewingSlipOrder.shippingAddress}
                  </div>
                )}
              </div>

              {/* Slip Image */}
              <div className="flex-1 overflow-auto bg-stone-100 p-4 text-center">
                <img
                  src={slipUrl}
                  alt="สลิปโอนเงิน"
                  onClick={() => setSlipZoomed((z) => !z)}
                  title="คลิกเพื่อสลับย่อ/ขยายรูปสลิป"
                  className={`mx-auto rounded-xl border border-stone-200 bg-white object-contain shadow-xs ${
                    slipZoomed ? 'max-h-none w-full cursor-zoom-out' : 'max-h-[55vh] cursor-zoom-in'
                  }`}
                />
              </div>

              {/* Quick Approve / Unpaid / Open Full Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 bg-white px-4 py-3">
                <a
                  href={slipUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  เปิดรูปเต็ม
                </a>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={updatingSlipPayment}
                    onClick={() => handleSetGroupPaymentStatus(viewingSlipOrder, 'unpaid')}
                    className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                  >
                    ยังไม่ผ่าน / รอโอน
                  </button>
                  <button
                    type="button"
                    disabled={updatingSlipPayment}
                    onClick={() => handleSetGroupPaymentStatus(viewingSlipOrder, 'transfer')}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-xs disabled:opacity-50 ${
                      isConfirmedTransfer
                        ? 'bg-emerald-700 hover:bg-emerald-800'
                        : 'bg-sky-700 hover:bg-sky-800'
                    }`}
                  >
                    {updatingSlipPayment ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    {isConfirmedTransfer ? 'ยืนยันยอดโอนแล้ว ✓' : 'ยืนยันยอดโอนถูกต้อง ✓'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Expanded PromptPay QR Modal (OrderTracker) */}
      {showQrModal && promptPayQrDataUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/80 p-4 backdrop-blur-xs"
          onClick={() => setShowQrModal(false)}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-stone-200 px-5 py-3.5">
              <div>
                <h3 className="text-base font-extrabold text-stone-900">สแกนจ่ายผ่าน PromptPay</h3>
                <p className="text-xs text-stone-500">ให้ลูกค้าสแกน QR นี้เพื่อโอนเงิน</p>
              </div>
              <button
                type="button"
                onClick={() => setShowQrModal(false)}
                className="rounded-xl p-1.5 text-stone-500 hover:bg-stone-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex flex-col items-center bg-stone-50 px-6 py-6 text-center">
              <div className="mb-3 rounded-full bg-emerald-100 px-4 py-1 text-sm font-black text-emerald-900">
                ยอดชำระ ฿{grandTotal.toLocaleString()}
              </div>
              <div className="rounded-3xl border border-stone-200 bg-white p-4 shadow-sm">
                <img
                  src={promptPayQrDataUrl}
                  alt="PromptPay QR"
                  className="h-72 w-72 rounded-xl object-contain sm:h-80 sm:w-80"
                />
              </div>
              {(settings?.promptPayName || settings?.promptPayId) && (
                <div className="mt-4 space-y-0.5 text-xs text-stone-700">
                  {settings?.promptPayName && (
                    <div>
                      ชื่อบัญชี: <strong className="text-stone-950">{settings.promptPayName}</strong>
                    </div>
                  )}
                  {settings?.promptPayId && (
                    <div className="font-mono">
                      พร้อมเพย์:{' '}
                      <strong className="text-stone-950">
                        {formatPromptPayIdDisplay(settings.promptPayId)}
                      </strong>
                    </div>
                  )}
                </div>
              )}
              <button
                type="button"
                onClick={() => setShowQrModal(false)}
                className="mt-5 w-full rounded-2xl bg-stone-900 py-2.5 text-xs font-bold text-white hover:bg-stone-800"
              >
                ปิดหน้าต่าง QR
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Storage Cleanup Confirmation Modal */}
      {showCleanupModal && storageStatus && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-4 backdrop-blur-xs"
          onClick={() => !cleaningStorage && setShowCleanupModal(false)}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-stone-200 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <HardDrive className="h-5 w-5 text-amber-700" />
                <h3 className="text-sm font-bold text-stone-900">ล้างไฟล์รูปของคิวที่เสร็จแล้ว</h3>
              </div>
              <button
                type="button"
                disabled={cleaningStorage}
                onClick={() => setShowCleanupModal(false)}
                className="rounded-lg p-1 text-stone-500 hover:bg-stone-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 p-5 text-xs text-stone-700">
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-950">
                <div className="font-bold">
                  พร้อมล้างทั้งหมด{' '}
                  {sheetLinked && cleanupOnlySynced
                    ? storageStatus.cleanableSyncedOrderCount
                    : storageStatus.cleanableOrderCount}{' '}
                  คิว (คืนพื้นที่ประมาณ{' '}
                  {formatStorageBytes(
                    sheetLinked && cleanupOnlySynced
                      ? storageStatus.cleanableSyncedBytes
                      : storageStatus.cleanableBytes,
                  )}
                  )
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-amber-900">
                  ระบบจะลบเฉพาะไฟล์ภาพต้นฉบับ, ภาพพรีวิว, สลิป, ไฟล์ออกแบบ และ SVG ในเครื่องเซิร์ฟเวอร์ของคิวที่สถานะ{' '}
                  <strong>เสร็จแล้ว / ยกเลิก</strong> เท่านั้น
                </p>
              </div>

              <ul className="space-y-1 rounded-xl border border-stone-200 bg-stone-50 p-3 text-[11px] text-stone-700">
                <li>• ข้อมูลยอดขาย, รายการออเดอร์ และเลขคิว (Q...) ยังอยู่ครบเหมือนเดิม ไม่รีเซ็ต</li>
                <li>• ภาพตัวอย่างขนาดเล็ก (Thumbnail) ยังแสดงในหน้ารายการคิวได้ตามปกติ</li>
                <li>• <strong>ไม่ลบข้อมูลและไฟล์บน Google Sheets / Google Drive</strong></li>
              </ul>

              {sheetLinked && (
                <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2 text-[11px] font-semibold text-stone-800 hover:bg-stone-50">
                  <input
                    type="checkbox"
                    checked={cleanupOnlySynced}
                    onChange={(e) => setCleanupOnlySynced(e.target.checked)}
                    className="h-4 w-4 accent-emerald-700"
                  />
                  ล้างเฉพาะคิวที่ซิงค์ขึ้น Google Sheets แล้วเท่านั้น ({storageStatus.cleanableSyncedOrderCount} คิว)
                </label>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-stone-200 px-5 py-3">
              <button
                type="button"
                disabled={cleaningStorage}
                onClick={() => setShowCleanupModal(false)}
                className="rounded-xl px-4 py-2 text-xs font-medium text-stone-600 hover:bg-stone-100"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={
                  cleaningStorage ||
                  (sheetLinked && cleanupOnlySynced
                    ? storageStatus.cleanableSyncedOrderCount === 0
                    : storageStatus.cleanableOrderCount === 0)
                }
                onClick={handleCleanupStorage}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-700 px-4 py-2 text-xs font-bold text-white hover:bg-amber-800 disabled:opacity-50"
              >
                {cleaningStorage ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                {cleaningStorage ? 'กำลังล้างไฟล์...' : 'ยืนยันล้างไฟล์รูป'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Google Sheets Easy Link Modal */}
      {showSheetModal && (
        <GoogleSheetsModal
          settings={settings}
          onClose={() => setShowSheetModal(false)}
          onSaved={(updated) => {
            onSettingsUpdated(updated);
            onShowToast('บันทึกการเชื่อมต่อ Google Sheets แล้ว!');
          }}
        />
      )}
    </div>
  );
}

function GoogleSheetsModal({
  settings,
  onClose,
  onSaved,
}: {
  settings: PublicSettings | null;
  onClose: () => void;
  onSaved: (settings: PublicSettings) => void;
}) {
  const [webhookUrl, setWebhookUrl] = useState(settings?.sheetWebhookUrl || '');
  const [viewUrl, setViewUrl] = useState(settings?.sheetViewUrl || '');
  const [defaultPrice, setDefaultPrice] = useState(settings?.defaultUnitPrice ?? 100);
  const [defaultCost, setDefaultCost] = useState(settings?.defaultUnitCost ?? 19);
  const [copiedCode, setCopiedCode] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testingDrive, setTestingDrive] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string; folderUrl?: string } | null>(null);

  function handleCopyCode() {
    navigator.clipboard.writeText(GOOGLE_APPS_SCRIPT_CODE);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  }

  async function saveConfig(): Promise<PublicSettings> {
    const res = await fetch(withUrlBase('/api/settings'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sheetWebhookUrl: webhookUrl.trim(),
        sheetViewUrl: viewUrl.trim(),
        defaultUnitPrice: defaultPrice,
        defaultUnitCost: defaultCost,
      }),
    });
    const data = (await res.json()) as { settings?: PublicSettings; error?: string };
    if (!res.ok || !data.settings) throw new Error(data.error || 'บันทึกไม่สำเร็จ');
    onSaved(data.settings);
    return data.settings;
  }

  async function handleTest() {
    setTesting(true);
    setFeedback(null);
    try {
      await saveConfig();
      const res = await fetch(withUrlBase('/api/orders/test-sheet'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ webhookUrl: webhookUrl.trim() }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error || 'เชื่อมต่อไม่สำเร็จ');
      setFeedback({ type: 'ok', text: data.message || 'เชื่อมต่อสำเร็จ!' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'เชื่อมต่อไม่สำเร็จ' });
    } finally {
      setTesting(false);
    }
  }

  async function handleTestDrive() {
    setTestingDrive(true);
    setFeedback(null);
    try {
      await saveConfig();
      const res = await fetch(withUrlBase('/api/orders/test-drive'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ webhookUrl: webhookUrl.trim() }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        error?: string;
        folderUrl?: string;
      };
      if (!res.ok || !data.ok) throw new Error(data.message || data.error || 'ทดสอบ Google Drive ไม่สำเร็จ');
      setFeedback({
        type: 'ok',
        text: data.message || 'ทดสอบอัปโหลดขึ้น Google Drive สำเร็จ!',
        folderUrl: data.folderUrl,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'ทดสอบ Google Drive ไม่สำเร็จ' });
    } finally {
      setTestingDrive(false);
    }
  }

  async function handleSave() {
    setSaving(true);
    setFeedback(null);
    try {
      await saveConfig();
      setFeedback({ type: 'ok', text: 'บันทึกการตั้งค่าเรียบร้อย' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-emerald-700" />
            <h2 className="text-base font-bold text-stone-900">เชื่อมต่อ Google Sheets อัตโนมัติ (4 ขั้นตอนง่ายๆ)</h2>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          <ol className="space-y-1.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 leading-relaxed text-emerald-950">
            <li>1. เปิด <strong>Google Sheets</strong> ที่ต้องการเก็บออเดอร์ → เมนู <strong>ส่วนขยาย (Extensions) → Apps Script</strong></li>
            <li>2. ลบโค้ดเดิมออกให้หมด แล้วกดปุ่มคัดลอกโค้ดด้านล่างไปวาง จากนั้นกด <strong>บันทึก (Ctrl+S)</strong></li>
            <li>
              3. กดปุ่ม <strong>ทำให้ใช้งานได้ (Deploy) → การทำให้ใช้งานได้รายการใหม่ (New deployment)</strong> →
              เลือกประเภท <strong>เว็บแอป (Web app)</strong> → ช่อง <strong>ผู้มีสิทธิ์เข้าถึง</strong> เลือก{' '}
              <strong>ทุกคน (Anyone)</strong> → กด Deploy
            </li>
            <li>4. คัดลอก <strong>URL ของเว็บแอป</strong> มาวางในช่องด้านล่าง (เวลาเพิ่ม/แก้คิว ระบบจะอัปเดตเข้าชีตให้อัตโนมัติ!)</li>
          </ol>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className="font-bold text-stone-800">โค้ด Google Apps Script (สร้างหัวตาราง & อัปเดตคิวอัตโนมัติ)</span>
              <button
                type="button"
                onClick={handleCopyCode}
                className="flex items-center gap-1 rounded-lg bg-stone-900 px-3 py-1 text-[11px] font-semibold text-white hover:bg-stone-800"
              >
                {copiedCode ? <Check className="h-3.5 w-3.5" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
                {copiedCode ? 'คัดลอกแล้ว!' : 'คัดลอกโค้ด'}
              </button>
            </div>
            <pre className="max-h-40 overflow-auto rounded-xl border border-stone-200 bg-stone-900 p-3 font-mono text-[11px] text-stone-100">
              {GOOGLE_APPS_SCRIPT_CODE}
            </pre>
          </div>

          <div className="space-y-3">
            <div>
              <label className="font-semibold text-stone-700">Google Apps Script Web App URL (สำหรับส่งข้อมูลอัตโนมัติ)</label>
              <input
                type="url"
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder="https://script.google.com/macros/s/...../exec"
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-mono text-[11px] outline-none focus:border-amber-600"
              />
            </div>

            <div>
              <label className="font-semibold text-stone-700">ลิงก์หน้า Google Sheet ของร้าน (ไม่บังคับ — ไว้กดปุ่มเปิดดูชีตเร็วๆ)</label>
              <input
                type="url"
                value={viewUrl}
                onChange={(e) => setViewUrl(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/...../edit"
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-mono text-[11px] outline-none focus:border-amber-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-stone-700">ราคาขายเริ่มต้น/ชิ้น (บาท)</label>
                <input
                  type="number"
                  min={0}
                  value={defaultPrice}
                  onChange={(e) => setDefaultPrice(Math.max(0, Number(e.target.value) || 0))}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="font-semibold text-stone-700">ต้นทุนเริ่มต้น ไม้+NFC (บาท)</label>
                <input
                  type="number"
                  min={0}
                  value={defaultCost}
                  onChange={(e) => setDefaultCost(Math.max(0, Number(e.target.value) || 0))}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-1.5"
                />
              </div>
            </div>
          </div>

          {feedback && (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 font-medium ${
                feedback.type === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              <div className="flex items-center gap-2">
                {feedback.type === 'ok' && <CheckCircle2 className="h-4 w-4 shrink-0" />}
                <span>{feedback.text}</span>
              </div>
              {feedback.folderUrl && (
                <a
                  href={feedback.folderUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-900 hover:bg-emerald-100"
                >
                  <ExternalLink className="h-3 w-3" />
                  เปิดโฟลเดอร์ Drive
                </a>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 px-5 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={testing || testingDrive || saving}
              onClick={handleTest}
              className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
            >
              {testing ? 'กำลังทดสอบ...' : 'ทดสอบเชื่อมต่อชีต'}
            </button>
            <button
              type="button"
              disabled={testing || testingDrive || saving}
              onClick={handleTestDrive}
              className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50"
            >
              {testingDrive ? 'กำลังทดสอบ Drive...' : 'ทดสอบ Google Drive'}
            </button>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2 text-xs font-medium text-stone-600 hover:bg-stone-100"
            >
              ปิด
            </button>
            <button
              type="button"
              disabled={saving || testing || testingDrive}
              onClick={handleSave}
              className="rounded-xl bg-amber-700 px-5 py-2 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
            >
              {saving ? 'กำลังบันทึก...' : 'บันทึกการตั้งค่า'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
