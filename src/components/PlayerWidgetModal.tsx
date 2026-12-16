import React, { useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  Heart,
  HeartOff,
  Volume2,
  VolumeX,
  ChevronDown,
  ListMusic,
  ListPlus,
  MoreVertical,
  FileText,
  Users,
  Monitor,
  ArrowRightLeft,
  Moon,
  Sparkles,
  Share,
  ArrowUp,
  ArrowDown,
  X,
  Music2,
} from 'lucide-react';
import { RepeatMode, SwarmTrack } from '../types';

interface PlayerWidgetModalProps {
  tracks: SwarmTrack[];
  currentTrack: SwarmTrack | null;
  playNextQueue?: SwarmTrack[];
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
  sleepTimerEndAt?: number | null;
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
  onQueuePlayNext?: (t: SwarmTrack) => void;
  onMovePlayNext?: (idx: number, dir: -1 | 1) => void;
  onRemovePlayNext?: (idx: number) => void;
  onOpenLyrics?: () => void;
  onOpenRooms?: () => void;
  onOpenHandoff?: () => void;
  onOpenPostcard?: (track: SwarmTrack) => void;
  onCycleSleepTimer?: () => void;
  onStartTrackWave?: (track: SwarmTrack) => void;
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
  playNextQueue = [],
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
  sleepTimerEndAt,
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
  onQueuePlayNext,
  onMovePlayNext,
  onRemovePlayNext,
  onOpenLyrics,
  onOpenRooms,
  onOpenHandoff,
  onOpenPostcard,
  onCycleSleepTimer,
  onStartTrackWave,
  onClose,
}) => {
  const [prevVol, setPrevVol] = useState(0.85);
  const [showQueue, setShowQueue] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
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
  const glowA = ambientColors?.[0] || '#3a2218';
  const glowB = ambientColors?.[1] || '#1c1824';

  const activeIdx = Math.max(0, tracks.findIndex((t) => t.hash === currentTrack.hash));
  const upcomingTracks = useMemo(() => {
    if (tracks.length <= 1) return [];
    const after = tracks.slice(activeIdx + 1, activeIdx + 25);
    const before = after.length < 12 ? tracks.slice(0, Math.min(activeIdx, 12 - after.length)) : [];
    const queuedSet = new Set(playNextQueue.map((q) => q.hash));
    return [...after, ...before].filter((t) => t.hash !== currentTrack.hash && !queuedSet.has(t.hash));
  }, [tracks, activeIdx, currentTrack.hash, playNextQueue]);

  const sleepRemainMin =
    sleepTimerEndAt && sleepTimerEndAt > Date.now()
      ? Math.max(1, Math.ceil((sleepTimerEndAt - Date.now()) / 60000))
      : null;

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
    setScrubPct(calcPctFromClientX(e.clientX));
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
      onClick={() => {
        if (menuOpen) setMenuOpen(false);
        else onClose();
      }}
    >
      <div
        className="fs-player-sheet"
        onClick={(e) => {
          e.stopPropagation();
          if (menuOpen) setMenuOpen(false);
        }}
        onTouchStart={(e) => {
          if (showQueue || menuOpen) return;
          touchRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, mode: 'none' };
        }}
        onTouchMove={(e) => {
          if (showQueue || menuOpen) return;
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
          if (showQueue || menuOpen) return;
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
        {/* Top bar: ChevronDown · Source & status · Handoff/Cast */}
        <div className="fs-player-top">
          <button type="button" className="fs-top-plain-btn" onClick={onClose} aria-label="Свернуть плеер">
            <ChevronDown size={24} />
          </button>
          <div className="fs-top-title">
            <span className="fs-top-kicker-main">{showQueue ? 'Очередь треков' : 'SeedWave'}</span>
            <span className="fs-top-sub-accent">Сидов в сети: {currentTrack.seedsCount}</span>
          </div>
          <button
            type="button"
            className="fs-top-plain-btn cast"
            onClick={() => {
              if (onOpenHandoff) {
                onClose();
                onOpenHandoff();
              } else {
                setShowQueue((v) => !v);
              }
            }}
            aria-label="Передать на устройство (Handoff)"
            title="Передать на устройство (Handoff)"
          >
            <Monitor size={21} />
          </button>
        </div>

        {showQueue ? (
          <div className="fs-queue-panel">
            <div className="fs-queue-now">
              <div
                className="fs-queue-cover"
                style={{ background: cUrl ? `url(${cUrl}) center/cover` : currentTrack.coverGradient }}
              >
                {!cUrl && <Music2 size={15} color="rgba(255,255,255,0.85)" />}
              </div>
              <div className="fs-queue-meta">
                <div className="fs-queue-title">{currentTrack.title}</div>
                <div className="fs-queue-artist">Сейчас играет • {currentTrack.artist}</div>
              </div>
              <button type="button" className="fs-queue-play-mini" onClick={onTogglePlay} aria-label="Play / Pause">
                {isPlaying ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
              </button>
            </div>

            <div className="fs-queue-list">
              {playNextQueue.length > 0 && (
                <>
                  <div className="fs-queue-section-label">
                    <span>Играть следующим ({playNextQueue.length})</span>
                  </div>
                  {playNextQueue.map((t, idx) => {
                    const thumbUrl = loadCovers ? covers[t.hash] : undefined;
                    return (
                      <div key={`pn-${t.hash}-${idx}`} className="fs-queue-row priority">
                        <button
                          type="button"
                          className="fs-queue-row-main"
                          onClick={() => {
                            onRemovePlayNext?.(idx);
                            onSelectTrack(t);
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
                        </button>
                        <div className="fs-queue-ctrls">
                          <button
                            type="button"
                            className="fs-q-btn"
                            disabled={idx === 0}
                            onClick={() => onMovePlayNext?.(idx, -1)}
                            title="Выше"
                          >
                            <ArrowUp size={14} />
                          </button>
                          <button
                            type="button"
                            className="fs-q-btn"
                            disabled={idx === playNextQueue.length - 1}
                            onClick={() => onMovePlayNext?.(idx, 1)}
                            title="Ниже"
                          >
                            <ArrowDown size={14} />
                          </button>
                          <button
                            type="button"
                            className="fs-q-btn danger"
                            onClick={() => onRemovePlayNext?.(idx)}
                            title="Убрать из очереди"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </>
              )}

              <div className="fs-queue-section-label">
                <span>Далее по списку</span>
                <span>{tracks.length} трек.</span>
              </div>
              {upcomingTracks.map((t) => {
                const thumbUrl = loadCovers ? covers[t.hash] : undefined;
                return (
                  <div key={t.hash} className="fs-queue-row">
                    <button type="button" className="fs-queue-row-main" onClick={() => onSelectTrack(t)}>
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
                    </button>
                    <div className="fs-queue-ctrls">
                      {onQueuePlayNext && (
                        <button
                          type="button"
                          className="fs-q-btn"
                          onClick={() => onQueuePlayNext(t)}
                          title="Играть следующим"
                        >
                          <ListPlus size={15} />
                        </button>
                      )}
                      <span className="fs-queue-dur">{fmt(t.duration)}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            <button type="button" className="fs-queue-back-btn" onClick={() => setShowQueue(false)}>
              Вернуться к плееру
            </button>
          </div>
        ) : (
          <>
            {/* Hero Cover */}
            <div className="fs-cover-stage">
              <div
                className={`fs-cover-card ${isPlaying ? 'playing' : 'paused'}`}
                style={{
                  background: cUrl ? `url(${cUrl}) center/cover` : currentTrack.coverGradient,
                  transform: coverSwipeDx
                    ? `translate3d(${coverSwipeDx}px, 0, 0) scale(${isPlaying ? 1 : 0.95})`
                    : undefined,
                }}
              >
                {!cUrl && <Music2 size={64} color="rgba(255,255,255,0.82)" />}
              </div>
            </div>

            {/* Title & Artist + Share + 3 Dots */}
            <div className="fs-meta-row">
              <div className="fs-meta-text">
                <h2 className="fs-track-title">{currentTrack.title}</h2>
                <div className="fs-track-artist">{currentTrack.artist}</div>
              </div>
              <div className="fs-meta-actions" style={{ position: 'relative' }}>
                {onOpenPostcard && (
                  <button
                    type="button"
                    className="fs-icon-bare"
                    onClick={() => {
                      onClose();
                      onOpenPostcard(currentTrack);
                    }}
                    title="Поделиться открыткой"
                    aria-label="Поделиться"
                  >
                    <Share size={20} />
                  </button>
                )}
                <button
                  type="button"
                  className="fs-icon-bare"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuOpen((v) => !v);
                  }}
                  title="Ещё"
                  aria-label="Ещё"
                >
                  <MoreVertical size={20} />
                </button>

                {menuOpen && (
                  <div className="fs-more-menu" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="fs-more-item"
                      onClick={() => {
                        onToggleShuffle();
                        setMenuOpen(false);
                      }}
                    >
                      <Shuffle size={16} color={shuffle ? '#ff5c1a' : undefined} />
                      <span>{shuffle ? 'Перемешивание: Вкл' : 'Перемешать'}</span>
                    </button>
                    {onOpenRooms && (
                      <button
                        type="button"
                        className="fs-more-item"
                        onClick={() => {
                          setMenuOpen(false);
                          onClose();
                          onOpenRooms();
                        }}
                      >
                        <Users size={16} />
                        <span>Слушать в комнате</span>
                      </button>
                    )}
                    {onOpenHandoff && (
                      <button
                        type="button"
                        className="fs-more-item"
                        onClick={() => {
                          setMenuOpen(false);
                          onClose();
                          onOpenHandoff();
                        }}
                      >
                        <ArrowRightLeft size={16} />
                        <span>Передать на устройство</span>
                      </button>
                    )}
                    {onCycleSleepTimer && (
                      <button type="button" className="fs-more-item" onClick={() => onCycleSleepTimer()}>
                        <Moon size={16} />
                        <span>{sleepRemainMin ? `Таймер сна: ${sleepRemainMin} мин` : 'Таймер сна'}</span>
                      </button>
                    )}
                    {onOpenPostcard && (
                      <button
                        type="button"
                        className="fs-more-item"
                        onClick={() => {
                          setMenuOpen(false);
                          onClose();
                          onOpenPostcard(currentTrack);
                        }}
                      >
                        <Sparkles size={16} />
                        <span>Музыкальная открытка</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Clean Thin White Progress Bar */}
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
                <span>{fmt(totalDur)}</span>
              </div>
            </div>

            {/* Primary 5-Button Transport: Dislike · Prev · Play/Pause · Next · Like */}
            <div className="fs-transport">
              <button
                type="button"
                className="fs-ctrl-btn"
                onClick={() => onDislike?.(currentTrack.hash)}
                title="Не нравится (пропустить)"
                aria-label="Не нравится"
              >
                <HeartOff size={22} />
              </button>
              <button
                type="button"
                className="fs-ctrl-btn skip"
                onClick={onPrev}
                title="Предыдущий"
                aria-label="Предыдущий"
              >
                <SkipBack size={26} fill="currentColor" />
              </button>
              <button
                type="button"
                className="fs-play-btn"
                onClick={onTogglePlay}
                title={isPlaying ? 'Пауза' : 'Воспроизвести'}
                aria-label={isPlaying ? 'Пауза' : 'Воспроизвести'}
              >
                {isPlaying ? <Pause size={30} fill="currentColor" /> : <Play size={30} fill="currentColor" style={{ marginLeft: 3 }} />}
              </button>
              <button
                type="button"
                className="fs-ctrl-btn skip"
                onClick={onNext}
                title="Следующий"
                aria-label="Следующий"
              >
                <SkipForward size={26} fill="currentColor" />
              </button>
              <button
                type="button"
                className={`fs-ctrl-btn like ${isLiked ? 'liked' : ''}`}
                onClick={() => onToggleFavorite(currentTrack.hash)}
                title={isLiked ? 'Убрать из любимого' : 'В любимое'}
                aria-label="Нравится"
              >
                <Heart size={23} fill={isLiked ? 'currentColor' : 'none'} />
              </button>
            </div>

            {/* 3 Rounded Pill Utility Buttons (Repeat · Lyrics · Queue) */}
            <div className="fs-pills-row">
              <button
                type="button"
                className={`fs-pill-btn ${repeat !== 'off' ? 'active' : ''}`}
                onClick={onCycleRepeat}
                title={`Повтор: ${repeat}`}
                aria-label="Повтор"
              >
                {repeat === 'one' ? <Repeat1 size={20} /> : <Repeat size={20} />}
              </button>
              <button
                type="button"
                className="fs-pill-btn"
                onClick={() => {
                  if (onOpenLyrics) {
                    onClose();
                    onOpenLyrics();
                  }
                }}
                title="Текст песни"
                aria-label="Текст песни"
              >
                <FileText size={20} />
              </button>
              <button
                type="button"
                className={`fs-pill-btn ${playNextQueue.length > 0 ? 'active' : ''}`}
                onClick={() => setShowQueue(true)}
                title="Очередь треков"
                aria-label="Очередь треков"
              >
                <ListMusic size={20} />
                {playNextQueue.length > 0 && <span className="fs-pill-badge">{playNextQueue.length}</span>}
              </button>
            </div>

            {/* Desktop Volume Bar (auto-hidden on phones) */}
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

            {/* Bottom Banner: Моя волна по треку */}
            {onStartTrackWave && (
              <button
                type="button"
                className="fs-wave-banner"
                onClick={() => onStartTrackWave(currentTrack)}
              >
                <span className="fs-wave-banner-kicker">Моя волна по треку</span>
                <span className="fs-wave-banner-title">
                  <Play size={13} fill="currentColor" /> {currentTrack.title}
                </span>
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
};
