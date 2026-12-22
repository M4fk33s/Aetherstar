// The picked song, on the left of the "Who's singing?" screen: the same video
// preview, title, artist and details as on song select, plus the favourite
// button. Its sound is the preview song select started, which plays on here.
import { useEffect } from 'react'
import { useSfx } from '../audio/useSfx'
import { useT } from '../i18n'
import { SongPreviewMedia } from '../library/SongPreviewMedia'
import type { LibrarySong } from '../library/types'
import { useLibraryStore } from '../library/useLibraryStore'
import { du } from '../scenes/designUnits'
import { MEDLEY_SETUP_WIDTH_UNITS } from './medley/medleyLayout'
import { CARD_STYLE } from './sessionTheme'
import { ACCENT_GOLD, SURFACE, TEXT, formatDuration, mediaUrl, metaChipStyle, u } from './songSelect/layout'

export function SongInfoPanel({ song }: { song: LibrarySong }) {
  const t = useT()
  const playSfx = useSfx((state) => state.play)
  const isFavorite = useLibraryStore((state) => state.favorites.has(song.path))
  const loadFavorites = useLibraryStore((state) => state.loadFavorites)
  const toggleFavorite = useLibraryStore((state) => state.toggleFavorite)

  useEffect(() => {
    void loadFavorites()
  }, [loadFavorites])

  return (
    <aside
      data-testid="song-info"
      className="flex shrink-0 flex-col overflow-y-auto"
      style={{ ...CARD_STYLE, width: du(MEDLEY_SETUP_WIDTH_UNITS), padding: du(24) }}
    >
      <SongPreviewMedia
        key={song.path}
        videoUrl={song.hasVideo && song.videoPath ? mediaUrl(song.videoPath) : null}
        coverUrl={song.thumbnailPath ? mediaUrl(song.thumbnailPath) : null}
        className="w-full shrink-0"
        style={{ height: u(300), borderRadius: u(20) }}
      />
      <div className="flex flex-col" style={{ marginTop: u(22), gap: u(6) }}>
        <h2 style={{ fontSize: u(38), fontWeight: 700, lineHeight: 1.08, color: TEXT.primary }}>{song.title}</h2>
        <p style={{ fontSize: u(24), fontWeight: 500, lineHeight: 1.2, color: TEXT.secondary }}>{song.artist}</p>
      </div>
      <div className="flex flex-wrap items-center" style={{ marginTop: u(18), gap: u(10) }}>
        <span style={metaChipStyle}>{formatDuration(song.durationMs)}</span>
        {song.isDuet && <span style={metaChipStyle}>{t('songSelect.meta.duet')}</span>}
        {song.hasVideo && <span style={metaChipStyle}>{t('songSelect.meta.video')}</span>}
        {song.language && <span style={metaChipStyle}>{song.language}</span>}
      </div>
      <button
        type="button"
        data-testid="song-info-favorite"
        aria-pressed={isFavorite}
        onClick={() => {
          playSfx('click')
          void toggleFavorite(song.path)
        }}
        className="flex shrink-0 items-center justify-center transition-colors duration-150 hover:bg-[var(--ae-surface-hover,#2a2638)]"
        style={{
          marginTop: u(22),
          gap: u(8),
          padding: `${u(14)} ${u(18)}`,
          borderRadius: u(14),
          fontSize: u(18),
          fontWeight: 600,
          background: SURFACE.raised,
          border: `1px solid ${SURFACE.line}`,
          color: TEXT.primary,
        }}
      >
        <span aria-hidden="true" style={{ color: isFavorite ? ACCENT_GOLD : TEXT.tertiary }}>
          {isFavorite ? '★' : '☆'}
        </span>
        {t('songSelect.favorite.label')}
      </button>
    </aside>
  )
}
