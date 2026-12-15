import React, { useEffect, useRef, useState } from 'react';
import { Heart, Play, ThumbsDown } from 'lucide-react';
import { SwarmTrack, WaveCharacter } from '../types';

interface MyWaveViewProps {
  analyser: AnalyserNode | null;
  currentTrack: SwarmTrack | null;
  coverUrl?: string;
  isPlaying: boolean;
  isWaveActive: boolean;
  waveCharacter: WaveCharacter;
  waveHasTracks: boolean;
  enable3D: boolean;
  isTVMode?: boolean;
  currentTime?: number;
  duration?: number;
  isLiked?: boolean;
  canRate?: boolean;
  onStartOrToggleWave: () => void;
  onChangeCharacter: (c: WaveCharacter) => void;
  onNextWave: () => void;
  onPrevWave: () => void;
  onSeek?: (sec: number) => void;
  onToggleLike?: () => void;
  onDislike?: () => void;
  onStartVoice?: () => void;
}

function fmtSec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`;
}

const WAVE_CHARS: Array<{ id: WaveCharacter; label: string; hint: string }> = [
  { id: 'mix', label: 'Микс', hint: 'Умный микс всей библиотеки' },
  { id: 'discovery', label: 'Незнакомое', hint: 'Новые треки без ❤️' },
];

interface Particle {
  x: number;
  y: number;
  z: number; // depth layer for 3D parallax (0.3..1.4)
  vx: number;
  vy: number;
  size: number;
  hueOffset: number;
  alpha: number;
}

export const MyWaveView: React.FC<MyWaveViewProps> = ({
  analyser,
  currentTrack,
  coverUrl,
  isPlaying,
  isWaveActive,
  waveCharacter,
  waveHasTracks,
  enable3D,
  isTVMode = false,
  currentTime = 0,
  duration = 0,
  isLiked = false,
  canRate = false,
  onStartOrToggleWave,
  onChangeCharacter,
  onNextWave,
  onPrevWave,
  onSeek,
  onToggleLike,
  onDislike,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const centerTapRef = useRef<HTMLDivElement | null>(null);
  const coverImgRef = useRef<HTMLImageElement | null>(null);
  const parallaxRef = useRef<{ tx: number; ty: number; x: number; y: number }>({
    tx: 0,
    ty: 0,
    x: 0,
    y: 0,
  });

  // Load album cover image for seamless 3D synergy inside the glowing Wave orb
  useEffect(() => {
    if (!coverUrl) {
      coverImgRef.current = null;
      return;
    }
    let active = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (active) coverImgRef.current = img;
    };
    img.onerror = () => {
      if (active) coverImgRef.current = null;
    };
    img.src = coverUrl;
    return () => {
      active = false;
    };
  }, [coverUrl]);

  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const [dragOffset, setDragOffset] = useState(0);

  // Mouse parallax on desktop
  useEffect(() => {
    if (!enable3D) return;
    const onMove = (e: MouseEvent) => {
      const nx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      const ny = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      parallaxRef.current.tx = nx * 26;
      parallaxRef.current.ty = ny * 22;
    };
    window.addEventListener('mousemove', onMove, { passive: true });
    return () => window.removeEventListener('mousemove', onMove);
  }, [enable3D]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let phase = 0;
    let hueDrift = 0;
    const freqData = new Uint8Array(analyser ? analyser.frequencyBinCount : 128);

    const particles: Particle[] = Array.from({ length: 68 }, () => ({
      x: Math.random(),
      y: Math.random(),
      z: 0.35 + Math.random() * 1.15,
      vx: (Math.random() - 0.5) * 0.0007,
      vy: -0.0003 - Math.random() * 0.0008,
      size: 1.4 + Math.random() * 3.0,
      hueOffset: Math.random() * 55,
      alpha: 0.25 + Math.random() * 0.65,
    }));

    const resize = () => {
      const dpr = isTVMode ? 1 : Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth;
      const h = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    let lastFrameTime = 0;

    const draw = (now = 0) => {
      // On Smart TVs, throttle to ~20fps and render a lightweight glowing orb so Yandex TV stays 100% smooth!
      if (isTVMode) {
        if (now - lastFrameTime < 50) {
          animId = requestAnimationFrame(draw);
          return;
        }
        lastFrameTime = now;
        const w = window.innerWidth;
        const h = window.innerHeight;
        const cx = w * 0.56;
        const cy = h * 0.45;
        ctx.clearRect(0, 0, w, h);
        phase += isPlaying ? 0.05 : 0.015;
        const pulse = isPlaying ? Math.sin(phase) * 12 : Math.sin(phase) * 4;
        const baseR = Math.min(125, Math.min(w, h) * 0.21) + pulse;

        const bg = ctx.createRadialGradient(cx, cy, baseR * 0.25, cx, cy, Math.max(w, h) * 0.48);
        bg.addColorStop(0, 'rgba(255, 77, 26, 0.32)');
        bg.addColorStop(0.55, 'rgba(160, 40, 18, 0.12)');
        bg.addColorStop(1, 'rgba(9, 9, 11, 0)');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);

        ctx.beginPath();
        ctx.arc(cx, cy, baseR + 26, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 120, 48, 0.35)';
        ctx.lineWidth = 3;
        ctx.stroke();

        const orb = ctx.createRadialGradient(cx - baseR * 0.25, cy - baseR * 0.25, baseR * 0.1, cx, cy, baseR);
        orb.addColorStop(0, '#fbbf24');
        orb.addColorStop(0.55, '#ff4d1a');
        orb.addColorStop(1, '#7f1d1d');
        ctx.beginPath();
        ctx.arc(cx, cy, baseR, 0, Math.PI * 2);
        ctx.fillStyle = orb;
        ctx.fill();

        animId = requestAnimationFrame(draw);
        return;
      }

      const w = window.innerWidth;
      const h = window.innerHeight;
      const minDim = Math.min(w, h);

      // Smoothly ease parallax offset (applied to particles, aurora & inner cover lens — sphere stays 100% locked to Play button!)
      const pState = parallaxRef.current;
      pState.x += (pState.tx - pState.x) * 0.07;
      pState.y += (pState.ty - pState.y) * 0.07;

      const isDesktop = w > 860;
      let cx = isDesktop ? w * 0.56 : w * 0.5;
      let cy = h * 0.45;
      if (centerTapRef.current) {
        const rect = centerTapRef.current.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          cx = rect.left + rect.width / 2;
          cy = rect.top + rect.height / 2;
        }
      }

      ctx.clearRect(0, 0, w, h);
      phase += isPlaying ? 0.028 : 0.009;
      hueDrift += isPlaying ? 0.2 : 0.05;

      if (analyser && isPlaying) {
        analyser.getByteFrequencyData(freqData);
      } else if (isPlaying) {
        // Rich procedural harmonic motion on mobile (where native Hi-Fi audio bypasses WebAudio analyser)
        const beat = Math.pow(0.5 + 0.5 * Math.sin(phase * 2.4), 2.2);
        for (let i = 0; i < freqData.length; i++) {
          const lowBoost = i < 12 ? beat * 125 : 0;
          const wave1 = Math.sin(phase * 1.9 + i * 0.22) * 38;
          const wave2 = Math.cos(phase * 3.1 - i * 0.14) * 24;
          freqData[i] = Math.max(16, Math.min(245, Math.round(78 + lowBoost + wave1 + wave2)));
        }
      } else {
        for (let i = 0; i < freqData.length; i++) {
          freqData[i] = 24 + Math.sin(phase * 1.1 + i * 0.2) * 14;
        }
      }

      let bass = 0;
      let mids = 0;
      for (let i = 0; i < 10; i++) bass += freqData[i];
      for (let i = 10; i < 36; i++) mids += freqData[i];
      bass /= 10 * 255;
      mids /= 26 * 255;

      const baseHue = (10 + Math.sin(hueDrift * 0.02) * 28 + 360) % 360;
      const secHue = (baseHue + 34) % 360;
      const orbR = Math.min(138, minDim * 0.27) + bass * 30;

      // Layer 1: Full-viewport deep atmospheric nebula glow
      const neb1 = ctx.createRadialGradient(cx, cy, orbR * 0.2, cx, cy, Math.max(w, h) * 0.72);
      neb1.addColorStop(0, `hsla(${baseHue}, 95%, 54%, ${0.38 + bass * 0.28})`);
      neb1.addColorStop(0.42, `hsla(${secHue}, 88%, 42%, ${0.18 + mids * 0.16})`);
      neb1.addColorStop(0.85, 'rgba(9, 9, 11, 0.2)');
      neb1.addColorStop(1, 'rgba(9, 9, 11, 0)');
      ctx.fillStyle = neb1;
      ctx.fillRect(0, 0, w, h);

      // Layer 2: Wide flowing aurora silk ribbons spanning full screen width
      if (enable3D) {
        for (let r = 0; r < 3; r++) {
          ctx.beginPath();
          const yBase = cy + (r - 1) * (h * 0.14);
          for (let x = 0; x <= w; x += 20) {
            const norm = x / w;
            const bin = freqData[Math.floor(norm * 52)] / 255;
            const y =
              yBase +
              Math.sin(norm * 4.5 + phase * (0.85 + r * 0.3) + r * 2.1) * (36 + bass * 48) +
              Math.cos(norm * 8 - phase * 0.55) * (14 + bin * 28);
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = `hsla(${(baseHue + r * 20) % 360}, 92%, 62%, ${0.13 + bass * 0.2})`;
          ctx.lineWidth = 2.2;
          ctx.stroke();
        }
      }

      // Layer 3: Full-screen 3D depth-layered particles & constellation threads
      if (enable3D) {
        const pts: Array<{ x: number; y: number; z: number }> = [];
        for (const p of particles) {
          p.x += p.vx * (1 + bass * 3.2);
          p.y += p.vy * (1 + bass * 3.0);
          if (p.y < -0.05) {
            p.y = 1.05;
            p.x = Math.random();
          }
          if (p.x < -0.05) p.x = 1.05;
          if (p.x > 1.05) p.x = -0.05;

          const px = p.x * w + pState.x * p.z * 1.4;
          const py = p.y * h + pState.y * p.z * 1.4;
          pts.push({ x: px, y: py, z: p.z });

          ctx.fillStyle = `hsla(${(baseHue + p.hueOffset) % 360}, 95%, 74%, ${p.alpha * (0.65 + bass * 0.5)})`;
          ctx.beginPath();
          ctx.arc(px, py, p.size * p.z * (0.85 + bass * 0.45), 0, Math.PI * 2);
          ctx.fill();
        }

        for (let i = 0; i < pts.length; i++) {
          for (let j = i + 1; j < pts.length; j++) {
            const d = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y);
            if (d < 86) {
              ctx.strokeStyle = `hsla(${secHue}, 90%, 70%, ${(1 - d / 86) * (0.09 + bass * 0.2)})`;
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(pts[i].x, pts[i].y);
              ctx.lineTo(pts[j].x, pts[j].y);
              ctx.stroke();
            }
          }
        }
      }

      // Layer 4: Radial spectrum halo rays expanding from orb
      const rays = 72;
      for (let i = 0; i < rays; i++) {
        const ang = (i / rays) * Math.PI * 2 + phase * 0.14;
        const val = freqData[i % 64] / 255;
        const len = 10 + val * (minDim * 0.18);
        const r1 = orbR + 12;
        const r2 = r1 + len;
        ctx.strokeStyle = `hsla(${(baseHue + (i / rays) * 44) % 360}, 95%, 66%, ${0.2 + val * 0.55})`;
        ctx.lineWidth = 2.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
        ctx.lineTo(cx + Math.cos(ang) * r2, cy + Math.sin(ang) * r2);
        ctx.stroke();
      }

      // Layer 5: Morphing liquid plasma rings
      const ringCount = enable3D ? 3 : 1;
      for (let r = 0; r < ringCount; r++) {
        ctx.beginPath();
        const pts = 84;
        for (let i = 0; i <= pts; i++) {
          const ang = (i / pts) * Math.PI * 2;
          const bin = freqData[(i * 2 + r * 9) % 64] / 255;
          const wobble =
            Math.sin(ang * (3 + r) + phase * (1.1 + r * 0.35)) * (8 + bass * 18) +
            Math.cos(ang * 5 - phase * 0.85) * (4 + bin * 16);
          const rad = orbR + r * 16 + wobble;
          const x = cx + Math.cos(ang) * rad;
          const y = cy + Math.sin(ang) * rad;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle = `hsla(${(baseHue + r * 18) % 360}, 95%, ${72 - r * 8}%, ${0.76 - r * 0.18})`;
        ctx.lineWidth = r === 0 ? 2.5 : 1.5;
        ctx.stroke();
      }

      // Layer 6: Core 3D glowing volumetric sphere with integrated Album Cover synergy!
      const coverImg = coverImgRef.current;
      const sphereR = orbR * 0.94;
      if (coverImg && coverImg.complete && coverImg.naturalWidth > 0) {
        // 1. Soft outer plasma aura behind the glass cover sphere
        const auraGrad = ctx.createRadialGradient(cx, cy, sphereR * 0.65, cx, cy, sphereR * 1.18);
        auraGrad.addColorStop(0, `hsla(${secHue}, 95%, 62%, ${0.38 + bass * 0.35})`);
        auraGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.beginPath();
        ctx.arc(cx, cy, sphereR * 1.18, 0, Math.PI * 2);
        ctx.fillStyle = auraGrad;
        ctx.fill();

        // 2. Clipped album cover inside the 3D crystal orb (subtle parallax lens shift!)
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, sphereR, 0, Math.PI * 2);
        ctx.clip();

        const iw = coverImg.naturalWidth;
        const ih = coverImg.naturalHeight;
        const minSide = Math.min(iw, ih);
        const sx = (iw - minSide) / 2;
        const sy = (ih - minSide) / 2;
        const zoom = 1.08 + bass * 0.05;
        const drawR = sphereR * zoom;
        const lensShiftX = pState.x * 0.14;
        const lensShiftY = pState.y * 0.14;
        ctx.drawImage(
          coverImg,
          sx,
          sy,
          minSide,
          minSide,
          cx - drawR + lensShiftX,
          cy - drawR + lensShiftY,
          drawR * 2,
          drawR * 2
        );

        // 3. Volumetric 3D spherical shading (edge depth + warm plasma rim + top-left glass specular!)
        const depthGrad = ctx.createRadialGradient(
          cx - sphereR * 0.28,
          cy - sphereR * 0.3,
          sphereR * 0.08,
          cx,
          cy,
          sphereR
        );
        depthGrad.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
        depthGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0.0)');
        depthGrad.addColorStop(0.78, `hsla(${baseHue}, 85%, 24%, 0.28)`);
        depthGrad.addColorStop(1, 'rgba(10, 6, 12, 0.72)');
        ctx.fillStyle = depthGrad;
        ctx.fillRect(cx - sphereR, cy - sphereR, sphereR * 2, sphereR * 2);

        // Specular crescent highlight
        const specGrad = ctx.createRadialGradient(
          cx - sphereR * 0.34,
          cy - sphereR * 0.38,
          sphereR * 0.02,
          cx - sphereR * 0.28,
          cy - sphereR * 0.32,
          sphereR * 0.56
        );
        specGrad.addColorStop(0, 'rgba(255, 250, 240, 0.34)');
        specGrad.addColorStop(1, 'rgba(255, 250, 240, 0)');
        ctx.fillStyle = specGrad;
        ctx.fillRect(cx - sphereR, cy - sphereR, sphereR * 2, sphereR * 2);
        ctx.restore();

        // 4. Luminous rim ring fusing the cover with the plasma waves
        ctx.beginPath();
        ctx.arc(cx, cy, sphereR, 0, Math.PI * 2);
        ctx.strokeStyle = `hsla(${secHue}, 95%, 72%, ${0.55 + bass * 0.4})`;
        ctx.lineWidth = 2.4;
        ctx.stroke();
      } else {
        const coreGrad = ctx.createRadialGradient(
          cx - orbR * 0.28,
          cy - orbR * 0.3,
          orbR * 0.12,
          cx,
          cy,
          orbR
        );
        coreGrad.addColorStop(0, '#fff4df');
        coreGrad.addColorStop(0.32, `hsl(${secHue}, 96%, 60%)`);
        coreGrad.addColorStop(0.72, `hsl(${baseHue}, 90%, 46%)`);
        coreGrad.addColorStop(1, 'rgba(38, 6, 14, 0.92)');
        ctx.beginPath();
        ctx.arc(cx, cy, sphereR, 0, Math.PI * 2);
        ctx.fillStyle = coreGrad;
        ctx.fill();
      }

      animId = requestAnimationFrame(draw);
    };

    animId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
    };
  }, [analyser, isPlaying, enable3D]);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!touchStartRef.current) return;
    const dx = e.touches[0].clientX - touchStartRef.current.x;
    const dy = e.touches[0].clientY - touchStartRef.current.y;
    if (Math.abs(dx) > Math.abs(dy)) {
      const clamped = Math.max(-70, Math.min(70, dx * 0.45));
      setDragOffset(clamped);
      parallaxRef.current.tx = clamped * 0.7;
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!touchStartRef.current) return;
    const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
    const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
    touchStartRef.current = null;
    setDragOffset(0);
    parallaxRef.current.tx = 0;

    // Swipe RIGHT-TO-LEFT (dx < 0) -> Next track, Swipe LEFT-TO-RIGHT (dx > 0) -> Previous track
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) onNextWave();
      else onPrevWave();
    }
  };

  return (
    <>
      {/* Full-Viewport 3D Parallax Animation Canvas behind ALL UI */}
      <canvas ref={canvasRef} className="wave-viewport-canvas" aria-hidden="true" />

      {/* Transparent Foreground Overlay (floats on top of the full-screen 3D animation) */}
      <div
        className="wave-overlay-shell"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        <div className="wave-top-controls">
          <div className="wave-title-soul">
            Моя <span className="serif-italic">волна</span>
          </div>
          <div className="wave-char-pills">
            {WAVE_CHARS.map((c) => (
              <button
                key={c.id}
                className={`chip ${waveCharacter === c.id ? 'active' : ''}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onChangeCharacter(c.id);
                }}
                title={c.hint}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>

        {/* Center tap zone — mathematically locked 0px dead-center to the 3D sphere */}
        <div
          ref={centerTapRef}
          className="wave-center-tap"
          onClick={onStartOrToggleWave}
          style={{
            transform: `translateX(${dragOffset}px)`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
          title={isPlaying ? 'Нажми для паузы' : 'Нажми, чтобы включить'}
        >
          {!isPlaying && (
            <button
              className="wave-orb-center-btn"
              aria-label="Play"
              style={{
                margin: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Play size={34} color="#fff" style={{ marginLeft: 3 }} />
            </button>
          )}
        </div>

        {/* Clean frameless synergy row: [Dislike] — Track Title / Artist — [Like] + slim glowing seek bar */}
        <div
          className="wave-bottom-info"
          style={{
            transform: `translateX(${dragOffset * 0.6}px)`,
            width: '100%',
            maxWidth: 460,
            padding: '0 16px 14px',
          }}
        >
          {!waveHasTracks && isWaveActive ? (
            <div className="wave-empty-hint">
              Все доступные незнакомые треки уже прослушаны или скрыты
            </div>
          ) : (
            <>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 14,
                  width: '100%',
                  marginBottom: currentTrack ? 14 : 6,
                }}
              >
                {currentTrack && canRate && onDislike ? (
                  <button
                    className="icon-btn"
                    title="Не моё"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDislike();
                    }}
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: '50%',
                      flexShrink: 0,
                      background: 'rgba(255, 255, 255, 0.08)',
                      border: '1px solid rgba(255, 255, 255, 0.16)',
                      backdropFilter: 'blur(12px)',
                      color: 'rgba(255, 255, 255, 0.85)',
                    }}
                  >
                    <ThumbsDown size={18} />
                  </button>
                ) : (
                  currentTrack && <div style={{ width: 44, flexShrink: 0 }} />
                )}

                <div style={{ flex: 1, minWidth: 0, textAlign: 'center' }}>
                  <h2
                    className="wave-track-name"
                    style={{
                      fontSize: 'clamp(21px, 3vw, 28px)',
                      maxWidth: '100%',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      margin: 0,
                    }}
                  >
                    {currentTrack ? currentTrack.title : 'Коснись сферы, чтобы поймать поток'}
                  </h2>
                  <div
                    className="wave-track-sub"
                    style={{
                      fontSize: 14.5,
                      marginTop: 3,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {currentTrack ? currentTrack.artist : 'Персональный P2P-эфир'}
                  </div>
                </div>

                {currentTrack && canRate && onToggleLike ? (
                  <button
                    className="icon-btn"
                    title={isLiked ? 'Убрать из любимого' : 'В любимое'}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleLike();
                    }}
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: '50%',
                      flexShrink: 0,
                      background: isLiked ? 'rgba(255, 77, 109, 0.24)' : 'rgba(255, 255, 255, 0.08)',
                      border: isLiked
                        ? '1px solid rgba(255, 77, 109, 0.6)'
                        : '1px solid rgba(255, 255, 255, 0.16)',
                      boxShadow: isLiked ? '0 0 18px rgba(255, 77, 109, 0.35)' : 'none',
                      backdropFilter: 'blur(12px)',
                      color: isLiked ? '#ff4d6d' : 'rgba(255, 255, 255, 0.9)',
                    }}
                  >
                    <Heart size={18} fill={isLiked ? '#ff4d6d' : 'none'} />
                  </button>
                ) : (
                  currentTrack && <div style={{ width: 44, flexShrink: 0 }} />
                )}
              </div>

              {currentTrack && (
                <div style={{ width: '100%', maxWidth: 340, marginBottom: 10 }}>
                  <div
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!onSeek || !duration) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                      onSeek(ratio * duration);
                    }}
                    style={{
                      height: 16,
                      display: 'flex',
                      alignItems: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <div
                      style={{
                        width: '100%',
                        height: 4,
                        borderRadius: 999,
                        background: 'rgba(255, 255, 255, 0.16)',
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          width: `${duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0}%`,
                          height: '100%',
                          background: 'linear-gradient(90deg, #ff4d1a, #ffb347)',
                          borderRadius: 999,
                          boxShadow: '0 0 10px rgba(255, 110, 40, 0.7)',
                        }}
                      />
                    </div>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: 11,
                      color: 'rgba(255,255,255,0.58)',
                      marginTop: 1,
                    }}
                  >
                    <span>{fmtSec(currentTime)}</span>
                    <span>{fmtSec(duration)}</span>
                  </div>
                </div>
              )}

              <div className="wave-swipe-hint">← назад • свайп по экрану • дальше →</div>
            </>
          )}
        </div>
      </div>
    </>
  );
};
