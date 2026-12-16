import React, { useRef, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  Heart,
  ThumbsDown,
  Volume2,
  VolumeX,
  ChevronDown,
  ListMusic,
  Music2,
} from 'lucide-react';
import { RepeatMode, SwarmTrack } from '../types';

interface PlayerWidgetModalProps {
  tracks: SwarmTrack[];
  currentTrack: SwarmTrack | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  shuffle: boolean;
  repeat: RepeatMode;
  isLiked: boolean;
  covers: Record<string, string>;
  loadCovers: boolean;
  ambientColors?: [string, string] | null;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onVolumeChange: (v: number) => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleFavorite: (hash: string) => void;
  onDislike?: (hash: string) => void;
  onSelectTrack: (t: SwarmTrack) => void;
  onClose: () => void;
}

function fmt(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`;
}

export const PlayerWidgetModal: React.FC<PlayerWidgetModalProps> = ({
  tracks,
  currentTrack,
  isPlaying,
  currentTime,
  duration,
  volume,
  shuffle,
  repeat,
  isLiked,
  covers,
  loadCovers,
  ambientColors,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleShuffle,
  onCycleRepeat,
  onToggleFavorite,
  onDislike,
  onSelectTrack,
  onClose,
}) => {
  const [prevVol, setPrevVol] = useState(0.85);
  const [showQueue, setShowQueue] = useState(false);
  const [coverSwipeDx, setCoverSwipeDx] = useState(0);
  const [scrubPct, setScrubPct] = useState<number | null>(null);

  const touchRef = useRef<{ x: number; y: number; mode: 'none' | 'h' | 'v' }>({ x: 0, y: 0, mode: 'none' });
  const seekBarRef = useRef<HTMLDivElement | null>(null);

  if (!currentTrack) return null;

  const totalDur = duration || currentTrack.duration || 1;
  const displayPct =
    scrubPct !== null ? scrubPct : Math.max(0, Math.min(100, (currentTime / totalDur) * 100));
  const displayTime = scrubPct !== null ? (scrubPct / 100) * totalDur : currentTime;
  const volPct = Math.round(volume * 100);
  const cUrl = loadCovers ? covers[currentTrack.hash] : undefined;
  const glowA = ambientColors?.[0] || '#ff5c1a';
  const glowB = ambientColors?.[1] || '#991b1b';

  const activeIdx = Math.max(0, tracks.findIndex((t) => t.hash === currentTrack.hash));
  const upcomingTracks = React.useMemo(() => {
    if (tracks.length <= 1) return tracks;
    const after = tracks.slice(activeIdx + 1, activeIdx + 25);
    const before = after.length < 12 ? tracks.slice(0, Math.min(activeIdx, 12 - after.length)) : [];
    return [currentTrack, ...after, ...before];
  }, [tracks, activeIdx, currentTrack]);

  const toggleMute = () => {
    if (volume > 0) {
      setPrevVol(volume);
      onVolumeChange(0);
    } else {
      onVolumeChange(prevVol || 0.8);
    }
  };

  const calcPctFromClientX = (clientX: number) => {
    const el = seekBarRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    return Math.max(0, Math.min(100, ((clientX - rect.left) / Math.max(1, rect.width)) * 100));
  };

  const handleSeekPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const pct = calcPctFromClientX(e.clientX);
    setScrubPct(pct);
  };

  const handleSeekPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (scrubPct === null) return;
    setScrubPct(calcPctFromClientX(e.clientX));
  };

  const handleSeekPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (scrubPct === null) return;
    const pct = calcPctFromClientX(e.clientX);
    setScrubPct(null);
    onSeek((pct / 100) * totalDur);
  };

  return (
    <div
      className="fs-player-backdrop"
      style={{ ['--fs-glow-a' as any]: glowA, ['--fs-glow-b' as any]: glowB }}
      onClick={onClose}
    >
      <div className="fs-player-aura" aria-hidden="true" />
      <div
        className="fs-player-sheet"
        onClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => {
          if (showQueue) return;
          touchRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, mode: 'none' };
        }}
        onTouchMove={(e) => {
          if (showQueue) return;
          const dx = e.touches[0].clientX - touchRef.current.x;
          const dy = e.touches[0].clientY - touchRef.current.y;
          if (touchRef.current.mode === 'none' && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
            touchRef.current.mode = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v';
          }
          if (touchRef.current.mode === 'h') {
            setCoverSwipeDx(Math.max(-90, Math.min(90, dx * 0.55)));
          }
        }}
        onTouchEnd={(e) => {
          if (showQueue) return;
          const dx = e.changedTouches[0].clientX - touchRef.current.x;
          const dy = e.changedTouches[0].clientY - touchRef.current.y;
          const mode = touchRef.current.mode;
          touchRef.current.mode = 'none';
          setCoverSwipeDx(0);
          if (mode === 'h' && Math.abs(dx) > 44) {
            if (dx < 0) onNext();
            else onPrev();
          } else if (mode === 'v' && dy > 95) {
            onClose();
          }
        }}
      >
        {/* Top bar */}
        <div className="fs-player-top">
          <button type="button" className="fs-top-btn" onClick={onClose} aria-label="Свернуть плеер">
            <ChevronDown size={22} />
          </button>
          <div className="fs-top-title">
            <span className="fs-top-kicker">СЕЙЧАС ИГРАЕТ</span>
            <span className="fs-top-sub">Сидов: {currentTrack.seedsCount}</span>
          </div>
          <button
            type="button"
            className={`fs-top-btn ${showQueue ? 'active' : ''}`}
            onClick={() => setShowQueue((v) => !v)}
            aria-label="Очередь"
            title="Далее в очереди"
          >
            <ListMusic size={19} />
          </button>
        </div>

        {showQueue ? (
          <div className="fs-queue-panel">
            <div className="fs-queue-head">
              <span>Далее в очереди</span>
              <span>{tracks.length} трек.</span>
            </div>
            <div className="fs-queue-list">
              {upcomingTracks.map((t) => {
                const active = t.hash === currentTrack.hash;
                const thumbUrl = loadCovers ? covers[t.hash] : undefined;
                return (
                  <button
                    key={t.hash}
                    type="button"
                    className={`fs-queue-row ${active ? 'active' : ''}`}
                    onClick={() => {
                      onSelectTrack(t);
                      setShowQueue(false);
                    }}
                  >
                    <div
                      className="fs-queue-cover"
                      style={{ background: thumbUrl ? `url(${thumbUrl}) center/cover` : t.coverGradient }}
                    >
                      {!thumbUrl && <Music2 size={15} color="rgba(255,255,255,0.8)" />}
                    </div>
                    <div className="fs-queue-meta">
                      <div className="fs-queue-title">{t.title}</div>
                      <div className="fs-queue-artist">{t.artist}</div>
                    </div>
                    <span className="fs-queue-dur">{fmt(t.duration)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <>
            {/* Hero Floating Rounded Glass Cover */}
            <div className="fs-cover-stage">
              <div
                className={`fs-cover-card ${isPlaying ? 'playing' : 'paused'}`}
                style={{
                  background: cUrl ? `url(${cUrl}) center/cover` : currentTrack.coverGradient,
                  transform: coverSwipeDx
                    ? `translate3d(${coverSwipeDx}px, 0, 0) scale(${isPlaying ? 1 : 0.94})`
                    : undefined,
                }}
              >
                {!cUrl && <Music2 size={64} color="rgba(255,255,255,0.82)" />}
              </div>
            </div>

            {/* Track Meta + Dislike / Like */}
            <div className="fs-meta-row">
              <div className="fs-meta-text">
                <h2 className="fs-track-title">{currentTrack.title}</h2>
                <div className="fs-track-artist">{currentTrack.artist}</div>
              </div>
              <div className="fs-meta-actions">
                {onDislike && (
                  <button
                    type="button"
                    className="fs-circle-btn"
                    onClick={() => onDislike(currentTrack.hash)}
                    title="Не нравится"
                    aria-label="Не нравится"
                  >
                    <ThumbsDown size={18} />
                  </button>
                )}
                <button
                  type="button"
                  className={`fs-circle-btn ${isLiked ? 'liked' : ''}`}
                  onClick={() => onToggleFavorite(currentTrack.hash)}
                  title={isLiked ? 'Убрать из любимого' : 'В любимое'}
                  aria-label="Нравится"
                >
                  <Heart size={19} fill={isLiked ? 'currentColor' : 'none'} />
                </button>
              </div>
            </div>

            {/* Pointer-Scrubbable Progress Bar */}
            <div className="fs-progress-block">
              <div
                ref={seekBarRef}
                className={`fs-seek-track ${scrubPct !== null ? 'scrubbing' : ''}`}
                onPointerDown={handleSeekPointerDown}
                onPointerMove={handleSeekPointerMove}
                onPointerUp={handleSeekPointerUp}
                onPointerCancel={() => setScrubPct(null)}
              >
                <div className="fs-seek-bg">
                  <div className="fs-seek-fill" style={{ width: `${displayPct}%` }} />
                </div>
                <div className="fs-seek-thumb" style={{ left: `${displayPct}%` }} />
              </div>
              <div className="fs-times">
                <span>{fmt(displayTime)}</span>
                <span>-{fmt(Math.max(0, totalDur - displayTime))}</span>
              </div>
            </div>

            {/* Primary Transport Controls */}
            <div className="fs-transport">
              <button
                type="button"
                className={`fs-ctrl-btn ${shuffle ? 'active' : ''}`}
                onClick={onToggleShuffle}
                title="Перемешать"
                aria-label="Перемешать"
              >
                <Shuffle size={19} />
              </button>
              <button
                type="button"
                className="fs-ctrl-btn skip"
                onClick={onPrev}
                title="Предыдущий"
                aria-label="Предыдущий"
              >
                <SkipBack size={25} fill="currentColor" />
              </button>
              <button
                type="button"
                className="fs-play-btn"
                onClick={onTogglePlay}
                title={isPlaying ? 'Пауза' : 'Воспроизвести'}
                aria-label={isPlaying ? 'Пауза' : 'Воспроизвести'}
              >
                {isPlaying ? <Pause size={28} fill="currentColor" /> : <Play size={28} fill="currentColor" style={{ marginLeft: 3 }} />}
              </button>
              <button
                type="button"
                className="fs-ctrl-btn skip"
                onClick={onNext}
                title="Следующий"
                aria-label="Следующий"
              >
                <SkipForward size={25} fill="currentColor" />
              </button>
              <button
                type="button"
                className={`fs-ctrl-btn ${repeat !== 'off' ? 'active' : ''}`}
                onClick={onCycleRepeat}
                title="Повтор"
                aria-label="Повтор"
              >
                {repeat === 'one' ? <Repeat1 size={19} /> : <Repeat size={19} />}
              </button>
            </div>

            {/* Desktop Volume Row (auto-hidden on touch phones) */}
            <div className="fs-volume-row">
              <button type="button" className="fs-vol-btn" onClick={toggleMute} aria-label="Звук">
                {volume === 0 ? <VolumeX size={17} /> : <Volume2 size={17} />}
              </button>
              <input
                type="range"
                className="vivid-volume-slider fs-vol-slider"
                style={{ ['--vol' as any]: `${volPct}%` }}
                min={0}
                max={1}
                step={0.01}
                value={volume}
                onChange={(e) => onVolumeChange(Number(e.target.value))}
                aria-label="Громкость"
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
};
