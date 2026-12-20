// The numbers behind the medley results' bars. Pure, so they can be tested.
import { MEDLEY_MAX_SCORE } from './medleyPlan'

/**
 * How fast every bar rises, in medley points per second (the numbers shown in the parts of a bar, which
 * add up to the total above it). One fixed speed for every singer, so a bar with fewer points is done
 * sooner. It used to be 10,000 points in 7 s (about 1,430 per second); 500 is slower than that, so it applies.
 */
export const MEDLEY_BAR_POINTS_PER_SECOND = 500

/** How long a bar that would reach the very top (10,000) takes to rise at that speed. */
export const MEDLEY_BAR_FULL_RISE_MS = (MEDLEY_MAX_SCORE / MEDLEY_BAR_POINTS_PER_SECOND) * 1000

/** How wide a bar could stand at most with the old fixed size, in design units: the base of the sizes below. */
const MEDLEY_BAR_BASE_WIDTH_UNITS = 170

/**
 * How wide a bar may be, in design units, by the number of singers: 3x the old width for one or two,
 * 2x for three or four, 1.25x for more (which is about what eight still fit on a 1920 wide screen; the
 * columns shrink a little by themselves where they do not).
 */
export function medleyBarMaxWidthUnits(playerCount: number): number {
  if (playerCount <= 2) return MEDLEY_BAR_BASE_WIDTH_UNITS * 3
  if (playerCount <= 4) return MEDLEY_BAR_BASE_WIDTH_UNITS * 2
  return MEDLEY_BAR_BASE_WIDTH_UNITS * 1.25
}

/**
 * When the initials and totals may appear: once every bar has finished rising, so the slowest (the
 * winner's) one, in ms from the start of the rise.
 */
export function namesRevealMs(bars: readonly PlayerBar[]): number {
  return bars.reduce((latest, bar) => Math.max(latest, bar.totalMs), 0)
}

/** How much a bar is scaled, sideways and upwards, to grow by `growPx` for its hop. Short bars grow at most by half their height. */
export function pulseScale(width: number, height: number, growPx: number): { x: number; y: number } {
  return {
    x: width > 0 ? 1 + growPx / width : 1,
    y: height > 0 ? 1 + Math.min(growPx / height, 0.5) : 1,
  }
}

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
  /** The song's score, as sung (out of 10,000). */
  score: number
  /**
   * What this song adds to the medley score: its score over the number of songs, as a whole number.
   * The parts of a bar add up to exactly the total shown above it, so this is what the bar shows in
   * the song's part.
   */
  shownScore: number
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
 * Each song's share of the medley score as whole numbers that add up to exactly the rounded mean
 * (the largest remainders get the rounding): 9,000 and 8,000 over two songs are 4,500 and 4,000,
 * which add up to the 8,500 above the bar.
 */
function shareOutMedleyScore(scores: readonly number[]): number[] {
  if (scores.length === 0) return []
  const total = Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length)
  const shares = scores.map((score) => score / scores.length)
  const wholes = shares.map((share) => Math.floor(share))
  const missing = total - wholes.reduce((sum, whole) => sum + whole, 0)
  const byRemainder = shares
    .map((share, index) => ({ index, remainder: share - wholes[index] }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index)
  for (let k = 0; k < Math.min(missing, byRemainder.length); k += 1) wholes[byRemainder[k].index] += 1
  return wholes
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
  const playedScores = songScores.filter((score): score is number => score !== null)
  const played = playedScores.length
  const shown = shareOutMedleyScore(playedScores.map((score) => Math.min(MEDLEY_MAX_SCORE, Math.max(0, score))))
  let playedSoFar = 0
  const segments: BarSegment[] = []
  let elapsed = 0
  let totalPercent = 0
  songScores.forEach((score, songIndex) => {
    if (score === null || played === 0) return
    const shownScore = shown[playedSoFar]
    playedSoFar += 1
    const clamped = Math.min(MEDLEY_MAX_SCORE, Math.max(0, score))
    const heightPercent = (clamped / (played * MEDLEY_MAX_SCORE)) * 100
    // Whole milliseconds, so the delays add up exactly and read cleanly.
    const durationMs = Math.round((heightPercent / 100) * fullRiseMs)
    segments.push({ songIndex, score, shownScore, heightPercent, delayMs: elapsed, durationMs })
    elapsed += durationMs
    totalPercent += heightPercent
  })
  return { segments, totalPercent, totalMs: elapsed }
}
