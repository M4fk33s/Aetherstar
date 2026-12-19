// The medley ranking, on the right of the "Who's singing?" screen: the best
// medley scores ever sung. Not the songs' own highscores -- a medley's score
// belongs to the medley.
import { useState } from 'react'
import { useT } from '../../i18n'
import { du } from '../../scenes/designUnits'
import { CARD_STYLE, SESSION_COLORS, TEXT, displayType } from '../sessionTheme'
import { MEDLEY_SCOREBOARD_WIDTH_UNITS } from './medleyLayout'
import { loadMedleyScoreboard } from './medleyScoreboard'

export function MedleyScoreboardPanel() {
  const t = useT()
  // Read once per visit: it only changes when a medley ends, and that leaves this screen.
  // Everyone's best in each kind of medley; the panel scrolls if that is a long list.
  const [entries] = useState(() => loadMedleyScoreboard())

  return (
    <aside
      data-testid="medley-scoreboard"
      className="flex shrink-0 flex-col overflow-y-auto"
      style={{ ...CARD_STYLE, width: du(MEDLEY_SCOREBOARD_WIDTH_UNITS), padding: du(24), gap: du(16) }}
    >
      <h2 style={displayType(30)}>{t('medley.scoreboard.title')}</h2>
      {entries.length === 0 ? (
        <p data-testid="medley-scoreboard-empty" style={{ fontSize: `max(0.875rem, ${du(16)})`, color: TEXT.secondary }}>
          {t('medley.scoreboard.empty')}
        </p>
      ) : (
        <ol className="flex flex-col" style={{ gap: du(8) }}>
          {entries.map((entry, index) => (
            <li
              key={`${entry.playerId}-${entry.songCount}x${entry.seconds}`}
              data-testid="medley-scoreboard-row"
              className="flex items-center"
              style={{ gap: du(12), background: SESSION_COLORS.raised, borderRadius: du(16), padding: `${du(10)} ${du(14)}` }}
            >
              <span style={{ width: du(28), fontWeight: 900, color: index === 0 ? SESSION_COLORS.gold : TEXT.secondary }}>
                {index + 1}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate" style={{ fontWeight: 800, fontSize: `max(0.875rem, ${du(18)})` }}>
                  {entry.name}
                </span>
                <span style={{ fontSize: `max(0.6875rem, ${du(13)})`, color: TEXT.tertiary }}>
                  {t('medley.scoreboard.detail', { songs: entry.songCount, seconds: entry.seconds })}
                </span>
              </span>
              <span style={{ fontWeight: 900, fontVariantNumeric: 'tabular-nums', fontSize: `max(0.9375rem, ${du(20)})` }}>
                {entry.score.toLocaleString()}
              </span>
            </li>
          ))}
        </ol>
      )}
    </aside>
  )
}
