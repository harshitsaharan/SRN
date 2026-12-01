import React, { useEffect, useRef } from 'react';
import { dspPipeline } from '../audio/dspPipeline';

interface SpectrumVisualizerProps {
  isPlaying: boolean;
  height?: number;
  barCount?: number;
  className?: string;
}

export const SpectrumVisualizer: React.FC<SpectrumVisualizerProps> = ({
  isPlaying,
  height = 96,
  barCount = 48,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let freqData: Uint8Array<ArrayBuffer> | null = null;
    let cachedWidth = Math.max(200, canvas.clientWidth || 300);
    let cachedPrimary = '#ff375f';
    let cachedSecondary = '#7b8cff';
    let cachedGrad: CanvasGradient | null = null;

    const refreshColors = () => {
      const style = getComputedStyle(document.documentElement);
      cachedPrimary = style.getPropertyValue('--ink-primary').trim() || '#ff375f';
      cachedSecondary = style.getPropertyValue('--ink-secondary').trim() || '#7b8cff';
      const grad = ctx.createLinearGradient(0, height, 0, 0);
      grad.addColorStop(0, cachedSecondary);
      grad.addColorStop(0.65, cachedPrimary);
      grad.addColorStop(1, '#ffffff');
      cachedGrad = grad;
    };

    const syncCanvasSize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cachedWidth = Math.max(200, canvas.clientWidth || 300);
      canvas.width = cachedWidth * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    refreshColors();
    syncCanvasSize();

    const ro = new ResizeObserver(() => syncCanvasSize());
    ro.observe(canvas);

    const mo = new MutationObserver(() => refreshColors());
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });

    let lastDraw = 0;

    const render = (now = 0) => {
      if (isPlaying && now - lastDraw < 32) {
        rafId = requestAnimationFrame(render);
        return;
      }
      lastDraw = now;
      const width = cachedWidth;
      ctx.clearRect(0, 0, width, height);

      const analyser = dspPipeline.getAnalyser();
      if (analyser && isPlaying) {
        if (!freqData || freqData.length !== analyser.frequencyBinCount) {
          freqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
        }
        analyser.getByteFrequencyData(freqData);
      }

      const gap = 3;
      const barWidth = Math.max(2, (width - gap * (barCount - 1)) / barCount);

      ctx.fillStyle = cachedGrad || cachedPrimary;
      ctx.globalAlpha = isPlaying ? 0.92 : 0.3;

      for (let i = 0; i < barCount; i++) {
        let mag = 0;
        if (isPlaying && freqData && analyser) {
          const minLog = 0;
          const maxLog = Math.log10(freqData.length * 0.65);
          const binStart = Math.floor(Math.pow(10, minLog + (i / barCount) * (maxLog - minLog)));
          const binEnd = Math.max(
            binStart + 1,
            Math.floor(Math.pow(10, minLog + ((i + 1) / barCount) * (maxLog - minLog)))
          );
          let sum = 0;
          let count = 0;
          for (let b = binStart; b < binEnd && b < freqData.length; b++) {
            sum += freqData[b];
            count++;
          }
          mag = count > 0 ? sum / count / 255 : 0;
        }

        const barH = Math.max(3, mag * (height - 8));
        const x = i * (barWidth + gap);
        const y = height - barH;

        ctx.beginPath();
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(x, y, barWidth, barH, Math.min(4, barWidth / 2));
        } else {
          ctx.rect(x, y, barWidth, barH);
        }
        ctx.fill();
      }

      if (isPlaying) {
        rafId = requestAnimationFrame(render);
      }
    };

    render();

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      mo.disconnect();
    };
  }, [isPlaying, height, barCount]);

  return (
    <canvas
      ref={canvasRef}
      style={{ height: `${height}px` }}
      className={`w-full block ${className}`}
      aria-label="Live 60fps audio frequency spectrum"
    />
  );
};
