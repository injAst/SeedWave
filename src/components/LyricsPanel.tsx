import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Mic2, X } from 'lucide-react';
import { SwarmTrack } from '../types';

export interface SyncedLine {
  time: number;
  text: string;
}

interface LyricsPayload {
  synced: SyncedLine[];
  plain: string | null;
}

interface LyricsPanelProps {
  track: SwarmTrack | null;
  currentTime: number;
  mode?: 'overlay' | 'tv';
  onSeek?: (sec: number) => void;
  onClose?: () => void;
}

const memLyricsCache = new Map<string, LyricsPayload>();

export const LyricsPanel: React.FC<LyricsPanelProps> = ({
  track,
  currentTime,
  mode = 'overlay',
  onSeek,
  onClose,
}) => {
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<LyricsPayload | null>(null);
  const activeLineRef = useRef<HTMLButtonElement | HTMLDivElement | null>(null);

  useEffect(() => {
    if (!track) {
      setData(null);
      return;
    }
    const key = `${track.artist}::${track.title}`;
    const cached = memLyricsCache.get(key);
    if (cached) {
      setData(cached);
      return;
    }
    let active = true;
    setLoading(true);
    setData(null);
    fetch(
      `/api/lyrics?artist=${encodeURIComponent(track.artist || '')}&title=${encodeURIComponent(track.title || '')}`
    )
      .then((r) => (r.ok ? r.json() : { synced: [], plain: null }))
      .then((res: LyricsPayload) => {
        if (!active) return;
        const clean: LyricsPayload = {
          synced: Array.isArray(res?.synced) ? res.synced : [],
          plain: res?.plain || null,
        };
        memLyricsCache.set(key, clean);
        setData(clean);
      })
      .catch(() => {
        if (active) setData({ synced: [], plain: null });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [track?.hash, track?.artist, track?.title]);

  const activeIdx = useMemo(() => {
    if (!data?.synced?.length) return -1;
    let idx = -1;
    for (let i = 0; i < data.synced.length; i++) {
      if (data.synced[i].time <= currentTime + 0.35) idx = i;
      else break;
    }
    return idx;
  }, [data, currentTime]);

  useEffect(() => {
    if (activeIdx >= 0 && activeLineRef.current) {
      activeLineRef.current.scrollIntoView({
        block: 'center',
        behavior: mode === 'tv' ? 'auto' : 'smooth',
      });
    }
  }, [activeIdx, mode]);

  if (mode === 'tv') {
    return (
      <div className="tv-lyrics-pane">
        {loading ? (
          <div className="tv-lyrics-empty">Ищем текст песни…</div>
        ) : data && data.synced.length > 0 ? (
          <div className="tv-lyrics-scroll">
            {data.synced.map((line, i) => {
              const isCur = i === activeIdx;
              const isPast = i < activeIdx;
              return (
                <div
                  key={`${i}-${line.time}`}
                  ref={isCur ? (el) => { activeLineRef.current = el; } : undefined}
                  className={`tv-lyric-line ${isCur ? 'active' : isPast ? 'past' : ''}`}
                >
                  {line.text}
                </div>
              );
            })}
          </div>
        ) : data?.plain ? (
          <div className="tv-lyrics-scroll">
            {data.plain.split(/\r?\n/).map((line, i) => (
              <div key={i} className="tv-lyric-line plain">
                {line || '\u00A0'}
              </div>
            ))}
          </div>
        ) : (
          <div className="tv-lyrics-empty">
            <Mic2 size={32} color="rgba(255,255,255,0.4)" />
            <span>Текст для этого трека не найден</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="lyrics-backdrop" onClick={onClose}>
      <div className="lyrics-modal" onClick={(e) => e.stopPropagation()}>
        <div className="lyrics-head">
          <div style={{ minWidth: 0 }}>
            <div className="lyrics-track-title">
              <Mic2 size={16} color="#ff6b2b" /> {track ? track.title : 'Текст песни'}
            </div>
            {track && <div className="lyrics-track-artist">{track.artist}</div>}
          </div>
          {onClose && (
            <button className="icon-btn" onClick={onClose} title="Закрыть">
              <X size={16} />
            </button>
          )}
        </div>

        <div className="lyrics-body">
          {!track ? (
            <div className="lyrics-empty">Включи трек, чтобы увидеть текст</div>
          ) : loading ? (
            <div className="lyrics-empty">Ищем текст песни…</div>
          ) : data && data.synced.length > 0 ? (
            <div className="lyrics-lines">
              {data.synced.map((line, i) => {
                const isCur = i === activeIdx;
                const isPast = i < activeIdx;
                return (
                  <button
                    key={`${i}-${line.time}`}
                    ref={isCur ? (el) => { activeLineRef.current = el; } : undefined}
                    className={`lyric-line-btn ${isCur ? 'active' : isPast ? 'past' : ''}`}
                    onClick={() => onSeek?.(line.time)}
                  >
                    {line.text}
                  </button>
                );
              })}
            </div>
          ) : data?.plain ? (
            <div className="lyrics-plain">{data.plain}</div>
          ) : (
            <div className="lyrics-empty">
              Текст для «{track.artist} — {track.title}» пока не найден в базе.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
