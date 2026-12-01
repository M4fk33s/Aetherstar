import { describe, expect, it } from 'vitest'
import { rankByScore } from '../rankOrder'

const SCORES: Record<string, number> = { a: 100, b: 300, c: 200 }
const scoreOf = (id: string) => SCORES[id]

describe('rankByScore', () => {
  it('puts the highest score first', () => {
    expect(rankByScore(['a', 'b', 'c'], scoreOf).map((row) => row.item)).toEqual(['b', 'c', 'a'])
  })

  it('carries each score along with its singer', () => {
    expect(rankByScore(['a', 'b'], scoreOf)).toEqual([
      { item: 'b', score: 300 },
      { item: 'a', score: 100 },
    ])
  })

  it('breaks a tie by the caller\'s order, so level singers never trade places', () => {
    const level = () => 0
    expect(rankByScore(['x', 'y', 'z'], level).map((row) => row.item)).toEqual(['x', 'y', 'z'])
    expect(rankByScore(['z', 'y', 'x'], level).map((row) => row.item)).toEqual(['z', 'y', 'x'])
  })

  it('lets a singer pass another only by scoring more', () => {
    // b (lane 2) draws level with a (lane 1): a stays on top ...
    expect(rankByScore(['a', 'b'], (id) => (id === 'a' ? 500 : 500)).map((row) => row.item)).toEqual(['a', 'b'])
    // ... and b only goes above it with one more point.
    expect(rankByScore(['a', 'b'], (id) => (id === 'a' ? 500 : 501)).map((row) => row.item)).toEqual(['b', 'a'])
  })

  it('drops a singer with no score entry', () => {
    expect(rankByScore(['a', 'ghost'], scoreOf).map((row) => row.item)).toEqual(['a'])
  })

  it('does not mutate the input', () => {
    const input = ['a', 'b', 'c']
    rankByScore(input, scoreOf)
    expect(input).toEqual(['a', 'b', 'c'])
  })

  it('handles an empty list', () => {
    expect(rankByScore([], scoreOf)).toEqual([])
  })
})
