import React, { useRef, useState } from 'react';
import {
  ListMusic,
  Plus,
  Play,
  Shuffle,
  Trash2,
  ArrowUp,
  ArrowDown,
  Image as ImageIcon,
  Edit3,
  Check,
  X,
  Music2,
  Search,
  Users,
  Download,
} from 'lucide-react';
import { Playlist, SwarmTrack } from '../types';
import { compressImageToDataUrl } from '../audio/coverUtils';
import { TiltCard } from './TiltCard';

interface PlaylistsViewProps {
  playlists: Playlist[];
  tracks: SwarmTrack[];
  covers: Record<string, string>;
  loadCovers: boolean;
  enable3D: boolean;
  spaceKey: string;
  authToken: string | null;
  onRequireAuth: (reason: string) => void;
  onPlayPlaylist: (pl: Playlist, shuffle?: boolean) => void;
  onPlayTrack: (t: SwarmTrack) => void;
  onDownloadPlaylistOffline?: (pl: Playlist) => void;
  onToast: (msg: string) => void;
}

const PL_GRADIENTS = [
  'linear-gradient(145deg, #ff4d1a 0%, #991b1b 55%, #12090b 100%)',
  'linear-gradient(145deg, #f59e0b 0%, #ea580c 55%, #1c1110 100%)',
  'linear-gradient(145deg, #ff4d9d 0%, #7e22ce 55%, #120916 100%)',
  'linear-gradient(145deg, #2ee6a8 0%, #0e7490 55%, #071418 100%)',
];

export const PlaylistsView: React.FC<PlaylistsViewProps> = ({
  playlists,
  tracks,
  covers,
  loadCovers,
  enable3D,
  spaceKey,
  authToken,
  onRequireAuth,
  onPlayPlaylist,
  onPlayTrack,
  onDownloadPlaylistOffline,
  onToast,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newShared, setNewShared] = useState(false);
  const [newCover, setNewCover] = useState<string | undefined>(undefined);

  const [editingMeta, setEditingMeta] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [addSearch, setAddSearch] = useState('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const createCoverRef = useRef<HTMLInputElement | null>(null);
  const editCoverRef = useRef<HTMLInputElement | null>(null);

  const selected = playlists.find((p) => p.id === selectedId) || null;
  const trackMap = new Map(tracks.map((t) => [t.hash, t]));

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

  const removeTrackFromPl = (pl: Playlist, hash: string) => {
    patchPlaylist(pl.id, { trackHashes: pl.trackHashes.filter((h) => h !== hash) });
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

  if (selected) {
    const availableToAdd = tracks.filter((t) => {
      if (selected.trackHashes.includes(t.hash)) return false;
      if (!addSearch.trim()) return true;
      const q = addSearch.toLowerCase();
      return t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q);
    });

    return (
      <div>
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

        <div className="section-header">
          <button className="btn-secondary" onClick={() => { setSelectedId(null); setEditingMeta(false); }}>
            ← Все плейлисты
          </button>
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {onDownloadPlaylistOffline && selected.trackHashes.length > 0 && (
              <button
                className="btn-secondary"
                onClick={() => onDownloadPlaylistOffline(selected)}
                title="Сохранить все треки этого плейлиста в память для прослушивания без интернета"
              >
                <Download size={14} /> Офлайн
              </button>
            )}
            <button
              className={`btn-secondary ${selected.isShared ? 'active' : ''}`}
              onClick={() => {
                const next = !selected.isShared;
                patchPlaylist(selected.id, { isShared: next });
                onToast(next ? '👥 Плейлист стал общим — друзья могут добавлять треки!' : '🔒 Плейлист снова личный');
              }}
              title="Разрешить друзьям добавлять треки в этот плейлист"
            >
              <Users size={14} /> {selected.isShared ? 'Общий ✓' : 'Сделать общим'}
            </button>
            <button
              className="btn-secondary"
              onClick={() => {
                setEditingMeta(!editingMeta);
                setEditName(selected.name);
                setEditDesc(selected.description);
              }}
            >
              <Edit3 size={14} /> Редактировать
            </button>
            <button className="btn-secondary btn-danger" onClick={() => handleDelete(selected)}>
              <Trash2 size={14} /> Удалить
            </button>
          </div>
        </div>

        {/* Playlist Header Banner */}
        <div className="panel-card" style={{ marginBottom: 18 }}>
          <div className="row" style={{ gap: 18, flexWrap: 'wrap', alignItems: 'flex-start' }}>
            <div
              className="pl-detail-cover"
              style={{
                background:
                  loadCovers && selected.coverDataUrl
                    ? `url(${selected.coverDataUrl}) center/cover`
                    : selected.coverGradient,
              }}
              onClick={() => editCoverRef.current?.click()}
              title="Нажми, чтобы сменить обложку"
            >
              {(!loadCovers || !selected.coverDataUrl) && <ListMusic size={42} color="#fff" />}
              <span className="cover-edit-pill">
                <ImageIcon size={12} /> Сменить
              </span>
            </div>

            <div style={{ flex: 1, minWidth: 220, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <span className="editorial-tag">PLAYLIST • {selected.trackHashes.length} ТРЕК.</span>
              {editingMeta ? (
                <>
                  <input
                    className="input"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    placeholder="Название плейлиста"
                  />
                  <textarea
                    className="input"
                    rows={2}
                    value={editDesc}
                    onChange={(e) => setEditDesc(e.target.value)}
                    placeholder="Описание плейлиста"
                  />
                  <div className="row">
                    <button
                      className="btn-primary"
                      onClick={() => {
                        patchPlaylist(selected.id, { name: editName, description: editDesc });
                        setEditingMeta(false);
                        onToast('Плейлист обновлён');
                      }}
                    >
                      <Check size={15} /> Сохранить
                    </button>
                    <button className="btn-secondary" onClick={() => setEditingMeta(false)}>
                      <X size={15} /> Отмена
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <h2 style={{ fontSize: 26, fontWeight: 800 }}>{selected.name}</h2>
                  {selected.description && (
                    <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>{selected.description}</p>
                  )}
                  <div className="row" style={{ marginTop: 6, flexWrap: 'wrap' }}>
                    <button className="btn-primary" onClick={() => onPlayPlaylist(selected, false)}>
                      <Play size={15} /> Слушать
                    </button>
                    <button className="btn-secondary" onClick={() => onPlayPlaylist(selected, true)}>
                      <Shuffle size={15} /> Вперемешку
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Playlist Tracks with Reorder (Drag & Drop + Up/Down buttons) */}
        <div className="section-header">
          <h2 style={{ fontSize: 17 }}>Треки в плейлисте (перетаскивай или жми ↑/↓)</h2>
        </div>

        {selected.trackHashes.length === 0 ? (
          <div className="panel-card" style={{ color: 'var(--text-muted)', fontSize: 13, marginBottom: 18 }}>
            Плейлист пока пуст. Добавь треки из списка ниже!
          </div>
        ) : (
          <div className="track-list" style={{ marginBottom: 22 }}>
            {selected.trackHashes.map((hash, idx) => {
              const t = trackMap.get(hash);
              const cUrl = loadCovers ? covers[hash] : undefined;
              return (
                <div
                  key={`${hash}-${idx}`}
                  className="track-card"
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
                    className="track-cover"
                    style={{
                      background: cUrl
                        ? `url(${cUrl}) center/cover`
                        : t?.coverGradient || 'var(--gradient)',
                    }}
                  >
                    {!cUrl && <Music2 size={18} />}
                  </div>
                  <div className="track-info">
                    <div className="track-title">
                      {idx + 1}. {t ? t.title : `Оффлайн-трек (${hash.slice(0, 8)})`}
                    </div>
                    <div className="track-meta">
                      {t ? t.artist : 'Нет активных сидов в рое'}
                    </div>
                  </div>
                  <div className="track-seed-col" />
                  <div className="track-actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      className="icon-btn"
                      disabled={idx === 0}
                      title="Выше"
                      onClick={() => moveTrack(selected, idx, idx - 1)}
                    >
                      <ArrowUp size={14} />
                    </button>
                    <button
                      className="icon-btn"
                      disabled={idx === selected.trackHashes.length - 1}
                      title="Ниже"
                      onClick={() => moveTrack(selected, idx, idx + 1)}
                    >
                      <ArrowDown size={14} />
                    </button>
                    <button
                      className="icon-btn btn-danger"
                      title="Убрать из плейлиста"
                      onClick={() => removeTrackFromPl(selected, hash)}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Add Tracks to Playlist */}
        <div className="panel-card">
          <h3><Plus size={16} color="var(--accent)" /> Добавить треки в плейлист</h3>
          <div className="search-input-wrap">
            <Search size={15} color="var(--text-muted)" />
            <input
              className="search-input"
              placeholder="Найти трек или автора..."
              value={addSearch}
              onChange={(e) => setAddSearch(e.target.value)}
            />
          </div>
          <div className="track-list">
            {availableToAdd.slice(0, 12).map((t) => {
              const cUrl = loadCovers ? covers[t.hash] : undefined;
              return (
                <div key={t.hash} className="device-card" style={{ padding: '9px 12px' }}>
                  <div className="row" style={{ minWidth: 0, flex: 1 }}>
                    <div
                      className="track-cover"
                      style={{
                        width: 38,
                        height: 38,
                        background: cUrl ? `url(${cUrl}) center/cover` : t.coverGradient,
                      }}
                    />
                    <div className="track-info">
                      <div className="track-title" style={{ fontSize: 13 }}>{t.title}</div>
                      <div className="track-meta" style={{ fontSize: 11 }}>{t.artist}</div>
                    </div>
                  </div>
                  <button
                    className="btn-secondary"
                    style={{ padding: '6px 12px', fontSize: 12 }}
                    onClick={() => addTrackToPl(selected, t.hash)}
                  >
                    <Plus size={14} /> Добавить
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <input
        ref={createCoverRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          handlePickCover(e.target.files?.[0], (url) => setNewCover(url));
          e.target.value = '';
        }}
      />

      <div className="section-header">
        <div>
          <span className="editorial-tag">03 / PLAYLISTS</span>
          <h2 style={{ marginTop: 4 }}>Плейлисты ({playlists.length})</h2>
        </div>
        <button
          className="btn-primary"
          onClick={() => {
            if (!authToken) {
              onRequireAuth('Войди в аккаунт, чтобы создавать плейлисты');
              return;
            }
            setCreating(!creating);
          }}
        >
          <Plus size={16} /> Создать плейлист
        </button>
      </div>

      {creating && (
        <div className="panel-card" style={{ marginBottom: 18 }}>
          <h3>Новый плейлист</h3>
          <div className="grid-2">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <input
                className="input"
                placeholder="Название плейлиста (например, Ночной кайф)"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
              <textarea
                className="input"
                rows={2}
                placeholder="Описание (необязательно)"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <button className="btn-secondary" onClick={() => createCoverRef.current?.click()}>
                <ImageIcon size={15} /> {newCover ? 'Обложка выбрана ✓' : 'Загрузить обложку (необязательно)'}
              </button>
              <div className="row">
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

      {playlists.length === 0 ? (
        <div className="panel-card" style={{ color: 'var(--text-muted)', fontSize: 13 }}>
          У тебя пока нет плейлистов. Нажми «Создать плейлист», чтобы собрать свою коллекцию!
        </div>
      ) : (
        <div className="media-grid">
          {playlists.map((pl) => (
            <TiltCard
              key={pl.id}
              enabled={enable3D}
              className="media-tile"
              onClick={() => setSelectedId(pl.id)}
            >
              <div
                className="media-tile-cover"
                style={{
                  background:
                    loadCovers && pl.coverDataUrl
                      ? `url(${pl.coverDataUrl}) center/cover`
                      : pl.coverGradient,
                }}
              >
                {(!loadCovers || !pl.coverDataUrl) && <ListMusic size={36} color="rgba(255,255,255,0.85)" />}
                <button
                  className="tile-play-fab"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPlayPlaylist(pl, false);
                  }}
                  title="Слушать плейлист"
                >
                  <Play size={18} color="#fff" />
                </button>
              </div>
              <div className="media-tile-title">{pl.name}</div>
              <div className="media-tile-sub">{pl.trackHashes.length} трек.</div>
            </TiltCard>
          ))}
        </div>
      )}
    </div>
  );
};
