import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, Flame, Sparkles, Wifi } from 'lucide-react';
import type { PublicQueueResponse } from '../types';
import { withUrlBase } from '../utils/urlBase';

const STATUS_BADGE: Record<string, string> = {
  pending: 'รอคิว',
  lasering: 'กำลังยิงเลเซอร์',
  nfc: 'กำลังใส่ชิป NFC',
  done: 'พร้อมรับแล้ว!',
};

export function QueueDisplayPage() {
  const [data, setData] = useState<PublicQueueResponse | null>(null);
  const [nowText, setNowText] = useState(() =>
    new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
  );

  const fetchQueue = useCallback(async () => {
    try {
      const res = await fetch(withUrlBase('/api/public/queue'));
      if (res.ok) {
        setData((await res.json()) as PublicQueueResponse);
      }
    } catch {
      // ignore offline tick
    }
  }, []);

  useEffect(() => {
    void fetchQueue();
    const es = new EventSource(withUrlBase('/api/events/queue'));
    es.addEventListener('queue-updated', () => {
      void fetchQueue();
    });
    const fallbackTimer = setInterval(() => {
      void fetchQueue();
    }, 15_000);
    const clockTimer = setInterval(() => {
      setNowText(
        new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      );
    }, 1000);
    return () => {
      es.close();
      clearInterval(fallbackTimer);
      clearInterval(clockTimer);
    };
  }, [fetchQueue]);

  const title = data?.branding?.appTitle || data?.shopName || 'WoodLaser Studio';
  const primary = data?.branding?.primaryColor || '#b45309';

  return (
    <div className="flex min-h-screen flex-col bg-stone-950 text-stone-100">
      {/* Top Banner */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-stone-800 bg-stone-900/90 px-6 py-4">
        <div className="flex items-center gap-3">
          {data?.branding?.logoDataUrl ? (
            <img
              src={data.branding.logoDataUrl}
              alt={title}
              className="h-12 w-12 rounded-2xl object-cover shadow-md"
            />
          ) : (
            <div
              className="flex h-12 w-12 items-center justify-center rounded-2xl text-white shadow-md"
              style={{ backgroundColor: primary }}
            >
              <Flame className="h-6 w-6" />
            </div>
          )}
          <div>
            <h1 className="text-2xl font-black tracking-tight text-white">{title}</h1>
            <p className="text-xs text-stone-400">
              {data?.boothInfo || 'จอแสดงคิวหน้าร้านเรียลไทม์ • กรุณารับสินค้าตามหมายเลขคิว'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-400 ring-1 ring-emerald-500/30">
            <Wifi className="h-3.5 w-3.5 animate-pulse" />
            LIVE
          </div>
          <div className="font-mono text-2xl font-bold text-amber-300">{nowText}</div>
        </div>
      </header>

      {/* Main 2-Column TV Board */}
      <main className="grid flex-1 gap-6 p-6 lg:grid-cols-2">
        {/* Preparing Column */}
        <section className="flex flex-col rounded-3xl border border-amber-500/30 bg-stone-900/70 p-6">
          <div className="mb-4 flex items-center justify-between border-b border-stone-800 pb-3">
            <div className="flex items-center gap-2.5">
              <Sparkles className="h-6 w-6 text-amber-400" />
              <h2 className="text-2xl font-extrabold text-amber-300">กำลังผลิต (Preparing)</h2>
            </div>
            <span className="rounded-full bg-amber-500/20 px-3 py-1 font-mono text-sm font-bold text-amber-300">
              {data?.preparing.length ?? 0} คิว
            </span>
          </div>

          {(data?.preparing.length ?? 0) === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center py-12 text-stone-500">
              <Clock className="mb-2 h-10 w-10 opacity-40" />
              <div className="text-base">ยังไม่มีคิวที่กำลังดำเนินการ</div>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {data!.preparing.map((item) => (
                <div
                  key={item.queueNo}
                  className="flex items-center justify-between rounded-2xl border border-stone-700/80 bg-stone-800/80 px-4 py-3"
                >
                  <div>
                    <div className="font-mono text-3xl font-black text-white">{item.queueNo}</div>
                    <div className="mt-0.5 text-sm font-semibold text-stone-300">
                      คุณ{item.customerFirstName} • {item.quantity} ชิ้น
                    </div>
                  </div>
                  <span
                    className={`rounded-xl px-2.5 py-1 text-xs font-bold ${
                      item.status === 'lasering'
                        ? 'bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40'
                        : item.status === 'nfc'
                          ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40'
                          : 'bg-stone-700 text-stone-300'
                    }`}
                  >
                    {STATUS_BADGE[item.status] || item.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Ready for Pickup Column */}
        <section className="flex flex-col rounded-3xl border border-emerald-500/40 bg-emerald-950/25 p-6">
          <div className="mb-4 flex items-center justify-between border-b border-emerald-900/60 pb-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-7 w-7 text-emerald-400" />
              <h2 className="text-2xl font-extrabold text-emerald-300">เสร็จพร้อมรับ! (Ready)</h2>
            </div>
            <span className="rounded-full bg-emerald-500/20 px-3 py-1 font-mono text-sm font-bold text-emerald-300">
              {data?.ready.length ?? 0} คิว
            </span>
          </div>

          {(data?.ready.length ?? 0) === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center py-12 text-stone-500">
              <CheckCircle2 className="mb-2 h-10 w-10 opacity-30" />
              <div className="text-base">คิวที่ทำเสร็จแล้วจะขึ้นแสดงที่นี่</div>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {data!.ready.map((item) => (
                <div
                  key={item.queueNo}
                  className="flex items-center justify-between rounded-2xl border border-emerald-500/40 bg-emerald-900/40 px-4 py-3.5 shadow-sm"
                >
                  <div>
                    <div className="font-mono text-4xl font-black text-emerald-200">{item.queueNo}</div>
                    <div className="mt-0.5 text-sm font-semibold text-emerald-100">
                      คุณ{item.customerFirstName} • {item.woodShape}
                    </div>
                  </div>
                  <span className="rounded-xl bg-emerald-500 px-3 py-1 text-xs font-extrabold text-stone-950">
                    เชิญรับสินค้า
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
