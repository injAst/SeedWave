import React, { useEffect, useRef, useState } from 'react';
import { Heart, Music2, Pause, Play, SkipBack, SkipForward, ThumbsDown } from 'lucide-react';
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
  const stageRef = useRef<HTMLDivElement | null>(null);
  const discShellRef = useRef<HTMLDivElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const [dragOffset, setDragOffset] = useState(0);
  const [isMobileViewport, setIsMobileViewport] = useState(
    () => typeof window !== 'undefined' && window.innerWidth <= 768
  );
  const [tilt, setTilt] = useState<{ rx: number; ry: number }>({ rx: 0, ry: 0 });

  useEffect(() => {
    const onResize = () => setIsMobileViewport(window.innerWidth <= 768);
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Ultra-lightweight bass energy driver (desktop only with real WebAudio analyser; updates 1 CSS var at ~24fps, zero Canvas!)
  useEffect(() => {
    const el = discShellRef.current;
    if (!el) return;
    if (!isPlaying || !analyser || isMobileViewport || isTVMode) {
      el.style.setProperty('--wave-bass', '0');
      return;
    }

    const freqData = new Uint8Array(analyser.frequencyBinCount);
    let animId = 0;
    let lastTs = 0;
    let smoothBass = 0;

    const tick = (now: number) => {
      if (now - lastTs >= 40) {
        lastTs = now;
        analyser.getByteFrequencyData(freqData);
        let sum = 0;
        for (let i = 0; i < 8; i++) sum += freqData[i];
        const raw = sum / (8 * 255);
        smoothBass += (raw - smoothBass) * 0.35;
        el.style.setProperty('--wave-bass', smoothBass.toFixed(3));
      }
      animId = requestAnimationFrame(tick);
    };

    animId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(animId);
      el.style.setProperty('--wave-bass', '0');
    };
  }, [analyser, isPlaying, isMobileViewport, isTVMode]);

  // Subtle 3D tilt on desktop mouse move
  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!enable3D || isMobileViewport || isTVMode || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2;
    setTilt({ rx: -ny * 7, ry: nx * 7 });
  };

  const handleMouseLeave = () => {
    if (tilt.rx !== 0 || tilt.ry !== 0) setTilt({ rx: 0, ry: 0 });
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!touchStartRef.current) return;
    const dx = e.touches[0].clientX - touchStartRef.current.x;
    const dy = e.touches[0].clientY - touchStartRef.current.y;
    if (Math.abs(dx) > Math.abs(dy)) {
      setDragOffset(Math.max(-90, Math.min(90, dx * 0.55)));
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!touchStartRef.current) return;
    const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
    const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
    touchStartRef.current = null;
    setDragOffset(0);

    // Swipe RIGHT-TO-LEFT (dx < 0) -> Next track, Swipe LEFT-TO-RIGHT (dx > 0) -> Previous track
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) onNextWave();
      else onPrevWave();
    }
  };

  const showSkipArrows = !isMobileViewport || isTVMode;
  const pct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  return (
    <>
      {/* Pure GPU-Accelerated Ambient Aura Backdrop (0 Canvas redraws, silky 60fps on every phone!) */}
      <div className={`wave-aura-backdrop ${isPlaying ? 'playing' : ''}`} aria-hidden="true">
        {coverUrl ? (
          <div
            className="wave-aura-cover"
            style={{ backgroundImage: `url(${coverUrl})` }}
          />
        ) : (
          <div
            className="wave-aura-cover wave-aura-fallback"
            style={{ background: currentTrack?.coverGradient || undefined }}
          />
        )}
        <div className="wave-aura-blob wave-aura-blob-1" />
        <div className="wave-aura-blob wave-aura-blob-2" />
        <div className="wave-aura-vignette" />
      </div>

      {/* Interactive Foreground Stage */}
      <div
        ref={stageRef}
        className="wave-overlay-shell"
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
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

        {/* Centerpiece: Living Spinning Vinyl & Cover Disc (pure GPU CSS, no center pause icon blocking artwork!) */}
        <div
          ref={discShellRef}
          className={`wave-vinyl-stage ${isPlaying ? 'playing' : 'paused'}`}
          onClick={onStartOrToggleWave}
          title={isPlaying ? 'Нажми для паузы' : 'Нажми, чтобы включить'}
          style={{
            transform: `translate3d(${dragOffset}px, 0, 0) rotate(${dragOffset * 0.08}deg)`,
          }}
        >
          {/* Orbiting luminous sound rings */}
          <div className="wave-orbit-ring wave-orbit-ring-1" />
          <div className="wave-orbit-ring wave-orbit-ring-2" />
          <div className="wave-disc-glow" />

          {/* 3D tiltable vinyl record housing */}
          <div
            className="wave-vinyl-tilt"
            style={{
              transform:
                tilt.rx || tilt.ry
                  ? `perspective(900px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`
                  : undefined,
            }}
          >
            <div className={`wave-vinyl-disc ${isPlaying ? 'spinning' : ''}`}>
              {coverUrl ? (
                <img src={coverUrl} alt={currentTrack?.title || 'Cover'} className="wave-vinyl-cover" draggable={false} />
              ) : (
                <div
                  className="wave-vinyl-cover wave-vinyl-placeholder"
                  style={{ background: currentTrack?.coverGradient || 'linear-gradient(135deg, #ff4d1a, #7f1d1d)' }}
                >
                  <Music2 size={56} color="rgba(255,255,255,0.82)" />
                </div>
              )}
              {/* Realistic vinyl micro-grooves + diagonal glass sheen */}
              <div className="wave-vinyl-grooves" />
              <div className="wave-vinyl-sheen" />
              {/* Precision metallic spindle hole */}
              <div className="wave-vinyl-spindle">
                <div className="wave-vinyl-spindle-core" />
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Info + Seek Bar + Unified Controls */}
        <div
          className="wave-bottom-info"
          style={{
            transform: `translate3d(${dragOffset * 0.45}px, 0, 0)`,
            width: '100%',
            maxWidth: 460,
            padding: '0 16px 10px',
          }}
        >
          {!waveHasTracks && isWaveActive ? (
            <div className="wave-empty-hint">
              Все доступные незнакомые треки уже прослушаны или скрыты
            </div>
          ) : (
            <>
              {/* Track Title & Artist */}
              <div style={{ width: '100%', textAlign: 'center', marginBottom: currentTrack ? 12 : 6 }}>
                <h2
                  className="wave-track-name"
                  style={{
                    fontSize: 'clamp(20px, 3vw, 27px)',
                    maxWidth: '100%',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    margin: 0,
                  }}
                >
                  {currentTrack ? currentTrack.title : 'Коснись пластинки, чтобы поймать поток'}
                </h2>
                <div
                  className="wave-track-sub"
                  style={{
                    fontSize: 14,
                    marginTop: 3,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    color: 'rgba(255, 255, 255, 0.72)',
                  }}
                >
                  {currentTrack ? currentTrack.artist : 'Персональный P2P-эфир'}
                </div>
              </div>

              {/* Slim Glowing Seek Bar */}
              {currentTrack && (
                <div style={{ width: '100%', maxWidth: 360, marginBottom: 14 }}>
                  <div
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!onSeek || !duration) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                      onSeek(ratio * duration);
                    }}
                    style={{
                      height: 18,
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
                          width: `${pct}%`,
                          height: '100%',
                          background: 'linear-gradient(90deg, #ff4d1a, #ffb347)',
                          borderRadius: 999,
                          boxShadow: '0 0 10px rgba(255, 110, 40, 0.75)',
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

              {/* Unified Control Row: [Dislike] ([Prev]) [Play/Pause] ([Next]) [Like] */}
              <div className="wave-controls-bar" onClick={(e) => e.stopPropagation()}>
                {currentTrack && canRate && onDislike ? (
                  <button
                    className="wave-ctrl-btn"
                    title="Не моё"
                    onClick={onDislike}
                  >
                    <ThumbsDown size={18} />
                  </button>
                ) : (
                  <div className="wave-ctrl-spacer" />
                )}

                {showSkipArrows && (
                  <button
                    className="wave-ctrl-btn"
                    title="Предыдущий трек"
                    onClick={onPrevWave}
                  >
                    <SkipBack size={20} />
                  </button>
                )}

                <button
                  className="wave-ctrl-btn wave-ctrl-play"
                  title={isPlaying ? 'Пауза' : 'Играть'}
                  onClick={onStartOrToggleWave}
                  aria-label={isPlaying ? 'Пауза' : 'Играть'}
                >
                  {isPlaying ? (
                    <Pause size={24} color="#fff" fill="#fff" />
                  ) : (
                    <Play size={24} color="#fff" fill="#fff" style={{ marginLeft: 3 }} />
                  )}
                </button>

                {showSkipArrows && (
                  <button
                    className="wave-ctrl-btn"
                    title="Следующий трек"
                    onClick={onNextWave}
                  >
                    <SkipForward size={20} />
                  </button>
                )}

                {currentTrack && canRate && onToggleLike ? (
                  <button
                    className={`wave-ctrl-btn ${isLiked ? 'liked' : ''}`}
                    title={isLiked ? 'Убрать из любимого' : 'В любимое'}
                    onClick={onToggleLike}
                  >
                    <Heart size={18} fill={isLiked ? '#ff4d6d' : 'none'} />
                  </button>
                ) : (
                  <div className="wave-ctrl-spacer" />
                )}
              </div>

              {isMobileViewport && !isTVMode && (
                <div className="wave-swipe-hint">← назад • свайп по экрану • дальше →</div>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
};
