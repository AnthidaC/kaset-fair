import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  ExternalLink,
  KeyRound,
  RotateCcw,
  Save,
  Smartphone,
  Sparkles,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import type { AiProviderId, PublicSettings, StylePresetInfo } from '../types';
import { withUrlBase } from '../utils/urlBase';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: PublicSettings | null;
  styles: StylePresetInfo[];
  lanUrls: string[];
  onSaved: (settings: PublicSettings, updatedStyles: StylePresetInfo[]) => void;
}

const GEMINI_MODELS = [
  { id: 'gemini-2.5-flash-image', label: 'gemini-2.5-flash-image (แนะนำ • เร็วและคม)' },
  { id: 'gemini-3.1-flash-image', label: 'gemini-3.1-flash-image (รุ่นใหม่)' },
  { id: 'gemini-2.0-flash-exp-image-generation', label: 'gemini-2.0-flash-exp-image-generation' },
];

const OPENAI_MODELS = [{ id: 'gpt-image-1', label: 'gpt-image-1 (มาตรฐาน)' }];

const FAL_MODELS = [
  { id: 'fal-ai/flux-kontext/dev', label: 'fal-ai/flux-kontext/dev (~$0.025 ≈ ฿0.85/รูป • แนะนำ)' },
  { id: 'fal-ai/flux-pro/kontext', label: 'fal-ai/flux-pro/kontext (~$0.04 ≈ ฿1.40/รูป)' },
];

export function SettingsModal({
  open,
  onClose,
  settings,
  styles,
  lanUrls,
  onSaved,
}: SettingsModalProps) {
  const [provider, setProvider] = useState<AiProviderId>('hf-kontext');
  const [hfApiToken, setHfApiToken] = useState('');
  const [clearHfToken, setClearHfToken] = useState(false);
  const [hfSpace, setHfSpace] = useState('black-forest-labs/FLUX.1-Kontext-Dev');
  const [falApiKey, setFalApiKey] = useState('');
  const [clearFalKey, setClearFalKey] = useState(false);
  const [falModel, setFalModel] = useState('fal-ai/flux-kontext/dev');
  const [enableFalFallback, setEnableFalFallback] = useState(true);
  const [geminiApiKey, setGeminiApiKey] = useState('');
  const [geminiModel, setGeminiModel] = useState('gemini-2.5-flash-image');
  const [openaiApiKey, setOpenaiApiKey] = useState('');
  const [openaiModel, setOpenaiModel] = useState('gpt-image-1');
  const [customPrompts, setCustomPrompts] = useState<Record<string, string>>({});
  const [showPrompts, setShowPrompts] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!open || !settings) return;
    setProvider(settings.provider);
    setHfSpace(settings.hfSpace || 'black-forest-labs/FLUX.1-Kontext-Dev');
    setFalModel(settings.falModel || 'fal-ai/flux-kontext/dev');
    setEnableFalFallback(settings.enableFalFallback ?? true);
    setGeminiModel(settings.geminiModel);
    setOpenaiModel(settings.openaiModel);
    setHfApiToken('');
    setClearHfToken(false);
    setFalApiKey('');
    setClearFalKey(false);
    setGeminiApiKey('');
    setOpenaiApiKey('');
    const map: Record<string, string> = {};
    for (const s of styles) {
      map[s.id] = settings.customPrompts[s.id] || s.defaultPrompt;
    }
    setCustomPrompts(map);
    setFeedback(null);
  }, [open, settings, styles]);

  async function saveToServer(): Promise<PublicSettings> {
    const res = await fetch(withUrlBase('/api/settings'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider,
        hfApiToken: hfApiToken.trim() || undefined,
        clearHfToken: clearHfToken && !hfApiToken.trim() ? true : undefined,
        hfSpace: hfSpace.trim() || 'black-forest-labs/FLUX.1-Kontext-Dev',
        falApiKey: falApiKey.trim() || undefined,
        clearFalKey: clearFalKey && !falApiKey.trim() ? true : undefined,
        falModel: falModel.trim() || 'fal-ai/flux-kontext/dev',
        enableFalFallback,
        geminiApiKey: geminiApiKey.trim() || undefined,
        geminiModel: geminiModel.trim(),
        openaiApiKey: openaiApiKey.trim() || undefined,
        openaiModel: openaiModel.trim(),
        customPrompts,
      }),
    });
    const data = (await res.json()) as { settings?: PublicSettings; error?: string };
    if (!res.ok || !data.settings) {
      throw new Error(data.error || 'บันทึกไม่สำเร็จ');
    }
    setHfApiToken('');
    setClearHfToken(false);
    setFalApiKey('');
    setClearFalKey(false);
    const stylesRes = await fetch(withUrlBase('/api/styles'));
    const stylesData = (await stylesRes.json()) as { styles: StylePresetInfo[] };
    onSaved(data.settings, stylesData.styles);
    return data.settings;
  }

  async function handleSave() {
    setSaving(true);
    setFeedback(null);
    try {
      await saveToServer();
      setFeedback({ type: 'ok', text: 'บันทึกการตั้งค่าเรียบร้อยแล้ว' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ' });
    } finally {
      setSaving(false);
    }
  }

  async function handleTest() {
    setTesting(true);
    setFeedback(null);
    try {
      await saveToServer();
      const res = await fetch(withUrlBase('/api/settings/test'), { method: 'POST' });
      const data = (await res.json()) as { ok?: boolean; message?: string; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'ทดสอบเชื่อมต่อไม่สำเร็จ');
      }
      setFeedback({ type: 'ok', text: data.message || 'เชื่อมต่อสำเร็จ!' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'ทดสอบไม่สำเร็จ' });
    } finally {
      setTesting(false);
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-amber-700" />
            <h2 className="text-base font-bold text-stone-900">ตั้งค่า AI แปลงรูปการ์ตูน & เครือข่ายหน้าบูธ</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-500 hover:bg-stone-100 hover:text-stone-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5 text-sm">
          {/* Provider Switch (5 Providers) */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-stone-700">เลือกผู้ให้บริการ AI</label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              <button
                type="button"
                onClick={() => setProvider('hf-kontext')}
                className={`rounded-xl border px-3 py-2.5 text-left text-xs transition ${
                  provider === 'hf-kontext'
                    ? 'border-amber-600 bg-amber-50 font-semibold text-amber-950 ring-1 ring-amber-400'
                    : 'border-stone-200 hover:bg-stone-50'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-amber-700" />
                  <span>Hugging Face FLUX Kontext</span>
                </div>
                <div className="mt-0.5 text-[11px] font-normal text-stone-600">
                  แนะนำ • รองรับ Free / PRO 40 นาที/วัน
                </div>
              </button>

              <button
                type="button"
                onClick={() => setProvider('fal-kontext')}
                className={`rounded-xl border px-3 py-2.5 text-left text-xs transition ${
                  provider === 'fal-kontext'
                    ? 'border-indigo-600 bg-indigo-50 font-semibold text-indigo-950 ring-1 ring-indigo-400'
                    : 'border-stone-200 hover:bg-stone-50'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <Zap className="h-3.5 w-3.5 text-indigo-700" />
                  <span>fal.ai FLUX Kontext</span>
                </div>
                <div className="mt-0.5 text-[11px] font-normal text-stone-600">
                  ไม่จำกัดรูป/วัน • ~฿0.85/รูป
                </div>
              </button>

              <button
                type="button"
                onClick={() => setProvider('local-onnx')}
                className={`rounded-xl border px-3 py-2.5 text-left text-xs transition ${
                  provider === 'local-onnx'
                    ? 'border-emerald-600 bg-emerald-50 font-semibold text-emerald-950 ring-1 ring-emerald-400'
                    : 'border-stone-200 hover:bg-stone-50'
                }`}
              >
                <div className="flex items-center gap-1.5">
                  <Cpu className="h-3.5 w-3.5 text-emerald-700" />
                  <span>AI ในเครื่อง (Local)</span>
                </div>
                <div className="mt-0.5 text-[11px] font-normal text-stone-500">ฟรี 100% ออฟไลน์</div>
              </button>

              <button
                type="button"
                onClick={() => setProvider('gemini')}
                className={`rounded-xl border px-3 py-2.5 text-left text-xs transition ${
                  provider === 'gemini'
                    ? 'border-amber-600 bg-amber-50 font-semibold text-amber-950 ring-1 ring-amber-400'
                    : 'border-stone-200 hover:bg-stone-50'
                }`}
              >
                Google Gemini
                <div className="mt-0.5 text-[11px] font-normal text-stone-500">สมัครคีย์ที่ Google AI Studio</div>
              </button>

              <button
                type="button"
                onClick={() => setProvider('openai')}
                className={`rounded-xl border px-3 py-2.5 text-left text-xs transition ${
                  provider === 'openai'
                    ? 'border-amber-600 bg-amber-50 font-semibold text-amber-950 ring-1 ring-amber-400'
                    : 'border-stone-200 hover:bg-stone-50'
                }`}
              >
                OpenAI Image
                <div className="mt-0.5 text-[11px] font-normal text-stone-500">ใช้ gpt-image-1</div>
              </button>
            </div>
          </div>

          {provider === 'hf-kontext' ? (
            <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/60 p-3.5">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-stone-800">
                    Hugging Face Access Token (hf_...)
                  </label>
                  {settings?.hasHfToken && !clearHfToken ? (
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-medium text-emerald-700">
                        บันทึกไว้แล้ว ({settings.hfTokenPreview})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setClearHfToken(true);
                          setHfApiToken('');
                        }}
                        className="text-[11px] font-medium text-rose-600 hover:underline"
                      >
                        ล้างคีย์
                      </button>
                    </div>
                  ) : clearHfToken ? (
                    <span className="text-[11px] font-medium text-rose-600">จะล้าง Token เมื่อกดบันทึก</span>
                  ) : null}
                </div>
                <input
                  type="password"
                  value={hfApiToken}
                  onChange={(e) => {
                    setHfApiToken(e.target.value);
                    if (e.target.value.trim()) setClearHfToken(false);
                  }}
                  placeholder={
                    settings?.hasHfToken && !clearHfToken
                      ? 'ใส่ Token ใหม่เฉพาะเมื่อต้องการเปลี่ยน...'
                      : 'วาง hf_... ที่นี่ (ไม่ใส่ก็ใช้โหมดฟรี ~2 นาที/วัน ได้)'
                  }
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs outline-none focus:border-amber-600"
                />
                <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px]">
                  <a
                    href="https://huggingface.co/settings/tokens"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-amber-800 hover:underline"
                  >
                    <ExternalLink className="h-3 w-3" />
                    สร้าง Token ฟรี (huggingface.co/settings/tokens)
                  </a>
                  <a
                    href="https://huggingface.co/pro"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-amber-900 hover:underline"
                  >
                    <ExternalLink className="h-3 w-3" />
                    อัปเกรด HF PRO $9/เดือน (huggingface.co/pro)
                  </a>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-stone-700">Hugging Face Space ID</label>
                <input
                  type="text"
                  value={hfSpace}
                  onChange={(e) => setHfSpace(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-1.5 font-mono text-[11px] text-stone-700 outline-none focus:border-amber-600"
                  placeholder="black-forest-labs/FLUX.1-Kontext-Dev"
                />
              </div>

              {/* Hybrid Auto-Fallback to fal.ai */}
              <div className="space-y-2 rounded-lg border border-amber-200/80 bg-white/90 p-3">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-stone-800">
                  <input
                    type="checkbox"
                    checked={enableFalFallback}
                    onChange={(e) => setEnableFalFallback(e.target.checked)}
                    className="h-4 w-4 rounded border-stone-300 text-amber-700 focus:ring-amber-600"
                  />
                  <span>สลับไป fal.ai อัตโนมัติเมื่อโควตา HF เต็ม (Hybrid Auto-Fallback)</span>
                </label>
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-[11px] font-semibold text-stone-700">
                      fal.ai API Key (สำรองฉุกเฉินเมื่อลูกค้าแน่นบูธ)
                    </label>
                    {settings?.hasFalKey && !clearFalKey ? (
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-medium text-emerald-700">
                          บันทึกไว้แล้ว ({settings.falKeyPreview})
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setClearFalKey(true);
                            setFalApiKey('');
                          }}
                          className="text-[11px] font-medium text-rose-600 hover:underline"
                        >
                          ล้างคีย์
                        </button>
                      </div>
                    ) : clearFalKey ? (
                      <span className="text-[11px] font-medium text-rose-600">จะล้างคีย์เมื่อกดบันทึก</span>
                    ) : null}
                  </div>
                  <input
                    type="password"
                    value={falApiKey}
                    onChange={(e) => {
                      setFalApiKey(e.target.value);
                      if (e.target.value.trim()) setClearFalKey(false);
                    }}
                    placeholder={
                      settings?.hasFalKey && !clearFalKey
                        ? 'ใส่ fal.ai Key ใหม่เฉพาะเมื่อต้องการเปลี่ยน...'
                        : 'วางคีย์ fal.ai (ไม่ใส่ก็ได้ แต่ใส่ไว้กันโควตาเต็มหน้างานได้ดีมาก)'
                    }
                    className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs outline-none focus:border-indigo-600"
                  />
                  <div className="mt-1.5">
                    <a
                      href="https://fal.ai/dashboard/keys"
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 hover:underline"
                    >
                      <ExternalLink className="h-3 w-3" />
                      สมัคร/สร้าง fal.ai Key (~฿0.85/รูป • fal.ai/dashboard/keys)
                    </a>
                  </div>
                </div>
              </div>
            </div>
          ) : provider === 'fal-kontext' ? (
            <div className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3.5">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-stone-800">fal.ai API Key</label>
                  {settings?.hasFalKey && !clearFalKey ? (
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-medium text-emerald-700">
                        บันทึกไว้แล้ว ({settings.falKeyPreview})
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setClearFalKey(true);
                          setFalApiKey('');
                        }}
                        className="text-[11px] font-medium text-rose-600 hover:underline"
                      >
                        ล้างคีย์
                      </button>
                    </div>
                  ) : clearFalKey ? (
                    <span className="text-[11px] font-medium text-rose-600">จะล้างคีย์เมื่อกดบันทึก</span>
                  ) : null}
                </div>
                <input
                  type="password"
                  value={falApiKey}
                  onChange={(e) => {
                    setFalApiKey(e.target.value);
                    if (e.target.value.trim()) setClearFalKey(false);
                  }}
                  placeholder={
                    settings?.hasFalKey && !clearFalKey
                      ? 'ใส่คีย์ใหม่เฉพาะเมื่อต้องการเปลี่ยน...'
                      : 'วาง fal.ai API Key ที่นี่'
                  }
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs outline-none focus:border-indigo-600"
                />
                <div className="mt-2">
                  <a
                    href="https://fal.ai/dashboard/keys"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 hover:underline"
                  >
                    <ExternalLink className="h-3 w-3" />
                    สมัครและสร้างคีย์ได้ที่ fal.ai/dashboard/keys
                  </a>
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-stone-700">โมเดล FLUX Kontext บน fal.ai</label>
                <select
                  value={FAL_MODELS.some((m) => m.id === falModel) ? falModel : 'fal-ai/flux-kontext/dev'}
                  onChange={(e) => setFalModel(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs outline-none focus:border-indigo-600"
                >
                  {FAL_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : provider === 'local-onnx' ? (
            <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs text-emerald-950">
              <div className="flex items-center gap-1.5 font-bold">
                <Cpu className="h-4 w-4 text-emerald-700" />
                SD 1.5 + ControlNet + ColoringBook Cartoon Redraw (ขาวดำล้วน 1-Bit)
              </div>
              <ul className="list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-emerald-900">
                <li>
                  <strong>วาดใหม่เป็นการ์ตูนน่ารัก + ฟรี 100%:</strong> ตัดฉากหลังอัตโนมัติ (RMBG-1.4) แล้วให้ SD 1.5
                  วาดใหม่เป็นลายเส้นการ์ตูนขาว-ดำล้วน (#000000/#FFFFFF) คมชัดสำหรับยิงเลเซอร์ไม้บน RTX 3050 ของเครื่องนี้
                </li>
                <li>
                  <strong>เครื่องสตาฟฟ์ที่ช้า / แท็บเล็ต / ลูกค้าทางไกล ใช้ได้สบาย:</strong> เพียงเปิดลิงก์ LAN หรือ
                  Cloudflare Tunnel ของเครื่องนี้ ภาพจะถูกส่งมาให้คอมหลักวาดแล้วส่งกลับไปที่หน้าจอปลายทางทันที
                </li>
              </ul>
            </div>
          ) : provider === 'gemini' ? (
            <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50/70 p-3.5">
              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-stone-700">Gemini API Key</label>
                  {settings?.hasGeminiKey && (
                    <span className="text-[11px] font-medium text-emerald-700">
                      บันทึกไว้แล้ว ({settings.geminiKeyPreview})
                    </span>
                  )}
                </div>
                <input
                  type="password"
                  value={geminiApiKey}
                  onChange={(e) => setGeminiApiKey(e.target.value)}
                  placeholder={settings?.hasGeminiKey ? 'ใส่คีย์ใหม่เฉพาะเมื่อต้องการเปลี่ยน...' : 'วาง AIza... ที่นี่'}
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs outline-none focus:border-amber-600"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-stone-700">โมเดล Gemini สำหรับวาดภาพ</label>
                <select
                  value={GEMINI_MODELS.some((m) => m.id === geminiModel) ? geminiModel : 'custom'}
                  onChange={(e) => {
                    if (e.target.value !== 'custom') setGeminiModel(e.target.value);
                  }}
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs outline-none focus:border-amber-600"
                >
                  {GEMINI_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={geminiModel}
                  onChange={(e) => setGeminiModel(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-stone-200 bg-white px-3 py-1.5 font-mono text-[11px] text-stone-600"
                  placeholder="ชื่อโมเดล"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3 rounded-xl border border-stone-200 bg-stone-50/70 p-3.5">
              <div>
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-stone-700">OpenAI API Key</label>
                  {settings?.hasOpenAiKey && (
                    <span className="text-[11px] font-medium text-emerald-700">
                      บันทึกไว้แล้ว ({settings.openaiKeyPreview})
                    </span>
                  )}
                </div>
                <input
                  type="password"
                  value={openaiApiKey}
                  onChange={(e) => setOpenaiApiKey(e.target.value)}
                  placeholder={settings?.hasOpenAiKey ? 'ใส่คีย์ใหม่เฉพาะเมื่อต้องการเปลี่ยน...' : 'วาง sk-... ที่นี่'}
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs outline-none focus:border-amber-600"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-stone-700">โมเดล OpenAI</label>
                <select
                  value={openaiModel}
                  onChange={(e) => setOpenaiModel(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs outline-none focus:border-amber-600"
                >
                  {OPENAI_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* LAN URL for Tablet */}
          <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-sky-900">
              <Smartphone className="h-4 w-4" />
              เปิดใช้งานบนแท็บเล็ต / มือถือหน้าบูธ (Wi-Fi เดียวกัน)
            </div>
            {lanUrls.length > 0 ? (
              <div className="mt-1.5 space-y-1">
                {lanUrls.map((url) => (
                  <div key={url} className="flex items-center gap-2 font-mono text-xs text-sky-800">
                    <Wifi className="h-3.5 w-3.5 shrink-0" />
                    <span>{url}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="mt-1 text-xs text-sky-700">เปิดที่ http://&lt;IP-เครื่องคอม&gt;:3000 บนเบราว์เซอร์แท็บเล็ต</p>
            )}
          </div>

          {/* Collapsible Advanced Prompt Tuning */}
          <div className="rounded-xl border border-stone-200">
            <button
              type="button"
              onClick={() => setShowPrompts((p) => !p)}
              className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-semibold text-stone-700 hover:bg-stone-50"
            >
              <span>ปรับแต่งคำสั่งล็อกสไตล์ทั้ง {styles.length} แบบ (ขั้นสูง)</span>
              {showPrompts ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
            {showPrompts && (
              <div className="space-y-3 border-t border-stone-200 p-3.5">
                {styles.map((s) => (
                  <div key={s.id}>
                    <div className="mb-1 flex items-center justify-between">
                      <span className="text-xs font-semibold text-stone-800">{s.name}</span>
                      <button
                        type="button"
                        onClick={() => setCustomPrompts((prev) => ({ ...prev, [s.id]: s.defaultPrompt }))}
                        className="flex items-center gap-1 text-[11px] text-amber-700 hover:underline"
                      >
                        <RotateCcw className="h-3 w-3" />
                        คืนค่าเริ่มต้น
                      </button>
                    </div>
                    <textarea
                      rows={4}
                      value={customPrompts[s.id] ?? s.defaultPrompt}
                      onChange={(e) => setCustomPrompts((prev) => ({ ...prev, [s.id]: e.target.value }))}
                      className="w-full rounded-lg border border-stone-300 p-2 font-mono text-[11px] text-stone-700 outline-none focus:border-amber-600"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          {feedback && (
            <div
              className={`flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-medium ${
                feedback.type === 'ok'
                  ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              {feedback.type === 'ok' && <CheckCircle2 className="h-4 w-4 shrink-0" />}
              <span>{feedback.text}</span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 px-5 py-3">
          <button
            type="button"
            onClick={handleTest}
            disabled={testing || saving}
            className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
          >
            {testing ? 'กำลังทดสอบ...' : 'ทดสอบการทำงาน AI'}
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2 text-xs font-medium text-stone-600 hover:bg-stone-100"
            >
              ปิด
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving || testing}
              className="flex items-center gap-1.5 rounded-xl bg-amber-700 px-5 py-2 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {saving ? 'กำลังบันทึก...' : 'บันทึกการตั้งค่า'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
