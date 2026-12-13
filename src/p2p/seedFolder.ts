import { TrackMeta } from '../types';
import { clearSeedFolderHandle, loadSeedFolderHandle, saveSeedFolderHandle } from './storage';

export type FolderPermissionState = 'granted' | 'prompt' | 'denied' | 'none';

const AUDIO_EXT_RE = /\.(mp3|flac|wav|ogg|m4a|aac|opus|webm)$/i;
const COVER_NAME_RE = /^(cover|folder|front|album|artwork)\.(jpg|jpeg|png|webp)$/i;

export function isSeedFolderSupported(): boolean {
  return typeof window !== 'undefined' && typeof (window as any).showDirectoryPicker === 'function';
}

export async function queryFolderPermission(handle: FileSystemDirectoryHandle): Promise<FolderPermissionState> {
  try {
    const perm = await (handle as any).queryPermission?.({ mode: 'readwrite' });
    if (perm === 'granted' || perm === 'prompt' || perm === 'denied') return perm;
    return 'granted';
  } catch {
    return 'denied';
  }
}

export async function requestFolderPermission(handle: FileSystemDirectoryHandle): Promise<boolean> {
  try {
    const perm = await (handle as any).requestPermission?.({ mode: 'readwrite' });
    return perm === 'granted';
  } catch {
    return false;
  }
}

export async function pickAndPersistSeedFolder(): Promise<FileSystemDirectoryHandle | null> {
  if (!isSeedFolderSupported()) return null;
  try {
    const handle: FileSystemDirectoryHandle = await (window as any).showDirectoryPicker({
      id: 'seedwave-p2p-folder',
      mode: 'readwrite',
    });
    await saveSeedFolderHandle(handle);
    return handle;
  } catch (err: any) {
    if (err?.name === 'AbortError') return null;
    throw err;
  }
}

export async function getPersistedSeedFolder(): Promise<FileSystemDirectoryHandle | null> {
  return loadSeedFolderHandle();
}

export async function forgetSeedFolder(): Promise<void> {
  await clearSeedFolderHandle();
}

function sanitizeFileName(raw: string): string {
  return String(raw || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

function extFromMime(mime?: string): string {
  const m = String(mime || '').toLowerCase();
  if (m.includes('flac')) return 'flac';
  if (m.includes('wav')) return 'wav';
  if (m.includes('ogg') || m.includes('opus')) return 'ogg';
  if (m.includes('mp4') || m.includes('m4a') || m.includes('aac')) return 'm4a';
  if (m.includes('webm')) return 'webm';
  return 'mp3';
}

export async function saveTrackBufferToFolder(
  handle: FileSystemDirectoryHandle,
  meta: TrackMeta,
  buffer: ArrayBuffer
): Promise<boolean> {
  if (meta.isDemo) return false;
  try {
    const perm = await queryFolderPermission(handle);
    if (perm !== 'granted') return false;

    const artist = sanitizeFileName(meta.artist || 'Unknown');
    const title = sanitizeFileName(meta.title || meta.hash.slice(0, 8));
    const ext = extFromMime(meta.mimeType);
    const fileName = `${artist} - ${title}.${ext}`;

    // Skip if file already exists with identical byte size
    try {
      const existingHandle = await handle.getFileHandle(fileName, { create: false });
      const existingFile = await existingHandle.getFile();
      if (existingFile.size === buffer.byteLength) {
        return true;
      }
    } catch {
      // file does not exist yet
    }

    const fileHandle = await handle.getFileHandle(fileName, { create: true });
    const writable = await (fileHandle as any).createWritable();
    await writable.write(new Uint8Array(buffer));
    await writable.close();
    return true;
  } catch (err) {
    console.warn('Failed to write track to seed folder:', err);
    return false;
  }
}

export async function scanSeedFolderAudioFiles(
  dirHandle: FileSystemDirectoryHandle,
  maxDepth = 3
): Promise<{ files: Array<{ file: File; coverFile?: File }> }> {
  const results: Array<{ file: File; coverFile?: File }> = [];

  async function walk(handle: FileSystemDirectoryHandle, depth: number) {
    if (depth > maxDepth) return;
    const audioFiles: File[] = [];
    let folderCover: File | undefined;
    const subDirs: FileSystemDirectoryHandle[] = [];

    for await (const [, entry] of (handle as any).entries()) {
      if (entry.kind === 'file') {
        const name: string = entry.name || '';
        if (AUDIO_EXT_RE.test(name)) {
          try {
            audioFiles.push(await entry.getFile());
          } catch {
            // ignore unreadable file
          }
        } else if (!folderCover && COVER_NAME_RE.test(name)) {
          try {
            folderCover = await entry.getFile();
          } catch {
            // ignore
          }
        }
      } else if (entry.kind === 'directory' && depth < maxDepth) {
        subDirs.push(entry);
      }
    }

    for (const file of audioFiles) {
      results.push({ file, coverFile: folderCover });
    }
    for (const sub of subDirs) {
      await walk(sub, depth + 1);
    }
  }

  await walk(dirHandle, 0);
  return { files: results };
}
