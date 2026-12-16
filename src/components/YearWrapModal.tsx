import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Headphones,
  Heart,
  Music2,
  Pause,
  Play,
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
const SLIDE_MS = 7000;

interface Archetype {
  id: string;
  title: string;
  badge: string;
  emoji: string;
  desc: string;
  accent: string;
}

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
  const touchStartX = useRef<number | null>(null);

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

    // Top tracks (real listening stats, fallback to favorites, fallback to library)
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

    // Top artists (real listening stats, fallback to favorites/topTracks)
    let topArtists: Array<{ name: string; sec: number; artist?: Artist }> = Object.entries(listeningStats.artistSeconds || {})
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

    // Fun Discord-style archetype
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

    // Fun comparison
    let comparison = 'Как отличный музыкальный марафон без пауз';
    if (totalMinutes >= 600) comparison = `Как перелёт Москва — Токио туда и обратно`;
    else if (totalMinutes >= 180) comparison = `Как ${Math.max(2, Math.round(totalMinutes / 45))} полных альбома подряд`;
    else if (totalMinutes >= 40) comparison = `Отличное начало твоей музыкальной истории ${year}`;

    return {
      totalSeconds,
      totalMinutes,
      uniqueTracksCount,
      uniqueArtistsCount,
      favoritesCount: favoriteTracks.length,
      topTracks: topTracks.slice(0, 25),
      topArtists: topArtists.slice(0, 5),
      topArtist,
      topTrack,
      topArtistShare,
      archetype,
      comparison,
    };
  }, [listeningStats, trackByHash, artistByName, favoriteTracks, tracks, year]);

  const goNext = useCallback(() => {
    setSlide((s) => (s < SLIDE_COUNT - 1 ? s + 1 : s));
    setProgress(0);
  }, []);

  const goPrev = useCallback(() => {
    setSlide((s) => (s > 0 ? s - 1 : 0));
    setProgress(0);
  }, []);

  // Auto-advance timer (paused on last slide or while user holds/pauses)
  useEffect(() => {
    if (paused || slide >= SLIDE_COUNT - 1) return;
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
  }, [paused, slide]);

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

  const handleSavePng = useCallback(async () => {
    setSavingPng(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1920;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Rich dark-neon gradient background
      const bg = ctx.createLinearGradient(0, 0, 1080, 1920);
      bg.addColorStop(0, '#1a0b10');
      bg.addColorStop(0.45, '#2b0d0a');
      bg.addColorStop(1, '#09090d');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 1080, 1920);

      // Glow orbs
      const g1 = ctx.createRadialGradient(840, 320, 40, 840, 320, 520);
      g1.addColorStop(0, 'rgba(255, 77, 26, 0.52)');
      g1.addColorStop(1, 'transparent');
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, 1080, 1920);

      const g2 = ctx.createRadialGradient(220, 1480, 40, 220, 1480, 540);
      g2.addColorStop(0, 'rgba(250, 204, 21, 0.34)');
      g2.addColorStop(1, 'transparent');
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, 1080, 1920);

      // Header badge
      ctx.fillStyle = '#ff4d1a';
      ctx.font = '800 34px system-ui, -apple-system, sans-serif';
      ctx.fillText('SEEDWAVE CHECKPOINT', 88, 140);

      ctx.fillStyle = '#facc15';
      ctx.font = '900 132px system-ui, -apple-system, sans-serif';
      ctx.fillText(String(year), 84, 275);

      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.font = '600 40px system-ui, -apple-system, sans-serif';
      ctx.fillText(userName, 88, 345);

      // Archetype pill
      ctx.fillStyle = 'rgba(255,255,255,0.09)';
      ctx.fillRect(84, 410, 912, 165);
      ctx.fillStyle = '#facc15';
      ctx.font = '800 28px system-ui, -apple-system, sans-serif';
      ctx.fillText(`${wrapData.archetype.emoji}  ${wrapData.archetype.badge}`, 124, 472);
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 50px system-ui, -apple-system, sans-serif';
      ctx.fillText(wrapData.archetype.title, 124, 538);

      // Key stats
      const statsY = 670;
      const drawStat = (x: number, label: string, val: string) => {
        ctx.fillStyle = 'rgba(255,255,255,0.56)';
        ctx.font = '600 28px system-ui, -apple-system, sans-serif';
        ctx.fillText(label, x, statsY);
        ctx.fillStyle = '#ffffff';
        ctx.font = '900 62px system-ui, -apple-system, sans-serif';
        ctx.fillText(val, x, statsY + 72);
      };
      drawStat(88, 'ВРЕМЯ В ПОТОКЕ', formatDurationHuman(wrapData.totalSeconds) || `${wrapData.totalMinutes} мин`);
      drawStat(580, 'В ЛЮБИМОМ', `${wrapData.favoritesCount} трек.`);

      // Top Artist
      ctx.fillStyle = 'rgba(255,255,255,0.56)';
      ctx.font = '700 28px system-ui, -apple-system, sans-serif';
      ctx.fillText('АРТИСТ ГОДА #1', 88, 860);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 70px system-ui, -apple-system, sans-serif';
      ctx.fillText((wrapData.topArtist?.name || 'Твоя волна').slice(0, 24), 88, 940);

      // Top 5 Tracks
      ctx.fillStyle = 'rgba(255,255,255,0.56)';
      ctx.font = '700 28px system-ui, -apple-system, sans-serif';
      ctx.fillText('ТОП-5 ТРЕКОВ ГОДА', 88, 1080);

      wrapData.topTracks.slice(0, 5).forEach((item, idx) => {
        const y = 1160 + idx * 108;
        ctx.fillStyle = '#facc15';
        ctx.font = '900 42px system-ui, -apple-system, sans-serif';
        ctx.fillText(`${idx + 1}`, 88, y);
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 38px system-ui, -apple-system, sans-serif';
        ctx.fillText(item.track.title.slice(0, 34), 152, y - 6);
        ctx.fillStyle = 'rgba(255,255,255,0.6)';
        ctx.font = '500 28px system-ui, -apple-system, sans-serif';
        ctx.fillText(item.track.artist.slice(0, 40), 152, y + 32);
      });

      // Footer
      ctx.fillStyle = 'rgba(255,255,255,0.42)';
      ctx.font = '600 28px system-ui, -apple-system, sans-serif';
      ctx.fillText('SeedWave • P2P Музыка', 88, 1830);

      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `SeedWave-${year}.png`;
      a.click();
      onToast(`📸 Карточка SeedWave ${year} сохранена!`);
    } catch {
      onToast('Не удалось сохранить картинку');
    } finally {
      setSavingPng(false);
    }
  }, [wrapData, year, userName, onToast]);

  const topArtistImg =
    wrapData.topArtist?.artist?.wavePhotoUrl ||
    wrapData.topArtist?.artist?.avatarDataUrl ||
    (wrapData.topTrack ? covers[wrapData.topTrack.track.hash] : undefined);

  const slideThemes = [
    'linear-gradient(155deg, #2d0a12 0%, #7f1d1d 42%, #18080c 100%)',
    'linear-gradient(155deg, #1b0b2e 0%, #4c1d95 45%, #0d0718 100%)',
    'linear-gradient(155deg, #2a1205 0%, #9a3412 48%, #100805 100%)',
    'linear-gradient(155deg, #071f2e 0%, #0e7490 46%, #061018 100%)',
    'linear-gradient(155deg, #1d0c24 0%, #86198f 48%, #0f0714 100%)',
    'linear-gradient(155deg, #1a0b0e 0%, #450a0a 48%, #09090d 100%)',
  ];

  return (
    <div className="wrap-backdrop" onClick={onClose}>
      <div
        className="wrap-stage"
        style={{ background: slideThemes[slide] }}
        onClick={(e) => e.stopPropagation()}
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
                  width: i < slide ? '100%' : i === slide ? (slide === SLIDE_COUNT - 1 ? '100%' : `${progress}%`) : '0%',
                }}
              />
            </button>
          ))}
        </div>

        {/* Top Bar: Year Tag + Pause + Close */}
        <div className="wrap-topbar">
          <div className="wrap-brand-pill">
            <Sparkles size={14} color="#facc15" />
            <span>Итоги {year}</span>
          </div>
          <div className="wrap-top-actions">
            {slide < SLIDE_COUNT - 1 && (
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

        {/* Desktop Left/Right Nav Arrows */}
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
        <div key={slide} className="wrap-slide-body">
          {slide === 0 && (
            <div className="wrap-center-col">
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
              <div className="wrap-kicker">SEEDWAVE CHECKPOINT</div>
              <h2 className="wrap-title">Твой музыкальный {year}</h2>
              <p className="wrap-sub">
                Привет, <strong>{userName}</strong>! Собрали твои главные треки, любимых артистов и музыкальный характер за этот год.
              </p>
              <button type="button" className="wrap-cta-btn" onClick={goNext}>
                Открыть итоги <ChevronRight size={18} />
              </button>
            </div>
          )}

          {slide === 1 && (
            <div className="wrap-center-col">
              <div className="wrap-kicker">
                <Headphones size={14} /> ВРЕМЯ В ПОТОКЕ
              </div>
              <div className="wrap-hero-num">
                {wrapData.totalSeconds >= 3600
                  ? `${Math.round(wrapData.totalSeconds / 3600)} ч`
                  : `${wrapData.totalMinutes} мин`}
              </div>
              <p className="wrap-sub">{wrapData.comparison}</p>

              <div className="wrap-stat-grid">
                <div className="wrap-stat-box">
                  <div className="wrap-stat-val">{wrapData.uniqueTracksCount}</div>
                  <div className="wrap-stat-lbl">Уникальных треков</div>
                </div>
                <div className="wrap-stat-box">
                  <div className="wrap-stat-val">{wrapData.uniqueArtistsCount}</div>
                  <div className="wrap-stat-lbl">Артистов в потоке</div>
                </div>
                <div className="wrap-stat-box">
                  <div className="wrap-stat-val">
                    <Heart size={18} fill="#ff4d6d" color="#ff4d6d" style={{ verticalAlign: -2, marginRight: 4 }} />
                    {wrapData.favoritesCount}
                  </div>
                  <div className="wrap-stat-lbl">В «Любимом»</div>
                </div>
              </div>
            </div>
          )}

          {slide === 2 && (
            <div className="wrap-center-col">
              <div className="wrap-kicker">
                <Trophy size={14} color="#facc15" /> АРТИСТ ГОДА #1
              </div>
              <div className="wrap-artist-aura">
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

          {slide === 3 && (
            <div className="wrap-center-col">
              <div className="wrap-kicker">ТОП-5 ТРЕКОВ {year}</div>
              {wrapData.topTrack && (
                <div className="wrap-top-track-hero">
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
                      onClick={() => onPlayTrack(wrapData.topTrack!.track)}
                      title="Включить трек года"
                    >
                      <Play size={20} fill="#09090b" color="#09090b" style={{ marginLeft: 2 }} />
                    </button>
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
                  return (
                    <button
                      key={item.track.hash}
                      type="button"
                      className="wrap-list-row"
                      onClick={() => onPlayTrack(item.track)}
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
                      <Play size={14} color="rgba(255,255,255,0.65)" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {slide === 4 && (
            <div className="wrap-center-col">
              <div className="wrap-kicker">ТВОЙ МУЗЫКАЛЬНЫЙ АРХЕТИП</div>
              <div
                className="wrap-archetype-card"
                style={{ borderColor: `${wrapData.archetype.accent}66` }}
              >
                <div className="wrap-archetype-emoji">{wrapData.archetype.emoji}</div>
                <div className="wrap-archetype-badge" style={{ color: wrapData.archetype.accent }}>
                  {wrapData.archetype.badge}
                </div>
                <h2 className="wrap-title" style={{ margin: '4px 0' }}>
                  {wrapData.archetype.title}
                </h2>
                <p className="wrap-sub" style={{ margin: 0 }}>
                  {wrapData.archetype.desc}
                </p>
              </div>

              {wrapData.topArtists.length > 0 && (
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

          {slide === 5 && (
            <div className="wrap-center-col">
              <div className="wrap-summary-card">
                <div className="wrap-summary-head">
                  <div>
                    <div className="wrap-summary-kicker">SEEDWAVE • {year}</div>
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
                      <span>{idx + 1}.</span>
                      <strong>{item.track.title}</strong>
                      <em>— {item.track.artist}</em>
                    </div>
                  ))}
                </div>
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
                <button
                  type="button"
                  className="wrap-secondary-btn"
                  disabled={savingPng}
                  onClick={handleSavePng}
                >
                  <Download size={16} /> {savingPng ? 'Сохраняем...' : 'Сохранить PNG'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
