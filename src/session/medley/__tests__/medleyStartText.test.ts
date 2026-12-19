import { describe, expect, it } from 'vitest'
import type { LibrarySong } from '../../../library/types'
import type { TFunction } from '../../../i18n'
import { medleyFilterSummary } from '../medleyStartText'

// The English strings, as languages/en.txt has them.
const STRINGS: Record<string, string> = {
  'medley.start.allSongs': 'All songs',
  'medley.start.length': '{count} songs x {seconds} s',
}
const t: TFunction = (key, params) =>
  (STRINGS[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => String(params?.[name] ?? ''))

const songs = Array.from({ length: 6 }, (_, index) => ({ path: `/s/${index}` }) as LibrarySong)

describe('medleyFilterSummary', () => {
  it('says all songs when nothing narrowed the library', () => {
    expect(medleyFilterSummary({ songs, seconds: 30 }, t)).toBe('All songs \u00b7 6 songs x 30 s')
    expect(medleyFilterSummary({ songs, seconds: 30, query: '', languages: [] }, t)).toBe('All songs \u00b7 6 songs x 30 s')
  })

  it('names the languages and the text filter', () => {
    expect(medleyFilterSummary({ songs, seconds: 30, query: 'love', languages: ['English', 'German'] }, t)).toBe(
      'English, German \u00b7 \u201clove\u201d \u00b7 6 songs x 30 s',
    )
  })

  it('names just the one that is set', () => {
    expect(medleyFilterSummary({ songs, seconds: 20, languages: ['Dutch'] }, t)).toBe('Dutch \u00b7 6 songs x 20 s')
    expect(medleyFilterSummary({ songs, seconds: 40, query: 'abba' }, t)).toBe('\u201cabba\u201d \u00b7 6 songs x 40 s')
  })
})
