import { SwarmTrack, WaveCharacter } from '../types';

export interface WaveSignals {
  /** trackHash -> number of early skips */
  skippedTracks: Record<string, number>;
  /** lowercase artist name / artistId -> net affinity (-5..+10) from completions (+1.5) & early skips (-1) */
  artistAffinity: Record<string, number>;
  /** last completed or actively enjoyed BPM (for smooth tempo transitions) */
  preferredBpm?: number;
}

export const EMPTY_WAVE_SIGNALS: WaveSignals = {
  skippedTracks: {},
  artistAffinity: {},
};

export interface WaveContext {
  tracks: SwarmTrack[];
  currentHash: string | null;
  character: WaveCharacter;
  favoriteHashes: Set<string>;
  dislikedHashes: Set<string>;
  recentHashes: string[];
  sessionSeed?: number;
  signals?: WaveSignals;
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
 * Upgraded smart recommendation engine for "Моя волна":
 * - Only 2 modes: "mix" (balanced library blend, gentle favorite nudge) & "discovery" (unliked tracks only).
 * - Disliked tracks are NEVER returned.
 * - Learns from listening behavior:
 *   - Early skips penalize the skipped track and mildly cool down that artist.
 *   - Full listens (>75% completion) boost that artist's affinity and adapt session BPM tempo.
 *   - Smooth BPM flow (+10 when within ±15 BPM of current/preferred tempo).
 *   - Artist variety guard (-22 penalty against repeating the exact same artist back-to-back).
 *   - Strong 40-track anti-repeat decay + deterministic jitter so queue order stays rock-solid.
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
    signals = EMPTY_WAVE_SIGNALS,
  } = ctx;

  // Hard filter: never play disliked tracks
  let pool = tracks.filter((t) => !dislikedHashes.has(t.hash));

  if (character === 'discovery') {
    pool = pool.filter((t) => !favoriteHashes.has(t.hash));
  }

  if (pool.length === 0) return [];

  const currentTrack = currentHash ? tracks.find((t) => t.hash === currentHash) || null : null;
  const currentArtistKey = currentTrack?.artist ? currentTrack.artist.trim().toLowerCase() : '';
  const targetBpm = currentTrack?.bpm || signals.preferredBpm || 0;

  // Prefer not immediately repeating currentHash when other tracks exist
  const candidates = pool.length > 1 ? pool.filter((t) => t.hash !== currentHash) : pool;

  const likedArtists = new Set<string>();
  for (const t of tracks) {
    if (favoriteHashes.has(t.hash)) {
      if (t.artistId) likedArtists.add(t.artistId);
      if (t.artist) likedArtists.add(t.artist.trim().toLowerCase());
    }
  }

  const scored = candidates
    .map((t) => {
      // Base + wide deterministic spread (0..24) so Mix feels genuinely varied across large libraries
      let score = 20 + deterministicJitter(t.hash, sessionSeed) * 24;

      const isFav = favoriteHashes.has(t.hash);
      const artistKey = (t.artist || '').trim().toLowerCase();
      const recentIdx = recentHashes.indexOf(t.hash);

      // 1. Gentle favorite nudge in Mix (intentionally small so Favorites don't dominate Mix!)
      if (character === 'mix' && isFav) {
        score += 4;
      }

      // 2. Mild artist affinity from liked artists (+6)
      if ((t.artistId && likedArtists.has(t.artistId)) || (artistKey && likedArtists.has(artistKey))) {
        score += 6;
      }

      // 3. Behavioral learning: completions boost artist, early skips cool down track & artist
      const skipCount = signals.skippedTracks[t.hash] || 0;
      if (skipCount > 0) {
        score -= Math.min(48, skipCount * 22);
      }
      const affinity =
        (t.artistId && signals.artistAffinity[t.artistId]) ||
        (artistKey && signals.artistAffinity[artistKey]) ||
        0;
      if (affinity !== 0) {
        score += Math.max(-24, Math.min(20, affinity * 3.5));
      }

      // 4. Mood & smooth BPM / tempo flow
      if (character === 'chill' && t.bpm > 0) {
        if (t.bpm <= 102) score += 20;
        else if (t.bpm <= 116) score += 8;
        else if (t.bpm >= 132) score -= 18;
      } else if (character === 'energetic' && t.bpm > 0) {
        if (t.bpm >= 122) score += 20;
        else if (t.bpm >= 110) score += 8;
        else if (t.bpm <= 96) score -= 18;
      } else if (targetBpm > 0 && t.bpm > 0) {
        const bpmDiff = Math.abs(t.bpm - targetBpm);
        if (bpmDiff <= 12) score += 10;
        else if (bpmDiff <= 22) score += 5;
        else if (bpmDiff > 45) score -= 4;
      }

      // 5. Artist variety guard: avoid playing the same artist twice in a row when other artists exist
      if (currentArtistKey && artistKey && artistKey === currentArtistKey) {
        score -= 22;
      }

      // 6. Strong 40-track anti-repeat decay
      if (recentIdx >= 0) {
        score -= Math.max(8, 65 - recentIdx * 1.6);
      }

      return { track: t, score };
    })
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, count).map((s) => s.track);
}
