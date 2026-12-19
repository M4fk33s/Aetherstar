import { describe, expect, it } from 'vitest'
import type { LibrarySong } from '../../../library/types'
import type { MedleyPlan } from '../../types'
import { buildMedleyResult } from '../medleyResult'

function song(title: string): LibrarySong {
  return {
    path: `/lib/${title}`,
    artist: 'Artist',
    title,
    durationMs: 1,
    thumbnailPath: null,
    mp3Path: null,
    videoPath: null,
    bpm: 1,
    gap: 0,
    hasVideo: false,
    hasCover: false,
    isDuet: false,
    isPlayable: true,
    addedAt: 0,
  }
}

const PLAN: MedleyPlan = { songs: [song('A'), song('B'), song('C')], seconds: 30, seed: 1 }
const names: Record<string, string> = { p1: 'Alex', p2: 'Sam' }
const nameOf = (id: string) => names[id] ?? id

describe('buildMedleyResult', () => {
  it('ranks singers by the mean of their songs, out of 10,000', () => {
    const result = buildMedleyResult(PLAN, ['p1', 'p2'], nameOf, [
      { p1: 10000, p2: 5000 },
      { p1: 8000, p2: 9000 },
      { p1: 6000, p2: 7000 },
    ])
    expect(result.players.map((p) => [p.name, p.total])).toEqual([
      ['Alex', 8000],
      ['Sam', 7000],
    ])
    expect(result.songs.map((s) => s.title)).toEqual(['A', 'B', 'C'])
    expect(result.players[0].songScores).toEqual([10000, 8000, 6000])
  })

  it('leaves a song that never played out of everyone\'s mean, rather than scoring it zero', () => {
    const result = buildMedleyResult(PLAN, ['p1'], nameOf, [{ p1: 10000 }, null, { p1: 10000 }])
    expect(result.players[0].total).toBe(10000)
    expect(result.players[0].songScores).toEqual([10000, null, 10000])
  })

  it('counts a singer with no score on a song that did play as zero on it', () => {
    const result = buildMedleyResult(PLAN, ['p1', 'p2'], nameOf, [{ p1: 10000 }, { p1: 10000 }, { p1: 10000 }])
    expect(result.players.find((p) => p.playerId === 'p2')!.total).toBe(0)
  })
})
