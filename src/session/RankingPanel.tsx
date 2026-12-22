// The ranking on the right of the "Who's singing?" screen. One look for the
// medley ranking and a song's ranking.
import { du } from '../scenes/designUnits'
import { MEDLEY_SCOREBOARD_WIDTH_UNITS } from './medley/medleyLayout'
import { CARD_STYLE, SESSION_COLORS, TEXT, displayType } from './sessionTheme'

export interface RankingRow {
  key: string
  name: string
  detail: string
  score: number
}

interface RankingPanelProps {
  testId: string
  title: string
  emptyText: string
  /** Best first; null while still loading. */
  rows: RankingRow[] | null
}

export function RankingPanel({ testId, title, emptyText, rows }: RankingPanelProps) {
  return (
    <aside
      data-testid={testId}
      className="flex shrink-0 flex-col overflow-y-auto"
      style={{ ...CARD_STYLE, width: du(MEDLEY_SCOREBOARD_WIDTH_UNITS), padding: du(24), gap: du(16) }}
    >
      <h2 style={displayType(30)}>{title}</h2>
      {rows === null ? null : rows.length === 0 ? (
        <p data-testid={`${testId}-empty`} style={{ fontSize: `max(0.875rem, ${du(16)})`, color: TEXT.secondary }}>
          {emptyText}
        </p>
      ) : (
        <ol className="flex flex-col" style={{ gap: du(8) }}>
          {rows.map((row, index) => (
            <li
              key={row.key}
              data-testid={`${testId}-row`}
              className="flex items-center"
              style={{ gap: du(12), background: SESSION_COLORS.raised, borderRadius: du(16), padding: `${du(10)} ${du(14)}` }}
            >
              <span style={{ width: du(28), fontWeight: 900, color: index === 0 ? SESSION_COLORS.gold : TEXT.secondary }}>
                {index + 1}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate" style={{ fontWeight: 800, fontSize: `max(0.875rem, ${du(18)})` }}>
                  {row.name}
                </span>
                <span style={{ fontSize: `max(0.6875rem, ${du(13)})`, color: TEXT.tertiary }}>{row.detail}</span>
              </span>
              <span style={{ fontWeight: 900, fontVariantNumeric: 'tabular-nums', fontSize: `max(0.9375rem, ${du(20)})` }}>
                {row.score.toLocaleString()}
              </span>
            </li>
          ))}
        </ol>
      )}
    </aside>
  )
}
