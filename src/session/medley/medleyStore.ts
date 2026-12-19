// The medley's setup: what it is drawn from and how long each song is sung.
// Kept apart from the session store, which owns the night; this is only the
// form on the "Who's singing?" screen.
import { create } from 'zustand'
import * as libraryApi from '../../library/api'
import { fuzzyFilter } from '../../library/fuzzySearch'
import type { LibrarySong } from '../../library/types'
import { logCrash } from '../../diagnostics/log'
import { DEFAULT_MEDLEY_SECONDS, type MedleySeconds } from './medleyPlan'

/** The chosen languages that some playable song still has. */
export function languagesInLibrary(songs: readonly LibrarySong[], chosen: readonly string[]): string[] {
  const present = new Set<string>()
  for (const song of songs) if (song.isPlayable && song.language !== undefined) present.add(song.language)
  return chosen.filter((language) => present.has(language))
}

/**
 * The songs a medley can be made of: playable ones, narrowed by the text and by
 * the languages. No language chosen means every language; several chosen means
 * a song in any of them.
 */
export function filterMedleyPool(songs: readonly LibrarySong[], query: string, languages: readonly string[]): LibrarySong[] {
  let pool = songs.filter((song) => song.isPlayable)
  // A language the library no longer has a song in is not a filter any more.
  const chosen = languagesInLibrary(pool, languages)
  if (chosen.length > 0) pool = pool.filter((song) => song.language !== undefined && chosen.includes(song.language))
  const trimmed = query.trim()
  return trimmed ? fuzzyFilter(pool, trimmed) : pool
}

interface MedleyStoreState {
  /** The whole library, read once when the screen opens -- independent of the song list's own filters. */
  songs: LibrarySong[]
  loaded: boolean
  query: string
  /** The languages switched on. Empty: all of them. */
  languages: string[]
  seconds: MedleySeconds
  load: () => Promise<void>
  setQuery: (query: string) => void
  /** Switches one language on or off. */
  toggleLanguage: (language: string) => void
  /** Back to every language. */
  clearLanguages: () => void
  setSeconds: (seconds: MedleySeconds) => void
}

export const useMedleyStore = create<MedleyStoreState>((set) => ({
  songs: [],
  loaded: false,
  query: '',
  languages: [],
  seconds: DEFAULT_MEDLEY_SECONDS,

  load: async () => {
    try {
      const songs = await libraryApi.search({})
      // A language chosen earlier that the library no longer has any song in goes too.
      set((state) => ({ songs, loaded: true, languages: languagesInLibrary(songs, state.languages) }))
    } catch (error) {
      logCrash('medley:load-songs', error)
      set({ loaded: true })
    }
  },

  setQuery: (query) => set({ query }),
  toggleLanguage: (language) =>
    set((state) => ({
      languages: state.languages.includes(language)
        ? state.languages.filter((chosen) => chosen !== language)
        : [...state.languages, language],
    })),
  clearLanguages: () => set({ languages: [] }),
  setSeconds: (seconds) => set({ seconds }),
}))
