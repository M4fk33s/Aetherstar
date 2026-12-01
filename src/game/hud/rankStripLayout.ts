/**
 * Geometry for the ranking when it runs along the bottom of the screen as one
 * row of cards (Settings > Graphics > Live ranking > Bottom).
 *
 * Pure pixel maths, so it can be asserted directly -- the same spirit as
 * game/lane/laneStack.ts.
 */

/** The widest a card grows. With few singers the strip stays a tidy cluster instead of a few huge bars. */
export const ROW_CARD_MAX_PX = 260
/** The narrowest a card is ever drawn; below this the strip would be unreadable anyway. */
export const ROW_CARD_MIN_PX = 96

export interface RowLayout {
  /** Width of every card, px. */
  cardWidth: number
  /** Where the first card starts, px from the strip's left edge: the cluster is centred. */
  offset: number
  /** Width of the whole run of cards, gaps included. */
  totalWidth: number
}

/**
 * The cards of a row share its width equally, up to a maximum, and the run is
 * centred in the strip.
 *
 * @param count      How many cards.
 * @param stripWidth The strip's width, px.
 * @param gap        Space between two cards, px.
 */
export function rowLayout(count: number, stripWidth: number, gap: number): RowLayout {
  const cards = Math.max(1, Math.floor(count))
  const gaps = (cards - 1) * gap
  const share = Math.floor((Math.max(0, stripWidth) - gaps) / cards)
  const cardWidth = Math.min(ROW_CARD_MAX_PX, Math.max(ROW_CARD_MIN_PX, share))
  const totalWidth = cards * cardWidth + gaps
  return { cardWidth, offset: Math.max(0, Math.floor((stripWidth - totalWidth) / 2)), totalWidth }
}
