import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SessionStarting } from '../../SessionStarting'
import { useSessionStore } from '../../sessionStore'
import { resetChartCacheForTests } from '../../../stage/chart/useChartLoader'
import { SONG_SELECTED_DURATION_MS } from '../../../audio/sfxAssets'
import type { LibrarySong } from '../../../library/types'

const play = vi.fn()
vi.mock('../../../audio/useSfx', () => ({
  useSfx: Object.assign((selector: (s: { play: typeof play }) => unknown) => selector({ play }), { getState: () => ({ play }) }),
}))

function song(index: number): LibrarySong {
  return {
    path: `/library/song-${index}`,
    artist: `Artist ${index}`,
    title: `Title ${index}`,
    durationMs: 1,
    thumbnailPath: `/library/.aetherstar/thumbnails/${index}.jpg`,
    mp3Path: `/library/song-${index}/song.mp3`,
    videoPath: null,
    bpm: 1,
    gap: 0,
    hasVideo: false,
    hasCover: true,
    isDuet: false,
    isPlayable: true,
    addedAt: index,
  } as LibrarySong
}

const SONGS = Array.from({ length: 9 }, (_, index) => song(index))

function startMedley(extra: { query?: string; languages?: string[] } = {}) {
  useSessionStore.setState({
    phase: 'starting',
    mode: 'medley',
    selectedSong: null,
    assignedPlayerIds: ['p1'],
    medleyPlan: { songs: SONGS, seconds: 20, seed: 1, ...extra },
  } as never)
}

describe('SessionStarting for a medley', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    play.mockClear()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) }))
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    resetChartCacheForTests()
    useSessionStore.setState({ mode: 'classic', medleyPlan: null } as never)
  })

  it('says Medley, with the filters it was drawn from in smaller type beneath', () => {
    startMedley({ query: 'love', languages: ['English', 'German'] })
    render(<SessionStarting />)
    expect(screen.getByTestId('transition-song-title')).toHaveTextContent('Medley')
    expect(screen.getByTestId('transition-subtitle')).toHaveTextContent('English, German \u00b7 \u201clove\u201d \u00b7 9 songs x 20 s')
  })

  it('says all songs when no filter was set, and shows no cover and no artist', () => {
    startMedley()
    render(<SessionStarting />)
    expect(screen.getByTestId('transition-subtitle')).toHaveTextContent('All songs \u00b7 9 songs x 20 s')
    expect(screen.queryByTestId('transition-cover')).not.toBeInTheDocument()
    expect(screen.queryByText('Artist 0')).not.toBeInTheDocument()
  })

  it('has the sound and the 3-2-1 of a single song, and then begins the medley', () => {
    startMedley()
    render(<SessionStarting />)
    expect(play).toHaveBeenCalledWith('songSelected')
    act(() => {
      vi.advanceTimersByTime(SONG_SELECTED_DURATION_MS - 2500)
    })
    expect(screen.getByTestId('transition-countdown')).toBeInTheDocument()
    expect(play).toHaveBeenCalledWith('countdownBeep')
    act(() => {
      vi.advanceTimersByTime(3000)
    })
    expect(play).toHaveBeenCalledWith('countdownGo')
    expect(useSessionStore.getState().phase).toBe('play')
  })

  it('warms the first song of the medley while it counts down', () => {
    startMedley()
    render(<SessionStarting />)
    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>
    expect(String(fetchMock.mock.calls[0][0])).toContain('/library/song-0')
  })
})
