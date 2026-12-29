// The `play` phase of a medley: its songs one after the other, each a stretch of
// the real song on the real stage. Scoring is the ordinary lane's, over just the
// lines that stretch contains -- so each song is worth exactly 10,000 and the
// medley is their mean (see medleyPlan.ts).
//
// The change from one song to the next is a crossfade. A song that has been cut
// fades out over three seconds; halfway through, the next song is started (hidden,
// from a mute start) and fades in over three, so for the last stretch of the
// outgoing fade both can be heard, and the loudness stays level along an
// equal-power curve instead of dipping into a silence. The picture fades the same
// way, the incoming one tied to its own sound.
//
// For that moment two stages are mounted. They share a few global stores and the
// microphone claim, so the outgoing song is made to leave them alone first: its
// lanes (and with them the microphone claim) come down 300 ms before the next
// song is mounted, and its lyrics are hidden as the next one starts. Its score is
// read before the next song's lanes reset the score store.
//
// The score on screen (both screens) is the medley score so far, not the song's:
// each finished song is banked in the score store (see MedleyCarry).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { SongChart } from '../../contracts/types'
import type { LibrarySong } from '../../library/types'
import { Sing } from '../../scenes/Sing'
import { perfMark } from '../../perf/perfMarks'
import { useScoreStore } from '../../game/state/useScoreStore'
import { preloadChart, useChartLoader } from '../../stage/chart/useChartLoader'
import { prefetchAudio } from '../../stage/media/prefetchMedia'
import { resolveMediaPath, toAppMediaUrl } from '../../stage/media/resolveMediaPath'
import { disposePreparedVideo, prepareVideo } from '../../stage/media/videoPreload'
import { videoTargetMs } from '../../stage/timing/driftCorrection'
import { usePauseStore } from '../../stage/pause/pauseStore'
import type { StageControl } from '../../stage/Stage'
import { useSessionStore } from '../sessionStore'
import {
  MEDLEY_GAMEPLAY_OFF_BEFORE_HANDOFF_MS,
  MEDLEY_HANDOFF_AFTER_CUT_MS,
  audioGainAt,
  fadeGainAt,
  type MedleyRole,
} from './medleyPlan'
import { prepareSegment } from './medleyPrepare'

type SongScores = Record<string, number>

/**
 * How long into a song its successor is prepared: past the crossfade and the
 * stage's own start-up, and well before the shortest stretch is cut.
 */
export const MEDLEY_PREPARE_DELAY_MS = 6000

/** The song after this one, as much as is needed to prepare its stretch. */
interface NextSegment {
  song: LibrarySong
  role: MedleyRole
  seed: number
}

function currentScores(): SongScores {
  const scores: SongScores = {}
  // `player.score` is the running medley score; this song's own points are the exact sum.
  const { players, exactScoreByPlayerId } = useScoreStore.getState()
  for (const player of players) scores[player.playerId] = Math.round(exactScoreByPlayerId[player.playerId] ?? 0)
  return scores
}

interface MedleySegmentProps {
  song: LibrarySong
  next: NextSegment | null
  role: MedleyRole
  seconds: number
  seed: number
  assignedPlayerIds: string[]
  /**
   * The song has been cut and has faded halfway: the next one starts now. Called once with this
   * song's scores. Never called for a song that plays to its own end.
   */
  onHandoff: (scores: SongScores) => void
  /** The song is over. Each singer's score on it, or null when it could not be loaded. */
  onDone: (scores: SongScores | null) => void
}

function MedleySegment({ song, next, role, seconds, seed, assignedPlayerIds, onHandoff, onDone }: MedleySegmentProps) {
  const { status, chart } = useChartLoader(song.path)
  // The stretch is planned from the chart as loaded; the same chart and seed
  // always give the same stretch, so a re-render or a restart cuts it alike.
  // For every song but the first this was already done during the one before.
  const segment = useMemo(() => (chart ? prepareSegment(chart, role, seconds, seed) : null), [chart, role, seconds, seed])
  const plan = segment?.plan ?? null
  const transformChart = useCallback((loaded: SongChart) => (segment ? segment.apply(loaded) : loaded), [segment])

  const fadeGainRef = useRef(role === 'first' ? 1 : 0)
  const controlRef = useRef<StageControl | null>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const doneRef = useRef(false)
  const handedOffRef = useRef(false)
  const lanesDownRef = useRef(false)
  // Once the song has been cut and the next one is on its way: lanes down, lyrics hidden.
  const [lanesDown, setLanesDown] = useState(false)
  const [handedOff, setHandedOff] = useState(false)
  const onHandoffRef = useRef(onHandoff)
  onHandoffRef.current = onHandoff

  const finish = useCallback(
    (scores: SongScores | null) => {
      if (doneRef.current) return
      doneRef.current = true
      onDone(scores)
    },
    [onDone],
  )

  const handleSongEnded = useCallback(() => finish(currentScores()), [finish])

  // A song that cannot be loaded is skipped, and counts for nobody.
  useEffect(() => {
    if (status === 'error') finish(null)
  }, [status, finish])

  // The next song's chart, audio and video are read and its stretch prepared
  // once this one has settled in, so the change-over has nothing left to do.
  const nextPath = next?.song.path
  const nextMp3Path = next?.song.mp3Path
  const nextRole = next?.role
  const nextSeed = next?.seed
  useEffect(() => {
    if (!nextPath || !nextRole || nextSeed === undefined) return
    let cancelled = false
    // Nothing at once: this song starts during the crossfade, which is no time to read the next one.
    const timer = window.setTimeout(() => {
      if (nextMp3Path) void prefetchAudio(toAppMediaUrl(nextMp3Path))
      void preloadChart(nextPath).then(({ chart: loaded, sourceDir }) => {
        if (cancelled || !loaded || !sourceDir) return
        const { plan: nextPlan } = prepareSegment(loaded, nextRole, seconds, nextSeed)
        const { videoPath, videoGap } = loaded.meta
        const videoUrl = videoPath ? resolveMediaPath(sourceDir, videoPath) : null
        if (videoUrl) prepareVideo(videoUrl, videoTargetMs(nextPlan.startMs, (videoGap ?? 0) * 1000) / 1000)
      })
    }, MEDLEY_PREPARE_DELAY_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [nextPath, nextMp3Path, nextRole, nextSeed, seconds])

  // The fades follow the song's own clock, so they are right however the song
  // started, and hold still while the pause menu is up. The same clock says when
  // the song has been cut for long enough to start the next one.
  useEffect(() => {
    if (!plan) return
    let frame = 0
    const tick = () => {
      const seconds = controlRef.current?.getTime()
      if (seconds !== undefined) {
        const ms = seconds * 1000
        fadeGainRef.current = audioGainAt(plan, ms)
        if (frameRef.current) frameRef.current.style.opacity = String(fadeGainAt(plan, ms))
        if (plan.cutMs !== null) {
          const handoffAt = plan.cutMs + MEDLEY_HANDOFF_AFTER_CUT_MS
          if (!lanesDownRef.current && ms >= handoffAt - MEDLEY_GAMEPLAY_OFF_BEFORE_HANDOFF_MS) {
            lanesDownRef.current = true
            setLanesDown(true)
          }
          if (!handedOffRef.current && ms >= handoffAt) {
            handedOffRef.current = true
            setHandedOff(true)
            perfMark('medley:handoff')
            onHandoffRef.current(currentScores())
          }
        }
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [plan])

  return (
    <div data-testid="medley-segment" data-song={song.path} className="absolute inset-0">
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
            gameplayActive={!lanesDown}
            chromeStyle={handedOff ? { visibility: 'hidden' } : undefined}
          />
        </div>
      )}
    </div>
  )
}

interface OutgoingSong {
  index: number
  /** The restart count it was handed off under: a restart from the pause menu drops it. */
  restart: number
}

export function MedleyPlay() {
  const plan = useSessionStore((state) => state.medleyPlan)
  const assignedPlayerIds = useSessionStore((state) => state.assignedPlayerIds)
  const finishMedley = useSessionStore((state) => state.finishMedley)
  // Restart from the pause menu starts the song being sung again, not the medley.
  const restartToken = usePauseStore((state) => state.restartToken)
  const [index, setIndex] = useState(0)
  // The song fading out, still mounted for its sound and picture while the next one fades in.
  const [outgoing, setOutgoing] = useState<OutgoingSong | null>(null)
  const songScoresRef = useRef<(SongScores | null)[]>([])
  // Songs whose scores are in and whose successor has been started.
  const handedOffRef = useRef(new Set<number>())

  const lastIndex = (plan?.songs.length ?? 1) - 1

  const songCount = plan?.songs.length ?? 0

  // Hand the score store everything sung so far. A song that never played is
  // left out of the mean, as buildMedleyResult leaves it out.
  const bankScores = useCallback(() => {
    const played = songScoresRef.current.filter((scores): scores is SongScores => !!scores)
    const skipped = songScoresRef.current.filter((scores) => scores === null).length
    const sumByPlayerId: Record<string, number> = {}
    for (const scores of played) {
      for (const [playerId, score] of Object.entries(scores)) {
        sumByPlayerId[playerId] = (sumByPlayerId[playerId] ?? 0) + Math.min(10_000, score)
      }
    }
    useScoreStore.getState().setMedleyCarry({ sumByPlayerId, songCount: songCount - skipped })
  }, [songCount])

  useLayoutEffect(() => {
    bankScores()
    return () => useScoreStore.getState().setMedleyCarry(null)
  }, [bankScores])

  // A medley that ends or is broken off leaves no video waiting.
  useEffect(() => disposePreparedVideo, [])

  const handleHandoff = useCallback(
    (songIndex: number, scores: SongScores) => {
      if (handedOffRef.current.has(songIndex)) return
      handedOffRef.current.add(songIndex)
      songScoresRef.current[songIndex] = scores
      if (songIndex < lastIndex) {
        bankScores()
        setOutgoing({ index: songIndex, restart: restartToken })
        setIndex(songIndex + 1)
      }
    },
    [lastIndex, restartToken, bankScores],
  )

  const handleDone = useCallback(
    (songIndex: number, scores: SongScores | null) => {
      if (handedOffRef.current.has(songIndex)) {
        // A song that had already handed over: its tail is finished and it can go.
        perfMark('medley:tail-end')
        setOutgoing((current) => (current?.index === songIndex ? null : current))
        return
      }
      // A song that ended on its own (the last, a short one, one that failed to load): straight on.
      handedOffRef.current.add(songIndex)
      songScoresRef.current[songIndex] = scores
      if (songIndex < lastIndex) {
        bankScores()
        setIndex(songIndex + 1)
      } else finishMedley(songScoresRef.current)
    },
    [lastIndex, finishMedley, bankScores],
  )

  if (!plan || plan.songs.length === 0) return null

  const roleOf = (songIndex: number): MedleyRole => (songIndex === 0 ? 'first' : songIndex === lastIndex ? 'last' : 'middle')
  // Each song its own seed, the same one every time that song is planned.
  const seedOf = (songIndex: number) => plan.seed + songIndex * 7919
  const nextOf = (songIndex: number): NextSegment | null =>
    songIndex < lastIndex ? { song: plan.songs[songIndex + 1], role: roleOf(songIndex + 1), seed: seedOf(songIndex + 1) } : null
  const segmentOf = (songIndex: number) => (
    <MedleySegment
      key={`${songIndex}-${restartToken}`}
      song={plan.songs[songIndex]}
      next={nextOf(songIndex)}
      role={roleOf(songIndex)}
      seconds={plan.seconds}
      seed={seedOf(songIndex)}
      assignedPlayerIds={assignedPlayerIds}
      onHandoff={(scores) => handleHandoff(songIndex, scores)}
      onDone={(scores) => handleDone(songIndex, scores)}
    />
  )

  // The outgoing song is drawn first, so the incoming one is on top of it. They are one keyed list,
  // so a song that moves from "being sung" to "fading out" is the same mounted song, not a new one.
  const segments = []
  if (outgoing !== null && outgoing.restart === restartToken && outgoing.index !== index) {
    segments.push(segmentOf(outgoing.index))
  }
  segments.push(segmentOf(index))
  return (
    <div data-testid="medley-play" className="relative h-full min-h-screen w-full bg-black">
      {segments}
    </div>
  )
}
