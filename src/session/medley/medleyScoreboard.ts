// The medley ranking: the best medley scores ever sung, shown beside the
// players on the "Who's singing?" screen. A medley score belongs to the medley,
// not to any of its songs, so it lives here and not in the song highscores.
// Kept in the renderer's own storage: nothing else reads or writes it.

const STORAGE_KEY = 'aetherstar.medley.scoreboard.v1'
/** How many scores the ranking remembers. */
export const MEDLEY_SCOREBOARD_LIMIT = 50

export interface MedleyScoreEntry {
  playerId: string
  /** The name at the time: a deleted player's score stays on the board. */
  name: string
  /** Out of 10,000. */
  score: number
  /** Seconds sung of each song, and how many songs. */
  seconds: number
  songCount: number
  playedAt: number
}

function isEntry(value: unknown): value is MedleyScoreEntry {
  if (typeof value !== 'object' || value === null) return false
  const entry = value as Record<string, unknown>
  return (
    typeof entry.playerId === 'string' &&
    typeof entry.name === 'string' &&
    typeof entry.score === 'number' &&
    typeof entry.seconds === 'number' &&
    typeof entry.songCount === 'number' &&
    typeof entry.playedAt === 'number'
  )
}

/** Best first; an earlier score ranks above a later one that equals it. */
export function rankMedleyScores(entries: readonly MedleyScoreEntry[]): MedleyScoreEntry[] {
  return [...entries].sort((a, b) => b.score - a.score || a.playedAt - b.playedAt)
}

export function loadMedleyScoreboard(storage: Pick<Storage, 'getItem'> | undefined = safeStorage()): MedleyScoreEntry[] {
  try {
    const raw = storage?.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? rankMedleyScores(parsed.filter(isEntry)) : []
  } catch {
    return []
  }
}

/** Adds scores to the ranking and keeps the best `MEDLEY_SCOREBOARD_LIMIT`. Returns the ranking as saved. */
export function recordMedleyScores(
  entries: readonly MedleyScoreEntry[],
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = safeStorage(),
): MedleyScoreEntry[] {
  const ranking = rankMedleyScores([...loadMedleyScoreboard(storage), ...entries]).slice(0, MEDLEY_SCOREBOARD_LIMIT)
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(ranking))
  } catch {
    // Storage full or blocked: the night goes on, the score is simply not kept.
  }
  return ranking
}

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage
  } catch {
    return undefined
  }
}
