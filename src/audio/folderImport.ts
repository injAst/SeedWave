export const AUDIO_EXT_RE = /\.(mp3|wav|ogg|flac|m4a|aac)$/i;
export const IMAGE_EXT_RE = /\.(jpg|jpeg|png|webp|bmp)$/i;

export interface CollectedFile {
  file: File;
  relativePath: string;
}

function readEntryFiles(entry: any, prefix = ''): Promise<CollectedFile[]> {
  return new Promise((resolve) => {
    if (!entry) return resolve([]);
    if (entry.isFile) {
      entry.file(
        (file: File) => resolve([{ file, relativePath: prefix ? `${prefix}/${file.name}` : file.name }]),
        () => resolve([])
      );
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      const all: CollectedFile[] = [];
      const readBatch = () => {
        reader.readEntries(
          async (entries: any[]) => {
            if (!entries || entries.length === 0) {
              resolve(all);
              return;
            }
            const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
            for (const child of entries) {
              const nested = await readEntryFiles(child, nextPrefix);
              all.push(...nested);
            }
            readBatch();
          },
          () => resolve(all)
        );
      };
      readBatch();
    } else {
      resolve([]);
    }
  });
}

/**
 * Collects all files from a DragEvent DataTransfer, recursively traversing dropped folders.
 */
export async function collectDroppedFiles(dt: DataTransfer): Promise<CollectedFile[]> {
  const items = Array.from(dt.items || []);
  const hasEntries = items.some((it) => typeof (it as any).webkitGetAsEntry === 'function');
  if (hasEntries) {
    const out: CollectedFile[] = [];
    for (const item of items) {
      const entry = (item as any).webkitGetAsEntry?.();
      if (entry) {
        const nested = await readEntryFiles(entry);
        out.push(...nested);
      }
    }
    if (out.length > 0) return out;
  }
  return Array.from(dt.files || []).map((file) => ({
    file,
    relativePath: (file as any).webkitRelativePath || file.name,
  }));
}

export function fromFileList(files: FileList | null): CollectedFile[] {
  if (!files) return [];
  return Array.from(files).map((file) => ({
    file,
    relativePath: (file as any).webkitRelativePath || file.name,
  }));
}

export interface FolderImportBundle {
  folderName: string | null;
  guessedArtist: string | null;
  guessedAlbum: string | null;
  audioFiles: CollectedFile[];
  coverFile: File | null;
}

/**
 * Separates audio files (sorted naturally: 01, 02, ... 10) and finds the best cover image inside the folder.
 */
export function analyzeFolderBundle(items: CollectedFile[]): FolderImportBundle {
  const audioFiles = items
    .filter((i) => i.file.type.startsWith('audio/') || AUDIO_EXT_RE.test(i.file.name))
    .sort((a, b) => a.relativePath.localeCompare(b.relativePath, undefined, { numeric: true }));

  const imageFiles = items.filter(
    (i) => i.file.type.startsWith('image/') || IMAGE_EXT_RE.test(i.file.name)
  );

  // Prioritize cover/folder/front/album images
  let coverFile: File | null = null;
  if (imageFiles.length > 0) {
    const preferred = imageFiles.find((i) => /(cover|folder|front|album|artwork)/i.test(i.file.name));
    coverFile = (preferred || imageFiles[0]).file;
  }

  // Infer folder name / artist / album from relativePath (e.g. "Miyagi - Yamakasi/01. Track.mp3")
  let folderName: string | null = null;
  let guessedArtist: string | null = null;
  let guessedAlbum: string | null = null;

  const samplePath = audioFiles[0]?.relativePath || '';
  const parts = samplePath.split('/').filter(Boolean);
  if (parts.length >= 2) {
    const topFolder = parts[0].trim();
    const subFolder = parts.length >= 3 ? parts[parts.length - 2].trim() : null;
    folderName = subFolder || topFolder;

    if (parts.length >= 3) {
      guessedArtist = topFolder;
      guessedAlbum = subFolder;
    } else if (topFolder.includes(' - ')) {
      const [art, alb] = topFolder.split(' - ');
      guessedArtist = art.trim();
      guessedAlbum = alb.trim();
    } else {
      guessedAlbum = topFolder;
    }
  }

  return { folderName, guessedArtist, guessedAlbum, audioFiles, coverFile };
}
