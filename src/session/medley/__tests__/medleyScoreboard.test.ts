import { beforeEach, describe, expect, it } from 'vitest'
import {
  bestScoresPerPlayer,
  loadMedleyScoreboard,
  rankMedleyScores,
  recordMedleyScores,
  type MedleyScoreEntry,
} from '../medleyScoreboard'

function memoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const data = new Map<string, string>()
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => void data.set(key, value) }
}

const SONGS_FOR: Record<number, number> = { 20: 9, 30: 6, 40: 4 }

function entry(name: string, score: number, playedAt = 1, seconds = 30): MedleyScoreEntry {
  return { playerId: name.toLowerCase(), name, score, seconds, songCount: SONGS_FOR[seconds] ?? 6, playedAt }
}

describe('medley scoreboard', () => {
  let storage: ReturnType<typeof memoryStorage>
  beforeEach(() => {
    storage = memoryStorage()
  })

  it('starts empty, also when the stored text is not a ranking', () => {
    expect(loadMedleyScoreboard(storage)).toEqual([])
    storage.setItem('aetherstar.medley.scoreboard.v1', '{not json')
    expect(loadMedleyScoreboard(storage)).toEqual([])
    storage.setItem('aetherstar.medley.scoreboard.v1', JSON.stringify([{ nope: true }, entry('Alex', 100)]))
    expect(loadMedleyScoreboard(storage).map((e) => e.name)).toEqual(['Alex'])
  })

  it('ranks best first and keeps what it is given', () => {
    recordMedleyScores([entry('Alex', 7000, 1), entry('Sam', 9000, 2)], storage)
    recordMedleyScores([entry('Robin', 8000, 3)], storage)
    expect(loadMedleyScoreboard(storage).map((e) => e.name)).toEqual(['Sam', 'Robin', 'Alex'])
  })

  it('ranks an earlier score above a later one that equals it', () => {
    expect(rankMedleyScores([entry('Late', 5000, 9), entry('Early', 5000, 1)]).map((e) => e.name)).toEqual(['Early', 'Late'])
  })

  it('shows a singer once per kind of medley: their best', () => {
    recordMedleyScores([entry('Alex', 6000, 1, 30), entry('Alex', 9000, 2, 30), entry('Alex', 7000, 3, 30)], storage)
    recordMedleyScores([entry('Alex', 5000, 4, 20)], storage)
    const saved = loadMedleyScoreboard(storage)
    expect(saved.map((e) => [e.name, e.seconds, e.score])).toEqual([
      ['Alex', 30, 9000],
      ['Alex', 20, 5000],
    ])
  })

  it('puts a singer on the list at most three times, once for 9 x 20 s, 6 x 30 s and 4 x 40 s', () => {
    const all = [20, 30, 40].flatMap((seconds) => [entry('Sam', 100 * seconds, 1, seconds), entry('Sam', 50 * seconds, 2, seconds)])
    const ranking = bestScoresPerPlayer(all)
    expect(ranking).toHaveLength(3)
    expect(ranking.map((e) => e.songCount).sort()).toEqual([4, 6, 9])
  })

  it('does not let a better score of one singer push another off', () => {
    recordMedleyScores([entry('Alex', 9500, 1, 30), entry('Sam', 4000, 2, 30)], storage)
    recordMedleyScores([entry('Alex', 9900, 3, 30)], storage)
    expect(loadMedleyScoreboard(storage).map((e) => [e.name, e.score])).toEqual([
      ['Alex', 9900],
      ['Sam', 4000],
    ])
  })

  it('keeps the earlier of two equal bests', () => {
    recordMedleyScores([entry('Alex', 8000, 1, 30), entry('Alex', 8000, 5, 30)], storage)
    expect(loadMedleyScoreboard(storage)).toHaveLength(1)
    expect(loadMedleyScoreboard(storage)[0].playedAt).toBe(1)
  })

  it('tidies a ranking saved before this rule: every old score of a singer collapses to their best', () => {
    storage.setItem(
      'aetherstar.medley.scoreboard.v1',
      JSON.stringify([entry('Alex', 3000, 1, 30), entry('Alex', 8000, 2, 30), entry('Sam', 5000, 3, 30)]),
    )
    expect(loadMedleyScoreboard(storage).map((e) => [e.name, e.score])).toEqual([
      ['Alex', 8000],
      ['Sam', 5000],
    ])
  })
})
