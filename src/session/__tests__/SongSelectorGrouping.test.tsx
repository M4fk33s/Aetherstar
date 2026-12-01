import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SongSelector } from '../SongSelector'
import { useLibraryStore } from '../../library/useLibraryStore'
import { useWebAudioManager } from '../../audio/useWebAudioManager'
import { useSongPreviewStore } from '../../audio/songPreviewStore'
import { useAppPreferencesStore } from '../../settings/appPreferencesStore'
import type { LibrarySong } from '../../library/types'

vi.mock('../../audio/useWebAudioManager', () => ({
  useWebAudioManager: { getState: vi.fn() },
}))

const BASE: LibrarySong = {
  path: '/library/apple',
  artist: 'Artist A',
  title: 'Apple Song',
  durationMs: 120000,
  thumbnailPath: null,
  mp3Path: '/library/apple/song.mp3',
  videoPath: null,
  bpm: 100,
  gap: 0,
  hasVideo: false,
  hasCover: false,
  isDuet: false,
  isPlayable: true,
  addedAt: 1,
}

// Artist A is split by Artist B in the list: grouping has to bring its songs together.
const APPLE: LibrarySong = BASE
const BANANA: LibrarySong = { ...BASE, path: '/library/banana', artist: 'Artist B', title: 'Banana Song' }
const AVOCADO: LibrarySong = { ...BASE, path: '/library/avocado', artist: 'Artist A', title: 'Avocado Song' }
const NO_ARTIST: LibrarySong = { ...BASE, path: '/library/unnamed', artist: '', title: 'Mystery Song' }

function cardTitles(grid: HTMLElement): string[] {
  return within(grid)
    .getAllByRole('button', { name: /Song/ })
    .map((card) => /(Apple|Banana|Avocado|Mystery) Song/.exec(card.getAttribute('aria-label') ?? card.textContent ?? '')?.[1] ?? '')
}

describe('SongSelector: group by artist', () => {
  beforeEach(() => {
    useLibraryStore.setState({
      roots: [{ path: '/library', addedAt: 1 }],
      results: [APPLE, BANANA, AVOCADO],
      scanProgress: {},
      scanErrors: [],
      filters: {},
      lastScanAt: {},
      isReindexing: false,
      searchBase: null,
    })
    useSongPreviewStore.setState({ track: null })
    vi.mocked(useWebAudioManager.getState).mockReturnValue({
      play: vi.fn(),
      duckTo: vi.fn(),
      restore: vi.fn(),
      crossfadeTo: vi.fn(),
      stop: vi.fn(),
    } as unknown as ReturnType<typeof useWebAudioManager.getState>)
    window.api = {
      openFile: vi.fn(),
      library: {
        addRoot: vi.fn(),
        removeRoot: vi.fn(),
        listRoots: vi.fn().mockResolvedValue([{ path: '/library', addedAt: 1 }]),
        rescan: vi.fn().mockResolvedValue(undefined),
        search: vi.fn().mockResolvedValue([APPLE, BANANA, AVOCADO]),
        getSong: vi.fn(),
        listScanErrors: vi.fn().mockResolvedValue([]),
        onScanProgress: vi.fn().mockReturnValue(() => {}),
      },
    } as unknown as Window['api']
    useAppPreferencesStore.setState({ groupSongsByArtist: false })
  })

  afterEach(() => {
    useAppPreferencesStore.setState({ groupSongsByArtist: false })
  })

  it('offers a checkbox for it, unticked by default', async () => {
    render(<SongSelector onSongPicked={vi.fn()} />)

    const box = await screen.findByRole('checkbox', { name: 'Group by artist' })
    expect(box).toHaveAttribute('aria-checked', 'false')
    expect(screen.queryAllByTestId('song-group-header')).toHaveLength(0)
  })

  it('shows one heading per artist once it is ticked, and none once it is not', async () => {
    render(<SongSelector onSongPicked={vi.fn()} />)
    const box = await screen.findByRole('checkbox', { name: 'Group by artist' })

    await userEvent.click(box)

    expect(box).toHaveAttribute('aria-checked', 'true')
    const headings = screen.getAllByTestId('song-group-header')
    expect(headings.map((heading) => within(heading).getByRole('heading').textContent)).toEqual(['Artist A', 'Artist B'])

    await userEvent.click(box)
    expect(screen.queryAllByTestId('song-group-header')).toHaveLength(0)
  })

  it('brings an artist\'s songs together even when other artists sit between them', async () => {
    render(<SongSelector onSongPicked={vi.fn()} />)
    const grid = await screen.findByTestId('song-selector-grid')
    expect(cardTitles(grid)).toEqual(['Apple', 'Banana', 'Avocado'])

    await userEvent.click(await screen.findByRole('checkbox', { name: 'Group by artist' }))

    expect(cardTitles(grid)).toEqual(['Apple', 'Avocado', 'Banana'])
  })

  it('remembers the choice in the app preferences', async () => {
    render(<SongSelector onSongPicked={vi.fn()} />)

    await userEvent.click(await screen.findByRole('checkbox', { name: 'Group by artist' }))

    expect(useAppPreferencesStore.getState().groupSongsByArtist).toBe(true)
  })

  it('comes up ticked, and grouped, when it was left that way', async () => {
    useAppPreferencesStore.setState({ groupSongsByArtist: true })
    render(<SongSelector onSongPicked={vi.fn()} />)

    expect(await screen.findByRole('checkbox', { name: 'Group by artist' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getAllByTestId('song-group-header')).toHaveLength(2)
  })

  it('stays on when the filters are reset after a song has been sung -- it is not a filter', async () => {
    useAppPreferencesStore.setState({ groupSongsByArtist: true })
    useLibraryStore.setState({ filters: { query: 'apple' } })

    useLibraryStore.getState().resetFilters()

    expect(useAppPreferencesStore.getState().groupSongsByArtist).toBe(true)
  })

  it('files songs with no artist under an "Unknown artist" heading', async () => {
    // The selector searches on mount, so the songs have to come from the search, not just the store.
    vi.mocked(window.api!.library.search).mockResolvedValue([APPLE, NO_ARTIST])
    useLibraryStore.setState({ results: [APPLE, NO_ARTIST] })
    useAppPreferencesStore.setState({ groupSongsByArtist: true })
    render(<SongSelector onSongPicked={vi.fn()} />)

    await screen.findByTestId('song-selector-grid')
    const names = screen.getAllByTestId('song-group-header').map((heading) => within(heading).getByRole('heading').textContent)
    expect(names).toEqual(['Artist A', 'Unknown artist'])
  })
})
