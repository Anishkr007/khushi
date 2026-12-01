import { useEffect, useRef, useState } from 'react';
import type { PortraitGrid, PortraitSettings } from '../types/portrait';
import {
  computeCanvasBox,
  getBucketColor,
  renderStaticPortraitToCanvas,
} from '../lib/binaryEngine';
import { THEME_PALETTES } from '../lib/themes';

interface BinaryPortraitCanvasProps {
  grid: PortraitGrid | null;
  settings: PortraitSettings;
  revealKey: number; // Increment to replay the gradual binary reveal
  isFullscreen: boolean;
  onRevealComplete: () => void;
  onFileDrop: (file: File) => void;
}

function colHash(x: number): number {
  const n = Math.sin(x * 78.233 + 19.13) * 43758.5453;
  return n - Math.floor(n);
}

export function BinaryPortraitCanvas({
  grid,
  settings,
  revealKey,
  isFullscreen,
  onRevealComplete,
  onFileDrop,
}: BinaryPortraitCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const revealCompletedRef = useRef(false);
  const onRevealCompleteRef = useRef(onRevealComplete);
  onRevealCompleteRef.current = onRevealComplete;

  const [boxSize, setBoxSize] = useState<{ width: number; height: number }>({
    width: 640,
    height: 800,
  });
  const [isDragOver, setIsDragOver] = useState(false);
  const lastRevealKeyRef = useRef<number>(revealKey);

  // Responsive container measurement
  useEffect(() => {
    const updateSize = () => {
      const container = containerRef.current;
      if (!container || !grid) return;

      const rect = container.getBoundingClientRect();
      const maxW = Math.max(260, rect.width - (isFullscreen ? 24 : 16));
      const maxH = isFullscreen
        ? Math.max(300, window.innerHeight - 48)
        : Math.max(340, Math.min(window.innerHeight * 0.72, 760));

      setBoxSize(computeCanvasBox(grid.aspectRatio, maxW, maxH));
    };

    updateSize();
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, [grid, isFullscreen]);

  // Build cached offscreen static portrait whenever grid, theme, CRT glow, or size changes
  useEffect(() => {
    if (!grid) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (!baseCanvasRef.current) {
      baseCanvasRef.current = document.createElement('canvas');
    }
    renderStaticPortraitToCanvas(
      baseCanvasRef.current,
      grid,
      settings.theme,
      settings.crtEffects,
      boxSize.width,
      boxSize.height,
      dpr
    );
  }, [grid, settings.theme, settings.crtEffects, boxSize]);

  // Reset reveal completion state only when revealKey increments
  useEffect(() => {
    if (lastRevealKeyRef.current !== revealKey) {
      revealCompletedRef.current = false;
    }
  }, [revealKey]);

  // Main 60fps animation loop: handles cinematic arrival reveal + subtle CRT character flicker
  useEffect(() => {
    const canvas = canvasRef.current;
    const baseCanvas = baseCanvasRef.current;
    if (!canvas || !baseCanvas || !grid) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const { width, height } = boxSize;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);

    const { cols, rows, cells } = grid;
    const cellW = width / cols;
    const cellH = height / rows;
    const fontSize = Math.max(4.5, cellH * 1.06);
    const theme = THEME_PALETTES[settings.theme];
    const effect = settings.revealEffect;

    // Precompute per-column parameters for Matrix Rain Cascade
    const colStart = new Float32Array(cols);
    const colSpeed = new Float32Array(cols);
    for (let x = 0; x < cols; x++) {
      // Staggered organic wave + deterministic jitter
      const wave = (Math.sin(x * 0.14) * 0.5 + 0.5) * 0.12;
      colStart[x] = wave + colHash(x) * 0.22;
      colSpeed[x] = 0.9 + colHash(x + 97) * 0.35;
    }

    // Precompute radial distance for Radial Bloom
    const centerX = cols * 0.46;
    const centerY = rows * 0.4;
    const maxDist = Math.hypot(Math.max(centerX, cols - centerX), Math.max(centerY, rows - centerY)) || 1;

    // Collect indices of non-empty cells for fast flickering & scrambling
    const activeIndices: number[] = [];
    for (let i = 0; i < cells.length; i++) {
      if (cells[i].bucket > 0 && cells[i].baseChar !== ' ') {
        activeIndices.push(i);
      }
    }

    const flickerMap = new Map<number, { ttl: number; flip: boolean; bright: boolean }>();

    // Offscreen incremental reveal buffer
    const revealBuffer = document.createElement('canvas');
    revealBuffer.width = canvas.width;
    revealBuffer.height = canvas.height;
    const rCtx = revealBuffer.getContext('2d');
    if (rCtx) {
      rCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      rCtx.fillStyle = '#000000';
      rCtx.fillRect(0, 0, width, height);
      rCtx.textAlign = 'center';
      rCtx.textBaseline = 'middle';
    }

    const drawnMask = new Uint8Array(cells.length);
    const shouldReplay = lastRevealKeyRef.current !== revealKey || !revealCompletedRef.current;
    lastRevealKeyRef.current = revealKey;

    const instant = settings.animationSpeed <= 0 || !shouldReplay;
    let progress = instant ? 1 : 0;
    let lockFlash = 0;
    let lastTime = performance.now();
    let rafId = 0;

    if (instant && !revealCompletedRef.current) {
      revealCompletedRef.current = true;
      onRevealCompleteRef.current();
    }

    const renderFrame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      // Advance reveal progress (~3.0 seconds at 1x speed)
      if (progress < 1) {
        const speedMult = Math.max(0.25, settings.animationSpeed);
        progress = Math.min(1, progress + dt * 0.34 * speedMult);

        if (rCtx) {
          let lastWeight = -1;
          for (let i = 0; i < cells.length; i++) {
            if (drawnMask[i]) continue;
            const cell = cells[i];
            const x = i % cols;
            const y = (i / cols) | 0;

            let unlocked = false;
            if (effect === 'matrix') {
              const localT = Math.max(0, (progress - colStart[x]) / 0.66);
              const headRow = localT * (rows + 8) * colSpeed[x];
              unlocked = y <= headRow;
            } else if (effect === 'scanline') {
              const beamRow = progress * (rows + 2);
              unlocked = y <= beamRow;
            } else if (effect === 'radial') {
              const distNorm = Math.hypot(x - centerX, y - centerY) / maxDist;
              unlocked = distNorm <= progress * 1.05;
            } else {
              // quantum
              unlocked = cell.phase <= progress;
            }

            if (unlocked) {
              drawnMask[i] = 1;
              if (cell.bucket > 0 && cell.baseChar !== ' ') {
                if (cell.weight !== lastWeight) {
                  lastWeight = cell.weight;
                  rCtx.font = `${cell.weight} ${fontSize.toFixed(2)}px "JetBrains Mono", monospace`;
                }
                rCtx.fillStyle = getBucketColor(cell.bucket, theme);
                rCtx.fillText(cell.baseChar, (x + 0.5) * cellW, (y + 0.5) * cellH);
              }
            }
          }
        }

        if (progress >= 1 && !revealCompletedRef.current) {
          revealCompletedRef.current = true;
          lockFlash = 0.32;
          onRevealCompleteRef.current();
        }
      } else if (lockFlash > 0) {
        lockFlash = Math.max(0, lockFlash - dt * 0.55);
      }

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (progress < 1) {
        ctx.drawImage(revealBuffer, 0, 0);
      } else {
        ctx.drawImage(baseCanvas, 0, 0);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // Render dynamic arrival effect overlays during reveal
      if (progress < 1) {
        if (effect === 'matrix') {
          const trailLen = 11;
          ctx.font = `600 ${fontSize.toFixed(2)}px "JetBrains Mono", monospace`;

          for (let x = 0; x < cols; x++) {
            const localT = (progress - colStart[x]) / 0.66;
            if (localT <= 0) continue;
            const headRow = localT * (rows + 8) * colSpeed[x];
            if (headRow > rows + trailLen) continue;

            // Draw glowing falling matrix rain tail behind/at the stream head
            const headInt = Math.floor(headRow);
            for (let t = 0; t < trailLen; t++) {
              const ry = headInt - t;
              if (ry < 0 || ry >= rows) continue;
              const fade = 1 - t / trailLen;
              const px = (x + 0.5) * cellW;
              const py = (ry + 0.5) * cellH;

              if (t === 0) {
                ctx.fillStyle = `rgba(${theme.highlightRgb.join(',')}, 0.96)`;
              } else {
                ctx.fillStyle = `rgba(${theme.primaryRgb.join(',')}, ${(fade * 0.65).toFixed(2)})`;
              }
              const glyph =
                settings.mode === 'binary'
                  ? Math.random() > 0.5
                    ? '1'
                    : '0'
                  : cells[ry * cols + x]?.altChar || '1';
              ctx.fillText(glyph, px, py);
            }
          }
        } else if (effect === 'scanline') {
          const beamRow = progress * (rows + 2);
          const beamY = beamRow * cellH;

          // Subtle luminous horizontal laser beam
          const grad = ctx.createLinearGradient(0, beamY - cellH * 3, 0, beamY + cellH * 1.5);
          grad.addColorStop(0, 'rgba(0,0,0,0)');
          grad.addColorStop(0.7, `rgba(${theme.primaryRgb.join(',')}, 0.28)`);
          grad.addColorStop(0.92, `rgba(${theme.highlightRgb.join(',')}, 0.85)`);
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = grad;
          ctx.fillRect(0, beamY - cellH * 3, width, cellH * 4.5);

          // Pre-decode scramble band ahead of scanline
          ctx.font = `400 ${fontSize.toFixed(2)}px "JetBrains Mono", monospace`;
          const startR = Math.max(0, Math.floor(beamRow));
          const endR = Math.min(rows - 1, startR + 5);
          for (let ry = startR; ry <= endR; ry++) {
            const alpha = (1 - (ry - startR) / 6) * 0.32;
            ctx.fillStyle = `rgba(${theme.primaryRgb.join(',')}, ${alpha.toFixed(2)})`;
            for (let x = 0; x < cols; x += 2) {
              const c = cells[ry * cols + x];
              if (c && c.bucket > 0) {
                ctx.fillText(Math.random() > 0.5 ? '0' : '1', (x + 0.5) * cellW, (ry + 0.5) * cellH);
              }
            }
          }
        } else if (effect === 'radial') {
          const curR = progress * 1.05;
          const ringWidth = 0.06;
          ctx.font = `600 ${fontSize.toFixed(2)}px "JetBrains Mono", monospace`;
          ctx.fillStyle = `rgba(${theme.highlightRgb.join(',')}, 0.9)`;
          for (let i = 0; i < activeIndices.length; i += 2) {
            const idx = activeIndices[i];
            const x = idx % cols;
            const y = (idx / cols) | 0;
            const distNorm = Math.hypot(x - centerX, y - centerY) / maxDist;
            if (distNorm <= curR && distNorm >= curR - ringWidth) {
              ctx.fillText(
                Math.random() > 0.5 ? cells[idx].altChar : cells[idx].baseChar,
                (x + 0.5) * cellW,
                (y + 0.5) * cellH
              );
            }
          }
        } else {
          // quantum bit-scramble pre-lock shimmer
          ctx.font = `500 ${fontSize.toFixed(2)}px "JetBrains Mono", monospace`;
          for (let i = 0; i < activeIndices.length; i += 3) {
            const idx = activeIndices[i];
            const cell = cells[idx];
            const x = idx % cols;
            const y = (idx / cols) | 0;
            if (cell.phase > progress && cell.phase < progress + 0.24) {
              ctx.fillStyle = `rgba(${theme.primaryRgb.join(',')}, 0.28)`;
              ctx.fillText(Math.random() > 0.5 ? '1' : '0', (x + 0.5) * cellW, (y + 0.5) * cellH);
            } else if (cell.phase <= progress && cell.phase >= progress - 0.045) {
              ctx.fillStyle = `rgba(${theme.highlightRgb.join(',')}, 0.95)`;
              ctx.fillText(cell.baseChar, (x + 0.5) * cellW, (y + 0.5) * cellH);
            }
          }
        }
      }

      // Soft completion phosphor lock flash
      if (lockFlash > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = `rgba(${theme.highlightRgb.join(',')}, ${(lockFlash * 0.22).toFixed(3)})`;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }

      // Subtle random character flickering & blinking after/during reveal
      if (settings.flickerIntensity > 0 && settings.animationSpeed > 0 && activeIndices.length > 0) {
        const spawnCount = Math.max(
          2,
          Math.round(activeIndices.length * 0.0022 * settings.flickerIntensity * settings.animationSpeed)
        );

        for (let s = 0; s < spawnCount; s++) {
          const pick = activeIndices[(Math.random() * activeIndices.length) | 0];
          const cell = cells[pick];
          if (progress >= 1 || drawnMask[pick]) {
            flickerMap.set(pick, {
              ttl: 4 + ((Math.random() * 10) | 0),
              flip: Math.random() > 0.35,
              bright: Math.random() > 0.45,
            });
          } else if (cell.bucket > 0 && progress > 0.5 && effect === 'quantum') {
            // noop
          }
        }

        for (const [idx, state] of flickerMap.entries()) {
          const cell = cells[idx];
          const x = idx % cols;
          const y = (idx / cols) | 0;
          const px = x * cellW;
          const py = y * cellH;

          ctx.fillStyle = '#000000';
          ctx.fillRect(px, py, cellW + 0.5, cellH + 0.5);

          ctx.font = `${cell.weight} ${fontSize.toFixed(2)}px "JetBrains Mono", monospace`;
          if (state.bright) {
            const boostedBucket = Math.min(23, cell.bucket + 5);
            ctx.fillStyle = getBucketColor(boostedBucket, theme);
          } else {
            const dimBucket = Math.max(1, cell.bucket - 5);
            ctx.fillStyle = getBucketColor(dimBucket, theme);
          }

          ctx.fillText(
            state.flip ? cell.altChar : cell.baseChar,
            (x + 0.5) * cellW,
            (y + 0.5) * cellH
          );

          state.ttl -= 1;
          if (state.ttl <= 0) {
            flickerMap.delete(idx);
          }
        }
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [
    grid,
    boxSize,
    settings.theme,
    settings.mode,
    settings.revealEffect,
    settings.animationSpeed,
    settings.flickerIntensity,
    revealKey,
  ]);

  const theme = THEME_PALETTES[settings.theme];

  return (
    <div
      ref={containerRef}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOver(false);
        const file = e.dataTransfer.files?.[0];
        if (file && file.type.startsWith('image/')) {
          onFileDrop(file);
        }
      }}
      className="relative flex w-full flex-1 items-center justify-center"
    >
      <div
        style={{
          width: boxSize.width,
          height: boxSize.height,
          boxShadow: settings.crtEffects
            ? `0 0 60px -15px ${theme.glowColor}, inset 0 0 28px rgba(0,0,0,0.9)`
            : '0 20px 60px rgba(0,0,0,0.9)',
        }}
        className={`relative overflow-hidden rounded-lg border bg-black transition-all duration-300 ${
          isDragOver
            ? 'border-white/70 ring-2 ring-white/30'
            : 'border-white/[0.08]'
        }`}
      >
        <canvas
          ref={canvasRef}
          style={{ width: boxSize.width, height: boxSize.height }}
          className="block select-none"
        />

        {/* Subtle CRT monitor overlays */}
        {settings.crtEffects && (
          <>
            <div className="crt-scanlines pointer-events-none absolute inset-0 opacity-35" />
            <div className="crt-vignette pointer-events-none absolute inset-0 opacity-75" />
          </>
        )}

        {/* Drag-and-drop overlay indicator */}
        {isDragOver && (
          <div className="font-mono-tech absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/80 backdrop-blur-xs">
            <span className="text-xs tracking-[0.25em] text-white uppercase">
              Drop photograph to encode
            </span>
            <span className="mt-2 text-[11px] text-zinc-400">
              Processed locally in your browser
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
