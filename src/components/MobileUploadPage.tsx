import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Eraser,
  Globe,
  ImagePlus,
  Loader2,
  PenTool,
  Receipt,
  RotateCcw,
  Send,
  Sparkles,
} from 'lucide-react';
import {
  CUSTOMER_COPY,
  CUSTOMER_LANG_META,
  CUSTOMER_LANG_ORDER,
  CUSTOMER_LANG_STORAGE_KEY,
  detectInitialLang,
  type CustomerLang,
} from '../i18n/customerI18n';
import { fileToDataUrl, resizeImageForUpload } from '../utils/imageProcessing';
import { withUrlBase } from '../utils/urlBase';

interface MobileUploadPageProps {
  sessionId: string;
}

export function MobileUploadPage({ sessionId }: MobileUploadPageProps) {
  const [lang, setLang] = useState<CustomerLang>(() => detectInitialLang(true).lang);
  const copy = CUSTOMER_COPY[lang].mobileUpload;

  const [checking, setChecking] = useState(true);
  const [sessionValid, setSessionValid] = useState(true);
  const [purpose, setPurpose] = useState<'design' | 'slip'>('design');
  const [mode, setMode] = useState<'photo' | 'signature-photo' | 'draw'>('photo');
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sentSuccess, setSentSuccess] = useState(false);
  const [error, setError] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const drawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const [hasDrawn, setHasDrawn] = useState(false);

  const selectLanguage = (nextLang: CustomerLang) => {
    setLang(nextLang);
    try {
      window.localStorage.setItem(CUSTOMER_LANG_STORAGE_KEY, nextLang);
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = CUSTOMER_COPY[lang].mobileUpload.pageTitle;
  }, [lang]);

  useEffect(() => {
    let active = true;
    fetch(withUrlBase(`/api/upload-sessions/${encodeURIComponent(sessionId)}`))
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active) return;
        setSessionValid(Boolean(data?.exists));
        setPurpose(data?.purpose === 'slip' ? 'slip' : 'design');
      })
      .catch(() => {
        if (active) setSessionValid(false);
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [sessionId]);

  useEffect(() => {
    if (mode !== 'draw') return;
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  }, [mode]);

  const handlePickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setSentSuccess(false);
    try {
      const raw = await fileToDataUrl(file);
      const resized = await resizeImageForUpload(raw, purpose === 'slip' ? 1440 : 1024);
      setPreviewDataUrl(resized);
    } catch {
      setError(copy.errReadFile);
    } finally {
      e.target.value = '';
    }
  };

  const sendImagePayload = async (imageDataUrl: string, kind: 'photo' | 'signature' | 'signature-draw' | 'slip') => {
    setSending(true);
    setError('');
    try {
      const res = await fetch(withUrlBase(`/api/upload-sessions/${encodeURIComponent(sessionId)}/image`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageDataUrl, kind }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || copy.errSendFailed);
      setSentSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.errSendFailed);
    } finally {
      setSending(false);
    }
  };

  const handleSendPicked = async () => {
    if (!previewDataUrl) return;
    const kind = purpose === 'slip' ? 'slip' : mode === 'signature-photo' ? 'signature' : 'photo';
    await sendImagePayload(previewDataUrl, kind);
  };

  const getPointerPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = drawCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * canvas.width) / rect.width,
      y: ((e.clientY - rect.top) * canvas.height) / rect.height,
    };
  };

  useEffect(() => {
    if (mode !== 'draw') return;
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const onTouchMove = (e: TouchEvent) => {
      if (drawingRef.current) {
        e.preventDefault();
      }
    };
    const onWindowPointerUp = () => {
      drawingRef.current = false;
    };
    canvas.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('pointerup', onWindowPointerUp);
    window.addEventListener('pointercancel', onWindowPointerUp);
    return () => {
      canvas.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('pointerup', onWindowPointerUp);
      window.removeEventListener('pointercancel', onWindowPointerUp);
    };
  }, [mode]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore unsupported WebView capture
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawingRef.current = true;
    const pos = getPointerPos(e);
    ctx.fillStyle = '#000000';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.arc(pos.x, pos.y, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
    setHasDrawn(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    e.preventDefault();
    const canvas = drawCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!ctx) return;
    const pos = getPointerPos(e);
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    drawingRef.current = false;
  };

  const handleClearDraw = () => {
    const canvas = drawCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  };

  const handleSendDrawing = async () => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    await sendImagePayload(canvas.toDataURL('image/png'), 'signature-draw');
  };

  const renderLangPills = () => (
    <div className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-white/15 p-0.5 backdrop-blur-xs">
      <Globe className="ml-1.5 h-3 w-3 text-white/80" />
      {CUSTOMER_LANG_ORDER.map((code) => (
        <button
          key={code}
          type="button"
          onClick={() => selectLanguage(code)}
          className={`rounded-full px-2 py-0.5 text-[10px] font-bold transition ${
            lang === code ? 'bg-white text-stone-900 shadow-2xs' : 'text-white/85 hover:bg-white/15'
          }`}
        >
          {CUSTOMER_LANG_META[code].shortLabel}
        </button>
      ))}
    </div>
  );

  return (
    <div className="min-h-screen bg-stone-50 px-4 py-6 text-stone-900">
      <div className="mx-auto max-w-md space-y-4">
        {purpose === 'slip' ? (
          <header className="rounded-2xl bg-gradient-to-br from-emerald-700 to-stone-900 p-5 text-white shadow-md">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-200">
                <Receipt className="h-4 w-4 shrink-0" />
                <span>{copy.slipBadge}</span>
              </div>
              {renderLangPills()}
            </div>
            <h1 className="mt-1.5 text-xl font-extrabold">{copy.slipTitle}</h1>
            <p className="mt-1 text-xs text-stone-200">{copy.slipSubtitle}</p>
          </header>
        ) : (
          <header className="rounded-2xl bg-gradient-to-br from-amber-800 to-stone-900 p-5 text-white shadow-md">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-200">
                <Sparkles className="h-4 w-4 shrink-0" />
                <span>{copy.designBadge}</span>
              </div>
              {renderLangPills()}
            </div>
            <h1 className="mt-1.5 text-xl font-extrabold">{copy.designTitle}</h1>
            <p className="mt-1 text-xs text-stone-300">{copy.designSubtitle}</p>
          </header>
        )}

        {checking ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-stone-200 bg-white p-10 text-sm text-stone-500">
            <Loader2 className="mb-2 h-6 w-6 animate-spin text-amber-700" />
            {copy.checkingSession}
          </div>
        ) : !sessionValid ? (
          <div className="rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-xs">
            <p className="text-base font-bold text-rose-700">{copy.expiredTitle}</p>
            <p className="mt-2 text-xs text-stone-600">{copy.expiredDesc}</p>
          </div>
        ) : sentSuccess ? (
          <div className="space-y-4 rounded-2xl border border-emerald-200 bg-white p-6 text-center shadow-sm">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-emerald-900">
                {purpose === 'slip' ? copy.slipSentTitle : copy.designSentTitle}
              </h2>
              <p className="mt-1 text-xs text-stone-600">
                {purpose === 'slip' ? copy.slipSentDesc : copy.designSentDesc}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSentSuccess(false);
                setPreviewDataUrl(null);
              }}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-stone-300 bg-stone-50 py-3 text-sm font-bold text-stone-800 hover:bg-stone-100"
            >
              <RotateCcw className="h-4 w-4" />
              {purpose === 'slip' ? copy.resendSlipBtn : copy.resendDesignBtn}
            </button>
          </div>
        ) : (
          <div className="space-y-4 rounded-2xl border border-stone-200 bg-white p-4 shadow-xs">
            {purpose === 'design' && (
              /* Mode Tabs */
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-stone-100 p-1 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => {
                    setMode('photo');
                    setError('');
                  }}
                  className={`rounded-lg py-2 transition ${
                    mode === 'photo' ? 'bg-white text-amber-800 shadow-xs' : 'text-stone-500'
                  }`}
                >
                  {copy.tabPhoto}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('signature-photo');
                    setError('');
                  }}
                  className={`rounded-lg py-2 transition ${
                    mode === 'signature-photo' ? 'bg-white text-amber-800 shadow-xs' : 'text-stone-500'
                  }`}
                >
                  {copy.tabSigPhoto}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('draw');
                    setError('');
                  }}
                  className={`rounded-lg py-2 transition ${
                    mode === 'draw' ? 'bg-white text-amber-800 shadow-xs' : 'text-stone-500'
                  }`}
                >
                  {copy.tabDraw}
                </button>
              </div>
            )}

            {purpose === 'slip' || mode !== 'draw' ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className={`flex flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed py-5 text-xs font-bold active:scale-[0.99] ${
                      purpose === 'slip'
                        ? 'border-emerald-400 bg-emerald-50/70 text-emerald-950'
                        : 'border-amber-400 bg-amber-50/70 text-amber-950'
                    }`}
                  >
                    <ImagePlus className={`h-6 w-6 ${purpose === 'slip' ? 'text-emerald-700' : 'text-amber-700'}`} />
                    {purpose === 'slip' ? copy.pickSlipAlbum : copy.pickAlbum}
                  </button>
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="flex flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-stone-300 bg-stone-50 py-5 text-xs font-bold text-stone-800 active:scale-[0.99]"
                  >
                    <Camera className="h-6 w-6 text-stone-600" />
                    {purpose === 'slip' ? copy.takeSlipPhoto : copy.takePhoto}
                  </button>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handlePickFile}
                />
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={handlePickFile}
                />

                {previewDataUrl && (
                  <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50 p-3">
                    <img
                      src={previewDataUrl}
                      alt="Preview"
                      className={`mx-auto rounded-lg object-contain ${purpose === 'slip' ? 'max-h-80' : 'max-h-64'}`}
                    />
                    <button
                      type="button"
                      disabled={sending}
                      onClick={handleSendPicked}
                      className={`flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-sm font-bold text-white shadow-sm disabled:opacity-60 ${
                        purpose === 'slip' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-amber-700 hover:bg-amber-800'
                      }`}
                    >
                      {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                      {purpose === 'slip' ? copy.sendSlipNow : copy.sendPhotoNow}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-stone-600">
                  <span className="flex items-center gap-1 font-semibold">
                    <PenTool className="h-3.5 w-3.5 text-amber-700" />
                    {copy.drawHint}
                  </span>
                  <button
                    type="button"
                    onClick={handleClearDraw}
                    className="flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1 text-[11px] font-semibold hover:bg-stone-100"
                  >
                    <Eraser className="h-3 w-3" />
                    {copy.clearCanvas}
                  </button>
                </div>
                <canvas
                  ref={drawCanvasRef}
                  width={700}
                  height={420}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  style={{ touchAction: 'none' }}
                  className="aspect-[5/3] w-full select-none touch-none rounded-xl border-2 border-stone-300 bg-white"
                />
                <button
                  type="button"
                  disabled={sending || !hasDrawn}
                  onClick={handleSendDrawing}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-700 py-3.5 text-sm font-bold text-white shadow-sm hover:bg-amber-800 disabled:opacity-50"
                >
                  {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  {copy.sendSignature}
                </button>
              </div>
            )}

            {error && <p className="rounded-lg bg-rose-50 p-2.5 text-center text-xs font-semibold text-rose-700">{error}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
