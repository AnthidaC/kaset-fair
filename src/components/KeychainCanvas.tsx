import { useEffect, useRef, useState } from 'react';
import { AlignCenterHorizontal, AlignCenterVertical, Grid, Trash2, ZoomIn, ZoomOut } from 'lucide-react';
import type { Layer, ViewMode, WoodConfig } from '../types';
import { CUSTOMER_COPY, type CustomerLang } from '../i18n/customerI18n';
import { measureLayerBoundsMm, renderKeychainCanvas } from '../utils/canvasRenderer';

interface KeychainCanvasProps {
  wood: WoodConfig;
  layers: Layer[];
  selectedLayerId: string | null;
  viewMode: ViewMode;
  imageCache: Map<string, HTMLImageElement>;
  renderTick: number;
  lang?: CustomerLang;
  onSelectLayer: (id: string | null) => void;
  onUpdateLayer: (id: string, patch: Partial<Layer>) => void;
  onDeleteLayer: (id: string) => void;
}

type DragMode =
  | { kind: 'move'; layerId: string; startMmX: number; startMmY: number; origX: number; origY: number }
  | {
      kind: 'resize';
      layerId: string;
      origWidth: number;
      origHeight: number;
      origFontSize: number;
      startDist: number;
    }
  | { kind: 'rotate'; layerId: string; centerX: number; centerY: number; startAngle: number; origRot: number }
  | null;

export function KeychainCanvas({
  wood,
  layers,
  selectedLayerId,
  viewMode,
  imageCache,
  renderTick,
  lang = 'th',
  onSelectLayer,
  onUpdateLayer,
  onDeleteLayer,
}: KeychainCanvasProps) {
  const copy = CUSTOMER_COPY[lang].canvas;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [showSafeGuide, setShowSafeGuide] = useState(true);
  const [snapGuides, setSnapGuides] = useState<{ xCenter: boolean; yCenter: boolean }>({
    xCenter: false,
    yCenter: false,
  });

  const dragRef = useRef<DragMode>(null);
  const offsetRef = useRef<{ offsetX: number; offsetY: number }>({ offsetX: 0, offsetY: 0 });

  const maxWoodDim = Math.max(wood.widthMm, wood.heightMm);
  const basePxPerMm = Math.min(7.6, 390 / Math.max(20, maxWoodDim));
  const pxPerMm = basePxPerMm * zoom;
  const canvasWidth = Math.max(520, Math.round(wood.widthMm * pxPerMm + 160));
  const canvasHeight = Math.max(540, Math.round(wood.heightMm * pxPerMm + (wood.showHole ? 210 : 150)));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    const res = renderKeychainCanvas(ctx, canvas.width, canvas.height, {
      wood,
      layers,
      selectedLayerId,
      pxPerMm,
      mode: viewMode,
      showSafeGuide,
      showSelection: true,
      snapGuides,
      imageCache,
    });
    offsetRef.current = res;
  }, [wood, layers, selectedLayerId, pxPerMm, viewMode, showSafeGuide, snapGuides, imageCache, renderTick, canvasWidth, canvasHeight]);

  function getCanvasCoords(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const cx = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const cy = ((e.clientY - rect.top) / rect.height) * canvas.height;
    const mmX = (cx - offsetRef.current.offsetX) / pxPerMm;
    const mmY = (cy - offsetRef.current.offsetY) / pxPerMm;
    return { cx, cy, mmX, mmY };
  }

  function hitTestHandles(mmX: number, mmY: number, layer: Layer): 'resize' | 'rotate' | 'body' | null {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const ctx = canvas.getContext('2d')!;
    const bounds = measureLayerBoundsMm(ctx, layer, pxPerMm);

    // Transform pointer into layer's local unrotated mm space
    const dx = mmX - layer.xMm;
    const dy = mmY - layer.yMm;
    const rad = (-layer.rotationDeg * Math.PI) / 180;
    const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
    const ly = dx * Math.sin(rad) + dy * Math.cos(rad);

    const halfW = bounds.widthMm / 2;
    const halfH = bounds.heightMm / 2;
    const handleTolMm = 14 / pxPerMm;

    // Resize handle at bottom-right
    if (Math.hypot(lx - halfW, ly - halfH) <= handleTolMm) {
      return 'resize';
    }
    // Rotate handle at top center
    const rotHandleY = -halfH - 18 / pxPerMm;
    if (Math.hypot(lx, ly - rotHandleY) <= handleTolMm) {
      return 'rotate';
    }

    if (Math.abs(lx) <= halfW + 1.5 && Math.abs(ly) <= halfH + 1.5) {
      return 'body';
    }
    return null;
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    const { mmX, mmY } = getCanvasCoords(e);

    // First check handles of currently selected layer
    const currentSelected = layers.find((l) => l.id === selectedLayerId && l.visible);
    if (currentSelected) {
      const hit = hitTestHandles(mmX, mmY, currentSelected);
      if (hit === 'resize') {
        e.currentTarget.setPointerCapture(e.pointerId);
        const startDist = Math.max(2, Math.hypot(mmX - currentSelected.xMm, mmY - currentSelected.yMm));
        dragRef.current = {
          kind: 'resize',
          layerId: currentSelected.id,
          origWidth: currentSelected.widthMm,
          origHeight: currentSelected.heightMm,
          origFontSize: currentSelected.type === 'text' ? currentSelected.fontSizeMm : 0,
          startDist,
        };
        return;
      }
      if (hit === 'rotate') {
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = {
          kind: 'rotate',
          layerId: currentSelected.id,
          centerX: currentSelected.xMm,
          centerY: currentSelected.yMm,
          startAngle: Math.atan2(mmY - currentSelected.yMm, mmX - currentSelected.xMm),
          origRot: currentSelected.rotationDeg,
        };
        return;
      }
    }

    // Hit test layers top-to-bottom
    for (let i = layers.length - 1; i >= 0; i--) {
      const layer = layers[i];
      if (!layer.visible) continue;
      const hit = hitTestHandles(mmX, mmY, layer);
      if (hit) {
        e.currentTarget.setPointerCapture(e.pointerId);
        onSelectLayer(layer.id);
        dragRef.current = {
          kind: 'move',
          layerId: layer.id,
          startMmX: mmX,
          startMmY: mmY,
          origX: layer.xMm,
          origY: layer.yMm,
        };
        return;
      }
    }

    onSelectLayer(null);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const { mmX, mmY } = getCanvasCoords(e);

    if (drag.kind === 'move') {
      let nextX = drag.origX + (mmX - drag.startMmX);
      let nextY = drag.origY + (mmY - drag.startMmY);

      const centerX = wood.widthMm / 2;
      const centerY = wood.heightMm / 2;
      const snapTol = 1.2;

      const xSnapped = Math.abs(nextX - centerX) < snapTol;
      const ySnapped = Math.abs(nextY - centerY) < snapTol;
      if (xSnapped) nextX = centerX;
      if (ySnapped) nextY = centerY;

      setSnapGuides({ xCenter: xSnapped, yCenter: ySnapped });
      onUpdateLayer(drag.layerId, { xMm: Number(nextX.toFixed(2)), yMm: Number(nextY.toFixed(2)) });
      return;
    }

    if (drag.kind === 'resize') {
      const layer = layers.find((l) => l.id === drag.layerId);
      if (!layer) return;
      const dist = Math.max(2, Math.hypot(mmX - layer.xMm, mmY - layer.yMm));
      const factor = Math.max(0.2, Math.min(4, dist / drag.startDist));

      if (layer.type === 'text') {
        onUpdateLayer(layer.id, {
          fontSizeMm: Number(Math.max(2.5, Math.min(28, drag.origFontSize * factor)).toFixed(2)),
        });
      } else {
        onUpdateLayer(layer.id, {
          widthMm: Number(Math.max(3, drag.origWidth * factor).toFixed(2)),
          heightMm: Number(Math.max(3, drag.origHeight * factor).toFixed(2)),
        });
      }
      return;
    }

    if (drag.kind === 'rotate') {
      const angle = Math.atan2(mmY - drag.centerY, mmX - drag.centerX);
      let deg = drag.origRot + ((angle - drag.startAngle) * 180) / Math.PI;
      // Gentle snap to 0, 90, -90, 180
      for (const target of [0, 90, -90, 180, -180]) {
        if (Math.abs(deg - target) < 4) {
          deg = target;
          break;
        }
      }
      onUpdateLayer(drag.layerId, { rotationDeg: Math.round(deg) });
    }
  }

  function handlePointerUp() {
    dragRef.current = null;
    setSnapGuides({ xCenter: false, yCenter: false });
  }

  const selected = layers.find((l) => l.id === selectedLayerId);

  return (
    <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-stone-100">
      {/* Top Floating Canvas Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-white/80 px-4 py-2 backdrop-blur-xs">
        <div className="flex items-center gap-2 text-xs text-stone-600">
          <span className="rounded-lg bg-stone-200/80 px-2.5 py-1 font-semibold text-stone-800">
            {copy.woodLabel} {wood.widthMm} × {wood.heightMm} mm
          </span>
          {selected && (
            <div className="flex items-center gap-1 border-l border-stone-300 pl-2">
              <button
                type="button"
                title={copy.centerXTitle}
                onClick={() => onUpdateLayer(selected.id, { xMm: wood.widthMm / 2 })}
                className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-stone-700 hover:bg-stone-200/70"
              >
                <AlignCenterVertical className="h-3.5 w-3.5" />
                {copy.centerX}
              </button>
              <button
                type="button"
                title={copy.centerYTitle}
                onClick={() => onUpdateLayer(selected.id, { yMm: wood.heightMm / 2 })}
                className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-stone-700 hover:bg-stone-200/70"
              >
                <AlignCenterHorizontal className="h-3.5 w-3.5" />
                {copy.centerY}
              </button>
              <button
                type="button"
                title={copy.deleteTitle}
                onClick={() => onDeleteLayer(selected.id)}
                className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {copy.deleteBtn}
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowSafeGuide((v) => !v)}
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
              showSafeGuide ? 'bg-amber-100 text-amber-900' : 'text-stone-600 hover:bg-stone-200/60'
            }`}
          >
            <Grid className="h-3.5 w-3.5" />
            {copy.safeGuide}
          </button>
          <div className="flex items-center rounded-lg border border-stone-200 bg-white">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
              className="p-1.5 text-stone-600 hover:text-stone-900"
              title={copy.zoomOutTitle}
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="px-1.5 text-[11px] font-semibold text-stone-700">{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.8, Number((z + 0.15).toFixed(2))))}
              className="p-1.5 text-stone-600 hover:text-stone-900"
              title={copy.zoomInTitle}
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Interactive Canvas */}
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-2.5">
        <canvas
          ref={canvasRef}
          width={canvasWidth}
          height={canvasHeight}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="max-h-full max-w-full touch-none rounded-2xl bg-stone-50/70 shadow-sm ring-1 ring-stone-200/80"
        />
      </div>

      <div className="shrink-0 border-t border-stone-200 bg-white/80 px-4 py-1.5 text-center text-[11px] text-stone-500">
        {copy.hintText}{' '}
        <kbd className="rounded bg-stone-200 px-1 font-mono text-[10px]">Ctrl+V</kbd>
      </div>
    </main>
  );
}
