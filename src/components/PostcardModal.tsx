import React, { useEffect, useState } from 'react';
import { Play, Pause, Share2, X, Sparkles, Check } from 'lucide-react';
import { MusicalPostcard } from '../types';

interface PostcardModalProps {
  postcard: MusicalPostcard;
  isPlaying: boolean;
  currentTime: number;
  onPlaySnippet: (card: MusicalPostcard) => void;
  onTogglePlay: () => void;
  onClose: () => void;
}

const THEME_STYLES: Record<string, string> = {
  aurora: 'linear-gradient(135deg, #0f172a 0%, #312e81 45%, #701a75 100%)',
  sunset: 'linear-gradient(135deg, #431407 0%, #be123c 50%, #7c2d12 100%)',
  midnight: 'linear-gradient(135deg, #020617 0%, #1e3a8a 50%, #0f172a 100%)',
  emerald: 'linear-gradient(135deg, #022c22 0%, #0f766e 50%, #164e63 100%)',
};

function fmt(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}

export const PostcardModal: React.FC<PostcardModalProps> = ({
  postcard,
  isPlaying,
  currentTime,
  onPlaySnippet,
  onTogglePlay,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);
  const snippetLen = Math.max(1, postcard.endTime - postcard.startTime);
  const pct = Math.max(0, Math.min(100, ((currentTime - postcard.startTime) / snippetLen) * 100));

  useEffect(() => {
    onPlaySnippet(postcard);
  }, [postcard.id]);

  const handleCopy = () => {
    const url = `${window.location.origin}/?postcard=${postcard.id}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="postcard-modal"
        style={{ background: THEME_STYLES[postcard.theme] || THEME_STYLES.aurora }}
        onClick={(e) => e.stopPropagation()}
      >
        <button className="icon-btn modal-close" onClick={onClose} aria-label="Закрыть">
          <X size={20} />
        </button>

        <div className="postcard-badge">
          <Sparkles size={14} /> Музыкальная открытка • {fmt(postcard.startTime)}–{fmt(postcard.endTime)}
        </div>

        <div className="postcard-cover" style={{ background: postcard.coverGradient }}>
          <button className="postcard-play-btn" onClick={onTogglePlay}>
            {isPlaying ? <Pause size={28} /> : <Play size={28} />}
          </button>
        </div>

        <h2 className="postcard-title">{postcard.trackTitle}</h2>
        <p className="postcard-artist">{postcard.trackArtist}</p>

        {postcard.message && (
          <blockquote className="postcard-quote">«{postcard.message}»</blockquote>
        )}
        <div className="postcard-author">От: {postcard.author}</div>

        <div className="postcard-progress-wrap">
          <div className="postcard-progress-bar">
            <div className="postcard-progress-fill" style={{ width: `${pct}%` }} />
          </div>
          <div className="postcard-times">
            <span>{fmt(postcard.startTime)}</span>
            <span>{fmt(postcard.endTime)}</span>
          </div>
        </div>

        <button className="btn-primary full-width" onClick={handleCopy}>
          {copied ? <Check size={16} /> : <Share2 size={16} />}
          {copied ? 'Ссылка скопирована!' : 'Скопировать ссылку на открытку'}
        </button>
      </div>
    </div>
  );
};
