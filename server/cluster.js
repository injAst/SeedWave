import { execFile, spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { WebSocket } from 'ws';

/**
 * SeedWave Multi-Node Mesh Cluster Engine
 * Automatically discovers other SeedWave nodes on Tailscale (and configured bootstrap peers),
 * synchronizes accounts, playlists, favorites, dislikes, artists, covers, and replicates
 * audio library tracks across all online nodes so the app keeps working even if any PC shuts down.
 */
export function createClusterManager(ctx) {
  const {
    PORT,
    ROOT_DIR,
    DATA_DIR,
    getLocalIPs,
    getStores,
    mergeRemoteState,
    hasLibraryFile,
    getLibraryFileBuffer,
    saveLibraryTrackFromPeer,
    broadcastAll,
    onClusterSocketOpen,
    onClusterSocketMessage,
    onClusterSocketClose,
    onUpdateAvailable,
    onBeforeSelfRestart,
  } = ctx;

  const PEERS_FILE = path.join(DATA_DIR, 'cluster_peers.json');
  const nodeId = `node-${Math.random().toString(36).slice(2, 10)}`;

  // Compute local build fingerprint & timestamp (never auto-overwrite a .git developer workspace)
  const isDevRepo = Boolean(ROOT_DIR && fs.existsSync(path.join(ROOT_DIR, '.git')));
  let appVersion = '2.0.0';
  let buildHash = 'unknown';
  let buildTime = 0;

  function computeBuildInfo() {
    if (!ROOT_DIR) return;
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf-8'));
      if (pkg?.version) appVersion = String(pkg.version);
    } catch {
      // ignore
    }
    const h = crypto.createHash('sha256');
    let latestMtime = 0;
    const filesToHash = [
      path.join(ROOT_DIR, 'server', 'index.js'),
      path.join(ROOT_DIR, 'server', 'cluster.js'),
      path.join(ROOT_DIR, 'dist', 'index.html'),
    ];
    for (const fp of filesToHash) {
      try {
        if (fs.existsSync(fp)) {
          h.update(fs.readFileSync(fp));
          const st = fs.statSync(fp);
          if (st.mtimeMs > latestMtime) latestMtime = st.mtimeMs;
        }
      } catch {
        // ignore
      }
    }
    buildHash = h.digest('hex').slice(0, 12);
    buildTime = Math.floor(latestMtime);
  }
  computeBuildInfo();

  const attemptedUpdateHashes = new Set();
  let isUpdating = false;
  let availableUpdate = null;

  async function tryAutoUpdateFromPeer(peerUrl, ping) {
    const remoteHash = String(ping?.buildHash || '');
    const remoteTime = Number(ping?.buildTime) || 0;
    if (!remoteHash || remoteHash === buildHash) return;
    // Only consider remote build if strictly newer (> 2 seconds)
    if (remoteTime <= buildTime + 2000) return;

    const isNewNotification = !availableUpdate || availableUpdate.buildHash !== remoteHash;
    availableUpdate = {
      version: String(ping?.version || appVersion),
      buildHash: remoteHash,
      buildTime: remoteTime,
      fromNode: String(ping?.hostname || peerUrl),
    };
    if (isNewNotification && onUpdateAvailable) {
      onUpdateAvailable(availableUpdate);
    }

    if (isDevRepo || isUpdating || !ROOT_DIR) return;
    if (attemptedUpdateHashes.has(remoteHash)) return;

    attemptedUpdateHashes.add(remoteHash);
    isUpdating = true;
    console.log(`⬆️ [AutoUpdate] Newer SeedWave build detected on ${peerUrl} (${buildHash} -> ${remoteHash}). Downloading...`);

    const tmpZip = path.join(DATA_DIR, 'seedwave-autoupdate.zip');
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 60000);
      const res = await fetch(`${peerUrl}/api/download/node-bundle`, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 20000) throw new Error('Bundle too small');
      fs.writeFileSync(tmpZip, buf);

      // Extract over ROOT_DIR (preserves server/data/!)
      await new Promise((resolve, reject) => {
        const ps = `Expand-Archive -Path '${tmpZip.replace(/'/g, "''")}' -DestinationPath '${ROOT_DIR.replace(/'/g, "''")}' -Force`;
        execFile('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { timeout: 45000 }, (err) => {
          if (err) reject(err);
          else resolve();
        });
      });
      try {
        fs.unlinkSync(tmpZip);
      } catch {
        // ignore
      }

      console.log(`✅ [AutoUpdate] Updated to ${remoteHash}! Restarting local SeedWave node...`);
      if (onBeforeSelfRestart) {
        onBeforeSelfRestart({ version: ping.version || appVersion, buildHash: remoteHash });
      }

      // Spawn delayed restart so port 3001 is cleanly released before the new process binds it
      setTimeout(() => {
        try {
          if (process.platform === 'win32') {
            const child = spawn(
              'cmd.exe',
              ['/c', `timeout /t 2 /nobreak >nul && "${process.execPath}" server\\index.js`],
              { cwd: ROOT_DIR, detached: true, stdio: 'ignore', windowsHide: true }
            );
            child.unref();
          } else {
            const child = spawn(
              'sh',
              ['-c', `sleep 2 && "${process.execPath}" server/index.js`],
              { cwd: ROOT_DIR, detached: true, stdio: 'ignore' }
            );
            child.unref();
          }
        } catch (err) {
          console.error('[AutoUpdate] Failed to spawn restart:', err);
        }
        process.exit(0);
      }, 600);
    } catch (err) {
      console.error('[AutoUpdate] Update failed:', err?.message || err);
      isUpdating = false;
      try {
        if (fs.existsSync(tmpZip)) fs.unlinkSync(tmpZip);
      } catch {
        // ignore
      }
    }
  }

  // Known peer base URLs (e.g. "http://100.104.180.73:3001")
  let configuredPeers = new Set();
  const onlineNodes = new Map(); // url/key -> { url, nodeId, hostname, tracksCount, lastSeen, latencyMs }
  const outboundSockets = new Map(); // peerUrl -> WebSocket
  const syncingHashes = new Set();
  const pushingHashes = new Set();
  let lastSyncAt = 0;
  let syncDebounceTimer = null;

  function ensureClusterWebSocket(peerUrl) {
    const existing = outboundSockets.get(peerUrl);
    if (existing && (existing.readyState === WebSocket.OPEN || existing.readyState === WebSocket.CONNECTING)) {
      return;
    }
    try {
      const wsUrl = peerUrl.replace(/^http/i, 'ws') + '/ws';
      const ws = new WebSocket(wsUrl);
      outboundSockets.set(peerUrl, ws);

      ws.on('open', () => {
        ws.send(
          JSON.stringify({
            type: 'cluster_hello',
            nodeId,
            hostname: ctx.hostname || nodeId,
          })
        );
        if (onClusterSocketOpen) onClusterSocketOpen(ws);
      });

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (onClusterSocketMessage) onClusterSocketMessage(ws, msg);
        } catch {
          // ignore malformed
        }
      });

      ws.on('close', () => {
        if (outboundSockets.get(peerUrl) === ws) outboundSockets.delete(peerUrl);
        if (onClusterSocketClose) onClusterSocketClose(ws);
      });

      ws.on('error', () => {
        // handled by close
      });
    } catch {
      // ignore invalid URL
    }
  }

  function loadConfiguredPeers() {
    try {
      if (fs.existsSync(PEERS_FILE)) {
        const list = JSON.parse(fs.readFileSync(PEERS_FILE, 'utf-8'));
        if (Array.isArray(list)) {
          for (const u of list) {
            const norm = normalizePeerUrl(u);
            if (norm) configuredPeers.add(norm);
          }
        }
      }
    } catch {
      // ignore
    }
    if (process.env.SEEDWAVE_CLUSTER_PEERS) {
      for (const raw of process.env.SEEDWAVE_CLUSTER_PEERS.split(',')) {
        const norm = normalizePeerUrl(raw);
        if (norm) configuredPeers.add(norm);
      }
    }
  }

  function saveConfiguredPeers() {
    try {
      fs.writeFileSync(PEERS_FILE, JSON.stringify(Array.from(configuredPeers), null, 2), 'utf-8');
    } catch {
      // ignore
    }
  }

  function normalizePeerUrl(raw) {
    const s = String(raw || '').trim().replace(/\/+$/, '');
    if (!s) return null;
    if (/^https?:\/\//i.test(s)) return s;
    if (s.includes(':')) return `http://${s}`;
    return `http://${s}:${PORT}`;
  }

  function isSelfUrl(url) {
    try {
      const parsed = new URL(url);
      const host = parsed.hostname;
      if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return true;
      const myIps = getLocalIPs();
      return myIps.includes(host) && Number(parsed.port || 80) === PORT;
    } catch {
      return true;
    }
  }

  function discoverTailscalePeers() {
    return new Promise((resolve) => {
      const candidates = [
        'C:\\Program Files\\Tailscale\\tailscale.exe',
        'tailscale',
      ];
      let tried = 0;

      const tryNext = () => {
        if (tried >= candidates.length) return resolve([]);
        const bin = candidates[tried++];
        execFile(bin, ['status', '--json'], { timeout: 4000, maxBuffer: 2 * 1024 * 1024 }, (err, stdout) => {
          if (err || !stdout) return tryNext();
          try {
            const data = JSON.parse(stdout);
            const peers = [];
            const selfIps = new Set(data?.Self?.TailscaleIPs || []);
            const peerMap = data?.Peer || {};
            for (const p of Object.values(peerMap)) {
              if (!p || !p.Online) continue;
              const ipv4 = (p.TailscaleIPs || []).find((ip) => /^\d+\.\d+\.\d+\.\d+$/.test(ip));
              if (ipv4 && !selfIps.has(ipv4)) {
                peers.push(`http://${ipv4}:${PORT}`);
              }
            }
            resolve(peers);
          } catch {
            resolve([]);
          }
        });
      };
      tryNext();
    });
  }

  async function fetchJsonWithTimeout(url, timeoutMs = 4500) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function replicateMissingTracks(peerUrl, remoteLibraryTracks, remoteDeletedTracks) {
    if (!remoteLibraryTracks || typeof remoteLibraryTracks !== 'object') return;
    const localDeleted = getStores().deletedTracks || {};
    const remoteDeleted = remoteDeletedTracks || {};
    for (const [hash, meta] of Object.entries(remoteLibraryTracks)) {
      if (!hash || !meta || meta.isDemo) continue;
      if (localDeleted[hash] || remoteDeleted[hash]) continue;
      if (hasLibraryFile(hash) || syncingHashes.has(hash)) continue;
      syncingHashes.add(hash);
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 30000);
        const res = await fetch(`${peerUrl}/api/library/audio/${encodeURIComponent(hash)}`, {
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (res.ok) {
          const arrBuf = await res.arrayBuffer();
          const buf = Buffer.from(arrBuf);
          if (buf.length > 0) {
            saveLibraryTrackFromPeer(hash, meta, buf);
            console.log(`🔄 [Cluster] Replicated track "${meta.title}" from ${peerUrl}`);
          }
        }
      } catch {
        // will retry on next sync cycle
      } finally {
        syncingHashes.delete(hash);
      }
    }
  }

  async function pushMissingTracks(peerUrl, remoteLibraryTracks, remoteDeletedTracks) {
    const stores = getStores();
    const localTracks = stores.libraryTracks || {};
    const localDeleted = stores.deletedTracks || {};
    const remoteDeleted = remoteDeletedTracks || {};
    const remoteSet = new Set(Object.keys(remoteLibraryTracks || {}));

    for (const [hash, meta] of Object.entries(localTracks)) {
      if (!hash || !meta || meta.isDemo) continue;
      if (localDeleted[hash] || remoteDeleted[hash]) continue;
      if (remoteSet.has(hash) || pushingHashes.has(`${peerUrl}|${hash}`)) continue;
      const buf = getLibraryFileBuffer ? getLibraryFileBuffer(hash) : null;
      if (!buf || buf.length === 0) continue;

      pushingHashes.add(`${peerUrl}|${hash}`);
      try {
        const metaB64 = Buffer.from(JSON.stringify(meta), 'utf-8').toString('base64');
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 45000);
        const res = await fetch(`${peerUrl}/api/library/upload`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            'x-track-meta': metaB64,
            'x-cluster-push': '1',
          },
          body: buf,
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (res.ok) {
          console.log(`⬆️ [Cluster] Pushed track "${meta.title}" to ${peerUrl}`);
        }
      } catch {
        // retry next cycle
      } finally {
        pushingHashes.delete(`${peerUrl}|${hash}`);
      }
    }
  }

  async function pushStateToPeer(peerUrl) {
    try {
      const stores = getStores();
      // Send lightweight core state (stripped of 70MB+ base64 covers/avatars so it NEVER hits 413 Payload Too Large!)
      const lightArtists = (stores.artists || []).map((a) => {
        const { avatarDataUrl: _av, ...rest } = a;
        return rest;
      });
      const lightPlaylists = (stores.playlists || []).map((p) => {
        const { coverDataUrl: _cv, ...rest } = p;
        return rest;
      });
      const payload = {
        nodeId,
        hostname: ctx.hostname || nodeId,
        users: stores.users,
        artists: lightArtists,
        playlists: lightPlaylists,
        favoritesBySpace: stores.favoritesBySpace,
        dislikesBySpace: stores.dislikesBySpace,
        trackCoverRefs: stores.trackCoverRefs,
        trackBindings: stores.trackBindings,
        libraryTracks: stores.libraryTracks,
        deletedTracks: stores.deletedTracks || {},
      };
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      await fetch(`${peerUrl}/api/cluster/push-state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timer);
    } catch {
      // ignore push errors, retry next cycle
    }
  }

  let syncingMediaPeers = new Set();
  async function syncMissingMediaFromPeer(peerUrl, coreState) {
    if (syncingMediaPeers.has(peerUrl)) return;
    syncingMediaPeers.add(peerUrl);
    try {
      const stores = getStores();
      const localCovers = stores.coverFiles || stores.coverBlobs || {};
      const missingCovers = (Array.isArray(coreState.coverHashes) ? coreState.coverHashes : []).filter(
        (h) => h && !localCovers[h]
      );
      const localArtistMap = new Map((stores.artists || []).map((a) => [a.id, a]));
      const missingArtists = (Array.isArray(coreState.artists) ? coreState.artists : [])
        .filter((a) => a?.id && a.hasAvatar && !localArtistMap.get(a.id)?.avatarDataUrl)
        .map((a) => a.id);
      const localPlMap = new Map((stores.playlists || []).map((p) => [p.id, p]));
      const missingPlaylists = (Array.isArray(coreState.playlists) ? coreState.playlists : [])
        .filter((p) => p?.id && p.hasCover && !localPlMap.get(p.id)?.coverDataUrl)
        .map((p) => p.id);

      const totalMissing = missingCovers.length + missingArtists.length + missingPlaylists.length;
      if (totalMissing === 0) return;

      let ci = 0;
      let ai = 0;
      let pi = 0;
      let anyChanged = false;
      while (ci < missingCovers.length || ai < missingArtists.length || pi < missingPlaylists.length) {
        const batchCovers = missingCovers.slice(ci, ci + 15);
        const batchArtists = missingArtists.slice(ai, ai + 10);
        const batchPlaylists = missingPlaylists.slice(pi, pi + 10);
        ci += batchCovers.length;
        ai += batchArtists.length;
        pi += batchPlaylists.length;

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 20000);
        try {
          const res = await fetch(`${peerUrl}/api/cluster/media-batch`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              coverHashes: batchCovers,
              artistIds: batchArtists,
              playlistIds: batchPlaylists,
            }),
            signal: controller.signal,
          });
          clearTimeout(timer);
          if (!res.ok) break;
          const batchData = await res.json();
          const changed = mergeRemoteState({
            coverBlobs: batchData.coverBlobs,
            trackCoverRefs: coreState.trackCoverRefs,
            artists: batchData.artists,
            playlists: batchData.playlists,
          });
          if (changed) anyChanged = true;
        } catch {
          clearTimeout(timer);
          break;
        }
      }
      if (anyChanged) broadcastAll();
    } finally {
      syncingMediaPeers.delete(peerUrl);
    }
  }

  async function pullCoreStateFromPeer(peerUrl) {
    // Try fast DB-first /api/cluster/state-core first (~150ms!); fall back to legacy /api/cluster/state for older nodes
    const core = await fetchJsonWithTimeout(`${peerUrl}/api/cluster/state-core`, 12000);
    if (core) return { state: core, isCore: true };
    const legacy = await fetchJsonWithTimeout(`${peerUrl}/api/cluster/state`, 35000);
    if (legacy) return { state: legacy, isCore: false };
    return null;
  }

  async function syncWithPeer(peerUrl, coreOnly = false) {
    if (isSelfUrl(peerUrl)) return;
    const t0 = Date.now();
    const ping = await fetchJsonWithTimeout(`${peerUrl}/api/cluster/ping`, 3000);
    if (!ping || !ping.ok || ping.nodeId === nodeId) {
      onlineNodes.delete(peerUrl);
      return;
    }

    const latencyMs = Date.now() - t0;
    onlineNodes.set(peerUrl, {
      url: peerUrl,
      nodeId: ping.nodeId,
      hostname: ping.hostname || peerUrl,
      tracksCount: Number(ping.tracksCount) || 0,
      lastSeen: Date.now(),
      latencyMs,
    });

    // Keep a persistent real-time WebSocket bridge open for instant Listening Rooms sync!
    ensureClusterWebSocket(peerUrl);

    // Check if peer has a newer SeedWave build and auto-update seamlessly in the background!
    if (!coreOnly) {
      tryAutoUpdateFromPeer(peerUrl, ping).catch(() => {});
    }

    // Discover peers-of-peers (gossip!)
    if (Array.isArray(ping.knownPeers)) {
      let addedPeer = false;
      for (const kp of ping.knownPeers) {
        const norm = normalizePeerUrl(kp);
        if (norm && !isSelfUrl(norm) && !configuredPeers.has(norm)) {
          configuredPeers.add(norm);
          addedPeer = true;
        }
      }
      if (addedPeer) saveConfiguredPeers();
    }

    // PHASE 1 (INSTANT, < 0.3s): PULL critical DB state (accounts, favorites, playlists/artists meta, track list) FIRST!
    const pulled = await pullCoreStateFromPeer(peerUrl);
    if (pulled?.state) {
      const remoteState = pulled.state;
      const changed = mergeRemoteState(remoteState);
      if (changed) {
        broadcastAll();
      }
      if (coreOnly) return;

      // Push our lightweight core state TO peer
      await pushStateToPeer(peerUrl);

      // PHASE 2 (BACKGROUND): Pull only missing covers, artist avatars & playlist covers in small batches
      if (pulled.isCore) {
        syncMissingMediaFromPeer(peerUrl, remoteState).catch(() => {});
      }

      // PHASE 3 (BACKGROUND, LAST): Replicate missing audio files AFTER accounts & DB are already ready!
      replicateMissingTracks(peerUrl, remoteState.libraryTracks, remoteState.deletedTracks).catch(() => {});
      pushMissingTracks(peerUrl, remoteState.libraryTracks, remoteState.deletedTracks).catch(() => {});
    }
  }

  function recordInboundPeer(info) {
    if (!info?.nodeId || info.nodeId === nodeId) return;
    const key = `inbound:${info.nodeId}`;
    onlineNodes.set(key, {
      url: info.remoteIp ? `http://${info.remoteIp}:${PORT}` : 'Tailscale Share',
      nodeId: info.nodeId,
      hostname: info.hostname || info.nodeId,
      tracksCount: Number(info.tracksCount) || 0,
      lastSeen: Date.now(),
      latencyMs: 0,
    });
  }

  function scheduleSync(delayMs = 500) {
    if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
    syncDebounceTimer = setTimeout(() => {
      syncDebounceTimer = null;
      runSyncCycle().catch(() => {});
    }, delayMs);
  }

  async function runSyncCycle() {
    const tsPeers = await discoverTailscalePeers();
    const allCandidates = new Set([...configuredPeers, ...tsPeers]);
    await Promise.all(Array.from(allCandidates).map((url) => syncWithPeer(url)));

    // Prune stale nodes (> 60s unseen)
    const now = Date.now();
    for (const [url, info] of onlineNodes.entries()) {
      if (now - info.lastSeen > 60000) onlineNodes.delete(url);
    }
    lastSyncAt = Date.now();
  }

  function addPeer(rawUrl) {
    const norm = normalizePeerUrl(rawUrl);
    if (!norm || isSelfUrl(norm)) return null;
    configuredPeers.add(norm);
    saveConfiguredPeers();
    syncWithPeer(norm).catch(() => {});
    return norm;
  }

  function removePeer(rawUrl) {
    const norm = normalizePeerUrl(rawUrl);
    if (!norm) return;
    configuredPeers.delete(norm);
    onlineNodes.delete(norm);
    saveConfiguredPeers();
  }

  function getStatus() {
    const stores = getStores();
    return {
      nodeId,
      port: PORT,
      version: appVersion,
      buildHash,
      buildTime,
      autoUpdateEnabled: !isDevRepo,
      isUpdating,
      availableUpdate,
      localIps: getLocalIPs(),
      localTracksCount: Object.keys(stores.libraryTracks || {}).length,
      onlineNodes: Array.from(onlineNodes.values()),
      configuredPeers: Array.from(configuredPeers),
      lastSyncAt,
    };
  }

  async function syncCoreNow() {
    const tsPeers = await discoverTailscalePeers();
    const allCandidates = new Set([...configuredPeers, ...tsPeers]);
    await Promise.all(Array.from(allCandidates).map((url) => syncWithPeer(url, true).catch(() => {})));
  }

  function start() {
    loadConfiguredPeers();
    // Initial DB-first sync 500ms after boot (instant accounts & playlists), then every 20 seconds
    setTimeout(() => runSyncCycle().catch(() => {}), 500);
    setInterval(() => runSyncCycle().catch(() => {}), 20000);
  }

  return {
    nodeId,
    getBuildInfo: () => ({ version: appVersion, buildHash, buildTime, autoUpdateEnabled: !isDevRepo }),
    start,
    runSyncCycle,
    syncCoreNow,
    scheduleSync,
    recordInboundPeer,
    addPeer,
    removePeer,
    getStatus,
    getOnlinePeerUrls: () => Array.from(onlineNodes.keys()).filter((k) => !k.startsWith('inbound:')),
  };
}
