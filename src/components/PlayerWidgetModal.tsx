import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  ChevronRight,
  Plus,
  MoreVertical,
  FileText,
  Users,
  Monitor,
  Smartphone,
  Tv,
  Check,
  ArrowRightLeft,
  Moon,
  Sparkles,
  Share,
  ArrowUp,
  ArrowDown,
  X,
  Music2,
} from 'lucide-react';
import { LinkedDevice, RepeatMode, SwarmTrack } from '../types';

interface PlayerWidgetModalProps {
  tracks: SwarmTrack[];
  currentTrack: SwarmTrack | null;
  playNextQueue?: SwarmTrack[];
  devices?: LinkedDevice[];
  myPeerId?: string;
  myDeviceType?: 'desktop' | 'mobile' | 'tv';
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  shuffle: boolean;
  repeat: RepeatMode;
  isLiked: boolean;
  isDisliked?: boolean;
  covers: Record<string, string>;
  loadCovers: boolean;
  ambientColors?: [string, string] | null;
  sleepTimerEndAt?: number | null;
  getAudioTime?: () => number;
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
  onOpenRooms?: () => void;
  onOpenHandoff?: () => void;
  onTransferToDevice?: (peerId: string, deviceName: string) => void;
  onPullFromDevice?: (peerId: string) => void;
  onRemoteDeviceCmd?: (peerId: string, cmd: 'toggle' | 'next' | 'prev') => void;
  onShareTrack?: (track: SwarmTrack) => void;
  onAddToPlaylist?: (track: SwarmTrack) => void;
  onOpenTrackPlaylist?: (track: SwarmTrack) => void;
  onOpenArtistByName?: (artistName: string, track?: SwarmTrack) => void;
  onCycleSleepTimer?: () => void;
  onStartTrackWave?: (track: SwarmTrack) => void;
  onClose: () => void;
}

function fmt(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`;
}

/**
 * Computes a 100% opaque solid RGB color blended with dark #101015 in JS
 * (never relies on CSS color-mix(), which older Android WebViews ignore and fall back to transparent!)
 */
function computeSolidThemeBg(rawColor: string | undefined, mixWeight = 0.42): string {
  const baseR = 16;
  const baseG = 16;
  const baseB = 21;
  if (!rawColor) return '#121218';
  let r = baseR;
  let g = baseG;
  let b = baseB;
  const hex = rawColor.trim().match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    r = parseInt(hex[1].slice(0, 2), 16);
    g = parseInt(hex[1].slice(2, 4), 16);
    b = parseInt(hex[1].slice(4, 6), 16);
  } else {
    const rgb = rawColor.trim().match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (rgb) {
      r = Math.min(255, Number(rgb[1]));
      g = Math.min(255, Number(rgb[2]));
      b = Math.min(255, Number(rgb[3]));
    } else {
      return '#121218';
    }
  }
  const outR = Math.round(r * mixWeight + baseR * (1 - mixWeight));
  const outG = Math.round(g * mixWeight + baseG * (1 - mixWeight));
  const outB = Math.round(b * mixWeight + baseB * (1 - mixWeight));
  return `rgb(${outR}, ${outG}, ${outB})`;
}

function DeviceGlyph({ type, size = 20 }: { type: 'desktop' | 'mobile' | 'tv'; size?: number }) {
  if (type === 'tv') return <Tv size={size} />;
  if (type === 'mobile') return <Smartphone size={size} />;
  return <Monitor size={size} />;
}

export const PlayerWidgetModal: React.FC<PlayerWidgetModalProps> = ({
  tracks,
  currentTrack,
  playNextQueue = [],
  devices = [],
  myPeerId,
  myDeviceType = 'desktop',
  isPlaying,
  currentTime,
  duration,
  volume,
  shuffle,
  repeat,
  isLiked,
  isDisliked = false,
  covers,
  loadCovers,
  ambientColors,
  sleepTimerEndAt,
  getAudioTime,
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
  onOpenRooms,
  onOpenHandoff,
  onTransferToDevice,
  onPullFromDevice,
  onRemoteDeviceCmd,
  onShareTrack,
  onAddToPlaylist,
  onOpenTrackPlaylist,
  onOpenArtistByName,
  onCycleSleepTimer,
  onStartTrackWave,
  onClose,
}) => {
  const [prevVol, setPrevVol] = useState(0.85);
  const [showQueue, setShowQueue] = useState(false);
  const [showLyrics, setShowLyrics] = useState(false);
  const [deviceSheetOpen, setDeviceSheetOpen] = useState(false);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [sheetDragY, setSheetDragY] = useState(0);
  const sheetDragRef = useRef<{ startY: number; startTime: number; active: boolean }>({
    startY: 0,
    startTime: 0,
    active: false,
  });
  const [coverSwipeDx, setCoverSwipeDx] = useState(0);
  const [scrubPct, setScrubPct] = useState<number | null>(null);

  // Inline synced lyrics (identical to My Wave!)
  const [inlineLyrics, setInlineLyrics] = useState<{
    loading: boolean;
    synced: Array<{ time: number; text: string }>;
    plain: string | null;
  }>({ loading: false, synced: [], plain: null });
  const [lyricClock, setLyricClock] = useState(currentTime);
  const [lyricOffset, setLyricOffset] = useState(0);
  const [lyricScrollY, setLyricScrollY] = useState(0);
  const lyricViewportRef = useRef<HTMLDivElement | null>(null);
  const lyricRowRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const touchRef = useRef<{ x: number; y: number; mode: 'none' | 'h' | 'v'; active: boolean }>({
    x: 0,
    y: 0,
    mode: 'none',
    active: false,
  });
  const seekBarRef = useRef<HTMLDivElement | null>(null);

  // Load saved per-track lyric sync offset
  useEffect(() => {
    if (!currentTrack?.hash) {
      setLyricOffset(0);
      return;
    }
    try {
      const raw = localStorage.getItem('seedwave_lyric_offsets');
      const map = raw ? JSON.parse(raw) : {};
      setLyricOffset(Number(map[currentTrack.hash]) || 0);
    } catch {
      setLyricOffset(0);
    }
  }, [currentTrack?.hash]);

  // High-precision 60ms lyric clock while inline Lyrics Mode is open
  useEffect(() => {
    if (!showLyrics) return;
    if (!getAudioTime) {
      setLyricClock(currentTime);
      return;
    }
    const id = window.setInterval(() => {
      setLyricClock(getAudioTime());
    }, 60);
    return () => window.clearInterval(id);
  }, [showLyrics, getAudioTime, currentTime]);

  // Fetch synced/plain lyrics with exact track duration
  useEffect(() => {
    if (!showLyrics || !currentTrack) return;
    let alive = true;
    const dur = Math.round(duration || currentTrack.duration || 0);
    setInlineLyrics({ loading: true, synced: [], plain: null });
    fetch(
      `/api/lyrics?artist=${encodeURIComponent(currentTrack.artist || '')}&title=${encodeURIComponent(currentTrack.title || '')}&duration=${dur}`
    )
      .then((r) => (r.ok ? r.json() : { synced: [], plain: null }))
      .then((res) => {
        if (!alive) return;
        setInlineLyrics({
          loading: false,
          synced: Array.isArray(res?.synced) ? res.synced : [],
          plain: res?.plain || null,
        });
      })
      .catch(() => {
        if (alive) setInlineLyrics({ loading: false, synced: [], plain: null });
      });
    return () => {
      alive = false;
    };
  }, [showLyrics, currentTrack?.hash, currentTrack?.artist, currentTrack?.title, duration]);

  const adjustLyricOffset = (delta: number) => {
    if (!currentTrack?.hash) return;
    setLyricOffset((prev) => {
      const next = Math.round((prev + delta) * 10) / 10;
      try {
        const raw = localStorage.getItem('seedwave_lyric_offsets');
        const map = raw ? JSON.parse(raw) : {};
        map[currentTrack.hash] = next;
        localStorage.setItem('seedwave_lyric_offsets', JSON.stringify(map));
      } catch {}
      return next;
    });
  };

  const solidSheetBg = computeSolidThemeBg(ambientColors?.[0], 0.44);
  const solidBackdropBg = computeSolidThemeBg(ambientColors?.[0], 0.28);

  // Sync native Android status/nav bar AND browser/PWA theme-color with the player's solid adaptive background
  // so there is NEVER a black frame around the clock/cutout on any phone!
  useEffect(() => {
    if (!currentTrack) return;
    const androidBridge = (window as any).SeedWaveAndroid;
    try {
      androidBridge?.setSystemBarColor?.(solidSheetBg);
    } catch {}
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', solidSheetBg);
    return () => {
      try {
        androidBridge?.setSystemBarColor?.('#09090b');
      } catch {}
      if (meta) meta.setAttribute('content', '#09090b');
    };
  }, [solidSheetBg, currentTrack]);

  if (!currentTrack) return null;

  const totalDur = duration || currentTrack.duration || 1;
  const displayPct =
    scrubPct !== null ? scrubPct : Math.max(0, Math.min(100, (currentTime / totalDur) * 100));
  const displayTime = scrubPct !== null ? (scrubPct / 100) * totalDur : currentTime;
  const volPct = Math.round(volume * 100);
  const cUrl = loadCovers ? covers[currentTrack.hash] : undefined;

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

  // Active header device icon (adapts to PC, Phone, or TV!)
  const activeDeviceObj = selectedDeviceId ? devices.find((d) => d.peerId === selectedDeviceId) : null;
  const headerDeviceType: 'desktop' | 'mobile' | 'tv' = activeDeviceObj?.deviceType || myDeviceType;
  const localDeviceLabel =
    myDeviceType === 'tv' ? 'Этот ТВ' : myDeviceType === 'mobile' ? 'Этот телефон' : 'Этот ПК';
  const otherDevices = devices.filter((d) => d.peerId !== myPeerId);

  // Synced active lyric index
  const activeLyricIdx = useMemo(() => {
    const lines = inlineLyrics.synced;
    if (!lines.length) return -1;
    const t = lyricClock + lyricOffset;
    let idx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (t >= lines[i].time) idx = i;
      else break;
    }
    return idx;
  }, [inlineLyrics.synced, lyricClock, lyricOffset]);

  // Smoothly center the active lyric row inside the viewport (identical to MyWaveView!)
  useEffect(() => {
    if (!showLyrics || inlineLyrics.synced.length === 0) return;
    const vp = lyricViewportRef.current;
    const focusIdx = activeLyricIdx >= 0 ? activeLyricIdx : 0;
    const row = lyricRowRefs.current[focusIdx];
    if (!vp || !row) return;
    const targetY = vp.clientHeight * 0.44 - (row.offsetTop + row.offsetHeight / 2);
    setLyricScrollY(targetY);
  }, [showLyrics, activeLyricIdx, inlineLyrics.synced.length]);

  const handleSheetTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const el = e.currentTarget;
    if (el.scrollTop > 2) {
      sheetDragRef.current.active = false;
      return;
    }
    sheetDragRef.current = {
      startY: e.touches[0].clientY,
      startTime: Date.now(),
      active: true,
    };
  };

  const handleSheetTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (!sheetDragRef.current.active) return;
    const dy = e.touches[0].clientY - sheetDragRef.current.startY;
    if (dy > 0) {
      setSheetDragY(Math.min(420, dy));
    } else {
      setSheetDragY(0);
    }
  };

  const handleSheetTouchEnd = (e: React.TouchEvent<HTMLDivElement>, closeFn: () => void) => {
    e.stopPropagation();
    if (!sheetDragRef.current.active) return;
    const dy = e.changedTouches[0].clientY - sheetDragRef.current.startY;
    const elapsed = Math.max(1, Date.now() - sheetDragRef.current.startTime);
    const velocity = dy / elapsed;
    sheetDragRef.current.active = false;
    setSheetDragY(0);
    if (dy >= 85 || (dy >= 35 && velocity > 0.45)) {
      closeFn();
    }
  };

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
      style={{ backgroundColor: solidBackdropBg }}
      onClick={() => {
        if (deviceSheetOpen) setDeviceSheetOpen(false);
        else if (menuOpen) setMenuOpen(false);
        else onClose();
      }}
    >
      <div
        className="fs-player-sheet"
        style={{ backgroundColor: solidSheetBg }}
        onClick={(e) => {
          e.stopPropagation();
          if (menuOpen) setMenuOpen(false);
        }}
        onTouchStart={(e) => {
          if (showQueue || menuOpen || deviceSheetOpen) return;
          if ((e.target as HTMLElement | null)?.closest('.fs-progress-block, .fs-seek-track, input, button')) {
            touchRef.current.active = false;
            return;
          }
          touchRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, mode: 'none', active: true };
        }}
        onTouchMove={(e) => {
          if (!touchRef.current.active || showQueue || menuOpen || deviceSheetOpen) return;
          const dx = e.touches[0].clientX - touchRef.current.x;
          const dy = e.touches[0].clientY - touchRef.current.y;
          if (touchRef.current.mode === 'none' && (Math.abs(dx) > 10 || Math.abs(dy) > 10)) {
            touchRef.current.mode = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v';
          }
          if (touchRef.current.mode === 'h' && !showLyrics) {
            setCoverSwipeDx(Math.max(-90, Math.min(90, dx * 0.55)));
          }
        }}
        onTouchEnd={(e) => {
          if (!touchRef.current.active || showQueue || menuOpen || deviceSheetOpen) return;
          const dx = e.changedTouches[0].clientX - touchRef.current.x;
          const dy = e.changedTouches[0].clientY - touchRef.current.y;
          const mode = touchRef.current.mode;
          touchRef.current.mode = 'none';
          touchRef.current.active = false;
          setCoverSwipeDx(0);
          if (mode === 'h' && Math.abs(dx) > 44) {
            if (dx < 0) onNext();
            else onPrev();
          } else if (mode === 'v' && dy > 95) {
            onClose();
          }
        }}
      >
        {/* Top bar: ChevronDown · Source & status · Dynamic Device Picker Button */}
        <div className="fs-player-top">
          <button type="button" className="fs-top-plain-btn" onClick={onClose} aria-label="Свернуть плеер">
            <ChevronDown size={24} />
          </button>
          <div className="fs-top-title">
            <span className="fs-top-kicker-main">
              {showQueue ? 'Очередь треков' : showLyrics ? 'Текст песни' : 'SeedWave'}
            </span>
            <span className="fs-top-sub-accent">
              {activeDeviceObj
                ? `играет ${activeDeviceObj.deviceName}`
                : `Сидов в сети: ${currentTrack.seedsCount}`}
            </span>
          </div>
          <button
            type="button"
            className="fs-top-plain-btn cast"
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen(false);
              setDeviceSheetOpen(true);
            }}
            aria-label="Выбрать устройство"
            title="Выбрать устройство воспроизведения"
          >
            <DeviceGlyph type={headerDeviceType} size={21} />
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
            {/* Center Stage: EITHER Inline Synced Lyrics (100% identical to MyWaveView!) OR Hero Cover */}
            {showLyrics ? (
              <div className="fs-lyrics-stage">
                <div className="wave-inline-lyrics" onClick={(e) => e.stopPropagation()}>
                  {inlineLyrics.loading ? (
                    <div className="wave-lyric-status">Ищем текст песни…</div>
                  ) : inlineLyrics.synced.length > 0 ? (
                    <div className="wave-lyric-wrap">
                      <div ref={lyricViewportRef} className="wave-lyric-viewport">
                        <div
                          className="wave-lyric-track"
                          style={{ transform: `translate3d(0, ${lyricScrollY}px, 0)` }}
                        >
                          {inlineLyrics.synced.map((line, realIdx) => {
                            const focus = activeLyricIdx >= 0 ? activeLyricIdx : 0;
                            const delta = realIdx - focus;
                            const cls =
                              delta === 0
                                ? 'active'
                                : delta === 1
                                  ? 'next-1'
                                  : delta >= 2
                                    ? 'next-2'
                                    : delta === -1
                                      ? 'past-1'
                                      : 'past-2';
                            return (
                              <button
                                key={`${realIdx}-${line.time}`}
                                type="button"
                                ref={(el) => {
                                  lyricRowRefs.current[realIdx] = el;
                                }}
                                className={`wave-lyric-row ${cls}`}
                                onClick={() => onSeek(Math.max(0, line.time - lyricOffset))}
                              >
                                {line.text}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <div className="wave-lyric-sync-bar">
                        <button
                          type="button"
                          className="wave-sync-pill"
                          onClick={() => adjustLyricOffset(-0.5)}
                        >
                          −0.5с
                        </button>
                        {lyricOffset !== 0 && (
                          <button
                            type="button"
                            className="wave-sync-pill"
                            onClick={() => adjustLyricOffset(-lyricOffset)}
                          >
                            {lyricOffset > 0 ? `+${lyricOffset.toFixed(1)}с` : `${lyricOffset.toFixed(1)}с`}
                          </button>
                        )}
                        <button
                          type="button"
                          className="wave-sync-pill"
                          onClick={() => adjustLyricOffset(0.5)}
                        >
                          +0.5с
                        </button>
                      </div>
                    </div>
                  ) : inlineLyrics.plain ? (
                    <div className="wave-lyric-plain">{inlineLyrics.plain}</div>
                  ) : (
                    <div className="wave-lyric-status">Текст для этого трека пока не найден</div>
                  )}
                </div>
              </div>
            ) : (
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
            )}

            {/* Title & Artist (+ Docked Mini-Cover when Lyrics are open!) + Share + 3 Dots */}
            <div className="fs-meta-row">
              {showLyrics && (
                <button
                  type="button"
                  className="fs-docked-cover"
                  onClick={() => setShowLyrics(false)}
                  title="Вернуть обложку"
                  style={{
                    background: cUrl ? `url(${cUrl}) center/cover` : currentTrack.coverGradient,
                  }}
                >
                  {!cUrl && <Music2 size={18} color="#fff" />}
                </button>
              )}
              <div className="fs-meta-text">
                <h2
                  className="fs-track-title"
                  style={onOpenTrackPlaylist ? { cursor: 'pointer' } : undefined}
                  onClick={() => {
                    if (onOpenTrackPlaylist) onOpenTrackPlaylist(currentTrack);
                  }}
                >
                  {currentTrack.title}
                </h2>
                <div
                  className="fs-track-artist"
                  style={onOpenArtistByName ? { cursor: 'pointer' } : undefined}
                  onClick={() => {
                    if (onOpenArtistByName) {
                      const primary = String(currentTrack.artist || '').split(/,|&|feat\.|ft\./i)[0].trim();
                      onOpenArtistByName(primary || currentTrack.artist, currentTrack);
                    }
                  }}
                >
                  {currentTrack.artist}
                </div>
              </div>
              <div className="fs-meta-actions" style={{ position: 'relative' }}>
                {onShareTrack && (
                  <button
                    type="button"
                    className="fs-icon-bare"
                    onClick={() => {
                      onShareTrack(currentTrack);
                    }}
                    title="Поделиться треком"
                    aria-label="Поделиться треком"
                  >
                    <Share size={20} />
                  </button>
                )}
                <button
                  type="button"
                  className="fs-icon-bare"
                  onClick={(e) => {
                    e.stopPropagation();
                    setDeviceSheetOpen(false);
                    setMenuOpen(true);
                  }}
                  title="Ещё"
                  aria-label="Ещё"
                >
                  <MoreVertical size={20} />
                </button>
              </div>
            </div>

            {/* Clean Thin White Progress Bar (isolated from swipe gestures so seeking NEVER skips tracks!) */}
            <div
              className="fs-progress-block"
              onTouchStart={(e) => e.stopPropagation()}
              onTouchMove={(e) => e.stopPropagation()}
              onTouchEnd={(e) => e.stopPropagation()}
            >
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

            {/* Primary 5-Button Transport: Dislike (HeartOff) · Prev · Play/Pause · Next · Like */}
            <div className="fs-transport">
              <button
                type="button"
                className="fs-ctrl-btn"
                onClick={() => onDislike?.(currentTrack.hash)}
                title="Не нравится (пропустить)"
                aria-label="Не нравится"
              >
                <HeartOff
                  size={22}
                  fill={isDisliked ? '#ff4d6d' : 'none'}
                  color={isDisliked ? '#ff4d6d' : 'currentColor'}
                />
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

            {/* 3 Rounded Pill Utility Buttons (Repeat · Inline Lyrics · Queue) */}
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
                className={`fs-pill-btn ${showLyrics ? 'active' : ''}`}
                onClick={() => setShowLyrics((v) => !v)}
                title="Текст песни"
                aria-label="Текст песни"
              >
                <FileText size={20} />
              </button>
              <button
                type="button"
                className={`fs-pill-btn ${playNextQueue.length > 0 ? 'active' : ''}`}
                onClick={() => {
                  setShowLyrics(false);
                  setShowQueue(true);
                }}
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
            {onStartTrackWave && !showLyrics && (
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

        {/* 3-DOT ACTIONS BOTTOM SHEET (matches Yandex Music bottom sheet + swipe-down gesture!) */}
        {menuOpen && (
          <div className="fs-device-overlay" onClick={() => setMenuOpen(false)}>
            <div
              className="fs-actions-sheet"
              style={{
                transform: sheetDragY > 0 ? `translate3d(0, ${sheetDragY}px, 0)` : undefined,
                transition: sheetDragY > 0 ? 'none' : 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)',
              }}
              onClick={(e) => e.stopPropagation()}
              onTouchStart={handleSheetTouchStart}
              onTouchMove={handleSheetTouchMove}
              onTouchEnd={(e) => handleSheetTouchEnd(e, () => setMenuOpen(false))}
              onTouchCancel={() => {
                sheetDragRef.current.active = false;
                setSheetDragY(0);
              }}
            >
              <div className="fs-device-handle" />

              {/* Track summary header */}
              <div
                className="fs-actions-header"
                style={onOpenTrackPlaylist ? { cursor: 'pointer' } : undefined}
                onClick={() => {
                  if (onOpenTrackPlaylist) {
                    setMenuOpen(false);
                    onOpenTrackPlaylist(currentTrack);
                  }
                }}
              >
                <div
                  className="fs-actions-cover"
                  style={{ background: cUrl ? `url(${cUrl}) center/cover` : currentTrack.coverGradient }}
                >
                  {!cUrl && <Music2 size={22} color="rgba(255,255,255,0.85)" />}
                </div>
                <div className="fs-actions-meta">
                  <div className="fs-actions-title">{currentTrack.title}</div>
                  <div className="fs-actions-sub">{fmt(totalDur)}</div>
                </div>
                {onOpenTrackPlaylist && <ChevronRight size={19} color="rgba(255,255,255,0.5)" />}
              </div>
              <div className="tas-artists-row" style={{ padding: '0 4px', marginBottom: 10 }}>
                {String(currentTrack.artist || 'Неизвестный')
                  .split(/,|&|feat\.|ft\./i)
                  .map((s) => s.trim())
                  .filter(Boolean)
                  .slice(0, 3)
                  .map((artName, i) => (
                    <button
                      key={artName + i}
                      type="button"
                      className="tas-artist-pill"
                      onClick={() => {
                        if (onOpenArtistByName) {
                          setMenuOpen(false);
                          onOpenArtistByName(artName, currentTrack);
                        }
                      }}
                    >
                      <span
                        className="tas-artist-ava"
                        style={{
                          background:
                            i === 0 && cUrl
                              ? `url(${cUrl}) center/cover`
                              : 'linear-gradient(135deg, #2b2b34, #18181f)',
                        }}
                      />
                      <span>{artName}</span>
                    </button>
                  ))}
              </div>

              {/* Wave by track banner */}
              {onStartTrackWave && (
                <button
                  type="button"
                  className="fs-wave-banner"
                  onClick={() => {
                    setMenuOpen(false);
                    onStartTrackWave(currentTrack);
                  }}
                >
                  <span className="fs-wave-banner-kicker">Моя волна по треку</span>
                  <span className="fs-wave-banner-title">
                    <Play size={13} fill="currentColor" /> {currentTrack.title}
                  </span>
                </button>
              )}

              {/* 3 Circular Quick Actions */}
              <div className="fs-quick-circles">
                <button
                  type="button"
                  className={`fs-quick-circle-item ${isLiked ? 'active' : ''}`}
                  onClick={() => onToggleFavorite(currentTrack.hash)}
                >
                  <span className="fs-quick-circle-bg">
                    <Heart size={22} fill={isLiked ? 'currentColor' : 'none'} />
                  </span>
                  <span>Нравится</span>
                </button>

                <button
                  type="button"
                  className="fs-quick-circle-item"
                  onClick={() => {
                    onQueuePlayNext?.(currentTrack);
                    setMenuOpen(false);
                  }}
                >
                  <span className="fs-quick-circle-bg">
                    <ListPlus size={22} />
                  </span>
                  <span>В очередь</span>
                </button>

                <button
                  type="button"
                  className={`fs-quick-circle-item ${shuffle ? 'active' : ''}`}
                  onClick={() => onToggleShuffle()}
                >
                  <span className="fs-quick-circle-bg">
                    <Shuffle size={21} />
                  </span>
                  <span>{shuffle ? 'Вперемешку' : 'Перемешать'}</span>
                </button>
              </div>

              {/* Action rows */}
              <div className="fs-sheet-rows">
                {onShareTrack && (
                  <button
                    type="button"
                    className="fs-sheet-row"
                    onClick={() => {
                      setMenuOpen(false);
                      onShareTrack(currentTrack);
                    }}
                  >
                    <Share size={19} />
                    <span>Поделиться треком</span>
                  </button>
                )}
                {onAddToPlaylist && (
                  <button
                    type="button"
                    className="fs-sheet-row"
                    onClick={() => {
                      setMenuOpen(false);
                      onAddToPlaylist(currentTrack);
                    }}
                  >
                    <Plus size={19} />
                    <span>Добавить в плейлист</span>
                  </button>
                )}
                {onOpenRooms && (
                  <button
                    type="button"
                    className="fs-sheet-row"
                    onClick={() => {
                      setMenuOpen(false);
                      onClose();
                      onOpenRooms();
                    }}
                  >
                    <Users size={19} />
                    <span>Слушать в комнате</span>
                  </button>
                )}
                <button
                  type="button"
                  className="fs-sheet-row"
                  onClick={() => {
                    setMenuOpen(false);
                    setDeviceSheetOpen(true);
                  }}
                >
                  <DeviceGlyph type={headerDeviceType} size={19} />
                  <span>Слушать на устройстве</span>
                </button>
                {onCycleSleepTimer && (
                  <button type="button" className="fs-sheet-row" onClick={() => onCycleSleepTimer()}>
                    <Moon size={19} />
                    <span>{sleepRemainMin ? `Таймер сна: ${sleepRemainMin} мин` : 'Таймер сна'}</span>
                  </button>
                )}

                <div className="fs-sheet-divider" />

                {onDislike && (
                  <button
                    type="button"
                    className="fs-sheet-row muted"
                    onClick={() => {
                      setMenuOpen(false);
                      onDislike(currentTrack.hash);
                    }}
                  >
                    <HeartOff
                      size={19}
                      fill={isDisliked ? '#ff4d6d' : 'none'}
                      color={isDisliked ? '#ff4d6d' : 'currentColor'}
                    />
                    <span>{isDisliked ? 'Убрать дизлайк' : 'Не нравится'}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* DEVICE PICKER BOTTOM SHEET (Yandex-Music style «Выберите устройство» + swipe-down gesture!) */}
        {deviceSheetOpen && (
          <div className="fs-device-overlay" onClick={() => setDeviceSheetOpen(false)}>
            <div
              className="fs-device-sheet"
              style={{
                transform: sheetDragY > 0 ? `translate3d(0, ${sheetDragY}px, 0)` : undefined,
                transition: sheetDragY > 0 ? 'none' : 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)',
              }}
              onClick={(e) => e.stopPropagation()}
              onTouchStart={handleSheetTouchStart}
              onTouchMove={handleSheetTouchMove}
              onTouchEnd={(e) => handleSheetTouchEnd(e, () => setDeviceSheetOpen(false))}
              onTouchCancel={() => {
                sheetDragRef.current.active = false;
                setSheetDragY(0);
              }}
            >
              <div className="fs-device-handle" />
              <h3 className="fs-device-title">Выберите устройство</h3>
              <div className="fs-device-list">
                <button
                  type="button"
                  className={`fs-device-row ${!selectedDeviceId ? 'active' : ''}`}
                  onClick={() => {
                    const sourceId =
                      selectedDeviceId ||
                      otherDevices.find((d) => d.playbackState?.isPlaying)?.peerId ||
                      null;
                    if (sourceId && onPullFromDevice) {
                      onPullFromDevice(sourceId);
                    }
                    setSelectedDeviceId(null);
                    setDeviceSheetOpen(false);
                  }}
                >
                  <span className="fs-device-icon">
                    <DeviceGlyph type={myDeviceType} size={20} />
                  </span>
                  <span className="fs-device-name">{localDeviceLabel}</span>
                  {!selectedDeviceId && <Check size={19} className="fs-device-check" />}
                </button>

                {otherDevices.map((d) => {
                  const isSelected = selectedDeviceId === d.peerId;
                  return (
                    <div key={d.peerId} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <button
                        type="button"
                        className={`fs-device-row ${isSelected ? 'active' : ''}`}
                        onClick={() => {
                          setSelectedDeviceId(d.peerId);
                          onTransferToDevice?.(d.peerId, d.deviceName);
                          setDeviceSheetOpen(false);
                        }}
                      >
                        <span className="fs-device-icon">
                          <DeviceGlyph type={d.deviceType} size={20} />
                        </span>
                        <span className="fs-device-name">{d.deviceName}</span>
                        {isSelected && <Check size={19} className="fs-device-check" />}
                      </button>
                      {onRemoteDeviceCmd && (
                        <div style={{ display: 'flex', gap: 6, paddingLeft: 44 }}>
                          <button
                            type="button"
                            className="btn-secondary"
                            style={{ padding: '6px 12px', fontSize: 12 }}
                            onClick={() => onRemoteDeviceCmd(d.peerId, 'prev')}
                          >
                            <SkipBack size={13} />
                          </button>
                          <button
                            type="button"
                            className="btn-secondary"
                            style={{ padding: '6px 14px', fontSize: 12 }}
                            onClick={() => onRemoteDeviceCmd(d.peerId, 'toggle')}
                          >
                            <Play size={13} /> / <Pause size={13} />
                          </button>
                          <button
                            type="button"
                            className="btn-secondary"
                            style={{ padding: '6px 12px', fontSize: 12 }}
                            onClick={() => onRemoteDeviceCmd(d.peerId, 'next')}
                          >
                            <SkipForward size={13} />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {onOpenHandoff && (
                <button
                  type="button"
                  className="fs-device-footer-btn"
                  onClick={() => {
                    setDeviceSheetOpen(false);
                    onClose();
                    onOpenHandoff();
                  }}
                >
                  Подключить устройство / Handoff
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
