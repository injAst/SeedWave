import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Download,
  Edit3,
  Heart,
  Image as ImageIcon,
  ListMusic,
  MoreVertical,
  Music2,
  Play,
  Plus,
  Search,
  Shuffle,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { Playlist, SwarmTrack } from '../types';
import { compressImageToDataUrl } from '../audio/coverUtils';

interface PlaylistsViewProps {
  playlists: Playlist[];
  tracks: SwarmTrack[];
  covers: Record<string, string>;
  loadCovers: boolean;
  enable3D: boolean;
  spaceKey: string;
  authToken: string | null;
  ownerName?: string;
  favoritesCount?: number;
  downloadedHashes?: Set<string>;
  externalSelectedId?: string | null;
  onSelectPlaylistId?: (id: string | null) => void;
  onBack?: () => void;
  onOpenLikes?: () => void;
  onRequireAuth: (reason: string) => void;
  onPlayPlaylist: (pl: Playlist, shuffle?: boolean) => void;
  onPlayTrack: (t: SwarmTrack) => void;
  onDownloadPlaylistOffline?: (pl: Playlist) => void;
  onStartWaveByPlaylist?: (pl: Playlist) => void;
  onOpenTrackSheet?: (t: SwarmTrack, pl: Playlist) => void;
  onToast: (msg: string) => void;
}

const PL_GRADIENTS = [
  'linear-gradient(145deg, #ff4d1a 0%, #991b1b 55%, #12090b 100%)',
  'linear-gradient(145deg, #f59e0b 0%, #ea580c 55%, #1c1110 100%)',
  'linear-gradient(145deg, #ff4d9d 0%, #7e22ce 55%, #120916 100%)',
  'linear-gradient(145deg, #2ee6a8 0%, #0e7490 55%, #071418 100%)',
];

function pluralTracks(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} трек`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} трека`;
  return `${n} треков`;
}

export const PlaylistsView: React.FC<PlaylistsViewProps> = ({
  playlists,
  tracks,
  covers,
  loadCovers,
  spaceKey,
  authToken,
  ownerName,
  favoritesCount = 0,
  downloadedHashes,
  externalSelectedId,
  onSelectPlaylistId,
  onBack,
  onOpenLikes,
  onRequireAuth,
  onPlayPlaylist,
  onPlayTrack,
  onDownloadPlaylistOffline,
  onStartWaveByPlaylist,
  onOpenTrackSheet,
  onToast,
}) => {
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(null);
  const selectedId = externalSelectedId !== undefined ? externalSelectedId : internalSelectedId;
  const setSelectedId = (id: string | null) => {
    setInternalSelectedId(id);
    if (onSelectPlaylistId) onSelectPlaylistId(id);
  };
  const [listTab, setListTab] = useState<'custom' | 'albums'>('custom');
  const [listSearchOpen, setListSearchOpen] = useState(false);
  const [listSearch, setListSearch] = useState('');

  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newShared, setNewShared] = useState(false);
  const [newCover, setNewCover] = useState<string | undefined>(undefined);

  const [editingMeta, setEditingMeta] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [plMenuOpen, setPlMenuOpen] = useState(false);
  const [inPlSearchOpen, setInPlSearchOpen] = useState(false);
  const [inPlSearch, setInPlSearch] = useState('');
  const [addTracksOpen, setAddTracksOpen] = useState(false);
  const [addSearch, setAddSearch] = useState('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const createCoverRef = useRef<HTMLInputElement | null>(null);
  const editCoverRef = useRef<HTMLInputElement | null>(null);
  const plHeroBgRef = useRef<HTMLDivElement | null>(null);
  const plHeroCoverRef = useRef<HTMLDivElement | null>(null);

  const selected = playlists.find((p) => p.id === selectedId) || null;
  const trackMap = useMemo(() => new Map(tracks.map((t) => [t.hash, t])), [tracks]);

  useEffect(() => {
    const main = document.querySelector('.main-area');
    if (main) main.scrollTop = 0;
    window.scrollTo(0, 0);
  }, [selectedId, listTab]);

  // Smooth GPU-accelerated Parallax on scroll for open Playlist hero
  useEffect(() => {
    if (!selectedId) return;
    const main = document.querySelector('.main-area') as HTMLElement | null;
    let rafId = 0;
    const apply = () => {
      rafId = 0;
      const y = Math.max(0, main ? main.scrollTop : window.scrollY);
      const clamped = Math.min(y, 380);
      if (plHeroBgRef.current) {
        plHeroBgRef.current.style.transform = `translate3d(0, ${Math.round(clamped * 0.32)}px, 0) scale(${(1 + clamped * 0.0005).toFixed(4)})`;
      }
      if (plHeroCoverRef.current) {
        const scale = Math.max(0.84, 1 - clamped * 0.00048);
        const op = Math.max(0.25, 1 - clamped / 340);
        plHeroCoverRef.current.style.transform = `translate3d(0, ${Math.round(clamped * 0.24)}px, 0) scale(${scale.toFixed(4)})`;
        plHeroCoverRef.current.style.opacity = op.toFixed(3);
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
  }, [selectedId]);

  // Separate user-created playlists from auto-imported album playlists (those with artistId)
  const { customPlaylists, albumPlaylists } = useMemo(() => {
    const custom: Playlist[] = [];
    const albums: Playlist[] = [];
    for (const pl of playlists) {
      if (pl.artistId) albums.push(pl);
      else custom.push(pl);
    }
    return { customPlaylists: custom, albumPlaylists: albums };
  }, [playlists]);

  const authHeaders = (): Record<string, string> => ({
    'Content-Type': 'application/json',
    ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
  });

  const handleCreate = async () => {
    if (!authToken) {
      onRequireAuth('Войди в аккаунт, чтобы создавать плейлисты');
      return;
    }
    if (!newName.trim()) {
      onToast('Введи название плейлиста');
      return;
    }
    const grad = PL_GRADIENTS[Math.floor(Math.random() * PL_GRADIENTS.length)];
    const res = await fetch('/api/playlists', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        space: spaceKey,
        name: newName.trim(),
        description: newDesc.trim(),
        coverDataUrl: newCover,
        coverGradient: grad,
        isShared: newShared,
        trackHashes: [],
      }),
    });
    if (res.ok) {
      const pl: Playlist = await res.json();
      setNewName('');
      setNewDesc('');
      setNewShared(false);
      setNewCover(undefined);
      setCreating(false);
      setListTab('custom');
      setSelectedId(pl.id);
      onToast(`Плейлист «${pl.name}» создан!`);
    } else if (res.status === 401) {
      onRequireAuth('Войди в аккаунт, чтобы создавать плейлисты');
    }
  };

  const patchPlaylist = async (id: string, body: Record<string, unknown>) => {
    if (!authToken) {
      onRequireAuth('Войди в аккаунт, чтобы редактировать плейлисты');
      return;
    }
    await fetch(`/api/playlists/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify(body),
    });
  };

  const handleDelete = async (pl: Playlist) => {
    if (!authToken) {
      onRequireAuth('Войди в аккаунт, чтобы удалять плейлисты');
      return;
    }
    if (!window.confirm(`Удалить плейлист «${pl.name}»?`)) return;
    await fetch(`/api/playlists/${encodeURIComponent(pl.id)}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    setSelectedId(null);
    setPlMenuOpen(false);
    onToast(`Плейлист «${pl.name}» удалён`);
  };

  const moveTrack = (pl: Playlist, fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= pl.trackHashes.length || fromIdx === toIdx) return;
    const next = [...pl.trackHashes];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    patchPlaylist(pl.id, { trackHashes: next });
  };

  const addTrackToPl = (pl: Playlist, hash: string) => {
    if (pl.trackHashes.includes(hash)) {
      onToast('Этот трек уже есть в плейлисте');
      return;
    }
    patchPlaylist(pl.id, { trackHashes: [...pl.trackHashes, hash] });
    onToast('Трек добавлен в плейлист');
  };

  const handlePickCover = async (file: File | undefined, onDone: (dataUrl: string) => void) => {
    if (!file) return;
    try {
      const url = await compressImageToDataUrl(file, 512, 0.8);
      onDone(url);
    } catch {
      onToast('Не удалось загрузить обложку');
    }
  };

  // ==================== OPEN PLAYLIST VIEW (Screens 5-6) ====================
  if (selected) {
    const firstCover = selected.trackHashes.map((h) => covers[h]).find(Boolean);
    const heroCoverUrl = loadCovers ? selected.coverDataUrl || firstCover : undefined;
    const allDownloaded =
      selected.trackHashes.length > 0 &&
      Boolean(downloadedHashes) &&
      selected.trackHashes.every((h) => downloadedHashes?.has(h));

    const filteredHashes = inPlSearch.trim()
      ? selected.trackHashes.filter((h) => {
          const t = trackMap.get(h);
          if (!t) return false;
          const q = inPlSearch.toLowerCase();
          return t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q);
        })
      : selected.trackHashes;

    const availableToAdd = addTracksOpen
      ? tracks.filter((t) => {
          if (selected.trackHashes.includes(t.hash)) return false;
          if (!addSearch.trim()) return true;
          const q = addSearch.toLowerCase();
          return t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q);
        })
      : [];

    return (
      <div className="ym-pl-page">
        <input
          ref={editCoverRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={(e) => {
            handlePickCover(e.target.files?.[0], (dataUrl) => {
              patchPlaylist(selected.id, { coverDataUrl: dataUrl });
              onToast('Обложка плейлиста обновлена!');
            });
            e.target.value = '';
          }}
        />

        {/* Solid opaque Hero section (collapses when searching so results appear right below search bar) */}
        <div
          className="ym-pl-hero"
          style={inPlSearchOpen ? { paddingBottom: 10, background: 'transparent' } : undefined}
        >
          {heroCoverUrl && !inPlSearchOpen && (
            <div
              ref={plHeroBgRef}
              className="ym-pl-hero-bg"
              style={{ backgroundImage: `url(${heroCoverUrl})` }}
              aria-hidden="true"
            />
          )}

          <div className="ym-pl-topbar">
            <button
              type="button"
              className="ym-pl-nav-btn"
              onClick={() => {
                if (inPlSearchOpen) {
                  setInPlSearchOpen(false);
                  setInPlSearch('');
                  return;
                }
                setSelectedId(null);
                setEditingMeta(false);
                setAddTracksOpen(false);
                setPlMenuOpen(false);
              }}
              aria-label="Назад"
            >
              <ArrowLeft size={22} />
            </button>
            <div className="ym-pl-topbar-right">
              <button
                type="button"
                className="ym-pl-nav-btn"
                onClick={() => setInPlSearchOpen((v) => !v)}
                aria-label="Поиск в плейлисте"
              >
                <Search size={21} />
              </button>
              <button
                type="button"
                className="ym-pl-nav-btn"
                onClick={() => setPlMenuOpen((v) => !v)}
                aria-label="Меню плейлиста"
              >
                <MoreVertical size={21} />
              </button>
            </div>
          </div>

          {inPlSearchOpen && (
            <div className="search-page-bar" style={{ position: 'relative', zIndex: 2, marginBottom: 4 }}>
              <Search size={18} color="rgba(255,255,255,0.55)" />
              <input
                className="search-input"
                placeholder={`Поиск в «${selected.name}»...`}
                value={inPlSearch}
                onChange={(e) => setInPlSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setInPlSearch('');
                    setInPlSearchOpen(false);
                  }
                }}
                autoFocus
              />
              <button
                type="button"
                className="pill-ctrl-btn"
                style={{ width: 26, height: 26 }}
                onClick={() => {
                  if (inPlSearch) setInPlSearch('');
                  else setInPlSearchOpen(false);
                }}
                aria-label="Очистить поиск"
              >
                <X size={15} />
              </button>
            </div>
          )}

          {!inPlSearchOpen && (
            <>
              <div className="ym-pl-center">
            <div
              ref={plHeroCoverRef}
              className="ym-pl-cover"
              style={{
                background: heroCoverUrl ? `url(${heroCoverUrl}) center/cover` : selected.coverGradient,
                willChange: 'transform, opacity',
              }}
              onClick={() => editCoverRef.current?.click()}
              title="Нажми, чтобы сменить обложку"
            >
              {!heroCoverUrl && <ListMusic size={54} color="#fff" />}
            </div>

            {editingMeta ? (
              <div className="ym-pl-edit-box">
                <input
                  className="input"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="Название плейлиста"
                />
                <input
                  className="input"
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  placeholder="Описание плейлиста"
                />
                <div className="row" style={{ justifyContent: 'center', gap: 8 }}>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => {
                      patchPlaylist(selected.id, { name: editName, description: editDesc });
                      setEditingMeta(false);
                      onToast('Плейлист обновлён');
                    }}
                  >
                    <Check size={15} /> Сохранить
                  </button>
                  <button type="button" className="btn-secondary" onClick={() => setEditingMeta(false)}>
                    <X size={15} /> Отмена
                  </button>
                </div>
              </div>
            ) : (
              <>
                <h2 className="ym-pl-title">{selected.name}</h2>
                <div className="ym-pl-subtitle">
                  {ownerName || 'SeedWave'} • {pluralTracks(selected.trackHashes.length)}
                  {selected.isShared ? ' • Общий' : ''}
                </div>
                {selected.description && <div className="ym-pl-desc">{selected.description}</div>}
              </>
            )}

            <div className="ym-pl-round-actions">
              <button
                type="button"
                className="ym-pl-round-wrap"
                onClick={() => onDownloadPlaylistOffline && onDownloadPlaylistOffline(selected)}
                disabled={selected.trackHashes.length === 0}
              >
                <span className={`ym-pl-round-btn secondary ${allDownloaded ? 'downloaded' : ''}`}>
                  {allDownloaded ? <Check size={24} /> : <Download size={24} />}
                </span>
                <span>{allDownloaded ? 'Скачано' : 'Скачать'}</span>
              </button>

              <button
                type="button"
                className="ym-pl-round-wrap"
                onClick={() => onPlayPlaylist(selected, false)}
                disabled={selected.trackHashes.length === 0}
              >
                <span className="ym-pl-round-btn primary">
                  <Play size={26} fill="#fff" color="#fff" style={{ marginLeft: 3 }} />
                </span>
                <span>Слушать</span>
              </button>
            </div>
          </div>

          {onStartWaveByPlaylist && selected.trackHashes.length > 0 && (
            <button
              type="button"
              className="ym-pl-wave-banner"
              onClick={() => onStartWaveByPlaylist(selected)}
            >
              <span className="ym-pl-wave-sub">Моя волна по плейлисту</span>
              <span className="ym-pl-wave-name">
                <Play size={15} fill="#fff" color="#fff" /> {selected.name}
              </span>
              </button>
            )}
            </>
          )}
        </div>

        <div className="ym-pl-tracks">
          {filteredHashes.length === 0 ? (
            <div className="ym-pl-empty">
              {selected.trackHashes.length === 0
                ? 'Плейлист пока пуст — добавь треки кнопкой ниже.'
                : 'По запросу ничего не найдено'}
            </div>
          ) : (
            filteredHashes.map((hash, idx) => {
              const t = trackMap.get(hash);
              const cUrl = loadCovers ? covers[hash] : undefined;
              const isDl = Boolean(downloadedHashes?.has(hash));
              return (
                <div
                  key={`${hash}-${idx}`}
                  className="ym-pl-track-row"
                  draggable
                  onDragStart={() => setDragIndex(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragIndex !== null) moveTrack(selected, dragIndex, idx);
                    setDragIndex(null);
                  }}
                  onClick={() => t && onPlayTrack(t)}
                >
                  <div
                    className="ym-pl-track-cover"
                    style={{
                      background: cUrl
                        ? `url(${cUrl}) center/cover`
                        : t?.coverGradient || 'var(--gradient)',
                    }}
                  >
                    {!cUrl && <Music2 size={18} color="#fff" />}
                  </div>
                  <div className="ym-pl-track-info">
                    <div className="ym-pl-track-title">
                      {t ? t.title : `Офлайн-трек (${hash.slice(0, 8)})`}
                    </div>
                    <div className="ym-pl-track-artist">
                      {t ? t.artist : 'Нет активных сидов'}
                    </div>
                  </div>
                  {isDl && (
                    <span className="ym-pl-dl-badge" title="Скачан на устройство">
                      <Download size={15} color="#2ee6a8" />
                    </span>
                  )}
                  {t && (
                    <button
                      type="button"
                      className="ym-pl-more-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (onOpenTrackSheet) onOpenTrackSheet(t, selected);
                      }}
                      aria-label="Действия с треком"
                    >
                      <MoreVertical size={18} />
                    </button>
                  )}
                </div>
              );
            })
          )}

          <div className="ym-pl-add-wrap">
            <button
              type="button"
              className="ym-pl-add-pill"
              onClick={() => setAddTracksOpen((v) => !v)}
            >
              {addTracksOpen ? 'Скрыть подбор треков' : 'Добавить треки'}
            </button>
          </div>

          {addTracksOpen && (
            <div className="panel-card" style={{ marginTop: 14 }}>
              <div className="search-input-wrap" style={{ marginBottom: 10 }}>
                <Search size={15} color="var(--text-muted)" />
                <input
                  className="search-input"
                  placeholder="Найти трек или автора..."
                  value={addSearch}
                  onChange={(e) => setAddSearch(e.target.value)}
                />
              </div>
              <div className="track-list">
                {availableToAdd.slice(0, 15).map((t) => {
                  const cUrl = loadCovers ? covers[t.hash] : undefined;
                  return (
                    <div key={t.hash} className="device-card" style={{ padding: '8px 10px' }}>
                      <div className="row" style={{ minWidth: 0, flex: 1 }}>
                        <div
                          className="track-cover"
                          style={{
                            width: 40,
                            height: 40,
                            background: cUrl ? `url(${cUrl}) center/cover` : t.coverGradient,
                          }}
                        />
                        <div className="track-info">
                          <div className="track-title" style={{ fontSize: 13.5 }}>{t.title}</div>
                          <div className="track-meta" style={{ fontSize: 11.5 }}>{t.artist}</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{ padding: '6px 10px', fontSize: 12 }}
                        onClick={() => addTrackToPl(selected, t.hash)}
                      >
                        <Plus size={14} /> Добавить
                      </button>
                    </div>
                  );
                })}
                {availableToAdd.length === 0 && (
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted)', textAlign: 'center', padding: 10 }}>
                    Ничего не найдено
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {plMenuOpen && (
          <div className="tas-backdrop" onClick={() => setPlMenuOpen(false)}>
            <div className="tas-sheet" onClick={(e) => e.stopPropagation()}>
              <div className="tas-handle" />
              <div className="tas-list">
                <button
                  type="button"
                  className="tas-row"
                  onClick={() => {
                    onPlayPlaylist(selected, true);
                    setPlMenuOpen(false);
                  }}
                >
                  <Shuffle size={20} />
                  <span>Слушать вперемешку</span>
                </button>
                <button
                  type="button"
                  className="tas-row"
                  onClick={() => {
                    const next = !selected.isShared;
                    patchPlaylist(selected.id, { isShared: next });
                    onToast(next ? '👥 Плейлист стал общим' : '🔒 Плейлист снова личный');
                    setPlMenuOpen(false);
                  }}
                >
                  <Users size={20} />
                  <span>{selected.isShared ? 'Сделать личным' : 'Сделать общим для друзей'}</span>
                </button>
                <button
                  type="button"
                  className="tas-row"
                  onClick={() => {
                    setEditName(selected.name);
                    setEditDesc(selected.description);
                    setEditingMeta(true);
                    setPlMenuOpen(false);
                  }}
                >
                  <Edit3 size={20} />
                  <span>Редактировать название и описание</span>
                </button>
                <button
                  type="button"
                  className="tas-row"
                  onClick={() => {
                    setPlMenuOpen(false);
                    editCoverRef.current?.click();
                  }}
                >
                  <ImageIcon size={20} />
                  <span>Сменить обложку</span>
                </button>
                <button
                  type="button"
                  className="tas-row danger"
                  onClick={() => handleDelete(selected)}
                >
                  <Trash2 size={20} />
                  <span>Удалить плейлист</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ==================== PLAYLISTS LIST VIEW (Screen 7) ====================
  const activeSource = listTab === 'custom' ? customPlaylists : albumPlaylists;
  const visiblePlaylists = listSearch.trim()
    ? activeSource.filter((p) => p.name.toLowerCase().includes(listSearch.toLowerCase()))
    : activeSource;

  return (
    <div className="ym-pl-list-page">
      <input
        ref={createCoverRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          handlePickCover(e.target.files?.[0], (dataUrl) => setNewCover(dataUrl));
          e.target.value = '';
        }}
      />

      {/* Top nav row */}
      <div className="ym-pl-list-topbar">
        {onBack ? (
          <button type="button" className="ym-pl-nav-btn" onClick={onBack} aria-label="Назад">
            <ArrowLeft size={22} />
          </button>
        ) : (
          <div />
        )}
        <button
          type="button"
          className="ym-pl-nav-btn"
          onClick={() => setListSearchOpen((v) => !v)}
          aria-label="Поиск плейлистов"
        >
          <Search size={21} />
        </button>
      </div>

      <h2 className="ym-pl-list-heading">Плейлисты</h2>

      {/* Filter pills like Screen 7 ("Вы собрали • N" / "Альбомы • M") */}
      <div className="ym-pl-list-tabs">
        <button
          type="button"
          className={`ym-pl-tab-pill ${listTab === 'custom' ? 'active' : ''}`}
          onClick={() => setListTab('custom')}
        >
          Вы собрали • {customPlaylists.length}
        </button>
        {albumPlaylists.length > 0 && (
          <button
            type="button"
            className={`ym-pl-tab-pill ${listTab === 'albums' ? 'active' : ''}`}
            onClick={() => setListTab('albums')}
          >
            Альбомы • {albumPlaylists.length}
          </button>
        )}
      </div>

      {listSearchOpen && (
        <div className="ym-pl-searchbar" style={{ marginBottom: 14 }}>
          <Search size={15} color="rgba(255,255,255,0.55)" />
          <input
            type="text"
            placeholder="Найти плейлист..."
            value={listSearch}
            onChange={(e) => setListSearch(e.target.value)}
            autoFocus
          />
          {listSearch && (
            <button type="button" onClick={() => setListSearch('')}>
              <X size={15} />
            </button>
          )}
        </div>
      )}

      {creating && (
        <div className="panel-card" style={{ marginBottom: 16 }}>
          <h3 style={{ marginBottom: 10 }}>Создать плейлист</h3>
          <div className="row" style={{ gap: 14, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <div
              className="pl-detail-cover"
              style={{
                width: 84,
                height: 84,
                borderRadius: 14,
                background: newCover ? `url(${newCover}) center/cover` : PL_GRADIENTS[0],
              }}
              onClick={() => createCoverRef.current?.click()}
              title="Выбрать обложку"
            >
              {!newCover && <ImageIcon size={24} color="#fff" />}
            </div>
            <div style={{ flex: 1, minWidth: 200, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <input
                className="input"
                placeholder="Название плейлиста (например: Rap)"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
              <input
                className="input"
                placeholder="Описание (необязательно)"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
              />
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'rgba(255,255,255,0.78)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={newShared}
                  onChange={(e) => setNewShared(e.target.checked)}
                />
                <span>Общий плейлист (друзья смогут добавлять свои треки)</span>
              </label>
              <div className="row" style={{ gap: 8 }}>
                <button type="button" className="btn-primary" onClick={handleCreate}>
                  <Check size={15} /> Создать
                </button>
                <button type="button" className="btn-secondary" onClick={() => setCreating(false)}>
                  Отмена
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Clean Vertical List (Screen 7) */}
      <div className="ym-pl-vlist">
        {/* "+ Новый плейлист" row */}
        {listTab === 'custom' && (
          <button
            type="button"
            className="ym-pl-vrow"
            onClick={() => {
              if (!authToken) {
                onRequireAuth('Войди в аккаунт, чтобы создавать плейлисты');
                return;
              }
              setCreating((v) => !v);
            }}
          >
            <span className="ym-pl-vthumb ym-pl-vthumb-new">
              <Plus size={26} color="rgba(255,255,255,0.75)" />
            </span>
            <span className="ym-pl-vinfo">
              <span className="ym-pl-vtitle">Новый плейлист</span>
            </span>
          </button>
        )}

        {/* Pinned "Мне нравится" row */}
        {listTab === 'custom' && onOpenLikes && (
          <button type="button" className="ym-pl-vrow" onClick={onOpenLikes}>
            <span className="ym-pl-vthumb ym-pl-vthumb-likes">
              <Heart size={26} fill="#fff" color="#fff" />
            </span>
            <span className="ym-pl-vinfo">
              <span className="ym-pl-vtitle">Мне нравится</span>
              <span className="ym-pl-vsub">{pluralTracks(favoritesCount)}</span>
            </span>
            <ChevronRight size={20} color="rgba(255,255,255,0.45)" />
          </button>
        )}

        {/* User playlists / Albums */}
        {visiblePlaylists.slice(0, 120).map((pl) => {
          const firstCover = pl.trackHashes.map((h) => covers[h]).find(Boolean);
          const cover = loadCovers ? pl.coverDataUrl || firstCover : undefined;
          return (
            <button
              key={pl.id}
              type="button"
              className="ym-pl-vrow"
              onClick={() => setSelectedId(pl.id)}
            >
              <span
                className="ym-pl-vthumb"
                style={{ background: cover ? `url(${cover}) center/cover` : pl.coverGradient }}
              >
                {!cover && <ListMusic size={24} color="#fff" />}
              </span>
              <span className="ym-pl-vinfo">
                <span className="ym-pl-vtitle">{pl.name}</span>
                <span className="ym-pl-vsub">
                  {pluralTracks(pl.trackHashes.length)}
                  {pl.isShared ? ' • Общий' : ''}
                </span>
              </span>
              <ChevronRight size={20} color="rgba(255,255,255,0.45)" />
            </button>
          );
        })}

        {visiblePlaylists.length === 0 && listTab === 'custom' && (
          <div className="ym-pl-empty">
            Пока нет созданных плейлистов — нажми «Новый плейлист» выше.
          </div>
        )}
      </div>
    </div>
  );
};
