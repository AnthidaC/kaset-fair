import type { OrderItem } from '../ordersService.js';
import type { JigProfile, JigSlot, LaserSlotAssignment } from './types.js';

interface NestCandidate {
  orderId: string;
  queueNo: string;
  customerName: string;
  designId?: string;
  designLabel?: string;
  woodShape: string;
  shapeId?: string;
  estimatedW: number;
  estimatedH: number;
}

function estimateBlankSizeMm(shapeLabel: string, shapeId?: string): { w: number; h: number } {
  const s = `${shapeId || ''} ${shapeLabel || ''}`.toLowerCase();
  if (s.includes('coaster-square') || s.includes('ที่รองแก้วสี่เหลี่ยม')) return { w: 90, h: 90 };
  if (s.includes('coaster-round') || s.includes('ที่รองแก้ววงกลม') || s.includes('ที่รองแก้วกลม')) {
    return { w: 88.5, h: 88.5 };
  }
  if (s.includes('rounded-square') || s.includes('สี่เหลี่ยมใหญ่') || s.includes('จัตุรัส')) {
    return { w: 45, h: 45 };
  }
  if (s.includes('circle') || s.includes('วงกลม') || s.includes('ทรงกลม')) return { w: 39.5, h: 39.5 };
  if (s.includes('rect-medium') || s.includes('oval') || s.includes('กลาง') || s.includes('วงรี')) {
    return { w: 28.5, h: 43.2 };
  }
  if (s.includes('heart') || s.includes('หัวใจ')) return { w: 42, h: 38 };
  return { w: 30, h: 50 };
}

function isPortraitShape(shapeLabel: string, w: number, h: number): boolean {
  const s = (shapeLabel || '').toLowerCase();
  if (s.includes('ที่รองแก้ว') || s.includes('coaster') || s.includes('วงกลม') || s.includes('circle') || s.includes('หัวใจ')) {
    return false;
  }
  return h > w;
}

function matchesCompatibleShape(slot: JigSlot, candidate: NestCandidate): boolean {
  if (!slot.compatibleShapes || slot.compatibleShapes.length === 0) return true;
  const hay = `${candidate.shapeId || ''} ${candidate.woodShape || ''}`.toLowerCase();
  return slot.compatibleShapes.some((token) => hay.includes(token.toLowerCase()));
}

function fitsDimensionWithTolerance(
  slot: JigSlot,
  candW: number,
  candH: number,
  toleranceMm = 10,
): { fits: boolean; rotate90: boolean; scoreDiff: number } {
  const diffDirect = Math.abs(slot.w - candW) + Math.abs(slot.h - candH);
  const fitsDirect = candW <= slot.w + toleranceMm && candH <= slot.h + toleranceMm && diffDirect <= toleranceMm * 3;

  const diffRot = Math.abs(slot.w - candH) + Math.abs(slot.h - candW);
  const fitsRot = candH <= slot.w + toleranceMm && candW <= slot.h + toleranceMm && diffRot <= toleranceMm * 3;

  if (fitsDirect && (!fitsRot || diffDirect <= diffRot)) {
    return { fits: true, rotate90: false, scoreDiff: diffDirect };
  }
  if (fitsRot) {
    return { fits: true, rotate90: true, scoreDiff: diffRot };
  }
  return { fits: false, rotate90: false, scoreDiff: Number.POSITIVE_INFINITY };
}

function expandOrderCandidates(orders: OrderItem[], onlyPending: boolean): NestCandidate[] {
  const list: NestCandidate[] = [];
  const filtered = onlyPending ? orders.filter((o) => o.status === 'pending') : orders.filter((o) => o.status !== 'cancelled');
  for (const order of filtered) {
    if (Array.isArray(order.designs) && order.designs.length > 0) {
      for (const d of order.designs) {
        const copies = Math.max(1, Number(d.copies) || 1);
        const shapeLabel = d.woodShape || order.woodShape;
        const size = estimateBlankSizeMm(shapeLabel, order.shapeId);
        for (let c = 0; c < copies; c++) {
          list.push({
            orderId: order.id,
            queueNo: order.queueNo,
            customerName: order.customerName,
            designId: d.id,
            designLabel: copies > 1 ? `${d.label} #${c + 1}` : d.label,
            woodShape: shapeLabel,
            shapeId: order.shapeId,
            estimatedW: size.w,
            estimatedH: size.h,
          });
        }
      }
    } else {
      const qty = Math.max(1, Number(order.quantity) || 1);
      const size = estimateBlankSizeMm(order.woodShape, order.shapeId);
      for (let c = 0; c < qty; c++) {
        list.push({
          orderId: order.id,
          queueNo: order.queueNo,
          customerName: order.customerName,
          designLabel: qty > 1 ? `ชิ้น ${c + 1}/${qty}` : undefined,
          woodShape: order.woodShape,
          shapeId: order.shapeId,
          estimatedW: size.w,
          estimatedH: size.h,
        });
      }
    }
  }
  return list;
}

/**
 * Automatically assigns pending/queued orders into compatible available jig slots
 * based on shape compatibility, dimensions, and 90-degree orientation matching.
 */
export function autoNestOrdersToJig(
  jig: JigProfile,
  orders: OrderItem[],
  options?: {
    existingOccupiedSlots?: string[];
    onlyPending?: boolean;
    maxSlots?: number;
  },
): {
  assignments: LaserSlotAssignment[];
  unassigned: Array<{
    orderId: string;
    queueNo: string;
    designId?: string;
    woodShape: string;
    reason: string;
  }>;
} {
  const occupied = new Set(options?.existingOccupiedSlots || []);
  const onlyPending = options?.onlyPending !== false;
  const availableSlots = (jig.slots || []).filter((s) => s.enabled !== false && !occupied.has(s.id));
  const candidates = expandOrderCandidates(orders, onlyPending);

  const assignments: LaserSlotAssignment[] = [];
  const unassigned: Array<{
    orderId: string;
    queueNo: string;
    designId?: string;
    woodShape: string;
    reason: string;
  }> = [];

  for (const cand of candidates) {
    if (options?.maxSlots && assignments.length >= options.maxSlots) {
      unassigned.push({
        orderId: cand.orderId,
        queueNo: cand.queueNo,
        designId: cand.designId,
        woodShape: cand.woodShape,
        reason: 'เกินจำนวนช่องสูงสุดที่ระบุ',
      });
      continue;
    }

    let bestSlot: JigSlot | null = null;
    let bestScore = Number.POSITIVE_INFINITY;
    let bestRotate90 = false;

    for (const slot of availableSlots) {
      if (occupied.has(slot.id)) continue;

      const shapeMatch = matchesCompatibleShape(slot, cand);
      const fit = fitsDimensionWithTolerance(slot, cand.estimatedW, cand.estimatedH);
      if (!shapeMatch && !fit.fits) continue;

      const forceRotate = isPortraitShape(cand.woodShape, cand.estimatedW, cand.estimatedH) && slot.w > slot.h;
      const rotate90 = forceRotate || fit.rotate90;
      const score = (shapeMatch ? 0 : 100) + fit.scoreDiff;

      if (score < bestScore) {
        bestScore = score;
        bestSlot = slot;
        bestRotate90 = rotate90;
      }
    }

    if (bestSlot) {
      occupied.add(bestSlot.id);
      assignments.push({
        slotId: bestSlot.id,
        slotName: bestSlot.name,
        orderId: cand.orderId,
        queueNo: cand.queueNo,
        customerName: cand.customerName,
        designId: cand.designId,
        designLabel: cand.designLabel,
        woodShape: cand.woodShape,
        rotate90: bestRotate90,
        widthMm: bestSlot.w,
        heightMm: bestSlot.h,
      });
    } else {
      unassigned.push({
        orderId: cand.orderId,
        queueNo: cand.queueNo,
        designId: cand.designId,
        woodShape: cand.woodShape,
        reason: availableSlots.every((s) => occupied.has(s.id))
          ? 'ช่องจิ๊กเต็มหมดแล้ว'
          : 'ไม่มีช่องที่ขนาด/รูปทรงเข้ากันได้บนจิ๊กนี้',
      });
    }
  }

  return { assignments, unassigned };
}
