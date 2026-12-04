import { getDb, isDbReady } from './db/database.js';
import type { OrderItem } from './ordersService.js';

export interface FinancialReportDayRow {
  date: string;
  orderCount: number;
  units: number;
  revenue: number;
  cost: number;
  profit: number;
}

export interface FinancialReportProductRow {
  woodShape: string;
  orderCount: number;
  units: number;
  revenue: number;
  profit: number;
}

export interface FinancialReport {
  from: string | null;
  to: string | null;
  totals: {
    orderCount: number;
    cancelledCount: number;
    totalUnits: number;
    grossRevenue: number;
    discountTotal: number;
    shippingRevenue: number;
    netRevenue: number;
    totalCost: number;
    netProfit: number;
    marginPercent: number;
  };
  byPaymentMethod: {
    cash: number;
    transfer: number;
    unpaid: number;
  };
  byDay: FinancialReportDayRow[];
  byProduct: FinancialReportProductRow[];
}

export interface StockLedgerEntry {
  id: string;
  itemKey: string;
  delta: number;
  balanceAfter: number;
  reason: string;
  orderId?: string;
  actor?: string;
  createdAt: string;
}

export function getFinancialReport(
  orders: OrderItem[],
  filters?: { from?: string; to?: string },
): FinancialReport {
  const fromDate = filters?.from?.trim() || null;
  const toDate = filters?.to?.trim() || null;

  const filtered = orders.filter((o) => {
    const day = String(o.createdAt || '').slice(0, 10);
    if (fromDate && day < fromDate) return false;
    if (toDate && day > toDate) return false;
    return true;
  });

  let orderCount = 0;
  let cancelledCount = 0;
  let totalUnits = 0;
  let grossRevenue = 0;
  let discountTotal = 0;
  let shippingRevenue = 0;
  let netRevenue = 0;
  let totalCost = 0;
  let netProfit = 0;
  let cash = 0;
  let transfer = 0;
  let unpaid = 0;

  const dayMap = new Map<string, FinancialReportDayRow>();
  const productMap = new Map<string, FinancialReportProductRow>();

  for (const o of filtered) {
    if (o.status === 'cancelled') {
      cancelledCount += 1;
      continue;
    }

    orderCount += 1;
    const qty = Math.max(1, Number(o.quantity) || 1);
    const totalPrice = Number(o.totalPrice || 0);
    const totalCostItem = Number(o.totalCost || 0);
    const shippingFee = Number(o.shippingFee || 0);
    const discountAmt = Number(o.discountAmount || 0);
    const profit = Number(o.profit ?? totalPrice - shippingFee - totalCostItem);

    totalUnits += qty;
    grossRevenue += totalPrice + discountAmt;
    discountTotal += discountAmt;
    shippingRevenue += shippingFee;
    netRevenue += totalPrice;
    totalCost += totalCostItem;
    netProfit += profit;

    if (o.paymentStatus === 'cash') cash += totalPrice;
    else if (o.paymentStatus === 'transfer') transfer += totalPrice;
    else unpaid += totalPrice;

    const dayKey = String(o.createdAt || '').slice(0, 10) || 'unknown';
    const dayRow = dayMap.get(dayKey) ?? {
      date: dayKey,
      orderCount: 0,
      units: 0,
      revenue: 0,
      cost: 0,
      profit: 0,
    };
    dayRow.orderCount += 1;
    dayRow.units += qty;
    dayRow.revenue = Number((dayRow.revenue + totalPrice).toFixed(2));
    dayRow.cost = Number((dayRow.cost + totalCostItem).toFixed(2));
    dayRow.profit = Number((dayRow.profit + profit).toFixed(2));
    dayMap.set(dayKey, dayRow);

    const shapeKey = o.woodShape || 'อื่นๆ';
    const prodRow = productMap.get(shapeKey) ?? {
      woodShape: shapeKey,
      orderCount: 0,
      units: 0,
      revenue: 0,
      profit: 0,
    };
    prodRow.orderCount += 1;
    prodRow.units += qty;
    prodRow.revenue = Number((prodRow.revenue + totalPrice).toFixed(2));
    prodRow.profit = Number((prodRow.profit + profit).toFixed(2));
    productMap.set(shapeKey, prodRow);
  }

  const marginPercent = netRevenue > 0 ? Number(((netProfit / netRevenue) * 100).toFixed(1)) : 0;

  return {
    from: fromDate,
    to: toDate,
    totals: {
      orderCount,
      cancelledCount,
      totalUnits,
      grossRevenue: Number(grossRevenue.toFixed(2)),
      discountTotal: Number(discountTotal.toFixed(2)),
      shippingRevenue: Number(shippingRevenue.toFixed(2)),
      netRevenue: Number(netRevenue.toFixed(2)),
      totalCost: Number(totalCost.toFixed(2)),
      netProfit: Number(netProfit.toFixed(2)),
      marginPercent,
    },
    byPaymentMethod: {
      cash: Number(cash.toFixed(2)),
      transfer: Number(transfer.toFixed(2)),
      unpaid: Number(unpaid.toFixed(2)),
    },
    byDay: Array.from(dayMap.values()).sort((a, b) => b.date.localeCompare(a.date)),
    byProduct: Array.from(productMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 20),
  };
}

export function financialReportToCsv(report: FinancialReport): string {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines: string[] = [
    ['วันที่', 'จำนวนออเดอร์', 'จำนวนชิ้น', 'ยอดขายรวม (฿)', 'ต้นทุน (฿)', 'กำไรสุทธิ (฿)'].map(esc).join(','),
  ];
  for (const row of report.byDay) {
    lines.push([row.date, row.orderCount, row.units, row.revenue, row.cost, row.profit].map(esc).join(','));
  }
  lines.push('');
  lines.push(
    [
      'รวมทั้งหมด',
      report.totals.orderCount,
      report.totals.totalUnits,
      report.totals.netRevenue,
      report.totals.totalCost,
      report.totals.netProfit,
    ]
      .map(esc)
      .join(','),
  );
  return `\uFEFF${lines.join('\r\n')}`;
}

export async function listStockLedger(limit = 100): Promise<StockLedgerEntry[]> {
  if (!isDbReady()) return [];
  const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
  const db = getDb();
  const rows = await db.query<{
    id: string;
    item_key: string;
    delta: number;
    balance_after: number;
    reason: string;
    order_id: string | null;
    actor: string | null;
    created_at: string;
  }>(
    `SELECT id, item_key, delta, balance_after, reason, order_id, actor, created_at
     FROM stock_ledger
     ORDER BY created_at DESC
     LIMIT ${safeLimit}`,
  );
  return rows.map((r) => ({
    id: r.id,
    itemKey: r.item_key,
    delta: Number(r.delta),
    balanceAfter: Number(r.balance_after),
    reason: r.reason,
    ...(r.order_id ? { orderId: r.order_id } : {}),
    ...(r.actor ? { actor: r.actor } : {}),
    createdAt: r.created_at,
  }));
}
