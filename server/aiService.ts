import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { getConfig } from './config.js';
import { getLocalLineArtStatus, runLocalLineArt } from './localLineArtService.js';
import { resolveDataPath } from './runtimePaths.js';
import { getStylePreset } from './styles.js';

const execFileAsync = promisify(execFile);

const AI_CACHE_DIR = resolveDataPath(['server', 'ai-cache'], ['ai-cache']);
const MAX_CACHE_ENTRIES = 200;

interface ConvertInput {
  imageDataUrl: string;
  styleId: string;
  extraHint?: string;
  forceRegenerate?: boolean;
}

export interface ConvertResult {
  imageDataUrl: string;
  modelUsed: string;
  cached?: boolean;
}

const inFlightGenerations = new Map<string, Promise<ConvertResult>>();

interface ParsedDataUrl {
  mimeType: string;
  base64: string;
}

function parseDataUrl(dataUrl: string): ParsedDataUrl {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    throw new Error('รูปแบบไฟล์รูปภาพไม่ถูกต้อง');
  }
  return { mimeType: match[1], base64: match[2] };
}

function resolvePythonExecutable(): string {
  const customBin = process.env.PYTHON_BIN?.trim();
  if (customBin) {
    return customBin;
  }
  const winVenvPython = path.resolve(process.cwd(), '.ai-engine', 'venv', 'Scripts', 'python.exe');
  if (fs.existsSync(winVenvPython)) {
    return winVenvPython;
  }
  const posixVenvPython = path.resolve(process.cwd(), '.ai-engine', 'venv', 'bin', 'python');
  if (fs.existsSync(posixVenvPython)) {
    return posixVenvPython;
  }
  return process.platform === 'win32' ? 'python' : 'python3';
}

async function resizeInputToJpegBuffer(parsed: ParsedDataUrl): Promise<Buffer> {
  const raw = Buffer.from(parsed.base64, 'base64');
  return sharp(raw)
    .rotate()
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 92 })
    .toBuffer();
}

async function binarizeBufferForLaser(buf: Buffer, threshold = 190): Promise<string> {
  const meta = await sharp(buf).metadata();
  const maxDim = Math.max(meta.width ?? 0, meta.height ?? 0);
  let pipeline = sharp(buf).flatten({ background: { r: 255, g: 255, b: 255 } }).grayscale();
  if (maxDim > 0 && maxDim < 900) {
    const scale = 1024 / maxDim;
    const targetW = Math.max(1, Math.round((meta.width ?? maxDim) * scale));
    const targetH = Math.max(1, Math.round((meta.height ?? maxDim) * scale));
    pipeline = pipeline.resize(targetW, targetH, { kernel: 'cubic' });
  }
  const bwPng = await pipeline.blur(0.45).threshold(threshold).png().toBuffer();
  return `data:image/png;base64,${bwPng.toString('base64')}`;
}

async function binarizeDataUrlForLaser(dataUrl: string, threshold = 190): Promise<string> {
  const parsed = parseDataUrl(dataUrl);
  return binarizeBufferForLaser(Buffer.from(parsed.base64, 'base64'), threshold);
}

function translateApiError(status: number, rawMessage: string, provider: 'gemini' | 'openai'): string {
  const lower = rawMessage.toLowerCase();
  if (status === 401 || status === 403 || lower.includes('api_key_invalid') || lower.includes('invalid api key')) {
    return provider === 'gemini'
      ? 'Gemini API Key ไม่ถูกต้องหรือหมดสิทธิ์ใช้งาน กรุณาตรวจสอบคีย์ในหน้าตั้งค่า'
      : 'OpenAI API Key ไม่ถูกต้อง กรุณาตรวจสอบคีย์ในหน้าตั้งค่า';
  }
  if (status === 429 || lower.includes('quota') || lower.includes('rate limit') || lower.includes('resource_exhausted')) {
    return 'โควตาการใช้งาน API เต็มชั่วคราว (429) กรุณารอสักครู่หรือตรวจสอบเครดิตในบัญชี API หรือสลับใช้โหมดออฟไลน์ชั่วคราว';
  }
  if (status === 404 || lower.includes('not found') || lower.includes('not supported')) {
    return `โมเดล AI ที่เลือกยังไม่รองรับการสร้างรูปภาพในบัญชีนี้ (${rawMessage}) ลองสลับรุ่นโมเดลในหน้าตั้งค่า`;
  }
  return `เชื่อมต่อ ${provider === 'gemini' ? 'Gemini' : 'OpenAI'} ไม่สำเร็จ (${status}): ${rawMessage}`;
}

function translateHfError(rawMessage: string): string {
  const lower = rawMessage.toLowerCase();
  if (lower.includes('401') || lower.includes('unauthorized') || lower.includes('invalid token')) {
    return 'Hugging Face Token ไม่ถูกต้อง กรุณาตรวจสอบ Token (hf_...) ในหน้าตั้งค่า AI API';
  }
  if (
    lower.includes('quota') ||
    lower.includes('zerogpu') ||
    lower.includes('gpu duration') ||
    lower.includes('exceeded') ||
    lower.includes('too many requests') ||
    lower.includes('429')
  ) {
    return 'โควตา Hugging Face ZeroGPU รายวันเต็มแล้ว แนะนำให้ใส่ Token ของบัญชี HF PRO (40 นาที/วัน) หรือเปิดใช้ fal.ai สำรองอัตโนมัติในหน้าตั้งค่า AI API';
  }
  if (lower.includes('timed out') || lower.includes('etimedout')) {
    return 'คิว Hugging Face ZeroGPU นานเกินกำหนด (Timeout) กรุณาลองกดสร้างใหม่อีกครั้ง หรือเปิดใช้ fal.ai สำรองอัตโนมัติ';
  }
  return `Hugging Face FLUX Kontext ไม่สำเร็จ: ${rawMessage}`;
}

function translateFalError(status: number, rawMessage: string): string {
  const lower = rawMessage.toLowerCase();
  if (status === 401 || status === 403 || lower.includes('unauthorized') || lower.includes('invalid')) {
    return 'fal.ai API Key ไม่ถูกต้อง กรุณาตรวจสอบคีย์ในหน้าตั้งค่า AI API';
  }
  if (status === 402 || lower.includes('balance') || lower.includes('credit') || lower.includes('exhausted')) {
    return 'เครดิต fal.ai หมด กรุณาเติมเครดิตในบัญชี fal.ai';
  }
  if (status === 429 || lower.includes('rate limit')) {
    return 'ใช้งาน fal.ai ถี่เกินกำหนดชั่วคราว (429) กรุณารอสักครู่แล้วลองใหม่';
  }
  return `เชื่อมต่อ fal.ai ไม่สำเร็จ (${status}): ${rawMessage}`;
}

async function callHfKontext(
  hfToken: string,
  hfSpace: string,
  parsed: ParsedDataUrl,
  prompt: string,
): Promise<string> {
  const tmpId = `hf-kontext-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const tmpDir = os.tmpdir();
  const inputPath = path.join(tmpDir, `${tmpId}-in.jpg`);
  const outputPath = path.join(tmpDir, `${tmpId}-out.png`);
  const promptPath = path.join(tmpDir, `${tmpId}-prompt.txt`);
  const scriptPath = path.resolve(process.cwd(), 'server', 'hf_kontext_runner.py');

  try {
    const jpegBuf = await resizeInputToJpegBuffer(parsed);
    await fs.promises.writeFile(inputPath, jpegBuf);
    await fs.promises.writeFile(promptPath, prompt, 'utf8');

    const env: NodeJS.ProcessEnv = { ...process.env };
    if (hfToken.trim()) {
      env.HF_TOKEN = hfToken.trim();
    } else {
      delete env.HF_TOKEN;
    }

    await execFileAsync(
      resolvePythonExecutable(),
      [
        scriptPath,
        '--input',
        inputPath,
        '--output',
        outputPath,
        '--prompt-file',
        promptPath,
        '--space',
        hfSpace || 'black-forest-labs/FLUX.1-Kontext-Dev',
        '--steps',
        '24',
        '--guidance',
        '3.0',
        '--threshold',
        '190',
      ],
      { env, timeout: 180_000, maxBuffer: 4 * 1024 * 1024 },
    );

    const outBuf = await fs.promises.readFile(outputPath);
    return `data:image/png;base64,${outBuf.toString('base64')}`;
  } catch (err) {
    const execErr = err as { stderr?: string; message?: string };
    const detail = execErr.stderr?.trim() || execErr.message || String(err);
    throw new Error(translateHfError(detail));
  } finally {
    await Promise.allSettled([
      fs.promises.unlink(inputPath),
      fs.promises.unlink(outputPath),
      fs.promises.unlink(promptPath),
    ]);
  }
}

async function callFalKontext(
  falApiKey: string,
  falModel: string,
  parsed: ParsedDataUrl,
  prompt: string,
): Promise<string> {
  const model = (falModel || 'fal-ai/flux-kontext/dev').replace(/^\/+/, '');
  const jpegBuf = await resizeInputToJpegBuffer(parsed);
  const imageUrl = `data:image/jpeg;base64,${jpegBuf.toString('base64')}`;
  const isPro = model.includes('pro') || model.includes('max');

  const body: Record<string, unknown> = {
    image_url: imageUrl,
    prompt,
    output_format: 'png',
    guidance_scale: isPro ? 3.5 : 3.0,
  };
  if (!isPro) {
    body.num_inference_steps = 24;
  }

  const response = await fetch(`https://fal.run/${model}`, {
    method: 'POST',
    headers: {
      Authorization: `Key ${falApiKey.trim()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    detail?: string;
    message?: string;
    images?: Array<{ url?: string }>;
  };

  if (!response.ok) {
    throw new Error(translateFalError(response.status, payload.detail || payload.message || response.statusText));
  }

  const outUrl = payload.images?.[0]?.url;
  if (!outUrl) {
    throw new Error('fal.ai ไม่ได้ส่งรูปภาพกลับมา');
  }

  const imgRes = await fetch(outUrl);
  if (!imgRes.ok) {
    throw new Error(`ดาวน์โหลดรูปผลลัพธ์จาก fal.ai ไม่สำเร็จ (${imgRes.status})`);
  }
  const outBuf = Buffer.from(await imgRes.arrayBuffer());
  return binarizeBufferForLaser(outBuf, 190);
}

async function callGeminiImageEdit(
  apiKey: string,
  model: string,
  parsed: ParsedDataUrl,
  prompt: string,
): Promise<string> {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                mimeType: parsed.mimeType,
                data: parsed.base64,
              },
            },
            { text: prompt },
          ],
        },
      ],
      generationConfig: {
        responseModalities: ['TEXT', 'IMAGE'],
      },
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;

  if (!response.ok) {
    const errObj = payload.error as { message?: string } | undefined;
    throw new Error(translateApiError(response.status, errObj?.message || response.statusText, 'gemini'));
  }

  const candidates = payload.candidates as Array<{
    content?: {
      parts?: Array<{
        text?: string;
        inlineData?: { mimeType?: string; data?: string };
        inline_data?: { mime_type?: string; data?: string };
      }>;
    };
  }> | undefined;

  const parts = candidates?.[0]?.content?.parts ?? [];
  for (const part of parts) {
    const inline = part.inlineData;
    if (inline?.data) {
      return `data:${inline.mimeType || 'image/png'};base64,${inline.data}`;
    }
    const snake = part.inline_data;
    if (snake?.data) {
      return `data:${snake.mime_type || 'image/png'};base64,${snake.data}`;
    }
  }

  const textMsg = parts.find((p) => p.text)?.text;
  throw new Error(
    textMsg
      ? `AI ไม่ได้ส่งภาพกลับมา (${textMsg.slice(0, 120)})`
      : 'AI ไม่ได้ส่งรูปภาพลายเส้นกลับมา กรุณาลองเปลี่ยนภาพหรือเปลี่ยนรุ่นโมเดล',
  );
}

async function callOpenAiImageEdit(
  apiKey: string,
  model: string,
  parsed: ParsedDataUrl,
  prompt: string,
): Promise<string> {
  const buffer = Buffer.from(parsed.base64, 'base64');
  const ext = parsed.mimeType.includes('png') ? 'png' : 'jpg';
  const formData = new FormData();
  formData.append('model', model);
  formData.append('prompt', prompt);
  formData.append('size', '1024x1024');
  formData.append('image', new Blob([buffer], { type: parsed.mimeType }), `source.${ext}`);

  const response = await fetch('https://api.openai.com/v1/images/edits', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
    body: formData,
  });

  const payload = (await response.json().catch(() => ({}))) as {
    error?: { message?: string };
    data?: Array<{ b64_json?: string; url?: string }>;
  };

  if (!response.ok) {
    throw new Error(translateApiError(response.status, payload.error?.message || response.statusText, 'openai'));
  }

  const first = payload.data?.[0];
  if (first?.b64_json) {
    return `data:image/png;base64,${first.b64_json}`;
  }
  if (first?.url) {
    const imgRes = await fetch(first.url);
    const arr = Buffer.from(await imgRes.arrayBuffer());
    return `data:image/png;base64,${arr.toString('base64')}`;
  }

  throw new Error('OpenAI ไม่ได้ส่งข้อมูลรูปภาพกลับมา');
}

function buildCacheKey(
  parsed: ParsedDataUrl,
  styleId: string,
  promptOrHint: string,
  providerScope: string,
): string {
  const hash = crypto.createHash('sha256');
  hash.update(Buffer.from(parsed.base64, 'base64'));
  hash.update('\n');
  hash.update(styleId);
  hash.update('\n');
  hash.update(promptOrHint);
  hash.update('\n');
  hash.update(providerScope);
  return hash.digest('hex');
}

async function readCachedResult(cacheKey: string): Promise<ConvertResult | null> {
  const pngPath = path.join(AI_CACHE_DIR, `${cacheKey}.png`);
  const metaPath = path.join(AI_CACHE_DIR, `${cacheKey}.json`);
  try {
    const pngBuf = await fs.promises.readFile(pngPath);
    let metaModel = 'AI Cache';
    try {
      const metaRaw = await fs.promises.readFile(metaPath, 'utf8');
      const meta = JSON.parse(metaRaw) as { modelUsed?: string };
      if (meta.modelUsed) metaModel = meta.modelUsed;
    } catch {
      // Metadata optional
    }
    const now = new Date();
    await fs.promises.utimes(pngPath, now, now).catch(() => {});
    return {
      imageDataUrl: `data:image/png;base64,${pngBuf.toString('base64')}`,
      modelUsed: `${metaModel} (ภาพที่เซฟไว้)`,
      cached: true,
    };
  } catch {
    return null;
  }
}

async function writeCachedResult(
  cacheKey: string,
  imageDataUrl: string,
  modelUsed: string,
  styleId: string,
): Promise<void> {
  try {
    const parsedOut = parseDataUrl(imageDataUrl);
    await fs.promises.mkdir(AI_CACHE_DIR, { recursive: true });
    const pngPath = path.join(AI_CACHE_DIR, `${cacheKey}.png`);
    const metaPath = path.join(AI_CACHE_DIR, `${cacheKey}.json`);
    await fs.promises.writeFile(pngPath, Buffer.from(parsedOut.base64, 'base64'));
    await fs.promises.writeFile(
      metaPath,
      JSON.stringify({ modelUsed, styleId, savedAt: new Date().toISOString() }),
      'utf8',
    );

    const files = await fs.promises.readdir(AI_CACHE_DIR);
    const pngFiles = files.filter((f) => f.endsWith('.png'));
    if (pngFiles.length > MAX_CACHE_ENTRIES) {
      const entries = await Promise.all(
        pngFiles.map(async (name) => {
          const full = path.join(AI_CACHE_DIR, name);
          const st = await fs.promises.stat(full).catch(() => null);
          return { name, mtimeMs: st?.mtimeMs ?? 0 };
        }),
      );
      entries.sort((a, b) => a.mtimeMs - b.mtimeMs);
      const excess = entries.length - MAX_CACHE_ENTRIES;
      for (let i = 0; i < excess; i++) {
        const base = entries[i].name.replace(/\.png$/, '');
        await Promise.allSettled([
          fs.promises.unlink(path.join(AI_CACHE_DIR, `${base}.png`)),
          fs.promises.unlink(path.join(AI_CACHE_DIR, `${base}.json`)),
        ]);
      }
    }
  } catch {
    // Non-fatal cache write failure
  }
}

export async function generateLineArt(input: ConvertInput): Promise<ConvertResult> {
  const cfg = getConfig();
  const parsed = parseDataUrl(input.imageDataUrl);
  const preset = getStylePreset(input.styleId);
  const basePrompt = cfg.customPrompts[preset.id]?.trim() || preset.defaultPrompt;
  const hint = input.extraHint?.trim() || '';
  const finalPrompt = hint
    ? `${basePrompt}\n\nAdditional user request for this specific photo: ${hint}`
    : basePrompt;

  const providerScope = cfg.provider === 'local-onnx' ? 'local-onnx' : 'cloud-ai';
  const promptOrHint = cfg.provider === 'local-onnx' ? hint : finalPrompt;
  const cacheKey = buildCacheKey(parsed, preset.id, promptOrHint, providerScope);

  if (!input.forceRegenerate) {
    const cached = await readCachedResult(cacheKey);
    if (cached) {
      return cached;
    }
    const existing = inFlightGenerations.get(cacheKey);
    if (existing) {
      return existing;
    }
  }

  const runPromise: Promise<ConvertResult> = (async () => {
    let generated: ConvertResult;

    if (cfg.provider === 'local-onnx') {
      generated = await runLocalLineArt(input.imageDataUrl, preset.id, input.extraHint);
    } else if (cfg.provider === 'hf-kontext') {
      try {
        const imageDataUrl = await callHfKontext(cfg.hfApiToken, cfg.hfSpace, parsed, finalPrompt);
        generated = { imageDataUrl, modelUsed: `HF: ${cfg.hfSpace}` };
      } catch (hfErr) {
        if (cfg.enableFalFallback && cfg.falApiKey.trim()) {
          const imageDataUrl = await callFalKontext(cfg.falApiKey, cfg.falModel, parsed, finalPrompt);
          generated = { imageDataUrl, modelUsed: `${cfg.falModel} (สำรองอัตโนมัติจาก HF)` };
        } else {
          throw hfErr;
        }
      }
    } else if (cfg.provider === 'fal-kontext') {
      if (!cfg.falApiKey.trim()) {
        throw new Error('ยังไม่ได้ตั้งค่า fal.ai API Key กรุณาไปที่ปุ่ม "ตั้งค่า AI API" มุมขวาบน');
      }
      const imageDataUrl = await callFalKontext(cfg.falApiKey, cfg.falModel, parsed, finalPrompt);
      generated = { imageDataUrl, modelUsed: cfg.falModel };
    } else if (cfg.provider === 'openai') {
      if (!cfg.openaiApiKey.trim()) {
        throw new Error('ยังไม่ได้ตั้งค่า OpenAI API Key กรุณาไปที่ปุ่ม "ตั้งค่า AI" มุมขวาบน');
      }
      const rawDataUrl = await callOpenAiImageEdit(cfg.openaiApiKey.trim(), cfg.openaiModel, parsed, finalPrompt);
      const imageDataUrl = await binarizeDataUrlForLaser(rawDataUrl, 190);
      generated = { imageDataUrl, modelUsed: cfg.openaiModel };
    } else {
      if (!cfg.geminiApiKey.trim()) {
        throw new Error(
          'ยังไม่ได้ตั้งค่า Gemini API Key กรุณากดปุ่ม "ตั้งค่า AI" มุมขวาบนเพื่อใส่คีย์ หรือสลับไปใช้ "Hugging Face" / "AI ในเครื่อง" ได้ทันที',
        );
      }
      const rawDataUrl = await callGeminiImageEdit(cfg.geminiApiKey.trim(), cfg.geminiModel, parsed, finalPrompt);
      const imageDataUrl = await binarizeDataUrlForLaser(rawDataUrl, 190);
      generated = { imageDataUrl, modelUsed: cfg.geminiModel };
    }

    await writeCachedResult(cacheKey, generated.imageDataUrl, generated.modelUsed, preset.id);
    return { ...generated, cached: false };
  })();

  if (!input.forceRegenerate) {
    inFlightGenerations.set(cacheKey, runPromise);
  }
  try {
    return await runPromise;
  } finally {
    if (inFlightGenerations.get(cacheKey) === runPromise) {
      inFlightGenerations.delete(cacheKey);
    }
  }
}

export async function testApiConnection(): Promise<{ ok: boolean; message: string }> {
  const cfg = getConfig();

  if (cfg.provider === 'hf-kontext') {
    const fallbackNote =
      cfg.enableFalFallback && cfg.falApiKey.trim()
        ? ' • เปิดใช้ fal.ai สำรองอัตโนมัติไว้แล้ว'
        : '';

    if (cfg.hfApiToken.trim()) {
      const res = await fetch('https://huggingface.co/api/whoami-v2', {
        headers: { Authorization: `Bearer ${cfg.hfApiToken.trim()}` },
      });
      const data = (await res.json().catch(() => ({}))) as {
        name?: string;
        isPro?: boolean;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(`Hugging Face Token ไม่ถูกต้อง (${res.status}): ${data.error || res.statusText}`);
      }
      const planLabel = data.isPro ? 'แผน PRO (40 นาที/วัน)' : 'แผน Free (5 นาที/วัน)';
      return {
        ok: true,
        message: `เชื่อมต่อ Hugging Face สำเร็จ (@${data.name || 'user'} • ${planLabel}) Space: ${cfg.hfSpace}${fallbackNote}`,
      };
    }

    const spaceRes = await fetch(`https://huggingface.co/api/spaces/${cfg.hfSpace}`);
    if (!spaceRes.ok) {
      throw new Error(`ไม่พบ Hugging Face Space: ${cfg.hfSpace} (${spaceRes.status})`);
    }
    return {
      ok: true,
      message: `เชื่อมต่อ Space ${cfg.hfSpace} สำเร็จ (โหมดไม่ใส่ Token ~2 นาที/วัน • แนะนำใส่ HF Free/PRO Token เพื่อเพิ่มโควตา)${fallbackNote}`,
    };
  }

  if (cfg.provider === 'fal-kontext') {
    if (!cfg.falApiKey.trim()) {
      throw new Error('ยังไม่ได้กรอก fal.ai API Key');
    }
    const res = await fetch(
      'https://queue.fal.run/fal-ai/flux-kontext/dev/requests/00000000-0000-0000-0000-000000000000/status',
      {
        headers: { Authorization: `Key ${cfg.falApiKey.trim()}` },
      },
    );
    if (res.status === 401 || res.status === 403) {
      throw new Error('fal.ai API Key ไม่ถูกต้องหรือไม่มีสิทธิ์ใช้งาน');
    }
    return {
      ok: true,
      message: `เชื่อมต่อ fal.ai สำเร็จ พร้อมใช้งานโมเดล ${cfg.falModel}`,
    };
  }

  if (cfg.provider === 'local-onnx') {
    const status = await getLocalLineArtStatus();
    return {
      ok: true,
      message: status.sdWorkerReady
        ? `AI วาดการ์ตูนใหม่ในเครื่อง (${status.executionProvider} • ขาวดำล้วน 1-Bit) พร้อมใช้งานฟรี 100%`
        : `AI ลายเส้นในเครื่อง (${status.executionProvider} • โหมดสำรองระหว่างรอ SD 1.5 โหลด) พร้อมใช้งาน (${status.availableModels.length} โมเดล)`,
    };
  }

  if (cfg.provider === 'openai') {
    if (!cfg.openaiApiKey.trim()) {
      throw new Error('ยังไม่ได้กรอก OpenAI API Key');
    }
    const res = await fetch('https://api.openai.com/v1/models', {
      headers: { Authorization: `Bearer ${cfg.openaiApiKey.trim()}` },
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      throw new Error(translateApiError(res.status, data.error?.message || res.statusText, 'openai'));
    }
    return { ok: true, message: `เชื่อมต่อ OpenAI สำเร็จ พร้อมใช้งานโมเดล ${cfg.openaiModel}` };
  }

  if (!cfg.geminiApiKey.trim()) {
    throw new Error('ยังไม่ได้กรอก Gemini API Key');
  }

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.geminiModel)}?key=${encodeURIComponent(cfg.geminiApiKey.trim())}`,
  );
  const data = (await res.json().catch(() => ({}))) as { error?: { message?: string }; name?: string };
  if (!res.ok) {
    throw new Error(translateApiError(res.status, data.error?.message || res.statusText, 'gemini'));
  }
  return { ok: true, message: `เชื่อมต่อ Gemini สำเร็จ พร้อมใช้งานโมเดล ${cfg.geminiModel}` };
}
