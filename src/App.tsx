import React, { lazy, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Radio,
  Users,
  Smartphone,
  Monitor,
  Tv,
  Sparkles,
  HardDrive,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  Volume2,
  VolumeX,
  Upload,
  Wifi,
  Share2,
  Send,
  Plus,
  Trash2,
  ArrowRightLeft,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Copy,
  Check,
  Music2,
  Heart,
  LogOut,
  Disc3,
  ListMusic,
  UserCircle2,
  Settings,
  Search,
  Maximize2,
  Image as ImageIcon,
  Waves,
  X,
  FolderOpen,
  HeartOff,
  Lock,
  LogIn,
  Car,
  Download,
  Mic2,
  Sliders,
  Timer,
  ListPlus,
  ThumbsUp,
  Zap,
  Clock,
  ArrowUp,
  ArrowDown,
  MoreHorizontal,
  MoreVertical,
  Crown,
  FileText,
  SlidersHorizontal,
  Moon,
} from 'lucide-react';
import {
  AppSettings,
  Artist,
  AuthUser,
  DEFAULT_SETTINGS,
  DevicePlaybackState,
  EQ_PRESETS,
  FavoriteItem,
  FloatingReaction,
  LinkedDevice,
  MusicalPostcard,
  P2PTelemetry,
  Playlist,
  RepeatMode,
  RoomState,
  RoomSummary,
  SwarmTrack,
  TransferProgress,
  VibeId,
  VisualizerMode,
  WaveCharacter,
  WaveLanguage,
} from './types';
import { P2PEngine } from './p2p/p2pEngine';
import { clearCoversDB, saveCoverToDB, saveTrackToDB } from './p2p/storage';
import { compressImageToDataUrl, extractAmbientColors, hashCoverDataUrl } from './audio/coverUtils';
import { analyzeFolderBundle, CollectedFile, collectDroppedFiles, fromFileList } from './audio/folderImport';
import {
  buildDailyPlaylist,
  buildWaveQueue,
  computeTrackEnergy,
  getWaveTrackReason,
  loadWaveSignals,
  saveWaveSignals,
  WaveSignals,
} from './audio/waveEngine';
import {
  formatDurationHuman,
  ListeningStats,
  loadListeningStats,
  saveListeningStats,
} from './audio/statsStore';
import { MyWaveView } from './components/MyWaveView';
import { TiltCard } from './components/TiltCard';
import { SeedWaveLogo } from './components/SeedWaveLogo';
import { TrackActionSheet } from './components/TrackActionSheet';

// Code-split secondary views & modals (faster boot on PC, Phone & Android TV)
const PostcardModal = lazy(() => import('./components/PostcardModal').then((m) => ({ default: m.PostcardModal })));
const AudioVisualizer = lazy(() => import('./components/AudioVisualizer').then((m) => ({ default: m.AudioVisualizer })));
const LyricsPanel = lazy(() => import('./components/LyricsPanel').then((m) => ({ default: m.LyricsPanel })));
const CarModeOverlay = lazy(() => import('./components/CarModeOverlay').then((m) => ({ default: m.CarModeOverlay })));
const PlaylistsView = lazy(() => import('./components/PlaylistsView').then((m) => ({ default: m.PlaylistsView })));
const ArtistsView = lazy(() => import('./components/ArtistsView').then((m) => ({ default: m.ArtistsView })));
const PlayerWidgetModal = lazy(() => import('./components/PlayerWidgetModal').then((m) => ({ default: m.PlayerWidgetModal })));
const AuthModal = lazy(() => import('./components/AuthModal').then((m) => ({ default: m.AuthModal })));
const YearWrapModal = lazy(() => import('./components/YearWrapModal').then((m) => ({ default: m.YearWrapModal })));

type TabId =
  | 'wave'
  | 'discover'
  | 'favorites'
  | 'playlists'
  | 'artists'
  | 'people'
  | 'rooms'
  | 'handoff'
  | 'postcards'
  | 'seeds'
  | 'settings'
  | 'admin';

const VIBES: Array<{ id: VibeId; label: string; emoji: string }> = [
  { id: 'all', label: 'Все вайбы', emoji: '✨' },
  { id: 'night', label: 'Ночной драйв', emoji: '🌃' },
  { id: 'focus', label: 'Фокус', emoji: '🧊' },
  { id: 'chill', label: 'Чилл', emoji: '🌅' },
  { id: 'energy', label: 'Энергия', emoji: '⚡' },
  { id: 'rain', label: 'Дождь', emoji: '🌧️' },
];

const VIS_MODES: Array<{ id: VisualizerMode; label: string }> = [
  { id: 'aurora', label: 'Аврора' },
  { id: 'radial', label: 'Пульс' },
  { id: 'bars', label: 'Спектр' },
  { id: 'mesh', label: 'P2P Сеть' },
];

const REACTION_EMOJIS = ['🔥', '💜', '🌊', '⚡', '🎧', '✨'];

const POSTCARD_THEMES: Array<{ id: MusicalPostcard['theme']; label: string; bg: string }> = [
  { id: 'aurora', label: 'Аврора', bg: 'linear-gradient(135deg, #312e81, #701a75)' },
  { id: 'sunset', label: 'Закат', bg: 'linear-gradient(135deg, #be123c, #c2410c)' },
  { id: 'midnight', label: 'Полночь', bg: 'linear-gradient(135deg, #0f172a, #1d4ed8)' },
  { id: 'emerald', label: 'Изумруд', bg: 'linear-gradient(135deg, #065f46, #0e7490)' },
];

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function isConsumerUserAgent(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /SeedWaveTVApp|AndroidTV|Android TV|YaOS|SmartTV|BRAVIA|AFT|Android|iPhone|iPad|iPod|Mobile/i.test(
    navigator.userAgent
  );
}

function loadSettings(): AppSettings {
  const isConsumer = isConsumerUserAgent();
  const baseDefaults: AppSettings = isConsumer
    ? { ...DEFAULT_SETTINGS, ephemeralCache: true }
    : DEFAULT_SETTINGS;
  try {
    const raw = localStorage.getItem('seedwave_settings');
    if (raw) {
      const parsed = JSON.parse(raw);
      let next: AppSettings = { ...baseDefaults, ...parsed };
      let changed = false;
      if (isConsumer && !localStorage.getItem('seedwave_ephemeral_default_v1')) {
        localStorage.setItem('seedwave_ephemeral_default_v1', '1');
        next = { ...next, ephemeralCache: true };
        changed = true;
      }
      if (!localStorage.getItem('seedwave_audio_defaults_v2')) {
        localStorage.setItem('seedwave_audio_defaults_v2', '1');
        next = {
          ...next,
          normalizeVolume: true,
          crossfadeSec: (next.crossfadeSec ?? 0) > 0 ? next.crossfadeSec : 4,
        };
        changed = true;
      }
      if (changed) {
        localStorage.setItem('seedwave_settings', JSON.stringify(next));
      }
      return next;
    }
  } catch {
    // ignore
  }
  try {
    if (isConsumer) localStorage.setItem('seedwave_ephemeral_default_v1', '1');
    localStorage.setItem('seedwave_audio_defaults_v2', '1');
  } catch {
    // ignore
  }
  return baseDefaults;
}

export default function App() {
  const [tab, setTab] = useState<TabId>('wave');
  const [globalSearch, setGlobalSearch] = useState('');
  const [desktopSearchOpen, setDesktopSearchOpen] = useState(false);
  const [searchSubTab, setSearchSubTab] = useState<'popular' | 'history'>('popular');
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [collectionView, setCollectionView] = useState<'overview' | 'likes' | 'playlists' | 'artists' | 'offline' | 'dislikes'>('overview');
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [likesSearchOpen, setLikesSearchOpen] = useState(false);
  const [likesSearch, setLikesSearch] = useState('');
  const [trackActionSheet, setTrackActionSheet] = useState<{ track: SwarmTrack; playlistContext?: Playlist | null } | null>(null);
  const [downloadedHashes, setDownloadedHashes] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem('seedwave_downloaded_hashes');
      const arr = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string') : []);
    } catch {
      return new Set();
    }
  });
  const [showAllCollectionArtists, setShowAllCollectionArtists] = useState(false);
  const [tvTrackCursor, setTvTrackCursor] = useState(0);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [waveLyricsInline, setWaveLyricsInline] = useState(false);
  const [tvLyricsOpen, setTvLyricsOpen] = useState(false);
  const [carModeOpen, setCarModeOpen] = useState(false);
  const [tvCinemaIdle, setTvCinemaIdle] = useState(false);
  const [sleepEndAt, setSleepEndAt] = useState<number | null>(null);
  const [sleepRemainingMin, setSleepRemainingMin] = useState<number | null>(null);
  const [offlineProgress, setOfflineProgress] = useState<{ done: number; total: number } | null>(null);
  const [listeningStats, setListeningStats] = useState<ListeningStats>(() => loadListeningStats('guest'));
  const [playNextQueue, setPlayNextQueue] = useState<SwarmTrack[]>([]);
  const playNextQueueRef = useRef<SwarmTrack[]>([]);
  playNextQueueRef.current = playNextQueue;
  const [previewMode, setPreviewMode] = useState(false);
  const previewModeRef = useRef(false);
  previewModeRef.current = previewMode;
  const [multiArtistModalOpen, setMultiArtistModalOpen] = useState(false);
  const [multiArtistSelectedIds, setMultiArtistSelectedIds] = useState<string[]>([]);
  const [multiArtistSearch, setMultiArtistSearch] = useState('');
  const [activeMultiArtistNames, setActiveMultiArtistNames] = useState<string[]>([]);
  const [roomQueueSearch, setRoomQueueSearch] = useState('');
  const eqFiltersRef = useRef<BiquadFilterNode[]>([]);
  const compressorRef = useRef<DynamicsCompressorNode | null>(null);
  const normGainRef = useRef<GainNode | null>(null);
  const deckARef = useRef<HTMLAudioElement | null>(null);
  const deckBRef = useRef<HTMLAudioElement | null>(null);
  const xfadeRafRef = useRef<number>(0);
  const xfadeActiveRef = useRef<boolean>(false);
  const xfadeStartedHashRef = useRef<string | null>(null);
  const xfadePreparedRef = useRef<{ forHash: string; nextTrack: SwarmTrack; deck: HTMLAudioElement; ready: boolean } | null>(null);
  const lastTvTimeUpdateRef = useRef(0);
  const lastUiTimeUpdateRef = useRef(0);
  const lastReportedSecRef = useRef(-1);
  const lastReportedDurRef = useRef(0);
  const [isPageHidden, setIsPageHidden] = useState(() => typeof document !== 'undefined' && document.hidden);
  const miniSwipeRef = useRef<{ x: number; y: number; swiped: boolean }>({ x: 0, y: 0, swiped: false });
  const [miniSwipeDx, setMiniSwipeDx] = useState(0);
  const [swarmLimit, setSwarmLimit] = useState(() => (typeof window !== 'undefined' && window.innerWidth <= 900 ? 36 : 60));
  const [seedsLimit, setSeedsLimit] = useState(60);
  const [likesLimit, setLikesLimit] = useState(80);
  const [searchLimit, setSearchLimit] = useState(60);
  const tabRef = useRef<TabId>(tab);
  tabRef.current = tab;
  const desktopSearchInputRef = useRef<HTMLInputElement | null>(null);

  // Auth & Account state
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(() => localStorage.getItem('seedwave_auth_token'));
  const [authModalOpen, setAuthModalOpen] = useState(false);

  // Settings & Covers
  const [settings, setSettings] = useState<AppSettings>(loadSettings);
  const [covers, setCovers] = useState<Record<string, string>>({});
  const [ambientColors, setAmbientColors] = useState<[string, string] | null>(null);
  const islandCoverB64CacheRef = useRef<Map<string, string>>(new Map());
  const [islandCoversB64, setIslandCoversB64] = useState<{ cur: string; prev: string; next: string }>({
    cur: '',
    prev: '',
    next: '',
  });

  // Swarm, Artists, Playlists, Favorites
  const [tracks, setTracks] = useState<SwarmTrack[]>([]);
  const [artists, setArtists] = useState<Artist[]>([]);
  const [selectedArtistId, setSelectedArtistId] = useState<string | null>(null);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [favorites, setFavorites] = useState<FavoriteItem[]>([]);
  const [dislikedHashes, setDislikedHashes] = useState<string[]>([]);
  const [recentHashes, setRecentHashes] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('seedwave_listening_history:guest');
      const arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.slice(0, 40) : [];
    } catch {
      return [];
    }
  });
  const userScopeRef = useRef<string>('guest');

  // Telemetry & Transfer
  const [telemetry, setTelemetry] = useState<P2PTelemetry>({
    onlinePeers: 1,
    activeRtcPeers: 0,
    downloadBps: 0,
    uploadBps: 0,
    totalUploadedBytes: 0,
    totalDownloadedBytes: 0,
    seededCount: 0,
    wsConnected: false,
  });
  const [transfer, setTransfer] = useState<TransferProgress | null>(null);

  // Playback state
  const [currentTrack, setCurrentTrack] = useState<SwarmTrack | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(() => {
    try {
      const saved = localStorage.getItem('seedwave_volume');
      if (saved !== null) {
        const parsed = Number(saved);
        if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 1) return parsed;
      }
    } catch {}
    return typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) ? 1 : 0.85;
  });
  const [pcMoreOpen, setPcMoreOpen] = useState(false);
  const [pcVolOpen, setPcVolOpen] = useState(false);
  const [pcQueueOpen, setPcQueueOpen] = useState(false);
  const [pcSoundOpen, setPcSoundOpen] = useState(false);
  const [pcHandoffOpen, setPcHandoffOpen] = useState(false);
  const [yearWrapOpen, setYearWrapOpen] = useState(false);
  const [pcCinemaMode, setPcCinemaMode] = useState(false);
  const [sleepAtTrackEnd, setSleepAtTrackEnd] = useState(false);
  const sleepAtTrackEndRef = useRef(false);
  sleepAtTrackEndRef.current = sleepAtTrackEnd;
  const [trackCtxMenu, setTrackCtxMenu] = useState<{ x: number; y: number; track: SwarmTrack } | null>(null);
  const [cinemaClock, setCinemaClock] = useState(() =>
    new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
  );
  const [edgeBackPx, setEdgeBackPx] = useState(0);
  const tabHistoryRef = useRef<TabId[]>([]);
  const prevTabRef = useRef<TabId>('wave');
  const isPoppingTabRef = useRef(false);
  const pcBarScrubRef = useRef(false);
  const pcVolTimerRef = useRef<number | null>(null);
  const [prevVol, setPrevVol] = useState(0.85);
  const volumeRef = useRef(volume);
  volumeRef.current = volume;

  // Persist volume across restarts AND apply immediately to BOTH audio decks (never drifts on track switch!)
  useEffect(() => {
    volumeRef.current = volume;
    try {
      localStorage.setItem('seedwave_volume', String(volume));
    } catch {}
    if (xfadeActiveRef.current) return;
    const tr = currentTrackRef.current;
    const normScale =
      isConsumerDevice && settingsRef.current.normalizeVolume !== false && tr?.waveformPeaks?.length
        ? (() => {
            const avg = tr.waveformPeaks.reduce((s, v) => s + v, 0) / tr.waveformPeaks.length;
            return avg > 0.62 ? Math.max(0.74, 0.58 / avg) : 1;
          })()
        : 1;
    const targetVol = Math.max(0, Math.min(1, volume * normScale));
    if (deckARef.current) deckARef.current.volume = targetVol;
    if (deckBRef.current) deckBRef.current.volume = targetVol;
  }, [volume]);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>('off');
  const [activeQueue, setActiveQueue] = useState<SwarmTrack[] | null>(null);
  const [playerOpen, setPlayerOpen] = useState(false);

  // P2P local Seed & Download folder state (File System Access API)
  const [seedFolderState, setSeedFolderState] = useState<{
    supported: boolean;
    name: string | null;
    permission: 'granted' | 'prompt' | 'denied' | 'none';
  }>(() => ({
    supported: typeof window !== 'undefined' && typeof (window as any).showDirectoryPicker === 'function',
    name: null,
    permission: 'none',
  }));
  const [seedFolderBusy, setSeedFolderBusy] = useState(false);

  // Multi-node Mesh Cluster state
  const [clusterStatus, setClusterStatus] = useState<{
    nodeId: string;
    version?: string;
    buildHash?: string;
    autoUpdateEnabled?: boolean;
    availableUpdate?: { version: string; buildHash: string; buildTime: number; fromNode: string } | null;
    localTracksCount: number;
    onlineNodes: Array<{ url: string; hostname: string; tracksCount: number; latencyMs: number }>;
    configuredPeers: string[];
    lastSyncAt: number;
  } | null>(null);
  const loadedBuildHashRef = useRef<string | null>(null);
  const [updateAvailable, setUpdateAvailable] = useState<{
    version: string;
    buildHash: string;
    fromNode?: string;
  } | null>(null);
  const [updateDismissedHash, setUpdateDismissedHash] = useState<string | null>(null);
  const [clusterPeerInput, setClusterPeerInput] = useState('');
  const [clusterBusy, setClusterBusy] = useState(false);
  const [tsAuthKeyInput, setTsAuthKeyInput] = useState('');
  const [tsAuthKeyInfo, setTsAuthKeyInfo] = useState<{ hasKey: boolean; masked: string }>({ hasKey: false, masked: '' });

  // Admin Panel state (only for admin users)
  const [adminSubTab, setAdminSubTab] = useState<'overview' | 'users' | 'content' | 'access' | 'logs'>('overview');
  const [adminOverview, setAdminOverview] = useState<{
    stats: {
      usersCount: number;
      tracksCount: number;
      totalLibraryBytes: number;
      onlinePeers: number;
      activeRoomsCount: number;
      onlineClusterNodes: number;
      artistsCount?: number;
      coversCount?: number;
      orphanCoversCount?: number;
    };
    users: Array<
      AuthUser & {
        sessionsCount: number;
        uploadsCount?: number;
        isSuperAdmin?: boolean;
        canUpload?: boolean;
        chatMuted?: boolean;
      }
    >;
    rooms: Array<{ code: string; name: string; membersCount: number; hasPassword: boolean; isPrivate: boolean; isPlaying: boolean }>;
    artists?: Array<{ id: string; name: string; vibe: string; tracksCount: number }>;
    duplicates?: Array<{
      key: string;
      items: Array<{ hash: string; title: string; artist: string; size: number; duration: number; uploadedByName?: string | null }>;
    }>;
    config?: {
      registrationMode: 'open' | 'invite' | 'closed';
      invites: Array<{ code: string; note: string; maxUses: number; usedCount: number; createdAt: number; createdBy: string }>;
    };
    logs?: Array<{ id: string; ts: number; level: string; message: string }>;
    trackUploaders?: Record<string, { uploadedBy: string; uploadedByName: string }>;
  } | null>(null);
  const [adminBroadcastInput, setAdminBroadcastInput] = useState('');
  const [adminTrackSearch, setAdminTrackSearch] = useState('');
  const [adminUserSearch, setAdminUserSearch] = useState('');
  const [adminExpandedUserId, setAdminExpandedUserId] = useState<string | null>(null);
  const [adminResetPassUserId, setAdminResetPassUserId] = useState<string | null>(null);
  const [adminResetPassValue, setAdminResetPassValue] = useState('');
  const [adminEditTrack, setAdminEditTrack] = useState<{
    hash: string;
    title: string;
    artist: string;
    vibe: Exclude<VibeId, 'all'>;
    coverDataUrl?: string;
  } | null>(null);
  const [adminMergeSourceId, setAdminMergeSourceId] = useState('');
  const [adminMergeTargetId, setAdminMergeTargetId] = useState('');
  const [adminInviteNote, setAdminInviteNote] = useState('');
  const [adminInviteMaxUses, setAdminInviteMaxUses] = useState(1);
  const adminBackupInputRef = useRef<HTMLInputElement | null>(null);
  const [adminBusy, setAdminBusy] = useState(false);

  const loadAdminOverview = useCallback(async () => {
    if (!authToken || !authUser?.isAdmin) return;
    try {
      const res = await fetch('/api/admin/overview', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) setAdminOverview(await res.json());
    } catch {
      // ignore
    }
  }, [authToken, authUser?.isAdmin]);

  useEffect(() => {
    if (tab === 'admin' && authUser?.isAdmin) {
      loadAdminOverview();
    }
  }, [tab, authUser?.isAdmin, loadAdminOverview]);

  // Public User Profiles ("Люди") state
  const [peopleList, setPeopleList] = useState<
    Array<{
      id: string;
      username: string;
      displayName: string;
      bio: string;
      avatarDataUrl?: string;
      isAdmin?: boolean;
      createdAt: number;
      favoritesCount: number;
      playlistsCount: number;
      isOnline: boolean;
      nowPlaying: string | null;
    }>
  >([]);
  const [peopleSearch, setPeopleSearch] = useState('');
  const [peopleLoading, setPeopleLoading] = useState(false);
  const [selectedUserProfile, setSelectedUserProfile] = useState<{
    user: {
      id: string;
      username: string;
      displayName: string;
      bio: string;
      avatarDataUrl?: string;
      isAdmin?: boolean;
      createdAt: number;
      isOnline: boolean;
      nowPlaying: string | null;
    };
    favorites: FavoriteItem[];
    playlists: Playlist[];
  } | null>(null);

  const loadPeopleDirectory = useCallback(async () => {
    setPeopleLoading(true);
    try {
      const res = await fetch('/api/users');
      if (res.ok) {
        const data = await res.json();
        setPeopleList(Array.isArray(data.users) ? data.users : []);
      }
    } catch {
      // ignore
    } finally {
      setPeopleLoading(false);
    }
  }, []);

  const openUserProfile = useCallback(async (userIdOrUsername: string) => {
    setTab('people');
    setPeopleLoading(true);
    try {
      const res = await fetch(`/api/users/${encodeURIComponent(userIdOrUsername)}/profile`);
      if (res.ok) {
        const data = await res.json();
        setSelectedUserProfile(data);
      } else {
        actionsRef.current?.showToast('Не удалось загрузить профиль пользователя');
      }
    } catch {
      actionsRef.current?.showToast('Ошибка загрузки профиля');
    } finally {
      setPeopleLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'people') {
      loadPeopleDirectory();
    }
  }, [tab, loadPeopleDirectory]);

  const isTVDevice =
    typeof navigator !== 'undefined' &&
    /SeedWaveTVApp|AndroidTV|Android TV|YaOS|SmartTV|BRAVIA|AFT/i.test(navigator.userAgent);
  const isMobileDevice =
    !isTVDevice &&
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  const isConsumerDevice = isMobileDevice || isTVDevice;
  const isAndroidApk =
    typeof navigator !== 'undefined' && /SeedWaveAndroidApp|SeedWaveTVApp/i.test(navigator.userAgent);
  const [isStandaloneApp, setIsStandaloneApp] = useState(() =>
    typeof window !== 'undefined' &&
    (Boolean(/SeedWaveAndroidApp|SeedWaveTVApp/i.test(navigator.userAgent)) ||
      window.matchMedia?.('(display-mode: standalone)').matches ||
      window.matchMedia?.('(display-mode: minimal-ui)').matches ||
      window.matchMedia?.('(display-mode: window-controls-overlay)').matches ||
      Boolean((navigator as any).standalone))
  );
  const [installPromptEvent, setInstallPromptEvent] = useState<any>(null);
  const [mobileServers, setMobileServers] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('seedwave_known_servers') || '[]');
      const set = new Set<string>(Array.isArray(saved) ? saved : []);
      if (typeof window !== 'undefined') set.add(window.location.origin);
      return Array.from(set);
    } catch {
      return typeof window !== 'undefined' ? [window.location.origin] : [];
    }
  });
  const [mobileServerInput, setMobileServerInput] = useState('');
  const [pendingQrTvCode, setPendingQrTvCode] = useState(() => {
    if (typeof window === 'undefined') return '';
    const c = new URLSearchParams(window.location.search).get('tvcode') || '';
    return c.replace(/\D/g, '').slice(0, 4);
  });

  // TV-only Voice Control (Yandex Music style: "Включи мою волну", "Пауза", "Дальше", "Включи Мияги", "Лайк", etc.)
  const triggerTVVoice = useCallback(async () => {
    if (!isTVDevice) return;
    const tvBridge = (window as any).SeedWaveTV;
    if (tvBridge && typeof tvBridge.startVoiceSearch === 'function') {
      actionsRef.current?.showToast('🎙️ Включаю микрофон пульта...');
      tvBridge.startVoiceSearch();
      return;
    }
    // Fallback for TV browsers / WebView without native bridge: capture PCM via getUserMedia -> local Whisper server
    if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        const ctx = new AudioCtx();
        const src = ctx.createMediaStreamSource(stream);
        const proc = ctx.createScriptProcessor(4096, 1, 1);
        const chunks: Int16Array[] = [];
        proc.onaudioprocess = (ev) => {
          const input = ev.inputBuffer.getChannelData(0);
          const out = new Int16Array(input.length);
          for (let i = 0; i < input.length; i++) {
            const s = Math.max(-1, Math.min(1, input[i]));
            out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
          }
          chunks.push(out);
        };
        src.connect(proc);
        proc.connect(ctx.destination);
        actionsRef.current?.showToast('🎙️ Говорите команду (3.5 сек)...');

        window.setTimeout(async () => {
          try {
            proc.disconnect();
            src.disconnect();
            stream.getTracks().forEach((t) => t.stop());
            const rate = ctx.sampleRate || 16000;
            ctx.close().catch(() => {});
            const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
            const merged = new Int16Array(totalLen);
            let off = 0;
            for (const c of chunks) {
              merged.set(c, off);
              off += c.length;
            }
            actionsRef.current?.showToast('🎙️ Распознаю команду...');
            const res = await fetch('/api/voice/recognize', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/octet-stream',
                'x-sample-rate': String(rate),
              },
              body: merged.buffer,
            });
            if (res.ok) {
              const data = await res.json();
              if (data.silent || !data.text) {
                actionsRef.current?.showToast('🎙️ Голос не распознан — скажи громче');
              } else if ((window as any).__seedwaveTVVoice) {
                (window as any).__seedwaveTVVoice(data.text);
              }
            } else {
              actionsRef.current?.showToast('Ошибка распознавания речи на сервере');
            }
          } catch {
            actionsRef.current?.showToast('Не удалось отправить голос на сервер');
          }
        }, 3500);
        return;
      } catch {
        // fall through to SpeechRecognition
      }
    }
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      actionsRef.current?.showToast('Микрофон недоступен — обнови SeedWave-TV.apk');
      return;
    }
    try {
      const rec = new SR();
      rec.lang = 'ru-RU';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      actionsRef.current?.showToast('🎙️ Слушаю команду...');
      rec.onresult = (ev: any) => {
        const text = ev?.results?.[0]?.[0]?.transcript || '';
        if (text && (window as any).__seedwaveTVVoice) {
          (window as any).__seedwaveTVVoice(text);
        }
      };
      rec.onerror = () => actionsRef.current?.showToast('Не удалось распознать голос');
      rec.start();
    } catch {
      actionsRef.current?.showToast('Не удалось запустить микрофон');
    }
  }, [isTVDevice]);

  // TV Mode: enable ultra-fast GPU mode, voice commands, TV remote media keys & bulletproof D-Pad navigation
  useEffect(() => {
    if (!isTVDevice) return;
    document.body.classList.add('tv-mode');

    (window as any).__seedwaveTVKey = (action: string) => {
      if (action === 'playpause') actionsRef.current?.togglePlay();
      else if (action === 'next') actionsRef.current?.playAdjacent(1);
      else if (action === 'prev') actionsRef.current?.playAdjacent(-1);
      else if (action === 'voice') triggerTVVoice();
      else if (action === 'back') {
        setPlayerOpen(false);
        setAuthModalOpen(false);
        setActivePostcard(null);
        setTab('wave');
      }
    };

    (window as any).__seedwaveTVVoice = (rawText: string) => {
      const cmd = String(rawText || '')
        .trim()
        .toLowerCase()
        .replace(/ё/g, 'е')
        .replace(/[.,!?;:«»"'()\-–—]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!cmd) return;
      const audio = audioRef.current;

      // 1. Pause / Stop
      if (/(пауз|стоп|останов|тих|выключ.*звук|замолч|хватит)/.test(cmd)) {
        if (audio && !audio.paused) actionsRef.current?.togglePlay();
        actionsRef.current?.showToast(`🎙️ «${rawText}» → Пауза`);
        return;
      }

      // 2. Next track
      if (/(дальш|следующ|пропуст|скип|переключ|некст|вперед)/.test(cmd)) {
        actionsRef.current?.playAdjacent(1);
        actionsRef.current?.showToast(`🎙️ «${rawText}» → Следующий трек`);
        return;
      }

      // 3. Previous track
      if (/(назад|предыдущ|верн|обратн)/.test(cmd)) {
        actionsRef.current?.playAdjacent(-1);
        actionsRef.current?.showToast(`🎙️ «${rawText}» → Предыдущий трек`);
        return;
      }

      // 4. Shuffle / Repeat
      if (/(перемеш|шафл|случайн)/.test(cmd)) {
        setShuffle((s) => {
          const next = !s;
          actionsRef.current?.showToast(next ? '🎙️ Перемешивание включено' : '🎙️ Перемешивание выключено');
          return next;
        });
        return;
      }
      if (/(повтор|зацикл|репит)/.test(cmd)) {
        setRepeat((r) => {
          const next = r === 'off' ? 'one' : r === 'one' ? 'all' : 'off';
          actionsRef.current?.showToast(
            next === 'one' ? '🎙️ Повтор трека' : next === 'all' ? '🎙️ Повтор очереди' : '🎙️ Повтор выключен'
          );
          return next;
        });
        return;
      }

      // 5. Navigation to sections (check before Like/Play so "открой любимое" works cleanly)
      if (/(открой|покаж|мои).*(любим)/.test(cmd)) {
        setTab('favorites');
        actionsRef.current?.showToast('🎙️ Открываю «Любимое»');
        return;
      }
      if (/(открой|покаж|мои).*(плейлист)|^плейлисты$/.test(cmd)) {
        setTab('playlists');
        actionsRef.current?.showToast('🎙️ Открываю «Плейлисты»');
        return;
      }
      if (/(открой|покаж|перейд).*(комнат)|^комнаты$/.test(cmd)) {
        setTab('rooms');
        actionsRef.current?.showToast('🎙️ Открываю «Комнаты»');
        return;
      }
      if (/(открой|покаж|перейд).*(трек|библиотек|рой)|^(треки|рой)$/.test(cmd)) {
        setTab('discover');
        actionsRef.current?.showToast('🎙️ Открываю «Треки»');
        return;
      }
      if (/(открой|покаж|перейд).*(настройк)|^настройки$/.test(cmd)) {
        setTab('settings');
        actionsRef.current?.showToast('🎙️ Открываю «Настройки»');
        return;
      }

      // 6. Wave / Main Screen
      if (/(моя волн|мою волн|запуст.*волн|включ.*волн|волн|главн.*экран|на экран)/.test(cmd)) {
        setTab('wave');
        if (!currentTrackRef.current && tracksRef.current.length > 0) {
          actionsRef.current?.playTrack(tracksRef.current[0]);
        } else if (audio?.paused) {
          actionsRef.current?.togglePlay();
        }
        actionsRef.current?.showToast('🎙️ Включаю музыку');
        return;
      }

      // 7. Dislike (check before Like because of "не нравится")
      if (/(дизлайк|не мое|не нравит|убер|скрой)/.test(cmd)) {
        if (currentTrackRef.current) {
          engineRef.current?.addDislike(currentTrackRef.current.hash);
          actionsRef.current?.playAdjacent(1);
          actionsRef.current?.showToast('👎 Пропущено и скрыто');
        }
        return;
      }

      // 8. Like / Favorite
      if (/(в любим|лайк|нравит|добав.*любим|сохран)/.test(cmd)) {
        if (currentTrackRef.current) {
          engineRef.current?.toggleFavorite(currentTrackRef.current.hash);
          actionsRef.current?.showToast(`❤️ В любимое: ${currentTrackRef.current.title}`);
        }
        return;
      }

      // 9. Play / Resume / Start Music ("Включи музыку", "Включим музыку", "Пуск", "Продолжить", "Играй", "Старт")
      if (/^(играй|играть|продолж[а-я]*|включ[а-я]*\s+музык[а-я]*|запуст[а-я]*\s+музык[а-я]*|старт|пуск|погнали|возобнов[а-я]*)$/.test(cmd)) {
        if (!currentTrackRef.current && tracksRef.current.length > 0) {
          actionsRef.current?.playTrack(tracksRef.current[0]);
        } else if (audio?.paused) {
          actionsRef.current?.togglePlay();
        }
        actionsRef.current?.showToast(`🎙️ «${rawText}» → Играю`);
        return;
      }

      // 10. Search & play track or artist by voice ("Включи Мияги Туча" / "Поставь Костры")
      const cleaned = cmd
        .replace(/^(включи|включим|поставь|постав|найди|сыграй|воспроизведи|песня|трек)\s+/i, '')
        .replace(/^(песню|трек)\s+/i, '')
        .trim();
      const query = cleaned || cmd;
      const words = query.split(/\s+/).filter((w) => w.length >= 2);
      const list = tracksRef.current;

      let bestTrack: SwarmTrack | null = null;
      let bestScore = 0;
      for (const t of list) {
        const hay = `${t.title} ${t.artist}`.toLowerCase().replace(/ё/g, 'е');
        let score = 0;
        if (hay.includes(query)) score += 100;
        for (const w of words) {
          if (hay.includes(w)) score += 25;
        }
        if (score > bestScore) {
          bestScore = score;
          bestTrack = t;
        }
      }

      if (bestTrack && bestScore > 0) {
        actionsRef.current?.playTrack(bestTrack);
        actionsRef.current?.showToast(`🎙️ Включаю: ${bestTrack.artist} — ${bestTrack.title}`);
      } else {
        actionsRef.current?.showToast(`🎙️ Не найдено: «${rawText}»`);
      }
    };

    let mediaHold: {
      dir: 1 | -1;
      timer: number | null;
      interval: number | null;
      didSeek: boolean;
      lastSeekAt: number;
    } | null = null;

    const getMediaSkipDir = (e: KeyboardEvent): 1 | -1 | 0 => {
      if (
        e.key === 'MediaTrackNext' ||
        e.key === 'MediaFastForward' ||
        e.key === 'FastForward' ||
        e.key === 'ChannelUp' ||
        e.key === 'PageDown' ||
        e.keyCode === 228 ||
        e.keyCode === 90 ||
        e.keyCode === 87
      ) {
        return 1;
      }
      if (
        e.key === 'MediaTrackPrevious' ||
        e.key === 'MediaRewind' ||
        e.key === 'Rewind' ||
        e.key === 'ChannelDown' ||
        e.key === 'PageUp' ||
        e.keyCode === 227 ||
        e.keyCode === 89 ||
        e.keyCode === 88
      ) {
        return -1;
      }
      return 0;
    };

    const stepTvSeek = (dir: 1 | -1) => {
      const audio = audioRef.current;
      if (!audio) return;
      const dur = audio.duration || currentTrackRef.current?.duration || 0;
      const nextPos = Math.max(0, Math.min(dur > 0 ? dur - 0.5 : audio.currentTime + 5, audio.currentTime + dir * 5));
      audio.currentTime = nextPos;
      setCurrentTime(nextPos);
      if (roomRef.current) {
        engineRef.current?.syncRoom({
          currentTrackHash: currentTrackRef.current?.hash || null,
          isPlaying: !audio.paused,
          position: nextPos,
        });
      }
      actionsRef.current?.showToast(`${dir > 0 ? '⏩' : '⏪'} ${formatTime(nextPos)}`);
    };

    const clearMediaHold = () => {
      if (!mediaHold) return;
      if (mediaHold.timer) window.clearTimeout(mediaHold.timer);
      if (mediaHold.interval) window.clearInterval(mediaHold.interval);
      mediaHold = null;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'MediaPlayPause' || e.key === 'MediaPlay' || e.key === 'MediaPause' || e.key === 'MediaStop') {
        e.preventDefault();
        actionsRef.current?.togglePlay();
        return;
      }
      const skipDir = getMediaSkipDir(e);
      if (skipDir !== 0) {
        e.preventDefault();
        if (!mediaHold || mediaHold.dir !== skipDir) {
          clearMediaHold();
          mediaHold = {
            dir: skipDir,
            timer: window.setTimeout(() => {
              if (!mediaHold) return;
              mediaHold.didSeek = true;
              mediaHold.lastSeekAt = Date.now();
              stepTvSeek(skipDir);
              mediaHold.interval = window.setInterval(() => {
                if (!mediaHold) return;
                mediaHold.lastSeekAt = Date.now();
                stepTvSeek(skipDir);
              }, 220);
            }, 360),
            interval: null,
            didSeek: false,
            lastSeekAt: 0,
          };
        } else if (e.repeat) {
          if (!mediaHold.didSeek) {
            if (mediaHold.timer) {
              window.clearTimeout(mediaHold.timer);
              mediaHold.timer = null;
            }
            mediaHold.didSeek = true;
            mediaHold.lastSeekAt = Date.now();
            stepTvSeek(skipDir);
          } else if (Date.now() - mediaHold.lastSeekAt >= 180) {
            mediaHold.lastSeekAt = Date.now();
            stepTvSeek(skipDir);
          }
        }
        return;
      }

      const active = document.activeElement as HTMLElement | null;
      const isInput = Boolean(active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA'));

      if ((e.key === 'Escape' || e.key === 'GoBack' || e.key === 'BrowserBack') && !isInput) {
        e.preventDefault();
        setPlayerOpen(false);
        setAuthModalOpen(false);
        setActivePostcard(null);
        setGlobalSearch('');
        setTab('wave');
        return;
      }

      // Make Enter / OK button reliably activate track cards & tiles on TV (or toggle play if on body)
      if ((e.key === 'Enter' || e.key === ' ') && !isInput) {
        if (!active || active === document.body) {
          e.preventDefault();
          actionsRef.current?.togglePlay();
          return;
        }
        if (active.tagName !== 'BUTTON' && active.tagName !== 'A') {
          e.preventDefault();
          active.click();
          return;
        }
      }

      if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      if (isInput && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;

      // Let the dedicated virtualized TV Tracks D-Pad handler own navigation inside the TV Tracks list
      if (
        active &&
        (active.hasAttribute('data-tv-track-btn') ||
          active.hasAttribute('data-tv-like-btn') ||
          (e.key === 'ArrowDown' && active.getAttribute('data-tv-nav') === 'discover' && tabRef.current === 'discover'))
      ) {
        return;
      }

      const modals = document.querySelectorAll<HTMLElement>('.modal-backdrop');
      const scopeRoot: ParentNode = modals.length > 0 ? modals[modals.length - 1] : document;

      const focusables = Array.from(
        scopeRoot.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"]), .track-card, .swarm-tile'
        )
      ).filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 8 && r.height > 8 && r.bottom >= 0 && r.top <= window.innerHeight + 400;
      });
      if (focusables.length === 0) return;

      for (const el of focusables) {
        if (!el.hasAttribute('tabindex') && el.tagName !== 'BUTTON' && el.tagName !== 'A' && el.tagName !== 'INPUT') {
          el.setAttribute('tabindex', '0');
        }
      }

      if (!active || !focusables.includes(active)) {
        e.preventDefault();
        focusables[0].focus();
        return;
      }

      const cur = active.getBoundingClientRect();
      const cx = cur.left + cur.width / 2;
      const cy = cur.top + cur.height / 2;

      let best: HTMLElement | null = null;
      let bestScore = Infinity;

      for (const el of focusables) {
        if (el === active) continue;
        const r = el.getBoundingClientRect();
        const tx = r.left + r.width / 2;
        const ty = r.top + r.height / 2;
        const dx = tx - cx;
        const dy = ty - cy;

        if (e.key === 'ArrowRight' && dx <= 10) continue;
        if (e.key === 'ArrowLeft' && dx >= -10) continue;
        if (e.key === 'ArrowDown' && dy <= 10) continue;
        if (e.key === 'ArrowUp' && dy >= -10) continue;

        const primary = e.key === 'ArrowLeft' || e.key === 'ArrowRight' ? Math.abs(dx) : Math.abs(dy);
        const secondary = e.key === 'ArrowLeft' || e.key === 'ArrowRight' ? Math.abs(dy) : Math.abs(dx);
        const score = primary + secondary * 2.2;
        if (score < bestScore) {
          bestScore = score;
          best = el;
        }
      }

      if (best) {
        e.preventDefault();
        best.focus();
        best.scrollIntoView({ behavior: 'auto', block: 'nearest', inline: 'nearest' });
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const skipDir = getMediaSkipDir(e);
      if (skipDir === 0) return;
      e.preventDefault();
      if (mediaHold) {
        const wasSeek = mediaHold.didSeek;
        const dir = mediaHold.dir;
        clearMediaHold();
        if (!wasSeek) {
          actionsRef.current?.playAdjacent(dir);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      clearMediaHold();
      document.body.classList.remove('tv-mode');
      delete (window as any).__seedwaveTVKey;
      window.removeEventListener('keyup', onKeyUp);
      delete (window as any).__seedwaveTVVoice;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isTVDevice, triggerTVVoice]);

  // Keep TV focus alive when switching tabs
  useEffect(() => {
    if (!isTVDevice) return;
    const t = window.setTimeout(() => {
      const active = document.activeElement as HTMLElement | null;
      if (!active || active === document.body) {
        const first = document.querySelector<HTMLElement>('.main button, .sidebar .nav-item');
        first?.focus();
      }
    }, 60);
    return () => clearTimeout(t);
  }, [tab, isTVDevice]);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPromptEvent(e);
    };
    const onInstalled = () => {
      setIsStandaloneApp(true);
      setInstallPromptEvent(null);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const refreshClusterStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/cluster/status');
      if (res.ok) {
        const data = await res.json();
        setClusterStatus(data);
        if (data?.buildHash) {
          if (!loadedBuildHashRef.current) {
            loadedBuildHashRef.current = data.buildHash;
          } else if (data.buildHash !== loadedBuildHashRef.current) {
            setUpdateAvailable({
              version: String(data.version || '2.0.0'),
              buildHash: String(data.buildHash),
            });
          }
        }
        if (
          data?.availableUpdate?.buildHash &&
          data.availableUpdate.buildHash !== loadedBuildHashRef.current
        ) {
          setUpdateAvailable({
            version: String(data.availableUpdate.version || '2.0.0'),
            buildHash: String(data.availableUpdate.buildHash),
            fromNode: data.availableUpdate.fromNode ? String(data.availableUpdate.fromNode) : undefined,
          });
        }
        // Sync known online PC servers to mobile/TV failover list AND native APK SharedPreferences
        setMobileServers((prev) => {
          const next = new Set(prev);
          if (typeof window !== 'undefined' && !window.location.hostname.match(/^(localhost|127\.0\.0\.1)$/)) {
            next.add(window.location.origin);
          }
          for (const ip of data.localIps || []) {
            if (ip && (ip.startsWith('100.') || ip.startsWith('192.168.') || ip.startsWith('10.'))) {
              next.add(`http://${ip}:${data.port || 3001}`);
            }
          }
          for (const n of data.onlineNodes || []) if (n?.url && n.url.startsWith('http')) next.add(n.url);
          for (const p of data.configuredPeers || []) if (p && p.startsWith('http')) next.add(p);
          const arr = Array.from(next);
          try {
            localStorage.setItem('seedwave_known_servers', JSON.stringify(arr));
            const json = JSON.stringify(arr);
            (window as any).SeedWaveAndroid?.saveKnownServers?.(json);
            (window as any).SeedWaveTV?.saveKnownServers?.(json);
          } catch {
            // ignore
          }
          return arr;
        });
      }
    } catch {
      // ignore
    }
  }, []);

  // Sync known cluster servers once on app startup (new versions are pushed instantly via WebSocket, zero polling)
  useEffect(() => {
    refreshClusterStatus();
  }, [refreshClusterStatus]);

  useEffect(() => {
    if (tab === 'settings') {
      refreshClusterStatus();
      if (authToken && authUser?.isAdmin) {
        fetch('/api/cluster/authkey', {
          headers: { Authorization: `Bearer ${authToken}` },
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            if (d) setTsAuthKeyInfo({ hasKey: Boolean(d.hasKey), masked: String(d.masked || '') });
          })
          .catch(() => {});
      }
    }
  }, [tab, refreshClusterStatus, authToken, authUser?.isAdmin]);

  // Live automatic mid-session failover for Phone & TV: if current PC server goes offline (>6s), auto-switch to any online cluster PC!
  useEffect(() => {
    if (!isConsumerDevice || telemetry.wsConnected) return;
    const timer = window.setTimeout(async () => {
      const others = mobileServers.filter((u) => u && u !== window.location.origin && !u.includes('localhost'));
      for (const candidate of others) {
        try {
          const ctrl = new AbortController();
          const t = window.setTimeout(() => ctrl.abort(), 2000);
          const r = await fetch(`${candidate}/api/network`, { signal: ctrl.signal });
          window.clearTimeout(t);
          if (r.ok) {
            actionsRef.current?.showToast(`🔄 Сервер недоступен — переключаюсь на ${candidate.replace(/^https?:\/\//, '')}...`);
            window.setTimeout(() => {
              window.location.href = candidate;
            }, 600);
            return;
          }
        } catch {
          // try next known PC server
        }
      }
    }, 6500);
    return () => window.clearTimeout(timer);
  }, [isConsumerDevice, telemetry.wsConnected, mobileServers]);

  // My Wave state + full Back/Forward history stack (up to 200 tracks)
  const [isWaveActive, setIsWaveActive] = useState(false);
  const [waveCharacter, setWaveCharacter] = useState<WaveCharacter>('mix');
  const [waveLanguage, setWaveLanguage] = useState<WaveLanguage>(() => {
    const saved = localStorage.getItem('seedwave_wave_lang');
    return saved === 'ru' || saved === 'foreign' ? saved : 'all';
  });
  const [waveUnheardOnly, setWaveUnheardOnly] = useState(false);
  const [waveSeedTrackHash, setWaveSeedTrackHash] = useState<string | null>(null);
  const [waveSignals, setWaveSignals] = useState<WaveSignals>(() => loadWaveSignals());
  const recordWaveBehavior = useCallback((track: SwarmTrack | null, kind: 'skip' | 'complete') => {
    if (!track) return;
    setWaveSignals((prev) => {
      const nextSkipped = { ...prev.skippedTracks };
      const nextAff = { ...prev.artistAffinity };
      const nextCooldowns = { ...(prev.artistCooldownUntil || {}) };
      const artistKey = (track.artist || '').trim().toLowerCase();
      let nextLastSkipArtist = prev.lastSkipArtist;
      let nextLastSkipStreak = prev.lastSkipStreak || 0;

      if (kind === 'skip') {
        nextSkipped[track.hash] = Math.min(4, (nextSkipped[track.hash] || 0) + 1);
        if (artistKey) {
          nextAff[artistKey] = Math.max(-5, (nextAff[artistKey] || 0) - 1);
          if (prev.lastSkipArtist === artistKey) {
            nextLastSkipStreak = (prev.lastSkipStreak || 1) + 1;
            if (nextLastSkipStreak >= 2) {
              // 2 consecutive skips of the same artist -> cool down for 2 hours!
              nextCooldowns[artistKey] = Date.now() + 2 * 60 * 60 * 1000;
            }
          } else {
            nextLastSkipArtist = artistKey;
            nextLastSkipStreak = 1;
          }
        }
        if (track.artistId) nextAff[track.artistId] = Math.max(-5, (nextAff[track.artistId] || 0) - 1);
      } else {
        if (nextSkipped[track.hash]) delete nextSkipped[track.hash];
        if (artistKey) {
          nextAff[artistKey] = Math.min(10, (nextAff[artistKey] || 0) + 1.5);
          if (nextCooldowns[artistKey]) delete nextCooldowns[artistKey];
        }
        if (track.artistId) nextAff[track.artistId] = Math.min(10, (nextAff[track.artistId] || 0) + 1.5);
        nextLastSkipArtist = undefined;
        nextLastSkipStreak = 0;
      }
      const next: WaveSignals = {
        skippedTracks: nextSkipped,
        artistAffinity: nextAff,
        artistCooldownUntil: nextCooldowns,
        lastSkipArtist: nextLastSkipArtist,
        lastSkipStreak: nextLastSkipStreak,
        preferredBpm: kind === 'complete' && track.bpm ? track.bpm : prev.preferredBpm,
        preferredEnergy: kind === 'complete' ? computeTrackEnergy(track) : prev.preferredEnergy,
      };
      saveWaveSignals(next);
      return next;
    });
  }, []);
  const [waveSessionSeed, setWaveSessionSeed] = useState(() => Math.floor(Math.random() * 1_000_000));
  const [activeArtistWaveId, setActiveArtistWaveId] = useState<string | null>(null);
  const prefetchedHashRef = useRef<string | null>(null);
  const waveHistoryRef = useRef<{ stack: string[]; index: number }>(
    (() => {
      try {
        const raw = localStorage.getItem('seedwave_wave_history');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed?.stack) && typeof parsed?.index === 'number') {
            return {
              stack: parsed.stack.slice(-200),
              index: Math.min(parsed.index, Math.max(-1, parsed.stack.length - 1)),
            };
          }
        }
      } catch {
        // ignore
      }
      return { stack: [], index: -1 };
    })()
  );

  const saveWaveHistory = useCallback(() => {
    try {
      localStorage.setItem('seedwave_wave_history', JSON.stringify(waveHistoryRef.current));
    } catch {
      // ignore
    }
  }, []);

  // Rooms state
  const [room, setRoom] = useState<RoomState | null>(null);
  const [roomsList, setRoomsList] = useState<RoomSummary[]>([]);
  const [roomNameInput, setRoomNameInput] = useState('Ночной эфир');
  const [roomPasswordInput, setRoomPasswordInput] = useState('');
  const [roomOnlyHost, setRoomOnlyHost] = useState(false);
  const [roomIsPrivate, setRoomIsPrivate] = useState(false);
  const [roomMaxMembers, setRoomMaxMembers] = useState(0);
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [roomJoinPassword, setRoomJoinPassword] = useState('');
  const [roomAuthPrompt, setRoomAuthPrompt] = useState<{ code: string; name: string; message: string } | null>(null);
  const [roomSettingsOpen, setRoomSettingsOpen] = useState(false);
  const [editRoomName, setEditRoomName] = useState('');
  const [editRoomPass, setEditRoomPass] = useState('');
  const [editRoomClearPass, setEditRoomClearPass] = useState(false);
  const [editRoomOnlyHost, setEditRoomOnlyHost] = useState(false);
  const [editRoomPrivate, setEditRoomPrivate] = useState(false);
  const [editRoomMax, setEditRoomMax] = useState(0);
  const [chatInput, setChatInput] = useState('');
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);

  // Handoff state
  const [devices, setDevices] = useState<LinkedDevice[]>([]);
  const [deviceNameInput, setDeviceNameInput] = useState('');
  const [spaceKeyInput, setSpaceKeyInput] = useState('');
  const [networkInfo, setNetworkInfo] = useState<{ port: number; ips: string[] }>({ port: 3001, ips: [] });
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Postcards state
  const [postcards, setPostcards] = useState<MusicalPostcard[]>([]);
  const [activePostcard, setActivePostcard] = useState<MusicalPostcard | null>(null);
  const [pcTrackHash, setPcTrackHash] = useState('');
  const [pcStart, setPcStart] = useState(0);
  const [pcNote, setPcNote] = useState('');
  const [pcTheme, setPcTheme] = useState<MusicalPostcard['theme']>('aurora');

  // Upload & Cover picker
  const [isDragging, setIsDragging] = useState(false);
  const [uploadVibe, setUploadVibe] = useState<Exclude<VibeId, 'all'>>('chill');
  const [uploadArtistId, setUploadArtistId] = useState('');
  const [coverTargetHash, setCoverTargetHash] = useState<string | null>(null);
  const [importProgress, setImportProgress] = useState<{ done: number; total: number; label: string } | null>(null);
  const [pendingImport, setPendingImport] = useState<{
    items: CollectedFile[];
    audioCount: number;
    folderName: string;
    guessedArtist: string;
    hasCover: boolean;
  } | null>(null);
  const [importArtistMode, setImportArtistMode] = useState<'auto' | 'existing' | 'new'>('auto');
  const [importSelectedArtistId, setImportSelectedArtistId] = useState('');
  const [importArtistSearch, setImportArtistSearch] = useState('');
  const [importNewArtistName, setImportNewArtistName] = useState('');
  const [importModalBusy, setImportModalBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Refs
  const engineRef = useRef<P2PEngine | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const [analyserState, setAnalyserState] = useState<AnalyserNode | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const cfTouchStartX = useRef<number | null>(null);

  const tracksRef = useRef<SwarmTrack[]>([]);
  const currentTrackRef = useRef<SwarmTrack | null>(null);
  const roomRef = useRef<RoomState | null>(null);
  const activePostcardRef = useRef<MusicalPostcard | null>(null);
  const isWaveActiveRef = useRef(false);
  const repeatRef = useRef<RepeatMode>('off');
  const shuffleRef = useRef(false);
  const activeQueueRef = useRef<SwarmTrack[] | null>(null);
  const waveQueueRef = useRef<SwarmTrack[]>([]);
  const settingsRef = useRef<AppSettings>(settings);
  const lastSyncNonceRef = useRef<number>(0);
  const roomPostStartSyncTimerRef = useRef<number | null>(null);
  const roomScheduledPlayTimerRef = useRef<number | null>(null);
  const dislikedSetRef = useRef<Set<string>>(new Set());
  const actionsRef = useRef<{
    playTrack: typeof playTrack;
    playAdjacent: typeof playAdjacent;
    togglePlay: typeof togglePlay;
    showToast: typeof showToast;
  } | null>(null);

  useEffect(() => { tracksRef.current = tracks; }, [tracks]);
  useEffect(() => { currentTrackRef.current = currentTrack; }, [currentTrack]);
  useEffect(() => { roomRef.current = room; }, [room]);
  useEffect(() => { activePostcardRef.current = activePostcard; }, [activePostcard]);
  useEffect(() => { isWaveActiveRef.current = isWaveActive; }, [isWaveActive]);
  useEffect(() => { repeatRef.current = repeat; }, [repeat]);
  useEffect(() => { shuffleRef.current = shuffle; }, [shuffle]);
  useEffect(() => { activeQueueRef.current = activeQueue; }, [activeQueue]);
  useEffect(() => { settingsRef.current = settings; }, [settings]);

  const favoriteHashes = useMemo(() => new Set(favorites.map((f) => f.hash)), [favorites]);
  const dislikedSet = useMemo(() => new Set(dislikedHashes), [dislikedHashes]);
  useEffect(() => { dislikedSetRef.current = dislikedSet; }, [dislikedSet]);

  const waveSeedTrack = useMemo(
    () => (waveSeedTrackHash ? tracks.find((t) => t.hash === waveSeedTrackHash) || null : null),
    [tracks, waveSeedTrackHash]
  );

  const waveQueue = useMemo(
    () =>
      buildWaveQueue(
        {
          tracks,
          currentHash: currentTrack?.hash || null,
          character: waveCharacter,
          language: waveLanguage,
          unheardOnly: waveUnheardOnly,
          seedTrackHash: waveSeedTrackHash,
          playlists,
          playCounts: listeningStats.trackSeconds,
          lastPlayedAt: listeningStats.lastPlayedAt,
          favoriteHashes,
          dislikedHashes: dislikedSet,
          recentHashes,
          sessionSeed: waveSessionSeed,
          signals: waveSignals,
        },
        10
      ),
    [
      tracks,
      currentTrack?.hash,
      waveCharacter,
      waveLanguage,
      waveUnheardOnly,
      waveSeedTrackHash,
      playlists,
      listeningStats.trackSeconds,
      listeningStats.lastPlayedAt,
      favoriteHashes,
      dislikedSet,
      recentHashes,
      waveSessionSeed,
      waveSignals,
    ]
  );

  const waveTrackReason = useMemo(
    () =>
      isWaveActive
        ? getWaveTrackReason(currentTrack, {
            character: waveCharacter,
            language: waveLanguage,
            unheardOnly: waveUnheardOnly,
            seedTrack: waveSeedTrack,
            playCounts: listeningStats.trackSeconds,
            lastPlayedAt: listeningStats.lastPlayedAt,
            signals: waveSignals,
          })
        : null,
    [
      isWaveActive,
      currentTrack,
      waveCharacter,
      waveLanguage,
      waveUnheardOnly,
      waveSeedTrack,
      listeningStats.trackSeconds,
      listeningStats.lastPlayedAt,
      waveSignals,
    ]
  );

  useEffect(() => {
    localStorage.setItem('seedwave_disliked', JSON.stringify(dislikedHashes));
  }, [dislikedHashes]);

  useEffect(() => { waveQueueRef.current = waveQueue; }, [waveQueue]);

  const updateSetting = <K extends keyof AppSettings>(key: K, val: AppSettings[K]) => {
    setSettings((prev) => {
      const next = { ...prev, [key]: val };
      localStorage.setItem('seedwave_settings', JSON.stringify(next));
      return next;
    });
  };

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const requireAuth = useCallback(
    (reason: string): boolean => {
      if (!authUser || !authToken) {
        showToast(reason);
        setAuthModalOpen(true);
        return false;
      }
      return true;
    },
    [authUser, authToken, showToast]
  );

  // Cursor glow tracking on desktop when 3D animations enabled
  // Track tab navigation stack for iPhone-style back gesture & Android system Back
  useEffect(() => {
    const prev = prevTabRef.current;
    if (prev !== tab) {
      if (!isPoppingTabRef.current) {
        const stack = tabHistoryRef.current;
        if (stack[stack.length - 1] !== prev) {
          stack.push(prev);
          if (stack.length > 20) stack.shift();
        }
      }
      isPoppingTabRef.current = false;
      prevTabRef.current = tab;
    }
  }, [tab]);

  // Unified in-app Back handler (used by Android system Back gesture & iOS left-edge swipe)
  const handleAppBackRef = useRef<() => boolean>(() => false);
  handleAppBackRef.current = () => {
    if (playerOpen) {
      setPlayerOpen(false);
      return true;
    }
    if (yearWrapOpen) {
      setYearWrapOpen(false);
      return true;
    }
    if (trackActionSheet) {
      setTrackActionSheet(null);
      return true;
    }
    if (authModalOpen) {
      setAuthModalOpen(false);
      return true;
    }
    if (multiArtistModalOpen) {
      setMultiArtistModalOpen(false);
      return true;
    }
    if (carModeOpen) {
      setCarModeOpen(false);
      return true;
    }
    if (lyricsOpen) {
      setLyricsOpen(false);
      return true;
    }
    if (waveLyricsInline) {
      setWaveLyricsInline(false);
      return true;
    }
    if (desktopSearchOpen || globalSearch.trim()) {
      setDesktopSearchOpen(false);
      setGlobalSearch('');
      return true;
    }
    if (selectedUserProfile) {
      setSelectedUserProfile(null);
      return true;
    }
    if (selectedArtistId) {
      setSelectedArtistId(null);
      return true;
    }
    if (tab === 'favorites' && collectionView !== 'overview') {
      setCollectionView('overview');
      return true;
    }
    if (tab === 'people') {
      isPoppingTabRef.current = true;
      setTab('rooms');
      return true;
    }
    if (tab !== 'wave') {
      const prev = tabHistoryRef.current.pop() || 'wave';
      isPoppingTabRef.current = true;
      setTab(prev);
      return true;
    }
    return false;
  };

  useEffect(() => {
    (window as any).__seedwaveHandleBack = () => handleAppBackRef.current();
    return () => {
      delete (window as any).__seedwaveHandleBack;
    };
  }, []);

  // Browser / PWA system Back gesture interception via History API (Chrome on Android, Safari on iPhone)
  useEffect(() => {
    if (!isMobileDevice || isAndroidApk) return;
    let lastRootBackAt = 0;
    try {
      window.history.replaceState({ seedwaveRoot: true }, '');
      window.history.pushState({ seedwaveGuard: true }, '');
    } catch {
      // ignore
    }
    const onPopState = () => {
      const handled = handleAppBackRef.current();
      if (handled) {
        try {
          window.history.pushState({ seedwaveGuard: true }, '');
        } catch {
          // ignore
        }
        return;
      }
      const now = Date.now();
      if (now - lastRootBackAt < 2000) {
        return; // Allow browser to leave on second Back gesture
      }
      lastRootBackAt = now;
      actionsRef.current?.showToast('Сделай жест «Назад» ещё раз, чтобы выйти');
      try {
        window.history.pushState({ seedwaveGuard: true }, '');
      } catch {
        // ignore
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [isMobileDevice, isAndroidApk]);

  // iPhone-style left-edge swipe-right gesture to go Back inside the app (Mobile only)
  useEffect(() => {
    if (!isMobileDevice) return;
    let active = false;
    let startX = 0;
    let startY = 0;
    let lockedHorizontal = false;
    let currentDx = 0;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      // Activate from left edge (0..38px) — avoids conflicting with scrolling or mini-player swipes
      if (t.clientX > 38) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input[type="range"], .ym-mini-bar, .wave-mobile-arc-sheet')) return;
      active = true;
      lockedHorizontal = false;
      startX = t.clientX;
      startY = t.clientY;
      currentDx = 0;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!active || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - startX;
      const dy = Math.abs(t.clientY - startY);
      if (!lockedHorizontal) {
        if (dy > 18 && dy > dx) {
          active = false;
          setEdgeBackPx(0);
          return;
        }
        if (dx > 12) lockedHorizontal = true;
      }
      if (lockedHorizontal && dx > 0) {
        currentDx = Math.min(110, dx);
        setEdgeBackPx(currentDx);
      }
    };

    const onTouchEnd = () => {
      if (!active) return;
      const dx = currentDx;
      active = false;
      lockedHorizontal = false;
      currentDx = 0;
      setEdgeBackPx(0);
      if (dx >= 64) {
        handleAppBackRef.current();
      }
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [isMobileDevice]);

  // Sync audio quality to P2P engine
  useEffect(() => {
    document.documentElement.removeAttribute('data-theme-accent');
    engineRef.current?.setAudioQuality(settings.audioQuality || 'original');
  }, [settings.audioQuality]);

  // Clock ticker for TV Cinema Mode & PC Cinema Mode
  useEffect(() => {
    if (!tvCinemaIdle && !pcCinemaMode) return;
    const updateClock = () =>
      setCinemaClock(new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }));
    updateClock();
    const id = window.setInterval(updateClock, 15000);
    return () => window.clearInterval(id);
  }, [tvCinemaIdle, pcCinemaMode]);

  // Close track right-click context menu on outside click / Escape
  useEffect(() => {
    if (!trackCtxMenu) return;
    const close = () => setTrackCtxMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [trackCtxMenu]);

  // Auto-approve ?tvcode=XXXX when scanned via phone camera (and prompt login first if guest!)
  useEffect(() => {
    if (pendingQrTvCode.length !== 4) return;
    if (!authToken) {
      setAuthModalOpen(true);
      return;
    }
    const code = pendingQrTvCode;
    setPendingQrTvCode('');
    try {
      const u = new URL(window.location.href);
      u.searchParams.delete('tvcode');
      window.history.replaceState({}, '', u.pathname + u.search + u.hash);
    } catch {}
    fetch('/api/auth/tv-code/approve', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ code }),
    })
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then(({ ok, d }) => {
        if (ok) {
          showToast('📺 Вход по QR-коду подтверждён!');
        } else {
          showToast(d?.error || 'Код устарел — отсканируй QR заново');
        }
      })
      .catch(() => showToast('Не удалось подтвердить QR-код'));
  }, [pendingQrTvCode, authToken, showToast]);

  // Always scroll to top when switching tabs, collection subviews, artist profile, or search
  useEffect(() => {
    const main = document.querySelector('.main-area');
    if (main) main.scrollTop = 0;
    window.scrollTo(0, 0);
  }, [tab, collectionView, selectedArtistId, desktopSearchOpen]);

  // Isolate per-account listening history & server-synced stats (so new accounts start 100% clean!)
  useEffect(() => {
    const scope = authUser?.id || 'guest';
    userScopeRef.current = scope;
    try {
      const rawHist = localStorage.getItem(`seedwave_listening_history:${scope}`);
      const arr = rawHist ? JSON.parse(rawHist) : [];
      setRecentHashes(Array.isArray(arr) ? arr.slice(0, 40) : []);
    } catch {
      setRecentHashes([]);
    }
    waveHistoryRef.current = { stack: [], index: -1 };

    const localForScope = loadListeningStats(scope);
    setListeningStats(localForScope);

    if (!authToken || !authUser?.id) return;
    let alive = true;
    fetch('/api/stats', {
      headers: {
        Authorization: `Bearer ${authToken}`,
      },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((serverStats) => {
        if (!alive || !serverStats || typeof serverStats.totalSeconds !== 'number') return;
        setListeningStats(serverStats);
        saveListeningStats(serverStats, scope);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [authToken, authUser?.id]);

  // Floating Mini-Window Always-on-Top via Document Picture-in-Picture API (PC)
  const openFloatingMiniWindow = useCallback(async () => {
    const dpip = (window as any).documentPictureInPicture;
    if (!dpip || typeof dpip.requestWindow !== 'function') {
      showToast('Твой браузер не поддерживает плавающее окно поверх всех окон (нужен Chrome / Edge 116+)');
      return;
    }
    try {
      const pipWin: Window = await dpip.requestWindow({ width: 340, height: 118 });
      const doc = pipWin.document;
      doc.title = 'SeedWave';
      doc.body.style.cssText =
        'margin:0;background:#111115;color:#fff;font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;gap:12px;padding:12px 14px;height:100vh;box-sizing:border-box;user-select:none;overflow:hidden;';

      const renderPip = () => {
        const tr = currentTrackRef.current;
        const cov = tr && tr.hasCover ? `/api/covers/img/${encodeURIComponent(tr.hash)}` : '';
        const playing = Boolean(audioRef.current && !audioRef.current.paused);
        doc.body.innerHTML = `
          <div style="width:64px;height:64px;border-radius:12px;flex-shrink:0;background:${
            cov ? `url(${cov}) center/cover` : tr?.coverGradient || 'linear-gradient(135deg,#ff4d1a,#7f1d1d)'
          };border:1px solid rgba(255,255,255,0.14);"></div>
          <div style="min-width:0;flex:1;">
            <div style="font-size:14px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${
              (tr?.title || 'SeedWave').replace(/</g, '&lt;')
            }</div>
            <div style="font-size:12px;color:rgba(255,255,255,0.65);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-bottom:8px;">${
              (tr?.artist || 'Выбери трек').replace(/</g, '&lt;')
            }</div>
            <div style="display:flex;gap:8px;align-items:center;">
              <button id="sw-prev" style="width:30px;height:30px;border-radius:50%;border:none;background:rgba(255,255,255,0.12);color:#fff;cursor:pointer;font-size:13px;">⏮</button>
              <button id="sw-play" style="width:34px;height:34px;border-radius:50%;border:none;background:#ff4d1a;color:#fff;cursor:pointer;font-size:14px;font-weight:900;">${
                playing ? '⏸' : '▶'
              }</button>
              <button id="sw-next" style="width:30px;height:30px;border-radius:50%;border:none;background:rgba(255,255,255,0.12);color:#fff;cursor:pointer;font-size:13px;">⏭</button>
            </div>
          </div>
        `;
        doc.getElementById('sw-prev')?.addEventListener('click', () => actionsRef.current?.playAdjacent(-1));
        doc.getElementById('sw-play')?.addEventListener('click', () => actionsRef.current?.togglePlay());
        doc.getElementById('sw-next')?.addEventListener('click', () => actionsRef.current?.playAdjacent(1));
      };

      renderPip();
      const syncTimer = window.setInterval(() => {
        if (pipWin.closed) {
          window.clearInterval(syncTimer);
          return;
        }
        renderPip();
      }, 1000);
      pipWin.addEventListener('pagehide', () => window.clearInterval(syncTimer));
    } catch {
      showToast('Не удалось открыть мини-окно поверх окон');
    }
  }, [showToast]);

  // Background battery-saver mode: pause animations & UI timers when tab/app is hidden
  useEffect(() => {
    const onVis = () => setIsPageHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // One-time cleanup of legacy 34MB base64 covers from IndexedDB (covers are now served directly via immutable /api/covers/img/:hash!)
  useEffect(() => {
    if (!localStorage.getItem('seedwave_covers_v2')) {
      clearCoversDB().catch(() => {});
      localStorage.setItem('seedwave_covers_v2', '1');
    }
  }, []);

  // Map every track.hash -> direct immutable binary cover URL (0 MB base64 in React RAM, 100% browser/WebView disk cache!)
  const trackCovers = useMemo(() => {
    const map: Record<string, string> = {};
    for (const t of tracks) {
      if (!t.hasCover) continue;
      const localOverride = (t.coverHash && covers[t.coverHash]) || covers[t.hash];
      if (localOverride) {
        map[t.hash] = localOverride;
      } else {
        const key = t.coverHash || t.hash;
        map[t.hash] = `/api/covers/img/${encodeURIComponent(key)}`;
      }
    }
    return map;
  }, [tracks, covers]);

  // Dynamic ambient colors extracted from current track's cover (skipped on TV for max FPS)
  useEffect(() => {
    const coverUrl = currentTrack && settings.loadCovers ? trackCovers[currentTrack.hash] : undefined;
    if (!coverUrl || isTVDevice) {
      setAmbientColors(null);
      return;
    }
    extractAmbientColors(coverUrl).then((cols) => setAmbientColors(cols));
  }, [currentTrack?.hash, trackCovers, settings.loadCovers, isTVDevice]);

  const ensureAudioGraph = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    // On mobile phones & Android TV, NEVER route <audio> through Web Audio createMediaElementSource():
    // doing so forces Android/iOS/TV out of native hardware-offloaded Hi-Fi media output (USAGE_MEDIA / Dolby / HDMI)
    // into low-latency software-mixed PCM, degrading sound quality.
    if (isConsumerDevice) return;
    if (!audioCtxRef.current) {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new AudioCtx({ latencyHint: 'playback' });
      const deckA = deckARef.current || audio;
      const deckB = deckBRef.current;
      // 5-Band WebAudio Equalizer (60Hz, 230Hz, 910Hz, 3.6kHz, 14kHz)
      const freqs = [60, 230, 910, 3600, 14000];
      const savedGains = settingsRef.current.eqGains || [0, 0, 0, 0, 0];
      const filters = freqs.map((f, i) => {
        const bq = ctx.createBiquadFilter();
        bq.type = i === 0 ? 'lowshelf' : i === freqs.length - 1 ? 'highshelf' : 'peaking';
        bq.frequency.value = f;
        bq.Q.value = 1.05;
        bq.gain.value = Number(savedGains[i]) || 0;
        return bq;
      });
      eqFiltersRef.current = filters;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.82;

      // Connect BOTH Deck A and Deck B into the same EQ + Analyser chain for zero-cut crossfade!
      const sourceA = ctx.createMediaElementSource(deckA);
      sourceA.connect(filters[0]);
      if (deckB && deckB !== deckA) {
        const sourceB = ctx.createMediaElementSource(deckB);
        sourceB.connect(filters[0]);
      }

      let node: AudioNode = filters[0];
      for (let i = 1; i < filters.length; i++) {
        node.connect(filters[i]);
        node = filters[i];
      }

      // Loudness Normalization Mastering Compressor + Makeup Gain (evens out quiet vs loud tracks in real time!)
      const comp = ctx.createDynamicsCompressor();
      const normGain = ctx.createGain();
      const normOn = settingsRef.current.normalizeVolume !== false;
      comp.threshold.value = normOn ? -18 : 0;
      comp.knee.value = normOn ? 18 : 0;
      comp.ratio.value = normOn ? 4 : 1;
      comp.attack.value = 0.006;
      comp.release.value = 0.22;
      normGain.gain.value = normOn ? 1.18 : 1.0;
      compressorRef.current = comp;
      normGainRef.current = normGain;

      node.connect(comp);
      comp.connect(normGain);
      normGain.connect(analyser);
      analyser.connect(ctx.destination);
      audioCtxRef.current = ctx;
      setAnalyserState(analyser);
    }
    if (audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }
  }, [isMobileDevice]);

  const playTrack = useCallback(
    async (
      track: SwarmTrack,
      opts?: {
        startAt?: number;
        autoPlay?: boolean;
        fromRoomSync?: boolean;
        keepWave?: boolean;
        fromWaveHistory?: boolean;
        roomSyncTarget?: { position: number; updatedAt: number; isPlaying: boolean };
      }
    ) => {
      const engine = engineRef.current;
      const audio = audioRef.current;
      if (!engine || !audio) return;

      // Cancel any in-progress crossfade immediately when the user manually plays a new track
      if (xfadeRafRef.current) {
        window.clearInterval(xfadeRafRef.current);
        xfadeRafRef.current = 0;
      }
      xfadeActiveRef.current = false;
      xfadePreparedRef.current = null;
      xfadeStartedHashRef.current = null;
      const liveVol = volumeRef.current;
      const standby = audio === deckARef.current ? deckBRef.current : deckARef.current;
      if (standby) {
        standby.pause();
        standby.removeAttribute('src');
        standby.volume = liveVol;
      }
      // Mobile/TV gentle ReplayGain peak normalization (when WebAudio compressor is bypassed)
      const normScale =
        isConsumerDevice && settingsRef.current.normalizeVolume !== false && track.waveformPeaks?.length
          ? (() => {
              const avg = track.waveformPeaks.reduce((s, v) => s + v, 0) / track.waveformPeaks.length;
              return avg > 0.62 ? Math.max(0.74, 0.58 / avg) : 1;
            })()
          : 1;
      audio.volume = Math.max(0, Math.min(1, liveVol * normScale));

      ensureAudioGraph();
      const autoPlay = opts?.autoPlay ?? true;
      // Preview Mode: start directly at 35% (chorus/drop) for fast library exploration!
      const effectiveStartAt =
        typeof opts?.startAt === 'number'
          ? opts.startAt
          : previewModeRef.current && !roomRef.current && track.duration > 35
          ? Math.floor(track.duration * 0.35)
          : undefined;
      if (!opts?.keepWave) {
        setIsWaveActive(false);
      }

      try {
        // Coordinated multi-device launch: when >1 device is in a Room, send syncRoom first so server
        // assigns a shared +260ms start timestamp and ALL devices (including host) hit beat #1 together!
        if (roomRef.current && !opts?.fromRoomSync && autoPlay && roomRef.current.members.length > 1) {
          engine.syncRoom({
            currentTrackHash: track.hash,
            isPlaying: true,
            position: opts?.startAt ?? 0,
          });
          return;
        }

        const applyPlayback = async (url: string, isProgressive: boolean) => {
          if (roomScheduledPlayTimerRef.current) {
            window.clearTimeout(roomScheduledPlayTimerRef.current);
            roomScheduledPlayTimerRef.current = null;
          }
          setCurrentTrack(track);
          if (!opts?.fromWaveHistory) {
            setRecentHashes((prev) => {
              const next = [track.hash, ...prev.filter((h) => h !== track.hash)].slice(0, 40);
              try {
                localStorage.setItem(`seedwave_listening_history:${userScopeRef.current}`, JSON.stringify(next));
              } catch {}
              return next;
            });
            const hist = waveHistoryRef.current;
            if (hist.stack[hist.index] !== track.hash) {
              const nextStack = hist.stack.slice(0, hist.index + 1);
              nextStack.push(track.hash);
              if (nextStack.length > 200) nextStack.shift();
              waveHistoryRef.current = { stack: nextStack, index: nextStack.length - 1 };
              saveWaveHistory();
            }
          }
          prefetchedHashRef.current = null;

          if (audio.src !== url) audio.src = url;
          audio.playbackRate = 1.0;

          const roomLatencyComp = isMobileDevice ? 0.085 : isTVDevice ? 0.095 : 0.0;
          const computeRoomTargetPos = () => {
            if (!opts?.roomSyncTarget) return null;
            const elapsed = opts.roomSyncTarget.isPlaying
              ? Math.max(0, (engine.getServerNow() - opts.roomSyncTarget.updatedAt) / 1000)
              : 0;
            const exactPos = Math.max(
              0,
              opts.roomSyncTarget.position + elapsed + (opts.roomSyncTarget.isPlaying ? roomLatencyComp : 0)
            );
            return Math.min(exactPos, track.duration || exactPos);
          };

          if (!isProgressive) {
            const roomPos = computeRoomTargetPos();
            if (roomPos !== null) {
              audio.currentTime = roomPos;
            } else if (typeof effectiveStartAt === 'number') {
              audio.currentTime = Math.max(0, Math.min(effectiveStartAt, track.duration || 9999));
            } else if (currentTrackRef.current?.hash !== track.hash) {
              audio.currentTime = 0;
            }
          } else if (opts?.roomSyncTarget) {
            const seekWhenReady = () => {
              const roomPos = computeRoomTargetPos();
              if (roomPos !== null && Math.abs(audio.currentTime - roomPos) > 0.08) {
                try {
                  audio.currentTime = roomPos;
                } catch {
                  // ignore if not yet seekable
                }
              }
            };
            audio.addEventListener('loadedmetadata', seekWhenReady, { once: true });
          }

          if (autoPlay) {
            audio.muted = false;
            const leadMs = opts?.roomSyncTarget?.isPlaying
              ? opts.roomSyncTarget.updatedAt - engine.getServerNow() - roomLatencyComp * 1000
              : 0;
            const startNow = () => {
              audio
                .play()
                .then(() => {
                  setIsPlaying(true);
                  const postPlayTarget = computeRoomTargetPos();
                  if (postPlayTarget !== null && Math.abs(audio.currentTime - postPlayTarget) > 0.65) {
                    try {
                      audio.currentTime = postPlayTarget;
                    } catch {
                      // ignore
                    }
                  }
                })
                .catch(() => {});
            };

            if (leadMs > 15 && leadMs < 1500) {
              audio.pause();
              roomScheduledPlayTimerRef.current = window.setTimeout(() => {
                roomScheduledPlayTimerRef.current = null;
                startNow();
              }, Math.round(leadMs));
            } else {
              startNow();
            }
          } else {
            audio.muted = false;
            audio.pause();
            setIsPlaying(false);
          }

          if (roomRef.current && !opts?.fromRoomSync) {
            engine.syncRoom({
              currentTrackHash: track.hash,
              isPlaying: autoPlay,
              position: opts?.startAt ?? 0,
            });
            // Automatic precision sync pulse 1.1s after track start/switch so all devices lock to the exact millisecond!
            if (roomPostStartSyncTimerRef.current) {
              window.clearTimeout(roomPostStartSyncTimerRef.current);
              roomPostStartSyncTimerRef.current = null;
            }
            if (autoPlay) {
              const startedHash = track.hash;
              roomPostStartSyncTimerRef.current = window.setTimeout(() => {
                roomPostStartSyncTimerRef.current = null;
                const a = audioRef.current;
                const r = roomRef.current;
                if (
                  a &&
                  r &&
                  !a.paused &&
                  currentTrackRef.current?.hash === startedHash &&
                  r.currentTrackHash === startedHash
                ) {
                  engine.syncRoom({
                    currentTrackHash: startedHash,
                    isPlaying: true,
                    position: a.currentTime,
                  });
                }
              }, 500);
            }
          }
        };

        // Use instant HTTP Range / progressive streaming for remote tracks (never block on full 10MB download!)
        if (!engine.hasLocalTrack(track.hash) && (isConsumerDevice || !opts?.startAt)) {
          await engine.streamTrackInRoom(track, (url, isProg) => {
            applyPlayback(url, isProg);
          });
        } else {
          const url = await engine.ensureTrackPlayable(track);
          await applyPlayback(url, false);
        }
      } catch (err: any) {
        showToast(err?.message || 'Не удалось загрузить трек из P2P-роя');
      }
    },
    [ensureAudioGraph, showToast]
  );

  const togglePlay = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!currentTrackRef.current) {
      if (tracksRef.current.length > 0) await playTrack(tracksRef.current[0]);
      return;
    }
    ensureAudioGraph();
    if (audio.paused) {
      if (!audio.src || audio.error) {
        await playTrack(currentTrackRef.current, { startAt: audio.currentTime || 0, autoPlay: true });
        return;
      }
      try {
        await audio.play();
        setIsPlaying(true);
        if (roomRef.current) {
          engineRef.current?.syncRoom({
            currentTrackHash: currentTrackRef.current.hash,
            isPlaying: true,
            position: audio.currentTime,
          });
        }
      } catch {
        // Auto-recover if network switch (Wi-Fi <-> 4G) invalidated the audio buffer — never ask user to click Play twice!
        await playTrack(currentTrackRef.current, { startAt: audio.currentTime || 0, autoPlay: true });
      }
    } else {
      audio.pause();
      setIsPlaying(false);
      if (roomRef.current) {
        engineRef.current?.syncRoom({
          currentTrackHash: currentTrackRef.current.hash,
          isPlaying: false,
          position: audio.currentTime,
        });
      }
    }
  }, [ensureAudioGraph, playTrack, showToast]);

  const queuePlayNext = useCallback(
    (track: SwarmTrack) => {
      setPlayNextQueue((prev) => [track, ...prev.filter((t) => t.hash !== track.hash)]);
      showToast(`⏭ Следующим: ${track.artist} — ${track.title}`);
    },
    [showToast]
  );

  const movePlayNextItem = useCallback((idx: number, dir: -1 | 1) => {
    setPlayNextQueue((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  }, []);

  const removePlayNextItem = useCallback((idx: number) => {
    setPlayNextQueue((prev) => prev.filter((_, i) => i !== idx));
  }, []);

  const playNextWaveTrack = useCallback(() => {
    // Check user's "Play Next" queue first without breaking My Wave!
    if (playNextQueueRef.current.length > 0) {
      const [nextQueued, ...rest] = playNextQueueRef.current;
      playNextQueueRef.current = rest;
      setPlayNextQueue(rest);
      playTrack(nextQueued, { keepWave: true });
      return;
    }

    // Learn from listening behavior: early skip (<25% or <22s) cools down track & artist; >=75% rewards artist & BPM!
    const cur = currentTrackRef.current;
    const audio = audioRef.current;
    if (cur && audio && isWaveActiveRef.current) {
      const dur = audio.duration || cur.duration || 0;
      const pos = audio.currentTime || 0;
      if (dur > 10) {
        if (pos >= dur * 0.75) {
          recordWaveBehavior(cur, 'complete');
        } else if (pos > 2 && (pos < 22 || pos < dur * 0.25)) {
          recordWaveBehavior(cur, 'skip');
        }
      }
    }

    const hist = waveHistoryRef.current;
    // If user previously swiped back, walk forward through their exact history first
    while (hist.index < hist.stack.length - 1) {
      hist.index += 1;
      const hash = hist.stack[hist.index];
      const existing = tracksRef.current.find((t) => t.hash === hash && !dislikedSetRef.current.has(t.hash));
      if (existing) {
        saveWaveHistory();
        setIsWaveActive(true);
        playTrack(existing, { keepWave: true, fromWaveHistory: true });
        return;
      }
    }

    const next = waveQueueRef.current[0];
    if (next) {
      setIsWaveActive(true);
      playTrack(next, { keepWave: true });
    } else {
      const audio = audioRef.current;
      if (audio) {
        audio.pause();
        setIsPlaying(false);
      }
      showToast('Нет подходящих треков для выбранного характера волны');
    }
  }, [playTrack, saveWaveHistory, showToast]);

  const playPrevWaveTrack = useCallback(() => {
    const hist = waveHistoryRef.current;
    // Walk back through the full listening history all the way to the very first track
    let probe = hist.index - 1;
    while (probe >= 0) {
      const hash = hist.stack[probe];
      const prevTrack = tracksRef.current.find((t) => t.hash === hash);
      if (prevTrack) {
        hist.index = probe;
        saveWaveHistory();
        setIsWaveActive(true);
        playTrack(prevTrack, { keepWave: true, fromWaveHistory: true });
        return;
      }
      probe -= 1;
    }

    if (audioRef.current) {
      audioRef.current.currentTime = 0;
    }
    showToast('Это самый первый трек в твоей истории');
  }, [playTrack, saveWaveHistory, showToast]);

  const handleDislikeTrack = useCallback(
    (hash: string) => {
      if (!requireAuth('Войди в аккаунт, чтобы дизлайкать и скрывать треки')) return;
      if (dislikedHashes.includes(hash)) {
        const nextDisliked = dislikedHashes.filter((h) => h !== hash);
        setDislikedHashes(nextDisliked);
        engineRef.current?.removeDislike(hash);
        showToast('Дизлайк убран — трек снова доступен в волне');
        return;
      }
      const nextDisliked = [...dislikedHashes, hash];
      setDislikedHashes(nextDisliked);
      if (favoriteHashes.has(hash)) {
        setFavorites((prev) => prev.filter((f) => f.hash !== hash));
      }
      engineRef.current?.addDislike(hash);
      showToast('Скрыто навсегда для твоего аккаунта');
      if (isWaveActiveRef.current) {
        const remaining = buildWaveQueue(
          {
            tracks: tracksRef.current,
            currentHash: hash,
            character: waveCharacter,
            favoriteHashes,
            dislikedHashes: new Set(nextDisliked),
            recentHashes,
          },
          5
        );
        if (remaining[0]) playTrack(remaining[0], { keepWave: true });
        else {
          audioRef.current?.pause();
          setIsPlaying(false);
        }
      } else if (currentTrackRef.current?.hash === hash) {
        // Immediately stop the disliked track and advance to the next non-disliked track
        const list = activeQueueRef.current && activeQueueRef.current.length > 0 ? activeQueueRef.current : tracksRef.current;
        const dislikedLookup = new Set(nextDisliked);
        const curIdx = list.findIndex((t) => t.hash === hash);
        let nextPick: SwarmTrack | undefined;
        if (playNextQueueRef.current.length > 0) {
          const [qFirst, ...qRest] = playNextQueueRef.current;
          playNextQueueRef.current = qRest;
          setPlayNextQueue(qRest);
          nextPick = qFirst;
        } else if (list.length > 1) {
          for (let step = 1; step < list.length; step++) {
            const cand = list[(Math.max(0, curIdx) + step) % list.length];
            if (cand && cand.hash !== hash && !dislikedLookup.has(cand.hash)) {
              nextPick = cand;
              break;
            }
          }
        }
        if (nextPick) {
          playTrack(nextPick);
        } else {
          audioRef.current?.pause();
          setIsPlaying(false);
        }
      }
    },
    [dislikedHashes, favoriteHashes, playTrack, recentHashes, requireAuth, showToast, waveCharacter]
  );

  const playAdjacent = useCallback(
    (dir: 1 | -1) => {
      if (dir === 1 && roomRef.current && roomRef.current.queue.length > 0) {
        const nextHash = roomRef.current.queue.find((h) => h !== currentTrackRef.current?.hash);
        const nextRoomTrack = nextHash ? tracksRef.current.find((t) => t.hash === nextHash) : undefined;
        if (nextRoomTrack) {
          playTrack(nextRoomTrack);
          return;
        }
      }
      if (dir === 1 && playNextQueueRef.current.length > 0) {
        const [nextQueued, ...rest] = playNextQueueRef.current;
        playNextQueueRef.current = rest;
        setPlayNextQueue(rest);
        playTrack(nextQueued, { keepWave: isWaveActiveRef.current });
        return;
      }
      if (isWaveActiveRef.current) {
        if (dir === 1) {
          playNextWaveTrack();
          return;
        }
        if (dir === -1) {
          playPrevWaveTrack();
          return;
        }
      }
      const list = activeQueueRef.current && activeQueueRef.current.length > 0 ? activeQueueRef.current : tracksRef.current;
      if (list.length === 0) return;
      if (shuffleRef.current && list.length > 1) {
        const others = list.filter((t) => t.hash !== currentTrackRef.current?.hash);
        const pick = others[Math.floor(Math.random() * others.length)] || list[0];
        playTrack(pick);
        return;
      }
      const curIdx = list.findIndex((t) => t.hash === currentTrackRef.current?.hash);
      const nextIdx = curIdx < 0 ? 0 : (curIdx + dir + list.length) % list.length;
      playTrack(list[nextIdx]);
    },
    [playNextWaveTrack, playPrevWaveTrack, playTrack]
  );

  useEffect(() => {
    actionsRef.current = { playTrack, playAdjacent, togglePlay, showToast };
  }, [playTrack, playAdjacent, togglePlay, showToast]);

  // Initialize P2P Engine ONCE on mount (never tear down on state updates!)
  useEffect(() => {
    const engine = new P2PEngine({
      onSwarmUpdate: (nextTracks) => setTracks(nextTracks),
      onTelemetry: (t) => setTelemetry(t),
      onTransferProgress: (p) => setTransfer(p),
      onDevicesUpdate: (devs) => setDevices(devs),
      onArtistsUpdate: (list) => setArtists(list),
      onPlaylistsUpdate: (list) => setPlaylists(list),
      onFavoritesUpdate: (list) => setFavorites(list),
      onDislikesUpdate: (list) => setDislikedHashes(list),
      onRoomsList: (list) => setRoomsList(list),
      onRoomError: (msg) => actionsRef.current?.showToast(msg),
      onRoomAuthRequired: (info) => {
        setRoomAuthPrompt(info);
        setTab('rooms');
        actionsRef.current?.showToast(info.message);
      },
      onRoomHostReportRequest: () => {
        const audio = audioRef.current;
        const cur = currentTrackRef.current;
        if (!audio || !cur) return;
        engine.syncRoom({
          currentTrackHash: cur.hash,
          isPlaying: !audio.paused,
          position: audio.currentTime,
          force: true,
        });
      },
      onRoomReaction: (r) => {
        setReactions((prev) => [...prev.slice(-18), r]);
        window.setTimeout(() => setReactions((prev) => prev.filter((item) => item.id !== r.id)), 2700);
      },
      onRoomState: (nextRoom) => {
        setRoom(nextRoom);
        if (nextRoom) setRoomAuthPrompt(null);
        if (!nextRoom) {
          if (audioRef.current) audioRef.current.playbackRate = 1.0;
          return;
        }
        if (nextRoom.queue?.length > 0) {
          const qNext = tracksRef.current.find((t) => t.hash === nextRoom.queue[0]);
          if (qNext) engine.preloadTrackSilently(qNext);
        }
        if (!nextRoom.currentTrackHash) return;
        const targetTrack = tracksRef.current.find((t) => t.hash === nextRoom.currentTrackHash);
        const audio = audioRef.current;
        if (!targetTrack || !audio) return;

        const elapsed = nextRoom.isPlaying
          ? Math.max(0, (engine.getServerNow() - nextRoom.updatedAt) / 1000)
          : 0;
        const expectedPos = Math.max(0, nextRoom.position + elapsed);
        const isForceSync = Boolean(nextRoom.syncNonce && nextRoom.syncNonce !== lastSyncNonceRef.current);
        if (nextRoom.syncNonce) lastSyncNonceRef.current = nextRoom.syncNonce;

        if (currentTrackRef.current?.hash !== targetTrack.hash) {
          actionsRef.current?.playTrack(targetTrack, {
            autoPlay: nextRoom.isPlaying,
            fromRoomSync: true,
            roomSyncTarget: {
              position: nextRoom.position,
              updatedAt: nextRoom.updatedAt,
              isPlaying: nextRoom.isPlaying,
            },
          });
        } else {
          const drift = Math.abs(audio.currentTime - expectedPos);
          // Only hard-jump on explicit manual Sync or large >650ms gap; smaller drift glides smoothly without audio cuts!
          if (isForceSync || drift > 0.65) {
            const safeTarget = Math.min(expectedPos, targetTrack.duration || expectedPos);
            audio.playbackRate = 1.0;
            try {
              audio.currentTime = safeTarget;
              setCurrentTime(safeTarget);
            } catch {
              // ignore if media not seekable yet
            }
          }
          const roomLatencyComp = isMobileDevice ? 0.085 : isTVDevice ? 0.095 : 0.0;
          const leadMs = nextRoom.isPlaying ? nextRoom.updatedAt - engine.getServerNow() - roomLatencyComp * 1000 : 0;
          if (nextRoom.isPlaying && leadMs > 15 && leadMs < 1500) {
            audio.pause();
            audio.playbackRate = 1.0;
            try {
              audio.currentTime = Math.min(nextRoom.position, targetTrack.duration || nextRoom.position);
              setCurrentTime(audio.currentTime);
            } catch {
              // ignore
            }
            if (roomScheduledPlayTimerRef.current) {
              window.clearTimeout(roomScheduledPlayTimerRef.current);
            }
            roomScheduledPlayTimerRef.current = window.setTimeout(() => {
              roomScheduledPlayTimerRef.current = null;
              audio.play().then(() => setIsPlaying(true)).catch(() => {});
            }, Math.round(leadMs));
          } else if (nextRoom.isPlaying && audio.paused) {
            audio.play().then(() => setIsPlaying(true)).catch(() => {});
          } else if (!nextRoom.isPlaying && !audio.paused) {
            audio.pause();
            audio.playbackRate = 1.0;
            setIsPlaying(false);
          }
          if (isForceSync) {
            actionsRef.current?.showToast(`⚡ Синхронизировано (${formatTime(expectedPos)})`);
          }
        }
      },
      onHandoffReceive: (fromDevice, state) => {
        actionsRef.current?.showToast(`📲 Handoff от «${fromDevice}» — продолжаем с ${formatTime(state.position)}`);
        const target = tracksRef.current.find((t) => t.hash === state.trackHash);
        if (target) actionsRef.current?.playTrack(target, { startAt: state.position, autoPlay: true });
      },
      onHandoffRequested: (toPeerId, toDeviceName) => {
        const cur = currentTrackRef.current;
        const audio = audioRef.current;
        if (!cur || !audio) return;
        const state: DevicePlaybackState = {
          trackHash: cur.hash,
          trackTitle: cur.title,
          trackArtist: cur.artist,
          position: audio.currentTime,
          duration: audio.duration || cur.duration,
          isPlaying: true,
          updatedAt: Date.now(),
        };
        audio.pause();
        setIsPlaying(false);
        engine.transferToDevice(toPeerId, state);
        actionsRef.current?.showToast(`Воспроизведение передано на «${toDeviceName}»`);
      },
      onRemoteCmd: (cmd, value) => {
        const audio = audioRef.current;
        if (!audio) return;
        if (cmd === 'toggle') actionsRef.current?.togglePlay();
        if (cmd === 'next') actionsRef.current?.playAdjacent(1);
        if (cmd === 'prev') actionsRef.current?.playAdjacent(-1);
        if (cmd === 'seek' && typeof value === 'number') audio.currentTime = value;
      },
      onServerBuildInfo: (info) => {
        if (!info.buildHash) return;
        if (!loadedBuildHashRef.current) {
          loadedBuildHashRef.current = info.buildHash;
        } else if (info.buildHash !== loadedBuildHashRef.current) {
          setUpdateAvailable({
            version: info.version || '2.0.0',
            buildHash: info.buildHash,
          });
        }
      },
      onAppUpdated: (info) => {
        setUpdateAvailable({
          version: info.version || '2.0.0',
          buildHash: info.buildHash || 'new',
        });
        actionsRef.current?.showToast(`✨ Вышла новая версия SeedWave (${info.buildHash.slice(0, 6)})!`);
      },
      onForceLogout: (reason) => {
        localStorage.removeItem('seedwave_auth_token');
        setAuthToken(null);
        setAuthUser(null);
        setFavorites([]);
        setDislikedHashes([]);
        setPlaylists([]);
        setRoom(null);
        setTab('wave');
        actionsRef.current?.showToast(`🔒 ${reason}`);
      },
      onAdminAnnouncement: (msg) => {
        if (msg) actionsRef.current?.showToast(`📢 Админ: ${msg}`);
      },
    });

    engineRef.current = engine;
    setDeviceNameInput(engine.deviceName);
    setSpaceKeyInput(engine.accountKey);
    engine.init().then(() => {
      engine.restoreSeedFolder().then((info) => {
        setSeedFolderState({ supported: info.supported, name: info.name, permission: info.permission });
        if (info.importedCount > 0) {
          actionsRef.current?.showToast(`📂 Из папки «${info.name}» подгружено для P2P-раздачи: ${info.importedCount}`);
        }
      });
    });

    fetch('/api/network').then((r) => r.json()).then((d) => setNetworkInfo({ port: d.port || 3001, ips: d.ips || [] })).catch(() => {});
    fetch('/api/postcards').then((r) => r.json()).then((l) => Array.isArray(l) && setPostcards(l)).catch(() => {});

    // Restore authenticated session if token exists
    const savedToken = localStorage.getItem('seedwave_auth_token');
    if (savedToken) {
      fetch('/api/auth/me', { headers: { Authorization: `Bearer ${savedToken}` } })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.user) {
            const u: AuthUser = data.user;
            setAuthUser(u);
            setAuthToken(savedToken);
            const userSpace = `user:${u.id}`;
            engine.updateProfile(u.displayName, userSpace, savedToken);
            setDeviceNameInput(u.displayName);
            setSpaceKeyInput(userSpace);
          } else {
            localStorage.removeItem('seedwave_auth_token');
            setAuthToken(null);
          }
        })
        .catch(() => {});
    }

    const params = new URLSearchParams(window.location.search);
    const joinCode = params.get('room');
    if (joinCode) {
      setTab('rooms');
      engine.joinRoom(joinCode);
    }
    const postcardId = params.get('postcard');
    if (postcardId) {
      fetch(`/api/postcards/${encodeURIComponent(postcardId)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((card) => {
          if (card) {
            setActivePostcard(card);
            setTab('postcards');
          }
        })
        .catch(() => {});
    }

    return () => engine.destroy();
  }, []);

  // Fast proactive preloading: current + 2 ahead + 2 behind immediately at full speed!
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || tracks.length === 0) return;
    if (!settings.prefetchNextTrack && !settings.ephemeralCache) return;

    const targets: SwarmTrack[] = [];
    const seen = new Set<string>();
    const pushUnique = (t: SwarmTrack | undefined) => {
      if (t && !seen.has(t.hash)) {
        seen.add(t.hash);
        targets.push(t);
      }
    };

    if (room) {
      if (room.currentTrackHash) {
        pushUnique(tracks.find((t) => t.hash === room.currentTrackHash));
      }
      for (const qHash of room.queue.slice(0, 2)) {
        pushUnique(tracks.find((t) => t.hash === qHash));
      }
    }

    // 1. Current track first (instant seeking!)
    if (currentTrack) pushUnique(currentTrack);

    // 2. 2 ahead + 2 behind (matches the 2-back / 2-ahead ephemeral buffer window!)
    if (!currentTrack) {
      pushUnique(waveQueue[0] || tracks[0]);
      pushUnique(waveQueue[1]);
    } else if (isWaveActive) {
      pushUnique(waveQueue[0]);
      pushUnique(waveQueue[1]);
      const hist = waveHistoryRef.current;
      if (hist.index >= 1 && hist.stack[hist.index - 1]) {
        pushUnique(tracks.find((t) => t.hash === hist.stack[hist.index - 1]));
      }
      if (hist.index >= 2 && hist.stack[hist.index - 2]) {
        pushUnique(tracks.find((t) => t.hash === hist.stack[hist.index - 2]));
      }
    } else {
      const list = activeQueue && activeQueue.length > 0 ? activeQueue : tracks;
      const idx = list.findIndex((t) => t.hash === currentTrack.hash);
      if (idx >= 0 && list.length > 1) {
        pushUnique(list[(idx + 1) % list.length]);
        if (list.length > 2) pushUnique(list[(idx + 2) % list.length]);
        pushUnique(list[(idx - 1 + list.length) % list.length]);
        if (list.length > 2) pushUnique(list[(idx - 2 + list.length) % list.length]);
      }
    }

    // Launch immediately at full speed (current + next in parallel, then remaining 2-back/2-ahead)
    // Adaptive 4G / Wi-Fi buffer: on mobile cellular / Save-Data, preload only 1 track ahead so active track streams at 100% speed!
    const netConn = (navigator as any).connection;
    const isCellularOrSlow =
      isConsumerDevice &&
      Boolean(
        netConn &&
          (netConn.saveData ||
            netConn.type === 'cellular' ||
            netConn.effectiveType === 'slow-2g' ||
            netConn.effectiveType === '2g' ||
            netConn.effectiveType === '3g')
      );
    const effectiveTargets = isCellularOrSlow ? targets.slice(0, 1) : targets;

    // Cached-but-evicted neighbours are re-warmed from IndexedDB into the small RAM hot set (instant switching)
    for (const t of effectiveTargets) {
      if (engine.hasLocalTrack(t.hash)) engine.preloadTrackSilently(t);
    }
    const missing = effectiveTargets.filter((t) => !engine.hasLocalTrack(t.hash));
    for (const t of missing.slice(0, 2)) {
      engine.preloadTrackSilently(t);
    }
    let cancelled = false;
    if (missing.length > 2) {
      (async () => {
        for (const t of missing.slice(2)) {
          if (cancelled) break;
          if (!engine.hasLocalTrack(t.hash)) {
            try {
              await engine.ensureTrackPlayable(t, true);
            } catch {
              // ignore
            }
          }
        }
      })();
    }

    return () => {
      cancelled = true;
    };
  }, [tracks.length, currentTrack?.hash, isWaveActive, waveCharacter, activeQueue, room?.currentTrackHash, settings.prefetchNextTrack, settings.ephemeralCache]);

  // Ephemeral sliding-window pruning: ONLY runs when currentTrack changes or setting is toggled (never on swarm_update!)
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !settings.ephemeralCache) return;

    const keepHashes = new Set<string>();
    const cur = currentTrackRef.current;
    if (cur) keepHashes.add(cur.hash);
    if (roomRef.current?.currentTrackHash) keepHashes.add(roomRef.current.currentTrackHash);

    if (isWaveActiveRef.current) {
      const hist = waveHistoryRef.current;
      if (hist.index >= 1 && hist.stack[hist.index - 1]) keepHashes.add(hist.stack[hist.index - 1]);
      if (hist.index >= 2 && hist.stack[hist.index - 2]) keepHashes.add(hist.stack[hist.index - 2]);
      if (waveQueueRef.current[0]) keepHashes.add(waveQueueRef.current[0].hash);
      if (waveQueueRef.current[1]) keepHashes.add(waveQueueRef.current[1].hash);
    } else if (cur) {
      const list = activeQueueRef.current && activeQueueRef.current.length > 0 ? activeQueueRef.current : tracksRef.current;
      const idx = list.findIndex((t) => t.hash === cur.hash);
      if (idx >= 0 && list.length > 1) {
        keepHashes.add(list[(idx + 1) % list.length].hash);
        keepHashes.add(list[(idx - 1 + list.length) % list.length].hash);
        if (list.length > 2) {
          keepHashes.add(list[(idx + 2) % list.length].hash);
          keepHashes.add(list[(idx - 2 + list.length) % list.length].hash);
        }
      }
    } else {
      if (waveQueueRef.current[0]) keepHashes.add(waveQueueRef.current[0].hash);
      if (waveQueueRef.current[1]) keepHashes.add(waveQueueRef.current[1].hash);
    }

    engine.pruneDownloadedCache(keepHashes).catch(() => {});
  }, [currentTrack?.hash, settings.ephemeralCache, waveCharacter]);

  // High-precision drift-free Room playback synchronization (every 500ms + mobile/TV HAL latency compensation)
  useEffect(() => {
    if (!room) {
      if (audioRef.current) audioRef.current.playbackRate = 1.0;
      return;
    }
    engineRef.current?.syncClockBurst();
    const roomLatencyComp = isMobileDevice ? 0.085 : isTVDevice ? 0.095 : 0.0;

    const id = window.setInterval(() => {
      const engine = engineRef.current;
      const audio = audioRef.current;
      const r = roomRef.current;
      const cur = currentTrackRef.current;
      if (!engine || !audio || !r || !cur || r.currentTrackHash !== cur.hash) return;

      if (!r.isPlaying) {
        if (!audio.paused) {
          audio.pause();
          setIsPlaying(false);
        }
        audio.playbackRate = 1.0;
        return;
      }

      if (audio.paused) return;
      if (engine.getServerNow() < r.updatedAt) return;

      const expectedPos =
        r.position + Math.max(0, (engine.getServerNow() - r.updatedAt) / 1000) + roomLatencyComp;
      if (expectedPos > (cur.duration || 9999)) return;

      const drift = expectedPos - audio.currentTime;
      if (Math.abs(drift) > 0.65) {
        // Hard snap only when > 650ms out of sync (prevents audible cuts during normal playback)
        try {
          audio.currentTime = Math.min(expectedPos, cur.duration || expectedPos);
        } catch {
          // ignore if not seekable
        }
        audio.playbackRate = 1.0;
      } else if (Math.abs(drift) > 0.035) {
        // Imperceptible smooth glide (35ms–650ms): locks devices cleanly with ZERO audio jumps!
        const rateDelta = Math.max(-0.06, Math.min(0.06, drift * 0.25));
        audio.playbackRate = Number((1.0 + rateDelta).toFixed(3));
      } else if (audio.playbackRate !== 1.0) {
        audio.playbackRate = 1.0;
      }
    }, 500);
    return () => {
      clearInterval(id);
      if (audioRef.current) audioRef.current.playbackRate = 1.0;
    };
  }, [room?.code, isMobileDevice, isTVDevice]);

  // Report playback state for Handoff
  useEffect(() => {
    const id = window.setInterval(() => {
      const engine = engineRef.current;
      const audio = audioRef.current;
      const cur = currentTrackRef.current;
      if (!engine || !audio) return;
      engine.reportPlayback({
        trackHash: cur?.hash || null,
        trackTitle: cur?.title,
        trackArtist: cur?.artist,
        position: audio.currentTime || 0,
        duration: audio.duration || cur?.duration || 0,
        isPlaying: !audio.paused,
        updatedAt: Date.now(),
      });
    }, 2500);
    return () => clearInterval(id);
  }, []);

  // Sync current playback state to Android Dynamic Island floating overlay & bind Island controls
  useEffect(() => {
    const androidBridge = (window as any).SeedWaveAndroid;
    if (!androidBridge) return;
    (window as any).__seedwaveMobileCmd = (cmd: string) => {
      const audio = audioRef.current;
      if (cmd === 'toggle') actionsRef.current?.togglePlay();
      else if (cmd === 'play') {
        if (audio && audio.paused) actionsRef.current?.togglePlay();
      } else if (cmd === 'pause') {
        if (audio && !audio.paused) actionsRef.current?.togglePlay();
      } else if (cmd === 'next') actionsRef.current?.playAdjacent(1);
      else if (cmd === 'prev') actionsRef.current?.playAdjacent(-1);
      else if (cmd && cmd.startsWith('seek:')) {
        const sec = Number(cmd.slice(5));
        if (audio && Number.isFinite(sec) && sec >= 0) {
          audio.currentTime = sec;
          setCurrentTime(sec);
        }
      } else if (cmd === 'like' && currentTrackRef.current) {
        engineRef.current?.toggleFavorite(currentTrackRef.current.hash);
      } else if (cmd === 'dislike' && currentTrackRef.current) {
        engineRef.current?.addDislike(currentTrackRef.current.hash);
        actionsRef.current?.playAdjacent(1);
      }
    };
    return () => {
      delete (window as any).__seedwaveMobileCmd;
    };
  }, []);

  const isCurrentLiked = Boolean(currentTrack && favoriteHashes.has(currentTrack.hash));
  const currentIslandCover = currentTrack && settings.loadCovers ? trackCovers[currentTrack.hash] || '' : '';
  const { prevIslandCover, nextIslandCover } = useMemo(() => {
    if (!currentTrack || !settings.loadCovers || tracks.length < 2) {
      return { prevIslandCover: '', nextIslandCover: '' };
    }
    const list = activeQueue && activeQueue.length > 0 ? activeQueue : tracks;
    const idx = list.findIndex((t) => t.hash === currentTrack.hash);
    if (idx < 0) return { prevIslandCover: '', nextIslandCover: '' };
    const prevT = list[(idx - 1 + list.length) % list.length];
    const nextT = list[(idx + 1) % list.length];
    return {
      prevIslandCover: prevT ? trackCovers[prevT.hash] || '' : '',
      nextIslandCover: nextT ? trackCovers[nextT.hash] || '' : '',
    };
  }, [currentTrack, settings.loadCovers, tracks, activeQueue, trackCovers]);

  // Android Floating Island expects base64 bitmaps: resolve ONLY the 3 visible Island covers on demand (0 impact on PC/TV/Web!)
  useEffect(() => {
    const androidBridge = (window as any).SeedWaveAndroid;
    if (!androidBridge || typeof androidBridge.updatePlaybackState !== 'function') return;
    let cancelled = false;
    const toBase64 = async (url: string): Promise<string> => {
      if (!url) return '';
      if (url.startsWith('data:image/')) return url;
      const cached = islandCoverB64CacheRef.current.get(url);
      if (cached) return cached;
      try {
        const res = await fetch(url);
        if (!res.ok) return '';
        const blob = await res.blob();
        const dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : '');
          reader.onerror = () => resolve('');
          reader.readAsDataURL(blob);
        });
        if (dataUrl) {
          if (islandCoverB64CacheRef.current.size > 12) islandCoverB64CacheRef.current.clear();
          islandCoverB64CacheRef.current.set(url, dataUrl);
        }
        return dataUrl;
      } catch {
        return '';
      }
    };
    Promise.all([toBase64(currentIslandCover), toBase64(prevIslandCover), toBase64(nextIslandCover)]).then(
      ([cur, prev, next]) => {
        if (!cancelled) setIslandCoversB64({ cur, prev, next });
      }
    );
    return () => {
      cancelled = true;
    };
  }, [currentIslandCover, prevIslandCover, nextIslandCover]);

  useEffect(() => {
    const androidBridge = (window as any).SeedWaveAndroid;
    if (androidBridge && typeof androidBridge.updatePlaybackState === 'function') {
      const pct = duration > 0 ? Math.min(100, Math.max(0, Math.round((currentTime / duration) * 100))) : 0;
      const elapsedLabel = formatTime(currentTime);
      const remainLabel = `-${formatTime(Math.max(0, duration - currentTime))}`;
      androidBridge.updatePlaybackState(
        currentTrack?.title || '',
        currentTrack?.artist || '',
        Boolean(isPlaying),
        pct,
        elapsedLabel,
        remainLabel,
        isCurrentLiked,
        islandCoversB64.cur || currentIslandCover,
        islandCoversB64.prev || prevIslandCover,
        islandCoversB64.next || nextIslandCover
      );
    }
  }, [
    currentTrack?.title,
    currentTrack?.artist,
    isPlaying,
    isCurrentLiked,
    islandCoversB64,
    currentIslandCover,
    prevIslandCover,
    nextIslandCover,
    Math.floor(currentTime),
    Math.floor(duration),
  ]);

  // Media Session API
  useEffect(() => {
    if (!('mediaSession' in navigator) || !currentTrack) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: currentTrack.title,
      artist: `${currentTrack.artist} • SeedWave P2P`,
      album: `Сидов: ${currentTrack.seedsCount}`,
    });
    navigator.mediaSession.setActionHandler('play', () => togglePlay());
    navigator.mediaSession.setActionHandler('pause', () => togglePlay());
    navigator.mediaSession.setActionHandler('previoustrack', () => playAdjacent(-1));
    navigator.mediaSession.setActionHandler('nexttrack', () => playAdjacent(1));
  }, [currentTrack, playAdjacent, togglePlay]);

  useEffect(() => {
    if (!pcTrackHash && tracks.length > 0) setPcTrackHash(tracks[0].hash);
  }, [tracks, pcTrackHash]);

  // Audio events + True Zero-Cut Dual-Deck Crossfade + My Wave prefetch + Repeat
  useEffect(() => {
    const deckA = deckARef.current;
    const deckB = deckBRef.current;
    const decks = [deckA, deckB].filter((d): d is HTMLAudioElement => Boolean(d));
    if (decks.length === 0) return;
    if (audioRef.current && !xfadeActiveRef.current) {
      audioRef.current.volume = volumeRef.current;
    }

    const getNextCrossfadeCandidate = (): SwarmTrack | null => {
      if (playNextQueueRef.current.length > 0) {
        return playNextQueueRef.current[0];
      }
      if (isWaveActiveRef.current) {
        return waveQueueRef.current.find((t) => t.hash !== currentTrackRef.current?.hash) || null;
      }
      const list = activeQueueRef.current && activeQueueRef.current.length > 0 ? activeQueueRef.current : tracksRef.current;
      if (!list || list.length <= 1) return null;
      const curIdx = currentTrackRef.current ? list.findIndex((t) => t.hash === currentTrackRef.current?.hash) : -1;
      if (shuffleRef.current) {
        const others = list.filter((t) => t.hash !== currentTrackRef.current?.hash);
        return others[Math.floor(Math.random() * others.length)] || null;
      }
      const nextIdx = curIdx >= 0 ? (curIdx + 1) % list.length : 0;
      return list[nextIdx] || null;
    };

    const onTimeUpdate = (ev: Event) => {
      const audio = ev.currentTarget as HTMLAudioElement;
      if (audio !== audioRef.current) return;

      const dur = audio.duration || currentTrackRef.current?.duration || 0;
      const now = Date.now();
      const hasAndroidIsland = Boolean((window as any).SeedWaveAndroid);
      // Battery saver: when app/tab is hidden in background (and no Android Island needs ticks), skip all React UI timer updates!
      if (!document.hidden || hasAndroidIsland) {
        if (isTVDevice) {
          if (tabRef.current === 'wave' && now - lastTvTimeUpdateRef.current >= 950) {
            lastTvTimeUpdateRef.current = now;
            setCurrentTime(audio.currentTime);
            if (Math.abs(dur - lastReportedDurRef.current) > 0.25) {
              lastReportedDurRef.current = dur;
              setDuration(dur);
            }
          }
        } else {
          // Unified 1 Hz whole-second updates across Desktop, Mobile & Wave (60% fewer full-App re-renders; CSS linear transition keeps progress bar butter-smooth!)
          const wholeSec = Math.floor(audio.currentTime);
          if (wholeSec !== lastReportedSecRef.current) {
            lastReportedSecRef.current = wholeSec;
            setCurrentTime(audio.currentTime);
            if (Math.abs(dur - lastReportedDurRef.current) > 0.25) {
              lastReportedDurRef.current = dur;
              setDuration(dur);
            }
          }
        }
      }

      // TRUE ZERO-CUT DUAL-DECK CROSSFADE:
      // Stage 1: Pre-buffer incoming track onto standby deck up to 10s before crossfade begins (instant HTTP Range stream if not cached!)
      // Stage 2: Start incoming deck at 0.001 volume & ramp equal-power cos/sin via setInterval (works even in background/minimized windows!)
      // Stage 3: Flip audioRef.current pointer to incoming deck with ZERO reload, ZERO seek, ZERO audio gap!
      const cfSec = Number(settingsRef.current.crossfadeSec || 0);
      const curTr = currentTrackRef.current;
      const canXfade =
        cfSec > 0 &&
        Boolean(curTr) &&
        !sleepAtTrackEndRef.current &&
        !roomRef.current &&
        !activePostcardRef.current &&
        repeatRef.current !== 'one' &&
        !audio.paused &&
        dur > cfSec * 2 + 4 &&
        decks.length >= 2;

      if (canXfade && curTr) {
        const timeLeft = dur - audio.currentTime;
        const standbyDeck = audio === deckARef.current ? deckBRef.current : deckARef.current;

        // Stage 1: Preload & decode incoming track onto standbyDeck early (works even after seeking near the end!)
        if (
          standbyDeck &&
          timeLeft <= cfSec + 10 &&
          timeLeft > 0.8 &&
          !xfadeActiveRef.current &&
          xfadePreparedRef.current?.forHash !== curTr.hash
        ) {
          const nextTr = getNextCrossfadeCandidate();
          const eng = engineRef.current;
          if (nextTr && nextTr.hash !== curTr.hash && eng) {
            const prep = { forHash: curTr.hash, nextTrack: nextTr, deck: standbyDeck, ready: false };
            xfadePreparedRef.current = prep;
            const attachStandby = (url: string) => {
              if (xfadePreparedRef.current !== prep) return;
              standbyDeck.pause();
              standbyDeck.src = url;
              standbyDeck.currentTime = 0;
              standbyDeck.volume = 0.001;
              standbyDeck.preload = 'auto';
              standbyDeck.load();
              prep.ready = true;
            };
            if (!eng.hasLocalTrack(nextTr.hash) && nextTr.seeders.includes('server-seed')) {
              // Instant HTTP Range stream — buffers in ~100ms instead of waiting for full-file download!
              attachStandby(eng.getServerAudioUrl(nextTr.hash));
            } else {
              eng
                .ensureTrackPlayable(nextTr, true)
                .then(attachStandby)
                .catch(() => {
                  if (nextTr.seeders.includes('server-seed')) {
                    attachStandby(eng.getServerAudioUrl(nextTr.hash));
                  } else if (xfadePreparedRef.current === prep) {
                    xfadePreparedRef.current = null;
                  }
                });
            }
          }
        }

        // Stage 2: Trigger seamless overlapping crossfade (outgoing Deck keeps playing untouched!)
        if (
          standbyDeck &&
          timeLeft <= cfSec &&
          timeLeft > 0.4 &&
          !xfadeActiveRef.current &&
          xfadeStartedHashRef.current !== curTr.hash &&
          xfadePreparedRef.current?.forHash === curTr.hash &&
          xfadePreparedRef.current.ready
        ) {
          const nextTr = xfadePreparedRef.current.nextTrack;
          const outDeck = audio;
          const inDeck = standbyDeck;
          xfadeStartedHashRef.current = curTr.hash;
          xfadeActiveRef.current = true;
          recordWaveBehavior(curTr, 'complete');

          inDeck.currentTime = 0;
          inDeck.volume = 0.001;

          inDeck
            .play()
            .then(() => {
              // Promote incoming deck to primary UI & audioRef IMMEDIATELY — zero reload, zero gap!
              audioRef.current = inDeck;
              currentTrackRef.current = nextTr;
              setCurrentTrack(nextTr);
              setIsPlaying(true);
              setDuration(inDeck.duration || nextTr.duration || 0);
              setCurrentTime(0);

              // If this track came from user's Play Next queue, pop it so it doesn't play twice
              if (playNextQueueRef.current[0]?.hash === nextTr.hash) {
                const rest = playNextQueueRef.current.slice(1);
                playNextQueueRef.current = rest;
                setPlayNextQueue(rest);
              }

              setRecentHashes((prev) => {
                const next = [nextTr.hash, ...prev.filter((h) => h !== nextTr.hash)].slice(0, 40);
                try {
                  localStorage.setItem(`seedwave_listening_history:${userScopeRef.current}`, JSON.stringify(next));
                } catch {}
                return next;
              });
              if (isWaveActiveRef.current) {
                const hist = waveHistoryRef.current;
                if (hist.stack[hist.index] !== nextTr.hash) {
                  hist.stack = hist.stack.slice(0, hist.index + 1);
                  hist.stack.push(nextTr.hash);
                  if (hist.stack.length > 200) hist.stack.shift();
                  hist.index = hist.stack.length - 1;
                  saveWaveHistory();
                }
              }

              if (xfadeRafRef.current) {
                window.clearInterval(xfadeRafRef.current);
                xfadeRafRef.current = 0;
              }
              const startTs = Date.now();
              const durationMs = Math.max(900, Math.min(cfSec, timeLeft) * 1000);
              const stepFade = () => {
                if (!xfadeActiveRef.current) {
                  if (xfadeRafRef.current) {
                    window.clearInterval(xfadeRafRef.current);
                    xfadeRafRef.current = 0;
                  }
                  return;
                }
                const liveBaseVol = Math.max(0, Math.min(1, volumeRef.current));
                const p = Math.min(1, (Date.now() - startTs) / durationMs);
                const angle = p * Math.PI * 0.5;
                outDeck.volume = Math.max(0, Math.min(1, liveBaseVol * Math.cos(angle)));
                inDeck.volume = Math.max(0.001, Math.min(1, liveBaseVol * Math.sin(angle)));
                if (p >= 1) {
                  if (xfadeRafRef.current) {
                    window.clearInterval(xfadeRafRef.current);
                    xfadeRafRef.current = 0;
                  }
                  outDeck.pause();
                  outDeck.removeAttribute('src');
                  outDeck.volume = liveBaseVol;
                  inDeck.volume = liveBaseVol;
                  xfadeActiveRef.current = false;
                  xfadePreparedRef.current = null;
                  xfadeStartedHashRef.current = null;
                }
              };
              xfadeRafRef.current = window.setInterval(stepFade, 45);
            })
            .catch(() => {
              xfadeActiveRef.current = false;
              xfadePreparedRef.current = null;
              xfadeStartedHashRef.current = null;
            });
        }
      }

      // Preview Mode: auto-advance after 25s chorus preview!
      if (
        previewModeRef.current &&
        !roomRef.current &&
        !audio.paused &&
        dur > 40 &&
        audio.currentTime >= Math.floor(dur * 0.35) + 25
      ) {
        if (isWaveActiveRef.current) playNextWaveTrack();
        else playAdjacent(1);
        return;
      }

      const card = activePostcardRef.current;
      if (card && !audio.paused && audio.currentTime >= card.endTime) {
        audio.currentTime = card.startTime;
      }

      // Prefetch next My Wave track from P2P 10 seconds before end
      if (
        isWaveActiveRef.current &&
        settingsRef.current.prefetchNextTrack &&
        dur > 12 &&
        dur - audio.currentTime <= 10
      ) {
        const nextWave = waveQueueRef.current[0];
        if (nextWave && prefetchedHashRef.current !== nextWave.hash && !engineRef.current?.hasLocalTrack(nextWave.hash)) {
          prefetchedHashRef.current = nextWave.hash;
          engineRef.current?.ensureTrackPlayable(nextWave).catch(() => {});
        }
      }
    };

    const onEnded = (ev: Event) => {
      const audio = ev.currentTarget as HTMLAudioElement;
      if (audio !== audioRef.current) return;
      setIsPlaying(false);
      if (currentTrackRef.current) {
        recordWaveBehavior(currentTrackRef.current, 'complete');
      }
      if (sleepAtTrackEndRef.current) {
        sleepAtTrackEndRef.current = false;
        setSleepAtTrackEnd(false);
        showToast('🌙 Воспроизведение остановлено в конце трека');
        return;
      }
      if (activePostcardRef.current) {
        audio.currentTime = activePostcardRef.current.startTime;
        audio.play().catch(() => {});
        return;
      }
      if (repeatRef.current === 'one') {
        audio.currentTime = 0;
        audio.play().then(() => setIsPlaying(true)).catch(() => {});
        return;
      }
      const activeRoom = roomRef.current;
      if (activeRoom) {
        const myPeerId = engineRef.current?.peerId;
        const isHost = !activeRoom.hostPeerId || activeRoom.hostPeerId === myPeerId;
        if (!isHost) return;
        if (activeRoom.queue.length > 0) {
          const nextHash = activeRoom.queue.find((h) => h !== currentTrackRef.current?.hash);
          const nextTrack = nextHash ? tracksRef.current.find((t) => t.hash === nextHash) : undefined;
          if (nextTrack) {
            playTrack(nextTrack);
            return;
          }
        }
        if (isWaveActiveRef.current) {
          playNextWaveTrack();
          return;
        }
        playAdjacent(1);
        return;
      }
      if (isWaveActiveRef.current) {
        playNextWaveTrack();
        return;
      }
      playAdjacent(1);
    };

    const onVolumeChange = (_ev: Event) => {
      // Volume state is driven strictly by our UI slider / hotkeys and persisted via volumeRef (never overwritten by deck swaps or normalization!)
    };

    const onKeyVolume = (e: KeyboardEvent) => {
      if (e.key === 'AudioVolumeUp' || e.key === 'VolumeUp') {
        setVolume((v) => Math.min(1, Number((v + 0.08).toFixed(2))));
      } else if (e.key === 'AudioVolumeDown' || e.key === 'VolumeDown') {
        setVolume((v) => Math.max(0, Number((v - 0.08).toFixed(2))));
      } else if (e.key === 'AudioVolumeMute' || e.key === 'VolumeMute') {
        setVolume((v) => (v > 0 ? 0 : 0.85));
      }
    };

    for (const d of decks) {
      d.addEventListener('timeupdate', onTimeUpdate);
      d.addEventListener('ended', onEnded);
      d.addEventListener('volumechange', onVolumeChange);
    }
    window.addEventListener('keydown', onKeyVolume);
    return () => {
      for (const d of decks) {
        d.removeEventListener('timeupdate', onTimeUpdate);
        d.removeEventListener('ended', onEnded);
        d.removeEventListener('volumechange', onVolumeChange);
      }
      window.removeEventListener('keydown', onKeyVolume);
    };
  }, [playAdjacent, playNextWaveTrack, playTrack, volume]);

  // Sync Loudness Normalization Compressor live
  useEffect(() => {
    const comp = compressorRef.current;
    const gain = normGainRef.current;
    if (!comp || !gain) return;
    const on = settings.normalizeVolume !== false;
    comp.threshold.value = on ? -18 : 0;
    comp.knee.value = on ? 18 : 0;
    comp.ratio.value = on ? 4 : 1;
    gain.gain.value = on ? 1.18 : 1.0;
  }, [settings.normalizeVolume]);

  // Sync 5-band Equalizer gains live into WebAudio filters
  useEffect(() => {
    const gains = settings.eqGains || [0, 0, 0, 0, 0];
    eqFiltersRef.current.forEach((f, i) => {
      try {
        f.gain.value = Number(gains[i]) || 0;
      } catch {}
    });
  }, [settings.eqGains, settings.eqPreset]);

  // Sleep Timer countdown with smooth 10-second fade-out before pausing
  useEffect(() => {
    if (!sleepEndAt) {
      setSleepRemainingMin(null);
      return;
    }
    const tick = () => {
      const leftMs = sleepEndAt - Date.now();
      if (leftMs <= 0) {
        setSleepEndAt(null);
        setSleepRemainingMin(null);
        if (audioRef.current) {
          audioRef.current.pause();
          audioRef.current.volume = volume;
        }
        setIsPlaying(false);
        showToast('🌙 Таймер сна: воспроизведение остановлено');
        return;
      }
      setSleepRemainingMin(Math.max(1, Math.ceil(leftMs / 60000)));
      if (leftMs < 10000 && audioRef.current && !audioRef.current.paused) {
        audioRef.current.volume = Math.max(0.02, volume * (leftMs / 10000));
      }
    };
    tick();
    const id = window.setInterval(tick, 1500);
    return () => window.clearInterval(id);
  }, [sleepEndAt, volume, showToast]);

  const cycleSleepTimer = useCallback(() => {
    const steps = [15, 30, 60];
    if (!sleepEndAt) {
      setSleepEndAt(Date.now() + steps[0] * 60000);
      showToast('🌙 Таймер сна: 15 минут');
      return;
    }
    const leftMin = Math.ceil((sleepEndAt - Date.now()) / 60000);
    const nextStep = steps.find((m) => m > leftMin + 1);
    if (nextStep) {
      setSleepEndAt(Date.now() + nextStep * 60000);
      showToast(`🌙 Таймер сна: ${nextStep} минут`);
    } else {
      setSleepEndAt(null);
      if (audioRef.current) audioRef.current.volume = volume;
      showToast('🌙 Таймер сна выключен');
    }
  }, [sleepEndAt, volume, showToast]);

  // Listening Stats Tracker (records listened seconds every 15s while playing — 3x fewer App re-renders & localStorage writes)
  useEffect(() => {
    if (!isPlaying || !currentTrack) return;
    const id = window.setInterval(() => {
      const tr = currentTrackRef.current;
      const audio = audioRef.current;
      if (!tr || !audio || audio.paused) return;
      // Remember position for long tracks / DJ mixes (>= 15 min)
      if ((audio.duration || tr.duration || 0) >= 900 && audio.currentTime > 10) {
        try {
          const map = JSON.parse(localStorage.getItem('seedwave_long_pos') || '{}');
          map[tr.hash] = Math.floor(audio.currentTime);
          localStorage.setItem('seedwave_long_pos', JSON.stringify(map));
        } catch {}
      }
      const artistKey = (tr.artist || 'Неизвестный').trim();
      setListeningStats((prev) => {
        const next: ListeningStats = {
          totalSeconds: prev.totalSeconds + 15,
          trackSeconds: { ...prev.trackSeconds, [tr.hash]: (prev.trackSeconds[tr.hash] || 0) + 15 },
          artistSeconds: { ...prev.artistSeconds, [artistKey]: (prev.artistSeconds[artistKey] || 0) + 15 },
          lastPlayedAt: { ...(prev.lastPlayedAt || {}), [tr.hash]: Date.now() },
        };
        saveListeningStats(next, userScopeRef.current);
        return next;
      });
      // Push incremental delta to server every 15s for unified cross-device Wrapped stats
      if (authToken) {
        fetch('/api/stats/merge', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            deltaSeconds: 15,
            trackHash: tr.hash,
            artist: artistKey,
          }),
        }).catch(() => {});
      }
    }, 15000);
    return () => window.clearInterval(id);
  }, [isPlaying, currentTrack?.hash, authToken]);

  // Yandex TV Cinema Mode: auto-hide top bar & buttons after 15s of remote inactivity on Wave screen
  useEffect(() => {
    if (!isTVDevice || tab !== 'wave' || !isPlaying) {
      setTvCinemaIdle(false);
      return;
    }
    let timer = window.setTimeout(() => setTvCinemaIdle(true), 15000);
    const wake = () => {
      setTvCinemaIdle(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setTvCinemaIdle(true), 15000);
    };
    window.addEventListener('keydown', wake);
    window.addEventListener('click', wake);
    window.addEventListener('mousemove', wake, { passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', wake);
      window.removeEventListener('click', wake);
      window.removeEventListener('mousemove', wake);
    };
  }, [isTVDevice, tab, isPlaying]);

  // Offline Download Helper (saves tracks permanently to IndexedDB and marks them explicitly in downloadedHashes!)
  const persistDownloadedSet = useCallback((next: Set<string>) => {
    try {
      localStorage.setItem('seedwave_downloaded_hashes', JSON.stringify(Array.from(next)));
    } catch {}
  }, []);

  const removeDownloadedTrack = useCallback(
    (hash: string) => {
      setDownloadedHashes((prev) => {
        if (!prev.has(hash)) return prev;
        const next = new Set(prev);
        next.delete(hash);
        persistDownloadedSet(next);
        return next;
      });
      showToast('Трек убран из «Скачанного»');
    },
    [persistDownloadedSet, showToast]
  );

  const downloadTracksOffline = useCallback(
    async (list: SwarmTrack[], label: string) => {
      if (offlineProgress) {
        showToast('Загрузка офлайн уже идёт...');
        return;
      }
      const missing = list.filter((t) => !downloadedHashes.has(t.hash));
      if (missing.length === 0) {
        showToast(`✅ «${label}» уже полностью скачан!`);
        return;
      }
      setOfflineProgress({ done: 0, total: missing.length });
      let saved = 0;
      const newlySaved: string[] = [];
      for (const tr of missing) {
        try {
          if (engineRef.current?.hasLocalTrack(tr.hash)) {
            newlySaved.push(tr.hash);
            saved++;
          } else {
            const resp = await fetch(`/api/library/audio/${encodeURIComponent(tr.hash)}`);
            if (resp.ok) {
              const buffer = await resp.arrayBuffer();
              if (buffer.byteLength > 0) {
                await saveTrackToDB({ meta: tr, buffer });
                newlySaved.push(tr.hash);
                saved++;
              }
            }
          }
        } catch {}
        setOfflineProgress({ done: saved, total: missing.length });
      }
      if (newlySaved.length > 0) {
        setDownloadedHashes((prev) => {
          const next = new Set(prev);
          for (const h of newlySaved) next.add(h);
          persistDownloadedSet(next);
          return next;
        });
      }
      setOfflineProgress(null);
      showToast(`✅ Скачано: ${saved} из ${missing.length} трек.`);
    },
    [offlineProgress, downloadedHashes, persistDownloadedSet, showToast]
  );

  // Smart TV D-Pad Focus Management: always places remote cursor in the most natural spot when switching tabs
  useEffect(() => {
    if (!isTVDevice) return;
    if (tab === 'discover') {
      const activeIdx = currentTrackRef.current
        ? tracks.findIndex((t) => t.hash === currentTrackRef.current?.hash)
        : -1;
      const targetIdx = activeIdx >= 0 ? activeIdx : 0;
      setTvTrackCursor(targetIdx);
      const timer = window.setTimeout(() => {
        const el = document.querySelector(`[data-tv-track-btn="${targetIdx}"]`) as HTMLElement | null;
        if (el) el.focus({ preventScroll: true });
      }, 45);
      return () => window.clearTimeout(timer);
    }
    const timer = window.setTimeout(() => {
      if (tab === 'wave') {
        const playBtn = document.querySelector('[data-tv-wave-play="1"]') as HTMLElement | null;
        if (playBtn) playBtn.focus();
      } else if (tab === 'rooms' || tab === 'settings') {
        const main = document.querySelector('.main-area');
        const firstCtrl = main?.querySelector('.panel-card button, .panel-card input, .section-header button') as HTMLElement | null;
        if (firstCtrl) firstCtrl.focus();
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [isTVDevice, tab]);

  // Desktop keyboard shortcuts (Space, Left/Right, L = Like, Ctrl+K or / = Search, Esc = Close search)
  useEffect(() => {
    if (isTVDevice) return;
    const onShortcut = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      // Ctrl+K / Cmd+K opens search from anywhere
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK') {
        e.preventDefault();
        setDesktopSearchOpen(true);
        setTimeout(() => desktopSearchInputRef.current?.focus(), 40);
        return;
      }

      if (e.key === 'Escape' && (desktopSearchOpen || globalSearch)) {
        setGlobalSearch('');
        setDesktopSearchOpen(false);
        (document.activeElement as HTMLElement | null)?.blur?.();
        return;
      }

      if (isTyping || e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === '/') {
        e.preventDefault();
        setDesktopSearchOpen(true);
        setTimeout(() => desktopSearchInputRef.current?.focus(), 40);
      } else if (e.code === 'Space') {
        e.preventDefault();
        if (!currentTrackRef.current && tab === 'wave') playNextWaveTrack();
        else togglePlay();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (isWaveActiveRef.current) playNextWaveTrack();
        else playAdjacent(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (isWaveActiveRef.current) playPrevWaveTrack();
        else playAdjacent(-1);
      } else if (e.code === 'KeyL') {
        if (currentTrackRef.current && authUser) {
          e.preventDefault();
          handleToggleFavorite(currentTrackRef.current.hash);
        }
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, [isTVDevice, desktopSearchOpen, globalSearch, tab, authUser, togglePlay, playAdjacent, playNextWaveTrack, playPrevWaveTrack]);

  const handleSeek = (val: number) => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = val;
    setCurrentTime(val);
    if (roomRef.current) {
      engineRef.current?.syncRoom({
        currentTrackHash: currentTrackRef.current?.hash || null,
        isPlaying: !audio.paused,
        position: val,
      });
    }
  };

  const importCollectedFiles = async (
    items: CollectedFile[],
    artistOverride?: Artist,
    vibeOverride?: Exclude<VibeId, 'all'>
  ) => {
    if (!engineRef.current || items.length === 0) return;
    const bundle = analyzeFolderBundle(items);
    if (bundle.audioFiles.length === 0) {
      showToast('В выбранных файлах не найдено аудио (MP3, WAV, FLAC, OGG, M4A)');
      return;
    }

    const effectiveVibe = vibeOverride || uploadVibe;
    const chosenArtist = artistOverride || artists.find((a) => a.id === uploadArtistId);
    let folderCoverDataUrl: string | undefined;
    if (bundle.coverFile) {
      try {
        folderCoverDataUrl = await compressImageToDataUrl(bundle.coverFile, 512, 0.82);
      } catch {
        // ignore bad cover image
      }
    }

    const importedHashes: string[] = [];
    let firstCover = folderCoverDataUrl;
    let detectedArtistName = chosenArtist?.name || bundle.guessedArtist || '';
    let detectedAlbumName = bundle.guessedAlbum || bundle.folderName || '';

    for (let i = 0; i < bundle.audioFiles.length; i++) {
      const { file } = bundle.audioFiles[i];
      setImportProgress({
        done: i,
        total: bundle.audioFiles.length,
        label: file.name,
      });

      const res = await engineRef.current.addLocalFile(file, effectiveVibe, {
        artistId: chosenArtist?.id,
        artistName: chosenArtist?.name,
        fallbackCoverDataUrl: folderCoverDataUrl,
        fallbackArtistName: bundle.guessedArtist || undefined,
      });

      importedHashes.push(res.meta.hash);
      if (res.coverDataUrl) {
        if (!firstCover) firstCover = res.coverDataUrl;
        const cKey = res.coverHash || res.meta.hash;
        setCovers((prev) => (prev[cKey] ? prev : { ...prev, [cKey]: res.coverDataUrl! }));
      }
      if (!detectedArtistName && res.meta.artist && res.meta.artist !== 'Локальный сид') {
        detectedArtistName = res.meta.artist;
      }
      if (res.parsedAlbum && !bundle.guessedAlbum) {
        detectedAlbumName = res.parsedAlbum;
      }
    }

    setImportProgress(null);

    // Auto-create or find Artist and bind all imported tracks (only when logged in)
    let boundArtist = chosenArtist;
    if (authToken && !boundArtist && detectedArtistName) {
      boundArtist = artists.find(
        (a) => a.name.trim().toLowerCase() === detectedArtistName.trim().toLowerCase()
      );
      if (!boundArtist) {
        try {
          const artRes = await fetch('/api/artists', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${authToken}`,
            },
            body: JSON.stringify({
              name: detectedArtistName,
              bio: detectedAlbumName ? `Альбом: ${detectedAlbumName}` : 'Импортированный автор',
              vibe: effectiveVibe,
              avatarDataUrl: firstCover,
              createdBy: engineRef.current.deviceName,
            }),
          });
          if (artRes.ok) boundArtist = await artRes.json();
        } catch {
          // ignore
        }
      }
    }

    if (authToken && boundArtist) {
      for (const hash of importedHashes) {
        fetch(`/api/tracks/${encodeURIComponent(hash)}/meta`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({ artistId: boundArtist.id, artist: boundArtist.name }),
        }).catch(() => {});
      }
    }

    // Auto-create or update Album Playlist when importing a folder with 2+ tracks (only when logged in)
    let createdPlaylistName = '';
    if (authToken && bundle.folderName && importedHashes.length >= 2) {
      const plName = detectedAlbumName || bundle.folderName;
      const existingPl = playlists.find(
        (p) => p.name.trim().toLowerCase() === plName.trim().toLowerCase()
      );
      if (!existingPl) {
        try {
          const plRes = await fetch('/api/playlists', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${authToken}`,
            },
            body: JSON.stringify({
              space: engineRef.current.accountKey,
              name: plName,
              description: boundArtist ? `Альбом • ${boundArtist.name}` : 'Импортировано из папки',
              coverDataUrl: firstCover,
              trackHashes: importedHashes,
            }),
          });
          if (plRes.ok) createdPlaylistName = plName;
        } catch {
          // ignore
        }
      } else if (folderCoverDataUrl) {
        fetch(`/api/playlists/${encodeURIComponent(existingPl.id)}`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({ coverDataUrl: folderCoverDataUrl }),
        }).catch(() => {});
      }
    }

    const parts = [`📁 Импортировано треков: ${importedHashes.length}`];
    if (boundArtist) parts.push(`Автор: ${boundArtist.name}`);
    if (createdPlaylistName) parts.push(`Плейлист: «${createdPlaylistName}»`);
    showToast(parts.join(' • '));
  };

  const promptImportCollectedFiles = (items: CollectedFile[]) => {
    if (items.length === 0) return;
    const bundle = analyzeFolderBundle(items);
    if (bundle.audioFiles.length === 0) {
      showToast('В выбранных файлах не найдено аудио (MP3, WAV, FLAC, OGG, M4A)');
      return;
    }
    const guessed = bundle.guessedArtist || '';
    const matched = guessed
      ? artists.find((a) => a.name.trim().toLowerCase() === guessed.trim().toLowerCase())
      : undefined;
    setPendingImport({
      items,
      audioCount: bundle.audioFiles.length,
      folderName: bundle.folderName || '',
      guessedArtist: bundle.guessedArtist || '',
      hasCover: Boolean(bundle.coverFile),
    });
    if (matched) {
      setImportArtistMode('existing');
      setImportSelectedArtistId(matched.id);
      setImportNewArtistName('');
    } else if (uploadArtistId && artists.some((a) => a.id === uploadArtistId)) {
      setImportArtistMode('existing');
      setImportSelectedArtistId(uploadArtistId);
      setImportNewArtistName('');
    } else {
      setImportArtistMode('auto');
      setImportSelectedArtistId(artists[0]?.id || '');
      setImportNewArtistName(bundle.guessedArtist || '');
    }
    setImportArtistSearch('');
  };

  const handleConfirmPendingImport = async () => {
    if (!pendingImport || !engineRef.current) return;
    setImportModalBusy(true);
    try {
      let chosenArtist: Artist | undefined;
      if (importArtistMode === 'existing' && importSelectedArtistId) {
        chosenArtist = artists.find((a) => a.id === importSelectedArtistId);
      } else if (importArtistMode === 'new') {
        const cleanName = importNewArtistName.trim();
        if (!cleanName) {
          showToast('Введи имя нового исполнителя');
          setImportModalBusy(false);
          return;
        }
        const existingSame = artists.find((a) => a.name.trim().toLowerCase() === cleanName.toLowerCase());
        if (existingSame) {
          chosenArtist = existingSame;
        } else if (authToken) {
          // Create new artist on server before importing tracks into it
          const bundle = analyzeFolderBundle(pendingImport.items);
          let avatarDataUrl: string | undefined;
          if (bundle.coverFile) {
            try {
              avatarDataUrl = await compressImageToDataUrl(bundle.coverFile, 512, 0.82);
            } catch {
              // ignore
            }
          }
          const res = await fetch('/api/artists', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${authToken}`,
            },
            body: JSON.stringify({
              name: cleanName,
              bio: pendingImport.folderName ? `Альбом: ${pendingImport.folderName}` : 'Автор SeedWave',
              vibe: uploadVibe,
              avatarDataUrl,
              createdBy: engineRef.current.deviceName,
            }),
          });
          if (res.ok) {
            chosenArtist = await res.json();
          } else {
            const err = await res.json().catch(() => ({}));
            showToast(err?.error || 'Не удалось создать исполнителя');
            setImportModalBusy(false);
            return;
          }
        } else {
          // Guest import: still apply custom artist name locally on tracks
          chosenArtist = {
            id: '',
            name: cleanName,
            bio: '',
            vibe: uploadVibe,
            createdAt: Date.now(),
            createdBy: engineRef.current.deviceName,
          };
        }
      }

      const itemsToImport = pendingImport.items;
      setPendingImport(null);
      setImportModalBusy(false);
      await importCollectedFiles(itemsToImport, chosenArtist);
    } catch {
      setImportModalBusy(false);
      showToast('Ошибка при импорте треков');
    }
  };

  const handleFilesSelected = async (files: FileList | null, artistOverride?: Artist) => {
    const items = fromFileList(files);
    if (items.length === 0) return;
    if (artistOverride) {
      await importCollectedFiles(items, artistOverride);
    } else {
      promptImportCollectedFiles(items);
    }
  };

  const handleManualTrackCover = async (file: File | undefined) => {
    if (!file || !coverTargetHash) return;
    try {
      const dataUrl = await compressImageToDataUrl(file, 512, 0.8);
      const coverHash = hashCoverDataUrl(dataUrl);
      setCovers((prev) => ({ ...prev, [coverHash]: dataUrl }));
      await saveCoverToDB(coverHash, dataUrl);
      await fetch(`/api/covers/${encodeURIComponent(coverTargetHash)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataUrl, coverHash }),
      });
      showToast('🎨 Обложка трека обновлена и дедуплицирована!');
    } catch {
      showToast('Не удалось обработать обложку');
    } finally {
      setCoverTargetHash(null);
    }
  };

  const handleBindTrackToArtist = async (hash: string, artist: Artist) => {
    if (!requireAuth('Войди в аккаунт, чтобы привязывать треки к автору')) return;
    const res = await fetch(`/api/tracks/${encodeURIComponent(hash)}/meta`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ artistId: artist.id, artist: artist.name }),
    });
    if (res.ok) showToast(`Трек привязан к автору «${artist.name}»`);
  };

  const handleToggleFavorite = (hash: string) => {
    if (!requireAuth('Войди в аккаунт, чтобы добавлять треки в «Любимое»')) return;
    if (!favoriteHashes.has(hash) && dislikedHashes.includes(hash)) {
      setDislikedHashes((prev) => prev.filter((h) => h !== hash));
    }
    engineRef.current?.toggleFavorite(hash);
  };

  const handlePlayPlaylist = (pl: Playlist, isShuffled = false) => {
    const list = pl.trackHashes
      .map((h) => tracks.find((t) => t.hash === h))
      .filter((t): t is SwarmTrack => Boolean(t));
    if (list.length === 0) {
      showToast('В этом плейлисте пока нет доступных треков');
      return;
    }
    setActiveQueue(list);
    setShuffle(isShuffled);
    const first = isShuffled ? list[Math.floor(Math.random() * list.length)] : list[0];
    playTrack(first);
  };

  const openArtistByTrack = (t: SwarmTrack) => {
    const found = artists.find(
      (a) => a.id === t.artistId || a.name.trim().toLowerCase() === t.artist.trim().toLowerCase()
    );
    if (found) {
      setSelectedArtistId(found.id);
      setTab('artists');
    } else {
      setGlobalSearch(t.artist);
    }
  };

  const handleTransferToDevice = (targetPeerId: string, targetName: string) => {
    const cur = currentTrackRef.current;
    const audio = audioRef.current;
    if (!cur || !audio) {
      showToast('Сначала включи трек, чтобы передать его');
      return;
    }
    const state: DevicePlaybackState = {
      trackHash: cur.hash,
      trackTitle: cur.title,
      trackArtist: cur.artist,
      position: audio.currentTime,
      duration: audio.duration || cur.duration,
      isPlaying: true,
      updatedAt: Date.now(),
    };
    audio.pause();
    setIsPlaying(false);
    engineRef.current?.transferToDevice(targetPeerId, state);
    showToast(`Передано на «${targetName}» с ${formatTime(state.position)}`);
  };

  const handleAuthSuccess = (u: AuthUser, tok: string) => {
    setAuthUser(u);
    setAuthToken(tok);
    localStorage.setItem('seedwave_auth_token', tok);
    const userSpace = `user:${u.id}`;
    engineRef.current?.updateProfile(u.displayName, userSpace, tok);
    setDeviceNameInput(u.displayName);
    setSpaceKeyInput(userSpace);
    showToast(`Добро пожаловать, ${u.displayName}! Твои лайки, плейлисты и Handoff загружены.`);
  };

  const handleProfileUpdated = (u: AuthUser) => {
    setAuthUser(u);
    const userSpace = `user:${u.id}`;
    engineRef.current?.updateProfile(u.displayName, userSpace, authToken);
    setDeviceNameInput(u.displayName);
    showToast('Профиль обновлён!');
  };

  const handleLogout = async () => {
    if (authToken) {
      fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      }).catch(() => {});
    }
    localStorage.removeItem('seedwave_auth_token');
    setAuthUser(null);
    setAuthToken(null);
    setFavorites([]);
    setDislikedHashes([]);
    setPlaylists([]);
    setRecentHashes([]);
    setListeningStats({ totalSeconds: 0, trackSeconds: {}, artistSeconds: {}, lastPlayedAt: {} });
    waveHistoryRef.current = { stack: [], index: -1 };
    if (roomRef.current) engineRef.current?.leaveRoom();
    if (['favorites', 'playlists', 'rooms', 'handoff', 'postcards'].includes(tab)) {
      setTab('wave');
    }
    engineRef.current?.updateProfile('Гость', 'my-space', null);
    setDeviceNameInput('Гость');
    setSpaceKeyInput('my-space');
    showToast('Вы вышли из аккаунта (режим гостя)');
  };

  const handleCreatePostcard = async () => {
    const track = tracks.find((t) => t.hash === pcTrackHash);
    if (!track) return;
    const clipLen = Math.min(30, Math.max(8, track.duration));
    const start = Math.max(0, Math.min(pcStart, Math.max(0, track.duration - clipLen)));
    const end = Math.min(track.duration, start + clipLen);

    const res = await fetch('/api/postcards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        trackHash: track.hash,
        trackTitle: track.title,
        trackArtist: track.artist,
        startTime: start,
        endTime: end,
        message: pcNote.trim() || 'Послушай этот момент — он особенный',
        author: engineRef.current?.deviceName || 'Слушатель',
        theme: pcTheme,
        coverGradient: track.coverGradient,
      }),
    });
    if (res.ok) {
      const card: MusicalPostcard = await res.json();
      setPostcards((prev) => [card, ...prev]);
      setPcNote('');
      setActivePostcard(card);
      showToast('✨ Музыкальная открытка создана!');
    }
  };

  const handlePlayPostcardSnippet = useCallback(
    (card: MusicalPostcard) => {
      const track = tracksRef.current.find((t) => t.hash === card.trackHash);
      if (track) playTrack(track, { startAt: card.startTime, autoPlay: true });
      else showToast('Трек открытки сейчас не раздаётся ни одним сидом');
    },
    [playTrack, showToast]
  );

  // O(1) track lookup map for large libraries (1,900+ tracks)
  const trackByHash = useMemo(() => {
    const m = new Map<string, SwarmTrack>();
    for (const t of tracks) m.set(t.hash, t);
    return m;
  }, [tracks]);

  // Global search filtering (deferred so typing in search input stays 0ms-instant)
  const deferredGlobalSearch = useDeferredValue(globalSearch);
  const normalizedQuery = deferredGlobalSearch.trim().toLowerCase().replace(/ё/g, 'е');
  const matchesQuery = useCallback(
    (text: string) => !normalizedQuery || text.toLowerCase().replace(/ё/g, 'е').includes(normalizedQuery),
    [normalizedQuery]
  );

  useEffect(() => {
    setSearchLimit(60);
  }, [normalizedQuery]);

  const searchArtists = useMemo(
    () => (normalizedQuery ? artists.filter((a) => matchesQuery(a.name) || matchesQuery(a.bio)) : []),
    [artists, matchesQuery, normalizedQuery]
  );
  const searchTracks = useMemo(
    () => (normalizedQuery ? tracks.filter((t) => matchesQuery(t.title) || matchesQuery(t.artist)) : []),
    [tracks, matchesQuery, normalizedQuery]
  );
  const searchPlaylists = useMemo(
    () => (normalizedQuery ? playlists.filter((p) => matchesQuery(p.name) || matchesQuery(p.description)) : []),
    [playlists, matchesQuery, normalizedQuery]
  );

  const favoriteTracks = useMemo(
    () => favorites.map((f) => trackByHash.get(f.hash)).filter((t): t is SwarmTrack => Boolean(t)),
    [favorites, trackByHash]
  );

  const favoriteTotalMin = useMemo(
    () => Math.max(0, Math.round(favoriteTracks.reduce((acc, t) => acc + (t.duration || 0), 0) / 60)),
    [favoriteTracks]
  );

  const artistLookup = useMemo(() => {
    const byId = new Map<string, Artist>();
    const byName = new Map<string, Artist>();
    for (const a of artists) {
      byId.set(a.id, a);
      byName.set(a.name.trim().toLowerCase(), a);
    }
    return { byId, byName };
  }, [artists]);

  const currentWaveArtistPhoto = useMemo(() => {
    if (!currentTrack) return null;
    const found =
      (currentTrack.artistId ? artistLookup.byId.get(currentTrack.artistId) : undefined) ||
      artistLookup.byName.get((currentTrack.artist || '').trim().toLowerCase());
    return found?.wavePhotoUrl || null;
  }, [currentTrack, artistLookup]);

  const pendingSharedTrackRef = useRef<string | null>(
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('track') : null
  );

  const copyTextSilently = useCallback(async (text: string): Promise<boolean> => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // fallback below (needed on plain HTTP LAN URLs)
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.top = '0';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }, []);

  const handleShareTrack = useCallback(
    async (tr: SwarmTrack) => {
      const url = `${window.location.origin}/?track=${encodeURIComponent(tr.hash)}`;
      const label = `${tr.artist} — ${tr.title}`;
      const shareBody = `Послушай в SeedWave: ${label}\n${url}`;

      // 1. Always auto-copy link to clipboard immediately (works on HTTP & HTTPS!)
      const copied = await copyTextSilently(url);

      // 2. On Android APK: open native Android Share Sheet (Telegram, WhatsApp, VK, etc.)
      const nativeBridge = (window as any).SeedWaveAndroid;
      if (nativeBridge && typeof nativeBridge.shareText === 'function') {
        nativeBridge.shareText(label, shareBody);
        if (copied) showToast(`🔗 Ссылка скопирована`);
        return;
      }

      // 3. On Mobile Browser (HTTPS): open OS native Share Sheet
      if (isMobileDevice && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
          await navigator.share({ title: label, text: `Послушай в SeedWave: ${label}`, url });
          return;
        } catch (err: any) {
          if (err?.name === 'AbortError') return;
        }
      }

      // 4. Desktop & HTTP fallback: link is already copied automatically!
      showToast(copied ? `🔗 Ссылка на «${label}» скопирована` : `🔗 ${url}`);
    },
    [isMobileDevice, copyTextSilently, showToast]
  );

  useEffect(() => {
    const targetHash = pendingSharedTrackRef.current;
    if (!targetHash || tracks.length === 0) return;
    const found = tracks.find((t) => t.hash === targetHash);
    if (!found) return;
    pendingSharedTrackRef.current = null;
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('track');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    } catch {
      // ignore
    }
    playTrack(found);
    showToast(`🎵 Трек по ссылке: ${found.artist} — ${found.title}`);
  }, [tracks, playTrack, showToast]);

  const likedArtists = useMemo(() => {
    if (favoriteTracks.length === 0) return [];
    const likedIds = new Set<string>();
    const likedNames = new Set<string>();
    for (const t of favoriteTracks) {
      if (t.artistId) likedIds.add(t.artistId);
      if (t.artist) likedNames.add(t.artist.trim().toLowerCase());
    }
    return artists.filter(
      (a) => likedIds.has(a.id) || likedNames.has(a.name.trim().toLowerCase())
    );
  }, [artists, favoriteTracks]);

  const isLocalPcServer =
    typeof window !== 'undefined' &&
    !isConsumerDevice &&
    /^(localhost|127\.0\.0\.1|\[::1\]|::1)$/i.test(window.location.hostname);

  const mySeededTracks = useMemo(() => {
    const engine = engineRef.current;
    if (!engine) return [];
    if (isLocalPcServer) {
      return tracks.filter((t) => engine.hasLocalTrack(t.hash) || t.seeders.includes('server-seed'));
    }
    return tracks.filter((t) => engine.hasLocalTrack(t.hash));
  }, [tracks, telemetry.seededCount, isLocalPcServer]);

  const localTrackHashes = useMemo(() => {
    const set = new Set<string>();
    const engine = engineRef.current;
    if (!engine) return set;
    for (const t of tracks) {
      if (engine.hasLocalTrack(t.hash)) set.add(t.hash);
    }
    return set;
  }, [tracks, telemetry.seededCount]);

  const effectiveSeededCount = isLocalPcServer
    ? Math.max(mySeededTracks.length, clusterStatus?.localTracksCount || 0)
    : telemetry.seededCount;

  const selectedPcTrack = useMemo(
    () => (pcTrackHash ? trackByHash.get(pcTrackHash) : undefined) || tracks[0] || null,
    [trackByHash, tracks, pcTrackHash]
  );

  const phoneLanUrl = useMemo(() => {
    const ip = networkInfo.ips[0];
    const port = window.location.port || String(networkInfo.port);
    const space = encodeURIComponent(engineRef.current?.accountKey || 'my-space');
    if (ip) return `http://${ip}:${port}/?space=${space}`;
    return `${window.location.origin}/?space=${space}`;
  }, [networkInfo, spaceKeyInput]);

  const progressPct = useMemo(() => {
    if (!duration || duration <= 0) return 0;
    return Math.max(0, Math.min(100, (currentTime / duration) * 100));
  }, [currentTime, duration]);

  const volPct = Math.round(volume * 100);
  const currentCoverUrl = currentTrack && settings.loadCovers ? trackCovers[currentTrack.hash] : undefined;
  const isSearchPageOpen = desktopSearchOpen || Boolean(normalizedQuery);
  const isWaveFullscreen = tab === 'wave' && !isSearchPageOpen;
  const shellThemeClass = `${isWaveFullscreen ? 'wave-focus' : ''} ${navCollapsed ? 'nav-collapsed' : ''} ${
    tab === 'favorites' ? 'theme-fav' : tab === 'seeds' || tab === 'playlists' ? 'theme-mint' : ''
  }`;

  const shellInlineStyle: React.CSSProperties = ambientColors
    ? ({ ['--amb-c1' as any]: ambientColors[0], ['--amb-c2' as any]: ambientColors[1] } as React.CSSProperties)
    : {};

  const renderTrackRow = (t: SwarmTrack) => {
    const isActive = currentTrack?.hash === t.hash;
    const isLocal = engineRef.current?.hasLocalTrack(t.hash);
    const liked = favoriteHashes.has(t.hash);
    const cUrl = settings.loadCovers ? trackCovers[t.hash] : undefined;

    return (
      <div
        key={t.hash}
        className={`track-card ${isActive ? 'active' : ''}`}
        onClick={() => {
          setActiveQueue(null);
          isActive ? togglePlay() : playTrack(t);
        }}
        onContextMenu={(e) => {
          if (isMobileDevice || isTVDevice) return;
          e.preventDefault();
          setTrackCtxMenu({
            x: Math.min(e.clientX, window.innerWidth - 220),
            y: Math.min(e.clientY, window.innerHeight - 230),
            track: t,
          });
        }}
      >
        <div
          className="track-cover"
          style={{ background: cUrl ? `url(${cUrl}) center/cover` : t.coverGradient }}
        >
          {isActive && isPlaying ? <Pause size={18} /> : <Play size={18} />}
        </div>
        <div className="track-info">
          <div className="track-title">{t.title}</div>
          <div className="track-meta">
            <span
              className="artist-link"
              onClick={(e) => {
                e.stopPropagation();
                openArtistByTrack(t);
              }}
            >
              {t.artist}
            </span>
            <span>• {formatTime(t.duration)}</span>
            <span>• {formatBytes(t.size)}</span>
          </div>
        </div>
        <div className="track-seed-col">
          <span className={`seed-pill ${isLocal ? '' : 'remote'}`}>
            <Wifi size={11} />
            {isLocal ? `Сидируешь (${t.seedsCount})` : `P2P: ${t.seedsCount}`}
          </span>
        </div>
        <div className="track-actions" onClick={(e) => e.stopPropagation()}>
          <button
            className="icon-btn"
            title="Играть следующим"
            onClick={() => queuePlayNext(t)}
          >
            <ListPlus size={14} />
          </button>
          <button
            className={`icon-btn ${liked ? 'btn-liked-icon' : ''}`}
            title={liked ? 'Убрать из любимого' : 'В любимое'}
            onClick={() => handleToggleFavorite(t.hash)}
          >
            <Heart size={14} fill={liked ? 'currentColor' : 'none'} />
          </button>
          <button
            className="icon-btn"
            title="Загрузить / сменить обложку трека"
            onClick={() => {
              setCoverTargetHash(t.hash);
              coverInputRef.current?.click();
            }}
          >
            <ImageIcon size={14} />
          </button>
          {room && (
            <button
              className="icon-btn"
              title="В очередь комнаты"
              onClick={() => {
                engineRef.current?.addRoomQueue(t.hash);
                showToast(`Добавлено в очередь комнаты: ${t.title}`);
              }}
            >
              <Plus size={14} />
            </button>
          )}
          <button
            className="icon-btn"
            title="Ещё (добавить в плейлист, поделиться...)"
            onClick={() => setTrackActionSheet({ track: t })}
          >
            <MoreVertical size={15} />
          </button>
        </div>
      </div>
    );
  };

  const upNextSidebarTracks = useMemo(() => {
    if (isWaveActive) return waveQueue.slice(0, 4);
    const list = activeQueue && activeQueue.length > 0 ? activeQueue : tracks;
    if (list.length === 0) return [];
    if (!currentTrack) return list.slice(0, 4);
    const idx = list.findIndex((t) => t.hash === currentTrack.hash);
    if (idx < 0) return list.slice(0, 4);
    const out: SwarmTrack[] = [];
    for (let i = 1; i <= Math.min(4, list.length - 1); i++) {
      out.push(list[(idx + i) % list.length]);
    }
    return out;
  }, [isWaveActive, waveQueue, activeQueue, tracks, currentTrack]);

  return (
    <div className={`app-shell ${shellThemeClass}${isPageHidden ? ' app-bg-paused' : ''}`} style={shellInlineStyle}>
      <Suspense fallback={null}>

      {/* iPhone-style Left-Edge Swipe Back Visual Pill */}
      {isMobileDevice && edgeBackPx > 8 && (
        <div
          className={`ios-edge-back-pill ${edgeBackPx >= 64 ? 'ready' : ''}`}
          style={{
            transform: `translate3d(${Math.min(26, edgeBackPx * 0.34) - 18}px, -50%, 0) scale(${Math.min(1.06, 0.72 + edgeBackPx / 160)})`,
            opacity: Math.min(1, edgeBackPx / 50),
          }}
          aria-hidden="true"
        >
          <ChevronLeft size={22} />
        </div>
      )}

      {/* Permanent Dual Audio Decks (Deck A + Deck B) for true zero-cut overlapping Crossfade */}
      <audio
        ref={(el) => {
          deckARef.current = el;
          if (!audioRef.current && el) audioRef.current = el;
        }}
        crossOrigin="anonymous"
        playsInline
      />
      <audio ref={deckBRef} crossOrigin="anonymous" playsInline />
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.flac,.ogg,.m4a"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        {...({ webkitdirectory: '', directory: '' } as any)}
        style={{ display: 'none' }}
        onChange={(e) => {
          handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={coverInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          handleManualTrackCover(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      <div className="reactions-layer">
        {reactions.map((r) => (
          <div key={r.id} className="floating-emoji" style={{ left: `${r.x}%` }}>
            {r.emoji}
          </div>
        ))}
      </div>

      {toast && <div className="toast-banner">{toast}</div>}

      {updateAvailable && updateAvailable.buildHash !== updateDismissedHash && (
        <div
          style={{
            position: 'fixed',
            top: 14,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            padding: '10px 16px',
            borderRadius: 999,
            background: 'linear-gradient(135deg, rgba(255, 77, 26, 0.94), rgba(234, 88, 12, 0.94))',
            border: '1px solid rgba(255, 220, 180, 0.45)',
            boxShadow: '0 0 28px rgba(255, 77, 26, 0.55), 0 10px 30px rgba(0, 0, 0, 0.45)',
            color: '#fff',
            fontSize: 13,
            fontWeight: 600,
            maxWidth: 'calc(100vw - 24px)',
            backdropFilter: 'blur(12px)',
          }}
        >
          <span
            style={{
              width: 9,
              height: 9,
              borderRadius: '50%',
              background: '#fef08a',
              boxShadow: '0 0 10px #fef08a',
              flexShrink: 0,
            }}
          />
          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            ✨ Вышла новая версия SeedWave v{updateAvailable.version} ({updateAvailable.buildHash.slice(0, 6)})
          </span>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              border: 'none',
              borderRadius: 999,
              padding: '5px 12px',
              background: '#fff',
              color: '#c2410c',
              fontWeight: 700,
              fontSize: 12,
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            Обновить
          </button>
          <button
            type="button"
            aria-label="Скрыть"
            onClick={() => setUpdateDismissedHash(updateAvailable.buildHash)}
            style={{
              border: 'none',
              background: 'transparent',
              color: 'rgba(255,255,255,0.85)',
              cursor: 'pointer',
              padding: '0 4px',
              fontSize: 15,
              lineHeight: 1,
            }}
          >
            ×
          </button>
        </div>
      )}

      {/* FRAMELESS SEAMLESS LEFT RAIL (Yandex Music style — dissolved into canvas, no heavy boxes or borders) */}
      {!isTVDevice && (
        <aside className={`ym-rail ${navCollapsed ? 'collapsed' : ''}`}>
          {/* Top Brand + Collapse Chevron (no version text) */}
          <div className="ym-rail-brand">
            <button
              className="ym-brand-btn"
              onClick={() => {
                setGlobalSearch('');
                setDesktopSearchOpen(false);
                setTab('wave');
              }}
              title="SeedWave"
            >
              <SeedWaveLogo size={32} />
              {!navCollapsed && (
                <span className="ym-brand-text">
                  Seed<span className="brand-accent">Wave</span>
                </span>
              )}
            </button>
            <button
              className="ym-collapse-btn"
              onClick={() => setNavCollapsed((v) => !v)}
              title={navCollapsed ? 'Развернуть навигацию' : 'Свернуть навигацию'}
            >
              {navCollapsed ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
            </button>
          </div>

          {/* Primary Frameless Navigation Links */}
          <nav className="ym-nav-list" aria-label="Навигация">
            <button
              className={`ym-nav-btn ${desktopSearchOpen || normalizedQuery ? 'active' : ''}`}
              onClick={() => {
                setDesktopSearchOpen(true);
                setTimeout(() => desktopSearchInputRef.current?.focus(), 40);
              }}
              title="Поиск"
            >
              <Search size={18} />
              {!navCollapsed && <span>Поиск</span>}
            </button>

            <button
              className={`ym-nav-btn ${tab === 'wave' && !normalizedQuery && !desktopSearchOpen ? 'active' : ''}`}
              onClick={() => {
                setGlobalSearch('');
                setDesktopSearchOpen(false);
                setTab('wave');
              }}
              title="Моя волна"
            >
              <SeedWaveLogo size={18} plain />
              {!navCollapsed && <span>Моя волна</span>}
            </button>

            <button
              className={`ym-fav-card ${(tab === 'favorites' || tab === 'playlists' || tab === 'artists') && !normalizedQuery ? 'active' : ''}`}
              onClick={() => {
                setGlobalSearch('');
                setDesktopSearchOpen(false);
                setCollectionView('overview');
                setTab('favorites');
              }}
              title="Коллекция • Любимое, плейлисты и авторы"
            >
              <span className="ym-fav-thumb">
                <Heart size={13} fill="#fff" color="#fff" />
              </span>
              {!navCollapsed && (
                <span className="ym-fav-copy">
                  <span className="ym-fav-title">Коллекция</span>
                  <span className="ym-fav-sub">Любимое и плейлисты</span>
                </span>
              )}
            </button>

            <div className="ym-nav-spacer" />

            {authUser && (
              <button
                className={`ym-nav-btn ${tab === 'rooms' || tab === 'people' ? 'active' : ''}`}
                onClick={() => {
                  setGlobalSearch('');
                  setDesktopSearchOpen(false);
                  setTab('rooms');
                }}
                title="Комнаты и люди"
              >
                <Users size={18} />
                {!navCollapsed && <span>Комнаты</span>}
                {room && <span className="ym-live-dot" />}
              </button>
            )}

            <button
              className={`ym-nav-btn ${tab === 'settings' ? 'active' : ''}`}
              onClick={() => {
                setGlobalSearch('');
                setDesktopSearchOpen(false);
                setTab('settings');
              }}
              title={updateAvailable ? 'Настройки • Доступно обновление' : 'Настройки'}
            >
              <Settings size={18} />
              {!navCollapsed && <span>Настройки</span>}
              {updateAvailable && <span className="ym-live-dot" />}
            </button>

            {authUser?.isAdmin && (
              <button
                className={`ym-nav-btn ${tab === 'admin' ? 'active' : ''}`}
                onClick={() => {
                  setGlobalSearch('');
                  setDesktopSearchOpen(false);
                  setTab('admin');
                }}
                title="Админ-панель"
                style={{ color: tab === 'admin' ? '#fff' : 'rgba(251, 191, 36, 0.82)' }}
              >
                <span style={{ width: 18, textAlign: 'center', fontSize: 15, lineHeight: 1 }}>👑</span>
                {!navCollapsed && <span>Админ</span>}
              </button>
            )}
          </nav>

          {!navCollapsed && !isTVDevice && !isMobileDevice && !isAndroidApk && !isStandaloneApp && !isLocalPcServer && (
            <div className="host-promo-card">
              <div className="host-promo-title">
                Музыка на <strong>Windows</strong>
              </div>
              <div className="host-promo-sub">Стань хостом — держи сервер вместе с нами</div>
              <a
                className="host-promo-btn"
                href="/api/download/windows-installer"
                download="SeedWave-Setup.bat"
              >
                Скачать
              </a>
            </div>
          )}

          {/* Bottom Minimal Account + Luminous Status Ring around Avatar (green=online/playing, amber=idle, gray=offline) */}
          <button
            className="ym-account-row"
            onClick={() => setAuthModalOpen(true)}
            title={
              !telemetry.wsConnected
                ? 'Оффлайн • Подключение к P2P...'
                : isPlaying
                ? `${authUser ? authUser.displayName : 'Гость'} • Онлайн (слушает) • Пиры: ${telemetry.onlinePeers}`
                : `${authUser ? authUser.displayName : 'Гость'} • Не активен (пауза) • Пиры: ${telemetry.onlinePeers}`
            }
          >
            <div
              className={`ym-avatar ${
                !telemetry.wsConnected
                  ? 'avatar-ring-offline'
                  : isPlaying
                  ? 'avatar-ring-online'
                  : 'avatar-ring-idle'
              }`}
              style={{
                background: authUser?.avatarDataUrl ? `url(${authUser.avatarDataUrl}) center/cover` : 'var(--gradient)',
              }}
            >
              {!authUser?.avatarDataUrl &&
                (authUser ? (
                  <span>{authUser.displayName.slice(0, 1).toUpperCase()}</span>
                ) : (
                  <LogIn size={14} color="#fff" />
                ))}
            </div>
            {!navCollapsed && (
              <div className="ym-account-meta">
                <div className="ym-account-name">{authUser ? authUser.displayName : 'Войти'}</div>
                <div className="ym-account-sub">
                  {telemetry.wsConnected ? `P2P • ${telemetry.onlinePeers} пир.` : 'Подключение...'}
                </div>
              </div>
            )}
          </button>
        </aside>
      )}

      {/* MAIN AREA */}
      <main className="main-area">
        {/* ULTRA-CLEAN MINIMALIST TOP BAR FOR YANDEX TV (auto-hides in Cinema Mode after 15s idle) */}
        {isTVDevice && !tvCinemaIdle && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 'clamp(8px, 1.2vw, 14px)',
              marginBottom: 10,
              padding: '6px 12px',
              borderRadius: 14,
              background: 'rgba(18, 16, 22, 0.9)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              position: 'relative',
              zIndex: 20,
              flexShrink: 0,
            }}
          >
            <div className="row" style={{ gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginRight: 4 }}>
                <SeedWaveLogo size={30} />
                <span style={{ fontWeight: 800, fontSize: 'clamp(14px, 2.2vh, 17px)', letterSpacing: '-0.02em' }}>
                  Seed<span className="brand-accent">Wave</span>
                </span>
              </div>
              <button
                className={tab === 'wave' ? 'btn-primary' : 'btn-secondary'}
                style={{ padding: '6px 12px', fontSize: 'clamp(12px, 1.9vh, 14px)' }}
                onClick={() => {
                  setGlobalSearch('');
                  setTab('wave');
                }}
              >
                ▶ Экран
              </button>
              <button
                data-tv-nav="discover"
                className={tab === 'discover' ? 'btn-primary' : 'btn-secondary'}
                style={{ padding: '6px 12px', fontSize: 'clamp(12px, 1.9vh, 14px)' }}
                onClick={() => setTab('discover')}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown' && tab === 'discover') {
                    e.preventDefault();
                    const el =
                      (document.querySelector(`[data-tv-track-btn="${tvTrackCursor}"]`) as HTMLElement | null) ||
                      (document.querySelector('[data-tv-track-btn]') as HTMLElement | null);
                    if (el) el.focus({ preventScroll: true });
                  }
                }}
              >
                🎵 Треки
              </button>
              {authUser && (
                <button
                  className={tab === 'rooms' ? 'btn-primary' : 'btn-secondary'}
                  style={{ padding: '6px 12px', fontSize: 'clamp(12px, 1.9vh, 14px)' }}
                  onClick={() => setTab('rooms')}
                >
                  🎧 Комнаты {room ? '• LIVE' : ''}
                </button>
              )}
            </div>

            {/* Clean Search input on TV */}
            <div
              className="search-input-wrap"
              style={{ flex: 1, maxWidth: 'min(320px, 28vw)', padding: '4px 10px', borderRadius: 999 }}
            >
              <Search size={14} color="var(--text-muted)" />
              <input
                className="search-input"
                placeholder="Поиск треков..."
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                style={{ fontSize: 'clamp(12px, 1.9vh, 14px)' }}
              />
              {globalSearch && (
                <button className="pill-ctrl-btn" style={{ width: 22, height: 22 }} onClick={() => setGlobalSearch('')}>
                  <X size={13} />
                </button>
              )}
            </div>

            {/* Corner controls: Lyrics Karaoke + Voice + Profile + Settings */}
            <div className="row" style={{ gap: 6 }}>
              <button
                className={tvLyricsOpen ? 'btn-primary' : 'btn-secondary'}
                style={{
                  padding: '6px 11px',
                  fontSize: 'clamp(12px, 1.9vh, 14px)',
                }}
                onClick={() => {
                  setTvLyricsOpen((v) => !v);
                  if (tab !== 'wave') setTab('wave');
                }}
                title="Текст песни / Караоке"
              >
                🎤 Текст
              </button>
              <button
                className="btn-secondary"
                style={{
                  padding: '6px 11px',
                  fontSize: 'clamp(12px, 1.9vh, 14px)',
                  borderColor: 'rgba(255, 77, 26, 0.45)',
                }}
                onClick={triggerTVVoice}
                title="Голосовое управление"
              >
                🎙️ Голос
              </button>
              <button
                className="icon-btn"
                style={{ width: 36, height: 36 }}
                onClick={() => setAuthModalOpen(true)}
                title={authUser ? authUser.displayName : 'Войти'}
              >
                {authUser ? authUser.displayName.slice(0, 1).toUpperCase() : <LogIn size={16} />}
              </button>
              <button
                className={`icon-btn ${tab === 'settings' ? 'active' : ''}`}
                style={{
                  width: 36,
                  height: 36,
                  borderColor: tab === 'settings' ? 'var(--accent)' : undefined,
                }}
                onClick={() => setTab(tab === 'settings' ? 'wave' : 'settings')}
                title="Настройки"
              >
                <Settings size={16} />
              </button>
            </div>
          </div>
        )}
        {/* Desktop Top-Right Sticker Badge "2026" (shown only on My Wave!) */}
        {!isTVDevice && !isMobileDevice && tab === 'wave' && !isSearchPageOpen && (
          <button
            type="button"
            className="year-wrap-corner-badge"
            onClick={() => setYearWrapOpen(true)}
            title="Итоги года 2026"
            aria-label="Итоги года 2026"
          >
            <span className="year-wrap-sticker">
              <span>20</span>
              <span>26</span>
            </span>
          </button>
        )}

        {/* Mobile Header */}
        <div className="mobile-header">
          <div className="brand" style={{ padding: 0 }}>
            <SeedWaveLogo size={32} />
            <div>
              <h1 style={{ fontSize: 16 }}>
                Seed<span className="brand-accent">Wave</span>
              </h1>
              <div className="brand-sub">{telemetry.onlinePeers} пир. • P2P</div>
            </div>
          </div>
          <div className="row" style={{ gap: 6 }}>
            <button
              type="button"
              className="icon-btn"
              style={{
                width: 34,
                height: 34,
                position: 'relative',
                color: devices.some((d) => d.peerId !== engineRef.current?.peerId) ? '#38bdf8' : 'rgba(255,255,255,0.78)',
              }}
              onClick={() => setPcHandoffOpen(true)}
              title="Устройства и управление ТВ"
              aria-label="Устройства и управление ТВ"
            >
              <Tv size={18} />
              {devices.some((d) => d.peerId !== engineRef.current?.peerId) && (
                <span
                  style={{
                    position: 'absolute',
                    top: 5,
                    right: 5,
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: '#2ee6a8',
                  }}
                />
              )}
            </button>
            {tab === 'wave' && !isSearchPageOpen && (
              <button
                type="button"
                className="year-wrap-mobile-btn"
                onClick={() => setYearWrapOpen(true)}
                title="Итоги года 2026"
                aria-label="Итоги года 2026"
              >
                <span className="year-wrap-sticker sm">
                  <span>20</span>
                  <span>26</span>
                </span>
              </button>
            )}
            <button
              className={`icon-btn ${desktopSearchOpen || normalizedQuery ? 'active' : ''}`}
              onClick={() => {
                setDesktopSearchOpen((v) => {
                  const next = !v;
                  if (next) setTimeout(() => desktopSearchInputRef.current?.focus(), 40);
                  else setGlobalSearch('');
                  return next;
                });
              }}
              title="Поиск"
            >
              <Search size={15} />
            </button>
            <button
              className={`icon-btn ${
                !telemetry.wsConnected
                  ? 'avatar-ring-offline'
                  : isPlaying
                  ? 'avatar-ring-online'
                  : 'avatar-ring-idle'
              }`}
              onClick={() => setAuthModalOpen(true)}
              title={authUser ? authUser.displayName : 'Войти / Регистрация'}
              style={
                authUser?.avatarDataUrl
                  ? { background: `url(${authUser.avatarDataUrl}) center/cover`, borderColor: 'transparent' }
                  : authUser
                  ? { background: 'var(--gradient)', borderColor: 'transparent', fontWeight: 800, fontSize: 12 }
                  : undefined
              }
            >
              {!authUser?.avatarDataUrl &&
                (authUser ? authUser.displayName.slice(0, 1).toUpperCase() : <LogIn size={15} />)}
            </button>
          </div>
        </div>

        {/* DEDICATED YANDEX-STYLE FULL-PAGE SEARCH VIEW (opens from "Поиск" on any tab, including My Wave!) */}
        {!isTVDevice && isSearchPageOpen && (
          <div className="search-page-shell">
            {/* Large sleek pill search bar at top */}
            <div className="search-page-bar">
              <Search size={18} color="rgba(255,255,255,0.55)" />
              <input
                ref={desktopSearchInputRef}
                className="search-input"
                placeholder="Поиск треков, авторов и плейлистов..."
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setGlobalSearch('');
                    setDesktopSearchOpen(false);
                  }
                }}
              />
              {globalSearch ? (
                <button
                  className="pill-ctrl-btn"
                  style={{ width: 26, height: 26 }}
                  onClick={() => setGlobalSearch('')}
                  title="Очистить"
                >
                  <X size={15} />
                </button>
              ) : (
                <button
                  className="btn-secondary"
                  style={{ padding: '5px 11px', fontSize: 12 }}
                  onClick={() => setDesktopSearchOpen(false)}
                >
                  Закрыть
                </button>
              )}
            </div>

            {/* When query is empty: "Популярное" / "История" (like Yandex Music Search, without mood compilations) */}
            {!normalizedQuery ? (
              <div className="search-page-body">
                <div className="search-subtabs">
                  <button
                    className={`chip ${searchSubTab === 'popular' ? 'active' : ''}`}
                    onClick={() => setSearchSubTab('popular')}
                  >
                    Популярное
                  </button>
                  <button
                    className={`chip ${searchSubTab === 'history' ? 'active' : ''}`}
                    onClick={() => setSearchSubTab('history')}
                  >
                    История
                  </button>
                </div>

                {searchSubTab === 'popular' ? (
                  <>
                    {/* Playlists strip (if any exist) */}
                    {playlists.length > 0 && (
                      <section className="collection-section">
                        <div className="collection-sec-head">
                          <span className="collection-sec-title">Плейлисты</span>
                        </div>
                        <div className="collection-playlists-strip">
                          {playlists.slice(0, 10).map((pl) => {
                            const firstHash = pl.trackHashes[0];
                            const firstTrack = firstHash ? tracks.find((tr) => tr.hash === firstHash) : null;
                            const plCover =
                              pl.coverDataUrl ||
                              (firstTrack && settings.loadCovers ? trackCovers[firstTrack.hash] : undefined);
                            return (
                              <button
                                key={pl.id}
                                className="collection-pl-card"
                                onClick={() => {
                                  setDesktopSearchOpen(false);
                                  setCollectionView('playlists');
                                  setTab('favorites');
                                }}
                              >
                                <div
                                  className="collection-pl-cover"
                                  style={{
                                    background: plCover
                                      ? `url(${plCover}) center/cover`
                                      : firstTrack?.coverGradient || 'linear-gradient(135deg, #312e81, #1e1b4b)',
                                  }}
                                >
                                  {!plCover && <ListMusic size={34} color="rgba(255,255,255,0.6)" />}
                                </div>
                                <div className="collection-pl-name">{pl.name}</div>
                                <div className="collection-pl-sub">{pl.trackHashes.length} трек.</div>
                              </button>
                            );
                          })}
                        </div>
                      </section>
                    )}

                    {/* Popular tracks 2-column grid (like "Топ-100 треков" in Yandex Music Search) */}
                    <section className="collection-section">
                      <div className="collection-sec-head">
                        <div>
                          <span className="collection-sec-title">Популярные треки</span>
                          <span className="collection-sec-meta">Лучшее в библиотеке SeedWave</span>
                        </div>
                      </div>
                      <div className="collection-likes-grid">
                        {[...tracks]
                          .sort((a, b) => (favoriteHashes.has(b.hash) ? 1 : 0) - (favoriteHashes.has(a.hash) ? 1 : 0) || (b.seedsCount || 0) - (a.seedsCount || 0))
                          .slice(0, 16)
                          .map((t) => {
                            const isActive = currentTrack?.hash === t.hash;
                            const liked = favoriteHashes.has(t.hash);
                            const cUrl = settings.loadCovers ? trackCovers[t.hash] : undefined;
                            return (
                              <div
                                key={t.hash}
                                className={`collection-mini-track ${isActive ? 'active' : ''}`}
                                onClick={() => {
                                  (document.activeElement as HTMLElement | null)?.blur?.();
                                  setActiveQueue(tracks);
                                  isActive ? togglePlay() : playTrack(t);
                                }}
                              >
                                <div
                                  className="collection-mini-cover"
                                  style={{ background: cUrl ? `url(${cUrl}) center/cover` : t.coverGradient }}
                                >
                                  {isActive && isPlaying ? (
                                    <Pause size={15} color="#fff" />
                                  ) : (
                                    <Play size={15} color="#fff" style={{ marginLeft: 1 }} />
                                  )}
                                </div>
                                <div className="collection-mini-meta">
                                  <div className="collection-mini-title">{t.title}</div>
                                  <div className="collection-mini-artist">{t.artist}</div>
                                </div>
                                {authUser && (
                                  <button
                                    className={`icon-btn ${liked ? 'btn-liked-icon' : ''}`}
                                    style={{ width: 30, height: 30 }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleToggleFavorite(t.hash);
                                    }}
                                    title={liked ? 'Убрать из любимого' : 'В любимое'}
                                  >
                                    <Heart size={13} fill={liked ? 'currentColor' : 'none'} />
                                  </button>
                                )}
                                <span className="collection-mini-dur">{formatTime(t.duration)}</span>
                              </div>
                            );
                          })}
                      </div>
                    </section>
                  </>
                ) : (
                  /* Listening History (История прослушивания) */
                  <section className="collection-section">
                    <div className="collection-sec-head">
                      <div>
                        <span className="collection-sec-title">История прослушивания</span>
                        <span className="collection-sec-meta">Недавно воспроизведённые треки</span>
                      </div>
                      {recentHashes.length > 0 && (
                        <button
                          className="btn-secondary"
                          style={{ padding: '4px 10px', fontSize: 12 }}
                          onClick={() => {
                            setRecentHashes([]);
                            try {
                              localStorage.removeItem(`seedwave_listening_history:${userScopeRef.current}`);
                            } catch {}
                          }}
                        >
                          Очистить
                        </button>
                      )}
                    </div>
                    {(() => {
                      const historyTracks = recentHashes
                        .map((h) => tracks.find((tr) => tr.hash === h))
                        .filter((t): t is SwarmTrack => Boolean(t));
                      if (historyTracks.length === 0) {
                        return (
                          <div className="collection-empty">
                            История прослушивания пока пуста — включи любой трек.
                          </div>
                        );
                      }
                      return (
                        <div className="collection-likes-grid">
                          {historyTracks.map((t) => {
                            const isActive = currentTrack?.hash === t.hash;
                            const liked = favoriteHashes.has(t.hash);
                            const cUrl = settings.loadCovers ? trackCovers[t.hash] : undefined;
                            return (
                              <div
                                key={t.hash}
                                className={`collection-mini-track ${isActive ? 'active' : ''}`}
                                onClick={() => {
                                  setActiveQueue(historyTracks);
                                  isActive ? togglePlay() : playTrack(t);
                                }}
                              >
                                <div
                                  className="collection-mini-cover"
                                  style={{ background: cUrl ? `url(${cUrl}) center/cover` : t.coverGradient }}
                                >
                                  {isActive && isPlaying ? (
                                    <Pause size={15} color="#fff" />
                                  ) : (
                                    <Play size={15} color="#fff" style={{ marginLeft: 1 }} />
                                  )}
                                </div>
                                <div className="collection-mini-meta">
                                  <div className="collection-mini-title">{t.title}</div>
                                  <div className="collection-mini-artist">{t.artist}</div>
                                </div>
                                {authUser && (
                                  <button
                                    className={`icon-btn ${liked ? 'btn-liked-icon' : ''}`}
                                    style={{ width: 30, height: 30 }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleToggleFavorite(t.hash);
                                    }}
                                    title={liked ? 'Убрать из любимого' : 'В любимое'}
                                  >
                                    <Heart size={13} fill={liked ? 'currentColor' : 'none'} />
                                  </button>
                                )}
                                <span className="collection-mini-dur">{formatTime(t.duration)}</span>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })()}
                  </section>
                )}
              </div>
            ) : (
              /* Active live search results */
              <div className="search-page-body">
                {searchArtists.length > 0 && (
                  <section className="collection-section">
                    <div className="collection-sec-title">Авторы ({searchArtists.length})</div>
                    <div className="search-chips-strip">
                      {searchArtists.map((a) => (
                        <button
                          key={a.id}
                          className="chip active"
                          onClick={() => {
                            setSelectedArtistId(a.id);
                            setCollectionView('artists');
                            setTab('favorites');
                            setGlobalSearch('');
                            setDesktopSearchOpen(false);
                          }}
                        >
                          <UserCircle2 size={14} /> {a.name}
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {searchPlaylists.length > 0 && (
                  <section className="collection-section">
                    <div className="collection-sec-title">Плейлисты ({searchPlaylists.length})</div>
                    <div className="search-chips-strip">
                      {searchPlaylists.map((p) => (
                        <button
                          key={p.id}
                          className="chip"
                          onClick={() => {
                            setCollectionView('playlists');
                            setTab('favorites');
                            setGlobalSearch('');
                            setDesktopSearchOpen(false);
                          }}
                        >
                          <ListMusic size={14} /> {p.name}
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                <section className="collection-section">
                  <div className="collection-sec-title">Треки ({searchTracks.length})</div>
                  {searchTracks.length === 0 ? (
                    <div className="collection-empty">По запросу «{globalSearch}» ничего не найдено</div>
                  ) : (
                    <div className="collection-likes-grid">
                      {searchTracks.slice(0, searchLimit).map((t) => {
                        const isActive = currentTrack?.hash === t.hash;
                        const liked = favoriteHashes.has(t.hash);
                        const cUrl = settings.loadCovers ? trackCovers[t.hash] : undefined;
                        return (
                          <div
                            key={t.hash}
                            className={`collection-mini-track ${isActive ? 'active' : ''}`}
                            onClick={() => {
                              (document.activeElement as HTMLElement | null)?.blur?.();
                              setActiveQueue(searchTracks);
                              isActive ? togglePlay() : playTrack(t);
                            }}
                          >
                            <div
                              className="collection-mini-cover"
                              style={{ background: cUrl ? `url(${cUrl}) center/cover` : t.coverGradient }}
                            >
                              {isActive && isPlaying ? (
                                <Pause size={15} color="#fff" />
                              ) : (
                                <Play size={15} color="#fff" style={{ marginLeft: 1 }} />
                              )}
                            </div>
                            <div className="collection-mini-meta">
                              <div className="collection-mini-title">{t.title}</div>
                              <div className="collection-mini-artist">{t.artist}</div>
                            </div>
                            {authUser && (
                              <button
                                className={`icon-btn ${liked ? 'btn-liked-icon' : ''}`}
                                style={{ width: 30, height: 30 }}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleToggleFavorite(t.hash);
                                }}
                                title={liked ? 'Убрать из любимого' : 'В любимое'}
                              >
                                <Heart size={13} fill={liked ? 'currentColor' : 'none'} />
                              </button>
                            )}
                            <span className="collection-mini-dur">{formatTime(t.duration)}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {searchTracks.length > searchLimit && (
                    <div style={{ display: 'flex', justifyContent: 'center', marginTop: 14 }}>
                      <button
                        className="btn-secondary"
                        onClick={() => setSearchLimit((n) => n + 60)}
                      >
                        Показать ещё ({Math.min(60, searchTracks.length - searchLimit)} из {searchTracks.length - searchLimit})
                      </button>
                    </div>
                  )}
                </section>
              </div>
            )}
          </div>
        )}

        {/* Folder Import Progress Banner */}
        {importProgress && (
          <div className="transfer-bar">
            <div className="transfer-top">
              <span>
                📁 Импорт папки: {importProgress.done + 1} / {importProgress.total} • {importProgress.label}
              </span>
              <span>{Math.round(((importProgress.done + 1) / Math.max(1, importProgress.total)) * 100)}%</span>
            </div>
            <div className="progress-track">
              <div
                className="progress-fill"
                style={{ width: `${Math.round(((importProgress.done + 1) / Math.max(1, importProgress.total)) * 100)}%` }}
              />
            </div>
          </div>
        )}

        {/* Active P2P Chunk Transfer Banner */}
        {transfer && (
          <div className="transfer-bar">
            <div className="transfer-top">
              <span>
                ⚡ Загрузка из P2P ({transfer.transport === 'webrtc' ? 'WebRTC Direct' : 'P2P Relay'}): кусок{' '}
                {transfer.receivedChunks} / {transfer.totalChunks}
              </span>
              <span>{formatBytes(transfer.speedBps)}/с</span>
            </div>
            <div className="progress-track">
              <div
                className="progress-fill"
                style={{ width: `${Math.round((transfer.receivedChunks / Math.max(1, transfer.totalChunks)) * 100)}%` }}
              />
            </div>
          </div>
        )}

        {/* TAB: MY WAVE (On TV: 100% responsive Full-Screen Cover View for ALL TV inches/resolutions) */}
        {tab === 'wave' && isTVDevice && (
          (() => {
            const tvCoverUrl = currentTrack && settings.loadCovers ? trackCovers[currentTrack.hash] : undefined;
            const isCurFav = currentTrack ? favorites.some((f) => f.hash === currentTrack.hash) : false;
            const pct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
            return (
              <div
                style={{
                  position: 'relative',
                  height: 'calc(100vh - 82px)',
                  maxHeight: 'calc(100vh - 82px)',
                  borderRadius: 20,
                  overflow: 'hidden',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: 'clamp(14px, 3vh, 36px) clamp(18px, 4vw, 56px)',
                  background: tvCoverUrl
                    ? `linear-gradient(180deg, rgba(10,10,14,0.72) 0%, rgba(10,10,14,0.88) 100%), url(${tvCoverUrl}) center/cover no-repeat`
                    : currentTrack?.coverGradient || 'linear-gradient(145deg, #1b151a 0%, #0e0d12 100%)',
                  border: '1px solid rgba(255,255,255,0.08)',
                }}
              >
                {currentTrack ? (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 'clamp(20px, 4vw, 56px)',
                      width: '100%',
                      maxWidth: 1080,
                      maxHeight: '100%',
                    }}
                  >
                    {/* Responsive Square Cover Art (fits 24" 720p to 75" 4K without overflow!) */}
                    <div
                      style={{
                        width: 'min(52vh, 34vw, 340px)',
                        height: 'min(52vh, 34vw, 340px)',
                        borderRadius: 'clamp(14px, 2.6vh, 24px)',
                        background: tvCoverUrl
                          ? `url(${tvCoverUrl}) center/cover no-repeat`
                          : currentTrack.coverGradient,
                        border: '2px solid rgba(255,255,255,0.16)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {!tvCoverUrl && <Music2 size={72} color="rgba(255,255,255,0.85)" />}
                    </div>

                    {/* Right side: Title, Artist, Progress, Big D-Pad Remote Controls */}
                    <div
                      style={{
                        flex: 1,
                        minWidth: 0,
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'center',
                      }}
                    >
                      <div
                        style={{
                          fontSize: 'clamp(22px, 4.8vh, 42px)',
                          fontWeight: 800,
                          color: '#fff',
                          lineHeight: 1.15,
                          marginBottom: 'clamp(4px, 1vh, 10px)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {currentTrack.title}
                      </div>
                      <div
                        style={{
                          fontSize: 'clamp(14px, 2.6vh, 22px)',
                          color: 'rgba(255,255,255,0.75)',
                          marginBottom: 'clamp(14px, 3vh, 26px)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {currentTrack.artist}
                      </div>

                      {/* Clean progress bar */}
                      <div style={{ width: '100%', marginBottom: 'clamp(14px, 3vh, 26px)' }}>
                        <div
                          style={{
                            height: 6,
                            borderRadius: 999,
                            background: 'rgba(255,255,255,0.18)',
                            overflow: 'hidden',
                          }}
                        >
                          <div
                            style={{
                              width: `${pct}%`,
                              height: '100%',
                              background: '#ff4d1a',
                            }}
                          />
                        </div>
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            fontSize: 'clamp(11px, 1.8vh, 14px)',
                            color: 'rgba(255,255,255,0.65)',
                            marginTop: 6,
                          }}
                        >
                          <span>{formatTime(currentTime)}</span>
                          <span>{formatTime(duration)}</span>
                        </div>
                      </div>

                      {/* TV Cinema Mode Screensaver Clock + Artist Portrait Overlay */}
                      {tvCinemaIdle && (
                        <div className="tv-cinema-clock-bar">
                          <div className="tv-cinema-time">{cinemaClock}</div>
                          <div className="tv-cinema-date">
                            {new Date().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })}
                          </div>
                        </div>
                      )}

                      {/* Responsive D-Pad Remote Controls (auto-hidden in TV Cinema Mode after 15s idle) */}
                      {!tvCinemaIdle && (
                      <div className="row" style={{ gap: 'clamp(10px, 1.8vw, 18px)', alignItems: 'center' }}>
                        {authUser && (
                          <button
                            className="btn-secondary"
                            style={{
                              width: 'clamp(42px, 7.6vh, 56px)',
                              height: 'clamp(42px, 7.6vh, 56px)',
                              borderRadius: '50%',
                              padding: 0,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                            title="Не моё"
                            onClick={() => {
                              handleDislikeTrack(currentTrack.hash);
                            }}
                          >
                            <HeartOff
                              size={19}
                              fill={currentTrack && dislikedSet.has(currentTrack.hash) ? '#ff4d6d' : 'none'}
                              color={currentTrack && dislikedSet.has(currentTrack.hash) ? '#ff4d6d' : 'currentColor'}
                            />
                          </button>
                        )}
                        <button
                          className="btn-secondary"
                          style={{
                            width: 'clamp(48px, 8.8vh, 64px)',
                            height: 'clamp(48px, 8.8vh, 64px)',
                            borderRadius: '50%',
                            padding: 0,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                          title="Предыдущий трек"
                          onClick={() => (isWaveActive ? playPrevWaveTrack() : playAdjacent(-1))}
                        >
                          <SkipBack size={22} />
                        </button>
                        <button
                          data-tv-wave-play="1"
                          className="btn-primary"
                          style={{
                            width: 'clamp(58px, 11vh, 80px)',
                            height: 'clamp(58px, 11vh, 80px)',
                            borderRadius: '50%',
                            padding: 0,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                          title={isPlaying ? 'Пауза' : 'Играть'}
                          onClick={togglePlay}
                        >
                          {isPlaying ? <Pause size={28} /> : <Play size={28} style={{ marginLeft: 3 }} />}
                        </button>
                        <button
                          className="btn-secondary"
                          style={{
                            width: 'clamp(48px, 8.8vh, 64px)',
                            height: 'clamp(48px, 8.8vh, 64px)',
                            borderRadius: '50%',
                            padding: 0,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                          title="Следующий трек"
                          onClick={() => (isWaveActive ? playNextWaveTrack() : playAdjacent(1))}
                        >
                          <SkipForward size={22} />
                        </button>
                        {authUser && (
                          <button
                            className="btn-secondary"
                            style={{
                              width: 'clamp(42px, 7.6vh, 56px)',
                              height: 'clamp(42px, 7.6vh, 56px)',
                              borderRadius: '50%',
                              padding: 0,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: isCurFav ? '#ff4d6d' : undefined,
                            }}
                            title="В любимое"
                            onClick={() => handleToggleFavorite(currentTrack.hash)}
                          >
                            <Heart size={19} fill={isCurFav ? '#ff4d6d' : 'none'} />
                          </button>
                        )}
                      </div>
                      )}

                      {tvLyricsOpen && (
                        <LyricsPanel
                          track={currentTrack}
                          currentTime={currentTime}
                          duration={duration}
                          getAudioTime={() => audioRef.current?.currentTime ?? currentTime}
                          mode="tv"
                        />
                      )}

                      {!tvCinemaIdle && !tvLyricsOpen && (
                        <div
                          className="row"
                          style={{
                            marginTop: 'clamp(12px, 2.2vh, 20px)',
                            gap: 8,
                            flexWrap: 'wrap',
                          }}
                        >
                          {(
                            [
                              { id: 'mix', label: '✨ Микс' },
                              { id: 'discovery', label: '🧭 Незнакомое' },
                              { id: 'chill', label: '🌙 Спокойнее' },
                              { id: 'energetic', label: '🔥 Бодрее' },
                            ] as const
                          ).map((mode) => (
                            <button
                              key={mode.id}
                              className={`chip ${isWaveActive && waveCharacter === mode.id && waveLanguage === 'all' ? 'active' : ''}`}
                              style={{ padding: '7px 14px', fontSize: 'clamp(12px, 1.9vh, 15px)' }}
                              onClick={() => {
                                setActiveArtistWaveId(null);
                                setActiveQueue(null);
                                setWaveLanguage('all');
                                setWaveCharacter(mode.id);
                                setIsWaveActive(true);
                                const nextPool = buildWaveQueue(
                                  {
                                    tracks,
                                    currentHash: currentTrack?.hash || null,
                                    character: mode.id,
                                    language: 'all',
                                    unheardOnly: waveUnheardOnly,
                                    playlists,
                                    playCounts: listeningStats.trackSeconds,
                                    lastPlayedAt: listeningStats.lastPlayedAt,
                                    favoriteHashes,
                                    dislikedHashes: dislikedSet,
                                    recentHashes: [],
                                    signals: waveSignals,
                                  },
                                  5
                                );
                                if (nextPool[0]) playTrack(nextPool[0], { keepWave: true });
                                showToast(`🌊 Моя волна: ${mode.label}`);
                              }}
                            >
                              {mode.label}
                            </button>
                          ))}
                          <button
                            className={`chip ${isWaveActive && waveLanguage === 'ru' ? 'active' : ''}`}
                            style={{ padding: '7px 14px', fontSize: 'clamp(12px, 1.9vh, 15px)' }}
                            onClick={() => {
                              const nextLang = waveLanguage === 'ru' ? 'all' : 'ru';
                              setActiveArtistWaveId(null);
                              setActiveQueue(null);
                              setWaveLanguage(nextLang);
                              setIsWaveActive(true);
                              const nextPool = buildWaveQueue(
                                {
                                  tracks,
                                  currentHash: currentTrack?.hash || null,
                                  character: waveCharacter,
                                  language: nextLang,
                                  unheardOnly: waveUnheardOnly,
                                  playlists,
                                  playCounts: listeningStats.trackSeconds,
                                  lastPlayedAt: listeningStats.lastPlayedAt,
                                  favoriteHashes,
                                  dislikedHashes: dislikedSet,
                                  recentHashes: [],
                                  signals: waveSignals,
                                },
                                5
                              );
                              if (nextPool[0]) playTrack(nextPool[0], { keepWave: true });
                              showToast(nextLang === 'ru' ? '🇷🇺 Волна: Русское' : '🌊 Волна: Все языки');
                            }}
                          >
                            🇷🇺 Русское
                          </button>
                          <button
                            className={`chip ${isWaveActive && waveLanguage === 'foreign' ? 'active' : ''}`}
                            style={{ padding: '7px 14px', fontSize: 'clamp(12px, 1.9vh, 15px)' }}
                            onClick={() => {
                              const nextLang = waveLanguage === 'foreign' ? 'all' : 'foreign';
                              setActiveArtistWaveId(null);
                              setActiveQueue(null);
                              setWaveLanguage(nextLang);
                              setIsWaveActive(true);
                              const nextPool = buildWaveQueue(
                                {
                                  tracks,
                                  currentHash: currentTrack?.hash || null,
                                  character: waveCharacter,
                                  language: nextLang,
                                  unheardOnly: waveUnheardOnly,
                                  playlists,
                                  playCounts: listeningStats.trackSeconds,
                                  lastPlayedAt: listeningStats.lastPlayedAt,
                                  favoriteHashes,
                                  dislikedHashes: dislikedSet,
                                  recentHashes: [],
                                  signals: waveSignals,
                                },
                                5
                              );
                              if (nextPool[0]) playTrack(nextPool[0], { keepWave: true });
                              showToast(nextLang === 'foreign' ? '🌍 Волна: Иностранное' : '🌊 Волна: Все языки');
                            }}
                          >
                            🌍 Иностранное
                          </button>
                          <button
                            className="chip"
                            style={{ padding: '7px 14px', fontSize: 'clamp(12px, 1.9vh, 15px)' }}
                            onClick={() => {
                              setActiveArtistWaveId(null);
                              setActiveQueue(null);
                              setIsWaveActive(true);
                              setWaveSessionSeed(Math.floor(Math.random() * 1000000));
                              playNextWaveTrack();
                              showToast('🎲 Волна встряхнута!');
                            }}
                          >
                            🎲 Встряхнуть
                          </button>
                        </div>
                      )}

                      {!tvCinemaIdle && !tvLyricsOpen && (
                      <div style={{ marginTop: 'clamp(10px, 1.8vh, 16px)', fontSize: 'clamp(11px, 1.7vh, 13px)', color: 'rgba(255,255,255,0.48)' }}>
                        Пульт Яндекса: ◀ ▶ навигация • OK пауза/выбор • CH+/CH− трек • Назад на экран
                      </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 'clamp(10px, 2.2vh, 18px)' }}>
                    <div
                      style={{
                        width: 'clamp(88px, 18vh, 140px)',
                        height: 'clamp(88px, 18vh, 140px)',
                        borderRadius: 28,
                        background: 'linear-gradient(135deg, #ff4d1a, #f59e0b)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Music2 size={54} color="#fff" />
                    </div>
                    <h2 style={{ fontSize: 'clamp(22px, 4.4vh, 34px)', margin: 0 }}>SeedWave ТВ</h2>
                    <div style={{ fontSize: 'clamp(13px, 2.2vh, 17px)', color: 'var(--text-muted)' }}>
                      Нажми «Включить музыку» или выбери трек во вкладке «Треки»
                    </div>
                    <button
                      data-tv-wave-play="1"
                      className="btn-primary"
                      style={{ padding: 'clamp(10px, 2vh, 14px) 28px', fontSize: 'clamp(14px, 2.4vh, 18px)', borderRadius: 999 }}
                      onClick={() => {
                        if (tracks.length > 0) {
                          setActiveArtistWaveId(null);
                          setActiveQueue(null);
                          setIsWaveActive(true);
                          playNextWaveTrack();
                        } else {
                          showToast('В библиотеке пока нет треков');
                        }
                      }}
                    >
                      <Play size={18} /> Включить Мою волну
                    </button>
                  </div>
                )}
              </div>
            );
          })()
        )}

        {(!isSearchPageOpen || isTVDevice) && (
        <>
        {tab === 'wave' && !isTVDevice && (
          <MyWaveView
            analyser={analyserState}
            currentTrack={currentTrack}
            coverUrl={currentCoverUrl}
            currentArtistAvatar={currentWaveArtistPhoto}
            activeArtistWaveName={
              activeArtistWaveId ? artists.find((a) => a.id === activeArtistWaveId)?.name || null : null
            }
            onClearArtistWave={() => {
              setActiveArtistWaveId(null);
              setActiveQueue(null);
            }}
            ambientColors={ambientColors}
            isPlaying={isPlaying}
            isWaveActive={isWaveActive}
            waveCharacter={waveCharacter}
            waveHasTracks={waveQueue.length > 0 || (isWaveActive && Boolean(currentTrack))}
            enable3D={!isTVDevice && settings.enable3DAnimations}
            isTVMode={isTVDevice}
            currentTime={currentTime}
            duration={duration}
            volume={volume}
            isLiked={Boolean(currentTrack && favoriteHashes.has(currentTrack.hash))}
          isDisliked={Boolean(currentTrack && dislikedSet.has(currentTrack.hash))}
            canRate={Boolean(authUser)}
            activeArtistWaveId={activeArtistWaveId}
            waveArtists={artists.slice(0, 8).map((a) => {
              const aTrack = tracks.find(
                (tr) => tr.artistId === a.id || tr.artist.trim().toLowerCase() === a.name.trim().toLowerCase()
              );
              return {
                id: a.id,
                name: a.name,
                coverUrl: a.avatarDataUrl || (aTrack && settings.loadCovers ? trackCovers[aTrack.hash] : undefined),
              };
            })}
            onStartVoice={isTVDevice ? triggerTVVoice : undefined}
            onStartOrToggleWave={() => {
              if (!isWaveActive || !currentTrack) playNextWaveTrack();
              else togglePlay();
            }}
            onSeek={handleSeek}
            onChangeVolume={setVolume}
            onSelectArtistWave={(artistId, artistName) => {
              const artistTracks = tracks.filter(
                (tr) =>
                  !dislikedSet.has(tr.hash) &&
                  (tr.artistId === artistId || tr.artist.trim().toLowerCase() === artistName.trim().toLowerCase())
              );
              if (artistTracks.length === 0) {
                showToast(`У исполнителя ${artistName} пока нет треков`);
                return;
              }
              const shuffled = [...artistTracks].sort(() => Math.random() - 0.5);
              setActiveArtistWaveId(artistId);
              setActiveQueue(shuffled);
              playTrack(shuffled[0], { keepWave: false });
              showToast(`🎵 Волна в стиле ${artistName}`);
            }}
            onShakeWave={() => {
              setActiveArtistWaveId(null);
              const freshSeed = Math.floor(Math.random() * 1_000_000);
              setWaveSessionSeed(freshSeed);
              const nextPool = buildWaveQueue(
                {
                  tracks,
                  currentHash: currentTrack?.hash || null,
                  character: waveCharacter,
                  favoriteHashes,
                  dislikedHashes: dislikedSet,
                  recentHashes: [],
                  sessionSeed: freshSeed,
                  signals: waveSignals,
                },
                10
              );
              if (nextPool[0]) {
                playTrack(nextPool[0], { keepWave: true });
                showToast('✨ Волна встряхнута');
              } else {
                showToast('Нет доступных треков для обновления волны');
              }
            }}
            onToggleLike={() => {
              if (currentTrack) handleToggleFavorite(currentTrack.hash);
            }}
            onOpenRooms={() => setTab('rooms')}
            onCreateRoom={() => {
              if (!room && authUser) {
                const defaultName = `Эфир ${authUser.displayName}`;
                engineRef.current?.createRoom({
                  name: defaultName,
                  password: '',
                  isPrivate: false,
                  onlyHostControls: false,
                  currentTrackHash: currentTrack?.hash || null,
                  isPlaying,
                  position: audioRef.current?.currentTime || 0,
                });
                showToast(`📻 Эфир «${defaultName}» создан`);
              }
              setTab('rooms');
            }}
            onOpenHandoff={() => setTab('handoff')}
            onOpenPlayer={() => {
              if (currentTrack && isMobileDevice) setPlayerOpen(true);
            }}
            waveLanguage={waveLanguage}
            waveUnheardOnly={waveUnheardOnly}
            waveSeedTrack={waveSeedTrack}
            waveTrackReason={waveTrackReason}
            onChangeLanguage={(lang) => {
              setWaveLanguage(lang);
              localStorage.setItem('seedwave_wave_lang', lang);
              setWaveSeedTrackHash(null);
              const nextPool = buildWaveQueue(
                {
                  tracks,
                  currentHash: null,
                  character: waveCharacter,
                  language: lang,
                  unheardOnly: waveUnheardOnly,
                  playlists,
                  playCounts: listeningStats.trackSeconds,
                  favoriteHashes,
                  dislikedHashes: dislikedSet,
                  recentHashes: [],
                  signals: waveSignals,
                },
                5
              );
              if (nextPool[0]) playTrack(nextPool[0], { keepWave: true });
            }}
            onToggleUnheardOnly={() => {
              const nextVal = !waveUnheardOnly;
              setWaveUnheardOnly(nextVal);
              setWaveSeedTrackHash(null);
              const nextPool = buildWaveQueue(
                {
                  tracks,
                  currentHash: null,
                  character: waveCharacter,
                  language: waveLanguage,
                  unheardOnly: nextVal,
                  playlists,
                  playCounts: listeningStats.trackSeconds,
                  favoriteHashes,
                  dislikedHashes: dislikedSet,
                  recentHashes: [],
                  signals: waveSignals,
                },
                5
              );
              if (nextPool[0]) playTrack(nextPool[0], { keepWave: true });
              showToast(nextVal ? '✨ Только треки, которые ты ещё не слышал' : 'Фильтр «Ещё не слышал» выключен');
            }}
            onClearSeedTrack={() => {
              setWaveSeedTrackHash(null);
              showToast('Возврат к общей «Моей волне»');
            }}
            onOpenArtistMixer={() => setMultiArtistModalOpen(true)}
            lyricsMode={waveLyricsInline}
            getAudioTime={() => audioRef.current?.currentTime ?? currentTime}
            onOpenLyrics={() => setWaveLyricsInline((v) => !v)}
            onOpenCarMode={() => setCarModeOpen(true)}
            onShareTrack={handleShareTrack}
            onAddToPlaylist={(tr) => setTrackActionSheet({ track: tr })}
            onOpenTrackPlaylist={(tr) => {
              const targetPl =
                playlists.find((p) => p.artistId && p.trackHashes.includes(tr.hash)) ||
                playlists.find((p) => p.trackHashes.includes(tr.hash)) ||
                null;
              if (targetPl) {
                setSelectedPlaylistId(targetPl.id);
                setTab('favorites');
                setCollectionView('playlists');
              } else {
                const art =
                  artistLookup.byId.get(tr.artistId || '') ||
                  artistLookup.byName.get(tr.artist.trim().toLowerCase());
                if (art) {
                  setSelectedArtistId(art.id);
                  setTab('favorites');
                  setCollectionView('artists');
                }
              }
            }}
            onOpenArtistByName={(artName, tr) => {
              const lower = artName.trim().toLowerCase();
              const found =
                artistLookup.byName.get(lower) ||
                artists.find((a) => a.name.trim().toLowerCase() === lower) ||
                (tr ? artistLookup.byId.get(tr.artistId || '') : undefined);
              if (found) {
                setSelectedArtistId(found.id);
                setTab('favorites');
                setCollectionView('artists');
              }
            }}
            onCycleSleepTimer={cycleSleepTimer}
            sleepRemainingMin={sleepRemainingMin}
            sleepAtTrackEnd={sleepAtTrackEnd}
            onToggleSleepAtTrackEnd={() => {
              setSleepAtTrackEnd((v) => {
                const next = !v;
                showToast(next ? '🌙 Остановится в конце этого трека' : 'Таймер конца трека отменён');
                return next;
              });
            }}
            waveHistoryTracks={waveHistoryRef.current.stack
              .slice()
              .reverse()
              .map((h: string) => trackByHash.get(h))
              .filter((x: SwarmTrack | undefined): x is SwarmTrack => Boolean(x))}
            onPlayHistoryTrack={(ht) => playTrack(ht, { keepWave: true })}
            onDislike={() => {
              if (currentTrack) {
                engineRef.current?.addDislike(currentTrack.hash);
                playNextWaveTrack();
                showToast('👎 Скрыто из «Моей волны»');
              }
            }}
            onChangeCharacter={(c) => {
              setActiveArtistWaveId(null);
              setWaveCharacter(c);
              if (isWaveActive || activeArtistWaveId) {
                const nextPool = buildWaveQueue(
                  {
                    tracks,
                    currentHash: null,
                    character: c,
                    favoriteHashes,
                    dislikedHashes: dislikedSet,
                    recentHashes: [],
                    signals: waveSignals,
                  },
                  5
                );
                if (nextPool[0]) playTrack(nextPool[0], { keepWave: true });
                else {
                  audioRef.current?.pause();
                  setIsPlaying(false);
                }
              }
            }}
            onNextWave={playNextWaveTrack}
            onPrevWave={playPrevWaveTrack}
          />
        )}

        {/* TAB: DISCOVER / TRACKS ON YANDEX TV (Virtualized 10-Row Sliding Window — 0ms lag, 0 freezes even with 1000+ tracks!) */}
        {tab === 'discover' && isTVDevice && (() => {
          const TV_WINDOW = 10;
          const total = tracks.length;
          const safeCursor = Math.max(0, Math.min(Math.max(0, total - 1), tvTrackCursor));
          const winStart = Math.max(0, Math.min(Math.max(0, total - TV_WINDOW), safeCursor - 4));
          const winEnd = Math.min(total, winStart + TV_WINDOW);
          const visibleSlice = tracks.slice(winStart, winEnd);

          const focusTvRow = (nextIdx: number, kind: 'track' | 'like' = 'track') => {
            const clamped = Math.max(0, Math.min(total - 1, nextIdx));
            setTvTrackCursor(clamped);
            window.requestAnimationFrame(() => {
              const sel = kind === 'like' ? `[data-tv-like-btn="${clamped}"]` : `[data-tv-track-btn="${clamped}"]`;
              const el = document.querySelector(sel) as HTMLElement | null;
              if (el) el.focus({ preventScroll: true });
            });
          };

          return (
            <div className="tv-tracks-shell">
              <div className="tv-tracks-head">
                <h2>
                  Треки {total > 0 ? `• ${safeCursor + 1} / ${total}` : '(0)'}
                </h2>
                <span className="tv-tracks-hint">↑↓ листать • OK играть/пауза • → лайк</span>
              </div>
              {total === 0 ? (
                <div className="panel-card" style={{ textAlign: 'center', padding: 36, color: 'var(--text-muted)' }}>
                  В библиотеке пока нет треков
                </div>
              ) : (
                <div className="tv-tracks-list">
                  {visibleSlice.map((t, offset) => {
                    const idx = winStart + offset;
                    const isActive = currentTrack?.hash === t.hash;
                    const liked = favoriteHashes.has(t.hash);
                    const cUrl = settings.loadCovers ? trackCovers[t.hash] : undefined;
                    return (
                      <div key={t.hash} className={`tv-track-row ${isActive ? 'active' : ''}`}>
                        <button
                          data-tv-track-btn={idx}
                          className="tv-track-main-btn"
                          onFocus={() => setTvTrackCursor(idx)}
                          onKeyDown={(e) => {
                            if (e.key === 'ArrowDown') {
                              e.preventDefault();
                              if (idx < total - 1) focusTvRow(idx + 1, 'track');
                            } else if (e.key === 'ArrowUp') {
                              e.preventDefault();
                              if (idx === 0) {
                                const nav = document.querySelector('[data-tv-nav="discover"]') as HTMLElement | null;
                                if (nav) nav.focus();
                              } else {
                                focusTvRow(idx - 1, 'track');
                              }
                            } else if (e.key === 'PageDown' || e.key === 'ChannelDown') {
                              e.preventDefault();
                              focusTvRow(idx + TV_WINDOW, 'track');
                            } else if (e.key === 'PageUp' || e.key === 'ChannelUp') {
                              e.preventDefault();
                              focusTvRow(idx - TV_WINDOW, 'track');
                            } else if (e.key === 'ArrowRight' && authUser) {
                              e.preventDefault();
                              const likeBtn = document.querySelector(`[data-tv-like-btn="${idx}"]`) as HTMLElement | null;
                              if (likeBtn) likeBtn.focus({ preventScroll: true });
                            }
                          }}
                          onClick={() => {
                            setActiveQueue(tracks);
                            isActive ? togglePlay() : playTrack(t);
                          }}
                        >
                          <span
                            className="tv-track-cover"
                            style={{ background: cUrl ? `url(${cUrl}) center/cover` : t.coverGradient }}
                          >
                            {isActive && isPlaying ? (
                              <Pause size={20} color="#fff" />
                            ) : (
                              <Play size={20} color="#fff" style={{ marginLeft: 2 }} />
                            )}
                          </span>
                          <span className="tv-track-copy">
                            <span className="tv-track-title">{t.title}</span>
                            <span className="tv-track-artist">{t.artist}</span>
                          </span>
                          <span className="tv-track-dur">{formatTime(t.duration)}</span>
                        </button>

                        {authUser && (
                          <button
                            data-tv-like-btn={idx}
                            className={`tv-track-like-btn ${liked ? 'liked' : ''}`}
                            title={liked ? 'Убрать из любимого' : 'В любимое'}
                            onFocus={() => setTvTrackCursor(idx)}
                            onKeyDown={(e) => {
                              if (e.key === 'ArrowLeft') {
                                e.preventDefault();
                                const rowBtn = document.querySelector(`[data-tv-track-btn="${idx}"]`) as HTMLElement | null;
                                if (rowBtn) rowBtn.focus({ preventScroll: true });
                              } else if (e.key === 'ArrowDown') {
                                e.preventDefault();
                                if (idx < total - 1) focusTvRow(idx + 1, 'like');
                              } else if (e.key === 'ArrowUp') {
                                e.preventDefault();
                                if (idx === 0) {
                                  const nav = document.querySelector('[data-tv-nav="discover"]') as HTMLElement | null;
                                  if (nav) nav.focus();
                                } else {
                                  focusTvRow(idx - 1, 'like');
                                }
                              }
                            }}
                            onClick={() => handleToggleFavorite(t.hash)}
                          >
                            <Heart size={20} fill={liked ? '#ff4d6d' : 'none'} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()}

        {/* TAB: COLLECTION (Yandex-Music-Style Hub: Мне нравится + Исполнители + Мои плейлисты) */}
        {tab === 'favorites' && (
          <div className="collection-hub">
            {collectionView === 'overview' && (
              <div className="collection-head">
                <div>
                  <h2 className="collection-title">Коллекция</h2>
                </div>
              </div>
            )}

            {collectionView === 'overview' && (
              <div className="ym-col-overview">
                {/* Orange Wave by Collection Banner (Screen 3) */}
                <button
                  type="button"
                  className="ym-col-wave-banner"
                  onClick={() => {
                    setWaveCharacter('mix');
                    setWaveSeedTrackHash(null);
                    setIsWaveActive(true);
                    setTab('wave');
                    const pool = favoriteTracks.length > 0 ? favoriteTracks : tracks;
                    if (pool.length > 0) {
                      playTrack(pool[Math.floor(Math.random() * pool.length)], { keepWave: true });
                    }
                  }}
                >
                  <span className="ym-col-wave-sub">Моя волна по коллекции</span>
                  <span className="ym-col-wave-main">
                    <Play size={18} fill="#fff" color="#fff" /> Коллекция
                  </span>
                </button>

                {/* 1. Мне нравится > (3-row horizontal snap columns like Yandex Music Screen 3) */}
                {authUser && (
                  <section className="ym-col-sec">
                    <button
                      type="button"
                      className="ym-col-sec-head"
                      onClick={() => setCollectionView('likes')}
                    >
                      <span className="ym-col-heart-badge">
                        <Heart size={24} fill="#fff" color="#fff" />
                      </span>
                      <span className="ym-col-sec-titles">
                        <span className="ym-col-sec-title">
                          Мне нравится <ChevronRight size={20} color="rgba(255,255,255,0.65)" />
                        </span>
                        <span className="ym-col-sec-sub">
                          {favoriteTracks.length} трек. • {favoriteTotalMin} мин
                        </span>
                      </span>
                    </button>

                    {favoriteTracks.length === 0 ? (
                      <div className="collection-empty">
                        Нажимай ❤️ на понравившихся треках — они появятся здесь.
                      </div>
                    ) : (
                      <div className="ym-col-cols-strip">
                        {Array.from({ length: Math.ceil(Math.min(favoriteTracks.length, 15) / 3) }).map((_, colIdx) => (
                          <div key={colIdx} className="ym-col-track-col">
                            {favoriteTracks.slice(colIdx * 3, colIdx * 3 + 3).map((t) => {
                              const isActive = currentTrack?.hash === t.hash;
                              const cUrl = settings.loadCovers ? trackCovers[t.hash] : undefined;
                              const isDl = downloadedHashes.has(t.hash);
                              return (
                                <div
                                  key={t.hash}
                                  className={`ym-col-track-row ${isActive ? 'active' : ''}`}
                                  onClick={() => {
                                    setActiveQueue(favoriteTracks);
                                    isActive ? togglePlay() : playTrack(t);
                                  }}
                                >
                                  <div
                                    className="ym-col-track-cover"
                                    style={{ background: cUrl ? `url(${cUrl}) center/cover` : t.coverGradient }}
                                  />
                                  <div className="ym-col-track-meta">
                                    <div className="ym-col-track-title">{t.title}</div>
                                    <div className="ym-col-track-artist">{t.artist}</div>
                                  </div>
                                  {isDl && <Download size={14} color="#2ee6a8" style={{ flexShrink: 0 }} />}
                                  <button
                                    type="button"
                                    className="ym-pl-more-btn"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setTrackActionSheet({ track: t });
                                    }}
                                    aria-label="Меню трека"
                                  >
                                    <MoreVertical size={17} />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                )}

                {/* 2. Мой 2026 > (Only shown once the current account has real listening history!) */}
                {(() => {
                  const topTracks = Object.entries(listeningStats.trackSeconds)
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 12)
                    .map(([hash, sec]) => ({ track: trackByHash.get(hash), sec }))
                    .filter((x): x is { track: SwarmTrack; sec: number } => Boolean(x.track));
                  if (topTracks.length === 0 && listeningStats.totalSeconds < 60) return null;
                  return (
                    <section className="ym-col-sec">
                      <button
                        type="button"
                        className="ym-col-sec-head"
                        onClick={() => setYearWrapOpen(true)}
                      >
                        <span className="ym-col-2026-badge">
                          <span>20</span>
                          <span>26</span>
                        </span>
                        <span className="ym-col-sec-titles">
                          <span className="ym-col-sec-title">
                            Мой 2026 <ChevronRight size={20} color="rgba(255,255,255,0.65)" />
                          </span>
                          <span className="ym-col-sec-sub">Это всё — музыка вашего года</span>
                        </span>
                      </button>

                      {topTracks.length > 0 && (
                        <div className="ym-col-cols-strip">
                          {Array.from({ length: Math.ceil(topTracks.length / 3) }).map((_, colIdx) => (
                            <div key={colIdx} className="ym-col-track-col">
                              {topTracks.slice(colIdx * 3, colIdx * 3 + 3).map(({ track: t }) => {
                                const isActive = currentTrack?.hash === t.hash;
                                const cUrl = settings.loadCovers ? trackCovers[t.hash] : undefined;
                                const isDl = downloadedHashes.has(t.hash);
                                return (
                                  <div
                                    key={t.hash}
                                    className={`ym-col-track-row ${isActive ? 'active' : ''}`}
                                    onClick={() => (isActive ? togglePlay() : playTrack(t))}
                                  >
                                    <div
                                      className="ym-col-track-cover"
                                      style={{ background: cUrl ? `url(${cUrl}) center/cover` : t.coverGradient }}
                                    />
                                    <div className="ym-col-track-meta">
                                      <div className="ym-col-track-title">{t.title}</div>
                                      <div className="ym-col-track-artist">{t.artist}</div>
                                    </div>
                                    {isDl && <Download size={14} color="#2ee6a8" style={{ flexShrink: 0 }} />}
                                    <button
                                      type="button"
                                      className="ym-pl-more-btn"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setTrackActionSheet({ track: t });
                                      }}
                                      aria-label="Меню трека"
                                    >
                                      <MoreVertical size={17} />
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          ))}
                        </div>
                      )}
                    </section>
                  );
                })()}

                {/* 3. Любимые исполнители > (Screen 4 & 5 — big circular portraits + rank crown + listening time) */}
                {(() => {
                  const rankedArtists = [...likedArtists]
                    .map((a) => ({
                      artist: a,
                      sec: listeningStats.artistSeconds[a.name] || 0,
                    }))
                    .sort((a, b) => b.sec - a.sec)
                    .slice(0, 12);
                  if (rankedArtists.length === 0) return null;
                  return (
                    <section className="ym-col-sec">
                      <button
                        type="button"
                        className="ym-col-sec-head"
                        onClick={() => setCollectionView('artists')}
                      >
                        <span className="ym-col-sec-title">
                          Любимые исполнители <ChevronRight size={20} color="rgba(255,255,255,0.65)" />
                        </span>
                      </button>
                      <div className="ym-col-artists-carousel">
                        {rankedArtists.map(({ artist: a, sec }, idx) => {
                          const aTrack = tracks.find(
                            (tr) => tr.artistId === a.id || tr.artist.trim().toLowerCase() === a.name.trim().toLowerCase()
                          );
                          const aCover =
                            a.avatarDataUrl ||
                            a.wavePhotoUrl ||
                            (aTrack && settings.loadCovers ? trackCovers[aTrack.hash] : undefined);
                          return (
                            <button
                              key={a.id}
                              type="button"
                              className="ym-col-artist-card"
                              onClick={() => {
                                setSelectedArtistId(a.id);
                                setCollectionView('artists');
                              }}
                            >
                              <div
                                className="ym-col-artist-circle"
                                style={{
                                  background: aCover
                                    ? `url(${aCover}) center/cover`
                                    : aTrack?.coverGradient || 'linear-gradient(135deg, #27272a, #18181b)',
                                }}
                              >
                                {!aCover && <UserCircle2 size={46} color="rgba(255,255,255,0.45)" />}
                              </div>
                              <div className="ym-col-artist-rank">
                                <span>{idx + 1}</span>
                                {idx === 0 ? (
                                  <Crown size={14} fill="#facc15" color="#facc15" />
                                ) : (
                                  <span style={{ opacity: 0.45 }}>—</span>
                                )}
                              </div>
                              <div className="ym-col-artist-name">{a.name}</div>
                              <div className="ym-col-artist-time">
                                {sec > 0 ? formatDurationHuman(sec) : 'В любимом'}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  );
                })()}

                {/* 4. Ещё у вас в Коллекции (2-column compact tile grid like Screens 4-5) */}
                <section className="ym-col-sec">
                  <div className="ym-col-sec-title" style={{ marginBottom: 14 }}>
                    Ещё у вас в Коллекции
                  </div>
                  <div className="ym-col-more-grid">
                    <button
                      type="button"
                      className="ym-col-more-tile"
                      onClick={() => setCollectionView('playlists')}
                    >
                      <span className="ym-col-more-thumb ym-col-thumb-pl">
                        <ListMusic size={24} color="#fff" />
                      </span>
                      <span className="ym-col-more-text">
                        <span className="ym-col-more-name">Плейлисты</span>
                        <span className="ym-col-more-sub">
                          {playlists[0]?.name || `${playlists.length} шт.`}
                        </span>
                      </span>
                    </button>

                    <button
                      type="button"
                      className="ym-col-more-tile"
                      onClick={() => {
                        setShowAllCollectionArtists(true);
                        setCollectionView('artists');
                      }}
                    >
                      <span className="ym-col-more-thumb">
                        <UserCircle2 size={24} color="#fff" />
                      </span>
                      <span className="ym-col-more-text">
                        <span className="ym-col-more-name">Исполнители</span>
                        <span className="ym-col-more-sub">{artists.length} авт.</span>
                      </span>
                    </button>

                    <button
                      type="button"
                      className="ym-col-more-tile"
                      onClick={() => setCollectionView('offline')}
                    >
                      <span className="ym-col-more-thumb">
                        <Download size={24} color="#2ee6a8" />
                      </span>
                      <span className="ym-col-more-text">
                        <span className="ym-col-more-name">Скачанное</span>
                        <span className="ym-col-more-sub">{downloadedHashes.size} трек.</span>
                      </span>
                    </button>

                    <button
                      type="button"
                      className="ym-col-more-tile"
                      onClick={() => {
                        const { tracks: daily } = buildDailyPlaylist(
                          tracks,
                          favoriteHashes,
                          dislikedSet,
                          listeningStats.lastPlayedAt
                        );
                        if (daily.length === 0) return;
                        setActiveQueue(daily);
                        setShuffle(false);
                        playTrack(daily[0]);
                        showToast(`☀️ Плейлист дня (${daily.length} трек.)`);
                      }}
                    >
                      <span className="ym-col-more-thumb">
                        <Sparkles size={24} color="#f59e0b" />
                      </span>
                      <span className="ym-col-more-text">
                        <span className="ym-col-more-name">Плейлист дня</span>
                        <span className="ym-col-more-sub">Свежий в 06:00</span>
                      </span>
                    </button>

                    <button
                      type="button"
                      className="ym-col-more-tile"
                      onClick={() => setTab('rooms')}
                    >
                      <span className="ym-col-more-thumb ym-col-thumb-blend">
                        <Users size={24} color="#fff" />
                      </span>
                      <span className="ym-col-more-text">
                        <span className="ym-col-more-name">Моя волна на двоих</span>
                        <span className="ym-col-more-sub">Blend и комнаты</span>
                      </span>
                    </button>

                    <button
                      type="button"
                      className="ym-col-more-tile"
                      onClick={() => {
                        setMultiArtistSearch('');
                        setMultiArtistModalOpen(true);
                      }}
                    >
                      <span className="ym-col-more-thumb">
                        <Shuffle size={24} color="#ff4d1a" />
                      </span>
                      <span className="ym-col-more-text">
                        <span className="ym-col-more-name">Микс артистов</span>
                        <span className="ym-col-more-sub">Собрать волну</span>
                      </span>
                    </button>

                    {!isMobileDevice && !isTVDevice && (
                      <>
                        <button
                          type="button"
                          className="ym-col-more-tile"
                          onClick={() => folderInputRef.current?.click()}
                        >
                          <span className="ym-col-more-thumb">
                            <FolderOpen size={24} color="#38bdf8" />
                          </span>
                          <span className="ym-col-more-text">
                            <span className="ym-col-more-name">Импорт папки</span>
                            <span className="ym-col-more-sub">Загрузить с ПК</span>
                          </span>
                        </button>

                        <button
                          type="button"
                          className="ym-col-more-tile"
                          onClick={() => fileInputRef.current?.click()}
                        >
                          <span className="ym-col-more-thumb ym-col-thumb-pl">
                            <Upload size={24} color="#fff" />
                          </span>
                          <span className="ym-col-more-text">
                            <span className="ym-col-more-name">Добавить файлы</span>
                            <span className="ym-col-more-sub">MP3 / FLAC / M4A</span>
                          </span>
                        </button>
                      </>
                    )}
                  </div>
                </section>

                {/* 5. Ваши дизлайки > (Screen 5) */}
                <button
                  type="button"
                  className="ym-col-dislikes-row"
                  onClick={() => setCollectionView('dislikes')}
                >
                  <span>Ваши дизлайки</span>
                  <ChevronRight size={20} color="rgba(255,255,255,0.6)" />
                </button>
              </div>
            )}

            {collectionView === 'offline' && (
              <div>
                <div className="section-header" style={{ marginBottom: 14 }}>
                  <button className="btn-secondary" onClick={() => setCollectionView('overview')}>
                    ← Коллекция
                  </button>
                  {favoriteTracks.length > 0 && (
                    <button
                      className="btn-primary"
                      onClick={() => downloadTracksOffline(favoriteTracks, 'Мне нравится')}
                      disabled={Boolean(offlineProgress)}
                    >
                      <Download size={14} />{' '}
                      {offlineProgress
                        ? `Скачивание ${offlineProgress.done}/${offlineProgress.total}`
                        : 'Скачать все любимые'}
                    </button>
                  )}
                </div>
                <h3 style={{ marginBottom: 12 }}>Скачанное на устройство ({downloadedHashes.size})</h3>
                {downloadedHashes.size === 0 ? (
                  <div className="panel-card" style={{ textAlign: 'center', padding: 28, color: 'var(--text-muted)' }}>
                    Пока нет скачанных треков. Нажми «Скачать» в плейлисте или в меню `•••` любого трека.
                  </div>
                ) : (
                  <div className="track-list">
                    {tracks.filter((t) => downloadedHashes.has(t.hash)).slice(0, 120).map(renderTrackRow)}
                  </div>
                )}
              </div>
            )}

            {collectionView === 'dislikes' && (
              <div>
                <div className="section-header" style={{ marginBottom: 14, justifyContent: 'flex-start', gap: 10 }}>
                  <button className="btn-secondary" onClick={() => setCollectionView('overview')}>
                    ← Коллекция
                  </button>
                  {dislikedHashes.length > 0 && (
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => {
                        setDislikedHashes([]);
                        engineRef.current?.clearDislikes();
                        showToast('Все дизлайки убраны');
                      }}
                    >
                      Убрать все дизлайки
                    </button>
                  )}
                </div>
                <h3 style={{ marginBottom: 12 }}>Ваши дизлайки ({dislikedHashes.length})</h3>
                {dislikedHashes.length === 0 ? (
                  <div className="panel-card" style={{ textAlign: 'center', padding: 28, color: 'var(--text-muted)' }}>
                    Список дизлайков пуст.
                  </div>
                ) : (
                  <div className="ym-pl-tracks">
                    {dislikedHashes
                      .map((h) => trackByHash.get(h))
                      .filter((x): x is SwarmTrack => Boolean(x))
                      .map((t) => (
                        <div key={t.hash} className="ym-pl-track-row" onClick={() => playTrack(t)}>
                          <div
                            className="ym-pl-track-cover"
                            style={{
                              background:
                                settings.loadCovers && trackCovers[t.hash]
                                  ? `url(${trackCovers[t.hash]}) center/cover`
                                  : t.coverGradient,
                            }}
                          />
                          <div className="ym-pl-track-info">
                            <div className="ym-pl-track-title">{t.title}</div>
                            <div className="ym-pl-track-artist">{t.artist}</div>
                          </div>
                          <button
                            type="button"
                            className="ym-pl-more-btn"
                            title="Убрать дизлайк"
                            aria-label="Убрать дизлайк"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDislikeTrack(t.hash);
                            }}
                          >
                            <HeartOff size={20} fill="#ff4d6d" color="#ff4d6d" />
                          </button>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            )}

            {collectionView === 'likes' && (() => {
              const qLikes = likesSearch.trim().toLowerCase();
              const filteredFavs = qLikes
                ? favoriteTracks.filter(
                    (t) => t.title.toLowerCase().includes(qLikes) || t.artist.toLowerCase().includes(qLikes)
                  )
                : favoriteTracks;
              const otherLibraryMatches = qLikes
                ? tracks
                    .filter(
                      (t) =>
                        !favoriteHashes.has(t.hash) &&
                        !dislikedSet.has(t.hash) &&
                        (t.title.toLowerCase().includes(qLikes) || t.artist.toLowerCase().includes(qLikes))
                    )
                    .slice(0, 15)
                : [];
              const allFavsDownloaded =
                favoriteTracks.length > 0 && favoriteTracks.every((t) => downloadedHashes.has(t.hash));
              const totalHoursStr =
                favoriteTotalMin >= 60
                  ? `${(favoriteTotalMin / 60).toFixed(1).replace('.', ',')} часов`
                  : `${favoriteTotalMin} мин`;

              const renderFavRow = (t: SwarmTrack) => {
                const isActive = currentTrack?.hash === t.hash;
                const cUrl = settings.loadCovers ? trackCovers[t.hash] : undefined;
                const isDl = downloadedHashes.has(t.hash);
                return (
                  <div
                    key={t.hash}
                    className={`ym-pl-track-row ${isActive ? 'active' : ''}`}
                    onClick={() => {
                      setActiveQueue(filteredFavs);
                      isActive ? togglePlay() : playTrack(t);
                    }}
                  >
                    <div
                      className="ym-pl-track-cover"
                      style={{ background: cUrl ? `url(${cUrl}) center/cover` : t.coverGradient }}
                    >
                      {!cUrl && <Music2 size={18} color="#fff" />}
                    </div>
                    <div className="ym-pl-track-info">
                      <div className="ym-pl-track-title" style={isActive ? { color: '#ff6b2b' } : undefined}>
                        {t.title}
                      </div>
                      <div className="ym-pl-track-artist">{t.artist}</div>
                    </div>
                    {isDl && (
                      <span className="ym-pl-dl-badge" title="Скачан на устройство">
                        <Download size={15} color="#2ee6a8" />
                      </span>
                    )}
                    <button
                      type="button"
                      className="ym-pl-more-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        setTrackActionSheet({ track: t });
                      }}
                      aria-label="Меню трека"
                    >
                      <MoreVertical size={18} />
                    </button>
                  </div>
                );
              };

              const visibleFavs = filteredFavs.slice(0, likesLimit);
              const firstChunk = visibleFavs.slice(0, 4);
              const restChunk = visibleFavs.slice(4);

              return (
                <div className="ym-likes-page">
                  {/* Red/Coral 3D Heart Hero (collapses cleanly when searching so results sit right under search bar!) */}
                  <div
                    className="ym-likes-hero"
                    style={likesSearchOpen ? { paddingBottom: 8, background: 'transparent' } : undefined}
                  >
                    {!likesSearchOpen && (
                      <div className="ym-likes-heart-wrap" aria-hidden="true">
                        <svg
                          className="ym-likes-heart-art"
                          viewBox="-24 -16 288 256"
                          fill="none"
                        >
                          <defs>
                            <radialGradient id="swHeartGrad" cx="62%" cy="32%" r="72%">
                              <stop offset="0%" stopColor="#ffd1c4" />
                              <stop offset="32%" stopColor="#ff7b54" />
                              <stop offset="68%" stopColor="#dc2626" />
                              <stop offset="100%" stopColor="#5c0a0a" />
                            </radialGradient>
                            <linearGradient id="swHeartRim" x1="0%" y1="0%" x2="100%" y2="100%">
                              <stop offset="0%" stopColor="#880e16" />
                              <stop offset="100%" stopColor="#ff9b7a" />
                            </linearGradient>
                          </defs>
                          <path
                            d="M120 202 C120 202 22 142 22 72 C22 36 50 12 82 12 C102 12 114 24 120 36 C126 24 138 12 158 12 C190 12 218 36 218 72 C218 142 120 202 120 202 Z"
                            fill="url(#swHeartRim)"
                            transform="translate(-12, 4)"
                            opacity="0.72"
                          />
                          <path
                            d="M120 202 C120 202 22 142 22 72 C22 36 50 12 82 12 C102 12 114 24 120 36 C126 24 138 12 158 12 C190 12 218 36 218 72 C218 142 120 202 120 202 Z"
                            fill="url(#swHeartGrad)"
                          />
                        </svg>
                      </div>
                    )}

                    <div className="ym-pl-topbar">
                      <button
                        type="button"
                        className="ym-pl-nav-btn"
                        onClick={() => {
                          if (likesSearchOpen) {
                            setLikesSearchOpen(false);
                            setLikesSearch('');
                            return;
                          }
                          setCollectionView('overview');
                        }}
                        aria-label="Назад"
                      >
                        <ChevronLeft size={24} />
                      </button>
                      <div className="ym-pl-topbar-right">
                        <button
                          type="button"
                          className="ym-pl-nav-btn"
                          onClick={() => setLikesSearchOpen((v) => !v)}
                          aria-label="Поиск в любимом"
                        >
                          <Search size={21} />
                        </button>
                        {!likesSearchOpen && (
                          <button
                            type="button"
                            className="ym-pl-nav-btn"
                            onClick={() => {
                              if (filteredFavs.length === 0) return;
                              setActiveQueue(filteredFavs);
                              setShuffle(true);
                              playTrack(filteredFavs[Math.floor(Math.random() * filteredFavs.length)]);
                              showToast('🔀 Любимое вперемешку');
                            }}
                            title="Вперемешку"
                            aria-label="Вперемешку"
                          >
                            <Shuffle size={20} />
                          </button>
                        )}
                      </div>
                    </div>

                    {likesSearchOpen && (
                      <div className="search-page-bar" style={{ position: 'relative', zIndex: 2, marginBottom: 4 }}>
                        <Search size={18} color="rgba(255,255,255,0.55)" />
                        <input
                          className="search-input"
                          placeholder="Поиск в «Мне нравится» и библиотеке..."
                          value={likesSearch}
                          onChange={(e) => setLikesSearch(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              setLikesSearch('');
                              setLikesSearchOpen(false);
                            }
                          }}
                          autoFocus
                        />
                        <button
                          type="button"
                          className="pill-ctrl-btn"
                          style={{ width: 26, height: 26 }}
                          onClick={() => {
                            if (likesSearch) setLikesSearch('');
                            else setLikesSearchOpen(false);
                          }}
                          aria-label="Очистить поиск"
                        >
                          <X size={15} />
                        </button>
                      </div>
                    )}

                    {!likesSearchOpen && (
                      <div className="ym-likes-hero-center">
                        <h2 className="ym-likes-title">Мне нравится</h2>
                        <div className="ym-likes-sub">
                          {favoriteTracks.length} трек. • {totalHoursStr}
                        </div>

                        <div className="ym-pl-round-actions" style={{ marginTop: 22 }}>
                          <button
                            type="button"
                            className="ym-pl-round-wrap"
                            onClick={() => downloadTracksOffline(favoriteTracks, 'Мне нравится')}
                            disabled={favoriteTracks.length === 0 || Boolean(offlineProgress)}
                          >
                            <span className={`ym-pl-round-btn secondary ym-likes-dl-ring ${allFavsDownloaded ? 'downloaded' : ''}`}>
                              {allFavsDownloaded ? <Check size={24} /> : <Download size={24} />}
                            </span>
                            <span>
                              {offlineProgress
                                ? `${offlineProgress.done}/${offlineProgress.total}`
                                : allFavsDownloaded
                                ? 'Скачано'
                                : 'Скачать'}
                            </span>
                          </button>

                          <button
                            type="button"
                            className="ym-pl-round-wrap"
                            onClick={() => {
                              if (filteredFavs.length === 0) return;
                              setActiveQueue(filteredFavs);
                              setShuffle(false);
                              playTrack(filteredFavs[0]);
                            }}
                            disabled={filteredFavs.length === 0}
                          >
                            <span className="ym-pl-round-btn primary">
                              <Play size={26} fill="#fff" color="#fff" style={{ marginLeft: 3 }} />
                            </span>
                            <span>Слушать</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Tracks + Inline "Моя волна по плейлисту Мне нравится" banner (Screen 2) */}
                  {filteredFavs.length === 0 && otherLibraryMatches.length === 0 ? (
                    <div className="panel-card" style={{ color: 'var(--text-muted)', fontSize: 13.5, textAlign: 'center', padding: 28 }}>
                      {favoriteTracks.length === 0 && !qLikes
                        ? 'Нажимай ❤️ на понравившихся треках — они появятся здесь.'
                        : 'По этому запросу ничего не нашлось.'}
                    </div>
                  ) : (
                    <div className="ym-pl-tracks">
                      {qLikes && filteredFavs.length > 0 && (
                        <div style={{ fontSize: 13, fontWeight: 700, color: 'rgba(255,255,255,0.58)', padding: '4px 6px 6px' }}>
                          В «Мне нравится» ({filteredFavs.length})
                        </div>
                      )}
                      {firstChunk.map(renderFavRow)}

                      {!qLikes && (
                        <button
                          type="button"
                          className="ym-likes-wave-banner"
                          onClick={() => {
                            setWaveCharacter('mix');
                            setWaveSeedTrackHash(null);
                            setIsWaveActive(true);
                            setTab('wave');
                            const pool = filteredFavs.length > 0 ? filteredFavs : favoriteTracks;
                            if (pool.length > 0) {
                              playTrack(pool[Math.floor(Math.random() * pool.length)], { keepWave: true });
                            }
                            showToast('🌊 Моя волна по «Мне нравится»');
                          }}
                        >
                          <span className="ym-pl-wave-sub">Моя волна по плейлисту</span>
                          <span className="ym-pl-wave-name">
                            <Play size={15} fill="#fff" color="#fff" /> Мне нравится
                          </span>
                        </button>
                      )}

                      {restChunk.map(renderFavRow)}

                      {filteredFavs.length > likesLimit && (
                        <div className="ym-pl-add-wrap">
                          <button
                            type="button"
                            className="ym-pl-add-pill"
                            onClick={() => setLikesLimit((n) => n + 80)}
                          >
                            Показать ещё ({filteredFavs.length - likesLimit})
                          </button>
                        </div>
                      )}

                      {otherLibraryMatches.length > 0 && (
                        <>
                          <div style={{ fontSize: 13, fontWeight: 700, color: 'rgba(255,255,255,0.52)', padding: '16px 6px 6px' }}>
                            Ещё в библиотеке ({otherLibraryMatches.length})
                          </div>
                          {otherLibraryMatches.map((t) => {
                            const isActive = currentTrack?.hash === t.hash;
                            const cUrl = settings.loadCovers ? trackCovers[t.hash] : undefined;
                            return (
                              <div
                                key={t.hash}
                                className={`ym-pl-track-row ${isActive ? 'active' : ''}`}
                                onClick={() => {
                                  setActiveQueue(otherLibraryMatches);
                                  isActive ? togglePlay() : playTrack(t);
                                }}
                              >
                                <div
                                  className="ym-pl-track-cover"
                                  style={{ background: cUrl ? `url(${cUrl}) center/cover` : t.coverGradient }}
                                >
                                  {!cUrl && <Music2 size={18} color="#fff" />}
                                </div>
                                <div className="ym-pl-track-info">
                                  <div className="ym-pl-track-title" style={isActive ? { color: '#ff6b2b' } : undefined}>
                                    {t.title}
                                  </div>
                                  <div className="ym-pl-track-artist">{t.artist}</div>
                                </div>
                                <button
                                  type="button"
                                  className="ym-pl-more-btn"
                                  title="В любимое"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleToggleFavorite(t.hash);
                                  }}
                                >
                                  <Heart size={17} />
                                </button>
                                <button
                                  type="button"
                                  className="ym-pl-more-btn"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setTrackActionSheet({ track: t });
                                  }}
                                  aria-label="Меню трека"
                                >
                                  <MoreVertical size={18} />
                                </button>
                              </div>
                            );
                          })}
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

            {collectionView === 'playlists' && (
              <PlaylistsView
                playlists={playlists}
                tracks={tracks}
                covers={trackCovers}
                loadCovers={settings.loadCovers}
                enable3D={settings.enable3DAnimations}
                spaceKey={engineRef.current?.accountKey || 'my-space'}
                authToken={authToken}
                ownerName={authUser?.displayName || authUser?.username}
                favoritesCount={favoriteTracks.length}
                downloadedHashes={downloadedHashes}
                externalSelectedId={selectedPlaylistId}
                onSelectPlaylistId={setSelectedPlaylistId}
                onBack={() => setCollectionView('overview')}
                onOpenLikes={() => setCollectionView('likes')}
                onRequireAuth={(reason) => requireAuth(reason)}
                onPlayPlaylist={handlePlayPlaylist}
                onPlayTrack={(t) => playTrack(t)}
                onDownloadPlaylistOffline={(pl) => {
                  const list = pl.trackHashes
                    .map((h) => trackByHash.get(h))
                    .filter((x): x is SwarmTrack => Boolean(x));
                  downloadTracksOffline(list, `Плейлист «${pl.name}»`);
                }}
                onStartWaveByPlaylist={(pl) => {
                  const first = pl.trackHashes.map((h) => trackByHash.get(h)).find(Boolean);
                  if (!first) return;
                  setWaveCharacter('mix');
                  setIsWaveActive(true);
                  setTab('wave');
                  playTrack(first, { keepWave: true });
                  showToast(`🌊 Моя волна по плейлисту «${pl.name}»`);
                }}
                onOpenTrackSheet={(t, pl) => setTrackActionSheet({ track: t, playlistContext: pl })}
                onToast={showToast}
              />
            )}

            {collectionView === 'artists' && (
              <ArtistsView
                artists={
                  showAllCollectionArtists
                    ? artists
                    : selectedArtistId && !likedArtists.some((a) => a.id === selectedArtistId)
                      ? [...likedArtists, ...artists.filter((a) => a.id === selectedArtistId)]
                      : likedArtists
                }
                tracks={tracks}
                playlists={playlists}
                covers={trackCovers}
                loadCovers={settings.loadCovers}
                enable3D={settings.enable3DAnimations}
                selectedArtistId={selectedArtistId}
                deviceName={engineRef.current?.deviceName || 'Слушатель'}
                authToken={authToken}
                favoriteHashes={favoriteHashes}
                downloadedHashes={downloadedHashes}
                currentTrackHash={currentTrack?.hash || null}
                onBack={() => setCollectionView('overview')}
                showAllMode={showAllCollectionArtists}
                onToggleShowAll={setShowAllCollectionArtists}
                likedArtistsCount={likedArtists.length}
                allArtistsCount={artists.length}
                  onRequireAuth={(reason) => requireAuth(reason)}
                  onSelectArtist={setSelectedArtistId}
                  onPlayTrack={(t) => playTrack(t)}
                  onPlayTracks={(list, start, shuf) => {
                    if (list.length === 0) return;
                    setActiveQueue(list);
                    setShuffle(Boolean(shuf));
                    const pick = start || (shuf ? list[Math.floor(Math.random() * list.length)] : list[0]);
                    playTrack(pick);
                  }}
                  onDownloadArtistOffline={(art, list) => downloadTracksOffline(list, art.name)}
                  onStartWaveByArtist={(art, list) => {
                    if (list.length === 0) return;
                    setWaveCharacter('mix');
                    setWaveSeedTrackHash(list[0].hash);
                    setIsWaveActive(true);
                    setTab('wave');
                    playTrack(list[0], { keepWave: true });
                    showToast(`🌊 Моя волна по артисту «${art.name}»`);
                  }}
                  onOpenTrackSheet={(t) => setTrackActionSheet({ track: t })}
                  onPlayPlaylist={(pl) => handlePlayPlaylist(pl)}
                  onUploadForArtist={(artist, files) => handleFilesSelected(files, artist)}
                  onBindTrackToArtist={handleBindTrackToArtist}
                  onToast={showToast}
                />
            )}
          </div>
        )}

        {/* TAB: PLAYLISTS */}
        {tab === 'playlists' && (
          <PlaylistsView
            playlists={playlists}
            tracks={tracks}
            covers={trackCovers}
            loadCovers={settings.loadCovers}
            enable3D={settings.enable3DAnimations}
            spaceKey={engineRef.current?.accountKey || 'my-space'}
            authToken={authToken}
            ownerName={authUser?.displayName || authUser?.username}
            favoritesCount={favoriteTracks.length}
            downloadedHashes={downloadedHashes}
            externalSelectedId={selectedPlaylistId}
            onSelectPlaylistId={setSelectedPlaylistId}
            onOpenLikes={() => {
              setTab('favorites');
              setCollectionView('likes');
            }}
            onRequireAuth={(reason) => requireAuth(reason)}
            onPlayPlaylist={handlePlayPlaylist}
            onPlayTrack={(t) => playTrack(t)}
            onDownloadPlaylistOffline={(pl) => {
              const list = pl.trackHashes
                .map((h) => trackByHash.get(h))
                .filter((x): x is SwarmTrack => Boolean(x));
              downloadTracksOffline(list, `Плейлист «${pl.name}»`);
            }}
            onStartWaveByPlaylist={(pl) => {
              const first = pl.trackHashes.map((h) => trackByHash.get(h)).find(Boolean);
              if (!first) return;
              setWaveCharacter('mix');
              setIsWaveActive(true);
              setTab('wave');
              playTrack(first, { keepWave: true });
              showToast(`🌊 Моя волна по плейлисту «${pl.name}»`);
            }}
            onOpenTrackSheet={(t, pl) => setTrackActionSheet({ track: t, playlistContext: pl })}
            onToast={showToast}
          />
        )}

        {/* TAB: ARTISTS */}
        {tab === 'artists' && (
          <ArtistsView
            artists={artists}
            tracks={tracks}
            covers={trackCovers}
            loadCovers={settings.loadCovers}
            enable3D={settings.enable3DAnimations}
            selectedArtistId={selectedArtistId}
            deviceName={engineRef.current?.deviceName || 'Слушатель'}
            authToken={authToken}
            favoriteHashes={favoriteHashes}
            downloadedHashes={downloadedHashes}
            currentTrackHash={currentTrack?.hash || null}
            onRequireAuth={(reason) => requireAuth(reason)}
            onSelectArtist={setSelectedArtistId}
            onPlayTrack={(t) => playTrack(t)}
            onPlayTracks={(list, start, shuf) => {
              if (list.length === 0) return;
              setActiveQueue(list);
              setShuffle(Boolean(shuf));
              const pick = start || (shuf ? list[Math.floor(Math.random() * list.length)] : list[0]);
              playTrack(pick);
            }}
            onDownloadArtistOffline={(art, list) => downloadTracksOffline(list, art.name)}
            onStartWaveByArtist={(art, list) => {
              if (list.length === 0) return;
              setWaveCharacter('mix');
              setWaveSeedTrackHash(list[0].hash);
              setIsWaveActive(true);
              setTab('wave');
              playTrack(list[0], { keepWave: true });
              showToast(`🌊 Моя волна по артисту «${art.name}»`);
            }}
            onOpenTrackSheet={(t) => setTrackActionSheet({ track: t })}
            onUploadForArtist={(artist, files) => handleFilesSelected(files, artist)}
            onBindTrackToArtist={handleBindTrackToArtist}
            onToast={showToast}
          />
        )}

        {/* TAB: ROOMS */}
        {tab === 'rooms' && (
          <div>
            <div className="section-header">
              <div>
                <span className="editorial-tag">СОВМЕСТНОЕ ПРОСЛУШИВАНИЕ</span>
                <h2 style={{ marginTop: 4 }}>Комнаты и люди</h2>
              </div>
              {authUser && (
                <div className="row" style={{ gap: 6 }}>
                  <button className="chip active" onClick={() => setTab('rooms')}>
                    Комнаты
                  </button>
                  <button
                    className="chip"
                    onClick={() => {
                      setSelectedUserProfile(null);
                      setTab('people');
                    }}
                  >
                    Люди
                  </button>
                </div>
              )}
            </div>

            {!room ? (
              <div className="grid-2">
                <div className="panel-card">
                  <h3><Radio size={17} color="#ff4d1a" /> Создать и настроить комнату</h3>
                  <input
                    className="input"
                    placeholder="Название комнаты (например, Вечерний Miyagi)"
                    value={roomNameInput}
                    onChange={(e) => setRoomNameInput(e.target.value)}
                  />
                  <input
                    className="input"
                    type="password"
                    placeholder="Пароль (необязательно — оставь пустым для открытой)"
                    value={roomPasswordInput}
                    onChange={(e) => setRoomPasswordInput(e.target.value)}
                  />
                  <div className="setting-row" style={{ padding: '9px 12px' }}>
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700 }}>DJ-режим (только я управляю)</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Гости слушают синхронно, но не ставят паузу</div>
                    </div>
                    <button
                      className={`switch-btn ${roomOnlyHost ? 'on' : ''}`}
                      onClick={() => setRoomOnlyHost(!roomOnlyHost)}
                    >
                      <span className="switch-knob" />
                    </button>
                  </div>
                  <div className="setting-row" style={{ padding: '9px 12px' }}>
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700 }}>Скрытая комната</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Не видна в списке — вход только по коду/ссылке</div>
                    </div>
                    <button
                      className={`switch-btn ${roomIsPrivate ? 'on' : ''}`}
                      onClick={() => setRoomIsPrivate(!roomIsPrivate)}
                    >
                      <span className="switch-knob" />
                    </button>
                  </div>
                  <div className="row">
                    <span style={{ fontSize: 12.5, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>Лимит людей:</span>
                    <select
                      className="input"
                      style={{ padding: '7px 10px', fontSize: 12.5 }}
                      value={roomMaxMembers}
                      onChange={(e) => setRoomMaxMembers(Number(e.target.value))}
                    >
                      <option value={0}>Без лимита</option>
                      <option value={2}>2 участника</option>
                      <option value={5}>5 участников</option>
                      <option value={10}>10 участников</option>
                      <option value={25}>25 участников</option>
                    </select>
                  </div>
                  <button
                    className="btn-primary"
                    onClick={() =>
                      engineRef.current?.createRoom({
                        name: roomNameInput || 'Эфир SeedWave',
                        password: roomPasswordInput,
                        isPrivate: roomIsPrivate,
                        onlyHostControls: roomOnlyHost,
                        maxMembers: roomMaxMembers,
                        currentTrackHash: currentTrack?.hash || tracks[0]?.hash || null,
                        isPlaying,
                        position: currentTime,
                      })
                    }
                  >
                    <Plus size={16} /> Запустить комнату
                  </button>
                </div>

                <div className="panel-card">
                  <h3><Users size={17} color="#f59e0b" /> Войти по коду</h3>
                  <div className="row">
                    <input
                      className="input"
                      placeholder="Код комнаты (например: K7M4P2)"
                      value={roomCodeInput}
                      onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
                    />
                    <button
                      className="btn-primary"
                      onClick={() =>
                        roomCodeInput.trim() && engineRef.current?.joinRoom(roomCodeInput, roomJoinPassword)
                      }
                    >
                      Войти
                    </button>
                  </div>
                  <input
                    className="input"
                    type="password"
                    placeholder="Пароль (если комната закрыта 🔒)"
                    value={roomJoinPassword}
                    onChange={(e) => setRoomJoinPassword(e.target.value)}
                  />

                  {roomAuthPrompt && (
                    <div className="device-card me" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                      <div style={{ fontSize: 13, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Lock size={14} color="#ff4d1a" /> {roomAuthPrompt.name} ({roomAuthPrompt.code})
                      </div>
                      <div style={{ fontSize: 12, color: '#ffb094' }}>{roomAuthPrompt.message}</div>
                      <form
                        className="row"
                        onSubmit={(e) => {
                          e.preventDefault();
                          engineRef.current?.joinRoom(roomAuthPrompt.code, roomJoinPassword);
                        }}
                      >
                        <input
                          className="input"
                          type="password"
                          autoFocus
                          placeholder="Введи пароль от комнаты..."
                          value={roomJoinPassword}
                          onChange={(e) => setRoomJoinPassword(e.target.value)}
                        />
                        <button type="submit" className="btn-primary">
                          Открыть
                        </button>
                      </form>
                    </div>
                  )}

                  {roomsList.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 700 }}>Активные комнаты:</div>
                      {roomsList.map((r) => (
                        <div key={r.code} className="device-card">
                          <div>
                            <div style={{ fontWeight: 700, fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
                              {r.hasPassword && <Lock size={13} color="#ff4d1a" />}
                              <span>{r.name}</span>
                            </div>
                            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                              Код: {r.code} • {r.membersCount}{r.maxMembers > 0 ? `/${r.maxMembers}` : ''} чел.
                              {r.onlyHostControls ? ' • DJ' : ''}
                            </div>
                          </div>
                          <button
                            className="btn-secondary"
                            onClick={() => engineRef.current?.joinRoom(r.code, roomJoinPassword)}
                          >
                            Войти
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="grid-2">
                <div className="panel-card">
                  <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                    <div>
                      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                        <span className="seed-pill">LIVE • КОД {room.code}</span>
                        {room.hasPassword && <span className="seed-pill"><Lock size={10} /> Пароль</span>}
                        {room.onlyHostControls && <span className="seed-pill remote">DJ-режим</span>}
                        {room.isPrivate && <span className="seed-pill remote">Скрытая</span>}
                      </div>
                      <h3 style={{ marginTop: 6 }}>{room.name}</h3>
                    </div>
                    <div className="row" style={{ flexWrap: 'wrap' }}>
                      {room.hostPeerId === engineRef.current?.peerId && (
                        <button
                          className="btn-secondary"
                          onClick={() => {
                            setEditRoomName(room.name);
                            setEditRoomPass('');
                            setEditRoomClearPass(false);
                            setEditRoomOnlyHost(room.onlyHostControls);
                            setEditRoomPrivate(room.isPrivate);
                            setEditRoomMax(room.maxMembers);
                            setRoomSettingsOpen(!roomSettingsOpen);
                          }}
                        >
                          <Settings size={14} /> Настройки
                        </button>
                      )}
                      <button
                        className="btn-secondary"
                        onClick={() => {
                          engineRef.current?.pingServerTime();
                          const isHost = room.hostPeerId === engineRef.current?.peerId;
                          if (isHost && currentTrack && audioRef.current) {
                            engineRef.current?.syncRoom({
                              currentTrackHash: currentTrack.hash,
                              isPlaying: !audioRef.current.paused,
                              position: audioRef.current.currentTime,
                              force: true,
                            });
                          } else {
                            // Guest: ask host for their live exact playback second right now!
                            engineRef.current?.requestRoomSync();
                            showToast('⚡ Запрос точной позиции у хоста...');
                          }
                        }}
                      >
                        ⚡ Синхр.
                      </button>
                      <button
                        className="btn-secondary"
                        onClick={() => {
                          const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
                          const base = isLocal && networkInfo.ips[0]
                            ? `http://${networkInfo.ips[0]}:${window.location.port || networkInfo.port}`
                            : window.location.origin;
                          const url = `${base}/?room=${room.code}`;
                          navigator.clipboard?.writeText(url).catch(() => {});
                          showToast(`Ссылка скопирована: ${url}`);
                        }}
                      >
                        <Share2 size={14} /> Пригласить
                      </button>
                      {room.currentTrackHash && (
                        <button
                          className="btn-secondary"
                          onClick={() => {
                            engineRef.current?.voteSkipRoomTrack();
                            showToast('👎 Голос за пропуск трека учтён');
                          }}
                          title="Проголосовать за пропуск текущего трека (>50% переключает трек)"
                        >
                          👎 Пропустить ({room.skipVotes?.length || 0}/{Math.floor(Math.max(1, room.members.length) / 2) + 1})
                        </button>
                      )}
                      <button className="btn-secondary btn-danger" onClick={() => engineRef.current?.leaveRoom()}>
                        <LogOut size={14} /> Выйти
                      </button>
                    </div>
                  </div>

                  {/* Live Host Room Settings Editor */}
                  {roomSettingsOpen && room.hostPeerId === engineRef.current?.peerId && (
                    <div className="device-card me" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
                      <div style={{ fontWeight: 700, fontSize: 13.5 }}>Настройки комнаты</div>
                      <input
                        className="input"
                        placeholder="Название комнаты"
                        value={editRoomName}
                        onChange={(e) => setEditRoomName(e.target.value)}
                      />
                      <input
                        className="input"
                        type="password"
                        placeholder={room.hasPassword ? 'Новый пароль (оставь пустым, чтобы не менять)' : 'Установить пароль (необязательно)'}
                        value={editRoomPass}
                        onChange={(e) => {
                          setEditRoomPass(e.target.value);
                          setEditRoomClearPass(false);
                        }}
                      />
                      {room.hasPassword && (
                        <button
                          className={`btn-secondary ${editRoomClearPass ? 'btn-danger' : ''}`}
                          style={{ alignSelf: 'flex-start', fontSize: 12, padding: '6px 12px' }}
                          onClick={() => {
                            setEditRoomClearPass(!editRoomClearPass);
                            setEditRoomPass('');
                          }}
                        >
                          {editRoomClearPass ? '✓ Пароль будет снят' : 'Убрать пароль'}
                        </button>
                      )}
                      <div className="setting-row" style={{ padding: '8px 11px' }}>
                        <span style={{ fontSize: 12.5, fontWeight: 600 }}>DJ-режим (только создатель управляет)</span>
                        <button
                          className={`switch-btn ${editRoomOnlyHost ? 'on' : ''}`}
                          onClick={() => setEditRoomOnlyHost(!editRoomOnlyHost)}
                        >
                          <span className="switch-knob" />
                        </button>
                      </div>
                      <div className="setting-row" style={{ padding: '8px 11px' }}>
                        <span style={{ fontSize: 12.5, fontWeight: 600 }}>Скрытая комната</span>
                        <button
                          className={`switch-btn ${editRoomPrivate ? 'on' : ''}`}
                          onClick={() => setEditRoomPrivate(!editRoomPrivate)}
                        >
                          <span className="switch-knob" />
                        </button>
                      </div>
                      <div className="row">
                        <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>Лимит:</span>
                        <select
                          className="input"
                          style={{ padding: '6px 10px', fontSize: 12.5 }}
                          value={editRoomMax}
                          onChange={(e) => setEditRoomMax(Number(e.target.value))}
                        >
                          <option value={0}>Без лимита</option>
                          <option value={2}>2</option>
                          <option value={5}>5</option>
                          <option value={10}>10</option>
                          <option value={25}>25</option>
                        </select>
                      </div>
                      <div className="row">
                        <button
                          className="btn-primary"
                          onClick={() => {
                            engineRef.current?.updateRoomSettings({
                              name: editRoomName,
                              ...(editRoomPass ? { password: editRoomPass } : {}),
                              clearPassword: editRoomClearPass,
                              onlyHostControls: editRoomOnlyHost,
                              isPrivate: editRoomPrivate,
                              maxMembers: editRoomMax,
                            });
                            setRoomSettingsOpen(false);
                            showToast('Настройки комнаты сохранены!');
                          }}
                        >
                          <Check size={14} /> Сохранить
                        </button>
                        <button className="btn-secondary" onClick={() => setRoomSettingsOpen(false)}>
                          Отмена
                        </button>
                      </div>
                    </div>
                  )}

                  <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                    Участники ({room.members.length}{room.maxMembers > 0 ? `/${room.maxMembers}` : ''}):{' '}
                    {room.members.map((m) => `${m.deviceType === 'mobile' ? '📱' : '💻'} ${m.deviceName}`).join(', ')}
                  </div>
                  <div className="reaction-bar">
                    {REACTION_EMOJIS.map((em) => (
                      <button key={em} className="reaction-btn" onClick={() => engineRef.current?.sendRoomReaction(em)}>
                        {em}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="panel-card">
                {/* Room Track Queue & Live Voting */}
                <div className="panel-card" style={{ marginBottom: 14 }}>
                  <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                    <h3 style={{ margin: 0 }}>
                      <ThumbsUp size={15} color="#ff6b2b" style={{ verticalAlign: -2, marginRight: 6 }} />
                      Очередь и голосование ({room.queue.length})
                    </h3>
                    <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      Больше голосов → играет следующим
                    </span>
                  </div>

                  {room.queue.length === 0 ? (
                    <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginBottom: 10 }}>
                      Очередь пока пуста — добавь трек ниже или из «Роя», чтобы голосовать вместе с друзьями.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 }}>
                      {room.queue.map((hash, idx) => {
                        const qt = tracks.find((tr) => tr.hash === hash);
                        if (!qt) return null;
                        const voters = room.queueVotes?.[hash] || [];
                        const iVoted = Boolean(engineRef.current?.peerId && voters.includes(engineRef.current.peerId));
                        return (
                          <div key={hash} className="room-vote-row">
                            <span className="room-vote-rank">#{idx + 1}</span>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div className="collection-mini-title">{qt.title}</div>
                              <div className="collection-mini-artist">{qt.artist}</div>
                            </div>
                            <button
                              className={`room-vote-btn ${iVoted ? 'voted' : ''}`}
                              onClick={() => engineRef.current?.voteRoomTrack(hash)}
                              title={iVoted ? 'Убрать голос' : 'Проголосовать за трек'}
                            >
                              <ThumbsUp size={13} fill={iVoted ? 'currentColor' : 'none'} />
                              <span>{voters.length}</span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <input
                    className="input"
                    placeholder="Найти и добавить трек в голосование комнаты..."
                    value={roomQueueSearch}
                    onChange={(e) => setRoomQueueSearch(e.target.value)}
                    style={{ marginBottom: roomQueueSearch.trim() ? 8 : 0 }}
                  />
                  {roomQueueSearch.trim() && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 190, overflowY: 'auto' }}>
                      {tracks
                        .filter((tr) =>
                          `${tr.artist} ${tr.title}`.toLowerCase().includes(roomQueueSearch.trim().toLowerCase())
                        )
                        .slice(0, 8)
                        .map((tr) => (
                          <button
                            key={tr.hash}
                            className="quick-item"
                            onClick={() => {
                              engineRef.current?.addRoomQueue(tr.hash);
                              setRoomQueueSearch('');
                              showToast(`👍 Добавлено в голосование: ${tr.title}`);
                            }}
                          >
                            <Plus size={14} color="#ff6b2b" />
                            <span style={{ flex: 1, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              <strong>{tr.artist}</strong> — {tr.title}
                            </span>
                          </button>
                        ))}
                    </div>
                  )}
                </div>

                <h3>Чат комнаты</h3>
                  <div className="chat-box">
                    {room.messages.map((m) => (
                      <div key={m.id} className={`chat-msg ${m.system ? 'system' : ''}`}>
                        {!m.system && <strong>{m.from}: </strong>}
                        {m.text}
                      </div>
                    ))}
                  </div>
                  <form
                    className="row"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!chatInput.trim()) return;
                      engineRef.current?.sendRoomChat(chatInput.trim());
                      setChatInput('');
                    }}
                  >
                    <input
                      className="input"
                      placeholder="Написать в комнату..."
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                    />
                    <button type="submit" className="btn-primary">
                      <Send size={14} />
                    </button>
                  </form>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB: SETTINGS */}
        {tab === 'settings' && (
          <>
            <div className="section-header">
              <div>
                <span className="editorial-tag">НАСТРОЙКИ</span>
                <h2 style={{ marginTop: 4 }}>Настройки приложения</h2>
              </div>
            </div>

            <div className="panel-card">
              <div className="setting-row">
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>
                    {authUser ? `Аккаунт: ${authUser.displayName} (@${authUser.username})` : 'Аккаунт SeedWave'}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {authUser
                      ? 'Вход выполнен — «Любимое», плейлисты и Handoff привязаны к твоему профилю'
                      : 'Войди или создай аккаунт для синхронизации между ПК и телефоном'}
                  </div>
                </div>
                <button className="btn-primary" onClick={() => setAuthModalOpen(true)}>
                  {authUser ? 'Профиль' : 'Войти / Регистрация'}
                </button>
              </div>

              {/* Audio Quality Picker (#4) */}
              {!isTVDevice && (
                <div className="setting-row">
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>Качество звука</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      Оригинал по Wi-Fi или сжатие Opus/AAC для экономии мобильного трафика
                    </div>
                  </div>
                  <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    {(
                      [
                        { id: 'original', label: 'Оригинал' },
                        { id: 'optimal', label: 'Оптимальное (160k)' },
                        { id: 'economy', label: 'Экономичное (96k)' },
                      ] as const
                    ).map((q) => (
                      <button
                        key={q.id}
                        className={`chip ${(settings.audioQuality || 'original') === q.id ? 'active' : ''}`}
                        onClick={() => {
                          updateSetting('audioQuality', q.id);
                          showToast(`🎧 Качество звука: ${q.label}`);
                        }}
                      >
                        {q.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Gapless Silence Trim (#2) */}
              {!isTVDevice && (
                <div className="setting-row">
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>Обрезка тишины (Gapless)</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      Пропускает паузы тишины в начале и конце треков для бесшовных переходов
                    </div>
                  </div>
                  <button
                    className={`switch-btn ${settings.gaplessTrim !== false ? 'on' : ''}`}
                    onClick={() => updateSetting('gaplessTrim', settings.gaplessTrim === false)}
                  >
                    <span className="switch-knob" />
                  </button>
                </div>
              )}

              <div className="setting-row">
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>Подгружать обложки треков</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Отключи для экономии трафика и памяти на телефоне — вместо картинок будут стильные градиенты
                  </div>
                </div>
                <button
                  className={`switch-btn ${settings.loadCovers ? 'on' : ''}`}
                  onClick={() => {
                    const next = !settings.loadCovers;
                    updateSetting('loadCovers', next);
                    showToast(next ? 'Подгрузка обложек включена' : 'Подгрузка обложек отключена');
                  }}
                >
                  <span className="switch-knob" />
                </button>
              </div>

              <div className="setting-row">
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>3D-эффекты, винил и анимации</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    3D-наклон карточек, Cover-Flow перспектива, динамический свет под обложку и след курсора
                  </div>
                </div>
                <button
                  className={`switch-btn ${settings.enable3DAnimations ? 'on' : ''}`}
                  onClick={() => updateSetting('enable3DAnimations', !settings.enable3DAnimations)}
                >
                  <span className="switch-knob" />
                </button>
              </div>

              {isMobileDevice && (
                <div className="setting-row">
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>
                      {isAndroidApk
                        ? 'SeedWave для Android (APK)'
                        : isStandaloneApp
                          ? 'Приложение SeedWave установлено'
                          : 'Установить приложение на телефон'}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {isAndroidApk
                        ? 'Нативное Android-приложение (режим слушателя — телефон не нагружается как сервер)'
                        : isStandaloneApp
                          ? 'Запущено как отдельное мобильное приложение (режим слушателя)'
                          : /Android/i.test(navigator.userAgent)
                            ? 'Скачай готовый SeedWave.apk или добавь на главный экран через меню браузера'
                            : 'В Safari нажми «Поделиться» (⬆️) → «На экран „Домой“» — появится иконка отдельного приложения'}
                    </div>
                  </div>
                  <div className="row" style={{ gap: 8 }}>
                    {isAndroidApk && !isTVDevice && (
                      <button
                        className="btn-primary"
                        onClick={() => {
                          const bridge = (window as any).SeedWaveAndroid;
                          if (bridge && typeof bridge.requestOverlayPermission === 'function') {
                            bridge.requestOverlayPermission();
                          }
                        }}
                      >
                        🏝️ Плавающий остров
                      </button>
                    )}
                    {!isAndroidApk && /Android/i.test(navigator.userAgent) && (
                      <a
                        className="btn-primary"
                        href="/api/download/android-apk"
                        download="SeedWave.apk"
                        style={{ textDecoration: 'none' }}
                      >
                        Скачать APK
                      </a>
                    )}
                    {!isStandaloneApp && installPromptEvent && (
                      <button
                        className="btn-secondary"
                        onClick={async () => {
                          try {
                            installPromptEvent.prompt();
                            const choice = await installPromptEvent.userChoice;
                            if (choice?.outcome === 'accepted') {
                              setIsStandaloneApp(true);
                              setInstallPromptEvent(null);
                              showToast('SeedWave установлен на телефон!');
                            }
                          } catch {
                            // ignore
                          }
                        }}
                      >
                        На экран
                      </button>
                    )}
                  </div>
                </div>
              )}

              {!isConsumerDevice && (
              <div className="setting-row">
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>Папка P2P-раздачи и скачивания</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {!seedFolderState.supported
                      ? 'Прямой выбор папки на диске работает в Chrome/Edge по адресу http://localhost:3001 или HTTPS. На остальных адресах раздача пирам работает через встроенный кэш IndexedDB.'
                      : seedFolderState.name && seedFolderState.permission === 'granted'
                        ? `Подключена папка «${seedFolderState.name}» — все треки оттуда раздаются другим пользователям по P2P, а скачанные треки сохраняются в неё автоматически`
                        : seedFolderState.name && seedFolderState.permission === 'prompt'
                          ? `Папка «${seedFolderState.name}» сохранена — нажми «Подключить», чтобы возобновить раздачу и сохранение после перезапуска браузера`
                          : 'Выбери папку на диске: все аудиофайлы из неё будут раздаваться другим пользователям по P2P, а прослушанные треки будут скачиваться туда же'}
                  </div>
                </div>
                <div className="row" style={{ flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 }}>
                  {seedFolderState.supported && seedFolderState.name && seedFolderState.permission === 'prompt' && (
                    <button
                      className="btn-primary"
                      disabled={seedFolderBusy}
                      onClick={async () => {
                        setSeedFolderBusy(true);
                        try {
                          const res = await engineRef.current?.grantSeedFolderPermission();
                          const info = engineRef.current?.getSeedFolderInfo();
                          if (info) setSeedFolderState(info);
                          if (res) {
                            showToast(`📂 Папка «${res.name}» подключена (новых треков: ${res.importedCount})`);
                          }
                        } finally {
                          setSeedFolderBusy(false);
                        }
                      }}
                    >
                      <FolderOpen size={14} /> Подключить «{seedFolderState.name}»
                    </button>
                  )}
                  {seedFolderState.supported && seedFolderState.name && seedFolderState.permission === 'granted' && (
                    <button
                      className="btn-secondary"
                      disabled={seedFolderBusy}
                      onClick={async () => {
                        setSeedFolderBusy(true);
                        try {
                          const added = (await engineRef.current?.rescanSeedFolder()) || 0;
                          showToast(
                            added > 0
                              ? `📂 Найдено и добавлено в раздачу: ${added}`
                              : `📂 Папка «${seedFolderState.name}» синхронизирована`
                          );
                        } finally {
                          setSeedFolderBusy(false);
                        }
                      }}
                    >
                      Сканировать
                    </button>
                  )}
                  {seedFolderState.supported && (
                    <button
                      className={seedFolderState.name ? 'btn-secondary' : 'btn-primary'}
                      disabled={seedFolderBusy}
                      onClick={async () => {
                        setSeedFolderBusy(true);
                        try {
                          const res = await engineRef.current?.selectSeedFolder();
                          const info = engineRef.current?.getSeedFolderInfo();
                          if (info) setSeedFolderState(info);
                          if (res) {
                            showToast(`📂 Папка «${res.name}» выбрана для P2P-раздачи и скачивания`);
                          }
                        } catch {
                          showToast('Не удалось открыть выбор папки');
                        } finally {
                          setSeedFolderBusy(false);
                        }
                      }}
                    >
                      <FolderOpen size={14} /> {seedFolderState.name ? 'Сменить' : 'Выбрать папку'}
                    </button>
                  )}
                  {seedFolderState.supported && seedFolderState.name && (
                    <button
                      className="btn-secondary btn-danger"
                      disabled={seedFolderBusy}
                      onClick={async () => {
                        await engineRef.current?.disconnectSeedFolder();
                        const info = engineRef.current?.getSeedFolderInfo();
                        if (info) setSeedFolderState(info);
                        showToast('Папка P2P-раздачи отключена');
                      }}
                    >
                      Отключить
                    </button>
                  )}
                </div>
              </div>
              )}

              <div className="setting-row">
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>Экономный буфер (2 назад + 2 вперёд)</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Держит в памяти только 2 трека вперёд, текущий и 2 назад — остальные скачанные из P2P треки автоматически удаляются (твои загруженные файлы не трогаются)
                  </div>
                </div>
                <button
                  className={`switch-btn ${settings.ephemeralCache ? 'on' : ''}`}
                  onClick={() => {
                    const next = !settings.ephemeralCache;
                    updateSetting('ephemeralCache', next);
                    showToast(
                      next
                        ? 'Экономный буфер включён: лишние P2P-треки удаляются автоматически'
                        : 'Экономный буфер выключен: все треки сохраняются в кэше'
                    );
                  }}
                >
                  <span className="switch-knob" />
                </button>
              </div>

              <div className="setting-row">
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>Предзагрузка следующего трека в «Моей волне»</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Заранее скачивает следующий трек из P2P за 10 секунд до конца текущего
                  </div>
                </div>
                <button
                  className={`switch-btn ${settings.prefetchNextTrack ? 'on' : ''}`}
                  onClick={() => updateSetting('prefetchNextTrack', !settings.prefetchNextTrack)}
                >
                  <span className="switch-knob" />
                </button>
              </div>

              <div className="setting-row">
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>Скрытые из «Моей волны» треки ({dislikedHashes.length})</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Треки, отмеченные «Не моё», никогда не включаются в волне
                  </div>
                </div>
                <button
                  className="btn-secondary"
                  disabled={dislikedHashes.length === 0 || !authUser}
                  onClick={() => {
                    engineRef.current?.clearDislikes();
                    setDislikedHashes([]);
                    showToast('Список скрытых треков очищен');
                  }}
                >
                  Сбросить
                </button>
              </div>

              {updateAvailable && (
                <div
                  className="setting-row"
                  style={{
                    background: 'linear-gradient(135deg, rgba(255, 77, 26, 0.2), rgba(245, 158, 11, 0.14))',
                    border: '1px solid rgba(255, 120, 60, 0.55)',
                    boxShadow: '0 0 24px rgba(255, 77, 26, 0.25)',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14, color: '#fff' }}>
                      ✨ Вышла новая версия SeedWave v{updateAvailable.version} ({updateAvailable.buildHash.slice(0, 7)})
                    </div>
                    <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.82)' }}>
                      {updateAvailable.fromNode
                        ? `Обнаружена на узле ${updateAvailable.fromNode} — обнови страницу, чтобы применить`
                        : 'Новая версия уже готова на сервере — нажми «Обновить», чтобы загрузить её'}
                    </div>
                  </div>
                  <button
                    className="btn-primary"
                    onClick={() => window.location.reload()}
                    style={{ flexShrink: 0 }}
                  >
                    Обновить
                  </button>
                </div>
              )}

              {isConsumerDevice && (
                <div className="setting-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>Серверы подключения (ПК)</div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {isTVDevice
                        ? 'Телевизор работает как медиаплеер. Если основной ПК выключен — переключись на любой другой ПК в сети'
                        : 'Телефон работает только как слушатель. Если основной ПК выключен — переключись в 1 клик на любой включённый ПК друзей'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {mobileServers.map((srv) => {
                      const isCurrent = srv === window.location.origin;
                      return (
                        <div
                          key={srv}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 8,
                            padding: '8px 12px',
                            borderRadius: 10,
                            background: isCurrent ? 'rgba(255,77,26,0.12)' : 'rgba(255,255,255,0.03)',
                            border: isCurrent ? '1px solid rgba(255,77,26,0.4)' : '1px solid var(--border)',
                            fontSize: 12.5,
                          }}
                        >
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {isCurrent ? '🟢 ' : '⚪ '}
                            {srv.replace(/^https?:\/\//, '')}
                          </span>
                          {isCurrent ? (
                            <span style={{ fontSize: 11, color: 'var(--accent)', fontWeight: 700 }}>Текущий</span>
                          ) : (
                            <button
                              className="btn-secondary"
                              style={{ padding: '4px 10px', fontSize: 11.5 }}
                              onClick={() => {
                                window.location.href = srv;
                              }}
                            >
                              Подключиться
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <div className="row" style={{ gap: 8 }}>
                    <input
                      className="input"
                      style={{ flex: 1 }}
                      placeholder="Резервный ПК (например 100.x.x.x)"
                      value={mobileServerInput}
                      onChange={(e) => setMobileServerInput(e.target.value)}
                    />
                    <button
                      className="btn-secondary"
                      disabled={!mobileServerInput.trim()}
                      onClick={() => {
                        const raw = mobileServerInput.trim().replace(/\/+$/, '');
                        const url = /^https?:\/\//i.test(raw) ? raw : raw.includes(':') ? `http://${raw}` : `http://${raw}:3001`;
                        const next = Array.from(new Set([...mobileServers, url]));
                        setMobileServers(next);
                        try {
                          localStorage.setItem('seedwave_known_servers', JSON.stringify(next));
                        } catch {
                          // ignore
                        }
                        setMobileServerInput('');
                        showToast(`Сервер ${url} добавлен`);
                      }}
                    >
                      Добавить
                    </button>
                  </div>
                </div>
              )}

              {!isConsumerDevice && (
              <>
              <div className="setting-row">
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>Установщики SeedWave (ПК, Android и Яндекс ТВ)</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    Windows — локальный узел-сервер с автосинхронизацией; Android и Яндекс ТВ (APK) — лёгкие плееры-слушатели
                  </div>
                </div>
                <div className="row" style={{ gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                  <a
                    className="btn-secondary"
                    href="/api/download/tv-apk"
                    download="SeedWave-TV.apk"
                    style={{ textDecoration: 'none' }}
                  >
                    📺 Для Яндекс ТВ
                  </a>
                  <a
                    className="btn-secondary"
                    href="/api/download/android-apk"
                    download="SeedWave.apk"
                    style={{ textDecoration: 'none' }}
                  >
                    <Smartphone size={14} /> Android APK
                  </a>
                  <a
                    className="btn-primary"
                    href="/api/download/windows-installer"
                    download="SeedWave-Setup.bat"
                    style={{ textDecoration: 'none' }}
                  >
                    <HardDrive size={14} /> Для Windows
                  </a>
                </div>
              </div>

              <div className="setting-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>
                      Кластер узлов (Mesh-серверы): онлайн {1 + (clusterStatus?.onlineNodes.length || 0)}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      Сборка v{clusterStatus?.version || '2.0.0'} ({clusterStatus?.buildHash?.slice(0, 7) || '—'}) •{' '}
                      {clusterStatus?.autoUpdateEnabled
                        ? 'Автообновление включено (сам подтягивает новые версии)'
                        : 'Главный узел-источник обновлений'}
                    </div>
                  </div>
                  <button
                    className="btn-secondary"
                    disabled={clusterBusy}
                    onClick={async () => {
                      setClusterBusy(true);
                      try {
                        const res = await fetch('/api/cluster/sync', { method: 'POST' });
                        if (res.ok) {
                          const data = await res.json();
                          setClusterStatus(data.status);
                          showToast(`Синхронизация кластера завершена (узлов онлайн: ${1 + (data.status?.onlineNodes?.length || 0)})`);
                        }
                      } finally {
                        setClusterBusy(false);
                      }
                    }}
                  >
                    Синхронизировать
                  </button>
                </div>

                {clusterStatus && clusterStatus.onlineNodes.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {clusterStatus.onlineNodes.map((n) => (
                      <div
                        key={n.url}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '8px 12px',
                          borderRadius: 10,
                          background: 'rgba(255,255,255,0.03)',
                          border: '1px solid var(--border)',
                          fontSize: 12.5,
                        }}
                      >
                        <span>🟢 <strong>{n.hostname}</strong> ({n.url})</span>
                        <span style={{ color: 'var(--text-muted)' }}>
                          Треков: {n.tracksCount} • {n.latencyMs} мс
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="row" style={{ gap: 8 }}>
                  <input
                    className="input"
                    style={{ flex: 1 }}
                    placeholder="Добавить узел вручную (например 100.x.x.x)"
                    value={clusterPeerInput}
                    onChange={(e) => setClusterPeerInput(e.target.value)}
                  />
                  <button
                    className="btn-secondary"
                    disabled={!clusterPeerInput.trim() || clusterBusy}
                    onClick={async () => {
                      setClusterBusy(true);
                      try {
                        const res = await fetch('/api/cluster/peers', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ url: clusterPeerInput.trim() }),
                        });
                        if (res.ok) {
                          const data = await res.json();
                          setClusterStatus(data.status);
                          setClusterPeerInput('');
                          showToast(`Узел ${data.url} добавлен в кластер`);
                        } else {
                          showToast('Не удалось добавить узел');
                        }
                      } finally {
                        setClusterBusy(false);
                      }
                    }}
                  >
                    Добавить узел
                  </button>
                </div>

                {/* Private Tailscale Reusable Auth Key for 1-click zero-Share new PC onboarding (Admin only) */}
                {authUser?.isAdmin && (
                <div
                  style={{
                    marginTop: 8,
                    paddingTop: 10,
                    borderTop: '1px solid var(--border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ fontSize: 12.5, fontWeight: 700 }}>
                    Автоподключение новых ПК без Share (Tailscale Auth Key)
                    {tsAuthKeyInfo.hasKey && (
                      <span style={{ color: 'var(--mint)', marginLeft: 8, fontWeight: 600 }}>
                        ✅ Активен ({tsAuthKeyInfo.masked})
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    Создай Reusable-ключ в{' '}
                    <a
                      href="https://login.tailscale.com/admin/settings/keys"
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: 'var(--accent)' }}
                    >
                      Tailscale → Settings → Keys
                    </a>{' '}
                    и сохрани здесь (он хранится только локально и не попадает на GitHub). После этого установщик, скачанный по кнопке «Для Windows» выше, будет подключать новые ПК в твою сеть полностью автоматически!
                  </div>
                  <div className="row" style={{ gap: 8 }}>
                    <input
                      className="input"
                      type="password"
                      style={{ flex: 1 }}
                      placeholder="tskey-auth-..."
                      value={tsAuthKeyInput}
                      onChange={(e) => setTsAuthKeyInput(e.target.value)}
                    />
                    <button
                      className="btn-primary"
                      disabled={!tsAuthKeyInput.trim()}
                      onClick={async () => {
                        const res = await fetch('/api/cluster/authkey', {
                          method: 'POST',
                          headers: {
                            'Content-Type': 'application/json',
                            Authorization: `Bearer ${authToken}`,
                          },
                          body: JSON.stringify({ authKey: tsAuthKeyInput.trim() }),
                        });
                        if (res.ok) {
                          setTsAuthKeyInput('');
                          const info = await fetch('/api/cluster/authkey', {
                            headers: { Authorization: `Bearer ${authToken}` },
                          }).then((r) => r.json());
                          setTsAuthKeyInfo(info);
                          showToast('Ключ сохранён! Теперь «Для Windows» генерирует авто-установщик.');
                        }
                      }}
                    >
                      Сохранить ключ
                    </button>
                  </div>
                </div>
                )}
              </div>
              </>
              )}

              <div className="setting-row">
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>
                    {isMobileDevice ? 'Локальный кэш телефона' : 'Локальный кэш сидов и обложек'}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    {isMobileDevice
                      ? `Треков в кэше: ${telemetry.seededCount} (${formatBytes(engineRef.current?.getLocalStorageEstimateBytes() || 0)}) • Обложек: ${Object.keys(covers).length}`
                      : `Треков в IndexedDB: ${telemetry.seededCount} (${formatBytes(engineRef.current?.getLocalStorageEstimateBytes() || 0)}) • Обложек в кэше: ${Object.keys(covers).length}`}
                  </div>
                </div>
                <button
                  className="btn-secondary btn-danger"
                  onClick={async () => {
                    await clearCoversDB();
                    setCovers({});
                    showToast('Кэш обложек очищен');
                  }}
                >
                  <Trash2 size={14} /> Очистить обложки
                </button>
              </div>
            </div>
          </>
        )}

        {/* TAB: PEOPLE & PUBLIC USER PROFILES */}
        {tab === 'people' && authUser && (
          <>
            {!selectedUserProfile ? (
              <>
                <div className="section-header">
                  <div>
                    <span className="editorial-tag">СООБЩЕСТВО SEEDWAVE</span>
                    <h2 style={{ marginTop: 4 }}>Люди и профили</h2>
                  </div>
                  <div className="row" style={{ gap: 6 }}>
                    <button className="chip" onClick={() => setTab('rooms')}>
                      Комнаты
                    </button>
                    <button className="chip active" onClick={() => setTab('people')}>
                      Люди
                    </button>
                    <button className="btn-secondary" onClick={loadPeopleDirectory} disabled={peopleLoading}>
                      Обновить
                    </button>
                  </div>
                </div>

                <div className="panel-card" style={{ marginBottom: 16 }}>
                  <input
                    className="input"
                    placeholder="Поиск по имени или @логину..."
                    value={peopleSearch}
                    onChange={(e) => setPeopleSearch(e.target.value)}
                  />
                </div>

                {peopleList.length === 0 ? (
                  <div className="panel-card" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 28 }}>
                    {peopleLoading ? 'Загрузка пользователей...' : 'Пока нет зарегистрированных пользователей'}
                  </div>
                ) : (
                  <div className="grid-2">
                    {peopleList
                      .filter((u) => {
                        const q = peopleSearch.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          u.displayName.toLowerCase().includes(q) ||
                          u.username.toLowerCase().includes(q) ||
                          (u.bio || '').toLowerCase().includes(q)
                        );
                      })
                      .map((u) => (
                        <div
                          key={u.id}
                          className="panel-card"
                          onClick={() => openUserProfile(u.id)}
                          style={{
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 14,
                            transition: 'transform 0.16s ease, border-color 0.16s ease',
                          }}
                        >
                          <div
                            style={{
                              position: 'relative',
                              width: 54,
                              height: 54,
                              borderRadius: '50%',
                              background: u.avatarDataUrl
                                ? `url(${u.avatarDataUrl}) center/cover`
                                : 'linear-gradient(135deg, #ff4d1a, #f59e0b)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontWeight: 800,
                              fontSize: 20,
                              color: '#fff',
                              flexShrink: 0,
                              border: u.isOnline
                                ? '2px solid rgba(34, 197, 94, 0.85)'
                                : '1px solid rgba(255,255,255,0.12)',
                            }}
                          >
                            {!u.avatarDataUrl && (u.displayName || u.username).slice(0, 1).toUpperCase()}
                            {u.isOnline && (
                              <span
                                title="Онлайн"
                                style={{
                                  position: 'absolute',
                                  right: 0,
                                  bottom: 0,
                                  width: 12,
                                  height: 12,
                                  borderRadius: '50%',
                                  background: '#22c55e',
                                  border: '2px solid #121216',
                                }}
                              />
                            )}
                          </div>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div
                              style={{
                                fontWeight: 700,
                                fontSize: 15,
                                display: 'flex',
                                alignItems: 'center',
                                gap: 6,
                                flexWrap: 'wrap',
                              }}
                            >
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {u.displayName}
                              </span>
                              {u.isAdmin && (
                                <span
                                  style={{
                                    fontSize: 10.5,
                                    padding: '2px 6px',
                                    borderRadius: 999,
                                    background: 'rgba(251, 191, 36, 0.18)',
                                    color: '#fbbf24',
                                    fontWeight: 700,
                                  }}
                                >
                                  👑 Админ
                                </span>
                              )}
                              {u.id === authUser.id && (
                                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>(это ты)</span>
                              )}
                            </div>
                            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>@{u.username}</div>
                            {u.nowPlaying ? (
                              <div
                                style={{
                                  fontSize: 11.5,
                                  color: '#4ade80',
                                  marginTop: 4,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                🎧 Слушает: {u.nowPlaying}
                              </div>
                            ) : u.bio ? (
                              <div
                                style={{
                                  fontSize: 12,
                                  color: 'var(--text-muted)',
                                  marginTop: 4,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {u.bio}
                              </div>
                            ) : null}
                            <div style={{ fontSize: 11.5, color: 'var(--accent)', marginTop: 6, fontWeight: 600 }}>
                              ♥ {u.favoritesCount} любимых • {u.playlistsCount} плейлист.
                            </div>
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </>
            ) : (
              (() => {
                const profileUser = selectedUserProfile.user;
                const profileFavTracks = selectedUserProfile.favorites
                  .map((f) => tracks.find((t) => t.hash === f.hash))
                  .filter((t): t is SwarmTrack => Boolean(t));

                return (
                  <>
                    <div style={{ marginBottom: 14 }}>
                      <button
                        className="btn-secondary"
                        onClick={() => setSelectedUserProfile(null)}
                        style={{ padding: '6px 12px', fontSize: 12.5 }}
                      >
                        ← Все люди
                      </button>
                    </div>

                    <div
                      className="panel-card"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 18,
                        flexWrap: 'wrap',
                        marginBottom: 18,
                        background:
                          'linear-gradient(135deg, rgba(255, 77, 26, 0.14), rgba(20, 20, 28, 0.72))',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 16, minWidth: 0 }}>
                        <div
                          style={{
                            position: 'relative',
                            width: 72,
                            height: 72,
                            borderRadius: '50%',
                            background: profileUser.avatarDataUrl
                              ? `url(${profileUser.avatarDataUrl}) center/cover`
                              : 'linear-gradient(135deg, #ff4d1a, #f59e0b)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontWeight: 800,
                            fontSize: 28,
                            color: '#fff',
                            flexShrink: 0,
                            border: profileUser.isOnline
                              ? '3px solid rgba(34, 197, 94, 0.85)'
                              : '2px solid rgba(255,255,255,0.16)',
                          }}
                        >
                          {!profileUser.avatarDataUrl &&
                            (profileUser.displayName || profileUser.username).slice(0, 1).toUpperCase()}
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <h2 style={{ margin: 0 }}>{profileUser.displayName}</h2>
                            {profileUser.isAdmin && (
                              <span
                                style={{
                                  fontSize: 11,
                                  padding: '3px 8px',
                                  borderRadius: 999,
                                  background: 'rgba(251, 191, 36, 0.2)',
                                  color: '#fbbf24',
                                  fontWeight: 700,
                                }}
                              >
                                👑 Админ
                              </span>
                            )}
                            {profileUser.id !== authUser.id && (
                              <div className="row" style={{ gap: 6, marginLeft: 'auto', flexWrap: 'wrap' }}>
                                <button
                                  className="btn-primary"
                                  style={{ padding: '6px 12px', fontSize: 12 }}
                                  onClick={async () => {
                                    try {
                                      const res = await fetch(`/api/blend/${encodeURIComponent(profileUser.id)}`, {
                                        headers: { Authorization: `Bearer ${authToken}` },
                                      });
                                      const d = await res.json();
                                      if (!res.ok) return showToast(d.error || 'Не удалось собрать Дуэт-волну');
                                      const queue = (d.trackHashes || [])
                                        .map((h: string) => trackByHash.get(h))
                                        .filter((x: SwarmTrack | undefined): x is SwarmTrack => Boolean(x));
                                      if (queue.length === 0) return showToast('Недостаточно общих треков для Дуэт-волны');
                                      setActiveQueue(queue);
                                      setShuffle(false);
                                      playTrack(queue[0]);
                                      showToast(`🤝 Дуэт с ${d.friendName}: совместимость ${d.compatibilityPct}% (${queue.length} трек.)`);
                                    } catch {
                                      showToast('Ошибка создания Дуэт-волны');
                                    }
                                  }}
                                >
                                  🤝 Дуэт-волна (Blend)
                                </button>
                                {profileUser.nowPlaying && (
                                  <button
                                    className="btn-secondary"
                                    style={{ padding: '6px 12px', fontSize: 12 }}
                                    onClick={() => {
                                      const q = String(profileUser.nowPlaying || '').toLowerCase();
                                      const match = tracks.find(
                                        (tr) =>
                                          `${tr.artist} — ${tr.title}`.toLowerCase() === q ||
                                          `${tr.title} — ${tr.artist}`.toLowerCase() === q ||
                                          q.includes(tr.title.toLowerCase())
                                      );
                                      if (match) {
                                        playTrack(match);
                                        showToast(`🎧 Подсел к ${profileUser.displayName}: ${match.title}`);
                                      } else {
                                        showToast(`🎧 ${profileUser.displayName} слушает: ${profileUser.nowPlaying}`);
                                      }
                                    }}
                                  >
                                    🎧 Подсесть к эфиру
                                  </button>
                                )}
                              </div>
                            )}
                            {profileUser.isOnline && (
                              <span
                                style={{
                                  fontSize: 11,
                                  padding: '3px 8px',
                                  borderRadius: 999,
                                  background: 'rgba(34, 197, 94, 0.18)',
                                  color: '#4ade80',
                                  fontWeight: 600,
                                }}
                              >
                                ● Онлайн
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>
                            @{profileUser.username} • ♥ {profileFavTracks.length} любимых •{' '}
                            {selectedUserProfile.playlists.length} плейлист.
                          </div>
                          {profileUser.nowPlaying && (
                            <div style={{ fontSize: 12.5, color: '#4ade80', marginTop: 4 }}>
                              🎧 Сейчас слушает: {profileUser.nowPlaying}
                            </div>
                          )}
                          {profileUser.bio && (
                            <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.82)', marginTop: 6 }}>
                              {profileUser.bio}
                            </div>
                          )}
                        </div>
                      </div>

                      {profileFavTracks.length > 0 && (
                        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                          <button
                            className="btn-primary"
                            onClick={() => {
                              setActiveQueue(profileFavTracks);
                              setShuffle(false);
                              playTrack(profileFavTracks[0]);
                            }}
                          >
                            <Play size={14} /> Слушать любимые
                          </button>
                          <button
                            className="btn-secondary"
                            onClick={() => {
                              setActiveQueue(profileFavTracks);
                              setShuffle(true);
                              const pick =
                                profileFavTracks[Math.floor(Math.random() * profileFavTracks.length)];
                              playTrack(pick);
                            }}
                          >
                            <Shuffle size={14} /> Вперемешку
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="panel-card" style={{ marginBottom: 16 }}>
                      <h3 style={{ margin: '0 0 12px', fontSize: 15 }}>
                        ♥ Любимые треки ({profileFavTracks.length})
                      </h3>
                      {profileFavTracks.length === 0 ? (
                        <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                          У этого пользователя пока нет любимых треков
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          {profileFavTracks.map((t) => {
                            const isCur = currentTrack?.hash === t.hash;
                            const isMyFav = favorites.some((f) => f.hash === t.hash);
                            const coverUrl = settings.loadCovers ? trackCovers[t.hash] : undefined;
                            return (
                              <div
                                key={t.hash}
                                onClick={() => {
                                  setActiveQueue(profileFavTracks);
                                  playTrack(t);
                                }}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 12,
                                  padding: '8px 10px',
                                  borderRadius: 12,
                                  cursor: 'pointer',
                                  background: isCur
                                    ? 'rgba(255, 77, 26, 0.16)'
                                    : 'rgba(255, 255, 255, 0.03)',
                                  border: isCur
                                    ? '1px solid rgba(255, 77, 26, 0.45)'
                                    : '1px solid rgba(255, 255, 255, 0.05)',
                                }}
                              >
                                <div
                                  style={{
                                    width: 42,
                                    height: 42,
                                    borderRadius: 9,
                                    background: coverUrl
                                      ? `url(${coverUrl}) center/cover`
                                      : t.coverGradient,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    flexShrink: 0,
                                  }}
                                >
                                  {isCur && isPlaying ? (
                                    <Pause size={16} color="#fff" />
                                  ) : (
                                    !coverUrl && <Music2 size={16} color="#fff" />
                                  )}
                                </div>
                                <div style={{ minWidth: 0, flex: 1 }}>
                                  <div
                                    style={{
                                      fontWeight: 700,
                                      fontSize: 13.5,
                                      color: isCur ? 'var(--accent)' : '#fff',
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      whiteSpace: 'nowrap',
                                    }}
                                  >
                                    {t.title}
                                  </div>
                                  <div
                                    style={{
                                      fontSize: 12,
                                      color: 'var(--text-muted)',
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      whiteSpace: 'nowrap',
                                    }}
                                  >
                                    {t.artist} • {formatTime(t.duration)}
                                  </div>
                                </div>
                                <button
                                  className="icon-btn"
                                  title={isMyFav ? 'Убрать из моих любимых' : 'Добавить в мои любимые'}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleToggleFavorite(t.hash);
                                  }}
                                  style={{ color: isMyFav ? '#ff4d6d' : 'var(--text-muted)' }}
                                >
                                  <Heart size={16} fill={isMyFav ? '#ff4d6d' : 'none'} />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {selectedUserProfile.playlists.length > 0 && (
                      <div className="panel-card">
                        <h3 style={{ margin: '0 0 12px', fontSize: 15 }}>
                          Плейлисты ({selectedUserProfile.playlists.length})
                        </h3>
                        <div className="grid-2">
                          {selectedUserProfile.playlists.map((pl) => (
                            <div
                              key={pl.id}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 10,
                                padding: '10px 12px',
                                borderRadius: 12,
                                background: 'rgba(255,255,255,0.03)',
                                border: '1px solid rgba(255,255,255,0.06)',
                              }}
                            >
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontWeight: 700, fontSize: 13.5 }}>{pl.name}</div>
                                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                                  Треков: {pl.trackHashes.length}
                                </div>
                              </div>
                              <button
                                className="btn-secondary"
                                style={{ padding: '6px 10px', fontSize: 12 }}
                                onClick={() => handlePlayPlaylist(pl, false)}
                              >
                                <Play size={13} /> Слушать
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                );
              })()
            )}
          </>
        )}

        {/* TAB: ADMIN PANEL (admins only, never on TV) */}
        {tab === 'admin' && authUser?.isAdmin && !isTVDevice && (
          <>
            <input
              ref={adminBackupInputRef}
              type="file"
              accept="application/json,.json"
              style={{ display: 'none' }}
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                if (!window.confirm(`Восстановить базу данных из файла «${f.name}»?`)) return;
                setAdminBusy(true);
                try {
                  const text = await f.text();
                  const parsed = JSON.parse(text);
                  const res = await fetch('/api/admin/restore', {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${authToken}`,
                    },
                    body: JSON.stringify(parsed),
                  });
                  const data = await res.json();
                  if (res.ok) {
                    showToast('✅ База данных восстановлена из бэкапа!');
                    loadAdminOverview();
                  } else {
                    showToast(data?.error || 'Ошибка восстановления бэкапа');
                  }
                } catch {
                  showToast('Некорректный JSON-файл бэкапа');
                } finally {
                  setAdminBusy(false);
                }
              }}
            />

            <div className="section-header">
              <div>
                <span className="editorial-tag">👑 ADMIN CONTROL</span>
                <h2 style={{ marginTop: 4 }}>Админ-панель SeedWave</h2>
              </div>
              <button className="btn-secondary" onClick={loadAdminOverview} disabled={adminBusy}>
                Обновить данные
              </button>
            </div>

            {/* Sub-navigation tabs inside Admin Panel */}
            <div className="row" style={{ gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
              {(
                [
                  { id: 'overview', label: '📊 Обзор и сервер' },
                  { id: 'users', label: `👥 Пользователи (${adminOverview?.users.length || 0})` },
                  { id: 'content', label: `🎵 Треки и авторы (${tracks.length})` },
                  { id: 'access', label: '🔑 Регистрация и инвайты' },
                  { id: 'logs', label: `📜 Логи (${adminOverview?.logs?.length || 0})` },
                ] as const
              ).map((st) => (
                <button
                  key={st.id}
                  className={adminSubTab === st.id ? 'btn-primary' : 'btn-secondary'}
                  style={{ padding: '7px 13px', fontSize: 12.5 }}
                  onClick={() => setAdminSubTab(st.id)}
                >
                  {st.label}
                </button>
              ))}
            </div>

            {/* SUB-TAB 1: OVERVIEW, BROADCAST, ROOMS, CLUSTER, CLEANUP, BACKUP */}
            {adminSubTab === 'overview' && (
              <>
                {adminOverview && (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))',
                      gap: 12,
                      marginBottom: 16,
                    }}
                  >
                    <div className="panel-card" style={{ padding: '14px 16px' }}>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>👥 Аккаунты</div>
                      <div style={{ fontSize: 24, fontWeight: 800, color: '#fff', marginTop: 4 }}>
                        {adminOverview.stats.usersCount}
                      </div>
                    </div>
                    <div className="panel-card" style={{ padding: '14px 16px' }}>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>🟢 Пиры онлайн</div>
                      <div style={{ fontSize: 24, fontWeight: 800, color: '#4ade80', marginTop: 4 }}>
                        {adminOverview.stats.onlinePeers}
                      </div>
                    </div>
                    <div className="panel-card" style={{ padding: '14px 16px' }}>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>🎵 Библиотека</div>
                      <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--accent)', marginTop: 4 }}>
                        {adminOverview.stats.tracksCount} тр.
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {formatBytes(adminOverview.stats.totalLibraryBytes)}
                      </div>
                    </div>
                    <div className="panel-card" style={{ padding: '14px 16px' }}>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>🌐 Узлы кластера</div>
                      <div style={{ fontSize: 24, fontWeight: 800, color: 'var(--mint)', marginTop: 4 }}>
                        {adminOverview.stats.onlineClusterNodes}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        Комнат: {adminOverview.stats.activeRoomsCount}
                      </div>
                    </div>
                  </div>
                )}

                {/* Global Announcement */}
                <div className="panel-card" style={{ marginBottom: 16 }}>
                  <h3 style={{ marginBottom: 10 }}>📢 Объявление всем устройствам</h3>
                  <div className="row" style={{ gap: 8 }}>
                    <input
                      className="input"
                      style={{ flex: 1 }}
                      placeholder="Напиши сообщение — оно сразу всплывёт на всех ПК, телефонах и ТВ..."
                      value={adminBroadcastInput}
                      onChange={(e) => setAdminBroadcastInput(e.target.value)}
                    />
                    <button
                      className="btn-primary"
                      disabled={!adminBroadcastInput.trim() || adminBusy}
                      onClick={async () => {
                        setAdminBusy(true);
                        try {
                          const res = await fetch('/api/admin/broadcast', {
                            method: 'POST',
                            headers: {
                              'Content-Type': 'application/json',
                              Authorization: `Bearer ${authToken}`,
                            },
                            body: JSON.stringify({ message: adminBroadcastInput.trim() }),
                          });
                          const data = await res.json();
                          if (res.ok) {
                            setAdminBroadcastInput('');
                            showToast(`Отправлено устройствам: ${data.delivered}`);
                          }
                        } finally {
                          setAdminBusy(false);
                        }
                      }}
                    >
                      Отправить всем
                    </button>
                  </div>
                </div>

                {/* Cluster Force Update + Garbage Cleanup + Backup/Restore */}
                <div className="panel-card" style={{ marginBottom: 16 }}>
                  <h3 style={{ marginBottom: 12 }}>🛠️ Обслуживание сервера и кластера</h3>
                  <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
                    <button
                      className="btn-primary"
                      disabled={adminBusy}
                      onClick={async () => {
                        setAdminBusy(true);
                        try {
                          const res = await fetch('/api/admin/cluster/force-update', {
                            method: 'POST',
                            headers: { Authorization: `Bearer ${authToken}` },
                          });
                          const d = await res.json();
                          if (res.ok) {
                            showToast(`⬆️ Команда обновления отправлена узлам кластера (${d.notifiedNodes})`);
                            loadAdminOverview();
                          }
                        } finally {
                          setAdminBusy(false);
                        }
                      }}
                    >
                      ⬆️ Обновить все ПК кластера
                    </button>

                    <button
                      className="btn-secondary"
                      disabled={adminBusy}
                      onClick={async () => {
                        setAdminBusy(true);
                        try {
                          const res = await fetch('/api/admin/cleanup', {
                            method: 'POST',
                            headers: { Authorization: `Bearer ${authToken}` },
                          });
                          const d = await res.json();
                          if (res.ok) {
                            showToast(
                              `🧹 Очищено: обложек ${d.removedOrphanCovers}, файлов ${d.removedOrphanFiles}, битых ${d.removedBrokenTracks}`
                            );
                            loadAdminOverview();
                          }
                        } finally {
                          setAdminBusy(false);
                        }
                      }}
                    >
                      🧹 Очистить мусор ({adminOverview?.stats.orphanCoversCount || 0} лишн. обложек)
                    </button>

                    <button
                      className="btn-secondary"
                      disabled={adminBusy}
                      onClick={async () => {
                        if (
                          !window.confirm(
                            'Найти и удалить все повторяющиеся треки разом?\nОстанутся лучшие копии, а лайки и плейлисты сохранятся.'
                          )
                        ) {
                          return;
                        }
                        setAdminBusy(true);
                        try {
                          const res = await fetch('/api/admin/deduplicate-tracks', {
                            method: 'POST',
                            headers: { Authorization: `Bearer ${authToken}` },
                          });
                          const d = await res.json();
                          if (res.ok) {
                            if (d.removedCount > 0) {
                              showToast(
                                `♻️ Удалено повторов: ${d.removedCount} (освобождено ${formatBytes(d.freedBytes || 0)})`
                              );
                            } else {
                              showToast('✅ Повторяющихся треков не найдено');
                            }
                            loadAdminOverview();
                          } else {
                            showToast(d.error || 'Ошибка удаления повторов');
                          }
                        } finally {
                          setAdminBusy(false);
                        }
                      }}
                    >
                      ♻️ Удалить повторяющиеся треки
                    </button>

                    <button
                      className="btn-secondary"
                      disabled={adminBusy}
                      onClick={async () => {
                        setAdminBusy(true);
                        try {
                          const res = await fetch('/api/admin/scan-music-folder', {
                            method: 'POST',
                            headers: { Authorization: `Bearer ${authToken}` },
                          });
                          const d = await res.json();
                          if (res.ok) {
                            if ((d.newTracks || 0) > 0 || (d.newArtists || 0) > 0 || (d.updatedPhotos || 0) > 0) {
                              showToast(
                                `📥 Импорт Music: +${d.newTracks || 0} трек., +${d.newArtists || 0} арт., фото: ${d.updatedPhotos || 0}`
                              );
                            } else {
                              showToast('✅ Папка Music актуальна — новых треков нет');
                            }
                            loadAdminOverview();
                          }
                        } finally {
                          setAdminBusy(false);
                        }
                      }}
                    >
                      📥 Сканировать папку Music
                    </button>

                    <button
                      className="btn-secondary"
                      disabled={adminBusy}
                      onClick={async () => {
                        try {
                          const res = await fetch('/api/admin/backup', {
                            headers: { Authorization: `Bearer ${authToken}` },
                          });
                          if (!res.ok) return showToast('Ошибка скачивания бэкапа');
                          const blob = await res.blob();
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = `seedwave-backup-${new Date().toISOString().slice(0, 10)}.json`;
                          a.click();
                          URL.revokeObjectURL(url);
                          showToast('💾 Бэкап базы данных скачан');
                        } catch {
                          showToast('Не удалось скачать бэкап');
                        }
                      }}
                    >
                      💾 Скачать бэкап базы
                    </button>

                    <button
                      className="btn-secondary"
                      disabled={adminBusy}
                      onClick={() => adminBackupInputRef.current?.click()}
                    >
                      📥 Восстановить из бэкапа
                    </button>
                  </div>
                </div>

                {/* Active Rooms moderation */}
                <div className="panel-card">
                  <h3 style={{ marginBottom: 10 }}>🎧 Активные комнаты ({adminOverview?.rooms.length || 0})</h3>
                  {!adminOverview || adminOverview.rooms.length === 0 ? (
                    <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Сейчас нет активных комнат</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {adminOverview.rooms.map((r) => (
                        <div
                          key={r.code}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            padding: '10px 12px',
                            borderRadius: 12,
                            background: 'rgba(255,255,255,0.03)',
                            border: '1px solid var(--border)',
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                              {r.name} ({r.code}) {r.isPrivate ? '🔒 Приватная' : ''}
                            </div>
                            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                              Участников: {r.membersCount} • {r.isPlaying ? 'Играет' : 'На паузе'}
                            </div>
                          </div>
                          <button
                            className="btn-secondary btn-danger"
                            style={{ padding: '6px 12px', fontSize: 12 }}
                            disabled={adminBusy}
                            onClick={async () => {
                              setAdminBusy(true);
                              try {
                                await fetch(`/api/admin/rooms/${encodeURIComponent(r.code)}`, {
                                  method: 'DELETE',
                                  headers: { Authorization: `Bearer ${authToken}` },
                                });
                                showToast(`Комната ${r.code} закрыта`);
                                loadAdminOverview();
                              } finally {
                                setAdminBusy(false);
                              }
                            }}
                          >
                            Закрыть комнату
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

            {/* SUB-TAB 2: USERS MANAGEMENT (clean searchable cards + expandable controls + inline password reset) */}
            {adminSubTab === 'users' && (
              <div className="panel-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
                  <h3 style={{ margin: 0 }}>👥 Управление пользователями ({adminOverview?.users.length || 0})</h3>
                  <input
                    className="input"
                    style={{ maxWidth: 260 }}
                    placeholder="Поиск по имени или @логину..."
                    value={adminUserSearch}
                    onChange={(e) => setAdminUserSearch(e.target.value)}
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {(adminOverview?.users || [])
                    .filter((u) => {
                      const q = adminUserSearch.trim().toLowerCase();
                      if (!q) return true;
                      return u.displayName.toLowerCase().includes(q) || u.username.toLowerCase().includes(q);
                    })
                    .map((u) => {
                      const isExpanded = adminExpandedUserId === u.id;
                      const isResettingPass = adminResetPassUserId === u.id;
                      return (
                        <div
                          key={u.id}
                          style={{
                            padding: '12px 14px',
                            borderRadius: 14,
                            background: u.isAdmin
                              ? 'rgba(251,191,36,0.08)'
                              : u.isBanned
                              ? 'rgba(239,68,68,0.1)'
                              : 'rgba(255,255,255,0.03)',
                            border: isExpanded ? '1px solid rgba(255,77,26,0.45)' : '1px solid var(--border)',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                              <div
                                style={{
                                  width: 40,
                                  height: 40,
                                  borderRadius: '50%',
                                  background: u.avatarDataUrl
                                    ? `url(${u.avatarDataUrl}) center/cover`
                                    : 'linear-gradient(135deg, #ff4d1a, #f59e0b)',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  fontWeight: 800,
                                  fontSize: 15,
                                  color: '#fff',
                                  flexShrink: 0,
                                }}
                              >
                                {!u.avatarDataUrl && (u.displayName || u.username).slice(0, 1).toUpperCase()}
                              </div>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontWeight: 700, fontSize: 14, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                  <span>{u.displayName}</span>
                                  <span style={{ color: 'var(--text-muted)', fontWeight: 500, fontSize: 12.5 }}>@{u.username}</span>
                                  {u.isAdmin && (
                                    <span style={{ fontSize: 10.5, padding: '2px 7px', borderRadius: 999, background: 'rgba(251,191,36,0.2)', color: '#fbbf24' }}>
                                      👑 Админ
                                    </span>
                                  )}
                                  {u.isBanned && (
                                    <span style={{ fontSize: 10.5, padding: '2px 7px', borderRadius: 999, background: 'rgba(239,68,68,0.2)', color: '#f87171' }}>
                                      🚫 Бан
                                    </span>
                                  )}
                                  {u.chatMuted && (
                                    <span style={{ fontSize: 10.5, padding: '2px 7px', borderRadius: 999, background: 'rgba(245,158,11,0.2)', color: '#fbbf24' }}>
                                      🔇 Мут
                                    </span>
                                  )}
                                  {u.canUpload === false && (
                                    <span style={{ fontSize: 10.5, padding: '2px 7px', borderRadius: 999, background: 'rgba(248,113,113,0.18)', color: '#fca5a5' }}>
                                      ⛔ Без залива
                                    </span>
                                  )}
                                </div>
                                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                                  Сеансов: <b>{u.sessionsCount}</b> • Загружено треков: <b>{u.uploadsCount || 0}</b>
                                </div>
                              </div>
                            </div>

                            <div className="row" style={{ gap: 6 }}>
                              <button
                                className="btn-secondary"
                                style={{ padding: '6px 10px', fontSize: 12 }}
                                onClick={() => openUserProfile(u.id)}
                              >
                                Профиль
                              </button>
                              <button
                                className={isResettingPass ? 'btn-primary' : 'btn-secondary'}
                                style={{ padding: '6px 10px', fontSize: 12 }}
                                onClick={() => {
                                  setAdminResetPassUserId(isResettingPass ? null : u.id);
                                  setAdminResetPassValue('');
                                }}
                              >
                                🔑 Пароль
                              </button>
                              {!u.isSuperAdmin && (
                                <button
                                  className={isExpanded ? 'btn-primary' : 'btn-secondary'}
                                  style={{ padding: '6px 11px', fontSize: 12 }}
                                  onClick={() => setAdminExpandedUserId(isExpanded ? null : u.id)}
                                >
                                  Управление {isExpanded ? '▴' : '▾'}
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Inline password reset box */}
                          {isResettingPass && (
                            <div
                              className="row"
                              style={{
                                gap: 8,
                                marginTop: 10,
                                paddingTop: 10,
                                borderTop: '1px solid var(--border)',
                                flexWrap: 'wrap',
                              }}
                            >
                              <input
                                className="input"
                                style={{ flex: 1, minWidth: 180 }}
                                placeholder={`Новый пароль для @${u.username} (мин. 4 символа)`}
                                value={adminResetPassValue}
                                onChange={(e) => setAdminResetPassValue(e.target.value)}
                              />
                              <button
                                className="btn-primary"
                                style={{ padding: '7px 14px', fontSize: 12 }}
                                disabled={adminBusy || adminResetPassValue.trim().length < 4}
                                onClick={async () => {
                                  setAdminBusy(true);
                                  try {
                                    const res = await fetch(`/api/admin/users/${encodeURIComponent(u.id)}/reset-password`, {
                                      method: 'POST',
                                      headers: {
                                        'Content-Type': 'application/json',
                                        Authorization: `Bearer ${authToken}`,
                                      },
                                      body: JSON.stringify({ password: adminResetPassValue.trim() }),
                                    });
                                    if (res.ok) {
                                      showToast(`🔑 Пароль @${u.username} успешно обновлён`);
                                      setAdminResetPassUserId(null);
                                      setAdminResetPassValue('');
                                      loadAdminOverview();
                                    }
                                  } finally {
                                    setAdminBusy(false);
                                  }
                                }}
                              >
                                Сохранить пароль
                              </button>
                              <button
                                className="btn-secondary"
                                style={{ padding: '7px 12px', fontSize: 12 }}
                                onClick={() => setAdminResetPassUserId(null)}
                              >
                                Отмена
                              </button>
                            </div>
                          )}

                          {/* Expandable moderation controls */}
                          {isExpanded && !u.isSuperAdmin && (
                            <div
                              className="row"
                              style={{
                                gap: 8,
                                marginTop: 10,
                                paddingTop: 10,
                                borderTop: '1px solid var(--border)',
                                flexWrap: 'wrap',
                              }}
                            >
                              <button
                                className="btn-secondary"
                                style={{ padding: '6px 11px', fontSize: 12 }}
                                disabled={adminBusy}
                                onClick={async () => {
                                  setAdminBusy(true);
                                  try {
                                    const res = await fetch(`/api/admin/users/${encodeURIComponent(u.id)}/role`, {
                                      method: 'POST',
                                      headers: { Authorization: `Bearer ${authToken}` },
                                    });
                                    if (res.ok) {
                                      showToast(u.isAdmin ? `Права админа сняты у @${u.username}` : `👑 @${u.username} назначен админом`);
                                      loadAdminOverview();
                                    }
                                  } finally {
                                    setAdminBusy(false);
                                  }
                                }}
                              >
                                {u.isAdmin ? 'Снять права админа' : '👑 Сделать админом'}
                              </button>

                              {!u.isAdmin && (
                                <>
                                  <button
                                    className="btn-secondary"
                                    style={{ padding: '6px 11px', fontSize: 12 }}
                                    disabled={adminBusy}
                                    onClick={async () => {
                                      setAdminBusy(true);
                                      try {
                                        await fetch(`/api/admin/users/${encodeURIComponent(u.id)}/permissions`, {
                                          method: 'POST',
                                          headers: {
                                            'Content-Type': 'application/json',
                                            Authorization: `Bearer ${authToken}`,
                                          },
                                          body: JSON.stringify({ canUpload: u.canUpload === false }),
                                        });
                                        showToast(
                                          u.canUpload === false
                                            ? `Загрузка треков разрешена для @${u.username}`
                                            : `Загрузка треков запрещена для @${u.username}`
                                        );
                                        loadAdminOverview();
                                      } finally {
                                        setAdminBusy(false);
                                      }
                                    }}
                                  >
                                    {u.canUpload === false ? '✅ Разрешить залив' : '⛔ Запретить залив'}
                                  </button>

                                  <button
                                    className="btn-secondary"
                                    style={{ padding: '6px 11px', fontSize: 12 }}
                                    disabled={adminBusy}
                                    onClick={async () => {
                                      setAdminBusy(true);
                                      try {
                                        await fetch(`/api/admin/users/${encodeURIComponent(u.id)}/permissions`, {
                                          method: 'POST',
                                          headers: {
                                            'Content-Type': 'application/json',
                                            Authorization: `Bearer ${authToken}`,
                                          },
                                          body: JSON.stringify({ chatMuted: !u.chatMuted }),
                                        });
                                        showToast(u.chatMuted ? `Мут чата снят с @${u.username}` : `🔇 @${u.username} замучен в чате`);
                                        loadAdminOverview();
                                      } finally {
                                        setAdminBusy(false);
                                      }
                                    }}
                                  >
                                    {u.chatMuted ? '🔊 Размут чата' : '🔇 Мут чата'}
                                  </button>

                                  <button
                                    className="btn-secondary"
                                    style={{ padding: '6px 11px', fontSize: 12 }}
                                    disabled={adminBusy}
                                    onClick={async () => {
                                      setAdminBusy(true);
                                      try {
                                        await fetch(`/api/admin/users/${encodeURIComponent(u.id)}/kick`, {
                                          method: 'POST',
                                          headers: { Authorization: `Bearer ${authToken}` },
                                        });
                                        showToast(`Сеансы @${u.username} завершены`);
                                        loadAdminOverview();
                                      } finally {
                                        setAdminBusy(false);
                                      }
                                    }}
                                  >
                                    ⚡ Выкинуть
                                  </button>

                                  <button
                                    className="btn-secondary"
                                    style={{ padding: '6px 11px', fontSize: 12 }}
                                    disabled={adminBusy}
                                    onClick={async () => {
                                      setAdminBusy(true);
                                      try {
                                        await fetch(`/api/admin/users/${encodeURIComponent(u.id)}/ban`, {
                                          method: 'POST',
                                          headers: { Authorization: `Bearer ${authToken}` },
                                        });
                                        showToast(u.isBanned ? `@${u.username} разблокирован` : `@${u.username} заблокирован`);
                                        loadAdminOverview();
                                      } finally {
                                        setAdminBusy(false);
                                      }
                                    }}
                                  >
                                    {u.isBanned ? '✅ Разбан' : '🚫 Бан'}
                                  </button>

                                  {(u.uploadsCount || 0) > 0 && (
                                    <button
                                      className="btn-secondary btn-danger"
                                      style={{ padding: '6px 11px', fontSize: 12 }}
                                      disabled={adminBusy}
                                      onClick={async () => {
                                        if (
                                          !window.confirm(
                                            `Удалить ВСЕ треки (${u.uploadsCount}), загруженные @${u.username}, со всех серверов?`
                                          )
                                        )
                                          return;
                                        setAdminBusy(true);
                                        try {
                                          const res = await fetch(`/api/admin/users/${encodeURIComponent(u.id)}/tracks`, {
                                            method: 'DELETE',
                                            headers: { Authorization: `Bearer ${authToken}` },
                                          });
                                          const d = await res.json();
                                          if (res.ok) {
                                            showToast(`🗑️ Удалено треков: ${d.deletedCount}`);
                                            loadAdminOverview();
                                          }
                                        } finally {
                                          setAdminBusy(false);
                                        }
                                      }}
                                    >
                                      🗑️ Удалить все треки ({u.uploadsCount})
                                    </button>
                                  )}

                                  <button
                                    className="btn-secondary btn-danger"
                                    style={{ padding: '6px 11px', fontSize: 12 }}
                                    disabled={adminBusy}
                                    onClick={async () => {
                                      if (!window.confirm(`Удалить аккаунт @${u.username}?`)) return;
                                      setAdminBusy(true);
                                      try {
                                        await fetch(`/api/admin/users/${encodeURIComponent(u.id)}`, {
                                          method: 'DELETE',
                                          headers: { Authorization: `Bearer ${authToken}` },
                                        });
                                        showToast(`Аккаунт @${u.username} удалён`);
                                        setAdminExpandedUserId(null);
                                        loadAdminOverview();
                                      } finally {
                                        setAdminBusy(false);
                                      }
                                    }}
                                  >
                                    <Trash2 size={12} /> Удалить аккаунт
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              </div>
            )}

            {/* SUB-TAB 3: TRACKS EDIT/DELETE + DUPLICATES + ARTISTS MERGE */}
            {adminSubTab === 'content' && (
              <>
                {/* Inline Track Metadata & Cover Editor */}
                {adminEditTrack && (
                  <div
                    className="panel-card"
                    style={{
                      marginBottom: 16,
                      border: '1px solid rgba(255, 77, 26, 0.5)',
                      background: 'rgba(255, 77, 26, 0.08)',
                    }}
                  >
                    <h3 style={{ marginBottom: 10 }}>✏️ Редактирование трека</h3>
                    <div className="grid-2" style={{ gap: 10, marginBottom: 10 }}>
                      <input
                        className="input"
                        placeholder="Название трека"
                        value={adminEditTrack.title}
                        onChange={(e) => setAdminEditTrack({ ...adminEditTrack, title: e.target.value })}
                      />
                      <input
                        className="input"
                        placeholder="Исполнитель"
                        value={adminEditTrack.artist}
                        onChange={(e) => setAdminEditTrack({ ...adminEditTrack, artist: e.target.value })}
                      />
                    </div>
                    <div className="row" style={{ gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
                      <select
                        className="input"
                        style={{ maxWidth: 180 }}
                        value={adminEditTrack.vibe}
                        onChange={(e) =>
                          setAdminEditTrack({ ...adminEditTrack, vibe: e.target.value as Exclude<VibeId, 'all'> })
                        }
                      >
                        {VIBES.filter((v) => v.id !== 'all').map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.emoji} {v.label}
                          </option>
                        ))}
                      </select>
                      <label className="btn-secondary" style={{ cursor: 'pointer', fontSize: 12 }}>
                        🎨 Заменить обложку
                        <input
                          type="file"
                          accept="image/*"
                          style={{ display: 'none' }}
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            try {
                              const dataUrl = await compressImageToDataUrl(f, 512, 0.8);
                              setAdminEditTrack((prev) => (prev ? { ...prev, coverDataUrl: dataUrl } : prev));
                              showToast('Обложка готова — нажми «Сохранить»');
                            } catch {
                              showToast('Не удалось обработать обложку');
                            }
                          }}
                        />
                      </label>
                      {adminEditTrack.coverDataUrl && (
                        <span style={{ fontSize: 12, color: '#4ade80' }}>✓ Новая обложка выбрана</span>
                      )}
                    </div>
                    <div className="row" style={{ gap: 8 }}>
                      <button
                        className="btn-primary"
                        disabled={adminBusy}
                        onClick={async () => {
                          setAdminBusy(true);
                          try {
                            const res = await fetch(`/api/admin/tracks/${encodeURIComponent(adminEditTrack.hash)}`, {
                              method: 'PATCH',
                              headers: {
                                'Content-Type': 'application/json',
                                Authorization: `Bearer ${authToken}`,
                              },
                              body: JSON.stringify({
                                title: adminEditTrack.title,
                                artist: adminEditTrack.artist,
                                vibe: adminEditTrack.vibe,
                                coverDataUrl: adminEditTrack.coverDataUrl,
                              }),
                            });
                            if (res.ok) {
                              showToast('✅ Трек обновлён на всех серверах');
                              setAdminEditTrack(null);
                              loadAdminOverview();
                            }
                          } finally {
                            setAdminBusy(false);
                          }
                        }}
                      >
                        Сохранить изменения
                      </button>
                      <button className="btn-secondary" onClick={() => setAdminEditTrack(null)}>
                        Отмена
                      </button>
                    </div>
                  </div>
                )}

                {/* Duplicates finder */}
                {adminOverview?.duplicates && adminOverview.duplicates.length > 0 && (
                  <div className="panel-card" style={{ marginBottom: 16 }}>
                    <h3 style={{ marginBottom: 10 }}>⚠️ Найденные дубликаты ({adminOverview.duplicates.length} групп)</h3>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {adminOverview.duplicates.map((grp) => (
                        <div
                          key={grp.key}
                          style={{
                            padding: 10,
                            borderRadius: 10,
                            background: 'rgba(245,158,11,0.08)',
                            border: '1px solid rgba(245,158,11,0.35)',
                          }}
                        >
                          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 6 }}>
                            {grp.items[0].artist} — {grp.items[0].title} ({grp.items.length} копии)
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            {grp.items.map((it) => (
                              <div
                                key={it.hash}
                                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12 }}
                              >
                                <span>
                                  #{it.hash.slice(0, 7)} • {formatBytes(it.size)} • {formatTime(it.duration)}
                                  {it.uploadedByName ? ` • ${it.uploadedByName}` : ''}
                                </span>
                                <button
                                  className="btn-secondary btn-danger"
                                  style={{ padding: '3px 8px', fontSize: 11 }}
                                  disabled={adminBusy}
                                  onClick={async () => {
                                    setAdminBusy(true);
                                    try {
                                      const res = await fetch(`/api/library/${encodeURIComponent(it.hash)}`, {
                                        method: 'DELETE',
                                        headers: { Authorization: `Bearer ${authToken}` },
                                      });
                                      if (res.ok) {
                                        engineRef.current?.removeSeed(it.hash);
                                        showToast('Дубликат удалён со всех серверов');
                                        loadAdminOverview();
                                      }
                                    } finally {
                                      setAdminBusy(false);
                                    }
                                  }}
                                >
                                  Удалить копию
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Artists merge & delete */}
                {adminOverview?.artists && adminOverview.artists.length > 0 && (
                  <div className="panel-card" style={{ marginBottom: 16 }}>
                    <h3 style={{ marginBottom: 10 }}>🎤 Авторы и объединение дубликатов ({adminOverview.artists.length})</h3>
                    {adminOverview.artists.length >= 2 && (
                      <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                        <select
                          className="input"
                          style={{ flex: 1, minWidth: 160 }}
                          value={adminMergeSourceId}
                          onChange={(e) => setAdminMergeSourceId(e.target.value)}
                        >
                          <option value="">Кого объединить (удалится)...</option>
                          {adminOverview.artists.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name} ({a.tracksCount} тр.)
                            </option>
                          ))}
                        </select>
                        <span style={{ color: 'var(--text-muted)' }}>→</span>
                        <select
                          className="input"
                          style={{ flex: 1, minWidth: 160 }}
                          value={adminMergeTargetId}
                          onChange={(e) => setAdminMergeTargetId(e.target.value)}
                        >
                          <option value="">В какого автора (останется)...</option>
                          {adminOverview.artists.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name} ({a.tracksCount} тр.)
                            </option>
                          ))}
                        </select>
                        <button
                          className="btn-primary"
                          disabled={!adminMergeSourceId || !adminMergeTargetId || adminMergeSourceId === adminMergeTargetId || adminBusy}
                          onClick={async () => {
                            setAdminBusy(true);
                            try {
                              const res = await fetch('/api/admin/artists/merge', {
                                method: 'POST',
                                headers: {
                                  'Content-Type': 'application/json',
                                  Authorization: `Bearer ${authToken}`,
                                },
                                body: JSON.stringify({ sourceId: adminMergeSourceId, targetId: adminMergeTargetId }),
                              });
                              const d = await res.json();
                              if (res.ok) {
                                showToast(`✅ Авторы объединены (перенесено треков: ${d.updatedTracks})`);
                                setAdminMergeSourceId('');
                                setAdminMergeTargetId('');
                                loadAdminOverview();
                              }
                            } finally {
                              setAdminBusy(false);
                            }
                          }}
                        >
                          Объединить
                        </button>
                      </div>
                    )}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {adminOverview.artists.map((a) => (
                        <div
                          key={a.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            padding: '5px 10px',
                            borderRadius: 999,
                            background: 'rgba(255,255,255,0.04)',
                            border: '1px solid var(--border)',
                            fontSize: 12,
                          }}
                        >
                          <span>
                            {a.name} ({a.tracksCount})
                          </span>
                          <button
                            type="button"
                            style={{ background: 'none', border: 'none', color: '#f87171', cursor: 'pointer', padding: 0 }}
                            title="Удалить автора"
                            onClick={async () => {
                              if (!window.confirm(`Удалить автора «${a.name}»?`)) return;
                              setAdminBusy(true);
                              try {
                                await fetch(`/api/admin/artists/${encodeURIComponent(a.id)}`, {
                                  method: 'DELETE',
                                  headers: { Authorization: `Bearer ${authToken}` },
                                });
                                showToast(`Автор «${a.name}» удалён`);
                                loadAdminOverview();
                              } finally {
                                setAdminBusy(false);
                              }
                            }}
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Server Library Tracks edit & deletion */}
                <div className="panel-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
                    <h3>🎵 Треки на сервере ({tracks.length})</h3>
                    <input
                      className="input"
                      style={{ maxWidth: 260 }}
                      placeholder="Поиск трека..."
                      value={adminTrackSearch}
                      onChange={(e) => setAdminTrackSearch(e.target.value)}
                    />
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 380, overflowY: 'auto' }}>
                    {tracks
                      .filter(
                        (t) =>
                          !adminTrackSearch.trim() ||
                          `${t.title} ${t.artist}`.toLowerCase().includes(adminTrackSearch.trim().toLowerCase())
                      )
                      .map((t) => {
                        const uploader = adminOverview?.trackUploaders?.[t.hash];
                        return (
                          <div
                            key={t.hash}
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              padding: '8px 10px',
                              borderRadius: 10,
                              background: 'rgba(255,255,255,0.03)',
                              border: '1px solid var(--border)',
                              gap: 10,
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                              <div
                                style={{
                                  width: 36,
                                  height: 36,
                                  borderRadius: 8,
                                  background:
                                    settings.loadCovers && trackCovers[t.hash]
                                      ? `url(${trackCovers[t.hash]}) center/cover`
                                      : t.coverGradient,
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0,
                                }}
                              >
                                {!(settings.loadCovers && trackCovers[t.hash]) && <Music2 size={14} color="#fff" />}
                              </div>
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontWeight: 700, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {t.title}
                                </div>
                                <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                                  {t.artist} • {formatBytes(t.size)}
                                  {uploader ? ` • Загрузил: ${uploader.uploadedByName}` : ''}
                                </div>
                              </div>
                            </div>
                            <div className="row" style={{ gap: 6, flexShrink: 0 }}>
                              <button
                                className="btn-secondary"
                                style={{ padding: '5px 9px', fontSize: 11.5 }}
                                onClick={() =>
                                  setAdminEditTrack({
                                    hash: t.hash,
                                    title: t.title,
                                    artist: t.artist,
                                    vibe: t.vibe || 'chill',
                                  })
                                }
                              >
                                ✏️ Изм.
                              </button>
                              <button
                                className="btn-secondary btn-danger"
                                style={{ padding: '5px 10px', fontSize: 11.5 }}
                                disabled={adminBusy}
                                onClick={async () => {
                                  if (!window.confirm(`Удалить «${t.artist} — ${t.title}» со всех серверов кластера?`)) return;
                                  setAdminBusy(true);
                                  try {
                                    const res = await fetch(`/api/library/${encodeURIComponent(t.hash)}`, {
                                      method: 'DELETE',
                                      headers: { Authorization: `Bearer ${authToken}` },
                                    });
                                    if (res.ok) {
                                      engineRef.current?.removeSeed(t.hash);
                                      showToast(`🗑️ Трек «${t.title}» удалён со всех серверов`);
                                      loadAdminOverview();
                                    }
                                  } finally {
                                    setAdminBusy(false);
                                  }
                                }}
                              >
                                <Trash2 size={12} /> Удалить
                              </button>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>
              </>
            )}

            {/* SUB-TAB 4: REGISTRATION CONTROL & INVITE CODES */}
            {adminSubTab === 'access' && (
              <>
                <div className="panel-card" style={{ marginBottom: 16 }}>
                  <h3 style={{ marginBottom: 10 }}>🚪 Режим регистрации новых пользователей</h3>
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    {(
                      [
                        { id: 'open', label: '🟢 Открытая для всех' },
                        { id: 'invite', label: '🔑 Только по инвайт-коду' },
                        { id: 'closed', label: '🔒 Закрыта полностью' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        className={adminOverview?.config?.registrationMode === m.id ? 'btn-primary' : 'btn-secondary'}
                        disabled={adminBusy}
                        onClick={async () => {
                          setAdminBusy(true);
                          try {
                            const res = await fetch('/api/admin/config', {
                              method: 'POST',
                              headers: {
                                'Content-Type': 'application/json',
                                Authorization: `Bearer ${authToken}`,
                              },
                              body: JSON.stringify({ registrationMode: m.id }),
                            });
                            if (res.ok) {
                              showToast(`Режим регистрации: ${m.label}`);
                              loadAdminOverview();
                            }
                          } finally {
                            setAdminBusy(false);
                          }
                        }}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="panel-card">
                  <h3 style={{ marginBottom: 10 }}>🎟️ Инвайт-коды приглашения</h3>
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                    <input
                      className="input"
                      style={{ flex: 1, minWidth: 160 }}
                      placeholder="Заметка (например: для Саши)"
                      value={adminInviteNote}
                      onChange={(e) => setAdminInviteNote(e.target.value)}
                    />
                    <input
                      className="input"
                      type="number"
                      min={0}
                      max={1000}
                      style={{ width: 120 }}
                      title="Макс. использований (0 = безлимит)"
                      value={adminInviteMaxUses}
                      onChange={(e) => setAdminInviteMaxUses(Number(e.target.value) || 0)}
                    />
                    <button
                      className="btn-primary"
                      disabled={adminBusy}
                      onClick={async () => {
                        setAdminBusy(true);
                        try {
                          const res = await fetch('/api/admin/invites', {
                            method: 'POST',
                            headers: {
                              'Content-Type': 'application/json',
                              Authorization: `Bearer ${authToken}`,
                            },
                            body: JSON.stringify({ note: adminInviteNote, maxUses: adminInviteMaxUses }),
                          });
                          const d = await res.json();
                          if (res.ok) {
                            setAdminInviteNote('');
                            showToast(`🎟️ Создан код: ${d.invite.code}`);
                            loadAdminOverview();
                          }
                        } finally {
                          setAdminBusy(false);
                        }
                      }}
                    >
                      + Создать код
                    </button>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {(adminOverview?.config?.invites || []).length === 0 ? (
                      <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Инвайт-кодов пока нет</div>
                    ) : (
                      (adminOverview?.config?.invites || []).map((inv) => (
                        <div
                          key={inv.code}
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            padding: '8px 12px',
                            borderRadius: 10,
                            background: 'rgba(255,255,255,0.03)',
                            border: '1px solid var(--border)',
                            gap: 10,
                          }}
                        >
                          <div>
                            <code style={{ fontWeight: 800, color: 'var(--accent)', fontSize: 13.5 }}>{inv.code}</code>
                            <span style={{ fontSize: 12, color: 'var(--text-muted)', marginLeft: 8 }}>
                              {inv.note ? `${inv.note} • ` : ''}Использован: {inv.usedCount}/{inv.maxUses || '∞'}
                            </span>
                          </div>
                          <div className="row" style={{ gap: 6 }}>
                            <button
                              className="btn-secondary"
                              style={{ padding: '4px 9px', fontSize: 11.5 }}
                              onClick={() => {
                                navigator.clipboard?.writeText(inv.code);
                                showToast(`Скопирован код ${inv.code}`);
                              }}
                            >
                              Копировать
                            </button>
                            <button
                              className="btn-secondary btn-danger"
                              style={{ padding: '4px 9px', fontSize: 11.5 }}
                              onClick={async () => {
                                await fetch(`/api/admin/invites/${encodeURIComponent(inv.code)}`, {
                                  method: 'DELETE',
                                  headers: { Authorization: `Bearer ${authToken}` },
                                });
                                loadAdminOverview();
                              }}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </>
            )}

            {/* SUB-TAB 5: LIVE SERVER & CLUSTER LOGS */}
            {adminSubTab === 'logs' && (
              <div className="panel-card">
                <h3 style={{ marginBottom: 10 }}>📜 Журнал событий сервера</h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5, maxHeight: 460, overflowY: 'auto', fontFamily: 'monospace', fontSize: 12 }}>
                  {(adminOverview?.logs || []).map((l) => (
                    <div
                      key={l.id}
                      style={{
                        padding: '6px 10px',
                        borderRadius: 8,
                        background:
                          l.level === 'warn'
                            ? 'rgba(245,158,11,0.1)'
                            : l.level === 'error'
                            ? 'rgba(239,68,68,0.12)'
                            : 'rgba(255,255,255,0.03)',
                        border: '1px solid var(--border)',
                        color: l.level === 'warn' ? '#fbbf24' : l.level === 'error' ? '#f87171' : 'rgba(255,255,255,0.88)',
                      }}
                    >
                      <span style={{ color: 'var(--text-muted)', marginRight: 8 }}>
                        [{new Date(l.ts).toLocaleTimeString('ru-RU')}]
                      </span>
                      {l.message}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
        </>
        )}
      </main>

      {/* RIGHT SIDEBAR (Living Turntable + Visualizer + Up Next Queue + Playlists) */}
      {!isWaveFullscreen && (
        <aside className="rightbar">
          <div className={`vinyl-card ${isPlaying ? 'playing' : ''}`}>
            <div
              className="vinyl-stage"
              onClick={() => (currentTrack ? setPlayerOpen(true) : tracks[0] && playTrack(tracks[0]))}
              title="Открыть 3D-плеер"
            >
              <div className="vinyl-aura" />
              <div className="vinyl-wrap">
                <div className={`vinyl-disc ${isPlaying && settings.enable3DAnimations ? 'spinning' : ''}`}>
                  <div
                    className="vinyl-label"
                    style={{
                      background: currentCoverUrl
                        ? `url(${currentCoverUrl}) center/cover`
                        : currentTrack?.coverGradient || 'var(--gradient)',
                    }}
                  />
                  <div className="vinyl-hole" />
                </div>
                <div className="vinyl-sheen" />
              </div>
              {/* Animated Turntable Tonearm */}
              <div className={`tonearm ${isPlaying ? 'engaged' : ''}`} aria-hidden="true">
                <span className="tonearm-base" />
                <span className="tonearm-rod" />
                <span className="tonearm-head" />
              </div>
            </div>

            <div style={{ width: '100%' }}>
              <div className="track-title" style={{ fontSize: 14.5 }}>
                {currentTrack ? currentTrack.title : 'Выбери трек'}
              </div>
              <div className="track-meta" style={{ justifyContent: 'center' }}>
                {currentTrack ? currentTrack.artist : 'Нажми Play или «Мою волну»'}
              </div>
            </div>

            <div className="vinyl-vis-box">
              <AudioVisualizer analyser={analyserState} isPlaying={isPlaying} mode="bars" height={42} />
            </div>

            {currentTrack && (
              <div className="vinyl-quick-actions">
                <button
                  className={`icon-btn ${favoriteHashes.has(currentTrack.hash) ? 'btn-liked-icon' : ''}`}
                  style={{ width: 32, height: 32 }}
                  onClick={() => handleToggleFavorite(currentTrack.hash)}
                  title="В любимое"
                >
                  <Heart size={14} fill={favoriteHashes.has(currentTrack.hash) ? 'currentColor' : 'none'} />
                </button>
              </div>
            )}
          </div>

          {/* Live Up Next Queue */}
          {upNextSidebarTracks.length > 0 && (
            <div>
              <div className="nav-section-label" style={{ paddingLeft: 4 }}>
                Далее в очереди {playNextQueue.length > 0 ? `(${playNextQueue.length} добавл.)` : ''}
              </div>
              {playNextQueue.length > 0 && (
                <div className="quick-list" style={{ marginTop: 6, marginBottom: 8 }}>
                  {playNextQueue.map((t, idx) => (
                    <div key={`pn-${t.hash}-${idx}`} className="play-next-row">
                      <button
                        className="play-next-main"
                        onClick={() => {
                          removePlayNextItem(idx);
                          playTrack(t, { keepWave: isWaveActive });
                        }}
                      >
                        <div className="track-title" style={{ fontSize: 12.5 }}>{t.title}</div>
                        <div className="track-meta" style={{ fontSize: 10.5 }}>{t.artist}</div>
                      </button>
                      <div className="play-next-ctrls">
                        <button
                          className="icon-btn"
                          style={{ width: 22, height: 22 }}
                          onClick={() => movePlayNextItem(idx, -1)}
                          disabled={idx === 0}
                          title="Выше"
                        >
                          <ArrowUp size={11} />
                        </button>
                        <button
                          className="icon-btn"
                          style={{ width: 22, height: 22 }}
                          onClick={() => movePlayNextItem(idx, 1)}
                          disabled={idx === playNextQueue.length - 1}
                          title="Ниже"
                        >
                          <ArrowDown size={11} />
                        </button>
                        <button
                          className="icon-btn"
                          style={{ width: 22, height: 22 }}
                          onClick={() => removePlayNextItem(idx)}
                          title="Убрать"
                        >
                          <X size={11} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <div className="quick-list" style={{ marginTop: 6 }}>
                {upNextSidebarTracks.map((t) => {
                  const cUrl = settings.loadCovers ? trackCovers[t.hash] : undefined;
                  return (
                    <button key={t.hash} className="quick-item" onClick={() => playTrack(t)}>
                      <div
                        className="player-cover"
                        style={{
                          width: 34,
                          height: 34,
                          background: cUrl ? `url(${cUrl}) center/cover` : t.coverGradient,
                        }}
                      >
                        {!cUrl && <Music2 size={14} color="#fff" />}
                      </div>
                      <div className="track-info">
                        <div className="track-title" style={{ fontSize: 12.5 }}>{t.title}</div>
                        <div className="track-meta" style={{ fontSize: 10.5 }}>
                          {t.artist} • {formatTime(t.duration)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {authUser && (
            <div>
              <div className="nav-section-label" style={{ paddingLeft: 4 }}>Твои плейлисты</div>
              <div className="quick-list" style={{ marginTop: 6 }}>
                {playlists.length === 0 ? (
                  <button className="quick-item" onClick={() => setTab('playlists')}>
                    <Plus size={16} color="var(--accent)" />
                    <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>Создать первый плейлист</span>
                  </button>
                ) : (
                  playlists.slice(0, 4).map((pl) => (
                    <button key={pl.id} className="quick-item" onClick={() => handlePlayPlaylist(pl, false)}>
                      <div
                        className="player-cover"
                        style={{
                          width: 34,
                          height: 34,
                          background:
                            settings.loadCovers && pl.coverDataUrl
                              ? `url(${pl.coverDataUrl}) center/cover`
                              : pl.coverGradient,
                        }}
                      />
                      <div className="track-info">
                        <div className="track-title" style={{ fontSize: 12.5 }}>{pl.name}</div>
                        <div className="track-meta" style={{ fontSize: 10.5 }}>{pl.trackHashes.length} трек.</div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          {authUser && (
            <div>
              <div className="nav-section-label" style={{ paddingLeft: 4 }}>Активные комнаты</div>
              <div className="quick-list" style={{ marginTop: 6 }}>
                {roomsList.length === 0 ? (
                  <button className="quick-item" onClick={() => setTab('rooms')}>
                    <Radio size={15} color="var(--accent)" />
                    <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>Создать эфир с друзьями</span>
                  </button>
                ) : (
                  roomsList.slice(0, 3).map((r) => (
                    <button
                      key={r.code}
                      className="quick-item"
                      onClick={() => {
                        engineRef.current?.joinRoom(r.code);
                        setTab('rooms');
                      }}
                    >
                      <span className="dot" />
                      <div className="track-info">
                        <div className="track-title" style={{ fontSize: 12.5 }}>{r.name}</div>
                        <div className="track-meta" style={{ fontSize: 10.5 }}>
                          {r.code} • {r.membersCount} чел.
                        </div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </aside>
      )}

      {/* FLOATING MINI-PLAYER DOCK (PC: sleek Yandex-style horizontal bar; Mobile: compact card; hidden on My Wave & TV) */}
      <div
        className="player-dock-outer"
        style={tab === 'wave' || isTVDevice ? { display: 'none' } : undefined}
      >
        <footer
          className="player-bar pc-ym-bar"
          onPointerDown={(e) => {
            if (!currentTrack || duration <= 0) return;
            const target = e.target as HTMLElement | null;
            if (target?.closest('button, input, a, .pc-ym-more-popover, .pc-ym-vol-popover')) return;
            const rect = e.currentTarget.getBoundingClientRect();
            if (rect.width <= 0) return;
            pcBarScrubRef.current = true;
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // ignore
            }
            const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            handleSeek(pct * duration);
          }}
          onPointerMove={(e) => {
            if (!pcBarScrubRef.current || !currentTrack || duration <= 0) return;
            const rect = e.currentTarget.getBoundingClientRect();
            if (rect.width <= 0) return;
            const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            handleSeek(pct * duration);
          }}
          onPointerUp={(e) => {
            if (!pcBarScrubRef.current) return;
            pcBarScrubRef.current = false;
            try {
              e.currentTarget.releasePointerCapture(e.pointerId);
            } catch {
              // ignore
            }
          }}
          onPointerCancel={() => {
            pcBarScrubRef.current = false;
          }}
        >
          {/* Interactive Progress Background Fill + Top Scrub Line */}
          <div
            className="pc-ym-progress-bg"
            style={{ width: `${progressPct}%` }}
            aria-hidden="true"
          />
          <input
            type="range"
            className="pc-ym-seek-top"
            min={0}
            max={Math.max(1, duration)}
            step={0.2}
            value={Math.min(currentTime, duration || 1)}
            onChange={(e) => handleSeek(Number(e.target.value))}
            aria-label="Перемотка трека"
          />

          {/* LEFT: Cover + Title/Artist + 3-dots */}
          <div className="pc-ym-left">
            <div
              className="pc-ym-cover"
              style={{
                background: currentCoverUrl
                  ? `url(${currentCoverUrl}) center/cover`
                  : currentTrack?.coverGradient || 'var(--gradient)',
              }}
            >
              {!currentCoverUrl && <Music2 size={18} color="#fff" />}
            </div>
            <div className="pc-ym-meta">
              <div className="pc-ym-title-row">
                <span
                  className="pc-ym-title"
                  style={currentTrack ? { cursor: 'pointer' } : undefined}
                  title={currentTrack ? 'Перейти к плейлисту / альбому' : undefined}
                  onClick={() => {
                    if (!currentTrack) return;
                    const targetPl =
                      playlists.find((p) => p.artistId && p.trackHashes.includes(currentTrack.hash)) ||
                      playlists.find((p) => p.trackHashes.includes(currentTrack.hash)) ||
                      null;
                    if (targetPl) {
                      setSelectedPlaylistId(targetPl.id);
                      setTab('favorites');
                      setCollectionView('playlists');
                    } else {
                      const art =
                        artistLookup.byId.get(currentTrack.artistId || '') ||
                        artistLookup.byName.get(currentTrack.artist.trim().toLowerCase());
                      if (art) {
                        setSelectedArtistId(art.id);
                        setTab('favorites');
                        setCollectionView('artists');
                      }
                    }
                  }}
                >
                  {currentTrack?.title || 'SeedWave готов'}
                </span>
                {currentTrack && (
                  <div className="pc-ym-more-wrap">
                    <button
                      type="button"
                      className={`pc-ym-icon-sm ${pcMoreOpen ? 'active' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setPcMoreOpen((v) => !v);
                      }}
                      title="Ещё"
                      aria-label="Ещё"
                    >
                      <MoreHorizontal size={16} />
                    </button>
                  </div>
                )}
              </div>
              <div
                className="pc-ym-artist"
                style={currentTrack ? { cursor: 'pointer' } : undefined}
                title={currentTrack ? 'Перейти к автору' : undefined}
                onClick={() => {
                  if (!currentTrack) return;
                  const primary = String(currentTrack.artist || '').split(/,|&|feat\.|ft\./i)[0].trim().toLowerCase();
                  const found =
                    artistLookup.byName.get(primary) ||
                    artists.find((a) => a.name.trim().toLowerCase() === primary) ||
                    artistLookup.byId.get(currentTrack.artistId || '');
                  if (found) {
                    setSelectedArtistId(found.id);
                    setTab('favorites');
                    setCollectionView('artists');
                  }
                }}
              >
                {currentTrack ? currentTrack.artist : 'Запусти «Мою волну»'}
              </div>
            </div>
          </div>

          {/* CENTER: Dislike · Shuffle · Prev · Orange Play/Pause · Next · Repeat · Like */}
          <div className="pc-ym-center">
            <button
              type="button"
              className="pc-ym-ctrl"
              disabled={!currentTrack}
              onClick={() => currentTrack && handleDislikeTrack(currentTrack.hash)}
              title="Не нравится (пропустить)"
              aria-label="Не нравится"
            >
              <HeartOff
                size={18}
                fill={currentTrack && dislikedSet.has(currentTrack.hash) ? '#ff4d6d' : 'none'}
                color={currentTrack && dislikedSet.has(currentTrack.hash) ? '#ff4d6d' : 'currentColor'}
              />
            </button>
            <button
              type="button"
              className={`pc-ym-ctrl ${shuffle ? 'active' : ''}`}
              onClick={() => setShuffle(!shuffle)}
              title="Перемешать"
              aria-label="Перемешать"
            >
              <Shuffle size={17} />
            </button>
            <button
              type="button"
              className="pc-ym-ctrl main"
              onClick={() => playAdjacent(-1)}
              title="Предыдущий"
              aria-label="Предыдущий"
            >
              <SkipBack size={19} fill="currentColor" />
            </button>
            <button
              type="button"
              className="pc-ym-play"
              onClick={togglePlay}
              title={isPlaying ? 'Пауза' : 'Воспроизвести'}
              aria-label={isPlaying ? 'Пауза' : 'Воспроизвести'}
            >
              {isPlaying ? (
                <Pause size={20} fill="currentColor" />
              ) : (
                <Play size={20} fill="currentColor" style={{ marginLeft: 2 }} />
              )}
            </button>
            <button
              type="button"
              className="pc-ym-ctrl main"
              onClick={() => playAdjacent(1)}
              title="Следующий"
              aria-label="Следующий"
            >
              <SkipForward size={19} fill="currentColor" />
            </button>
            <button
              type="button"
              className={`pc-ym-ctrl ${repeat !== 'off' ? 'active' : ''}`}
              onClick={() => setRepeat((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'))}
              title={`Повтор: ${repeat}`}
              aria-label="Повтор"
            >
              {repeat === 'one' ? <Repeat1 size={17} /> : <Repeat size={17} />}
            </button>
            <button
              type="button"
              className={`pc-ym-ctrl ${currentTrack && favoriteHashes.has(currentTrack.hash) ? 'liked' : ''}`}
              disabled={!currentTrack}
              onClick={() => currentTrack && handleToggleFavorite(currentTrack.hash)}
              title="Нравится"
              aria-label="Нравится"
            >
              <Heart
                size={18}
                fill={currentTrack && favoriteHashes.has(currentTrack.hash) ? 'currentColor' : 'none'}
              />
            </button>
          </div>

          {/* RIGHT: Lyrics · Queue · Divider · Equalizer · Vertical Volume */}
          <div className="pc-ym-right">
            <button
              type="button"
              className={`pc-ym-ctrl ${pcHandoffOpen ? 'active' : ''}`}
              style={{ position: 'relative' }}
              onClick={() => {
                setPcSoundOpen(false);
                setPcQueueOpen(false);
                setPcHandoffOpen((v) => !v);
              }}
              title="Устройства и пульт ТВ"
              aria-label="Устройства и пульт ТВ"
            >
              <Tv size={18} />
              {devices.some((d) => d.peerId !== engineRef.current?.peerId) && (
                <span
                  style={{
                    position: 'absolute',
                    top: 5,
                    right: 5,
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: '#2ee6a8',
                  }}
                />
              )}
            </button>
            <button
              type="button"
              className={`pc-ym-ctrl ${lyricsOpen ? 'active' : ''}`}
              disabled={!currentTrack}
              onClick={() => setLyricsOpen((v) => !v)}
              title="Текст песни"
              aria-label="Текст песни"
            >
              <FileText size={18} />
            </button>
            <button
              type="button"
              className={`pc-ym-ctrl ${pcQueueOpen ? 'active' : ''}`}
              onClick={() => {
                setPcSoundOpen(false);
                setPcQueueOpen((v) => !v);
              }}
              title="Очередь воспроизведения"
              aria-label="Очередь"
            >
              <ListMusic size={18} />
            </button>
            <span className="pc-ym-divider" aria-hidden="true" />
            <button
              type="button"
              className={`pc-ym-ctrl ${pcSoundOpen ? 'active' : ''}`}
              onClick={() => {
                setPcQueueOpen(false);
                setPcSoundOpen((v) => !v);
              }}
              title="Настройки звука и эквалайзер"
              aria-label="Настройки звука"
            >
              <SlidersHorizontal size={17} />
            </button>
            <div
              className="pc-ym-vol-wrap"
              onMouseEnter={() => {
                if (pcVolTimerRef.current) window.clearTimeout(pcVolTimerRef.current);
                setPcVolOpen(true);
              }}
              onMouseLeave={() => {
                pcVolTimerRef.current = window.setTimeout(() => setPcVolOpen(false), 260);
              }}
            >
              <button
                type="button"
                className="pc-ym-ctrl"
                onClick={() => {
                  if (volume > 0) {
                    setPrevVol(volume);
                    setVolume(0);
                  } else {
                    setVolume(prevVol || 0.8);
                  }
                }}
                title="Громкость"
                aria-label="Громкость"
              >
                {volume === 0 ? <VolumeX size={18} color="#ff5c1a" /> : <Volume2 size={18} />}
              </button>
              {pcVolOpen && (
                <div className="pc-ym-vol-popover">
                  <div className="pc-ym-vol-track">
                    <div className="pc-ym-vol-fill" style={{ height: `${volPct}%` }} />
                    <input
                      type="range"
                      className="pc-ym-vol-input"
                      min={0}
                      max={1}
                      step={0.01}
                      value={volume}
                      onChange={(e) => setVolume(Number(e.target.value))}
                      aria-label="Громкость"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </footer>

        {/* SLEEK YANDEX-STYLE MOBILE MINI-PLAYER (shown on mobile on all tabs except My Wave; supports swipe left/right!) */}
        <div
          className="mobile-mini-player"
          role="button"
          tabIndex={0}
          onTouchStart={(e) => {
            miniSwipeRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, swiped: false };
          }}
          onTouchMove={(e) => {
            const dx = e.touches[0].clientX - miniSwipeRef.current.x;
            const dy = e.touches[0].clientY - miniSwipeRef.current.y;
            if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
              miniSwipeRef.current.swiped = true;
              setMiniSwipeDx(Math.max(-72, Math.min(72, dx * 0.55)));
            }
          }}
          onTouchEnd={(e) => {
            const dx = e.changedTouches[0].clientX - miniSwipeRef.current.x;
            const wasSwiped = miniSwipeRef.current.swiped;
            setMiniSwipeDx(0);
            if (wasSwiped && Math.abs(dx) >= 42) {
              if (dx < 0) playAdjacent(1);
              else playAdjacent(-1);
            }
            if (wasSwiped) {
              window.setTimeout(() => {
                miniSwipeRef.current.swiped = false;
              }, 80);
            }
          }}
          onTouchCancel={() => {
            miniSwipeRef.current.swiped = false;
            setMiniSwipeDx(0);
          }}
          onClick={() => {
            if (miniSwipeRef.current.swiped) return;
            if (currentTrack) setPlayerOpen(true);
            else setTab('wave');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              if (currentTrack) setPlayerOpen(true);
              else setTab('wave');
            }
          }}
        >
          <div
            className="mobile-mini-swipe-track"
            style={{
              transform: miniSwipeDx ? `translate3d(${miniSwipeDx}px, 0, 0)` : undefined,
              transition: miniSwipeDx ? 'none' : 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            <div
              className="mobile-mini-cover"
              style={{
                background: currentCoverUrl
                  ? `url(${currentCoverUrl}) center/cover`
                  : currentTrack?.coverGradient || 'var(--gradient)',
              }}
            >
              {!currentCoverUrl && <Music2 size={18} color="rgba(255,255,255,0.85)" />}
            </div>
            <div className="mobile-mini-meta">
              <div className="mobile-mini-title">{currentTrack?.title || 'Моя волна'}</div>
              <div className="mobile-mini-artist">{currentTrack?.artist || 'Нажми, чтобы включить'}</div>
            </div>
          </div>
          <div className="mobile-mini-btns" onClick={(e) => e.stopPropagation()}>
            {currentTrack && (
              <>
                <button
                  type="button"
                  className="mobile-mini-btn"
                  onClick={() => handleDislikeTrack(currentTrack.hash)}
                  aria-label="Не нравится"
                  title="Не нравится"
                >
                  <HeartOff
                    size={18}
                    fill={currentTrack && dislikedSet.has(currentTrack.hash) ? '#ff4d6d' : 'none'}
                    color={currentTrack && dislikedSet.has(currentTrack.hash) ? '#ff4d6d' : 'currentColor'}
                  />
                </button>
                <button
                  type="button"
                  className={`mobile-mini-btn ${favoriteHashes.has(currentTrack.hash) ? 'liked' : ''}`}
                  onClick={() => handleToggleFavorite(currentTrack.hash)}
                  aria-label="Нравится"
                  title="Нравится"
                >
                  <Heart size={19} fill={favoriteHashes.has(currentTrack.hash) ? 'currentColor' : 'none'} />
                </button>
              </>
            )}
            <button
              type="button"
              className="mobile-mini-btn play-btn"
              onClick={togglePlay}
              aria-label={isPlaying ? 'Пауза' : 'Продолжить'}
              title={isPlaying ? 'Пауза' : 'Продолжить'}
            >
              {isPlaying ? <Pause size={21} fill="currentColor" /> : <Play size={21} fill="currentColor" />}
            </button>
          </div>
          <div className="mobile-mini-progress" aria-hidden="true">
            <div className="mobile-mini-progress-fill" style={{ width: `${progressPct}%` }} />
          </div>
        </div>
      </div>

      {/* MOBILE BOTTOM NAVIGATION (5 clean balanced tabs; Playlists & Artists live inside Collection!) */}
      <nav className="mobile-nav">
        <button
          className={`mobile-nav-btn ${tab === 'wave' && !isSearchPageOpen ? 'active' : ''}`}
          onClick={() => {
            setGlobalSearch('');
            setDesktopSearchOpen(false);
            setTab('wave');
          }}
        >
          <SeedWaveLogo size={19} plain />
          <span>Волна</span>
        </button>
        <button
          className={`mobile-nav-btn ${(tab === 'favorites' || tab === 'playlists' || tab === 'artists') && !isSearchPageOpen ? 'active' : ''}`}
          onClick={() => {
            setGlobalSearch('');
            setDesktopSearchOpen(false);
            setCollectionView('overview');
            setTab('favorites');
          }}
        >
          <Heart size={19} />
          <span>Коллекция</span>
        </button>
        <button
          className={`mobile-nav-btn ${(tab === 'rooms' || tab === 'people') && !isSearchPageOpen ? 'active' : ''}`}
          onClick={() => {
            setGlobalSearch('');
            setDesktopSearchOpen(false);
            if (!authUser) {
              requireAuth('Войди, чтобы открыть комнаты и друзей');
              return;
            }
            setTab('rooms');
          }}
        >
          <Users size={19} />
          <span>Комнаты</span>
        </button>
        <button
          className={`mobile-nav-btn ${tab === 'settings' && !isSearchPageOpen ? 'active' : ''}`}
          onClick={() => {
            setGlobalSearch('');
            setDesktopSearchOpen(false);
            setTab('settings');
          }}
        >
          <Settings size={19} />
          <span>Настройки</span>
        </button>
      </nav>

      {/* MULTI-ARTIST WAVE MIXER MODAL */}
      {multiArtistModalOpen && (
        <div className="modal-backdrop" onClick={() => setMultiArtistModalOpen(false)}>
          <div className="modal-card" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
              <div>
                <h3 style={{ margin: 0 }}>Собрать волну из артистов</h3>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                  Выбери 2 или больше исполнителей для общего микса
                </div>
              </div>
              <button className="icon-btn" onClick={() => setMultiArtistModalOpen(false)}>
                <X size={16} />
              </button>
            </div>

            <input
              className="input"
              placeholder="Поиск исполнителя..."
              value={multiArtistSearch}
              onChange={(e) => setMultiArtistSearch(e.target.value)}
              style={{ marginBottom: 10 }}
            />

            <div className="multi-artist-list">
              {artists
                .filter((a) => !multiArtistSearch.trim() || a.name.toLowerCase().includes(multiArtistSearch.trim().toLowerCase()))
                .map((a) => {
                  const selected = multiArtistSelectedIds.includes(a.id);
                  return (
                    <button
                      key={a.id}
                      className={`multi-artist-pill ${selected ? 'selected' : ''}`}
                      onClick={() =>
                        setMultiArtistSelectedIds((prev) =>
                          prev.includes(a.id) ? prev.filter((id) => id !== a.id) : [...prev, a.id]
                        )
                      }
                    >
                      {selected ? <Check size={14} /> : <Plus size={14} />}
                      <span>{a.name}</span>
                    </button>
                  );
                })}
            </div>

            <div className="row" style={{ justifyContent: 'space-between', marginTop: 14 }}>
              <button
                className="btn-secondary"
                onClick={() => {
                  setMultiArtistSelectedIds([]);
                  setActiveMultiArtistNames([]);
                }}
              >
                Сбросить ({multiArtistSelectedIds.length})
              </button>
              <button
                className="btn-primary"
                disabled={multiArtistSelectedIds.length === 0}
                onClick={() => {
                  const chosen = artists.filter((a) => multiArtistSelectedIds.includes(a.id));
                  const nameSet = new Set(chosen.map((a) => a.name.trim().toLowerCase()));
                  const idSet = new Set(chosen.map((a) => a.id));
                  const pool = tracks
                    .filter(
                      (tr) =>
                        !dislikedSet.has(tr.hash) &&
                        ((tr.artistId && idSet.has(tr.artistId)) || nameSet.has(tr.artist.trim().toLowerCase()))
                    )
                    .sort(() => Math.random() - 0.5);
                  if (pool.length === 0) {
                    showToast('У выбранных артистов нет доступных треков');
                    return;
                  }
                  setActiveMultiArtistNames(chosen.map((a) => a.name));
                  setActiveQueue(pool);
                  setShuffle(true);
                  setMultiArtistModalOpen(false);
                  setTab('wave');
                  playTrack(pool[0], { keepWave: false });
                  showToast(`🔥 Волна: ${chosen.map((a) => a.name).join(' + ')} (${pool.length} трек.)`);
                }}
              >
                <Play size={15} /> Запустить волну
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SYNCED LYRICS OVERLAY (PC & Phone) */}
      {lyricsOpen && (
        <LyricsPanel
          track={currentTrack}
          currentTime={currentTime}
          duration={duration}
          getAudioTime={() => audioRef.current?.currentTime ?? currentTime}
          mode="overlay"
          onSeek={handleSeek}
          onClose={() => setLyricsOpen(false)}
        />
      )}

      {/* HIGH-CONTRAST CAR MODE OVERLAY */}
      {carModeOpen && (
        <CarModeOverlay
          track={currentTrack}
          coverUrl={currentCoverUrl}
          isPlaying={isPlaying}
          isLiked={Boolean(currentTrack && favoriteHashes.has(currentTrack.hash))}
          isDisliked={Boolean(currentTrack && dislikedSet.has(currentTrack.hash))}
          canRate={Boolean(authUser)}
          onTogglePlay={() => {
            if (!currentTrack && tracks.length > 0) playTrack(tracks[0]);
            else togglePlay();
          }}
          onPrev={() => (isWaveActive ? playPrevWaveTrack() : playAdjacent(-1))}
          onNext={() => (isWaveActive ? playNextWaveTrack() : playAdjacent(1))}
          onToggleLike={() => {
            if (currentTrack) handleToggleFavorite(currentTrack.hash);
          }}
          onDislike={() => {
            if (currentTrack) {
              engineRef.current?.addDislike(currentTrack.hash);
              isWaveActive ? playNextWaveTrack() : playAdjacent(1);
              showToast('👎 Скрыто из потока');
            }
          }}
          onClose={() => setCarModeOpen(false)}
        />
      )}

      {/* PC FULL-SCREEN SPLIT-VIEW QUEUE OVERLAY (Yandex Music Desktop style!) */}
      {pcQueueOpen && !isMobileDevice && !isTVDevice && currentTrack && (
        <div className="pc-queue-overlay" onClick={() => setPcQueueOpen(false)}>
          <button
            type="button"
            className="pc-queue-close"
            onClick={() => setPcQueueOpen(false)}
            aria-label="Закрыть очередь"
          >
            <ChevronDown size={22} />
          </button>

          <div className="pc-queue-layout" onClick={(e) => e.stopPropagation()}>
            {/* Left: Large Track Cover + Title/Artist + Subtle Progress */}
            <div className="pc-queue-left">
              <div
                className="pc-queue-big-cover"
                style={{
                  background: currentCoverUrl
                    ? `url(${currentCoverUrl}) center/cover`
                    : currentTrack.coverGradient,
                }}
              >
                {!currentCoverUrl && <Music2 size={64} color="rgba(255,255,255,0.8)" />}
              </div>
              <div className="pc-queue-big-title">{currentTrack.title}</div>
              <div className="pc-queue-big-artist">{currentTrack.artist}</div>
              <div className="pc-queue-mini-bar">
                <div className="pc-queue-mini-fill" style={{ width: `${progressPct}%` }} />
              </div>
            </div>

            {/* Right: Recently Played + Now Playing + Play Next + Up Next */}
            <div className="pc-queue-right">
              {recentHashes.slice(0, 2).map((h) => {
                if (h === currentTrack.hash) return null;
                const rt = trackByHash.get(h);
                if (!rt) return null;
                const rc = settings.loadCovers ? trackCovers[rt.hash] : undefined;
                return (
                  <div
                    key={`rec-${rt.hash}`}
                    className="pc-q-row dimmed"
                    onClick={() => playTrack(rt)}
                  >
                    <div
                      className="pc-q-thumb"
                      style={{ background: rc ? `url(${rc}) center/cover` : rt.coverGradient }}
                    >
                      {!rc && <Music2 size={15} color="#fff" />}
                    </div>
                    <div className="pc-q-info">
                      <div className="pc-q-title">{rt.title}</div>
                      <div className="pc-q-artist">{rt.artist}</div>
                    </div>
                    <button
                      type="button"
                      className={`pc-ym-ctrl ${favoriteHashes.has(rt.hash) ? 'liked' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleFavorite(rt.hash);
                      }}
                    >
                      <Heart size={15} fill={favoriteHashes.has(rt.hash) ? 'currentColor' : 'none'} />
                    </button>
                    <span className="pc-q-dur">{formatTime(rt.duration)}</span>
                  </div>
                );
              })}

              <div className="pc-q-now-head">
                <span className="pc-q-now-kicker">
                  {isWaveActive ? 'Сейчас играет Моя волна' : 'Сейчас играет'}
                </span>
                <h3 className="pc-q-now-heading">
                  {waveSeedTrack
                    ? `По треку: ${waveSeedTrack.title}`
                    : activeArtistWaveId
                      ? `В стиле: ${artists.find((a) => a.id === activeArtistWaveId)?.name || currentTrack.artist}`
                      : isWaveActive
                        ? 'Умный поток SeedWave'
                        : currentTrack.artist}
                </h3>
              </div>

              <div className="pc-q-row active" onClick={togglePlay}>
                <div
                  className="pc-q-thumb"
                  style={{
                    background: currentCoverUrl
                      ? `url(${currentCoverUrl}) center/cover`
                      : currentTrack.coverGradient,
                  }}
                >
                  <span className="pc-q-thumb-play">
                    {isPlaying ? <Pause size={15} fill="#09090b" color="#09090b" /> : <Play size={15} fill="#09090b" color="#09090b" />}
                  </span>
                </div>
                <div className="pc-q-info">
                  <div className="pc-q-title">{currentTrack.title}</div>
                  <div className="pc-q-artist">{currentTrack.artist}</div>
                </div>
                <button
                  type="button"
                  className={`pc-ym-ctrl ${favoriteHashes.has(currentTrack.hash) ? 'liked' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleToggleFavorite(currentTrack.hash);
                  }}
                >
                  <Heart size={15} fill={favoriteHashes.has(currentTrack.hash) ? 'currentColor' : 'none'} />
                </button>
                <span className="pc-q-dur">{formatTime(currentTrack.duration)}</span>
              </div>

              {playNextQueue.length > 0 && (
                <>
                  <div className="pc-q-sec-label">Играть следующим ({playNextQueue.length})</div>
                  {playNextQueue.map((t, idx) => {
                    const tc = settings.loadCovers ? trackCovers[t.hash] : undefined;
                    return (
                      <div
                        key={`pq-${t.hash}-${idx}`}
                        className="pc-q-row priority"
                        onClick={() => {
                          removePlayNextItem(idx);
                          playTrack(t, { keepWave: isWaveActive });
                        }}
                      >
                        <div
                          className="pc-q-thumb"
                          style={{ background: tc ? `url(${tc}) center/cover` : t.coverGradient }}
                        >
                          {!tc && <Music2 size={15} color="#fff" />}
                        </div>
                        <div className="pc-q-info">
                          <div className="pc-q-title">{t.title}</div>
                          <div className="pc-q-artist">{t.artist}</div>
                        </div>
                        <div className="fs-queue-ctrls" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            className="fs-q-btn"
                            disabled={idx === 0}
                            onClick={() => movePlayNextItem(idx, -1)}
                          >
                            <ArrowUp size={13} />
                          </button>
                          <button
                            type="button"
                            className="fs-q-btn"
                            disabled={idx === playNextQueue.length - 1}
                            onClick={() => movePlayNextItem(idx, 1)}
                          >
                            <ArrowDown size={13} />
                          </button>
                          <button
                            type="button"
                            className="fs-q-btn danger"
                            onClick={() => removePlayNextItem(idx)}
                          >
                            <X size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </>
              )}

              <div className="pc-q-sec-label">Далее в очереди</div>
              {(isWaveActive ? waveQueue : upNextSidebarTracks).slice(0, 18).map((t) => {
                if (t.hash === currentTrack.hash) return null;
                const tc = settings.loadCovers ? trackCovers[t.hash] : undefined;
                return (
                  <div
                    key={`up-${t.hash}`}
                    className="pc-q-row"
                    onClick={() => playTrack(t, { keepWave: isWaveActive })}
                  >
                    <div
                      className="pc-q-thumb"
                      style={{ background: tc ? `url(${tc}) center/cover` : t.coverGradient }}
                    >
                      {!tc && <Music2 size={15} color="#fff" />}
                    </div>
                    <div className="pc-q-info">
                      <div className="pc-q-title">{t.title}</div>
                      <div className="pc-q-artist">{t.artist}</div>
                    </div>
                    <button
                      type="button"
                      className="pc-ym-ctrl"
                      title="Играть следующим"
                      onClick={(e) => {
                        e.stopPropagation();
                        queuePlayNext(t);
                      }}
                    >
                      <ListPlus size={15} />
                    </button>
                    <button
                      type="button"
                      className={`pc-ym-ctrl ${favoriteHashes.has(t.hash) ? 'liked' : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleFavorite(t.hash);
                      }}
                    >
                      <Heart size={15} fill={favoriteHashes.has(t.hash) ? 'currentColor' : 'none'} />
                    </button>
                    <span className="pc-q-dur">{formatTime(t.duration)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* PC FLOATING SOUND & EQUALIZER POPOVER CARD («Настройки звука») */}
      {pcSoundOpen && !isMobileDevice && !isTVDevice && (
        <div className="pc-sound-backdrop" onClick={() => setPcSoundOpen(false)}>
          <div className="pc-sound-card" onClick={(e) => e.stopPropagation()}>
            <div className="tas-handle" />
            <div className="pc-sound-head">
              <h3>Настройки звука</h3>
              <button
                type="button"
                className="pc-sound-close"
                onClick={() => setPcSoundOpen(false)}
                aria-label="Закрыть"
              >
                <X size={17} />
              </button>
            </div>

            <div className="pc-sound-row">
              <div>
                <div className="pc-sound-label">Авто-выравнивание громкости</div>
                <div className="pc-sound-sub">Одинаковый уровень звука на всех треках</div>
              </div>
              <button
                type="button"
                className={`switch-btn ${settings.normalizeVolume !== false ? 'on' : ''}`}
                onClick={() => updateSetting('normalizeVolume', settings.normalizeVolume === false)}
                aria-label="Авто-выравнивание громкости"
              />
            </div>

            <div className="pc-sound-block">
              <div className="pc-sound-label">Плавный переход (Crossfade)</div>
              <div className="pc-sound-pills">
                {[0, 2, 4, 6].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    className={`pc-sound-pill ${(settings.crossfadeSec || 0) === sec ? 'active' : ''}`}
                    onClick={() => updateSetting('crossfadeSec', sec)}
                  >
                    {sec === 0 ? 'Выкл' : `${sec}с`}
                  </button>
                ))}
              </div>
            </div>

            <div className="pc-sound-row" style={{ marginTop: 4 }}>
              <div>
                <div className="pc-sound-label">Эквалайзер</div>
                <div className="pc-sound-sub">5-полосный мастеринг в реальном времени</div>
              </div>
              <button
                type="button"
                className={`switch-btn ${settings.eqPreset && settings.eqPreset !== 'flat' ? 'on' : ''}`}
                onClick={() => {
                  if (settings.eqPreset && settings.eqPreset !== 'flat') {
                    updateSetting('eqPreset', 'flat');
                    updateSetting('eqGains', [0, 0, 0, 0, 0]);
                  } else {
                    updateSetting('eqPreset', 'bass');
                    updateSetting('eqGains', [...EQ_PRESETS.bass.gains]);
                  }
                }}
                aria-label="Эквалайзер"
              />
            </div>

            {settings.eqPreset && settings.eqPreset !== 'flat' && (
              <div className="pc-sound-eq-body">
                <div className="pc-sound-pills">
                  {(Object.keys(EQ_PRESETS) as Array<keyof typeof EQ_PRESETS>).map((id) => {
                    const preset = EQ_PRESETS[id];
                    return (
                      <button
                        key={id}
                        type="button"
                        className={`pc-sound-pill ${settings.eqPreset === id ? 'active' : ''}`}
                        onClick={() => {
                          updateSetting('eqPreset', id);
                          updateSetting('eqGains', [...preset.gains]);
                        }}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
                <div className="pc-sound-bands">
                  {(['60Hz', '230Hz', '910Hz', '3.6k', '14k'] as const).map((lbl, idx) => {
                    const val = settings.eqGains?.[idx] ?? 0;
                    return (
                      <div key={lbl} className="pc-sound-band">
                        <span className="pc-sound-band-val">{val > 0 ? `+${val}` : val}</span>
                        <input
                          type="range"
                          className="pc-sound-band-slider"
                          min={-12}
                          max={12}
                          step={1}
                          value={val}
                          onChange={(e) => {
                            const next = [...(settings.eqGains || [0, 0, 0, 0, 0])];
                            next[idx] = Number(e.target.value);
                            updateSetting('eqPreset', 'custom');
                            updateSetting('eqGains', next);
                          }}
                        />
                        <span className="pc-sound-band-lbl">{lbl}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* PC MINI-PLAYER 3-DOT BOTTOM SHEET (top-level portal above mini-player) */}
      {pcMoreOpen && currentTrack && (
        <div className="tas-backdrop" onClick={() => setPcMoreOpen(false)}>
          <div className="tas-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="tas-handle" />
            <div
              className="tas-header"
              style={{ cursor: 'pointer' }}
              onClick={() => {
                setPcMoreOpen(false);
                const targetPl =
                  playlists.find((p) => p.artistId && p.trackHashes.includes(currentTrack.hash)) ||
                  playlists.find((p) => p.trackHashes.includes(currentTrack.hash)) ||
                  null;
                if (targetPl) {
                  setSelectedPlaylistId(targetPl.id);
                  setTab('favorites');
                  setCollectionView('playlists');
                } else {
                  const art =
                    artistLookup.byId.get(currentTrack.artistId || '') ||
                    artistLookup.byName.get(currentTrack.artist.trim().toLowerCase());
                  if (art) {
                    setSelectedArtistId(art.id);
                    setTab('favorites');
                    setCollectionView('artists');
                  }
                }
              }}
            >
              <div
                className="tas-cover"
                style={{
                  background: currentCoverUrl
                    ? `url(${currentCoverUrl}) center/cover`
                    : currentTrack.coverGradient,
                }}
              />
              <div className="tas-meta">
                <div className="tas-title">{currentTrack.title}</div>
                <div className="tas-dur">{formatTime(duration || currentTrack.duration)}</div>
              </div>
              <span className="tas-chev-btn" aria-label="Открыть плейлист/альбом">
                <ChevronRight size={20} />
              </span>
            </div>
            <div className="tas-artists-row">
              {String(currentTrack.artist || 'Неизвестный')
                .split(/,|&|feat\.|ft\./i)
                .map((s) => s.trim())
                .filter(Boolean)
                .slice(0, 3)
                .map((artName, i) => {
                  const artObj = artistLookup.byName.get(artName.toLowerCase());
                  const ava = artObj?.avatarDataUrl || artObj?.wavePhotoUrl || (i === 0 ? currentCoverUrl : undefined);
                  return (
                    <button
                      key={artName + i}
                      type="button"
                      className="tas-artist-pill"
                      onClick={() => {
                        setPcMoreOpen(false);
                        const found =
                          artObj ||
                          artists.find((a) => a.name.trim().toLowerCase() === artName.toLowerCase()) ||
                          artistLookup.byId.get(currentTrack.artistId || '');
                        if (found) {
                          setSelectedArtistId(found.id);
                          setTab('favorites');
                          setCollectionView('artists');
                        }
                      }}
                    >
                      <span
                        className="tas-artist-ava"
                        style={{
                          background: ava ? `url(${ava}) center/cover` : 'linear-gradient(135deg, #2b2b34, #18181f)',
                        }}
                      />
                      <span>{artName}</span>
                    </button>
                  );
                })}
            </div>
            <div className="tas-list">
              <button
                type="button"
                className="tas-row"
                onClick={() => {
                  setPcMoreOpen(false);
                  setTab('rooms');
                }}
              >
                <Users size={20} />
                <span>Слушать в комнате</span>
              </button>
              <button
                type="button"
                className="tas-row"
                onClick={() => {
                  setPcMoreOpen(false);
                  setPcSoundOpen(false);
                  setPcQueueOpen(false);
                  setPcHandoffOpen(true);
                }}
              >
                <ArrowRightLeft size={20} />
                <span>Handoff (устройства)</span>
              </button>
              <button
                type="button"
                className="tas-row"
                onClick={() => {
                  setPcMoreOpen(false);
                  handleShareTrack(currentTrack);
                }}
              >
                <Share2 size={20} />
                <span>Поделиться треком</span>
              </button>
              <button
                type="button"
                className="tas-row"
                onClick={() => {
                  setPcMoreOpen(false);
                  setTrackActionSheet({ track: currentTrack });
                }}
              >
                <Plus size={20} />
                <span>Добавить в плейлист</span>
              </button>
              <button
                type="button"
                className="tas-row"
                onClick={() => {
                  cycleSleepTimer();
                }}
              >
                <Moon size={20} />
                <span>{sleepRemainingMin ? `Таймер сна: ${sleepRemainingMin} мин` : 'Таймер сна'}</span>
              </button>
              <button
                type="button"
                className="tas-row"
                onClick={() => {
                  setPcMoreOpen(false);
                  setSleepAtTrackEnd((v) => {
                    const next = !v;
                    showToast(next ? '🌙 Остановится в конце этого трека' : 'Таймер конца трека отменён');
                    return next;
                  });
                }}
              >
                <Moon
                  size={20}
                  fill={sleepAtTrackEnd ? '#ff4d1a' : 'none'}
                  color={sleepAtTrackEnd ? '#ff4d1a' : 'currentColor'}
                />
                <span style={sleepAtTrackEnd ? { color: '#ff4d1a', fontWeight: 700 } : undefined}>
                  Остановить в конце трека
                </span>
              </button>
              <button
                type="button"
                className="tas-row"
                onClick={() => {
                  setPcMoreOpen(false);
                  setPcCinemaMode(true);
                }}
              >
                <Maximize2 size={20} />
                <span>Кино-режим / Вечеринка</span>
              </button>
              <button
                type="button"
                className="tas-row"
                onClick={() => {
                  setPcMoreOpen(false);
                  openFloatingMiniWindow();
                }}
              >
                <Monitor size={20} />
                <span>Окно поверх всех окон (PiP)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FLOATING HANDOFF / DEVICES & TV REMOTE CARD («Выберите устройство») */}
      {pcHandoffOpen && !isTVDevice && (
        <div className="pc-sound-backdrop" onClick={() => setPcHandoffOpen(false)}>
          <div className="pc-sound-card" onClick={(e) => e.stopPropagation()}>
            <div className="tas-handle" />
            <div className="pc-sound-head">
              <h3>Выберите устройство</h3>
              <button
                type="button"
                className="pc-sound-close"
                onClick={() => setPcHandoffOpen(false)}
                aria-label="Закрыть"
              >
                <X size={17} />
              </button>
            </div>

            {devices.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted)', padding: '12px 0' }}>
                Нет других устройств онлайн. Открой SeedWave на телефоне или ТВ под своим аккаунтом.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {devices.map((d) => {
                  const isMe = d.peerId === engineRef.current?.peerId;
                  return (
                    <div
                      key={d.peerId}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: '10px 12px',
                        borderRadius: 12,
                        background: isMe ? 'rgba(255, 77, 26, 0.12)' : 'rgba(255, 255, 255, 0.05)',
                        border: isMe ? '1px solid rgba(255, 77, 26, 0.35)' : '1px solid rgba(255, 255, 255, 0.07)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                        {d.deviceType === 'tv' ? (
                          <Tv size={19} color="#38bdf8" />
                        ) : d.deviceType === 'mobile' ? (
                          <Smartphone size={19} color="#ff4d1a" />
                        ) : (
                          <Monitor size={19} color="#f59e0b" />
                        )}
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: 13.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {d.deviceName} {isMe && <span style={{ color: 'var(--accent)', fontWeight: 600 }}>• это устройство</span>}
                          </div>
                          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {d.playbackState?.trackTitle
                              ? `${d.playbackState.isPlaying ? '▶' : '⏸'} ${d.playbackState.trackTitle} (${formatTime(d.playbackState.position)})`
                              : d.deviceType === 'tv'
                              ? 'Телевизор • в ожидании'
                              : d.deviceType === 'mobile'
                              ? 'Телефон • в ожидании'
                              : 'ПК • в ожидании'}
                          </div>
                        </div>
                      </div>
                      {!isMe && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flexShrink: 0, alignItems: 'flex-end' }}>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button
                              type="button"
                              className="btn-primary"
                              style={{ padding: '6px 10px', fontSize: 12 }}
                              onClick={() => {
                                handleTransferToDevice(d.peerId, d.deviceName);
                                setPcHandoffOpen(false);
                              }}
                            >
                              Передать
                            </button>
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ padding: '6px 10px', fontSize: 12 }}
                              onClick={() => {
                                engineRef.current?.pullFromDevice(d.peerId);
                                setPcHandoffOpen(false);
                              }}
                            >
                              Забрать
                            </button>
                          </div>
                          <div style={{ display: 'flex', gap: 4 }}>
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ width: 28, height: 28 }}
                              title="Предыдущий на устройстве"
                              onClick={() => engineRef.current?.sendRemoteCmd(d.peerId, 'prev')}
                            >
                              <SkipBack size={13} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ width: 28, height: 28 }}
                              title="Пауза / Плей на устройстве"
                              onClick={() => engineRef.current?.sendRemoteCmd(d.peerId, 'toggle')}
                            >
                              <Play size={13} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ width: 28, height: 28 }}
                              title="Следующий на устройстве"
                              onClick={() => engineRef.current?.sendRemoteCmd(d.peerId, 'next')}
                            >
                              <SkipForward size={13} />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* FULL-SCREEN PLAYER (Mobile only — PC uses the sleek Yandex-style mini-player dock!) */}
      {playerOpen && isMobileDevice && (
        <PlayerWidgetModal
          tracks={activeQueue || tracks}
          currentTrack={currentTrack}
          playNextQueue={playNextQueue}
          devices={devices}
          myPeerId={engineRef.current?.peerId}
          myDeviceType={isTVDevice ? 'tv' : isMobileDevice ? 'mobile' : 'desktop'}
          isPlaying={isPlaying}
          currentTime={currentTime}
          duration={duration}
          volume={volume}
          shuffle={shuffle}
          repeat={repeat}
          isLiked={currentTrack ? favoriteHashes.has(currentTrack.hash) : false}
          covers={trackCovers}
          loadCovers={settings.loadCovers}
          ambientColors={ambientColors}
          sleepTimerEndAt={sleepEndAt}
          getAudioTime={() => audioRef.current?.currentTime || 0}
          onTogglePlay={togglePlay}
          onPrev={() => playAdjacent(-1)}
          onNext={() => playAdjacent(1)}
          onSeek={handleSeek}
          onVolumeChange={setVolume}
          onToggleShuffle={() => setShuffle(!shuffle)}
          onCycleRepeat={() => setRepeat((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'))}
          onToggleFavorite={handleToggleFavorite}
          onDislike={handleDislikeTrack}
          onSelectTrack={(t) => playTrack(t)}
          onQueuePlayNext={queuePlayNext}
          onMovePlayNext={movePlayNextItem}
          onRemovePlayNext={removePlayNextItem}
          onOpenRooms={() => setTab('rooms')}
          onOpenHandoff={() => setTab('handoff')}
          onTransferToDevice={handleTransferToDevice}
          onPullFromDevice={(peerId) => engineRef.current?.pullFromDevice(peerId)}
          onRemoteDeviceCmd={(peerId, cmd) => engineRef.current?.sendRemoteCmd(peerId, cmd)}
          onShareTrack={handleShareTrack}
          onAddToPlaylist={(tr) => setTrackActionSheet({ track: tr })}
          onOpenTrackPlaylist={(tr) => {
            setPlayerOpen(false);
            const targetPl =
              playlists.find((p) => p.artistId && p.trackHashes.includes(tr.hash)) ||
              playlists.find((p) => p.trackHashes.includes(tr.hash)) ||
              null;
            if (targetPl) {
              setSelectedPlaylistId(targetPl.id);
              setTab('favorites');
              setCollectionView('playlists');
            } else {
              const art =
                artistLookup.byId.get(tr.artistId || '') ||
                artistLookup.byName.get(tr.artist.trim().toLowerCase());
              if (art) {
                setSelectedArtistId(art.id);
                setTab('favorites');
                setCollectionView('artists');
              }
            }
          }}
          onOpenArtistByName={(artName, tr) => {
            setPlayerOpen(false);
            const lower = artName.trim().toLowerCase();
            const found =
              artistLookup.byName.get(lower) ||
              artists.find((a) => a.name.trim().toLowerCase() === lower) ||
              (tr ? artistLookup.byId.get(tr.artistId || '') : undefined);
            if (found) {
              setSelectedArtistId(found.id);
              setTab('favorites');
              setCollectionView('artists');
            }
          }}
          onCycleSleepTimer={cycleSleepTimer}
          onStartTrackWave={(tr) => {
            setActiveArtistWaveId(null);
            setWaveSeedTrackHash(tr.hash);
            setIsWaveActive(true);
            setPlayerOpen(false);
            setTab('wave');
            playTrack(tr, { keepWave: true });
            showToast(`🌊 Волна по треку «${tr.title}»`);
          }}
          onClose={() => setPlayerOpen(false)}
        />
      )}

      {/* ACCOUNT LOGIN / REGISTER / PROFILE MODAL */}
      {authModalOpen && (
        <AuthModal
          user={authUser}
          token={authToken}
          qrBaseUrl={
            typeof window !== 'undefined' && /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname)
              ? phoneLanUrl || window.location.origin
              : typeof window !== 'undefined'
              ? window.location.origin
              : ''
          }
          onAuthSuccess={handleAuthSuccess}
          onProfileUpdated={handleProfileUpdated}
          onLogout={handleLogout}
          onClose={() => setAuthModalOpen(false)}
        />
      )}

      {/* IMPORT TRACKS / FOLDER — ARTIST PICKER & CREATOR MODAL */}
      {pendingImport && (
        <div className="modal-backdrop" onClick={() => !importModalBusy && setPendingImport(null)}>
          <div className="modal-card" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 11, letterSpacing: '0.08em', color: 'var(--accent)', fontWeight: 700 }}>
                  ИМПОРТ В P2P БИБЛИОТЕКУ
                </div>
                <h3 style={{ margin: '2px 0 0', fontSize: 18 }}>Куда сохранить треки?</h3>
              </div>
              <button
                className="icon-btn"
                disabled={importModalBusy}
                onClick={() => setPendingImport(null)}
              >
                <X size={16} />
              </button>
            </div>

            <div
              style={{
                padding: '10px 12px',
                borderRadius: 12,
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid var(--border)',
                fontSize: 12.5,
                color: 'var(--text-muted)',
                marginBottom: 14,
              }}
            >
              🎵 Выбрано аудиофайлов: <b style={{ color: '#fff' }}>{pendingImport.audioCount}</b>
              {pendingImport.folderName ? ` • Папка «${pendingImport.folderName}»` : ''}
              {pendingImport.hasCover ? ' • 🎨 Найдена обложка' : ''}
            </div>

            {/* Artist Mode Tabs */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}>
              <button
                type="button"
                className={importArtistMode === 'auto' ? 'btn-primary' : 'btn-secondary'}
                style={{ justifyContent: 'flex-start', textAlign: 'left', padding: '10px 14px' }}
                onClick={() => setImportArtistMode('auto')}
              >
                ✨ Автоопределение {pendingImport.guessedArtist ? `(${pendingImport.guessedArtist})` : '(из тегов / папки)'}
              </button>

              <button
                type="button"
                className={importArtistMode === 'existing' ? 'btn-primary' : 'btn-secondary'}
                style={{ justifyContent: 'flex-start', textAlign: 'left', padding: '10px 14px' }}
                disabled={artists.length === 0}
                onClick={() => {
                  setImportArtistMode('existing');
                  if (!importSelectedArtistId && artists[0]) setImportSelectedArtistId(artists[0].id);
                }}
              >
                🎤 Выбрать существующего исполнителя ({artists.length})
              </button>

              <button
                type="button"
                className={importArtistMode === 'new' ? 'btn-primary' : 'btn-secondary'}
                style={{ justifyContent: 'flex-start', textAlign: 'left', padding: '10px 14px' }}
                onClick={() => setImportArtistMode('new')}
              >
                ➕ Создать нового исполнителя
              </button>
            </div>

            {importArtistMode === 'existing' && artists.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <label style={{ display: 'block', fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>
                  Поиск исполнителя
                </label>
                <input
                  className="input"
                  autoFocus
                  placeholder="Начни вводить имя исполнителя..."
                  value={importArtistSearch}
                  onChange={(e) => setImportArtistSearch(e.target.value)}
                  style={{ marginBottom: 8 }}
                />
                {(() => {
                  const q = importArtistSearch.trim().toLowerCase();
                  const filtered = artists.filter((a) => !q || a.name.toLowerCase().includes(q));
                  return (
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 5,
                        maxHeight: 190,
                        overflowY: 'auto',
                        paddingRight: 2,
                      }}
                    >
                      {filtered.length === 0 ? (
                        <div
                          style={{
                            padding: '10px 12px',
                            borderRadius: 10,
                            background: 'rgba(255,255,255,0.03)',
                            border: '1px solid var(--border)',
                            fontSize: 12.5,
                            color: 'var(--text-muted)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 8,
                          }}
                        >
                          <span>Не найден «{importArtistSearch.trim()}»</span>
                          <button
                            type="button"
                            className="btn-primary"
                            style={{ padding: '5px 10px', fontSize: 11.5 }}
                            onClick={() => {
                              setImportNewArtistName(importArtistSearch.trim());
                              setImportArtistMode('new');
                            }}
                          >
                            ➕ Создать
                          </button>
                        </div>
                      ) : (
                        filtered.map((a) => {
                          const selected = importSelectedArtistId === a.id;
                          return (
                            <button
                              key={a.id}
                              type="button"
                              onClick={() => setImportSelectedArtistId(a.id)}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 10,
                                padding: '8px 10px',
                                borderRadius: 10,
                                border: selected
                                  ? '1px solid rgba(255, 77, 26, 0.7)'
                                  : '1px solid var(--border)',
                                background: selected
                                  ? 'rgba(255, 77, 26, 0.16)'
                                  : 'rgba(255, 255, 255, 0.03)',
                                color: '#fff',
                                cursor: 'pointer',
                                textAlign: 'left',
                              }}
                            >
                              <div
                                style={{
                                  width: 28,
                                  height: 28,
                                  borderRadius: '50%',
                                  background: a.avatarDataUrl
                                    ? `url(${a.avatarDataUrl}) center/cover`
                                    : 'linear-gradient(135deg, #ff4d1a, #f59e0b)',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  fontSize: 12,
                                  fontWeight: 800,
                                  flexShrink: 0,
                                }}
                              >
                                {!a.avatarDataUrl && a.name.slice(0, 1).toUpperCase()}
                              </div>
                              <span
                                style={{
                                  fontWeight: selected ? 700 : 500,
                                  fontSize: 13.5,
                                  flex: 1,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {a.name}
                              </span>
                              {selected && <span style={{ color: 'var(--accent)', fontSize: 13 }}>✓</span>}
                            </button>
                          );
                        })
                      )}
                    </div>
                  );
                })()}
              </div>
            )}

            {importArtistMode === 'new' && (
              <div style={{ marginBottom: 16 }}>
                <label style={{ display: 'block', fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>
                  Имя нового исполнителя
                </label>
                <input
                  className="input"
                  autoFocus
                  placeholder="Например: Miyagi & Эндшпиль"
                  value={importNewArtistName}
                  onChange={(e) => setImportNewArtistName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && importNewArtistName.trim()) handleConfirmPendingImport();
                  }}
                />
                {!authToken && (
                  <div style={{ fontSize: 11.5, color: '#fbbf24', marginTop: 6 }}>
                    Войди в аккаунт, чтобы карточка автора сохранилась в разделе «Авторы» (без входа имя запишется только в треки).
                  </div>
                )}
              </div>
            )}

            <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
              <button
                className="btn-secondary"
                disabled={importModalBusy}
                onClick={() => setPendingImport(null)}
              >
                Отмена
              </button>
              <button
                className="btn-primary"
                disabled={importModalBusy || (importArtistMode === 'new' && !importNewArtistName.trim())}
                onClick={handleConfirmPendingImport}
              >
                {importModalBusy ? 'Создаю и загружаю...' : `Импортировать (${pendingImport.audioCount})`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* YEAR IN REVIEW 2026 STORIES MODAL (Discord Checkpoint + Yandex Music style) */}
      {yearWrapOpen && (
        <YearWrapModal
          year={2026}
          userName={authUser?.displayName || 'Меломан'}
          userAvatar={authUser?.avatarDataUrl}
          listeningStats={listeningStats}
          tracks={tracks}
          favoriteTracks={favoriteTracks}
          artists={artists}
          covers={trackCovers}
          onPlayTrack={(t) => playTrack(t)}
          onPlayTopPlaylist={(topList) => {
            if (topList.length === 0) return;
            setActiveQueue(topList);
            setShuffle(false);
            playTrack(topList[0]);
            showToast(`🔥 Включён твой плейлист 2026 (${topList.length} трек.)`);
          }}
          onToast={showToast}
          onClose={() => setYearWrapOpen(false)}
        />
      )}

      {/* PC FULL-SCREEN CINEMA / PARTY MODE OVERLAY (#11) */}
      {pcCinemaMode && currentTrack && (
        <div className="pc-cinema-overlay" onClick={() => setPcCinemaMode(false)}>
          <div className="pc-cinema-top" onClick={(e) => e.stopPropagation()}>
            <div className="pc-cinema-clock">{cinemaClock}</div>
            <button
              type="button"
              className="wrap-icon-btn"
              onClick={() => setPcCinemaMode(false)}
              title="Выйти из Кино-режима (Esc)"
            >
              <X size={20} />
            </button>
          </div>
          <div className="pc-cinema-center" onClick={(e) => e.stopPropagation()}>
            <div className="pc-cinema-art">
              {currentWaveArtistPhoto ? (
                <img src={currentWaveArtistPhoto} alt={currentTrack.artist} className="pc-cinema-portrait" />
              ) : currentCoverUrl ? (
                <img src={currentCoverUrl} alt={currentTrack.title} className="pc-cinema-cover" />
              ) : (
                <Music2 size={96} color="rgba(255,255,255,0.6)" />
              )}
            </div>
            <div className="pc-cinema-meta">
              <div className="pc-cinema-title">{currentTrack.title}</div>
              <div className="pc-cinema-artist">{currentTrack.artist}</div>
              {/* Exact same capsule player controls as My Wave */}
              <div className="pc-cinema-player-wrap" style={{ marginTop: 22, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 16 }}>
                <div className="wave-capsule-row" style={{ margin: 0 }}>
                  <button
                    type="button"
                    className="wave-ctrl-btn wave-ctrl-sm"
                    title={volume === 0 ? 'Включить звук' : 'Выключить звук'}
                    onClick={() => setVolume((v) => (v > 0 ? 0 : 0.85))}
                  >
                    {volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
                  </button>

                  <button
                    type="button"
                    className="wave-ctrl-btn wave-ctrl-sm"
                    title={dislikedSet.has(currentTrack.hash) ? 'Убрать дизлайк' : 'Не нравится'}
                    onClick={() => handleDislikeTrack(currentTrack.hash)}
                  >
                    <HeartOff
                      size={16}
                      fill={dislikedSet.has(currentTrack.hash) ? '#ff4d6d' : 'none'}
                      color={dislikedSet.has(currentTrack.hash) ? '#ff4d6d' : 'currentColor'}
                    />
                  </button>

                  <div
                    className="wave-track-capsule"
                    role="slider"
                    aria-label="Перемотка трека"
                    aria-valuemin={0}
                    aria-valuemax={Math.round(duration || currentTrack.duration || 0)}
                    aria-valuenow={Math.round(currentTime)}
                    tabIndex={0}
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                      handleSeek(ratio * (duration || currentTrack.duration || 0));
                    }}
                  >
                    <div
                      className="wave-capsule-fill"
                      style={{ width: `${Math.max(0, Math.min(100, progressPct))}%` }}
                    />
                    <div className="wave-capsule-content">
                      <span className="wave-capsule-time">{formatTime(currentTime)}</span>
                      <span className="wave-capsule-label">
                        <span className="wave-capsule-artist">{currentTrack.artist}</span>
                        <span className="wave-capsule-sep"> — </span>
                        <span className="wave-capsule-title">{currentTrack.title}</span>
                      </span>
                      <span className="wave-capsule-time">{formatTime(duration || currentTrack.duration || 0)}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    className={`wave-ctrl-btn wave-ctrl-sm ${favoriteHashes.has(currentTrack.hash) ? 'liked' : ''}`}
                    title={favoriteHashes.has(currentTrack.hash) ? 'Убрать из любимого' : 'В любимое'}
                    onClick={() => handleToggleFavorite(currentTrack.hash)}
                  >
                    <Heart
                      size={16}
                      fill={favoriteHashes.has(currentTrack.hash) ? '#ff4d6d' : 'none'}
                      color={favoriteHashes.has(currentTrack.hash) ? '#ff4d6d' : 'currentColor'}
                    />
                  </button>

                  <button
                    type="button"
                    className="wave-ctrl-btn wave-ctrl-sm"
                    title="Ещё"
                    onClick={() => setTrackActionSheet({ track: currentTrack })}
                  >
                    <MoreHorizontal size={17} />
                  </button>
                </div>

                <div className="wave-controls-bar" style={{ alignSelf: 'center', margin: 0 }}>
                  <button
                    type="button"
                    className="wave-ctrl-btn"
                    title="Предыдущий трек"
                    onClick={() => (isWaveActive ? playPrevWaveTrack() : playAdjacent(-1))}
                  >
                    <SkipBack size={20} />
                  </button>
                  <button
                    type="button"
                    className="wave-ctrl-btn wave-ctrl-play"
                    title={isPlaying ? 'Пауза' : 'Играть'}
                    onClick={togglePlay}
                  >
                    {isPlaying ? (
                      <Pause size={24} fill="#fff" color="#fff" />
                    ) : (
                      <Play size={24} fill="#fff" color="#fff" style={{ marginLeft: 3 }} />
                    )}
                  </button>
                  <button
                    type="button"
                    className="wave-ctrl-btn"
                    title="Следующий трек"
                    onClick={() => (isWaveActive ? playNextWaveTrack() : playAdjacent(1))}
                  >
                    <SkipForward size={20} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* DESKTOP RIGHT-CLICK TRACK CONTEXT MENU (#15 + #7) */}
      {trackCtxMenu && (
        <div
          className="track-ctx-menu"
          style={{ left: trackCtxMenu.x, top: trackCtxMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="fs-more-item"
            onClick={() => {
              queuePlayNext(trackCtxMenu.track);
              setTrackCtxMenu(null);
            }}
          >
            <ListPlus size={15} />
            <span>Играть следующим</span>
          </button>
          <button
            type="button"
            className="fs-more-item"
            onClick={() => {
              const tr = trackCtxMenu.track;
              setTrackCtxMenu(null);
              setActiveArtistWaveId(null);
              setWaveSeedTrackHash(tr.hash);
              setIsWaveActive(true);
              setTab('wave');
              playTrack(tr, { keepWave: true });
              showToast(`🌊 Волна по треку «${tr.title}»`);
            }}
          >
            <Sparkles size={15} />
            <span>Волна по треку</span>
          </button>
          <button
            type="button"
            className="fs-more-item"
            onClick={() => {
              openArtistByTrack(trackCtxMenu.track);
              setTrackCtxMenu(null);
            }}
          >
            <UserCircle2 size={15} />
            <span>Перейти к артисту</span>
          </button>
          <button
            type="button"
            className="fs-more-item"
            onClick={() => {
              handleToggleFavorite(trackCtxMenu.track.hash);
              setTrackCtxMenu(null);
            }}
          >
            <Heart size={15} fill={favoriteHashes.has(trackCtxMenu.track.hash) ? 'currentColor' : 'none'} />
            <span>{favoriteHashes.has(trackCtxMenu.track.hash) ? 'Убрать из любимого' : 'В любимое'}</span>
          </button>
          <button
            type="button"
            className="fs-more-item"
            onClick={() => {
              setTrackActionSheet({ track: trackCtxMenu.track });
              setTrackCtxMenu(null);
            }}
          >
            <Plus size={15} />
            <span>Добавить в плейлист…</span>
          </button>
          <button
            type="button"
            className="fs-more-item"
            onClick={() => {
              handleShareTrack(trackCtxMenu.track);
              setTrackCtxMenu(null);
            }}
          >
            <Share2 size={15} />
            <span>Поделиться ссылкой</span>
          </button>
        </div>
      )}

      {/* UNIFIED TRACK ACTION BOTTOM SHEET (Screen 6 + Add to Playlist) */}
      {trackActionSheet && (
        <TrackActionSheet
          track={trackActionSheet.track}
          coverUrl={settings.loadCovers ? trackCovers[trackActionSheet.track.hash] : undefined}
          artist={artistLookup.byId.get(trackActionSheet.track.artistId || '') || artistLookup.byName.get(trackActionSheet.track.artist.trim().toLowerCase())}
          isLiked={favoriteHashes.has(trackActionSheet.track.hash)}
          isDisliked={dislikedSet.has(trackActionSheet.track.hash)}
          isDownloaded={downloadedHashes.has(trackActionSheet.track.hash)}
          playlists={playlists}
          authToken={authToken}
          spaceKey={engineRef.current?.accountKey || 'my-space'}
          playlistContext={trackActionSheet.playlistContext}
          onClose={() => setTrackActionSheet(null)}
          onToggleLike={() => handleToggleFavorite(trackActionSheet.track.hash)}
          onToggleDislike={() => handleDislikeTrack(trackActionSheet.track.hash)}
          onDownloadOffline={() => {
            if (downloadedHashes.has(trackActionSheet.track.hash)) {
              removeDownloadedTrack(trackActionSheet.track.hash);
            } else {
              downloadTracksOffline([trackActionSheet.track], trackActionSheet.track.title);
            }
          }}
          onShare={() => handleShareTrack(trackActionSheet.track)}
          onPlayNext={() => queuePlayNext(trackActionSheet.track)}
          onShowLyrics={() => {
            if (currentTrack?.hash !== trackActionSheet.track.hash) {
              playTrack(trackActionSheet.track);
            }
            if (isMobileDevice) {
              setPlayerOpen(true);
            } else {
              setLyricsOpen(true);
            }
          }}
          onOpenHandoff={() => {
            if (isMobileDevice) {
              setPlayerOpen(true);
            } else {
              setPcHandoffOpen(true);
            }
          }}
          onStartWaveByTrack={() => {
            const tr = trackActionSheet.track;
            setWaveSeedTrackHash(tr.hash);
            setIsWaveActive(true);
            setTab('wave');
            playTrack(tr, { keepWave: true });
            showToast(`🌊 Моя волна по треку «${tr.title}»`);
          }}
          onOpenTrackPlaylist={(tr) => {
            const targetPl =
              trackActionSheet.playlistContext ||
              playlists.find((p) => p.artistId && p.trackHashes.includes(tr.hash)) ||
              playlists.find((p) => p.trackHashes.includes(tr.hash)) ||
              null;
            if (targetPl) {
              setPcCinemaMode(false);
              setPlayerOpen(false);
              setSelectedPlaylistId(targetPl.id);
              setTab('favorites');
              setCollectionView('playlists');
            } else {
              const art =
                artistLookup.byId.get(tr.artistId || '') ||
                artistLookup.byName.get(tr.artist.trim().toLowerCase());
              if (art) {
                setPcCinemaMode(false);
                setPlayerOpen(false);
                setSelectedArtistId(art.id);
                setTab('favorites');
                setCollectionView('artists');
              } else {
                showToast('Этот трек пока не состоит ни в одном плейлисте');
              }
            }
          }}
          onOpenArtist={(art) => {
            setPcCinemaMode(false);
            setPlayerOpen(false);
            setSelectedArtistId(art.id);
            setTab('favorites');
            setCollectionView('artists');
          }}
          onOpenArtistByName={(artistName) => {
            const lower = artistName.trim().toLowerCase();
            const found =
              artistLookup.byName.get(lower) ||
              artists.find((a) => a.name.trim().toLowerCase() === lower) ||
              artistLookup.byId.get(trackActionSheet.track.artistId || '');
            if (found) {
              setPcCinemaMode(false);
              setPlayerOpen(false);
              setSelectedArtistId(found.id);
              setTab('favorites');
              setCollectionView('artists');
            } else {
              showToast(`Страница автора «${artistName}» не найдена`);
            }
          }}
          onRemoveFromPlaylist={async (pl, hash) => {
            if (!authToken) {
              requireAuth('Войди в аккаунт, чтобы редактировать плейлисты');
              return;
            }
            await fetch(`/api/playlists/${encodeURIComponent(pl.id)}`, {
              method: 'PATCH',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${authToken}`,
              },
              body: JSON.stringify({ trackHashes: pl.trackHashes.filter((h) => h !== hash) }),
            });
            showToast(`Трек удалён из «${pl.name}»`);
          }}
          onRequireAuth={(reason) => requireAuth(reason)}
          onToast={showToast}
        />
      )}

      {/* MUSICAL POSTCARD MODAL */}
      {activePostcard && (
        <PostcardModal
          postcard={activePostcard}
          isPlaying={isPlaying}
          currentTime={currentTime}
          onPlaySnippet={handlePlayPostcardSnippet}
          onTogglePlay={togglePlay}
          onClose={() => setActivePostcard(null)}
        />
      )}
      </Suspense>
    </div>
  );
}
