import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';

export interface CutoutResult {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  method: 'ai' | 'fallback';
}

const MEDIAPIPE_WASM_CDN =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm';
const SELFIE_SEGMENTER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';

const MAX_WORKING_DIM = 1100;

let segmenterPromise: Promise<ImageSegmenter> | null = null;

async function getOrCreateSegmenter(): Promise<ImageSegmenter> {
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_CDN);
      try {
        return await ImageSegmenter.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: SELFIE_SEGMENTER_MODEL_URL,
            delegate: 'GPU',
          },
          runningMode: 'IMAGE',
          outputConfidenceMasks: true,
          outputCategoryMask: false,
        });
      } catch {
        // Gracefully fall back to CPU delegate when WebGL/GPU is unavailable
        return await ImageSegmenter.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: SELFIE_SEGMENTER_MODEL_URL,
            delegate: 'CPU',
          },
          runningMode: 'IMAGE',
          outputConfidenceMasks: true,
          outputCategoryMask: false,
        });
      }
    })().catch((err) => {
      segmenterPromise = null;
      throw err;
    });
  }
  return segmenterPromise;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function drawImageScaled(img: HTMLImageElement): HTMLCanvasElement {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const scale = Math.min(1, MAX_WORKING_DIM / Math.max(srcW, srcH, 1));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
  }
  return canvas;
}

/**
 * Determine whether a single-channel confidence mask represents background (true)
 * or foreground person (false) using labels first and border-vs-center heuristic second.
 */
function shouldInvertMask(
  maskData: Float32Array,
  mw: number,
  mh: number,
  labels: string[],
): boolean {
  if (labels.length === 1 && /background/i.test(labels[0] || '')) {
    return true;
  }
  // Compare average confidence along outer edges vs center box
  let borderSum = 0;
  let borderCount = 0;
  const padX = Math.max(1, Math.floor(mw * 0.08));
  const padY = Math.max(1, Math.floor(mh * 0.08));
  for (let x = 0; x < mw; x += 2) {
    borderSum += maskData[x]; // top row
    borderSum += maskData[(mh - 1) * mw + x]; // bottom row (sampled safely)
    borderCount += 2;
  }
  for (let y = 0; y < mh; y += 2) {
    borderSum += maskData[y * mw]; // left col
    borderSum += maskData[y * mw + (mw - 1)]; // right col
    borderCount += 2;
  }
  const topCornerAvg =
    (maskData[0] +
      maskData[mw - 1] +
      maskData[padY * mw + padX] +
      maskData[padY * mw + (mw - 1 - padX)]) /
    4;

  let centerSum = 0;
  let centerCount = 0;
  const cx0 = Math.floor(mw * 0.3);
  const cx1 = Math.floor(mw * 0.7);
  const cy0 = Math.floor(mh * 0.22);
  const cy1 = Math.floor(mh * 0.78);
  for (let y = cy0; y < cy1; y += 2) {
    for (let x = cx0; x < cx1; x += 2) {
      centerSum += maskData[y * mw + x];
      centerCount += 1;
    }
  }
  const borderAvg = borderCount > 0 ? borderSum / borderCount : 0;
  const centerAvg = centerCount > 0 ? centerSum / centerCount : 1;

  // If corners/border are noticeably brighter than center, mask is background confidence
  return topCornerAvg > 0.65 && borderAvg > centerAvg + 0.08;
}

function cropToSubject(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;
  const { width: w, height: h } = canvas;
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    const rowOff = y * w * 4;
    for (let x = 0; x < w; x++) {
      const a = data[rowOff + x * 4 + 3];
      if (a > 36) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  // If segmentation returned almost empty or full-frame, keep original safely
  if (maxX <= minX || maxY <= minY) return canvas;
  const subjectW = maxX - minX + 1;
  const subjectH = maxY - minY + 1;
  if (subjectW < w * 0.08 || subjectH < h * 0.08) return canvas;

  // Small clean margin around head/sides; zero extra pad at bottom so torso sits flush above footer
  const padX = Math.round(subjectW * 0.03);
  const padTop = Math.round(subjectH * 0.03);
  const sx = Math.max(0, minX - padX);
  const sy = Math.max(0, minY - padTop);
  const ex = Math.min(w, maxX + 1 + padX);
  const ey = Math.min(h, maxY + 1);
  const cw = Math.max(1, ex - sx);
  const ch = Math.max(1, ey - sy);

  const cropped = document.createElement('canvas');
  cropped.width = cw;
  cropped.height = ch;
  const cctx = cropped.getContext('2d');
  if (cctx) {
    cctx.drawImage(canvas, sx, sy, cw, ch, 0, 0, cw, ch);
  }
  return cropped;
}

/**
 * Lightweight offline fallback: edge-connected flood fill starting from all 4 image borders
 * using sampled corner/edge background colors and a soft feathered transition.
 */
function fallbackFloodFillCutout(srcCanvas: HTMLCanvasElement): HTMLCanvasElement {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const ctx = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return srcCanvas;

  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  // Collect reference background colors along top/left/right border pixels
  const samples: Array<[number, number, number]> = [];
  const sampleStep = Math.max(1, Math.floor(Math.min(w, h) / 20));
  for (let x = 0; x < w; x += sampleStep) {
    const i = x * 4;
    samples.push([d[i], d[i + 1], d[i + 2]]);
  }
  for (let y = 0; y < Math.floor(h * 0.7); y += sampleStep) {
    const li = y * w * 4;
    const ri = (y * w + (w - 1)) * 4;
    samples.push([d[li], d[li + 1], d[li + 2]]);
    samples.push([d[ri], d[ri + 1], d[ri + 2]]);
  }

  const colorDist = (r: number, g: number, b: number, sr: number, sg: number, sb: number) =>
    Math.hypot(r - sr, g - sg, b - sb);

  const minSampleDist = (idx: number) => {
    const r = d[idx];
    const g = d[idx + 1];
    const b = d[idx + 2];
    let best = 999;
    for (let k = 0; k < samples.length; k++) {
      const s = samples[k];
      const dist = colorDist(r, g, b, s[0], s[1], s[2]);
      if (dist < best) best = dist;
    }
    return best;
  };

  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let qHead = 0;
  let qTail = 0;

  const THRESHOLD = 42;
  const SOFT_BAND = 22;

  const enqueue = (p: number) => {
    if (visited[p]) return;
    visited[p] = 1;
    if (minSampleDist(p * 4) <= THRESHOLD + SOFT_BAND) {
      queue[qTail++] = p;
    }
  };

  for (let x = 0; x < w; x++) {
    enqueue(x);
    enqueue((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    enqueue(y * w);
    enqueue(y * w + (w - 1));
  }

  while (qHead < qTail) {
    const p = queue[qHead++];
    const dist = minSampleDist(p * 4);
    if (dist <= THRESHOLD) {
      d[p * 4 + 3] = 0;
    } else {
      const alphaFactor = smoothstep(THRESHOLD, THRESHOLD + SOFT_BAND, dist);
      d[p * 4 + 3] = Math.round(d[p * 4 + 3] * alphaFactor);
    }

    const x = p % w;
    const y = (p - x) / w;
    if (x > 0 && !visited[p - 1]) {
      const np = p - 1;
      if (minSampleDist(np * 4) <= THRESHOLD + SOFT_BAND) {
        visited[np] = 1;
        queue[qTail++] = np;
      }
    }
    if (x + 1 < w && !visited[p + 1]) {
      const np = p + 1;
      if (minSampleDist(np * 4) <= THRESHOLD + SOFT_BAND) {
        visited[np] = 1;
        queue[qTail++] = np;
      }
    }
    if (y > 0 && !visited[p - w]) {
      const np = p - w;
      if (minSampleDist(np * 4) <= THRESHOLD + SOFT_BAND) {
        visited[np] = 1;
        queue[qTail++] = np;
      }
    }
    if (y + 1 < h && !visited[p + w]) {
      const np = p + w;
      if (minSampleDist(np * 4) <= THRESHOLD + SOFT_BAND) {
        visited[np] = 1;
        queue[qTail++] = np;
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return cropToSubject(srcCanvas);
}

/**
 * Automatically removes the background from any uploaded photo strictly in browser RAM
 * (no server upload, no DB/storage persistence). Uses Google MediaPipe Selfie Segmenter
 * with smooth alpha edge feathering and automatic subject cropping.
 */
export async function removePhotoBackground(img: HTMLImageElement): Promise<CutoutResult> {
  const workingCanvas = drawImageScaled(img);
  const w = workingCanvas.width;
  const h = workingCanvas.height;

  try {
    const segmenter = await getOrCreateSegmenter();
    const result = segmenter.segment(workingCanvas);

    let alphaSourceCanvas: HTMLCanvasElement | null = null;
    try {
      const labels = segmenter.getLabels?.() ?? [];
      const confMasks = result.confidenceMasks;
      if (confMasks && confMasks.length > 0) {
        // Choose foreground/person mask when multiple masks exist
        let targetIndex = 0;
        if (confMasks.length >= 2) {
          const personIdx = labels.findIndex((l) => !/background/i.test(l || ''));
          targetIndex = personIdx >= 0 ? personIdx : confMasks.length - 1;
        }
        const mpMask = confMasks[targetIndex];
        const mw = mpMask.width;
        const mh = mpMask.height;
        const raw = mpMask.getAsFloat32Array();
        const invert =
          confMasks.length === 1 ? shouldInvertMask(raw, mw, mh, labels) : false;

        // Render raw mask with crisp-yet-soft smoothstep ramp at native mask size
        const smallMask = document.createElement('canvas');
        smallMask.width = mw;
        smallMask.height = mh;
        const sctx = smallMask.getContext('2d');
        if (sctx) {
          const mImg = sctx.createImageData(mw, mh);
          const mData = mImg.data;
          for (let i = 0; i < mw * mh; i++) {
            const rawVal = invert ? 1 - raw[i] : raw[i];
            const feathered = smoothstep(0.26, 0.72, rawVal);
            const alphaByte = Math.round(feathered * 255);
            const o = i * 4;
            mData[o] = 255;
            mData[o + 1] = 255;
            mData[o + 2] = 255;
            mData[o + 3] = alphaByte;
          }
          sctx.putImageData(mImg, 0, 0);

          // Upscale smoothly with gentle blur to soften hair/shoulder contour
          alphaSourceCanvas = document.createElement('canvas');
          alphaSourceCanvas.width = w;
          alphaSourceCanvas.height = h;
          const actx = alphaSourceCanvas.getContext('2d');
          if (actx) {
            actx.imageSmoothingEnabled = true;
            actx.imageSmoothingQuality = 'high';
            actx.filter = 'blur(1.6px)';
            actx.drawImage(smallMask, 0, 0, w, h);
            actx.filter = 'none';
          }
        }
      }
    } finally {
      result.close?.();
    }

    if (alphaSourceCanvas) {
      const outCtx = workingCanvas.getContext('2d', { willReadFrequently: true });
      if (outCtx) {
        outCtx.globalCompositeOperation = 'destination-in';
        outCtx.drawImage(alphaSourceCanvas, 0, 0, w, h);
        outCtx.globalCompositeOperation = 'source-over';

        // Slight alpha contrast refinement removes faint semi-transparent background halos
        const imgData = outCtx.getImageData(0, 0, w, h);
        const px = imgData.data;
        for (let i = 0; i < px.length; i += 4) {
          const a = px[i + 3] / 255;
          if (a < 0.08) {
            px[i + 3] = 0;
          } else if (a > 0.92) {
            px[i + 3] = 255;
          } else {
            px[i + 3] = Math.round(smoothstep(0.08, 0.92, a) * 255);
          }
        }
        outCtx.putImageData(imgData, 0, 0);
      }

      const cropped = cropToSubject(workingCanvas);
      return {
        canvas: cropped,
        width: cropped.width,
        height: cropped.height,
        method: 'ai',
      };
    }
  } catch (err) {
    console.warn('AI background removal unavailable, using edge fallback:', err);
  }

  // Fallback when offline or CDN/WASM cannot be reached
  const fallbackCanvas = fallbackFloodFillCutout(workingCanvas);
  return {
    canvas: fallbackCanvas,
    width: fallbackCanvas.width,
    height: fallbackCanvas.height,
    method: 'fallback',
  };
}
