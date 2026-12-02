import {
  ArrowLeft,
  CheckCircle2,
  CopyPlus,
  Loader2,
  Minus,
  Plus,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { OrderDesignVariant, OrderItem } from '../types';
import { withUrlBase } from '../utils/urlBase';

interface OrderDesignBarProps {
  order: OrderItem;
  activeDesignId: string | null;
  designLabel: string;
  designCopies: number;
  saving: boolean;
  hasLayers: boolean;
  onChangeDesignLabel: (label: string) => void;
  onChangeDesignCopies: (copies: number) => void;
  onSelectDesign: (designId: string) => void;
  onStartBlankNewDesign: () => void;
  onDuplicateCurrentAsNew: () => void;
  onSaveDesign: (afterAction: 'stay' | 'next-blank') => void;
  onDeleteDesign: (designId: string) => void;
  onSyncOrderQuantity: (nextQty: number) => void;
  onBackToOrders: () => void;
  onExitOrderMode: () => void;
}

export function OrderDesignBar({
  order,
  activeDesignId,
  designLabel,
  designCopies,
  saving,
  hasLayers,
  onChangeDesignLabel,
  onChangeDesignCopies,
  onSelectDesign,
  onStartBlankNewDesign,
  onDuplicateCurrentAsNew,
  onSaveDesign,
  onDeleteDesign,
  onSyncOrderQuantity,
  onBackToOrders,
  onExitOrderMode,
}: OrderDesignBarProps) {
  const designs: OrderDesignVariant[] =
    order.designs && order.designs.length > 0
      ? order.designs
      : order.hasDesignFile
        ? [
            {
              id: 'd-primary',
              label: 'แบบที่ 1',
              copies: order.quantity,
              woodShape: order.woodShape,
              styleType: order.styleType,
              engravedText: order.engravedText,
              thumbnailDataUrl: order.thumbnailDataUrl,
              hasDesignFile: true,
              hasSvgFile: Boolean(order.hasSvgFile),
              updatedAt: order.updatedAt,
            },
          ]
        : [];

  const otherAllocated = designs
    .filter((d) => d.id !== activeDesignId)
    .reduce((sum, d) => sum + Math.max(1, d.copies || 1), 0);
  const projectedTotal = otherAllocated + Math.max(1, designCopies);
  const remainingForCurrent = Math.max(0, order.quantity - otherAllocated);
  const remainingAfterCurrent = Math.max(0, order.quantity - projectedTotal);

  const allocStatus =
    projectedTotal === order.quantity
      ? 'exact'
      : projectedTotal < order.quantity
        ? 'under'
        : 'over';

  return (
    <div className="shrink-0 border-b border-amber-300 bg-gradient-to-r from-amber-50 via-white to-amber-50/70 px-3 py-2 text-xs shadow-2xs">
      {/* Row 1: Order Context & Save Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onBackToOrders}
            className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            กลับหน้าคิว
          </button>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-lg bg-amber-800 px-2 py-0.5 font-mono text-[11px] font-bold text-white">
              {order.queueNo}
            </span>
            <span className="font-bold text-stone-900">{order.customerName}</span>
            <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-950">
              สั่ง {order.quantity} ชิ้น
            </span>
            <span className="rounded-md bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-700">
              {order.woodShape} • {order.styleType}
            </span>
            {order.engravedText && (
              <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900 ring-1 ring-amber-200">
                ข้อความ: &ldquo;{order.engravedText}&rdquo;
              </span>
            )}
            {order.notes && (
              <span className="max-w-xs truncate text-[11px] text-stone-600" title={order.notes}>
                หมายเหตุ: {order.notes}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Variant Label & Copies */}
          <div className="flex items-center gap-1.5 rounded-xl border border-amber-200 bg-white px-2 py-1">
            <span className="text-[11px] font-semibold text-stone-500">ชื่อแบบ:</span>
            <input
              type="text"
              value={designLabel}
              onChange={(e) => onChangeDesignLabel(e.target.value)}
              placeholder={`แบบที่ ${designs.length + 1}`}
              className="w-28 rounded border border-stone-200 px-1.5 py-0.5 text-[11px] font-semibold text-stone-900 outline-none focus:border-amber-600"
            />

            {(order.quantity > 1 || designs.length > 0) && (
              <>
                <span className="ml-1 text-[11px] font-semibold text-stone-500">จำนวน:</span>
                <div className="flex items-center rounded-lg border border-stone-200 bg-stone-50">
                  <button
                    type="button"
                    onClick={() => onChangeDesignCopies(Math.max(1, designCopies - 1))}
                    className="px-1.5 py-0.5 text-stone-600 hover:bg-stone-200"
                    title="ลดจำนวน"
                  >
                    <Minus className="h-3 w-3" />
                  </button>
                  <span className="min-w-6 text-center font-mono text-[11px] font-bold text-stone-900">
                    {designCopies}
                  </span>
                  <button
                    type="button"
                    onClick={() => onChangeDesignCopies(designCopies + 1)}
                    className="px-1.5 py-0.5 text-stone-600 hover:bg-stone-200"
                    title="เพิ่มจำนวน"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </div>

                {remainingForCurrent > 0 && remainingForCurrent !== designCopies && (
                  <button
                    type="button"
                    onClick={() => onChangeDesignCopies(remainingForCurrent)}
                    className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 hover:bg-amber-200"
                    title="กำหนดจำนวนให้พอดีกับที่เหลือในออเดอร์"
                  >
                    {otherAllocated === 0
                      ? `ใช้ทั้ง ${order.quantity} ชิ้น`
                      : `ใช้ที่เหลือ (${remainingForCurrent} ชิ้น)`}
                  </button>
                )}
              </>
            )}
          </div>

          {/* Allocation Progress */}
          {(order.quantity > 1 || designs.length > 0) && (
            <div
              className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold ${
                allocStatus === 'exact'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : allocStatus === 'under'
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : 'border-sky-200 bg-sky-50 text-sky-900'
              }`}
            >
              {allocStatus === 'exact' && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />}
              <span>
                จัดสรร {projectedTotal}/{order.quantity} ชิ้น
              </span>
              {allocStatus === 'over' && (
                <button
                  type="button"
                  onClick={() => onSyncOrderQuantity(projectedTotal)}
                  className="ml-1 rounded bg-sky-700 px-1.5 py-0.5 text-[10px] font-bold text-white hover:bg-sky-800"
                >
                  อัปเดตออเดอร์เป็น {projectedTotal} ชิ้น
                </button>
              )}
            </div>
          )}

          {/* Save Buttons */}
          <button
            type="button"
            disabled={saving || !hasLayers}
            onClick={() => onSaveDesign('stay')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3 py-1.5 text-[11px] font-bold text-white shadow-xs transition hover:bg-emerald-800 disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            บันทึกแบบลงคิว {order.queueNo}
          </button>

          {order.quantity > 1 && (
            <button
              type="button"
              disabled={saving || !hasLayers}
              onClick={() => onSaveDesign('next-blank')}
              className="inline-flex items-center gap-1 rounded-xl border border-amber-400 bg-amber-100 px-2.5 py-1.5 text-[11px] font-bold text-amber-950 transition hover:bg-amber-200 disabled:opacity-50"
              title="บันทึกแบบนี้แล้วเปิดหน้าว่างออกแบบชิ้นถัดไปทันที"
            >
              <Sparkles className="h-3.5 w-3.5" />
              บันทึก & ออกแบบชิ้นถัดไป
              {remainingAfterCurrent > 0 ? ` (เหลือ ${remainingAfterCurrent})` : ''}
            </button>
          )}

          <button
            type="button"
            onClick={onExitOrderMode}
            className="rounded-lg p-1 text-stone-400 hover:bg-stone-200 hover:text-stone-700"
            title="ออกจากโหมดออกแบบออเดอร์"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Row 2: Design Variant Switcher Strip */}
      <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-amber-200/70 pt-1.5">
        <span className="text-[11px] font-bold text-stone-600">
          แบบในคิว ({designs.length}):
        </span>

        {designs.map((d) => {
          const isCurrent = d.id === activeDesignId;
          return (
            <div
              key={d.id}
              onClick={() => onSelectDesign(d.id)}
              className={`group flex cursor-pointer items-center gap-1.5 rounded-xl border px-2 py-1 text-[11px] transition ${
                isCurrent
                  ? 'border-amber-600 bg-amber-100 font-bold text-amber-950 shadow-2xs'
                  : 'border-stone-200 bg-white text-stone-700 hover:border-amber-400 hover:bg-amber-50/50'
              }`}
            >
              {d.thumbnailDataUrl && (
                <img
                  src={withUrlBase(d.thumbnailDataUrl)}
                  alt={d.label}
                  className="h-5 w-5 rounded border border-stone-200 bg-stone-50 object-contain"
                />
              )}
              <span>{d.label}</span>
              <span className="rounded bg-stone-900/10 px-1 py-0.2 font-mono text-[10px] font-bold">
                ×{d.copies}
              </span>
              {d.engravedText && (
                <span className="max-w-20 truncate text-[10px] text-stone-500">
                  &ldquo;{d.engravedText}&rdquo;
                </span>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (window.confirm(`ลบ "${d.label}" ออกจากคิว ${order.queueNo}?`)) {
                    onDeleteDesign(d.id);
                  }
                }}
                className="ml-0.5 rounded p-0.5 text-stone-400 opacity-70 hover:bg-rose-100 hover:text-rose-700 hover:opacity-100"
                title={`ลบ ${d.label}`}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          );
        })}

        {activeDesignId === null && (
          <span className="inline-flex items-center gap-1 rounded-xl border border-emerald-500 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-900">
            <Sparkles className="h-3 w-3 text-emerald-700" />
            กำลังออกแบบ: {designLabel || `แบบที่ ${designs.length + 1}`} (ยังไม่บันทึก)
          </span>
        )}

        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={onStartBlankNewDesign}
            className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-50"
          >
            <Plus className="h-3.5 w-3.5" />
            เพิ่มแบบใหม่ (หน้าว่าง)
          </button>
          {hasLayers && (
            <button
              type="button"
              onClick={onDuplicateCurrentAsNew}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-50"
              title="เก็บกรอบ/ข้อความ/เลย์เอาต์นี้ไว้เป็นแบบใหม่อีกชิ้น"
            >
              <CopyPlus className="h-3.5 w-3.5" />
              คัดลอกเป็นแบบใหม่
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
