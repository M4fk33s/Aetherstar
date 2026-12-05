import { describe, expect, it } from 'vitest'
import {
  MIC_LINK_CONFIDENCE_DEFAULT,
  MIC_LINK_CONFIDENCE_MAX,
  MIC_LINK_CONFIDENCE_MIN,
  MIC_LINK_CONFIDENCE_STEP,
  MIC_LINK_HOLD_DEFAULT_SECONDS,
  MIC_LINK_HOLD_MAX_SECONDS,
  MIC_LINK_HOLD_MIN_SECONDS,
  MIC_LINK_HOLD_STEP_SECONDS,
  sanitizeMicLinkConfidence,
  sanitizeMicLinkHoldSeconds,
} from '../micLinkDefaults'

describe('the hold time', () => {
  it('runs from half a second to three, defaulting to a second and a half', () => {
    expect(MIC_LINK_HOLD_MIN_SECONDS).toBe(0.5)
    expect(MIC_LINK_HOLD_MAX_SECONDS).toBe(3)
    expect(MIC_LINK_HOLD_DEFAULT_SECONDS).toBe(1.5)
  })

  it('has a default the slider can actually land on', () => {
    expect(sanitizeMicLinkHoldSeconds(MIC_LINK_HOLD_DEFAULT_SECONDS)).toBe(MIC_LINK_HOLD_DEFAULT_SECONDS)
  })

  it('clamps to the range and snaps to the step', () => {
    expect(sanitizeMicLinkHoldSeconds(0)).toBe(0.5)
    expect(sanitizeMicLinkHoldSeconds(-3)).toBe(0.5)
    expect(sanitizeMicLinkHoldSeconds(60)).toBe(3)
    expect(sanitizeMicLinkHoldSeconds(1.3)).toBe(1.5)
    expect(sanitizeMicLinkHoldSeconds(1.2)).toBe(1)
  })

  it('leaves every position the slider can produce exactly as it is', () => {
    for (let seconds = MIC_LINK_HOLD_MIN_SECONDS; seconds <= MIC_LINK_HOLD_MAX_SECONDS; seconds += MIC_LINK_HOLD_STEP_SECONDS) {
      expect(sanitizeMicLinkHoldSeconds(seconds)).toBe(seconds)
    }
  })

  it('falls back to the default for anything that is not a number', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, '2', null, undefined, {}]) {
      expect(sanitizeMicLinkHoldSeconds(bad)).toBe(MIC_LINK_HOLD_DEFAULT_SECONDS)
    }
  })
})

describe('the confidence', () => {
  it('runs from 0.5 (what the pitch store already treats as unvoiced) to 1, defaulting to 0.6', () => {
    expect(MIC_LINK_CONFIDENCE_MIN).toBe(0.5)
    expect(MIC_LINK_CONFIDENCE_MAX).toBe(1)
    expect(MIC_LINK_CONFIDENCE_DEFAULT).toBe(0.6)
  })

  it('has a default the slider can actually land on', () => {
    expect(sanitizeMicLinkConfidence(MIC_LINK_CONFIDENCE_DEFAULT)).toBe(MIC_LINK_CONFIDENCE_DEFAULT)
  })

  it('clamps to the range and snaps to the step', () => {
    expect(sanitizeMicLinkConfidence(0.1)).toBe(0.5)
    expect(sanitizeMicLinkConfidence(2)).toBe(1)
    expect(sanitizeMicLinkConfidence(0.83)).toBe(0.85)
    expect(sanitizeMicLinkConfidence(0.62)).toBe(0.6)
  })

  it('does not leave floating-point noise on a value: 0.6, not 0.6000000000000001', () => {
    for (let value = MIC_LINK_CONFIDENCE_MIN; value <= MIC_LINK_CONFIDENCE_MAX + 1e-9; value += MIC_LINK_CONFIDENCE_STEP) {
      const sanitized = sanitizeMicLinkConfidence(value)
      expect(String(sanitized).length).toBeLessThanOrEqual(4)
      expect(Math.abs(sanitized - value)).toBeLessThan(1e-6)
    }
  })

  it('falls back to the default for anything that is not a number', () => {
    for (const bad of [Number.NaN, Number.NEGATIVE_INFINITY, '0.9', null, undefined]) {
      expect(sanitizeMicLinkConfidence(bad)).toBe(MIC_LINK_CONFIDENCE_DEFAULT)
    }
  })
})
