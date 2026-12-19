// The medley ranking: each singer's best medley score in each kind of medley
// (9 songs of 20 s, 6 of 30 s, 4 of 40 s), shown beside the players on the
// "Who's singing?" screen -- so a singer is on it at most three times. A medley
// score belongs to the medley,
// not to any of its songs, so it lives here and not in the song highscores.
// Kept in the renderer's own storage: nothing else reads or writes it.

const STORAGE_KEY = 'aetherstar.medley.scoreboard.v1'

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

/** Which kind of medley an entry is: the two together say 9 x 20 s, 6 x 30 s or 4 x 40 s. */
function categoryOf(entry: MedleyScoreEntry): string {
  return `${entry.songCount}x${entry.seconds}`
}

/**
 * Each singer's best score in each kind of medley, best first. Older, lower
 * scores of the same singer in the same kind of medley are not on the ranking
 * (and so are dropped when it is next saved).
 */
export function bestScoresPerPlayer(entries: readonly MedleyScoreEntry[]): MedleyScoreEntry[] {
  const seen = new Set<string>()
  const best: MedleyScoreEntry[] = []
  // Ranked first, so the first of each singer-and-kind met is that singer's best.
  for (const entry of rankMedleyScores(entries)) {
    const key = `${entry.playerId}|${categoryOf(entry)}`
    if (seen.has(key)) continue
    seen.add(key)
    best.push(entry)
  }
  return best
}

export function loadMedleyScoreboard(storage: Pick<Storage, 'getItem'> | undefined = safeStorage()): MedleyScoreEntry[] {
  try {
    const raw = storage?.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? bestScoresPerPlayer(parsed.filter(isEntry)) : []
  } catch {
    return []
  }
}

/** Adds scores to the ranking, keeping each singer's best per kind of medley. Returns the ranking as saved. */
export function recordMedleyScores(
  entries: readonly MedleyScoreEntry[],
  storage: Pick<Storage, 'getItem' | 'setItem'> | undefined = safeStorage(),
): MedleyScoreEntry[] {
  const ranking = bestScoresPerPlayer([...loadMedleyScoreboard(storage), ...entries])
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
