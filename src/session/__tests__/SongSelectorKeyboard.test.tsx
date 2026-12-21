// Moving through Song Select with the arrow keys (or the pad): focus is selection, and Up/Down go to the
// card in the next row rather than to whatever is nearer on screen. The setup is borrowed from
// SongSelectorHandover.test.tsx.
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SongSelector } from '../SongSelector'
import { moveFocus } from '../../input/spatialNavigation'
import { clearDirectionalInput, markDirectionalInput } from '../../input/navMode'
import { useLibraryStore } from '../../library/useLibraryStore'
import { useSongPreviewStore } from '../../audio/songPreviewStore'
import { resetMenuMusicForTests } from '../../audio/menuMusic'
import { toLibraryMediaUrl } from '../../library/mediaUrl'
import type { LibrarySong } from '../../library/types'

vi.mock('../../audio/useWebAudioManager', () => ({
  useWebAudioManager: { getState: vi.fn() },
}))

function song(id: string, extra: Partial<LibrarySong> = {}): LibrarySong {
  return {
    path: `/library/${id}`,
    artist: `Artist ${id}`,
    title: `Song ${id}`,
    durationMs: 120000,
    thumbnailPath: null,
    mp3Path: `/library/${id}/song.mp3`,
    videoPath: null,
    bpm: 100,
    gap: 0,
    hasVideo: false,
    hasCover: false,
    isDuet: false,
    isPlayable: true,
    addedAt: 1,
    ...extra,
  }
}

const APPLE = song('apple')
const BANANA = song('banana', { mp3Path: null, isPlayable: false })
const CHERRY = song('cherry')
const DAMSON = song('damson')

const urlOf = (s: LibrarySong) => toLibraryMediaUrl(s.mp3Path!)

function seed(songs: LibrarySong[]) {
  useLibraryStore.setState({
    roots: [{ path: '/library', addedAt: 1 }],
    results: songs,
    scanProgress: {},
    scanErrors: [],
    filters: {},
    lastScanAt: {},
    isReindexing: false,
    searchBase: null,
  })
  window.api = {
    openFile: vi.fn(),
    library: {
      addRoot: vi.fn(),
      removeRoot: vi.fn(),
      listRoots: vi.fn().mockResolvedValue([{ path: '/library', addedAt: 1 }]),
      rescan: vi.fn(),
      search: vi.fn().mockResolvedValue(songs),
      getSong: vi.fn(),
      listScanErrors: vi.fn().mockResolvedValue([]),
      onScanProgress: vi.fn().mockReturnValue(() => {}),
    },
  } as unknown as Window['api']
}

async function renderSelector() {
  render(<SongSelector onSongPicked={vi.fn()} />)
  return screen.findByTestId('song-preview-panel')
}

function cardOf(s: LibrarySong): HTMLElement {
  return within(screen.getByTestId('song-selector-grid')).getByRole('button', { name: new RegExp(s.title) })
}


beforeEach(() => {
  resetMenuMusicForTests()
  useSongPreviewStore.setState({ track: null, previewStartSec: null, loop: true, endedTrack: null })
  clearDirectionalInput()
})

afterEach(() => {
  clearDirectionalInput()
  vi.restoreAllMocks()
})

const FIRST_ROW_OF_SONGS = [APPLE, CHERRY, DAMSON]

describe('focus is selection when it arrives by the arrow keys or the pad', () => {
  it('starts the preview of the card focus lands on, as a click would', async () => {
    seed([APPLE, CHERRY, DAMSON])
    const panel = await renderSelector()
    expect(useSongPreviewStore.getState().track).toBe(urlOf(APPLE))

    markDirectionalInput()
    act(() => cardOf(CHERRY).focus())

    expect(cardOf(CHERRY)).toHaveAttribute('aria-current', 'true')
    expect(cardOf(APPLE)).not.toHaveAttribute('aria-current')
    expect(within(panel).getByText('Song cherry')).toBeInTheDocument()
    expect(useSongPreviewStore.getState().track).toBe(urlOf(CHERRY))
  })

  it('follows the focus card by card', async () => {
    seed([APPLE, CHERRY, DAMSON])
    await renderSelector()
    markDirectionalInput()
    for (const s of [CHERRY, DAMSON, APPLE, DAMSON]) {
      act(() => cardOf(s).focus())
      expect(useSongPreviewStore.getState().track).toBe(urlOf(s))
      expect(cardOf(s)).toHaveAttribute('aria-current', 'true')
    }
  })

  it('does not select on focus from the mouse: the click does that, with its own sound', async () => {
    seed([APPLE, CHERRY])
    await renderSelector()

    // A mouse press clears directional input, then focuses the card, then clicks it.
    clearDirectionalInput()
    act(() => cardOf(CHERRY).focus())
    expect(cardOf(APPLE)).toHaveAttribute('aria-current', 'true')
    expect(useSongPreviewStore.getState().track).toBe(urlOf(APPLE))

    fireEvent.click(cardOf(CHERRY))
    expect(cardOf(CHERRY)).toHaveAttribute('aria-current', 'true')
    expect(useSongPreviewStore.getState().track).toBe(urlOf(CHERRY))
  })

  it('asks for nothing more when focus is back on the card that is already selected', async () => {
    seed([APPLE, CHERRY])
    await renderSelector()
    const request = vi.spyOn(useSongPreviewStore.getState(), 'requestPreview')
    markDirectionalInput()
    act(() => cardOf(APPLE).focus())
    act(() => cardOf(APPLE).blur())
    act(() => cardOf(APPLE).focus())
    expect(request).not.toHaveBeenCalled()
  })

  it('selects a song that cannot be previewed too, as a click on it would (the panel shows it)', async () => {
    seed([APPLE, BANANA])
    const panel = await renderSelector()
    markDirectionalInput()
    act(() => cardOf(BANANA).focus())
    expect(cardOf(BANANA)).toHaveAttribute('aria-current', 'true')
    expect(within(panel).getByText('Song banana')).toBeInTheDocument()
  })
})

describe('Up and Down in the grid go to the card in the next row', () => {
  /** The cards in the order the grid lists them, as the DOM has them. */
  const cards = () => within(screen.getByTestId('song-selector-grid')).getAllByRole('button')

  it('moves to the card below, and the selection comes with it', async () => {
    const many = Array.from({ length: 12 }, (_, i) => song(`s${String(i).padStart(2, '0')}`))
    seed(many)
    await renderSelector()

    const all = cards()
    // How many cards there are in a row, from the DOM: the first card's twin in the row below is `columns` on.
    const columns = all[0].parentElement!.querySelectorAll('[data-song-path]').length
    expect(columns).toBeGreaterThan(0)
    expect(all.length).toBeGreaterThan(columns)

    act(() => all[0].focus())
    markDirectionalInput()
    // Inside act: the key press focuses the card, and the focus is what selects it.
    let moved = false
    act(() => {
      moved = moveFocus('down')
    })
    expect(moved).toBe(true)

    expect(document.activeElement).toBe(cards()[columns])
    expect(cards()[columns]).toHaveAttribute('aria-current', 'true')
    expect(useSongPreviewStore.getState().track).toBe(urlOf(many[columns]))

    act(() => {
      moved = moveFocus('up')
    })
    expect(moved).toBe(true)
    expect(document.activeElement).toBe(cards()[0])
    expect(cards()[0]).toHaveAttribute('aria-current', 'true')
  })

  it('does not leave the grid for the filters while there is a card below, however near the filters are', async () => {
    const many = Array.from({ length: 24 }, (_, i) => song(`t${String(i).padStart(2, '0')}`))
    seed(many)
    await renderSelector()
    const grid = screen.getByTestId('song-selector-grid')

    // Rows are walked until the focus leaves the grid; every step before the last row must stay inside it.
    const first = within(grid).getAllByRole('button')[0]
    act(() => first.focus())
    markDirectionalInput()
    let stepsInGrid = 0
    for (let i = 0; i < 8; i++) {
      let moved = false
      act(() => {
        moved = moveFocus('down')
      })
      if (!moved || !grid.contains(document.activeElement)) break
      stepsInGrid++
    }
    // 24 songs: more rows than a few presses reach, so it walked several rows and was still in the grid.
    expect(stepsInGrid).toBeGreaterThanOrEqual(3)
  }, 20_000)
})
