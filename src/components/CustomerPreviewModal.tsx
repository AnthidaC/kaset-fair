import { useEffect, useRef } from 'react';
import { CheckCircle2, Ruler, X } from 'lucide-react';
import type { Layer, WoodConfig } from '../types';
import { renderKeychainCanvas } from '../utils/canvasRenderer';

interface CustomerPreviewModalProps {
  open: boolean;
  onClose: () => void;
  wood: WoodConfig;
  layers: Layer[];
  imageCache: Map<string, HTMLImageElement>;
}

export function CustomerPreviewModal({
  open,
  onClose,
  wood,
  layers,
  imageCache,
}: CustomerPreviewModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const maxDim = Math.max(wood.widthMm, wood.heightMm);
    const pxPerMm = Math.min(8.5, 420 / Math.max(20, maxDim));
    renderKeychainCanvas(ctx, canvas.width, canvas.height, {
      wood,
      layers,
      selectedLayerId: null,
      pxPerMm,
      mode: 'wood',
      showSafeGuide: false,
      showSelection: false,
      imageCache,
    });
  }, [open, wood, layers, imageCache]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-gradient-to-br from-stone-900 via-stone-800 to-amber-950 p-6 text-white">
      <button
        type="button"
        onClick={onClose}
        className="absolute right-5 top-5 rounded-full bg-white/10 p-2.5 text-white/80 transition hover:bg-white/20 hover:text-white"
      >
        <X className="h-6 w-6" />
      </button>

      <div className="mb-4 text-center">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/20 px-3 py-1 text-xs font-medium text-amber-200">
          <Ruler className="h-3.5 w-3.5" />
          ขนาดแผ่นไม้จริง: {wood.widthMm} × {wood.heightMm} mm
        </span>
        <h2 className="mt-2 text-2xl font-bold tracking-tight">ตัวอย่างพวงกุญแจไม้ของลูกค้า</h2>
        <p className="text-sm text-stone-300">ตรวจสอบความถูกต้องของลายเส้นและตัวอักษรก่อนเริ่มยิงเลเซอร์</p>
      </div>

      <div className="flex items-center justify-center rounded-3xl bg-stone-100 p-6 shadow-2xl ring-4 ring-white/10">
        <canvas ref={canvasRef} width={520} height={600} className="max-h-[62vh] w-auto" />
      </div>

      <button
        type="button"
        onClick={onClose}
        className="mt-6 flex items-center gap-2 rounded-2xl bg-emerald-600 px-6 py-3 text-sm font-semibold text-white shadow-lg transition hover:bg-emerald-500"
      >
        <CheckCircle2 className="h-5 w-5" />
        ลูกค้าตกลงแบบแล้ว — กลับไปส่งออกไฟล์เลเซอร์
      </button>
    </div>
  );
}
