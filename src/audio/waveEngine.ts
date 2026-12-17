import { Playlist, SwarmTrack, WaveCharacter, WaveLanguage } from '../types';

export interface WaveSignals {
  /** trackHash -> number of early skips */
  skippedTracks: Record<string, number>;
  /** lowercase artist name / artistId -> net affinity (-5..+10) from completions (+1.5) & early skips (-1) */
  artistAffinity: Record<string, number>;
  /** lowercase artist name -> epoch ms until which this artist is cooled down (e.g. 2 consecutive skips) */
  artistCooldownUntil?: Record<string, number>;
  /** last skipped artist key + streak counter for 2-skip cooldown detection */
  lastSkipArtist?: string;
  lastSkipStreak?: number;
  /** last completed or actively enjoyed BPM / energy (0..100) */
  preferredBpm?: number;
  preferredEnergy?: number;
}

export const EMPTY_WAVE_SIGNALS: WaveSignals = {
  skippedTracks: {},
  artistAffinity: {},
  artistCooldownUntil: {},
};

const WAVE_SIGNALS_STORAGE_KEY = 'seedwave_wave_signals_v2';

export function loadWaveSignals(): WaveSignals {
  try {
    const raw = localStorage.getItem(WAVE_SIGNALS_STORAGE_KEY);
    if (!raw) return { ...EMPTY_WAVE_SIGNALS, skippedTracks: {}, artistAffinity: {}, artistCooldownUntil: {} };
    const parsed = JSON.parse(raw);
    const now = Date.now();
    const cleanedCooldowns: Record<string, number> = {};
    if (parsed?.artistCooldownUntil && typeof parsed.artistCooldownUntil === 'object') {
      for (const [k, v] of Object.entries(parsed.artistCooldownUntil)) {
        if (typeof v === 'number' && v > now) cleanedCooldowns[k] = v;
      }
    }
    return {
      skippedTracks: parsed?.skippedTracks && typeof parsed.skippedTracks === 'object' ? parsed.skippedTracks : {},
      artistAffinity: parsed?.artistAffinity && typeof parsed.artistAffinity === 'object' ? parsed.artistAffinity : {},
      artistCooldownUntil: cleanedCooldowns,
      lastSkipArtist: typeof parsed?.lastSkipArtist === 'string' ? parsed.lastSkipArtist : undefined,
      lastSkipStreak: Number(parsed?.lastSkipStreak) || 0,
      preferredBpm: Number(parsed?.preferredBpm) || undefined,
      preferredEnergy: Number(parsed?.preferredEnergy) || undefined,
    };
  } catch {
    return { ...EMPTY_WAVE_SIGNALS, skippedTracks: {}, artistAffinity: {}, artistCooldownUntil: {} };
  }
}

export function saveWaveSignals(signals: WaveSignals): void {
  try {
    localStorage.setItem(WAVE_SIGNALS_STORAGE_KEY, JSON.stringify(signals));
  } catch {
    // ignore quota errors
  }
}

/**
 * Automatic language classifier based on Cyrillic vs Latin characters in artist + title.
 */
export function detectTrackLanguage(track: Pick<SwarmTrack, 'title' | 'artist'>): 'ru' | 'foreign' {
  const sample = `${track.artist || ''} ${track.title || ''}`;
  return /[а-яёА-ЯЁ]/.test(sample) ? 'ru' : 'foreign';
}

/**
 * Computes real track energy (0..100) from waveformPeaks density + dynamic punch + BPM (if non-default).
 */
export function computeTrackEnergy(track: Pick<SwarmTrack, 'waveformPeaks' | 'bpm'>): number {
  const peaks = Array.isArray(track.waveformPeaks) ? track.waveformPeaks : [];
  let energy = 52;
  if (peaks.length >= 8) {
    let sum = 0;
    let highCount = 0;
    let diffSum = 0;
    for (let i = 0; i < peaks.length; i++) {
      const p = Number(peaks[i]) || 0;
      sum += p;
      if (p >= 0.72) highCount++;
      if (i > 0) diffSum += Math.abs(p - (Number(peaks[i - 1]) || 0));
    }
    const mean = sum / peaks.length; // typically 0.35..0.85
    const loudRatio = highCount / peaks.length; // 0..1
    const punch = diffSum / Math.max(1, peaks.length - 1); // 0.05..0.35
    // Blend loudness density + high-energy peaks + rhythmic punch into 10..98
    energy = Math.round(Math.max(10, Math.min(98, mean * 62 + loudRatio * 34 + punch * 55)));
  }
  if (track.bpm && track.bpm > 0 && track.bpm !== 110) {
    const bpmScore = Math.max(15, Math.min(98, ((track.bpm - 65) / 100) * 100));
    energy = Math.round(energy * 0.65 + bpmScore * 0.35);
  }
  return energy;
}

export interface WaveContext {
  tracks: SwarmTrack[];
  currentHash: string | null;
  character: WaveCharacter;
  language?: WaveLanguage;
  unheardOnly?: boolean;
  seedTrackHash?: string | null;
  playlists?: Playlist[];
  playCounts?: Record<string, number>;
  lastPlayedAt?: Record<string, number>;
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
 * Next-gen smart recommendation engine for "Моя волна":
 * - Language filter: 'all' | 'ru' | 'foreign'
 * - Real energy calculation (0..100) from waveformPeaks for accurate "Спокойнее" / "Бодрее" & smooth flow
 * - True "Волна по треку" (matches anchor energy, language, artist & co-occurring playlist artists)
 * - Persistent behavioral memory + 2-hour cooldown after 2 consecutive skips of the same artist
 * - 5-track sliding artist variety guard
 * - "Ни разу не слушал" filter (plays === 0) + subtle time-of-day energy adaptation
 */
export function buildWaveQueue(ctx: WaveContext, count = 10): SwarmTrack[] {
  const {
    tracks,
    currentHash,
    character,
    language = 'all',
    unheardOnly = false,
    seedTrackHash = null,
    playlists = [],
    playCounts = {},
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

  if (language !== 'all') {
    const langFiltered = pool.filter((t) => detectTrackLanguage(t) === language);
    if (langFiltered.length > 0) pool = langFiltered;
  }

  if (unheardOnly) {
    const unheard = pool.filter((t) => (playCounts[t.hash] || 0) === 0);
    if (unheard.length > 0) pool = unheard;
  }

  if (pool.length === 0) return [];

  const trackByHash = new Map<string, SwarmTrack>();
  for (const t of tracks) trackByHash.set(t.hash, t);

  const currentTrack = currentHash ? trackByHash.get(currentHash) || null : null;
  const seedTrack = seedTrackHash ? trackByHash.get(seedTrackHash) || null : null;
  const anchorTrack = seedTrack || currentTrack;

  const anchorEnergy = anchorTrack ? computeTrackEnergy(anchorTrack) : signals.preferredEnergy || 55;
  const anchorLang = seedTrack ? detectTrackLanguage(seedTrack) : null;
  const anchorArtistKey = seedTrack?.artist ? seedTrack.artist.trim().toLowerCase() : '';

  // Build co-occurring playlist artists for "Волна по треку"
  const relatedArtistKeys = new Set<string>();
  if (seedTrack && playlists.length > 0) {
    for (const pl of playlists) {
      if (!pl.trackHashes?.includes(seedTrack.hash)) continue;
      for (const h of pl.trackHashes) {
        const peerTrack = trackByHash.get(h);
        if (peerTrack?.artist) relatedArtistKeys.add(peerTrack.artist.trim().toLowerCase());
      }
    }
  }

  // Last 5 played artist keys for strong variety spacing
  const recentArtistPositions = new Map<string, number>();
  for (let i = 0; i < Math.min(5, recentHashes.length); i++) {
    const rt = trackByHash.get(recentHashes[i]);
    const key = rt?.artist ? rt.artist.trim().toLowerCase() : '';
    if (key && !recentArtistPositions.has(key)) recentArtistPositions.set(key, i);
  }
  if (currentTrack?.artist) {
    recentArtistPositions.set(currentTrack.artist.trim().toLowerCase(), 0);
  }

  // Prefer not immediately repeating currentHash
  const candidates = pool.length > 1 ? pool.filter((t) => t.hash !== currentHash) : pool;

  const likedArtists = new Set<string>();
  for (const t of tracks) {
    if (favoriteHashes.has(t.hash)) {
      if (t.artistId) likedArtists.add(t.artistId);
      if (t.artist) likedArtists.add(t.artist.trim().toLowerCase());
    }
  }

  const now = Date.now();
  const hour = new Date().getHours();
  const isNight = hour >= 23 || hour < 6;
  const isDay = hour >= 9 && hour < 20;
  const cooldowns = signals.artistCooldownUntil || {};

  const scored = candidates
    .map((t) => {
      let score = 20 + deterministicJitter(t.hash, sessionSeed) * 24;

      const isFav = favoriteHashes.has(t.hash);
      const artistKey = (t.artist || '').trim().toLowerCase();
      const recentIdx = recentHashes.indexOf(t.hash);
      const energy = computeTrackEnergy(t);

      // 1. Gentle favorite nudge in Mix
      if (character === 'mix' && isFav && !seedTrack) {
        score += 4;
      }

      // 2. Mild artist affinity from liked artists
      if (!seedTrack && ((t.artistId && likedArtists.has(t.artistId)) || (artistKey && likedArtists.has(artistKey)))) {
        score += 6;
      }

      // 3. Persistent behavioral learning + 2-hour cooldown after 2 consecutive skips of an artist
      const skipCount = signals.skippedTracks[t.hash] || 0;
      if (skipCount > 0) {
        score -= Math.min(48, skipCount * 22);
      }
      if (artistKey && cooldowns[artistKey] && cooldowns[artistKey] > now) {
        score -= 62;
      }
      const affinity =
        (t.artistId && signals.artistAffinity[t.artistId]) ||
        (artistKey && signals.artistAffinity[artistKey]) ||
        0;
      if (affinity !== 0) {
        score += Math.max(-24, Math.min(20, affinity * 3.5));
      }

      // 4. "Волна по треку" similarity scoring (energy + language + playlist co-artists)
      if (seedTrack) {
        const energyDiff = Math.abs(energy - anchorEnergy);
        if (energyDiff <= 10) score += 22;
        else if (energyDiff <= 20) score += 12;
        else if (energyDiff >= 34) score -= 18;

        if (anchorLang && detectTrackLanguage(t) === anchorLang) {
          score += 14;
        }
        if (artistKey && relatedArtistKeys.has(artistKey) && artistKey !== anchorArtistKey) {
          score += 18;
        } else if (artistKey && artistKey === anchorArtistKey) {
          score += 10;
        }
      } else {
        // 5. Real energy & harmonic BPM scoring for modes + time-of-day adaptation
        const anchorBpm = currentTrack?.bpm || signals.preferredBpm || 116;
        const bpmDiff = Math.abs((t.bpm || 116) - anchorBpm);
        if (bpmDiff <= 10) score += 7;
        else if (bpmDiff <= 18) score += 3;

        if (character === 'chill') {
          if (energy <= 46) score += 26;
          else if (energy <= 58) score += 10;
          else if (energy >= 70) score -= 24;
        } else if (character === 'energetic') {
          if (energy >= 68) score += 26;
          else if (energy >= 56) score += 10;
          else if (energy <= 44) score -= 24;
        } else if (character === 'workout') {
          if (energy >= 70 || (t.bpm || 0) >= 122) score += 30;
          else if (energy >= 58) score += 12;
          else score -= 24;
        } else if (character === 'focus') {
          if (energy <= 48 && (t.bpm || 116) <= 116) score += 28;
          else if (energy <= 58) score += 10;
          else score -= 22;
        } else if (character === 'drive') {
          if (energy >= 52 && energy <= 78) score += 24;
          if (favoriteHashes.has(t.hash)) score += 6;
        } else if (character === 'party') {
          if (energy >= 66) score += 26;
          if (favoriteHashes.has(t.hash) || (playCounts[t.hash] || 0) >= 60) score += 12;
        } else {
          // Smooth energy flow in Mix/Discovery + subtle time-of-day nudge
          const eDiff = Math.abs(energy - anchorEnergy);
          if (eDiff <= 14) score += 8;
          if (isNight && energy <= 56) score += 6;
          else if (isDay && energy >= 52) score += 4;
        }
      }

      // 6. 5-track sliding artist variety guard
      if (artistKey && recentArtistPositions.has(artistKey)) {
        const pos = recentArtistPositions.get(artistKey)!;
        if (pos === 0) score -= 28;
        else if (pos <= 2) score -= 14;
        else score -= 7;
      }

      // 7. Strong anti-repeat decay across the last 40 played tracks
      if (recentIdx >= 0) {
        const recencyFactor = Math.max(0.15, 1 - recentIdx / 40);
        score -= 42 * recencyFactor;
      }

      // 8. Slight preference for well-seeded tracks
      score += Math.min(3, t.seedsCount);

      return { track: t, score };
    })
    .sort((a, b) => b.score - a.score);

  // Greedy pick to also avoid repeating the same artist back-to-back inside the returned queue
  const result: SwarmTrack[] = [];
  const used = new Set<string>();
  let lastArtist = currentTrack?.artist ? currentTrack.artist.trim().toLowerCase() : '';
  while (result.length < count && result.length < scored.length) {
    let pickIdx = -1;
    for (let i = 0; i < scored.length; i++) {
      const cand = scored[i].track;
      if (used.has(cand.hash)) continue;
      const aKey = (cand.artist || '').trim().toLowerCase();
      if (aKey && aKey === lastArtist && result.length + 1 < scored.length) continue;
      pickIdx = i;
      break;
    }
    if (pickIdx < 0) {
      pickIdx = scored.findIndex((s) => !used.has(s.track.hash));
    }
    if (pickIdx < 0) break;
    const picked = scored[pickIdx].track;
    used.add(picked.hash);
    result.push(picked);
    lastArtist = (picked.artist || '').trim().toLowerCase();
  }

  return result;
}

/**
 * Generates a short human-friendly Russian badge explaining why "Моя волна" chose this track.
 */
export function getWaveTrackReason(
  track: SwarmTrack | null,
  opts: {
    character: WaveCharacter;
    language: WaveLanguage;
    unheardOnly: boolean;
    seedTrack?: SwarmTrack | null;
    playCounts?: Record<string, number>;
    lastPlayedAt?: Record<string, number>;
    signals?: WaveSignals;
  }
): string | null {
  if (!track) return null;
  if (opts.seedTrack) {
    return `Похоже на «${opts.seedTrack.title}»`;
  }
  const plays = opts.playCounts?.[track.hash] || 0;
  if (opts.unheardOnly || plays === 0) {
    return 'Ни разу не слушал';
  }
  if (opts.character === 'discovery') return 'Новое для тебя';
  if (opts.character === 'energetic') return 'Бодрый ритм';
  if (opts.character === 'chill') return 'Спокойная атмосфера';
  if (opts.character === 'workout') return 'Для тренировки и зала';
  if (opts.character === 'focus') return 'Для фокуса и работы';
  if (opts.character === 'drive') return 'Ночной драйв в дорогу';
  if (opts.character === 'party') return 'Хиты для вечеринки';

  const lastAt = opts.lastPlayedAt?.[track.hash];
  if (lastAt && Date.now() - lastAt > 14 * 24 * 60 * 60 * 1000) {
    return 'Давно не слушал';
  }
  const artistKey = (track.artist || '').trim().toLowerCase();
  const aff = opts.signals?.artistAffinity?.[artistKey] || 0;
  if (aff >= 2) {
    return `Тебе заходит ${track.artist}`;
  }
  const hour = new Date().getHours();
  if (hour >= 23 || hour < 6) return 'Ночной поток';
  if (opts.language === 'ru') return 'Русская волна';
  if (opts.language === 'foreign') return 'Зарубежная волна';
  return 'Подобрано для тебя';
}


/**
 * Generates a deterministic daily 25-track "Плейлист дня" that refreshes every morning at 06:00 local time.
 * Blends user favorites, forgotten gems, and fresh discoveries with artist spacing.
 */
export function buildDailyPlaylist(
  tracks: SwarmTrack[],
  favoriteHashes: Set<string>,
  dislikedHashes: Set<string>,
  lastPlayedAt: Record<string, number> = {}
): { dayKey: string; tracks: SwarmTrack[] } {
  const shifted = new Date(Date.now() - 6 * 60 * 60 * 1000);
  const dayKey = `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, '0')}-${String(shifted.getDate()).padStart(2, '0')}`;
  let daySeed = 2166136261;
  for (let i = 0; i < dayKey.length; i++) {
    daySeed = Math.imul(daySeed ^ dayKey.charCodeAt(i), 16777619);
  }
  const pool = tracks.filter((t) => !dislikedHashes.has(t.hash) && !t.isDemo);
  if (pool.length === 0) return { dayKey, tracks: [] };

  const scored = pool
    .map((t) => {
      let score = deterministicJitter(t.hash, daySeed) * 30;
      if (favoriteHashes.has(t.hash)) score += 16;
      const last = lastPlayedAt[t.hash] || 0;
      if (last === 0) score += 10; // fresh discovery
      else if (Date.now() - last > 7 * 24 * 60 * 60 * 1000) score += 12; // forgotten gem
      return { track: t, score };
    })
    .sort((a, b) => b.score - a.score);

  const out: SwarmTrack[] = [];
  const usedArtists = new Map<string, number>();
  for (const s of scored) {
    if (out.length >= 25) break;
    const ak = (s.track.artist || '').trim().toLowerCase();
    const count = usedArtists.get(ak) || 0;
    if (count >= 2 && scored.length > 40) continue;
    usedArtists.set(ak, count + 1);
    out.push(s.track);
  }
  return { dayKey, tracks: out };
}
