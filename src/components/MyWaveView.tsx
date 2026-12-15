import React, { useEffect, useRef, useState } from 'react';
import {
  Heart,
  Music2,
  Pause,
  Play,
  Shuffle,
  SkipBack,
  SkipForward,
  ThumbsDown,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { SwarmTrack, WaveCharacter } from '../types';

interface MyWaveViewProps {
  analyser: AnalyserNode | null;
  currentTrack: SwarmTrack | null;
  coverUrl?: string;
  ambientColors?: [string, string] | null;
  isPlaying: boolean;
  isWaveActive: boolean;
  waveCharacter: WaveCharacter;
  waveHasTracks: boolean;
  enable3D: boolean;
  isTVMode?: boolean;
  currentTime?: number;
  duration?: number;
  volume?: number;
  isLiked?: boolean;
  canRate?: boolean;
  onStartOrToggleWave: () => void;
  onChangeCharacter: (c: WaveCharacter) => void;
  onShakeWave?: () => void;
  onNextWave: () => void;
  onPrevWave: () => void;
  onSeek?: (sec: number) => void;
  onChangeVolume?: (v: number) => void;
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
  { id: 'chill', label: 'Спокойнее', hint: 'Более спокойный и мягкий темп' },
  { id: 'energetic', label: 'Бодрее', hint: 'Энергичный ритм и высокий BPM' },
];

export const MyWaveView: React.FC<MyWaveViewProps> = ({
  analyser,
  currentTrack,
  coverUrl,
  ambientColors,
  isPlaying,
  isWaveActive,
  waveCharacter,
  waveHasTracks,
  enable3D,
  isTVMode = false,
  currentTime = 0,
  duration = 0,
  volume = 0.85,
  isLiked = false,
  canRate = false,
  onStartOrToggleWave,
  onChangeCharacter,
  onShakeWave,
  onNextWave,
  onPrevWave,
  onSeek,
  onChangeVolume,
  onToggleLike,
  onDislike,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const centerRef = useRef<HTMLDivElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const prevVolRef = useRef<number>(volume > 0 ? volume : 0.85);
  const [dragOffset, setDragOffset] = useState(0);
  const [shaking, setShaking] = useState(false);
  const [volOpen, setVolOpen] = useState(false);
  const [slideDir, setSlideDir] = useState<'next' | 'prev'>('next');
  const [isMobileViewport, setIsMobileViewport] = useState(
    () => typeof window !== 'undefined' && window.innerWidth <= 768
  );
  const [tilt, setTilt] = useState<{ rx: number; ry: number }>({ rx: 0, ry: 0 });

  useEffect(() => {
    const onResize = () => setIsMobileViewport(window.innerWidth <= 768);
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (volume > 0) prevVolRef.current = volume;
  }, [volume]);

  // Ultra-lightweight bass energy driver (desktop only with real WebAudio analyser; updates 1 CSS var at ~24fps, zero Canvas!)
  useEffect(() => {
    const el = centerRef.current;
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
    setTilt({ rx: -ny * 8, ry: nx * 8 });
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
      setDragOffset(Math.max(-96, Math.min(96, dx * 0.58)));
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
      if (dx < 0) {
        setSlideDir('next');
        onNextWave();
      } else {
        setSlideDir('prev');
        onPrevWave();
      }
    }
  };

  const handleNextClick = () => {
    setSlideDir('next');
    onNextWave();
  };

  const handlePrevClick = () => {
    setSlideDir('prev');
    onPrevWave();
  };

  const triggerShake = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!onShakeWave) return;
    setShaking(true);
    onShakeWave();
    window.setTimeout(() => setShaking(false), 520);
  };

  const showDesktopTransport = !isMobileViewport || isTVMode;
  const pct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  // Dynamic real dominant cover colors for the liquid aura & glowing card shadow
  const auraVars = {
    ['--wave-c1' as any]: ambientColors?.[0] || 'rgba(255, 88, 34, 0.62)',
    ['--wave-c2' as any]: ambientColors?.[1] || 'rgba(255, 178, 66, 0.48)',
  } as React.CSSProperties;

  return (
    <>
      {/* Pure GPU-Accelerated Ambient Aura Backdrop driven by real Cover Colors */}
      <div
        className={`wave-aura-backdrop ${isPlaying ? 'playing' : ''}`}
        style={auraVars}
        aria-hidden="true"
      >
        {coverUrl ? (
          <div
            key={coverUrl}
            className="wave-aura-cover wave-cover-fade"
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
        style={auraVars}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        {/* Top Controls tucked cleanly at the very top */}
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
            {onShakeWave && (
              <button
                className={`chip wave-shake-btn ${shaking ? 'shaking' : ''}`}
                onClick={triggerShake}
                title="Встряхнуть Мою волну — мгновенно обновить поток"
              >
                <Shuffle size={13} />
                <span>Встряхнуть</span>
              </button>
            )}
          </div>
        </div>

        {/* Centered Hero Cluster: Larger Floating Cover + Snug Capsule & Controls right underneath */}
        <div className="wave-hero-cluster">
          <div
            ref={centerRef}
            className={`wave-liquid-stage ${isPlaying ? 'playing' : 'paused'} ${shaking ? 'shaking' : ''}`}
            onClick={isMobileViewport && !isTVMode ? onStartOrToggleWave : undefined}
            title={isMobileViewport && !isTVMode ? (isPlaying ? 'Нажми для паузы' : 'Нажми, чтобы включить') : undefined}
            style={{
              cursor: isMobileViewport && !isTVMode ? 'pointer' : 'default',
              transform: `translate3d(${dragOffset}px, 0, 0) rotate(${dragOffset * 0.06}deg)`,
            }}
          >
            {/* Organic morphing liquid cloud layers behind the artwork */}
            <div className="wave-nebula-cloud wave-nebula-1" />
            <div className="wave-nebula-cloud wave-nebula-2" />
            <div className="wave-nebula-cloud wave-nebula-3" />

            {/* Gentle expanding sonar rings when playing */}
            <div className="wave-sonar-ring wave-sonar-1" />
            <div className="wave-sonar-ring wave-sonar-2" />

            {/* 3D Tiltable Floating Rounded Glass Artwork with directional track-switch animation */}
            <div
              className="wave-cover-tilt"
              style={{
                transform:
                  tilt.rx || tilt.ry
                    ? `perspective(960px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`
                    : undefined,
              }}
            >
              <div
                key={currentTrack?.hash || 'empty-card'}
                className={`wave-cover-card ${slideDir === 'prev' ? 'wave-enter-prev' : 'wave-enter-next'}`}
              >
                {coverUrl ? (
                  <img
                    src={coverUrl}
                    alt={currentTrack?.title || 'Cover'}
                    className="wave-cover-img"
                    draggable={false}
                  />
                ) : (
                  <div
                    className="wave-cover-img wave-cover-placeholder"
                    style={{ background: currentTrack?.coverGradient || 'linear-gradient(135deg, #ff4d1a, #7f1d1d)' }}
                  >
                    <Music2 size={64} color="rgba(255,255,255,0.85)" />
                  </div>
                )}
                <div className="wave-cover-sheen" />

                {/* Subtle living 4-bar equalizer badge when playing */}
                {isPlaying && (
                  <div className="wave-cover-eq" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                    <span />
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Bottom Glass Track-Progress Capsule + Desktop-only Transport Controls (pulled snugly under cover) */}
          <div
            className="wave-bottom-info"
            style={{
              transform: `translate3d(${dragOffset * 0.4}px, 0, 0)`,
              width: '100%',
              maxWidth: 560,
              padding: '0 14px',
            }}
          >
            {!waveHasTracks && isWaveActive ? (
              <div className="wave-empty-hint">
                Все доступные незнакомые треки уже прослушаны или скрыты
              </div>
            ) : (
              <>
                {/* Row 1: [Vertical Volume (Desktop)] [Dislike] — [Glass Progress Capsule: Artist — Title] — [Like] */}
                <div className="wave-capsule-row" onClick={(e) => e.stopPropagation()}>
                  {!isMobileViewport && !isTVMode && onChangeVolume && (
                    <div
                      className="wave-vol-anchor"
                      onMouseEnter={() => setVolOpen(true)}
                      onMouseLeave={() => setVolOpen(false)}
                    >
                      <button
                        className="wave-ctrl-btn wave-ctrl-sm"
                        title={volume === 0 ? 'Включить звук' : 'Громкость'}
                        onClick={() => onChangeVolume(volume === 0 ? prevVolRef.current || 0.8 : 0)}
                      >
                        {volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
                      </button>
                      {volOpen && (
                        <div className="wave-vol-popover-v">
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.02}
                            value={volume}
                            onChange={(e) => onChangeVolume(parseFloat(e.target.value))}
                            className="wave-vol-slider-v"
                            aria-label="Громкость"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {currentTrack && canRate && onDislike ? (
                    <button
                      className="wave-ctrl-btn wave-ctrl-sm"
                      title="Не моё"
                      onClick={() => {
                        setSlideDir('next');
                        onDislike();
                      }}
                    >
                      <ThumbsDown size={16} />
                    </button>
                  ) : null}

                  {/* Glass Track Progress Capsule (click anywhere to seek!) */}
                  <div
                    className="wave-track-capsule"
                    onClick={(e) => {
                      if (!onSeek || !duration) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                      onSeek(ratio * duration);
                    }}
                    title={currentTrack ? 'Нажми в любом месте, чтобы перемотать' : undefined}
                  >
                    <div className="wave-capsule-fill" style={{ width: `${pct}%` }} />
                    <div className="wave-capsule-content">
                      {currentTrack ? (
                        <>
                          <span className="wave-capsule-time">{fmtSec(currentTime)}</span>
                          <span
                            key={currentTrack.hash}
                            className={`wave-capsule-label ${slideDir === 'prev' ? 'wave-text-prev' : 'wave-text-next'}`}
                          >
                            <span className="wave-capsule-artist">{currentTrack.artist}</span>
                            <span className="wave-capsule-sep"> — </span>
                            <span className="wave-capsule-title">{currentTrack.title}</span>
                          </span>
                          <span className="wave-capsule-time">{fmtSec(duration)}</span>
                        </>
                      ) : (
                        <span className="wave-capsule-label">
                          <span className="wave-capsule-title">Коснись экрана, чтобы поймать поток</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {currentTrack && canRate && onToggleLike ? (
                    <button
                      className={`wave-ctrl-btn wave-ctrl-sm ${isLiked ? 'liked' : ''}`}
                      title={isLiked ? 'Убрать из любимого (L)' : 'В любимое (L)'}
                      onClick={onToggleLike}
                    >
                      <Heart size={16} fill={isLiked ? '#ff4d6d' : 'none'} />
                    </button>
                  ) : null}
                </div>

                {/* Row 2: Desktop / TV Transport Buttons (hidden on phone — tap anywhere to play/pause, swipe to skip!) */}
                {showDesktopTransport ? (
                  <div className="wave-controls-bar" onClick={(e) => e.stopPropagation()}>
                    <button
                      className="wave-ctrl-btn"
                      title="Предыдущий трек (←)"
                      onClick={handlePrevClick}
                    >
                      <SkipBack size={20} />
                    </button>

                    <button
                      className="wave-ctrl-btn wave-ctrl-play"
                      title={isPlaying ? 'Пауза (Пробел)' : 'Играть (Пробел)'}
                      onClick={onStartOrToggleWave}
                      aria-label={isPlaying ? 'Пауза' : 'Играть'}
                    >
                      {isPlaying ? (
                        <Pause size={24} color="#fff" fill="#fff" />
                      ) : (
                        <Play size={24} color="#fff" fill="#fff" style={{ marginLeft: 3 }} />
                      )}
                    </button>

                    <button
                      className="wave-ctrl-btn"
                      title="Следующий трек (→)"
                      onClick={handleNextClick}
                    >
                      <SkipForward size={20} />
                    </button>
                  </div>
                ) : (
                  <div className="wave-swipe-hint">тап — пауза • свайп — переключить</div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </>
  );
};
