import { useCallback, useEffect, useRef, useState } from 'react'
import { useMotionValue, useReducedMotion } from 'framer-motion'
import type { HitTier, SongLine } from '../../contracts/types'
import type { NoteWithId } from '../types'
import { GOLDEN_COLOR, TIER_COLOR } from '../hud/tierColor'
import { segmentsClipPath } from '../lane/hitSegments'
import { NoteBlock } from '../lane/NoteBlock'
import { PitchLine, type PitchLineHandle } from '../lane/PitchLine'
import type { PitchRangeScale } from '../lane/pitchRangeScale'
import { LyricLine } from '../../stage/lyrics/LyricLine'

/**
 * One warm-up for everything a song paints *for the first time* that the other
 * warm-ups (LaneHitFx, LaneSustainFx, the rank cards, the line verdict) do not
 * cover.
 *
 * Why it exists: a trace of a real song showed every slow frame to be one GPU
 * process task of 43-72 ms, 36-61 ms of it compiling and linking shader
 * programs (`shader_compile` / `cache_miss` / `driver_link_program`) while
 * rasterising something new, with the renderer's main thread idle. Skia builds a
 * separate program for each blur radius, gradient and clip it meets, so the
 * first Excellent, the first Good, the first golden note, the first partial
 * fill, the first time the pitch rule locks onto a note and the first active
 * syllable each cost a frame -- at the singer's first notes, which is exactly
 * where it is noticed.
 *
 * What it does: lights each of those states once, for real, with the very
 * components and classes the song uses (NoteBlock + the stylesheet's
 * `data-cleared` rules, PitchLine, LyricLine), at 1 % opacity, one state per
 * step so no frame carries more than one compile. Programs are per GPU process,
 * not per lane, so it runs once per app launch -- by the first lane that mounts.
 * It renders nothing at all until its first step is due.
 */

/** When the first state is lit, after the first lane mounts: after the other warm-ups have started (500-1200 ms), and inside the lead-in. */
export const RASTER_WARM_UP_START_MS = 1500
/** One state per step, so a 40-50 ms link lands on its own frame instead of piling up. */
export const RASTER_WARM_UP_STEP_MS = 130

const WARM_LANE_HEIGHT_PX = 160
const WARM_WIDTH_PX = 720
const WARM_SCALE: PitchRangeScale = { min: 0, max: 6, toY: (pitch) => pitch * 22 + 6 }
const WARM_LINE: SongLine = {
  part: 'solo',
  notes: [
    { kind: 'normal', startBeat: 0, length: 2, pitch: 0, syllable: 'la' },
    { kind: 'normal', startBeat: 2, length: 2, pitch: 1, syllable: 'la' },
    { kind: 'normal', startBeat: 4, length: 2, pitch: 2, syllable: 'la' },
  ],
}

function warmNote(index: number, kind: NoteWithId['kind']): NoteWithId {
  return { noteId: `warm-${index}`, kind, startBeat: 0, length: 1, pitch: index, syllable: 'la' }
}

/** Eight pills: every kind of clear the stylesheet distinguishes, plus one left alone for the live fill. */
const WARM_NOTES: NoteWithId[] = [
  warmNote(0, 'normal'),
  warmNote(1, 'normal'),
  warmNote(2, 'normal'),
  warmNote(3, 'normal'),
  warmNote(4, 'normal'),
  warmNote(5, 'golden'),
  warmNote(6, 'normal'),
  warmNote(7, 'normal'),
]

type WarmStep =
  | { kind: 'live'; note: number }
  | { kind: 'clear'; note: number; tier: HitTier; fill: number; golden: boolean; clip?: string }
  | { kind: 'pitch-mount' }
  | { kind: 'pitch-on' }
  | { kind: 'lyric' }

/** In order of how loud they are in a song: the clears first, then the rule, then the lyric glow. */
const STEPS: readonly WarmStep[] = [
  { kind: 'live', note: 6 },
  { kind: 'clear', note: 0, tier: 'epic', fill: 1, golden: false },
  { kind: 'clear', note: 1, tier: 'good', fill: 1, golden: false },
  { kind: 'clear', note: 2, tier: 'awful', fill: 1, golden: false },
  { kind: 'clear', note: 3, tier: 'epic', fill: 0.6, golden: false },
  { kind: 'clear', note: 4, tier: 'good', fill: 0.6, golden: false },
  { kind: 'clear', note: 5, tier: 'epic', fill: 1, golden: true },
  // A fill clipped to the hit segments (Settings > Graphics > Note bars).
  { kind: 'clear', note: 7, tier: 'good', fill: 1, golden: false, clip: segmentsClipPath([[0.1, 0.4], [0.6, 1]]) },
  { kind: 'pitch-mount' },
  { kind: 'pitch-on' },
  { kind: 'lyric' },
]

const PITCH_MOUNT_STEP = STEPS.findIndex((warm) => warm.kind === 'pitch-mount')
const LYRIC_STEP = STEPS.findIndex((warm) => warm.kind === 'lyric')

/** Once per process: the GPU's programs outlive every song. */
let claim: 'idle' | 'running' | 'done' = 'idle'

/** Test hook: lets a test file start from a fresh process. */
export function resetRasterWarmUpForTests(): void {
  claim = 'idle'
}

interface RasterWarmUpProps {
  /** The singer's colour, so the glow is painted in a real accent. */
  accentColor: string
}

export function RasterWarmUp({ accentColor }: RasterWarmUpProps) {
  const reduceMotion = useReducedMotion() ?? false
  const [step, setStep] = useState(-1)
  const [finished, setFinished] = useState(false)
  const elementsRef = useRef(new Map<string, HTMLDivElement>())
  const pitchRef = useRef<PitchLineHandle | null>(null)
  const pitchY = useMotionValue(60)

  const registerElement = useCallback((noteId: string, element: HTMLDivElement | null) => {
    if (element) elementsRef.current.set(noteId, element)
    else elementsRef.current.delete(noteId)
  }, [])

  // Claims the warm-up for this lane (the first to mount) and walks the steps.
  useEffect(() => {
    if (claim !== 'idle') return
    claim = 'running'
    let current = -1
    let timer: ReturnType<typeof setTimeout> | null = null
    const advance = () => {
      current += 1
      if (current >= STEPS.length) {
        claim = 'done'
        setFinished(true)
        return
      }
      setStep(current)
      timer = setTimeout(advance, RASTER_WARM_UP_STEP_MS)
    }
    timer = setTimeout(advance, RASTER_WARM_UP_START_MS)
    return () => {
      if (timer !== null) clearTimeout(timer)
      // Unmounted before it was done (a song left early): the next lane starts it again.
      if (claim === 'running') claim = 'idle'
    }
  }, [])

  // The attribute writes are exactly NoteLane.paintCleared's, so the stylesheet cannot tell them from a real clear.
  useEffect(() => {
    const warm = STEPS[step]
    if (!warm) return
    if (warm.kind === 'live') {
      elementsRef.current.get(WARM_NOTES[warm.note].noteId)?.style.setProperty('--ae-note-live', '0.6')
    } else if (warm.kind === 'clear') {
      const element = elementsRef.current.get(WARM_NOTES[warm.note].noteId)
      if (!element) return
      element.dataset.cleared = warm.tier
      element.dataset.clearedGolden = warm.golden ? 'true' : 'false'
      element.style.setProperty('--ae-note-fill', String(warm.fill))
      element.dataset.partial = warm.fill < 1 ? 'true' : 'false'
      if (warm.clip) element.style.setProperty('--ae-note-clip', warm.clip)
      element.style.removeProperty('--ae-note-live')
    } else if (warm.kind === 'pitch-on') {
      pitchRef.current?.setOnPitch(true)
    }
  }, [step])

  if (step < 0 || finished) return null

  return (
    <div
      aria-hidden
      data-testid="raster-warm-up"
      className="ae-lane pointer-events-none absolute left-0 top-0"
      data-static={reduceMotion ? 'true' : 'false'}
      style={{
        width: `${WARM_WIDTH_PX}px`,
        height: `${WARM_LANE_HEIGHT_PX}px`,
        overflow: 'hidden',
        opacity: 0.01,
        ['--ae-note-epic' as string]: TIER_COLOR.epic,
        ['--ae-note-good' as string]: TIER_COLOR.good,
        ['--ae-note-awful' as string]: TIER_COLOR.awful,
        ['--ae-note-golden' as string]: GOLDEN_COLOR,
        ['--ae-note-sung' as string]: accentColor,
      }}
    >
      {WARM_NOTES.map((note, index) => (
        <NoteBlock
          key={note.noteId}
          note={note}
          scale={WARM_SCALE}
          laneHeightPx={WARM_LANE_HEIGHT_PX}
          onElement={registerElement}
          layout={{ leftPercent: 3 + index * 10, widthPercent: 8 }}
        />
      ))}
      {step >= PITCH_MOUNT_STEP && <PitchLine y={pitchY} color={accentColor} handle={pitchRef} />}
      {step >= LYRIC_STEP && (
        <div className="absolute" style={{ left: 20, top: 100, fontSize: 28 }}>
          <LyricLine line={WARM_LINE} activeSyllableIndex={1} progress={0.5} accentColor={accentColor} />
        </div>
      )}
    </div>
  )
}
