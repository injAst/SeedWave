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
  duration?: number;
  getAudioTime?: () => number;
  mode?: 'overlay' | 'tv';
  onSeek?: (sec: number) => void;
  onClose?: () => void;
}

const memLyricsCache = new Map<string, LyricsPayload>();

function loadLyricOffset(hash?: string): number {
  if (!hash) return 0;
  try {
    const raw = localStorage.getItem('seedwave_lyric_offsets');
    const map = raw ? JSON.parse(raw) : {};
    return Number(map[hash]) || 0;
  } catch {
    return 0;
  }
}

function saveLyricOffset(hash: string, offset: number): void {
  try {
    const raw = localStorage.getItem('seedwave_lyric_offsets');
    const map = raw ? JSON.parse(raw) : {};
    map[hash] = Number(offset.toFixed(2));
    localStorage.setItem('seedwave_lyric_offsets', JSON.stringify(map));
  } catch {}
}

export const LyricsPanel: React.FC<LyricsPanelProps> = ({
  track,
  currentTime,
  duration = 0,
  getAudioTime,
  mode = 'overlay',
  onSeek,
  onClose,
}) => {
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<LyricsPayload | null>(null);
  const [preciseTime, setPreciseTime] = useState(currentTime);
  const [syncOffset, setSyncOffset] = useState(() => loadLyricOffset(track?.hash));
  const activeLineRef = useRef<HTMLButtonElement | HTMLDivElement | null>(null);

  useEffect(() => {
    setSyncOffset(loadLyricOffset(track?.hash));
  }, [track?.hash]);

  // High-precision 60ms lyric clock (reads exact hardware audio.currentTime for ±30ms sync!)
  useEffect(() => {
    if (!getAudioTime) {
      setPreciseTime(currentTime);
      return;
    }
    const id = window.setInterval(() => {
      setPreciseTime(getAudioTime());
    }, 60);
    return () => window.clearInterval(id);
  }, [getAudioTime, currentTime]);

  useEffect(() => {
    if (!track) {
      setData(null);
      return;
    }
    const dur = Math.round(duration || track.duration || 0);
    const key = `${track.artist}::${track.title}::${dur}`;
    const cached = memLyricsCache.get(key);
    if (cached) {
      setData(cached);
      return;
    }
    let active = true;
    setLoading(true);
    setData(null);
    fetch(
      `/api/lyrics?artist=${encodeURIComponent(track.artist || '')}&title=${encodeURIComponent(track.title || '')}&duration=${dur}`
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
    const t = preciseTime + syncOffset + 0.08;
    let idx = -1;
    for (let i = 0; i < data.synced.length; i++) {
      if (data.synced[i].time <= t) idx = i;
      else break;
    }
    return idx;
  }, [data, preciseTime, syncOffset]);

  const nudgeOffset = (delta: number) => {
    if (!track) return;
    setSyncOffset((prev) => {
      const next = Number((prev + delta).toFixed(2));
      saveLyricOffset(track.hash, next);
      return next;
    });
  };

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
          <div className="row" style={{ gap: 6, flexShrink: 0 }}>
            {data && data.synced.length > 0 && (
              <>
                <button className="btn-secondary" style={{ padding: '4px 8px', fontSize: 11 }} onClick={() => nudgeOffset(-0.5)} title="Текст раньше">
                  −0.5с
                </button>
                <button className="btn-secondary" style={{ padding: '4px 8px', fontSize: 11 }} onClick={() => nudgeOffset(0.5)} title="Текст позже">
                  +0.5с
                </button>
              </>
            )}
            {onClose && (
              <button className="icon-btn" onClick={onClose} title="Закрыть">
                <X size={16} />
              </button>
            )}
          </div>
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
