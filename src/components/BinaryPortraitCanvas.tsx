import { useEffect, useRef, useState } from 'react';
import type { PortraitGrid, PortraitSettings } from '../types/portrait';
import {
  computeCanvasBox,
  getCellFillCss,
  getCellRgb,
  renderStaticPortraitToCanvas,
} from '../lib/binaryEngine';
import { THEME_PALETTES } from '../lib/themes';

interface BinaryPortraitCanvasProps {
  grid: PortraitGrid | null;
  settings: PortraitSettings;
  revealKey: number;
  isFullscreen: boolean;
  onRevealComplete: () => void;
  onFileDrop: (file: File) => void;
}

function hashSeed(i: number, salt: number): number {
  const n = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

function easeOutCubic(t: number): number {
  const inv = 1 - t;
  return 1 - inv * inv * inv;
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

  // Build cached offscreen static portrait whenever grid, theme, glow, or size changes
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

  useEffect(() => {
    if (lastRevealKeyRef.current !== revealKey) {
      revealCompletedRef.current = false;
    }
  }, [revealKey]);

  // Main 60fps animation loop: handles Drone Swarm Flight / Matrix / Scan / Quantum / Radial + Twinkle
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

    const { cols, rows, cells, mode } = grid;
    const cellW = width / cols;
    const cellH = height / rows;
    const fontSize = Math.max(4.5, cellH * 1.06);
    const theme = THEME_PALETTES[settings.theme];
    const effect = settings.revealEffect;
    const isDrone = mode === 'drone';

    // Precompute per-column parameters for Matrix Rain
    const colStart = new Float32Array(cols);
    const colSpeed = new Float32Array(cols);
    for (let x = 0; x < cols; x++) {
      const wave = (Math.sin(x * 0.14) * 0.5 + 0.5) * 0.12;
      colStart[x] = wave + hashSeed(x, 11) * 0.22;
      colSpeed[x] = 0.9 + hashSeed(x, 97) * 0.35;
    }

    const centerX = cols * 0.46;
    const centerY = rows * 0.4;
    const maxDist =
      Math.hypot(Math.max(centerX, cols - centerX), Math.max(centerY, rows - centerY)) || 1;

    // Collect active non-empty cell indices
    const activeIndices: number[] = [];
    for (let i = 0; i < cells.length; i++) {
      if (cells[i].bucket > 0) {
        activeIndices.push(i);
      }
    }

    // Precompute Swarm Flight Bezier trajectories for active nodes
    const activeCount = activeIndices.length;
    const swarmStartX = new Float32Array(activeCount);
    const swarmStartY = new Float32Array(activeCount);
    const swarmCtrlX = new Float32Array(activeCount);
    const swarmCtrlY = new Float32Array(activeCount);
    const swarmDelay = new Float32Array(activeCount);

    if (effect === 'swarm') {
      for (let k = 0; k < activeCount; k++) {
        const idx = activeIndices[k];
        const x = idx % cols;
        const y = (idx / cols) | 0;
        const tx = (x + 0.5) * cellW;
        const ty = (y + 0.5) * cellH;

        const h1 = hashSeed(idx, 1);
        const h2 = hashSeed(idx, 2);
        const h3 = hashSeed(idx, 3);

        // Drones launch from scattered ground / night-sky formation & swirl into portrait
        const sx = width * (0.04 + h1 * 0.92);
        const sy = h2 > 0.35 ? height * (0.94 + h3 * 0.1) : height * (0.05 + h2 * 0.85);
        const swirl = (h3 - 0.5) * width * 0.55;
        const cx = (sx + tx) * 0.5 + swirl;
        const cy = Math.min(sy, ty) - height * (0.06 + h1 * 0.18);

        swarmStartX[k] = sx;
        swarmStartY[k] = sy;
        swarmCtrlX[k] = cx;
        swarmCtrlY[k] = cy;
        swarmDelay[k] = h2 * 0.24;
      }
    }

    const flickerMap = new Map<number, { ttl: number; flip: boolean; bright: boolean }>();

    // Offscreen incremental reveal buffer for non-swarm reveal effects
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

    const drawNode = (
      targetCtx: CanvasRenderingContext2D,
      idx: number,
      px: number,
      py: number,
      alphaScale = 1,
      useAlt = false
    ) => {
      const cell = cells[idx];
      if (isDrone) {
        const [r, g, b] = getCellRgb(cell, theme);
        const coreR = Math.max(0.9, cellW * (0.21 + cell.lum * 0.22));
        const a = Math.min(1, alphaScale);
        // Outer glow halo + crisp LED dot
        targetCtx.fillStyle = `rgba(${r},${g},${b},${(0.24 * a).toFixed(2)})`;
        targetCtx.fillRect(px - coreR * 1.6, py - coreR * 1.6, coreR * 3.2, coreR * 3.2);
        targetCtx.fillStyle = `rgba(${r},${g},${b},${a.toFixed(2)})`;
        targetCtx.beginPath();
        targetCtx.arc(px, py, coreR, 0, Math.PI * 2);
        targetCtx.fill();
      } else {
        targetCtx.font = `${cell.weight} ${fontSize.toFixed(2)}px "JetBrains Mono", monospace`;
        targetCtx.fillStyle = getCellFillCss(cell, theme, alphaScale);
        targetCtx.fillText(useAlt ? cell.altChar : cell.baseChar, px, py);
      }
    };

    const renderFrame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      if (progress < 1) {
        const speedMult = Math.max(0.25, settings.animationSpeed);
        progress = Math.min(1, progress + dt * 0.32 * speedMult);

        if (effect !== 'swarm' && rCtx) {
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
              unlocked = cell.phase <= progress;
            }

            if (unlocked) {
              drawnMask[i] = 1;
              if (cell.bucket > 0) {
                const px = (x + 0.5) * cellW;
                const py = (y + 0.5) * cellH;
                if (isDrone) {
                  const [r, g, b] = getCellRgb(cell, theme);
                  const coreR = Math.max(0.9, cellW * (0.21 + cell.lum * 0.22));
                  rCtx.fillStyle = `rgba(${r},${g},${b},${(0.16 + cell.lum * 0.16).toFixed(2)})`;
                  rCtx.beginPath();
                  rCtx.arc(px, py, coreR * 2.0, 0, Math.PI * 2);
                  rCtx.fill();
                  rCtx.fillStyle = `rgb(${r},${g},${b})`;
                  rCtx.beginPath();
                  rCtx.arc(px, py, coreR, 0, Math.PI * 2);
                  rCtx.fill();
                } else if (cell.baseChar !== ' ') {
                  if (cell.weight !== lastWeight) {
                    lastWeight = cell.weight;
                    rCtx.font = `${cell.weight} ${fontSize.toFixed(2)}px "JetBrains Mono", monospace`;
                  }
                  rCtx.fillStyle = getCellFillCss(cell, theme);
                  rCtx.fillText(cell.baseChar, px, py);
                }
              }
            }
          }
        }

        if (progress >= 1 && !revealCompletedRef.current) {
          revealCompletedRef.current = true;
          lockFlash = 0.3;
          onRevealCompleteRef.current();
        }
      } else if (lockFlash > 0) {
        lockFlash = Math.max(0, lockFlash - dt * 0.55);
      }

      // Frame rendering
      if (progress < 1 && effect === 'swarm') {
        // Render full 2D quadratic Bezier Swarm Flight in night sky
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, width, height);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        const dotSize = Math.max(1.5, cellW * 0.55);
        const haloSize = dotSize * 2.1;

        for (let k = 0; k < activeCount; k++) {
          const idx = activeIndices[k];
          const cell = cells[idx];
          const x = idx % cols;
          const y = (idx / cols) | 0;
          const tx = (x + 0.5) * cellW;
          const ty = (y + 0.5) * cellH;

          const delay = swarmDelay[k];
          const rawT = Math.max(0, Math.min(1, (progress - delay) / (1 - delay)));
          const t = easeOutCubic(rawT);
          const invT = 1 - t;

          const sx = swarmStartX[k];
          const sy = swarmStartY[k];
          const cx = swarmCtrlX[k];
          const cy = swarmCtrlY[k];

          const px = invT * invT * sx + 2 * invT * t * cx + t * t * tx;
          const py = invT * invT * sy + 2 * invT * t * cy + t * t * ty;

          const [r, g, b] = getCellRgb(cell, theme);

          if (isDrone) {
            // Subtle flight motion streak while airborne
            if (rawT > 0.04 && rawT < 0.96) {
              const prevT = easeOutCubic(Math.max(0, rawT - 0.06));
              const pInv = 1 - prevT;
              const prevX = pInv * pInv * sx + 2 * pInv * prevT * cx + prevT * prevT * tx;
              const prevY = pInv * pInv * sy + 2 * pInv * prevT * cy + prevT * prevT * ty;

              ctx.strokeStyle = `rgba(${r},${g},${b},0.22)`;
              ctx.lineWidth = Math.max(1, dotSize * 0.55);
              ctx.beginPath();
              ctx.moveTo(prevX, prevY);
              ctx.lineTo(px, py);
              ctx.stroke();
            }

            // Soft LED glow + drone core (fast fillRect during 10k-node flight for 60fps)
            ctx.fillStyle = `rgba(${r},${g},${b},0.22)`;
            ctx.fillRect(px - haloSize * 0.5, py - haloSize * 0.5, haloSize, haloSize);
            ctx.fillStyle = `rgb(${r},${g},${b})`;
            ctx.fillRect(px - dotSize * 0.5, py - dotSize * 0.5, dotSize, dotSize);
          } else {
            ctx.font = `${cell.weight} ${fontSize.toFixed(2)}px "JetBrains Mono", monospace`;
            ctx.fillStyle = `rgba(${r},${g},${b},${(0.45 + rawT * 0.55).toFixed(2)})`;
            ctx.fillText(rawT > 0.85 ? cell.baseChar : cell.altChar, px, py);
          }
        }
      } else {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        if (progress < 1) {
          ctx.drawImage(revealBuffer, 0, 0);
        } else {
          ctx.drawImage(baseCanvas, 0, 0);
        }

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        // Arrival overlay effects for non-swarm modes
        if (progress < 1) {
          if (effect === 'matrix') {
            const trailLen = 11;
            ctx.font = `600 ${fontSize.toFixed(2)}px "JetBrains Mono", monospace`;

            for (let x = 0; x < cols; x++) {
              const localT = (progress - colStart[x]) / 0.66;
              if (localT <= 0) continue;
              const headRow = localT * (rows + 8) * colSpeed[x];
              if (headRow > rows + trailLen) continue;

              const headInt = Math.floor(headRow);
              for (let t = 0; t < trailLen; t++) {
                const ry = headInt - t;
                if (ry < 0 || ry >= rows) continue;
                const fade = 1 - t / trailLen;
                const px = (x + 0.5) * cellW;
                const py = (ry + 0.5) * cellH;
                const cell = cells[ry * cols + x];
                const [cr, cg, cb] =
                  theme.id === 'color' && cell && cell.bucket > 0
                    ? getCellRgb(cell, theme)
                    : theme.primaryRgb;

                if (t === 0) {
                  ctx.fillStyle = `rgba(${theme.highlightRgb.join(',')}, 0.96)`;
                } else {
                  ctx.fillStyle = `rgba(${cr},${cg},${cb},${(fade * 0.65).toFixed(2)})`;
                }

                if (isDrone) {
                  const r = Math.max(1.2, cellW * 0.36);
                  ctx.beginPath();
                  ctx.arc(px, py, r, 0, Math.PI * 2);
                  ctx.fill();
                } else {
                  const glyph =
                    mode === 'binary'
                      ? Math.random() > 0.5
                        ? '1'
                        : '0'
                      : cell?.altChar || '1';
                  ctx.fillText(glyph, px, py);
                }
              }
            }
          } else if (effect === 'scanline') {
            const beamRow = progress * (rows + 2);
            const beamY = beamRow * cellH;

            const grad = ctx.createLinearGradient(0, beamY - cellH * 3, 0, beamY + cellH * 1.5);
            grad.addColorStop(0, 'rgba(0,0,0,0)');
            grad.addColorStop(0.7, `rgba(${theme.primaryRgb.join(',')}, 0.28)`);
            grad.addColorStop(0.92, `rgba(${theme.highlightRgb.join(',')}, 0.85)`);
            grad.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = grad;
            ctx.fillRect(0, beamY - cellH * 3, width, cellH * 4.5);
          } else if (effect === 'radial') {
            const curR = progress * 1.05;
            const ringWidth = 0.06;
            for (let i = 0; i < activeCount; i += 2) {
              const idx = activeIndices[i];
              const x = idx % cols;
              const y = (idx / cols) | 0;
              const distNorm = Math.hypot(x - centerX, y - centerY) / maxDist;
              if (distNorm <= curR && distNorm >= curR - ringWidth) {
                drawNode(ctx, idx, (x + 0.5) * cellW, (y + 0.5) * cellH, 1.25, true);
              }
            }
          } else {
            // quantum
            for (let i = 0; i < activeCount; i += 3) {
              const idx = activeIndices[i];
              const cell = cells[idx];
              const x = idx % cols;
              const y = (idx / cols) | 0;
              if (cell.phase > progress && cell.phase < progress + 0.22) {
                drawNode(ctx, idx, (x + 0.5) * cellW, (y + 0.5) * cellH, 0.35, true);
              } else if (cell.phase <= progress && cell.phase >= progress - 0.045) {
                drawNode(ctx, idx, (x + 0.5) * cellW, (y + 0.5) * cellH, 1.3, false);
              }
            }
          }
        }
      }

      // Soft completion phosphor lock flash
      if (lockFlash > 0) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = `rgba(${theme.highlightRgb.join(',')}, ${(lockFlash * 0.18).toFixed(3)})`;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }

      // Subtle random LED twinkling / character flickering once locked in
      if (
        progress >= 1 &&
        settings.flickerIntensity > 0 &&
        settings.animationSpeed > 0 &&
        activeCount > 0
      ) {
        const spawnCount = Math.max(
          2,
          Math.round(activeCount * 0.0028 * settings.flickerIntensity * settings.animationSpeed)
        );

        for (let s = 0; s < spawnCount; s++) {
          const pick = activeIndices[(Math.random() * activeCount) | 0];
          flickerMap.set(pick, {
            ttl: 5 + ((Math.random() * 11) | 0),
            flip: Math.random() > 0.35,
            bright: Math.random() > 0.4,
          });
        }

        for (const [idx, state] of flickerMap.entries()) {
          const cell = cells[idx];
          const x = idx % cols;
          const y = (idx / cols) | 0;
          const px = (x + 0.5) * cellW;
          const py = (y + 0.5) * cellH;

          if (isDrone) {
            const [r, g, b] = getCellRgb(cell, theme);
            const coreR = Math.max(0.9, cellW * (0.21 + cell.lum * 0.22));
            if (state.bright) {
              ctx.save();
              ctx.globalCompositeOperation = 'lighter';
              ctx.fillStyle = `rgba(${r},${g},${b},0.32)`;
              ctx.beginPath();
              ctx.arc(px, py, coreR * 1.9, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = `rgba(255,255,255,0.42)`;
              ctx.beginPath();
              ctx.arc(px, py, coreR * 0.65, 0, Math.PI * 2);
              ctx.fill();
              ctx.restore();
            } else {
              // Gentle dim without hard black square cutout
              ctx.fillStyle = `rgba(0,0,0,0.42)`;
              ctx.beginPath();
              ctx.arc(px, py, coreR * 0.95, 0, Math.PI * 2);
              ctx.fill();
            }
          } else {
            ctx.fillStyle = '#000000';
            ctx.fillRect(x * cellW, y * cellH, cellW + 0.5, cellH + 0.5);
            drawNode(ctx, idx, px, py, state.bright ? 1.25 : 0.45, state.flip);
          }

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
  const isDroneMode = settings.mode === 'drone';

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
            ? `0 0 65px -15px ${theme.glowColor}, inset 0 0 28px rgba(0,0,0,0.9)`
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

        {/* Subtle CRT scanlines (for terminal modes) & night-sky vignette */}
        {settings.crtEffects && (
          <>
            {!isDroneMode && (
              <div className="crt-scanlines pointer-events-none absolute inset-0 opacity-35" />
            )}
            <div className="crt-vignette pointer-events-none absolute inset-0 opacity-70" />
          </>
        )}

        {/* Drag-and-drop overlay indicator */}
        {isDragOver && (
          <div className="font-mono-tech absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/80 backdrop-blur-xs">
            <span className="text-xs tracking-[0.25em] text-white uppercase">
              Drop photograph to launch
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
