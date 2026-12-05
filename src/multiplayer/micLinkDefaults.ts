/**
 * The two knobs behind linking a microphone by sound (Settings > Audio & Mics >
 * Microphone selection), with their ranges and defaults in one place.
 *
 * No imports, so the pure tone detector (steadyTone.ts) and the settings store
 * can share them without one depending on the other -- and cannot drift apart:
 * the detector's own defaults *are* the app's defaults.
 */

/** The shortest and longest note a singer can be asked to hold, in seconds, and the slider's step. */
export const MIC_LINK_HOLD_MIN_SECONDS = 0.5
export const MIC_LINK_HOLD_MAX_SECONDS = 3
export const MIC_LINK_HOLD_STEP_SECONDS = 0.5
export const MIC_LINK_HOLD_DEFAULT_SECONDS = 1.5

/**
 * How sure the pitch detector has to be of a frame for it to count towards the
 * steady note (YIN's `1 - cmndf`, 0..1; see native/src/pitch.rs).
 *
 * The floor is 0.5 because the pitch store already treats anything below that
 * as unvoiced (`MIN_PITCH_CONFIDENCE`), so a lower setting could change nothing.
 * The top is 1.0, which only a perfectly periodic signal reaches: a clean voiced
 * frame typically reads above 0.85, so settings above that start to reject
 * ordinary singing.
 */
export const MIC_LINK_CONFIDENCE_MIN = 0.5
export const MIC_LINK_CONFIDENCE_MAX = 1
export const MIC_LINK_CONFIDENCE_STEP = 0.05
export const MIC_LINK_CONFIDENCE_DEFAULT = 0.6

/** `value` clamped to [min, max] and snapped to `step`, cleaned of float noise (0.6, not 0.6000000000000001). */
function snap(value: number, min: number, max: number, step: number): number {
  const clamped = Math.min(max, Math.max(min, value))
  return Number((Math.round(clamped / step) * step).toFixed(4))
}

/**
 * A usable hold time for whatever was stored or asked for: finite, within the
 * range, and on the slider's step. Anything else is the default, so a damaged
 * file can never make a note take no time (every mic would "win" at once) or a
 * minute (nobody could link anything).
 */
export function sanitizeMicLinkHoldSeconds(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return MIC_LINK_HOLD_DEFAULT_SECONDS
  return snap(value, MIC_LINK_HOLD_MIN_SECONDS, MIC_LINK_HOLD_MAX_SECONDS, MIC_LINK_HOLD_STEP_SECONDS)
}

/** The same for the confidence a frame needs. */
export function sanitizeMicLinkConfidence(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return MIC_LINK_CONFIDENCE_DEFAULT
  return snap(value, MIC_LINK_CONFIDENCE_MIN, MIC_LINK_CONFIDENCE_MAX, MIC_LINK_CONFIDENCE_STEP)
}
