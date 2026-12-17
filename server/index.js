import express from 'express';
import http from 'http';
import os from 'os';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import { execFile } from 'child_process';
import { WebSocketServer, WebSocket } from 'ws';
import { createClusterManager } from './cluster.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(__dirname, 'data');
const MEDIA_DIR = path.join(DATA_DIR, 'media');
const LIBRARY_DIR = path.join(DATA_DIR, 'library');
const LIBRARY_FILES_DIR = path.join(LIBRARY_DIR, 'files');
const SERVER_SEED_ID = 'server-seed';

const FILES = {
  postcards: path.join(DATA_DIR, 'postcards.json'),
  artists: path.join(DATA_DIR, 'artists.json'),
  playlists: path.join(DATA_DIR, 'playlists.json'),
  favorites: path.join(DATA_DIR, 'favorites.json'),
  dislikes: path.join(DATA_DIR, 'dislikes.json'),
  covers: path.join(DATA_DIR, 'covers.json'),
  trackBindings: path.join(DATA_DIR, 'track_bindings.json'),
  users: path.join(DATA_DIR, 'users.json'),
  sessions: path.join(DATA_DIR, 'sessions.json'),
  library: path.join(LIBRARY_DIR, 'tracks.json'),
  deletedTracks: path.join(DATA_DIR, 'deleted_tracks.json'),
  tailscaleKey: path.join(DATA_DIR, 'tailscale_key.json'),
  adminConfig: path.join(DATA_DIR, 'admin_config.json'),
  stats: path.join(DATA_DIR, 'stats.json'),
};

const TRANSCODE_CACHE_DIR = path.join(DATA_DIR, 'transcode-cache');
if (!fs.existsSync(TRANSCODE_CACHE_DIR)) {
  fs.mkdirSync(TRANSCODE_CACHE_DIR, { recursive: true });
}
let hasFfmpegBinary = false;
execFile('ffmpeg', ['-version'], { timeout: 3000 }, (err) => {
  hasFfmpegBinary = !err;
});

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(MEDIA_DIR)) {
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
}
if (!fs.existsSync(LIBRARY_FILES_DIR)) {
  fs.mkdirSync(LIBRARY_FILES_DIR, { recursive: true });
}

function loadJson(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    }
  } catch (err) {
    console.error(`Failed to load ${path.basename(filePath)}:`, err);
  }
  return fallback;
}

// Debounced, crash-safe asynchronous JSON persistence (never blocks WebSocket rooms or HTTP requests!)
const pendingJsonWrites = new Map(); // filePath -> { timer, data }
function writeJsonAtomicSync(filePath, data) {
  try {
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data), 'utf-8');
    fs.renameSync(tmp, filePath);
  } catch (err) {
    console.error(`Failed to save ${path.basename(filePath)}:`, err);
  }
}

function saveJson(filePath, data, immediate = false) {
  if (typeof filePath !== 'string' || !filePath) return;
  const existing = pendingJsonWrites.get(filePath);
  if (existing?.timer) clearTimeout(existing.timer);
  if (immediate) {
    pendingJsonWrites.delete(filePath);
    writeJsonAtomicSync(filePath, data);
    return;
  }
  const timer = setTimeout(() => {
    const entry = pendingJsonWrites.get(filePath);
    if (!entry) return;
    pendingJsonWrites.delete(filePath);
    const tmp = `${filePath}.tmp`;
    const serialized = JSON.stringify(entry.data);
    fs.promises
      .writeFile(tmp, serialized, 'utf-8')
      .then(() => fs.promises.rename(tmp, filePath))
      .catch((err) => console.error(`Failed to async-save ${path.basename(filePath)}:`, err));
  }, 300);
  pendingJsonWrites.set(filePath, { timer, data });
}

function flushAllPendingJsonSync() {
  for (const [filePath, entry] of pendingJsonWrites.entries()) {
    if (entry.timer) clearTimeout(entry.timer);
    writeJsonAtomicSync(filePath, entry.data);
  }
  pendingJsonWrites.clear();
}
process.on('SIGINT', () => {
  flushAllPendingJsonSync();
  process.exit(0);
});
process.on('SIGTERM', () => {
  flushAllPendingJsonSync();
  process.exit(0);
});

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '4mb' }));

// Gzip compression for JSON API responses > 1KB (4-6x faster on mobile 4G/5G & Tailscale)
app.use('/api', (req, res, next) => {
  const acceptEnc = String(req.headers['accept-encoding'] || '');
  if (!acceptEnc.includes('gzip')) return next();
  const origJson = res.json.bind(res);
  res.json = (body) => {
    try {
      const str = JSON.stringify(body);
      if (str && str.length > 1024) {
        const gz = zlib.gzipSync(Buffer.from(str, 'utf8'), { level: 4 });
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Length', gz.length);
        return res.end(gz);
      }
    } catch {
      // fallback to default res.json
    }
    return origJson(body);
  };
  next();
});

const server = http.createServer(app);
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;
const wss = new WebSocketServer({
  server,
  path: '/ws',
  maxPayload: 2 * 1024 * 1024,
  perMessageDeflate: {
    zlibDeflateOptions: { level: 3 },
    threshold: 1024,
  },
});
const ruTrackCollator = new Intl.Collator('ru', { numeric: true });

const PORT = Number(process.env.PORT) || 3001;

// Runtime maps
const peers = new Map();
const swarmTracks = new Map();
const rooms = new Map();
const clusterSockets = new Set();

// Persistent stores
let postcards = loadJson(FILES.postcards, []);
let artists = loadJson(FILES.artists, []);
let playlists = loadJson(FILES.playlists, []);
let favoritesBySpace = loadJson(FILES.favorites, {}); // user:<id> -> [{ hash, addedAt }]
let dislikesBySpace = loadJson(FILES.dislikes, {}); // user:<id> -> [hash]
let rawCoversStore = loadJson(FILES.covers, {}); // migrated to { blobs: { coverHash: dataUrl }, refs: { trackHash: coverHash } }
let trackBindings = loadJson(FILES.trackBindings, {}); // hash -> { artistId, artist, title }
let users = loadJson(FILES.users, []);
let sessions = loadJson(FILES.sessions, {}); // token -> { userId, createdAt }
let libraryTracks = loadJson(FILES.library, {}); // hash -> TrackMeta (persisted audio on disk)
let deletedTracks = loadJson(FILES.deletedTracks, {}); // hash -> deletedAt timestamp (tombstones synced across cluster)
let adminConfig = loadJson(FILES.adminConfig, { registrationMode: 'open', invites: [] });
if (!adminConfig || typeof adminConfig !== 'object') adminConfig = { registrationMode: 'open', invites: [] };
if (!Array.isArray(adminConfig.invites)) adminConfig.invites = [];

const adminLogs = [];
function pushAdminLog(level, message) {
  adminLogs.unshift({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    ts: Date.now(),
    level: level || 'info',
    message: String(message || '').slice(0, 300),
  });
  if (adminLogs.length > 120) adminLogs.length = 120;
}
pushAdminLog('info', 'Сервер SeedWave v2.0 запущен');

function purgeTrackLocally(rawHash, deletedAt = Date.now()) {
  const hash = safeTrackHash(rawHash);
  if (!hash) return false;
  const ts = Number(deletedAt) || Date.now();
  const prevTs = Number(deletedTracks[hash]) || 0;
  const hasLocalMeta = Boolean(libraryTracks[hash]);
  const hasSwarm = swarmTracks.has(hash);
  const filePath = getLibraryFilePath(hash);
  const hasFile = Boolean(filePath && fs.existsSync(filePath));

  if (prevTs >= ts && !hasLocalMeta && !hasSwarm && !hasFile) {
    return false;
  }

  deletedTracks[hash] = Math.max(prevTs, ts);
  saveJson(FILES.deletedTracks, deletedTracks);

  if (hasFile) {
    try {
      fs.unlinkSync(filePath);
    } catch {
      // ignore unlink error
    }
  }
  if (hasLocalMeta) {
    delete libraryTracks[hash];
    saveJson(FILES.library, libraryTracks);
  }
  if (trackCoverRefs[hash]) {
    delete trackCoverRefs[hash];
    saveCoversStore();
  }
  if (trackBindings[hash]) {
    delete trackBindings[hash];
    saveJson(FILES.trackBindings, trackBindings);
  }
  if (hasSwarm) {
    swarmTracks.delete(hash);
  }
  // Remove transcoded cache variants if any
  try {
    if (fs.existsSync(TRANSCODE_CACHE_DIR)) {
      for (const f of fs.readdirSync(TRANSCODE_CACHE_DIR)) {
        if (f.startsWith(`${hash}_`)) {
          try { fs.unlinkSync(path.join(TRANSCODE_CACHE_DIR, f)); } catch {}
        }
      }
    }
  } catch {}

  // Remove from ALL users' favorites and broadcast
  let favChanged = false;
  for (const [space, list] of Object.entries(favoritesBySpace)) {
    if (Array.isArray(list) && list.some((it) => it && it.hash === hash)) {
      favoritesBySpace[space] = list.filter((it) => it && it.hash !== hash);
      favChanged = true;
      try { broadcastSpaceFavorites(space); } catch {}
    }
  }
  if (favChanged) saveJson(FILES.favorites, favoritesBySpace);

  // Remove from ALL users' dislikes and broadcast
  let disChanged = false;
  for (const [space, list] of Object.entries(dislikesBySpace)) {
    if (Array.isArray(list) && list.includes(hash)) {
      dislikesBySpace[space] = list.filter((h) => h !== hash);
      disChanged = true;
      try { broadcastSpaceDislikes(space); } catch {}
    }
  }
  if (disChanged) saveJson(FILES.dislikes, dislikesBySpace);

  // Remove from ALL playlists (and drop empty auto-generated album playlists)
  let plChanged = false;
  const affectedPlSpaces = new Set();
  const nextPlaylists = [];
  for (const pl of playlists) {
    if (Array.isArray(pl.trackHashes) && pl.trackHashes.includes(hash)) {
      pl.trackHashes = pl.trackHashes.filter((h) => h !== hash);
      pl.updatedAt = Date.now();
      plChanged = true;
      if (pl.space) affectedPlSpaces.add(pl.space);
      if (pl.artistId && pl.trackHashes.length === 0) continue; // drop empty album playlist
    }
    nextPlaylists.push(pl);
  }
  if (plChanged) {
    playlists = nextPlaylists;
    saveJson(FILES.playlists, playlists);
    for (const sp of affectedPlSpaces) {
      try { broadcastSpacePlaylists(sp); } catch {}
    }
  }

  // Remove from active room queues
  for (const room of rooms.values()) {
    if (Array.isArray(room.queue) && room.queue.includes(hash)) {
      room.queue = room.queue.filter((h) => h !== hash);
      try { broadcastRoom(room); } catch {}
    }
  }

  // Remove from listening stats
  if (typeof statsBySpace === 'object' && statsBySpace) {
    let stChanged = false;
    for (const st of Object.values(statsBySpace)) {
      if (st?.trackSeconds && hash in st.trackSeconds) {
        delete st.trackSeconds[hash];
        stChanged = true;
      }
      if (st?.lastPlayedAt && hash in st.lastPlayedAt) {
        delete st.lastPlayedAt[hash];
        stChanged = true;
      }
    }
    if (stChanged) saveJson(FILES.stats, statsBySpace);
  }

  return true;
}

function safeTrackHash(raw) {
  return String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '');
}

function getLibraryFilePath(hash) {
  const safe = safeTrackHash(hash);
  if (!safe) return null;
  return path.join(LIBRARY_FILES_DIR, `${safe}.bin`);
}

function registerServerLibraryInSwarm() {
  let loaded = 0;
  let dirty = false;
  for (const [hash, meta] of Object.entries(libraryTracks)) {
    if (deletedTracks[hash]) {
      purgeTrackLocally(hash, deletedTracks[hash]);
      continue;
    }
    const filePath = getLibraryFilePath(hash);
    if (!filePath || !fs.existsSync(filePath)) {
      delete libraryTracks[hash];
      dirty = true;
      continue;
    }
    const resolvedCoverHash = trackCoverRefs[hash] || meta.coverHash;
    const cleanMeta = {
      ...meta,
      hash,
      title: cleanLabel(meta.title) || meta.title,
      artist: cleanLabel(meta.artist) || meta.artist,
      hasCover: Boolean(meta.hasCover || resolvedCoverHash),
      coverHash: resolvedCoverHash || undefined,
      isDemo: false,
    };
    let entry = swarmTracks.get(hash);
    if (!entry) {
      entry = { meta: cleanMeta, seeders: new Set([SERVER_SEED_ID]), leechers: new Set() };
      swarmTracks.set(hash, entry);
    } else {
      entry.meta = { ...entry.meta, ...cleanMeta };
      entry.seeders.add(SERVER_SEED_ID);
    }
    loaded++;
  }
  if (dirty) {
    saveJson(FILES.library, libraryTracks);
  }
  if (loaded > 0) {
    console.log(`📚 Loaded ${loaded} persistent track(s) from server library`);
  }
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPassword(password, salt, storedHex) {
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const stored = Buffer.from(storedHex, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

const ADMIN_USERNAMES = new Set(['injast']);

function isSuperAdminUser(u) {
  return Boolean(u && ADMIN_USERNAMES.has(String(u.username || '').toLowerCase()));
}

function isAdminUser(u) {
  return Boolean(u && (u.role === 'admin' || isSuperAdminUser(u)));
}

function publicUser(u) {
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    bio: u.bio || '',
    avatarDataUrl: u.avatarDataUrl || undefined,
    isAdmin: isAdminUser(u),
    isSuperAdmin: isSuperAdminUser(u),
    isBanned: Boolean(u.isBanned),
    canUpload: u.canUpload !== false,
    chatMuted: Boolean(u.chatMuted),
    createdAt: u.createdAt,
  };
}

function requireAdmin(req, res) {
  const auth = getAuthUserFromReq(req);
  if (!auth) {
    res.status(401).json({ error: 'Не авторизован' });
    return null;
  }
  if (!isAdminUser(auth.user)) {
    res.status(403).json({ error: 'Доступ только для администратора' });
    return null;
  }
  return auth;
}

function detectSessionDeviceFromReq(req, fallbackName) {
  const ua = String(req.headers['user-agent'] || '');
  const ip = String(req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
  let deviceType = 'desktop';
  let deviceName = fallbackName || 'Устройство';
  if (/SeedWaveTVApp|AndroidTV|Android TV|YaOS|SmartTV/i.test(ua)) {
    deviceType = 'tv';
    deviceName = fallbackName || 'Яндекс ТВ';
  } else if (/iPhone/i.test(ua)) {
    deviceType = 'mobile';
    deviceName = fallbackName || 'iPhone';
  } else if (/iPad/i.test(ua)) {
    deviceType = 'mobile';
    deviceName = fallbackName || 'iPad';
  } else if (/Android/i.test(ua)) {
    deviceType = 'mobile';
    deviceName = fallbackName || 'Android смартфон';
  } else if (/Windows/i.test(ua)) {
    deviceType = 'desktop';
    deviceName = fallbackName || 'Windows ПК';
  } else if (/Mac/i.test(ua)) {
    deviceType = 'desktop';
    deviceName = fallbackName || 'Mac';
  }
  return { deviceName, deviceType, ip };
}

function createSessionRecord(userId, info) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  sessions[token] = {
    id: `ses-${crypto.randomBytes(5).toString('hex')}`,
    userId,
    deviceName: String(info?.deviceName || 'Устройство').slice(0, 48),
    deviceType: info?.deviceType || 'desktop',
    ip: String(info?.ip || '').slice(0, 64),
    createdAt: now,
    lastSeenAt: now,
  };
  saveJson(FILES.sessions, sessions);
  return token;
}

function kickTokenPeers(revokedToken, reason = 'Сеанс завершён с другого устройства') {
  for (const peer of peers.values()) {
    if (peer.authToken === revokedToken) {
      peer.authToken = null;
      peer.userId = null;
      peer.accountKey = 'my-space';
      leaveCurrentRoom(peer);
      sendJson(peer.ws, { type: 'force_logout', reason });
      sendJson(peer.ws, { type: 'playlists_update', space: 'my-space', playlists: [] });
      sendJson(peer.ws, { type: 'favorites_update', space: 'my-space', favorites: [] });
      sendJson(peer.ws, { type: 'dislikes_update', space: 'my-space', dislikes: [] });
    }
  }
}

function getAuthUserFromToken(token) {
  if (!token) return null;
  const sess = sessions[token];
  if (!sess) return null;
  const user = users.find((u) => u.id === sess.userId);
  if (!user) return null;
  // Backfill id/lastSeenAt for legacy sessions
  if (!sess.id) {
    sess.id = `ses-${crypto.randomBytes(5).toString('hex')}`;
  }
  sess.lastSeenAt = Date.now();
  return user;
}

function getAuthUserFromReq(req) {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const user = getAuthUserFromToken(token);
  return user ? { user, token } : null;
}

function hashCoverStr(dataUrl) {
  let h1 = 0xdeadbeef ^ dataUrl.length;
  let h2 = 0x41c6ce57 ^ dataUrl.length;
  const step = Math.max(1, Math.floor(dataUrl.length / 2048));
  for (let i = 0; i < dataUrl.length; i += step) {
    const ch = dataUrl.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `cov-${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

// Binary Media Store (server/data/media/<hash>.<ext>) — keeps 70MB+ of base64 covers/avatars OUT of JSON and RAM!
const MIME_TO_EXT = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};
const EXT_TO_MIME = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
};

let coverFiles = {}; // coverHash -> filename (e.g. "cov-1234abcd.jpg")
let trackCoverRefs = {}; // trackHash -> coverHash

function safeMediaFilename(raw) {
  return String(raw || '').replace(/[^a-zA-Z0-9._-]/g, '');
}

function persistDataUrlToMedia(dataUrl, preferredHash = null) {
  if (typeof dataUrl !== 'string') return null;
  if (dataUrl.startsWith('/api/media/')) {
    const filename = safeMediaFilename(dataUrl.slice('/api/media/'.length));
    const cHash = filename.replace(/\.[^.]+$/, '');
    if (filename && fs.existsSync(path.join(MEDIA_DIR, filename))) {
      coverFiles[cHash] = filename;
      return { coverHash: cHash, filename, mediaUrl: `/api/media/${filename}` };
    }
    return null;
  }
  const match = dataUrl.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const ext = MIME_TO_EXT[mime] || 'jpg';
  const cHash = safeTrackHash(preferredHash || hashCoverStr(dataUrl));
  if (!cHash) return null;
  const filename = `${cHash}.${ext}`;
  const fullPath = path.join(MEDIA_DIR, filename);
  if (!fs.existsSync(fullPath)) {
    try {
      fs.writeFileSync(fullPath, Buffer.from(match[2], 'base64'));
    } catch (err) {
      console.error(`Failed to write media ${filename}:`, err);
      return null;
    }
  }
  coverFiles[cHash] = filename;
  return { coverHash: cHash, filename, mediaUrl: `/api/media/${filename}` };
}

function hasCoverHash(cHash) {
  const filename = coverFiles[cHash];
  return Boolean(filename && fs.existsSync(path.join(MEDIA_DIR, filename)));
}

function readCoverDataUrl(cHash) {
  const filename = coverFiles[cHash];
  if (!filename) return null;
  const fullPath = path.join(MEDIA_DIR, filename);
  if (!fs.existsSync(fullPath)) return null;
  try {
    const ext = path.extname(filename).slice(1).toLowerCase();
    const mime = EXT_TO_MIME[ext] || 'image/jpeg';
    const b64 = fs.readFileSync(fullPath).toString('base64');
    return `data:${mime};base64,${b64}`;
  } catch {
    return null;
  }
}

function readMediaUrlAsDataUrl(urlOrData) {
  if (typeof urlOrData !== 'string') return null;
  if (urlOrData.startsWith('data:image/')) return urlOrData;
  if (urlOrData.startsWith('/api/media/')) {
    const filename = safeMediaFilename(urlOrData.slice('/api/media/'.length));
    const fullPath = path.join(MEDIA_DIR, filename);
    if (!filename || !fs.existsSync(fullPath)) return null;
    try {
      const ext = path.extname(filename).slice(1).toLowerCase();
      const mime = EXT_TO_MIME[ext] || 'image/jpeg';
      return `data:${mime};base64,${fs.readFileSync(fullPath).toString('base64')}`;
    } catch {
      return null;
    }
  }
  return null;
}

function saveCoversStore(immediate = false) {
  saveJson(FILES.covers, { version: 2, files: coverFiles, refs: trackCoverRefs }, immediate);
}

// One-time automatic migration: move legacy base64 blobs from covers.json / playlists.json / artists.json / users.json to server/data/media/
(() => {
  let migratedCovers = 0;
  if (rawCoversStore && typeof rawCoversStore === 'object' && rawCoversStore.version === 2 && rawCoversStore.files) {
    coverFiles = rawCoversStore.files;
    trackCoverRefs = rawCoversStore.refs || {};
  } else if (rawCoversStore && typeof rawCoversStore === 'object' && rawCoversStore.blobs && rawCoversStore.refs) {
    trackCoverRefs = rawCoversStore.refs;
    for (const [cHash, dataUrl] of Object.entries(rawCoversStore.blobs)) {
      if (persistDataUrlToMedia(dataUrl, cHash)) migratedCovers++;
    }
    saveCoversStore(true);
  } else if (rawCoversStore && typeof rawCoversStore === 'object') {
    for (const [trackHash, dataUrl] of Object.entries(rawCoversStore)) {
      const saved = persistDataUrlToMedia(dataUrl);
      if (saved) {
        trackCoverRefs[trackHash] = saved.coverHash;
        migratedCovers++;
      }
    }
    saveCoversStore(true);
  }
  // Free the parsed rawCoversStore object immediately so GC reclaims ~34 MB!
  rawCoversStore = null;

  // Migrate playlist base64 covers -> /api/media/<hash>.<ext>
  let plMigrated = 0;
  for (const p of playlists) {
    if (typeof p?.coverDataUrl === 'string' && p.coverDataUrl.startsWith('data:image/')) {
      const saved = persistDataUrlToMedia(p.coverDataUrl);
      if (saved) {
        p.coverDataUrl = saved.mediaUrl;
        plMigrated++;
      }
    }
  }
  if (plMigrated > 0) saveJson(FILES.playlists, playlists, true);

  // Migrate artist base64 avatars -> /api/media/<hash>.<ext>
  let artMigrated = 0;
  for (const a of artists) {
    if (typeof a?.avatarDataUrl === 'string' && a.avatarDataUrl.startsWith('data:image/')) {
      const saved = persistDataUrlToMedia(a.avatarDataUrl);
      if (saved) {
        a.avatarDataUrl = saved.mediaUrl;
        artMigrated++;
      }
    }
  }
  if (artMigrated > 0) saveJson(FILES.artists, artists, true);

  // Migrate user base64 avatars -> /api/media/<hash>.<ext>
  let usrMigrated = 0;
  for (const u of users) {
    if (typeof u?.avatarDataUrl === 'string' && u.avatarDataUrl.startsWith('data:image/')) {
      const saved = persistDataUrlToMedia(u.avatarDataUrl);
      if (saved) {
        u.avatarDataUrl = saved.mediaUrl;
        usrMigrated++;
      }
    }
  }
  if (usrMigrated > 0) saveJson(FILES.users, users, true);

  if (migratedCovers + plMigrated + artMigrated + usrMigrated > 0) {
    saveCoversStore(true);
    console.log(
      `🖼️ Migrated media to binary files: covers=${migratedCovers}, playlists=${plMigrated}, artists=${artMigrated}, users=${usrMigrated}`
    );
  }
})();

// Seed persisted server library into swarm immediately on startup
registerServerLibraryInSwarm();

function getLocalIPs() {
  const nets = os.networkInterfaces();
  const candidates = [];
  for (const name of Object.keys(nets)) {
    const isVirtual = /vEthernet|WSL|Docker|VMware|VirtualBox|Loopback|ZeroTier|Tailscale/i.test(name);
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        let score = 0;
        if (!isVirtual) score += 100;
        if (net.address.startsWith('192.168.')) score += 50;
        else if (net.address.startsWith('10.')) score += 30;
        candidates.push({ address: net.address, score });
      }
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates.map((c) => c.address);
}

function sendJson(ws, data) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(data));
  }
}

function cleanLabel(raw) {
  return String(raw || '')
    .replace(
      /\s*[\(\[]\s*(?:https?:\/\/|www\.)?[a-z0-9._-]+\.(?:net|com|ru|org|me|info|cc|su|fm|tv|kz|ua|by|pro|top|club|site|online|xyz|io|gg|ws|mp3)[^\)\]]*[\)\]]/gi,
      ''
    )
    .replace(
      /(?:\s*[-|_•]\s*|\s+)(?:https?:\/\/|www\.)?[a-z0-9._-]+\.(?:net|com|ru|org|me|info|cc|su|fm|tv|kz|ua|by|pro|top|club|site|online|xyz|io|gg|ws)\b/gi,
      ''
    )
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const DEMO_TITLES = new Set([
  'Hyperion Drift',
  'Midnight Tram & Rain',
  'Neon Highway (P2P Seed)',
  'Orbital Glass',
  'Velvet Rooftop',
]);

function isDemoTrackMeta(meta) {
  return Boolean(meta && (meta.isDemo || DEMO_TITLES.has(String(meta.title || '').trim())));
}

function compactPeaks(peaks) {
  if (!Array.isArray(peaks) || peaks.length === 0) return undefined;
  if (peaks.length <= 8) return peaks.map((v) => Math.round(Number(v || 0) * 100) / 100);
  const out = [];
  const step = peaks.length / 8;
  for (let i = 0; i < 8; i++) {
    out.push(Math.round(Number(peaks[Math.floor(i * step)] || 0) * 100) / 100);
  }
  return out;
}

function getSwarmSnapshot() {
  const tracks = [];
  for (const [hash, entry] of swarmTracks.entries()) {
    if (entry.seeders.size === 0 && entry.leechers.size === 0) continue;
    const rawMeta = entry.meta;
    if (isDemoTrackMeta(rawMeta)) continue;
    const binding = trackBindings[hash];
    const resolvedCoverHash = trackCoverRefs[hash] || rawMeta.coverHash;
    const rawTitle = binding?.title ?? rawMeta.title;
    const rawArtist = binding?.artist ?? rawMeta.artist;
    tracks.push({
      ...rawMeta,
      ...(binding || {}),
      title: cleanLabel(rawTitle) || rawTitle,
      artist: cleanLabel(rawArtist) || rawArtist,
      hasCover: Boolean(rawMeta.hasCover || resolvedCoverHash),
      coverHash: resolvedCoverHash || undefined,
      waveformPeaks: compactPeaks(rawMeta.waveformPeaks),
      hash,
      seeders: Array.from(entry.seeders),
      seedsCount: entry.seeders.size,
      peersCount: entry.leechers.size,
    });
  }
  tracks.sort((a, b) => ruTrackCollator.compare(a.title || '', b.title || '') || a.hash.localeCompare(b.hash));
  return {
    type: 'swarm_update',
    onlinePeers: peers.size,
    tracks,
  };
}

let cachedSwarmPayload = null;
function getSwarmPayloadString() {
  if (!cachedSwarmPayload) {
    cachedSwarmPayload = JSON.stringify(getSwarmSnapshot());
  }
  return cachedSwarmPayload;
}

let broadcastSwarmTimer = null;
function broadcastSwarmNow() {
  broadcastSwarmTimer = null;
  cachedSwarmPayload = null;
  const payload = getSwarmPayloadString();
  for (const peer of peers.values()) {
    if (peer.ws.readyState === WebSocket.OPEN) peer.ws.send(payload);
  }
}

function broadcastSwarm() {
  cachedSwarmPayload = null;
  if (broadcastSwarmTimer) return;
  broadcastSwarmTimer = setTimeout(broadcastSwarmNow, 80);
}

function broadcastArtists() {
  const payload = JSON.stringify({ type: 'artists_update', artists });
  for (const peer of peers.values()) {
    if (peer.ws.readyState === WebSocket.OPEN) peer.ws.send(payload);
  }
}

function broadcastSpacePlaylists(space) {
  if (!space) return;
  const list = playlists.filter((p) => p.space === space);
  const payload = JSON.stringify({ type: 'playlists_update', space, playlists: list });
  for (const peer of peers.values()) {
    if (peer.accountKey === space && peer.ws.readyState === WebSocket.OPEN) {
      peer.ws.send(payload);
    }
  }
}

function broadcastSpaceFavorites(space) {
  if (!space || !space.startsWith('user:')) return;
  const list = favoritesBySpace[space] || [];
  const payload = JSON.stringify({ type: 'favorites_update', space, favorites: list });
  for (const peer of peers.values()) {
    if (peer.accountKey === space && peer.ws.readyState === WebSocket.OPEN) {
      peer.ws.send(payload);
    }
  }
}

function broadcastSpaceDislikes(space) {
  if (!space || !space.startsWith('user:')) return;
  const list = dislikesBySpace[space] || [];
  const payload = JSON.stringify({ type: 'dislikes_update', space, dislikes: list });
  for (const peer of peers.values()) {
    if (peer.accountKey === space && peer.ws.readyState === WebSocket.OPEN) {
      peer.ws.send(payload);
    }
  }
}

function broadcastAccountDevices(accountKey) {
  if (!accountKey) return;
  const devices = [];
  for (const peer of peers.values()) {
    if (peer.accountKey === accountKey) {
      devices.push({
        peerId: peer.peerId,
        deviceName: peer.deviceName,
        deviceType: peer.deviceType,
        playbackState: peer.playbackState || null,
      });
    }
  }
  const payload = JSON.stringify({ type: 'devices_update', accountKey, devices });
  for (const peer of peers.values()) {
    if (peer.accountKey === accountKey && peer.ws.readyState === WebSocket.OPEN) {
      peer.ws.send(payload);
    }
  }
}

function getRoomTotalMembers(room) {
  return room.members.size + (room.remoteMembers ? room.remoteMembers.size : 0);
}

function serializeRoom(room) {
  const members = [];
  const seen = new Set();
  for (const pid of room.members) {
    const p = peers.get(pid);
    if (p && !seen.has(p.peerId)) {
      seen.add(p.peerId);
      members.push({ peerId: p.peerId, deviceName: p.deviceName, deviceType: p.deviceType });
    }
  }
  if (room.remoteMembers) {
    for (const rm of room.remoteMembers.values()) {
      if (rm && !seen.has(rm.peerId)) {
        seen.add(rm.peerId);
        members.push({ peerId: rm.peerId, deviceName: rm.deviceName, deviceType: rm.deviceType });
      }
    }
  }
  return {
    code: room.code,
    name: room.name,
    hostPeerId: room.hostPeerId,
    hasPassword: Boolean(room.password),
    isPrivate: Boolean(room.isPrivate),
    onlyHostControls: Boolean(room.onlyHostControls),
    maxMembers: Number(room.maxMembers) || 0,
    members,
    currentTrackHash: room.currentTrackHash,
    isPlaying: room.isPlaying,
    position: room.position,
    updatedAt: room.updatedAt,
    syncNonce: room.syncNonce || 0,
    queue: room.queue,
    queueVotes: room.queueVotes || {},
    skipVotes: room.skipVotesTrackHash === room.currentTrackHash ? (room.skipVotes || []) : [],
    messages: room.messages.slice(-40),
  };
}

function serializeRoomForCluster(room) {
  const localMembers = [];
  for (const pid of room.members) {
    const p = peers.get(pid);
    if (p) {
      localMembers.push({ peerId: p.peerId, deviceName: p.deviceName, deviceType: p.deviceType });
    }
  }
  const now = Date.now();
  const elapsedMs = room.isPlaying ? Math.max(0, now - (room.updatedAt || now)) : 0;
  return {
    code: room.code,
    name: room.name,
    hostPeerId: room.hostPeerId,
    password: room.password || '',
    isPrivate: Boolean(room.isPrivate),
    onlyHostControls: Boolean(room.onlyHostControls),
    maxMembers: Number(room.maxMembers) || 0,
    localMembers,
    currentTrackHash: room.currentTrackHash,
    isPlaying: room.isPlaying,
    position: room.position,
    elapsedMs,
    revision: Number(room.revision) || 1,
    syncNonce: room.syncNonce || 0,
    queue: room.queue,
    queueVotes: room.queueVotes || {},
    skipVotes: room.skipVotesTrackHash === room.currentTrackHash ? (room.skipVotes || []) : [],
    messages: room.messages.slice(-40),
  };
}

function broadcastClusterPayload(payload, excludeWs = null) {
  const raw = JSON.stringify(payload);
  for (const cws of clusterSockets) {
    if (cws !== excludeWs && cws.readyState === WebSocket.OPEN) {
      cws.send(raw);
    }
  }
}

function publishRoomToCluster(room, excludeWs = null) {
  if (typeof clusterManager === 'undefined') return;
  broadcastClusterPayload(
    {
      type: 'cluster_room_update',
      originNodeId: clusterManager.nodeId,
      room: serializeRoomForCluster(room),
    },
    excludeWs
  );
}

function sendRoomsSnapshotToClusterSocket(ws) {
  if (typeof clusterManager === 'undefined' || ws.readyState !== WebSocket.OPEN) return;
  const list = [];
  for (const room of rooms.values()) {
    if (room.members.size > 0) {
      list.push(serializeRoomForCluster(room));
    }
  }
  ws.send(
    JSON.stringify({
      type: 'cluster_rooms_snapshot',
      originNodeId: clusterManager.nodeId,
      rooms: list,
    })
  );
}

function applyClusterRoomUpdate(originNodeId, remoteRoom, excludeWs = null) {
  if (!remoteRoom?.code || !originNodeId || originNodeId === clusterManager.nodeId) return;
  const code = normalizeRoomCode(remoteRoom.code);
  let room = rooms.get(code);
  const isNew = !room;

  const now = Date.now();
  // Re-anchor timestamp to THIS server's local clock so two PCs with different Windows clocks NEVER drift or loop!
  const oneWayLatencyMs = remoteRoom.isPlaying ? 25 : 0;
  const localAnchoredUpdatedAt = now - (Number(remoteRoom.elapsedMs) || 0) - oneWayLatencyMs;
  const remoteRev = Number(remoteRoom.revision) || 1;

  if (!room) {
    if (!Array.isArray(remoteRoom.localMembers) || remoteRoom.localMembers.length === 0) return;
    room = {
      code,
      name: String(remoteRoom.name || 'Эфир SeedWave').slice(0, 60),
      hostPeerId: remoteRoom.hostPeerId || remoteRoom.localMembers[0].peerId,
      password: String(remoteRoom.password || ''),
      isPrivate: Boolean(remoteRoom.isPrivate),
      onlyHostControls: Boolean(remoteRoom.onlyHostControls),
      maxMembers: Number(remoteRoom.maxMembers) || 0,
      members: new Set(),
      remoteMembers: new Map(),
      currentTrackHash: remoteRoom.currentTrackHash || null,
      isPlaying: Boolean(remoteRoom.isPlaying),
      position: Number(remoteRoom.position) || 0,
      updatedAt: localAnchoredUpdatedAt,
      revision: remoteRev,
      syncNonce: Number(remoteRoom.syncNonce) || 0,
      queue: Array.isArray(remoteRoom.queue) ? remoteRoom.queue.slice(0, 50) : [],
      messages: Array.isArray(remoteRoom.messages) ? remoteRoom.messages.slice(-60) : [],
    };
    rooms.set(code, room);
  }

  if (!room.remoteMembers) room.remoteMembers = new Map();
  // Replace only remote members owned by originNodeId
  for (const [pid, rm] of Array.from(room.remoteMembers.entries())) {
    if (rm.nodeId === originNodeId) room.remoteMembers.delete(pid);
  }
  if (Array.isArray(remoteRoom.localMembers)) {
    for (const m of remoteRoom.localMembers) {
      if (m?.peerId && !room.members.has(m.peerId)) {
        room.remoteMembers.set(m.peerId, {
          peerId: m.peerId,
          deviceName: m.deviceName || 'Устройство',
          deviceType: m.deviceType === 'tv' ? 'tv' : m.deviceType === 'mobile' ? 'mobile' : 'desktop',
          nodeId: originNodeId,
        });
      }
    }
  }

  if (!isNew) {
    const localRev = Number(room.revision) || 0;
    if (remoteRev > localRev || (remoteRoom.syncNonce && remoteRoom.syncNonce !== room.syncNonce)) {
      room.name = String(remoteRoom.name || room.name).slice(0, 60);
      room.hostPeerId = remoteRoom.hostPeerId || room.hostPeerId;
      room.password = String(remoteRoom.password || '');
      room.isPrivate = Boolean(remoteRoom.isPrivate);
      room.onlyHostControls = Boolean(remoteRoom.onlyHostControls);
      room.maxMembers = Number(remoteRoom.maxMembers) || 0;
      room.currentTrackHash = remoteRoom.currentTrackHash || null;
      room.isPlaying = Boolean(remoteRoom.isPlaying);
      room.position = Number(remoteRoom.position) || 0;
      room.updatedAt = localAnchoredUpdatedAt;
      room.revision = Math.max(localRev, remoteRev);
      if (remoteRoom.syncNonce && remoteRoom.syncNonce !== room.syncNonce) {
        room.syncNonce = Number(remoteRoom.syncNonce);
      }
      if (Array.isArray(remoteRoom.queue)) room.queue = remoteRoom.queue.slice(0, 50);
    }
    // Merge chat/system messages by id
    if (Array.isArray(remoteRoom.messages)) {
      const existingIds = new Set(room.messages.map((m) => m.id));
      let addedMsg = false;
      for (const rm of remoteRoom.messages) {
        if (rm?.id && !existingIds.has(rm.id)) {
          room.messages.push(rm);
          existingIds.add(rm.id);
          addedMsg = true;
        }
      }
      if (addedMsg) {
        room.messages.sort((a, b) => (a.ts || 0) - (b.ts || 0));
        if (room.messages.length > 60) room.messages = room.messages.slice(-60);
      }
    }
  }

  if (getRoomTotalMembers(room) === 0) {
    rooms.delete(code);
  } else {
    broadcastRoom(room);
  }
  broadcastRoomList();

  // Forward to any other connected cluster nodes (multi-node star relay)
  broadcastClusterPayload(
    { type: 'cluster_room_update', originNodeId, room: remoteRoom },
    excludeWs
  );
}

function handleClusterSocketMessage(ws, msg) {
  if (!msg || !msg.type) return;
  if (msg.type === 'cluster_hello') {
    ws.isCluster = true;
    ws.clusterNodeId = String(msg.nodeId || '');
    clusterSockets.add(ws);
    sendRoomsSnapshotToClusterSocket(ws);
    return;
  }
  if (msg.type === 'cluster_rooms_snapshot') {
    if (Array.isArray(msg.rooms)) {
      for (const r of msg.rooms) {
        applyClusterRoomUpdate(msg.originNodeId, r, ws);
      }
    }
    return;
  }
  if (msg.type === 'cluster_room_update') {
    applyClusterRoomUpdate(msg.originNodeId, msg.room, ws);
    return;
  }
  if (msg.type === 'cluster_room_reaction') {
    const room = rooms.get(normalizeRoomCode(msg.code));
    if (room && msg.reaction) {
      const payload = JSON.stringify(msg.reaction);
      for (const pid of room.members) {
        const p = peers.get(pid);
        if (p && p.ws.readyState === WebSocket.OPEN) p.ws.send(payload);
      }
      broadcastClusterPayload(msg, ws);
    }
    return;
  }
  if (msg.type === 'cluster_track_deleted') {
    const purged = purgeTrackLocally(msg.hash, msg.deletedAt || Date.now());
    if (purged) {
      console.log(`🗑️ [Cluster] Purged deleted track ${msg.hash} (propagated from cluster)`);
      pushAdminLog('warn', `Кластер удалил трек ${msg.hash.slice(0, 8)}`);
      broadcastSwarm();
      broadcastClusterPayload(msg, ws);
    }
    return;
  }
  if (msg.type === 'cluster_force_update') {
    pushAdminLog('info', 'Получена команда принудительного обновления кластера');
    if (typeof clusterManager !== 'undefined') {
      clusterManager.runSyncCycle().catch(() => {});
    }
    return;
  }
  if (msg.type === 'cluster_room_host_report_request') {
    const room = rooms.get(normalizeRoomCode(msg.code));
    if (room) {
      const host = peers.get(room.hostPeerId);
      if (host && host.ws.readyState === WebSocket.OPEN) {
        sendJson(host.ws, { type: 'room_host_report_request', code: room.code });
      } else {
        broadcastClusterPayload(msg, ws);
      }
    }
  }
}

function handleClusterSocketClose(ws) {
  clusterSockets.delete(ws);
  const deadNodeId = ws.clusterNodeId;
  if (!deadNodeId) return;
  let listChanged = false;
  for (const [code, room] of Array.from(rooms.entries())) {
    if (!room.remoteMembers) continue;
    let roomChanged = false;
    for (const [pid, rm] of Array.from(room.remoteMembers.entries())) {
      if (rm.nodeId === deadNodeId) {
        room.remoteMembers.delete(pid);
        roomChanged = true;
      }
    }
    if (roomChanged) {
      listChanged = true;
      if (getRoomTotalMembers(room) === 0) {
        rooms.delete(code);
      } else {
        broadcastRoom(room);
      }
    }
  }
  if (listChanged) broadcastRoomList();
}

function broadcastRoom(room) {
  const payload = JSON.stringify({ type: 'room_state', room: serializeRoom(room) });
  for (const pid of room.members) {
    const p = peers.get(pid);
    if (p && p.ws.readyState === WebSocket.OPEN) p.ws.send(payload);
  }
}

function broadcastRoomList() {
  const list = [];
  for (const room of rooms.values()) {
    const total = getRoomTotalMembers(room);
    if (total > 0 && !room.isPrivate) {
      list.push({
        code: room.code,
        name: room.name,
        membersCount: total,
        maxMembers: Number(room.maxMembers) || 0,
        hasPassword: Boolean(room.password),
        onlyHostControls: Boolean(room.onlyHostControls),
        currentTrackHash: room.currentTrackHash,
        isPlaying: room.isPlaying,
      });
    }
  }
  const payload = JSON.stringify({ type: 'rooms_list', rooms: list });
  for (const peer of peers.values()) {
    if (peer.ws.readyState === WebSocket.OPEN) peer.ws.send(payload);
  }
}

function leaveCurrentRoom(peer) {
  if (!peer.roomCode) return;
  const room = rooms.get(peer.roomCode);
  peer.roomCode = null;
  if (!room) return;
  room.members.delete(peer.peerId);
  if (getRoomTotalMembers(room) === 0) {
    rooms.delete(room.code);
  } else {
    if (room.hostPeerId === peer.peerId) {
      const nextLocal = Array.from(room.members)[0];
      const nextRemote = room.remoteMembers ? Array.from(room.remoteMembers.keys())[0] : null;
      room.hostPeerId = nextLocal || nextRemote || room.hostPeerId;
    }
    broadcastRoom(room);
  }
  publishRoomToCluster(room);
  broadcastRoomList();
}

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function normalizeRoomCode(raw) {
  const cyrMap = {
    А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', Х: 'X',
  };
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[АВЕКМНОРСТХ]/g, (ch) => cyrMap[ch] || ch)
    .replace(/[^A-Z0-9]/g, '');
}

// ==================== AUTH API ====================

app.get('/api/auth/config', (_req, res) => {
  res.json({
    registrationMode: adminConfig.registrationMode || 'open',
  });
});

app.post('/api/auth/register', (req, res) => {
  const { username, password, displayName, inviteCode } = req.body || {};
  const regMode = adminConfig.registrationMode || 'open';
  if (regMode === 'closed') {
    return res.status(403).json({ error: 'Регистрация новых аккаунтов временно закрыта администратором' });
  }
  let matchedInvite = null;
  if (regMode === 'invite') {
    const cleanCode = String(inviteCode || '').trim().toUpperCase();
    matchedInvite = (adminConfig.invites || []).find(
      (inv) => inv && inv.code === cleanCode && (inv.maxUses <= 0 || inv.usedCount < inv.maxUses)
    );
    if (!matchedInvite) {
      return res.status(403).json({ error: 'Для регистрации нужен действующий инвайт-код от администратора' });
    }
  }
  const cleanUser = String(username || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/g, '');
  const cleanPass = String(password || '');
  const cleanDisplay = String(displayName || username || '').trim().slice(0, 48);

  if (cleanUser.length < 3 || cleanUser.length > 28) {
    return res.status(400).json({ error: 'Логин должен быть от 3 до 28 символов (латиница, цифры, _ . -)' });
  }
  if (cleanPass.length < 4) {
    return res.status(400).json({ error: 'Пароль должен быть не короче 4 символов' });
  }
  if (users.some((u) => u.username === cleanUser)) {
    return res.status(409).json({ error: 'Такой логин уже занят — выбери другой' });
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = hashPassword(cleanPass, salt);
  const user = {
    id: `usr-${crypto.randomBytes(6).toString('hex')}`,
    username: cleanUser,
    displayName: cleanDisplay || cleanUser,
    bio: '',
    avatarDataUrl: undefined,
    salt,
    passwordHash,
    createdAt: Date.now(),
  };
  users.push(user);
  saveJson(FILES.users, users);
  if (matchedInvite) {
    matchedInvite.usedCount = (matchedInvite.usedCount || 0) + 1;
    saveJson(FILES.adminConfig, adminConfig);
  }
  pushAdminLog('info', `Новый пользователь @${user.username} (${user.displayName})`);

  const token = createSessionRecord(user.id, detectSessionDeviceFromReq(req));
  if (typeof clusterManager !== 'undefined') clusterManager.scheduleSync(300);

  res.status(201).json({ token, user: publicUser(user) });
});

app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body || {};
  const cleanUser = String(username || '').trim().toLowerCase();
  const cleanPass = String(password || '');
  let user = users.find((u) => u.username === cleanUser);
  // If this PC just booted and hasn't pulled accounts from the main server yet, sync core DB right now (~150ms)!
  if (!user && typeof clusterManager !== 'undefined' && typeof clusterManager.syncCoreNow === 'function') {
    try {
      await clusterManager.syncCoreNow();
      user = users.find((u) => u.username === cleanUser);
    } catch {
      // ignore
    }
  }
  const passOk =
    user &&
    (verifyPassword(cleanPass, user.salt, user.passwordHash) ||
      (cleanPass.trim() !== cleanPass && verifyPassword(cleanPass.trim(), user.salt, user.passwordHash)));
  if (!user || !passOk) {
    return res.status(401).json({ error: 'Неверный логин или пароль' });
  }
  if (user.isBanned && !isAdminUser(user)) {
    return res.status(403).json({ error: 'Этот аккаунт заблокирован администратором' });
  }

  const token = createSessionRecord(user.id, detectSessionDeviceFromReq(req));

  res.json({ token, user: publicUser(user) });
});

// 4-digit Quick Login for Yandex TV / Android TV (approve from logged-in PC or Phone!)
const tvLoginCodes = new Map(); // code -> { createdAt, approvedToken?, approvedUser? }

app.post('/api/auth/tv-code', (_req, res) => {
  const now = Date.now();
  for (const [k, v] of tvLoginCodes.entries()) {
    if (now - v.createdAt > 5 * 60 * 1000) tvLoginCodes.delete(k);
  }
  let code = '';
  for (let i = 0; i < 4; i++) code += Math.floor(Math.random() * 10);
  tvLoginCodes.set(code, { createdAt: now });
  res.json({ code, expiresInSec: 300 });
});

app.get('/api/auth/tv-code/:code', (req, res) => {
  const code = String(req.params.code || '').replace(/\D/g, '');
  const entry = tvLoginCodes.get(code);
  if (!entry || Date.now() - entry.createdAt > 5 * 60 * 1000) {
    tvLoginCodes.delete(code);
    return res.status(404).json({ error: 'Код истёк' });
  }
  if (entry.approvedToken && entry.approvedUser) {
    tvLoginCodes.delete(code);
    return res.json({ approved: true, token: entry.approvedToken, user: entry.approvedUser });
  }
  res.json({ approved: false });
});

app.post('/api/auth/tv-code/approve', (req, res) => {
  const auth = getAuthUserFromReq(req);
  if (!auth) return res.status(401).json({ error: 'Сначала войди в аккаунт на этом устройстве' });
  const code = String(req.body?.code || '').replace(/\D/g, '');
  const entry = tvLoginCodes.get(code);
  if (!entry || Date.now() - entry.createdAt > 5 * 60 * 1000) {
    return res.status(404).json({ error: 'Код не найден или устарел — проверь цифры на экране ТВ' });
  }
  const newToken = createSessionRecord(auth.user.id, {
    deviceName: 'Яндекс ТВ / Android TV',
    deviceType: 'tv',
    ip: String(req.socket?.remoteAddress || '').replace(/^::ffff:/, ''),
  });
  entry.approvedToken = newToken;
  entry.approvedUser = publicUser(auth.user);
  res.json({ ok: true });
});

app.get('/api/auth/sessions', (req, res) => {
  const auth = getAuthUserFromReq(req);
  if (!auth) return res.status(401).json({ error: 'Не авторизован' });

  const onlineTokens = new Set();
  for (const p of peers.values()) {
    if (p.authToken) onlineTokens.add(p.authToken);
  }

  const list = [];
  let dirty = false;
  for (const [tok, sess] of Object.entries(sessions)) {
    if (!sess || sess.userId !== auth.user.id) continue;
    if (!sess.id) {
      sess.id = `ses-${crypto.randomBytes(5).toString('hex')}`;
      dirty = true;
    }
    list.push({
      id: sess.id,
      deviceName: sess.deviceName || 'Устройство',
      deviceType: sess.deviceType || 'desktop',
      ip: sess.ip || '',
      createdAt: sess.createdAt || Date.now(),
      lastSeenAt: sess.lastSeenAt || sess.createdAt || Date.now(),
      isCurrent: tok === auth.token,
      isOnline: tok === auth.token || onlineTokens.has(tok),
    });
  }
  if (dirty) saveJson(FILES.sessions, sessions);

  list.sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent) || Number(b.isOnline) - Number(a.isOnline) || b.lastSeenAt - a.lastSeenAt);
  res.json({ sessions: list });
});

app.delete('/api/auth/sessions/:sessionId', (req, res) => {
  const auth = getAuthUserFromReq(req);
  if (!auth) return res.status(401).json({ error: 'Не авторизован' });
  const targetId = String(req.params.sessionId || '');
  let revokedToken = null;
  for (const [tok, sess] of Object.entries(sessions)) {
    if (sess && sess.userId === auth.user.id && sess.id === targetId) {
      revokedToken = tok;
      break;
    }
  }
  if (!revokedToken) return res.status(404).json({ error: 'Сеанс не найден' });
  delete sessions[revokedToken];
  saveJson(FILES.sessions, sessions);
  kickTokenPeers(revokedToken, 'Устройство отключено владельцем аккаунта');
  broadcastAccountDevices(`user:${auth.user.id}`);
  res.json({ ok: true });
});

app.delete('/api/auth/sessions', (req, res) => {
  const auth = getAuthUserFromReq(req);
  if (!auth) return res.status(401).json({ error: 'Не авторизован' });
  let count = 0;
  for (const [tok, sess] of Object.entries(sessions)) {
    if (sess && sess.userId === auth.user.id && tok !== auth.token) {
      delete sessions[tok];
      kickTokenPeers(tok, 'Все остальные сеансы завершены владельцем аккаунта');
      count++;
    }
  }
  if (count > 0) {
    saveJson(FILES.sessions, sessions);
    broadcastAccountDevices(`user:${auth.user.id}`);
  }
  res.json({ ok: true, revokedCount: count });
});

app.get('/api/auth/me', (req, res) => {
  const auth = getAuthUserFromReq(req);
  if (!auth) return res.status(401).json({ error: 'Не авторизован' });
  res.json({ user: publicUser(auth.user) });
});

app.patch('/api/auth/profile', (req, res) => {
  const auth = getAuthUserFromReq(req);
  if (!auth) return res.status(401).json({ error: 'Не авторизован' });
  const { displayName, bio, avatarDataUrl, newPassword } = req.body || {};
  const user = auth.user;

  if (typeof displayName === 'string' && displayName.trim()) {
    user.displayName = displayName.trim().slice(0, 48);
  }
  if (typeof bio === 'string') {
    user.bio = bio.trim().slice(0, 240);
  }
  if (typeof avatarDataUrl === 'string') {
    const savedAv = avatarDataUrl.startsWith('data:image/')
      ? persistDataUrlToMedia(avatarDataUrl)?.mediaUrl
      : avatarDataUrl.startsWith('/api/media/')
        ? avatarDataUrl
        : undefined;
    user.avatarDataUrl = savedAv;
    if (savedAv) saveCoversStore();
  }
  if (typeof newPassword === 'string' && newPassword.length >= 4) {
    const salt = crypto.randomBytes(16).toString('hex');
    user.salt = salt;
    user.passwordHash = hashPassword(newPassword, salt);
  }
  saveJson(FILES.users, users);
  if (typeof clusterManager !== 'undefined') clusterManager.scheduleSync(500);
  res.json({ user: publicUser(user) });
});

app.post('/api/auth/logout', (req, res) => {
  const auth = getAuthUserFromReq(req);
  if (auth) {
    delete sessions[auth.token];
    saveJson(FILES.sessions, sessions);
  }
  res.json({ ok: true });
});

// ==================== REST API ====================

app.get('/api/network', (_req, res) => {
  res.json({
    port: PORT,
    ips: getLocalIPs(),
    onlinePeers: peers.size,
    tracksCount: swarmTracks.size,
  });
});

// Loopback-only: lets the Windows installer detect that it runs ON the host PC and point shortcuts to this project folder
app.get('/api/host-info', (req, res) => {
  const ra = String(req.socket.remoteAddress || '');
  if (!/^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(ra)) return res.status(403).json({ error: 'forbidden' });
  res.json({ rootDir: ROOT_DIR, ips: getLocalIPs(), tracksCount: swarmTracks.size });
});

app.get('/api/cluster/authkey', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const saved = loadJson(FILES.tailscaleKey, { authKey: '' });
  const key = String(saved?.authKey || '').trim();
  res.json({
    hasKey: Boolean(key),
    masked: key ? `${key.slice(0, 14)}••••${key.slice(-4)}` : '',
  });
});

app.post('/api/cluster/authkey', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const authKey = String(req.body?.authKey || '').trim();
  saveJson(FILES.tailscaleKey, { authKey });
  res.json({ ok: true, hasKey: Boolean(authKey) });
});

// ==================== PUBLIC USER PROFILES API ====================

function getOnlineUserStatusMap() {
  const map = new Map(); // userId -> { isOnline: true, nowPlaying?: string }
  for (const p of peers.values()) {
    if (p?.accountKey && String(p.accountKey).startsWith('user:')) {
      const uid = String(p.accountKey).slice(5);
      const existing = map.get(uid) || { isOnline: true, nowPlaying: null };
      if (p.playbackState?.isPlaying && p.playbackState?.trackTitle) {
        existing.nowPlaying = p.playbackState.trackArtist
          ? `${p.playbackState.trackArtist} — ${p.playbackState.trackTitle}`
          : p.playbackState.trackTitle;
      }
      map.set(uid, existing);
    }
  }
  return map;
}

// ── Synced Lyrics Proxy & Disk Cache (LRCLIB open API) ─────────────────────
const LYRICS_CACHE_FILE = path.join(DATA_DIR, 'lyrics_cache.json');
let lyricsCache = {};
try {
  if (fs.existsSync(LYRICS_CACHE_FILE)) {
    lyricsCache = JSON.parse(fs.readFileSync(LYRICS_CACHE_FILE, 'utf8')) || {};
  }
} catch {
  lyricsCache = {};
}

function saveLyricsCache() {
  saveJson(LYRICS_CACHE_FILE, lyricsCache);
}

function parseLrc(lrcText) {
  if (!lrcText || typeof lrcText !== 'string') return [];
  const lines = [];
  let offsetSec = 0;
  for (const raw of lrcText.split(/\r?\n/)) {
    const offMatch = raw.match(/^\s*\[offset:\s*([+-]?\d+)\s*\]/i);
    if (offMatch) {
      offsetSec = (parseInt(offMatch[1], 10) || 0) / 1000;
      continue;
    }
    // Support multi-timestamp LRC lines like "[00:45.10][01:32.40]Chorus"
    const tagRegex = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
    const timestamps = [];
    let m;
    while ((m = tagRegex.exec(raw)) !== null) {
      const min = parseInt(m[1], 10) || 0;
      const sec = parseInt(m[2], 10) || 0;
      const msStr = (m[3] || '0').padEnd(3, '0').slice(0, 3);
      const ms = parseInt(msStr, 10) || 0;
      timestamps.push(Math.max(0, min * 60 + sec + ms / 1000 - offsetSec));
    }
    if (timestamps.length === 0) continue;
    const text = raw.replace(tagRegex, '').trim();
    if (!text) continue;
    for (const time of timestamps) {
      lines.push({ time, text });
    }
  }
  return lines.sort((a, b) => a.time - b.time);
}

app.get('/api/lyrics', async (req, res) => {
  const artist = String(req.query.artist || '').trim();
  const title = String(req.query.title || '').trim();
  const duration = Math.round(Number(req.query.duration) || 0);
  if (!title) return res.json({ synced: [], plain: null });

  const cleanTitle = title.replace(/\s*[\(\[].*?[\)\]]\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const durBucket = duration > 0 ? Math.round(duration / 3) * 3 : 0;
  const cacheKey = `v2::${artist.toLowerCase()}::${cleanTitle.toLowerCase()}::${durBucket}`;
  if (lyricsCache[cacheKey]) {
    return res.json(lyricsCache[cacheKey]);
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    let data = null;

    // 1. Exact match via LRCLIB WITH duration so we get the exact album/single timing!
    const durParam = duration > 0 ? `&duration=${duration}` : '';
    const u1 = `https://lrclib.net/api/get?artist_name=${encodeURIComponent(artist)}&track_name=${encodeURIComponent(cleanTitle)}${durParam}`;
    const r1 = await fetch(u1, { signal: controller.signal, headers: { 'User-Agent': 'SeedWave/2.0' } }).catch(() => null);
    if (r1 && r1.ok) {
      const exact = await r1.json().catch(() => null);
      if (exact && (exact.syncedLyrics || exact.plainLyrics)) {
        const diff = duration > 0 && exact.duration ? Math.abs(exact.duration - duration) : 0;
        if (diff <= 8 || !duration) data = exact;
      }
    }

    // 2. Fallback fuzzy search — pick the synced version with the CLOSEST duration!
    if (!data || !data.syncedLyrics) {
      const q = `${artist} ${cleanTitle}`.trim();
      const u2 = `https://lrclib.net/api/search?q=${encodeURIComponent(q)}`;
      const r2 = await fetch(u2, { signal: controller.signal, headers: { 'User-Agent': 'SeedWave/2.0' } }).catch(() => null);
      if (r2 && r2.ok) {
        const arr = await r2.json().catch(() => []);
        if (Array.isArray(arr) && arr.length > 0) {
          const withSynced = arr.filter((x) => x && x.syncedLyrics);
          if (withSynced.length > 0) {
            if (duration > 0) {
              withSynced.sort(
                (a, b) => Math.abs((a.duration || 0) - duration) - Math.abs((b.duration || 0) - duration)
              );
            }
            data = withSynced[0];
          } else if (!data) {
            data = arr.find((x) => x && x.plainLyrics) || null;
          }
        }
      }
    }
    clearTimeout(timer);

    const result = {
      synced: data?.syncedLyrics ? parseLrc(data.syncedLyrics) : [],
      plain: data?.plainLyrics ? String(data.plainLyrics).trim() : null,
      matchedDuration: data?.duration || null,
    };

    if (result.synced.length > 0 || result.plain) {
      lyricsCache[cacheKey] = result;
      saveLyricsCache();
    }
    return res.json(result);
  } catch {
    return res.json({ synced: [], plain: null });
  }
});

app.get('/api/users', (_req, res) => {
  const onlineMap = getOnlineUserStatusMap();
  const list = users
    .filter((u) => !u.isBanned)
    .map((u) => {
      const space = `user:${u.id}`;
      const favs = favoritesBySpace[space] || [];
      const userPls = playlists.filter((p) => p.space === space);
      const online = onlineMap.get(u.id);
      return {
        ...publicUser(u),
        favoritesCount: favs.length,
        playlistsCount: userPls.length,
        isOnline: Boolean(online?.isOnline),
        nowPlaying: online?.nowPlaying || null,
      };
    })
    .sort((a, b) => {
      if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
      return b.favoritesCount - a.favoritesCount;
    });
  res.json({ users: list });
});

app.get('/api/users/:id/profile', (req, res) => {
  const raw = String(req.params.id || '').trim();
  const target = users.find(
    (u) => !u.isBanned && (u.id === raw || u.username.toLowerCase() === raw.toLowerCase())
  );
  if (!target) {
    return res.status(404).json({ error: 'Пользователь не найден' });
  }
  const space = `user:${target.id}`;
  const favs = favoritesBySpace[space] || [];
  const userPls = playlists.filter((p) => p.space === space);
  const online = getOnlineUserStatusMap().get(target.id);
  res.json({
    user: {
      ...publicUser(target),
      isOnline: Boolean(online?.isOnline),
      nowPlaying: online?.nowPlaying || null,
    },
    favorites: favs,
    playlists: userPls,
  });
});

// ==================== ADMIN PANEL API (injAst) ====================

app.get('/api/admin/overview', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const sessionCounts = {};
  for (const sess of Object.values(sessions)) {
    if (sess?.userId) sessionCounts[sess.userId] = (sessionCounts[sess.userId] || 0) + 1;
  }
  let totalLibraryBytes = 0;
  const uploadsByUser = {};
  const trackUploaders = {};
  const dupByTitle = new Map();
  for (const [hash, t] of Object.entries(libraryTracks)) {
    totalLibraryBytes += Number(t?.size) || 0;
    if (t?.uploadedBy) {
      uploadsByUser[t.uploadedBy] = (uploadsByUser[t.uploadedBy] || 0) + 1;
      trackUploaders[hash] = {
        uploadedBy: t.uploadedBy,
        uploadedByName: t.uploadedByName || t.uploadedBy,
      };
    }
    const normKey = `${String(t?.artist || '').trim().toLowerCase()}|${String(t?.title || '').trim().toLowerCase()}`;
    if (normKey !== '|') {
      const arr = dupByTitle.get(normKey) || [];
      arr.push({
        hash,
        title: t.title,
        artist: t.artist,
        size: Number(t.size) || 0,
        duration: Number(t.duration) || 0,
        uploadedByName: t.uploadedByName || null,
      });
      dupByTitle.set(normKey, arr);
    }
  }

  const duplicates = [];
  for (const [key, items] of dupByTitle.entries()) {
    if (items.length > 1) {
      duplicates.push({ key, items });
    }
  }

  const referencedCoverHashes = new Set(Object.values(trackCoverRefs));
  let orphanCoversCount = 0;
  for (const ch of Object.keys(coverFiles)) {
    if (!referencedCoverHashes.has(ch)) orphanCoversCount++;
  }

  const artistTrackCounts = {};
  for (const t of Object.values(libraryTracks)) {
    if (t?.artistId) {
      artistTrackCounts[t.artistId] = (artistTrackCounts[t.artistId] || 0) + 1;
    } else if (t?.artist) {
      const found = artists.find((a) => a.name.trim().toLowerCase() === String(t.artist).trim().toLowerCase());
      if (found) artistTrackCounts[found.id] = (artistTrackCounts[found.id] || 0) + 1;
    }
  }

  const activeRooms = [];
  for (const r of rooms.values()) {
    activeRooms.push({
      code: r.code,
      name: r.name,
      membersCount: getRoomTotalMembers(r),
      hasPassword: Boolean(r.password),
      isPrivate: Boolean(r.isPrivate),
      isPlaying: Boolean(r.isPlaying),
    });
  }
  res.json({
    stats: {
      usersCount: users.length,
      tracksCount: Object.keys(libraryTracks).length,
      totalLibraryBytes,
      onlinePeers: peers.size,
      activeRoomsCount: activeRooms.length,
      onlineClusterNodes: 1 + clusterManager.getOnlinePeerUrls().length,
      artistsCount: artists.length,
      coversCount: Object.keys(coverFiles).length,
      orphanCoversCount,
    },
    users: users.map((u) => ({
      ...publicUser(u),
      sessionsCount: sessionCounts[u.id] || 0,
      uploadsCount: uploadsByUser[u.id] || 0,
    })),
    rooms: activeRooms,
    artists: artists.map((a) => ({
      id: a.id,
      name: a.name,
      vibe: a.vibe,
      tracksCount: artistTrackCounts[a.id] || 0,
    })),
    duplicates,
    config: {
      registrationMode: adminConfig.registrationMode || 'open',
      invites: adminConfig.invites || [],
    },
    logs: adminLogs.slice(0, 80),
    trackUploaders,
  });
});

app.post('/api/admin/users/:userId/reset-password', (req, res) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const target = users.find((u) => u.id === req.params.userId);
  if (!target) return res.status(404).json({ error: 'Пользователь не найден' });
  const newPass = String(req.body?.password || '').trim();
  if (newPass.length < 4) {
    return res.status(400).json({ error: 'Новый пароль должен быть не короче 4 символов' });
  }
  const salt = crypto.randomBytes(16).toString('hex');
  target.salt = salt;
  target.passwordHash = hashPassword(newPass, salt);
  saveJson(FILES.users, users);

  for (const [tok, sess] of Object.entries(sessions)) {
    if (sess && sess.userId === target.id && tok !== admin.token) {
      delete sessions[tok];
      kickTokenPeers(tok, 'Администратор сбросил пароль вашего аккаунта — войдите с новым паролем');
    }
  }
  saveJson(FILES.sessions, sessions);
  pushAdminLog('warn', `Админ ${admin.user.username} сбросил пароль для @${target.username}`);
  clusterManager.scheduleSync(400);
  res.json({ ok: true });
});

app.post('/api/admin/users/:userId/role', (req, res) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const target = users.find((u) => u.id === req.params.userId);
  if (!target) return res.status(404).json({ error: 'Пользователь не найден' });
  if (isSuperAdminUser(target)) {
    return res.status(400).json({ error: 'Нельзя снять права с главного администратора' });
  }
  const nextAdmin = !isAdminUser(target);
  target.role = nextAdmin ? 'admin' : 'user';
  saveJson(FILES.users, users);
  pushAdminLog('warn', `Админ ${admin.user.username} ${nextAdmin ? 'выдал права админа' : 'снял права админа у'} @${target.username}`);
  clusterManager.scheduleSync(400);
  res.json({ ok: true, user: publicUser(target) });
});

app.post('/api/admin/users/:userId/permissions', (req, res) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const target = users.find((u) => u.id === req.params.userId);
  if (!target) return res.status(404).json({ error: 'Пользователь не найден' });
  if (isAdminUser(target)) {
    return res.status(400).json({ error: 'Нельзя ограничивать права администратора' });
  }
  if (typeof req.body?.canUpload === 'boolean') target.canUpload = req.body.canUpload;
  if (typeof req.body?.chatMuted === 'boolean') target.chatMuted = req.body.chatMuted;
  saveJson(FILES.users, users);
  pushAdminLog(
    'warn',
    `Права @${target.username}: загрузка=${target.canUpload !== false ? 'да' : 'нет'}, мут чата=${target.chatMuted ? 'да' : 'нет'}`
  );
  clusterManager.scheduleSync(400);
  res.json({ ok: true, user: publicUser(target) });
});

app.delete('/api/admin/users/:userId/tracks', (req, res) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const targetId = String(req.params.userId || '');
  const toPurge = Object.entries(libraryTracks)
    .filter(([, meta]) => meta?.uploadedBy === targetId)
    .map(([h]) => h);
  const deletedAt = Date.now();
  for (const hash of toPurge) {
    purgeTrackLocally(hash, deletedAt);
    broadcastClusterPayload({
      type: 'cluster_track_deleted',
      hash,
      deletedAt,
      originNodeId: clusterManager.nodeId,
    });
  }
  if (toPurge.length > 0) {
    broadcastSwarm();
    clusterManager.scheduleSync(200);
    pushAdminLog('warn', `Админ ${admin.user.username} удалил все треки (${toPurge.length}) пользователя ${targetId}`);
  }
  res.json({ ok: true, deletedCount: toPurge.length });
});

app.patch('/api/admin/tracks/:hash', express.json({ limit: '6mb' }), (req, res) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const hash = safeTrackHash(req.params.hash);
  const meta = libraryTracks[hash];
  if (!hash || !meta) return res.status(404).json({ error: 'Трек не найден' });

  const { title, artist, vibe, artistId, coverDataUrl } = req.body || {};
  if (typeof title === 'string' && title.trim()) meta.title = cleanLabel(title.trim()).slice(0, 120);
  if (typeof artist === 'string' && artist.trim()) meta.artist = cleanLabel(artist.trim()).slice(0, 120);
  if (typeof vibe === 'string' && ['night', 'focus', 'chill', 'energy', 'rain'].includes(vibe)) {
    meta.vibe = vibe;
  }
  if (typeof artistId === 'string') {
    meta.artistId = artistId.trim() || undefined;
  }
  if (typeof coverDataUrl === 'string' && coverDataUrl.startsWith('data:image/')) {
    const saved = persistDataUrlToMedia(coverDataUrl);
    if (saved) {
      trackCoverRefs[hash] = saved.coverHash;
      meta.hasCover = true;
      meta.coverHash = saved.coverHash;
      saveCoversStore();
    }
  }

  libraryTracks[hash] = meta;
  saveJson(FILES.library, libraryTracks);

  trackBindings[hash] = {
    artistId: meta.artistId || undefined,
    artist: meta.artist,
    title: meta.title,
  };
  saveJson(FILES.trackBindings, trackBindings);

  const entry = swarmTracks.get(hash);
  if (entry) {
    entry.meta = { ...entry.meta, ...meta };
  }
  broadcastSwarm();
  pushAdminLog('info', `Админ отредактировал трек «${meta.artist} — ${meta.title}»`);
  clusterManager.scheduleSync(300);
  res.json({ ok: true, track: meta });
});

app.post('/api/admin/artists/merge', (req, res) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const sourceId = String(req.body?.sourceId || '');
  const targetId = String(req.body?.targetId || '');
  if (!sourceId || !targetId || sourceId === targetId) {
    return res.status(400).json({ error: 'Выберите двух разных авторов для объединения' });
  }
  const source = artists.find((a) => a.id === sourceId);
  const target = artists.find((a) => a.id === targetId);
  if (!source || !target) {
    return res.status(404).json({ error: 'Автор не найден' });
  }

  let updatedTracks = 0;
  for (const [hash, meta] of Object.entries(libraryTracks)) {
    const matchesById = meta.artistId === source.id;
    const matchesByName = String(meta.artist || '').trim().toLowerCase() === source.name.trim().toLowerCase();
    if (matchesById || matchesByName) {
      meta.artistId = target.id;
      meta.artist = target.name;
      trackBindings[hash] = { artistId: target.id, artist: target.name, title: meta.title };
      const sw = swarmTracks.get(hash);
      if (sw) {
        sw.meta.artistId = target.id;
        sw.meta.artist = target.name;
      }
      updatedTracks++;
    }
  }
  artists = artists.filter((a) => a.id !== source.id);
  saveJson(FILES.artists, artists);
  saveJson(FILES.library, libraryTracks);
  saveJson(FILES.trackBindings, trackBindings);
  broadcastArtists();
  broadcastSwarm();
  pushAdminLog('info', `Объединены авторы: «${source.name}» → «${target.name}» (${updatedTracks} трек.)`);
  clusterManager.scheduleSync(300);
  res.json({ ok: true, updatedTracks });
});

app.delete('/api/admin/artists/:id', (req, res) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const target = artists.find((a) => a.id === req.params.id);
  if (!target) return res.status(404).json({ error: 'Автор не найден' });
  artists = artists.filter((a) => a.id !== target.id);
  saveJson(FILES.artists, artists);
  broadcastArtists();
  pushAdminLog('warn', `Админ удалил автора «${target.name}»`);
  clusterManager.scheduleSync(300);
  res.json({ ok: true });
});

app.post('/api/admin/config', (req, res) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const mode = String(req.body?.registrationMode || '').trim();
  if (!['open', 'invite', 'closed'].includes(mode)) {
    return res.status(400).json({ error: 'Некорректный режим регистрации' });
  }
  adminConfig.registrationMode = mode;
  saveJson(FILES.adminConfig, adminConfig);
  pushAdminLog('info', `Режим регистрации изменён на «${mode}»`);
  res.json({ ok: true, config: adminConfig });
});

app.post('/api/admin/invites', (req, res) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const maxUses = Math.max(0, Math.min(1000, Number(req.body?.maxUses ?? 1) || 0));
  const note = String(req.body?.note || '').trim().slice(0, 60);
  const code = `SW-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const invite = {
    code,
    note,
    maxUses,
    usedCount: 0,
    createdAt: Date.now(),
    createdBy: admin.user.username,
  };
  adminConfig.invites.unshift(invite);
  if (adminConfig.invites.length > 50) adminConfig.invites.length = 50;
  saveJson(FILES.adminConfig, adminConfig);
  pushAdminLog('info', `Создан инвайт-код ${code} (лимит: ${maxUses || '∞'})`);
  res.json({ ok: true, invite, invites: adminConfig.invites });
});

app.delete('/api/admin/invites/:code', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const code = String(req.params.code || '').trim().toUpperCase();
  adminConfig.invites = (adminConfig.invites || []).filter((i) => i.code !== code);
  saveJson(FILES.adminConfig, adminConfig);
  res.json({ ok: true, invites: adminConfig.invites });
});

app.post('/api/admin/cluster/force-update', (req, res) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  broadcastClusterPayload({
    type: 'cluster_force_update',
    originNodeId: clusterManager.nodeId,
    ts: Date.now(),
  });
  clusterManager.runSyncCycle().catch(() => {});
  pushAdminLog('info', `Админ ${admin.user.username} запустил принудительное обновление узлов кластера`);
  res.json({ ok: true, notifiedNodes: clusterSockets.size });
});

app.post('/api/admin/cleanup', (req, res) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;

  let removedOrphanCovers = 0;
  let removedOrphanFiles = 0;
  let removedBrokenTracks = 0;

  // 1. Clean library entries whose audio file is missing on disk
  for (const hash of Object.keys(libraryTracks)) {
    const fp = getLibraryFilePath(hash);
    if (!fp || !fs.existsSync(fp)) {
      delete libraryTracks[hash];
      swarmTracks.delete(hash);
      removedBrokenTracks++;
    }
  }
  if (removedBrokenTracks > 0) saveJson(FILES.library, libraryTracks);

  // 2. Clean orphan .bin files on disk not listed in libraryTracks
  try {
    const filesOnDisk = fs.readdirSync(LIBRARY_FILES_DIR);
    for (const fn of filesOnDisk) {
      if (!fn.endsWith('.bin')) continue;
      const hash = fn.slice(0, -4);
      if (!libraryTracks[hash]) {
        try {
          fs.unlinkSync(path.join(LIBRARY_FILES_DIR, fn));
          removedOrphanFiles++;
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }

  // 3. Clean orphan covers not referenced by any existing track
  for (const tHash of Object.keys(trackCoverRefs)) {
    if (!libraryTracks[tHash] && !swarmTracks.has(tHash)) {
      delete trackCoverRefs[tHash];
    }
  }
  const activeCoverHashes = new Set(Object.values(trackCoverRefs));
  for (const a of artists) {
    if (typeof a?.avatarDataUrl === 'string' && a.avatarDataUrl.startsWith('/api/media/')) {
      activeCoverHashes.add(a.avatarDataUrl.slice('/api/media/'.length).replace(/\.[^.]+$/, ''));
    }
    if (typeof a?.wavePhotoUrl === 'string' && a.wavePhotoUrl.startsWith('/api/media/')) {
      activeCoverHashes.add(a.wavePhotoUrl.slice('/api/media/'.length).replace(/\.[^.]+$/, ''));
    }
  }
  for (const p of playlists) {
    if (typeof p?.coverDataUrl === 'string' && p.coverDataUrl.startsWith('/api/media/')) {
      activeCoverHashes.add(p.coverDataUrl.slice('/api/media/'.length).replace(/\.[^.]+$/, ''));
    }
  }
  for (const u of users) {
    if (typeof u?.avatarDataUrl === 'string' && u.avatarDataUrl.startsWith('/api/media/')) {
      activeCoverHashes.add(u.avatarDataUrl.slice('/api/media/'.length).replace(/\.[^.]+$/, ''));
    }
  }
  for (const cHash of Object.keys(coverFiles)) {
    if (!activeCoverHashes.has(cHash)) {
      const fn = coverFiles[cHash];
      if (fn) {
        try { fs.unlinkSync(path.join(MEDIA_DIR, fn)); } catch {}
      }
      delete coverFiles[cHash];
      removedOrphanCovers++;
    }
  }
  if (removedOrphanCovers > 0) saveCoversStore();

  if (removedBrokenTracks > 0) broadcastSwarm();
  pushAdminLog(
    'info',
    `Очистка мусора: обложек=${removedOrphanCovers}, сирот-файлов=${removedOrphanFiles}, битых треков=${removedBrokenTracks}`
  );
  res.json({ ok: true, removedOrphanCovers, removedOrphanFiles, removedBrokenTracks });
});

app.post('/api/admin/deduplicate-tracks', (req, res) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;

  const normPart = (s) =>
    cleanLabel(String(s || ''))
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/['"`´’]/g, '')
      .replace(/[^a-zа-я0-9]+/gi, ' ')
      .trim();

  // Count how many users liked each hash so we prefer keeping liked copies
  const favCounts = new Map();
  for (const list of Object.values(favoritesBySpace)) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      const h = typeof item === 'string' ? item : item?.hash;
      if (h) favCounts.set(h, (favCounts.get(h) || 0) + 1);
    }
  }

  // Group all known library + swarm tracks by normalized (artist + title)
  const groups = new Map();
  const allHashes = new Set([...Object.keys(libraryTracks), ...swarmTracks.keys()]);
  for (const hash of allHashes) {
    const meta = libraryTracks[hash] || swarmTracks.get(hash)?.meta;
    if (!meta || isDemoTrackMeta(meta)) continue;
    const binding = trackBindings[hash];
    const artist = binding?.artist || meta.artist || '';
    const title = meta.title || '';
    const normT = normPart(title);
    if (!normT) continue;
    const key = `${normPart(artist)}::${normT}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ hash, meta, binding });
  }

  const remap = new Map(); // dupHash -> keepHash
  let removedCount = 0;
  let freedBytes = 0;
  let duplicateGroups = 0;

  for (const list of groups.values()) {
    if (list.length < 2) continue;
    duplicateGroups++;

    list.sort((a, b) => {
      const aFile = fs.existsSync(path.join(LIBRARY_FILES_DIR, `${a.hash}.bin`)) ? 1 : 0;
      const bFile = fs.existsSync(path.join(LIBRARY_FILES_DIR, `${b.hash}.bin`)) ? 1 : 0;
      if (bFile !== aFile) return bFile - aFile;

      const aCov = Boolean(trackCoverRefs[a.hash] || a.meta.coverHash || a.meta.hasCover) ? 1 : 0;
      const bCov = Boolean(trackCoverRefs[b.hash] || b.meta.coverHash || b.meta.hasCover) ? 1 : 0;
      if (bCov !== aCov) return bCov - aCov;

      const aArt = Boolean(a.binding?.artistId || a.meta.artistId) ? 1 : 0;
      const bArt = Boolean(b.binding?.artistId || b.meta.artistId) ? 1 : 0;
      if (bArt !== aArt) return bArt - aArt;

      const aFav = favCounts.get(a.hash) || 0;
      const bFav = favCounts.get(b.hash) || 0;
      if (bFav !== aFav) return bFav - aFav;

      return (b.meta.size || 0) - (a.meta.size || 0);
    });

    const keeper = list[0];
    for (let i = 1; i < list.length; i++) {
      const dup = list[i];
      remap.set(dup.hash, keeper.hash);

      // Copy cover ref to keeper if keeper lacked one
      if (!trackCoverRefs[keeper.hash] && trackCoverRefs[dup.hash]) {
        trackCoverRefs[keeper.hash] = trackCoverRefs[dup.hash];
        if (libraryTracks[keeper.hash]) {
          libraryTracks[keeper.hash].hasCover = true;
          libraryTracks[keeper.hash].coverHash = trackCoverRefs[dup.hash];
        }
      }

      const binPath = path.join(LIBRARY_FILES_DIR, `${dup.hash}.bin`);
      try {
        if (fs.existsSync(binPath)) {
          freedBytes += fs.statSync(binPath).size || 0;
          fs.unlinkSync(binPath);
        }
      } catch {}

      delete libraryTracks[dup.hash];
      swarmTracks.delete(dup.hash);
      delete trackCoverRefs[dup.hash];
      delete trackBindings[dup.hash];
      deletedTracks[dup.hash] = Date.now();
      removedCount++;
    }
  }

  if (removedCount > 0) {
    // Migrate favorites from removed duplicate hashes -> keeper hashes
    let favDirty = false;
    for (const [space, list] of Object.entries(favoritesBySpace)) {
      if (!Array.isArray(list)) continue;
      const seen = new Set();
      const next = [];
      let changed = false;
      for (const item of list) {
        const isStr = typeof item === 'string';
        const rawHash = isStr ? item : item?.hash;
        if (!rawHash) continue;
        const mapped = remap.get(rawHash) || rawHash;
        if (mapped !== rawHash) changed = true;
        if (seen.has(mapped)) {
          changed = true;
          continue;
        }
        seen.add(mapped);
        next.push(isStr ? mapped : { ...item, hash: mapped });
      }
      if (changed) {
        favoritesBySpace[space] = next;
        favDirty = true;
        broadcastSpaceFavorites(space);
      }
    }

    // Migrate playlists from removed duplicate hashes -> keeper hashes
    let plDirty = false;
    for (const pl of playlists) {
      if (!Array.isArray(pl.trackHashes)) continue;
      const seen = new Set();
      const next = [];
      let changed = false;
      for (const h of pl.trackHashes) {
        const mapped = remap.get(h) || h;
        if (mapped !== h) changed = true;
        if (seen.has(mapped)) {
          changed = true;
          continue;
        }
        seen.add(mapped);
        next.push(mapped);
      }
      if (changed) {
        pl.trackHashes = next;
        pl.updatedAt = Date.now();
        plDirty = true;
        if (pl.space) broadcastSpacePlaylists(pl.space);
      }
    }

    saveJson(FILES.library, libraryTracks, true);
    saveJson(FILES.trackBindings, trackBindings, true);
    saveJson(FILES.deletedTracks, deletedTracks, true);
    saveCoversStore();
    if (favDirty) saveJson(FILES.favorites, favoritesBySpace, true);
    if (plDirty) saveJson(FILES.playlists, playlists, true);
    broadcastSwarm();

    pushAdminLog(
      'warn',
      `Админ @${admin.user.username} удалил повторяющиеся треки: ${removedCount} шт. (${duplicateGroups} групп, освобождено ${Math.round(freedBytes / 1048576)} МБ)`
    );
  }

  res.json({
    ok: true,
    removedCount,
    duplicateGroups,
    freedBytes,
    remainingTracks: Object.keys(libraryTracks).length,
  });
});

app.get('/api/admin/backup', (req, res) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const dateStr = new Date().toISOString().slice(0, 10);
  const snapshot = {
    seedwaveBackupVersion: 1,
    exportedAt: Date.now(),
    exportedBy: admin.user.username,
    users,
    artists,
    playlists,
    favoritesBySpace,
    dislikesBySpace,
    coverFiles,
    trackCoverRefs,
    trackBindings,
    postcards,
    deletedTracks,
    adminConfig,
  };
  pushAdminLog('info', `Админ ${admin.user.username} скачал бэкап базы`);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="seedwave-backup-${dateStr}.json"`);
  res.send(JSON.stringify(snapshot, null, 2));
});

app.post('/api/admin/restore', express.json({ limit: '50mb' }), (req, res) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const data = req.body;
  if (!data || typeof data !== 'object' || !data.seedwaveBackupVersion) {
    return res.status(400).json({ error: 'Некорректный файл бэкапа SeedWave' });
  }
  if (Array.isArray(data.users)) {
    users = data.users;
    saveJson(FILES.users, users);
  }
  if (Array.isArray(data.artists)) {
    artists = data.artists;
    saveJson(FILES.artists, artists);
  }
  if (Array.isArray(data.playlists)) {
    playlists = data.playlists;
    saveJson(FILES.playlists, playlists);
  }
  if (data.favoritesBySpace && typeof data.favoritesBySpace === 'object') {
    favoritesBySpace = data.favoritesBySpace;
    saveJson(FILES.favorites, favoritesBySpace);
  }
  if (data.dislikesBySpace && typeof data.dislikesBySpace === 'object') {
    dislikesBySpace = data.dislikesBySpace;
    saveJson(FILES.dislikes, dislikesBySpace);
  }
  if (data.coverBlobs && typeof data.coverBlobs === 'object') {
    for (const [cHash, dataUrl] of Object.entries(data.coverBlobs)) {
      persistDataUrlToMedia(dataUrl, cHash);
    }
    if (data.trackCoverRefs && typeof data.trackCoverRefs === 'object') {
      trackCoverRefs = data.trackCoverRefs;
    }
    saveCoversStore();
  }
  if (data.trackBindings && typeof data.trackBindings === 'object') {
    trackBindings = data.trackBindings;
    saveJson(FILES.trackBindings, trackBindings);
  }
  if (Array.isArray(data.postcards)) {
    postcards = data.postcards;
    saveJson(FILES.postcards, postcards);
  }
  if (data.deletedTracks && typeof data.deletedTracks === 'object') {
    deletedTracks = data.deletedTracks;
    saveJson(FILES.deletedTracks, deletedTracks);
  }
  if (data.adminConfig && typeof data.adminConfig === 'object') {
    adminConfig = {
      registrationMode: data.adminConfig.registrationMode || 'open',
      invites: Array.isArray(data.adminConfig.invites) ? data.adminConfig.invites : [],
    };
    saveJson(FILES.adminConfig, adminConfig);
  }
  broadcastSwarm();
  broadcastArtists();
  clusterManager.scheduleSync(300);
  pushAdminLog('warn', `Админ ${admin.user.username} восстановил базу из бэкапа`);
  res.json({ ok: true });
});

app.post('/api/admin/users/:userId/kick', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const targetId = String(req.params.userId || '');
  let count = 0;
  for (const [tok, sess] of Object.entries(sessions)) {
    if (sess && sess.userId === targetId) {
      delete sessions[tok];
      kickTokenPeers(tok, 'Сеанс завершён администратором');
      count++;
    }
  }
  if (count > 0) saveJson(FILES.sessions, sessions);
  res.json({ ok: true, revokedCount: count });
});

app.post('/api/admin/users/:userId/ban', (req, res) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const target = users.find((u) => u.id === req.params.userId);
  if (!target) return res.status(404).json({ error: 'Пользователь не найден' });
  if (isAdminUser(target)) return res.status(400).json({ error: 'Нельзя заблокировать администратора' });

  target.isBanned = !Boolean(target.isBanned);
  saveJson(FILES.users, users);

  if (target.isBanned) {
    for (const [tok, sess] of Object.entries(sessions)) {
      if (sess && sess.userId === target.id) {
        delete sessions[tok];
        kickTokenPeers(tok, 'Ваш аккаунт заблокирован администратором');
      }
    }
    saveJson(FILES.sessions, sessions);
  }
  clusterManager.scheduleSync(400);
  res.json({ ok: true, user: publicUser(target) });
});

app.delete('/api/admin/users/:userId', (req, res) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const target = users.find((u) => u.id === req.params.userId);
  if (!target) return res.status(404).json({ error: 'Пользователь не найден' });
  if (isAdminUser(target)) return res.status(400).json({ error: 'Нельзя удалить администратора' });

  for (const [tok, sess] of Object.entries(sessions)) {
    if (sess && sess.userId === target.id) {
      delete sessions[tok];
      kickTokenPeers(tok, 'Ваш аккаунт удалён администратором');
    }
  }
  users = users.filter((u) => u.id !== target.id);
  saveJson(FILES.users, users);
  saveJson(FILES.sessions, sessions);
  clusterManager.scheduleSync(400);
  res.json({ ok: true });
});

app.delete('/api/admin/rooms/:code', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const code = normalizeRoomCode(req.params.code);
  const room = rooms.get(code);
  if (!room) return res.status(404).json({ error: 'Комната не найдена' });
  for (const pid of Array.from(room.members)) {
    const p = peers.get(pid);
    if (p) {
      p.roomCode = null;
      sendJson(p.ws, { type: 'room_left' });
      sendJson(p.ws, { type: 'admin_announcement', message: `Комната «${room.name}» закрыта администратором` });
    }
  }
  room.members.clear();
  if (room.remoteMembers) room.remoteMembers.clear();
  rooms.delete(code);
  publishRoomToCluster(room);
  broadcastRoomList();
  res.json({ ok: true });
});

app.post('/api/admin/broadcast', (req, res) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const message = String(req.body?.message || '').trim().slice(0, 240);
  if (!message) return res.status(400).json({ error: 'Введите текст объявления' });
  const payload = JSON.stringify({
    type: 'admin_announcement',
    message,
    from: admin.user.displayName || admin.user.username,
  });
  let delivered = 0;
  for (const p of peers.values()) {
    if (p.ws.readyState === WebSocket.OPEN) {
      p.ws.send(payload);
      delivered++;
    }
  }
  res.json({ ok: true, delivered });
});

app.get('/api/download/windows-installer', (_req, res) => {
  const guiSrcPath = path.join(ROOT_DIR, 'installer', 'setup-gui.ps1');
  const staticBatPath = path.join(ROOT_DIR, 'installer', 'SeedWave-Setup.bat');
  const savedKey = String(loadJson(FILES.tailscaleKey, { authKey: '' })?.authKey || '').trim();

  // Always build the installer on-the-fly from the latest setup-gui.ps1 (and bake the owner's private Tailscale key if saved)
  // (keeps public GitHub 100% clean and secret-free!)
  if (fs.existsSync(guiSrcPath)) {
    try {
      const safeKey = savedKey.replace(/"/g, '');
      const ps1 = fs
        .readFileSync(guiSrcPath, 'utf-8')
        .replace(/^\uFEFF/, '')
        .replace('$TailscaleAuthKeyDefault = ""', `$TailscaleAuthKeyDefault = "${safeKey}"`)
        .replace(/\r?\n/g, '\r\n');
      const utf16BomBuf = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(ps1, 'utf16le')]);
      const lines = utf16BomBuf.toString('base64').match(/.{1,120}/g) || [];
      const bat = [
        '@echo off',
        'setlocal',
        'title SeedWave Installer',
        'echo Opening SeedWave GUI Installer...',
        'set "BAT_FILE=%~f0"',
        'set "TMP_PS=%TEMP%\\SeedWave-Setup-GUI.ps1"',
        'powershell -NoProfile -ExecutionPolicy Bypass -Command "$raw = [IO.File]::ReadAllLines($env:BAT_FILE); $i = [Array]::IndexOf($raw, \'::PAYLOAD_START\'); $b64 = ($raw[($i+1)..($raw.Length-1)] -join \'\').Trim(); [IO.File]::WriteAllBytes($env:TMP_PS, [Convert]::FromBase64String($b64))"',
        'if errorlevel 1 (',
        '  echo [ERROR] Failed to extract installer.',
        '  pause',
        '  exit /b 1',
        ')',
        'powershell -STA -NoProfile -ExecutionPolicy Bypass -File "%TMP_PS%"',
        'if errorlevel 1 (',
        '  echo.',
        '  echo [ERROR] Installer exited with an error.',
        '  pause',
        ')',
        'del /q "%TMP_PS%" 2>nul',
        'exit /b 0',
        '::PAYLOAD_START',
        ...lines,
        '',
      ].join('\r\n');
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', 'attachment; filename="SeedWave-Setup.bat"');
      return res.send(Buffer.from(bat, 'ascii'));
    } catch (err) {
      console.error('Dynamic installer build error:', err);
    }
  }

  if (!fs.existsSync(staticBatPath)) {
    return res.status(404).json({ error: 'Файл установщика не найден' });
  }
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', 'attachment; filename="SeedWave-Setup.bat"');
  fs.createReadStream(staticBatPath).pipe(res);
});

app.get('/api/download/android-apk', (_req, res) => {
  const apkPath = path.join(ROOT_DIR, 'installer', 'SeedWave.apk');
  if (!fs.existsSync(apkPath)) {
    return res.status(404).json({ error: 'APK ещё не собран' });
  }
  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  res.setHeader('Content-Disposition', 'attachment; filename="SeedWave.apk"');
  fs.createReadStream(apkPath).pipe(res);
});

app.get('/api/download/tv-apk', (_req, res) => {
  const apkPath = path.join(ROOT_DIR, 'installer', 'SeedWave-TV.apk');
  if (!fs.existsSync(apkPath)) {
    return res.status(404).json({ error: 'TV APK ещё не собран' });
  }
  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  res.setHeader('Content-Disposition', 'attachment; filename="SeedWave-TV.apk"');
  fs.createReadStream(apkPath).pipe(res);
});

// ==================== LOCAL WHISPER VOICE RECOGNITION (FOR YANDEX TV) ====================
let whisperPipelinePromise = null;
async function getWhisperPipeline() {
  if (!whisperPipelinePromise) {
    whisperPipelinePromise = (async () => {
      const { pipeline, env } = await import('@huggingface/transformers');
      env.cacheDir = path.join(DATA_DIR, 'whisper-cache');
      console.log('🎙️ Loading local Whisper model (Xenova/whisper-tiny) for TV voice commands...');
      const p = await pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny', { dtype: 'q8' });
      console.log('🎙️ Local Whisper model ready!');
      return p;
    })().catch((err) => {
      whisperPipelinePromise = null;
      throw err;
    });
  }
  return whisperPipelinePromise;
}

app.post('/api/voice/recognize', express.raw({ type: '*/*', limit: '6mb' }), async (req, res) => {
  try {
    if (!Buffer.isBuffer(req.body) || req.body.length < 3200) {
      return res.status(400).json({ error: 'Слишком короткая запись' });
    }
    const srcRate = Math.max(8000, Math.min(96000, Number(req.headers['x-sample-rate']) || 16000));
    const samplesCount = Math.floor(req.body.length / 2);
    let rawFloat = new Float32Array(samplesCount);
    let sumSq = 0;
    let peak = 0;
    for (let i = 0; i < samplesCount; i++) {
      const v = req.body.readInt16LE(i * 2) / 32768.0;
      rawFloat[i] = v;
      sumSq += v * v;
      const av = Math.abs(v);
      if (av > peak) peak = av;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, samplesCount));
    if (rms < 0.0015 || peak < 0.008) {
      console.log(`🎙️ [TV Voice] Silent audio received (rms=${rms.toFixed(5)}, peak=${peak.toFixed(4)})`);
      return res.json({ ok: true, text: '', silent: true });
    }

    // Normalize quiet TV remote mics so Whisper hears speech clearly
    if (peak > 0.008 && peak < 0.45) {
      const gain = Math.min(8, 0.7 / peak);
      for (let i = 0; i < samplesCount; i++) {
        rawFloat[i] = Math.max(-1, Math.min(1, rawFloat[i] * gain));
      }
    }

    // Resample to 16000Hz if TV mic recorded at 44100/48000Hz
    let float32 = rawFloat;
    if (srcRate !== 16000) {
      const ratio = srcRate / 16000;
      const dstLen = Math.max(1, Math.floor(samplesCount / ratio));
      float32 = new Float32Array(dstLen);
      for (let i = 0; i < dstLen; i++) {
        const pos = i * ratio;
        const idx = Math.floor(pos);
        const frac = pos - idx;
        const s0 = rawFloat[idx] || 0;
        const s1 = rawFloat[Math.min(samplesCount - 1, idx + 1)] || 0;
        float32[i] = s0 + (s1 - s0) * frac;
      }
    }

    const transcriber = await getWhisperPipeline();
    const out = await transcriber(float32, {
      language: 'russian',
      task: 'transcribe',
    });
    const text = String(out?.text || '').trim();
    console.log(`🎙️ [TV Voice] Recognized (${srcRate}Hz, peak=${peak.toFixed(2)}): "${text}"`);
    res.json({ ok: true, text });
  } catch (err) {
    console.error('Voice recognize error:', err);
    res.status(500).json({ error: 'Ошибка распознавания речи' });
  }
});

// ==================== CLUSTER MESH & NODE BUNDLE API ====================

app.get('/api/download/node-bundle', (_req, res) => {
  const bundleDir = path.join(DATA_DIR, 'bundle_cache');
  const zipPath = path.join(bundleDir, 'seedwave-node.zip');
  if (!fs.existsSync(bundleDir)) fs.mkdirSync(bundleDir, { recursive: true });

  const stageDir = path.join(bundleDir, 'stage');
  try {
    fs.rmSync(stageDir, { recursive: true, force: true });
    fs.mkdirSync(path.join(stageDir, 'server'), { recursive: true });
    fs.mkdirSync(path.join(stageDir, 'installer'), { recursive: true });
    fs.copyFileSync(path.join(ROOT_DIR, 'package.json'), path.join(stageDir, 'package.json'));
    fs.copyFileSync(path.join(__dirname, 'index.js'), path.join(stageDir, 'server', 'index.js'));
    fs.copyFileSync(path.join(__dirname, 'cluster.js'), path.join(stageDir, 'server', 'cluster.js'));
    const instSrc = path.join(ROOT_DIR, 'installer', 'SeedWave-Setup.bat');
    if (fs.existsSync(instSrc)) {
      fs.copyFileSync(instSrc, path.join(stageDir, 'installer', 'SeedWave-Setup.bat'));
    }
    const distSrc = path.join(ROOT_DIR, 'dist');
    if (fs.existsSync(distSrc)) {
      fs.cpSync(distSrc, path.join(stageDir, 'dist'), { recursive: true });
    }
    if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);

    const psCmd = `Compress-Archive -Path '${stageDir.replace(/'/g, "''")}\\*' -DestinationPath '${zipPath.replace(/'/g, "''")}' -Force`;
    execFile('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psCmd], { timeout: 30000 }, (err) => {
      fs.rmSync(stageDir, { recursive: true, force: true });
      if (err || !fs.existsSync(zipPath)) {
        console.error('Failed to build node bundle:', err);
        return res.status(500).json({ error: 'Не удалось собрать архив узла SeedWave' });
      }
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="seedwave-node.zip"');
      fs.createReadStream(zipPath).pipe(res);
    });
  } catch (err) {
    console.error('Bundle stage error:', err);
    res.status(500).json({ error: 'Ошибка подготовки архива узла' });
  }
});

const clusterManager = createClusterManager({
  PORT,
  ROOT_DIR,
  DATA_DIR,
  hostname: os.hostname(),
  getLocalIPs,
  getStores: () => ({
    users,
    artists,
    playlists,
    favoritesBySpace,
    dislikesBySpace,
    coverFiles,
    trackCoverRefs,
    trackBindings,
    postcards,
    libraryTracks,
    deletedTracks,
  }),
  hasLibraryFile: (hash) => {
    const fp = getLibraryFilePath(hash);
    return Boolean(fp && fs.existsSync(fp) && libraryTracks[hash]);
  },
  getLibraryFileBuffer: (hash) => {
    const fp = getLibraryFilePath(hash);
    if (!fp || !fs.existsSync(fp)) return null;
    try {
      return fs.readFileSync(fp);
    } catch {
      return null;
    }
  },
  saveLibraryTrackFromPeer: (hash, rawMeta, buffer) => {
    const safe = safeTrackHash(hash);
    const fp = getLibraryFilePath(safe);
    if (!safe || !fp) return;
    if (deletedTracks[safe]) return;
    if (!fs.existsSync(fp)) {
      fs.writeFileSync(fp, buffer);
    }
    const resolvedCoverHash = trackCoverRefs[safe] || rawMeta.coverHash;
    const meta = {
      ...rawMeta,
      hash: safe,
      title: cleanLabel(rawMeta.title) || rawMeta.title,
      artist: cleanLabel(rawMeta.artist) || rawMeta.artist,
      size: buffer.length,
      hasCover: Boolean(rawMeta.hasCover || resolvedCoverHash),
      coverHash: resolvedCoverHash || undefined,
      isDemo: false,
    };
    libraryTracks[safe] = meta;
    saveJson(FILES.library, libraryTracks);
    let entry = swarmTracks.get(safe);
    if (!entry) {
      entry = { meta, seeders: new Set([SERVER_SEED_ID]), leechers: new Set() };
      swarmTracks.set(safe, entry);
    } else {
      entry.meta = { ...entry.meta, ...meta };
      entry.seeders.add(SERVER_SEED_ID);
    }
    broadcastSwarm();
  },
  mergeRemoteState: (remote) => {
    let changed = false;

    // 1. Users (merge by id/username)
    if (Array.isArray(remote.users)) {
      let usersDirty = false;
      for (const ru of remote.users) {
        if (!ru?.id || !ru?.username) continue;
        if (!users.some((u) => u.id === ru.id || u.username === ru.username)) {
          users.push(ru);
          usersDirty = true;
          changed = true;
        }
      }
      if (usersDirty) saveJson(FILES.users, users);
    }

    // 2. Artists (merge by id; also backfill missing avatarDataUrl from Phase 2 media sync)
    if (Array.isArray(remote.artists)) {
      let artistsDirty = false;
      for (const ra of remote.artists) {
        if (!ra?.id) continue;
        let normAv = ra.avatarDataUrl;
        if (typeof normAv === 'string' && normAv.startsWith('data:image/')) {
          const saved = persistDataUrlToMedia(normAv);
          if (saved) normAv = saved.mediaUrl;
        }
        let normWave = ra.wavePhotoUrl;
        if (typeof normWave === 'string' && normWave.startsWith('data:image/')) {
          const saved = persistDataUrlToMedia(normWave);
          if (saved) normWave = saved.mediaUrl;
        }
        const existing = artists.find((a) => a.id === ra.id);
        if (!existing) {
          artists.push({ ...ra, avatarDataUrl: normAv, wavePhotoUrl: normWave });
          artistsDirty = true;
          changed = true;
        } else {
          if (!existing.avatarDataUrl && normAv) {
            existing.avatarDataUrl = normAv;
            artistsDirty = true;
            changed = true;
          }
          if (!existing.wavePhotoUrl && normWave) {
            existing.wavePhotoUrl = normWave;
            artistsDirty = true;
            changed = true;
          }
        }
      }
      if (artistsDirty) {
        saveJson(FILES.artists, artists);
        saveCoversStore();
      }
    }

    // 3. Playlists (merge by id, newest updatedAt wins; preserve/backfill coverDataUrl)
    if (Array.isArray(remote.playlists)) {
      let plDirty = false;
      for (const rp of remote.playlists) {
        if (!rp?.id) continue;
        let normCov = rp.coverDataUrl;
        if (typeof normCov === 'string' && normCov.startsWith('data:image/')) {
          const saved = persistDataUrlToMedia(normCov);
          if (saved) normCov = saved.mediaUrl;
        }
        const idx = playlists.findIndex((p) => p.id === rp.id);
        if (idx === -1) {
          playlists.push({ ...rp, coverDataUrl: normCov });
          plDirty = true;
          changed = true;
        } else {
          const cur = playlists[idx];
          if ((rp.updatedAt || 0) > (cur.updatedAt || 0)) {
            playlists[idx] = { ...rp, coverDataUrl: normCov || cur.coverDataUrl };
            plDirty = true;
            changed = true;
          } else if (!cur.coverDataUrl && normCov) {
            cur.coverDataUrl = normCov;
            plDirty = true;
            changed = true;
          }
        }
      }
      if (plDirty) {
        saveJson(FILES.playlists, playlists);
        saveCoversStore();
      }
    }

    // 4. Favorites per user space (union by hash)
    if (remote.favoritesBySpace && typeof remote.favoritesBySpace === 'object') {
      let favDirty = false;
      for (const [space, rList] of Object.entries(remote.favoritesBySpace)) {
        if (!Array.isArray(rList)) continue;
        const cur = favoritesBySpace[space] || [];
        const curSet = new Set(cur.map((x) => x.hash));
        for (const item of rList) {
          if (item?.hash && !curSet.has(item.hash)) {
            cur.push(item);
            curSet.add(item.hash);
            favDirty = true;
            changed = true;
          }
        }
        if (favDirty) favoritesBySpace[space] = cur;
      }
      if (favDirty) saveJson(FILES.favorites, favoritesBySpace);
    }

    // 5. Dislikes per user space (union)
    if (remote.dislikesBySpace && typeof remote.dislikesBySpace === 'object') {
      let disDirty = false;
      for (const [space, rList] of Object.entries(remote.dislikesBySpace)) {
        if (!Array.isArray(rList)) continue;
        const cur = new Set(dislikesBySpace[space] || []);
        for (const h of rList) {
          if (h && !cur.has(h)) {
            cur.add(h);
            disDirty = true;
            changed = true;
          }
        }
        if (disDirty) dislikesBySpace[space] = Array.from(cur);
      }
      if (disDirty) saveJson(FILES.dislikes, dislikesBySpace);
    }

    // 6. Content-addressed Covers (union into binary media store)
    let covDirty = false;
    if (remote.coverBlobs && typeof remote.coverBlobs === 'object') {
      for (const [cHash, dataUrl] of Object.entries(remote.coverBlobs)) {
        if (!hasCoverHash(cHash) && typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')) {
          if (persistDataUrlToMedia(dataUrl, cHash)) {
            covDirty = true;
            changed = true;
          }
        }
      }
    }
    if (remote.trackCoverRefs && typeof remote.trackCoverRefs === 'object') {
      for (const [tHash, cHash] of Object.entries(remote.trackCoverRefs)) {
        if (!trackCoverRefs[tHash] && cHash && hasCoverHash(cHash)) {
          trackCoverRefs[tHash] = cHash;
          covDirty = true;
          changed = true;
        }
      }
    }
    if (covDirty) saveCoversStore();

    // 7. Track bindings
    if (remote.trackBindings && typeof remote.trackBindings === 'object') {
      let bindDirty = false;
      for (const [h, b] of Object.entries(remote.trackBindings)) {
        if (!trackBindings[h] && b) {
          trackBindings[h] = b;
          bindDirty = true;
          changed = true;
        }
      }
      if (bindDirty) saveJson(FILES.trackBindings, trackBindings);
    }

    // 8. Deleted track tombstones (propagate admin deletions across all nodes)
    if (remote.deletedTracks && typeof remote.deletedTracks === 'object') {
      for (const [h, ts] of Object.entries(remote.deletedTracks)) {
        if (purgeTrackLocally(h, Number(ts) || Date.now())) {
          changed = true;
        }
      }
    }

    return changed;
  },
  broadcastAll: () => {
    broadcastSwarm();
    broadcastArtists();
    const spaces = new Set();
    for (const p of peers.values()) {
      if (p.accountKey) spaces.add(p.accountKey);
    }
    for (const sp of spaces) {
      broadcastSpacePlaylists(sp);
      broadcastSpaceFavorites(sp);
      broadcastSpaceDislikes(sp);
    }
  },
  onClusterSocketOpen: (ws) => {
    ws.isCluster = true;
    clusterSockets.add(ws);
    sendRoomsSnapshotToClusterSocket(ws);
  },
  onClusterSocketMessage: (ws, msg) => {
    handleClusterSocketMessage(ws, msg);
  },
  onClusterSocketClose: (ws) => {
    handleClusterSocketClose(ws);
  },
  onUpdateAvailable: (info) => {
    const payload = JSON.stringify({
      type: 'app_updated',
      version: info?.version || '2.0.0',
      buildHash: info?.buildHash || '',
      fromNode: info?.fromNode || '',
    });
    for (const peer of peers.values()) {
      if (peer.ws.readyState === WebSocket.OPEN) {
        try {
          peer.ws.send(payload);
        } catch {
          // ignore
        }
      }
    }
  },
  onBeforeSelfRestart: (info) => {
    const payload = JSON.stringify({
      type: 'app_updated',
      version: info?.version || '2.0.0',
      buildHash: info?.buildHash || '',
    });
    for (const peer of peers.values()) {
      if (peer.ws.readyState === WebSocket.OPEN) {
        try {
          peer.ws.send(payload);
        } catch {
          // ignore
        }
      }
    }
    try {
      server.close();
    } catch {
      // ignore
    }
  },
});

app.get('/api/cluster/ping', (_req, res) => {
  const b = clusterManager.getBuildInfo();
  res.json({
    ok: true,
    nodeId: clusterManager.nodeId,
    hostname: os.hostname(),
    version: b.version,
    buildHash: b.buildHash,
    buildTime: b.buildTime,
    tracksCount: Object.keys(libraryTracks).length,
    knownPeers: clusterManager.getOnlinePeerUrls(),
  });
});

app.get('/api/cluster/status', (_req, res) => {
  res.json(clusterManager.getStatus());
});

// Fast, lightweight DB-first state (~50-200 KB gzipped instead of 75 MB of base64 covers!)
// Syncs accounts, favorites, dislikes, playlists/artists metadata, bindings, and track index in < 0.3s so login works immediately!
app.get('/api/cluster/state-core', (req, res) => {
  const lightArtists = artists.map((a) => {
    const { avatarDataUrl, ...rest } = a;
    return { ...rest, hasAvatar: Boolean(avatarDataUrl) };
  });
  const lightPlaylists = playlists.map((p) => {
    const { coverDataUrl, ...rest } = p;
    return { ...rest, hasCover: Boolean(coverDataUrl) };
  });
  const payload = JSON.stringify({
    nodeId: clusterManager.nodeId,
    users,
    artists: lightArtists,
    playlists: lightPlaylists,
    favoritesBySpace,
    dislikesBySpace,
    trackCoverRefs,
    coverHashes: Object.keys(coverFiles),
    trackBindings,
    libraryTracks,
    deletedTracks,
  });
  const acceptEnc = String(req.headers['accept-encoding'] || '');
  if (acceptEnc.includes('gzip')) {
    const gz = zlib.gzipSync(Buffer.from(payload, 'utf-8'), { level: 4 });
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Encoding', 'gzip');
    return res.send(gz);
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.send(payload);
});

// Phase 2 background media batch: returns ONLY the missing cover blobs, artist avatars, and playlist covers requested by peer
app.post('/api/cluster/media-batch', express.json({ limit: '2mb' }), (req, res) => {
  const { coverHashes = [], artistIds = [], playlistIds = [] } = req.body || {};
  const outCovers = {};
  for (const h of Array.isArray(coverHashes) ? coverHashes.slice(0, 30) : []) {
    const dataUrl = readCoverDataUrl(h);
    if (dataUrl) outCovers[h] = dataUrl;
  }
  const outArtists = [];
  for (const id of Array.isArray(artistIds) ? artistIds.slice(0, 20) : []) {
    const a = artists.find((x) => x.id === id);
    const dataUrl = a?.avatarDataUrl ? readMediaUrlAsDataUrl(a.avatarDataUrl) : null;
    if (dataUrl) outArtists.push({ id: a.id, avatarDataUrl: dataUrl });
  }
  const outPlaylists = [];
  for (const id of Array.isArray(playlistIds) ? playlistIds.slice(0, 20) : []) {
    const p = playlists.find((x) => x.id === id);
    const dataUrl = p?.coverDataUrl ? readMediaUrlAsDataUrl(p.coverDataUrl) : null;
    if (dataUrl) outPlaylists.push({ id: p.id, coverDataUrl: dataUrl });
  }
  res.json({ coverBlobs: outCovers, artists: outArtists, playlists: outPlaylists });
});

app.get('/api/cluster/state', (_req, res) => {
  res.json({
    nodeId: clusterManager.nodeId,
    users,
    artists,
    playlists,
    favoritesBySpace,
    dislikesBySpace,
    trackCoverRefs,
    trackBindings,
    libraryTracks,
    deletedTracks,
  });
});

app.post('/api/cluster/push-state', express.json({ limit: '25mb' }), (req, res) => {
  const remote = req.body || {};
  const remoteIp = String(req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
  clusterManager.recordInboundPeer({
    nodeId: remote.nodeId,
    hostname: remote.hostname,
    remoteIp,
    tracksCount: remote.libraryTracks ? Object.keys(remote.libraryTracks).length : 0,
  });
  // Merge incoming state (users, artists, playlists, favorites, dislikes, covers, bindings)
  let changed = false;
  if (Array.isArray(remote.users)) {
    let dirty = false;
    for (const ru of remote.users) {
      if (!ru?.id || !ru?.username) continue;
      if (!users.some((u) => u.id === ru.id || u.username === ru.username)) {
        users.push(ru);
        dirty = true;
        changed = true;
      }
    }
    if (dirty) saveJson(FILES.users, users);
  }
  if (Array.isArray(remote.artists)) {
    let dirty = false;
    for (const ra of remote.artists) {
      if (!ra?.id) continue;
      if (!artists.some((a) => a.id === ra.id)) {
        artists.push(ra);
        dirty = true;
        changed = true;
      }
    }
    if (dirty) saveJson(FILES.artists, artists);
  }
  if (Array.isArray(remote.playlists)) {
    let dirty = false;
    for (const rp of remote.playlists) {
      if (!rp?.id) continue;
      const idx = playlists.findIndex((p) => p.id === rp.id);
      if (idx === -1) {
        playlists.push(rp);
        dirty = true;
        changed = true;
      } else if ((rp.updatedAt || 0) > (playlists[idx].updatedAt || 0)) {
        playlists[idx] = rp;
        dirty = true;
        changed = true;
      }
    }
    if (dirty) saveJson(FILES.playlists, playlists);
  }
  if (remote.favoritesBySpace && typeof remote.favoritesBySpace === 'object') {
    let dirty = false;
    for (const [space, rList] of Object.entries(remote.favoritesBySpace)) {
      if (!Array.isArray(rList)) continue;
      const cur = favoritesBySpace[space] || [];
      const curSet = new Set(cur.map((x) => x.hash));
      for (const item of rList) {
        if (item?.hash && !curSet.has(item.hash)) {
          cur.push(item);
          curSet.add(item.hash);
          dirty = true;
          changed = true;
        }
      }
      if (dirty) favoritesBySpace[space] = cur;
    }
    if (dirty) saveJson(FILES.favorites, favoritesBySpace);
  }
  if (remote.dislikesBySpace && typeof remote.dislikesBySpace === 'object') {
    let dirty = false;
    for (const [space, rList] of Object.entries(remote.dislikesBySpace)) {
      if (!Array.isArray(rList)) continue;
      const cur = new Set(dislikesBySpace[space] || []);
      for (const h of rList) {
        if (h && !cur.has(h)) {
          cur.add(h);
          dirty = true;
          changed = true;
        }
      }
      if (dirty) dislikesBySpace[space] = Array.from(cur);
    }
    if (dirty) saveJson(FILES.dislikes, dislikesBySpace);
  }
  if (remote.coverBlobs && typeof remote.coverBlobs === 'object') {
    let dirty = false;
    for (const [cHash, dataUrl] of Object.entries(remote.coverBlobs)) {
      if (!hasCoverHash(cHash) && typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')) {
        if (persistDataUrlToMedia(dataUrl, cHash)) {
          dirty = true;
          changed = true;
        }
      }
    }
    if (remote.trackCoverRefs && typeof remote.trackCoverRefs === 'object') {
      for (const [tHash, cHash] of Object.entries(remote.trackCoverRefs)) {
        if (!trackCoverRefs[tHash] && cHash && hasCoverHash(cHash)) {
          trackCoverRefs[tHash] = cHash;
          dirty = true;
          changed = true;
        }
      }
    }
    if (dirty) saveCoversStore();
  }
  if (remote.trackBindings && typeof remote.trackBindings === 'object') {
    let dirty = false;
    for (const [h, b] of Object.entries(remote.trackBindings)) {
      if (!trackBindings[h] && b) {
        trackBindings[h] = b;
        dirty = true;
        changed = true;
      }
    }
    if (dirty) saveJson(FILES.trackBindings, trackBindings);
  }
  if (remote.deletedTracks && typeof remote.deletedTracks === 'object') {
    for (const [h, ts] of Object.entries(remote.deletedTracks)) {
      if (purgeTrackLocally(h, Number(ts) || Date.now())) {
        changed = true;
      }
    }
  }
  if (changed) {
    broadcastSwarm();
    broadcastArtists();
    const spaces = new Set();
    for (const p of peers.values()) {
      if (p.accountKey) spaces.add(p.accountKey);
    }
    for (const sp of spaces) {
      broadcastSpacePlaylists(sp);
      broadcastSpaceFavorites(sp);
      broadcastSpaceDislikes(sp);
    }
  }
  res.json({ ok: true, changed });
});

app.post('/api/cluster/peers', (req, res) => {
  const added = clusterManager.addPeer(req.body?.url);
  if (!added) return res.status(400).json({ error: 'Некорректный адрес узла' });
  res.json({ ok: true, url: added, status: clusterManager.getStatus() });
});

app.post('/api/cluster/sync', async (_req, res) => {
  await clusterManager.runSyncCycle();
  res.json({ ok: true, status: clusterManager.getStatus() });
});

clusterManager.start();

// Hot in-memory LRU cache for covers & artist photos (up to 180 files <= 512KB each) + ETag/304
const HOT_MEDIA_MAX = 180;
const hotMediaCache = new Map(); // filename -> { buf: Buffer, mime: string, etag: string }

function serveCachedMediaFile(req, res, filename, isImmutable) {
  const fullPath = path.join(MEDIA_DIR, filename);
  const ext = path.extname(filename).slice(1).toLowerCase();
  const mime = EXT_TO_MIME[ext] || 'image/jpeg';
  const cacheControl = isImmutable ? 'public, max-age=31536000, immutable' : 'public, max-age=86400';

  const cached = hotMediaCache.get(filename);
  if (cached) {
    // Refresh LRU order
    hotMediaCache.delete(filename);
    hotMediaCache.set(filename, cached);
    if (req.headers['if-none-match'] === cached.etag) {
      res.setHeader('Cache-Control', cacheControl);
      res.setHeader('ETag', cached.etag);
      return res.status(304).end();
    }
    res.setHeader('Content-Type', cached.mime);
    res.setHeader('Cache-Control', cacheControl);
    res.setHeader('ETag', cached.etag);
    res.setHeader('Content-Length', cached.buf.length);
    return res.end(cached.buf);
  }

  let stat;
  try {
    stat = fs.statSync(fullPath);
  } catch {
    return res.status(404).end();
  }
  const etag = `"${filename}-${stat.size}-${Math.floor(stat.mtimeMs)}"`;
  if (req.headers['if-none-match'] === etag) {
    res.setHeader('Cache-Control', cacheControl);
    res.setHeader('ETag', etag);
    return res.status(304).end();
  }
  if (stat.size <= 512 * 1024) {
    try {
      const buf = fs.readFileSync(fullPath);
      if (hotMediaCache.size >= HOT_MEDIA_MAX) {
        const oldestKey = hotMediaCache.keys().next().value;
        if (oldestKey) hotMediaCache.delete(oldestKey);
      }
      hotMediaCache.set(filename, { buf, mime, etag });
      res.setHeader('Content-Type', mime);
      res.setHeader('Cache-Control', cacheControl);
      res.setHeader('ETag', etag);
      res.setHeader('Content-Length', buf.length);
      return res.end(buf);
    } catch {
      return res.status(404).end();
    }
  }
  res.setHeader('Content-Type', mime);
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('ETag', etag);
  res.setHeader('Content-Length', stat.size);
  const stream = fs.createReadStream(fullPath, { highWaterMark: 128 * 1024 });
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

// Direct binary media endpoint (immutable browser/WebView disk cache, zero base64 JSON overhead!)
app.get('/api/media/:filename', (req, res) => {
  const filename = safeMediaFilename(req.params.filename);
  if (!filename) return res.status(400).end();
  return serveCachedMediaFile(req, res, filename, true);
});

// Direct binary cover image by coverHash or trackHash
app.get('/api/covers/img/:hash', (req, res) => {
  const param = safeTrackHash(req.params.hash);
  let filename = coverFiles[param];
  let isImmutable = Boolean(filename);
  if (!filename) {
    const ref = trackCoverRefs[param];
    if (ref) filename = coverFiles[ref];
  }
  if (!filename) return res.status(404).end();
  return serveCachedMediaFile(req, res, filename, isImmutable);
});

// Legacy JSON Covers API (reads binary file on demand — keeps older clients 100% compatible without holding base64 in RAM!)
app.get('/api/covers/blob/:coverHash', (req, res) => {
  const dataUrl = readCoverDataUrl(req.params.coverHash);
  if (!dataUrl) return res.status(404).json({ error: 'Обложка не найдена' });
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.json({ coverHash: req.params.coverHash, dataUrl });
});

app.get('/api/covers/:hash', (req, res) => {
  const param = req.params.hash;
  const direct = readCoverDataUrl(param);
  if (direct) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return res.json({ coverHash: param, dataUrl: direct });
  }
  const ref = trackCoverRefs[param];
  const dataUrl = ref ? readCoverDataUrl(ref) : null;
  if (!dataUrl) return res.status(404).json({ error: 'Обложка не найдена' });
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.json({ hash: param, coverHash: ref, dataUrl });
});

app.post('/api/covers/:hash', (req, res) => {
  const { dataUrl, coverHash: clientCoverHash } = req.body || {};
  const trackHash = String(req.params.hash || '').trim();
  if (!trackHash) return res.status(400).json({ error: 'Некорректный hash' });

  // Fast path: bind track to an already-uploaded coverHash without re-uploading image bytes
  if (clientCoverHash && hasCoverHash(clientCoverHash)) {
    trackCoverRefs[trackHash] = clientCoverHash;
    saveCoversStore();
    const entry = swarmTracks.get(trackHash);
    if (entry) {
      entry.meta.hasCover = true;
      entry.meta.coverHash = clientCoverHash;
    }
    broadcastSwarm();
    return res.status(201).json({ ok: true, hash: trackHash, coverHash: clientCoverHash, deduplicated: true });
  }

  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
    return res.status(400).json({ error: 'Некорректная обложка' });
  }

  const cHash = hashCoverStr(dataUrl);
  const alreadyExisted = hasCoverHash(cHash);
  if (!alreadyExisted) {
    persistDataUrlToMedia(dataUrl, cHash);
  }
  trackCoverRefs[trackHash] = cHash;
  saveCoversStore();

  const entry = swarmTracks.get(trackHash);
  if (entry) {
    entry.meta.hasCover = true;
    entry.meta.coverHash = cHash;
  }
  broadcastSwarm();
  res.status(201).json({ ok: true, hash: trackHash, coverHash: cHash, deduplicated: alreadyExisted });
});

// Track metadata binding (requires auth)
app.post('/api/tracks/:hash/meta', (req, res) => {
  const auth = getAuthUserFromReq(req);
  if (!auth) return res.status(401).json({ error: 'Войди в аккаунт, чтобы привязывать треки к автору' });
  const hash = String(req.params.hash || '').trim();
  const { artistId, artist, title } = req.body || {};
  if (!hash) return res.status(400).json({ error: 'Некорректный hash' });
  const prev = trackBindings[hash] || {};
  const next = { ...prev };
  if (typeof artistId !== 'undefined') next.artistId = artistId || undefined;
  if (typeof artist === 'string' && artist.trim()) next.artist = artist.trim().slice(0, 120);
  if (typeof title === 'string' && title.trim()) next.title = title.trim().slice(0, 120);
  trackBindings[hash] = next;
  saveJson(FILES.trackBindings, trackBindings);
  const entry = swarmTracks.get(hash);
  if (entry) {
    entry.meta = { ...entry.meta, ...next };
  }
  broadcastSwarm();
  res.json({ ok: true, hash, binding: next });
});

// Artists API (GET public, mutations require auth)
app.get('/api/artists', (_req, res) => {
  res.json(artists);
});

app.post('/api/artists', (req, res) => {
  const auth = getAuthUserFromReq(req);
  if (!auth) return res.status(401).json({ error: 'Войди в аккаунт, чтобы создать автора' });
  const { name, bio, avatarDataUrl, vibe } = req.body || {};
  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: 'Укажите имя автора' });
  }
  const artist = {
    id: `art-${Math.random().toString(36).slice(2, 10)}`,
    name: String(name).trim().slice(0, 80),
    bio: String(bio || '').trim().slice(0, 400),
    avatarDataUrl:
      typeof avatarDataUrl === 'string' && avatarDataUrl.startsWith('data:image/')
        ? persistDataUrlToMedia(avatarDataUrl)?.mediaUrl
        : typeof avatarDataUrl === 'string' && avatarDataUrl.startsWith('/api/media/')
          ? avatarDataUrl
          : undefined,
    vibe: String(vibe || 'chill'),
    createdAt: Date.now(),
    createdBy: auth.user.displayName,
  };
  artists.push(artist);
  saveJson(FILES.artists, artists);
  broadcastArtists();
  res.status(201).json(artist);
});

app.patch('/api/artists/:id', (req, res) => {
  const auth = getAuthUserFromReq(req);
  if (!auth) return res.status(401).json({ error: 'Войди в аккаунт, чтобы редактировать автора' });
  const idx = artists.findIndex((a) => a.id === req.params.id);
  if (idx < 0) return res.status(404).json({ error: 'Автор не найден' });
  const { name, bio, avatarDataUrl, vibe } = req.body || {};
  const updated = {
    ...artists[idx],
    ...(name ? { name: String(name).trim().slice(0, 80) } : {}),
    ...(typeof bio === 'string' ? { bio: bio.trim().slice(0, 400) } : {}),
    ...(typeof avatarDataUrl === 'string'
      ? {
          avatarDataUrl: avatarDataUrl.startsWith('data:image/')
            ? persistDataUrlToMedia(avatarDataUrl)?.mediaUrl
            : avatarDataUrl || undefined,
        }
      : {}),
    ...(vibe ? { vibe: String(vibe) } : {}),
  };
  artists[idx] = updated;
  saveJson(FILES.artists, artists);
  broadcastArtists();
  res.json(updated);
});

app.delete('/api/artists/:id', (req, res) => {
  const auth = getAuthUserFromReq(req);
  if (!auth) return res.status(401).json({ error: 'Войди в аккаунт, чтобы удалить автора' });
  const before = artists.length;
  artists = artists.filter((a) => a.id !== req.params.id);
  if (artists.length === before) return res.status(404).json({ error: 'Автор не найден' });
  saveJson(FILES.artists, artists);
  broadcastArtists();
  res.json({ ok: true });
});

// Playlists API (user's own + collaborative shared playlists!)
app.get('/api/playlists', (req, res) => {
  const auth = getAuthUserFromReq(req);
  if (!auth) return res.json([]);
  const userSpace = `user:${auth.user.id}`;
  res.json(playlists.filter((p) => p.space === userSpace || p.isShared === true));
});

app.post('/api/playlists', (req, res) => {
  const auth = getAuthUserFromReq(req);
  if (!auth) return res.status(401).json({ error: 'Войди в аккаунт, чтобы создать плейлист' });
  const { name, description, coverDataUrl, coverGradient, trackHashes, isShared } = req.body || {};
  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: 'Укажите название плейлиста' });
  }
  const userSpace = `user:${auth.user.id}`;
  const pl = {
    id: `pl-${Math.random().toString(36).slice(2, 10)}`,
    space: userSpace,
    ownerName: auth.user.displayName || auth.user.username,
    isShared: Boolean(isShared),
    name: String(name).trim().slice(0, 90),
    description: String(description || '').trim().slice(0, 300),
    coverDataUrl:
      typeof coverDataUrl === 'string' && coverDataUrl.startsWith('data:image/')
        ? persistDataUrlToMedia(coverDataUrl)?.mediaUrl
        : typeof coverDataUrl === 'string' && coverDataUrl.startsWith('/api/media/')
          ? coverDataUrl
          : undefined,
    coverGradient: String(coverGradient || 'linear-gradient(145deg, #ff4d1a 0%, #991b1b 55%, #12090b 100%)'),
    trackHashes: Array.isArray(trackHashes) ? trackHashes.filter(Boolean) : [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  playlists.push(pl);
  saveJson(FILES.playlists, playlists);
  broadcastSpacePlaylists(userSpace);
  res.status(201).json(pl);
});

app.patch('/api/playlists/:id', (req, res) => {
  const auth = getAuthUserFromReq(req);
  if (!auth) return res.status(401).json({ error: 'Войди в аккаунт, чтобы редактировать плейлист' });
  const userSpace = `user:${auth.user.id}`;
  const idx = playlists.findIndex((p) => p.id === req.params.id && (p.space === userSpace || p.isShared === true));
  if (idx < 0) return res.status(404).json({ error: 'Плейлист не найден' });
  const cur = playlists[idx];
  const isOwner = cur.space === userSpace;
  const { name, description, coverDataUrl, coverGradient, trackHashes, isShared } = req.body || {};
  const updated = {
    ...cur,
    ...(isOwner && name ? { name: String(name).trim().slice(0, 90) } : {}),
    ...(isOwner && typeof description === 'string' ? { description: description.trim().slice(0, 300) } : {}),
    ...(isOwner && typeof isShared === 'boolean' ? { isShared } : {}),
    ...(isOwner && typeof coverDataUrl === 'string'
      ? {
          coverDataUrl: coverDataUrl.startsWith('data:image/')
            ? persistDataUrlToMedia(coverDataUrl)?.mediaUrl
            : coverDataUrl || undefined,
        }
      : {}),
    ...(isOwner && coverGradient ? { coverGradient: String(coverGradient) } : {}),
    ...(Array.isArray(trackHashes) ? { trackHashes: trackHashes.filter(Boolean) } : {}),
    updatedAt: Date.now(),
  };
  playlists[idx] = updated;
  saveJson(FILES.playlists, playlists);
  broadcastSpacePlaylists(cur.space);
  res.json(updated);
});

// ==================== SERVER-SYNCED LISTENING STATS (UNIFIED ACROSS PC, PHONE & TV) ====================
let statsBySpace = loadJson(FILES.stats, {});

app.get('/api/stats', (req, res) => {
  const auth = getAuthUserFromReq(req);
  if (!auth) return res.json({ totalSeconds: 0, trackSeconds: {}, artistSeconds: {}, lastPlayedAt: {} });
  const key = `user:${auth.user.id}`;
  const cur = statsBySpace[key] || { totalSeconds: 0, trackSeconds: {}, artistSeconds: {}, lastPlayedAt: {} };
  res.json(cur);
});

app.post('/api/stats/merge', (req, res) => {
  const auth = getAuthUserFromReq(req);
  if (!auth) return res.status(401).json({ error: 'Не авторизован' });
  const key = `user:${auth.user.id}`;
  const cur = statsBySpace[key] || { totalSeconds: 0, trackSeconds: {}, artistSeconds: {}, lastPlayedAt: {} };
  const body = req.body || {};

  // Support both incremental delta and full-object max merge
  if (typeof body.deltaSeconds === 'number' && body.deltaSeconds > 0 && body.deltaSeconds <= 300) {
    cur.totalSeconds = (cur.totalSeconds || 0) + body.deltaSeconds;
    if (typeof body.trackHash === 'string' && body.trackHash) {
      cur.trackSeconds[body.trackHash] = (cur.trackSeconds[body.trackHash] || 0) + body.deltaSeconds;
      cur.lastPlayedAt[body.trackHash] = Date.now();
    }
    if (typeof body.artist === 'string' && body.artist.trim()) {
      const ak = body.artist.trim();
      cur.artistSeconds[ak] = (cur.artistSeconds[ak] || 0) + body.deltaSeconds;
    }
  } else if (body.stats && typeof body.stats === 'object') {
    const s = body.stats;
    if (typeof s.totalSeconds === 'number') {
      cur.totalSeconds = Math.max(cur.totalSeconds || 0, s.totalSeconds);
    }
    if (s.trackSeconds && typeof s.trackSeconds === 'object') {
      for (const [h, sec] of Object.entries(s.trackSeconds)) {
        cur.trackSeconds[h] = Math.max(cur.trackSeconds[h] || 0, Number(sec) || 0);
      }
    }
    if (s.artistSeconds && typeof s.artistSeconds === 'object') {
      for (const [a, sec] of Object.entries(s.artistSeconds)) {
        cur.artistSeconds[a] = Math.max(cur.artistSeconds[a] || 0, Number(sec) || 0);
      }
    }
    if (s.lastPlayedAt && typeof s.lastPlayedAt === 'object') {
      for (const [h, ts] of Object.entries(s.lastPlayedAt)) {
        cur.lastPlayedAt[h] = Math.max(cur.lastPlayedAt[h] || 0, Number(ts) || 0);
      }
    }
  }

  statsBySpace[key] = cur;
  saveJson(FILES.stats, statsBySpace);
  res.json(cur);
});

// ==================== BLEND / DUET WAVE WITH A FRIEND ====================
app.get('/api/blend/:userId', (req, res) => {
  const auth = getAuthUserFromReq(req);
  if (!auth) return res.status(401).json({ error: 'Войди в аккаунт, чтобы создать Дуэт-волну' });
  const friend = users.find((u) => u.id === req.params.userId);
  if (!friend) return res.status(404).json({ error: 'Пользователь не найден' });

  const myFavs = new Set(
    (favoritesBySpace[`user:${auth.user.id}`] || []).map((x) => (typeof x === 'string' ? x : x?.hash)).filter(Boolean)
  );
  const friendFavs = new Set(
    (favoritesBySpace[`user:${friend.id}`] || []).map((x) => (typeof x === 'string' ? x : x?.hash)).filter(Boolean)
  );

  const myArtists = new Set();
  const friendArtists = new Set();
  for (const h of myFavs) {
    const tr = libraryTracks[h];
    if (tr?.artist) myArtists.add(tr.artist.trim().toLowerCase());
  }
  for (const h of friendFavs) {
    const tr = libraryTracks[h];
    if (tr?.artist) friendArtists.add(tr.artist.trim().toLowerCase());
  }

  const commonTracks = [...myFavs].filter((h) => friendFavs.has(h));
  const commonArtists = [...myArtists].filter((a) => friendArtists.has(a));
  const unionArtists = new Set([...myArtists, ...friendArtists]).size;
  const artistSim = unionArtists > 0 ? commonArtists.length / unionArtists : 0;
  const trackUnion = new Set([...myFavs, ...friendFavs]).size;
  const trackSim = trackUnion > 0 ? commonTracks.length / trackUnion : 0;
  const compatibilityPct = Math.max(
    18,
    Math.min(99, Math.round(28 + artistSim * 48 + trackSim * 34))
  );

  // Interleave: common tracks -> friend favs -> my favs -> shared-artist tracks
  const myArr = [...myFavs].filter((h) => !friendFavs.has(h) && libraryTracks[h]);
  const frArr = [...friendFavs].filter((h) => !myFavs.has(h) && libraryTracks[h]);
  const blended = [...commonTracks.filter((h) => libraryTracks[h])];
  const maxLen = Math.max(myArr.length, frArr.length);
  for (let i = 0; i < maxLen && blended.length < 60; i++) {
    if (i < frArr.length) blended.push(frArr[i]);
    if (i < myArr.length) blended.push(myArr[i]);
  }
  if (blended.length < 25) {
    const seen = new Set(blended);
    const pool = Object.values(libraryTracks).filter(
      (t) => !seen.has(t.hash) && (myArtists.has((t.artist || '').toLowerCase()) || friendArtists.has((t.artist || '').toLowerCase()))
    );
    for (const t of pool.slice(0, 30)) blended.push(t.hash);
  }

  res.json({
    ok: true,
    friendId: friend.id,
    friendName: friend.displayName || friend.username,
    compatibilityPct,
    commonTracksCount: commonTracks.length,
    commonArtists: commonArtists.slice(0, 6),
    trackHashes: blended.slice(0, 60),
  });
});

app.delete('/api/playlists/:id', (req, res) => {
  const auth = getAuthUserFromReq(req);
  if (!auth) return res.status(401).json({ error: 'Войди в аккаунт, чтобы удалить плейлист' });
  const userSpace = `user:${auth.user.id}`;
  const target = playlists.find((p) => p.id === req.params.id && p.space === userSpace);
  if (!target) return res.status(404).json({ error: 'Плейлист не найден' });
  playlists = playlists.filter((p) => p.id !== req.params.id);
  saveJson(FILES.playlists, playlists);
  broadcastSpacePlaylists(userSpace);
  res.json({ ok: true });
});

// Postcards API
app.get('/api/postcards', (_req, res) => {
  res.json(postcards.slice(-30).reverse());
});

app.get('/api/postcards/:id', (req, res) => {
  const card = postcards.find((c) => c.id === req.params.id);
  if (!card) return res.status(404).json({ error: 'Открытка не найдена' });
  res.json(card);
});

app.post('/api/postcards', (req, res) => {
  const { trackHash, trackTitle, trackArtist, startTime, endTime, message, author, theme, coverGradient } = req.body || {};
  if (!trackHash || typeof startTime !== 'number' || typeof endTime !== 'number') {
    return res.status(400).json({ error: 'Некорректные данные открытки' });
  }
  const id = Math.random().toString(36).slice(2, 10);
  const card = {
    id,
    trackHash,
    trackTitle: String(trackTitle || 'Без названия').slice(0, 120),
    trackArtist: String(trackArtist || 'Неизвестный исполнитель').slice(0, 120),
    startTime: Math.max(0, startTime),
    endTime: Math.max(startTime + 5, endTime),
    message: String(message || '').slice(0, 280),
    author: String(author || 'Аноним').slice(0, 60),
    theme: String(theme || 'aurora'),
    coverGradient: String(coverGradient || 'linear-gradient(145deg, #ff4d1a, #991b1b)'),
    createdAt: Date.now(),
  };
  postcards.push(card);
  if (postcards.length > 200) postcards = postcards.slice(-200);
  saveJson(FILES.postcards, postcards);
  res.status(201).json(card);
});

// ==================== PERSISTENT SERVER LIBRARY API ====================

app.get('/api/library/hashes', (_req, res) => {
  res.json({ hashes: Object.keys(libraryTracks) });
});

app.post(
  '/api/library/upload',
  express.raw({ type: '*/*', limit: '120mb' }),
  (req, res) => {
    try {
      const metaHeader = req.headers['x-track-meta'];
      if (!metaHeader || typeof metaHeader !== 'string') {
        return res.status(400).json({ error: 'Отсутствует заголовок x-track-meta' });
      }
      const metaJson = Buffer.from(metaHeader, 'base64').toString('utf-8');
      const rawMeta = JSON.parse(metaJson);
      const hash = safeTrackHash(rawMeta?.hash);
      if (!hash) {
        return res.status(400).json({ error: 'Некорректный hash трека' });
      }
      if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
        return res.status(400).json({ error: 'Пустой аудиофайл' });
      }
      const isClusterPush = req.headers['x-cluster-push'] === '1';
      const uploadAuth = !isClusterPush ? getAuthUserFromReq(req) : null;
      if (uploadAuth && uploadAuth.user.canUpload === false && !isAdminUser(uploadAuth.user)) {
        return res.status(403).json({ error: 'Администратор ограничил загрузку треков для вашего аккаунта' });
      }
      if (isClusterPush && deletedTracks[hash]) {
        return res.json({ ok: true, hash, skipped: 'deleted' });
      }
      if (!isClusterPush && deletedTracks[hash]) {
        delete deletedTracks[hash];
        saveJson(FILES.deletedTracks, deletedTracks);
      }

      const filePath = getLibraryFilePath(hash);
      if (!fs.existsSync(filePath)) {
        fs.writeFileSync(filePath, req.body);
      }

      const resolvedCoverHash = trackCoverRefs[hash] || rawMeta.coverHash;
      const meta = {
        hash,
        title: cleanLabel(rawMeta.title) || String(rawMeta.title || 'Без названия').slice(0, 120),
        artist: cleanLabel(rawMeta.artist) || String(rawMeta.artist || 'Локальный сид').slice(0, 120),
        artistId: rawMeta.artistId ? String(rawMeta.artistId) : undefined,
        duration: Number(rawMeta.duration) || 0,
        size: req.body.length,
        mimeType: String(rawMeta.mimeType || 'audio/mpeg'),
        chunkSize: Number(rawMeta.chunkSize) || 32768,
        totalChunks: Number(rawMeta.totalChunks) || Math.ceil(req.body.length / 32768),
        vibe: String(rawMeta.vibe || 'chill'),
        bpm: Number(rawMeta.bpm) || 110,
        coverGradient: String(rawMeta.coverGradient || 'linear-gradient(145deg, #ff4d1a, #991b1b)'),
        hasCover: Boolean(rawMeta.hasCover || resolvedCoverHash),
        coverHash: resolvedCoverHash || undefined,
        waveformPeaks: Array.isArray(rawMeta.waveformPeaks) ? rawMeta.waveformPeaks.slice(0, 80) : [],
        uploadedBy: uploadAuth?.user?.id || rawMeta.uploadedBy || undefined,
        uploadedByName:
          uploadAuth?.user?.displayName || uploadAuth?.user?.username || rawMeta.uploadedByName || undefined,
        isDemo: false,
      };

      libraryTracks[hash] = meta;
      saveJson(FILES.library, libraryTracks);
      if (!isClusterPush) {
        pushAdminLog(
          'info',
          `Загружен трек «${meta.artist} — ${meta.title}»${meta.uploadedByName ? ` (${meta.uploadedByName})` : ''}`
        );
      }

      let entry = swarmTracks.get(hash);
      if (!entry) {
        entry = { meta, seeders: new Set([SERVER_SEED_ID]), leechers: new Set() };
        swarmTracks.set(hash, entry);
      } else {
        entry.meta = { ...entry.meta, ...meta };
        entry.seeders.add(SERVER_SEED_ID);
      }

      broadcastSwarm();
      if (typeof clusterManager !== 'undefined') clusterManager.scheduleSync(400);
      res.json({ ok: true, hash });
    } catch (err) {
      console.error('Library upload error:', err);
      res.status(500).json({ error: 'Не удалось сохранить трек на сервере' });
    }
  }
);

const audioSizeCache = new Map(); // filePath -> byte size (immutable tracks)

app.get('/api/library/audio/:hash', async (req, res) => {
  const hash = safeTrackHash(req.params.hash);
  const meta = libraryTracks[hash];
  const origFilePath = getLibraryFilePath(hash);
  if (!meta || !origFilePath || !fs.existsSync(origFilePath)) {
    return res.status(404).json({ error: 'Трек не найден на сервере' });
  }

  let filePath = origFilePath;
  let contentType = meta.mimeType || 'audio/mpeg';
  const quality = String(req.query.quality || 'original').toLowerCase();
  const isSafari = /Safari/i.test(String(req.headers['user-agent'] || '')) && !/Chrome|Android/i.test(String(req.headers['user-agent'] || ''));

  if ((quality === 'optimal' || quality === 'economy') && hasFfmpegBinary) {
    const bitrate = quality === 'economy' ? '96k' : '160k';
    const ext = isSafari ? 'm4a' : 'ogg';
    const cachedOut = path.join(TRANSCODE_CACHE_DIR, `${hash}_${quality}.${ext}`);
    if (fs.existsSync(cachedOut)) {
      filePath = cachedOut;
      contentType = isSafari ? 'audio/mp4' : 'audio/ogg';
    } else {
      const tmpOut = `${cachedOut}.tmp.${Date.now()}.${ext}`;
      const args = isSafari
        ? ['-y', '-i', origFilePath, '-vn', '-c:a', 'aac', '-b:a', bitrate, '-movflags', '+faststart', tmpOut]
        : ['-y', '-i', origFilePath, '-vn', '-c:a', 'libopus', '-b:a', bitrate, tmpOut];
      await new Promise((resolve) => {
        execFile('ffmpeg', args, { timeout: 25000 }, (err) => {
          if (!err && fs.existsSync(tmpOut)) {
            try {
              fs.renameSync(tmpOut, cachedOut);
              filePath = cachedOut;
              contentType = isSafari ? 'audio/mp4' : 'audio/ogg';
            } catch {}
          } else {
            try { fs.unlinkSync(tmpOut); } catch {}
          }
          resolve();
        });
      });
    }
  }

  const fileSize = (() => {
    let s = audioSizeCache.get(filePath);
    if (typeof s === 'number') return s;
    const st = fs.statSync(filePath);
    if (audioSizeCache.size > 8000) audioSizeCache.clear();
    audioSizeCache.set(filePath, st.size);
    return st.size;
  })();
  const range = req.headers.range;

  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');

  if (range) {
    const match = /bytes=(\d*)-(\d*)/.exec(range);
    const start = match && match[1] ? parseInt(match[1], 10) : 0;
    const end = match && match[2] ? Math.min(parseInt(match[2], 10), fileSize - 1) : fileSize - 1;
    if (isNaN(start) || isNaN(end) || start > end || start >= fileSize) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`);
      return res.end();
    }
    const chunkSize = end - start + 1;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    res.setHeader('Content-Length', chunkSize);
    const stream = fs.createReadStream(filePath, { start, end, highWaterMark: 256 * 1024 });
    res.on('close', () => stream.destroy());
    stream.on('error', () => { if (!res.headersSent) res.status(500).end(); else res.end(); });
    stream.pipe(res);
  } else {
    res.status(200);
    res.setHeader('Content-Length', fileSize);
    const stream = fs.createReadStream(filePath, { highWaterMark: 256 * 1024 });
    res.on('close', () => stream.destroy());
    stream.on('error', () => { if (!res.headersSent) res.status(500).end(); else res.end(); });
    stream.pipe(res);
  }
});

app.delete('/api/library/:hash', (req, res) => {
  if (!requireAdmin(req, res)) return;
  const hash = safeTrackHash(req.params.hash);
  if (!hash || (!libraryTracks[hash] && !swarmTracks.has(hash))) {
    return res.status(404).json({ error: 'Трек не найден в библиотеке' });
  }
  const deletedAt = Date.now();
  purgeTrackLocally(hash, deletedAt);
  broadcastSwarm();
  // Immediately propagate deletion to all connected cluster nodes via WebSocket + schedule HTTP sync
  broadcastClusterPayload({
    type: 'cluster_track_deleted',
    hash,
    deletedAt,
    originNodeId: clusterManager.nodeId,
  });
  clusterManager.scheduleSync(200);
  res.json({ ok: true, clusterNodesNotified: clusterSockets.size });
});

// ==================== WEBSOCKET ====================

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });
  let currentPeer = null;

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type && String(msg.type).startsWith('cluster_')) {
      handleClusterSocketMessage(ws, msg);
      return;
    }

    if (msg.type === 'hello') {
      const peerId = String(msg.peerId || `peer-${Math.random().toString(36).slice(2, 10)}`);
      const rawToken = String(msg.authToken || '');
      const authedUser = getAuthUserFromToken(rawToken);
      const accountKey = authedUser
        ? `user:${authedUser.id}`
        : String(msg.accountKey || 'my-space').trim().toLowerCase() || 'my-space';
      currentPeer = {
        ws,
        peerId,
        authToken: authedUser ? rawToken : null,
        userId: authedUser ? authedUser.id : null,
        deviceName: authedUser ? authedUser.displayName : String(msg.deviceName || 'Устройство').slice(0, 48),
        deviceType: msg.deviceType === 'tv' ? 'tv' : msg.deviceType === 'mobile' ? 'mobile' : 'desktop',
        accountKey,
        roomCode: null,
        seeding: new Set(),
        leeching: new Set(),
        playbackState: null,
      };
      if (authedUser && sessions[rawToken] && msg.deviceName && sessions[rawToken].deviceType !== 'tv') {
        sessions[rawToken].deviceName = String(msg.deviceName).slice(0, 48);
        sessions[rawToken].lastSeenAt = Date.now();
      }
      peers.set(peerId, currentPeer);
      const bInfo = clusterManager.getBuildInfo();
      sendJson(ws, {
        type: 'welcome',
        peerId,
        serverTime: Date.now(),
        version: bInfo.version,
        buildHash: bInfo.buildHash,
      });
      sendJson(ws, { type: 'artists_update', artists });
      sendJson(ws, {
        type: 'playlists_update',
        space: accountKey,
        playlists: authedUser ? playlists.filter((p) => p.space === accountKey) : [],
      });
      sendJson(ws, {
        type: 'favorites_update',
        space: accountKey,
        favorites: authedUser ? favoritesBySpace[accountKey] || [] : [],
      });
      sendJson(ws, {
        type: 'dislikes_update',
        space: accountKey,
        dislikes: authedUser ? dislikesBySpace[accountKey] || [] : [],
      });
      broadcastSwarm();
      broadcastAccountDevices(accountKey);
      broadcastRoomList();
      return;
    }

    if (!currentPeer) return;

    switch (msg.type) {
      case 'time_ping': {
        sendJson(ws, {
          type: 'time_pong',
          clientSentAt: Number(msg.clientSentAt) || Date.now(),
          serverTime: Date.now(),
        });
        break;
      }

      case 'update_profile': {
        const prevAccount = currentPeer.accountKey;
        if (typeof msg.authToken !== 'undefined') {
          const rawToken = String(msg.authToken || '');
          const authedUser = getAuthUserFromToken(rawToken);
          currentPeer.authToken = authedUser ? rawToken : null;
          currentPeer.userId = authedUser ? authedUser.id : null;
          if (authedUser) {
            currentPeer.accountKey = `user:${authedUser.id}`;
            currentPeer.deviceName = authedUser.displayName;
          } else {
            currentPeer.accountKey = String(msg.accountKey || 'my-space').trim().toLowerCase() || 'my-space';
            if (msg.deviceName) currentPeer.deviceName = String(msg.deviceName).slice(0, 48);
          }
        } else {
          if (msg.deviceName) currentPeer.deviceName = String(msg.deviceName).slice(0, 48);
          if (msg.accountKey && !currentPeer.userId) {
            currentPeer.accountKey = String(msg.accountKey).trim().toLowerCase() || 'my-space';
          }
        }
        if (prevAccount !== currentPeer.accountKey) {
          broadcastAccountDevices(prevAccount);
        }
        broadcastAccountDevices(currentPeer.accountKey);
        if (currentPeer.userId) {
          broadcastSpacePlaylists(currentPeer.accountKey);
          broadcastSpaceFavorites(currentPeer.accountKey);
          broadcastSpaceDislikes(currentPeer.accountKey);
        } else {
          sendJson(ws, { type: 'playlists_update', space: currentPeer.accountKey, playlists: [] });
          sendJson(ws, { type: 'favorites_update', space: currentPeer.accountKey, favorites: [] });
          sendJson(ws, { type: 'dislikes_update', space: currentPeer.accountKey, dislikes: [] });
        }
        break;
      }

      case 'favorites_toggle': {
        if (!currentPeer.userId) {
          sendJson(ws, { type: 'room_error', message: 'Войди в аккаунт, чтобы лайкать треки' });
          break;
        }
        const hash = String(msg.hash || '').trim();
        if (!hash) break;
        const space = `user:${currentPeer.userId}`;
        const list = favoritesBySpace[space] || [];
        const exists = list.some((item) => item.hash === hash);
        favoritesBySpace[space] = exists
          ? list.filter((item) => item.hash !== hash)
          : [{ hash, addedAt: Date.now() }, ...list];
        saveJson(FILES.favorites, favoritesBySpace);
        broadcastSpaceFavorites(space);
        // Liking a track automatically removes any dislike on it
        if (!exists) {
          const dList = dislikesBySpace[space] || [];
          if (dList.includes(hash)) {
            dislikesBySpace[space] = dList.filter((h) => h !== hash);
            saveJson(FILES.dislikes, dislikesBySpace);
            broadcastSpaceDislikes(space);
          }
        }
        break;
      }

      case 'dislikes_add': {
        if (!currentPeer.userId) {
          sendJson(ws, { type: 'room_error', message: 'Войди в аккаунт, чтобы скрывать треки' });
          break;
        }
        const hash = String(msg.hash || '').trim();
        if (!hash) break;
        const space = `user:${currentPeer.userId}`;
        const list = dislikesBySpace[space] || [];
        if (!list.includes(hash)) {
          dislikesBySpace[space] = [...list, hash];
          saveJson(FILES.dislikes, dislikesBySpace);
        }
        broadcastSpaceDislikes(space);
        // Disliking a track automatically removes it from favorites (Мне нравится)
        const favList = favoritesBySpace[space] || [];
        if (favList.some((item) => item.hash === hash)) {
          favoritesBySpace[space] = favList.filter((item) => item.hash !== hash);
          saveJson(FILES.favorites, favoritesBySpace);
          broadcastSpaceFavorites(space);
        }
        break;
      }

      case 'dislikes_remove': {
        if (!currentPeer.userId) break;
        const hash = String(msg.hash || '').trim();
        if (!hash) break;
        const space = `user:${currentPeer.userId}`;
        const list = dislikesBySpace[space] || [];
        if (list.includes(hash)) {
          dislikesBySpace[space] = list.filter((h) => h !== hash);
          saveJson(FILES.dislikes, dislikesBySpace);
        }
        broadcastSpaceDislikes(space);
        break;
      }

      case 'dislikes_clear': {
        if (!currentPeer.userId) break;
        const space = `user:${currentPeer.userId}`;
        dislikesBySpace[space] = [];
        saveJson(FILES.dislikes, dislikesBySpace);
        broadcastSpaceDislikes(space);
        break;
      }

      case 'announce': {
        const tracks = Array.isArray(msg.tracks) ? msg.tracks : [];
        const canonicalHashes = new Set();

        for (const t of tracks) {
          if (!t.hash || isDemoTrackMeta(t)) continue;
          let targetHash = t.hash;
          let entry = swarmTracks.get(targetHash);

          if (!entry) {
            const sig = `${String(t.title || '').trim().toLowerCase()}|${String(t.artist || '').trim().toLowerCase()}|${Number(t.size) || 0}`;
            for (const [existingHash, existingEntry] of swarmTracks.entries()) {
              const existingSig = `${String(existingEntry.meta.title || '').trim().toLowerCase()}|${String(existingEntry.meta.artist || '').trim().toLowerCase()}|${Number(existingEntry.meta.size) || 0}`;
              if (existingSig === sig) {
                targetHash = existingHash;
                entry = existingEntry;
                break;
              }
            }
          }

          if (!entry) {
            entry = {
              meta: {
                hash: targetHash,
                title: String(t.title || 'Без названия').slice(0, 120),
                artist: String(t.artist || 'Неизвестный').slice(0, 120),
                artistId: t.artistId ? String(t.artistId) : undefined,
                duration: Number(t.duration) || 0,
                size: Number(t.size) || 0,
                mimeType: String(t.mimeType || 'audio/wav'),
                chunkSize: Number(t.chunkSize) || 32768,
                totalChunks: Number(t.totalChunks) || 1,
                vibe: String(t.vibe || 'chill'),
                bpm: Number(t.bpm) || 110,
                coverGradient: String(t.coverGradient || 'linear-gradient(145deg, #ff4d1a, #991b1b)'),
                hasCover: Boolean(t.hasCover || trackCoverRefs[targetHash] || t.coverHash),
                coverHash: trackCoverRefs[targetHash] || t.coverHash || undefined,
                waveformPeaks: Array.isArray(t.waveformPeaks) ? t.waveformPeaks.slice(0, 80) : [],
                isDemo: Boolean(t.isDemo),
              },
              seeders: new Set(),
              leechers: new Set(),
              addedAt: Date.now(),
            };
            swarmTracks.set(targetHash, entry);
          } else if (t.hasCover) {
            entry.meta.hasCover = true;
          }
          canonicalHashes.add(targetHash);
          entry.seeders.add(currentPeer.peerId);
          entry.leechers.delete(currentPeer.peerId);
          currentPeer.leeching.delete(targetHash);
        }

        for (const oldHash of currentPeer.seeding) {
          if (!canonicalHashes.has(oldHash)) {
            const entry = swarmTracks.get(oldHash);
            if (entry) {
              entry.seeders.delete(currentPeer.peerId);
              if (entry.seeders.size === 0 && entry.leechers.size === 0) {
                swarmTracks.delete(oldHash);
              }
            }
          }
        }
        currentPeer.seeding = canonicalHashes;
        broadcastSwarm();
        break;
      }

      case 'leech_status': {
        const { hash, active } = msg;
        const entry = swarmTracks.get(hash);
        if (entry) {
          if (active) {
            entry.leechers.add(currentPeer.peerId);
            currentPeer.leeching.add(hash);
          } else {
            entry.leechers.delete(currentPeer.peerId);
            currentPeer.leeching.delete(hash);
          }
          broadcastSwarm();
        }
        break;
      }

      case 'signal': {
        const target = peers.get(msg.toPeerId);
        if (target) {
          sendJson(target.ws, {
            type: 'signal',
            fromPeerId: currentPeer.peerId,
            signalType: msg.signalType,
            payload: msg.payload,
          });
        }
        break;
      }

      case 'relay_chunk_req': {
        const target = peers.get(msg.toPeerId);
        if (target) {
          sendJson(target.ws, {
            type: 'relay_chunk_req',
            fromPeerId: currentPeer.peerId,
            hash: msg.hash,
            index: msg.index,
          });
        }
        break;
      }

      case 'relay_chunk_res': {
        const target = peers.get(msg.toPeerId);
        if (target) {
          sendJson(target.ws, {
            type: 'relay_chunk_res',
            fromPeerId: currentPeer.peerId,
            hash: msg.hash,
            index: msg.index,
            data: msg.data,
          });
        }
        break;
      }

      case 'playback_report': {
        currentPeer.playbackState = msg.state || null;
        broadcastAccountDevices(currentPeer.accountKey);
        break;
      }

      case 'handoff_transfer': {
        const target = peers.get(msg.toPeerId);
        if (target && target.accountKey === currentPeer.accountKey) {
          sendJson(target.ws, {
            type: 'handoff_receive',
            fromPeerId: currentPeer.peerId,
            fromDeviceName: currentPeer.deviceName,
            state: msg.state,
          });
        }
        break;
      }

      case 'handoff_pull': {
        const target = peers.get(msg.fromPeerId);
        if (target && target.accountKey === currentPeer.accountKey) {
          sendJson(target.ws, {
            type: 'handoff_requested',
            toPeerId: currentPeer.peerId,
            toDeviceName: currentPeer.deviceName,
          });
        }
        break;
      }

      case 'remote_cmd': {
        const target = peers.get(msg.toPeerId);
        if (target && target.accountKey === currentPeer.accountKey) {
          sendJson(target.ws, {
            type: 'remote_cmd',
            fromPeerId: currentPeer.peerId,
            cmd: msg.cmd,
            value: msg.value,
          });
        }
        break;
      }

      case 'room_create': {
        leaveCurrentRoom(currentPeer);
        const code = generateRoomCode();
        const password = typeof msg.password === 'string' ? msg.password.trim().slice(0, 64) : '';
        const room = {
          code,
          name: String(msg.name || `Комната ${currentPeer.deviceName}`).trim().slice(0, 60) || 'Эфир SeedWave',
          hostPeerId: currentPeer.peerId,
          password,
          isPrivate: Boolean(msg.isPrivate),
          onlyHostControls: Boolean(msg.onlyHostControls),
          maxMembers: Math.max(0, Math.min(100, Number(msg.maxMembers) || 0)),
          members: new Set([currentPeer.peerId]),
          remoteMembers: new Map(),
          currentTrackHash: msg.currentTrackHash || null,
          isPlaying: Boolean(msg.isPlaying),
          position: Number(msg.position) || 0,
          updatedAt: Date.now(),
          revision: 1,
          queue: Array.isArray(msg.queue) ? msg.queue.slice(0, 50) : [],
          messages: [
            {
              id: `sys-${Date.now()}`,
              from: 'Система',
              text: `${currentPeer.deviceName} создал(а) комнату${password ? ' (защищена паролем 🔒)' : ''}`,
              ts: Date.now(),
              system: true,
            },
          ],
        };
        rooms.set(code, room);
        currentPeer.roomCode = code;
        broadcastRoom(room);
        broadcastRoomList();
        publishRoomToCluster(room);
        break;
      }

      case 'room_join': {
        const code = normalizeRoomCode(msg.code);
        const room = rooms.get(code);
        if (!room) {
          sendJson(ws, { type: 'room_error', message: `Комната ${code || '?'} не найдена` });
          break;
        }
        if (room.maxMembers > 0 && getRoomTotalMembers(room) >= room.maxMembers && !room.members.has(currentPeer.peerId)) {
          sendJson(ws, { type: 'room_error', message: `Комната «${room.name}» заполнена (${room.maxMembers}/${room.maxMembers})` });
          break;
        }
        if (room.password && !room.members.has(currentPeer.peerId)) {
          const provided = typeof msg.password === 'string' ? msg.password.trim() : '';
          if (provided !== room.password) {
            sendJson(ws, {
              type: 'room_auth_required',
              code: room.code,
              name: room.name,
              message: provided ? 'Неверный пароль от комнаты' : 'Для входа в эту комнату нужен пароль',
            });
            break;
          }
        }
        leaveCurrentRoom(currentPeer);
        room.members.add(currentPeer.peerId);
        currentPeer.roomCode = code;
        room.messages.push({
          id: `sys-${Date.now()}-${Math.random()}`,
          from: 'Система',
          text: `${currentPeer.deviceName} присоединился(лась)`,
          ts: Date.now(),
          system: true,
        });
        broadcastRoom(room);
        broadcastRoomList();
        publishRoomToCluster(room);
        break;
      }

      case 'room_update_settings': {
        if (!currentPeer.roomCode) break;
        const room = rooms.get(currentPeer.roomCode);
        if (!room) break;
        if (room.hostPeerId !== currentPeer.peerId) {
          sendJson(ws, { type: 'room_error', message: 'Менять настройки может только создатель комнаты' });
          break;
        }
        if (typeof msg.name === 'string' && msg.name.trim()) {
          room.name = msg.name.trim().slice(0, 60);
        }
        if (typeof msg.password === 'string') {
          room.password = msg.password.trim().slice(0, 64);
        } else if (msg.clearPassword) {
          room.password = '';
        }
        if (typeof msg.isPrivate === 'boolean') room.isPrivate = msg.isPrivate;
        if (typeof msg.onlyHostControls === 'boolean') room.onlyHostControls = msg.onlyHostControls;
        if (typeof msg.maxMembers === 'number') room.maxMembers = Math.max(0, Math.min(100, msg.maxMembers));
        room.revision = (Number(room.revision) || 1) + 1;

        room.messages.push({
          id: `sys-${Date.now()}-${Math.random()}`,
          from: 'Система',
          text: `${currentPeer.deviceName} обновил(а) настройки комнаты`,
          ts: Date.now(),
          system: true,
        });
        broadcastRoom(room);
        broadcastRoomList();
        publishRoomToCluster(room);
        break;
      }

      case 'room_leave': {
        leaveCurrentRoom(currentPeer);
        sendJson(ws, { type: 'room_left' });
        break;
      }

      case 'room_sync': {
        if (!currentPeer.roomCode) break;
        const room = rooms.get(currentPeer.roomCode);
        if (!room) break;
        if (room.onlyHostControls && room.hostPeerId !== currentPeer.peerId) {
          sendJson(ws, { type: 'room_error', message: 'Включён DJ-режим: управлять воспроизведением может только создатель' });
          break;
        }
        const prevTrackHash = room.currentTrackHash;
        const wasPlaying = room.isPlaying;
        if (typeof msg.currentTrackHash !== 'undefined') room.currentTrackHash = msg.currentTrackHash;
        if (typeof msg.isPlaying === 'boolean') room.isPlaying = msg.isPlaying;
        if (typeof msg.position === 'number') room.position = msg.position;
        const trackChanged = prevTrackHash !== room.currentTrackHash;
        if (trackChanged && Array.isArray(room.queue) && room.queue.length > 0) {
          // Remove the track that just started playing (and the previous track if still listed) from the upcoming queue
          room.queue = room.queue.filter((h) => h !== room.currentTrackHash && h !== prevTrackHash);
          if (room.queueVotes) {
            if (room.currentTrackHash) delete room.queueVotes[room.currentTrackHash];
            if (prevTrackHash) delete room.queueVotes[prevTrackHash];
          }
        }
        const startingFresh = room.isPlaying && (trackChanged || !wasPlaying);
        // Coordinated 260ms future launch timestamp when >1 device is in the room so EVERY device hits beat #1 simultaneously!
        const leadMs = startingFresh && !msg.force && getRoomTotalMembers(room) > 1 ? 260 : 0;
        room.updatedAt = Date.now() + leadMs;
        room.revision = (Number(room.revision) || 1) + 1;
        if (msg.force) {
          room.syncNonce = (Number(room.syncNonce) || 0) + 1;
        }
        broadcastRoom(room);
        broadcastRoomList();
        publishRoomToCluster(room);
        break;
      }

      case 'room_request_sync': {
        if (!currentPeer.roomCode) break;
        const room = rooms.get(currentPeer.roomCode);
        if (!room) break;
        const host = peers.get(room.hostPeerId);
        if (host && host.peerId !== currentPeer.peerId && host.ws.readyState === WebSocket.OPEN) {
          sendJson(host.ws, { type: 'room_host_report_request', code: room.code });
        } else if (!host && room.remoteMembers && room.remoteMembers.has(room.hostPeerId)) {
          broadcastClusterPayload({
            type: 'cluster_room_host_report_request',
            originNodeId: clusterManager.nodeId,
            code: room.code,
          });
        } else {
          room.syncNonce = (Number(room.syncNonce) || 0) + 1;
          room.revision = (Number(room.revision) || 1) + 1;
          broadcastRoom(room);
          publishRoomToCluster(room);
        }
        break;
      }

      case 'room_queue_add': {
        if (!currentPeer.roomCode) break;
        const room = rooms.get(currentPeer.roomCode);
        if (!room || !msg.hash) break;
        if (!room.queueVotes) room.queueVotes = {};
        if (!room.queue.includes(msg.hash)) room.queue.push(msg.hash);
        // Auto-vote for the track you just added
        const voters = new Set(room.queueVotes[msg.hash] || []);
        voters.add(currentPeer.peerId);
        room.queueVotes[msg.hash] = Array.from(voters);
        room.queue.sort((a, b) => (room.queueVotes[b]?.length || 0) - (room.queueVotes[a]?.length || 0));
        room.revision = (Number(room.revision) || 1) + 1;
        broadcastRoom(room);
        publishRoomToCluster(room);
        break;
      }

      case 'room_vote_skip': {
        if (!currentPeer.roomCode) break;
        const room = rooms.get(currentPeer.roomCode);
        if (!room || !room.currentTrackHash) break;
        if (!room.skipVotes || room.skipVotesTrackHash !== room.currentTrackHash) {
          room.skipVotes = [];
          room.skipVotesTrackHash = room.currentTrackHash;
        }
        const voters = new Set(room.skipVotes);
        if (voters.has(currentPeer.peerId)) voters.delete(currentPeer.peerId);
        else voters.add(currentPeer.peerId);
        room.skipVotes = Array.from(voters);
        const totalMembers = Math.max(1, getRoomTotalMembers(room));
        const needed = Math.floor(totalMembers / 2) + 1;
        if (room.skipVotes.length >= needed) {
          const nextHash = room.queue.shift() || null;
          room.skipVotes = [];
          room.skipVotesTrackHash = nextHash;
          if (nextHash) {
            room.currentTrackHash = nextHash;
            room.position = 0;
            room.isPlaying = true;
            room.updatedAt = Date.now();
          }
          const notice = JSON.stringify({
            type: 'room_chat_msg',
            msg: {
              id: `skip-${Date.now()}`,
              from: 'Система',
              text: nextHash ? '⏭️ Большинство проголосовало за пропуск трека' : '⏭️ Голосование за пропуск прошло (очередь пуста)',
              ts: Date.now(),
            },
          });
          for (const pid of room.members) {
            const p = peers.get(pid);
            if (p && p.ws.readyState === WebSocket.OPEN) p.ws.send(notice);
          }
        }
        room.revision = (Number(room.revision) || 1) + 1;
        broadcastRoom(room);
        publishRoomToCluster(room);
        break;
      }

      case 'room_vote_track': {
        if (!currentPeer.roomCode) break;
        const room = rooms.get(currentPeer.roomCode);
        if (!room || !msg.hash) break;
        if (!room.queueVotes) room.queueVotes = {};
        if (!room.queue.includes(msg.hash)) room.queue.push(msg.hash);
        const voters = new Set(room.queueVotes[msg.hash] || []);
        if (voters.has(currentPeer.peerId)) voters.delete(currentPeer.peerId);
        else voters.add(currentPeer.peerId);
        room.queueVotes[msg.hash] = Array.from(voters);
        room.queue.sort((a, b) => (room.queueVotes[b]?.length || 0) - (room.queueVotes[a]?.length || 0));
        room.revision = (Number(room.revision) || 1) + 1;
        broadcastRoom(room);
        publishRoomToCluster(room);
        break;
      }

      case 'room_react': {
        if (!currentPeer.roomCode) break;
        const room = rooms.get(currentPeer.roomCode);
        if (!room) break;
        const reactionObj = {
          type: 'room_reaction',
          emoji: String(msg.emoji || '🔥').slice(0, 8),
          from: currentPeer.deviceName,
          id: `${Date.now()}-${Math.random()}`,
        };
        const reactionPayload = JSON.stringify(reactionObj);
        for (const pid of room.members) {
          const p = peers.get(pid);
          if (p && p.ws.readyState === WebSocket.OPEN) p.ws.send(reactionPayload);
        }
        broadcastClusterPayload({
          type: 'cluster_room_reaction',
          originNodeId: clusterManager.nodeId,
          code: room.code,
          reaction: reactionObj,
        });
        break;
      }

      case 'room_chat': {
        if (!currentPeer.roomCode) break;
        const room = rooms.get(currentPeer.roomCode);
        if (!room || !msg.text) break;
        if (currentPeer.accountKey && String(currentPeer.accountKey).startsWith('user:')) {
          const chatUid = String(currentPeer.accountKey).slice(5);
          const chatUser = users.find((u) => u.id === chatUid);
          if (chatUser && chatUser.chatMuted && !isAdminUser(chatUser)) {
            sendJson(ws, { type: 'room_error', message: 'Администратор отключил вам доступ к чату комнат' });
            break;
          }
        }
        room.messages.push({
          id: `msg-${Date.now()}-${Math.random()}`,
          from: currentPeer.deviceName,
          text: String(msg.text).slice(0, 240),
          ts: Date.now(),
        });
        if (room.messages.length > 60) room.messages = room.messages.slice(-60);
        broadcastRoom(room);
        publishRoomToCluster(room);
        break;
      }
    }
  });

  ws.on('close', () => {
    if (ws.isCluster) {
      handleClusterSocketClose(ws);
      return;
    }
    if (!currentPeer) return;
    const { peerId, accountKey } = currentPeer;
    leaveCurrentRoom(currentPeer);
    for (const hash of currentPeer.seeding) {
      const entry = swarmTracks.get(hash);
      if (entry) {
        entry.seeders.delete(peerId);
        if (entry.seeders.size === 0 && entry.leechers.size === 0) swarmTracks.delete(hash);
      }
    }
    for (const hash of currentPeer.leeching) {
      const entry = swarmTracks.get(hash);
      if (entry) {
        entry.leechers.delete(peerId);
        if (entry.seeders.size === 0 && entry.leechers.size === 0) swarmTracks.delete(hash);
      }
    }
    peers.delete(peerId);
    broadcastSwarm();
    broadcastAccountDevices(accountKey);
  });
});

// Prune dead/stale mobile WebSocket connections every 15s
setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 15000);

// Serve built frontend in production with in-memory Gzip + immutable asset caching (4x faster on mobile 4G/5G!)
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const gzipAssetCache = new Map();
if (fs.existsSync(DIST_DIR)) {
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
    const acceptEnc = String(req.headers['accept-encoding'] || '');
    if (!acceptEnc.includes('gzip')) return next();
    const rel = req.path === '/' ? '/index.html' : req.path;
    if (!/\.(js|css|html|svg|json|webmanifest)$/i.test(rel)) return next();
    const fullPath = path.join(DIST_DIR, rel.replace(/^\/+/, ''));
    if (!fullPath.startsWith(DIST_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
      return next();
    }
    try {
      let cached = gzipAssetCache.get(fullPath);
      const mtime = fs.statSync(fullPath).mtimeMs;
      if (!cached || cached.mtime !== mtime) {
        const raw = fs.readFileSync(fullPath);
        if (gzipAssetCache.size >= 40) gzipAssetCache.clear();
        cached = { mtime, gz: zlib.gzipSync(raw, { level: 6 }) };
        gzipAssetCache.set(fullPath, cached);
      }
      const ext = path.extname(fullPath).toLowerCase();
      const mimeMap = {
        '.js': 'application/javascript; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.html': 'text/html; charset=utf-8',
        '.svg': 'image/svg+xml',
        '.json': 'application/json; charset=utf-8',
        '.webmanifest': 'application/manifest+json; charset=utf-8',
      };
      res.setHeader('Content-Type', mimeMap[ext] || 'application/octet-stream');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      if (rel.startsWith('/assets/')) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else if (ext === '.html') {
        res.setHeader('Cache-Control', 'no-cache');
      }
      res.setHeader('Content-Length', cached.gz.length);
      return res.end(cached.gz);
    } catch {
      return next();
    }
  });
  app.use(
    '/assets',
    express.static(path.join(DIST_DIR, 'assets'), {
      maxAge: '365d',
      immutable: true,
    })
  );
  app.use(express.static(DIST_DIR));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

// ==================== AUTO-WATCH MUSIC FOLDER (C:\Users\...\Downloads\Music) ====================
const MUSIC_WATCH_DIR =
  process.env.SEEDWAVE_MUSIC_DIR ||
  path.join(os.homedir(), 'Downloads', 'Music');
const WATCH_AUDIO_RE = /\.(mp3|m4a|flac|wav|ogg|opus|aac|webm)$/i;
const watchedFileSig = new Map(); // fullPath -> `${size}:${mtimeMs}`
let musicScanRunning = false;
let musicScanTimer = null;

function getWatchMimeType(filename) {
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.m4a' || ext === '.mp4' || ext === '.aac') return 'audio/mp4';
  if (ext === '.flac') return 'audio/flac';
  if (ext === '.ogg' || ext === '.opus') return 'audio/ogg';
  if (ext === '.wav') return 'audio/wav';
  if (ext === '.webm') return 'audio/webm';
  return 'audio/mpeg';
}

function estimateWatchDuration(buf, filename) {
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.mp3') {
    let offset = 0;
    if (buf.length > 10 && buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
      const size =
        ((buf[6] & 0x7f) << 21) |
        ((buf[7] & 0x7f) << 14) |
        ((buf[8] & 0x7f) << 7) |
        (buf[9] & 0x7f);
      offset = 10 + size;
    }
    const bitratesV1L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
    const sampleRatesV1 = [44100, 48000, 32000, 0];
    const limit = Math.min(buf.length - 4, offset + 16384);
    for (let i = offset; i < limit; i++) {
      if (buf[i] === 0xff && (buf[i + 1] & 0xe0) === 0xe0) {
        const versionBits = (buf[i + 1] >> 3) & 0x03;
        const layerBits = (buf[i + 1] >> 1) & 0x03;
        const brIdx = (buf[i + 2] >> 4) & 0x0f;
        const srIdx = (buf[i + 2] >> 2) & 0x03;
        if (versionBits === 3 && layerBits === 1 && brIdx > 0 && brIdx < 15 && srIdx < 3) {
          const kbps = bitratesV1L3[brIdx];
          const sr = sampleRatesV1[srIdx];
          for (const xOff of [i + 36, i + 21]) {
            if (xOff + 12 < buf.length) {
              const tag = buf.toString('ascii', xOff, xOff + 4);
              if (tag === 'Xing' || tag === 'Info') {
                const flags = buf.readUInt32BE(xOff + 4);
                if (flags & 0x01) {
                  const frames = buf.readUInt32BE(xOff + 8);
                  if (frames > 0 && sr > 0) return Number(((frames * 1152) / sr).toFixed(2));
                }
              }
            }
          }
          const audioBytes = Math.max(1, buf.length - i);
          return Number(((audioBytes * 8) / (kbps * 1000)).toFixed(2));
        }
      }
    }
    return Number(((buf.length * 8) / (256 * 1000)).toFixed(2));
  }
  const kbps = ext === '.flac' ? 850 : ext === '.opus' || ext === '.ogg' ? 160 : 256;
  return Math.max(15, Number(((buf.length * 8) / (kbps * 1000)).toFixed(2)));
}

function makeWatchPeaks(seedHex) {
  const peaks = [];
  for (let i = 0; i < 8; i++) {
    const byte = parseInt(seedHex.slice((i * 4) % seedHex.length, ((i * 4) % seedHex.length) + 2), 16) || 120;
    peaks.push(Math.round((0.22 + ((byte % 100) / 100) * 0.72) * 100) / 100);
  }
  return peaks;
}

function saveWatchMediaFile(buf, ext, prefix = 'cov') {
  const cleanExt = ext.replace(/^\./, '').toLowerCase() === 'jpeg' ? 'jpg' : ext.replace(/^\./, '').toLowerCase();
  const cHash = `${prefix}-${crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16)}`;
  const filename = `${cHash}.${cleanExt}`;
  const fullPath = path.join(MEDIA_DIR, filename);
  if (!fs.existsSync(fullPath)) {
    fs.writeFileSync(fullPath, buf);
  }
  coverFiles[cHash] = filename;
  return { coverHash: cHash, filename, mediaUrl: `/api/media/${filename}` };
}

function findWatchCoverInDir(dirPath) {
  for (const name of ['cover.jpg', 'cover.jpeg', 'cover.png', 'cover.webp', 'folder.jpg']) {
    const p = path.join(dirPath, name);
    if (fs.existsSync(p)) {
      try {
        const buf = fs.readFileSync(p);
        if (buf.length > 0) return saveWatchMediaFile(buf, path.extname(name), 'cov');
      } catch {}
    }
  }
  return null;
}

function cleanWatchTrackTitle(filename, artistName) {
  const escaped = artistName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const reArtist = new RegExp(`^${escaped}\\s*[-–—]\\s*`, 'i');
  return filename
    .replace(/\.[^.]+$/, '')
    .replace(/^\d+\s*[-._)]\s*/, '')
    .replace(reArtist, '')
    .trim();
}

function scanMusicWatchFolder(forceFull = false) {
  if (musicScanRunning) return { ok: true, skipped: true };
  if (!fs.existsSync(MUSIC_WATCH_DIR)) return { ok: true, missingDir: true };
  musicScanRunning = true;

  let newTracks = 0;
  let newArtists = 0;
  let updatedPhotos = 0;
  let newPlaylists = 0;
  let needsRetrySoon = false;
  let libDirty = false;
  let artDirty = false;
  let covDirty = false;
  let plDirty = false;
  let bindDirty = false;
  const touchedArtistNames = [];

  try {
    const primaryAdmin = users.find((u) => isSuperAdminUser(u)) || users.find((u) => isAdminUser(u)) || users[0];
    const ownerUserId = primaryAdmin?.id || 'server-auto';
    const ownerSpace = primaryAdmin ? `user:${primaryAdmin.id}` : null;

    const artistDirs = fs
      .readdirSync(MUSIC_WATCH_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort((a, b) => a.localeCompare(b, 'ru', { numeric: true }));

    for (const artistName of artistDirs) {
      const artistDir = path.join(MUSIC_WATCH_DIR, artistName);
      let entries;
      try {
        entries = fs.readdirSync(artistDir, { withFileTypes: true });
      } catch {
        continue;
      }

      const albumDirs = entries
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .sort((a, b) => a.localeCompare(b, 'ru', { numeric: true }));
      const rootAudioFiles = entries
        .filter((d) => !d.isDirectory() && WATCH_AUDIO_RE.test(d.name))
        .map((d) => d.name)
        .sort((a, b) => a.localeCompare(b, 'ru', { numeric: true }));

      let artistRec = artists.find((a) => a.name.trim().toLowerCase() === artistName.trim().toLowerCase());

      // Check artist.png (wavePhotoUrl)
      const artistPngPath = path.join(artistDir, 'artist.png');
      let pendingWavePhotoUrl = artistRec?.wavePhotoUrl;
      if (fs.existsSync(artistPngPath)) {
        try {
          const st = fs.statSync(artistPngPath);
          const sig = `${st.size}:${Math.floor(st.mtimeMs)}`;
          if (Date.now() - st.mtimeMs < 2000 && !forceFull) {
            needsRetrySoon = true;
          } else if (forceFull || watchedFileSig.get(artistPngPath) !== sig || !artistRec?.wavePhotoUrl) {
            const buf = fs.readFileSync(artistPngPath);
            if (buf.length > 0) {
              const saved = saveWatchMediaFile(buf, 'png', 'wave');
              pendingWavePhotoUrl = saved.mediaUrl;
              watchedFileSig.set(artistPngPath, sig);
              covDirty = true;
              if (artistRec && artistRec.wavePhotoUrl !== saved.mediaUrl) {
                artistRec.wavePhotoUrl = saved.mediaUrl;
                artDirty = true;
                updatedPhotos++;
              }
            }
          }
        } catch {}
      }

      // Quickly check if any audio file in this artist folder is new/changed (avoid reading unchanged files)
      const folderJobs = [];
      if (rootAudioFiles.length > 0) folderJobs.push({ folderPath: artistDir, files: rootAudioFiles, playlistName: null });
      for (const alb of albumDirs) {
        const albPath = path.join(artistDir, alb);
        try {
          const albFiles = fs
            .readdirSync(albPath)
            .filter((f) => WATCH_AUDIO_RE.test(f))
            .sort((a, b) => a.localeCompare(b, 'ru', { numeric: true }));
          if (albFiles.length > 0) folderJobs.push({ folderPath: albPath, files: albFiles, playlistName: alb });
        } catch {}
      }

      let artistHasNewAudio = false;
      for (const job of folderJobs) {
        for (const f of job.files) {
          const fp = path.join(job.folderPath, f);
          try {
            const st = fs.statSync(fp);
            const sig = `${st.size}:${Math.floor(st.mtimeMs)}`;
            if (Date.now() - st.mtimeMs < 2500 && !forceFull) {
              needsRetrySoon = true;
              continue;
            }
            if (forceFull || watchedFileSig.get(fp) !== sig) {
              artistHasNewAudio = true;
              break;
            }
          } catch {}
        }
        if (artistHasNewAudio) break;
      }

      if (!artistHasNewAudio && artistRec) continue;

      // Lazy cover lookup only when artist is new or has new audio
      let artistCoverObj = findWatchCoverInDir(artistDir);
      if (!artistCoverObj) {
        for (const alb of albumDirs) {
          artistCoverObj = findWatchCoverInDir(path.join(artistDir, alb));
          if (artistCoverObj) break;
        }
      }
      if (artistCoverObj) covDirty = true;

      if (!artistRec) {
        artistRec = {
          id: `art-${crypto.randomBytes(4).toString('hex')}`,
          name: artistName,
          bio: '',
          avatarDataUrl: artistCoverObj?.mediaUrl || undefined,
          wavePhotoUrl: pendingWavePhotoUrl || undefined,
          vibe: 'energy',
          createdAt: Date.now(),
          createdBy: ownerUserId,
        };
        artists.push(artistRec);
        artDirty = true;
        newArtists++;
      } else if (!artistRec.avatarDataUrl && artistCoverObj?.mediaUrl) {
        artistRec.avatarDataUrl = artistCoverObj.mediaUrl;
        artDirty = true;
      }

      let addedForThisArtist = 0;

      for (const job of folderJobs) {
        const covObj = findWatchCoverInDir(job.folderPath) || artistCoverObj;
        const coverHash = covObj?.coverHash || null;
        if (covObj) covDirty = true;
        const folderHashes = [];

        for (const file of job.files) {
          const fp = path.join(job.folderPath, file);
          let st;
          try {
            st = fs.statSync(fp);
          } catch {
            continue;
          }
          if (st.size < 1024) continue;
          if (Date.now() - st.mtimeMs < 2500 && !forceFull) {
            needsRetrySoon = true;
            continue;
          }
          const sig = `${st.size}:${Math.floor(st.mtimeMs)}`;
          if (!forceFull && watchedFileSig.get(fp) === sig) continue;

          let buf;
          try {
            buf = fs.readFileSync(fp);
          } catch {
            continue;
          }
          const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 32);
          watchedFileSig.set(fp, sig);
          folderHashes.push(hash);

          const destBin = path.join(LIBRARY_FILES_DIR, `${hash}.bin`);
          if (!fs.existsSync(destBin)) {
            fs.writeFileSync(destBin, buf);
          }

          if (!libraryTracks[hash]) {
            const title = cleanWatchTrackTitle(file, artistName);
            const duration = estimateWatchDuration(buf, file);
            const chunkSize = 32768;
            const meta = {
              hash,
              title,
              artist: artistName,
              artistId: artistRec.id,
              duration,
              size: buf.length,
              mimeType: getWatchMimeType(file),
              chunkSize,
              totalChunks: Math.max(1, Math.ceil(buf.length / chunkSize)),
              vibe: 'energy',
              bpm: 116,
              coverGradient: 'linear-gradient(145deg, #ff4d1a 0%, #991b1b 55%, #181012 100%)',
              hasCover: Boolean(coverHash),
              coverHash: coverHash || undefined,
              waveformPeaks: makeWatchPeaks(hash),
              uploadedBy: ownerUserId,
            };
            libraryTracks[hash] = meta;
            if (!swarmTracks.has(hash)) {
              swarmTracks.set(hash, {
                meta,
                seeders: new Set([SERVER_SEED_ID]),
                leechers: new Set(),
                addedAt: Date.now(),
              });
            } else {
              swarmTracks.get(hash).seeders.add(SERVER_SEED_ID);
            }
            if (deletedTracks[hash]) {
              delete deletedTracks[hash];
              saveJson(FILES.deletedTracks, deletedTracks);
            }
            newTracks++;
            addedForThisArtist++;
            libDirty = true;
          }

          if (coverHash && !trackCoverRefs[hash]) {
            trackCoverRefs[hash] = coverHash;
            covDirty = true;
          }
          if (!trackBindings[hash]) {
            trackBindings[hash] = { artistId: artistRec.id, artist: artistName };
            bindDirty = true;
          }
        }

        if (ownerSpace && job.playlistName && folderHashes.length >= 2) {
          const existingPl = playlists.find(
            (p) =>
              p.space === ownerSpace &&
              p.name.trim().toLowerCase() === job.playlistName.trim().toLowerCase() &&
              (p.description || '').toLowerCase().includes(artistName.toLowerCase())
          );
          if (existingPl) {
            const merged = Array.from(new Set([...(existingPl.trackHashes || []), ...folderHashes]));
            if (merged.length !== (existingPl.trackHashes || []).length) {
              existingPl.trackHashes = merged;
              existingPl.updatedAt = Date.now();
              plDirty = true;
            }
          } else {
            playlists.push({
              id: `pl-${crypto.randomBytes(4).toString('hex')}`,
              space: ownerSpace,
              name: job.playlistName,
              description: `Альбом • ${artistName}`,
              coverDataUrl: covObj?.mediaUrl || undefined,
              coverGradient: 'linear-gradient(135deg, #ff4d1a, #7f1d1d)',
              trackHashes: folderHashes,
              createdAt: Date.now(),
              updatedAt: Date.now(),
            });
            plDirty = true;
            newPlaylists++;
          }
        }
      }

      if (addedForThisArtist > 0) {
        touchedArtistNames.push(`${artistName} (+${addedForThisArtist})`);
      }
    }

    if (libDirty) saveJson(FILES.library, libraryTracks);
    if (artDirty) {
      saveJson(FILES.artists, artists);
      broadcastArtists();
    }
    if (covDirty) saveCoversStore();
    if (bindDirty) saveJson(FILES.trackBindings, trackBindings);
    if (plDirty && ownerSpace) {
      saveJson(FILES.playlists, playlists);
      broadcastSpacePlaylists(ownerSpace);
    }
    if (libDirty || newTracks > 0) {
      broadcastSwarm();
    }

    if (newTracks > 0 || newArtists > 0 || updatedPhotos > 0) {
      const msg = `📥 Авто-импорт Music: +${newTracks} трек., +${newArtists} арт., фото=${updatedPhotos}${
        touchedArtistNames.length > 0 ? ` (${touchedArtistNames.slice(0, 6).join(', ')})` : ''
      }`;
      console.log(msg);
      pushAdminLog('info', msg);
    }
  } catch (err) {
    console.error('Music folder watch scan error:', err.message);
  } finally {
    musicScanRunning = false;
    if (needsRetrySoon) {
      scheduleMusicScan(4500);
    }
  }

  return { ok: true, newTracks, newArtists, updatedPhotos, newPlaylists };
}

function scheduleMusicScan(delayMs = 4500) {
  if (musicScanTimer) clearTimeout(musicScanTimer);
  musicScanTimer = setTimeout(() => {
    musicScanTimer = null;
    scanMusicWatchFolder(false);
  }, delayMs);
}

function startMusicFolderWatcher() {
  if (!fs.existsSync(MUSIC_WATCH_DIR)) {
    console.log(`📁 Music watch folder not found (skipped): ${MUSIC_WATCH_DIR}`);
    return;
  }
  // Prime file signatures quickly without reading file bytes (0ms overhead for already imported files!)
  try {
    const artistDirs = fs.readdirSync(MUSIC_WATCH_DIR, { withFileTypes: true }).filter((d) => d.isDirectory());
    const knownArtists = new Set(artists.map((a) => a.name.trim().toLowerCase()));
    for (const d of artistDirs) {
      const aDir = path.join(MUSIC_WATCH_DIR, d.name);
      const artistKnown = knownArtists.has(d.name.trim().toLowerCase());
      if (!artistKnown) continue; // Leave unknown artist unprimed so initial scan imports it!
      const walkPrime = (dir) => {
        for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
          const fp = path.join(dir, ent.name);
          if (ent.isDirectory()) walkPrime(fp);
          else if (WATCH_AUDIO_RE.test(ent.name) || ent.name.toLowerCase() === 'artist.png') {
            try {
              const st = fs.statSync(fp);
              watchedFileSig.set(fp, `${st.size}:${Math.floor(st.mtimeMs)}`);
            } catch {}
          }
        }
      };
      try { walkPrime(aDir); } catch {}
    }
  } catch {}

  // Run one lightweight check 3s after boot to catch any newly added artist folders
  scheduleMusicScan(3000);

  // Native Windows recursive filesystem watcher
  try {
    fs.watch(MUSIC_WATCH_DIR, { recursive: true }, (_eventType, filename) => {
      if (!filename) return;
      if (WATCH_AUDIO_RE.test(filename) || /artist\.png|cover\.(jpg|jpeg|png|webp)/i.test(filename) || !path.extname(filename)) {
        scheduleMusicScan(5000);
      }
    });
    console.log(`👀 Auto-watching Music folder: ${MUSIC_WATCH_DIR}`);
  } catch (err) {
    console.warn(`⚠️ fs.watch fallback to polling for ${MUSIC_WATCH_DIR}:`, err.message);
  }

  // Fallback periodic poll every 30s (catches network copies/moves that don't emit fs.watch)
  setInterval(() => {
    scanMusicWatchFolder(false);
  }, 30000);
}

app.post('/api/admin/scan-music-folder', (req, res) => {
  const admin = requireAdmin(req, res);
  if (!admin) return;
  const result = scanMusicWatchFolder(true);
  res.json(result);
});

// Clean up any leftover references to already-deleted / missing tracks across all stores
function cleanupOrphanDeletedTrackRefs() {
  const validHashes = new Set(Object.keys(libraryTracks));
  const isDead = (h) => !h || Boolean(deletedTracks[h]) || !validHashes.has(h);
  let removedFavs = 0;
  let removedDislikes = 0;
  let removedPlTracks = 0;
  let removedEmptyAlbums = 0;
  let removedBindings = 0;
  let removedCoverRefs = 0;
  let removedStats = 0;

  let favChanged = false;
  for (const [space, list] of Object.entries(favoritesBySpace)) {
    if (!Array.isArray(list)) continue;
    const filtered = list.filter((it) => it && !isDead(it.hash));
    if (filtered.length !== list.length) {
      removedFavs += list.length - filtered.length;
      favoritesBySpace[space] = filtered;
      favChanged = true;
    }
  }
  if (favChanged) saveJson(FILES.favorites, favoritesBySpace);

  let disChanged = false;
  for (const [space, list] of Object.entries(dislikesBySpace)) {
    if (!Array.isArray(list)) continue;
    const filtered = list.filter((h) => !isDead(h));
    if (filtered.length !== list.length) {
      removedDislikes += list.length - filtered.length;
      dislikesBySpace[space] = filtered;
      disChanged = true;
    }
  }
  if (disChanged) saveJson(FILES.dislikes, dislikesBySpace);

  let plChanged = false;
  const cleanedPls = [];
  for (const pl of playlists) {
    if (Array.isArray(pl.trackHashes)) {
      const before = pl.trackHashes.length;
      const filtered = pl.trackHashes.filter((h) => !isDead(h));
      if (filtered.length !== before) {
        removedPlTracks += before - filtered.length;
        pl.trackHashes = filtered;
        plChanged = true;
      }
      if (pl.artistId && pl.trackHashes.length === 0) {
        removedEmptyAlbums++;
        plChanged = true;
        continue;
      }
    }
    cleanedPls.push(pl);
  }
  if (plChanged) {
    playlists = cleanedPls;
    saveJson(FILES.playlists, playlists);
  }

  let bindChanged = false;
  for (const h of Object.keys(trackBindings)) {
    if (isDead(h)) {
      delete trackBindings[h];
      removedBindings++;
      bindChanged = true;
    }
  }
  if (bindChanged) saveJson(FILES.trackBindings, trackBindings);

  let covChanged = false;
  for (const h of Object.keys(trackCoverRefs)) {
    if (isDead(h)) {
      delete trackCoverRefs[h];
      removedCoverRefs++;
      covChanged = true;
    }
  }
  if (covChanged) saveCoversStore();

  let stChanged = false;
  for (const st of Object.values(statsBySpace || {})) {
    if (st?.trackSeconds) {
      for (const h of Object.keys(st.trackSeconds)) {
        if (isDead(h)) {
          delete st.trackSeconds[h];
          removedStats++;
          stChanged = true;
        }
      }
    }
    if (st?.lastPlayedAt) {
      for (const h of Object.keys(st.lastPlayedAt)) {
        if (isDead(h)) {
          delete st.lastPlayedAt[h];
          stChanged = true;
        }
      }
    }
  }
  if (stChanged) saveJson(FILES.stats, statsBySpace);

  const total = removedFavs + removedDislikes + removedPlTracks + removedEmptyAlbums + removedBindings + removedCoverRefs + removedStats;
  if (total > 0) {
    console.log(
      `🧹 Cleaned deleted track refs: favs=${removedFavs}, dislikes=${removedDislikes}, playlists=${removedPlTracks}, emptyAlbums=${removedEmptyAlbums}, bindings=${removedBindings}, covers=${removedCoverRefs}, stats=${removedStats}`
    );
  }
}

cleanupOrphanDeletedTrackRefs();

server.listen(PORT, '0.0.0.0', () => {
  const ips = getLocalIPs();
  console.log(`\n🌊 SeedWave P2P Server v2.0 running on http://localhost:${PORT}`);
  if (ips.length > 0) {
    console.log(`📱 Open on phone (same Wi-Fi): ${ips.map((ip) => `http://${ip}:${PORT}`).join(', ')}`);
  }
  startMusicFolderWatcher();

  // Background gentle LRC lyrics prefetcher (1 track every 45s so lyrics open instantaneously!)
  let bgLyricsCursor = 0;
  setInterval(async () => {
    try {
      const all = Object.values(libraryTracks);
      if (all.length === 0) return;
      for (let tries = 0; tries < 6; tries++) {
        const tr = all[bgLyricsCursor % all.length];
        bgLyricsCursor++;
        if (!tr || !tr.title) continue;
        const cleanTitle = tr.title.replace(/\s*[\(\[].*?[\)\]]\s*/g, ' ').replace(/\s+/g, ' ').trim();
        const durBucket = tr.duration > 0 ? Math.round(tr.duration / 3) * 3 : 0;
        const cacheKey = `v2::${(tr.artist || '').trim().toLowerCase()}::${cleanTitle.toLowerCase()}::${durBucket}`;
        if (lyricsCache[cacheKey]) continue;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4500);
        try {
          const qs = new URLSearchParams({ artist_name: tr.artist || '', track_name: cleanTitle });
          if (tr.duration > 0) qs.set('duration', String(Math.round(tr.duration)));
          const r = await fetch(`https://lrclib.net/api/get?${qs.toString()}`, { signal: controller.signal });
          clearTimeout(timer);
          if (r.ok) {
            const d = await r.json();
            const synced = d?.syncedLyrics ? parseLrc(d.syncedLyrics) : [];
            const plain = d?.plainLyrics || null;
            lyricsCache[cacheKey] = { synced, plain, source: 'lrclib-bg' };
            saveLyricsCache();
          } else if (r.status === 404) {
            lyricsCache[cacheKey] = { synced: [], plain: null, source: 'none' };
            saveLyricsCache();
          }
        } catch {
          clearTimeout(timer);
        }
        break;
      }
    } catch {}
  }, 45000);

  // Scheduled daily orphan cover cleanup (runs once every 24h)
  setInterval(() => {
    try {
      const activeHashes = new Set(Object.values(trackCoverRefs));
      for (const a of artists) {
        if (typeof a?.avatarDataUrl === 'string' && a.avatarDataUrl.startsWith('/api/media/')) {
          activeHashes.add(a.avatarDataUrl.slice('/api/media/'.length).replace(/\.[^.]+$/, ''));
        }
        if (typeof a?.wavePhotoUrl === 'string' && a.wavePhotoUrl.startsWith('/api/media/')) {
          activeHashes.add(a.wavePhotoUrl.slice('/api/media/'.length).replace(/\.[^.]+$/, ''));
        }
      }
      for (const p of playlists) {
        if (typeof p?.coverDataUrl === 'string' && p.coverDataUrl.startsWith('/api/media/')) {
          activeHashes.add(p.coverDataUrl.slice('/api/media/'.length).replace(/\.[^.]+$/, ''));
        }
      }
      let removed = 0;
      for (const cHash of Object.keys(coverFiles)) {
        if (!activeHashes.has(cHash)) {
          const fn = coverFiles[cHash];
          if (fn) { try { fs.unlinkSync(path.join(MEDIA_DIR, fn)); } catch {} }
          delete coverFiles[cHash];
          removed++;
        }
      }
      if (removed > 0) saveCoversStore();
    } catch {}
  }, 24 * 60 * 60 * 1000);
});
