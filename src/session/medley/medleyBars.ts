// The numbers behind the medley results' bars. Pure, so they can be tested.
import { MEDLEY_MAX_SCORE } from './medleyPlan'

/** How long a bar that would reach the very top takes to rise. Every bar rises at this one speed. */
export const MEDLEY_BAR_FULL_RISE_MS = 7000

/**
 * Players seated for the podium: the winner in the middle, second on their left,
 * third on their right, fourth beside second, fifth beside third, and so on --
 * so with eight players the row reads 8 6 4 2 1 3 5 7. `ranked` is best first.
 */
export function podiumOrder<T>(ranked: readonly T[]): T[] {
  const left: T[] = []
  const right: T[] = []
  ranked.forEach((player, index) => {
    if (index === 0) return
    // Ranks 2, 4, 6... (odd indexes) to the left, ranks 3, 5, 7... to the right.
    if (index % 2 === 1) left.unshift(player)
    else right.push(player)
  })
  return ranked.length === 0 ? [] : [...left, ranked[0], ...right]
}

/** "Alex Smith" -> "AS", "Robin" -> "RO": the first letters of up to three words, or the first two of a single word. */
export function playerInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return '?'
  const letters =
    words.length === 1
      ? Array.from(words[0]).slice(0, 2)
      : words.slice(0, 3).map((word) => Array.from(word)[0])
  return letters.join('').toLocaleUpperCase()
}

export interface BarSegment {
  songIndex: number
  /** The song's score, as sung. */
  score: number
  /** How tall it stands in the bar, as a percentage of the full height (the bar's top is 10,000 on every song). */
  heightPercent: number
  /** When it starts rising and how long it takes, in ms from the start of the whole rise. */
  delayMs: number
  durationMs: number
}

export interface PlayerBar {
  segments: BarSegment[]
  /** The whole bar's height, as a percentage of the full height: the medley score over 10,000. */
  totalPercent: number
  /** When the bar has finished rising, in ms. */
  totalMs: number
}

/**
 * A player's bar: the songs' segments one on top of the other, each rising once
 * the one under it has. Every bar rises at the same speed from the same moment,
 * so the higher a bar finishes, the longer it was rising. A song that never
 * played (null) has no segment and is not counted in the mean -- so the segments
 * add up to the medley score.
 */
export function buildPlayerBar(
  songScores: readonly (number | null)[],
  fullRiseMs: number = MEDLEY_BAR_FULL_RISE_MS,
): PlayerBar {
  const played = songScores.filter((score): score is number => score !== null).length
  const segments: BarSegment[] = []
  let elapsed = 0
  let totalPercent = 0
  songScores.forEach((score, songIndex) => {
    if (score === null || played === 0) return
    const clamped = Math.min(MEDLEY_MAX_SCORE, Math.max(0, score))
    const heightPercent = (clamped / (played * MEDLEY_MAX_SCORE)) * 100
    // Whole milliseconds, so the delays add up exactly and read cleanly.
    const durationMs = Math.round((heightPercent / 100) * fullRiseMs)
    segments.push({ songIndex, score, heightPercent, delayMs: elapsed, durationMs })
    elapsed += durationMs
    totalPercent += heightPercent
  })
  return { segments, totalPercent, totalMs: elapsed }
}
