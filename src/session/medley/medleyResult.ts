// What a finished medley made of its songs' scores. Pure, so it can be tested.
import type { MedleyResult, MedleyPlan } from '../types'
import { medleyScore } from './medleyPlan'

/**
 * `songScores[i]` is each singer's score on song `i` (out of 10,000, as the lane
 * scored the stretch that was sung), or null when that song never played --
 * which then counts for nobody rather than as a zero.
 */
export function buildMedleyResult(
  plan: MedleyPlan,
  playerIds: readonly string[],
  nameOf: (playerId: string) => string,
  songScores: readonly (Record<string, number> | null | undefined)[],
): MedleyResult {
  const players = playerIds.map((playerId) => {
    const perSong = plan.songs.map((_, index) => {
      const scores = songScores[index]
      return scores ? (scores[playerId] ?? 0) : null
    })
    const played = perSong.filter((score): score is number => score !== null)
    return { playerId, name: nameOf(playerId), total: medleyScore(played), songScores: perSong }
  })
  players.sort((a, b) => b.total - a.total)
  return {
    seconds: plan.seconds,
    songs: plan.songs.map((song) => ({ title: song.title, artist: song.artist })),
    players,
  }
}
