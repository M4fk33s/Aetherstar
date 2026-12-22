import { describe, expect, it } from 'vitest'
import { segmentsClipPath, segmentsFromIntervals } from '../hitSegments'

describe('segmentsFromIntervals', () => {
  it('keeps real misses and closes flicker', () => {
    // A 1000 ms note, charged from 60: hit 300-500 and 540-600, then again from 800 to the end.
    expect(segmentsFromIntervals([300, 500, 540, 600, 800, 990], 0, 1000, 60, 1000)).toEqual([
      [0.3, 0.6],
      [0.8, 1],
    ])
  })

  it('reaches the edges for a note held from the onset grace to the last audio heard', () => {
    expect(segmentsFromIntervals([70, 900], 0, 1000, 60, 920)).toEqual([[0, 1]])
  })

  it('fills only gaps up to the chosen length', () => {
    const intervals = [100, 500, 540, 1000]
    expect(segmentsFromIntervals(intervals, 0, 1000, 100, 1000, 50)).toEqual([[0, 1]])
    expect(segmentsFromIntervals(intervals, 0, 1000, 100, 1000, 10)).toEqual([
      [0, 0.5],
      [0.54, 1],
    ])
  })

  it('is empty when nothing was hit', () => {
    expect(segmentsFromIntervals([], 0, 1000, 60, 1000)).toEqual([])
  })
})

describe('segmentsClipPath', () => {
  it('draws one rectangle per segment', () => {
    const path = segmentsClipPath([
      [0, 0.25],
      [0.5, 1],
    ])
    expect(path.startsWith('polygon(')).toBe(true)
    expect(path.split(',')).toHaveLength(8)
  })
})
