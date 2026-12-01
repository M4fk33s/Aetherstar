/**
 * Pure maths for the level-reactive rim on the Player Selection screen: how
 * much thicker a picked player's rim gets for a given microphone level.
 *
 * Kept apart from the component so the mapping -- the part that can be wrong in
 * a way you only notice at a party -- is asserted directly.
 */
import { rmsToDb } from '../audio/vu/levelScale'

/**
 * At or below this the rim does not move.
 *
 * A live mic in a quiet room sits around -55 to -45 dBFS on room tone alone
 * (see levelScale.ts), and a rim that twitches at room tone would read as a
 * broken mic. -44 is just above it: breathing and background noise are
 * ignored, a voice is not.
 */
export const RING_FLOOR_DB = -44

/** At or above this the rim is as thick as it gets: a loud sung note, just short of clipping. */
export const RING_CEILING_DB = -6

/** How much of its range the rim uses, 0..1, for a mic level (RMS amplitude, 0..1). */
export function ringFraction(rms: number): number {
  const db = rmsToDb(rms)
  return Math.min(1, Math.max(0, (db - RING_FLOOR_DB) / (RING_CEILING_DB - RING_FLOOR_DB)))
}

/**
 * The largest extra thickness the rim gains, in px, for a badge of this size.
 *
 * It scales with the badge so it reads the same at 1080p and 4K, like the rim's
 * own width, and never falls below a few pixels so a small badge still shows it.
 */
export function maxRingExtraFor(badgeSize: number): number {
  return Math.max(4, Math.round(badgeSize * 0.07))
}

/**
 * Extra rim thickness for a mic level, in px, in half-pixel steps.
 *
 * Stepped so a level that wobbles in the third decimal does not repaint the
 * rim for no visible change; a half pixel is below what the eye resolves.
 */
export function ringExtraPxFor(rms: number, maxExtraPx: number): number {
  return Math.round(ringFraction(rms) * maxExtraPx * 2) / 2
}
