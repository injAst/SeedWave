import React, { useEffect, useRef } from 'react';
import { VisualizerMode } from '../types';

interface AudioVisualizerProps {
  analyser: AnalyserNode | null;
  isPlaying: boolean;
  mode: VisualizerMode;
  accentColor?: string;
  height?: number;
}

interface Ripple {
  x: number;
  y: number;
  r: number;
  alpha: number;
}

export const AudioVisualizer: React.FC<AudioVisualizerProps> = ({
  analyser,
  isPlaying,
  mode,
  height = 200,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ripplesRef = useRef<Ripple[]>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let phase = 0;
    let lastFrameTs = 0;
    let cssW = 300;
    let cssH = height;

    const binCount = analyser ? analyser.frequencyBinCount : 128;
    const freqData = new Uint8Array(binCount);
    const smoothBars = new Float32Array(64);

    const resize = () => {
      // Use clientWidth/clientHeight consistently (immune to CSS zoom mismatch!)
      cssW = Math.max(1, canvas.clientWidth || 300);
      cssH = Math.max(1, canvas.clientHeight || height);
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const nextW = Math.max(1, Math.round(cssW * dpr));
      const nextH = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(resize);
      ro.observe(canvas);
    }
    window.addEventListener('resize', resize);

    const draw = (ts: number) => {
      animId = requestAnimationFrame(draw);
      if (document.hidden) return;
      // Cap at ~35 FPS for silky-smooth rendering with minimal CPU/GPU load
      if (ts - lastFrameTs < 28) return;
      lastFrameTs = ts;

      const w = cssW;
      const h = cssH;
      phase += isPlaying ? 0.045 : 0.014;

      if (analyser && isPlaying) {
        analyser.getByteFrequencyData(freqData);
      } else {
        for (let i = 0; i < freqData.length; i++) {
          freqData[i] = Math.floor(18 + 14 * Math.sin(phase * 1.2 + i * 0.24));
        }
      }

      // Compute bass energy for reactive pulse
      let bassSum = 0;
      const bassBins = Math.min(10, freqData.length);
      for (let i = 0; i < bassBins; i++) bassSum += freqData[i];
      const bass = bassSum / (bassBins * 255);

      ctx.clearRect(0, 0, w, h);

      // Clean centered warm glow (covers full canvas seamlessly)
      const bgGrad = ctx.createRadialGradient(
        w * 0.5,
        h * 0.5,
        4,
        w * 0.5,
        h * 0.5,
        Math.max(w, h) * 0.65
      );
      bgGrad.addColorStop(0, `rgba(255, 77, 26, ${0.14 + bass * 0.2})`);
      bgGrad.addColorStop(0.55, `rgba(220, 38, 38, ${0.06 + bass * 0.1})`);
      bgGrad.addColorStop(1, 'rgba(10, 10, 12, 0)');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      if (mode === 'aurora') {
        const layers = [
          { color: 'rgba(255, 77, 26, 0.8)', fill: 'rgba(255, 77, 26, 0.18)', amp: 0.36, speed: 1.0, offset: 0 },
          { color: 'rgba(245, 158, 11, 0.65)', fill: 'rgba(245, 158, 11, 0.14)', amp: 0.4, speed: 1.35, offset: 1.8 },
          { color: 'rgba(220, 38, 38, 0.58)', fill: 'rgba(220, 38, 38, 0.12)', amp: 0.3, speed: 0.8, offset: 3.4 },
        ];
        const steps = 48;
        for (const layer of layers) {
          ctx.beginPath();
          for (let i = 0; i <= steps; i++) {
            const x = (i / steps) * w;
            const bin = Math.floor(Math.pow(i / steps, 1.35) * Math.min(48, freqData.length - 1));
            const energy = (freqData[bin] / 255) * h * layer.amp;
            const wave =
              Math.sin(i * 0.16 + phase * layer.speed + layer.offset) * (10 + bass * 18) +
              Math.cos(i * 0.08 - phase * 0.7) * 6;
            const y = h * 0.58 + wave - energy * 0.6;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = layer.color;
          ctx.lineWidth = 2.2;
          ctx.stroke();

          ctx.lineTo(w, h);
          ctx.lineTo(0, h);
          ctx.closePath();
          const fillG = ctx.createLinearGradient(0, h * 0.2, 0, h);
          fillG.addColorStop(0, layer.fill);
          fillG.addColorStop(1, 'rgba(10, 10, 12, 0)');
          ctx.fillStyle = fillG;
          ctx.fill();
        }
      } else if (mode === 'radial') {
        const cx = w / 2;
        const cy = h / 2;
        const baseR = Math.min(w, h) * 0.24 + bass * 14;
        const bars = 48;
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        for (let i = 0; i < bars; i++) {
          const angle = (i / bars) * Math.PI * 2 + phase * 0.25;
          const bin = Math.floor(Math.pow((i % 24) / 24, 1.3) * Math.min(48, freqData.length - 1));
          const val = freqData[bin] / 255;
          const len = 8 + val * Math.min(w, h) * 0.24;
          const x1 = cx + Math.cos(angle) * baseR;
          const y1 = cy + Math.sin(angle) * baseR;
          const x2 = cx + Math.cos(angle) * (baseR + len);
          const y2 = cy + Math.sin(angle) * (baseR + len);
          const hue = (8 + (i / bars) * 34) % 360;
          ctx.strokeStyle = `hsla(${hue}, 95%, 58%, 0.88)`;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(cx, cy, baseR * 0.86, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255, 77, 26, ${0.4 + bass * 0.45})`;
        ctx.lineWidth = 2;
        ctx.stroke();
      } else if (mode === 'bars') {
        const padX = 10;
        const availW = Math.max(40, w - padX * 2);
        const barCount = Math.max(16, Math.min(36, Math.floor(availW / 10)));
        const gap = 4;
        const barW = Math.max(3, (availW - gap * (barCount - 1)) / barCount);
        const maxBarH = Math.max(14, h - 18);

        // Single shared vertical gradient per frame (zero per-bar allocations!)
        const barGrad = ctx.createLinearGradient(0, 8, 0, h - 8);
        barGrad.addColorStop(0, '#fbbf24');
        barGrad.addColorStop(0.5, '#ff4d1a');
        barGrad.addColorStop(1, '#dc2626');
        ctx.fillStyle = barGrad;

        // Logarithmic frequency mapping so all bars across the full width stay lively & musical
        const usableBins = Math.min(52, freqData.length - 1);
        for (let i = 0; i < barCount; i++) {
          const norm = i / Math.max(1, barCount - 1);
          // Mirror slight energy boost in highs so right side stays active
          const bin = Math.min(usableBins, Math.floor(Math.pow(norm, 1.45) * usableBins));
          const rawVal = freqData[bin] / 255;
          const boosted = Math.min(1, rawVal * (0.85 + norm * 0.55));
          smoothBars[i] += (boosted - smoothBars[i]) * 0.3;

          const barH = Math.max(5, smoothBars[i] * maxBarH);
          const x = padX + i * (barW + gap);
          const y = (h - barH) * 0.5;
          const r = Math.min(barW * 0.5, barH * 0.5, 4);
          ctx.beginPath();
          ctx.roundRect(x, y, barW, barH, r);
          ctx.fill();
        }
      } else {
        // Mesh / P2P constellation visualizer
        const nodes = 20;
        const pts: Array<{ x: number; y: number; r: number }> = [];
        for (let i = 0; i < nodes; i++) {
          const val = freqData[(i * 2) % freqData.length] / 255;
          const angle = (i / nodes) * Math.PI * 2 + phase * (i % 2 === 0 ? 0.35 : -0.25);
          const radX = w * (0.16 + 0.26 * ((i % 3) / 2)) + val * 22;
          const radY = h * (0.18 + 0.22 * ((i % 4) / 3)) + val * 14;
          pts.push({
            x: w / 2 + Math.cos(angle) * radX,
            y: h / 2 + Math.sin(angle) * radY,
            r: 2.5 + val * 4.5,
          });
        }
        ctx.lineWidth = 1.2;
        for (let i = 0; i < pts.length; i++) {
          for (let j = i + 1; j < pts.length; j++) {
            const dx = pts[i].x - pts[j].x;
            const dy = pts[i].y - pts[j].y;
            const dist = Math.hypot(dx, dy);
            if (dist < 100) {
              ctx.strokeStyle = `rgba(255, 77, 26, ${(1 - dist / 100) * (0.3 + bass * 0.45)})`;
              ctx.beginPath();
              ctx.moveTo(pts[i].x, pts[i].y);
              ctx.lineTo(pts[j].x, pts[j].y);
              ctx.stroke();
            }
          }
        }
        for (let i = 0; i < pts.length; i++) {
          ctx.fillStyle = i % 2 === 0 ? '#ff4d1a' : '#fbbf24';
          ctx.beginPath();
          ctx.arc(pts[i].x, pts[i].y, pts[i].r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Interactive ripples on click
      const ripples = ripplesRef.current;
      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i];
        rp.r += 3.8;
        rp.alpha -= 0.028;
        if (rp.alpha <= 0) {
          ripples.splice(i, 1);
          continue;
        }
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255, 77, 26, ${rp.alpha})`;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    };

    animId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
      if (ro) ro.disconnect();
    };
  }, [analyser, isPlaying, mode, height]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const scaleX = (e.currentTarget.clientWidth || rect.width || 1) / (rect.width || 1);
    const scaleY = (e.currentTarget.clientHeight || rect.height || 1) / (rect.height || 1);
    ripplesRef.current.push({
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
      r: 8,
      alpha: 0.85,
    });
  };

  return (
    <canvas
      ref={canvasRef}
      onClick={handleClick}
      className="visualizer-canvas"
      style={{ height, width: '100%', display: 'block', cursor: 'pointer' }}
      title="Кликни для интерактивной волны"
    />
  );
};
