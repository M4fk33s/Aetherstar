import { describe, expect, it } from 'vitest'
import { RING_CEILING_DB, RING_FLOOR_DB, maxRingExtraFor, ringExtraPxFor, ringFraction } from '../micRing'

/** RMS amplitude of a given dBFS level. */
const rmsOf = (db: number) => Math.pow(10, db / 20)

describe('ringFraction', () => {
  it('is zero for a silent mic, and for anything at or below room tone', () => {
    expect(ringFraction(0)).toBe(0)
    expect(ringFraction(rmsOf(-60))).toBe(0)
    // A quiet room sits around -55 to -45 dBFS: the rim must not twitch at it.
    expect(ringFraction(rmsOf(-50))).toBe(0)
    expect(ringFraction(rmsOf(RING_FLOOR_DB))).toBeCloseTo(0, 6)
  })

  it('is one for a full-scale signal, and for anything at or above the ceiling', () => {
    expect(ringFraction(1)).toBe(1)
    expect(ringFraction(rmsOf(RING_CEILING_DB))).toBeCloseTo(1, 6)
  })

  it('rises with the level, so a louder voice always reads as a thicker rim', () => {
    const levels = [-40, -35, -30, -25, -20, -15, -10].map(rmsOf)
    const fractions = levels.map(ringFraction)
    for (let i = 1; i < fractions.length; i += 1) expect(fractions[i]).toBeGreaterThan(fractions[i - 1])
  })

  it('puts an ordinary singing voice in the middle of its range, not at either end', () => {
    // Singing into a mic is typically around -25 dBFS RMS.
    expect(ringFraction(rmsOf(-25))).toBeGreaterThan(0.3)
    expect(ringFraction(rmsOf(-25))).toBeLessThan(0.7)
  })

  it('treats garbage as silence rather than producing NaN', () => {
    expect(ringFraction(Number.NaN)).toBe(0)
    expect(ringFraction(-1)).toBe(0)
    expect(ringFraction(Number.POSITIVE_INFINITY)).toBe(0)
  })
})

describe('ringExtraPxFor', () => {
  it('is nothing for silence and the full allowance for a loud note', () => {
    expect(ringExtraPxFor(0, 13)).toBe(0)
    expect(ringExtraPxFor(1, 13)).toBe(13)
  })

  it('never exceeds the allowance, however hot the input', () => {
    expect(ringExtraPxFor(5, 13)).toBeLessThanOrEqual(13)
  })

  it('moves in half-pixel steps, so a wobbling level does not repaint for nothing', () => {
    for (const db of [-40, -33, -27.3, -19.9, -12]) {
      const extra = ringExtraPxFor(rmsOf(db), 13)
      expect(extra * 2).toBe(Math.round(extra * 2))
    }
  })
})

describe('maxRingExtraFor', () => {
  it('grows with the badge, so it reads the same at 4K as at 1080p', () => {
    expect(maxRingExtraFor(380)).toBeGreaterThan(maxRingExtraFor(190))
  })

  it('stays a visible few pixels on the smallest badge', () => {
    expect(maxRingExtraFor(96)).toBeGreaterThanOrEqual(4)
  })

  it('is a clear multiple of the rim\'s resting width at the usual size', () => {
    // The rim rests at about 2% of the badge (4px at 190); loud, it should be unmistakably thicker.
    expect(maxRingExtraFor(190)).toBeGreaterThanOrEqual(3 * Math.round(190 * 0.02) * 0.75)
  })
})
