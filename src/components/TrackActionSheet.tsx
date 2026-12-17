import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronRight,
  Download,
  Heart,
  HeartOff,
  ListEnd,
  ListMusic,
  Mic2,
  Play,
  Plus,
  Share2,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { Artist, Playlist, SwarmTrack } from '../types';

interface TrackActionSheetProps {
  track: SwarmTrack;
  coverUrl?: string;
  artist?: Artist;
  isLiked: boolean;
  isDisliked: boolean;
  isDownloaded: boolean;
  playlists: Playlist[];
  authToken: string | null;
  spaceKey: string;
  playlistContext?: Playlist | null;
  onClose: () => void;
  onToggleLike: () => void;
  onToggleDislike: () => void;
  onDownloadOffline: () => void;
  onShare: () => void;
  onPlayNext: () => void;
  onShowLyrics: () => void;
  onOpenHandoff: () => void;
  onStartWaveByTrack: () => void;
  onOpenTrackPlaylist?: (track: SwarmTrack) => void;
  onOpenArtist?: (artist: Artist) => void;
  onOpenArtistByName?: (artistName: string) => void;
  onRemoveFromPlaylist?: (pl: Playlist, trackHash: string) => void;
  onRequireAuth: (reason: string) => void;
  onToast: (msg: string) => void;
}

function formatDur(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}

export const TrackActionSheet: React.FC<TrackActionSheetProps> = ({
  track,
  coverUrl,
  artist,
  isLiked,
  isDisliked,
  isDownloaded,
  playlists,
  authToken,
  spaceKey,
  playlistContext,
  onClose,
  onToggleLike,
  onToggleDislike,
  onDownloadOffline,
  onShare,
  onPlayNext,
  onShowLyrics,
  onOpenHandoff,
  onStartWaveByTrack,
  onOpenTrackPlaylist,
  onOpenArtist,
  onOpenArtistByName,
  onRemoveFromPlaylist,
  onRequireAuth,
  onToast,
}) => {
  const [playlistPickerOpen, setPlaylistPickerOpen] = useState(false);
  const [newPlName, setNewPlName] = useState('');
  const [busyPlId, setBusyPlId] = useState<string | null>(null);
  const [dragY, setDragY] = useState(0);
  const [dragStartY, setDragStartY] = useState<number | null>(null);

  const artistAvatar = artist?.avatarDataUrl || artist?.wavePhotoUrl || coverUrl;
  const artistNames = useMemo(
    () =>
      String(track.artist || 'Неизвестный')
        .split(/,|&|feat\.|ft\./i)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 3),
    [track.artist]
  );

  const authHeaders = (): Record<string, string> => ({
    'Content-Type': 'application/json',
    ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
  });

  const handleToggleInPlaylist = async (pl: Playlist) => {
    if (!authToken) {
      onRequireAuth('Войди в аккаунт, чтобы добавлять треки в плейлисты');
      return;
    }
    setBusyPlId(pl.id);
    try {
      const exists = pl.trackHashes.includes(track.hash);
      const nextHashes = exists
        ? pl.trackHashes.filter((h) => h !== track.hash)
        : [...pl.trackHashes, track.hash];
      const res = await fetch(`/api/playlists/${encodeURIComponent(pl.id)}`, {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({ trackHashes: nextHashes }),
      });
      if (res.ok) {
        onToast(exists ? `Убрано из «${pl.name}»` : `Добавлено в «${pl.name}»`);
      } else if (res.status === 401) {
        onRequireAuth('Войди в аккаунт, чтобы редактировать плейлисты');
      }
    } finally {
      setBusyPlId(null);
    }
  };

  const handleCreateAndAdd = async () => {
    if (!authToken) {
      onRequireAuth('Войди в аккаунт, чтобы создавать плейлисты');
      return;
    }
    const name = newPlName.trim();
    if (!name) return;
    setBusyPlId('__new__');
    try {
      const res = await fetch('/api/playlists', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          space: spaceKey,
          name,
          description: '',
          coverGradient: 'linear-gradient(145deg, #ff4d1a 0%, #991b1b 55%, #12090b 100%)',
          trackHashes: [track.hash],
        }),
      });
      if (res.ok) {
        setNewPlName('');
        onToast(`Плейлист «${name}» создан и трек добавлен!`);
      }
    } finally {
      setBusyPlId(null);
    }
  };

  return (
    <div className="tas-backdrop" onClick={onClose}>
      <div
        className="tas-sheet"
        style={dragY > 0 ? { transform: `translateY(${dragY}px)`, transition: 'none' } : undefined}
        onClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => {
          if (e.touches.length === 1) setDragStartY(e.touches[0].clientY);
        }}
        onTouchMove={(e) => {
          if (dragStartY === null) return;
          const dy = e.touches[0].clientY - dragStartY;
          if (dy > 0) setDragY(dy);
        }}
        onTouchEnd={() => {
          if (dragY > 90) onClose();
          setDragY(0);
          setDragStartY(null);
        }}
      >
        <div className="tas-handle" />

        {/* Track header — click opens the track's album/playlist */}
        <div
          className="tas-header"
          style={onOpenTrackPlaylist ? { cursor: 'pointer' } : undefined}
          onClick={() => {
            if (onOpenTrackPlaylist) {
              onOpenTrackPlaylist(track);
              onClose();
            }
          }}
        >
          <div
            className="tas-cover"
            style={{ background: coverUrl ? `url(${coverUrl}) center/cover` : track.coverGradient }}
          />
          <div className="tas-meta">
            <div className="tas-title">{track.title}</div>
            <div className="tas-dur">{formatDur(track.duration)}</div>
          </div>
          {onOpenTrackPlaylist && (
            <span className="tas-chev-btn" aria-label="Открыть плейлист/альбом">
              <ChevronRight size={20} />
            </span>
          )}
        </div>

        {/* Artist chips — click opens the artist's page */}
        <div className="tas-artists-row">
          {artistNames.map((name, idx) => (
            <button
              key={name + idx}
              type="button"
              className="tas-artist-pill"
              onClick={() => {
                if (onOpenArtistByName) {
                  onOpenArtistByName(name);
                  onClose();
                } else if (artist && onOpenArtist) {
                  onOpenArtist(artist);
                  onClose();
                }
              }}
            >
              <span
                className="tas-artist-ava"
                style={{
                  background:
                    idx === 0 && artistAvatar
                      ? `url(${artistAvatar}) center/cover`
                      : 'linear-gradient(135deg, #2b2b34, #18181f)',
                }}
              />
              <span>{name}</span>
            </button>
          ))}
        </div>

        {/* My Wave by Track banner */}
        <button
          type="button"
          className="tas-wave-banner"
          onClick={() => {
            onStartWaveByTrack();
            onClose();
          }}
        >
          <span className="tas-wave-sub">Моя волна по треку</span>
          <span className="tas-wave-main">
            <Play size={15} fill="#fff" color="#fff" /> {track.title}
          </span>
        </button>

        {/* 3 round quick actions */}
        <div className="tas-quick-row">
          <button type="button" className="tas-quick-btn" onClick={onToggleLike}>
            <span className={`tas-quick-circle ${isLiked ? 'active' : ''}`}>
              <Heart
                size={22}
                fill={isLiked ? '#ff4d1a' : 'none'}
                color={isLiked ? '#ff4d1a' : '#fff'}
              />
            </span>
            <span>{isLiked ? 'Нравится' : 'Нравится'}</span>
          </button>

          <button
            type="button"
            className="tas-quick-btn"
            onClick={() => {
              onDownloadOffline();
              onClose();
            }}
          >
            <span className={`tas-quick-circle ${isDownloaded ? 'downloaded' : ''}`}>
              {isDownloaded ? <Check size={22} color="#2ee6a8" /> : <Download size={22} color="#fff" />}
            </span>
            <span>{isDownloaded ? 'Скачано' : 'Скачать'}</span>
          </button>

          <button
            type="button"
            className="tas-quick-btn"
            onClick={() => {
              onToggleDislike();
              onClose();
            }}
          >
            <span className={`tas-quick-circle ${isDisliked ? 'active' : ''}`}>
              <HeartOff size={22} fill={isDisliked ? '#ff4d6d' : 'none'} color={isDisliked ? '#ff4d6d' : '#fff'} />
            </span>
            <span>Не нравится</span>
          </button>
        </div>

        {/* Action list */}
        <div className="tas-list">
          <button
            type="button"
            className="tas-row"
            onClick={() => {
              onShare();
              onClose();
            }}
          >
            <Share2 size={20} />
            <span>Поделиться</span>
          </button>

          <button
            type="button"
            className="tas-row"
            onClick={() => setPlaylistPickerOpen((v) => !v)}
          >
            <Plus size={20} />
            <span>Добавить в плейлист</span>
            <ChevronRight
              size={17}
              style={{
                marginLeft: 'auto',
                opacity: 0.55,
                transform: playlistPickerOpen ? 'rotate(90deg)' : 'none',
                transition: 'transform 0.18s',
              }}
            />
          </button>

          {playlistPickerOpen && (
            <div className="tas-pl-picker">
              {playlists.length === 0 ? (
                <div className="tas-pl-empty">Пока нет плейлистов — создай первый ниже</div>
              ) : (
                playlists.map((pl) => {
                  const has = pl.trackHashes.includes(track.hash);
                  return (
                    <button
                      key={pl.id}
                      type="button"
                      className={`tas-pl-item ${has ? 'has' : ''}`}
                      disabled={busyPlId === pl.id}
                      onClick={() => handleToggleInPlaylist(pl)}
                    >
                      <ListMusic size={16} color={has ? '#ff4d1a' : 'rgba(255,255,255,0.65)'} />
                      <span className="tas-pl-name">{pl.name}</span>
                      <span className="tas-pl-count">{pl.trackHashes.length}</span>
                      {has ? <Check size={16} color="#ff4d1a" /> : <Plus size={15} color="rgba(255,255,255,0.5)" />}
                    </button>
                  );
                })
              )}
              <div className="tas-pl-create">
                <input
                  type="text"
                  className="input"
                  placeholder="Новый плейлист..."
                  value={newPlName}
                  onChange={(e) => setNewPlName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleCreateAndAdd();
                  }}
                />
                <button
                  type="button"
                  className="btn-primary"
                  style={{ padding: '7px 12px', fontSize: 12.5, whiteSpace: 'nowrap' }}
                  disabled={!newPlName.trim() || busyPlId === '__new__'}
                  onClick={handleCreateAndAdd}
                >
                  Создать
                </button>
              </div>
            </div>
          )}

          <button
            type="button"
            className="tas-row"
            onClick={() => {
              onPlayNext();
              onClose();
            }}
          >
            <ListEnd size={20} />
            <span>Играть следующим</span>
          </button>

          <button
            type="button"
            className="tas-row"
            onClick={() => {
              onShowLyrics();
              onClose();
            }}
          >
            <Mic2 size={20} />
            <span>Показать текст песни</span>
          </button>

          <button
            type="button"
            className="tas-row"
            onClick={() => {
              onOpenHandoff();
              onClose();
            }}
          >
            <Smartphone size={20} />
            <span>Слушать на устройстве</span>
          </button>

          {playlistContext && onRemoveFromPlaylist && (
            <button
              type="button"
              className="tas-row danger"
              onClick={() => {
                onRemoveFromPlaylist(playlistContext, track.hash);
                onClose();
              }}
            >
              <Trash2 size={20} />
              <span>Удалить из плейлиста</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
