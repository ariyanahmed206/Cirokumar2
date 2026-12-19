export type PhotoEnhancePreset = 'soft' | 'balanced' | 'strong';

interface EnhanceParams {
  denoiseStrength: number; // 0..1 edge-preserving denoise blend
  sharpenAmount: number; // unsharp mask amount on luminance
  sharpenRadius: number; // 1 or 2 px neighborhood
  contrastStrength: number; // 0..1 percentile auto-levels blend
  gammaLift: number; // subtle midtone brightness lift (>1 brightens dark photos)
  vibrance: number; // 0..0.4 skin-safe vibrance boost
  whiteBalance: number; // 0..0.35 subtle gray-world tint correction
  upscaleTarget: number; // minimum target longest side before sharpening
}

const PRESET_PARAMS: Record<PhotoEnhancePreset, EnhanceParams> = {
  soft: {
    denoiseStrength: 0.28,
    sharpenAmount: 0.72,
    sharpenRadius: 1,
    contrastStrength: 0.38,
    gammaLift: 1.04,
    vibrance: 0.1,
    whiteBalance: 0.12,
    upscaleTarget: 1024,
  },
  balanced: {
    denoiseStrength: 0.45,
    sharpenAmount: 1.25,
    sharpenRadius: 1,
    contrastStrength: 0.6,
    gammaLift: 1.07,
    vibrance: 0.16,
    whiteBalance: 0.18,
    upscaleTarget: 1120,
  },
  strong: {
    denoiseStrength: 0.6,
    sharpenAmount: 1.75,
    sharpenRadius: 2,
    contrastStrength: 0.74,
    gammaLift: 1.1,
    vibrance: 0.2,
    whiteBalance: 0.22,
    upscaleTarget: 1280,
  },
};

function clampByte(v: number): number {
  if (v <= 0) return 0;
  if (v >= 255) return 255;
  return v | 0;
}

/**
 * Multi-step progressive upscaling gives noticeably smoother edges than a single large jump.
 */
function renderUpscaledCanvas(
  source: HTMLImageElement,
  targetMinSide: number,
): HTMLCanvasElement {
  const srcW = source.naturalWidth || source.width;
  const srcH = source.naturalHeight || source.height;
  const naturalMax = Math.max(srcW, srcH);
  const maxDim = Math.min(2800, Math.max(1600, naturalMax));
  const minSrc = Math.min(srcW, srcH);

  let scale = 1;
  if (minSrc < targetMinSide) {
    scale = targetMinSide / Math.max(1, minSrc);
  }
  const maxScaled = Math.max(srcW * scale, srcH * scale);
  if (maxScaled > maxDim) {
    scale = maxDim / Math.max(srcW, srcH);
  }

  const finalW = Math.max(1, Math.round(srcW * scale));
  const finalH = Math.max(1, Math.round(srcH * scale));

  // If no significant upscale needed, draw in one pass
  if (scale <= 1.5) {
    const out = document.createElement('canvas');
    out.width = finalW;
    out.height = finalH;
    const ctx = out.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(source, 0, 0, finalW, finalH);
    }
    return out;
  }

  // Progressive ~1.5x steps
  let currW = srcW;
  let currH = srcH;
  let prevCanvas: HTMLCanvasElement | HTMLImageElement = source;

  while (currW * 1.45 < finalW && currH * 1.45 < finalH) {
    const nextW = Math.round(currW * 1.45);
    const nextH = Math.round(currH * 1.45);
    const step = document.createElement('canvas');
    step.width = nextW;
    step.height = nextH;
    const sCtx = step.getContext('2d');
    if (sCtx) {
      sCtx.imageSmoothingEnabled = true;
      sCtx.imageSmoothingQuality = 'high';
      sCtx.drawImage(prevCanvas, 0, 0, nextW, nextH);
    }
    prevCanvas = step;
    currW = nextW;
    currH = nextH;
  }

  const out = document.createElement('canvas');
  out.width = finalW;
  out.height = finalH;
  const oCtx = out.getContext('2d', { willReadFrequently: true });
  if (oCtx) {
    oCtx.imageSmoothingEnabled = true;
    oCtx.imageSmoothingQuality = 'high';
    oCtx.drawImage(prevCanvas, 0, 0, finalW, finalH);
  }
  return out;
}

/**
 * Separable box blur on a single Float32 luminance buffer.
 */
function boxBlurFloat(src: Float32Array, width: number, height: number, radius: number): Float32Array {
  const tmp = new Float32Array(src.length);
  const dst = new Float32Array(src.length);
  const win = radius * 2 + 1;

  // Horizontal pass
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    let sum = 0;
    for (let dx = -radius; dx <= radius; dx += 1) {
      const cx = dx < 0 ? 0 : dx >= width ? width - 1 : dx;
      sum += src[row + cx];
    }
    for (let x = 0; x < width; x += 1) {
      tmp[row + x] = sum / win;
      const outX = x - radius;
      const inX = x + radius + 1;
      const cOut = outX < 0 ? 0 : outX;
      const cIn = inX >= width ? width - 1 : inX;
      sum += src[row + cIn] - src[row + cOut];
    }
  }

  // Vertical pass
  for (let x = 0; x < width; x += 1) {
    let sum = 0;
    for (let dy = -radius; dy <= radius; dy += 1) {
      const cy = dy < 0 ? 0 : dy >= height ? height - 1 : dy;
      sum += tmp[cy * width + x];
    }
    for (let y = 0; y < height; y += 1) {
      dst[y * width + x] = sum / win;
      const outY = y - radius;
      const inY = y + radius + 1;
      const cOut = outY < 0 ? 0 : outY;
      const cIn = inY >= height ? height - 1 : inY;
      sum += tmp[cIn * width + x] - tmp[cOut * width + x];
    }
  }

  return dst;
}

/**
 * Lightweight edge-preserving bilateral-style smoothing on RGB channels so flat skin/background
 * noise is reduced without smearing eyes, lips, or hair edges.
 */
function applyEdgePreservingDenoise(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  strength: number,
): void {
  if (strength <= 0.01) return;
  const copy = new Uint8ClampedArray(data);
  const sigmaColorSq = 2 * (18 + strength * 22) * (18 + strength * 22);

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const idx = (y * width + x) * 4;
      const cr = copy[idx];
      const cg = copy[idx + 1];
      const cb = copy[idx + 2];

      let wr = cr;
      let wg = cg;
      let wb = cb;
      let wSum = 1;

      const neighbors = [
        idx - 4,
        idx + 4,
        idx - width * 4,
        idx + width * 4,
        idx - width * 4 - 4,
        idx - width * 4 + 4,
        idx + width * 4 - 4,
        idx + width * 4 + 4,
      ];

      for (let i = 0; i < neighbors.length; i += 1) {
        const nIdx = neighbors[i];
        const nr = copy[nIdx];
        const ng = copy[nIdx + 1];
        const nb = copy[nIdx + 2];
        const dr = nr - cr;
        const dg = ng - cg;
        const db = nb - cb;
        const distSq = dr * dr + dg * dg + db * db;
        const spatialW = i < 4 ? 0.72 : 0.45;
        const w = spatialW * Math.exp(-distSq / sigmaColorSq);
        wr += nr * w;
        wg += ng * w;
        wb += nb * w;
        wSum += w;
      }

      const avgR = wr / wSum;
      const avgG = wg / wSum;
      const avgB = wb / wSum;

      data[idx] = clampByte(cr + (avgR - cr) * strength);
      data[idx + 1] = clampByte(cg + (avgG - cg) * strength);
      data[idx + 2] = clampByte(cb + (avgB - cb) * strength);
    }
  }
}

/**
 * Enhances a portrait image completely client-side (zero API key / offline safe):
 * progressive upscaling, edge-preserving denoise, auto-levels/lighting lift,
 * gentle white-balance & skin-safe vibrance, and luminance-only unsharp masking.
 */
export async function enhancePortraitImage(
  source: HTMLImageElement,
  preset: PhotoEnhancePreset = 'balanced',
): Promise<HTMLImageElement> {
  const params = PRESET_PARAMS[preset];
  const canvas = renderUpscaledCanvas(source, params.upscaleTarget);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return source;

  const { width, height } = canvas;
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  const pixelCount = width * height;

  // 1. Edge-preserving denoise (removes grain & JPEG blocks before sharpening)
  applyEdgePreservingDenoise(data, width, height, params.denoiseStrength);

  // 2. Measure luminance histogram & average RGB for auto-levels + gentle white balance
  const hist = new Uint32Array(256);
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumLum = 0;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    sumR += r;
    sumG += g;
    sumB += b;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    sumLum += lum;
    hist[clampByte(Math.round(lum))] += 1;
  }

  const meanR = sumR / Math.max(1, pixelCount);
  const meanG = sumG / Math.max(1, pixelCount);
  const meanB = sumB / Math.max(1, pixelCount);
  const meanGray = (meanR + meanG + meanB) / 3;
  const meanLum = sumLum / Math.max(1, pixelCount);

  // Gentle gray-world color balance gains clamped tightly so skin tones remain natural
  const rawGainR = meanR > 8 ? meanGray / meanR : 1;
  const rawGainG = meanG > 8 ? meanGray / meanG : 1;
  const rawGainB = meanB > 8 ? meanGray / meanB : 1;
  const gainR = Math.min(1.12, Math.max(0.88, 1 + (rawGainR - 1) * params.whiteBalance));
  const gainG = Math.min(1.1, Math.max(0.9, 1 + (rawGainG - 1) * params.whiteBalance));
  const gainB = Math.min(1.12, Math.max(0.88, 1 + (rawGainB - 1) * params.whiteBalance));

  // Find 1% and 99% luminance percentiles for smooth auto-levels
  const lowTarget = Math.floor(pixelCount * 0.01);
  const highTarget = Math.floor(pixelCount * 0.99);
  let acc = 0;
  let lo = 0;
  let hi = 255;
  for (let v = 0; v < 256; v += 1) {
    acc += hist[v];
    if (acc >= lowTarget) {
      lo = v;
      break;
    }
  }
  acc = 0;
  for (let v = 255; v >= 0; v -= 1) {
    acc += hist[v];
    if (acc >= pixelCount - highTarget) {
      hi = v;
      break;
    }
  }
  const range = Math.max(24, hi - lo);
  // Adapt gamma lift slightly more for darker photos
  const darkBoost = meanLum < 105 ? (105 - meanLum) / 140 : 0;
  const invGamma = 1 / Math.min(1.28, params.gammaLift + darkBoost * 0.22);

  // Precompute luminance buffer for luminance-only unsharp masking (avoids color halos)
  const luma = new Float32Array(pixelCount);

  for (let p = 0, i = 0; p < pixelCount; p += 1, i += 4) {
    let r = data[i] * gainR;
    let g = data[i + 1] * gainG;
    let b = data[i + 2] * gainB;

    // Smooth auto-levels blend
    const sr = Math.min(255, Math.max(0, ((r - lo) * 255) / range));
    const sg = Math.min(255, Math.max(0, ((g - lo) * 255) / range));
    const sb = Math.min(255, Math.max(0, ((b - lo) * 255) / range));

    r = r + (sr - r) * params.contrastStrength;
    g = g + (sg - g) * params.contrastStrength;
    b = b + (sb - b) * params.contrastStrength;

    // Midtone gamma lift
    r = Math.pow(Math.min(1, Math.max(0, r / 255)), invGamma) * 255;
    g = Math.pow(Math.min(1, Math.max(0, g / 255)), invGamma) * 255;
    b = Math.pow(Math.min(1, Math.max(0, b / 255)), invGamma) * 255;

    // Skin-safe vibrance boost (boosts less saturated hues more than strong ones)
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    const sat = maxC > 1 ? (maxC - minC) / maxC : 0;
    const avg = (r + g + b) / 3;
    const vibFactor = params.vibrance * (1 - sat * 0.72);
    r = r + (r - avg) * vibFactor;
    g = g + (g - avg) * vibFactor;
    b = b + (b - avg) * vibFactor;

    data[i] = clampByte(r);
    data[i + 1] = clampByte(g);
    data[i + 2] = clampByte(b);
    luma[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }

  // 3. Luminance-only multi-scale sharpening: subtle local clarity + crisp fine unsharp mask
  // (brings out eyes, eyebrows, hair, and clothing texture without color halos or harsh edges)
  const blurredFine = boxBlurFloat(luma, width, height, params.sharpenRadius);
  const blurredClarity = boxBlurFloat(luma, width, height, 4);
  const amount = params.sharpenAmount;
  const clarityAmount = amount * 0.16;
  const threshold = 2.0;

  for (let p = 0, i = 0; p < pixelCount; p += 1, i += 4) {
    const fineDiff = luma[p] - blurredFine[p];
    const clarityDiff = luma[p] - blurredClarity[p];
    let delta = 0;
    if (Math.abs(fineDiff) > threshold) {
      delta += Math.max(-28, Math.min(28, fineDiff)) * amount;
    }
    if (Math.abs(clarityDiff) > 4.0) {
      delta += Math.max(-24, Math.min(24, clarityDiff)) * clarityAmount;
    }
    if (delta !== 0) {
      data[i] = clampByte(data[i] + delta);
      data[i + 1] = clampByte(data[i + 1] + delta);
      data[i + 2] = clampByte(data[i + 2] + delta);
    }
  }

  ctx.putImageData(imageData, 0, 0);

  const enhancedUrl = canvas.toDataURL('image/png');
  return new Promise<HTMLImageElement>((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(source);
    img.src = enhancedUrl;
  });
}
