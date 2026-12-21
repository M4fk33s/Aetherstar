// Which card an Up or Down press lands on in the song grid, worked out from the
// rows rather than from where the cards happen to be on screen.
//
// The grid is virtualised, so on screen only the rows in view (plus two either
// side) exist. Left to the generic arrow-key navigation, which picks the
// *nearest* focusable thing below, a press on the bottom row could pick the
// filter chip underneath the grid instead of the card in the next row -- the
// chip is the closer of the two. The cards' real order is known here, so this
// answers it directly.
import type { LibrarySong } from '../../library/types'
import type { GridRow } from './groupByArtist'

export type VerticalDirection = 'up' | 'down'

export interface VerticalTarget {
  song: LibrarySong
  /** The row the card is in. */
  rowIndex: number
  /** The row to bring into view: the card's own, or -- first card of a group, going up -- the heading above it too. */
  scrollRowIndex: number
  /** The column the player is steering by; kept across a short row so Up undoes Down. */
  column: number
}

/** The row and column of the card `path`, or null when it is not in the grid. */
export function locateSong(rows: readonly GridRow[], path: string): { rowIndex: number; column: number } | null {
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
    const row = rows[rowIndex]
    if (row.kind !== 'songs') continue
    const column = row.songs.findIndex((song) => song.path === path)
    if (column >= 0) return { rowIndex, column }
  }
  return null
}

/**
 * The card one row up or down from `path`, in `column` where the next row has
 * one and in its last card where it is shorter. Headings are skipped: they are
 * not something to land on. Null when there is no further row -- the press then
 * belongs to whatever is beyond the grid (the filters below, the search above).
 *
 * `column` is the column being steered by; omitted, it is the card's own.
 */
export function verticalTarget(
  rows: readonly GridRow[],
  path: string,
  direction: VerticalDirection,
  column?: number,
): VerticalTarget | null {
  const from = locateSong(rows, path)
  if (!from) return null
  const steerColumn = column ?? from.column
  const step = direction === 'down' ? 1 : -1

  let rowIndex = from.rowIndex + step
  while (rowIndex >= 0 && rowIndex < rows.length && rows[rowIndex].kind !== 'songs') rowIndex += step
  const row = rows[rowIndex]
  if (!row || row.kind !== 'songs' || row.songs.length === 0) return null

  const song = row.songs[Math.min(steerColumn, row.songs.length - 1)]
  // Going up into the first row of a group: scroll to its heading, so the group is not entered with its name out of sight.
  const headingAbove = direction === 'up' && rowIndex > 0 && rows[rowIndex - 1].kind === 'header'
  return { song, rowIndex, scrollRowIndex: headingAbove ? rowIndex - 1 : rowIndex, column: steerColumn }
}
