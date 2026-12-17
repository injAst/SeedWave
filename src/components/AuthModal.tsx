import React, { useCallback, useEffect, useRef, useState } from 'react';
import { X, LogIn, UserPlus, LogOut, Image as ImageIcon, Check, ShieldCheck, Eye, EyeOff, Tv, Laptop, Smartphone, Trash2, ScanLine, Camera } from 'lucide-react';

interface ActiveSessionItem {
  id: string;
  deviceName: string;
  deviceType: 'desktop' | 'mobile' | 'tv';
  ip: string;
  createdAt: number;
  lastSeenAt: number;
  isCurrent: boolean;
  isOnline: boolean;
}
import { AuthUser } from '../types';
import { compressImageToDataUrl } from '../audio/coverUtils';

interface AuthModalProps {
  user: AuthUser | null;
  token: string | null;
  qrBaseUrl?: string;
  onAuthSuccess: (user: AuthUser, token: string) => void;
  onProfileUpdated: (user: AuthUser) => void;
  onLogout: () => void;
  onClose: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  user,
  token,
  qrBaseUrl,
  onAuthSuccess,
  onProfileUpdated,
  onLogout,
  onClose,
}) => {
  const [mode, setMode] = useState<'login' | 'register' | 'tvcode'>('login');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [registrationMode, setRegistrationMode] = useState<'open' | 'invite' | 'closed'>('open');
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    if (user) return;
    fetch('/api/auth/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.registrationMode) setRegistrationMode(d.registrationMode);
      })
      .catch(() => {});
  }, [user]);
  const [tvCode, setTvCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Profile QR / 4-digit code approval panel
  const [qrPanelOpen, setQrPanelOpen] = useState(false);
  const [approveCode, setApproveCode] = useState('');
  const [approveBusy, setApproveBusy] = useState(false);
  const [approveMsg, setApproveMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [cameraScanning, setCameraScanning] = useState(false);
  const scanVideoRef = useRef<HTMLVideoElement | null>(null);
  const scanStreamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);

  const stopCameraScan = () => {
    if (scanTimerRef.current) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (scanStreamRef.current) {
      scanStreamRef.current.getTracks().forEach((tr) => tr.stop());
      scanStreamRef.current = null;
    }
    setCameraScanning(false);
  };

  useEffect(() => {
    return () => stopCameraScan();
  }, []);

  const submitApproveCode = async (rawCode: string) => {
    const clean = rawCode.replace(/\D/g, '').slice(0, 4);
    if (clean.length !== 4 || !token) return;
    setApproveBusy(true);
    setApproveMsg(null);
    try {
      const res = await fetch('/api/auth/tv-code/approve', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ code: clean }),
      });
      const data = await res.json();
      if (res.ok) {
        setApproveCode('');
        setApproveMsg({ ok: true, text: '✅ Вход на устройстве подтверждён!' });
        stopCameraScan();
      } else {
        setApproveMsg({ ok: false, text: data?.error || 'Неверный или просроченный код' });
      }
    } catch {
      setApproveMsg({ ok: false, text: 'Ошибка связи с сервером' });
    } finally {
      setApproveBusy(false);
    }
  };

  const startCameraScan = async () => {
    setApproveMsg(null);
    const BD = (window as any).BarcodeDetector;
    if (!navigator.mediaDevices?.getUserMedia || !BD) {
      setApproveMsg({
        ok: false,
        text: 'Наведи обычную камеру телефона на QR-код (вход сработает автоматически) или введи 4 цифры ниже.',
      });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      scanStreamRef.current = stream;
      setCameraScanning(true);
      setTimeout(() => {
        if (scanVideoRef.current) {
          scanVideoRef.current.srcObject = stream;
          scanVideoRef.current.play().catch(() => {});
        }
      }, 60);
      const detector = new BD({ formats: ['qr_code'] });
      scanTimerRef.current = window.setInterval(async () => {
        const video = scanVideoRef.current;
        if (!video || video.readyState < 2) return;
        try {
          const codes = await detector.detect(video);
          for (const c of codes) {
            const raw = String(c?.rawValue || '');
            const m = raw.match(/tvcode=(\d{4})/i) || raw.match(/^(\d{4})$/);
            if (m && m[1]) {
              stopCameraScan();
              setApproveCode(m[1]);
              submitApproveCode(m[1]);
              return;
            }
          }
        } catch {}
      }, 320);
    } catch {
      setApproveMsg({
        ok: false,
        text: 'Нет доступа к камере. Наведи обычную камеру телефона на QR-код или введи 4 цифры ниже.',
      });
    }
  };

  const authCallbacksRef = useRef({ onAuthSuccess, onClose });
  authCallbacksRef.current = { onAuthSuccess, onClose };

  // Request & poll 4-digit TV quick login code ONCE when mode === 'tvcode' (never regenerate on parent re-renders!)
  useEffect(() => {
    if (mode !== 'tvcode' || user) return;
    let cancelled = false;
    let pollTimer: number | null = null;

    fetch('/api/auth/tv-code', { method: 'POST' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data?.code) return;
        setTvCode(data.code);
        pollTimer = window.setInterval(async () => {
          try {
            const res = await fetch(`/api/auth/tv-code/${encodeURIComponent(data.code)}`);
            if (!res.ok) return;
            const status = await res.json();
            if (status?.approved && status.user && status.token) {
              if (pollTimer) clearInterval(pollTimer);
              authCallbacksRef.current.onAuthSuccess(status.user, status.token);
              authCallbacksRef.current.onClose();
            }
          } catch {
            // ignore transient error
          }
        }, 2000);
      })
      .catch(() => setError('Не удалось получить код входа'));

    return () => {
      cancelled = true;
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [mode, user]);

  // Profile edit state (when logged in)
  const [editName, setEditName] = useState(user?.displayName || '');
  const [editBio, setEditBio] = useState(user?.bio || '');
  const [editAvatar, setEditAvatar] = useState<string | undefined>(user?.avatarDataUrl);
  const [newPassword, setNewPassword] = useState('');
  const [savedMsg, setSavedMsg] = useState(false);
  const avatarRef = useRef<HTMLInputElement | null>(null);
  const [sessions, setSessions] = useState<ActiveSessionItem[]>([]);
  const [sessionsBusy, setSessionsBusy] = useState(false);

  const loadSessions = useCallback(async () => {
    if (!token || !user) return;
    try {
      const res = await fetch('/api/auth/sessions', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setSessions(Array.isArray(data.sessions) ? data.sessions : []);
      }
    } catch {
      // ignore
    }
  }, [token, user]);

  useEffect(() => {
    if (user && token) {
      loadSessions();
    }
  }, [user, token, loadSessions]);

  const handleRevokeSession = async (sessionId: string) => {
    if (!token) return;
    setSessionsBusy(true);
    try {
      const res = await fetch(`/api/auth/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      }
    } finally {
      setSessionsBusy(false);
    }
  };

  const handleRevokeAllOthers = async () => {
    if (!token) return;
    setSessionsBusy(true);
    try {
      const res = await fetch('/api/auth/sessions', {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setSessions((prev) => prev.filter((s) => s.isCurrent));
      }
    } finally {
      setSessionsBusy(false);
    }
  };

  const handleSubmitAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const payload =
        mode === 'login'
          ? { username: username.trim(), password: password.trim() }
          : {
              username: username.trim(),
              password: password.trim(),
              displayName: (displayName || username).trim(),
              inviteCode: inviteCode.trim() || undefined,
            };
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
                type="button"
                className={`auth-tab ${mode === 'login' ? 'active' : ''}`}
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
              >
                <LogIn size={15} /> Вход
              </button>
              <button
                type="button"
                className={`auth-tab ${mode === 'register' ? 'active' : ''}`}
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
              >
                <UserPlus size={15} /> Регистрация
              </button>
              <button
                type="button"
                className={`auth-tab ${mode === 'tvcode' ? 'active' : ''}`}
                onClick={() => {
                  setMode('tvcode');
                  setTvCode(null);
                  setError(null);
                }}
              >
                <Tv size={15} /> По коду
              </button>
            </div>

            {mode === 'tvcode' ? (
              <div style={{ textAlign: 'center', padding: '16px 8px', display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ fontSize: 13.5, color: 'var(--text-muted)' }}>
                  Наведи камеру телефона на QR-код или открой <b>Профиль → иконка скана</b> и введи эти 4 цифры:
                </div>
                <div
                  style={{
                    fontSize: 44,
                    fontWeight: 800,
                    letterSpacing: '0.28em',
                    color: 'var(--accent)',
                    padding: '14px 0',
                    borderRadius: 16,
                    background: 'rgba(255,77,26,0.1)',
                    border: '1px solid rgba(255,77,26,0.35)',
                  }}
                >
                  {tvCode || '••••'}
                </div>
                {tvCode && (
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                    <img
                      src={`https://api.qrserver.com/v1/create-qr-code/?size=168x168&margin=8&data=${encodeURIComponent(
                        `${(qrBaseUrl || window.location.origin).replace(/\/$/, '')}/?tvcode=${tvCode}`
                      )}`}
                      alt={`QR ${tvCode}`}
                      width={152}
                      height={152}
                      style={{ borderRadius: 14, background: '#fff', padding: 6 }}
                    />
                    <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      Наведи камеру телефона на QR-код
                    </span>
                  </div>
                )}
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Как только подтвердишь код — вход выполнится автоматически!
                </div>
              </div>
            ) : (
            <form className="auth-form" onSubmit={handleSubmitAuth}>
              <input
                className="input"
                autoFocus
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="Логин (латиница, от 3 символов)"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
              {mode === 'register' && registrationMode === 'closed' && (
                <div className="auth-error">
                  Регистрация новых аккаунтов сейчас закрыта администратором
                </div>
              )}
              {mode === 'register' && registrationMode === 'invite' && (
                <input
                  className="input"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="Инвайт-код от администратора (например SW-A1B2C3)"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  required
                />
              )}
              {mode === 'register' && (
                <input
                  className="input"
                  placeholder="Отображаемое имя (например, Алексей)"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              )}
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  className="input"
                  style={{ flex: 1 }}
                  type={showPassword ? 'text' : 'password'}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="Пароль (от 4 символов)"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setShowPassword((v) => !v)}
                  title={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>

              {error && <div className="auth-error">{error}</div>}

              <button
                type="submit"
                className="btn-primary full-width"
                disabled={loading || (mode === 'register' && registrationMode === 'closed')}
              >
                {loading
                  ? 'Подождите...'
                  : mode === 'login'
                  ? 'Войти в аккаунт'
                  : 'Создать аккаунт'}
              </button>
            </form>
            )}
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
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="seed-pill">
                  <ShieldCheck size={11} /> @{user.username}
                </div>
                <h2 style={{ fontSize: 21, fontWeight: 800, marginTop: 6 }}>{user.displayName}</h2>
              </div>
              <button
                type="button"
                className={`icon-btn ${qrPanelOpen ? 'active' : ''}`}
                style={{ width: 38, height: 38, flexShrink: 0 }}
                title="Вход на ТВ / другом устройстве (QR или код)"
                aria-label="Вход по QR или коду"
                onClick={() => {
                  if (qrPanelOpen) stopCameraScan();
                  setQrPanelOpen((v) => !v);
                  setApproveMsg(null);
                }}
              >
                <ScanLine size={18} />
              </button>
            </div>

            {qrPanelOpen && (
              <div
                style={{
                  marginBottom: 14,
                  padding: '12px 14px',
                  borderRadius: 14,
                  background: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700 }}>Вход по QR или коду</div>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: '5px 10px', fontSize: 12 }}
                    onClick={() => (cameraScanning ? stopCameraScan() : startCameraScan())}
                  >
                    <Camera size={14} /> {cameraScanning ? 'Стоп' : 'Скан QR'}
                  </button>
                </div>

                {cameraScanning && (
                  <video
                    ref={scanVideoRef}
                    playsInline
                    muted
                    style={{
                      width: '100%',
                      maxHeight: 200,
                      borderRadius: 12,
                      objectFit: 'cover',
                      background: '#000',
                    }}
                  />
                )}

                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    className="input"
                    style={{ flex: 1, textAlign: 'center', letterSpacing: '0.26em', fontWeight: 800, fontSize: 16 }}
                    maxLength={4}
                    placeholder="0000"
                    inputMode="numeric"
                    value={approveCode}
                    onChange={(e) => setApproveCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && approveCode.length === 4) {
                        e.preventDefault();
                        submitApproveCode(approveCode);
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ padding: '8px 16px', fontSize: 13 }}
                    disabled={approveCode.length !== 4 || approveBusy}
                    onClick={() => submitApproveCode(approveCode)}
                  >
                    Войти
                  </button>
                </div>

                {approveMsg && (
                  <div
                    style={{
                      fontSize: 12.5,
                      color: approveMsg.ok ? '#2ee6a8' : '#fca5a5',
                      fontWeight: 600,
                    }}
                  >
                    {approveMsg.text}
                  </div>
                )}
              </div>
            )}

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

              <button
                type="submit"
                className="btn-primary full-width"
                disabled={loading || (mode === 'register' && registrationMode === 'closed')}
              >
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

            {/* Active Sessions / Devices Manager */}
            <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 8, flexWrap: 'wrap' }}>
                <div style={{ fontSize: 13, fontWeight: 700 }}>
                  Вошедшие устройства ({sessions.length})
                </div>
                {sessions.filter((s) => !s.isCurrent).length > 0 && (
                  <button
                    type="button"
                    className="btn-secondary btn-danger"
                    style={{ padding: '5px 10px', fontSize: 11.5 }}
                    disabled={sessionsBusy}
                    onClick={handleRevokeAllOthers}
                  >
                    Отключить все кроме этого
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 165, overflowY: 'auto' }}>
                {sessions.map((s) => (
                  <div
                    key={s.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                      padding: '8px 10px',
                      borderRadius: 10,
                      background: s.isCurrent ? 'rgba(255,77,26,0.1)' : 'rgba(255,255,255,0.03)',
                      border: s.isCurrent ? '1px solid rgba(255,77,26,0.35)' : '1px solid var(--border)',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
                      {s.deviceType === 'tv' ? (
                        <Tv size={16} />
                      ) : s.deviceType === 'mobile' ? (
                        <Smartphone size={16} />
                      ) : (
                        <Laptop size={16} />
                      )}
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 12.5, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {s.deviceName}
                          {s.isCurrent && <span style={{ color: 'var(--accent)', marginLeft: 6, fontSize: 11 }}>(это устройство)</span>}
                        </div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {s.isOnline ? '🟢 В сети' : '⚪ Офлайн'}
                          {s.ip ? ` • ${s.ip}` : ''}
                        </div>
                      </div>
                    </div>
                    {!s.isCurrent && (
                      <button
                        type="button"
                        className="icon-btn btn-danger"
                        style={{ width: 30, height: 30, flexShrink: 0 }}
                        disabled={sessionsBusy}
                        onClick={() => handleRevokeSession(s.id)}
                        title="Отключить устройство"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
