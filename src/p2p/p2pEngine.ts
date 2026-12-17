import {
  Artist,
  DevicePlaybackState,
  FavoriteItem,
  FloatingReaction,
  LinkedDevice,
  P2PTelemetry,
  Playlist,
  RoomState,
  RoomSummary,
  SwarmTrack,
  TrackMeta,
  TransferProgress,
  VibeId,
} from '../types';
import {
  deleteTrackFromDB,
  extractWaveformPeaks,
  hashBuffer,
  loadAllTrackMetasFromDB,
  loadTrackBufferFromDB,
  saveCoverToDB,
  saveTrackToDB,
} from './storage';
import { cleanTrackLabel, compressImageToDataUrl, extractId3Metadata, hashCoverDataUrl } from '../audio/coverUtils';
import {
  FolderPermissionState,
  forgetSeedFolder,
  getPersistedSeedFolder,
  isSeedFolderSupported,
  pickAndPersistSeedFolder,
  queryFolderPermission,
  requestFolderPermission,
  saveTrackBufferToFolder,
  scanSeedFolderAudioFiles,
} from './seedFolder';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export const CHUNK_SIZE = 32768; // 32 KB — safe for all WebRTC DataChannel SCTP limits

const GRADIENTS = [
  'linear-gradient(145deg, #ff4d1a 0%, #991b1b 55%, #181012 100%)',
  'linear-gradient(145deg, #f59e0b 0%, #dc2626 55%, #1c1110 100%)',
  'linear-gradient(145deg, #3f3f46 0%, #18181b 52%, #ff4d1a 100%)',
  'linear-gradient(145deg, #ea580c 0%, #7f1d1d 55%, #0c0a0d 100%)',
  'linear-gradient(145deg, #fbbf24 0%, #b45309 50%, #18120e 100%)',
];

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function detectDeviceInfo(): { deviceName: string; deviceType: 'desktop' | 'mobile' | 'tv' } {
  const ua = navigator.userAgent || '';
  if (/SeedWaveTVApp|AndroidTV|Android TV|YaOS|SmartTV|BRAVIA|AFT/i.test(ua)) {
    return { deviceName: 'Яндекс ТВ', deviceType: 'tv' };
  }
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  if (/iPhone/i.test(ua)) return { deviceName: 'iPhone', deviceType: 'mobile' };
  if (/iPad/i.test(ua)) return { deviceName: 'iPad', deviceType: 'mobile' };
  if (/Android/i.test(ua)) return { deviceName: 'Android смартфон', deviceType: 'mobile' };
  if (/Windows/i.test(ua)) return { deviceName: 'Windows ПК', deviceType: 'desktop' };
  if (/Mac/i.test(ua)) return { deviceName: 'Mac', deviceType: 'desktop' };
  return { deviceName: isMobile ? 'Телефон' : 'Компьютер', deviceType: isMobile ? 'mobile' : 'desktop' };
}

export interface P2PEngineCallbacks {
  onSwarmUpdate: (tracks: SwarmTrack[], onlinePeers: number) => void;
  onTelemetry: (telemetry: P2PTelemetry) => void;
  onTransferProgress: (progress: TransferProgress | null) => void;
  onDevicesUpdate: (devices: LinkedDevice[]) => void;
  onArtistsUpdate: (artists: Artist[]) => void;
  onPlaylistsUpdate: (playlists: Playlist[]) => void;
  onFavoritesUpdate: (favorites: FavoriteItem[]) => void;
  onDislikesUpdate: (dislikes: string[]) => void;
  onRoomState: (room: RoomState | null) => void;
  onRoomsList: (rooms: RoomSummary[]) => void;
  onRoomReaction: (reaction: FloatingReaction) => void;
  onRoomError: (message: string) => void;
  onRoomAuthRequired: (info: { code: string; name: string; message: string }) => void;
  onRoomHostReportRequest: () => void;
  onHandoffReceive: (fromDeviceName: string, state: DevicePlaybackState) => void;
  onHandoffRequested: (toPeerId: string, toDeviceName: string) => void;
  onRemoteCmd: (cmd: string, value?: number) => void;
  onAppUpdated?: (info: { version: string; buildHash: string }) => void;
  onServerBuildInfo?: (info: { version: string; buildHash: string }) => void;
  onForceLogout?: (reason: string) => void;
  onAdminAnnouncement?: (message: string) => void;
}

interface LocalTrackRecord {
  meta: TrackMeta;
  // Audio bytes + blob URL live in RAM ONLY for a few recently used tracks (LRU); the rest stay in IndexedDB.
  buffer: ArrayBuffer | null;
  objectUrl: string | null;
}

interface PeerConnectionEntry {
  pc: RTCPeerConnection;
  dc: RTCDataChannel | null;
  ready: boolean;
  readyResolvers: Array<(ok: boolean) => void>;
}

export function normalizeRoomCode(raw: string): string {
  const cyrMap: Record<string, string> = {
    А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', Х: 'X',
  };
  return raw
    .trim()
    .toUpperCase()
    .replace(/[АВЕКМНОРСТХ]/g, (ch) => cyrMap[ch] || ch)
    .replace(/[^A-Z0-9]/g, '');
}

export class P2PEngine {
  public readonly peerId: string;
  public deviceName: string;
  public readonly deviceType: 'desktop' | 'mobile' | 'tv';
  public accountKey: string;
  public authToken: string | null;

  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private pendingWSQueue: Array<Record<string, unknown>> = [];
  private callbacks: P2PEngineCallbacks;

  private localTracks = new Map<string, LocalTrackRecord>();
  private hotOrder: string[] = [];
  private hotLoads = new Map<string, Promise<LocalTrackRecord | null>>();
  private servingCache: { hash: string; buffer: ArrayBuffer } | null = null;
  private uploadedCoverHashes = new Set<string>();
  private inFlightDownloads = new Map<string, Promise<string>>();
  private rtcPeers = new Map<string, PeerConnectionEntry>();
  private pendingChunkResolvers = new Map<string, (data: Uint8Array) => void>();

  private onlinePeers = 1;
  private totalUploadedBytes = 0;
  private totalDownloadedBytes = 0;
  private windowUpBytes = 0;
  private windowDownBytes = 0;
  private telemetryTimer: number | null = null;
  private timeSyncTimer: number | null = null;
  private serverClockOffset = 0;
  private clockSynced = false;
  private bestRttMs = Infinity;
  private lastRttMs = 0;
  private wsConnected = false;
  private seedFolderHandle: FileSystemDirectoryHandle | null = null;
  private seedFolderPermission: FolderPermissionState = 'none';
  public autoSaveToSeedFolder = true;

  constructor(callbacks: P2PEngineCallbacks) {
    this.callbacks = callbacks;
    const savedPeerId = sessionStorage.getItem('seedwave_peer_id');
    this.peerId = savedPeerId || `sw-${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem('seedwave_peer_id', this.peerId);

    const detected = detectDeviceInfo();
    this.deviceName = localStorage.getItem('seedwave_device_name') || detected.deviceName;
    this.deviceType = detected.deviceType;

    const urlSpace = new URLSearchParams(window.location.search).get('space');
    this.accountKey = urlSpace || localStorage.getItem('seedwave_space') || 'my-space';
    localStorage.setItem('seedwave_space', this.accountKey);
    this.authToken = localStorage.getItem('seedwave_auth_token');
  }

  public async init(): Promise<void> {
    // 1. Load cached seeded tracks from IndexedDB (and purge any legacy built-in demo tracks)
    const DEMO_TITLES = new Set([
      'Hyperion Drift',
      'Midnight Tram & Rain',
      'Neon Highway (P2P Seed)',
      'Orbital Glass',
      'Velvet Rooftop',
    ]);
    const stored = await loadAllTrackMetasFromDB();
    for (const storedMeta of stored) {
      if (storedMeta.isDemo || DEMO_TITLES.has(storedMeta.title)) {
        deleteTrackFromDB(storedMeta.hash).catch(() => {});
        continue;
      }
      const cleanedTitle = cleanTrackLabel(storedMeta.title) || storedMeta.title;
      const cleanedArtist = cleanTrackLabel(storedMeta.artist) || storedMeta.artist;
      const meta =
        cleanedTitle !== storedMeta.title || cleanedArtist !== storedMeta.artist
          ? { ...storedMeta, title: cleanedTitle, artist: cleanedArtist }
          : storedMeta;
      // Metadata only — audio bytes are loaded from IndexedDB on demand (keeps RAM near zero at startup)
      this.localTracks.set(meta.hash, { meta, buffer: null, objectUrl: null });
    }

    // 2. Check server's persistent library and silently back up any local IndexedDB tracks
    // that aren't persisted on the server yet
    let serverHashes = new Set<string>();
    try {
      const res = await fetch('/api/library/hashes');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.hashes)) {
          serverHashes = new Set(data.hashes);
        }
      }
    } catch {
      // ignore if offline
    }

    if (this.localTracks.size > 0) {
      const toBackup = Array.from(this.localTracks.values()).filter(
        (rec) => !rec.meta.isDemo && rec.meta.origin !== 'downloaded' && !serverHashes.has(rec.meta.hash)
      );
      if (toBackup.length > 0) {
        (async () => {
          for (const rec of toBackup) {
            const buf = await loadTrackBufferFromDB(rec.meta.hash);
            if (buf) await this.uploadTrackToServer(rec.meta, buf);
          }
        })().catch(() => {});
      }
    }

    // 3. Connect to tracker WebSocket + auto-reconnect when mobile tab wakes up
    this.connectWS();
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    // 4. Start live telemetry loop (1s)
    this.telemetryTimer = window.setInterval(() => {
      const activeRtc = Array.from(this.rtcPeers.values()).filter((p) => p.ready).length;
      this.callbacks.onTelemetry({
        onlinePeers: this.onlinePeers,
        activeRtcPeers: activeRtc,
        downloadBps: this.windowDownBytes,
        uploadBps: this.windowUpBytes,
        totalUploadedBytes: this.totalUploadedBytes,
        totalDownloadedBytes: this.totalDownloadedBytes,
        seededCount: this.localTracks.size,
        wsConnected: this.wsConnected,
      });
      this.windowDownBytes = 0;
      this.windowUpBytes = 0;
    }, 1000);
    // 5. Periodic NTP-style clock offset sync (every 20s) for drift-free Listening Rooms
    this.timeSyncTimer = window.setInterval(() => {
      this.pingServerTime();
    }, 20000);
  }

  public getServerNow(): number {
    return Date.now() + this.serverClockOffset;
  }

  public getLastRttMs(): number {
    return this.lastRttMs;
  }

  public pingServerTime(): void {
    this.sendWS({ type: 'time_ping', clientSentAt: Date.now() });
  }

  public syncClockBurst(): void {
    this.bestRttMs = Infinity;
    this.pingServerTime();
    window.setTimeout(() => this.pingServerTime(), 180);
    window.setTimeout(() => this.pingServerTime(), 380);
  }

  private handleVisibilityChange = (): void => {
    if (document.visibilityState === 'visible') {
      if (!this.ws || this.ws.readyState === WebSocket.CLOSED || this.ws.readyState === WebSocket.CLOSING) {
        if (this.reconnectTimer) {
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
        this.connectWS();
      }
    }
  };

  public destroy(): void {
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    if (this.telemetryTimer) clearInterval(this.telemetryTimer);
    if (this.timeSyncTimer) clearInterval(this.timeSyncTimer);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    for (const entry of this.rtcPeers.values()) {
      entry.pc.close();
    }
    this.rtcPeers.clear();
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
    }
  }

  private connectWS(): void {
    if (this.ws && (this.ws.readyState === WebSocket.CONNECTING || this.ws.readyState === WebSocket.OPEN)) {
      return;
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws`;
    const ws = new WebSocket(wsUrl);
    this.ws = ws;

    ws.onopen = () => {
      this.wsConnected = true;
      ws.send(
        JSON.stringify({
          type: 'hello',
          peerId: this.peerId,
          deviceName: this.deviceName,
          deviceType: this.deviceType,
          accountKey: this.accountKey,
          authToken: this.authToken || '',
        })
      );
      this.announceLocalTracks();
      this.pingServerTime();
      while (this.pendingWSQueue.length > 0 && ws.readyState === WebSocket.OPEN) {
        const queued = this.pendingWSQueue.shift();
        if (queued) ws.send(JSON.stringify(queued));
      }
    };

    ws.onmessage = (ev) => {
      let msg: any;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      this.handleWSMessage(msg);
    };

    ws.onclose = () => {
      this.wsConnected = false;
      this.ws = null;
      this.reconnectTimer = window.setTimeout(() => this.connectWS(), 1500);
    };

    ws.onerror = () => {
      ws.close();
    };
  }

  private sendWS(payload: Record<string, unknown>, queueIfOffline = false): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    } else if (queueIfOffline) {
      this.pendingWSQueue.push(payload);
      if (this.pendingWSQueue.length > 20) {
        this.pendingWSQueue.shift();
      }
      this.connectWS();
    }
  }

  public updateProfile(deviceName: string, accountKey: string, authToken?: string | null): void {
    this.deviceName = deviceName.trim() || this.deviceName;
    this.accountKey = accountKey.trim().toLowerCase() || 'my-space';
    if (typeof authToken !== 'undefined') {
      this.authToken = authToken;
    }
    localStorage.setItem('seedwave_device_name', this.deviceName);
    localStorage.setItem('seedwave_space', this.accountKey);
    this.sendWS(
      {
        type: 'update_profile',
        deviceName: this.deviceName,
        accountKey: this.accountKey,
        ...(typeof authToken !== 'undefined' ? { authToken: authToken || '' } : {}),
      },
      true
    );
  }

  public announceLocalTracks(): void {
    // Phones & TVs act strictly as lightweight consumers (tracks uploaded are seeded by PC servers)
    if (this.deviceType === 'mobile' || this.deviceType === 'tv') {
      this.sendWS({ type: 'announce', tracks: [] });
      return;
    }
    const tracks = Array.from(this.localTracks.values()).map((r) => r.meta);
    this.sendWS({ type: 'announce', tracks });
  }

  public hasLocalTrack(hash: string): boolean {
    return this.localTracks.has(hash);
  }

  public getLocalObjectUrl(hash: string): string | null {
    return this.localTracks.get(hash)?.objectUrl || null;
  }

  private get hotLimit(): number {
    if (this.deviceType === 'tv') return 2;
    if (this.deviceType === 'mobile') return 3;
    return 4;
  }

  // Marks a track as recently used and frees audio bytes + blob URLs of the least recently used ones
  private touchHot(hash: string): void {
    const idx = this.hotOrder.indexOf(hash);
    if (idx >= 0) this.hotOrder.splice(idx, 1);
    this.hotOrder.push(hash);
    while (this.hotOrder.length > this.hotLimit) {
      const victim = this.hotOrder.shift();
      if (!victim) break;
      const rec = this.localTracks.get(victim);
      if (rec) {
        if (rec.objectUrl) URL.revokeObjectURL(rec.objectUrl);
        rec.objectUrl = null;
        rec.buffer = null;
      }
    }
  }

  // Registers a freshly obtained track (RAM hot slot + blob URL) and returns its playable URL
  private registerLocalTrack(meta: TrackMeta, buffer: ArrayBuffer, mime: string): string {
    const prev = this.localTracks.get(meta.hash);
    if (prev?.objectUrl) URL.revokeObjectURL(prev.objectUrl);
    const objectUrl = URL.createObjectURL(new Blob([buffer], { type: mime }));
    // On mobile & TV we don't seed via WebRTC — drop duplicate ArrayBuffer immediately to halve RAM usage!
    const keepBuffer = this.deviceType === 'desktop' ? buffer : null;
    this.localTracks.set(meta.hash, { meta, buffer: keepBuffer, objectUrl });
    this.touchHot(meta.hash);
    return objectUrl;
  }

  // Brings a cached track from IndexedDB into the RAM hot set on demand (null = bytes are gone)
  private ensureLocalReady(hash: string): Promise<LocalTrackRecord | null> {
    const rec = this.localTracks.get(hash);
    if (!rec) return Promise.resolve(null);
    if (rec.buffer && rec.objectUrl) {
      this.touchHot(hash);
      return Promise.resolve(rec);
    }
    const pending = this.hotLoads.get(hash);
    if (pending) return pending;
    const p = (async () => {
      const buf = await loadTrackBufferFromDB(hash);
      if (!buf) {
        this.localTracks.delete(hash);
        this.announceLocalTracks();
        return null;
      }
      const cur = this.localTracks.get(hash) || rec;
      this.registerLocalTrack(cur.meta, buf, cur.meta.mimeType || 'audio/mpeg');
      return this.localTracks.get(hash) || null;
    })().finally(() => this.hotLoads.delete(hash));
    this.hotLoads.set(hash, p);
    return p;
  }

  public getLocalTracksMeta(): TrackMeta[] {
    return Array.from(this.localTracks.values()).map((r) => r.meta);
  }

  public async removeSeed(hash: string): Promise<void> {
    const rec = this.localTracks.get(hash);
    if (rec) {
      if (rec.objectUrl) URL.revokeObjectURL(rec.objectUrl);
      this.localTracks.delete(hash);
      await deleteTrackFromDB(hash);
      this.announceLocalTracks();
    }
  }

  private async publishDeduplicatedCover(trackHash: string, coverDataUrl: string): Promise<string> {
    const coverHash = hashCoverDataUrl(coverDataUrl);
    await saveCoverToDB(coverHash, coverDataUrl);
    if (this.uploadedCoverHashes.has(coverHash)) {
      fetch(`/api/covers/${encodeURIComponent(trackHash)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ coverHash }),
      }).catch(() => {});
    } else {
      this.uploadedCoverHashes.add(coverHash);
      await fetch(`/api/covers/${encodeURIComponent(trackHash)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataUrl: coverDataUrl, coverHash }),
      }).catch(() => {});
    }
    return coverHash;
  }

  public getSeedFolderInfo(): { supported: boolean; name: string | null; permission: FolderPermissionState } {
    return {
      supported: isSeedFolderSupported(),
      name: this.seedFolderHandle?.name || null,
      permission: this.seedFolderHandle ? this.seedFolderPermission : 'none',
    };
  }

  public async restoreSeedFolder(): Promise<{
    supported: boolean;
    name: string | null;
    permission: FolderPermissionState;
    importedCount: number;
  }> {
    if (!isSeedFolderSupported()) {
      return { supported: false, name: null, permission: 'none', importedCount: 0 };
    }
    const handle = await getPersistedSeedFolder();
    if (!handle) {
      this.seedFolderHandle = null;
      this.seedFolderPermission = 'none';
      return { supported: true, name: null, permission: 'none', importedCount: 0 };
    }
    this.seedFolderHandle = handle;
    const perm = await queryFolderPermission(handle);
    this.seedFolderPermission = perm;
    let importedCount = 0;
    if (perm === 'granted') {
      importedCount = await this.rescanSeedFolder();
    }
    return { supported: true, name: handle.name, permission: perm, importedCount };
  }

  public async selectSeedFolder(): Promise<{ name: string; importedCount: number } | null> {
    const handle = await pickAndPersistSeedFolder();
    if (!handle) return null;
    this.seedFolderHandle = handle;
    this.seedFolderPermission = await queryFolderPermission(handle);
    if (this.seedFolderPermission !== 'granted') {
      const ok = await requestFolderPermission(handle);
      this.seedFolderPermission = ok ? 'granted' : 'denied';
    }
    if (this.seedFolderPermission !== 'granted') return null;

    // 1. Scan & seed any existing audio files in this folder
    const importedCount = await this.rescanSeedFolder();
    // 2. Also export any already-cached non-demo tracks into the chosen folder
    if (this.autoSaveToSeedFolder) {
      for (const rec of Array.from(this.localTracks.values())) {
        if (!rec.meta.isDemo) {
          const buf = rec.buffer || (await loadTrackBufferFromDB(rec.meta.hash));
          if (buf) await saveTrackBufferToFolder(handle, rec.meta, buf).catch(() => {});
        }
      }
    }
    return { name: handle.name, importedCount };
  }

  public async grantSeedFolderPermission(): Promise<{ name: string; importedCount: number } | null> {
    if (!this.seedFolderHandle) return null;
    const ok = await requestFolderPermission(this.seedFolderHandle);
    this.seedFolderPermission = ok ? 'granted' : 'denied';
    if (!ok) return null;
    const importedCount = await this.rescanSeedFolder();
    return { name: this.seedFolderHandle.name, importedCount };
  }

  public async rescanSeedFolder(): Promise<number> {
    if (!this.seedFolderHandle || this.seedFolderPermission !== 'granted') return 0;
    const { files } = await scanSeedFolderAudioFiles(this.seedFolderHandle);
    let added = 0;
    const coverCache = new Map<File, string>();
    for (const item of files) {
      try {
        let fallbackCoverDataUrl: string | undefined;
        if (item.coverFile) {
          if (coverCache.has(item.coverFile)) {
            fallbackCoverDataUrl = coverCache.get(item.coverFile);
          } else {
            fallbackCoverDataUrl = await compressImageToDataUrl(item.coverFile, 512, 0.8);
            coverCache.set(item.coverFile, fallbackCoverDataUrl);
          }
        }
        const before = this.localTracks.size;
        await this.addLocalFile(item.file, 'chill', { fallbackCoverDataUrl });
        if (this.localTracks.size > before) added++;
      } catch {
        // skip unreadable file
      }
    }
    return added;
  }

  public async disconnectSeedFolder(): Promise<void> {
    this.seedFolderHandle = null;
    this.seedFolderPermission = 'none';
    await forgetSeedFolder();
  }

  private async saveToSeedFolderIfEnabled(meta: TrackMeta, buffer: ArrayBuffer): Promise<void> {
    if (!this.autoSaveToSeedFolder || !this.seedFolderHandle || this.seedFolderPermission !== 'granted') return;
    await saveTrackBufferToFolder(this.seedFolderHandle, meta, buffer);
  }

  private async uploadTrackToServer(meta: TrackMeta, buffer: ArrayBuffer): Promise<boolean> {
    if (meta.isDemo) return false;
    try {
      const metaBytes = new TextEncoder().encode(JSON.stringify(meta));
      const metaB64 = uint8ToBase64(metaBytes);
      const headers: Record<string, string> = {
        'Content-Type': 'application/octet-stream',
        'x-track-meta': metaB64,
      };
      if (this.authToken) {
        headers.Authorization = `Bearer ${this.authToken}`;
      }
      const res = await fetch('/api/library/upload', {
        method: 'POST',
        headers,
        body: buffer,
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  public async addLocalFile(
    file: File,
    vibe: Exclude<VibeId, 'all'> = 'chill',
    opts?: {
      artistId?: string;
      artistName?: string;
      fallbackCoverDataUrl?: string;
      fallbackArtistName?: string;
    }
  ): Promise<{ meta: TrackMeta; coverDataUrl?: string; coverHash?: string; parsedAlbum?: string }> {
    const buffer = await file.arrayBuffer();
    const hash = await hashBuffer(buffer);
    const existing = this.localTracks.get(hash);
    const existingBuf = existing ? existing.buffer || (await loadTrackBufferFromDB(hash)) : null;
    if (existing && existingBuf) {
      // If user re-imports a folder containing cover.jpg, apply it to already-cached tracks too!
      if (opts?.fallbackCoverDataUrl) {
        const cHash = await this.publishDeduplicatedCover(hash, opts.fallbackCoverDataUrl);
        existing.meta = { ...existing.meta, hasCover: true, coverHash: cHash };
        await saveTrackToDB({ meta: existing.meta, buffer: existingBuf });
        await this.uploadTrackToServer(existing.meta, existingBuf);
        this.announceLocalTracks();
        return { meta: existing.meta, coverDataUrl: opts.fallbackCoverDataUrl, coverHash: cHash };
      }
      await this.uploadTrackToServer(existing.meta, existingBuf);
      this.announceLocalTracks();
      return { meta: existing.meta };
    }

    let duration = 0;
    let waveformPeaks: number[] = [];
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new AudioCtx();
      const decoded = await ctx.decodeAudioData(buffer.slice(0));
      duration = decoded.duration;
      waveformPeaks = extractWaveformPeaks(decoded, 64);
      await ctx.close();
    } catch {
      duration = await new Promise<number>((resolve) => {
        const tmpUrl = URL.createObjectURL(file);
        const audio = new Audio(tmpUrl);
        audio.onloadedmetadata = () => {
          const d = Number.isFinite(audio.duration) ? audio.duration : 180;
          URL.revokeObjectURL(tmpUrl);
          resolve(d);
        };
        audio.onerror = () => {
          URL.revokeObjectURL(tmpUrl);
          resolve(180);
        };
      });
      waveformPeaks = Array.from({ length: 64 }, (_, i) => 0.25 + 0.55 * Math.abs(Math.sin(i * 0.45)));
    }

    // Parse ID3v2 tags (title, artist, album, embedded cover) — explicit folder cover.jpg takes priority!
    const tags = extractId3Metadata(buffer);
    let coverDataUrl: string | undefined;
    let coverHash: string | undefined;
    try {
      if (opts?.fallbackCoverDataUrl) {
        coverDataUrl = opts.fallbackCoverDataUrl;
      } else if (tags.coverBlob) {
        coverDataUrl = await compressImageToDataUrl(tags.coverBlob, 512, 0.8);
      }
      if (coverDataUrl) {
        coverHash = await this.publishDeduplicatedCover(hash, coverDataUrl);
      }
    } catch {
      // ignore cover extraction errors
    }

    // Resolve title & artist: explicit override -> ID3 tags -> filename ("01 - Artist - Title" or "01. Title") -> folder fallback
    const cleanName = file.name
      .replace(/\.[^.]+$/, '')
      .replace(/^\d{1,3}[\s._-]+/, '')
      .trim();

    let filenameArtist: string | undefined;
    let filenameTitle = cleanName || file.name.replace(/\.[^.]+$/, '');
    if (cleanName.includes(' - ')) {
      const parts = cleanName.split(' - ');
      filenameArtist = parts[0].trim();
      filenameTitle = parts.slice(1).join(' - ').trim();
    }

    const rawTitle = tags.title || filenameTitle;
    const rawArtist =
      opts?.artistName ||
      tags.artist ||
      filenameArtist ||
      opts?.fallbackArtistName ||
      'Локальный сид';

    const title = cleanTrackLabel(rawTitle) || rawTitle;
    const artist = cleanTrackLabel(rawArtist) || rawArtist;

    const gradient = GRADIENTS[Math.floor(Math.random() * GRADIENTS.length)];
    const meta: TrackMeta = {
      hash,
      title,
      artist,
      artistId: opts?.artistId,
      duration,
      size: buffer.byteLength,
      mimeType: file.type || 'audio/mpeg',
      chunkSize: CHUNK_SIZE,
      totalChunks: Math.ceil(buffer.byteLength / CHUNK_SIZE),
      vibe,
      bpm: 110,
      coverGradient: gradient,
      hasCover: Boolean(coverDataUrl),
      coverHash,
      waveformPeaks,
      isDemo: false,
      origin: 'local',
    };

    this.registerLocalTrack(meta, buffer, meta.mimeType);
    await saveTrackToDB({ meta, buffer });
    await this.uploadTrackToServer(meta, buffer);
    this.saveToSeedFolderIfEnabled(meta, buffer).catch(() => {});
    this.announceLocalTracks();
    return { meta, coverDataUrl, coverHash, parsedAlbum: tags.album };
  }

  public toggleFavorite(hash: string): void {
    this.sendWS({ type: 'favorites_toggle', hash }, true);
  }

  public addDislike(hash: string): void {
    this.sendWS({ type: 'dislikes_add', hash }, true);
  }

  public removeDislike(hash: string): void {
    this.sendWS({ type: 'dislikes_remove', hash }, true);
  }

  public clearDislikes(): void {
    this.sendWS({ type: 'dislikes_clear' }, true);
  }

  public getLocalStorageEstimateBytes(): number {
    let total = 0;
    for (const r of this.localTracks.values()) total += r.meta.size || 0;
    return total;
  }

  /**
   * Prunes P2P-downloaded tracks outside the active sliding window (2 back + current + 2 ahead),
   * while preserving user's own uploaded tracks and demo seeds.
   */
  public async pruneDownloadedCache(keepHashes: Set<string>): Promise<number> {
    let removed = 0;
    for (const [hash, rec] of Array.from(this.localTracks.entries())) {
      if (keepHashes.has(hash)) continue;
      if (rec.meta.origin === 'downloaded') {
        if (rec.objectUrl) URL.revokeObjectURL(rec.objectUrl);
        this.localTracks.delete(hash);
        await deleteTrackFromDB(hash);
        removed++;
      }
    }
    if (removed > 0) {
      this.announceLocalTracks();
    }
    return removed;
  }

  /**
   * Progressive P2P streaming via MediaSource Extensions (MSE) for Listening Rooms:
   * starts playback after the first ~3 chunks (~96 KB) while remaining chunks download in parallel!
   * Falls back cleanly to ensureTrackPlayable() if MSE is unsupported for the codec/browser.
   */
  public async streamTrackInRoom(
    track: SwarmTrack,
    onStreamUrlReady: (url: string, isProgressive: boolean) => void
  ): Promise<void> {
    const local = await this.ensureLocalReady(track.hash);
    if (local?.objectUrl) {
      onStreamUrlReady(local.objectUrl, false);
      return;
    }

    const remoteSeeders = track.seeders.filter((id) => id !== this.peerId && id !== 'server-seed');
    const hasServerSeed = track.seeders.includes('server-seed');
    const isConsumer = this.deviceType === 'mobile' || this.deviceType === 'tv';

    // On mobile/TV (or when no browser peers are seeding), stream directly via native HTTP Range!
    // Avoids slow mobile CGNAT WebRTC timeouts AND avoids double-downloading the same file in parallel.
    if (hasServerSeed && (isConsumer || remoteSeeders.length === 0)) {
      const serverStreamUrl = this.getServerAudioUrl(track.hash);
      onStreamUrlReady(serverStreamUrl, true);
      if (!isConsumer && !this.inFlightDownloads.has(track.hash)) {
        this.downloadFromServer(track, true).catch(() => {});
      }
      return;
    }

    const mime = track.mimeType || 'audio/mpeg';
    const mseSupported =
      typeof MediaSource !== 'undefined' &&
      typeof MediaSource.isTypeSupported === 'function' &&
      MediaSource.isTypeSupported(mime) &&
      track.size > CHUNK_SIZE * 4;

    if (!mseSupported || this.inFlightDownloads.has(track.hash)) {
      const url = await this.ensureTrackPlayable(track);
      onStreamUrlReady(url, false);
      return;
    }

    if (remoteSeeders.length === 0) {
      throw new Error('Нет активных сидов для этого трека');
    }

    const mediaSource = new MediaSource();
    const streamUrl = URL.createObjectURL(mediaSource);

    const downloadPromise = (async (): Promise<string> => {
      this.sendWS({ type: 'leech_status', hash: track.hash, active: true });

      const targetSeeder = remoteSeeders[Math.floor(Math.random() * remoteSeeders.length)];
      let transport: 'webrtc' | 'relay' = 'webrtc';
      const rtcOk = await this.ensureRtcConnection(targetSeeder);
      if (!rtcOk) transport = 'relay';

      const totalChunks = track.totalChunks || Math.ceil(track.size / (track.chunkSize || CHUNK_SIZE));
      const chunks = new Array<Uint8Array>(totalChunks);
      let received = 0;
      const startTime = performance.now();

      // Open SourceBuffer and serialize appendBuffer calls
      let sourceBuffer: SourceBuffer | null = null;
      let mseFailed = false;
      let startedPlayback = false;
      const appendQueue: Uint8Array[] = [];

      const flushQueue = () => {
        if (mseFailed || !sourceBuffer || sourceBuffer.updating || appendQueue.length === 0) return;
        const next = appendQueue.shift();
        if (!next) return;
        try {
          sourceBuffer.appendBuffer(next as BufferSource);
        } catch {
          mseFailed = true;
        }
      };

      const sourceOpenPromise = new Promise<void>((resolve) => {
        mediaSource.addEventListener(
          'sourceopen',
          () => {
            try {
              sourceBuffer = mediaSource.addSourceBuffer(mime);
              sourceBuffer.mode = 'sequence';
              sourceBuffer.addEventListener('updateend', () => {
                flushQueue();
              });
            } catch {
              mseFailed = true;
            }
            resolve();
          },
          { once: true }
        );
      });

      // Notify caller immediately so <audio src={streamUrl}> triggers sourceopen!
      onStreamUrlReady(streamUrl, true);
      await sourceOpenPromise;

      // High-throughput sliding-window pipeline (12 concurrent in-flight chunks) + sequential MSE append
      const CONCURRENCY = 12;
      let nextToRequest = 0;
      let nextToAppend = 0;

      const tryAppendReadyChunks = () => {
        if (mseFailed || !sourceBuffer) return;
        while (nextToAppend < totalChunks && chunks[nextToAppend]) {
          appendQueue.push(chunks[nextToAppend]);
          nextToAppend++;
        }
        flushQueue();
        if (!startedPlayback && nextToAppend >= Math.min(3, totalChunks)) {
          startedPlayback = true;
        }
      };

      const worker = async () => {
        while (nextToRequest < totalChunks) {
          const idx = nextToRequest++;
          const seederId = remoteSeeders[idx % remoteSeeders.length];
          const bytes = await this.fetchChunk(seederId, track.hash, idx, transport);
          chunks[idx] = bytes;
          received += 1;
          this.windowDownBytes += bytes.byteLength;
          this.totalDownloadedBytes += bytes.byteLength;
          const elapsedSec = Math.max(0.1, (performance.now() - startTime) / 1000);
          const speedBps = Math.round((received * (track.chunkSize || CHUNK_SIZE)) / elapsedSec);
          this.callbacks.onTransferProgress({
            hash: track.hash,
            receivedChunks: received,
            totalChunks,
            speedBps,
            transport,
            fromPeerId: seederId,
          });
          tryAppendReadyChunks();
        }
      };

      try {
        await Promise.all(
          Array.from({ length: Math.min(CONCURRENCY, totalChunks) }, () => worker())
        );
        tryAppendReadyChunks();

        // Wait briefly for final appendBuffer to finish, then endOfStream
        if (!mseFailed && sourceBuffer) {
          await new Promise<void>((resolve) => {
            const check = () => {
              if (!sourceBuffer || (!sourceBuffer.updating && appendQueue.length === 0)) {
                try {
                  if (mediaSource.readyState === 'open') mediaSource.endOfStream();
                } catch {
                  // ignore
                }
                resolve();
              } else {
                setTimeout(check, 50);
              }
            };
            check();
          });
        }

        // Assemble full buffer and cache locally as a seeder
        const totalBytes = chunks.reduce((acc, c) => acc + c.byteLength, 0);
        const merged = new Uint8Array(totalBytes);
        let offset = 0;
        for (const c of chunks) {
          merged.set(c, offset);
          offset += c.byteLength;
        }
        const buffer = merged.buffer;

        const meta: TrackMeta = {
          hash: track.hash,
          title: track.title,
          artist: track.artist,
          artistId: track.artistId,
          duration: track.duration,
          size: buffer.byteLength,
          mimeType: mime,
          chunkSize: track.chunkSize || CHUNK_SIZE,
          totalChunks,
          vibe: track.vibe,
          bpm: track.bpm,
          coverGradient: track.coverGradient,
          hasCover: track.hasCover,
          coverHash: track.coverHash,
          waveformPeaks: track.waveformPeaks,
          isDemo: track.isDemo,
          origin: 'downloaded',
        };

        const objectUrl = this.registerLocalTrack(meta, buffer, meta.mimeType || 'audio/mpeg');
        await saveTrackToDB({ meta, buffer });
        this.saveToSeedFolderIfEnabled(meta, buffer).catch(() => {});
        this.announceLocalTracks();

        if (mseFailed) {
          onStreamUrlReady(objectUrl, false);
        }
        return objectUrl;
      } catch (err) {
        // Fallback to server-seed if P2P stream fails mid-way
        if (hasServerSeed) {
          const fallbackUrl = this.getServerAudioUrl(track.hash);
          onStreamUrlReady(fallbackUrl, true);
          this.inFlightDownloads.delete(track.hash);
          return this.downloadFromServer(track, true);
        }
        throw err;
      } finally {
        this.sendWS({ type: 'leech_status', hash: track.hash, active: false });
        this.callbacks.onTransferProgress(null);
        this.inFlightDownloads.delete(track.hash);
      }
    })();

    this.inFlightDownloads.set(track.hash, downloadPromise);
    // Do NOT await full download here — playback already started progressively!
    downloadPromise.catch(() => {});
  }

  // Silent background preload (no UI progress bar, deduplicated with active playback requests)
  public preloadTrackSilently(track: SwarmTrack): void {
    if (this.localTracks.has(track.hash)) {
      // Warm the RAM hot set from IndexedDB so the switch is instant
      this.ensureLocalReady(track.hash).catch(() => {});
      return;
    }
    if (this.inFlightDownloads.has(track.hash)) return;
    const remoteSeeders = track.seeders.filter((id) => id !== this.peerId);
    if (remoteSeeders.length === 0) return;
    this.ensureTrackPlayable(track, true).catch(() => {});
  }

  private downloadFromServer(track: SwarmTrack, silent: boolean): Promise<string> {
    const existing = this.inFlightDownloads.get(track.hash);
    if (existing) return existing;

    const promise = (async (): Promise<string> => {
      const startTime = performance.now();
      const totalChunks = track.totalChunks || Math.max(1, Math.ceil((track.size || CHUNK_SIZE) / (track.chunkSize || CHUNK_SIZE)));
      try {
        const res = await fetch(`/api/library/audio/${encodeURIComponent(track.hash)}`);
        if (!res.ok) throw new Error('Сервер не смог отдать аудиофайл');

        let buffer: ArrayBuffer;
        if (res.body && typeof res.body.getReader === 'function') {
          const reader = res.body.getReader();
          const parts: Uint8Array[] = [];
          let receivedBytes = 0;
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              parts.push(value);
              receivedBytes += value.byteLength;
              this.windowDownBytes += value.byteLength;
              this.totalDownloadedBytes += value.byteLength;
              if (!silent) {
                const elapsedSec = Math.max(0.1, (performance.now() - startTime) / 1000);
                const receivedChunks = Math.min(totalChunks, Math.max(1, Math.round((receivedBytes / Math.max(1, track.size || receivedBytes)) * totalChunks)));
                this.callbacks.onTransferProgress({
                  hash: track.hash,
                  receivedChunks,
                  totalChunks,
                  speedBps: Math.round(receivedBytes / elapsedSec),
                  transport: 'relay',
                  fromPeerId: 'server-seed',
                });
              }
            }
          }
          const merged = new Uint8Array(receivedBytes);
          let offset = 0;
          for (const p of parts) {
            merged.set(p, offset);
            offset += p.byteLength;
          }
          buffer = merged.buffer;
        } else {
          buffer = await res.arrayBuffer();
          this.windowDownBytes += buffer.byteLength;
          this.totalDownloadedBytes += buffer.byteLength;
        }

        const mime = track.mimeType || 'audio/mpeg';
        const meta: TrackMeta = {
          hash: track.hash,
          title: track.title,
          artist: track.artist,
          artistId: track.artistId,
          duration: track.duration,
          size: buffer.byteLength,
          mimeType: mime,
          chunkSize: track.chunkSize || CHUNK_SIZE,
          totalChunks,
          vibe: track.vibe,
          bpm: track.bpm,
          coverGradient: track.coverGradient,
          hasCover: track.hasCover,
          coverHash: track.coverHash,
          waveformPeaks: track.waveformPeaks,
          isDemo: false,
          origin: 'downloaded',
        };
        const objectUrl = this.registerLocalTrack(meta, buffer, meta.mimeType || 'audio/mpeg');
        await saveTrackToDB({ meta, buffer });
        this.saveToSeedFolderIfEnabled(meta, buffer).catch(() => {});
        this.announceLocalTracks();
        return objectUrl;
      } finally {
        if (!silent) this.callbacks.onTransferProgress(null);
        this.inFlightDownloads.delete(track.hash);
      }
    })();

    this.inFlightDownloads.set(track.hash, promise);
    return promise;
  }

  // Request a track from P2P swarm (Peer-First WebRTC/Relay with automatic server-seed fallback)
  public async ensureTrackPlayable(track: SwarmTrack, silent = false): Promise<string> {
    const local = await this.ensureLocalReady(track.hash);
    if (local?.objectUrl) {
      return local.objectUrl;
    }

    const existingPromise = this.inFlightDownloads.get(track.hash);
    if (existingPromise) {
      return existingPromise;
    }

    const remoteSeeders = track.seeders.filter((id) => id !== this.peerId && id !== 'server-seed');
    const hasServerSeed = track.seeders.includes('server-seed');
    const isConsumer = this.deviceType === 'mobile' || this.deviceType === 'tv';

    if (hasServerSeed && (isConsumer || remoteSeeders.length === 0)) {
      return this.downloadFromServer(track, silent);
    }
    if (remoteSeeders.length === 0) {
      throw new Error('Нет активных сидов для этого трека');
    }

    const downloadPromise = (async () => {
      this.sendWS({ type: 'leech_status', hash: track.hash, active: true });

      const targetSeeder = remoteSeeders[Math.floor(Math.random() * remoteSeeders.length)];
      let transport: 'webrtc' | 'relay' = 'webrtc';
      const rtcOk = await this.ensureRtcConnection(targetSeeder);
      if (!rtcOk) {
        transport = 'relay';
      }

      const totalChunks = track.totalChunks || Math.ceil(track.size / (track.chunkSize || CHUNK_SIZE));
      const chunks = new Array<Uint8Array>(totalChunks);
      let received = 0;
      const startTime = performance.now();

      const CONCURRENCY = silent ? 6 : 12;
      let nextToRequest = 0;
      const worker = async () => {
        while (nextToRequest < totalChunks) {
          const chunkIdx = nextToRequest++;
          const seederId = remoteSeeders[chunkIdx % remoteSeeders.length];
          const bytes = await this.fetchChunk(seederId, track.hash, chunkIdx, transport);
          chunks[chunkIdx] = bytes;
          received += 1;
          this.windowDownBytes += bytes.byteLength;
          this.totalDownloadedBytes += bytes.byteLength;
          if (!silent) {
            const elapsedSec = Math.max(0.1, (performance.now() - startTime) / 1000);
            const speedBps = Math.round((received * (track.chunkSize || CHUNK_SIZE)) / elapsedSec);
            this.callbacks.onTransferProgress({
              hash: track.hash,
              receivedChunks: received,
              totalChunks,
              speedBps,
              transport,
              fromPeerId: seederId,
            });
          }
        }
      };

      try {
        await Promise.all(
          Array.from({ length: Math.min(CONCURRENCY, totalChunks) }, () => worker())
        );

        const totalBytes = chunks.reduce((acc, c) => acc + c.byteLength, 0);
        const merged = new Uint8Array(totalBytes);
        let offset = 0;
        for (const c of chunks) {
          merged.set(c, offset);
          offset += c.byteLength;
        }

        const buffer = merged.buffer;

        const meta: TrackMeta = {
          hash: track.hash,
          title: track.title,
          artist: track.artist,
          artistId: track.artistId,
          duration: track.duration,
          size: buffer.byteLength,
          mimeType: track.mimeType,
          chunkSize: track.chunkSize || CHUNK_SIZE,
          totalChunks,
          vibe: track.vibe,
          bpm: track.bpm,
          coverGradient: track.coverGradient,
          hasCover: track.hasCover,
          coverHash: track.coverHash,
          waveformPeaks: track.waveformPeaks,
          isDemo: track.isDemo,
          origin: 'downloaded',
        };

        const objectUrl = this.registerLocalTrack(meta, buffer, meta.mimeType || 'audio/mpeg');
        await saveTrackToDB({ meta, buffer });
        this.saveToSeedFolderIfEnabled(meta, buffer).catch(() => {});
        this.announceLocalTracks();
        return objectUrl;
      } catch (err) {
        if (hasServerSeed) {
          this.inFlightDownloads.delete(track.hash);
          return this.downloadFromServer(track, silent);
        }
        throw err;
      } finally {
        this.sendWS({ type: 'leech_status', hash: track.hash, active: false });
        if (!silent) this.callbacks.onTransferProgress(null);
        this.inFlightDownloads.delete(track.hash);
      }
    })();

    this.inFlightDownloads.set(track.hash, downloadPromise);
    return downloadPromise;
  }

  private async ensureRtcConnection(remotePeerId: string): Promise<boolean> {
    if (typeof RTCPeerConnection === 'undefined') return false;
    const existing = this.rtcPeers.get(remotePeerId);
    if (existing?.ready && existing.dc?.readyState === 'open') {
      return true;
    }

    return new Promise<boolean>((resolve) => {
      const timeout = window.setTimeout(() => resolve(false), 2600);
      const done = (ok: boolean) => {
        clearTimeout(timeout);
        resolve(ok);
      };

      if (existing) {
        existing.readyResolvers.push(done);
        return;
      }

      const pc = new RTCPeerConnection({
        iceServers: ICE_SERVERS,
      });
      const entry: PeerConnectionEntry = {
        pc,
        dc: null,
        ready: false,
        readyResolvers: [done],
      };
      this.rtcPeers.set(remotePeerId, entry);

      const dc = pc.createDataChannel('seedwave-p2p', { ordered: false });
      entry.dc = dc;
      this.bindDataChannel(remotePeerId, dc, entry);

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          this.sendWS({
            type: 'signal',
            toPeerId: remotePeerId,
            signalType: 'ice',
            payload: ev.candidate,
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed' || pc.connectionState === 'disconnected') {
          this.rtcPeers.delete(remotePeerId);
          entry.readyResolvers.forEach((r) => r(false));
          entry.readyResolvers = [];
        }
      };

      pc.createOffer()
        .then((offer) => pc.setLocalDescription(offer))
        .then(() => {
          this.sendWS({
            type: 'signal',
            toPeerId: remotePeerId,
            signalType: 'offer',
            payload: pc.localDescription,
          });
        })
        .catch(() => done(false));
    });
  }

  private bindDataChannel(remotePeerId: string, dc: RTCDataChannel, entry: PeerConnectionEntry): void {
    dc.onopen = () => {
      entry.ready = true;
      entry.readyResolvers.forEach((r) => r(true));
      entry.readyResolvers = [];
    };

    dc.onclose = () => {
      entry.ready = false;
      this.rtcPeers.delete(remotePeerId);
    };

    dc.onmessage = (ev) => {
      let msg: any;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }

      if (msg.t === 'req') {
        this.readLocalChunk(msg.h, msg.i).then((chunkData) => {
          if (chunkData && dc.readyState === 'open') {
            this.windowUpBytes += chunkData.byteLength;
            this.totalUploadedBytes += chunkData.byteLength;
            dc.send(
              JSON.stringify({
                t: 'res',
                h: msg.h,
                i: msg.i,
                d: uint8ToBase64(chunkData),
              })
            );
          }
        }).catch(() => {});
      } else if (msg.t === 'res') {
        const key = `${msg.h}:${msg.i}`;
        const resolver = this.pendingChunkResolvers.get(key);
        if (resolver) {
          this.pendingChunkResolvers.delete(key);
          resolver(base64ToUint8(msg.d));
        }
      }
    };
  }

  private async readLocalChunk(hash: string, index: number): Promise<Uint8Array | null> {
    const rec = this.localTracks.get(hash);
    if (!rec) return null;
    let buffer = rec.buffer;
    if (!buffer) {
      // Serve from a single transient slot so seeding never inflates the RAM hot set
      if (this.servingCache?.hash === hash) {
        buffer = this.servingCache.buffer;
      } else {
        buffer = await loadTrackBufferFromDB(hash);
        if (!buffer) return null;
        this.servingCache = { hash, buffer };
      }
    }
    const cs = rec.meta.chunkSize || CHUNK_SIZE;
    const start = index * cs;
    const end = Math.min(buffer.byteLength, start + cs);
    if (start >= buffer.byteLength) return null;
    return new Uint8Array(buffer.slice(start, end));
  }

  private fetchChunk(
    seederId: string,
    hash: string,
    index: number,
    preferredTransport: 'webrtc' | 'relay'
  ): Promise<Uint8Array> {
    return new Promise<Uint8Array>((resolve, reject) => {
      const key = `${hash}:${index}`;
      const timer = window.setTimeout(() => {
        this.pendingChunkResolvers.delete(key);
        // Retry once via relay if WebRTC timed out
        if (preferredTransport === 'webrtc') {
          this.fetchChunk(seederId, hash, index, 'relay').then(resolve).catch(reject);
        } else {
          reject(new Error(`Таймаут загрузки чанка ${index}`));
        }
      }, 6000);

      this.pendingChunkResolvers.set(key, (bytes) => {
        clearTimeout(timer);
        resolve(bytes);
      });

      const peer = this.rtcPeers.get(seederId);
      if (preferredTransport === 'webrtc' && peer?.ready && peer.dc?.readyState === 'open') {
        peer.dc.send(JSON.stringify({ t: 'req', h: hash, i: index }));
      } else {
        this.sendWS({
          type: 'relay_chunk_req',
          toPeerId: seederId,
          hash,
          index,
        });
      }
    });
  }

  private async handleSignal(fromPeerId: string, signalType: string, payload: any): Promise<void> {
    if (typeof RTCPeerConnection === 'undefined') return;
    let entry = this.rtcPeers.get(fromPeerId);

    if (signalType === 'offer') {
      const pc = new RTCPeerConnection({
        iceServers: ICE_SERVERS,
      });
      entry = { pc, dc: null, ready: false, readyResolvers: [] };
      this.rtcPeers.set(fromPeerId, entry);

      pc.ondatachannel = (ev) => {
        if (!entry) return;
        entry.dc = ev.channel;
        this.bindDataChannel(fromPeerId, ev.channel, entry);
      };

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          this.sendWS({
            type: 'signal',
            toPeerId: fromPeerId,
            signalType: 'ice',
            payload: ev.candidate,
          });
        }
      };

      await pc.setRemoteDescription(new RTCSessionDescription(payload));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      this.sendWS({
        type: 'signal',
        toPeerId: fromPeerId,
        signalType: 'answer',
        payload: pc.localDescription,
      });
    } else if (signalType === 'answer' && entry) {
      await entry.pc.setRemoteDescription(new RTCSessionDescription(payload));
    } else if (signalType === 'ice' && entry) {
      try {
        await entry.pc.addIceCandidate(new RTCIceCandidate(payload));
      } catch {
        // Ignore stale ICE candidates
      }
    }
  }

  private handleWSMessage(msg: any): void {
    switch (msg.type) {
      case 'time_pong': {
        const now = Date.now();
        const rtt = Math.max(0, now - Number(msg.clientSentAt || now));
        const offset = Number(msg.serverTime || now) + rtt / 2 - now;
        this.lastRttMs = Math.round(rtt);
        if (!this.clockSynced || rtt <= this.bestRttMs + 12) {
          if (rtt < this.bestRttMs) this.bestRttMs = rtt;
          this.serverClockOffset = !this.clockSynced ? offset : this.serverClockOffset * 0.35 + offset * 0.65;
          this.clockSynced = true;
        } else if (rtt <= this.bestRttMs * 2 + 35) {
          this.serverClockOffset = this.serverClockOffset * 0.8 + offset * 0.2;
        }
        break;
      }

      case 'welcome':
        if (msg.buildHash) {
          this.callbacks.onServerBuildInfo?.({
            version: String(msg.version || '2.0.0'),
            buildHash: String(msg.buildHash),
          });
        }
        break;

      case 'app_updated':
        this.callbacks.onAppUpdated?.({
          version: String(msg.version || '2.0.0'),
          buildHash: String(msg.buildHash || ''),
        });
        break;

      case 'force_logout':
        this.authToken = null;
        this.accountKey = 'my-space';
        this.callbacks.onForceLogout?.(String(msg.reason || 'Сеанс завершён с другого устройства'));
        break;

      case 'admin_announcement':
        this.callbacks.onAdminAnnouncement?.(String(msg.message || ''));
        break;

      case 'swarm_update':
        this.onlinePeers = msg.onlinePeers || 1;
        this.callbacks.onSwarmUpdate(msg.tracks || [], this.onlinePeers);
        break;

      case 'signal':
        this.handleSignal(msg.fromPeerId, msg.signalType, msg.payload);
        break;

      case 'relay_chunk_req': {
        this.readLocalChunk(msg.hash, msg.index).then((chunkData) => {
          if (chunkData) {
            this.windowUpBytes += chunkData.byteLength;
            this.totalUploadedBytes += chunkData.byteLength;
            this.sendWS({
              type: 'relay_chunk_res',
              toPeerId: msg.fromPeerId,
              hash: msg.hash,
              index: msg.index,
              data: uint8ToBase64(chunkData),
            });
          }
        }).catch(() => {});
        break;
      }

      case 'relay_chunk_res': {
        const key = `${msg.hash}:${msg.index}`;
        const resolver = this.pendingChunkResolvers.get(key);
        if (resolver && msg.data) {
          this.pendingChunkResolvers.delete(key);
          resolver(base64ToUint8(msg.data));
        }
        break;
      }

      case 'devices_update':
        this.callbacks.onDevicesUpdate(msg.devices || []);
        break;

      case 'artists_update':
        this.callbacks.onArtistsUpdate(msg.artists || []);
        break;

      case 'playlists_update':
        this.callbacks.onPlaylistsUpdate(msg.playlists || []);
        break;

      case 'favorites_update':
        this.callbacks.onFavoritesUpdate(msg.favorites || []);
        break;

      case 'dislikes_update':
        this.callbacks.onDislikesUpdate(msg.dislikes || []);
        break;

      case 'handoff_receive':
        this.callbacks.onHandoffReceive(msg.fromDeviceName || 'Устройство', msg.state);
        break;

      case 'handoff_requested':
        this.callbacks.onHandoffRequested(msg.toPeerId, msg.toDeviceName || 'Устройство');
        break;

      case 'remote_cmd':
        this.callbacks.onRemoteCmd(msg.cmd, msg.value);
        break;

      case 'room_state':
        this.callbacks.onRoomState(msg.room || null);
        break;

      case 'room_left':
        this.callbacks.onRoomState(null);
        break;

      case 'rooms_list':
        this.callbacks.onRoomsList(msg.rooms || []);
        break;

      case 'room_reaction':
        this.callbacks.onRoomReaction({
          id: msg.id || `${Date.now()}`,
          emoji: msg.emoji || '🔥',
          from: msg.from || '',
          x: 15 + Math.random() * 70,
        });
        break;

      case 'room_error':
        this.callbacks.onRoomError(msg.message || 'Ошибка комнаты');
        break;

      case 'room_auth_required':
        this.callbacks.onRoomAuthRequired({
          code: msg.code || '',
          name: msg.name || 'Комната',
          message: msg.message || 'Нужен пароль',
        });
        break;

      case 'room_host_report_request':
        this.callbacks.onRoomHostReportRequest();
        break;
    }
  }

  // Handoff helpers
  public reportPlayback(state: DevicePlaybackState): void {
    this.sendWS({ type: 'playback_report', state });
  }

  public transferToDevice(toPeerId: string, state: DevicePlaybackState): void {
    this.sendWS({ type: 'handoff_transfer', toPeerId, state });
  }

  public pullFromDevice(fromPeerId: string): void {
    this.sendWS({ type: 'handoff_pull', fromPeerId });
  }

  public sendRemoteCmd(toPeerId: string, cmd: 'toggle' | 'seek' | 'next' | 'prev', value?: number): void {
    this.sendWS({ type: 'remote_cmd', toPeerId, cmd, value });
  }

  // Listening Rooms helpers
  public createRoom(opts: {
    name: string;
    password?: string;
    isPrivate?: boolean;
    onlyHostControls?: boolean;
    maxMembers?: number;
    currentTrackHash: string | null;
    isPlaying: boolean;
    position: number;
  }): void {
    this.sendWS({ type: 'room_create', ...opts }, true);
  }

  public joinRoom(code: string, password?: string): void {
    const clean = normalizeRoomCode(code);
    if (!clean) return;
    this.sendWS({ type: 'room_join', code: clean, password: password || '' }, true);
  }

  public updateRoomSettings(opts: {
    name?: string;
    password?: string;
    clearPassword?: boolean;
    isPrivate?: boolean;
    onlyHostControls?: boolean;
    maxMembers?: number;
  }): void {
    this.sendWS({ type: 'room_update_settings', ...opts }, true);
  }

  public leaveRoom(): void {
    this.sendWS({ type: 'room_leave' }, true);
  }

  public syncRoom(data: { currentTrackHash?: string | null; isPlaying?: boolean; position?: number; force?: boolean }): void {
    this.sendWS({ type: 'room_sync', ...data }, true);
  }

  public requestRoomSync(): void {
    this.sendWS({ type: 'room_request_sync' }, true);
  }

  public addRoomQueue(hash: string): void {
    this.sendWS({ type: 'room_queue_add', hash }, true);
  }

  public audioQuality: 'original' | 'optimal' | 'economy' = 'original';

  public setAudioQuality(q: 'original' | 'optimal' | 'economy'): void {
    this.audioQuality = q;
  }

  public getServerAudioUrl(hash: string): string {
    const q = this.audioQuality && this.audioQuality !== 'original' ? `?quality=${this.audioQuality}` : '';
    return `/api/library/audio/${encodeURIComponent(hash)}${q}`;
  }

  public voteRoomTrack(hash: string): void {
    this.sendWS({ type: 'room_vote_track', hash }, true);
  }

  public voteSkipRoomTrack(): void {
    this.sendWS({ type: 'room_vote_skip' }, true);
  }

  public sendRoomReaction(emoji: string): void {
    this.sendWS({ type: 'room_react', emoji }, true);
  }

  public sendRoomChat(text: string): void {
    this.sendWS({ type: 'room_chat', text }, true);
  }
}
