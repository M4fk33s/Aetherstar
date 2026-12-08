import type { FrameStats } from './types'

/**
 * Rolling fps/frame-time from a buffer of consecutive rAF `performance.now()`
 * timestamps (oldest first, newest last). Averages every delta in the buffer rather than just the last one, so a single stall
 * shows up as a dip instead of being masked by otherwise-steady frames.
 */
export function computeFrameStats(frameTimestampsMs: number[]): FrameStats {
  if (frameTimestampsMs.length < 2) return { fps: 0, frameTimeMs: 0 }

  const deltas: number[] = []
  for (let i = 1; i < frameTimestampsMs.length; i++) {
    deltas.push(frameTimestampsMs[i] - frameTimestampsMs[i - 1])
  }

  const frameTimeMs = deltas.reduce((sum, d) => sum + d, 0) / deltas.length
  const fps = frameTimeMs > 0 ? 1000 / frameTimeMs : 0

  return { fps, frameTimeMs }
}

/** A millisecond under 2, 3 and 6 refreshes at 60 Hz; see `FrameSummary.over33Ms`. */
const BOUND_33_MS = 32.5
const BOUND_50_MS = 49
const BOUND_100_MS = 99

/** Distribution of a recording's frame-to-frame times: what "smooth" is actually made of. */
export interface FrameSummary {
  /** Frames timed (one fewer than the timestamps taken). */
  frames: number
  /** Sum of the frame times, ms. */
  durationMs: number
  /** Mean fps over the whole recording: frames / duration. */
  avgFps: number
  p50Ms: number
  p95Ms: number
  p99Ms: number
  maxMs: number
  /** fps of the slowest 1% of frames, averaged: the stutter an average hides. */
  onePercentLowFps: number
  /** The same for the slowest 0.1%. */
  pointOnePercentLowFps: number
  /**
   * Frames at or over a bound. A frame is a whole number of display refreshes,
   * so at 60 Hz a frame lands on 16.7, 33.3, 50.0 or 100 ms and nothing between:
   * a bound of exactly 33 or 50 would miss the very frames it is for. The
   * bounds sit a millisecond under 2, 3 and 6 refreshes, so `over33Ms` is "at
   * least one frame missed", `over50Ms` "two missed" and `over100Ms` "five or
   * more"; `over20Ms` is anything slower than 50 fps.
   */
  over20Ms: number
  over33Ms: number
  over50Ms: number
  over100Ms: number
}

export const EMPTY_FRAME_SUMMARY: FrameSummary = {
  frames: 0,
  durationMs: 0,
  avgFps: 0,
  p50Ms: 0,
  p95Ms: 0,
  p99Ms: 0,
  maxMs: 0,
  onePercentLowFps: 0,
  pointOnePercentLowFps: 0,
  over20Ms: 0,
  over33Ms: 0,
  over50Ms: 0,
  over100Ms: 0,
}

/** Linear-interpolated percentile (0..100) of an already ascending-sorted array. */
export function percentileOfSorted(sorted: ArrayLike<number>, percent: number): number {
  const n = sorted.length
  if (n === 0) return 0
  if (n === 1) return sorted[0]
  const rank = (Math.min(100, Math.max(0, percent)) / 100) * (n - 1)
  const lower = Math.floor(rank)
  const upper = Math.min(n - 1, lower + 1)
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (rank - lower)
}

/** Average of the slowest `fraction` (0..1) of an ascending-sorted set of frame times, as fps. At least one frame. */
function lowFps(sortedMs: ArrayLike<number>, fraction: number): number {
  const n = sortedMs.length
  if (n === 0) return 0
  const count = Math.max(1, Math.ceil(n * fraction))
  let sum = 0
  for (let i = n - count; i < n; i += 1) sum += sortedMs[i]
  const mean = sum / count
  return mean > 0 ? 1000 / mean : 0
}

/**
 * Summarise a set of frame times (ms). Takes ownership of nothing: it sorts a
 * copy, so a recorder's live buffer is left as it was.
 */
export function summarizeFrameTimes(frameTimesMs: ArrayLike<number>): FrameSummary {
  const n = frameTimesMs.length
  if (n === 0) return EMPTY_FRAME_SUMMARY

  const sorted = Float64Array.from(frameTimesMs as ArrayLike<number>)
  sorted.sort()

  let total = 0
  let over20 = 0
  let over33 = 0
  let over50 = 0
  let over100 = 0
  for (let i = 0; i < n; i += 1) {
    const ms = sorted[i]
    total += ms
    if (ms > 20) over20 += 1
    if (ms >= BOUND_33_MS) over33 += 1
    if (ms >= BOUND_50_MS) over50 += 1
    if (ms >= BOUND_100_MS) over100 += 1
  }

  return {
    frames: n,
    durationMs: total,
    avgFps: total > 0 ? (n * 1000) / total : 0,
    p50Ms: percentileOfSorted(sorted, 50),
    p95Ms: percentileOfSorted(sorted, 95),
    p99Ms: percentileOfSorted(sorted, 99),
    maxMs: sorted[n - 1],
    onePercentLowFps: lowFps(sorted, 0.01),
    pointOnePercentLowFps: lowFps(sorted, 0.001),
    over20Ms: over20,
    over33Ms: over33,
    over50Ms: over50,
    over100Ms: over100,
  }
}
