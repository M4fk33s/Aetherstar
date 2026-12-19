import { beforeEach, describe, expect, it } from 'vitest'
import { useSessionStore } from '../sessionStore'
import { useSceneStore } from '../../scenes/sceneStore'
import { useMedleyStore } from '../medley/medleyStore'
import { loadMedleyScoreboard } from '../medley/medleyScoreboard'
import type { LibrarySong } from '../../library/types'

function song(index: number, language = 'English'): LibrarySong {
  return {
    path: `/library/song-${index}`,
    artist: `Artist ${index}`,
    title: `Song ${index}`,
    language,
    durationMs: 180000,
    thumbnailPath: null,
    mp3Path: `/library/song-${index}/song.mp3`,
    videoPath: null,
    bpm: 250,
    gap: 1000,
    hasVideo: false,
    hasCover: false,
    isDuet: false,
    isPlayable: true,
    addedAt: index,
  }
}

const ENGLISH = Array.from({ length: 8 }, (_, index) => song(index))
const GERMAN = Array.from({ length: 3 }, (_, index) => song(100 + index, 'German'))

function resetSession(phase: 'select' | 'assign' = 'select') {
  useSessionStore.setState({
    phase,
    mode: 'classic',
    sessionId: null,
    selectedSong: null,
    assignedPlayerIds: [],
    lastResult: null,
    medleyPlan: null,
    medleyResult: null,
  })
  useSceneStore.setState({ current: phase === 'select' ? 'session-select' : 'session-assign', history: [] })
}

describe('Medley in the session store', () => {
  beforeEach(() => {
    localStorage.clear()
    resetSession()
    useMedleyStore.setState({ songs: [...ENGLISH, ...GERMAN], loaded: true, query: '', languages: [], seconds: 30 })
  })

  it('goes straight from the song list to the player screen when Medley is chosen', () => {
    useSessionStore.getState().setMode('medley')
    expect(useSessionStore.getState().mode).toBe('medley')
    expect(useSessionStore.getState().phase).toBe('assign')
    expect(useSceneStore.getState().current).toBe('session-assign')
  })

  it('opens a medley night on that screen too', async () => {
    window.api = { session: { start: async () => ({ id: 's', startedAt: 1 }) } } as unknown as Window['api']
    await useSessionStore.getState().startSession('medley')
    expect(useSessionStore.getState().phase).toBe('assign')
  })

  it('leaves the other modes exactly where they were', () => {
    useSessionStore.getState().setMode('battle')
    expect(useSessionStore.getState().phase).toBe('select')
    expect(useSessionStore.getState().mode).toBe('battle')
  })

  it('goes back to the Solo/Duet song list from the player screen', () => {
    useSessionStore.getState().setMode('medley')
    useSessionStore.getState().back()
    expect(useSessionStore.getState().mode).toBe('classic')
    expect(useSessionStore.getState().phase).toBe('select')
    expect(useSceneStore.getState().current).toBe('session-select')
  })

  it.each([
    [20, 9],
    [30, 6],
    [40, 4],
  ] as const)('draws %i s medleys of %i songs, without repeats, when the filters leave enough', (seconds, count) => {
    useSessionStore.getState().setMode('medley')
    useMedleyStore.setState({ seconds, songs: [...ENGLISH, ...GERMAN, ...Array.from({ length: 5 }, (_, i) => song(200 + i))] })
    useSessionStore.getState().assignPlayers(['p1'])

    const { phase, medleyPlan } = useSessionStore.getState()
    // Through the start screen (name, filters, 3-2-1), as a single song goes.
    expect(phase).toBe('starting')
    expect(useSceneStore.getState().current).toBe('session-starting')
    expect(medleyPlan!.songs).toHaveLength(count)
    expect(new Set(medleyPlan!.songs.map((s) => s.path)).size).toBe(count)
    expect(medleyPlan!.seconds).toBe(seconds)
  })

  it('goes on to the medley itself when the start screen is done', () => {
    useSessionStore.getState().setMode('medley')
    useSessionStore.getState().assignPlayers(['p1'])
    useSessionStore.getState().beginSong()
    expect(useSessionStore.getState().phase).toBe('play')
    expect(useSceneStore.getState().current).toBe('session-play')
    expect(useSessionStore.getState().medleyPlan).not.toBeNull()
  })

  it('goes back to the player screen from the start screen, as a song does', () => {
    useSessionStore.getState().setMode('medley')
    useSessionStore.getState().assignPlayers(['p1'])
    useSessionStore.getState().back()
    expect(useSessionStore.getState().phase).toBe('assign')
    expect(useSessionStore.getState().mode).toBe('medley')
  })

  it('remembers what it was drawn from, for the start screen', () => {
    useSessionStore.getState().setMode('medley')
    useMedleyStore.setState({ languages: ['German', 'French'], query: '  title ' })
    useSessionStore.getState().assignPlayers(['p1'])
    const { medleyPlan } = useSessionStore.getState()
    // French is not in the library, so it is not a filter.
    expect(medleyPlan!.languages).toEqual(['German'])
    expect(medleyPlan!.query).toBe('title')
  })

  it('draws only from songs the filters leave', () => {
    useSessionStore.getState().setMode('medley')
    useMedleyStore.setState({ languages: ['German'], seconds: 40 })
    useSessionStore.getState().assignPlayers(['p1'])
    const { medleyPlan } = useSessionStore.getState()
    expect(medleyPlan!.songs.every((s) => s.language === 'German')).toBe(true)
    // Three songs for a four-song medley: one comes up twice.
    expect(medleyPlan!.songs).toHaveLength(4)
    expect(new Set(medleyPlan!.songs.map((s) => s.path)).size).toBe(3)
  })

  it('does not start with nothing to draw from', () => {
    useSessionStore.getState().setMode('medley')
    useMedleyStore.setState({ query: 'zzzz no such song' })
    useSessionStore.getState().assignPlayers(['p1'])
    expect(useSessionStore.getState().phase).toBe('assign')
    expect(useSessionStore.getState().medleyPlan).toBeNull()
  })

  it('scores a finished medley as the mean of its songs, ranks it, and shows the results', () => {
    useSessionStore.getState().setMode('medley')
    useSessionStore.getState().assignPlayers(['p1', 'p2'])
    const songCount = useSessionStore.getState().medleyPlan!.songs.length
    const scores = Array.from({ length: songCount }, () => ({ p1: 10000, p2: 5000 }))

    useSessionStore.getState().finishMedley(scores)

    const { phase, medleyResult } = useSessionStore.getState()
    expect(phase).toBe('results')
    expect(useSceneStore.getState().current).toBe('session-results')
    expect(medleyResult!.players.map((p) => [p.playerId, p.total])).toEqual([
      ['p1', 10000],
      ['p2', 5000],
    ])
    expect(loadMedleyScoreboard().map((entry) => entry.score)).toEqual([10000, 5000])
  })

  it('does not touch the songs\' own results while it does', () => {
    useSessionStore.getState().setMode('medley')
    useSessionStore.getState().assignPlayers(['p1'])
    useSessionStore.getState().finishMedley([{ p1: 1234 }])
    expect(useSessionStore.getState().lastResult).toBeNull()
    expect(useSessionStore.getState().songsPlayedThisSession).toBe(0)
  })

  it('returns to the setup screen for another medley, and from a quit song', () => {
    useSessionStore.getState().setMode('medley')
    useSessionStore.getState().assignPlayers(['p1'])
    useSessionStore.getState().playAgain()
    expect(useSessionStore.getState().phase).toBe('assign')

    useSessionStore.getState().assignPlayers(['p1'])
    useSessionStore.getState().finishMedley([{ p1: 5000 }])
    useSessionStore.getState().medleyAgain()
    expect(useSessionStore.getState().phase).toBe('assign')
    expect(useSessionStore.getState().medleyPlan).toBeNull()
    expect(useSessionStore.getState().medleyResult).toBeNull()
  })
})
