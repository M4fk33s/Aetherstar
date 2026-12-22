import { create } from 'zustand'
import type { PlayerScore, ScoreState } from '../../contracts/types'
import { EMPTY_LINE_TALLY, type JudgedHit, type LineRatingEvent, type LineTally, type NoteWithId } from '../types'
import { perfMark } from '../../perf/perfMarks'

/**
 * A medley's standing between its songs. While one is set, `PlayerScore.score`
 * is the medley score so far: the songs already sung plus the one being sung,
 * over the number of songs -- so after the last song it is the final score.
 */
export interface MedleyCarry {
  /** Each singer's points on the songs already sung (each song out of 10,000). */
  sumByPlayerId: Record<string, number>
  /** How many songs the medley score is the mean of. */
  songCount: number
}

function medleyShown(carry: MedleyCarry, playerId: string, exact: number): number {
  const song = Math.min(10_000, Math.max(0, Math.round(exact)))
  return Math.round(((carry.sumByPlayerId[playerId] ?? 0) + song) / Math.max(1, carry.songCount))
}

// The live score store, in the shape of src/contracts/mocks/stores.ts's mock.
interface ScoreStoreState extends ScoreState {
  /**
   * Each singer's exact (unrounded) running total. `PlayerScore.score` is this
   * rounded; keeping the exact sum is what lets a perfect run land on exactly
   * 10,000 instead of drifting a few points from per-note rounding.
   */
  exactScoreByPlayerId: Record<string, number>
  /** Set for the length of a medley, null in every other mode. Survives `reset`. */
  medleyCarry: MedleyCarry | null
  /** Bank the songs sung so far (and start the next one's count at 0), or end with null. */
  setMedleyCarry: (carry: MedleyCarry | null) => void
  /** The newest line verdict of each singer -- what the HUD pops. */
  lineRatingByPlayerId: Record<string, LineRatingEvent>
  /** The newest line verdict of anyone, for consumers that want one stream. */
  latestLineRating: LineRatingEvent | null
  /**
   * Every announced verdict each singer has earned this song, counted as they
   * land -- the HUD only needs the newest, but results summarise the lot.
   */
  lineTallyByPlayerId: Record<string, LineTally>
  /** Shorthand for `applyHits([{ event, note }])`. */
  applyHit: (event: JudgedHit, note: NoteWithId) => void
  /**
   * Apply a frame's judged notes and completed lines as ONE store write.
   *
   * Points come from each event's `points` (computed by the lane against its
   * own part's scoring plan) and each line's `bonusPoints`; an event without
   * `points` scores nothing. There is no combo.
   */
  applyHits: (hits: { event: JudgedHit; note?: NoteWithId }[], lineRatings?: LineRatingEvent[]) => void
  reset: (seed: ScoreState) => void
}

const EMPTY_SCORE_STATE: ScoreState = { players: [], combo: 0, rank: [] }

function rerank(players: PlayerScore[]): PlayerScore[] {
  const ranked = [...players].sort((a, b) => b.score - a.score)
  const rankByPlayerId = new Map(ranked.map((player, index) => [player.playerId, index + 1]))
  // Unchanged players keep their object identity, so a memoised score card
  // for a singer whose score and rank did not move does not re-render.
  return players.map((player) => {
    const rank = rankByPlayerId.get(player.playerId) ?? player.rank
    return rank === player.rank ? player : { ...player, rank }
  })
}

export const useScoreStore = create<ScoreStoreState>((set, get) => ({
  ...EMPTY_SCORE_STATE,
  exactScoreByPlayerId: {},
  lineRatingByPlayerId: {},
  latestLineRating: null,
  lineTallyByPlayerId: {},
  medleyCarry: null,

  setMedleyCarry: (carry) => {
    if (!carry) {
      set({ medleyCarry: null })
      return
    }
    const players = rerank(get().players.map((player) => ({ ...player, score: medleyShown(carry, player.playerId, 0) })))
    set({
      medleyCarry: carry,
      exactScoreByPlayerId: {},
      players,
      rank: [...players].sort((a, b) => a.rank - b.rank).map((p) => p.playerId),
    })
  },

  applyHit: (event, note) => get().applyHits([{ event, note }]),

  applyHits: (hits, lineRatings = []) => {
    if (hits.length === 0 && lineRatings.length === 0) return

    const state = get()
    const gained = new Map<string, number>()
    const add = (playerId: string, points: number | undefined) => {
      if (!(typeof points === 'number' && Number.isFinite(points) && points > 0)) return
      gained.set(playerId, (gained.get(playerId) ?? 0) + points)
    }
    for (const { event } of hits) add(event.playerId, event.points)
    for (const line of lineRatings) add(line.playerId, line.bonusPoints)

    let exactScoreByPlayerId = state.exactScoreByPlayerId
    let players = state.players
    if (gained.size > 0) {
      exactScoreByPlayerId = { ...exactScoreByPlayerId }
      players = players.map((player) => {
        const delta = gained.get(player.playerId)
        if (delta === undefined) return player
        // Seeded from the published score the first time, so a store reset to
        // a non-zero seed (a resumed session, a test) keeps counting from it.
        const carry = state.medleyCarry
        const exact = (exactScoreByPlayerId[player.playerId] ?? (carry ? 0 : player.score)) + delta
        exactScoreByPlayerId[player.playerId] = exact
        const score = carry ? medleyShown(carry, player.playerId, exact) : Math.round(exact)
        return { ...player, score, combo: 0 }
      })
    }

    let lineRatingByPlayerId = state.lineRatingByPlayerId
    let latestLineRating = state.latestLineRating
    let lineTallyByPlayerId = state.lineTallyByPlayerId
    if (lineRatings.length > 0) {
      lineRatingByPlayerId = { ...lineRatingByPlayerId }
      lineTallyByPlayerId = { ...lineTallyByPlayerId }
      for (const line of lineRatings) {
        perfMark(`line-rating:${line.rating}`)
        lineRatingByPlayerId[line.playerId] = line
        if (line.rating === 'poor') continue
        const tally = lineTallyByPlayerId[line.playerId] ?? EMPTY_LINE_TALLY
        lineTallyByPlayerId[line.playerId] = { ...tally, [line.rating]: tally[line.rating] + 1 }
      }
      latestLineRating = lineRatings[lineRatings.length - 1]
    }

    const reranked = gained.size > 0 ? rerank(players) : players
    const rank = gained.size > 0 ? [...reranked].sort((a, b) => a.rank - b.rank).map((p) => p.playerId) : state.rank

    set({
      players: reranked,
      rank,
      combo: 0,
      exactScoreByPlayerId,
      lineRatingByPlayerId,
      latestLineRating,
      lineTallyByPlayerId,
    })
  },

  reset: (seed) => {
    const carry = get().medleyCarry
    // A medley's next song (or a restarted one) starts from what was already banked.
    const players = carry
      ? rerank(seed.players.map((player) => ({ ...player, score: medleyShown(carry, player.playerId, 0) })))
      : seed.players
    set({
      ...seed,
      players,
      rank: carry ? [...players].sort((a, b) => a.rank - b.rank).map((p) => p.playerId) : seed.rank,
      combo: 0,
      exactScoreByPlayerId: {},
      lineRatingByPlayerId: {},
      latestLineRating: null,
      lineTallyByPlayerId: {},
    })
  },
}))
