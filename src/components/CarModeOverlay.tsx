import React from 'react';
import { Car, Heart, HeartOff, Pause, Play, SkipBack, SkipForward, X } from 'lucide-react';
import { SwarmTrack } from '../types';

interface CarModeOverlayProps {
  track: SwarmTrack | null;
  coverUrl?: string;
  isPlaying: boolean;
  isLiked: boolean;
  isDisliked?: boolean;
  canRate: boolean;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onToggleLike: () => void;
  onDislike: () => void;
  onClose: () => void;
}

export const CarModeOverlay: React.FC<CarModeOverlayProps> = ({
  track,
  coverUrl,
  isPlaying,
  isLiked,
  isDisliked = false,
  canRate,
  onTogglePlay,
  onPrev,
  onNext,
  onToggleLike,
  onDislike,
  onClose,
}) => {
  return (
    <div className="car-mode-overlay">
      <div className="car-mode-top">
        <div className="car-mode-badge">
          <Car size={18} color="#ff6b2b" />
          <span>Режим в машине</span>
        </div>
        <button className="car-mode-exit" onClick={onClose}>
          <X size={20} /> Выйти
        </button>
      </div>

      <div className="car-mode-track">
        {coverUrl && <img src={coverUrl} alt={track?.title || ''} className="car-mode-cover" />}
        <div className="car-mode-title">{track ? track.title : 'Нет активного трека'}</div>
        <div className="car-mode-artist">{track ? track.artist : 'Нажми Play, чтобы начать'}</div>
      </div>

      <div className="car-mode-controls">
        <button className="car-btn car-btn-side" onClick={onPrev} aria-label="Предыдущий трек">
          <SkipBack size={38} />
        </button>
        <button className="car-btn car-btn-play" onClick={onTogglePlay} aria-label={isPlaying ? 'Пауза' : 'Играть'}>
          {isPlaying ? <Pause size={48} fill="#fff" /> : <Play size={48} fill="#fff" style={{ marginLeft: 6 }} />}
        </button>
        <button className="car-btn car-btn-side" onClick={onNext} aria-label="Следующий трек">
          <SkipForward size={38} />
        </button>
      </div>

      {canRate && track && (
        <div className="car-mode-rate">
          <button className="car-rate-btn" onClick={onDislike}>
            <HeartOff size={28} fill={isDisliked ? '#ff4d1a' : 'none'} color={isDisliked ? '#ff4d1a' : 'currentColor'} />
            <span>{isDisliked ? 'Убрать дизлайк' : 'Не моё'}</span>
          </button>
          <button className={`car-rate-btn ${isLiked ? 'liked' : ''}`} onClick={onToggleLike}>
            <Heart size={28} fill={isLiked ? '#ff4d6d' : 'none'} />
            <span>{isLiked ? 'В любимом' : 'Нравится'}</span>
          </button>
        </div>
      )}
    </div>
  );
};
