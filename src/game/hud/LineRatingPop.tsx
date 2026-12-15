import { useEffect, useRef, useState } from 'react'
import type { LineRatingEvent } from '../types'
import { useT } from '../../i18n'
import { lineRatingLabel } from '../scoring/lineRating'
import { LINE_RATING_COLOR, LINE_RATING_POP_MS } from './lineRatingStyle'

interface LineRatingPopProps {
  rating: LineRatingEvent | null
}

/**
 * The first verdict of a song is the first time its text, colour and the card's
 * re-layout are painted, and that used to land on the frame the first line
 * ended. So every card paints all four verdicts once, at 1% opacity and out of
 * flow, shortly after mount (cards start 90 ms apart so eight singers do not
 * make one big frame). Reduced motion changes nothing here: the verdict is
 * static text either way.
 */
const WARM_UP_DELAY_MS = 1000
const WARM_UP_CARD_STAGGER_MS = 90
const WARM_UP_HOLD_MS = 200
const WARM_UP_CARDS = 8
const WARM_UP_RATINGS = ['perfect', 'great', 'good', 'ok'] as const
let warmUpCardCounter = 0

/**
 * The party-karaoke-style verdict for the line just finished: "Perfect!", "Great!",
 * "Good", "OK" -- nothing for a poor line. Shown for LINE_RATING_POP_MS after
 * each new verdict; keyed on the event, so the same rating twice still re-pops.
 */
export function LineRatingPop({ rating }: LineRatingPopProps) {
  useT()
  const [expired, setExpired] = useState<LineRatingEvent | null>(null)
  const [warming, setWarming] = useState(false)
  const ratedRef = useRef(rating !== null)
  ratedRef.current = rating !== null

  useEffect(() => {
    const card = warmUpCardCounter % WARM_UP_CARDS
    warmUpCardCounter += 1
    let release: ReturnType<typeof setTimeout> | null = null
    const start = setTimeout(
      () => {
        // A real verdict is already up: everything this would paint has been painted.
        if (ratedRef.current) return
        setWarming(true)
        release = setTimeout(() => setWarming(false), WARM_UP_HOLD_MS)
      },
      WARM_UP_DELAY_MS + card * WARM_UP_CARD_STAGGER_MS,
    )
    return () => {
      clearTimeout(start)
      if (release !== null) clearTimeout(release)
    }
  }, [])

  useEffect(() => {
    if (!rating) return
    const timer = setTimeout(() => setExpired(rating), LINE_RATING_POP_MS)
    return () => clearTimeout(timer)
  }, [rating])

  // Translated at render time, so a language switch mid-song is honoured.
  const label = rating ? lineRatingLabel(rating.rating) : null
  const warmUp = warming ? (
    <div
      aria-hidden
      data-testid="line-rating-warm"
      className="pointer-events-none absolute whitespace-nowrap text-lg font-bold"
      style={{ opacity: 0.01 }}
    >
      {WARM_UP_RATINGS.map((name) => (
        <div key={name} style={{ color: LINE_RATING_COLOR[name] }}>
          {lineRatingLabel(name)}
        </div>
      ))}
    </div>
  ) : null
  if (!rating || !label || expired === rating) return warmUp

  return (
    <>
      {warmUp}
      <div
        key={`${rating.lineIndex}:${rating.t}`}
        data-testid="line-rating-pop"
        data-rating={rating.rating}
        role="status"
        className="whitespace-nowrap text-lg font-bold"
        style={{ color: LINE_RATING_COLOR[rating.rating] }}
      >
        {label}
      </div>
    </>
  )
}
