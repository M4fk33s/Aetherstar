// The pure half of Medley mode: which songs, and which stretch of each.
//
// A medley is a handful of songs sung back to back, each for 20, 30 or 40
// seconds. The first starts at the top; every later one starts somewhere in the
// middle -- three seconds before a line, so its fade-in is over by the first
// word -- and every song but the last is cut where a sung line has just
// finished. The last one plays to the end of its song, so the song's end is the
// medley's end. Nothing here touches React, the clock or the audio.
import type { SongChart, SongLine } from '../../contracts/types'
import { beatToMs } from '../../stage/timing/beatMs'

/** The most a singer can score in a medley, however many songs it has. */
export const MEDLEY_MAX_SCORE = 10_000

/** What the slider offers: seconds sung of each song. */
export const MEDLEY_SECONDS_OPTIONS = [20, 30, 40] as const
export type MedleySeconds = (typeof MEDLEY_SECONDS_OPTIONS)[number]
export const DEFAULT_MEDLEY_SECONDS: MedleySeconds = 30

/** How many songs make a medley at each length: about three minutes either way. */
export const MEDLEY_SONG_COUNT: Record<MedleySeconds, number> = { 20: 9, 30: 6, 40: 4 }

/** The picture and the sound fade out over this long, then the next song fades in over the same. */
export const MEDLEY_FADE_MS = 3000
/**
 * How long after a song's cut the next one is started, while the first is still fading out: the
 * two overlap for the rest of the fade. Half the fade, so the incoming song is half in as the
 * outgoing one is half out.
 */
export const MEDLEY_HANDOFF_AFTER_CUT_MS = MEDLEY_FADE_MS / 2
/**
 * The outgoing song's lanes are taken down this long before the next song starts, so the two never
 * hold the microphones at once. Nothing is sung in that stretch (the song was cut at a finished line).
 */
export const MEDLEY_GAMEPLAY_OFF_BEFORE_HANDOFF_MS = 300
/** A song is cut at a finished line this close to its target length, either side. */
export const MEDLEY_CUT_WINDOW_MS = 5000
/** A later song starts this long before its first sung line: the fade-in is over when the singing starts. */
export const MEDLEY_LEAD_IN_MS = 3000

export function medleySongCount(seconds: MedleySeconds): number {
  return MEDLEY_SONG_COUNT[seconds]
}

export function isMedleySeconds(value: number): value is MedleySeconds {
  return (MEDLEY_SECONDS_OPTIONS as readonly number[]).includes(value)
}

/** A small seeded generator, so a segment planned twice (a re-render, a restart) is planned the same. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

/**
 * `count` songs from `pool`, in random order. While the pool is big enough no
 * song comes up twice; a smaller pool is shuffled again and again until the
 * medley is full, so every song is used as evenly as it can be, and the same
 * song never plays twice in a row unless it is the only one there is.
 */
export function pickMedleySongs<T>(pool: readonly T[], count: number, random: () => number = Math.random): T[] {
  if (pool.length === 0 || count <= 0) return []
  const picked: T[] = []
  while (picked.length < count) {
    const round = shuffled(pool, random)
    const previous = picked[picked.length - 1]
    if (round.length > 1 && round[0] === previous) [round[0], round[1]] = [round[1], round[0]]
    for (const song of round) {
      if (picked.length >= count) break
      picked.push(song)
    }
  }
  return picked
}

/** Where a sung line sits in the song, in ms of audio and in beats. */
export interface LineSpan {
  startMs: number
  endMs: number
  startBeat: number
  endBeat: number
}

function spanOf(line: SongLine, bpm: number, gap: number): LineSpan | null {
  if (line.notes.length === 0) return null
  let startBeat = Infinity
  let endBeat = -Infinity
  for (const note of line.notes) {
    if (note.startBeat < startBeat) startBeat = note.startBeat
    if (note.startBeat + note.length > endBeat) endBeat = note.startBeat + note.length
  }
  return { startBeat, endBeat, startMs: beatToMs(startBeat, bpm, gap), endMs: beatToMs(endBeat, bpm, gap) }
}

/** Every line that has notes, in time order. */
export function lineSpans(chart: Pick<SongChart, 'meta' | 'lines'>): LineSpan[] {
  const spans: LineSpan[] = []
  for (const line of chart.lines) {
    const span = spanOf(line, chart.meta.bpm, chart.meta.gap)
    if (span) spans.push(span)
  }
  return spans.sort((a, b) => a.startMs - b.startMs)
}

export type MedleyRole = 'first' | 'middle' | 'last'

/** One song's stretch of the medley. */
export interface MedleySegmentPlan {
  role: MedleyRole
  /** Where the audio starts playing, in ms. 0 for the first song. */
  startMs: number
  /** The first line that is sung, in beats: earlier lines are left out. */
  firstBeat: number
  /** The end of the last sung line, in ms (null: sung to the end of the song). */
  cutMs: number | null
  /** The same in beats, for choosing lines independently of timing offsets. */
  cutBeat: number | null
  /** Where playback stops: the cut plus the fade-out. Undefined: the song's own end. */
  endMs: number | undefined
  /** The song fades in (every song but the first). */
  fadeIn: boolean
  /** The song fades out at the cut (every song but the last). */
  fadeOut: boolean
}

/** True when no line is being sung across `ms`: a cut there does not interrupt anyone. */
function isCleanCut(spans: readonly LineSpan[], ms: number): boolean {
  return !spans.some((span) => span.startMs < ms - 1 && span.endMs > ms + 1)
}

/**
 * The line end closest to `targetMs` within `windowMs`, after `notBeforeMs`.
 * A cut that interrupts nobody beats a nearer one that does.
 */
function bestCut(spans: readonly LineSpan[], targetMs: number, notBeforeMs: number, windowMs: number): LineSpan | null {
  let best: { span: LineSpan; clean: boolean; distance: number } | null = null
  for (const span of spans) {
    if (span.endMs <= notBeforeMs) continue
    const distance = Math.abs(span.endMs - targetMs)
    if (distance > windowMs) continue
    const clean = isCleanCut(spans, span.endMs)
    if (!best || (clean && !best.clean) || (clean === best.clean && distance < best.distance)) {
      best = { span, clean, distance }
    }
  }
  return best?.span ?? null
}

/** The line end nearest `targetMs`, whatever the window: the fallback for a song with no line end where it was wanted. */
function nearestCut(spans: readonly LineSpan[], targetMs: number, notBeforeMs: number): LineSpan | null {
  let best: LineSpan | null = null
  for (const span of spans) {
    if (span.endMs <= notBeforeMs) continue
    if (!best || Math.abs(span.endMs - targetMs) < Math.abs(best.endMs - targetMs)) best = span
  }
  return best
}

function cutPlan(role: MedleyRole, startMs: number, firstBeat: number, cut: LineSpan): MedleySegmentPlan {
  return {
    role,
    startMs,
    firstBeat,
    cutMs: cut.endMs,
    cutBeat: cut.endBeat,
    endMs: cut.endMs + MEDLEY_FADE_MS,
    fadeIn: role !== 'first',
    fadeOut: true,
  }
}

function toTheEnd(role: MedleyRole, startMs: number, firstBeat: number): MedleySegmentPlan {
  return { role, startMs, firstBeat, cutMs: null, cutBeat: null, endMs: undefined, fadeIn: role !== 'first', fadeOut: false }
}

/**
 * Plans one song's stretch.
 *
 * - `first`: from the very start, cut at the finished line nearest `seconds`
 *   after the first note (within the window; the nearest there is, failing
 *   that). The time runs from the first sung note, so a long intro does not use
 *   it up.
 * - `middle`: from a random line (three seconds early) that has a finished
 *   line `seconds` later, give or take the window.
 * - `last`: from the line that leaves about `seconds` of singing -- up to the
 *   end of the last sung note -- and then on to the end of the song, outro and
 *   all, which is the end of the medley. The time is the singing, so a long
 *   outro does not use it up.
 *
 * A song too short to give what the role asks for is sung from where it can be,
 * to where it ends.
 */
export function planSegment(
  chart: Pick<SongChart, 'meta' | 'lines'>,
  role: MedleyRole,
  seconds: number,
  random: () => number = Math.random,
): MedleySegmentPlan {
  const spans = lineSpans(chart)
  const lengthMs = seconds * 1000
  if (spans.length === 0) return toTheEnd(role, 0, 0)

  if (role === 'first') {
    // The time runs from the first note, not from the start of the song: a long intro is not singing.
    const firstNoteMs = spans[0].startMs
    const target = firstNoteMs + lengthMs
    const cut = bestCut(spans, target, firstNoteMs, MEDLEY_CUT_WINDOW_MS) ?? nearestCut(spans, target, firstNoteMs)
    // The last line of a song is not a cut: the song ends there on its own.
    if (!cut || cut.endMs >= spans.reduce((end, span) => Math.max(end, span.endMs), 0)) return toTheEnd(role, 0, spans[0].startBeat)
    return cutPlan(role, 0, spans[0].startBeat, cut)
  }

  const lastLineEnd = spans.reduce((end, span) => Math.max(end, span.endMs), 0)
  // Candidate starts: lines with room for the lead-in before them. A song that
  // opens within three seconds of its first line gives up some of the lead-in.
  const withRoom = spans.filter((span) => span.startMs - MEDLEY_LEAD_IN_MS >= 0)
  const starts = withRoom.length > 0 ? withRoom : [spans[0]]
  const startOf = (span: LineSpan) => Math.max(0, span.startMs - MEDLEY_LEAD_IN_MS)

  if (role === 'last') {
    // About `seconds` of singing from the chosen line to the end of the last note; whatever follows (an outro) plays on.
    const singing = (span: LineSpan) => lastLineEnd - span.startMs
    let best = starts[0]
    for (const span of starts) {
      if (Math.abs(singing(span) - lengthMs) < Math.abs(singing(best) - lengthMs)) best = span
    }
    return toTheEnd(role, startOf(best), best.startBeat)
  }

  const fits = starts.filter((span) => bestCut(spans, startOf(span) + lengthMs, span.startMs, MEDLEY_CUT_WINDOW_MS) !== null)
  if (fits.length > 0) {
    const span = fits[Math.floor(random() * fits.length)]
    const cut = bestCut(spans, startOf(span) + lengthMs, span.startMs, MEDLEY_CUT_WINDOW_MS)
    if (cut) return cutPlan(role, startOf(span), span.startBeat, cut)
  }
  // Nowhere has a line end in the window (a song of one long line, or one that
  // runs out first): the earliest start, to the nearest line end there is.
  const span = starts[0]
  const cut = nearestCut(spans, startOf(span) + lengthMs, span.startMs)
  if (cut && cut.endMs < lastLineEnd) return cutPlan(role, startOf(span), span.startBeat, cut)
  return toTheEnd(role, startOf(span), span.startBeat)
}

/**
 * The chart this plan sings: only whole lines from `firstBeat` to `cutBeat`
 * (so the scoring plan built from them is worth exactly 10,000, whatever stretch
 * of the song they are), and `#START` / `#END` set to the plan's stretch.
 * Lines are chosen by beat, so it does not matter that the clock folds the
 * output-latency offset into #GAP.
 */
export function applySegmentPlan(chart: SongChart, plan: MedleySegmentPlan): SongChart {
  const EPSILON = 1e-6
  const lines = chart.lines.filter((line) => {
    const span = spanOf(line, chart.meta.bpm, chart.meta.gap)
    if (!span) return false
    if (span.startBeat < plan.firstBeat - EPSILON) return false
    return plan.cutBeat === null || span.endBeat <= plan.cutBeat + EPSILON
  })
  return {
    ...chart,
    lines,
    meta: {
      ...chart.meta,
      startMs: plan.startMs > 0 ? plan.startMs : undefined,
      endMs: plan.endMs ?? chart.meta.endMs,
    },
  }
}

/** Volume and opacity (0..1) of a segment at `positionMs` of its audio: faded in from its start, faded out from its cut. */
export function fadeGainAt(plan: MedleySegmentPlan, positionMs: number): number {
  let gain = 1
  if (plan.fadeIn) gain = Math.min(gain, (positionMs - plan.startMs) / MEDLEY_FADE_MS)
  if (plan.fadeOut && plan.cutMs !== null) gain = Math.min(gain, 1 - (positionMs - plan.cutMs) / MEDLEY_FADE_MS)
  return Math.min(1, Math.max(0, gain))
}

/**
 * The song's volume at `positionMs` of its audio: the same fades as the picture's, but along an
 * equal-power curve. Two songs overlapping on a linear fade dip in loudness in the middle (each at
 * half level is only half the power); on this curve the outgoing and the incoming add up to the same
 * loudness all the way through.
 */
export function audioGainAt(plan: MedleySegmentPlan, positionMs: number): number {
  let gain = 1
  if (plan.fadeIn) gain = Math.min(gain, Math.sin((Math.PI / 2) * fadeProgress((positionMs - plan.startMs) / MEDLEY_FADE_MS)))
  if (plan.fadeOut && plan.cutMs !== null) {
    gain = Math.min(gain, Math.cos((Math.PI / 2) * fadeProgress((positionMs - plan.cutMs) / MEDLEY_FADE_MS)))
  }
  return gain
}

function fadeProgress(fraction: number): number {
  return Math.min(1, Math.max(0, fraction))
}

/** A player's medley score: the mean of their songs' scores, each of which is out of 10,000 -- so the medley is too. */
export function medleyScore(songScores: readonly number[]): number {
  if (songScores.length === 0) return 0
  const mean = songScores.reduce((sum, score) => sum + Math.min(MEDLEY_MAX_SCORE, Math.max(0, score)), 0) / songScores.length
  return Math.round(mean)
}
