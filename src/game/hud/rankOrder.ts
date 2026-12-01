/**
 * The live standings: singers ordered by score, highest first.
 *
 * Ties keep the caller's order -- the lane order -- and a singer only passes
 * another by scoring *more*. That is deliberate: at the start of a song every
 * score is 0, and two singers level on a score must not trade places every
 * time the sort runs. Scores only go up during a song, so a swap always means
 * someone really overtook someone.
 */
export interface Ranked<T> {
  item: T
  score: number
}

/**
 * @param items   The singers, in the order ties should fall back to.
 * @param scoreOf Their current score, or undefined for a singer with no score entry (dropped).
 */
export function rankByScore<T>(items: readonly T[], scoreOf: (item: T) => number | undefined): Ranked<T>[] {
  return items
    .map((item, index) => ({ item, index, score: scoreOf(item) }))
    .filter((row): row is { item: T; index: number; score: number } => row.score !== undefined)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ item, score }) => ({ item, score }))
}
