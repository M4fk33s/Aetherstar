import { describe, expect, it, beforeEach, vi } from 'vitest'
import { render, act } from '@testing-library/react'
import App from '../App'
import { useSceneStore } from '../scenes/sceneStore'
import { createWebAudioManager } from '../audio/webAudioManager'
import { menuSongUrl } from '../audio/menuTrack'
import { useSongPreviewStore, PREVIEW_LAUNCH_FADE_MS } from '../audio/songPreviewStore'
import { useSessionStore } from '../session/sessionStore'
import { useAppPreferencesStore } from '../settings/appPreferencesStore'
import { useLibraryStore } from '../library/useLibraryStore'
import { resetMenuMusicForTests } from '../audio/menuMusic'
import type { AudioManager } from '../audio/audioManagerContract'

vi.mock('../audio/webAudioManager')

const engine = {
  play: vi.fn(),
  duckTo: vi.fn(),
  restore: vi.fn(),
  crossfadeTo: vi.fn(),
  stop: vi.fn(),
  transfer: vi.fn<NonNullable<AudioManager['transfer']>>(() => null),
}

function resetShell() {
  useSceneStore.setState({ current: 'home' })
  useSongPreviewStore.setState({ track: null, previewStartSec: null, loop: true, endedTrack: null })
  useLibraryStore.setState({ searchBase: null, filters: {} })
  resetMenuMusicForTests()
  delete window.api
  vi.mocked(createWebAudioManager).mockClear()
  Object.values(engine).forEach((fn) => fn.mockClear())
  engine.transfer.mockImplementation(() => null)
  vi.mocked(createWebAudioManager).mockReturnValue(engine)
}

// A medley skips the song list, so no preview has stopped the menu music by the time its start screen
// opens. Leaving a medley and starting it again at once used to leave the music playing under the 3-2-1.
describe('App -- the menu music at the start of a medley', () => {
  beforeEach(() => {
    resetShell()
    useAppPreferencesStore.setState({ menuMusicMode: 'builtin' })
  })

  it('fades the menu music out for the start screen when the player screen had started it', () => {
    useSessionStore.setState({ mode: 'medley' } as never)
    act(() => {
      render(<App />)
    })
    // Back at the medley's player screen after leaving a medley: no preview, so the music is playing.
    act(() => useSceneStore.setState({ current: 'session-assign' }))
    expect(engine.play.mock.calls.some((call) => call[0] === menuSongUrl && call[1] === 'music')).toBe(true)
    engine.duckTo.mockClear()

    act(() => useSceneStore.setState({ current: 'session-starting' }))

    expect(engine.duckTo).toHaveBeenCalledWith(0, PREVIEW_LAUNCH_FADE_MS, 'music')
  })

  it('brings the music back at the next menu screen, once the medley is left', () => {
    useSessionStore.setState({ mode: 'medley' } as never)
    act(() => {
      render(<App />)
    })
    act(() => useSceneStore.setState({ current: 'session-assign' }))
    act(() => useSceneStore.setState({ current: 'session-starting' }))
    act(() => useSceneStore.setState({ current: 'session-play' }))
    engine.restore.mockClear()

    act(() => useSceneStore.setState({ current: 'session-assign' }))

    expect(engine.restore).toHaveBeenCalledWith(expect.any(Number), 'music')
  })

  it('leaves every other mode as it was: the start screen holds the music as it found it', () => {
    useSessionStore.setState({ mode: 'classic' } as never)
    act(() => {
      render(<App />)
    })
    act(() => useSceneStore.setState({ current: 'session-assign' }))
    engine.duckTo.mockClear()
    engine.stop.mockClear()

    act(() => useSceneStore.setState({ current: 'session-starting' }))

    expect(engine.duckTo).not.toHaveBeenCalled()
    expect(engine.stop).not.toHaveBeenCalledWith(expect.anything(), 'music')
  })
})
