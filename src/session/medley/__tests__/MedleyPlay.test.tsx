import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SongChart } from '../../../contracts/types'
import type { LibrarySong } from '../../../library/types'
import { useScoreStore } from '../../../game/state/useScoreStore'
import { useSessionStore } from '../../sessionStore'
import { MEDLEY_HANDOFF_AFTER_CUT_MS, MEDLEY_GAMEPLAY_OFF_BEFORE_HANDOFF_MS, planSegment, seededRandom } from '../medleyPlan'
import { MedleyPlay } from '../MedleyPlay'

// --- stand-ins for the stage: the test says where each song's clock is -----------------------------

const positionsMs: Record<string, number> = {}
const latest: Record<string, Record<string, unknown>> = {}
const events: string[] = []
const charts: Record<string, SongChart> = {}

vi.mock('../../../scenes/Sing', async () => {
  const { useEffect } = await import('react')
  return {
    Sing: (props: Record<string, unknown> & { chartPath: string; controlRef: { current: unknown } }) => {
      latest[props.chartPath] = props
      props.controlRef.current = { getTime: () => (positionsMs[props.chartPath] ?? 0) / 1000 }
      useEffect(() => {
        events.push(`mount:${props.chartPath}`)
        return () => void events.push(`unmount:${props.chartPath}`)
      }, [props.chartPath])
      const chrome = props.chromeStyle as { visibility?: string } | undefined
      return (
        <div
          data-testid={`sing-${props.chartPath}`}
          data-gameplay={String(props.gameplayActive)}
          data-chrome={chrome?.visibility ?? ''}
        />
      )
    },
  }
})
vi.mock('../../../stage/chart/useChartLoader', () => ({
  useChartLoader: (path: string) => ({ status: 'ready', chart: charts[path] }),
  prefetchChart: vi.fn(),
  preloadChart: vi.fn((path: string) => Promise.resolve({ chart: charts[path] ?? null, sourceDir: path })),
}))
vi.mock('../../../stage/media/prefetchMedia', () => ({ prefetchAudio: vi.fn().mockResolvedValue(undefined) }))
vi.mock('../../../stage/media/resolveMediaPath', () => ({ toAppMediaUrl: (path: string) => path, resolveMediaPath: () => null }))

// 300 bpm: one beat is 50 ms. Lines of 3.5 s and a 0.5 s breath; the first note at 4 s.
function chartOf(lineCount = 60): SongChart {
  const lines: SongChart['lines'] = []
  let beat = 0
  for (let i = 0; i < lineCount; i += 1) {
    lines.push({
      part: 'solo',
      notes: [
        { kind: 'normal', startBeat: beat, length: 35, pitch: 0, syllable: 'la' },
        { kind: 'normal', startBeat: beat + 35, length: 35, pitch: 1, syllable: 'la' },
      ],
    })
    beat += 80
  }
  return { meta: { bpm: 300, gap: 4000, title: 't', artist: 'a' }, lines } as unknown as SongChart
}

function song(name: string): LibrarySong {
  return { path: `/lib/${name}`, artist: 'A', title: name, mp3Path: `/lib/${name}/song.mp3`, durationMs: 200000, isPlayable: true } as LibrarySong
}

const SEED = 12345
const SONGS = [song('one'), song('two'), song('three')]
const [ONE, TWO, THREE] = SONGS.map((s) => s.path)

// Where each song is cut, exactly as the component plans it (role and seed as MedleyPlay gives them).
const cutOne = planSegment(chartOf(), 'first', 20, seededRandom(SEED)).cutMs!
const cutTwo = planSegment(chartOf(), 'middle', 20, seededRandom(SEED + 7919)).cutMs!

function frame() {
  act(() => {
    vi.advanceTimersByTime(20)
  })
}

function scores(playerScore: number) {
  useScoreStore.setState({
    players: [{ playerId: 'p1', score: playerScore }],
    exactScoreByPlayerId: { p1: playerScore },
  } as never)
}

describe('MedleyPlay: the change from one song to the next', () => {
  const finishMedley = vi.fn()

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout'] })
    for (const key of Object.keys(positionsMs)) delete positionsMs[key]
    for (const key of Object.keys(latest)) delete latest[key]
    events.length = 0
    for (const path of [ONE, TWO, THREE]) charts[path] = chartOf()
    finishMedley.mockClear()
    scores(0)
    useSessionStore.setState({
      mode: 'medley',
      phase: 'play',
      assignedPlayerIds: ['p1'],
      medleyPlan: { songs: SONGS, seconds: 20, seed: SEED },
      finishMedley,
    } as never)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const endOf = (path: string) => act(() => (latest[path].onSongEnded as () => void)())

  it('starts with only the first song, its lanes up and its lyrics showing', () => {
    render(<MedleyPlay />)
    frame()
    expect(screen.getByTestId(`sing-${ONE}`)).toHaveAttribute('data-gameplay', 'true')
    expect(screen.queryByTestId(`sing-${TWO}`)).toBeNull()
  })

  it('takes the lanes down shortly before the next song starts, and not before the song is cut', () => {
    render(<MedleyPlay />)
    positionsMs[ONE] = cutOne + MEDLEY_HANDOFF_AFTER_CUT_MS - MEDLEY_GAMEPLAY_OFF_BEFORE_HANDOFF_MS - 50
    frame()
    expect(screen.getByTestId(`sing-${ONE}`)).toHaveAttribute('data-gameplay', 'true')

    positionsMs[ONE] = cutOne + MEDLEY_HANDOFF_AFTER_CUT_MS - MEDLEY_GAMEPLAY_OFF_BEFORE_HANDOFF_MS
    frame()
    expect(screen.getByTestId(`sing-${ONE}`)).toHaveAttribute('data-gameplay', 'false')
    expect(screen.queryByTestId(`sing-${TWO}`)).toBeNull()
  })

  it('starts the next song half way through the fade-out, with the first still mounted underneath it', () => {
    render(<MedleyPlay />)
    positionsMs[ONE] = cutOne + MEDLEY_HANDOFF_AFTER_CUT_MS
    frame()

    expect(screen.getByTestId(`sing-${TWO}`)).toBeInTheDocument()
    expect(screen.getByTestId(`sing-${ONE}`)).toBeInTheDocument()
    // The outgoing song's lyrics are hidden as the next starts (they would otherwise jump to its first line).
    expect(screen.getByTestId(`sing-${ONE}`)).toHaveAttribute('data-chrome', 'hidden')
    expect(screen.getByTestId(`sing-${TWO}`)).toHaveAttribute('data-chrome', '')
    // The incoming song has no 3-2-1: it fades in.
    expect(latest[TWO].skipLeadIn).toBe(true)
    // And the outgoing song is the one underneath.
    const order = screen.getAllByTestId('medley-segment').map((segment) => segment.getAttribute('data-song'))
    expect(order).toEqual([ONE, TWO])
  })

  it('does not restart the first song when the second begins: it is the same mounted song', () => {
    render(<MedleyPlay />)
    positionsMs[ONE] = cutOne + MEDLEY_HANDOFF_AFTER_CUT_MS
    frame()
    frame()
    expect(events.filter((event) => event === `mount:${ONE}`)).toHaveLength(1)
    expect(events.filter((event) => event === `unmount:${ONE}`)).toHaveLength(0)
    expect(events.filter((event) => event === `mount:${TWO}`)).toHaveLength(1)
  })

  it('reads the first song\'s score before the next song\'s lanes can reset it', () => {
    render(<MedleyPlay />)
    scores(7000)
    positionsMs[ONE] = cutOne + MEDLEY_HANDOFF_AFTER_CUT_MS
    frame()
    // The next song's lanes set the scores back to zero when they mount.
    scores(0)
    endOf(ONE)

    // Song two is cut the same way, and song three plays to its end.
    scores(5000)
    positionsMs[TWO] = cutTwo + MEDLEY_HANDOFF_AFTER_CUT_MS
    frame()
    scores(0)
    endOf(TWO)
    scores(9000)
    endOf(THREE)

    expect(finishMedley).toHaveBeenCalledTimes(1)
    expect(finishMedley.mock.calls[0][0]).toEqual([{ p1: 7000 }, { p1: 5000 }, { p1: 9000 }])
  })

  it('keeps counting across songs, ending on the final medley score', () => {
    render(<MedleyPlay />)
    const player = { playerId: 'p1', name: 'P', score: 0, combo: 0, rank: 1 }
    const seed = () => act(() => useScoreStore.getState().reset({ players: [player], combo: 0, rank: ['p1'] }))
    const sing = (points: number) =>
      act(() => useScoreStore.getState().applyHits([{ event: { playerId: 'p1', points } as never }]))
    const shown = () => useScoreStore.getState().players[0].score

    seed()
    sing(9000)
    expect(shown()).toBe(3000)
    endOf(ONE)
    seed()
    expect(shown()).toBe(3000)
    sing(6000)
    expect(shown()).toBe(5000)
    endOf(TWO)
    seed()
    sing(3000)
    expect(shown()).toBe(6000)
    endOf(THREE)
    expect(finishMedley.mock.calls[0][0]).toEqual([{ p1: 9000 }, { p1: 6000 }, { p1: 3000 }])
  })

  it('takes the first song away when its tail has finished, and leaves the second playing', () => {
    render(<MedleyPlay />)
    positionsMs[ONE] = cutOne + MEDLEY_HANDOFF_AFTER_CUT_MS
    frame()
    endOf(ONE)
    expect(screen.queryByTestId(`sing-${ONE}`)).toBeNull()
    expect(screen.getByTestId(`sing-${TWO}`)).toBeInTheDocument()
    expect(events.filter((event) => event === `mount:${TWO}`)).toHaveLength(1)
    expect(finishMedley).not.toHaveBeenCalled()
  })

  it('goes straight on to the next song when one ends without a hand-over (a song too short to be cut)', () => {
    render(<MedleyPlay />)
    scores(4000)
    // Ended before it was ever cut, so there was no overlap to wait for.
    endOf(ONE)
    expect(screen.queryByTestId(`sing-${ONE}`)).toBeNull()
    expect(screen.getByTestId(`sing-${TWO}`)).toBeInTheDocument()
    scores(0)
    endOf(TWO)
    endOf(THREE)
    expect(finishMedley.mock.calls[0][0][0]).toEqual({ p1: 4000 })
  })

  it('ends the medley when the last song ends, with every song\'s score in', () => {
    render(<MedleyPlay />)
    scores(1000)
    positionsMs[ONE] = cutOne + MEDLEY_HANDOFF_AFTER_CUT_MS
    frame()
    endOf(ONE)
    scores(2000)
    positionsMs[TWO] = cutTwo + MEDLEY_HANDOFF_AFTER_CUT_MS
    frame()
    endOf(TWO)
    expect(screen.getByTestId(`sing-${THREE}`)).toBeInTheDocument()
    expect(finishMedley).not.toHaveBeenCalled()
    scores(3000)
    endOf(THREE)
    expect(finishMedley).toHaveBeenCalledTimes(1)
    expect(finishMedley.mock.calls[0][0]).toEqual([{ p1: 1000 }, { p1: 2000 }, { p1: 3000 }])
  })
})
