import type { ImageProcessOptions } from '../types';

export function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('ไม่สามารถโหลดไฟล์รูปภาพได้'));
    img.src = src;
  });
}

export async function fileToDataUrl(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('อ่านไฟล์รูปภาพไม่สำเร็จ'));
    reader.readAsDataURL(file);
  });
}

export async function resizeImageForUpload(dataUrl: string, maxDim = 1024): Promise<string> {
  const img = await loadHtmlImage(dataUrl);
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/png');
}

function toGrayscale(rgba: Uint8ClampedArray, w: number, h: number): Float32Array {
  const gray = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const p = i * 4;
    const a = rgba[p + 3] / 255;
    // Composite transparent pixels over white
    const r = rgba[p] * a + 255 * (1 - a);
    const g = rgba[p + 1] * a + 255 * (1 - a);
    const b = rgba[p + 2] * a + 255 * (1 - a);
    gray[i] = 0.299 * r + 0.587 * g + 0.114 * b;
  }
  return gray;
}

function gaussianBlur3x3(src: Float32Array, w: number, h: number): Float32Array {
  const dst = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const ym = Math.max(0, y - 1);
    const yp = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(w - 1, x + 1);
      const sum =
        src[ym * w + xm] +
        2 * src[ym * w + x] +
        src[ym * w + xp] +
        2 * src[y * w + xm] +
        4 * src[y * w + x] +
        2 * src[y * w + xp] +
        src[yp * w + xm] +
        2 * src[yp * w + x] +
        src[yp * w + xp];
      dst[y * w + x] = sum / 16;
    }
  }
  return dst;
}

/**
 * Adaptive Local Threshold via Summed-Area Table (Integral Image).
 * Ideal for photographed handwritten signatures on paper with uneven shadows/lighting.
 */
function adaptiveSignatureMask(gray: Float32Array, w: number, h: number, sensitivity: number): Uint8Array {
  const sat = new Float64Array((w + 1) * (h + 1));
  for (let y = 1; y <= h; y++) {
    let rowSum = 0;
    for (let x = 1; x <= w; x++) {
      rowSum += gray[(y - 1) * w + (x - 1)];
      sat[y * (w + 1) + x] = sat[(y - 1) * (w + 1) + x] + rowSum;
    }
  }

  const radius = Math.max(12, Math.round(Math.min(w, h) * 0.032));
  const mask = new Uint8Array(w * h);

  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(h - 1, y + radius);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(w - 1, x + radius);
      const count = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum =
        sat[(y1 + 1) * (w + 1) + (x1 + 1)] -
        sat[y0 * (w + 1) + (x1 + 1)] -
        sat[(y1 + 1) * (w + 1) + x0] +
        sat[y0 * (w + 1) + x0];
      const localMean = sum / count;
      const val = gray[y * w + x];
      // Ink pixel is noticeably darker than surrounding paper AND not bright white
      if (val < localMean - sensitivity && val < 225) {
        mask[y * w + x] = 1;
      }
    }
  }
  return mask;
}

/**
 * Offline edge-sketch extractor (Gaussian smooth + Sobel gradient + light shadow accent).
 */
function sketchEdgeMask(gray: Float32Array, w: number, h: number, threshold: number): Uint8Array {
  const b1 = gaussianBlur3x3(gray, w, h);
  const b2 = gaussianBlur3x3(b1, w, h);
  const mask = new Uint8Array(w * h);
  // Higher threshold -> more sensitive edges (lower edge cutoff)
  const edgeCutoff = Math.max(18, Math.round((255 - threshold) * 0.45 + 16));

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      const gx =
        -b2[(y - 1) * w + (x - 1)] +
        b2[(y - 1) * w + (x + 1)] -
        2 * b2[y * w + (x - 1)] +
        2 * b2[y * w + (x + 1)] -
        b2[(y + 1) * w + (x - 1)] +
        b2[(y + 1) * w + (x + 1)];
      const gy =
        -b2[(y - 1) * w + (x - 1)] -
        2 * b2[(y - 1) * w + x] -
        b2[(y - 1) * w + (x + 1)] +
        b2[(y + 1) * w + (x - 1)] +
        2 * b2[(y + 1) * w + x] +
        b2[(y + 1) * w + (x + 1)];
      const mag = Math.hypot(gx, gy) * 0.35;
      // Combine edge magnitude with very dark regions (pupils, eyebrows, hair shadows)
      const isDeepDark = b1[idx] < Math.max(25, threshold * 0.32);
      if (mag > edgeCutoff || isDeepDark) {
        mask[idx] = 1;
      }
    }
  }
  return mask;
}

function globalThresholdMask(gray: Float32Array, w: number, h: number, threshold: number): Uint8Array {
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (gray[i] < threshold) {
      mask[i] = 1;
    }
  }
  return mask;
}

function despeckleMask(src: Uint8Array, w: number, h: number): Uint8Array {
  const dst = new Uint8Array(src);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      if (src[idx] === 1) {
        let neighbors = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            neighbors += src[(y + dy) * w + (x + dx)];
          }
        }
        if (neighbors <= 1) {
          dst[idx] = 0;
        }
      }
    }
  }
  return dst;
}

function morphMask(src: Uint8Array, w: number, h: number, steps: number): Uint8Array {
  if (steps === 0) return src;
  let curr = new Uint8Array(src);
  const dilate = steps > 0;
  const count = Math.min(4, Math.abs(steps));

  for (let s = 0; s < count; s++) {
    const next = new Uint8Array(curr);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        if (dilate) {
          if (
            curr[idx] === 1 ||
            curr[idx - 1] === 1 ||
            curr[idx + 1] === 1 ||
            curr[idx - w] === 1 ||
            curr[idx + w] === 1
          ) {
            next[idx] = 1;
          }
        } else {
          if (
            curr[idx] === 1 &&
            curr[idx - 1] === 1 &&
            curr[idx + 1] === 1 &&
            curr[idx - w] === 1 &&
            curr[idx + w] === 1
          ) {
            next[idx] = 1;
          } else {
            next[idx] = 0;
          }
        }
      }
    }
    curr = next;
  }
  return curr;
}

export interface ProcessedLaserResult {
  bwDataUrl: string;
  alphaDataUrl: string;
  width: number;
  height: number;
}

export async function processImageForLaser(
  sourceDataUrl: string,
  options: ImageProcessOptions,
): Promise<ProcessedLaserResult> {
  const img = await loadHtmlImage(sourceDataUrl);
  const maxWorkDim = 900;
  const scale = Math.min(1, maxWorkDim / Math.max(img.width, img.height));
  const w = Math.max(8, Math.round(img.width * scale));
  const h = Math.max(8, Math.round(img.height * scale));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = w;
  workCanvas.height = h;
  const workCtx = workCanvas.getContext('2d')!;
  workCtx.fillStyle = '#FFFFFF';
  workCtx.fillRect(0, 0, w, h);
  workCtx.drawImage(img, 0, 0, w, h);

  const imgData = workCtx.getImageData(0, 0, w, h);
  const gray = toGrayscale(imgData.data, w, h);

  let mask: Uint8Array;
  if (options.mode === 'signature') {
    mask = adaptiveSignatureMask(gray, w, h, options.signatureSensitivity);
  } else if (options.mode === 'sketch') {
    mask = sketchEdgeMask(gray, w, h, options.threshold);
  } else if (options.mode === 'stamp') {
    const blurred = gaussianBlur3x3(gray, w, h);
    mask = globalThresholdMask(blurred, w, h, Math.min(235, options.threshold + 18));
  } else {
    mask = globalThresholdMask(gray, w, h, options.threshold);
  }

  if (options.invert) {
    for (let i = 0; i < mask.length; i++) {
      mask[i] = mask[i] === 1 ? 0 : 1;
    }
  }

  if (options.despeckle) {
    mask = despeckleMask(mask, w, h);
  }

  if (options.lineWeight !== 0) {
    mask = morphMask(mask, w, h, options.lineWeight);
  }

  // Compute bounding box for optional autoTrim
  let minX = 0;
  let minY = 0;
  let maxX = w - 1;
  let maxY = h - 1;

  if (options.autoTrim) {
    let found = false;
    let bx0 = w;
    let by0 = h;
    let bx1 = 0;
    let by1 = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (mask[y * w + x] === 1) {
          found = true;
          if (x < bx0) bx0 = x;
          if (x > bx1) bx1 = x;
          if (y < by0) by0 = y;
          if (y > by1) by1 = y;
        }
      }
    }
    if (found) {
      const pad = Math.max(4, Math.round(Math.max(bx1 - bx0, by1 - by0) * 0.04));
      minX = Math.max(0, bx0 - pad);
      minY = Math.max(0, by0 - pad);
      maxX = Math.min(w - 1, bx1 + pad);
      maxY = Math.min(h - 1, by1 + pad);
    }
  }

  const outW = Math.max(1, maxX - minX + 1);
  const outH = Math.max(1, maxY - minY + 1);

  const bwCanvas = document.createElement('canvas');
  bwCanvas.width = outW;
  bwCanvas.height = outH;
  const bwCtx = bwCanvas.getContext('2d')!;
  const bwImg = bwCtx.createImageData(outW, outH);

  const alphaCanvas = document.createElement('canvas');
  alphaCanvas.width = outW;
  alphaCanvas.height = outH;
  const alphaCtx = alphaCanvas.getContext('2d')!;
  const alphaImg = alphaCtx.createImageData(outW, outH);

  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const isBlack = mask[(y + minY) * w + (x + minX)] === 1;
      const p = (y * outW + x) * 4;
      if (isBlack) {
        bwImg.data[p] = 0;
        bwImg.data[p + 1] = 0;
        bwImg.data[p + 2] = 0;
        bwImg.data[p + 3] = 255;

        alphaImg.data[p] = 0;
        alphaImg.data[p + 1] = 0;
        alphaImg.data[p + 2] = 0;
        alphaImg.data[p + 3] = 255;
      } else {
        bwImg.data[p] = 255;
        bwImg.data[p + 1] = 255;
        bwImg.data[p + 2] = 255;
        bwImg.data[p + 3] = 255;

        alphaImg.data[p] = 0;
        alphaImg.data[p + 1] = 0;
        alphaImg.data[p + 2] = 0;
        alphaImg.data[p + 3] = 0;
      }
    }
  }

  bwCtx.putImageData(bwImg, 0, 0);
  alphaCtx.putImageData(alphaImg, 0, 0);

  return {
    bwDataUrl: bwCanvas.toDataURL('image/png'),
    alphaDataUrl: alphaCanvas.toDataURL('image/png'),
    width: outW,
    height: outH,
  };
}

/**
 * Generates a built-in cute doodle portrait (matching the Mom keychain example) so users can test immediately.
 */
export function createSamplePortraitDataUrl(): string {
  const c = document.createElement('canvas');
  c.width = 420;
  c.height = 420;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, 420, 420);

  ctx.strokeStyle = '#000000';
  ctx.fillStyle = '#000000';
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Head / chin outline
  ctx.beginPath();
  ctx.arc(210, 225, 92, 0.1 * Math.PI, 0.9 * Math.PI);
  ctx.stroke();

  // Hair outer dome + bob ends
  ctx.beginPath();
  ctx.moveTo(106, 225);
  ctx.bezierCurveTo(92, 115, 145, 72, 210, 72);
  ctx.bezierCurveTo(275, 72, 328, 115, 314, 225);
  ctx.bezierCurveTo(324, 275, 306, 304, 286, 294);
  ctx.moveTo(106, 225);
  ctx.bezierCurveTo(96, 275, 114, 304, 134, 294);
  ctx.stroke();

  // Cute swept bangs
  ctx.beginPath();
  ctx.moveTo(120, 178);
  ctx.quadraticCurveTo(185, 155, 226, 112);
  ctx.moveTo(226, 112);
  ctx.quadraticCurveTo(248, 160, 304, 184);
  ctx.stroke();

  // Hair shine lines
  ctx.lineWidth = 5.5;
  ctx.beginPath();
  ctx.moveTo(148, 112);
  ctx.quadraticCurveTo(174, 96, 198, 96);
  ctx.moveTo(232, 98);
  ctx.quadraticCurveTo(260, 102, 278, 120);
  ctx.stroke();

  // Ears
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(114, 226, 15, 0.4 * Math.PI, 1.55 * Math.PI);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(306, 226, 15, -0.55 * Math.PI, 0.6 * Math.PI);
  ctx.stroke();

  // Dot eyes
  ctx.beginPath();
  ctx.arc(172, 220, 8.5, 0, Math.PI * 2);
  ctx.arc(248, 220, 8.5, 0, Math.PI * 2);
  ctx.fill();

  // Tiny nose & happy smile
  ctx.lineWidth = 6.5;
  ctx.beginPath();
  ctx.moveTo(208, 232);
  ctx.quadraticCurveTo(204, 239, 211, 241);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(210, 250, 14, 0.18 * Math.PI, 0.82 * Math.PI);
  ctx.stroke();

  // Cute blush hatch lines
  ctx.lineWidth = 4.5;
  for (const bx of [146, 156]) {
    ctx.beginPath();
    ctx.moveTo(bx, 248);
    ctx.lineTo(bx + 7, 238);
    ctx.stroke();
  }
  for (const bx of [262, 272]) {
    ctx.beginPath();
    ctx.moveTo(bx, 248);
    ctx.lineTo(bx + 7, 238);
    ctx.stroke();
  }

  // Collar / neck
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(188, 313);
  ctx.lineTo(184, 338);
  ctx.moveTo(232, 313);
  ctx.lineTo(236, 338);
  ctx.moveTo(156, 344);
  ctx.quadraticCurveTo(210, 362, 264, 344);
  ctx.stroke();

  return c.toDataURL('image/png');
}

/**
 * Generates a realistic photographed-on-paper signature sample (with slight paper shadow)
 * to demonstrate the Adaptive Signature Extraction engine immediately.
 */
export function createSampleSignatureDataUrl(): string {
  const c = document.createElement('canvas');
  c.width = 520;
  c.height = 240;
  const ctx = c.getContext('2d')!;

  // Simulated uneven phone photo lighting on paper
  const grad = ctx.createLinearGradient(0, 0, 520, 240);
  grad.addColorStop(0, '#ebe8e1');
  grad.addColorStop(0.55, '#d8d4cb');
  grad.addColorStop(1, '#c4bfb5');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 520, 240);

  // Draw flowing handwritten signature strokes
  ctx.strokeStyle = '#182442';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(55, 165);
  ctx.bezierCurveTo(90, 60, 150, 35, 130, 155);
  ctx.bezierCurveTo(120, 195, 165, 95, 200, 130);
  ctx.bezierCurveTo(220, 150, 205, 170, 238, 128);
  ctx.bezierCurveTo(258, 102, 268, 165, 295, 125);
  ctx.bezierCurveTo(320, 90, 340, 175, 385, 118);
  ctx.bezierCurveTo(420, 75, 410, 165, 458, 112);
  ctx.stroke();

  // Stylish underline flourish
  ctx.lineWidth = 5.5;
  ctx.beginPath();
  ctx.moveTo(95, 185);
  ctx.quadraticCurveTo(265, 160, 445, 175);
  ctx.stroke();

  return c.toDataURL('image/png');
}
