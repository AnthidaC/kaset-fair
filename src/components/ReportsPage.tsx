import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Coins,
  Download,
  KeyRound,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import type {
  AuthUserInfo,
  CreditWalletResponse,
  FinancialReportResponse,
  LicenseStatusResponse,
  StockLedgerEntry,
} from '../types';
import { withUrlBase } from '../utils/urlBase';

interface ReportsPageProps {
  currentUser: AuthUserInfo;
  onShowToast: (msg: string) => void;
  onLicenseActivated?: () => void;
}

export function ReportsPage({ currentUser, onShowToast, onLicenseActivated }: ReportsPageProps) {
  const isOwner = currentUser.role === 'owner';
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [report, setReport] = useState<FinancialReportResponse | null>(null);
  const [ledger, setLedger] = useState<StockLedgerEntry[]>([]);
  const [license, setLicense] = useState<LicenseStatusResponse | null>(null);
  const [credits, setCredits] = useState<CreditWalletResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [licenseInput, setLicenseInput] = useState('');
  const [activating, setActivating] = useState(false);
  const [topupAmount, setTopupAmount] = useState(50);
  const [topupBusy, setTopupBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      const q = params.toString() ? `?${params.toString()}` : '';

      const [repRes, ledRes, licRes, crdRes] = await Promise.all([
        fetch(withUrlBase(`/api/reports/financial${q}`)),
        fetch(withUrlBase('/api/reports/stock-ledger?limit=50')),
        fetch(withUrlBase('/api/license/status')),
        fetch(withUrlBase('/api/credits')),
      ]);
      if (repRes.ok) setReport((await repRes.json()) as FinancialReportResponse);
      if (ledRes.ok) {
        const d = (await ledRes.json()) as { entries: StockLedgerEntry[] };
        setLedger(d.entries || []);
      }
      if (licRes.ok) setLicense((await licRes.json()) as LicenseStatusResponse);
      if (crdRes.ok) setCredits((await crdRes.json()) as CreditWalletResponse);
    } catch {
      onShowToast('โหลดข้อมูลรายงานไม่สำเร็จ');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, onShowToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleActivateLicense = async () => {
    if (!licenseInput.trim()) return;
    setActivating(true);
    try {
      const res = await fetch(withUrlBase('/api/license/activate'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ licenseKey: licenseInput.trim() }),
      });
      const data = (await res.json()) as LicenseStatusResponse & { error?: string };
      if (!res.ok) throw new Error(data.error || 'เปิดใช้งานไม่สำเร็จ');
      setLicense(data);
      setLicenseInput('');
      onLicenseActivated?.();
      onShowToast(`เปิดใช้งาน License (${data.payload?.edition?.toUpperCase()}) สำเร็จ!`);
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'เปิดใช้งาน License ไม่สำเร็จ');
    } finally {
      setActivating(false);
    }
  };

  const handleTopupCredits = async () => {
    setTopupBusy(true);
    try {
      const res = await fetch(withUrlBase('/api/credits/topup'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: topupAmount, note: 'Admin manual topup' }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) throw new Error(data.error || 'เติมเครดิตไม่สำเร็จ');
      onShowToast(`เติม ${topupAmount} เครดิตสำเร็จ`);
      await loadAll();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'เติมเครดิตไม่สำเร็จ');
    } finally {
      setTopupBusy(false);
    }
  };

  const csvQuery = new URLSearchParams();
  if (fromDate) csvQuery.set('from', fromDate);
  if (toDate) csvQuery.set('to', toDate);
  const csvUrl = withUrlBase(`/api/reports/financial/csv${csvQuery.toString() ? `?${csvQuery.toString()}` : ''}`);

  return (
    <div className="flex-1 overflow-y-auto bg-stone-50 p-5">
      <div className="mx-auto max-w-6xl space-y-5">
        {/* Header & Date Filter */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-stone-900">รายงานการเงิน สต็อก & License เชิงพาณิชย์</h2>
              <p className="text-xs text-stone-500">สรุปยอดขาย ต้นทุน กำไรสุทธิ ประวัติตัดสต็อก/คืนสต็อก และเครดิตบริการเสริม</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="rounded-xl border border-stone-300 px-2.5 py-1.5"
            />
            <span className="text-stone-400">ถึง</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="rounded-xl border border-stone-300 px-2.5 py-1.5"
            />
            <button
              type="button"
              onClick={() => void loadAll()}
              className="inline-flex items-center gap-1 rounded-xl border border-stone-300 bg-white px-3 py-1.5 font-semibold text-stone-700 hover:bg-stone-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              รีเฟรช
            </button>
            <a
              href={csvUrl}
              className="inline-flex items-center gap-1 rounded-xl bg-emerald-700 px-3 py-1.5 font-bold text-white hover:bg-emerald-800"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </a>
          </div>
        </div>

        {/* Financial KPI Cards */}
        {loading && !report ? (
          <div className="flex items-center justify-center py-12 text-stone-500">
            <Loader2 className="mr-2 h-5 w-5 animate-spin text-amber-700" />
            กำลังคำนวณรายงาน...
          </div>
        ) : report ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-stone-200 bg-white p-4">
                <div className="text-xs font-medium text-stone-500">ยอดขายสุทธิ ({report.totals.orderCount} คิว)</div>
                <div className="mt-1 text-2xl font-black text-stone-900">
                  ฿{report.totals.netRevenue.toLocaleString()}
                </div>
                <div className="mt-1 text-[11px] text-stone-500">
                  ขายแล้ว {report.totals.totalUnits} ชิ้น • ยกเลิก {report.totals.cancelledCount} คิว
                </div>
              </div>
              <div className="rounded-2xl border border-stone-200 bg-white p-4">
                <div className="text-xs font-medium text-stone-500">ต้นทุนรวม</div>
                <div className="mt-1 text-2xl font-black text-stone-800">
                  ฿{report.totals.totalCost.toLocaleString()}
                </div>
                <div className="mt-1 text-[11px] text-stone-500">
                  ส่วนลดให้ลูกค้า ฿{report.totals.discountTotal.toLocaleString()}
                </div>
              </div>
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
                <div className="flex items-center gap-1 text-xs font-semibold text-emerald-800">
                  <TrendingUp className="h-3.5 w-3.5" />
                  กำไรสุทธิ (Margin {report.totals.marginPercent}%)
                </div>
                <div className="mt-1 text-2xl font-black text-emerald-900">
                  ฿{report.totals.netProfit.toLocaleString()}
                </div>
                <div className="mt-1 text-[11px] text-emerald-700">
                  ค่าส่งรวม ฿{report.totals.shippingRevenue.toLocaleString()}
                </div>
              </div>
              <div className="rounded-2xl border border-stone-200 bg-white p-4 text-xs">
                <div className="font-medium text-stone-500">แยกช่องทางชำระเงิน</div>
                <div className="mt-1.5 space-y-1">
                  <div className="flex justify-between">
                    <span>โอน / PromptPay:</span>
                    <strong className="text-sky-800">฿{report.byPaymentMethod.transfer.toLocaleString()}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>เงินสด:</span>
                    <strong className="text-emerald-800">฿{report.byPaymentMethod.cash.toLocaleString()}</strong>
                  </div>
                  <div className="flex justify-between">
                    <span>รอชำระ:</span>
                    <strong className="text-amber-700">฿{report.byPaymentMethod.unpaid.toLocaleString()}</strong>
                  </div>
                </div>
              </div>
            </div>

            {/* Daily & Top Products */}
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-2xl border border-stone-200 bg-white p-4">
                <h3 className="mb-3 text-sm font-bold text-stone-900">ยอดขายรายวัน</h3>
                <div className="max-h-64 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-stone-200 text-stone-500">
                      <tr>
                        <th className="py-1.5">วันที่</th>
                        <th className="py-1.5 text-right">คิว</th>
                        <th className="py-1.5 text-right">ชิ้น</th>
                        <th className="py-1.5 text-right">ยอดขาย</th>
                        <th className="py-1.5 text-right">กำไร</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {report.byDay.map((d) => (
                        <tr key={d.date}>
                          <td className="py-1.5 font-mono">{d.date}</td>
                          <td className="py-1.5 text-right">{d.orderCount}</td>
                          <td className="py-1.5 text-right">{d.units}</td>
                          <td className="py-1.5 text-right font-semibold">฿{d.revenue.toLocaleString()}</td>
                          <td className="py-1.5 text-right font-semibold text-emerald-700">
                            ฿{d.profit.toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="rounded-2xl border border-stone-200 bg-white p-4">
                <h3 className="mb-3 text-sm font-bold text-stone-900">สินค้าขายดีแยกตามทรง</h3>
                <div className="max-h-64 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-stone-200 text-stone-500">
                      <tr>
                        <th className="py-1.5">สินค้า</th>
                        <th className="py-1.5 text-right">ชิ้น</th>
                        <th className="py-1.5 text-right">ยอดขาย</th>
                        <th className="py-1.5 text-right">กำไร</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {report.byProduct.map((p) => (
                        <tr key={p.woodShape}>
                          <td className="py-1.5 font-medium">{p.woodShape}</td>
                          <td className="py-1.5 text-right">{p.units}</td>
                          <td className="py-1.5 text-right font-semibold">฿{p.revenue.toLocaleString()}</td>
                          <td className="py-1.5 text-right font-semibold text-emerald-700">
                            ฿{p.profit.toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </>
        ) : null}

        {/* License & Credit Wallet */}
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-stone-200 bg-white p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-violet-700" />
                <h3 className="text-sm font-bold text-stone-900">Ed25519 License Key</h3>
              </div>
              {license?.valid ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Active ({license.payload?.edition.toUpperCase()})
                </span>
              ) : (
                <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-[11px] font-semibold text-stone-600">
                  {license?.packageEdition?.toUpperCase() || 'NO LICENSE KEY'}
                </span>
              )}
            </div>
            {license?.payload && (
              <div className="mb-3 rounded-xl bg-stone-50 p-2.5 text-xs text-stone-700">
                <div>ร้าน: <strong>{license.payload.shopName}</strong> ({license.payload.licenseId})</div>
                <div>หมดอายุ: {license.payload.expiresAt || 'ตลอดชีพ (Perpetual)'}</div>
              </div>
            )}
            {isOwner && (
              <div className="flex gap-2">
                <input
                  type="text"
                  value={licenseInput}
                  onChange={(e) => setLicenseInput(e.target.value)}
                  placeholder="วาง WL1.xxxx.yyyy เพื่อเปิดใช้งาน License..."
                  className="flex-1 rounded-xl border border-stone-300 px-3 py-1.5 font-mono text-xs"
                />
                <button
                  type="button"
                  disabled={activating || !licenseInput.trim()}
                  onClick={handleActivateLicense}
                  className="rounded-xl bg-violet-700 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-violet-800 disabled:opacity-50"
                >
                  {activating ? 'กำลังตรวจ...' : 'Activate'}
                </button>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-stone-200 bg-white p-4">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Coins className="h-4 w-4 text-amber-700" />
                <h3 className="text-sm font-bold text-stone-900">Credit Wallet (AI & ตรวจสลิป)</h3>
              </div>
              <span className="rounded-full bg-amber-100 px-3 py-0.5 font-mono text-xs font-bold text-amber-900">
                คงเหลือ {credits?.balance ?? 0} เครดิต ({credits?.enforced ? 'Enforced' : 'Optional'})
              </span>
            </div>
            {isOwner && (
              <div className="mb-3 flex items-center gap-2 text-xs">
                <input
                  type="number"
                  min={1}
                  value={topupAmount}
                  onChange={(e) => setTopupAmount(Math.max(1, Number(e.target.value) || 1))}
                  className="w-24 rounded-xl border border-stone-300 px-2.5 py-1.5 font-mono"
                />
                <button
                  type="button"
                  disabled={topupBusy}
                  onClick={handleTopupCredits}
                  className="inline-flex items-center gap-1 rounded-xl bg-amber-700 px-3 py-1.5 font-bold text-white hover:bg-amber-800 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  เติมเครดิต
                </button>
              </div>
            )}
            <div className="max-h-28 space-y-1 overflow-y-auto text-[11px] text-stone-600">
              {(credits?.ledger || []).slice(0, 8).map((row) => (
                <div key={row.id} className="flex justify-between rounded bg-stone-50 px-2 py-1">
                  <span>{row.reason} {row.refId ? `(${row.refId})` : ''}</span>
                  <span className={row.delta > 0 ? 'font-bold text-emerald-700' : 'font-bold text-rose-700'}>
                    {row.delta > 0 ? `+${row.delta}` : row.delta} (คงเหลือ {row.balanceAfter})
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Stock Ledger */}
        <div className="rounded-2xl border border-stone-200 bg-white p-4">
          <div className="mb-3 flex items-center gap-2">
            <Layers className="h-4 w-4 text-stone-700" />
            <h3 className="text-sm font-bold text-stone-900">ประวัติการเคลื่อนไหวสต็อก (Stock Ledger)</h3>
          </div>
          <div className="max-h-60 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-stone-200 text-stone-500">
                <tr>
                  <th className="py-1.5">เวลา</th>
                  <th className="py-1.5">สินค้า/อุปกรณ์</th>
                  <th className="py-1.5 text-right">เปลี่ยน</th>
                  <th className="py-1.5 text-right">คงเหลือ</th>
                  <th className="py-1.5">สาเหตุ</th>
                  <th className="py-1.5">อ้างอิงคิว</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {ledger.map((e) => (
                  <tr key={e.id}>
                    <td className="py-1.5 font-mono text-[11px] text-stone-500">
                      {new Date(e.createdAt).toLocaleString('th-TH')}
                    </td>
                    <td className="py-1.5 font-mono">{e.itemKey}</td>
                    <td className={`py-1.5 text-right font-bold ${e.delta > 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {e.delta > 0 ? `+${e.delta}` : e.delta}
                    </td>
                    <td className="py-1.5 text-right font-mono">{e.balanceAfter}</td>
                    <td className="py-1.5">{e.reason}</td>
                    <td className="py-1.5 font-mono">{e.orderId || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
