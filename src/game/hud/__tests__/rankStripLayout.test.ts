import { describe, expect, it } from 'vitest'
import { ROW_CARD_MAX_PX, ROW_CARD_MIN_PX, rowLayout } from '../rankStripLayout'

describe('rowLayout', () => {
  it('shares the strip equally between the cards, gaps included', () => {
    // 1820 wide, eight cards, 12px gaps: (1820 - 7 * 12) / 8 = 217.
    const layout = rowLayout(8, 1820, 12)
    expect(layout.cardWidth).toBe(217)
    expect(layout.totalWidth).toBe(8 * 217 + 7 * 12)
  })

  it('never draws a card wider than the maximum, and centres what is left', () => {
    const layout = rowLayout(2, 1800, 12)
    expect(layout.cardWidth).toBe(ROW_CARD_MAX_PX)
    expect(layout.totalWidth).toBe(2 * ROW_CARD_MAX_PX + 12)
    expect(layout.offset).toBe(Math.floor((1800 - layout.totalWidth) / 2))
  })

  it('starts at the left edge when the cards fill the strip', () => {
    const layout = rowLayout(8, 1820, 12)
    expect(layout.offset).toBe(Math.floor((1820 - layout.totalWidth) / 2))
    expect(layout.offset).toBeLessThan(6)
  })

  it('never draws a card narrower than the minimum, even in a tiny window', () => {
    expect(rowLayout(8, 400, 12).cardWidth).toBe(ROW_CARD_MIN_PX)
  })

  it('never starts left of the strip, however cramped it is', () => {
    expect(rowLayout(8, 400, 12).offset).toBe(0)
  })

  it('treats a single card, no cards, or a zero-width strip without dividing by zero', () => {
    expect(rowLayout(1, 1000, 12)).toEqual({ cardWidth: ROW_CARD_MAX_PX, offset: Math.floor((1000 - ROW_CARD_MAX_PX) / 2), totalWidth: ROW_CARD_MAX_PX })
    expect(Number.isFinite(rowLayout(0, 1000, 12).cardWidth)).toBe(true)
    expect(rowLayout(4, 0, 12).cardWidth).toBe(ROW_CARD_MIN_PX)
  })
})
