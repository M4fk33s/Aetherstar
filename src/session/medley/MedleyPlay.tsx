// The `play` phase of a medley: its songs one after the other, each a stretch of
// the real song on the real stage, with the picture and the sound fading out and
// the next song fading in. Scoring is the ordinary lane's, over just the lines
// that stretch contains -- so each song is worth exactly 10,000 and the medley is
// their mean (see medleyPlan.ts).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SongChart } from '../../contracts/types'
import type { LibrarySong } from '../../library/types'
import { Sing } from '../../scenes/Sing'
import { useScoreStore } from '../../game/state/useScoreStore'
import { prefetchChart, useChartLoader } from '../../stage/chart/useChartLoader'
import { prefetchAudio } from '../../stage/media/prefetchMedia'
import { toAppMediaUrl } from '../../stage/media/resolveMediaPath'
import { usePauseStore } from '../../stage/pause/pauseStore'
import type { StageControl } from '../../stage/Stage'
import { useSessionStore } from '../sessionStore'
import { applySegmentPlan, fadeGainAt, planSegment, seededRandom, type MedleyRole } from './medleyPlan'

interface MedleySegmentProps {
  song: LibrarySong
  nextSong: LibrarySong | null
  role: MedleyRole
  seconds: number
  seed: number
  assignedPlayerIds: string[]
  /** Each singer's score on this song, or null when the song could not be loaded. */
  onDone: (scores: Record<string, number> | null) => void
}

function MedleySegment({ song, nextSong, role, seconds, seed, assignedPlayerIds, onDone }: MedleySegmentProps) {
  const { status, chart } = useChartLoader(song.path)
  // The stretch is planned from the chart as loaded; the same chart and seed
  // always give the same stretch, so a re-render or a restart cuts it alike.
  const plan = useMemo(
    () => (chart ? planSegment(chart, role, seconds, seededRandom(seed), song.durationMs) : null),
    [chart, role, seconds, seed, song.durationMs],
  )
  const transformChart = useCallback((loaded: SongChart) => (plan ? applySegmentPlan(loaded, plan) : loaded), [plan])

  const fadeGainRef = useRef(role === 'first' ? 1 : 0)
  const controlRef = useRef<StageControl | null>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const doneRef = useRef(false)

  const finish = useCallback(
    (scores: Record<string, number> | null) => {
      if (doneRef.current) return
      doneRef.current = true
      onDone(scores)
    },
    [onDone],
  )

  const handleSongEnded = useCallback(() => {
    const scores: Record<string, number> = {}
    for (const player of useScoreStore.getState().players) scores[player.playerId] = player.score
    finish(scores)
  }, [finish])

  // A song that cannot be loaded is skipped, and counts for nobody.
  useEffect(() => {
    if (status === 'error') finish(null)
  }, [status, finish])

  // The next song's chart and audio are read while this one plays, so the gap between them is the fade, not a load.
  useEffect(() => {
    if (!nextSong) return
    prefetchChart(nextSong.path)
    if (nextSong.mp3Path) void prefetchAudio(toAppMediaUrl(nextSong.mp3Path))
  }, [nextSong])

  // The fade follows the song's own clock, so it is right however the song
  // started, and holds still while the pause menu is up.
  useEffect(() => {
    if (!plan) return
    let frame = 0
    const tick = () => {
      const seconds = controlRef.current?.getTime()
      if (seconds !== undefined) {
        const gain = fadeGainAt(plan, seconds * 1000)
        fadeGainRef.current = gain
        if (frameRef.current) frameRef.current.style.opacity = String(gain)
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [plan])

  return (
    <div data-testid="medley-segment" className="relative h-full min-h-screen w-full bg-black">
      {plan && (
        <div
          ref={frameRef}
          className="h-full min-h-screen w-full"
          // The first song opens as any song does; the rest start dark and fade in.
          style={{ opacity: role === 'first' ? 1 : 0 }}
        >
          <Sing
            chartPath={song.path}
            assignedPlayerIds={assignedPlayerIds}
            onSongEnded={handleSongEnded}
            transformChart={transformChart}
            skipLeadIn={role !== 'first'}
            controlRef={controlRef}
            fadeGainRef={fadeGainRef}
            loadingFallback={null}
          />
        </div>
      )}
    </div>
  )
}

export function MedleyPlay() {
  const plan = useSessionStore((state) => state.medleyPlan)
  const assignedPlayerIds = useSessionStore((state) => state.assignedPlayerIds)
  const finishMedley = useSessionStore((state) => state.finishMedley)
  // Restart from the pause menu starts the song being sung again, not the medley.
  const restartToken = usePauseStore((state) => state.restartToken)
  const [index, setIndex] = useState(0)
  const songScoresRef = useRef<(Record<string, number> | null)[]>([])

  const lastIndex = (plan?.songs.length ?? 1) - 1
  const handleDone = useCallback(
    (scores: Record<string, number> | null) => {
      songScoresRef.current[index] = scores
      if (index < lastIndex) setIndex(index + 1)
      else finishMedley(songScoresRef.current)
    },
    [index, lastIndex, finishMedley],
  )

  if (!plan || plan.songs.length === 0) return null
  const song = plan.songs[index]
  const role: MedleyRole = index === 0 ? 'first' : index === lastIndex ? 'last' : 'middle'

  return (
    <MedleySegment
      key={`${index}-${restartToken}`}
      song={song}
      nextSong={plan.songs[index + 1] ?? null}
      role={role}
      seconds={plan.seconds}
      // Each song its own seed, the same one every time that song is planned.
      seed={plan.seed + index * 7919}
      assignedPlayerIds={assignedPlayerIds}
      onDone={handleDone}
    />
  )
}
