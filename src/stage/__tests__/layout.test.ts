import { describe, expect, it } from 'vitest'
import * as layoutModule from '../layout'
import {
  STAGE_GRID_CLASS,
  STAGE_GRID_CLASS_RANKING_BOTTOM,
  STAGE_LANE_CELL,
  STAGE_LYRIC_CELL,
  STAGE_RANKING_ROW_CELL,
  STAGE_SCORE_COLUMN_CELL,
  STAGE_SONG_CARD_CELL,
  stageGridClass,
  stageRankingCell,
} from '../layout'

/**
 * The singer view is drawn by **two layers that cannot see each other** --
 * Stage's own chrome (song card + lyric box) and the gameplay overlay it
 * composes through its `overlay` render-prop (the pitch lane, the score cards,
 * the ranking). They line up because both declare this same grid and place
 * into named cells.
 *
 * That contract is the thing these tests exist to protect. A column or row
 * template that differed between the two layers by even one value would put the
 * lane in one place and the lyric box over the top of it, and nothing in either
 * file would look wrong on its own.
 */
describe('the shared singer-view grid', () => {
  it('is a two-column grid: the stage on the left, the score cards on the right', () => {
    expect(STAGE_GRID_CLASS).toContain('inset-0')
    expect(STAGE_GRID_CLASS).toContain('grid-cols-[minmax(0,1fr)_clamp(15rem,24vw,26rem)]')
  })

  it('lays out three rows: the top cards, the lane, and the lyric box', () => {
    expect(STAGE_GRID_CLASS).toContain(
      'grid-rows-[clamp(4.5rem,10vh,6.5rem)_minmax(8rem,1fr)_clamp(11.5rem,21vh,13.5rem)]',
    )
  })

  /**
   * Both layers place into this grid, so the outer padding has to live on the
   * grid itself rather than on the cells -- otherwise a cell one layer pads and
   * the other does not is a cell whose two halves start in different places.
   */
  it('carries its own outer padding, so neither layer has to reproduce it', () => {
    expect(STAGE_GRID_CLASS).toMatch(/\bp-\[/)
  })

  it('puts the song card top-left and the score cards down the right edge, level with it', () => {
    expect(STAGE_SONG_CARD_CELL).toContain('col-start-1')
    expect(STAGE_SONG_CARD_CELL).toContain('row-start-1')

    expect(STAGE_SCORE_COLUMN_CELL).toContain('col-start-2')
    expect(STAGE_SCORE_COLUMN_CELL).toContain('row-start-1')
    // Down the edge, not squeezed into the song card's own row.
    expect(STAGE_SCORE_COLUMN_CELL).toContain('row-span-2')
    expect(STAGE_SCORE_COLUMN_CELL).toContain('self-start')
  })

  // One lane, shared by everyone singing, centred in the space the two top
  // cards leave rather than pinned to either of them.
  it('centres the single shared pitch lane in the middle row of the left column', () => {
    expect(STAGE_LANE_CELL).toContain('col-start-1')
    expect(STAGE_LANE_CELL).toContain('row-start-2')
    expect(STAGE_LANE_CELL).toContain('self-center')
    expect(STAGE_LANE_CELL).toContain('w-full')
  })

  /**
   * The lyric box runs the *whole* width, under the score column as well as the
   * lane -- the words are the one thing on this screen everybody in the room
   * reads, so they get the full frame rather than the left column's share.
   */
  it('runs the lyric box across the full width of the bottom row', () => {
    expect(STAGE_LYRIC_CELL).toContain('col-start-1')
    expect(STAGE_LYRIC_CELL).toContain('col-span-2')
    expect(STAGE_LYRIC_CELL).toContain('row-start-3')
  })

  /**
   * The lyric box is the only thing in row 3 now (the "N mics live" pill that
   * shared it is gone), so it sits at the bottom of the row: just above the
   * ranking strip, or at the screen's lower edge when the ranking is down the
   * right. The row is sized for the tallest thing that goes in it, no more.
   */
  it('sits the lyric box at the bottom of its row', () => {
    expect(STAGE_LYRIC_CELL).toContain('self-end')
    expect(STAGE_LYRIC_CELL).not.toContain('self-start')
  })

  it('has no status pill cell: nothing else shares the lyric row any more', () => {
    expect('STAGE_STATUS_CELL' in layoutModule).toBe(false)
  })

  it('sizes the lyric row for a duet\'s two boxes (about 190px at 1080p) and no more', () => {
    expect(STAGE_GRID_CLASS).toContain('clamp(11.5rem,21vh,13.5rem)')
    // Smaller than the 17rem it was when it also had to hold the pill.
    expect(STAGE_GRID_CLASS).not.toContain('17rem')
  })
})

/**
 * The ranking can sit along the bottom instead (Settings > Graphics > Live
 * ranking). The lane then takes the width the right-hand column had, and a
 * fourth row holds the strip.
 */
describe('the singer-view grid with the ranking along the bottom', () => {
  it('is still the grid both layers place into: same padding, same first three rows', () => {
    expect(STAGE_GRID_CLASS_RANKING_BOTTOM).toContain('inset-0')
    expect(STAGE_GRID_CLASS_RANKING_BOTTOM).toMatch(/\bp-\[/)
    expect(STAGE_GRID_CLASS_RANKING_BOTTOM).toContain(
      'grid-rows-[clamp(4.5rem,10vh,6.5rem)_minmax(8rem,1fr)_clamp(11.5rem,21vh,13.5rem)_',
    )
  })

  it('gives the right-hand column no width and no gap, so the lane stretches across it', () => {
    expect(STAGE_GRID_CLASS_RANKING_BOTTOM).toContain('grid-cols-[minmax(0,1fr)_0px]')
    expect(STAGE_GRID_CLASS_RANKING_BOTTOM).toContain('gap-x-0')
    // The lane cell is unchanged: it fills the left column, which is now all of it.
    expect(STAGE_LANE_CELL).toContain('col-start-1')
    expect(STAGE_LANE_CELL).toContain('w-full')
  })

  it('adds a fourth row that is a clamp, never `auto`, so both layers agree where every row starts', () => {
    expect(STAGE_GRID_CLASS_RANKING_BOTTOM).toMatch(/_clamp\([^)]*\)\]/)
    expect(STAGE_GRID_CLASS_RANKING_BOTTOM).not.toContain('auto')
  })

  it('puts the ranking strip across the full width of the fourth row, at the bottom', () => {
    expect(STAGE_RANKING_ROW_CELL).toContain('row-start-4')
    expect(STAGE_RANKING_ROW_CELL).toContain('col-start-1')
    expect(STAGE_RANKING_ROW_CELL).toContain('col-span-2')
    expect(STAGE_RANKING_ROW_CELL).toContain('self-end')
  })

  it('keeps the lyric box in row 3, at the bottom of it, so it sits just above the strip', () => {
    expect(STAGE_LYRIC_CELL).toContain('row-start-3')
    expect(STAGE_LYRIC_CELL).toContain('self-end')
  })

  it('picks the grid and the ranking cell from the placement, defaulting to the top-right layout', () => {
    expect(stageGridClass('topRight')).toBe(STAGE_GRID_CLASS)
    expect(stageGridClass('bottom')).toBe(STAGE_GRID_CLASS_RANKING_BOTTOM)
    expect(stageRankingCell('topRight')).toBe(STAGE_SCORE_COLUMN_CELL)
    expect(stageRankingCell('bottom')).toBe(STAGE_RANKING_ROW_CELL)
  })
})
