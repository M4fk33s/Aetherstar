import { describe, expect, it } from 'vitest'
import { MEDLEY_BAR_FULL_RISE_MS, buildPlayerBar, playerInitials, podiumOrder } from '../medleyBars'

describe('podiumOrder', () => {
  it('seats the winner in the middle, second on their left, third on their right', () => {
    expect(podiumOrder(['1st'])).toEqual(['1st'])
    expect(podiumOrder(['1st', '2nd'])).toEqual(['2nd', '1st'])
    expect(podiumOrder(['1st', '2nd', '3rd'])).toEqual(['2nd', '1st', '3rd'])
  })

  it('carries on outward: even ranks to the left, odd ranks to the right', () => {
    expect(podiumOrder([1, 2, 3, 4, 5])).toEqual([4, 2, 1, 3, 5])
    expect(podiumOrder([1, 2, 3, 4, 5, 6, 7, 8])).toEqual([8, 6, 4, 2, 1, 3, 5, 7])
  })

  it('seats nobody when nobody sang', () => {
    expect(podiumOrder([])).toEqual([])
  })
})

describe('playerInitials', () => {
  it('takes the first letters of the words of a name', () => {
    expect(playerInitials('Alex Smith')).toBe('AS')
    expect(playerInitials('anna maria de vries')).toBe('AMD')
  })

  it('takes the first two letters of a single name, so Robin and Rosa differ from Ruben only by luck, not by a lone R', () => {
    expect(playerInitials('Robin')).toBe('RO')
    expect(playerInitials('Z')).toBe('Z')
  })

  it('copes with blank names and extra spaces', () => {
    expect(playerInitials('   ')).toBe('?')
    expect(playerInitials('  Sam   Lee ')).toBe('SL')
  })
})

describe('buildPlayerBar', () => {
  it('stacks the songs one on the other, each starting when the one below has risen', () => {
    const bar = buildPlayerBar([10000, 5000, 0], 6000)
    expect(bar.segments.map((s) => s.songIndex)).toEqual([0, 1, 2])
    expect(bar.segments[0].delayMs).toBe(0)
    expect(bar.segments[1].delayMs).toBeCloseTo(bar.segments[0].durationMs, 9)
    expect(bar.segments[2].delayMs).toBeCloseTo(bar.segments[0].durationMs + bar.segments[1].durationMs, 9)
  })

  it('makes the bar as high as the medley score: a perfect medley fills it', () => {
    expect(buildPlayerBar([10000, 10000, 10000, 10000]).totalPercent).toBeCloseTo(100, 9)
    expect(buildPlayerBar([10000, 0]).totalPercent).toBeCloseTo(50, 9)
    expect(buildPlayerBar([8000, 6000, 7000]).totalPercent).toBeCloseTo(70, 9)
  })

  it('rises every bar at one speed, so the higher bar rises for longer', () => {
    const winner = buildPlayerBar([9000, 9000, 9000])
    const other = buildPlayerBar([4000, 5000, 3000])
    expect(winner.totalMs).toBeGreaterThan(other.totalMs)
    // Whole milliseconds per segment, so a couple of ms of rounding at most.
    expect(Math.abs(winner.totalMs - (winner.totalPercent / 100) * MEDLEY_BAR_FULL_RISE_MS)).toBeLessThanOrEqual(2)
    // Same speed: percent per ms is the same for both.
    expect(winner.totalPercent / winner.totalMs).toBeCloseTo(other.totalPercent / other.totalMs, 3)
  })

  it('leaves a song that never played out of the bar and out of the mean', () => {
    const bar = buildPlayerBar([10000, null, 10000])
    expect(bar.segments.map((s) => s.songIndex)).toEqual([0, 2])
    expect(bar.totalPercent).toBeCloseTo(100, 9)
  })

  it('is empty when nothing was sung', () => {
    expect(buildPlayerBar([null, null])).toEqual({ segments: [], totalPercent: 0, totalMs: 0 })
    expect(buildPlayerBar([]).totalMs).toBe(0)
  })
})
