// The medley ranking, on the right of the "Who's singing?" screen: the best
// medley scores ever sung. Not the songs' own highscores -- a medley's score
// belongs to the medley.
import { useState } from 'react'
import { useT } from '../../i18n'
import { RankingPanel } from '../RankingPanel'
import { loadMedleyScoreboard } from './medleyScoreboard'

export function MedleyScoreboardPanel() {
  const t = useT()
  // Read once per visit: it only changes when a medley ends, and that leaves this screen.
  // Everyone's best in each kind of medley; the panel scrolls if that is a long list.
  const [entries] = useState(() => loadMedleyScoreboard())

  return (
    <RankingPanel
      testId="medley-scoreboard"
      title={t('medley.scoreboard.title')}
      emptyText={t('medley.scoreboard.empty')}
      rows={entries.map((entry) => ({
        key: `${entry.playerId}-${entry.songCount}x${entry.seconds}`,
        name: entry.name,
        detail: t('medley.scoreboard.detail', { songs: entry.songCount, seconds: entry.seconds }),
        score: entry.score,
      }))}
    />
  )
}
