import React, { useRef, useState } from 'react';
import { X, LogIn, UserPlus, LogOut, Image as ImageIcon, Check, ShieldCheck } from 'lucide-react';
import { AuthUser } from '../types';
import { compressImageToDataUrl } from '../audio/coverUtils';

interface AuthModalProps {
  user: AuthUser | null;
  token: string | null;
  onAuthSuccess: (user: AuthUser, token: string) => void;
  onProfileUpdated: (user: AuthUser) => void;
  onLogout: () => void;
  onClose: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  user,
  token,
  onAuthSuccess,
  onProfileUpdated,
  onLogout,
  onClose,
}) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Profile edit state (when logged in)
  const [editName, setEditName] = useState(user?.displayName || '');
  const [editBio, setEditBio] = useState(user?.bio || '');
  const [editAvatar, setEditAvatar] = useState<string | undefined>(user?.avatarDataUrl);
  const [newPassword, setNewPassword] = useState('');
  const [savedMsg, setSavedMsg] = useState(false);
  const avatarRef = useRef<HTMLInputElement | null>(null);

  const handleSubmitAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const payload =
        mode === 'login'
          ? { username, password }
          : { username, password, displayName: displayName || username };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || 'Ошибка авторизации');
        return;
      }
      onAuthSuccess(data.user, data.token);
      onClose();
    } catch {
      setError('Не удалось связаться с сервером');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/profile', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          displayName: editName,
          bio: editBio,
          avatarDataUrl: editAvatar || '',
          ...(newPassword.trim() ? { newPassword: newPassword.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || 'Не удалось сохранить профиль');
        return;
      }
      onProfileUpdated(data.user);
      setNewPassword('');
      setSavedMsg(true);
      setTimeout(() => setSavedMsg(false), 2200);
    } catch {
      setError('Ошибка сети при сохранении');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="auth-modal-card" onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn modal-close" onClick={onClose} aria-label="Закрыть">
          <X size={18} />
        </button>

        {!user ? (
          <>
            <div className="auth-header">
              <span className="editorial-tag">SEEDWAVE ID</span>
              <h2 className="auth-title">
                {mode === 'login' ? (
                  <>
                    С возвращением в <span className="serif-italic">поток</span>
                  </>
                ) : (
                  <>
                    Создать <span className="serif-italic">аккаунт</span>
                  </>
                )}
              </h2>
              <p className="auth-sub">
                Единый аккаунт автоматически связывает ПК и телефон: Handoff, «Любимое», плейлисты и имя в комнатах.
              </p>
            </div>

            <div className="auth-tabs">
              <button
                className={`auth-tab ${mode === 'login' ? 'active' : ''}`}
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
              >
                <LogIn size={15} /> Вход
              </button>
              <button
                className={`auth-tab ${mode === 'register' ? 'active' : ''}`}
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
              >
                <UserPlus size={15} /> Регистрация
              </button>
            </div>

            <form className="auth-form" onSubmit={handleSubmitAuth}>
              <input
                className="input"
                autoFocus
                placeholder="Логин (латиница, от 3 символов)"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
              {mode === 'register' && (
                <input
                  className="input"
                  placeholder="Отображаемое имя (например, Алексей)"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              )}
              <input
                className="input"
                type="password"
                placeholder="Пароль (от 4 символов)"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />

              {error && <div className="auth-error">{error}</div>}

              <button type="submit" className="btn-primary full-width" disabled={loading}>
                {loading
                  ? 'Подождите...'
                  : mode === 'login'
                  ? 'Войти в аккаунт'
                  : 'Создать аккаунт'}
              </button>
            </form>
          </>
        ) : (
          <>
            <input
              ref={avatarRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) {
                  try {
                    const url = await compressImageToDataUrl(f, 256, 0.82);
                    setEditAvatar(url);
                  } catch {
                    setError('Не удалось загрузить аватар');
                  }
                }
                e.target.value = '';
              }}
            />

            <div className="auth-profile-top">
              <div
                className="auth-avatar-lg"
                style={{
                  background: editAvatar ? `url(${editAvatar}) center/cover` : 'var(--gradient)',
                }}
                onClick={() => avatarRef.current?.click()}
                title="Сменить аватар"
              >
                {!editAvatar && (
                  <span style={{ fontSize: 30, fontWeight: 800 }}>
                    {(editName || user.username).slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span className="cover-edit-pill">
                  <ImageIcon size={10} /> Фото
                </span>
              </div>
              <div>
                <div className="seed-pill">
                  <ShieldCheck size={11} /> @{user.username}
                </div>
                <h2 style={{ fontSize: 21, fontWeight: 800, marginTop: 6 }}>{user.displayName}</h2>
              </div>
            </div>

            <form className="auth-form" onSubmit={handleSaveProfile}>
              <input
                className="input"
                placeholder="Отображаемое имя"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
              />
              <textarea
                className="input"
                rows={2}
                placeholder="О себе / любимые жанры"
                value={editBio}
                onChange={(e) => setEditBio(e.target.value)}
              />
              <input
                className="input"
                type="password"
                placeholder="Новый пароль (оставь пустым, чтобы не менять)"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />

              {error && <div className="auth-error">{error}</div>}

              <button type="submit" className="btn-primary full-width" disabled={loading}>
                {savedMsg ? <Check size={15} /> : null}
                {savedMsg ? 'Профиль сохранён!' : loading ? 'Сохранение...' : 'Сохранить профиль'}
              </button>
              <button
                type="button"
                className="btn-secondary btn-danger full-width"
                onClick={() => {
                  onLogout();
                  onClose();
                }}
              >
                <LogOut size={15} /> Выйти из аккаунта
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
};
