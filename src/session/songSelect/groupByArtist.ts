// Pure helpers behind the song grid's "Group by artist" box.
import type { LibrarySong } from '../../library/types'

/** One artist's songs, under one heading. */
export interface ArtistGroup {
  /** The artist, normalised, so "Queen" and " queen " are one group. Empty for songs with no artist. */
  key: string
  /** The artist as the first of their songs spells it; empty when there is none (the grid says "Unknown artist"). */
  artist: string
  songs: LibrarySong[]
}

/** What two songs must share to be the same artist: case, accents' composition and stray spaces ignored. */
export function artistKey(song: Pick<LibrarySong, 'artist'>): string {
  return (song.artist ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase()
}

/**
 * Cluster `songs` by artist.
 *
 * Groups come in the order their first song appears, and songs keep their
 * order inside a group -- so whatever order the list was already in (the sort
 * chip, a search's relevance, a shuffle) still decides what comes first. With
 * the default artist sort that is simply alphabetical.
 */
export function groupByArtist(songs: readonly LibrarySong[]): ArtistGroup[] {
  const groups = new Map<string, ArtistGroup>()
  for (const song of songs) {
    const key = artistKey(song)
    const existing = groups.get(key)
    if (existing) existing.songs.push(song)
    else groups.set(key, { key, artist: (song.artist ?? '').trim(), songs: [song] })
  }
  return [...groups.values()]
}

/** The songs of `groups`, group after group: the order the grid shows them, and so what "the next song" means. */
export function flattenGroups(groups: readonly ArtistGroup[]): LibrarySong[] {
  return groups.flatMap((group) => group.songs)
}

/** One row of the virtualized grid: an artist heading, or a run of song cards. */
export type GridRow =
  | { kind: 'header'; key: string; artist: string; count: number }
  | { kind: 'songs'; songs: LibrarySong[] }

export interface GridRows {
  rows: GridRow[]
  /** The row each song's card is in, by path, so the grid can scroll to the selected one. */
  rowOfSong: Map<string, number>
}

/**
 * Cut the songs into the grid's rows: `columns` cards to a row. Grouped, every
 * artist starts on a new row under their own heading, and the last row of a
 * group is left short rather than filled from the next artist.
 */
export function buildGridRows(songs: readonly LibrarySong[], columns: number, groups: readonly ArtistGroup[] | null): GridRows {
  const perRow = Math.max(1, Math.floor(columns))
  const rows: GridRow[] = []
  const rowOfSong = new Map<string, number>()

  const addRuns = (run: readonly LibrarySong[]) => {
    for (let start = 0; start < run.length; start += perRow) {
      const slice = run.slice(start, start + perRow)
      for (const song of slice) rowOfSong.set(song.path, rows.length)
      rows.push({ kind: 'songs', songs: slice })
    }
  }

  if (!groups) {
    addRuns(songs)
  } else {
    for (const group of groups) {
      rows.push({ kind: 'header', key: group.key, artist: group.artist, count: group.songs.length })
      addRuns(group.songs)
    }
  }
  return { rows, rowOfSong }
}
