import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Car,
  Clock,
  Compass,
  Dumbbell,
  Flame,
  Globe,
  Headphones,
  Heart,
  Languages,
  Mic2,
  Moon,
  MoreHorizontal,
  Pause,
  Play,
  Radio,
  Share2,
  ChevronRight,
  Plus,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  HeartOff,
  Timer,
  UserCircle2,
  Users,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { SwarmTrack, WaveCharacter, WaveLanguage } from '../types';
import { SeedWaveLogo } from './SeedWaveLogo';

export interface WaveArtistChip {
  id: string;
  name: string;
  coverUrl?: string;
}

interface MyWaveViewProps {
  analyser: AnalyserNode | null;
  currentTrack: SwarmTrack | null;
  coverUrl?: string;
  currentArtistAvatar?: string | null;
  activeArtistWaveName?: string | null;
  onClearArtistWave?: () => void;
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
  isDisliked?: boolean;
  canRate?: boolean;
  waveArtists?: WaveArtistChip[];
  activeArtistWaveId?: string | null;
  onStartOrToggleWave: () => void;
  onChangeCharacter: (c: WaveCharacter) => void;
  onSelectArtistWave?: (artistId: string, artistName: string) => void;
  onShakeWave?: () => void;
  onNextWave: () => void;
  onPrevWave: () => void;
  onSeek?: (sec: number) => void;
  onChangeVolume?: (v: number) => void;
  onToggleLike?: () => void;
  onDislike?: () => void;
  onOpenRooms?: () => void;
  onCreateRoom?: () => void;
  onOpenHandoff?: () => void;
  onOpenPlayer?: () => void;
  waveLanguage?: WaveLanguage;
  waveUnheardOnly?: boolean;
  waveSeedTrack?: SwarmTrack | null;
  waveTrackReason?: string | null;
  onChangeLanguage?: (lang: WaveLanguage) => void;
  onToggleUnheardOnly?: () => void;
  onClearSeedTrack?: () => void;
  onOpenArtistMixer?: () => void;
  lyricsMode?: boolean;
  getAudioTime?: () => number;
  onOpenLyrics?: () => void;
  onOpenCarMode?: () => void;
  onShareTrack?: (track: SwarmTrack) => void;
  onAddToPlaylist?: (track: SwarmTrack) => void;
  onOpenTrackPlaylist?: (track: SwarmTrack) => void;
  onOpenArtistByName?: (artistName: string, track?: SwarmTrack) => void;
  onCycleSleepTimer?: () => void;
  sleepRemainingMin?: number | null;
  sleepAtTrackEnd?: boolean;
  onToggleSleepAtTrackEnd?: () => void;
  waveHistoryTracks?: SwarmTrack[];
  onPlayHistoryTrack?: (track: SwarmTrack) => void;
  onStartVoice?: () => void;
}

function fmtSec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`;
}

interface PresetWheelItem {
  key: string;
  kind: 'char' | 'shake' | 'lang' | 'unheard' | 'mixer' | 'artist';
  charId?: WaveCharacter;
  langId?: WaveLanguage;
  artistId?: string;
  label: string;
  sub?: string;
  accent: string;
  domeBg: string;
  avatarUrl?: string;
  icon?:
    | 'mix'
    | 'shake'
    | 'lang-ru'
    | 'lang-foreign'
    | 'unheard'
    | 'mixer'
    | 'discovery'
    | 'chill'
    | 'energetic'
    | 'workout'
    | 'focus'
    | 'drive'
    | 'party'
    | 'artist';
}

export const MyWaveView: React.FC<MyWaveViewProps> = React.memo(({
  analyser,
  currentTrack,
  coverUrl,
  currentArtistAvatar = null,
  activeArtistWaveName = null,
  onClearArtistWave,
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
  isDisliked = false,
  canRate = false,
  waveArtists = [],
  activeArtistWaveId = null,
  onStartOrToggleWave,
  onChangeCharacter,
  onSelectArtistWave,
  onShakeWave,
  onNextWave,
  onPrevWave,
  onSeek,
  onChangeVolume,
  onToggleLike,
  onDislike,
  onOpenRooms,
  onCreateRoom,
  onOpenHandoff,
  onOpenPlayer,
  waveLanguage = 'all',
  waveUnheardOnly = false,
  waveSeedTrack = null,
  waveTrackReason = null,
  onChangeLanguage,
  onToggleUnheardOnly,
  onClearSeedTrack,
  onOpenArtistMixer,
  lyricsMode = false,
  getAudioTime,
  onOpenLyrics,
  onOpenCarMode,
  onShareTrack,
  onAddToPlaylist,
  onOpenTrackPlaylist,
  onOpenArtistByName,
  onCycleSleepTimer,
  sleepRemainingMin = null,
  sleepAtTrackEnd = false,
  onToggleSleepAtTrackEnd,
  waveHistoryTracks = [],
  onPlayHistoryTrack,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const centerRef = useRef<HTMLDivElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const arcTouchRef = useRef<{ x: number; y: number; startCenter: number; moved: boolean } | null>(null);
  const prevVolRef = useRef<number>(volume > 0 ? volume : 0.85);
  const volCloseTimerRef = useRef<number | null>(null);
  const [dragOffset, setDragOffset] = useState(0);
  const [shaking, setShaking] = useState(false);
  const [volOpen, setVolOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [moreDragY, setMoreDragY] = useState(0);
  const moreDragRef = useRef<{ startY: number; startTime: number; active: boolean }>({
    startY: 0,
    startTime: 0,
    active: false,
  });
  const [scrubSec, setScrubSec] = useState<number | null>(null);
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
  const capsuleRef = useRef<HTMLDivElement | null>(null);
  const isScrubbingRef = useRef(false);
  const [slideDir, setSlideDir] = useState<'next' | 'prev'>('next');
  const [wheelCenter, setWheelCenter] = useState(1.6);
  const [mobileArcOpen, setMobileArcOpen] = useState(true);
  const [mobileArcCenter, setMobileArcCenter] = useState(0);
  const [isDraggingStage, setIsDraggingStage] = useState(false);
  const [isDraggingArc, setIsDraggingArc] = useState(false);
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

  // Swipe-down gesture handlers for the My Wave bottom actions sheet
  const handleMoreTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.currentTarget.scrollTop > 2) {
      moreDragRef.current.active = false;
      return;
    }
    moreDragRef.current = { startY: e.touches[0].clientY, startTime: Date.now(), active: true };
  };

  const handleMoreTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (!moreDragRef.current.active) return;
    const dy = e.touches[0].clientY - moreDragRef.current.startY;
    setMoreDragY(dy > 0 ? Math.min(420, dy) : 0);
  };

  const handleMoreTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (!moreDragRef.current.active) return;
    const dy = e.changedTouches[0].clientY - moreDragRef.current.startY;
    const elapsed = Math.max(1, Date.now() - moreDragRef.current.startTime);
    const velocity = dy / elapsed;
    moreDragRef.current.active = false;
    setMoreDragY(0);
    if (dy >= 85 || (dy >= 35 && velocity > 0.45)) {
      setMoreOpen(false);
    }
  };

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

  // High-precision 60ms lyric clock while inline Lyrics Mode is open (±30ms accuracy!)
  useEffect(() => {
    if (!lyricsMode) return;
    if (!getAudioTime) {
      setLyricClock(currentTime);
      return;
    }
    const id = window.setInterval(() => {
      setLyricClock(getAudioTime());
    }, 60);
    return () => window.clearInterval(id);
  }, [lyricsMode, getAudioTime, currentTime]);

  // Fetch synced/plain lyrics WITH exact track duration so we match the right version!
  useEffect(() => {
    if (!lyricsMode || !currentTrack) return;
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
  }, [lyricsMode, currentTrack?.hash, currentTrack?.artist, currentTrack?.title, duration]);

  const activeLyricIdx = useMemo(() => {
    if (!inlineLyrics.synced.length) return -1;
    const t = lyricClock + lyricOffset + 0.08;
    let idx = -1;
    for (let i = 0; i < inlineLyrics.synced.length; i++) {
      if (inlineLyrics.synced[i].time <= t) idx = i;
      else break;
    }
    return idx;
  }, [inlineLyrics.synced, lyricClock, lyricOffset]);

  // Smoothly glide the entire lyric track so the active line centers like Apple Music (zero DOM snapping!)
  useEffect(() => {
    if (!lyricsMode || inlineLyrics.synced.length === 0) return;
    const focusIdx = activeLyricIdx >= 0 ? activeLyricIdx : 0;
    const vp = lyricViewportRef.current;
    const row = lyricRowRefs.current[focusIdx];
    if (!vp || !row) return;
    const targetY = vp.clientHeight * 0.44 - (row.offsetTop + row.offsetHeight / 2);
    setLyricScrollY(targetY);
  }, [lyricsMode, activeLyricIdx, inlineLyrics.synced.length]);

  const nudgeInlineOffset = (delta: number) => {
    if (!currentTrack?.hash) return;
    setLyricOffset((prev) => {
      const next = Number((prev + delta).toFixed(2));
      try {
        const raw = localStorage.getItem('seedwave_lyric_offsets');
        const map = raw ? JSON.parse(raw) : {};
        map[currentTrack.hash] = next;
        localStorage.setItem('seedwave_lyric_offsets', JSON.stringify(map));
      } catch {}
      return next;
    });
  };

  const calcScrubSec = (clientX: number): number | null => {
    const el = capsuleRef.current;
    if (!el || !duration) return null;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return ratio * duration;
  };

  const handleCapsulePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (!onSeek || !duration) return;
    isScrubbingRef.current = true;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    const sec = calcScrubSec(e.clientX);
    if (sec !== null) setScrubSec(sec);
  };

  const handleCapsulePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbingRef.current) return;
    e.stopPropagation();
    const sec = calcScrubSec(e.clientX);
    if (sec !== null) setScrubSec(sec);
  };

  const handleCapsulePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isScrubbingRef.current) return;
    e.stopPropagation();
    isScrubbingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
    const sec = calcScrubSec(e.clientX);
    setScrubSec(null);
    if (sec !== null && onSeek) onSeek(sec);
  };

  // Build rich curved preset wheel items (Core moods + Shake + Library Artists)
  const wheelItems = useMemo<PresetWheelItem[]>(() => {
    const base: PresetWheelItem[] = [
      {
        key: 'char-mix',
        kind: 'char',
        charId: 'mix',
        label: 'Умный микс',
        sub: 'Моя волна',
        accent: '#ff6b2b',
        domeBg: 'radial-gradient(circle at 50% 18%, rgba(255, 92, 34, 0.72), rgba(120, 26, 14, 0.25) 75%)',
        icon: 'mix',
      },
      {
        key: 'action-shake',
        kind: 'shake',
        label: 'Встряхнуть волну',
        sub: 'Обновить поток',
        accent: '#facc15',
        domeBg: 'radial-gradient(circle at 50% 18%, rgba(250, 204, 21, 0.65), rgba(120, 82, 8, 0.22) 75%)',
        icon: 'shake',
      },
      {
        key: 'lang-ru',
        kind: 'lang',
        langId: 'ru',
        label: 'Русское',
        sub: 'Только на русском',
        accent: '#10b981',
        domeBg: 'radial-gradient(circle at 50% 18%, rgba(16, 185, 129, 0.66), rgba(6, 78, 59, 0.25) 75%)',
        icon: 'lang-ru',
      },
      {
        key: 'lang-foreign',
        kind: 'lang',
        langId: 'foreign',
        label: 'Иностранное',
        sub: 'Зарубежный поток',
        accent: '#6366f1',
        domeBg: 'radial-gradient(circle at 50% 18%, rgba(99, 102, 241, 0.68), rgba(30, 27, 75, 0.25) 75%)',
        icon: 'lang-foreign',
      },
      {
        key: 'filter-unheard',
        kind: 'unheard',
        label: 'Ещё не слышал',
        sub: 'Новые из библиотеки',
        accent: '#ec4899',
        domeBg: 'radial-gradient(circle at 50% 18%, rgba(236, 72, 153, 0.66), rgba(80, 7, 36, 0.25) 75%)',
        icon: 'unheard',
      },
      {
        key: 'action-mixer',
        kind: 'mixer',
        label: 'Из артистов',
        sub: 'Собрать свой микс',
        accent: '#f97316',
        domeBg: 'radial-gradient(circle at 50% 18%, rgba(249, 115, 22, 0.68), rgba(92, 32, 8, 0.25) 75%)',
        icon: 'mixer',
      },
      {
        key: 'char-discovery',
        kind: 'char',
        charId: 'discovery',
        label: 'Незнакомое',
        sub: 'Новые открытия',
        accent: '#a855f7',
        domeBg: 'radial-gradient(circle at 50% 18%, rgba(168, 85, 247, 0.68), rgba(59, 20, 110, 0.25) 75%)',
        icon: 'discovery',
      },
      {
        key: 'char-chill',
        kind: 'char',
        charId: 'chill',
        label: 'Спокойнее',
        sub: 'Мягкий темп',
        accent: '#38bdf8',
        domeBg: 'radial-gradient(circle at 50% 18%, rgba(56, 189, 248, 0.62), rgba(14, 58, 92, 0.24) 75%)',
        icon: 'chill',
      },
      {
        key: 'char-energetic',
        kind: 'char',
        charId: 'energetic',
        label: 'Бодрее',
        sub: 'Энергичный ритм',
        accent: '#f43f5e',
        domeBg: 'radial-gradient(circle at 50% 18%, rgba(244, 63, 94, 0.7), rgba(112, 16, 40, 0.25) 75%)',
        icon: 'energetic',
      },
      {
        key: 'char-workout',
        kind: 'char',
        charId: 'workout',
        label: 'Тренировка',
        sub: 'Высокий BPM',
        accent: '#ef4444',
        domeBg: 'radial-gradient(circle at 50% 18%, rgba(239, 68, 68, 0.72), rgba(127, 29, 29, 0.25) 75%)',
        icon: 'workout',
      },
      {
        key: 'char-focus',
        kind: 'char',
        charId: 'focus',
        label: 'Фокус',
        sub: 'Для работы и учёбы',
        accent: '#06b6d4',
        domeBg: 'radial-gradient(circle at 50% 18%, rgba(6, 182, 212, 0.68), rgba(8, 51, 68, 0.25) 75%)',
        icon: 'focus',
      },
      {
        key: 'char-drive',
        kind: 'char',
        charId: 'drive',
        label: 'В дорогу',
        sub: 'Ночной драйв',
        accent: '#8b5cf6',
        domeBg: 'radial-gradient(circle at 50% 18%, rgba(139, 92, 246, 0.7), rgba(46, 16, 101, 0.25) 75%)',
        icon: 'drive',
      },
      {
        key: 'char-party',
        kind: 'char',
        charId: 'party',
        label: 'Вечеринка',
        sub: 'Главные хиты',
        accent: '#f59e0b',
        domeBg: 'radial-gradient(circle at 50% 18%, rgba(245, 158, 11, 0.72), rgba(120, 53, 15, 0.25) 75%)',
        icon: 'party',
      },
    ];

    const artistItems: PresetWheelItem[] = waveArtists.slice(0, 6).map((a, idx) => {
      const palette = [
        'radial-gradient(circle at 50% 18%, rgba(99, 102, 241, 0.62), rgba(30, 27, 75, 0.25) 75%)',
        'radial-gradient(circle at 50% 18%, rgba(236, 72, 153, 0.62), rgba(95, 18, 56, 0.25) 75%)',
        'radial-gradient(circle at 50% 18%, rgba(20, 184, 166, 0.62), rgba(12, 74, 70, 0.25) 75%)',
        'radial-gradient(circle at 50% 18%, rgba(245, 158, 11, 0.62), rgba(92, 52, 8, 0.25) 75%)',
      ];
      return {
        key: `artist-${a.id}`,
        kind: 'artist',
        artistId: a.id,
        label: a.name,
        sub: 'В стиле артиста',
        accent: '#e2e8f0',
        domeBg: palette[idx % palette.length],
        avatarUrl: a.coverUrl,
        icon: 'artist',
      };
    });

    return [...base, ...artistItems];
  }, [waveArtists]);

  // Keep wheelCenter and mobileArcCenter within bounds when item count changes
  useEffect(() => {
    const maxIdx = Math.max(0, wheelItems.length - 1);
    setWheelCenter((prev) => Math.max(0, Math.min(maxIdx, prev)));
    setMobileArcCenter((prev) => Math.max(0, Math.min(maxIdx, prev)));
  }, [wheelItems.length]);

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
    setIsDraggingStage(true);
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
    setIsDraggingStage(false);
    if (!touchStartRef.current) return;
    const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
    const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
    touchStartRef.current = null;
    setDragOffset(0);

    // Horizontal swipe -> Next/Prev track; Vertical swipe -> Show/Hide curved preset arch on mobile!
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) {
        setSlideDir('next');
        onNextWave();
      } else {
        setSlideDir('prev');
        onPrevWave();
      }
    } else if (isMobileViewport && !isTVMode && Math.abs(dy) > 42 && Math.abs(dy) > Math.abs(dx)) {
      if (dy < 0) setMobileArcOpen(true);
      else setMobileArcOpen(false);
    }
  };

  const handleArcTouchStart = (e: React.TouchEvent) => {
    e.stopPropagation();
    setIsDraggingArc(true);
    arcTouchRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      startCenter: mobileArcCenter,
      moved: false,
    };
  };

  const handleArcTouchMove = (e: React.TouchEvent) => {
    e.stopPropagation();
    const st = arcTouchRef.current;
    if (!st) return;
    const dx = e.touches[0].clientX - st.x;
    const dy = e.touches[0].clientY - st.y;
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) st.moved = true;
    if (Math.abs(dx) > Math.abs(dy)) {
      const maxIdx = Math.max(0, wheelItems.length - 1);
      const nextCenter = Math.max(0, Math.min(maxIdx, st.startCenter - dx / 115));
      setMobileArcCenter(nextCenter);
    }
  };

  const handleArcTouchEnd = (e: React.TouchEvent) => {
    e.stopPropagation();
    setIsDraggingArc(false);
    const st = arcTouchRef.current;
    if (!st) return;
    const dx = e.changedTouches[0].clientX - st.x;
    const dy = e.changedTouches[0].clientY - st.y;
    arcTouchRef.current = null;

    if (dy > 38 && Math.abs(dy) > Math.abs(dx)) {
      setMobileArcOpen(false);
      return;
    }
    // Snap cleanly to nearest preset index on horizontal release
    const maxIdx = Math.max(0, wheelItems.length - 1);
    setMobileArcCenter((prev) => Math.max(0, Math.min(maxIdx, Math.round(prev))));
  };

  const handleNextClick = () => {
    setSlideDir('next');
    onNextWave();
  };

  const handlePrevClick = () => {
    setSlideDir('prev');
    onPrevWave();
  };

  const handleWheelScroll = (e: React.WheelEvent) => {
    e.stopPropagation();
    const maxIdx = Math.max(0, wheelItems.length - 1);
    const step = Math.sign(e.deltaY) * 0.65;
    setWheelCenter((prev) => Math.max(0, Math.min(maxIdx, Number((prev + step).toFixed(2)))));
  };

  const handleSelectWheelItem = (item: PresetWheelItem, idx: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setWheelCenter(idx);
    setMobileArcCenter(idx);
    if (item.kind === 'shake') {
      if (!onShakeWave) return;
      setShaking(true);
      setSlideDir('next');
      onShakeWave();
      window.setTimeout(() => setShaking(false), 520);
    } else if (item.kind === 'lang' && item.langId) {
      setSlideDir('next');
      onChangeLanguage?.(waveLanguage === item.langId ? 'all' : item.langId);
    } else if (item.kind === 'unheard') {
      setSlideDir('next');
      onToggleUnheardOnly?.();
    } else if (item.kind === 'mixer') {
      onOpenArtistMixer?.();
    } else if (item.kind === 'char' && item.charId) {
      setSlideDir('next');
      onChangeCharacter(item.charId);
    } else if (item.kind === 'artist' && item.artistId && onSelectArtistWave) {
      setSlideDir('next');
      onSelectArtistWave(item.artistId, item.label);
    }
  };

  const renderPresetIcon = (item: PresetWheelItem, size = 20) => {
    if (item.kind === 'artist') {
      return item.avatarUrl ? (
        <img src={item.avatarUrl} alt={item.label} className="wave-preset-avatar-img" draggable={false} />
      ) : (
        <UserCircle2 size={size + 2} color="rgba(255,255,255,0.85)" />
      );
    }
    switch (item.icon) {
      case 'mix':
        return <Sparkles size={size} color="#fff" />;
      case 'shake':
        return <Shuffle size={size} color="#181204" />;
      case 'lang-ru':
        return <Languages size={size} color="#fff" />;
      case 'lang-foreign':
        return <Globe size={size} color="#fff" />;
      case 'unheard':
        return <Sparkles size={size} color="#fff" />;
      case 'mixer':
        return <Users size={size} color="#fff" />;
      case 'discovery':
        return <Compass size={size} color="#fff" />;
      case 'chill':
        return <Moon size={size} color="#fff" />;
      case 'energetic':
        return <Flame size={size} color="#fff" />;
      case 'workout':
        return <Dumbbell size={size} color="#fff" />;
      case 'focus':
        return <Headphones size={size} color="#fff" />;
      case 'drive':
        return <Car size={size} color="#fff" />;
      case 'party':
        return <Zap size={size} color="#fff" />;
      default:
        return <Sparkles size={size} color="#fff" />;
    }
  };

  const isItemActive = (item: PresetWheelItem) => {
    if (item.kind === 'lang') return waveLanguage === item.langId;
    if (item.kind === 'unheard') return waveUnheardOnly;
    if (item.kind === 'artist') return activeArtistWaveId === item.artistId;
    if (item.kind === 'char') return !activeArtistWaveId && waveCharacter === item.charId;
    return false;
  };

  const showDesktopTransport = !isMobileViewport || isTVMode;
  const displayTime = scrubSec !== null ? scrubSec : currentTime;
  const pct = duration > 0 ? Math.min(100, Math.max(0, (displayTime / duration) * 100)) : 0;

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
        className="wave-overlay-shell wave-split-layout"
        style={auraVars}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        {/* DESKTOP: Curved Semicircle Preset Wheel on the left (scroll with mouse wheel on hover!) */}
        {!isMobileViewport && !isTVMode && (
          <div
            className="wave-arc-wheel"
            onWheel={handleWheelScroll}
            title="Крути колёсико мыши, чтобы листать режимы"
          >
            {wheelItems.map((item, idx) => {
              const d = idx - wheelCenter;
              if (Math.abs(d) > 3.6) return null;
              const scale = Math.max(0.76, 1 - Math.abs(d) * 0.065);
              const opacity = Math.max(0.14, 1 - Math.abs(d) * 0.24);
              const active = isItemActive(item);

              return (
                <button
                  key={item.key}
                  className={`wave-arc-item ${active ? 'active' : ''} ${item.kind === 'shake' && shaking ? 'shaking' : ''}`}
                  style={{
                    transform: `translate3d(calc(${-(d * d)} * var(--arc-curve-x, 12px)), calc(${d} * var(--arc-step-y, 70px)), 0) scale(${scale})`,
                    opacity,
                  }}
                  onClick={(e) => handleSelectWheelItem(item, idx, e)}
                >
                  <span
                    className={`wave-arc-badge ${item.kind === 'artist' ? 'is-artist' : ''}`}
                    style={{
                      background: item.kind === 'artist' ? 'rgba(255,255,255,0.08)' : item.accent,
                      boxShadow: active ? `0 0 22px ${item.accent}` : `0 6px 18px rgba(0,0,0,0.42)`,
                    }}
                  >
                    {renderPresetIcon(item, 19)}
                  </span>
                  <span className="wave-arc-copy">
                    {item.sub && <span className="wave-arc-sub">{item.sub}</span>}
                    <span className="wave-arc-label">{item.label}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* MAIN CENTERPIECE: Artist-Spotlight Header + Atmospheric Portrait / Cover + Snug Capsule & Controls */}
        <div className={`wave-hero-cluster ${!lyricsMode && !isTVMode && currentTrack && currentArtistAvatar ? 'has-spotlight' : ''}`}>
          {!isTVMode && (waveSeedTrack || activeArtistWaveName) ? (
            <div className="wave-meta-subrow" onClick={(e) => e.stopPropagation()}>
              {waveSeedTrack ? (
                <button
                  type="button"
                  className="wave-seed-chip"
                  onClick={() => onClearSeedTrack?.()}
                  title="Сбросить волну по треку"
                >
                  <span>По треку: {waveSeedTrack.title}</span>
                  <X size={13} />
                </button>
              ) : activeArtistWaveName ? (
                <button
                  type="button"
                  className="wave-seed-chip"
                  onClick={() => onClearArtistWave?.()}
                  title="Сбросить волну по артисту"
                >
                  <span>В стиле: {activeArtistWaveName}</span>
                  <X size={13} />
                </button>
              ) : null}
            </div>
          ) : null}

          {!isTVMode && currentTrack && !lyricsMode && currentArtistAvatar ? (
            <div className="wave-artist-spotlight-name">{currentTrack.artist}</div>
          ) : (
            <div className="wave-hero-heading">
              Моя <span className="serif-italic">волна</span>
            </div>
          )}

          <div
            ref={centerRef}
            className={`wave-liquid-stage ${isPlaying ? 'playing' : 'paused'} ${!currentTrack ? 'idle' : ''} ${shaking ? 'shaking' : ''}`}
            onClick={isMobileViewport && !isTVMode ? onStartOrToggleWave : !currentTrack ? onStartOrToggleWave : undefined}
            title={
              !currentTrack
                ? 'Включить Мою волну'
                : isMobileViewport && !isTVMode
                ? isPlaying
                  ? 'Нажми для паузы'
                  : 'Нажми, чтобы включить'
                : undefined
            }
            style={{
              cursor: !currentTrack || (isMobileViewport && !isTVMode) ? 'pointer' : 'default',
              transition: isDraggingStage ? 'none' : undefined,
              transform: `translate3d(${dragOffset}px, 0, 0) rotate(${dragOffset * 0.06}deg)`,
            }}
          >
            <div className="wave-nebula-cloud wave-nebula-1" />
            <div className="wave-nebula-cloud wave-nebula-2" />
            <div className="wave-nebula-cloud wave-nebula-3" />

            <div className="wave-sonar-ring wave-sonar-1" />
            <div className="wave-sonar-ring wave-sonar-2" />

            {!currentTrack ? (
              /* Idle / First-Launch State: Glowing SeedWave Glass Portal (no empty square!) */
              <div className="wave-idle-portal">
                <div className="wave-idle-ring wave-idle-ring-1" />
                <div className="wave-idle-ring wave-idle-ring-2" />
                <div className="wave-idle-orb">
                  <SeedWaveLogo size={68} plain className="wave-idle-glyph" />
                </div>
              </div>
            ) : lyricsMode ? (
              /* Inline Atmospheric Wave Lyrics Stage (floats right where the big cover was!) */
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
                              ref={(el) => {
                                lyricRowRefs.current[realIdx] = el;
                              }}
                              className={`wave-lyric-row ${cls}`}
                              onClick={() => onSeek?.(Math.max(0, line.time - lyricOffset))}
                            >
                              {line.text}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div className="wave-lyric-sync-bar">
                      <button className="wave-sync-pill" onClick={() => nudgeInlineOffset(-0.5)} title="Сдвинуть текст раньше">
                        −0.5с
                      </button>
                      {lyricOffset !== 0 && (
                        <button className="wave-sync-pill" onClick={() => nudgeInlineOffset(-lyricOffset)} title="Сбросить сдвиг">
                          {lyricOffset > 0 ? `+${lyricOffset}с` : `${lyricOffset}с`}
                        </button>
                      )}
                      <button className="wave-sync-pill" onClick={() => nudgeInlineOffset(0.5)} title="Сдвинуть текст позже">
                        +0.5с
                      </button>
                    </div>
                  </div>
                ) : inlineLyrics.plain ? (
                  <div className="wave-lyric-plain-scroll">{inlineLyrics.plain}</div>
                ) : (
                  <div className="wave-lyric-status">
                    Текст для «{currentTrack.artist} — {currentTrack.title}» не найден
                  </div>
                )}
              </div>
            ) : !isTVMode && currentArtistAvatar ? (
              /* Artist-Spotlight Portrait emerging from Liquid Aura + Docked Track Cover perched above capsule! */
              <div className="wave-artist-spotlight-stage">
                <div
                  key={`art-${currentTrack.hash}`}
                  className={`wave-artist-portrait-wrap ${slideDir === 'prev' ? 'wave-enter-prev' : 'wave-enter-next'}`}
                >
                  <img
                    src={currentArtistAvatar}
                    alt={currentTrack.artist}
                    className="wave-artist-portrait-img"
                    decoding="async"
                    draggable={false}
                  />
                </div>
                {coverUrl && (
                  <div
                    key={`cov-${currentTrack.hash}`}
                    className="wave-spotlight-mini-cover"
                    style={{ backgroundImage: `url(${coverUrl})` }}
                  />
                )}
              </div>
            ) : (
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
                  key={currentTrack.hash}
                  className={`wave-cover-card ${slideDir === 'prev' ? 'wave-enter-prev' : 'wave-enter-next'}`}
                >
                  {coverUrl ? (
                    <img
                      src={coverUrl}
                      alt={currentTrack.title}
                      className="wave-cover-img"
                      decoding="async"
                      draggable={false}
                    />
                  ) : (
                    <div
                      className="wave-cover-img wave-cover-placeholder"
                      style={{ background: currentTrack.coverGradient || 'linear-gradient(135deg, #ff4d1a, #7f1d1d)' }}
                    >
                      <SeedWaveLogo size={76} plain className="wave-placeholder-glyph" />
                    </div>
                  )}
                  <div className="wave-cover-sheen" />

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
            )}
          </div>

          {/* Glass Track-Progress Capsule + Docked Mini-Cover (in Lyrics Mode) + Desktop Transport Controls */}
          <div
            className="wave-bottom-info"
            style={{
              transition: isDraggingStage ? 'none' : undefined,
              transform: `translate3d(${dragOffset * 0.4}px, 0, 0)`,
              width: '100%',
              maxWidth: 540,
              padding: '0 14px',
            }}
          >
            {lyricsMode && currentTrack && (
              <button
                className="wave-docked-cover"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenLyrics?.();
                }}
                title="Вернуть большую обложку"
              >
                {coverUrl ? (
                  <img src={coverUrl} alt={currentTrack.title} draggable={false} />
                ) : (
                  <div
                    className="wave-docked-cover-fallback"
                    style={{ background: currentTrack.coverGradient || 'linear-gradient(135deg, #ff4d1a, #7f1d1d)' }}
                  >
                    <SeedWaveLogo size={24} plain />
                  </div>
                )}
              </button>
            )}
            {!waveHasTracks && isWaveActive ? (
              <div className="wave-empty-hint">
                Все доступные незнакомые треки уже прослушаны или скрыты
              </div>
            ) : (
              <>
                <div className="wave-capsule-row" onClick={(e) => e.stopPropagation()}>
                  {!isMobileViewport && !isTVMode && onChangeVolume && (
                    <div
                      className="wave-vol-anchor"
                      onMouseEnter={() => {
                        if (volCloseTimerRef.current) {
                          window.clearTimeout(volCloseTimerRef.current);
                          volCloseTimerRef.current = null;
                        }
                        setVolOpen(true);
                      }}
                      onMouseLeave={() => {
                        if (volCloseTimerRef.current) window.clearTimeout(volCloseTimerRef.current);
                        volCloseTimerRef.current = window.setTimeout(() => {
                          setVolOpen(false);
                          volCloseTimerRef.current = null;
                        }, 180);
                      }}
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
                            style={{ ['--vol-pct' as any]: `${Math.round(volume * 100)}%` } as React.CSSProperties}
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
                      <HeartOff
                        size={16}
                        fill={isDisliked ? '#ff4d6d' : 'none'}
                        color={isDisliked ? '#ff4d6d' : 'currentColor'}
                      />
                    </button>
                  ) : null}

                  <div
                    ref={capsuleRef}
                    className={`wave-track-capsule ${scrubSec !== null ? 'scrubbing' : ''}`}
                    onPointerDown={!isMobileViewport ? handleCapsulePointerDown : undefined}
                    onPointerMove={!isMobileViewport ? handleCapsulePointerMove : undefined}
                    onPointerUp={!isMobileViewport ? handleCapsulePointerUp : undefined}
                    onPointerCancel={!isMobileViewport ? handleCapsulePointerUp : undefined}
                    onClick={
                      isMobileViewport
                        ? (e) => {
                            e.stopPropagation();
                            if (currentTrack && onOpenPlayer) onOpenPlayer();
                            else onStartOrToggleWave();
                          }
                        : (e) => e.stopPropagation()
                    }
                    onTouchStart={(e) => e.stopPropagation()}
                    onTouchMove={(e) => e.stopPropagation()}
                    onTouchEnd={(e) => e.stopPropagation()}
                    title={
                      currentTrack
                        ? isMobileViewport
                          ? 'Открыть плеер'
                          : 'Нажми или потяни влево/вправо, чтобы перемотать'
                        : undefined
                    }
                  >
                    <div className="wave-capsule-fill" style={{ width: `${pct}%` }} />
                    <div className="wave-capsule-content">
                      {currentTrack ? (
                        <>
                          <span className="wave-capsule-time">{fmtSec(displayTime)}</span>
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

                  {(onOpenLyrics || onOpenCarMode || onCycleSleepTimer || (canRate && (onOpenRooms || onCreateRoom || onOpenHandoff))) && (
                    <div className="wave-more-anchor">
                      <button
                        className={`wave-ctrl-btn wave-ctrl-sm ${moreOpen ? 'active' : ''}`}
                        title="Ещё"
                        onClick={(e) => {
                          e.stopPropagation();
                          setMoreOpen(true);
                        }}
                      >
                        <MoreHorizontal size={17} />
                      </button>
                    </div>
                  )}
                </div>

                {showDesktopTransport && (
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
                )}

                {!isTVMode && waveTrackReason && currentTrack && !lyricsMode && (
                  <div className="wave-bottom-insight" onClick={(e) => e.stopPropagation()}>
                    <Sparkles size={13} color="#ff8c42" />
                    <span>{waveTrackReason}</span>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* MOBILE: Swipe-Up / Swipe-Down Curved Semicircle Arch (⌒) */}
        {isMobileViewport && !isTVMode && (
          <>
            {!mobileArcOpen && (
              <button
                className="wave-mobile-arc-pull"
                onClick={(e) => {
                  e.stopPropagation();
                  setMobileArcOpen(true);
                }}
              >
                <span className="wave-arc-grabber" />
                <span>Режимы волны</span>
              </button>
            )}

            <div
              className={`wave-mobile-arc-sheet ${mobileArcOpen ? 'open' : 'closed'} ${isDraggingArc ? 'dragging' : ''}`}
              onTouchStart={handleArcTouchStart}
              onTouchMove={handleArcTouchMove}
              onTouchEnd={handleArcTouchEnd}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                className="wave-mobile-arc-handle"
                onClick={() => setMobileArcOpen(false)}
                aria-label="Скрыть режимы"
              >
                <span className="wave-arc-grabber" />
              </button>

              <div className="wave-mobile-arc-stage">
                {wheelItems.map((item, idx) => {
                  const d = idx - mobileArcCenter;
                  if (Math.abs(d) > 2.6) return null;
                  const x = d * 118;
                  // Semicircle arch curving gently downward on left & right edges
                  const y = d * d * 24;
                  const rot = d * 7;
                  const scale = Math.max(0.76, 1 - Math.abs(d) * 0.11);
                  const opacity = Math.max(0.22, 1 - Math.abs(d) * 0.3);
                  const active = isItemActive(item);

                  return (
                    <button
                      key={item.key}
                      className={`wave-dome-card wave-mobile-arc-card ${active ? 'active' : ''}`}
                      style={{
                        background: item.domeBg,
                        transform: `translate3d(calc(-50% + ${x}px), ${y}px, 0) rotate(${rot}deg) scale(${scale})`,
                        opacity,
                        zIndex: 10 - Math.round(Math.abs(d) * 3),
                      }}
                      onClick={(e) => handleSelectWheelItem(item, idx, e)}
                    >
                      <span
                        className={`wave-dome-badge ${item.kind === 'artist' ? 'is-artist' : ''}`}
                        style={{
                          background: item.kind === 'artist' ? 'rgba(20,18,24,0.85)' : item.accent,
                        }}
                      >
                        {renderPresetIcon(item, 18)}
                      </span>
                      {item.sub && <span className="wave-dome-sub">{item.sub}</span>}
                      <span className="wave-dome-label">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>

      {/* MY WAVE 3-DOT BOTTOM ACTION SHEET (unified with Player bottom sheet + swipe-down gesture!) */}
      {moreOpen && (
        <div
          className="fs-device-overlay"
          style={{ position: 'fixed', zIndex: 280 }}
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="fs-actions-sheet"
            style={{
              maxWidth: isMobileViewport ? '100%' : 460,
              transform: moreDragY > 0 ? `translate3d(0, ${moreDragY}px, 0)` : undefined,
              transition: moreDragY > 0 ? 'none' : 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)',
            }}
            onClick={(e) => e.stopPropagation()}
            onTouchStart={handleMoreTouchStart}
            onTouchMove={handleMoreTouchMove}
            onTouchEnd={handleMoreTouchEnd}
            onTouchCancel={() => {
              moreDragRef.current.active = false;
              setMoreDragY(0);
            }}
          >
            <div className="fs-device-handle" />

            {currentTrack && (
              <>
                <div
                  className="fs-actions-header"
                  style={onOpenTrackPlaylist ? { cursor: 'pointer' } : undefined}
                  onClick={() => {
                    if (onOpenTrackPlaylist) {
                      setMoreOpen(false);
                      onOpenTrackPlaylist(currentTrack);
                    }
                  }}
                >
                  <div
                    className="fs-actions-cover"
                    style={{ background: coverUrl ? `url(${coverUrl}) center/cover` : currentTrack.coverGradient }}
                  />
                  <div className="fs-actions-meta">
                    <div className="fs-actions-title">{currentTrack.title}</div>
                    <div className="fs-actions-sub">{fmtSec(duration || currentTrack.duration)}</div>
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
                            setMoreOpen(false);
                            onOpenArtistByName(artName, currentTrack);
                          }
                        }}
                      >
                        <span
                          className="tas-artist-ava"
                          style={{
                            background:
                              i === 0 && coverUrl
                                ? `url(${coverUrl}) center/cover`
                                : 'linear-gradient(135deg, #2b2b34, #18181f)',
                          }}
                        />
                        <span>{artName}</span>
                      </button>
                    ))}
                </div>
              </>
            )}

            <div className="fs-quick-circles">
              {canRate && onToggleLike && currentTrack && (
                <button
                  type="button"
                  className={`fs-quick-circle-item ${isLiked ? 'active' : ''}`}
                  onClick={() => onToggleLike()}
                >
                  <span className="fs-quick-circle-bg">
                    <Heart size={22} fill={isLiked ? 'currentColor' : 'none'} />
                  </span>
                  <span>Нравится</span>
                </button>
              )}

              {onOpenLyrics && currentTrack && (
                <button
                  type="button"
                  className={`fs-quick-circle-item ${lyricsMode ? 'active' : ''}`}
                  onClick={() => {
                    setMoreOpen(false);
                    onOpenLyrics();
                  }}
                >
                  <span className="fs-quick-circle-bg">
                    <Mic2 size={21} />
                  </span>
                  <span>{lyricsMode ? 'Обложка' : 'Текст'}</span>
                </button>
              )}

              {onOpenCarMode && (
                <button
                  type="button"
                  className="fs-quick-circle-item"
                  onClick={() => {
                    setMoreOpen(false);
                    onOpenCarMode();
                  }}
                >
                  <span className="fs-quick-circle-bg">
                    <Car size={21} />
                  </span>
                  <span>В машине</span>
                </button>
              )}
            </div>

            <div className="fs-sheet-rows">
              {canRate && onShareTrack && currentTrack && (
                <button
                  type="button"
                  className="fs-sheet-row"
                  onClick={() => {
                    setMoreOpen(false);
                    onShareTrack(currentTrack);
                  }}
                >
                  <Share2 size={19} />
                  <span>Поделиться треком</span>
                </button>
              )}
              {canRate && onAddToPlaylist && currentTrack && (
                <button
                  type="button"
                  className="fs-sheet-row"
                  onClick={() => {
                    setMoreOpen(false);
                    onAddToPlaylist(currentTrack);
                  }}
                >
                  <Plus size={19} />
                  <span>Добавить в плейлист</span>
                </button>
              )}
              {canRate && onOpenRooms && (
                <button
                  type="button"
                  className="fs-sheet-row"
                  onClick={() => {
                    setMoreOpen(false);
                    onOpenRooms();
                  }}
                >
                  <Users size={19} />
                  <span>Слушать в комнате</span>
                </button>
              )}
              {canRate && onCreateRoom && (
                <button
                  type="button"
                  className="fs-sheet-row"
                  onClick={() => {
                    setMoreOpen(false);
                    onCreateRoom();
                  }}
                >
                  <Radio size={19} />
                  <span>Создать эфир с друзьями</span>
                </button>
              )}
              {onCycleSleepTimer && (
                <button type="button" className="fs-sheet-row" onClick={() => onCycleSleepTimer()}>
                  <Timer size={19} />
                  <span>
                    {sleepRemainingMin ? `Таймер сна: ${sleepRemainingMin} мин` : 'Таймер сна (выкл)'}
                  </span>
                </button>
              )}
              {onToggleSleepAtTrackEnd && (
                <button
                  type="button"
                  className="fs-sheet-row"
                  onClick={() => {
                    onToggleSleepAtTrackEnd();
                    setMoreOpen(false);
                  }}
                >
                  <Moon
                    size={19}
                    fill={sleepAtTrackEnd ? '#ff4d1a' : 'none'}
                    color={sleepAtTrackEnd ? '#ff4d1a' : 'currentColor'}
                  />
                  <span style={sleepAtTrackEnd ? { color: '#ff4d1a', fontWeight: 700 } : undefined}>
                    Остановить в конце трека
                  </span>
                </button>
              )}
              {waveHistoryTracks.length > 0 && onPlayHistoryTrack && (
                <button
                  type="button"
                  className="fs-sheet-row"
                  onClick={() => {
                    setHistoryOpen((v) => !v);
                  }}
                >
                  <Clock size={19} />
                  <span>История волны</span>
                </button>
              )}
              {historyOpen && waveHistoryTracks.length > 0 && onPlayHistoryTrack && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 220, overflowY: 'auto', padding: '4px 6px' }}>
                  {waveHistoryTracks.slice(0, 20).map((ht, i) => (
                    <button
                      key={`wh-${ht.hash}-${i}`}
                      type="button"
                      className="fs-sheet-row"
                      style={{ padding: '7px 10px', fontSize: 13 }}
                      onClick={() => {
                        setHistoryOpen(false);
                        setMoreOpen(false);
                        onPlayHistoryTrack(ht);
                      }}
                    >
                      <Play size={13} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {ht.artist} — {ht.title}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {canRate && onDislike && currentTrack && (
                <>
                  <div className="fs-sheet-divider" />
                  <button
                    type="button"
                    className="fs-sheet-row muted"
                    onClick={() => {
                      setMoreOpen(false);
                      onDislike();
                    }}
                  >
                    <HeartOff
                      size={19}
                      fill={isDisliked ? '#ff4d6d' : 'none'}
                      color={isDisliked ? '#ff4d6d' : 'currentColor'}
                    />
                    <span>{isDisliked ? 'Убрать дизлайк' : 'Не нравится'}</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
});
