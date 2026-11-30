import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import * as ort from 'onnxruntime-node';
import sharp from 'sharp';
import { resolveDataPath } from './runtimePaths.js';

type LineArtModelKey = 'rmbg' | 'contour' | 'anime' | 'opensketch' | 'hayao';

interface ModelSpec {
  key: LineArtModelKey;
  filename: string;
  downloadUrl: string;
  epOrder: Array<'dml' | 'cpu'>;
}

const MODELS_DIR = process.env.MODELS_DIR?.trim()
  ? path.resolve(process.env.MODELS_DIR.trim())
  : resolveDataPath(['server', 'models', 'lineart'], ['models', 'lineart']);
const SD_WORKER_URL = process.env.SD_CARTOON_URL || 'http://127.0.0.1:8189';
const SD_VENV_PYTHON = path.resolve(process.cwd(), '.ai-engine', 'venv', 'Scripts', 'python.exe');
const SD_WORKER_SCRIPT = path.resolve(process.cwd(), 'server', 'sd_cartoon_worker.py');
const MAX_LONG_EDGE = 512;

const MODEL_SPECS: Record<LineArtModelKey, ModelSpec> = {
  rmbg: {
    key: 'rmbg',
    filename: 'rmbg-1.4.onnx',
    downloadUrl: 'https://huggingface.co/briaai/RMBG-1.4/resolve/main/onnx/model_quantized.onnx',
    epOrder: ['cpu'],
  },
  contour: {
    key: 'contour',
    filename: 'contour.onnx',
    downloadUrl: 'https://huggingface.co/ipsilondev/informative-drawings-onnx/resolve/main/contour.onnx',
    epOrder: ['dml', 'cpu'],
  },
  anime: {
    key: 'anime',
    filename: 'anime.onnx',
    downloadUrl: 'https://huggingface.co/ipsilondev/informative-drawings-onnx/resolve/main/anime.onnx',
    epOrder: ['dml', 'cpu'],
  },
  opensketch: {
    key: 'opensketch',
    filename: 'opensketch.onnx',
    downloadUrl: 'https://huggingface.co/ipsilondev/informative-drawings-onnx/resolve/main/opensketch.onnx',
    epOrder: ['dml', 'cpu'],
  },
  hayao: {
    key: 'hayao',
    filename: 'generator_hayao.onnx',
    downloadUrl: 'https://huggingface.co/frankminors123/AnimeGAN_Hayao_Style_ONNX/resolve/main/generator_hayao.onnx',
    epOrder: ['dml', 'cpu'],
  },
};

const sessionCache = new Map<LineArtModelKey, Promise<ort.InferenceSession>>();
let activeExecutionProvider = 'dml+cpu';
let inferenceQueue: Promise<unknown> = Promise.resolve();
let workerSpawnAttempted = false;

async function ensureModelFile(spec: ModelSpec): Promise<string> {
  const filePath = path.join(MODELS_DIR, spec.filename);
  if (fs.existsSync(filePath) && fs.statSync(filePath).size > 100_000) {
    return filePath;
  }

  fs.mkdirSync(MODELS_DIR, { recursive: true });
  const response = await fetch(spec.downloadUrl, { redirect: 'follow' });
  if (!response.ok) {
    throw new Error(`ดาวน์โหลดโมเดล ${spec.filename} ไม่สำเร็จ (HTTP ${response.status})`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  fs.writeFileSync(filePath, buffer);
  return filePath;
}

async function createSessionForSpec(spec: ModelSpec): Promise<ort.InferenceSession> {
  const modelPath = await ensureModelFile(spec);
  if (spec.epOrder.includes('dml')) {
    try {
      const session = await ort.InferenceSession.create(modelPath, {
        executionProviders: ['dml', 'cpu'],
      });
      activeExecutionProvider = 'dml+cpu';
      return session;
    } catch {
      activeExecutionProvider = 'cpu';
    }
  }
  return ort.InferenceSession.create(modelPath, {
    executionProviders: ['cpu'],
  });
}

function getSession(key: LineArtModelKey): Promise<ort.InferenceSession> {
  const cached = sessionCache.get(key);
  if (cached) return cached;

  const created = createSessionForSpec(MODEL_SPECS[key]).catch((err) => {
    sessionCache.delete(key);
    throw err;
  });
  sessionCache.set(key, created);
  return created;
}

function decodeBase64Image(imageDataUrl: string): Buffer {
  const match = imageDataUrl.match(/^data:[^;]+;base64,(.+)$/);
  if (!match) {
    throw new Error('รูปแบบไฟล์รูปภาพไม่ถูกต้อง');
  }
  return Buffer.from(match[1], 'base64');
}

function enqueueInference<T>(task: () => Promise<T>): Promise<T> {
  const run = inferenceQueue.then(task, task);
  inferenceQueue = run.catch(() => {});
  return run;
}

interface PreparedSubject {
  workW: number;
  workH: number;
  workRgb: Buffer;
  fgRgb: Buffer;
  maskWork: Buffer | null;
  cropL: number;
  cropT: number;
  cropW: number;
  cropH: number;
}

async function prepareSubjectCutout(inputBuffer: Buffer): Promise<PreparedSubject> {
  const { data: uprightPng, info: meta } = await sharp(inputBuffer)
    .rotate()
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .png()
    .toBuffer({ resolveWithObject: true });

  const srcW = meta.width || 512;
  const srcH = meta.height || 512;
  const scale = Math.min(1, MAX_LONG_EDGE / Math.max(srcW, srcH));
  const workW = Math.max(64, Math.round((srcW * scale) / 8) * 8);
  const workH = Math.max(64, Math.round((srcH * scale) / 8) * 8);

  const { data: workRgb } = await sharp(uprightPng)
    .resize(workW, workH, { fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true });

  let maskWork: Buffer | null = null;
  const fgRgb = Buffer.from(workRgb);

  try {
    const rmbg = await getSession('rmbg');
    const { data: rmbgRgb } = await sharp(uprightPng)
      .resize(1024, 1024, { fit: 'fill' })
      .raw()
      .toBuffer({ resolveWithObject: true });

    const rmbgIn = new Float32Array(3 * 1024 * 1024);
    for (let i = 0; i < 1024 * 1024; i++) {
      rmbgIn[i] = rmbgRgb[i * 3] / 255 - 0.5;
      rmbgIn[1024 * 1024 + i] = rmbgRgb[i * 3 + 1] / 255 - 0.5;
      rmbgIn[2 * 1024 * 1024 + i] = rmbgRgb[i * 3 + 2] / 255 - 0.5;
    }
    const rmbgRes = await rmbg.run({
      [rmbg.inputNames[0] || 'input']: new ort.Tensor('float32', rmbgIn, [1, 3, 1024, 1024]),
    });
    const maskRaw = rmbgRes[rmbg.outputNames[0] || 'output'].data as Float32Array;
    let minM = Infinity;
    let maxM = -Infinity;
    for (let i = 0; i < maskRaw.length; i++) {
      if (maskRaw[i] < minM) minM = maskRaw[i];
      if (maskRaw[i] > maxM) maxM = maskRaw[i];
    }
    const spanM = maxM - minM || 1;
    const mask1024 = Buffer.alloc(1024 * 1024);
    for (let i = 0; i < 1024 * 1024; i++) {
      mask1024[i] = Math.round(((maskRaw[i] - minM) / spanM) * 255);
    }

    const { data: resizedMask } = await sharp(mask1024, {
      raw: { width: 1024, height: 1024, channels: 1 },
    })
      .resize(workW, workH, { fit: 'fill' })
      .toColourspace('b-w')
      .extractChannel(0)
      .raw()
      .toBuffer({ resolveWithObject: true });

    // Skip cutout if input is already mostly white-background artwork or fails foreground check.
    let fgCount = 0;
    const total = workW * workH;
    for (let i = 0; i < total; i++) {
      if (resizedMask[i] > 90) fgCount++;
    }
    const ratio = fgCount / total;
    if (ratio >= 0.05 && ratio <= 0.96) {
      maskWork = resizedMask;
      for (let i = 0; i < total; i++) {
        const a = Math.min(1, Math.max(0, (resizedMask[i] / 255 - 0.12) / 0.55));
        fgRgb[i * 3] = Math.round(workRgb[i * 3] * a + 255 * (1 - a));
        fgRgb[i * 3 + 1] = Math.round(workRgb[i * 3 + 1] * a + 255 * (1 - a));
        fgRgb[i * 3 + 2] = Math.round(workRgb[i * 3 + 2] * a + 255 * (1 - a));
      }
    }
  } catch {
    maskWork = null;
  }

  let cropL = 0;
  let cropT = 0;
  let cropW = workW;
  let cropH = workH;

  if (maskWork) {
    let minX = workW;
    let minY = workH;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < workH; y++) {
      for (let x = 0; x < workW; x++) {
        if (maskWork[y * workW + x] > 45) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX > minX && maxY > minY) {
      const padPx = Math.round(Math.max(maxX - minX, maxY - minY) * 0.06);
      cropL = Math.max(0, minX - padPx);
      cropT = Math.max(0, minY - padPx);
      const cropR = Math.min(workW, maxX + 1 + padPx);
      const cropB = Math.min(workH, maxY + 1 + padPx);
      cropW = Math.max(64, cropR - cropL);
      cropH = Math.max(64, cropB - cropT);
    }
  }

  return { workW, workH, workRgb, fgRgb, maskWork, cropL, cropT, cropW, cropH };
}

async function buildInvertedControlMap(prep: PreparedSubject): Promise<string> {
  const animeLine = await getSession('anime');
  const plane = prep.workW * prep.workH;
  const nchw = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    nchw[i] = prep.fgRgb[i * 3] / 255;
    nchw[plane + i] = prep.fgRgb[i * 3 + 1] / 255;
    nchw[2 * plane + i] = prep.fgRgb[i * 3 + 2] / 255;
  }

  const res = await animeLine.run({
    [animeLine.inputNames[0] || 'image']: new ort.Tensor('float32', nchw, [1, 3, prep.workH, prep.workW]),
  });
  const vals = res[animeLine.outputNames[0] || 'lines'].data as Float32Array;

  const ctrlGray = Buffer.alloc(plane);
  for (let i = 0; i < plane; i++) {
    const a = prep.maskWork ? prep.maskWork[i] / 255 : 1;
    if (prep.maskWork && a < 0.08) {
      ctrlGray[i] = 0;
      continue;
    }
    const lum = 0.299 * prep.fgRgb[i * 3] + 0.587 * prep.fgRgb[i * 3 + 1] + 0.114 * prep.fgRgb[i * 3 + 2];
    let g = Math.max(0, Math.min(255, Math.round(vals[i] * 255)));
    if (a > 0.45 && lum < 40) {
      g = Math.min(g, Math.round(lum * 1.4));
    }
    const whiteLine = 255 - g;
    ctrlGray[i] = whiteLine < 24 ? 0 : whiteLine;
  }

  const ctrlPng = await sharp(ctrlGray, { raw: { width: prep.workW, height: prep.workH, channels: 1 } })
    .extract({ left: prep.cropL, top: prep.cropT, width: prep.cropW, height: prep.cropH })
    .png()
    .toBuffer();

  return `data:image/png;base64,${ctrlPng.toString('base64')}`;
}

async function runOnnxFallback1Bit(prep: PreparedSubject, styleId: string): Promise<{ imageDataUrl: string; modelUsed: string }> {
  const modelKey: LineArtModelKey = styleId === 'cute-doodle' ? 'contour' : 'anime';
  const session = await getSession(modelKey);
  const plane = prep.workW * prep.workH;
  const nchw = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) {
    nchw[i] = prep.fgRgb[i * 3] / 255;
    nchw[plane + i] = prep.fgRgb[i * 3 + 1] / 255;
    nchw[2 * plane + i] = prep.fgRgb[i * 3 + 2] / 255;
  }
  const res = await session.run({
    [session.inputNames[0] || 'image']: new ort.Tensor('float32', nchw, [1, 3, prep.workH, prep.workW]),
  });
  const vals = res[session.outputNames[0] || 'lines'].data as Float32Array;
  const bw = Buffer.alloc(plane);
  for (let i = 0; i < plane; i++) {
    if (prep.maskWork && prep.maskWork[i] / 255 < 0.08) {
      bw[i] = 255;
      continue;
    }
    const g = Math.round(vals[i] * 255);
    bw[i] = g < 185 ? 0 : 255;
  }
  const pngBuffer = await sharp(bw, { raw: { width: prep.workW, height: prep.workH, channels: 1 } })
    .extract({ left: prep.cropL, top: prep.cropT, width: prep.cropW, height: prep.cropH })
    .png()
    .toBuffer();

  return {
    imageDataUrl: `data:image/png;base64,${pngBuffer.toString('base64')}`,
    modelUsed: `ONNX 1-Bit Fallback (${MODEL_SPECS[modelKey].filename})`,
  };
}

interface SdWorkerHealth {
  ok: boolean;
  ready: boolean;
  error?: string | null;
  gpu?: string | null;
}

async function fetchWorkerHealth(): Promise<SdWorkerHealth | null> {
  try {
    const res = await fetch(`${SD_WORKER_URL}/health`, { signal: AbortSignal.timeout(1500) });
    if (!res.ok) return null;
    return (await res.json()) as SdWorkerHealth;
  } catch {
    return null;
  }
}

function maybeAutoStartSdWorker(): void {
  if (process.env.DISABLE_SD_AUTOSPAWN === 'true') return;
  if (workerSpawnAttempted) return;
  if (!fs.existsSync(SD_VENV_PYTHON) || !fs.existsSync(SD_WORKER_SCRIPT)) return;
  workerSpawnAttempted = true;
  try {
    const child = spawn(SD_VENV_PYTHON, [SD_WORKER_SCRIPT], {
      cwd: process.cwd(),
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
  } catch {
    workerSpawnAttempted = false;
  }
}

/**
 * Convert an uploaded photo data URL into pure 1-bit (#000000 / #FFFFFF) cute cartoon
 * line art ready for wood laser engraving using RMBG-1.4 + SD 1.5 ControlNet Cartoon Redraw.
 */
export async function runLocalLineArt(
  imageDataUrl: string,
  styleId: string,
  extraHint?: string,
): Promise<{ imageDataUrl: string; modelUsed: string }> {
  const inputBuffer = decodeBase64Image(imageDataUrl);

  return enqueueInference(async () => {
    const prep = await prepareSubjectCutout(inputBuffer);
    let health = await fetchWorkerHealth();
    if (!health) {
      maybeAutoStartSdWorker();
      for (let i = 0; i < 6; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        health = await fetchWorkerHealth();
        if (health?.ready) break;
      }
    }

    if (health?.ready) {
      const controlImageBase64 = await buildInvertedControlMap(prep);
      const response = await fetch(`${SD_WORKER_URL}/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          controlImageBase64,
          styleId,
          extraHint: extraHint?.trim() || undefined,
          seed: Math.floor(Math.random() * 1_000_000_000),
        }),
        signal: AbortSignal.timeout(120_000),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        imageDataUrl?: string;
        modelUsed?: string;
        detail?: string;
      };
      if (response.ok && payload.imageDataUrl) {
        return {
          imageDataUrl: payload.imageDataUrl,
          modelUsed: payload.modelUsed || 'dreamshaper8+controlnet-lineart',
        };
      }
      throw new Error(payload.detail || 'SD 1.5 Cartoon Worker สร้างภาพไม่สำเร็จ');
    }

    return runOnnxFallback1Bit(prep, styleId);
  });
}

/**
 * Verify local AI cartoon readiness (checks SD 1.5 GPU worker + local ONNX models).
 */
export async function getLocalLineArtStatus(): Promise<{
  ok: boolean;
  executionProvider: string;
  availableModels: string[];
  sdWorkerReady: boolean;
  gpuName: string | null;
}> {
  await getSession('anime');
  let health = await fetchWorkerHealth();
  if (!health) {
    maybeAutoStartSdWorker();
    health = await fetchWorkerHealth();
  }
  const availableModels = Object.values(MODEL_SPECS)
    .filter((s) => fs.existsSync(path.join(MODELS_DIR, s.filename)))
    .map((s) => s.filename);

  return {
    ok: true,
    executionProvider: health?.ready ? `SD 1.5 Cartoon Redraw (${health.gpu || 'CUDA'})` : activeExecutionProvider,
    availableModels,
    sdWorkerReady: Boolean(health?.ready),
    gpuName: health?.gpu ?? null,
  };
}
