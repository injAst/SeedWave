import React, { useRef, useState } from 'react';
import {
  UserPlus,
  Users,
  Play,
  Upload,
  Link2,
  Trash2,
  Image as ImageIcon,
  Check,
  Music2,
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
  onRequireAuth: (reason: string) => void;
  onSelectArtist: (id: string | null) => void;
  onPlayTrack: (t: SwarmTrack) => void;
  onPlayPlaylist?: (pl: Playlist) => void;
  onUploadForArtist: (artist: Artist, files: FileList | null) => void;
  onBindTrackToArtist: (hash: string, artist: Artist) => void;
  onToast: (msg: string) => void;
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
  onRequireAuth,
  onSelectArtist,
  onPlayTrack,
  onPlayPlaylist,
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

  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const songInputRef = useRef<HTMLInputElement | null>(null);

  const selected = artists.find((a) => a.id === selectedArtistId) || null;

  const getArtistTracks = (artist: Artist) =>
    tracks.filter(
      (t) =>
        t.artistId === artist.id ||
        t.artist.trim().toLowerCase() === artist.name.trim().toLowerCase()
    );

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
    onSelectArtist(null);
    onToast(`Автор «${artist.name}» удалён`);
  };

  if (selected) {
    const artistTracks = getArtistTracks(selected);
    const otherTracks = tracks.filter((t) => !artistTracks.some((x) => x.hash === t.hash));

    return (
      <div>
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

        <div className="section-header">
          <button className="btn-secondary" onClick={() => onSelectArtist(null)}>
            ← Все авторы
          </button>
          {authToken && (
            <button className="btn-secondary btn-danger" onClick={() => handleDelete(selected)}>
              <Trash2 size={14} /> Удалить автора
            </button>
          )}
        </div>

        {/* Artist Profile Banner */}
        <div className="panel-card" style={{ marginBottom: 18 }}>
          <div className="row" style={{ gap: 18, flexWrap: 'wrap' }}>
            <div
              className="artist-avatar-lg"
              style={{
                background:
                  loadCovers && selected.avatarDataUrl
                    ? `url(${selected.avatarDataUrl}) center/cover`
                    : 'var(--gradient)',
              }}
            >
              {(!loadCovers || !selected.avatarDataUrl) && (
                <span style={{ fontSize: 34, fontWeight: 800 }}>
                  {selected.name.slice(0, 1).toUpperCase()}
                </span>
              )}
            </div>
            <div style={{ flex: 1, minWidth: 220, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <span className="editorial-tag">ARTIST PROFILE • {artistTracks.length} ТРЕК.</span>
              <h2 style={{ fontSize: 28, fontWeight: 800 }}>{selected.name}</h2>
              {selected.bio && <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>{selected.bio}</p>}
              <div className="row" style={{ flexWrap: 'wrap', marginTop: 4 }}>
                {artistTracks.length > 0 && (
                  <button className="btn-primary" onClick={() => onPlayTrack(artistTracks[0])}>
                    <Play size={15} /> Слушать автора
                  </button>
                )}
                {authToken && (
                  <button className="btn-secondary" onClick={() => songInputRef.current?.click()}>
                    <Upload size={15} /> Загрузить песни автору
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Bind existing track to this artist (authenticated users only) */}
        {authToken && otherTracks.length > 0 && (
          <div className="panel-card" style={{ marginBottom: 18 }}>
            <h3><Link2 size={16} color="var(--accent)" /> Привязать существующий трек из роя</h3>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <select
                className="input"
                style={{ flex: 1, minWidth: 200 }}
                value={bindHash}
                onChange={(e) => setBindHash(e.target.value)}
              >
                <option value="">— Выбери трек —</option>
                {otherTracks.map((t) => (
                  <option key={t.hash} value={t.hash}>
                    {t.title} ({t.artist})
                  </option>
                ))}
              </select>
              <button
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

        {/* Artist Albums (grouped from artist playlists) */}
        {(() => {
          const nmLower = selected.name.trim().toLowerCase();
          const artistAlbums = playlists.filter(
            (p) =>
              (p.description || '').toLowerCase().includes(nmLower) &&
              p.trackHashes.length > 0
          );
          if (artistAlbums.length === 0) return null;
          return (
            <div style={{ marginBottom: 22 }}>
              <div className="section-header" style={{ marginBottom: 10 }}>
                <h2 style={{ fontSize: 18 }}>Альбомы ({artistAlbums.length})</h2>
              </div>
              <div className="collection-playlists-strip">
                {artistAlbums.map((alb) => {
                  const firstTr = tracks.find((tr) => tr.hash === alb.trackHashes[0]);
                  const albCov = alb.coverDataUrl || (firstTr && loadCovers ? covers[firstTr.hash] : undefined);
                  return (
                    <button
                      key={alb.id}
                      type="button"
                      className="collection-pl-card"
                      onClick={() => {
                        if (onPlayPlaylist) onPlayPlaylist(alb);
                        else if (firstTr) onPlayTrack(firstTr);
                      }}
                    >
                      <div
                        className="collection-pl-cover"
                        style={{
                          background: albCov
                            ? `url(${albCov}) center/cover`
                            : firstTr?.coverGradient || alb.coverGradient,
                        }}
                      >
                        {!albCov && <Music2 size={30} color="rgba(255,255,255,0.65)" />}
                      </div>
                      <div className="collection-pl-name">{alb.name}</div>
                      <div className="collection-pl-sub">{alb.trackHashes.length} трек.</div>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {/* Artist Tracks */}
        <div className="section-header">
          <h2 style={{ fontSize: 18 }}>Треки автора ({artistTracks.length})</h2>
        </div>

        {artistTracks.length === 0 ? (
          <div className="panel-card" style={{ color: 'var(--text-muted)', fontSize: 13 }}>
            У этого автора пока нет треков. Загрузи MP3/WAV кнопкой выше или привяжи существующий трек!
          </div>
        ) : (
          <div className="track-list">
            {artistTracks.map((t) => {
              const cUrl = loadCovers ? covers[t.hash] : undefined;
              return (
                <div key={t.hash} className="track-card" onClick={() => onPlayTrack(t)}>
                  <div
                    className="track-cover"
                    style={{ background: cUrl ? `url(${cUrl}) center/cover` : t.coverGradient }}
                  >
                    {!cUrl && <Music2 size={18} />}
                  </div>
                  <div className="track-info">
                    <div className="track-title">{t.title}</div>
                    <div className="track-meta">{t.artist} • Сидов: {t.seedsCount}</div>
                  </div>
                  <div className="track-seed-col">
                    <span className="seed-pill">Сидов: {t.seedsCount}</span>
                  </div>
                  <div className="track-actions">
                    <button className="icon-btn">
                      <Play size={15} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div>
      <input
        ref={avatarInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) {
            try {
              const url = await compressImageToDataUrl(f, 320, 0.8);
              setAvatar(url);
            } catch {
              onToast('Не удалось обработать фото');
            }
          }
          e.target.value = '';
        }}
      />

      <div className="section-header">
        <div>
          <span className="editorial-tag">04 / ARTISTS</span>
          <h2 style={{ marginTop: 4 }}>Авторы ({artists.length})</h2>
        </div>
        {authToken && (
          <button
            className="btn-primary"
            onClick={() => setCreating(!creating)}
          >
            <UserPlus size={16} /> Создать автора
          </button>
        )}
      </div>

      {authToken && creating && (
        <div className="panel-card" style={{ marginBottom: 18 }}>
          <h3>Новый автор</h3>
          <div className="grid-2">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <input
                className="input"
                placeholder="Имя или псевдоним автора"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <textarea
                className="input"
                rows={2}
                placeholder="Краткое описание / жанр"
                value={bio}
                onChange={(e) => setBio(e.target.value)}
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <select
                className="input"
                value={vibe}
                onChange={(e) => setVibe(e.target.value as Exclude<VibeId, 'all'>)}
              >
                <option value="night">🌃 Ночной драйв</option>
                <option value="energy">⚡ Энергия</option>
                <option value="chill">🌅 Чилл</option>
                <option value="focus">🧊 Фокус</option>
                <option value="rain">🌧️ Дождь</option>
              </select>
              <button className="btn-secondary" onClick={() => avatarInputRef.current?.click()}>
                <ImageIcon size={15} /> {avatar ? 'Аватарка выбрана ✓' : 'Загрузить аватарку автора'}
              </button>
              <div className="row">
                <button className="btn-primary" onClick={handleCreate}>
                  <Check size={15} /> Создать автора
                </button>
                <button className="btn-secondary" onClick={() => setCreating(false)}>
                  Отмена
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {artists.length === 0 ? (
        <div className="panel-card" style={{ color: 'var(--text-muted)', fontSize: 13 }}>
          Авторов пока нет. Создай первого автора, привяжи к нему песни — и их можно будет искать по имени!
        </div>
      ) : (
        <div className="media-grid">
          {artists.map((a) => {
            const count = getArtistTracks(a).length;
            return (
              <TiltCard
                key={a.id}
                enabled={enable3D}
                className="media-tile artist-tile"
                onClick={() => onSelectArtist(a.id)}
              >
                <div
                  className="artist-tile-avatar"
                  style={{
                    background:
                      loadCovers && a.avatarDataUrl
                        ? `url(${a.avatarDataUrl}) center/cover`
                        : 'var(--gradient)',
                  }}
                >
                  {(!loadCovers || !a.avatarDataUrl) && (
                    <span style={{ fontSize: 32, fontWeight: 800 }}>
                      {a.name.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                </div>
                <div className="media-tile-title" style={{ textAlign: 'center' }}>{a.name}</div>
                <div className="media-tile-sub" style={{ textAlign: 'center' }}>
                  <Users size={11} style={{ display: 'inline', marginRight: 4 }} />
                  {count} трек.
                </div>
              </TiltCard>
            );
          })}
        </div>
      )}
    </div>
  );
};
