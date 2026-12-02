import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Eraser, PenTool, Undo2, X } from 'lucide-react';
import { CUSTOMER_COPY, type CustomerLang } from '../i18n/customerI18n';

interface Point {
  x: number;
  y: number;
}

interface Stroke {
  points: Point[];
  width: number;
}

interface SignaturePadModalProps {
  open: boolean;
  lang?: CustomerLang;
  onClose: () => void;
  onConfirmSignature: (dataUrl: string) => void;
}

export function SignaturePadModal({ open, lang = 'th', onClose, onConfirmSignature }: SignaturePadModalProps) {
  const copy = CUSTOMER_COPY[lang].signatureModal;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const strokesRef = useRef<Stroke[]>([]);
  const [penWidth, setPenWidth] = useState<number>(6);
  const penWidthRef = useRef<number>(6);
  const drawingRef = useRef(false);
  const currentPointsRef = useRef<Point[]>([]);

  useEffect(() => {
    strokesRef.current = strokes;
  }, [strokes]);

  useEffect(() => {
    penWidthRef.current = penWidth;
  }, [penWidth]);

  useEffect(() => {
    if (!open) return;
    drawingRef.current = false;
    currentPointsRef.current = [];
    strokesRef.current = [];
    setStrokes([]);
  }, [open]);

  function drawSmoothStroke(ctx: CanvasRenderingContext2D, pts: Point[], width: number) {
    if (pts.length === 0) return;
    ctx.save();
    ctx.strokeStyle = '#000000';
    ctx.fillStyle = '#000000';
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, width / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) {
      const midX = (pts[i].x + pts[i + 1].x) / 2;
      const midY = (pts[i].y + pts[i + 1].y) / 2;
      ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
    ctx.restore();
  }

  const redrawCanvas = useCallback((committed: Stroke[], activePts?: Point[], activeWidth?: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle baseline guide on screen only (not exported)
    ctx.save();
    ctx.strokeStyle = '#e7e5e4';
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(32, canvas.height * 0.72);
    ctx.lineTo(canvas.width - 32, canvas.height * 0.72);
    ctx.stroke();
    ctx.restore();

    for (const stroke of committed) {
      drawSmoothStroke(ctx, stroke.points, stroke.width);
    }
    if (activePts && activePts.length > 0) {
      drawSmoothStroke(ctx, activePts, activeWidth ?? penWidthRef.current);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    redrawCanvas(strokes);
  }, [open, strokes, redrawCanvas]);

  const commitActiveStroke = useCallback(() => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    if (currentPointsRef.current.length > 0) {
      const nextStroke: Stroke = {
        points: [...currentPointsRef.current],
        width: penWidthRef.current,
      };
      const nextAll = [...strokesRef.current, nextStroke];
      strokesRef.current = nextAll;
      setStrokes(nextAll);
    }
    currentPointsRef.current = [];
  }, []);

  // Prevent mobile page/LINE WebView scrolling while signing & ensure pointerup outside canvas commits
  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    const onTouchMove = (e: TouchEvent) => {
      if (drawingRef.current) {
        e.preventDefault();
      }
    };
    const onWindowPointerUp = () => commitActiveStroke();
    canvas?.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('pointerup', onWindowPointerUp);
    window.addEventListener('pointercancel', onWindowPointerUp);
    return () => {
      canvas?.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerUp);
    };
  }, [open, commitActiveStroke]);

  function getCanvasPoint(clientX: number, clientY: number): Point {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    return {
      x: ((clientX - rect.left) / w) * canvas.width,
      y: ((clientY - rect.top) / h) * canvas.height,
    };
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Some mobile WebViews throw on setPointerCapture
    }
    drawingRef.current = true;
    const pt = getCanvasPoint(e.clientX, e.clientY);
    currentPointsRef.current = [pt];
    redrawCanvas(strokesRef.current, currentPointsRef.current, penWidthRef.current);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return;
    e.preventDefault();
    const pt = getCanvasPoint(e.clientX, e.clientY);
    currentPointsRef.current.push(pt);
    redrawCanvas(strokesRef.current, currentPointsRef.current, penWidthRef.current);
  }

  function handlePointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
    e.preventDefault();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    commitActiveStroke();
  }

  function handleConfirm() {
    const allStrokes =
      currentPointsRef.current.length > 0
        ? [...strokesRef.current, { points: [...currentPointsRef.current], width: penWidthRef.current }]
        : strokesRef.current;
    if (allStrokes.length === 0) return;
    // Render clean pure white + black strokes without dashed guide line
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = 900;
    exportCanvas.height = 420;
    const ctx = exportCanvas.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
    for (const s of allStrokes) {
      drawSmoothStroke(ctx, s.points, s.width);
    }
    onConfirmSignature(exportCanvas.toDataURL('image/png'));
    onClose();
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-3 backdrop-blur-xs sm:p-4">
      <div className="flex max-h-[95vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-stone-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <PenTool className="h-5 w-5 text-amber-700" />
            <div>
              <h2 className="text-base font-bold text-stone-900">{copy.title}</h2>
              <p className="text-xs text-stone-500">{copy.subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 hover:text-stone-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto bg-stone-100 p-4">
          <div className="overflow-hidden rounded-xl border-2 border-dashed border-stone-300 bg-white shadow-inner">
            <canvas
              ref={canvasRef}
              width={900}
              height={420}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              style={{ touchAction: 'none' }}
              className="aspect-[15/7] w-full select-none touch-none cursor-crosshair"
            />
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <label className="text-xs font-medium text-stone-700">
                {copy.penSize} {penWidth}px
              </label>
              <input
                type="range"
                min={3}
                max={14}
                value={penWidth}
                onChange={(e) => setPenWidth(Number(e.target.value))}
                className="w-28 accent-amber-700"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setStrokes((prev) => prev.slice(0, -1))}
                disabled={strokes.length === 0}
                className="flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-40"
              >
                <Undo2 className="h-3.5 w-3.5" />
                {copy.undo}
              </button>
              <button
                type="button"
                onClick={() => setStrokes([])}
                disabled={strokes.length === 0}
                className="flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-40"
              >
                <Eraser className="h-3.5 w-3.5" />
                {copy.clear}
              </button>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-stone-200 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-xs font-medium text-stone-600 hover:bg-stone-100"
          >
            {copy.cancel}
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={strokes.length === 0}
            className="flex items-center gap-1.5 rounded-xl bg-amber-700 px-5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-amber-800 disabled:opacity-40"
          >
            <Check className="h-4 w-4" />
            {copy.confirm}
          </button>
        </div>
      </div>
    </div>
  );
}
