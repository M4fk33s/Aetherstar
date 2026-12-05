import { describe, expect, it } from 'vitest'
import { MIC_LINK_CONFIDENCE_DEFAULT, MIC_LINK_HOLD_DEFAULT_SECONDS } from '../micLinkDefaults'
import { DEFAULT_STEADY_TONE, createSteadyToneDetector, hzToMidi, type ToneSample } from '../steadyTone'

const FRAME_MS = 25

/** Most of these cases are about a three-second note; the app's own default is shorter (see the defaults test). */
const THREE_SECONDS = { holdMs: 3000 }

/** One frame of a pitched sound, `t` ms in. */
function frame(t: number, overrides: Partial<ToneSample> = {}): ToneSample {
  return { t, hz: 440, confidence: 0.9, rms: 0.1, ...overrides }
}

/** Feed `key` a steady note from `from` up to (and including) `to`, one frame every 25ms. */
function sing(
  detector: ReturnType<typeof createSteadyToneDetector>,
  key: string,
  from: number,
  to: number,
  overrides: Partial<ToneSample> | ((t: number) => Partial<ToneSample>) = {},
) {
  for (let t = from; t <= to; t += FRAME_MS) {
    detector.feed(key, frame(t, typeof overrides === 'function' ? overrides(t) : overrides))
  }
}

describe('hzToMidi', () => {
  it('puts concert A at 69, and an octave up twelve higher', () => {
    expect(hzToMidi(440)).toBeCloseTo(69, 6)
    expect(hzToMidi(880)).toBeCloseTo(81, 6)
  })
})

describe('a steady note', () => {
  it('wins once it has held for three seconds, and not before', () => {
    const detector = createSteadyToneDetector(THREE_SECONDS)
    sing(detector, 'mic-a', 0, 2900)
    expect(detector.winner(2900)).toBeNull()

    sing(detector, 'mic-a', 2925, 3000)
    expect(detector.winner(3000)).toBe('mic-a')
  })

  it('reports how long it has been held', () => {
    const detector = createSteadyToneDetector(THREE_SECONDS)
    sing(detector, 'mic-a', 1000, 2000)
    expect(detector.heldMs('mic-a', 2000)).toBe(1000)
    expect(detector.heldMs('mic-b', 2000)).toBe(0)
  })

  it('survives ordinary drift and vibrato on the note', () => {
    const detector = createSteadyToneDetector(THREE_SECONDS)
    // +-0.4 semitone wobble around 440Hz.
    sing(detector, 'mic-a', 0, 3100, (t) => ({ hz: 440 * Math.pow(2, (0.4 * Math.sin(t / 90)) / 12) }))
    expect(detector.winner(3100)).toBe('mic-a')
  })

  it('starts counting again when the singer moves to a different note', () => {
    const detector = createSteadyToneDetector(THREE_SECONDS)
    sing(detector, 'mic-a', 0, 2500)
    // A whole tone up: well outside the tolerance.
    sing(detector, 'mic-a', 2525, 4000, { hz: 494 })
    expect(detector.winner(4000)).toBeNull()
    expect(detector.heldMs('mic-a', 4000)).toBeLessThan(1600)

    sing(detector, 'mic-a', 4025, 5600, { hz: 494 })
    expect(detector.winner(5600)).toBe('mic-a')
  })

  it('does not restart for a breath, but does for a real stop', () => {
    const breath = createSteadyToneDetector(THREE_SECONDS)
    sing(breath, 'mic-a', 0, 1500)
    sing(breath, 'mic-a', 1700, 3200) // 200ms of silence in the middle
    expect(breath.winner(3200)).toBe('mic-a')

    const stop = createSteadyToneDetector(THREE_SECONDS)
    sing(stop, 'mic-a', 0, 1500)
    sing(stop, 'mic-a', 2100, 3600) // 600ms of silence: the note stopped
    expect(stop.winner(3600)).toBeNull()
    expect(stop.heldMs('mic-a', 3600)).toBeLessThan(1600)
  })

  it('is no longer held once the singer has stopped', () => {
    const detector = createSteadyToneDetector(THREE_SECONDS)
    sing(detector, 'mic-a', 0, 2000)
    expect(detector.heldMs('mic-a', 2000)).toBe(2000)
    expect(detector.heldMs('mic-a', 2000 + DEFAULT_STEADY_TONE.maxGapMs + 1)).toBe(0)
  })
})

describe('frames that do not count', () => {
  it('ignores quiet frames: room tone is not a singer', () => {
    const detector = createSteadyToneDetector(THREE_SECONDS)
    sing(detector, 'mic-a', 0, 4000, { rms: 0.002 })
    expect(detector.winner(4000)).toBeNull()
  })

  it('ignores frames the pitch detector is unsure of', () => {
    const detector = createSteadyToneDetector(THREE_SECONDS)
    sing(detector, 'mic-a', 0, 4000, { confidence: 0.3 })
    expect(detector.winner(4000)).toBeNull()
  })

  it('ignores a missing or nonsense pitch', () => {
    const detector = createSteadyToneDetector(THREE_SECONDS)
    for (const hz of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) sing(detector, 'mic-a', 0, 4000, { hz })
    expect(detector.winner(4000)).toBeNull()
  })

  it('does not filter on level for a source that reports none', () => {
    const detector = createSteadyToneDetector(THREE_SECONDS)
    sing(detector, 'mic-a', 0, 3100, { rms: undefined })
    expect(detector.winner(3100)).toBe('mic-a')
  })
})

describe('one voice, several microphones', () => {
  it('picks the louder mic when two have held the same note', () => {
    const detector = createSteadyToneDetector(THREE_SECONDS)
    // The singer is on mic-b; mic-a is next to it and hears the bleed.
    sing(detector, 'mic-a', 0, 3100, { rms: 0.03 })
    sing(detector, 'mic-b', 0, 3100, { rms: 0.2 })
    expect(detector.winner(3100)).toBe('mic-b')
  })

  it('picks the louder mic even if the quieter one reached three seconds first', () => {
    const detector = createSteadyToneDetector(THREE_SECONDS)
    sing(detector, 'mic-a', 0, 3100, { rms: 0.03 })
    // The singer's own mic only started hearing the note a moment later.
    sing(detector, 'mic-b', 600, 3100, { rms: 0.2 })
    expect(detector.winner(3100)).toBe('mic-b')
  })

  it('ignores a mic that has only just started to hear the note', () => {
    const detector = createSteadyToneDetector(THREE_SECONDS)
    sing(detector, 'mic-a', 0, 3100, { rms: 0.03 })
    sing(detector, 'mic-b', 2700, 3100, { rms: 0.4 }) // 400ms: nowhere near a contender
    expect(detector.winner(3100)).toBe('mic-a')
  })

  it('does not pick a mic that has gone quiet again', () => {
    const detector = createSteadyToneDetector(THREE_SECONDS)
    sing(detector, 'mic-a', 0, 3100, { rms: 0.1 })
    sing(detector, 'mic-b', 0, 2000, { rms: 0.5 }) // loud, but stopped a second ago
    expect(detector.winner(3100)).toBe('mic-a')
  })

  it('breaks a tie between equally loud mics by the longer hold', () => {
    const detector = createSteadyToneDetector(THREE_SECONDS)
    sing(detector, 'mic-a', 0, 3100, { rms: undefined })
    sing(detector, 'mic-b', 400, 3100, { rms: undefined })
    expect(detector.winner(3100)).toBe('mic-a')
  })
})

describe('reset', () => {
  it('forgets every run', () => {
    const detector = createSteadyToneDetector(THREE_SECONDS)
    sing(detector, 'mic-a', 0, 3100)
    detector.reset()
    expect(detector.winner(3100)).toBeNull()
    expect(detector.heldMs('mic-a', 3100)).toBe(0)
  })
})

describe('defaults', () => {
  it('are the app\'s: a note of a second and a half, and a frame the detector is 0.6 sure of', () => {
    expect(DEFAULT_STEADY_TONE.holdMs).toBe(MIC_LINK_HOLD_DEFAULT_SECONDS * 1000)
    expect(DEFAULT_STEADY_TONE.holdMs).toBe(1500)
    expect(DEFAULT_STEADY_TONE.minConfidence).toBe(MIC_LINK_CONFIDENCE_DEFAULT)
    expect(DEFAULT_STEADY_TONE.minConfidence).toBe(0.6)
  })

  it('win after a second and a half of steady note when nothing is configured', () => {
    const detector = createSteadyToneDetector()
    sing(detector, 'mic-a', 0, 1400)
    expect(detector.winner(1400)).toBeNull()
    sing(detector, 'mic-a', 1425, 1550)
    expect(detector.winner(1550)).toBe('mic-a')
  })
})

describe('configuration', () => {
  it('counts a frame only if the detector is at least as sure as the configured confidence', () => {
    const lenient = createSteadyToneDetector({ holdMs: 1000, minConfidence: 0.5 })
    sing(lenient, 'mic-a', 0, 1100, { confidence: 0.55 })
    expect(lenient.winner(1100)).toBe('mic-a')

    const strict = createSteadyToneDetector({ holdMs: 1000, minConfidence: 0.9 })
    sing(strict, 'mic-a', 0, 1100, { confidence: 0.85 })
    expect(strict.winner(1100)).toBeNull()
  })

  it('takes a frame sitting exactly on the confidence threshold', () => {
    const detector = createSteadyToneDetector({ holdMs: 1000, minConfidence: 0.8 })
    sing(detector, 'mic-a', 0, 1100, { confidence: 0.8 })
    expect(detector.winner(1100)).toBe('mic-a')
  })

  it('honours a different hold time', () => {
    const detector = createSteadyToneDetector({ holdMs: 1000 })
    sing(detector, 'mic-a', 0, 1050)
    expect(detector.winner(1050)).toBe('mic-a')
  })
})
