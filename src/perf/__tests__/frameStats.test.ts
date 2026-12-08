import { describe, expect, it } from 'vitest'
import { EMPTY_FRAME_SUMMARY, computeFrameStats, percentileOfSorted, summarizeFrameTimes } from '../frameStats'

describe('computeFrameStats', () => {
  it('computes fps/frameTimeMs from a rolling buffer of steady 60fps-spaced timestamps', () => {
    const stats = computeFrameStats([0, 16.6, 33.3, 50.0])
    expect(stats.frameTimeMs).toBeCloseTo(16.66, 0)
    expect(stats.fps).toBeCloseTo(60, 0)
  })

  it('returns zeroed stats for fewer than two timestamps, never NaN', () => {
    expect(computeFrameStats([])).toEqual({ fps: 0, frameTimeMs: 0 })
    expect(computeFrameStats([42])).toEqual({ fps: 0, frameTimeMs: 0 })
  })

  it('reflects a stall by averaging it into the buffer, not masking it', () => {
    const steady = computeFrameStats([0, 16.6, 33.3, 50.0, 66.6])
    const withStall = computeFrameStats([0, 16.6, 33.3, 50.0, 150.0])
    expect(withStall.frameTimeMs).toBeGreaterThan(steady.frameTimeMs)
    expect(withStall.fps).toBeLessThan(steady.fps)
  })
})

describe('percentileOfSorted', () => {
  it('is zero for nothing and the value itself for one', () => {
    expect(percentileOfSorted([], 50)).toBe(0)
    expect(percentileOfSorted([7], 99)).toBe(7)
  })

  it('interpolates between ranks', () => {
    expect(percentileOfSorted([10, 20, 30, 40, 50], 50)).toBe(30)
    expect(percentileOfSorted([10, 20], 50)).toBe(15)
    expect(percentileOfSorted([0, 100], 25)).toBe(25)
  })

  it('clamps the percent to 0..100', () => {
    expect(percentileOfSorted([1, 2, 3], -10)).toBe(1)
    expect(percentileOfSorted([1, 2, 3], 250)).toBe(3)
  })
})

describe('summarizeFrameTimes', () => {
  it('is all zeros for no frames', () => {
    expect(summarizeFrameTimes([])).toEqual(EMPTY_FRAME_SUMMARY)
  })

  it('reads a steady 60 fps as 60 fps with no outliers', () => {
    const steady = Array.from({ length: 600 }, () => 1000 / 60)
    const summary = summarizeFrameTimes(steady)

    expect(summary.frames).toBe(600)
    expect(summary.avgFps).toBeCloseTo(60, 6)
    expect(summary.p50Ms).toBeCloseTo(16.667, 2)
    expect(summary.p99Ms).toBeCloseTo(16.667, 2)
    expect(summary.maxMs).toBeCloseTo(16.667, 2)
    expect(summary.onePercentLowFps).toBeCloseTo(60, 6)
    expect(summary.over20Ms + summary.over33Ms + summary.over50Ms + summary.over100Ms).toBe(0)
  })

  it('shows a stutter the average hides: one 100 ms frame in a hundred', () => {
    const frames = Array.from({ length: 99 }, () => 16.7)
    frames.push(100)
    const summary = summarizeFrameTimes(frames)

    // The average barely moves ...
    expect(summary.avgFps).toBeGreaterThan(55)
    // ... the 1% low is exactly that frame ...
    expect(summary.onePercentLowFps).toBeCloseTo(10, 6)
    expect(summary.maxMs).toBe(100)
    // ... and it is counted as a long frame at every bound it exceeds.
    expect(summary.over20Ms).toBe(1)
    expect(summary.over33Ms).toBe(1)
    expect(summary.over50Ms).toBe(1)
    expect(summary.over100Ms).toBe(1)
  })

  it('counts a frame that is exactly two, three or six refreshes long, which is where real stutters land', () => {
    const summary = summarizeFrameTimes([16.667, 33.333, 50, 100])

    expect(summary.over20Ms).toBe(3)
    expect(summary.over33Ms).toBe(3)
    expect(summary.over50Ms).toBe(2)
    expect(summary.over100Ms).toBe(1)
  })

  it('does not count ordinary 60 Hz frames, even with a little jitter', () => {
    const summary = summarizeFrameTimes([16.1, 16.7, 17.2, 18.5, 15.9])
    expect(summary.over20Ms + summary.over33Ms + summary.over50Ms + summary.over100Ms).toBe(0)
  })

  it('averages the slowest 1%, not just the single slowest, once there are enough frames', () => {
    const frames = [...Array.from({ length: 990 }, () => 10), ...Array.from({ length: 10 }, () => 40)]
    const summary = summarizeFrameTimes(frames)

    expect(summary.onePercentLowFps).toBeCloseTo(25, 6)
    // The slowest 0.1% is the single worst frame, rounded up to one frame.
    expect(summary.pointOnePercentLowFps).toBeCloseTo(25, 6)
  })

  it('puts the percentiles in order', () => {
    const frames = Array.from({ length: 1000 }, (_, i) => 8 + (i % 97) * 0.9)
    const summary = summarizeFrameTimes(frames)

    expect(summary.p50Ms).toBeLessThanOrEqual(summary.p95Ms)
    expect(summary.p95Ms).toBeLessThanOrEqual(summary.p99Ms)
    expect(summary.p99Ms).toBeLessThanOrEqual(summary.maxMs)
  })

  it('does not reorder the recorder\'s own buffer', () => {
    const live = new Float64Array([30, 10, 20])
    summarizeFrameTimes(live)
    expect(Array.from(live)).toEqual([30, 10, 20])
  })

  it('takes a view of a larger buffer', () => {
    const buffer = new Float64Array([16, 16, 16, 999, 999])
    expect(summarizeFrameTimes(buffer.subarray(0, 3)).maxMs).toBe(16)
  })
})
