import { describe, expect, it } from 'vitest'
import type { LibrarySong } from '../../../library/types'
import { artistKey, buildGridRows, flattenGroups, groupByArtist } from '../groupByArtist'

function song(artist: string, title: string): LibrarySong {
  return {
    path: `/songs/${artist}/${title}.txt`,
    artist,
    title,
    durationMs: 180_000,
    thumbnailPath: null,
    mp3Path: null,
    videoPath: null,
    bpm: 120,
    gap: 0,
    hasVideo: false,
    hasCover: false,
    isDuet: false,
    isPlayable: true,
  } as LibrarySong
}

const LIST = [
  song('ABBA', 'Waterloo'),
  song('ABBA', 'Mamma Mia'),
  song('Queen', 'Bohemian Rhapsody'),
  song('ABBA', 'Dancing Queen'),
  song('Queen', 'Radio Ga Ga'),
  song('Toto', 'Africa'),
]

describe('artistKey', () => {
  it('ignores case and stray spaces, so spellings of one artist are one group', () => {
    expect(artistKey({ artist: 'Queen' })).toBe(artistKey({ artist: '  queen ' }))
    expect(artistKey({ artist: 'Ed   Sheeran' })).toBe(artistKey({ artist: 'ed sheeran' }))
  })

  it('treats composed and decomposed accents as the same letters', () => {
    expect(artistKey({ artist: 'Beyonc\u00e9' })).toBe(artistKey({ artist: 'Beyonce\u0301' }))
  })

  it('has an empty key for a song with no artist', () => {
    expect(artistKey({ artist: '' })).toBe('')
    expect(artistKey({ artist: '   ' })).toBe('')
  })
})

describe('groupByArtist', () => {
  it('puts every song of an artist under one group, whatever came between them', () => {
    const groups = groupByArtist(LIST)
    expect(groups.map((group) => [group.artist, group.songs.length])).toEqual([
      ['ABBA', 3],
      ['Queen', 2],
      ['Toto', 1],
    ])
  })

  it('orders groups by where their first song appears, not alphabetically', () => {
    const groups = groupByArtist([song('Toto', 'Africa'), song('ABBA', 'Waterloo'), song('Toto', 'Rosanna')])
    expect(groups.map((group) => group.artist)).toEqual(['Toto', 'ABBA'])
  })

  it('keeps the incoming order inside a group', () => {
    const groups = groupByArtist(LIST)
    expect(groups[0].songs.map((s) => s.title)).toEqual(['Waterloo', 'Mamma Mia', 'Dancing Queen'])
  })

  it('names a group after its first song\'s spelling', () => {
    const groups = groupByArtist([song('queen', 'A'), song('Queen', 'B')])
    expect(groups).toHaveLength(1)
    expect(groups[0].artist).toBe('queen')
  })

  it('collects songs with no artist in one group with an empty name', () => {
    const groups = groupByArtist([song('', 'Untitled 1'), song('Toto', 'Africa'), song('  ', 'Untitled 2')])
    expect(groups.map((group) => [group.artist, group.songs.length])).toEqual([
      ['', 2],
      ['Toto', 1],
    ])
  })

  it('does not mutate the input', () => {
    const input = [...LIST]
    groupByArtist(input)
    expect(input).toEqual(LIST)
  })

  it('handles an empty list', () => {
    expect(groupByArtist([])).toEqual([])
  })
})

describe('flattenGroups', () => {
  it('lists the songs group after group: the order the grid shows', () => {
    expect(flattenGroups(groupByArtist(LIST)).map((s) => s.title)).toEqual([
      'Waterloo',
      'Mamma Mia',
      'Dancing Queen',
      'Bohemian Rhapsody',
      'Radio Ga Ga',
      'Africa',
    ])
  })

  it('keeps every song exactly once', () => {
    expect(flattenGroups(groupByArtist(LIST))).toHaveLength(LIST.length)
  })
})

describe('buildGridRows', () => {
  it('cuts a flat list into rows of `columns` cards, with no headings', () => {
    const { rows } = buildGridRows(LIST, 4, null)
    expect(rows.map((row) => row.kind)).toEqual(['songs', 'songs'])
    expect(rows.map((row) => (row.kind === 'songs' ? row.songs.length : 0))).toEqual([4, 2])
  })

  it('puts a heading before each artist and starts every artist on a new row', () => {
    const { rows } = buildGridRows(flattenGroups(groupByArtist(LIST)), 4, groupByArtist(LIST))
    expect(rows.map((row) => row.kind)).toEqual(['header', 'songs', 'header', 'songs', 'header', 'songs'])
    expect(rows[0]).toEqual({ kind: 'header', key: 'abba', artist: 'ABBA', count: 3 })
  })

  it('leaves the last row of a group short instead of filling it from the next artist', () => {
    const groups = groupByArtist(LIST)
    const { rows } = buildGridRows(flattenGroups(groups), 2, groups)
    // ABBA's three songs make a row of two and a row of one; Queen starts fresh under its own heading.
    expect(rows.map((row) => (row.kind === 'songs' ? row.songs.length : 'H'))).toEqual(['H', 2, 1, 'H', 2, 'H', 1])
  })

  it('wraps a group across as many rows as it needs', () => {
    const many = Array.from({ length: 11 }, (_, i) => song('Prolific', `Song ${i}`))
    const groups = groupByArtist(many)
    const { rows } = buildGridRows(many, 5, groups)
    expect(rows.map((row) => (row.kind === 'songs' ? row.songs.length : 'H'))).toEqual(['H', 5, 5, 1])
  })

  it('records the row of every song, counting headings, so the grid can scroll to it', () => {
    const groups = groupByArtist(LIST)
    const { rows, rowOfSong } = buildGridRows(flattenGroups(groups), 4, groups)
    for (const s of LIST) {
      const row = rows[rowOfSong.get(s.path)!]
      expect(row.kind === 'songs' && row.songs.includes(s)).toBe(true)
    }
    // ABBA's heading is row 0, its cards row 1, Queen's heading row 2, its cards row 3.
    expect(rowOfSong.get(LIST[0].path)).toBe(1)
    expect(rowOfSong.get(LIST[2].path)).toBe(3)
  })

  it('copes with zero columns and with no songs', () => {
    expect(buildGridRows([], 5, null).rows).toEqual([])
    expect(buildGridRows(LIST, 0, null).rows).toHaveLength(LIST.length)
  })
})
