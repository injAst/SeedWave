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
    const freqData = new Uint8Array(analyser ? analyser.frequencyBinCount : 128);
    const timeData = new Uint8Array(analyser ? analyser.fftSize : 256);

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    const draw = () => {
      const w = canvas.clientWidth || 300;
      const h = canvas.clientHeight || height;
      phase += isPlaying ? 0.032 : 0.01;

      if (analyser && isPlaying) {
        analyser.getByteFrequencyData(freqData);
        analyser.getByteTimeDomainData(timeData);
      } else {
        for (let i = 0; i < freqData.length; i++) {
          freqData[i] = Math.floor(24 + 18 * Math.sin(phase * 1.3 + i * 0.22));
        }
      }

      // Compute bass energy for reactive pulse
      let bassSum = 0;
      for (let i = 0; i < 12; i++) bassSum += freqData[i];
      const bass = bassSum / (12 * 255);

      ctx.clearRect(0, 0, w, h);

      // Subtle warm crimson/amber bokeh glow backdrop (Polka aesthetic)
      const bgGrad = ctx.createRadialGradient(
        w * 0.5,
        h * 0.5,
        10,
        w * 0.5,
        h * 0.5,
        Math.max(w, h) * (0.55 + bass * 0.25)
      );
      bgGrad.addColorStop(0, `rgba(255, 77, 26, ${0.18 + bass * 0.24})`);
      bgGrad.addColorStop(0.5, `rgba(220, 38, 38, ${0.09 + bass * 0.14})`);
      bgGrad.addColorStop(1, 'rgba(10, 10, 12, 0)');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      if (mode === 'aurora') {
        const layers = [
          { color: 'rgba(255, 77, 26, 0.8)', amp: 0.38, speed: 1.0, offset: 0 },
          { color: 'rgba(245, 158, 11, 0.65)', amp: 0.42, speed: 1.35, offset: 1.8 },
          { color: 'rgba(220, 38, 38, 0.58)', amp: 0.32, speed: 0.8, offset: 3.4 },
        ];
        for (const layer of layers) {
          ctx.beginPath();
          const steps = 64;
          for (let i = 0; i <= steps; i++) {
            const x = (i / steps) * w;
            const bin = Math.floor((i / steps) * Math.min(64, freqData.length - 1));
            const energy = (freqData[bin] / 255) * h * layer.amp;
            const wave =
              Math.sin(i * 0.14 + phase * layer.speed + layer.offset) * (12 + bass * 24) +
              Math.cos(i * 0.07 - phase * 0.7) * 8;
            const y = h * 0.58 + wave - energy * 0.62;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = layer.color;
          ctx.lineWidth = 2.4;
          ctx.stroke();

          ctx.lineTo(w, h);
          ctx.lineTo(0, h);
          ctx.closePath();
          const fillG = ctx.createLinearGradient(0, h * 0.2, 0, h);
          fillG.addColorStop(0, layer.color.replace(/0\.\d+\)/, '0.2)'));
          fillG.addColorStop(1, 'rgba(10, 10, 12, 0)');
          ctx.fillStyle = fillG;
          ctx.fill();
        }
      } else if (mode === 'radial') {
        const cx = w / 2;
        const cy = h / 2;
        const baseR = Math.min(w, h) * 0.24 + bass * 18;
        const bars = 64;
        for (let i = 0; i < bars; i++) {
          const angle = (i / bars) * Math.PI * 2 + phase * 0.25;
          const val = freqData[i % Math.min(64, freqData.length)] / 255;
          const len = 10 + val * Math.min(w, h) * 0.25;
          const x1 = cx + Math.cos(angle) * baseR;
          const y1 = cy + Math.sin(angle) * baseR;
          const x2 = cx + Math.cos(angle) * (baseR + len);
          const y2 = cy + Math.sin(angle) * (baseR + len);
          const hue = (4 + (i / bars) * 38 + Math.sin(phase) * 8) % 360;
          ctx.strokeStyle = `hsla(${hue}, 95%, 58%, 0.88)`;
          ctx.lineWidth = 3;
          ctx.lineCap = 'round';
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
        const barCount = Math.min(48, Math.floor(w / 9));
        const gap = 4;
        const barW = Math.max(3, (w - gap * (barCount + 1)) / barCount);
        for (let i = 0; i < barCount; i++) {
          const bin = Math.floor((i / barCount) * Math.min(72, freqData.length));
          const val = freqData[bin] / 255;
          const barH = Math.max(6, val * (h - 24));
          const x = gap + i * (barW + gap);
          const y = h - barH - 8;
          const grad = ctx.createLinearGradient(0, y, 0, h);
          grad.addColorStop(0, '#fbbf24');
          grad.addColorStop(0.5, '#ff4d1a');
          grad.addColorStop(1, '#991b1b');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.roundRect(x, y, barW, barH, 4);
          ctx.fill();
        }
      } else {
        // Mesh / P2P constellation visualizer
        const nodes = 24;
        const pts: Array<{ x: number; y: number; r: number }> = [];
        for (let i = 0; i < nodes; i++) {
          const val = freqData[(i * 2) % freqData.length] / 255;
          const angle = (i / nodes) * Math.PI * 2 + phase * (i % 2 === 0 ? 0.35 : -0.25);
          const radX = w * (0.16 + 0.28 * ((i % 3) / 2)) + val * 28;
          const radY = h * (0.18 + 0.24 * ((i % 4) / 3)) + val * 18;
          pts.push({
            x: w / 2 + Math.cos(angle) * radX,
            y: h / 2 + Math.sin(angle) * radY,
            r: 2.5 + val * 5,
          });
        }
        for (let i = 0; i < pts.length; i++) {
          for (let j = i + 1; j < pts.length; j++) {
            const dx = pts[i].x - pts[j].x;
            const dy = pts[i].y - pts[j].y;
            const dist = Math.hypot(dx, dy);
            if (dist < 110) {
              ctx.strokeStyle = `rgba(255, 77, 26, ${(1 - dist / 110) * (0.3 + bass * 0.45)})`;
              ctx.lineWidth = 1.2;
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

      // Interactive tap/click ripples
      const nextRipples: Ripple[] = [];
      for (const rip of ripplesRef.current) {
        rip.r += 3.5;
        rip.alpha *= 0.94;
        if (rip.alpha > 0.02) {
          ctx.beginPath();
          ctx.arc(rip.x, rip.y, rip.r, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(255, 110, 50, ${rip.alpha})`;
          ctx.lineWidth = 2;
          ctx.stroke();
          nextRipples.push(rip);
        }
      }
      ripplesRef.current = nextRipples;

      animId = requestAnimationFrame(draw);
    };

    animId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
    };
  }, [analyser, isPlaying, mode, height]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    ripplesRef.current.push({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      r: 8,
      alpha: 0.85,
    });
  };

  return (
    <canvas
      ref={canvasRef}
      onClick={handleClick}
      className="visualizer-canvas"
      style={{ width: '100%', height: `${height}px`, display: 'block', cursor: 'pointer' }}
      title="Нажми для интерактивной волны"
    />
  );
};
