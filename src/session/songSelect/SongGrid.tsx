// The virtualized song grid: only the rows in view (plus two either side, so a
// directional press always has a card to land on) exist in the DOM.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { List, type ListImperativeAPI, type RowComponentProps } from 'react-window'
import { useT } from '../../i18n'
import { PRESS_CLASS } from '../../design/motion'
import { tokens } from '../../design/tokens'
import type { LibrarySearchFilters, LibrarySong } from '../../library/types'
import { ACCENT_CYAN, ACCENT_GOLD, FOCUS_OUTLINE_GUTTER, SURFACE, TEXT, designUnitPx, mediaUrl, u } from './layout'
import { useSongGridGeometry } from './useSongGridGeometry'
import { buildGridRows, type ArtistGroup, type GridRow } from './groupByArtist'
import { verticalTarget } from './gridNavigation'
import { registerFocusGroup } from '../../input/spatialNavigation'

/** Height of an artist heading, in design units: the name, a hairline and the air above it that separates two groups. */
const GROUP_HEADER_UNITS = 64

// "No cover" texture: says "nothing here" without leaving a black hole in the grid.
const COVER_PLACEHOLDER =
  'repeating-linear-gradient(135deg, rgba(255,255,255,.10) 0 9px, rgba(255,255,255,.02) 9px 18px)'

interface SongTileProps {
  song: LibrarySong
  isSelected: boolean
  isFavorite: boolean
  duetLabel: string
  onSelect: (song: LibrarySong) => void
  /** Focus reached the card (see useSongSelection: by arrow keys or pad, that selects it). */
  onFocusSong: (song: LibrarySong) => void
  /** Double click: commit this song without a trip to the preview panel. */
  onQuickStart: (song: LibrarySong) => void
  onHover: () => void
}

/**
 * One card. A plain memoised `<button>` with the shared CSS press feel, not a
 * motion component: a 1,200-song library re-renders cheaply on every scan tick.
 */
const SongTile = memo(function SongTile({
  song,
  isSelected,
  isFavorite,
  duetLabel,
  onSelect,
  onFocusSong,
  onQuickStart,
  onHover,
}: SongTileProps) {
  return (
    <button
      type="button"
      aria-current={isSelected ? 'true' : undefined}
      // How Song Select finds this card again to move focus along with an
      // automatic selection change (useSongSelection.ts).
      data-song-path={song.path}
      onClick={() => onSelect(song)}
      onFocus={() => onFocusSong(song)}
      onDoubleClick={() => onQuickStart(song)}
      onMouseEnter={onHover}
      // `aspect-square` here and on the cover: together they make the row measure square.
      className={`relative block aspect-square overflow-hidden text-left hover:border-ink-tertiary ${PRESS_CLASS}`}
      style={{
        // A double click would otherwise leave the title text highlighted.
        userSelect: 'none',
        borderRadius: u(18),
        border: `${isSelected ? u(3) : '1px'} solid ${isSelected ? ACCENT_CYAN : SURFACE.line}`,
        background: SURFACE.raised,
      }}
    >
      {song.thumbnailPath ? (
        <img
          src={mediaUrl(song.thumbnailPath)}
          alt=""
          loading="lazy"
          decoding="async"
          className="block aspect-square w-full object-cover"
        />
      ) : (
        <span className="block aspect-square w-full" style={{ background: COVER_PLACEHOLDER }} />
      )}
      {/* Dark enough that the artist line clears 4.5:1 over any cover art. */}
      <div
        className="absolute inset-x-0 bottom-0"
        style={{
          padding: `${u(12)} ${u(14)}`,
          background: 'linear-gradient(to top, rgba(0,0,0,.92) 0%, rgba(0,0,0,.6) 55%, transparent 100%)',
        }}
      >
        <div className="flex items-center" style={{ gap: u(6), fontSize: u(18), fontWeight: 600, lineHeight: 1.15 }}>
          {isFavorite && (
            <span aria-hidden="true" style={{ color: ACCENT_GOLD }}>
              ★
            </span>
          )}
          <span className="truncate">{song.title}</span>
        </div>
        <div className="truncate" style={{ fontSize: u(15), fontWeight: 500, color: TEXT.secondary, marginTop: u(3) }}>
          {song.artist}
        </div>
      </div>
      {song.isDuet && (
        <span
          className="absolute"
          style={{
            left: u(10),
            top: u(10),
            fontWeight: 700,
            fontSize: u(13),
            padding: `${u(4)} ${u(9)}`,
            borderRadius: u(6),
            // Solid rather than a per-card backdrop blur.
            background: 'rgba(0,0,0,.75)',
            color: tokens.accent.magenta,
          }}
        >
          {duetLabel}
        </span>
      )}
    </button>
  )
})

interface SongRowProps {
  rows: GridRow[]
  columns: number
  cardPx: number
  gapPx: number
  selectedPath: string | null
  favorites: ReadonlySet<string>
  duetLabel: string
  onSelect: (song: LibrarySong) => void
  onFocusSong: (song: LibrarySong) => void
  onQuickStart: (song: LibrarySong) => void
  onHover: () => void
}

/** One row of `columns` cards. The focus gutter is inside the row: rows are absolutely positioned. */
function SongRow({
  index,
  style,
  ariaAttributes,
  rows,
  columns,
  cardPx,
  gapPx,
  selectedPath,
  favorites,
  duetLabel,
  onSelect,
  onFocusSong,
  onQuickStart,
  onHover,
}: RowComponentProps<SongRowProps>) {
  const row = rows[index]
  if (!row) return null

  if (row.kind === 'header') {
    return (
      <div style={style} {...ariaAttributes}>
        <ArtistHeader artist={row.artist} count={row.count} />
      </div>
    )
  }

  return (
    <div style={style} {...ariaAttributes}>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${columns}, ${cardPx}px)`,
          columnGap: gapPx,
          paddingInline: FOCUS_OUTLINE_GUTTER,
          paddingTop: FOCUS_OUTLINE_GUTTER,
        }}
      >
        {row.songs.map((song) => (
          <SongTile
            key={song.path}
            song={song}
            isSelected={selectedPath === song.path}
            isFavorite={favorites.has(song.path)}
            duetLabel={duetLabel}
            onSelect={onSelect}
            onFocusSong={onFocusSong}
            onQuickStart={onQuickStart}
            onHover={onHover}
          />
        ))}
      </div>
    </div>
  )
}

/**
 * An artist's heading above their songs, when the list is grouped. Plain text on
 * a hairline: it is a label for the cards under it, not something to focus.
 */
function ArtistHeader({ artist, count }: { artist: string; count: number }) {
  const t = useT()
  return (
    <div
      className="flex h-full items-end"
      style={{ paddingInline: FOCUS_OUTLINE_GUTTER, paddingBottom: u(10) }}
      data-testid="song-group-header"
    >
      <div
        className="flex w-full items-baseline"
        style={{ gap: u(14), paddingBottom: u(8), borderBottom: `1px solid ${SURFACE.line}` }}
      >
        <span role="heading" aria-level={3} className="truncate" style={{ fontSize: u(26), fontWeight: 700, color: TEXT.primary }}>
          {artist || t('songSelect.group.unknownArtist')}
        </span>
        <span style={{ fontSize: u(16), fontWeight: 600, color: TEXT.tertiary }}>{count}</span>
      </div>
    </div>
  )
}

interface SongGridProps {
  songs: LibrarySong[]
  /**
   * The same songs clustered by artist (see groupByArtist.ts), in the order
   * `songs` lists them. Null: a flat grid with no headings.
   */
  groups?: ArtistGroup[] | null
  selectedPath: string | null
  /**
   * Scroll a newly selected card into view (the default). False for a
   * selection that moved by itself while the user was navigating: scrolling
   * then would pull the grid -- and, virtualized, the focused card itself --
   * out from under them.
   */
  revealSelected?: boolean
  favorites: ReadonlySet<string>
  /** Anything that changes which slice of the library is shown; the list returns to its top. */
  resetKey: unknown
  filters: LibrarySearchFilters
  onSelect: (song: LibrarySong) => void
  /** Focus reached a card; optional, for hosts that do not select on focus. */
  onFocusSong?: (song: LibrarySong) => void
  onQuickStart: (song: LibrarySong) => void
  onHover: () => void
}

/** How long a card being scrolled into place stays the starting point of the next Up/Down press. */
const PENDING_FOCUS_MS = 400
/** Frames to wait for a card's row to render after scrolling to it. */
const FOCUS_RETRY_FRAMES = 12
const noFocusHandler = () => {}

export function SongGrid({
  songs,
  groups = null,
  selectedPath,
  revealSelected = true,
  favorites,
  resetKey,
  filters,
  onSelect,
  onFocusSong = noFocusHandler,
  onQuickStart,
  onHover,
}: SongGridProps) {
  const t = useT()
  const [host, setHost] = useState<HTMLDivElement | null>(null)
  const geometry = useSongGridGeometry(host)
  const listRef = useRef<ListImperativeAPI | null>(null)
  const duetLabel = t('songSelect.tile.duet')

  // The rows to draw: cards `columns` to a row, and, when grouped, an artist heading before each group.
  const { rows, rowOfSong } = useMemo(() => buildGridRows(songs, geometry.columns, groups), [songs, geometry.columns, groups])

  const rowProps = useMemo<SongRowProps>(
    () => ({
      rows,
      columns: geometry.columns,
      cardPx: geometry.cardPx,
      gapPx: geometry.gapPx,
      selectedPath,
      favorites,
      duetLabel,
      onSelect,
      onFocusSong,
      onQuickStart,
      onHover,
    }),
    [rows, geometry, selectedPath, favorites, duetLabel, onSelect, onFocusSong, onQuickStart, onHover],
  )
  const rowCount = rows.length

  // A heading is shorter than a row of cards. The geometry hook re-renders this on every resize, so the unit is current.
  const headerHeightPx = useMemo(() => GROUP_HEADER_UNITS * designUnitPx(), [geometry])
  const rowHeight = useCallback(
    (index: number) => (rows[index]?.kind === 'header' ? headerHeightPx : geometry.rowHeightPx),
    [rows, headerHeightPx, geometry.rowHeightPx],
  )

  // react-window throws for an index outside 0..rowCount-1, e.g. scrolling an
  // empty result list back to the top.
  const rowCountRef = useRef(rowCount)
  rowCountRef.current = rowCount

  useEffect(() => {
    if (rowCountRef.current > 0) listRef.current?.scrollToRow({ index: 0, align: 'start' })
  }, [resetKey, filters])

  // Up and Down within the grid go to the card above or below, whatever else is nearer on screen.
  //
  // The generic arrow-key navigation picks the nearest focusable thing in that direction. On the
  // bottom visible row that is often not the card in the next row but a filter chip under the grid,
  // so the focus escaped to the filters and the player had to press again to carry on (and the
  // reverse at the top). The rows are known here, so the press is answered from them: the next row
  // is scrolled into view and its card focused, and only a press with no further row is handed back
  // to the screen to leave the grid.
  const rowsRef = useRef(rows)
  rowsRef.current = rows
  useEffect(() => {
    if (!host) return
    // The card a press is heading for while its row is still being scrolled in, so a held key keeps
    // going instead of repeating the same step; and the column being steered by across short rows.
    let pending: { path: string; at: number } | null = null
    let goal: { path: string; column: number } | null = null
    let frame = 0

    const focusCard = (path: string): boolean => {
      for (const tile of host.querySelectorAll<HTMLElement>('[data-song-path]')) {
        if (tile.dataset.songPath === path) {
          tile.focus({ preventScroll: true })
          return true
        }
      }
      return false
    }

    const unregister = registerFocusGroup(host, (direction, from) => {
      if (direction !== 'up' && direction !== 'down') return false
      const live = pending && performance.now() - pending.at < PENDING_FOCUS_MS ? pending.path : null
      const fromPath = live ?? from.dataset.songPath
      if (!fromPath) return false

      const column = goal && goal.path === fromPath ? goal.column : undefined
      const target = verticalTarget(rowsRef.current, fromPath, direction, column)
      if (!target) return false // no further row: the press leaves the grid

      const path = target.song.path
      pending = { path, at: performance.now() }
      goal = { path, column: target.column }
      listRef.current?.scrollToRow({ index: target.scrollRowIndex, align: 'auto' })

      cancelAnimationFrame(frame)
      let attempts = 0
      const settle = () => {
        if (focusCard(path)) {
          pending = null
        } else if (++attempts < FOCUS_RETRY_FRAMES) {
          frame = requestAnimationFrame(settle)
        } else {
          pending = null
        }
      }
      settle()
      return true
    })
    return () => {
      unregister()
      cancelAnimationFrame(frame)
    }
  }, [host])

  // Keep the selected card in view; 'auto' leaves an already-visible card alone.
  const selectedRow = selectedPath === null ? -1 : (rowOfSong.get(selectedPath) ?? -1)
  const revealRef = useRef(revealSelected)
  revealRef.current = revealSelected
  useEffect(() => {
    if (!revealRef.current) return
    if (selectedRow >= 0 && selectedRow < rowCountRef.current) {
      listRef.current?.scrollToRow({ index: selectedRow, align: 'auto' })
    }
  }, [selectedRow])

  return (
    <div ref={setHost} className="flex min-h-0 min-w-0 flex-1 flex-col" style={{ marginLeft: u(64), marginRight: u(32) }}>
      <List
        listRef={listRef}
        data-testid="song-selector-grid"
        className="[scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        style={{ height: '100%', overflowY: 'auto' }}
        rowComponent={SongRow}
        rowCount={rowCount}
        rowHeight={rowHeight}
        rowProps={rowProps}
        overscanCount={2}
        defaultHeight={1080}
      />
    </div>
  )
}
