import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, Flame, Loader2, ShieldCheck, Sparkles, Wifi, XCircle } from 'lucide-react';
import type { PublicTrackOrderResponse } from '../types';
import { withUrlBase } from '../utils/urlBase';

const STEPS = [
  { id: 'pending', label: 'รับออเดอร์แล้ว / รอคิว' },
  { id: 'lasering', label: 'กำลังยิงเลเซอร์ลงชิ้นงาน' },
  { id: 'nfc', label: 'กำลังฝัง/เขียนชิป NFC' },
  { id: 'done', label: 'เสร็จเรียบร้อย! พร้อมรับสินค้า' },
] as const;

export function OrderTrackPage({ token }: { token: string }) {
  const [order, setOrder] = useState<PublicTrackOrderResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadOrder = useCallback(async () => {
    try {
      const res = await fetch(withUrlBase(`/api/public/track/${encodeURIComponent(token)}`));
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        setError(err.error || 'ไม่พบข้อมูลคิวงาน');
        return;
      }
      const data = (await res.json()) as { order: PublicTrackOrderResponse };
      setOrder(data.order);
      setError(null);
    } catch {
      setError('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadOrder();
    const es = new EventSource(withUrlBase('/api/events/queue'));
    es.addEventListener('queue-updated', () => {
      void loadOrder();
    });
    const timer = setInterval(() => {
      void loadOrder();
    }, 15_000);
    return () => {
      es.close();
      clearInterval(timer);
    };
  }, [loadOrder]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FBF6EE] p-6 text-stone-600">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-amber-700" />
        กำลังตรวจสอบสถานะคิว...
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FBF6EE] p-6">
        <div className="max-w-md rounded-3xl border border-rose-200 bg-white p-7 text-center shadow-sm">
          <XCircle className="mx-auto h-10 w-10 text-rose-500" />
          <h1 className="mt-3 text-lg font-bold text-stone-900">{error || 'ไม่พบคิวงาน'}</h1>
          <a
            href={withUrlBase('/shop')}
            className="mt-4 inline-block rounded-xl bg-amber-700 px-5 py-2.5 text-xs font-bold text-white"
          >
            กลับหน้าร้านค้า
          </a>
        </div>
      </div>
    );
  }

  const currentIdx =
    order.status === 'done'
      ? 3
      : order.status === 'nfc'
        ? 2
        : order.status === 'lasering'
          ? 1
          : 0;
  const isCancelled = order.status === 'cancelled';

  return (
    <div className="min-h-screen bg-[#FBF6EE] px-4 py-8 text-stone-900">
      <div className="mx-auto max-w-lg rounded-3xl border border-stone-200 bg-white p-6 shadow-md">
        <div className="flex items-center justify-between border-b border-stone-100 pb-4">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-10 w-10 items-center justify-center rounded-xl text-white"
              style={{ backgroundColor: order.branding?.primaryColor || '#b45309' }}
            >
              <Flame className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-stone-900">
                {order.branding?.appTitle || order.shopName}
              </div>
              <div className="text-[11px] text-stone-500">{order.boothInfo}</div>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200">
            <Wifi className="h-3 w-3 animate-pulse" />
            Live
          </span>
        </div>

        <div className="my-5 rounded-2xl bg-amber-50 p-4 text-center ring-1 ring-amber-200">
          <div className="text-xs font-semibold text-amber-800">หมายเลขคิวของคุณ</div>
          <div className="mt-1 font-mono text-4xl font-black text-amber-950">{order.queueNo}</div>
          <div className="mt-1 text-xs font-medium text-stone-700">
            คุณ{order.customerFirstName} • {order.woodShape} × {order.quantity} ชิ้น
          </div>
          {order.slipVerified && (
            <div className="mt-2 inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
              <ShieldCheck className="h-3.5 w-3.5" />
              ยืนยันยอดสลิปแล้ว
            </div>
          )}
        </div>

        {isCancelled ? (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-center text-sm font-bold text-rose-800">
            ออเดอร์นี้ถูกยกเลิกแล้ว
          </div>
        ) : (
          <div className="space-y-3">
            {STEPS.map((st, idx) => {
              if (st.id === 'nfc' && !order.hasNfc) return null;
              const completed = idx < currentIdx || order.status === 'done';
              const active = idx === currentIdx && order.status !== 'done';
              return (
                <div
                  key={st.id}
                  className={`flex items-center gap-3 rounded-2xl border p-3.5 text-xs transition ${
                    completed
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                      : active
                        ? 'border-amber-400 bg-amber-50 text-amber-950 shadow-2xs'
                        : 'border-stone-200 bg-stone-50 text-stone-400'
                  }`}
                >
                  {completed ? (
                    <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
                  ) : active ? (
                    <Sparkles className="h-5 w-5 shrink-0 animate-pulse text-amber-600" />
                  ) : (
                    <Clock className="h-5 w-5 shrink-0 opacity-50" />
                  )}
                  <span className="font-bold">{st.label}</span>
                </div>
              );
            })}
          </div>
        )}

        <div className="mt-6 flex items-center justify-between text-xs text-stone-500">
          <span>ยอดสุทธิ ฿{order.totalPrice.toLocaleString()}</span>
          <a href={withUrlBase('/shop')} className="font-bold text-amber-800 hover:underline">
            สั่งทำเพิ่มที่หน้าลูกค้า (/shop)
          </a>
        </div>
      </div>
    </div>
  );
}
