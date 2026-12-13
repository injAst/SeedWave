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
  Volume2,
  VolumeX,
  X,
  ChevronLeft,
  ChevronRight,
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
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onVolumeChange: (v: number) => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleFavorite: (hash: string) => void;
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
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleShuffle,
  onCycleRepeat,
  onToggleFavorite,
  onSelectTrack,
  onClose,
}) => {
  const [prevVol, setPrevVol] = useState(0.85);
  const [isCompact, setIsCompact] = useState(() => typeof window !== 'undefined' && window.innerWidth <= 640);
  const touchStartX = useRef<number | null>(null);
  const touchStartY = useRef<number | null>(null);

  React.useEffect(() => {
    const onResize = () => setIsCompact(window.innerWidth <= 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  if (!currentTrack) return null;

  const activeIdx = Math.max(0, tracks.findIndex((t) => t.hash === currentTrack.hash));
  const peaks =
    currentTrack.waveformPeaks.length > 0
      ? currentTrack.waveformPeaks
      : Array.from({ length: 56 }, (_, i) => 0.25 + 0.65 * Math.abs(Math.sin(i * 0.45)));
  const progressRatio = duration > 0 ? Math.max(0, Math.min(1, currentTime / duration)) : 0;
  const volPct = Math.round(volume * 100);
  const totalMin = Math.max(1, Math.round(tracks.reduce((acc, t) => acc + (t.duration || 0), 0) / 60));

  const toggleMute = () => {
    if (volume > 0) {
      setPrevVol(volume);
      onVolumeChange(0);
    } else {
      onVolumeChange(prevVol || 0.8);
    }
  };

  return (
    <div className="modal-backdrop player-modal-bg" onClick={onClose}>
      <div className="unified-player-shell" onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn unified-close" onClick={onClose} aria-label="Закрыть плеер">
          <X size={18} />
        </button>

        {/* TOP: True 3D Perspective Cover-Flow Carousel */}
        <div
          className="u-carousel"
          onTouchStart={(e) => {
            touchStartX.current = e.touches[0].clientX;
            touchStartY.current = e.touches[0].clientY;
          }}
          onTouchEnd={(e) => {
            if (touchStartX.current === null || touchStartY.current === null) return;
            const dx = e.changedTouches[0].clientX - touchStartX.current;
            const dy = e.changedTouches[0].clientY - touchStartY.current;
            touchStartX.current = null;
            touchStartY.current = null;
            if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy)) {
              if (dx > 0) onPrev();
              else onNext();
            }
          }}
        >
          <button className="cf-nav-btn left" onClick={onPrev} aria-label="Предыдущий">
            <ChevronLeft size={18} />
          </button>

          {tracks.map((t, idx) => {
            const n = tracks.length;
            let diff = idx - activeIdx;
            if (diff > n / 2) diff -= n;
            if (diff < -n / 2) diff += n;
            const maxVisible = isCompact ? 1 : 2;
            if (Math.abs(diff) > maxVisible) return null;

            const isCenter = diff === 0;
            const cUrl = loadCovers ? covers[t.hash] : undefined;
            const stepX = isCompact ? 96 : 138;
            const tx = diff * stepX;
            const tz = isCenter ? 32 : -Math.abs(diff) * (isCompact ? 48 : 65);
            const rotY = diff * (isCompact ? -22 : -26);
            const sc = isCenter ? 1 : Math.abs(diff) === 1 ? (isCompact ? 0.8 : 0.82) : 0.68;

            return (
              <div
                key={t.hash}
                className={`p3-card ${isCenter ? 'center' : ''}`}
                style={{
                  transform: `translateX(${tx}px) translateZ(${tz}px) rotateY(${rotY}deg) scale(${sc})`,
                  zIndex: 10 - Math.abs(diff),
                  opacity: isCenter ? 1 : Math.abs(diff) === 1 ? 0.78 : 0.42,
                }}
                onClick={() => (isCenter ? onTogglePlay() : onSelectTrack(t))}
              >
                <div
                  className="p3-card-img"
                  style={{
                    background: cUrl ? `url(${cUrl}) center/cover` : t.coverGradient,
                  }}
                >
                  {!cUrl && <Music2 size={42} color="rgba(255,255,255,0.85)" />}
                </div>
                <div className="p3-card-body">
                  <div className="p3-card-title">{t.title}</div>
                  <div className="p3-card-artist">{t.artist}</div>
                </div>
              </div>
            );
          })}

          <button className="cf-nav-btn right" onClick={onNext} aria-label="Следующий">
            <ChevronRight size={18} />
          </button>
        </div>

        {/* BOTTOM: Unified Frosted Glass Control Panel (Waveform + Controls + Vivid Volume + Up Next) */}
        <div className="p2-widget-card unified-control-panel">
          <div className="p2-header-row">
            <div style={{ minWidth: 0 }}>
              <h2 className="p2-title">{currentTrack.title}</h2>
              <div className="p2-artist">
                {currentTrack.artist} • Сидов: {currentTrack.seedsCount}
              </div>
            </div>
            <button
              className={`icon-btn ${isLiked ? 'btn-liked-icon' : ''}`}
              onClick={() => onToggleFavorite(currentTrack.hash)}
              title={isLiked ? 'Убрать из любимого' : 'В любимое'}
            >
              <Heart size={18} fill={isLiked ? 'currentColor' : 'none'} />
            </button>
          </div>

          {/* Interactive Waveform Scrubber */}
          <div
            className="p2-waveform"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const r = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              onSeek(r * (duration || currentTrack.duration || 1));
            }}
          >
            {peaks.slice(0, 56).map((pk, i, arr) => {
              const played = i / arr.length <= progressRatio;
              return (
                <span
                  key={i}
                  className={`p2-wf-bar ${played ? 'played' : ''}`}
                  style={{ height: `${Math.max(16, Math.round(pk * 100))}%` }}
                />
              );
            })}
          </div>
          <div className="p2-times">
            <span>{fmt(currentTime)}</span>
            <span>-{fmt(Math.max(0, (duration || currentTrack.duration) - currentTime))}</span>
          </div>

          {/* Controls + Vivid Volume Row */}
          <div className="unified-controls-grid">
            <div className="p2-controls">
              <button
                className={`pill-ctrl-btn ${shuffle ? 'ctrl-active' : ''}`}
                onClick={onToggleShuffle}
                title="Перемешать"
              >
                <Shuffle size={17} />
              </button>
              <button className="pill-ctrl-btn" onClick={onPrev} title="Предыдущий">
                <SkipBack size={20} />
              </button>
              <button className="p2-play-circle" onClick={onTogglePlay} title="Play / Pause">
                {isPlaying ? <Pause size={24} color="#09090b" /> : <Play size={24} color="#09090b" />}
              </button>
              <button className="pill-ctrl-btn" onClick={onNext} title="Следующий">
                <SkipForward size={20} />
              </button>
              <button
                className={`pill-ctrl-btn ${repeat !== 'off' ? 'ctrl-active' : ''}`}
                onClick={onCycleRepeat}
                title="Повтор"
              >
                {repeat === 'one' ? <Repeat1 size={17} /> : <Repeat size={17} />}
              </button>
            </div>

            <div className="vivid-volume-box">
              <button className="pill-ctrl-btn" style={{ width: 30, height: 30 }} onClick={toggleMute} title="Звук">
                {volume === 0 ? <VolumeX size={16} color="#ff4d1a" /> : <Volume2 size={16} color="#fbbf24" />}
              </button>
              <input
                type="range"
                className="vivid-volume-slider"
                style={{ ['--vol' as any]: `${volPct}%` }}
                min={0}
                max={1}
                step={0.01}
                value={volume}
                onChange={(e) => onVolumeChange(Number(e.target.value))}
                aria-label="Громкость"
              />
              <span className="vol-pct-label">{volPct}%</span>
            </div>
          </div>

          {/* Up Next Thumbnail Strip */}
          <div className="p2-upnext-head">
            <span>Далее в очереди</span>
            <span>
              {tracks.length} трек. • {totalMin} мин
            </span>
          </div>
          <div className="p2-upnext-strip">
            {tracks.slice(0, 12).map((t) => {
              const thumbUrl = loadCovers ? covers[t.hash] : undefined;
              const active = t.hash === currentTrack.hash;
              return (
                <button
                  key={t.hash}
                  className={`p2-upnext-item ${active ? 'active' : ''}`}
                  style={{
                    background: thumbUrl ? `url(${thumbUrl}) center/cover` : t.coverGradient,
                  }}
                  title={`${t.title} — ${t.artist}`}
                  onClick={() => onSelectTrack(t)}
                >
                  {!thumbUrl && <Music2 size={16} color="rgba(255,255,255,0.85)" />}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
