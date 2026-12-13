import { SwarmTrack, WaveCharacter } from '../types';

export interface WaveContext {
  tracks: SwarmTrack[];
  currentHash: string | null;
  character: WaveCharacter;
  favoriteHashes: Set<string>;
  dislikedHashes: Set<string>;
  recentHashes: string[];
  sessionSeed?: number;
}

function deterministicJitter(hash: string, seed: number): number {
  let h = seed ^ 0x9e3779b9;
  for (let i = 0; i < hash.length; i++) {
    h = Math.imul(h ^ hash.charCodeAt(i), 2654435761);
  }
  h = (h ^ (h >>> 16)) >>> 0;
  return (h % 1000) / 1000;
}

/**
 * Deterministic recommendation engine for "Моя волна":
 * - Disliked tracks are NEVER returned.
 * - "favorites": ONLY liked tracks.
 * - "discovery": ONLY tracks NOT liked (and not disliked).
 * - "mix": all non-disliked tracks, weighted toward liked artists & fresh plays.
 * - Uses deterministic jitter (no Math.random()) so queue order never thrashes on swarm updates!
 */
export function buildWaveQueue(ctx: WaveContext, count = 10): SwarmTrack[] {
  const {
    tracks,
    currentHash,
    character,
    favoriteHashes,
    dislikedHashes,
    recentHashes,
    sessionSeed = 1,
  } = ctx;

  // Hard filter: never play disliked tracks
  let pool = tracks.filter((t) => !dislikedHashes.has(t.hash));

  if (character === 'favorites') {
    pool = pool.filter((t) => favoriteHashes.has(t.hash));
  } else if (character === 'discovery') {
    pool = pool.filter((t) => !favoriteHashes.has(t.hash));
  }

  if (pool.length === 0) return [];

  // Prefer not immediately repeating currentHash when other tracks exist
  const candidates = pool.length > 1 ? pool.filter((t) => t.hash !== currentHash) : pool;

  const likedArtists = new Set<string>();
  for (const t of tracks) {
    if (favoriteHashes.has(t.hash)) {
      if (t.artistId) likedArtists.add(t.artistId);
      if (t.artist) likedArtists.add(t.artist.toLowerCase());
    }
  }

  const scored = candidates
    .map((t) => {
      let score = 20 + deterministicJitter(t.hash, sessionSeed) * 18;
      const isFav = favoriteHashes.has(t.hash);
      const recentIdx = recentHashes.indexOf(t.hash);

      if (character === 'mix' && isFav) score += 20;
      if (
        (t.artistId && likedArtists.has(t.artistId)) ||
        (t.artist && likedArtists.has(t.artist.toLowerCase()))
      ) {
        score += 16;
      }
      if (recentIdx >= 0) score -= 50 - recentIdx * 4;

      return { track: t, score };
    })
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, count).map((s) => s.track);
}
