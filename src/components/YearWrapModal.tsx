import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Headphones,
  Heart,
  Music2,
  Pause,
  Play,
  Share2,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { Artist, SwarmTrack } from '../types';
import { formatDurationHuman, ListeningStats } from '../audio/statsStore';

interface YearWrapModalProps {
  year?: number;
  userName: string;
  userAvatar?: string;
  listeningStats: ListeningStats;
  tracks: SwarmTrack[];
  favoriteTracks: SwarmTrack[];
  artists: Artist[];
  covers: Record<string, string>;
  onPlayTrack: (track: SwarmTrack) => void;
  onPlayTopPlaylist: (topTracks: SwarmTrack[]) => void;
  onToast: (msg: string) => void;
  onClose: () => void;
}

const SLIDE_COUNT = 6;
const SLIDE_MS = 8500;

interface Archetype {
  id: string;
  title: string;
  badge: string;
  emoji: string;
  desc: string;
  accent: string;
}

type CardThemeId = 'fire' | 'neon' | 'gold' | 'cyber';

const CARD_THEMES: Record<
  CardThemeId,
  { label: string; dot: string; bg: string; c1: string; c2: string; c3: string; glow1: string; glow2: string; accent: string }
> = {
  fire: {
    label: 'Огонь',
    dot: '#ff4d1a',
    bg: 'linear-gradient(155deg, rgba(255, 77, 26, 0.34), rgba(18, 10, 14, 0.96))',
    c1: '#1a090d',
    c2: '#3b0d0a',
    c3: '#09090d',
    glow1: 'rgba(255, 77, 26, 0.55)',
    glow2: 'rgba(250, 204, 21, 0.35)',
    accent: '#fde047',
  },
  neon: {
    label: 'Неон',
    dot: '#a855f7',
    bg: 'linear-gradient(155deg, rgba(168, 85, 247, 0.36), rgba(14, 9, 26, 0.96))',
    c1: '#130724',
    c2: '#3b0764',
    c3: '#090714',
    glow1: 'rgba(192, 132, 252, 0.52)',
    glow2: 'rgba(236, 72, 153, 0.36)',
    accent: '#f0abfc',
  },
  gold: {
    label: 'Золото',
    dot: '#f59e0b',
    bg: 'linear-gradient(155deg, rgba(245, 158, 11, 0.32), rgba(20, 14, 7, 0.96))',
    c1: '#1c1205',
    c2: '#451a03',
    c3: '#0c0905',
    glow1: 'rgba(251, 191, 36, 0.5)',
    glow2: 'rgba(249, 115, 22, 0.34)',
    accent: '#fde047',
  },
  cyber: {
    label: 'Кибер',
    dot: '#06b6d4',
    bg: 'linear-gradient(155deg, rgba(6, 182, 212, 0.34), rgba(6, 18, 28, 0.96))',
    c1: '#051923',
    c2: '#083344',
    c3: '#040c14',
    glow1: 'rgba(34, 211, 238, 0.5)',
    glow2: 'rgba(59, 130, 246, 0.38)',
    accent: '#67e8f9',
  },
};

function useCountUp(target: number, active: boolean, durationMs = 900): number {
  const [val, setVal] = useState(0);
  useEffect(() => {
    if (!active) {
      setVal(0);
      return;
    }
    if (target <= 0) {
      setVal(0);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setVal(Math.round(target * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, active, durationMs]);
  return val;
}

const CONFETTI_COLORS = ['#fde047', '#ff4d1a', '#a855f7', '#38bdf8', '#22c55e', '#f472b6'];

export const YearWrapModal: React.FC<YearWrapModalProps> = ({
  year = 2026,
  userName,
  userAvatar,
  listeningStats,
  tracks,
  favoriteTracks,
  artists,
  covers,
  onPlayTrack,
  onPlayTopPlaylist,
  onToast,
  onClose,
}) => {
  const [slide, setSlide] = useState(0);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const [savingPng, setSavingPng] = useState(false);

  // Interactive states
  const [confettiBurst, setConfettiBurst] = useState(0);
  const [quizGuess, setQuizGuess] = useState<string | null>(null);
  const [artistRevealed, setArtistRevealed] = useState(false);
  const [cardFlipped, setCardFlipped] = useState(false);
  const [playingPreviewHash, setPlayingPreviewHash] = useState<string | null>(null);
  const [cardTheme, setCardTheme] = useState<CardThemeId>('fire');
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });

  const touchStartX = useRef<number | null>(null);

  const triggerConfetti = useCallback(() => {
    setConfettiBurst((n) => n + 1);
  }, []);

  const trackByHash = useMemo(() => {
    const m = new Map<string, SwarmTrack>();
    for (const t of tracks) m.set(t.hash, t);
    return m;
  }, [tracks]);

  const artistByName = useMemo(() => {
    const m = new Map<string, Artist>();
    for (const a of artists) m.set(a.name.trim().toLowerCase(), a);
    return m;
  }, [artists]);

  const wrapData = useMemo(() => {
    const totalSeconds = listeningStats.totalSeconds || 0;
    const totalMinutes = Math.max(1, Math.round(totalSeconds / 60));

    let topTracks = Object.entries(listeningStats.trackSeconds || {})
      .sort((a, b) => b[1] - a[1])
      .map(([hash, sec]) => ({ track: trackByHash.get(hash), sec }))
      .filter((x): x is { track: SwarmTrack; sec: number } => Boolean(x.track));

    if (topTracks.length < 5) {
      const seen = new Set(topTracks.map((x) => x.track.hash));
      const pool = favoriteTracks.length > 0 ? favoriteTracks : tracks;
      for (const tr of pool) {
        if (seen.has(tr.hash)) continue;
        seen.add(tr.hash);
        topTracks.push({ track: tr, sec: Math.round(tr.duration || 180) });
        if (topTracks.length >= 25) break;
      }
    }

    let topArtists: Array<{ name: string; sec: number; artist?: Artist }> = Object.entries(
      listeningStats.artistSeconds || {}
    )
      .sort((a, b) => b[1] - a[1])
      .map(([name, sec]) => {
        const rec = artistByName.get(name.trim().toLowerCase());
        return { name: rec?.name || name, sec, artist: rec };
      });

    if (topArtists.length < 5) {
      const map = new Map<string, { name: string; sec: number; artist?: Artist }>();
      for (const a of topArtists) map.set(a.name.toLowerCase(), a);
      for (const item of topTracks) {
        const nm = (item.track.artist || 'Неизвестный').trim();
        const key = nm.toLowerCase();
        const rec = artistByName.get(key);
        const cur = map.get(key);
        if (cur) cur.sec += item.sec;
        else map.set(key, { name: rec?.name || nm, sec: item.sec, artist: rec });
      }
      topArtists = Array.from(map.values()).sort((a, b) => b.sec - a.sec);
    }

    const uniqueTracksCount = Math.max(
      Object.keys(listeningStats.trackSeconds || {}).length,
      favoriteTracks.length
    );
    const uniqueArtistsCount = Math.max(
      Object.keys(listeningStats.artistSeconds || {}).length,
      new Set(favoriteTracks.map((t) => (t.artist || '').trim().toLowerCase())).size
    );

    const topArtist = topArtists[0] || null;
    const topTrack = topTracks[0] || null;
    const topArtistShare =
      topArtist && totalSeconds > 0 ? Math.min(99, Math.round((topArtist.sec / totalSeconds) * 100)) : 28;

    // Quiz choices (up to 4 artists, deterministically shuffled so #1 isn't always first)
    const quizCandidates = topArtists.slice(0, 4);
    const quizOptions =
      quizCandidates.length >= 2
        ? [...quizCandidates].sort((a, b) => a.name.localeCompare(b.name, 'ru'))
        : [];

    const hour = new Date().getHours();
    let archetype: Archetype;
    if (topArtistShare >= 38 && topArtist) {
      archetype = {
        id: 'devoted',
        title: 'Преданный фанат',
        badge: 'ТОП-1% СЛУШАТЕЛЕЙ',
        emoji: '👑',
        desc: `Ты знаешь каждый трек ${topArtist.name} наизусть — верность стилю на максимуме.`,
        accent: '#f59e0b',
      };
    } else if (uniqueArtistsCount >= 20) {
      archetype = {
        id: 'explorer',
        title: 'Охотник за новинками',
        badge: 'КОЛЛЕКЦИОНЕР ЗВУКА',
        emoji: '🧭',
        desc: 'Твой плейлист не знает границ — ты постоянно открываешь свежих артистов в волне.',
        accent: '#a855f7',
      };
    } else if (hour >= 22 || hour < 5) {
      archetype = {
        id: 'night',
        title: 'Ночной странник',
        badge: 'НОЧНОЙ ПОТОК',
        emoji: '🌙',
        desc: 'Лучшие треки звучат после полуночи — атмосфера, бас и бесконечная волна.',
        accent: '#38bdf8',
      };
    } else {
      archetype = {
        id: 'wave',
        title: 'Повелитель волны',
        badge: 'SEEDWAVE CHECKPOINT',
        emoji: '⚡',
        desc: 'Музыка сопровождает каждый твой день — идеальный баланс драйва и любимых хитов.',
        accent: '#ff4d1a',
      };
    }

    let comparison = 'Отличный музыкальный марафон без пауз';
    if (totalMinutes >= 600) comparison = 'Как перелёт Москва — Токио туда и обратно';
    else if (totalMinutes >= 180) comparison = `Как ${Math.max(2, Math.round(totalMinutes / 45))} полных альбома подряд`;
    else if (totalMinutes >= 40) comparison = `Отличное начало твоей музыкальной истории ${year}`;

    return {
      totalSeconds,
      totalMinutes,
      totalHours: Math.round(totalSeconds / 3600),
      uniqueTracksCount,
      uniqueArtistsCount,
      favoritesCount: favoriteTracks.length,
      topTracks: topTracks.slice(0, 25),
      topArtists: topArtists.slice(0, 5),
      quizOptions,
      topArtist,
      topTrack,
      topArtistShare,
      archetype,
      comparison,
    };
  }, [listeningStats, trackByHash, artistByName, favoriteTracks, tracks, year]);

  // Animated count-ups for Slide 1
  const animMainTime = useCountUp(
    wrapData.totalSeconds >= 3600 ? wrapData.totalHours : wrapData.totalMinutes,
    slide === 1,
    950
  );
  const animUniqueTracks = useCountUp(wrapData.uniqueTracksCount, slide === 1, 800);
  const animUniqueArtists = useCountUp(wrapData.uniqueArtistsCount, slide === 1, 850);
  const animFavs = useCountUp(wrapData.favoritesCount, slide === 1, 900);

  const goNext = useCallback(() => {
    setSlide((s) => (s < SLIDE_COUNT - 1 ? s + 1 : s));
    setProgress(0);
  }, []);

  const goPrev = useCallback(() => {
    setSlide((s) => (s > 0 ? s - 1 : 0));
    setProgress(0);
  }, []);

  // Pause auto-advance on interactive gates (Slide 0 intro, Slide 2 quiz before reveal, Slide 4 card before flip, Slide 5 final)
  const isWaitingForInteraction =
    slide === 0 ||
    (slide === 2 && wrapData.quizOptions.length >= 2 && !artistRevealed) ||
    (slide === 4 && !cardFlipped) ||
    slide >= SLIDE_COUNT - 1;

  useEffect(() => {
    if (paused || isWaitingForInteraction) return;
    const stepMs = 50;
    const id = window.setInterval(() => {
      setProgress((prev) => {
        const next = prev + (stepMs / SLIDE_MS) * 100;
        if (next >= 100) {
          setSlide((s) => (s < SLIDE_COUNT - 1 ? s + 1 : s));
          return 0;
        }
        return next;
      });
    }, stepMs);
    return () => window.clearInterval(id);
  }, [paused, isWaitingForInteraction, slide]);

  // Keyboard navigation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') goNext();
      else if (e.key === 'ArrowLeft') goPrev();
      else if (e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, goNext, goPrev]);

  const handleUnpackStart = () => {
    triggerConfetti();
    goNext();
  };

  const handleQuizPick = (artistName: string) => {
    if (quizGuess) return;
    setQuizGuess(artistName);
    const correct = artistName.toLowerCase() === (wrapData.topArtist?.name || '').toLowerCase();
    if (correct) triggerConfetti();
    window.setTimeout(() => {
      setArtistRevealed(true);
      if (!correct) triggerConfetti();
    }, 650);
  };

  const handleFlipArchetype = () => {
    if (!cardFlipped) {
      setCardFlipped(true);
      triggerConfetti();
    } else {
      setCardFlipped(false);
    }
  };

  const handlePlayPreview = (tr: SwarmTrack) => {
    setPaused(true);
    setPlayingPreviewHash(tr.hash);
    onPlayTrack(tr);
  };

  const handleShareSummaryText = useCallback(async () => {
    const top3 = wrapData.topTracks
      .slice(0, 3)
      .map((x, i) => `${i + 1}. ${x.track.artist} — ${x.track.title}`)
      .join('\n');
    const summaryText = `🎧 Мои итоги ${year} в SeedWave!\n${wrapData.archetype.emoji} Роль: ${wrapData.archetype.title}\n👑 Артист года: ${wrapData.topArtist?.name || 'Моя волна'}\n⏱️ В потоке: ${formatDurationHuman(wrapData.totalSeconds) || `${wrapData.totalMinutes} мин`}\n\nТоп-3 трека:\n${top3}\n\n${window.location.origin}`;

    const nativeBridge = (window as any).SeedWaveAndroid;
    if (nativeBridge && typeof nativeBridge.shareText === 'function') {
      nativeBridge.shareText(`Мои итоги ${year} в SeedWave`, summaryText);
      return;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: `Мои итоги ${year} в SeedWave`, text: summaryText });
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(summaryText);
      onToast('🔗 Итоги года скопированы — можно вставить в Telegram!');
    } catch {
      onToast('Не удалось скопировать текст');
    }
  }, [wrapData, year, onToast]);

  const handleSavePng = useCallback(async () => {
    setSavingPng(true);
    try {
      const th = CARD_THEMES[cardTheme];
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1920;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const bg = ctx.createLinearGradient(0, 0, 1080, 1920);
      bg.addColorStop(0, th.c1);
      bg.addColorStop(0.45, th.c2);
      bg.addColorStop(1, th.c3);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 1080, 1920);

      const g1 = ctx.createRadialGradient(840, 320, 40, 840, 320, 560);
      g1.addColorStop(0, th.glow1);
      g1.addColorStop(1, 'transparent');
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, 1080, 1920);

      const g2 = ctx.createRadialGradient(220, 1480, 40, 220, 1480, 560);
      g2.addColorStop(0, th.glow2);
      g2.addColorStop(1, 'transparent');
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, 1080, 1920);

      ctx.fillStyle = th.dot;
      ctx.font = '800 34px system-ui, -apple-system, sans-serif';
      ctx.fillText('SEEDWAVE CHECKPOINT', 88, 140);

      ctx.fillStyle = th.accent;
      ctx.font = '900 132px system-ui, -apple-system, sans-serif';
      ctx.fillText(String(year), 84, 275);

      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.font = '600 40px system-ui, -apple-system, sans-serif';
      ctx.fillText(userName, 88, 345);

      // Rounded archetype card
      ctx.fillStyle = 'rgba(255,255,255,0.09)';
      ctx.beginPath();
      ctx.roundRect(84, 410, 912, 170, 32);
      ctx.fill();
      ctx.fillStyle = th.accent;
      ctx.font = '800 28px system-ui, -apple-system, sans-serif';
      ctx.fillText(`${wrapData.archetype.emoji}  ${wrapData.archetype.badge}`, 124, 475);
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 50px system-ui, -apple-system, sans-serif';
      ctx.fillText(wrapData.archetype.title, 124, 542);

      const statsY = 675;
      const drawStat = (x: number, label: string, val: string) => {
        ctx.fillStyle = 'rgba(255,255,255,0.58)';
        ctx.font = '600 28px system-ui, -apple-system, sans-serif';
        ctx.fillText(label, x, statsY);
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 62px system-ui, -apple-system, sans-serif';
        ctx.fillText(val, x, statsY + 72);
      };
      drawStat(88, 'ВРЕМЯ В ПОТОКЕ', formatDurationHuman(wrapData.totalSeconds) || `${wrapData.totalMinutes} мин`);
      drawStat(580, 'В ЛЮБИМОМ', `${wrapData.favoritesCount} трек.`);

      ctx.fillStyle = 'rgba(255,255,255,0.58)';
      ctx.font = '700 28px system-ui, -apple-system, sans-serif';
      ctx.fillText('АРТИСТ ГОДА #1', 88, 865);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 70px system-ui, -apple-system, sans-serif';
      ctx.fillText((wrapData.topArtist?.name || 'Твоя волна').slice(0, 24), 88, 945);

      ctx.fillStyle = 'rgba(255,255,255,0.58)';
      ctx.font = '700 28px system-ui, -apple-system, sans-serif';
      ctx.fillText('ТОП-5 ТРЕКОВ ГОДА', 88, 1085);

      wrapData.topTracks.slice(0, 5).forEach((item, idx) => {
        const y = 1165 + idx * 108;
        ctx.fillStyle = th.accent;
        ctx.font = '900 42px system-ui, -apple-system, sans-serif';
        ctx.fillText(`${idx + 1}`, 88, y);
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 38px system-ui, -apple-system, sans-serif';
        ctx.fillText(item.track.title.slice(0, 34), 152, y - 6);
        ctx.fillStyle = 'rgba(255,255,255,0.62)';
        ctx.font = '500 28px system-ui, -apple-system, sans-serif';
        ctx.fillText(item.track.artist.slice(0, 40), 152, y + 32);
      });

      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.font = '600 28px system-ui, -apple-system, sans-serif';
      ctx.fillText('SeedWave • P2P Музыка', 88, 1835);

      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `SeedWave-${year}-${cardTheme}.png`;
      a.click();
      triggerConfetti();
      onToast(`📸 Карточка SeedWave ${year} сохранена!`);
    } catch {
      onToast('Не удалось сохранить картинку');
    } finally {
      setSavingPng(false);
    }
  }, [wrapData, year, userName, cardTheme, onToast, triggerConfetti]);

  const topArtistImg =
    wrapData.topArtist?.artist?.wavePhotoUrl ||
    wrapData.topArtist?.artist?.avatarDataUrl ||
    (wrapData.topTrack ? covers[wrapData.topTrack.track.hash] : undefined);

  const slideThemes = [
    'linear-gradient(155deg, #2d0a12 0%, #7f1d1d 42%, #140609 100%)',
    'linear-gradient(155deg, #1b0b2e 0%, #4c1d95 45%, #0b0616 100%)',
    'linear-gradient(155deg, #2a1205 0%, #9a3412 48%, #0e0604 100%)',
    'linear-gradient(155deg, #071f2e 0%, #0e7490 46%, #050f16 100%)',
    'linear-gradient(155deg, #1d0c24 0%, #86198f 48%, #0d0612 100%)',
    `linear-gradient(155deg, ${CARD_THEMES[cardTheme].c1} 0%, ${CARD_THEMES[cardTheme].c2} 48%, ${CARD_THEMES[cardTheme].c3} 100%)`,
  ];

  const showQuiz = slide === 2 && wrapData.quizOptions.length >= 2 && !artistRevealed;

  return (
    <div className="wrap-backdrop" onClick={onClose}>
      <div
        className="wrap-stage"
        style={{ background: slideThemes[slide] }}
        onClick={(e) => e.stopPropagation()}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const nx = (e.clientX - rect.left) / rect.width - 0.5;
          const ny = (e.clientY - rect.top) / rect.height - 0.5;
          setTilt({ rx: -ny * 12, ry: nx * 12 });
        }}
        onMouseLeave={() => setTilt({ rx: 0, ry: 0 })}
        onTouchStart={(e) => {
          touchStartX.current = e.touches[0].clientX;
        }}
        onTouchEnd={(e) => {
          if (touchStartX.current === null) return;
          const dx = e.changedTouches[0].clientX - touchStartX.current;
          touchStartX.current = null;
          if (Math.abs(dx) > 48) {
            if (dx < 0) goNext();
            else goPrev();
          }
        }}
      >
        {/* Ambient Floating Background Orbs */}
        <div className="wrap-bg-orb orb-1" aria-hidden="true" />
        <div className="wrap-bg-orb orb-2" aria-hidden="true" />

        {/* Confetti Burst Layer */}
        {confettiBurst > 0 && (
          <div key={confettiBurst} className="wrap-confetti-layer" aria-hidden="true">
            {Array.from({ length: 24 }).map((_, i) => {
              const angle = (i / 24) * 360;
              const dist = 90 + (i % 5) * 38;
              const tx = Math.cos((angle * Math.PI) / 180) * dist;
              const ty = Math.sin((angle * Math.PI) / 180) * dist - 40;
              return (
                <span
                  key={i}
                  className="wrap-confetti-piece"
                  style={
                    {
                      background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
                      ['--tx' as any]: `${tx}px`,
                      ['--ty' as any]: `${ty}px`,
                      ['--rot' as any]: `${(i * 73) % 360}deg`,
                      animationDelay: `${(i % 4) * 30}ms`,
                    } as React.CSSProperties
                  }
                />
              );
            })}
          </div>
        )}

        {/* Top Stories Progress Bars */}
        <div className="wrap-progress-row">
          {Array.from({ length: SLIDE_COUNT }).map((_, i) => (
            <button
              key={i}
              type="button"
              className="wrap-progress-seg"
              onClick={() => {
                setSlide(i);
                setProgress(0);
              }}
              aria-label={`Слайд ${i + 1}`}
            >
              <span
                className="wrap-progress-fill"
                style={{
                  width:
                    i < slide
                      ? '100%'
                      : i === slide
                      ? isWaitingForInteraction
                        ? '100%'
                        : `${progress}%`
                      : '0%',
                }}
              />
            </button>
          ))}
        </div>

        {/* Top Bar */}
        <div className="wrap-topbar">
          <div className="wrap-brand-pill">
            <Sparkles size={14} color="#facc15" />
            <span>Итоги {year}</span>
          </div>
          <div className="wrap-top-actions">
            {!isWaitingForInteraction && (
              <button
                type="button"
                className="wrap-icon-btn"
                onClick={() => setPaused((p) => !p)}
                title={paused ? 'Продолжить' : 'Пауза'}
              >
                {paused ? <Play size={16} /> : <Pause size={16} />}
              </button>
            )}
            <button type="button" className="wrap-icon-btn" onClick={onClose} title="Закрыть">
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Left / Right Nav Arrows */}
        {slide > 0 && (
          <button type="button" className="wrap-nav-arrow left" onClick={goPrev} aria-label="Назад">
            <ChevronLeft size={24} />
          </button>
        )}
        {slide < SLIDE_COUNT - 1 && (
          <button type="button" className="wrap-nav-arrow right" onClick={goNext} aria-label="Далее">
            <ChevronRight size={24} />
          </button>
        )}

        {/* SLIDE CONTENT */}
        <div key={`${slide}-${artistRevealed ? 'rev' : 'q'}`} className="wrap-slide-body">
          {/* SLIDE 0: UNBOXING INTRO */}
          {slide === 0 && (
            <div className="wrap-center-col">
              <button
                type="button"
                className="wrap-unbox-hero"
                onClick={handleUnpackStart}
                style={{
                  transform: `perspective(700px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
                }}
                title="Нажми, чтобы распаковать!"
              >
                <div className="wrap-unbox-ring" />
                <div className="wrap-sticker-big">
                  <span>{String(year).slice(0, 2)}</span>
                  <span>{String(year).slice(2, 4)}</span>
                </div>
                {userAvatar && (
                  <div
                    className="wrap-user-avatar"
                    style={{ backgroundImage: `url(${userAvatar})` }}
                  />
                )}
              </button>
              <div className="wrap-kicker">SEEDWAVE CHECKPOINT</div>
              <h2 className="wrap-title">Твой {year} готов к распаковке</h2>
              <p className="wrap-sub">
                Привет, <strong>{userName}</strong>! Внутри — викторина, секретная роль, твои главные хиты и открытка, которую можно сохранить.
              </p>
              <button type="button" className="wrap-cta-btn pulse" onClick={handleUnpackStart}>
                <Sparkles size={17} /> Распаковать мой {year}
              </button>
            </div>
          )}

          {/* SLIDE 1: ANIMATED COUNT-UP TIME */}
          {slide === 1 && (
            <div className="wrap-center-col">
              <div className="wrap-kicker">
                <Headphones size={14} /> ВРЕМЯ В ПОТОКЕ
              </div>
              <div className="wrap-hero-num">
                {wrapData.totalSeconds >= 3600 ? `${animMainTime} ч` : `${animMainTime} мин`}
              </div>
              <p className="wrap-sub">{wrapData.comparison}</p>

              <div className="wrap-eq-bars" aria-hidden="true">
                {Array.from({ length: 14 }).map((_, i) => (
                  <span
                    key={i}
                    className="wrap-eq-bar"
                    style={{ animationDelay: `${i * 75}ms` }}
                  />
                ))}
              </div>

              <div className="wrap-stat-grid">
                <div className="wrap-stat-box">
                  <div className="wrap-stat-val">{animUniqueTracks}</div>
                  <div className="wrap-stat-lbl">Уникальных треков</div>
                </div>
                <div className="wrap-stat-box">
                  <div className="wrap-stat-val">{animUniqueArtists}</div>
                  <div className="wrap-stat-lbl">Артистов в потоке</div>
                </div>
                <div className="wrap-stat-box">
                  <div className="wrap-stat-val">
                    <Heart size={17} fill="#ff4d6d" color="#ff4d6d" style={{ verticalAlign: -2, marginRight: 4 }} />
                    {animFavs}
                  </div>
                  <div className="wrap-stat-lbl">В «Любимом»</div>
                </div>
              </div>
            </div>
          )}

          {/* SLIDE 2: INTERACTIVE QUIZ -> REVEAL ARTIST #1 */}
          {slide === 2 && showQuiz && (
            <div className="wrap-center-col">
              <div className="wrap-kicker">🎯 ИНТЕРАКТИВ • УГАДАЙ #1</div>
              <h2 className="wrap-title" style={{ fontSize: 26 }}>
                Кто звучал у тебя чаще всех в {year}?
              </h2>
              <p className="wrap-sub">Выбери артиста, чтобы открыть главного фаворита года:</p>
              <div className="wrap-quiz-grid">
                {wrapData.quizOptions.map((opt) => {
                  const isPicked = quizGuess === opt.name;
                  const isCorrect = opt.name.toLowerCase() === (wrapData.topArtist?.name || '').toLowerCase();
                  const av = opt.artist?.avatarDataUrl || opt.artist?.wavePhotoUrl;
                  let stateCls = '';
                  if (quizGuess) {
                    if (isCorrect) stateCls = 'correct';
                    else if (isPicked) stateCls = 'wrong';
                    else stateCls = 'dim';
                  }
                  return (
                    <button
                      key={opt.name}
                      type="button"
                      className={`wrap-quiz-card ${stateCls}`}
                      onClick={() => handleQuizPick(opt.name)}
                    >
                      <div
                        className="wrap-quiz-avatar"
                        style={{
                          background: av ? `url(${av}) center/cover` : 'linear-gradient(135deg, #ff4d1a, #7f1d1d)',
                        }}
                      >
                        {!av && <Music2 size={22} color="#fff" />}
                      </div>
                      <span className="wrap-quiz-name">{opt.name}</span>
                      {quizGuess && isCorrect && <CheckCircle2 size={16} color="#4ade80" />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {slide === 2 && !showQuiz && (
            <div className="wrap-center-col">
              <div className="wrap-kicker">
                <Trophy size={14} color="#facc15" />{' '}
                {quizGuess
                  ? quizGuess.toLowerCase() === (wrapData.topArtist?.name || '').toLowerCase()
                    ? '🎯 В ТОЧКУ! АРТИСТ ГОДА #1'
                    : 'ПОЧТИ! ТВОЙ АРТИСТ ГОДА #1'
                  : 'АРТИСТ ГОДА #1'}
              </div>
              <div className="wrap-artist-aura spotlight-pop">
                {topArtistImg ? (
                  <img
                    src={topArtistImg}
                    alt={wrapData.topArtist?.name || 'Артист'}
                    className={`wrap-artist-img ${wrapData.topArtist?.artist?.wavePhotoUrl ? 'is-cutout' : ''}`}
                  />
                ) : (
                  <Music2 size={64} color="rgba(255,255,255,0.5)" />
                )}
              </div>
              <h2 className="wrap-title">{wrapData.topArtist?.name || 'Моя волна'}</h2>
              <div className="wrap-pill-highlight">
                🔥 {wrapData.topArtistShare}% твоего времени •{' '}
                {formatDurationHuman(wrapData.topArtist?.sec || 0) || 'Главный фаворит'}
              </div>
            </div>
          )}

          {/* SLIDE 3: TOP TRACK #1 WITH VINYL + PLAYABLE TOP 5 */}
          {slide === 3 && (
            <div className="wrap-center-col">
              <div className="wrap-kicker">ТОП-5 ТРЕКОВ {year} • НАЖМИ ЧТОБЫ ПОСЛУШАТЬ</div>
              {wrapData.topTrack && (
                <div className="wrap-top-track-hero">
                  <div className="wrap-vinyl-wrap">
                    <div
                      className={`wrap-vinyl-disc ${playingPreviewHash === wrapData.topTrack.track.hash ? 'spinning' : ''}`}
                    />
                    <div
                      className="wrap-top-track-cover"
                      style={{
                        background: covers[wrapData.topTrack.track.hash]
                          ? `url(${covers[wrapData.topTrack.track.hash]}) center/cover`
                          : wrapData.topTrack.track.coverGradient,
                      }}
                    >
                      <button
                        type="button"
                        className="wrap-track-play-fab"
                        onClick={() => handlePlayPreview(wrapData.topTrack!.track)}
                        title="Включить трек года"
                      >
                        <Play size={18} fill="#09090b" color="#09090b" style={{ marginLeft: 2 }} />
                      </button>
                    </div>
                  </div>
                  <div className="wrap-top-track-meta">
                    <span className="wrap-rank-tag">#1 ТРЕК ГОДА</span>
                    <div className="wrap-top-track-title">{wrapData.topTrack.track.title}</div>
                    <div className="wrap-top-track-artist">{wrapData.topTrack.track.artist}</div>
                  </div>
                </div>
              )}

              <div className="wrap-list">
                {wrapData.topTracks.slice(0, 5).map((item, idx) => {
                  const cUrl = covers[item.track.hash];
                  const isThisPlaying = playingPreviewHash === item.track.hash;
                  return (
                    <button
                      key={item.track.hash}
                      type="button"
                      className={`wrap-list-row ${isThisPlaying ? 'playing' : ''}`}
                      onClick={() => handlePlayPreview(item.track)}
                    >
                      <span className="wrap-list-num">{idx + 1}</span>
                      <div
                        className="wrap-list-thumb"
                        style={{ background: cUrl ? `url(${cUrl}) center/cover` : item.track.coverGradient }}
                      />
                      <div className="wrap-list-info">
                        <div className="wrap-list-title">{item.track.title}</div>
                        <div className="wrap-list-sub">{item.track.artist}</div>
                      </div>
                      {isThisPlaying ? (
                        <div className="wrap-mini-eq" aria-hidden="true">
                          <span />
                          <span />
                          <span />
                        </div>
                      ) : (
                        <Play size={14} color="rgba(255,255,255,0.65)" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* SLIDE 4: INTERACTIVE 3D FLIP ARCHETYPE CARD (DISCORD CHECKPOINT) */}
          {slide === 4 && (
            <div className="wrap-center-col">
              <div className="wrap-kicker">
                {cardFlipped ? 'ТВОЙ МУЗЫКАЛЬНЫЙ АРХЕТИП' : '✨ СЕКРЕТНАЯ КАРТА • НАЖМИ ЧТОБЫ ПЕРЕВЕРНУТЬ'}
              </div>

              <button
                type="button"
                className={`wrap-flip-scene ${cardFlipped ? 'flipped' : ''}`}
                onClick={handleFlipArchetype}
              >
                <div className="wrap-flip-inner">
                  {/* Front: Mystery Holographic Back */}
                  <div className="wrap-flip-face wrap-flip-front">
                    <div className="wrap-mystery-emblem">?</div>
                    <div className="wrap-mystery-title">Кто ты в {year}?</div>
                    <div className="wrap-mystery-sub">Нажми, чтобы вскрыть свою роль SeedWave</div>
                  </div>
                  {/* Back: Revealed Archetype */}
                  <div
                    className="wrap-flip-face wrap-flip-back"
                    style={{ borderColor: `${wrapData.archetype.accent}88` }}
                  >
                    <div className="wrap-archetype-emoji">{wrapData.archetype.emoji}</div>
                    <div className="wrap-archetype-badge" style={{ color: wrapData.archetype.accent }}>
                      {wrapData.archetype.badge}
                    </div>
                    <h2 className="wrap-title" style={{ fontSize: 26, margin: '2px 0' }}>
                      {wrapData.archetype.title}
                    </h2>
                    <p className="wrap-sub" style={{ margin: 0, fontSize: 13 }}>
                      {wrapData.archetype.desc}
                    </p>
                  </div>
                </div>
              </button>

              {cardFlipped && wrapData.topArtists.length > 0 && (
                <div className="wrap-top-artists-row">
                  {wrapData.topArtists.map((a, idx) => (
                    <div key={a.name} className="wrap-artist-chip">
                      <span className="wrap-artist-chip-rank">#{idx + 1}</span>
                      <span>{a.name}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SLIDE 5: CUSTOMIZABLE FINAL SHARE CARD + PNG EXPORT */}
          {slide === 5 && (
            <div className="wrap-center-col">
              <div
                className="wrap-summary-card"
                style={{
                  background: CARD_THEMES[cardTheme].bg,
                  transform: `perspective(800px) rotateX(${tilt.rx * 0.45}deg) rotateY(${tilt.ry * 0.45}deg)`,
                }}
              >
                <div className="wrap-summary-head">
                  <div>
                    <div className="wrap-summary-kicker" style={{ color: CARD_THEMES[cardTheme].accent }}>
                      SEEDWAVE • {year}
                    </div>
                    <div className="wrap-summary-user">{userName}</div>
                  </div>
                  <div className="wrap-sticker-mini">
                    <span>{String(year).slice(0, 2)}</span>
                    <span>{String(year).slice(2, 4)}</span>
                  </div>
                </div>

                <div className="wrap-summary-role">
                  {wrapData.archetype.emoji} {wrapData.archetype.title}
                </div>

                <div className="wrap-summary-metrics">
                  <div>
                    <span>Время</span>
                    <strong>{formatDurationHuman(wrapData.totalSeconds) || `${wrapData.totalMinutes} мин`}</strong>
                  </div>
                  <div>
                    <span>Артист #1</span>
                    <strong>{wrapData.topArtist?.name || 'Моя волна'}</strong>
                  </div>
                  <div>
                    <span>Любимое</span>
                    <strong>{wrapData.favoritesCount} трек.</strong>
                  </div>
                </div>

                <div className="wrap-summary-top3">
                  <div className="wrap-summary-top3-lbl">Топ-3 трека года</div>
                  {wrapData.topTracks.slice(0, 3).map((item, idx) => (
                    <div key={item.track.hash} className="wrap-summary-track">
                      <span style={{ color: CARD_THEMES[cardTheme].accent }}>{idx + 1}.</span>
                      <strong>{item.track.title}</strong>
                      <em>— {item.track.artist}</em>
                    </div>
                  ))}
                </div>
              </div>

              {/* Theme Switcher Dots */}
              <div className="wrap-theme-picker">
                {(Object.keys(CARD_THEMES) as CardThemeId[]).map((tid) => (
                  <button
                    key={tid}
                    type="button"
                    className={`wrap-theme-dot ${cardTheme === tid ? 'active' : ''}`}
                    style={{ ['--dot' as any]: CARD_THEMES[tid].dot } as React.CSSProperties}
                    onClick={() => setCardTheme(tid)}
                    title={CARD_THEMES[tid].label}
                  >
                    <span />
                    <em>{CARD_THEMES[tid].label}</em>
                  </button>
                ))}
              </div>

              <div className="wrap-final-actions">
                <button
                  type="button"
                  className="wrap-cta-btn"
                  onClick={() => {
                    onPlayTopPlaylist(wrapData.topTracks.map((x) => x.track));
                    onClose();
                  }}
                >
                  <Play size={17} fill="currentColor" /> Включить плейлист {year}
                </button>
                <div className="wrap-final-row">
                  <button
                    type="button"
                    className="wrap-secondary-btn"
                    disabled={savingPng}
                    onClick={handleSavePng}
                  >
                    <Download size={16} /> {savingPng ? '...' : 'PNG'}
                  </button>
                  <button
                    type="button"
                    className="wrap-secondary-btn"
                    onClick={handleShareSummaryText}
                  >
                    <Share2 size={16} /> Поделиться
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
