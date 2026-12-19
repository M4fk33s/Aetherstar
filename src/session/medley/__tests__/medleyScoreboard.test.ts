import { beforeEach, describe, expect, it } from 'vitest'
import {
  MEDLEY_SCOREBOARD_LIMIT,
  loadMedleyScoreboard,
  rankMedleyScores,
  recordMedleyScores,
  type MedleyScoreEntry,
} from '../medleyScoreboard'

function memoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const data = new Map<string, string>()
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => void data.set(key, value) }
}

function entry(name: string, score: number, playedAt = 1): MedleyScoreEntry {
  return { playerId: name.toLowerCase(), name, score, seconds: 30, songCount: 6, playedAt }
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

  it('keeps only the best scores', () => {
    const many = Array.from({ length: MEDLEY_SCOREBOARD_LIMIT + 5 }, (_, index) => entry(`P${index}`, index, index))
    const saved = recordMedleyScores(many, storage)
    expect(saved).toHaveLength(MEDLEY_SCOREBOARD_LIMIT)
    expect(saved[0].score).toBe(MEDLEY_SCOREBOARD_LIMIT + 4)
  })
})
