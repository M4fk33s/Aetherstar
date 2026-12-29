// A medley song's stretch, worked out from its loaded chart: the plan, and the
// lines it sings. Done for the next song while the current one plays, so the
// change-over only looks it up.
import type { SongChart, SongLine } from '../../contracts/types'
import { applySegmentPlan, planSegment, seededRandom, type MedleyRole, type MedleySegmentPlan } from './medleyPlan'

export interface PreparedSegment {
  plan: MedleySegmentPlan
  /** The lines the plan sings, already picked out of the chart. */
  lines: SongLine[]
  /**
   * The plan applied to `loaded`: the same chart, possibly with its `#GAP`
   * moved by the output offset. Lines are chosen by beat, so they still hold.
   */
  apply: (loaded: SongChart) => SongChart
}

// Keyed by the chart object, so a chart that is loaded again is planned again,
// and nothing needs clearing.
const prepared = new WeakMap<SongChart, Map<string, PreparedSegment>>()

/** The same chart, role, length and seed always give the same stretch. */
export function prepareSegment(chart: SongChart, role: MedleyRole, seconds: number, seed: number): PreparedSegment {
  let byKey = prepared.get(chart)
  if (!byKey) prepared.set(chart, (byKey = new Map()))
  const key = `${role}|${seconds}|${seed}`
  const known = byKey.get(key)
  if (known) return known

  const plan = planSegment(chart, role, seconds, seededRandom(seed))
  const adjusted = applySegmentPlan(chart, plan)
  const { startMs } = adjusted.meta
  const segment: PreparedSegment = {
    plan,
    lines: adjusted.lines,
    apply: (loaded) =>
      loaded === chart
        ? adjusted
        : { ...loaded, lines: adjusted.lines, meta: { ...loaded.meta, startMs, endMs: plan.endMs ?? loaded.meta.endMs } },
  }
  byKey.set(key, segment)
  return segment
}
