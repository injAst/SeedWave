// ID3v2 APIC embedded cover art parser + client-side image compression + dominant color extraction

function readSynchsafeInt(view: DataView, offset: number): number {
  return (
    ((view.getUint8(offset) & 0x7f) << 21) |
    ((view.getUint8(offset + 1) & 0x7f) << 14) |
    ((view.getUint8(offset + 2) & 0x7f) << 7) |
    (view.getUint8(offset + 3) & 0x7f)
  );
}

export function hashCoverDataUrl(dataUrl: string): string {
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

export interface ParsedAudioTags {
  title?: string;
  artist?: string;
  album?: string;
  coverBlob?: Blob | null;
}

/**
 * Strips site watermarks like "(Muzkit.net)", "(music.net)", "[mp3party.net]", "www.site.ru" from track/artist names.
 */
export function cleanTrackLabel(raw: string): string {
  if (!raw) return '';
  return raw
    // Remove "(anything.net)" or "[anything.ru]" domain watermarks
    .replace(
      /\s*[\(\[]\s*(?:https?:\/\/|www\.)?[a-z0-9._-]+\.(?:net|com|ru|org|me|info|cc|su|fm|tv|kz|ua|by|pro|top|club|site|online|xyz|io|gg|ws|mp3)[^\)\]]*[\)\]]/gi,
      ''
    )
    // Remove trailing "- site.net" or "| site.ru" or bare "site.net" at end
    .replace(
      /(?:\s*[-|_•]\s*|\s+)(?:https?:\/\/|www\.)?[a-z0-9._-]+\.(?:net|com|ru|org|me|info|cc|su|fm|tv|kz|ua|by|pro|top|club|site|online|xyz|io|gg|ws)\b/gi,
      ''
    )
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function decodeId3Text(bytes: Uint8Array, encoding: number): string {
  try {
    if (encoding === 1 || encoding === 2) {
      // UTF-16 with or without BOM
      const isLE = bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe;
      const isBE = bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff;
      const slice = isLE || isBE ? bytes.subarray(2) : bytes;
      const decoder = new TextDecoder(isBE ? 'utf-16be' : 'utf-16le');
      return decoder.decode(slice).replace(/\0+$/g, '').trim();
    }
    if (encoding === 3) {
      return new TextDecoder('utf-8').decode(bytes).replace(/\0+$/g, '').trim();
    }
    // Encoding 0 (ISO-8859-1): many Russian MP3s store Windows-1251 here
    const hasHighBytes = bytes.some((b) => b >= 0xc0);
    const decoder = new TextDecoder(hasHighBytes ? 'windows-1251' : 'iso-8859-1');
    return decoder.decode(bytes).replace(/\0+$/g, '').trim();
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes).replace(/\0+$/g, '').trim();
  }
}

/**
 * Extracts ID3v2.3 / ID3v2.4 metadata (title, artist, album) AND embedded APIC cover art from an audio buffer.
 */
export function extractId3Metadata(buffer: ArrayBuffer): ParsedAudioTags {
  const result: ParsedAudioTags = {};
  try {
    if (buffer.byteLength < 10) return result;
    const bytes = new Uint8Array(buffer);
    if (bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) {
      return result;
    }
    const version = bytes[3];
    if (version !== 3 && version !== 4) return result;

    const view = new DataView(buffer);
    const tagSize = readSynchsafeInt(view, 6);
    const flags = bytes[5];
    let offset = 10;

    if (flags & 0x40) {
      const extSize = version === 4 ? readSynchsafeInt(view, offset) : view.getUint32(offset);
      offset += version === 4 ? extSize : extSize + 4;
    }

    const end = Math.min(buffer.byteLength, 10 + tagSize);

    while (offset + 10 < end) {
      const frameId = String.fromCharCode(
        bytes[offset],
        bytes[offset + 1],
        bytes[offset + 2],
        bytes[offset + 3]
      );
      if (frameId === '\0\0\0\0') break;

      const frameSize =
        version === 4 ? readSynchsafeInt(view, offset + 4) : view.getUint32(offset + 4);
      if (frameSize <= 0 || offset + 10 + frameSize > end) break;

      const frameStart = offset + 10;
      const frameEnd = frameStart + frameSize;

      if ((frameId === 'TIT2' || frameId === 'TPE1' || frameId === 'TALB') && frameSize > 1) {
        const encoding = bytes[frameStart];
        const text = decodeId3Text(bytes.subarray(frameStart + 1, frameEnd), encoding);
        if (text) {
          if (frameId === 'TIT2') result.title = text;
          else if (frameId === 'TPE1') result.artist = text;
          else if (frameId === 'TALB') result.album = text;
        }
      } else if (frameId === 'APIC' && !result.coverBlob) {
        const encoding = bytes[frameStart];
        let pos = frameStart + 1;

        let mime = '';
        while (pos < frameEnd && bytes[pos] !== 0) {
          mime += String.fromCharCode(bytes[pos]);
          pos++;
        }
        pos++; // null
        pos++; // picture type

        if (encoding === 1 || encoding === 2) {
          while (pos + 1 < frameEnd && !(bytes[pos] === 0 && bytes[pos + 1] === 0)) pos += 2;
          pos += 2;
        } else {
          while (pos < frameEnd && bytes[pos] !== 0) pos++;
          pos++;
        }

        if (pos < frameEnd) {
          const imgData = bytes.slice(pos, frameEnd);
          const safeMime = mime && mime.includes('/') ? mime : 'image/jpeg';
          result.coverBlob = new Blob([imgData], { type: safeMime });
        }
      }

      offset += 10 + frameSize;
    }
  } catch {
    return result;
  }
  return result;
}

/**
 * Extracts embedded album artwork Blob from an MP3 ID3v2.3 / ID3v2.4 buffer if present.
 */
export function extractEmbeddedCoverBlob(buffer: ArrayBuffer): Blob | null {
  return extractId3Metadata(buffer).coverBlob || null;
}

/**
 * Compresses any image File/Blob to a square-fitted DataURL (<= maxDim px, JPEG/WebP ~25-60KB)
 * for instant P2P transfer & low memory usage on mobile devices.
 */
export function compressImageToDataUrl(
  blob: Blob,
  maxDim = 512,
  quality = 0.8
): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      let dataUrl = canvas.toDataURL('image/webp', quality);
      if (!dataUrl.startsWith('data:image/webp')) {
        dataUrl = canvas.toDataURL('image/jpeg', quality);
      }
      resolve(dataUrl);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Не удалось прочитать изображение обложки'));
    };
    img.src = url;
  });
}

/**
 * Extracts 2 vibrant ambient RGB colors from a cover image DataURL for dynamic background glow.
 */
export function extractAmbientColors(dataUrl: string): Promise<[string, string]> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 16;
        canvas.height = 16;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(['rgba(255, 77, 26, 0.34)', 'rgba(220, 38, 38, 0.24)']);
        ctx.drawImage(img, 0, 0, 16, 16);
        const data = ctx.getImageData(0, 0, 16, 16).data;
        let r1 = 0, g1 = 0, b1 = 0, c1 = 0;
        let r2 = 0, g2 = 0, b2 = 0, c2 = 0;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i], g = data[i + 1], b = data[i + 2];
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const sat = max === 0 ? 0 : (max - min) / max;
          if (sat > 0.25 && max > 50) {
            if (i < data.length / 2) {
              r1 += r; g1 += g; b1 += b; c1++;
            } else {
              r2 += r; g2 += g; b2 += b; c2++;
            }
          }
        }
        const col1 =
          c1 > 0
            ? `rgba(${Math.round(r1 / c1)}, ${Math.round(g1 / c1)}, ${Math.round(b1 / c1)}, 0.36)`
            : 'rgba(255, 77, 26, 0.34)';
        const col2 =
          c2 > 0
            ? `rgba(${Math.round(r2 / c2)}, ${Math.round(g2 / c2)}, ${Math.round(b2 / c2)}, 0.26)`
            : 'rgba(245, 158, 11, 0.22)';
        resolve([col1, col2]);
      } catch {
        resolve(['rgba(255, 77, 26, 0.34)', 'rgba(220, 38, 38, 0.24)']);
      }
    };
    img.onerror = () => resolve(['rgba(255, 77, 26, 0.34)', 'rgba(220, 38, 38, 0.24)']);
    img.src = dataUrl;
  });
}
