import { describe, expect, it } from 'vitest'
import { analyzeHeap, type HeapPoint } from '../heapAnalysis'

const at = (tMs: number, usedMb: number): HeapPoint => ({ tMs, usedMb })

describe('analyzeHeap', () => {
  it('is null with no samples', () => {
    expect(analyzeHeap([])).toBeNull()
  })

  it('reports the range, start and end', () => {
    const summary = analyzeHeap([at(0, 50), at(1000, 70), at(2000, 60)])!
    expect(summary.samples).toBe(3)
    expect(summary.minMb).toBe(50)
    expect(summary.maxMb).toBe(70)
    expect(summary.startMb).toBe(50)
    expect(summary.endMb).toBe(60)
  })

  it('measures a steady climb as a positive trend in MB per minute', () => {
    // 1 MB every second for a minute: 60 MB/min.
    const climbing = Array.from({ length: 61 }, (_, i) => at(i * 1000, 100 + i))
    expect(analyzeHeap(climbing)!.trendMbPerMinute).toBeCloseTo(60, 6)
  })

  it('reads a sawtooth that collections keep bringing down as flat', () => {
    // Grows 10 MB then collects, repeatedly: a healthy heap.
    const sawtooth: HeapPoint[] = []
    for (let i = 0; i < 200; i += 1) sawtooth.push(at(i * 250, 80 + (i % 20)))
    expect(Math.abs(analyzeHeap(sawtooth)!.trendMbPerMinute)).toBeLessThan(5)
  })

  it('counts the drops as collections, and how much they freed', () => {
    const summary = analyzeHeap([at(0, 100), at(250, 110), at(500, 95), at(750, 105), at(1000, 90)])!
    expect(summary.estimatedCollections).toBe(2)
    expect(summary.estimatedFreedMb).toBeCloseTo(15 + 15, 6)
  })

  it('does not call a small wobble a collection', () => {
    expect(analyzeHeap([at(0, 100), at(250, 99.6), at(500, 100.2), at(750, 99.5)])!.estimatedCollections).toBe(0)
  })

  it('has a zero trend for a single sample, without dividing by zero', () => {
    expect(analyzeHeap([at(0, 80)])!.trendMbPerMinute).toBe(0)
  })

  it('has a zero trend when every sample is at the same instant', () => {
    expect(analyzeHeap([at(5, 80), at(5, 90)])!.trendMbPerMinute).toBe(0)
  })
})
