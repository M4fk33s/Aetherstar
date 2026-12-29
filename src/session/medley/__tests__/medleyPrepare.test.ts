import { describe, expect, it } from 'vitest'
import type { SongChart } from '../../../contracts/types'
import { applySegmentPlan, planSegment, seededRandom } from '../medleyPlan'
import { prepareSegment } from '../medleyPrepare'

const chart = {
  meta: { bpm: 300, gap: 4000 },
  lines: Array.from({ length: 40 }, (_, i) => ({
    part: 'solo',
    notes: [{ kind: 'normal', startBeat: i * 80, length: 70, pitch: 0, syllable: 'la' }],
  })),
} as unknown as SongChart

describe('prepareSegment', () => {
  it('gives the stretch planning it on the spot would give, and only works it out once', () => {
    const segment = prepareSegment(chart, 'middle', 20, 7)
    expect(segment.plan).toEqual(planSegment(chart, 'middle', 20, seededRandom(7)))
    expect(segment.apply(chart)).toEqual(applySegmentPlan(chart, segment.plan))
    expect(prepareSegment(chart, 'middle', 20, 7)).toBe(segment)
  })

  it('applies to a chart whose gap was moved by the output offset', () => {
    const segment = prepareSegment(chart, 'middle', 20, 7)
    const moved = { ...chart, meta: { ...chart.meta, gap: 4120 } }
    expect(segment.apply(moved)).toEqual(applySegmentPlan(moved, segment.plan))
  })
})
