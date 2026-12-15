import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { motionValue } from 'framer-motion'
import type { LineRatingEvent } from '../../types'
import { LineRatingPop } from '../LineRatingPop'
import { RANK_WARM_UP_NUDGE_PX, RANK_WARM_UP_SCALE, startRankCardWarmUp } from '../rankWarmUp'

const mocks = vi.hoisted(() => ({ reducedMotion: false }))

vi.mock('framer-motion', async (importOriginal) => {
  const actual = await importOriginal<typeof import('framer-motion')>()
  return { ...actual, useReducedMotion: () => mocks.reducedMotion }
})

/** Which card of the strip this is (and so when its warm-up is due) depends on how many mounted before it. */
function advanceUntil(done: () => boolean, limitMs = 4_000) {
  for (let elapsed = 0; elapsed < limitMs && !done(); elapsed += 20) {
    act(() => {
      vi.advanceTimersByTime(20)
    })
  }
}

describe('hud warm-up', () => {
  beforeEach(() => {
    mocks.reducedMotion = false
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  describe('LineRatingPop', () => {
    it('paints all four verdicts once, invisibly and out of flow, then removes them', () => {
      render(<LineRatingPop rating={null} />)
      expect(screen.queryByTestId('line-rating-warm')).toBeNull()

      advanceUntil(() => screen.queryByTestId('line-rating-warm') !== null)
      const warm = screen.getByTestId('line-rating-warm')
      expect(warm).toHaveAttribute('aria-hidden', 'true')
      expect(warm.style.opacity).toBe('0.01')
      expect(warm.children).toHaveLength(4)
      // It is not a verdict: nothing announces it and nothing mistakes it for one.
      expect(screen.queryByTestId('line-rating-pop')).toBeNull()

      act(() => {
        vi.advanceTimersByTime(1_000)
      })
      expect(screen.queryByTestId('line-rating-warm')).toBeNull()
    })

    it('behaves the same under reduced motion', () => {
      mocks.reducedMotion = true
      render(<LineRatingPop rating={null} />)
      advanceUntil(() => screen.queryByTestId('line-rating-warm') !== null)
      expect(screen.getByTestId('line-rating-warm')).toBeInTheDocument()
    })

    it('stays out of the way of a real verdict that arrived first', () => {
      const rating: LineRatingEvent = { playerId: 'p1', lineIndex: 0, rating: 'great', label: 'Great!', fraction: 0.9, bonusPoints: 0, t: 1 }
      render(<LineRatingPop rating={rating} />)
      act(() => {
        vi.advanceTimersByTime(1_500)
      })
      expect(screen.queryByTestId('line-rating-warm')).toBeNull()
      expect(screen.getByTestId('line-rating-pop')).toHaveAttribute('data-rating', 'great')
    })
  })

  describe('rank card warm-up', () => {
    function setup(overrides: Partial<Parameters<typeof startRankCardWarmUp>[0]> = {}) {
      const position = motionValue(100)
      const scale = motionValue(1)
      const cancel = startRankCardWarmUp({
        position,
        scale,
        home: () => 100,
        isOvertaken: () => false,
        grows: () => true,
        ...overrides,
      })
      return { position, scale, cancel }
    }

    /** The card index (and so the start time) depends on how many were scheduled before it. */
    function advanceUntilNudged(position: { get(): number }) {
      advanceUntil(() => position.get() !== 100)
    }

    it('nudges a card by an unseeable amount once and puts it back exactly', () => {
      const { position, scale } = setup()
      expect(position.get()).toBe(100)

      advanceUntilNudged(position)
      expect(position.get()).toBe(100 + RANK_WARM_UP_NUDGE_PX)
      expect(scale.get()).toBe(RANK_WARM_UP_SCALE)

      act(() => {
        vi.advanceTimersByTime(1_000)
      })
      expect(position.get()).toBe(100)
      expect(scale.get()).toBe(1)
    })

    it('leaves out the growth for a player with reduced motion, but still repaints the card', () => {
      const { position, scale } = setup({ grows: () => false })
      advanceUntilNudged(position)
      expect(position.get()).not.toBe(100)
      expect(scale.get()).toBe(1)
    })

    it('puts the card back where the layout has since moved it', () => {
      let home = 100
      const { position } = setup({ home: () => home })
      advanceUntilNudged(position)
      home = 160
      act(() => {
        vi.advanceTimersByTime(1_000)
      })
      expect(position.get()).toBe(160)
    })

    it('does nothing to a card the standings moved first, and does not undo a move in progress', () => {
      let overtaken = true
      const early = setup({ isOvertaken: () => overtaken })
      act(() => {
        vi.advanceTimersByTime(3_000)
      })
      expect(early.position.get()).toBe(100)

      // Overtaken between the nudge and the put-back: the move owns the card now.
      overtaken = false
      const late = setup({ isOvertaken: () => overtaken })
      advanceUntilNudged(late.position)
      overtaken = true
      late.position.set(130)
      act(() => {
        vi.advanceTimersByTime(1_000)
      })
      expect(late.position.get()).toBe(130)
    })

    it('can be cancelled before it fires', () => {
      const { position, cancel } = setup()
      cancel()
      act(() => {
        vi.advanceTimersByTime(3_000)
      })
      expect(position.get()).toBe(100)
    })
  })
})
