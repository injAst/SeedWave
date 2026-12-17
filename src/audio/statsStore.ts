export interface ListeningStats {
  totalSeconds: number;
  trackSeconds: Record<string, number>;
  artistSeconds: Record<string, number>;
  lastPlayedAt: Record<string, number>;
}

const STATS_KEY = 'seedwave_listening_stats_v1';

export const EMPTY_STATS: ListeningStats = {
  totalSeconds: 0,
  trackSeconds: {},
  artistSeconds: {},
  lastPlayedAt: {},
};

function getStatsKey(scope?: string): string {
  return scope ? `${STATS_KEY}:${scope}` : STATS_KEY;
}

export function loadListeningStats(scope?: string): ListeningStats {
  try {
    const raw = localStorage.getItem(getStatsKey(scope));
    if (!raw) return { ...EMPTY_STATS, trackSeconds: {}, artistSeconds: {}, lastPlayedAt: {} };
    const parsed = JSON.parse(raw);
    return {
      totalSeconds: Number(parsed?.totalSeconds) || 0,
      trackSeconds: parsed?.trackSeconds && typeof parsed.trackSeconds === 'object' ? parsed.trackSeconds : {},
      artistSeconds: parsed?.artistSeconds && typeof parsed.artistSeconds === 'object' ? parsed.artistSeconds : {},
      lastPlayedAt: parsed?.lastPlayedAt && typeof parsed.lastPlayedAt === 'object' ? parsed.lastPlayedAt : {},
    };
  } catch {
    return { ...EMPTY_STATS, trackSeconds: {}, artistSeconds: {}, lastPlayedAt: {} };
  }
}

export function saveListeningStats(stats: ListeningStats, scope?: string): void {
  try {
    localStorage.setItem(getStatsKey(scope), JSON.stringify(stats));
  } catch {}
}

export function formatDurationHuman(totalSec: number): string {
  const mins = Math.max(0, Math.round(totalSec / 60));
  if (mins < 60) return `${mins} мин`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h} ч ${m} мин` : `${h} ч`;
}
