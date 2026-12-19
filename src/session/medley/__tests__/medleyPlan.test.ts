import { describe, expect, it } from 'vitest'
import type { SongChart } from '../../../contracts/types'
import {
  MEDLEY_CUT_WINDOW_MS,
  MEDLEY_FADE_MS,
  MEDLEY_LEAD_IN_MS,
  MEDLEY_MAX_SCORE,
  MEDLEY_SONG_COUNT,
  applySegmentPlan,
  fadeGainAt,
  lineSpans,
  medleyScore,
  pickMedleySongs,
  planSegment,
  seededRandom,
} from '../medleyPlan'
import { buildScoringPlan } from '../../../game/scoring/scoringPlan'

// 300 bpm: one beat is 50 ms. Each line is 70 beats (3.5 s) and a 10-beat (0.5 s) breath.
function chartOf(lineCount: number, lineBeats = 70, gapBeats = 10, gapMs = 4000): SongChart {
  const lines: SongChart['lines'] = []
  let beat = 0
  for (let i = 0; i < lineCount; i += 1) {
    lines.push({
      part: 'solo',
      notes: [
        { kind: 'normal', startBeat: beat, length: lineBeats / 2, pitch: 0, syllable: 'la' },
        { kind: 'golden', startBeat: beat + lineBeats / 2, length: lineBeats / 2, pitch: 2, syllable: 'la' },
      ],
    })
    beat += lineBeats + gapBeats
  }
  return { meta: { bpm: 300, gap: gapMs, title: 't', artist: 'a', mp3Path: 'x.mp3' }, lines } as unknown as SongChart
}

const SONG_END_MS = 4000 + 60 * 80 * 50

describe('pickMedleySongs', () => {
  const pool = Array.from({ length: 12 }, (_, index) => index)

  it.each([
    [20, 9],
    [30, 6],
    [40, 4],
  ] as const)('draws %i s medleys of %i songs, none twice, when the pool is big enough', (seconds, count) => {
    expect(MEDLEY_SONG_COUNT[seconds]).toBe(count)
    const picked = pickMedleySongs(pool, count, seededRandom(seconds))
    expect(picked).toHaveLength(count)
    expect(new Set(picked).size).toBe(count)
  })

  it('reuses songs as evenly as it can when the pool is too small, never back to back', () => {
    const picked = pickMedleySongs([1, 2, 3], 9, seededRandom(3))
    expect(picked).toHaveLength(9)
    for (const song of [1, 2, 3]) expect(picked.filter((p) => p === song)).toHaveLength(3)
    picked.forEach((song, index) => {
      if (index > 0) expect(song).not.toBe(picked[index - 1])
    })
  })

  it('fills the medley from a single song, and from nothing draws nothing', () => {
    expect(pickMedleySongs(['only'], 4)).toEqual(['only', 'only', 'only', 'only'])
    expect(pickMedleySongs([], 4)).toEqual([])
  })
})

describe('planSegment', () => {
  const chart = chartOf(60)
  const spans = lineSpans(chart)

  it.each([20, 30, 40])('cuts the first song at a finished line near %i s, from the very start', (seconds) => {
    for (let seed = 1; seed <= 100; seed += 1) {
      const plan = planSegment(chart, 'first', seconds, seededRandom(seed))
      expect(plan.startMs).toBe(0)
      expect(plan.fadeIn).toBe(false)
      expect(plan.fadeOut).toBe(true)
      // The time runs from the first note (here at 4 s).
      expect(Math.abs((plan.cutMs ?? 0) - spans[0].startMs - seconds * 1000)).toBeLessThanOrEqual(MEDLEY_CUT_WINDOW_MS)
      expect(spans.some((span) => span.endMs === plan.cutMs)).toBe(true)
      expect(plan.endMs).toBe((plan.cutMs ?? 0) + MEDLEY_FADE_MS)
    }
  })

  it.each([20, 30, 40])('starts a middle song three seconds before a line and cuts it near %i s later', (seconds) => {
    for (let seed = 1; seed <= 100; seed += 1) {
      const plan = planSegment(chart, 'middle', seconds, seededRandom(seed))
      const firstLine = spans.find((span) => span.startBeat >= plan.firstBeat - 1e-6)
      expect(firstLine).toBeDefined()
      expect(firstLine!.startMs - plan.startMs).toBeCloseTo(MEDLEY_LEAD_IN_MS, 6)
      expect(plan.fadeIn).toBe(true)
      expect(plan.fadeOut).toBe(true)
      expect(Math.abs((plan.cutMs ?? 0) - plan.startMs - seconds * 1000)).toBeLessThanOrEqual(MEDLEY_CUT_WINDOW_MS)
      expect(spans.some((span) => span.endMs === plan.cutMs)).toBe(true)
    }
  })

  it.each([20, 30, 40])('starts the last song so that it ends with the song, about %i s long', (seconds) => {
    for (let seed = 1; seed <= 100; seed += 1) {
      const plan = planSegment(chart, 'last', seconds, seededRandom(seed))
      expect(plan.cutMs).toBeNull()
      expect(plan.endMs).toBeUndefined()
      expect(plan.fadeOut).toBe(false)
      expect(plan.fadeIn).toBe(true)
      // About `seconds` of singing from the chosen line to the last note; lines are 4 s apart.
      const firstLine = spans.find((span) => span.startBeat >= plan.firstBeat - 1e-6)!
      expect(Math.abs(spans[spans.length - 1].endMs - firstLine.startMs - seconds * 1000)).toBeLessThanOrEqual(2000)
    }
  })

  it('does not count a long intro against the first song: the time runs from the first note', () => {
    const longIntro = chartOf(60, 70, 10, 40000)
    const introSpans = lineSpans(longIntro)
    for (const seconds of [20, 30, 40]) {
      for (let seed = 1; seed <= 50; seed += 1) {
        const plan = planSegment(longIntro, 'first', seconds, seededRandom(seed))
        expect(plan.startMs).toBe(0)
        // 40 s of silence first: a cut near `seconds` from the start would be after one line at most.
        expect(Math.abs((plan.cutMs ?? 0) - introSpans[0].startMs - seconds * 1000)).toBeLessThanOrEqual(MEDLEY_CUT_WINDOW_MS)
        expect(plan.cutBeat).toBeGreaterThan(plan.firstBeat + 100)
      }
    }
  })

  it('does not count a long outro against the last song: it starts about `seconds` of singing before the last note', () => {
    // 20 lines of 4 s, then the audio goes on for another 90 s with nobody singing.
    const shortSong = chartOf(20)
    const lastNoteEnd = lineSpans(shortSong).at(-1)!.endMs
    for (const seconds of [20, 30, 40]) {
      const plan = planSegment(shortSong, 'last', seconds, seededRandom(3))
      const firstLine = lineSpans(shortSong).find((span) => span.startBeat >= plan.firstBeat - 1e-6)!
      expect(Math.abs(lastNoteEnd - firstLine.startMs - seconds * 1000)).toBeLessThanOrEqual(2000)
      expect(plan.cutMs).toBeNull()
      expect(plan.endMs).toBeUndefined()
    }
  })

  it('sings a song too short for its slot from where it can to where it ends', () => {
    const short = chartOf(2)
    expect(planSegment(short, 'first', 30, seededRandom(1)).cutMs).toBeNull()
    expect(planSegment(short, 'middle', 30, seededRandom(1)).startMs).toBeGreaterThanOrEqual(0)
    expect(planSegment({ meta: chart.meta, lines: [] }, 'middle', 30).cutMs).toBeNull()
  })

  it('plans the same stretch from the same seed', () => {
    expect(planSegment(chart, 'middle', 30, seededRandom(42))).toEqual(planSegment(chart, 'middle', 30, seededRandom(42)))
  })
})

describe('applySegmentPlan', () => {
  const chart = chartOf(60)

  it('keeps whole lines of the stretch, and sets #START / #END to it', () => {
    const plan = planSegment(chart, 'middle', 30, seededRandom(5))
    const trimmed = applySegmentPlan(chart, plan)
    expect(trimmed.lines.length).toBeGreaterThan(0)
    expect(trimmed.lines.length).toBeLessThan(chart.lines.length)
    expect(trimmed.meta.startMs).toBe(plan.startMs)
    expect(trimmed.meta.endMs).toBe(plan.endMs)
    for (const line of trimmed.lines) expect(line.notes[0].startBeat).toBeGreaterThanOrEqual(plan.firstBeat - 1e-6)
    const last = trimmed.lines[trimmed.lines.length - 1]
    const lastNote = last.notes[last.notes.length - 1]
    expect(lastNote.startBeat + lastNote.length).toBeLessThanOrEqual((plan.cutBeat ?? Infinity) + 1e-6)
  })

  it('leaves the first song at the start and the last one to the song\'s own end', () => {
    const first = applySegmentPlan(chart, planSegment(chart, 'first', 30, seededRandom(1)))
    expect(first.meta.startMs).toBeUndefined()
    const last = applySegmentPlan(chart, planSegment(chart, 'last', 30, seededRandom(1)))
    expect(last.meta.endMs).toBeUndefined()
    expect(last.lines[last.lines.length - 1]).toEqual(chart.lines[chart.lines.length - 1])
  })

  it('makes a perfect stretch worth exactly 10,000 whatever stretch it is', () => {
    for (const role of ['first', 'middle', 'last'] as const) {
      const trimmed = applySegmentPlan(chart, planSegment(chart, role, 30, seededRandom(9)))
      expect(buildScoringPlan(trimmed.lines).maxScore).toBe(MEDLEY_MAX_SCORE)
    }
  })
})

describe('fadeGainAt', () => {
  const plan = planSegment(chartOf(60), 'middle', 30, seededRandom(7))

  it('fades in over three seconds from the start', () => {
    expect(fadeGainAt(plan, plan.startMs - 500)).toBe(0)
    expect(fadeGainAt(plan, plan.startMs + MEDLEY_FADE_MS / 2)).toBeCloseTo(0.5, 9)
    expect(fadeGainAt(plan, plan.startMs + MEDLEY_FADE_MS)).toBe(1)
  })

  it('fades out over three seconds from the cut', () => {
    expect(fadeGainAt(plan, plan.cutMs!)).toBe(1)
    expect(fadeGainAt(plan, plan.cutMs! + MEDLEY_FADE_MS / 2)).toBeCloseTo(0.5, 9)
    expect(fadeGainAt(plan, plan.cutMs! + MEDLEY_FADE_MS)).toBe(0)
  })

  it('never fades the first song in nor the last song out', () => {
    const first = planSegment(chartOf(60), 'first', 30, seededRandom(1))
    expect(fadeGainAt(first, 0)).toBe(1)
    const last = planSegment(chartOf(60), 'last', 30, seededRandom(1))
    expect(fadeGainAt(last, SONG_END_MS)).toBe(1)
  })
})

describe('medleyScore', () => {
  it('is the mean of the songs, so it tops out at 10,000', () => {
    expect(medleyScore([10000, 10000, 10000])).toBe(10000)
    expect(medleyScore([10000, 0])).toBe(5000)
    expect(medleyScore([9000, 8000, 7000])).toBe(8000)
    expect(medleyScore([])).toBe(0)
    expect(medleyScore([20000, 10000])).toBe(10000)
  })
})
