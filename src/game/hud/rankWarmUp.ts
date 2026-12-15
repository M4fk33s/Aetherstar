import type { MotionValue } from 'framer-motion'

/**
 * The warm-up of a score card's movement.
 *
 * The first time a card moves, scales or is repainted at a new place the
 * browser has to build its layer and rasterise the card (a rounded, clipped,
 * translucent surface over playing video). That used to happen on the frame of
 * the first overtake. So each card is nudged once, shortly after the song
 * starts, by an amount nobody can see (half a pixel, a 0.2 % growth), and put
 * back exactly.
 *
 * Cards start 90 ms apart so eight singers do not make one big frame.
 */
export const RANK_WARM_UP_DELAY_MS = 1200
export const RANK_WARM_UP_CARD_STAGGER_MS = 90
export const RANK_WARM_UP_HOLD_MS = 150
export const RANK_WARM_UP_CARDS = 8
export const RANK_WARM_UP_NUDGE_PX = 0.5
export const RANK_WARM_UP_SCALE = 1.002

let cardCounter = 0

interface RankCardWarmUp {
  position: MotionValue<number>
  scale: MotionValue<number>
  /** Where the card belongs right now along its axis, read when it is put back. */
  home: () => number
  /** True once the standings have moved this card: the warm-up then leaves it alone. */
  isOvertaken: () => boolean
  /** Whether this player sees cards grow. Reduced motion does not, so only the nudge is warmed. */
  grows: () => boolean
}

/** Schedules the warm-up for one card. Returns the cancel to call on unmount. */
export function startRankCardWarmUp({ position, scale, home, isOvertaken, grows }: RankCardWarmUp): () => void {
  const card = cardCounter % RANK_WARM_UP_CARDS
  cardCounter += 1
  let release: ReturnType<typeof setTimeout> | null = null

  const start = setTimeout(
    () => {
      if (isOvertaken()) return
      position.set(home() + RANK_WARM_UP_NUDGE_PX)
      if (grows()) scale.set(RANK_WARM_UP_SCALE)
      release = setTimeout(() => {
        // A real move now owns the card: leave it exactly where it put it.
        if (isOvertaken()) return
        position.set(home())
        scale.set(1)
      }, RANK_WARM_UP_HOLD_MS)
    },
    RANK_WARM_UP_DELAY_MS + card * RANK_WARM_UP_CARD_STAGGER_MS,
  )

  return () => {
    clearTimeout(start)
    if (release !== null) clearTimeout(release)
  }
}
