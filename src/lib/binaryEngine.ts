import type {
  CellData,
  CharacterMode,
  ColorThemeId,
  PortraitGrid,
  PortraitSettings,
  ThemePalette,
} from '../types/portrait';
import { THEME_PALETTES } from './themes';

// Ordered from lightest/sparse to heaviest/dense for ASCII mode
const ASCII_RAMP = ' .\'`^",:;Il!i><~+_-?][}{1)(|\\/*tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$';

const CHAR_CELL_ASPECT = 1.65; // cellHeight / cellWidth for monospace fonts
const BUCKET_COUNT = 24;

function hash2d(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

const BAYER_4X4 = [
  [0 / 16, 8 / 16, 2 / 16, 10 / 16],
  [12 / 16, 4 / 16, 14 / 16, 6 / 16],
  [3 / 16, 11 / 16, 1 / 16, 9 / 16],
  [15 / 16, 7 / 16, 13 / 16, 5 / 16],
];

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Process an HTMLImageElement into a proportion-accurate, edge-enhanced PortraitGrid
 * carrying both luminance and true RGB color pixels.
 */
export function buildPortraitGrid(
  img: HTMLImageElement,
  settings: Pick<PortraitSettings, 'density' | 'brightness' | 'contrast' | 'mode'>
): PortraitGrid {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const aspectRatio = srcW / Math.max(1, srcH);

  const cols = Math.max(40, Math.min(260, Math.round(settings.density)));
  // Square 1:1 grid for Drone LEDs; 1.65 cell aspect for monospace text
  const cellAspect = settings.mode === 'drone' ? 1.0 : CHAR_CELL_ASPECT;
  const rows = Math.max(24, Math.round(cols / aspectRatio / cellAspect));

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
    return { cols, rows, aspectRatio, mode: settings.mode, cells: [] };
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sampleSource, 0, 0, cols, rows);

  const { data } = ctx.getImageData(0, 0, cols, rows);
  const rawLum = new Float32Array(cols * rows);
  const rawR = new Float32Array(cols * rows);
  const rawG = new Float32Array(cols * rows);
  const rawB = new Float32Array(cols * rows);

  const brightnessOffset = settings.brightness / 100;
  const contrastFactor = settings.contrast;

  for (let i = 0; i < cols * rows; i++) {
    const idx = i * 4;
    const a = data[idx + 3] / 255;
    let r = (data[idx] / 255) * a;
    let g = (data[idx + 1] / 255) * a;
    let b = (data[idx + 2] / 255) * a;

    // Apply brightness & contrast uniformly per channel to keep natural hue
    r = Math.max(0, Math.min(1, (r - 0.5) * contrastFactor + 0.5 + brightnessOffset));
    g = Math.max(0, Math.min(1, (g - 0.5) * contrastFactor + 0.5 + brightnessOffset));
    b = Math.max(0, Math.min(1, (b - 0.5) * contrastFactor + 0.5 + brightnessOffset));

    let l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    l = Math.pow(Math.max(0, Math.min(1, l)), 0.92);

    // Subtle LED vibrance lift so colored pixels pop cleanly against #000000
    const satBoost = 1.18;
    const adjR = Math.max(0, Math.min(1, l + (r - l) * satBoost));
    const adjG = Math.max(0, Math.min(1, l + (g - l) * satBoost));
    const adjB = Math.max(0, Math.min(1, l + (b - l) * satBoost));

    rawLum[i] = l;
    rawR[i] = adjR;
    rawG[i] = adjG;
    rawB[i] = adjB;
  }

  const cells: CellData[] = new Array(cols * rows);
  const centerX = cols * 0.5;
  const centerY = rows * 0.45;
  const maxDist = Math.hypot(centerX, centerY) || 1;

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      const c = rawLum[i];

      const left = rawLum[y * cols + Math.max(0, x - 1)];
      const right = rawLum[y * cols + Math.min(cols - 1, x + 1)];
      const up = rawLum[Math.max(0, y - 1) * cols + x];
      const down = rawLum[Math.min(rows - 1, y + 1) * cols + x];
      const avgNeighbor = (left + right + up + down) * 0.25;
      const highPass = c - avgNeighbor;
      const edgeMag = Math.min(1, Math.hypot(right - left, down - up) * 1.6);

      let enhanced = c + highPass * 0.4 + edgeMag * 0.04 * (c > 0.03 ? 1 : 0);
      enhanced = Math.max(0, Math.min(1, enhanced));

      if (enhanced < 0.035) {
        enhanced = 0;
      }

      // Scale RGB subtly by local edge/unsharp ratio for crisp facial definition in color mode
      const lumScale = c > 0.001 ? Math.min(1.35, enhanced / c) : 0;
      const rByte = enhanced === 0 ? 0 : clampByte(rawR[i] * lumScale * 255);
      const gByte = enhanced === 0 ? 0 : clampByte(rawG[i] * lumScale * 255);
      const bByte = enhanced === 0 ? 0 : clampByte(rawB[i] * lumScale * 255);

      const { baseChar, altChar } = pickGlyphs(enhanced, x, y, settings.mode, edgeMag);
      const bucket =
        enhanced === 0
          ? 0
          : Math.min(BUCKET_COUNT - 1, Math.max(1, Math.floor(enhanced * (BUCKET_COUNT - 1))));

      const weight: CellData['weight'] =
        enhanced > 0.78 ? 700 : enhanced > 0.52 ? 600 : enhanced > 0.24 ? 400 : 300;

      const distNorm = Math.hypot(x - centerX, y - centerY) / maxDist;
      const rowNorm = y / Math.max(1, rows - 1);
      const jitter = hash2d(x, y) * 0.18;
      const lumLead = (1 - enhanced) * 0.14;
      const phase = Math.max(0, Math.min(0.98, distNorm * 0.35 + rowNorm * 0.35 + lumLead + jitter));

      cells[i] = {
        lum: enhanced,
        r: rByte,
        g: gByte,
        b: bByte,
        baseChar,
        altChar,
        weight,
        phase,
        bucket,
      };
    }
  }

  return { cols, rows, aspectRatio, mode: settings.mode, cells };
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

  if (mode === 'drone') {
    return { baseChar: '•', altChar: '◦' };
  }

  if (mode === 'binary') {
    const bayer = BAYER_4X4[y & 3][x & 3];
    const h = hash2d(x * 1.7, y * 2.3);
    const threshold = 0.48 + (bayer - 0.5) * 0.28 - edgeMag * 0.12 + (lum - 0.5) * 0.16;
    const isZero = h < threshold;
    return {
      baseChar: isZero ? '0' : '1',
      altChar: isZero ? '1' : '0',
    };
  }

  const idx = Math.min(
    ASCII_RAMP.length - 1,
    Math.max(1, Math.floor(lum * (ASCII_RAMP.length - 1)))
  );
  const altIdx = Math.min(
    ASCII_RAMP.length - 1,
    Math.max(1, idx + ((x + y) % 2 === 0 ? -1 : 1))
  );
  return {
    baseChar: ASCII_RAMP[idx],
    altChar: ASCII_RAMP[altIdx],
  };
}

export function getBucketColor(bucket: number, theme: ThemePalette): string {
  if (bucket <= 0) return 'rgba(0,0,0,0)';
  const t = bucket / (BUCKET_COUNT - 1);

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

  const alpha = t < 0.18 ? 0.25 + (t / 0.18) * 0.55 : 0.8 + t * 0.2;
  return `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
}

export function getCellRgb(cell: CellData, theme: ThemePalette): [number, number, number] {
  if (theme.id === 'color') {
    return [cell.r, cell.g, cell.b];
  }
  const t = cell.bucket / (BUCKET_COUNT - 1);
  if (t < 0.55) {
    const k = t / 0.55;
    return [
      Math.round(theme.shadowRgb[0] + (theme.primaryRgb[0] - theme.shadowRgb[0]) * k),
      Math.round(theme.shadowRgb[1] + (theme.primaryRgb[1] - theme.shadowRgb[1]) * k),
      Math.round(theme.shadowRgb[2] + (theme.primaryRgb[2] - theme.shadowRgb[2]) * k),
    ];
  }
  const k = (t - 0.55) / 0.45;
  return [
    Math.round(theme.primaryRgb[0] + (theme.highlightRgb[0] - theme.primaryRgb[0]) * k),
    Math.round(theme.primaryRgb[1] + (theme.highlightRgb[1] - theme.primaryRgb[1]) * k),
    Math.round(theme.primaryRgb[2] + (theme.highlightRgb[2] - theme.primaryRgb[2]) * k),
  ];
}

export function getCellFillCss(cell: CellData, theme: ThemePalette, alphaScale = 1): string {
  if (cell.bucket <= 0) return 'rgba(0,0,0,0)';
  if (theme.id !== 'color' && alphaScale === 1) {
    return getBucketColor(cell.bucket, theme);
  }
  const [r, g, b] = getCellRgb(cell, theme);
  const t = cell.bucket / (BUCKET_COUNT - 1);
  const baseAlpha = t < 0.18 ? 0.28 + (t / 0.18) * 0.55 : 0.82 + t * 0.18;
  const alpha = Math.max(0, Math.min(1, baseAlpha * alphaScale));
  return `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
}

/**
 * Render the complete static portrait (Drone LEDs or Binary/ASCII glyphs) onto a canvas.
 */
export function renderStaticPortraitToCanvas(
  canvas: HTMLCanvasElement,
  grid: PortraitGrid,
  themeId: ColorThemeId,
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

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, logicalWidth, logicalHeight);

  const { cols, rows, cells, mode } = grid;
  if (!cols || !rows || cells.length === 0) {
    ctx.restore();
    return;
  }

  const theme = THEME_PALETTES[themeId];
  const cellW = logicalWidth / cols;
  const cellH = logicalHeight / rows;

  if (mode === 'drone') {
    // Pass 1: Soft outer LED halo for each active aerial drone
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      if (cell.bucket === 0) continue;
      const x = i % cols;
      const y = (i / cols) | 0;
      const cx = (x + 0.5) * cellW;
      const cy = (y + 0.5) * cellH;
      const [r, g, b] = getCellRgb(cell, theme);
      const coreR = Math.max(0.9, cellW * (0.21 + cell.lum * 0.22));
      const haloR = coreR * 2.1;

      ctx.fillStyle = `rgba(${r},${g},${b},${(0.14 + cell.lum * 0.18).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(cx, cy, haloR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Pass 2: Crisp glowing LED core + specular hot center for brightest drones
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      if (cell.bucket === 0) continue;
      const x = i % cols;
      const y = (i / cols) | 0;
      const cx = (x + 0.5) * cellW;
      const cy = (y + 0.5) * cellH;
      const [r, g, b] = getCellRgb(cell, theme);
      const coreR = Math.max(0.85, cellW * (0.2 + cell.lum * 0.21));

      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
      ctx.fill();

      if (cell.lum > 0.68) {
        ctx.fillStyle = `rgba(255,255,255,${((cell.lum - 0.68) * 1.4).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(cx, cy, coreR * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else {
    const fontSize = Math.max(4.5, cellH * 1.06);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (themeId === 'color') {
      // Batch by quantized 5-bit color + weight so true-color binary/ASCII renders fast
      const groups = new Map<string, { css: string; weight: number; indices: number[] }>();
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        if (cell.bucket === 0 || cell.baseChar === ' ') continue;
        const qr = cell.r & 0xf0;
        const qg = cell.g & 0xf0;
        const qb = cell.b & 0xf0;
        const key = `${qr}_${qg}_${qb}_${cell.weight}`;
        let group = groups.get(key);
        if (!group) {
          group = {
            css: getCellFillCss(cell, theme),
            weight: cell.weight,
            indices: [],
          };
          groups.set(key, group);
        }
        group.indices.push(i);
      }

      let currentWeight = -1;
      for (const group of groups.values()) {
        if (group.weight !== currentWeight) {
          currentWeight = group.weight;
          ctx.font = `${currentWeight} ${fontSize.toFixed(2)}px "JetBrains Mono", monospace`;
        }
        ctx.fillStyle = group.css;
        for (let k = 0; k < group.indices.length; k++) {
          const idx = group.indices[k];
          const x = idx % cols;
          const y = (idx / cols) | 0;
          ctx.fillText(cells[idx].baseChar, (x + 0.5) * cellW, (y + 0.5) * cellH);
        }
      }
    } else {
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
    }
  }

  // Optional subtle phosphor / night-sky bloom pass
  if (crtEffects) {
    const glowCanvas = document.createElement('canvas');
    glowCanvas.width = Math.max(64, Math.round(logicalWidth * 0.25));
    glowCanvas.height = Math.max(64, Math.round(logicalHeight * 0.25));
    const gCtx = glowCanvas.getContext('2d');
    if (gCtx) {
      gCtx.filter = mode === 'drone' ? 'blur(8px)' : 'blur(6px)';
      gCtx.drawImage(canvas, 0, 0, glowCanvas.width, glowCanvas.height);

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = mode === 'drone' ? 0.38 : 0.26;
      ctx.drawImage(glowCanvas, 0, 0, logicalWidth, logicalHeight);
      ctx.restore();
    }
  }

  ctx.restore();
}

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

  if (settings.crtEffects && settings.mode !== 'drone') {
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
  link.download = `${settings.mode}-portrait-${Date.now()}.png`;
  link.href = outCanvas.toDataURL('image/png');
  link.click();
}
