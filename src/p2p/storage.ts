import { TrackMeta } from '../types';

const DB_NAME = 'seedwave-p2p-db';
const DB_VERSION = 6;
const STORE_TRACKS = 'tracks';
const STORE_METAS = 'trackmetas';
const STORE_COVERS = 'covers';
const STORE_HANDLES = 'handles';

export interface StoredTrack {
  meta: TrackMeta;
  buffer: ArrayBuffer;
}

export interface StoredCover {
  hash: string;
  dataUrl: string;
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (ev) => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_TRACKS)) {
        db.createObjectStore(STORE_TRACKS, { keyPath: 'meta.hash' });
      } else if (ev.oldVersion < 3) {
        req.transaction?.objectStore(STORE_TRACKS).clear();
      }
      if (!db.objectStoreNames.contains(STORE_METAS)) {
        db.createObjectStore(STORE_METAS, { keyPath: 'hash' });
      }
      if (!db.objectStoreNames.contains(STORE_COVERS)) {
        db.createObjectStore(STORE_COVERS, { keyPath: 'hash' });
      }
      if (!db.objectStoreNames.contains(STORE_HANDLES)) {
        db.createObjectStore(STORE_HANDLES, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveTrackToDB(record: StoredTrack): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_TRACKS, STORE_METAS], 'readwrite');
      tx.objectStore(STORE_TRACKS).put(record);
      tx.objectStore(STORE_METAS).put(record.meta);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('IndexedDB save failed:', err);
  }
}

/**
 * Loads ONLY lightweight track metadata (no audio bytes!) so RAM stays tiny even with hundreds of cached tracks.
 * One-time migration: if the metadata store is empty but audio exists, metas are extracted via a cursor (audio buffers are not retained).
 */
export async function loadAllTrackMetasFromDB(): Promise<TrackMeta[]> {
  try {
    const db = await openDB();
    const metas = await new Promise<TrackMeta[]>((resolve, reject) => {
      const req = db.transaction(STORE_METAS, 'readonly').objectStore(STORE_METAS).getAll();
      req.onsuccess = () => resolve((req.result as TrackMeta[]) || []);
      req.onerror = () => reject(req.error);
    });
    if (metas.length > 0) return metas;

    const migrated: TrackMeta[] = [];
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_TRACKS, STORE_METAS], 'readwrite');
      const metaStore = tx.objectStore(STORE_METAS);
      const cursorReq = tx.objectStore(STORE_TRACKS).openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor) return;
        const meta = (cursor.value as StoredTrack).meta;
        if (meta) {
          migrated.push(meta);
          metaStore.put(meta);
        }
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return migrated;
  } catch (err) {
    console.warn('IndexedDB meta load failed:', err);
    return [];
  }
}

export async function loadTrackBufferFromDB(hash: string): Promise<ArrayBuffer | null> {
  try {
    const db = await openDB();
    return await new Promise<ArrayBuffer | null>((resolve, reject) => {
      const req = db.transaction(STORE_TRACKS, 'readonly').objectStore(STORE_TRACKS).get(hash);
      req.onsuccess = () => resolve((req.result as StoredTrack | undefined)?.buffer || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function loadAllTracksFromDB(): Promise<StoredTrack[]> {
  try {
    const db = await openDB();
    return await new Promise<StoredTrack[]>((resolve, reject) => {
      const tx = db.transaction(STORE_TRACKS, 'readonly');
      const req = tx.objectStore(STORE_TRACKS).getAll();
      req.onsuccess = () => resolve((req.result as StoredTrack[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn('IndexedDB load failed:', err);
    return [];
  }
}

export async function deleteTrackFromDB(hash: string): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_TRACKS, STORE_METAS], 'readwrite');
      tx.objectStore(STORE_TRACKS).delete(hash);
      tx.objectStore(STORE_METAS).delete(hash);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('IndexedDB delete failed:', err);
  }
}

export async function saveCoverToDB(hash: string, dataUrl: string): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_COVERS, 'readwrite');
      tx.objectStore(STORE_COVERS).put({ hash, dataUrl });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('IndexedDB save cover failed:', err);
  }
}

export async function loadAllCoversFromDB(): Promise<Record<string, string>> {
  try {
    const db = await openDB();
    const list = await new Promise<StoredCover[]>((resolve, reject) => {
      const tx = db.transaction(STORE_COVERS, 'readonly');
      const req = tx.objectStore(STORE_COVERS).getAll();
      req.onsuccess = () => resolve((req.result as StoredCover[]) || []);
      req.onerror = () => reject(req.error);
    });
    const map: Record<string, string> = {};
    for (const item of list) map[item.hash] = item.dataUrl;
    return map;
  } catch {
    return {};
  }
}

export async function clearCoversDB(): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_COVERS, 'readwrite');
      tx.objectStore(STORE_COVERS).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function saveSeedFolderHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_HANDLES, 'readwrite');
      tx.objectStore(STORE_HANDLES).put({ key: 'seed_folder', handle });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('Failed to save seed folder handle:', err);
  }
}

export async function loadSeedFolderHandle(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const db = await openDB();
    return await new Promise<FileSystemDirectoryHandle | null>((resolve, reject) => {
      const tx = db.transaction(STORE_HANDLES, 'readonly');
      const req = tx.objectStore(STORE_HANDLES).get('seed_folder');
      req.onsuccess = () => resolve((req.result?.handle as FileSystemDirectoryHandle) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function clearSeedFolderHandle(): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_HANDLES, 'readwrite');
      tx.objectStore(STORE_HANDLES).delete('seed_folder');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

// Single deterministic content hash across BOTH localhost and LAN HTTP phones
export async function hashBuffer(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer);
  let h1 = 0xdeadbeef ^ bytes.length;
  let h2 = 0x41c6ce57 ^ bytes.length;
  let h3 = 0x9e3779b9 ^ bytes.length;
  let h4 = 0x85ebca6b ^ bytes.length;
  const step = Math.max(1, Math.floor(bytes.length / 8192));
  for (let i = 0; i < bytes.length; i += step) {
    const ch = bytes[i];
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
    h3 = Math.imul(h3 ^ (ch + (i & 255)), 2246822519);
    h4 = Math.imul(h4 ^ (ch ^ ((i >>> 8) & 255)), 3266489917);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  h3 = Math.imul(h3 ^ (h3 >>> 15), 2246822507) ^ Math.imul(h4 ^ (h4 >>> 13), 3266489909);
  h4 = Math.imul(h4 ^ (h4 >>> 15), 2246822507) ^ Math.imul(h3 ^ (h3 >>> 13), 3266489909);
  return (
    (h1 >>> 0).toString(16).padStart(8, '0') +
    (h2 >>> 0).toString(16).padStart(8, '0') +
    (h3 >>> 0).toString(16).padStart(8, '0') +
    (h4 >>> 0).toString(16).padStart(8, '0')
  );
}

export function extractWaveformPeaks(buffer: AudioBuffer, bars = 64): number[] {
  const channel = buffer.getChannelData(0);
  const blockSize = Math.max(1, Math.floor(channel.length / bars));
  const peaks: number[] = [];
  let maxPeak = 0.01;
  for (let i = 0; i < bars; i++) {
    let sum = 0;
    const start = i * blockSize;
    const end = Math.min(channel.length, start + blockSize);
    for (let j = start; j < end; j += 8) {
      sum += Math.abs(channel[j]);
    }
    const avg = sum / Math.max(1, (end - start) / 8);
    peaks.push(avg);
    if (avg > maxPeak) maxPeak = avg;
  }
  return peaks.map((p) => Math.max(0.12, Math.min(1, Number((p / maxPeak).toFixed(3)))));
}
