/**
 * What a series of JS-heap samples says about memory behaviour over a session:
 * how much it moves, whether it is climbing (a leak looks like a steady
 * upward trend that collections do not bring back down), and roughly how often
 * the garbage collector ran.
 *
 * `performance.memory` is the only heap reading a renderer has, and it is
 * coarse, so the collection count is an estimate: a sudden drop between two
 * samples means a collection happened, but several between two samples, or a
 * small one, are not seen. Good enough to compare two builds; not a GC log.
 */

export interface HeapPoint {
  /** Milliseconds since the recording started. */
  tMs: number
  usedMb: number
}

export interface HeapSummary {
  samples: number
  minMb: number
  maxMb: number
  startMb: number
  endMb: number
  /**
   * Least-squares slope of the heap over time, MB per minute. Positive and
   * steady across a long recording, with the minima rising too, is the shape of
   * a leak; a sawtooth with a flat trend is a healthy heap.
   */
  trendMbPerMinute: number
  /** Drops of at least `minDropMb` between consecutive samples: collections, at the resolution sampled. */
  estimatedCollections: number
  /** Total MB freed by those drops. */
  estimatedFreedMb: number
}

export const MIN_COLLECTION_DROP_MB = 1

export function analyzeHeap(points: readonly HeapPoint[], minDropMb: number = MIN_COLLECTION_DROP_MB): HeapSummary | null {
  const n = points.length
  if (n === 0) return null

  let min = Infinity
  let max = -Infinity
  let collections = 0
  let freed = 0
  let sumT = 0
  let sumM = 0
  for (let i = 0; i < n; i += 1) {
    const { tMs, usedMb } = points[i]
    if (usedMb < min) min = usedMb
    if (usedMb > max) max = usedMb
    sumT += tMs
    sumM += usedMb
    if (i > 0) {
      const drop = points[i - 1].usedMb - usedMb
      if (drop >= minDropMb) {
        collections += 1
        freed += drop
      }
    }
  }

  let slopePerMs = 0
  if (n >= 2) {
    const meanT = sumT / n
    const meanM = sumM / n
    let covariance = 0
    let variance = 0
    for (let i = 0; i < n; i += 1) {
      const dt = points[i].tMs - meanT
      covariance += dt * (points[i].usedMb - meanM)
      variance += dt * dt
    }
    slopePerMs = variance > 0 ? covariance / variance : 0
  }

  return {
    samples: n,
    minMb: min,
    maxMb: max,
    startMb: points[0].usedMb,
    endMb: points[n - 1].usedMb,
    trendMbPerMinute: slopePerMs * 60_000,
    estimatedCollections: collections,
    estimatedFreedMb: freed,
  }
}
