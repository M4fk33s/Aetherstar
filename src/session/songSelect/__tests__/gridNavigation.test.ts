import { describe, expect, it } from 'vitest'
import type { LibrarySong } from '../../../library/types'
import { buildGridRows, groupByArtist } from '../groupByArtist'
import { locateSong, verticalTarget } from '../gridNavigation'

function song(id: number, artist = `Artist ${Math.floor(id / 5)}`): LibrarySong {
  return {
    path: `/lib/${id}`,
    artist,
    title: `Song ${id}`,
    durationMs: 1,
    thumbnailPath: null,
    mp3Path: 'a.mp3',
    videoPath: null,
    bpm: 1,
    gap: 0,
    hasVideo: false,
    hasCover: false,
    isDuet: false,
    isPlayable: true,
    addedAt: 1,
  } as LibrarySong
}

const songs = Array.from({ length: 14 }, (_, i) => song(i))
/** 4 to a row, flat: rows [0-3] [4-7] [8-11] [12-13]. */
const flat = buildGridRows(songs, 4, null).rows
/** 4 to a row, grouped: Artist 0 holds songs 0-4, Artist 1 holds 5-9, Artist 2 holds 10-13. */
const grouped = buildGridRows(songs, 4, groupByArtist(songs)).rows
const path = (id: number) => `/lib/${id}`

describe('locateSong', () => {
  it('finds the row and column of a card, and nothing for a card that is not there', () => {
    expect(locateSong(flat, path(6))).toEqual({ rowIndex: 1, column: 2 })
    expect(locateSong(flat, path(13))).toEqual({ rowIndex: 3, column: 1 })
    expect(locateSong(flat, '/lib/nope')).toBeNull()
  })

  it('counts a heading as a row, so the indexes are the list\'s own', () => {
    expect(grouped[0].kind).toBe('header')
    expect(locateSong(grouped, path(0))).toEqual({ rowIndex: 1, column: 0 })
  })
})

describe('verticalTarget, flat', () => {
  it('goes to the card straight below and straight above', () => {
    expect(verticalTarget(flat, path(5), 'down')?.song.path).toBe(path(9))
    expect(verticalTarget(flat, path(9), 'up')?.song.path).toBe(path(5))
  })

  it('reports the row to scroll to, and the column it steered by', () => {
    expect(verticalTarget(flat, path(5), 'down')).toMatchObject({ rowIndex: 2, scrollRowIndex: 2, column: 1 })
  })

  it('lands on the last card of a row that is shorter than the column asked for', () => {
    // Song 11 is column 3; the last row only has columns 0 and 1.
    expect(verticalTarget(flat, path(11), 'down')?.song.path).toBe(path(13))
    expect(verticalTarget(flat, path(11), 'down')?.column).toBe(3)
  })

  it('keeps steering by the original column, so Down and then Up come back to where it started', () => {
    const down = verticalTarget(flat, path(11), 'down')!
    expect(down.song.path).toBe(path(13))
    // From the short row, steering by the remembered column 3 and not by the card's own column 1.
    const back = verticalTarget(flat, down.song.path, 'up', down.column)!
    expect(back.song.path).toBe(path(11))
    // Without the remembered column it would have gone to column 1.
    expect(verticalTarget(flat, down.song.path, 'up')?.song.path).toBe(path(9))
  })

  it('has no card beyond the last row or above the first: the press belongs to the screen then', () => {
    expect(verticalTarget(flat, path(13), 'down')).toBeNull()
    expect(verticalTarget(flat, path(12), 'down')).toBeNull()
    expect(verticalTarget(flat, path(2), 'up')).toBeNull()
  })

  it('knows nothing of a card that is not in the grid, or of an empty grid', () => {
    expect(verticalTarget(flat, '/lib/nope', 'down')).toBeNull()
    expect(verticalTarget([], path(0), 'down')).toBeNull()
  })
})

describe('verticalTarget, grouped by artist', () => {
  it('steps over the heading between two groups, in the same column', () => {
    // Artist 0 is [0-3] [4]; then a heading; Artist 1 is [5-8] [9].
    expect(verticalTarget(grouped, path(4), 'down')?.song.path).toBe(path(5))
    expect(verticalTarget(grouped, path(5), 'up')?.song.path).toBe(path(4))
  })

  it('scrolls to the heading when going up into the first row of a group, and not otherwise', () => {
    const up = verticalTarget(grouped, path(9), 'up')!
    expect(up.song.path).toBe(path(5))
    const rowOfFirstCards = locateSong(grouped, path(5))!.rowIndex
    expect(up.rowIndex).toBe(rowOfFirstCards)
    expect(up.scrollRowIndex).toBe(rowOfFirstCards - 1)
    expect(grouped[up.scrollRowIndex].kind).toBe('header')

    const down = verticalTarget(grouped, path(4), 'down')!
    expect(down.scrollRowIndex).toBe(down.rowIndex)
    // Within a group there is no heading to bring along.
    const within = verticalTarget(grouped, path(1), 'down')!
    expect(within.scrollRowIndex).toBe(within.rowIndex)
  })

  it('has nothing above the first group\'s first row, whatever heading is there', () => {
    expect(verticalTarget(grouped, path(0), 'up')).toBeNull()
    expect(verticalTarget(grouped, path(3), 'up')).toBeNull()
  })

  it('walks the whole list top to bottom and back without ever missing a row', () => {
    let current = path(0)
    const visited = [current]
    for (let i = 0; i < 20; i++) {
      const next = verticalTarget(grouped, current, 'down')
      if (!next) break
      current = next.song.path
      visited.push(current)
    }
    // One card per row, 7 song rows in all: [0-3] [4] [5-8] [9] [10-13].. = 5 here.
    const songRows = grouped.filter((row) => row.kind === 'songs').length
    expect(visited).toHaveLength(songRows)
    for (let i = 0; i < 20; i++) {
      const back = verticalTarget(grouped, current, 'up')
      if (!back) break
      current = back.song.path
    }
    expect(current).toBe(visited[0])
  })
})
