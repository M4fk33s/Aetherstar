import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { animate, motion, useMotionValue, useReducedMotion } from 'framer-motion'
import { micRimColor } from '../../design/tokens'
import { usePlayersStore } from '../../players/store'
import { useAppPreferencesStore } from '../../settings/appPreferencesStore'
import { useScoreStore } from '../state/useScoreStore'
import { GameplayHud } from './GameplayHud'
import { rankByScore } from './rankOrder'
import { rowLayout } from './rankStripLayout'
import { startRankCardWarmUp } from './rankWarmUp'

export interface ScoreEntry {
  playerId: string
  /** The *microphone* this singer is on, 1-based -- the same number their lane carries. */
  micNumber: number
}

interface ScoreColumnProps {
  /**
   * The singers, in the order ties fall back to -- the same order their lanes
   * are stacked in. The ranking itself is ordered by score, live.
   */
  entries: ScoreEntry[]
  /**
   * `column`: cards stacked down the right edge, highest on top (the default).
   * `row`: compact cards along the bottom of the screen, highest on the left.
   * Settings > Graphics > Live ranking; see stage/layout.ts for the grid each
   * one sits in.
   */
  orientation?: 'column' | 'row'
}

/** The gap between cards (Tailwind `gap-3`). */
const CARD_GAP_PX = 12
/** A card before it has been measured: 56px badge plus 2 x 16px padding (see GameplayHud). */
const FALLBACK_CARD_HEIGHT_PX = 88
/** The compact card before it has been measured: 40px badge plus 2 x 10px padding. */
const FALLBACK_COMPACT_CARD_HEIGHT_PX = 60
/** The strip's width before it has been measured (never seen in practice: measured before first paint). */
const FALLBACK_STRIP_WIDTH_PX = 1280
/** How long a card takes to slide to its new place. */
const RANK_MOVE_S = 0.5
/** The most an overtaking card can grow (slider at 100 %); the default 50 % is half of it. */
const RISER_MAX_GROWTH = 0.2
/** Eased out hard: the card is quick off the mark and settles gently, with no overshoot into its neighbour. */
const RANK_MOVE_EASE: [number, number, number, number] = [0.22, 1, 0.36, 1]

/**
 * The live standings: highest score first, re-ordered as the song goes on --
 * stacked down the right edge of the singer view, or (as a row of compact
 * cards) along the bottom of it.
 *
 * When the order changes, the singer who dropped slides back one place, and the
 * singer who overtook them grows slightly and slides forward over them -- on
 * top, not behind. Nothing else moves: a score ticking up that does not change
 * the order animates nothing at all.
 *
 * All of it is real state: scores and line verdicts come from useScoreStore
 * (already multi-player), the player's name and avatar from the roster, and
 * the mic number and colour from the caller's lane assignment. The
 * subscriptions live *here* rather than in the frame above them, so a score
 * change re-renders these cards only -- never the note lane, which must stay
 * off React's render path. Each card is memoised, so only the singer whose
 * score or line verdict changed re-renders.
 *
 * Every card is the same size, so the cards are positioned by transform at
 * `rank * (size + gap)` rather than left to flow: moving one is a transform
 * change on the compositor, not a layout, and nothing is measured per render.
 */
export const ScoreColumn = memo(function ScoreColumn({ entries, orientation = 'column' }: ScoreColumnProps) {
  const row = orientation === 'row'
  const scores = useScoreStore((state) => state.players)
  const lineRatings = useScoreStore((state) => state.lineRatingByPlayerId)
  const profiles = usePlayersStore((state) => state.players)
  const reduceMotion = useReducedMotion() ?? false

  const growth = useAppPreferencesStore((state) => state.rankCardGrowth)
  const peakScale = 1 + growth * RISER_MAX_GROWTH

  const containerRef = useRef<HTMLDivElement>(null)
  const [cardHeight, setCardHeight] = useState(row ? FALLBACK_COMPACT_CARD_HEIGHT_PX : FALLBACK_CARD_HEIGHT_PX)
  const [stripWidth, setStripWidth] = useState(FALLBACK_STRIP_WIDTH_PX)

  const ranked = useMemo(() => {
    const rows = entries.flatMap((entry) => {
      const playerScore = scores.find((player) => player.playerId === entry.playerId)
      return playerScore ? [{ entry, playerScore }] : []
    })
    return rankByScore(rows, (item) => item.playerScore.score).map(({ item }) => item)
  }, [entries, scores])

  // The cards are all one size; measure one and keep following it, so a larger
  // text size or a different locale re-spaces the stack. A row also follows its
  // own width, which is what the cards share out. Before first paint, so the
  // strip is never seen at its fallback size.
  useLayoutEffect(() => {
    const container = containerRef.current
    const card = container?.querySelector<HTMLElement>('[data-rank-card]')
    if (!container || !card) return
    const read = () => {
      const height = card.offsetHeight
      if (height > 0) setCardHeight((previous) => (previous === height ? previous : height))
      if (row) {
        const width = container.clientWidth
        if (width > 0) setStripWidth((previous) => (previous === width ? previous : width))
      }
    }
    read()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(read)
    observer.observe(card)
    if (row) observer.observe(container)
    return () => observer.disconnect()
  }, [ranked.length, row])

  const count = ranked.length
  const strip = row ? rowLayout(count, stripWidth, CARD_GAP_PX) : null

  // One place along the axis the cards are ranked on, and where the first one starts.
  const step = strip ? strip.cardWidth + CARD_GAP_PX : cardHeight + CARD_GAP_PX
  const offset = strip ? strip.offset : 0

  const containerStyle: CSSProperties = row
    ? { height: count > 0 ? cardHeight : 0 }
    : { height: count > 0 ? count * cardHeight + (count - 1) * CARD_GAP_PX : 0 }

  return (
    <div ref={containerRef} data-testid="score-column" data-orientation={orientation} className="relative w-full" style={containerStyle}>
      {ranked.map(({ entry, playerScore }, rank) => (
        <RankedSlot
          key={entry.playerId}
          rank={rank}
          step={step}
          offset={offset}
          axis={row ? 'x' : 'y'}
          width={strip?.cardWidth}
          reduceMotion={reduceMotion}
          peakScale={peakScale}
        >
          <GameplayHud
            playerScore={playerScore}
            playerProfile={profiles.find((player) => player.id === entry.playerId)}
            // Only the singer whose line just ended sees its verdict.
            lineRating={lineRatings[entry.playerId] ?? null}
            slotNumber={entry.micNumber}
            accentColor={micRimColor(entry.micNumber - 1)}
            compact={row}
          />
        </RankedSlot>
      ))}
    </div>
  )
})

interface RankedSlotProps {
  /** 0 = leading. */
  rank: number
  /** Card size plus the gap: how far one place is. */
  step: number
  /** Where place 0 starts along the axis (a centred row starts part-way in). */
  offset: number
  /** `y` for a column, `x` for a row. */
  axis: 'x' | 'y'
  /** A row's cards share its width and so have one; a column's fill theirs. */
  width?: number
  reduceMotion: boolean
  /** The size an overtaking card reaches half-way; 1 means it does not grow. */
  peakScale: number
  children: ReactNode
}

/**
 * One card's place in the standings, and the movement between places.
 *
 * The position, the lift and the growth are MotionValues, driven from an
 * effect: a rank change animates them without re-rendering anything, and the
 * rest of the song costs this component nothing.
 */
function RankedSlot({ rank, step, offset, axis, width, reduceMotion, peakScale, children }: RankedSlotProps) {
  const position = useMotionValue(offset + rank * step)
  const scale = useMotionValue(1)
  const lift = useMotionValue(0)
  const previous = useRef({ rank, step, offset })
  /** True once the standings have actually moved this card, which ends any warm-up. */
  const overtaken = useRef(false)
  const reduceMotionRef = useRef(reduceMotion)
  reduceMotionRef.current = reduceMotion
  // A ref, so changing the setting never restarts a move that is under way.
  const peakScaleRef = useRef(peakScale)
  peakScaleRef.current = peakScale

  // Warm-up (see rankWarmUp.ts). Runs under reduced motion too: a card there
  // snaps rather than glides, but is repainted at its new place all the same.
  useEffect(
    () =>
      startRankCardWarmUp({
        position,
        scale,
        home: () => previous.current.offset + previous.current.rank * previous.current.step,
        isOvertaken: () => overtaken.current,
        grows: () => !reduceMotionRef.current && peakScaleRef.current > 1,
      }),
    [position, scale],
  )

  useEffect(() => {
    const before = previous.current
    previous.current = { rank, step, offset }
    const target = offset + rank * step
    if (before.rank !== rank) overtaken.current = true

    // Moved by the layout rather than by the standings (the cards were
    // re-measured), or the player asked for no motion: go straight there.
    if (before.step !== step || before.offset !== offset || reduceMotion) {
      position.stop()
      scale.stop()
      position.set(target)
      scale.set(1)
      lift.set(0)
      return
    }
    if (before.rank === rank) return

    const rose = rank < before.rank
    // The one who overtook passes *over* the one who dropped.
    lift.set(rose ? 2 : 0)
    const move = animate(position, target, { duration: RANK_MOVE_S, ease: RANK_MOVE_EASE })
    const grow = rose
      ? animate(scale, [scale.get(), peakScaleRef.current, 1], { duration: RANK_MOVE_S, ease: 'easeInOut' })
      : null
    // Back down once it has landed -- unless a newer change took over first,
    // in which case the lift now belongs to that one.
    let interrupted = false
    void move.then(() => {
      if (!interrupted) lift.set(0)
    })

    // A newer change interrupts this one mid-flight: stop, and the next
    // effect carries on from wherever the card has got to.
    return () => {
      interrupted = true
      move.stop()
      grow?.stop()
    }
  }, [rank, step, offset, reduceMotion, position, scale, lift])

  const column = axis === 'y'
  return (
    <motion.div
      data-testid="score-slot"
      data-rank={rank}
      className={column ? 'absolute inset-x-0 top-0' : 'absolute left-0 top-0'}
      style={column ? { y: position, zIndex: lift } : { x: position, zIndex: lift, width }}
    >
      {/* A column's card grows towards the screen's inside, so a lifted card never pushes past the
          right edge; a row's grows upwards from the bottom edge, for the same reason. */}
      <motion.div data-rank-card style={column ? { scale, originX: 1 } : { scale, originX: 0.5, originY: 1 }}>
        {children}
      </motion.div>
    </motion.div>
  )
}
