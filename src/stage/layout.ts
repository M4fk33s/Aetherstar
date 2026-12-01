/**
 * Shared singer-view geometry.
 *
 * The screen is drawn by two independently-positioned layers -- Stage's own
 * chrome (song card + lyric box) and the gameplay overlay it composes through
 * its `overlay` render-prop (pitch lane + score cards). Neither
 * layer can see the other's content, so both declare *this same grid* and place
 * themselves into named cells: the regions line up by construction instead of
 * by two sets of hand-tuned absolute offsets that drift apart.
 *
 * Every row is sized independently of its content (a clamp or a flexible
 * minmax, never `auto`) precisely so both layers agree on where each row starts
 * even though each fills a different subset of the cells.
 */

import type { RankingPlacement } from '../settings/types'

export const STAGE_GRID_CLASS = [
  'absolute inset-0 grid',
  'grid-cols-[minmax(0,1fr)_clamp(15rem,24vw,26rem)]',
  // Row 3 holds the lyric box and nothing else, so it is just tall enough for the
  // tallest thing that goes in it (a duet's two stacked boxes, about 190px at
  // 1080p): the space the status pill and its headroom used to take goes to the
  // lane above. The box sits at the bottom of the row (see STAGE_LYRIC_CELL).
  'grid-rows-[clamp(4.5rem,10vh,6.5rem)_minmax(8rem,1fr)_clamp(11.5rem,21vh,13.5rem)]',
  'gap-x-[clamp(1rem,2vw,2.5rem)] gap-y-[clamp(0.75rem,1.6vh,1.5rem)]',
  'p-[clamp(1.25rem,2.6vw,3.5rem)]',
].join(' ')

/** Top-left song info card. */
export const STAGE_SONG_CARD_CELL = 'col-start-1 row-start-1 self-start justify-self-start max-w-full min-w-0'

/** Score cards stack down the right edge, starting level with the song card. */
export const STAGE_SCORE_COLUMN_CELL = 'col-start-2 row-start-1 row-span-2 self-start min-w-0'

/** The single shared pitch lane, centred in the space the two top cards leave. */
export const STAGE_LANE_CELL = 'col-start-1 row-start-2 self-center min-w-0 w-full'

/**
 * Lyric box: full width across the bottom, sitting at the bottom of its row --
 * just above the ranking strip when that is along the bottom, and at the
 * screen's lower edge when the ranking is down the right.
 */
export const STAGE_LYRIC_CELL = 'col-start-1 col-span-2 row-start-3 self-end w-full min-w-0'

/**
 * The grid when the live ranking sits along the bottom of the screen
 * (Settings > Graphics > Live ranking).
 *
 * The right-hand column is gone -- zero wide, with no gap in front of it -- so
 * the lane takes the whole width and its lines stretch across it. (The column
 * stays declared rather than removed so every cell above keeps its
 * `col-start-1` / `col-span-2` meaning and the lyric box still spans "both".)
 * A fourth row holds the ranking strip. Like the others it is a clamp rather
 * than `auto`, so Stage's chrome and the gameplay overlay agree on where every
 * row starts; sized to a compact score card (see GameplayHud's `compact`).
 */
export const STAGE_GRID_CLASS_RANKING_BOTTOM = [
  'absolute inset-0 grid',
  'grid-cols-[minmax(0,1fr)_0px]',
  'grid-rows-[clamp(4.5rem,10vh,6.5rem)_minmax(8rem,1fr)_clamp(11.5rem,21vh,13.5rem)_clamp(3.75rem,7vh,4.5rem)]',
  'gap-x-0 gap-y-[clamp(0.75rem,1.6vh,1.5rem)]',
  'p-[clamp(1.25rem,2.6vw,3.5rem)]',
].join(' ')

/** The ranking strip: the whole width of the bottom row, which sits under the lyric box and status pill. */
export const STAGE_RANKING_ROW_CELL = 'col-start-1 col-span-2 row-start-4 self-end w-full min-w-0'

/** The grid for a ranking placement. Both singer-view layers must be given the same one. */
export function stageGridClass(placement: RankingPlacement): string {
  return placement === 'bottom' ? STAGE_GRID_CLASS_RANKING_BOTTOM : STAGE_GRID_CLASS
}

/** The cell the ranking is placed into for a ranking placement. */
export function stageRankingCell(placement: RankingPlacement): string {
  return placement === 'bottom' ? STAGE_RANKING_ROW_CELL : STAGE_SCORE_COLUMN_CELL
}
