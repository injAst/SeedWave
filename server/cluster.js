import { execFile } from 'child_process';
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
  } = ctx;

  const PEERS_FILE = path.join(DATA_DIR, 'cluster_peers.json');
  const nodeId = `node-${Math.random().toString(36).slice(2, 10)}`;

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

  async function replicateMissingTracks(peerUrl, remoteLibraryTracks) {
    if (!remoteLibraryTracks || typeof remoteLibraryTracks !== 'object') return;
    for (const [hash, meta] of Object.entries(remoteLibraryTracks)) {
      if (!hash || !meta || meta.isDemo) continue;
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

  async function pushMissingTracks(peerUrl, remoteLibraryTracks) {
    const stores = getStores();
    const localTracks = stores.libraryTracks || {};
    const remoteSet = new Set(Object.keys(remoteLibraryTracks || {}));

    for (const [hash, meta] of Object.entries(localTracks)) {
      if (!hash || !meta || meta.isDemo) continue;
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
      const payload = {
        nodeId,
        hostname: ctx.hostname || nodeId,
        users: stores.users,
        artists: stores.artists,
        playlists: stores.playlists,
        favoritesBySpace: stores.favoritesBySpace,
        dislikesBySpace: stores.dislikesBySpace,
        coverBlobs: stores.coverBlobs,
        trackCoverRefs: stores.trackCoverRefs,
        trackBindings: stores.trackBindings,
        libraryTracks: stores.libraryTracks,
      };
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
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

  async function syncWithPeer(peerUrl) {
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

    // 1. PULL state snapshot from peer & merge locally
    const remoteState = await fetchJsonWithTimeout(`${peerUrl}/api/cluster/state`, 8000);
    if (remoteState) {
      const changed = mergeRemoteState(remoteState);
      if (changed) {
        broadcastAll();
      }
      // 2. PUSH our local state (accounts, playlists, covers, favorites, dislikes) TO peer!
      // Essential for one-way Tailscale Share where peer cannot initiate HTTP to us!
      await pushStateToPeer(peerUrl);

      // 3. Replicate missing audio files in BOTH directions!
      replicateMissingTracks(peerUrl, remoteState.libraryTracks).catch(() => {});
      pushMissingTracks(peerUrl, remoteState.libraryTracks).catch(() => {});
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
      localIps: getLocalIPs(),
      localTracksCount: Object.keys(stores.libraryTracks || {}).length,
      onlineNodes: Array.from(onlineNodes.values()),
      configuredPeers: Array.from(configuredPeers),
      lastSyncAt,
    };
  }

  function start() {
    loadConfiguredPeers();
    // Initial sync shortly after boot, then every 20 seconds
    setTimeout(() => runSyncCycle().catch(() => {}), 3000);
    setInterval(() => runSyncCycle().catch(() => {}), 20000);
  }

  return {
    nodeId,
    start,
    runSyncCycle,
    scheduleSync,
    recordInboundPeer,
    addPeer,
    removePeer,
    getStatus,
    getOnlinePeerUrls: () => Array.from(onlineNodes.keys()).filter((k) => !k.startsWith('inbound:')),
  };
}
