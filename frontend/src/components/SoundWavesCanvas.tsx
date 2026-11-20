"use client";

import React, { memo, useEffect, useRef } from "react";

interface SoundWavesCanvasProps {
  /** Si es true, pausa suavemente el loop RAF mientras un modal cubre la pantalla */
  readonly paused?: boolean;
}

const WAVE_LAYERS = [
  { amplitudeRatio: 0.14, frequency: 0.0044, speed: 1.08, alpha: 0.85, width: 2.2, offset: 0 },
  { amplitudeRatio: 0.19, frequency: 0.0032, speed: 0.78, alpha: 0.52, width: 1.8, offset: 1.2 },
  { amplitudeRatio: 0.11, frequency: 0.0058, speed: 1.44, alpha: 0.45, width: 1.4, offset: 2.5 },
  { amplitudeRatio: 0.22, frequency: 0.0026, speed: 0.54, alpha: 0.30, width: 1.2, offset: 3.7 },
  { amplitudeRatio: 0.09, frequency: 0.0068, speed: 1.26, alpha: 0.36, width: 1.1, offset: 4.9 }
] as const;

/**
 * Componente de Ondas de Sonido ultra-optimizado a 60fps constantes (Zero-Allocation RAF).
 * - Envuelto en React.memo para no re-renderizarse al escribir ni abrir modales.
 * - Pre-calcula el gradiente solo en resize (0 allocations por frame).
 * - Pausa el loop automáticamente cuando la pestaña está oculta o un modal está abierto.
 */
function SoundWavesCanvasInner({ paused = false }: SoundWavesCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pausedRef = useRef(paused);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return;

    let animationFrameId = 0;
    let phase = 0;
    let logicalWidth = 0;
    let logicalHeight = 0;
    let cachedGradient: CanvasGradient | null = null;
    let lastTimestamp = 0;

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    const resizeCanvas = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const rect = parent.getBoundingClientRect();
      logicalWidth = rect.width;
      logicalHeight = rect.height;
      canvas.width = Math.round(logicalWidth * dpr);
      canvas.height = Math.round(logicalHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const grad = ctx.createLinearGradient(0, 0, logicalWidth, 0);
      grad.addColorStop(0, "rgba(0, 123, 255, 0.72)");
      grad.addColorStop(0.28, "rgba(0, 123, 255, 0.96)");
      grad.addColorStop(0.52, "rgba(46, 230, 214, 0.96)");
      grad.addColorStop(0.76, "rgba(44, 234, 163, 0.96)");
      grad.addColorStop(1, "rgba(44, 234, 163, 0.72)");
      cachedGradient = grad;
    };

    const drawWaves = () => {
      if (logicalWidth <= 0 || logicalHeight <= 0 || !cachedGradient) return;

      ctx.clearRect(0, 0, logicalWidth, logicalHeight);
      const centerY = logicalHeight * 0.66;
      const mobileFreqScale = logicalWidth < 640 ? 1.45 : 1;
      const step = logicalWidth > 1200 ? 14 : 10;
      const invWidth = 1 / Math.max(logicalWidth, 1);

      ctx.strokeStyle = cachedGradient;

      for (let i = 0; i < WAVE_LAYERS.length; i++) {
        const layer = WAVE_LAYERS[i];
        if (!layer) continue;

        ctx.globalAlpha = layer.alpha;
        ctx.lineWidth = layer.width;
        ctx.beginPath();

        const amp = logicalHeight * layer.amplitudeRatio;
        const ampSecondary = amp * 0.32;
        const freq = layer.frequency * mobileFreqScale;
        const freqSecondary = freq * 0.65;
        const p1 = phase * layer.speed + layer.offset;
        const p2 = -phase * 0.55 + layer.offset;

        for (let x = 0; x <= logicalWidth + step; x += step) {
          const clampedX = x > logicalWidth ? logicalWidth : x;
          const envelope = 0.5 + 0.5 * Math.sin(clampedX * invWidth * Math.PI);
          const y =
            centerY +
            (Math.sin(clampedX * freq + p1) * amp +
              Math.cos(clampedX * freqSecondary + p2) * ampSecondary) *
              envelope;

          if (x === 0) {
            ctx.moveTo(clampedX, y);
          } else {
            ctx.lineTo(clampedX, y);
          }
        }

        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };

    const tick = (timestamp: number) => {
      animationFrameId = window.requestAnimationFrame(tick);

      if (pausedRef.current || document.hidden) {
        lastTimestamp = timestamp;
        return;
      }

      const deltaSeconds =
        lastTimestamp === 0 ? 0.016 : Math.min((timestamp - lastTimestamp) / 1000, 0.05);
      lastTimestamp = timestamp;
      phase += deltaSeconds * 1.45;
      drawWaves();
    };

    resizeCanvas();
    drawWaves();

    if (!prefersReducedMotion) {
      animationFrameId = window.requestAnimationFrame(tick);
    }

    window.addEventListener("resize", resizeCanvas, { passive: true });

    return () => {
      window.removeEventListener("resize", resizeCanvas);
      if (animationFrameId) {
        window.cancelAnimationFrame(animationFrameId);
      }
    };
  }, []);

  return (
    <div
      suppressHydrationWarning
      className="pointer-events-none relative h-52 w-full sm:h-60 lg:h-68"
    >
      {/* Brillo radial puro en CSS (sin filter: blur) -> costo GPU = 0ms */}
      <div
        suppressHydrationWarning
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(ellipse 85% 65% at 50% 100%, rgba(0, 123, 255, 0.22) 0%, rgba(44, 234, 163, 0.12) 42%, rgba(11, 15, 25, 0) 76%)"
        }}
        aria-hidden="true"
      />
      <canvas
        ref={canvasRef}
        className="relative h-full w-full"
        aria-hidden="true"
      />
    </div>
  );
}

export const SoundWavesCanvas = memo(SoundWavesCanvasInner);
