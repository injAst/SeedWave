import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Download,
  Headphones,
  Heart,
  Image as ImageIcon,
  Layers,
  Link2,
  MoreVertical,
  Music2,
  Play,
  Search,
  Shuffle,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { Artist, Playlist, SwarmTrack, VibeId } from '../types';
import { compressImageToDataUrl } from '../audio/coverUtils';
import { TiltCard } from './TiltCard';

interface ArtistsViewProps {
  artists: Artist[];
  tracks: SwarmTrack[];
  playlists?: Playlist[];
  covers: Record<string, string>;
  loadCovers: boolean;
  enable3D: boolean;
  selectedArtistId: string | null;
  deviceName: string;
  authToken: string | null;
  favoriteHashes?: Set<string>;
  downloadedHashes?: Set<string>;
  currentTrackHash?: string | null;
  onBack?: () => void;
  showAllMode?: boolean;
  onToggleShowAll?: (showAll: boolean) => void;
  likedArtistsCount?: number;
  allArtistsCount?: number;
  onRequireAuth: (reason: string) => void;
  onSelectArtist: (id: string | null) => void;
  onPlayTrack: (t: SwarmTrack) => void;
  onPlayTracks?: (list: SwarmTrack[], startTrack?: SwarmTrack, shuffle?: boolean) => void;
  onPlayPlaylist?: (pl: Playlist) => void;
  onDownloadArtistOffline?: (artist: Artist, list: SwarmTrack[]) => void;
  onStartWaveByArtist?: (artist: Artist, list: SwarmTrack[]) => void;
  onOpenTrackSheet?: (t: SwarmTrack) => void;
  onUploadForArtist: (artist: Artist, files: FileList | null) => void;
  onBindTrackToArtist: (hash: string, artist: Artist) => void;
  onToast: (msg: string) => void;
}

function pluralTracks(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} трек`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} трека`;
  return `${n} треков`;
}

export const ArtistsView: React.FC<ArtistsViewProps> = ({
  artists,
  tracks,
  playlists = [],
  covers,
  loadCovers,
  enable3D,
  selectedArtistId,
  deviceName,
  authToken,
  favoriteHashes,
  downloadedHashes,
  currentTrackHash,
  onBack,
  showAllMode,
  onToggleShowAll,
  likedArtistsCount,
  allArtistsCount,
  onRequireAuth,
  onSelectArtist,
  onPlayTrack,
  onPlayTracks,
  onPlayPlaylist,
  onDownloadArtistOffline,
  onStartWaveByArtist,
  onOpenTrackSheet,
  onUploadForArtist,
  onBindTrackToArtist,
  onToast,
}) => {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [bio, setBio] = useState('');
  const [vibe, setVibe] = useState<Exclude<VibeId, 'all'>>('night');
  const [avatar, setAvatar] = useState<string | undefined>(undefined);
  const [bindHash, setBindHash] = useState('');

  const [artistSearchOpen, setArtistSearchOpen] = useState(false);
  const [artistSearch, setArtistSearch] = useState('');
  const [listSearchOpen, setListSearchOpen] = useState(false);
  const [listSearch, setListSearch] = useState('');
  const [artistMenuOpen, setArtistMenuOpen] = useState(false);
  const [showAllTracks, setShowAllTracks] = useState(false);
  const [showFamiliarOnly, setShowFamiliarOnly] = useState(false);
  const [showBindPanel, setShowBindPanel] = useState(false);
  const [selectedAlbumName, setSelectedAlbumName] = useState<string | null>(null);

  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const songInputRef = useRef<HTMLInputElement | null>(null);
  const artPortraitRef = useRef<HTMLDivElement | null>(null);

  const selected = artists.find((a) => a.id === selectedArtistId) || null;

  useEffect(() => {
    const main = document.querySelector('.main-area');
    if (main) main.scrollTop = 0;
    window.scrollTo(0, 0);
  }, [selectedArtistId, selectedAlbumName, showAllTracks, showFamiliarOnly]);

  // Smooth GPU-accelerated Parallax on scroll for Artist portrait hero
  useEffect(() => {
    if (!selectedArtistId) return;
    const main = document.querySelector('.main-area') as HTMLElement | null;
    let rafId = 0;
    const apply = () => {
      rafId = 0;
      const y = Math.max(0, main ? main.scrollTop : window.scrollY);
      const clamped = Math.min(y, 400);
      if (artPortraitRef.current) {
        const scale = 1 + clamped * 0.00055;
        const op = Math.max(0.22, 1 - clamped / 360);
        artPortraitRef.current.style.transform = `translate3d(0, ${Math.round(clamped * 0.34)}px, 0) scale(${scale.toFixed(4)})`;
        artPortraitRef.current.style.opacity = op.toFixed(3);
      }
    };
    const onScroll = () => {
      if (!rafId) rafId = requestAnimationFrame(apply);
    };
    main?.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      main?.removeEventListener('scroll', onScroll);
      window.removeEventListener('scroll', onScroll);
    };
  }, [selectedArtistId]);

  const getArtistTracks = (artist: Artist) => {
    const lower = artist.name.trim().toLowerCase();
    return tracks.filter(
      (t) =>
        t.artistId === artist.id ||
        t.artist.trim().toLowerCase() === lower ||
        t.artist
          .toLowerCase()
          .split(/,|&|feat\.|ft\./i)
          .some((part) => part.trim() === lower)
    );
  };

  const handleCreate = async () => {
    if (!authToken) {
      onRequireAuth('Войди в аккаунт, чтобы создать автора');
      return;
    }
    if (!name.trim()) {
      onToast('Введи имя автора');
      return;
    }
    const res = await fetch('/api/artists', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        name: name.trim(),
        bio: bio.trim(),
        vibe,
        avatarDataUrl: avatar,
        createdBy: deviceName,
      }),
    });
    if (res.ok) {
      const created: Artist = await res.json();
      setName('');
      setBio('');
      setAvatar(undefined);
      setCreating(false);
      onSelectArtist(created.id);
      onToast(`Автор «${created.name}» создан!`);
    } else if (res.status === 401) {
      onRequireAuth('Войди в аккаунт, чтобы создать автора');
    }
  };

  const handleDelete = async (artist: Artist) => {
    if (!authToken) {
      onRequireAuth('Войди в аккаунт, чтобы удалить автора');
      return;
    }
    if (!window.confirm(`Удалить автора «${artist.name}»?`)) return;
    await fetch(`/api/artists/${encodeURIComponent(artist.id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    setArtistMenuOpen(false);
    onSelectArtist(null);
    onToast(`Автор «${artist.name}» удалён`);
  };

  const artistAlbums = useMemo(() => {
    if (!selected) return [] as Array<{ name: string; tracks: SwarmTrack[]; cover?: string }>;
    const list = getArtistTracks(selected);
    const byAlbum = new Map<string, SwarmTrack[]>();
    for (const tr of list) {
      const alb = (tr.album || '').trim() || 'Синглы';
      if (!byAlbum.has(alb)) byAlbum.set(alb, []);
      byAlbum.get(alb)!.push(tr);
    }
    // Also attach playlists explicitly tied to this artist
    const artistPls = playlists.filter((pl) => pl.artistId === selected.id);
    for (const pl of artistPls) {
      if (!byAlbum.has(pl.name)) {
        const plTracks = pl.trackHashes
          .map((h) => tracks.find((t) => t.hash === h))
          .filter((x): x is SwarmTrack => Boolean(x));
        if (plTracks.length > 0) byAlbum.set(pl.name, plTracks);
      }
    }
    return Array.from(byAlbum.entries())
      .map(([albName, albTracks]) => ({
        name: albName,
        tracks: albTracks,
        cover: loadCovers ? albTracks.map((t) => covers[t.hash]).find(Boolean) : undefined,
      }))
      .sort((a, b) => b.tracks.length - a.tracks.length);
  }, [selected, tracks, playlists, covers, loadCovers]);

  if (selected) {
    const artistTracks = getArtistTracks(selected);
    const familiarTracks = favoriteHashes
      ? artistTracks.filter((t) => favoriteHashes.has(t.hash))
      : [];
    const otherTracks = tracks.filter((t) => !artistTracks.some((x) => x.hash === t.hash));
    const allDownloaded =
      artistTracks.length > 0 &&
      Boolean(downloadedHashes) &&
      artistTracks.every((t) => downloadedHashes?.has(t.hash));

    const heroPhoto =
      selected.wavePhotoUrl ||
      selected.avatarDataUrl ||
      (loadCovers && artistTracks[0] ? covers[artistTracks[0].hash] : undefined);

    const latestRelease =
      artistAlbums.find((a) => a.name !== 'Синглы') ||
      artistAlbums[0] ||
      (artistTracks[0]
        ? {
            name: artistTracks[0].title,
            tracks: [artistTracks[0]],
            cover: loadCovers ? covers[artistTracks[0].hash] : undefined,
          }
        : null);

    const q = artistSearch.trim().toLowerCase();
    const searchFilteredTracks = q
      ? artistTracks.filter(
          (t) =>
            t.title.toLowerCase().includes(q) ||
            t.artist.toLowerCase().includes(q) ||
            (t.album || '').toLowerCase().includes(q)
        )
      : artistTracks;

    const activeAlbumObj = selectedAlbumName
      ? artistAlbums.find((a) => a.name === selectedAlbumName) || null
      : null;

    const playList = (list: SwarmTrack[], start?: SwarmTrack, shuf = false) => {
      if (list.length === 0) return;
      if (onPlayTracks) {
        onPlayTracks(list, start, shuf);
      } else {
        const pick = start || (shuf ? list[Math.floor(Math.random() * list.length)] : list[0]);
        onPlayTrack(pick);
      }
    };

    const renderTrackItem = (t: SwarmTrack, queueSource: SwarmTrack[]) => {
      const isActive = currentTrackHash === t.hash;
      const cUrl = loadCovers ? covers[t.hash] : undefined;
      const isDl = Boolean(downloadedHashes?.has(t.hash));
      return (
        <div
          key={t.hash}
          className={`ym-pl-track-row ${isActive ? 'active' : ''}`}
          onClick={() => playList(queueSource, t, false)}
        >
          <div
            className="ym-pl-track-cover"
            style={{ background: cUrl ? `url(${cUrl}) center/cover` : t.coverGradient }}
          >
            {!cUrl && <Music2 size={18} color="#fff" />}
          </div>
          <div className="ym-pl-track-info">
            <div className="ym-pl-track-title" style={isActive ? { color: '#ff6b2b' } : undefined}>
              {t.title}
            </div>
            <div className="ym-pl-track-artist">{t.artist}</div>
          </div>
          {isDl && (
            <span className="ym-pl-dl-badge" title="Скачан на устройство">
              <Download size={15} color="#2ee6a8" />
            </span>
          )}
          <button
            type="button"
            className="ym-pl-more-btn"
            onClick={(e) => {
              e.stopPropagation();
              if (onOpenTrackSheet) onOpenTrackSheet(t);
            }}
            aria-label="Меню трека"
          >
            <MoreVertical size={18} />
          </button>
        </div>
      );
    };

    return (
      <div className="ym-art-page">
        <input
          ref={songInputRef}
          type="file"
          accept="audio/*,.mp3,.wav,.flac,.ogg,.m4a"
          multiple
          style={{ display: 'none' }}
          onChange={(e) => {
            onUploadForArtist(selected, e.target.files);
            e.target.value = '';
          }}
        />

        {/* Hero Section with Seamless Portrait Fade (Screen 1) */}
        <div
          className="ym-art-hero"
          style={artistSearchOpen ? { paddingBottom: 8, background: 'transparent' } : undefined}
        >
          {heroPhoto && !artistSearchOpen && (
            <div ref={artPortraitRef} className="ym-art-portrait-wrap" style={{ willChange: 'transform, opacity' }} aria-hidden="true">
              <img
                src={heroPhoto}
                alt={selected.name}
                className={selected.wavePhotoUrl ? 'ym-art-portrait cutout' : 'ym-art-portrait cover'}
              />
            </div>
          )}

          {/* Top Nav Bar */}
          <div className="ym-pl-topbar">
            <button
              type="button"
              className="ym-pl-nav-btn"
              onClick={() => {
                if (artistSearchOpen) {
                  setArtistSearchOpen(false);
                  setArtistSearch('');
                  return;
                }
                if (activeAlbumObj) {
                  setSelectedAlbumName(null);
                  return;
                }
                if (showAllTracks || showFamiliarOnly) {
                  setShowAllTracks(false);
                  setShowFamiliarOnly(false);
                  return;
                }
                onSelectArtist(null);
              }}
              aria-label="Назад"
            >
              <ArrowLeft size={22} />
            </button>
            <div className="ym-pl-topbar-right">
              <button
                type="button"
                className="ym-pl-nav-btn"
                onClick={() => setArtistSearchOpen((v) => !v)}
                aria-label="Поиск треков артиста"
              >
                <Search size={21} />
              </button>
              <button
                type="button"
                className="ym-pl-nav-btn"
                onClick={() => setArtistMenuOpen((v) => !v)}
                aria-label="Меню артиста"
              >
                <MoreVertical size={21} />
              </button>
            </div>
          </div>

          {artistSearchOpen && (
            <div className="search-page-bar" style={{ position: 'relative', zIndex: 2, marginBottom: 4 }}>
              <Search size={18} color="rgba(255,255,255,0.55)" />
              <input
                className="search-input"
                placeholder={`Поиск треков ${selected.name}...`}
                value={artistSearch}
                onChange={(e) => setArtistSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setArtistSearch('');
                    setArtistSearchOpen(false);
                  }
                }}
                autoFocus
              />
              <button
                type="button"
                className="pill-ctrl-btn"
                style={{ width: 26, height: 26 }}
                onClick={() => {
                  if (artistSearch) setArtistSearch('');
                  else setArtistSearchOpen(false);
                }}
                aria-label="Очистить поиск"
              >
                <X size={15} />
              </button>
            </div>
          )}

          {!artistSearchOpen && (
            <div className="ym-art-hero-center">
              <h2 className="ym-art-name">{selected.name}</h2>
              <div className="ym-art-stats">
                <Headphones size={15} />
                <span>
                  {pluralTracks(artistTracks.length)}
                  {artistAlbums.length > 0 ? ` • ${artistAlbums.length} альб.` : ''}
                </span>
              </div>

              {/* 3 Big Round Buttons (Screen 1): Shuffle / Download / Play */}
              <div className="ym-art-round-row">
                <button
                  type="button"
                  className="ym-pl-round-wrap"
                  onClick={() => playList(artistTracks, undefined, true)}
                  disabled={artistTracks.length === 0}
                >
                  <span className="ym-pl-round-btn secondary">
                    <Shuffle size={22} />
                  </span>
                  <span>Микс</span>
                </button>

                <button
                  type="button"
                  className="ym-pl-round-wrap"
                  onClick={() => onDownloadArtistOffline && onDownloadArtistOffline(selected, artistTracks)}
                  disabled={artistTracks.length === 0}
                >
                  <span className={`ym-pl-round-btn secondary ${allDownloaded ? 'downloaded' : ''}`}>
                    {allDownloaded ? <Check size={22} /> : <Download size={22} />}
                  </span>
                  <span>{allDownloaded ? 'Скачано' : 'Скачать'}</span>
                </button>

                <button
                  type="button"
                  className="ym-pl-round-wrap"
                  onClick={() => playList(artistTracks, artistTracks[0], false)}
                  disabled={artistTracks.length === 0}
                >
                  <span className="ym-pl-round-btn primary">
                    <Play size={26} fill="#fff" color="#fff" style={{ marginLeft: 3 }} />
                  </span>
                  <span>Слушать</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* If searching or viewing a specific album/full list */}
        {artistSearchOpen ? (
          <div className="ym-pl-tracks">
            {searchFilteredTracks.length === 0 ? (
              <div className="ym-pl-empty">Ничего не найдено</div>
            ) : (
              searchFilteredTracks.map((t) => renderTrackItem(t, searchFilteredTracks))
            )}
          </div>
        ) : activeAlbumObj ? (
          <div className="ym-art-subview">
            <div className="section-header" style={{ marginBottom: 12 }}>
              <button type="button" className="btn-secondary" onClick={() => setSelectedAlbumName(null)}>
                ← {selected.name}
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => playList(activeAlbumObj.tracks, activeAlbumObj.tracks[0], false)}
              >
                <Play size={14} /> Слушать альбом
              </button>
            </div>
            <h3 style={{ fontSize: 22, fontWeight: 900, marginBottom: 12 }}>
              {activeAlbumObj.name} ({activeAlbumObj.tracks.length})
            </h3>
            <div className="ym-pl-tracks">
              {activeAlbumObj.tracks.map((t) => renderTrackItem(t, activeAlbumObj.tracks))}
            </div>
          </div>
        ) : showFamiliarOnly ? (
          <div className="ym-art-subview">
            <div className="section-header" style={{ marginBottom: 12 }}>
              <button type="button" className="btn-secondary" onClick={() => setShowFamiliarOnly(false)}>
                ← {selected.name}
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => playList(familiarTracks, familiarTracks[0], false)}
              >
                <Play size={14} /> Слушать
              </button>
            </div>
            <h3 style={{ fontSize: 22, fontWeight: 900, marginBottom: 12 }}>
              Знакомое вам ({familiarTracks.length})
            </h3>
            <div className="ym-pl-tracks">
              {familiarTracks.map((t) => renderTrackItem(t, familiarTracks))}
            </div>
          </div>
        ) : showAllTracks ? (
          <div className="ym-art-subview">
            <div className="section-header" style={{ marginBottom: 12 }}>
              <button type="button" className="btn-secondary" onClick={() => setShowAllTracks(false)}>
                ← {selected.name}
              </button>
            </div>
            <h3 style={{ fontSize: 22, fontWeight: 900, marginBottom: 12 }}>
              Все треки ({artistTracks.length})
            </h3>
            <div className="ym-pl-tracks">
              {artistTracks.map((t) => renderTrackItem(t, artistTracks))}
            </div>
          </div>
        ) : (
          <div className="ym-art-sections">
            {/* 1. Новый релиз (Screen 2) */}
            {latestRelease && (
              <section className="ym-col-sec">
                <div className="ym-col-sec-title">Новый релиз</div>
                <button
                  type="button"
                  className="ym-art-release-card"
                  onClick={() => {
                    if (latestRelease.tracks.length > 1) {
                      setSelectedAlbumName(latestRelease.name);
                    } else {
                      playList(latestRelease.tracks, latestRelease.tracks[0], false);
                    }
                  }}
                >
                  <div
                    className="ym-art-release-cover"
                    style={{
                      background: latestRelease.cover
                        ? `url(${latestRelease.cover}) center/cover`
                        : latestRelease.tracks[0]?.coverGradient || 'var(--gradient)',
                    }}
                  >
                    {!latestRelease.cover && <Music2 size={28} color="#fff" />}
                  </div>
                  <div className="ym-art-release-meta">
                    <div className="ym-art-release-title">{latestRelease.name}</div>
                    <div className="ym-art-release-sub">
                      {latestRelease.tracks.length > 1
                        ? `альбом • ${pluralTracks(latestRelease.tracks.length)}`
                        : 'сингл'}
                    </div>
                  </div>
                  <ChevronRight size={20} color="rgba(255,255,255,0.45)" />
                </button>
              </section>
            )}

            {/* 2. Популярные треки > (Horizontal 3-row columns like Screens 2-3) */}
            {artistTracks.length > 0 && (
              <section className="ym-col-sec">
                <button
                  type="button"
                  className="ym-col-sec-head"
                  onClick={() => setShowAllTracks(true)}
                >
                  <span className="ym-col-sec-title">
                    Популярные треки <ChevronRight size={20} color="rgba(255,255,255,0.65)" />
                  </span>
                </button>
                <div className="ym-col-cols-strip">
                  {Array.from({ length: Math.ceil(Math.min(artistTracks.length, 15) / 3) }).map((_, colIdx) => (
                    <div key={colIdx} className="ym-col-track-col">
                      {artistTracks.slice(colIdx * 3, colIdx * 3 + 3).map((t) => renderTrackItem(t, artistTracks))}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* 3. Знакомое вам > (Screen 3 — user's liked tracks of this artist) */}
            {familiarTracks.length > 0 && (
              <button
                type="button"
                className="ym-art-familiar-row"
                onClick={() => setShowFamiliarOnly(true)}
              >
                <span className="ym-col-heart-badge" style={{ width: 58, height: 58, borderRadius: 16 }}>
                  <Heart size={26} fill="#fff" color="#fff" />
                </span>
                <span className="ym-col-sec-titles">
                  <span className="ym-col-sec-title">
                    Знакомое вам <ChevronRight size={20} color="rgba(255,255,255,0.65)" />
                  </span>
                  <span className="ym-col-sec-sub">{pluralTracks(familiarTracks.length)}</span>
                </span>
              </button>
            )}

            {/* 4. Моя волна по артисту (Screen 4) */}
            {onStartWaveByArtist && artistTracks.length > 0 && (
              <section className="ym-col-sec">
                <div className="ym-col-sec-title">Моя волна по артисту</div>
                <button
                  type="button"
                  className="ym-pl-wave-banner"
                  style={{ marginTop: 2 }}
                  onClick={() => onStartWaveByArtist(selected, artistTracks)}
                >
                  <span className="ym-pl-wave-sub">Моя волна по артисту</span>
                  <span className="ym-pl-wave-name">
                    <Play size={15} fill="#fff" color="#fff" /> {selected.name}
                  </span>
                </button>
              </section>
            )}

            {/* 5. Популярные альбомы > (Horizontal square album carousel like Screen 4) */}
            {artistAlbums.length > 0 && (
              <section className="ym-col-sec">
                <div className="ym-col-sec-title">
                  Популярные альбомы <ChevronRight size={20} color="rgba(255,255,255,0.5)" />
                </div>
                <div className="ym-art-albums-strip">
                  {artistAlbums.map((alb) => (
                    <button
                      key={alb.name}
                      type="button"
                      className="ym-art-album-card"
                      onClick={() => setSelectedAlbumName(alb.name)}
                    >
                      <div
                        className="ym-art-album-cover"
                        style={{
                          background: alb.cover
                            ? `url(${alb.cover}) center/cover`
                            : alb.tracks[0]?.coverGradient || 'var(--gradient)',
                        }}
                      >
                        {!alb.cover && <Layers size={34} color="rgba(255,255,255,0.7)" />}
                      </div>
                      <div className="ym-art-album-title">{alb.name}</div>
                      <div className="ym-art-album-sub">
                        {selected.name} • {alb.tracks.length}
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {showBindPanel && otherTracks.length > 0 && (
              <div className="panel-card">
                <h3 style={{ marginBottom: 10 }}>
                  <Link2 size={16} color="var(--accent)" /> Привязать трек из библиотеки
                </h3>
                <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <select
                    className="input"
                    style={{ flex: 1, minWidth: 200 }}
                    value={bindHash}
                    onChange={(e) => setBindHash(e.target.value)}
                  >
                    <option value="">Выбери трек...</option>
                    {otherTracks.slice(0, 120).map((t) => (
                      <option key={t.hash} value={t.hash}>
                        {t.artist} — {t.title}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={!bindHash}
                    onClick={() => {
                      if (!bindHash) return;
                      onBindTrackToArtist(bindHash, selected);
                      setBindHash('');
                    }}
                  >
                    Привязать
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Artist 3-dot options bottom sheet */}
        {artistMenuOpen && (
          <div className="tas-backdrop" onClick={() => setArtistMenuOpen(false)}>
            <div className="tas-sheet" onClick={(e) => e.stopPropagation()}>
              <div className="tas-handle" />
              <div className="tas-list">
                <button
                  type="button"
                  className="tas-row"
                  onClick={() => {
                    setArtistMenuOpen(false);
                    songInputRef.current?.click();
                  }}
                >
                  <Upload size={20} />
                  <span>Загрузить треки для {selected.name}</span>
                </button>
                <button
                  type="button"
                  className="tas-row"
                  onClick={() => {
                    setArtistMenuOpen(false);
                    setShowBindPanel((v) => !v);
                  }}
                >
                  <Link2 size={20} />
                  <span>Привязать существующий трек</span>
                </button>
                {onPlayPlaylist &&
                  playlists
                    .filter((pl) => pl.artistId === selected.id)
                    .slice(0, 1)
                    .map((pl) => (
                      <button
                        key={pl.id}
                        type="button"
                        className="tas-row"
                        onClick={() => {
                          setArtistMenuOpen(false);
                          onPlayPlaylist(pl);
                        }}
                      >
                        <Play size={20} />
                        <span>Открыть плейлист «{pl.name}»</span>
                      </button>
                    ))}
                {authToken && (
                  <button
                    type="button"
                    className="tas-row danger"
                    onClick={() => handleDelete(selected)}
                  >
                    <Trash2 size={20} />
                    <span>Удалить автора</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ==================== ALL ARTISTS GRID ====================
  const visibleArtists = listSearch.trim()
    ? artists.filter((a) => a.name.toLowerCase().includes(listSearch.toLowerCase()))
    : artists;

  return (
    <div className="ym-pl-list-page">
      <input
        ref={avatarInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) {
            try {
              const url = await compressImageToDataUrl(f, 512, 0.82);
              setAvatar(url);
            } catch {
              onToast('Не удалось загрузить фото');
            }
          }
          e.target.value = '';
        }}
      />

      {/* Top nav row with Back to Collection + Search */}
      <div className="ym-pl-list-topbar">
        {onBack ? (
          <button type="button" className="ym-pl-nav-btn" onClick={onBack} aria-label="Назад в Коллекцию">
            <ArrowLeft size={22} />
          </button>
        ) : (
          <div />
        )}
        <button
          type="button"
          className="ym-pl-nav-btn"
          onClick={() => setListSearchOpen((v) => !v)}
          aria-label="Поиск исполнителей"
        >
          <Search size={21} />
        </button>
      </div>

      <div className="section-header" style={{ marginBottom: 10 }}>
        <h2 className="ym-pl-list-heading" style={{ margin: 0 }}>Исполнители</h2>
        <button
          className="btn-secondary"
          style={{ padding: '7px 14px', fontSize: 13 }}
          onClick={() => {
            if (!authToken) {
              onRequireAuth('Войди в аккаунт, чтобы создать автора');
              return;
            }
            setCreating(!creating);
          }}
        >
          <UserPlus size={15} /> Создать автора
        </button>
      </div>

      {/* Sleek subtle tabs matching Playlists view */}
      {onToggleShowAll && (
        <div className="ym-pl-list-tabs">
          <button
            type="button"
            className={`ym-pl-tab-pill ${!showAllMode ? 'active' : ''}`}
            onClick={() => onToggleShowAll(false)}
          >
            Любимые • {likedArtistsCount ?? artists.length}
          </button>
          <button
            type="button"
            className={`ym-pl-tab-pill ${showAllMode ? 'active' : ''}`}
            onClick={() => onToggleShowAll(true)}
          >
            Все • {allArtistsCount ?? artists.length}
          </button>
        </div>
      )}

      {listSearchOpen && (
        <div className="search-page-bar" style={{ marginBottom: 16 }}>
          <Search size={18} color="rgba(255,255,255,0.55)" />
          <input
            className="search-input"
            placeholder="Найти исполнителя..."
            value={listSearch}
            onChange={(e) => setListSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setListSearch('');
                setListSearchOpen(false);
              }
            }}
            autoFocus
          />
          <button
            type="button"
            className="pill-ctrl-btn"
            style={{ width: 26, height: 26 }}
            onClick={() => {
              if (listSearch) setListSearch('');
              else setListSearchOpen(false);
            }}
          >
            <X size={15} />
          </button>
        </div>
      )}

      {creating && (
        <div className="panel-card" style={{ marginBottom: 18 }}>
          <h3>Новый автор</h3>
          <div className="row" style={{ gap: 14, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <div
              className="artist-avatar-lg"
              style={{
                width: 88,
                height: 88,
                background: avatar ? `url(${avatar}) center/cover` : 'var(--gradient)',
                cursor: 'pointer',
              }}
              onClick={() => avatarInputRef.current?.click()}
              title="Выбрать аватар"
            >
              {!avatar && <ImageIcon size={26} color="#fff" />}
            </div>
            <div style={{ flex: 1, minWidth: 200, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <input
                className="input"
                placeholder="Имя исполнителя"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <input
                className="input"
                placeholder="Краткое описание (необязательно)"
                value={bio}
                onChange={(e) => setBio(e.target.value)}
              />
              <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                {(['night', 'chill', 'energy', 'focus'] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    className={`chip ${vibe === v ? 'active' : ''}`}
                    onClick={() => setVibe(v)}
                  >
                    {v}
                  </button>
                ))}
              </div>
              <div className="row" style={{ gap: 8 }}>
                <button className="btn-primary" onClick={handleCreate}>
                  <Check size={15} /> Создать
                </button>
                <button className="btn-secondary" onClick={() => setCreating(false)}>
                  Отмена
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {visibleArtists.length === 0 ? (
        <div className="panel-card" style={{ textAlign: 'center', padding: 36, color: 'var(--text-muted)' }}>
          <Users size={34} style={{ marginBottom: 10, opacity: 0.5 }} />
          <div>{listSearch ? 'Исполнители не найдены.' : 'Авторов пока нет.'}</div>
        </div>
      ) : (
        <div className="artists-grid">
          {visibleArtists.map((a) => {
            const aTracks = getArtistTracks(a);
            const fallbackCover = loadCovers && aTracks[0] ? covers[aTracks[0].hash] : undefined;
            const ava = a.avatarDataUrl || a.wavePhotoUrl || fallbackCover;
            return (
              <TiltCard
                key={a.id}
                enabled={enable3D}
                className="artist-card"
                onClick={() => onSelectArtist(a.id)}
              >
                <div
                  className="artist-avatar"
                  style={{ background: ava ? `url(${ava}) center/cover` : 'var(--gradient)' }}
                >
                  {!ava && <Users size={28} color="#fff" />}
                </div>
                <div className="artist-card-name">{a.name}</div>
                <div className="artist-card-meta">
                  <Users size={12} /> {pluralTracks(aTracks.length)}
                </div>
              </TiltCard>
            );
          })}
        </div>
      )}
    </div>
  );
};
