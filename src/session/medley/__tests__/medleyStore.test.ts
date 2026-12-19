import { describe, expect, it } from 'vitest'
import type { LibrarySong } from '../../../library/types'
import { filterMedleyPool, languagesInLibrary } from '../medleyStore'

function song(index: number, language: string | undefined, isPlayable = true): LibrarySong {
  return {
    path: `/library/${index}`,
    artist: `Artist ${index}`,
    title: `Title ${index}`,
    language,
    durationMs: 1,
    thumbnailPath: null,
    mp3Path: null,
    videoPath: null,
    bpm: 1,
    gap: 0,
    hasVideo: false,
    hasCover: false,
    isDuet: false,
    isPlayable,
    addedAt: index,
  } as LibrarySong
}

const SONGS = [song(1, 'English'), song(2, 'English'), song(3, 'German'), song(4, 'Dutch', false)]

describe('filterMedleyPool languages', () => {
  it('takes every playable song when no language is chosen', () => {
    expect(filterMedleyPool(SONGS, '', [])).toHaveLength(3)
  })

  it('takes songs in any chosen language', () => {
    expect(filterMedleyPool(SONGS, '', ['German'])).toHaveLength(1)
    expect(filterMedleyPool(SONGS, '', ['German', 'English'])).toHaveLength(3)
  })

  it('does not count a language whose only songs cannot be played', () => {
    expect(languagesInLibrary(SONGS, ['Dutch', 'German'])).toEqual(['German'])
  })

  it('ignores a chosen language no song has, rather than leaving nothing to draw from', () => {
    expect(filterMedleyPool(SONGS, '', ['French'])).toHaveLength(3)
    expect(filterMedleyPool(SONGS, '', ['French', 'German'])).toHaveLength(1)
  })
})
