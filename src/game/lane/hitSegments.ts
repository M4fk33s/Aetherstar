// The parts of a note that were actually sung in tolerance, and how a note pill
// shows them (Settings > Graphics > Note bars). A segment is a [from, to] pair
// in fractions of the note's length, ascending and disjoint.
export type HitSegment = readonly [number, number]

/**
 * Gaps up to this long are filled in (Settings > Graphics > Note bars): short
 * ones are detector flicker or vibrato more than a miss.
 */
export const HIT_GAP_DEFAULT_MS = 70
export const HIT_GAP_MIN_MS = 10
export const HIT_GAP_MAX_MS = 100

/** How far above and below the pill the clip reaches, so the fill's glow is not cut off. */
const GLOW_ROOM_PX = 40

const percent = (fraction: number) => `${Math.round(Math.min(1, Math.max(0, fraction)) * 1000) / 10}%`

/**
 * A CSS `clip-path` that keeps only the segments: one rectangle each, joined
 * along the bottom edge (a join of zero height, so it draws nothing).
 */
export function segmentsClipPath(segments: readonly HitSegment[]): string {
  if (segments.length === 0) return 'inset(0 100% 0 0)'
  const top = `-${GLOW_ROOM_PX}px`
  const bottom = `calc(100% + ${GLOW_ROOM_PX}px)`
  const points = segments.flatMap(([from, to]) => {
    const left = percent(from)
    const right = percent(to)
    return [`${left} ${bottom}`, `${left} ${top}`, `${right} ${top}`, `${right} ${bottom}`]
  })
  return `polygon(${points.join(', ')})`
}

/**
 * Judged intervals (ms, flat `[a0, b0, a1, b1, ...]`) as segments of the note
 * from `start` to `end`. Small gaps are closed, and a note sung from its first
 * charged moment `from` (after the onset grace) or up to the last audio heard
 * `to` reaches that edge of the pill.
 */
export function segmentsFromIntervals(
  intervals: readonly number[],
  start: number,
  end: number,
  from: number,
  to: number,
  gapMs: number = HIT_GAP_DEFAULT_MS,
): HitSegment[] {
  const merged: [number, number][] = []
  for (let i = 0; i + 1 < intervals.length; i += 2) {
    const last = merged[merged.length - 1]
    if (last && intervals[i] - last[1] <= gapMs) last[1] = intervals[i + 1]
    else merged.push([intervals[i], intervals[i + 1]])
  }
  if (merged.length === 0) return []
  const first = merged[0]
  const final = merged[merged.length - 1]
  if (first[0] - from <= gapMs) first[0] = start
  if (to - final[1] <= gapMs) final[1] = end
  return merged.map(([a, b]) => [(a - start) / (end - start), (b - start) / (end - start)] as const)
}
