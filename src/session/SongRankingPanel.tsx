// The selected song's ranking: each singer once, with their best score on it.
import { useEffect, useState } from 'react'
import type { Difficulty } from '../calibration/types'
import { useT } from '../i18n'
import { usePlayersStore } from '../players/store'
import { listSongHighscores } from './api'
import { RankingPanel } from './RankingPanel'
import type { LeaderboardEntry } from './types'

const DIFFICULTY_LABEL_KEYS: Record<Difficulty, string> = {
  easy: 'songSelect.difficulty.easy',
  normal: 'songSelect.difficulty.normal',
  hard: 'songSelect.difficulty.hard',
}

export function SongRankingPanel({ songPath }: { songPath: string }) {
  const t = useT()
  const players = usePlayersStore((state) => state.players)
  const [loaded, setLoaded] = useState<{ songPath: string; entries: LeaderboardEntry[] } | null>(null)

  useEffect(() => {
    let cancelled = false
    void listSongHighscores({ songPath, perPlayer: true }).then((entries) => {
      if (!cancelled) setLoaded({ songPath, entries })
    })
    return () => {
      cancelled = true
    }
  }, [songPath])

  const rows =
    loaded?.songPath === songPath
      ? loaded.entries.map((entry) => ({
          key: entry.playerId,
          name: players.find((player) => player.id === entry.playerId)?.name ?? t('songSelect.highscore.unknownSinger'),
          detail: t(DIFFICULTY_LABEL_KEYS[entry.difficulty ?? 'normal']),
          score: entry.score,
        }))
      : null

  return <RankingPanel testId="song-ranking" title={t('assign.songRanking.title')} emptyText={t('assign.songRanking.empty')} rows={rows} />
}
