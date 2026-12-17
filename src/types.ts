export type VibeId = 'all' | 'night' | 'focus' | 'chill' | 'energy' | 'rain';
export type VisualizerMode = 'aurora' | 'radial' | 'bars' | 'mesh';
export type RepeatMode = 'off' | 'all' | 'one';
export type WaveCharacter =
  | 'mix'
  | 'discovery'
  | 'chill'
  | 'energetic'
  | 'workout'
  | 'focus'
  | 'drive'
  | 'party';
export type AudioQuality = 'original' | 'optimal' | 'economy';
export type ThemeAccent = 'orange' | 'purple' | 'emerald' | 'oled';
export type WaveLanguage = 'all' | 'ru' | 'foreign';

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  bio: string;
  avatarDataUrl?: string;
  createdAt: number;
  isAdmin?: boolean;
  isBanned?: boolean;
}

export interface AppSettings {
  loadCovers: boolean;
  enable3DAnimations: boolean;
  prefetchNextTrack: boolean;
  autoSeedDownloaded: boolean;
  ephemeralCache: boolean;
  crossfadeSec?: number;
  normalizeVolume?: boolean;
  gaplessTrim?: boolean;
  audioQuality?: AudioQuality;
  themeAccent?: ThemeAccent;
  eqPreset?: 'flat' | 'bass' | 'vocal' | 'electronic' | 'night' | 'custom';
  eqGains?: number[];
}

export const EQ_PRESETS: Record<
  Exclude<NonNullable<AppSettings['eqPreset']>, 'custom'>,
  { label: string; gains: number[] }
> = {
  flat: { label: 'Ровный', gains: [0, 0, 0, 0, 0] },
  bass: { label: 'Bass Boost', gains: [6, 3.5, 0, -0.5, 1] },
  vocal: { label: 'Вокал', gains: [-2, 1.5, 4.5, 3, 0.5] },
  electronic: { label: 'Электроника', gains: [5, 2, -1, 3, 4.5] },
  night: { label: 'Ночной', gains: [-3.5, -1, 1.5, 0.5, -2.5] },
};

export const DEFAULT_SETTINGS: AppSettings = {
  loadCovers: true,
  enable3DAnimations: true,
  prefetchNextTrack: true,
  autoSeedDownloaded: true,
  ephemeralCache: false,
  crossfadeSec: 4,
  normalizeVolume: true,
  gaplessTrim: true,
  audioQuality: 'original',
  themeAccent: 'orange',
  eqPreset: 'flat',
  eqGains: [0, 0, 0, 0, 0],
};

export interface Artist {
  id: string;
  name: string;
  bio: string;
  avatarDataUrl?: string;
  wavePhotoUrl?: string;
  vibe: Exclude<VibeId, 'all'>;
  createdAt: number;
  createdBy: string;
}

export interface Playlist {
  id: string;
  space: string;
  ownerName?: string;
  isShared?: boolean;
  artistId?: string;
  name: string;
  description: string;
  coverDataUrl?: string;
  coverGradient: string;
  trackHashes: string[];
  createdAt: number;
  updatedAt: number;
}

export interface FavoriteItem {
  hash: string;
  addedAt: number;
}

export interface TrackMeta {
  hash: string;
  title: string;
  artist: string;
  artistId?: string;
  album?: string;
  duration: number;
  size: number;
  mimeType: string;
  chunkSize: number;
  totalChunks: number;
  vibe: Exclude<VibeId, 'all'>;
  bpm: number;
  coverGradient: string;
  hasCover?: boolean;
  coverHash?: string;
  waveformPeaks: number[];
  isDemo?: boolean;
  origin?: 'local' | 'downloaded' | 'demo';
}

export interface SwarmTrack extends TrackMeta {
  seeders: string[];
  seedsCount: number;
  peersCount: number;
}

export interface TransferProgress {
  hash: string;
  receivedChunks: number;
  totalChunks: number;
  speedBps: number;
  transport: 'webrtc' | 'relay' | 'local';
  fromPeerId?: string;
}

export interface P2PTelemetry {
  onlinePeers: number;
  activeRtcPeers: number;
  downloadBps: number;
  uploadBps: number;
  totalUploadedBytes: number;
  totalDownloadedBytes: number;
  seededCount: number;
  wsConnected: boolean;
}

export interface DevicePlaybackState {
  trackHash: string | null;
  trackTitle?: string;
  trackArtist?: string;
  position: number;
  duration: number;
  isPlaying: boolean;
  updatedAt: number;
}

export interface LinkedDevice {
  peerId: string;
  deviceName: string;
  deviceType: 'desktop' | 'mobile' | 'tv';
  playbackState: DevicePlaybackState | null;
}

export interface RoomMember {
  peerId: string;
  deviceName: string;
  deviceType: 'desktop' | 'mobile' | 'tv';
}

export interface RoomMessage {
  id: string;
  from: string;
  text: string;
  ts: number;
  system?: boolean;
}

export interface RoomState {
  code: string;
  name: string;
  hostPeerId: string;
  hasPassword: boolean;
  isPrivate: boolean;
  onlyHostControls: boolean;
  maxMembers: number;
  members: RoomMember[];
  currentTrackHash: string | null;
  isPlaying: boolean;
  position: number;
  updatedAt: number;
  syncNonce?: number;
  queue: string[];
  queueVotes?: Record<string, string[]>;
  skipVotes?: string[];
  messages: RoomMessage[];
}

export interface RoomSummary {
  code: string;
  name: string;
  membersCount: number;
  maxMembers: number;
  hasPassword: boolean;
  onlyHostControls: boolean;
  currentTrackHash: string | null;
  isPlaying: boolean;
}

export interface FloatingReaction {
  id: string;
  emoji: string;
  from: string;
  x: number;
}

export interface MusicalPostcard {
  id: string;
  trackHash: string;
  trackTitle: string;
  trackArtist: string;
  startTime: number;
  endTime: number;
  message: string;
  author: string;
  theme: 'aurora' | 'sunset' | 'midnight' | 'emerald';
  coverGradient: string;
  createdAt: number;
}
