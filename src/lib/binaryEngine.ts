import type { CellData, CharacterMode, PortraitGrid, PortraitSettings, ThemePalette } from '../types/portrait';
import { THEME_PALETTES } from './themes';

// Ordered from lightest/sparse to heaviest/dense for ASCII mode
const ASCII_RAMP = ' .\'`^",:;Il!i><~+_-?][}{1)(|\\/*tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$';

// Monospace character height-to-width ratio in JetBrains Mono
const CHAR_CELL_ASPECT = 1.65; // cellHeight / cellWidth
const BUCKET_COUNT = 24;

// Deterministic pseudo-random hash in [0, 1)
function hash2d(x: number, y: number): number {
  let n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

// 4x4 Bayer matrix normalized to [0, 1) for crisp organic binary dithering
const BAYER_4X4 = [
  [0 / 16, 8 / 16, 2 / 16, 10 / 16],
  [12 / 16, 4 / 16, 14 / 16, 6 / 16],
  [3 / 16, 11 / 16, 1 / 16, 9 / 16],
  [15 / 16, 7 / 16, 13 / 16, 5 / 16],
];

/**
 * Load an HTMLImageElement from URL or File/Blob cleanly.
 */
export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

/**
 * Process an HTMLImageElement into a proportion-accurate, edge-enhanced PortraitGrid.
 * Safe for high-resolution photos by pre-scaling down through a staged canvas.
 */
export function buildPortraitGrid(
  img: HTMLImageElement,
  settings: Pick<PortraitSettings, 'density' | 'brightness' | 'contrast' | 'mode'>
): PortraitGrid {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const aspectRatio = srcW / Math.max(1, srcH);

  const cols = Math.max(40, Math.min(260, Math.round(settings.density)));
  // Divide by CHAR_CELL_ASPECT so non-square monospace glyphs preserve natural facial proportions
  const rows = Math.max(24, Math.round(cols / aspectRatio / CHAR_CELL_ASPECT));

  // Pre-downsample large images in two steps if huge (>1800px) to avoid aliasing artifacts
  let sampleSource: CanvasImageSource = img;
  if (srcW > 1400 || srcH > 1400) {
    const preScale = Math.min(1000 / srcW, 1000 / srcH);
    const preCanvas = document.createElement('canvas');
    preCanvas.width = Math.max(cols * 2, Math.round(srcW * preScale));
    preCanvas.height = Math.max(rows * 2, Math.round(srcH * preScale));
    const preCtx = preCanvas.getContext('2d');
    if (preCtx) {
      preCtx.imageSmoothingEnabled = true;
      preCtx.imageSmoothingQuality = 'high';
      preCtx.drawImage(img, 0, 0, preCanvas.width, preCanvas.height);
      sampleSource = preCanvas;
    }
  }

  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = cols;
  sampleCanvas.height = rows;
  const ctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return { cols, rows, aspectRatio, cells: [] };
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sampleSource, 0, 0, cols, rows);

  const { data } = ctx.getImageData(0, 0, cols, rows);
  const rawLum = new Float32Array(cols * rows);

  // Step 1: Extract perceptual luminance + apply brightness/contrast
  const brightnessOffset = settings.brightness / 100; // -0.5..0.5
  const contrastFactor = settings.contrast;

  for (let i = 0; i < cols * rows; i++) {
    const idx = i * 4;
    const r = data[idx] / 255;
    const g = data[idx + 1] / 255;
    const b = data[idx + 2] / 255;
    const a = data[idx + 3] / 255;

    // Rec. 709 luminance
    let l = (0.2126 * r + 0.7152 * g + 0.0722 * b) * a;

    // Apply brightness & contrast around midpoint
    l = (l - 0.5) * contrastFactor + 0.5 + brightnessOffset;
    // Slight gamma curve to preserve delicate shadow hair/eye detail without washing black background
    l = Math.max(0, Math.min(1, l));
    l = Math.pow(l, 0.92);
    rawLum[i] = l;
  }

  // Step 2: Subtle local unsharp / edge enhancement so eyelashes, nose, lips & hair stay sharp
  const cells: CellData[] = new Array(cols * rows);
  const centerX = cols * 0.5;
  const centerY = rows * 0.45;
  const maxDist = Math.hypot(centerX, centerY) || 1;

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      const c = rawLum[i];

      // 4-neighbor average for subtle unsharp mask + gradient magnitude
      const left = rawLum[y * cols + Math.max(0, x - 1)];
      const right = rawLum[y * cols + Math.min(cols - 1, x + 1)];
      const up = rawLum[Math.max(0, y - 1) * cols + x];
      const down = rawLum[Math.min(rows - 1, y + 1) * cols + x];
      const avgNeighbor = (left + right + up + down) * 0.25;
      const highPass = c - avgNeighbor;
      const edgeMag = Math.min(1, Math.hypot(right - left, down - up) * 1.6);

      // Boost local crispness gently while preserving pure black background
      let enhanced = c + highPass * 0.42 + edgeMag * 0.04 * (c > 0.03 ? 1 : 0);
      enhanced = Math.max(0, Math.min(1, enhanced));

      // Hard noise floor so deep black background stays pure #000000
      if (enhanced < 0.035) {
        enhanced = 0;
      }

      const { baseChar, altChar } = pickGlyphs(enhanced, x, y, settings.mode, edgeMag);
      const bucket = enhanced === 0 ? 0 : Math.min(BUCKET_COUNT - 1, Math.max(1, Math.floor(enhanced * (BUCKET_COUNT - 1))));

      const weight: CellData['weight'] =
        enhanced > 0.78 ? 700 : enhanced > 0.52 ? 600 : enhanced > 0.24 ? 400 : 300;

      // Reveal phase: combines radial center-out + gentle top-to-bottom + micro jitter
      const distNorm = Math.hypot(x - centerX, y - centerY) / maxDist;
      const rowNorm = y / Math.max(1, rows - 1);
      const jitter = hash2d(x, y) * 0.18;
      // Brighter facial features materialize slightly ahead of dim shadows for dramatic reveal
      const lumLead = (1 - enhanced) * 0.14;
      const phase = Math.max(0, Math.min(0.98, distNorm * 0.35 + rowNorm * 0.35 + lumLead + jitter));

      cells[i] = {
        lum: enhanced,
        baseChar,
        altChar,
        weight,
        phase,
        bucket,
      };
    }
  }

  return { cols, rows, aspectRatio, cells };
}

function pickGlyphs(
  lum: number,
  x: number,
  y: number,
  mode: CharacterMode,
  edgeMag: number
): { baseChar: string; altChar: string } {
  if (lum <= 0) {
    return { baseChar: ' ', altChar: ' ' };
  }

  if (mode === 'binary') {
    // Use Bayer + subtle coordinate hash so binary texture looks rich and authentic,
    // favoring '0' (fuller round loop) on smooth highlights and '1' on edges/mid-tones
    const bayer = BAYER_4X4[y & 3][x & 3];
    const h = hash2d(x * 1.7, y * 2.3);
    const threshold = 0.48 + (bayer - 0.5) * 0.28 - edgeMag * 0.12 + (lum - 0.5) * 0.16;
    const isZero = h < threshold;
    return {
      baseChar: isZero ? '0' : '1',
      altChar: isZero ? '1' : '0',
    };
  }

  // Classic detailed ASCII mode
  const idx = Math.min(
    ASCII_RAMP.length - 1,
    Math.max(1, Math.floor(lum * (ASCII_RAMP.length - 1)))
  );
  const altIdx = Math.min(ASCII_RAMP.length - 1, Math.max(1, idx + ((x + y) % 2 === 0 ? -1 : 1)));
  return {
    baseChar: ASCII_RAMP[idx],
    altChar: ASCII_RAMP[altIdx],
  };
}

/**
 * Compute fill color CSS string for a given quantized bucket and theme.
 */
export function getBucketColor(bucket: number, theme: ThemePalette): string {
  if (bucket <= 0) return 'rgba(0,0,0,0)';
  const t = bucket / (BUCKET_COUNT - 1); // 0..1

  let r: number;
  let g: number;
  let b: number;

  if (t < 0.55) {
    const k = t / 0.55;
    r = Math.round(theme.shadowRgb[0] + (theme.primaryRgb[0] - theme.shadowRgb[0]) * k);
    g = Math.round(theme.shadowRgb[1] + (theme.primaryRgb[1] - theme.shadowRgb[1]) * k);
    b = Math.round(theme.shadowRgb[2] + (theme.primaryRgb[2] - theme.shadowRgb[2]) * k);
  } else {
    const k = (t - 0.55) / 0.45;
    r = Math.round(theme.primaryRgb[0] + (theme.highlightRgb[0] - theme.primaryRgb[0]) * k);
    g = Math.round(theme.primaryRgb[1] + (theme.highlightRgb[1] - theme.primaryRgb[1]) * k);
    b = Math.round(theme.primaryRgb[2] + (theme.highlightRgb[2] - theme.primaryRgb[2]) * k);
  }

  // Smooth alpha fade at very low brightness so shadow transitions blend into #000000
  const alpha = t < 0.18 ? 0.25 + (t / 0.18) * 0.55 : 0.8 + t * 0.2;
  return `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
}

/**
 * Render the complete static portrait onto a target 2D canvas, grouped by tonal bucket
 * for maximum performance and crisp typography.
 */
export function renderStaticPortraitToCanvas(
  canvas: HTMLCanvasElement,
  grid: PortraitGrid,
  themeId: PortraitSettings['theme'],
  crtEffects: boolean,
  logicalWidth: number,
  logicalHeight: number,
  dpr = 1
): void {
  canvas.width = Math.round(logicalWidth * dpr);
  canvas.height = Math.round(logicalHeight * dpr);

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.scale(dpr, dpr);

  // Pure black background
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, logicalWidth, logicalHeight);

  const { cols, rows, cells } = grid;
  if (!cols || !rows || cells.length === 0) {
    ctx.restore();
    return;
  }

  const theme = THEME_PALETTES[themeId];
  const cellW = logicalWidth / cols;
  const cellH = logicalHeight / rows;
  // Slightly oversized font so binary characters knit tightly into a cohesive photograph
  const fontSize = Math.max(4.5, cellH * 1.06);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Group cells by (bucket, weight) to minimize ctx.font & ctx.fillStyle state switches
  const bucketGroups = new Map<string, { bucket: number; weight: number; indices: number[] }>();

  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    if (cell.bucket === 0 || cell.baseChar === ' ') continue;
    const key = `${cell.bucket}_${cell.weight}`;
    let group = bucketGroups.get(key);
    if (!group) {
      group = { bucket: cell.bucket, weight: cell.weight, indices: [] };
      bucketGroups.set(key, group);
    }
    group.indices.push(i);
  }

  let currentWeight = -1;
  for (const group of bucketGroups.values()) {
    if (group.weight !== currentWeight) {
      currentWeight = group.weight;
      ctx.font = `${currentWeight} ${fontSize.toFixed(2)}px "JetBrains Mono", monospace`;
    }
    ctx.fillStyle = getBucketColor(group.bucket, theme);

    for (let k = 0; k < group.indices.length; k++) {
      const idx = group.indices[k];
      const x = idx % cols;
      const y = (idx / cols) | 0;
      ctx.fillText(cells[idx].baseChar, (x + 0.5) * cellW, (y + 0.5) * cellH);
    }
  }

  // Optional subtle CRT phosphor bloom pass (downsampled offscreen blur composited with screen/lighter)
  if (crtEffects) {
    const glowCanvas = document.createElement('canvas');
    glowCanvas.width = Math.max(64, Math.round(logicalWidth * 0.25));
    glowCanvas.height = Math.max(64, Math.round(logicalHeight * 0.25));
    const gCtx = glowCanvas.getContext('2d');
    if (gCtx) {
      gCtx.filter = 'blur(6px)';
      gCtx.drawImage(canvas, 0, 0, glowCanvas.width, glowCanvas.height);

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.24;
      ctx.drawImage(glowCanvas, 0, 0, logicalWidth, logicalHeight);
      ctx.restore();
    }
  }

  ctx.restore();
}

/**
 * Compute optimal display dimensions for a portrait grid inside a bounding box.
 */
export function computeCanvasBox(
  aspectRatio: number,
  maxWidth: number,
  maxHeight: number
): { width: number; height: number } {
  const safeRatio = Math.max(0.3, Math.min(3, aspectRatio || 1));
  let width = maxWidth;
  let height = width / safeRatio;

  if (height > maxHeight) {
    height = maxHeight;
    width = height * safeRatio;
  }

  return {
    width: Math.max(240, Math.round(width)),
    height: Math.max(200, Math.round(height)),
  };
}

/**
 * Export high-resolution PNG artwork (with optional romantic caption footer).
 */
export function exportPortraitPng(
  grid: PortraitGrid,
  settings: PortraitSettings,
  romanticCaption?: string
): void {
  const exportWidth = 2000;
  const portraitHeight = Math.round(exportWidth / Math.max(0.3, grid.aspectRatio));
  const footerHeight = romanticCaption && romanticCaption.trim() ? 180 : 0;
  const totalHeight = portraitHeight + footerHeight;

  const portraitCanvas = document.createElement('canvas');
  renderStaticPortraitToCanvas(
    portraitCanvas,
    grid,
    settings.theme,
    settings.crtEffects,
    exportWidth,
    portraitHeight,
    1
  );

  const outCanvas = document.createElement('canvas');
  outCanvas.width = exportWidth;
  outCanvas.height = totalHeight;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, exportWidth, totalHeight);
  ctx.drawImage(portraitCanvas, 0, 0);

  // Subtle CRT scanlines on export if enabled
  if (settings.crtEffects) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
    for (let y = 0; y < portraitHeight; y += 4) {
      ctx.fillRect(0, y, exportWidth, 1.5);
    }
  }

  if (footerHeight > 0 && romanticCaption) {
    const theme = THEME_PALETTES[settings.theme];
    ctx.save();
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(exportWidth * 0.25, portraitHeight + 24, exportWidth * 0.5, 1);

    ctx.font = 'italic 500 46px "Cormorant Garamond", Georgia, serif';
    ctx.fillStyle = theme.accentHex;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(romanticCaption.trim(), exportWidth / 2, portraitHeight + 102, exportWidth - 160);
    ctx.restore();
  }

  const link = document.createElement('a');
  link.download = `binary-portrait-${Date.now()}.png`;
  link.href = outCanvas.toDataURL('image/png');
  link.click();
}
