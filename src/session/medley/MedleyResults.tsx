// The `results` phase of a medley: a bar per singer, all rising together, song by
// song. The winner stands in the middle, second on their left, third on their
// right and so on outward; a bar's height at the end is the medley score, so the
// bars show the standings. A singer's initials (and total) appear above their bar
// once it has risen, and each song's score shows in its part of the bar once that
// part has.
import { useEffect, useMemo, useState } from 'react'
import { useReducedMotion } from 'framer-motion'
import type { MedleyPlayerResult } from '../types'
import { useT } from '../../i18n'
import { BackButton } from '../../scenes/SceneHeader'
import { du } from '../../scenes/designUnits'
import { usePlayersStore } from '../../players/store'
import { useSessionStore } from '../sessionStore'
import { SessionButton } from '../SessionButton'
import { SESSION_COLORS, TEXT, displayType, neutralChipStyle, sessionScreenStyle } from '../sessionTheme'
import { buildPlayerBar, playerInitials, podiumOrder, type PlayerBar } from './medleyBars'
import { MEDLEY_MAX_SCORE } from './medleyPlan'

/** A pause before anything rises, so the screen is seen before it moves. */
const START_DELAY_MS = 500
const REVEAL_FADE_MS = 300
/** How tall the tallest possible bar stands. */
const TRACK_HEIGHT = `min(50vh, ${du(500)})`
const FALLBACK_COLOR = 'oklch(0.78 0.19 195)'

interface PodiumColumnProps {
  player: MedleyPlayerResult
  rank: number
  bar: PlayerBar
  color: string
  songTitles: string[]
  risen: boolean
  animate: boolean
}

function PodiumColumn({ player, rank, bar, color, songTitles, risen, animate }: PodiumColumnProps) {
  const reveal = (afterMs: number) => ({
    opacity: risen ? 1 : 0,
    transition: animate ? `opacity ${REVEAL_FADE_MS}ms ease ${afterMs}ms` : 'none',
  })

  return (
    <div
      data-testid="medley-results-column"
      data-rank={rank}
      data-player-id={player.playerId}
      className="flex min-w-0 flex-1 flex-col items-center justify-end"
      style={{ maxWidth: du(170) }}
    >
      {/* Not there until the bar is: who it is, and what it came to. */}
      <div
        data-testid="medley-results-initials"
        data-reveal-ms={bar.totalMs}
        className="flex flex-col items-center"
        style={{ ...reveal(bar.totalMs), marginBottom: du(10), gap: du(2) }}
        title={player.name}
      >
        <span style={displayType(40, { color: rank === 1 ? SESSION_COLORS.gold : undefined })}>{playerInitials(player.name)}</span>
        <span
          data-testid="medley-results-score"
          style={{ fontSize: `max(0.8125rem, ${du(18)})`, fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: TEXT.secondary }}
        >
          {player.total.toLocaleString()}
        </span>
      </div>

      <div
        data-testid="medley-results-track"
        className="relative w-full"
        style={{ height: TRACK_HEIGHT, borderBottom: `${du(3)} solid ${TEXT.tertiary}` }}
      >
        {/* As tall as the track, so a segment's percentage is a share of the full height. */}
        <div data-testid="medley-results-bar" className="absolute inset-0 flex flex-col-reverse overflow-hidden">
          {bar.segments.map((segment) => (
            <div
              key={segment.songIndex}
              data-testid="medley-results-segment"
              data-song-index={segment.songIndex}
              data-delay-ms={segment.delayMs}
              data-duration-ms={segment.durationMs}
              title={`${songTitles[segment.songIndex] ?? ''}: ${segment.score.toLocaleString()}`}
              className="flex w-full items-center justify-center overflow-hidden"
              style={{
                height: risen ? `${segment.heightPercent}%` : '0%',
                // Alternate shades, so the songs of a bar can be told apart.
                background: `color-mix(in oklab, ${color}, black ${segment.songIndex % 2 === 0 ? 0 : 24}%)`,
                color: SESSION_COLORS.ink,
                transition: animate ? `height ${segment.durationMs}ms linear ${segment.delayMs}ms` : 'none',
                minHeight: 0,
              }}
            >
              <span
                data-testid="medley-results-segment-score"
                data-reveal-ms={segment.delayMs + segment.durationMs}
                style={{
                  fontSize: `max(0.625rem, ${du(14)})`,
                  fontWeight: 800,
                  fontVariantNumeric: 'tabular-nums',
                  lineHeight: 1,
                  ...reveal(segment.delayMs + segment.durationMs),
                }}
              >
                {segment.score.toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

export function MedleyResults() {
  const t = useT()
  const result = useSessionStore((state) => state.medleyResult)
  const medleyAgain = useSessionStore((state) => state.medleyAgain)
  const endSession = useSessionStore((state) => state.endSession)
  const roster = usePlayersStore((state) => state.players)
  const reduceMotion = useReducedMotion() ?? false

  // Everything starts at rest and rises a moment after the screen appears; with
  // reduced motion it simply stands there.
  const [risen, setRisen] = useState(reduceMotion)
  useEffect(() => {
    if (reduceMotion) {
      setRisen(true)
      return
    }
    const timer = setTimeout(() => setRisen(true), START_DELAY_MS)
    return () => clearTimeout(timer)
  }, [reduceMotion])

  const columns = useMemo(() => {
    if (!result) return []
    const ranked = result.players.map((player, index) => ({ player, rank: index + 1 }))
    return podiumOrder(ranked).map(({ player, rank }) => ({
      player,
      rank,
      bar: buildPlayerBar(player.songScores),
      color: roster.find((profile) => profile.id === player.playerId)?.color ?? FALLBACK_COLOR,
    }))
  }, [result, roster])

  return (
    <div
      data-testid="medley-results"
      className="flex w-full flex-none flex-col gap-6 overflow-hidden p-8"
      style={sessionScreenStyle({ height: '100vh' })}
    >
      <header className="flex shrink-0 items-center gap-5">
        <BackButton />
        <h1 style={displayType(44)}>{t('medley.results.title')}</h1>
        <span style={{ fontSize: `max(0.8125rem, ${du(16)})`, color: TEXT.tertiary }}>
          {t('medley.results.scale', { max: MEDLEY_MAX_SCORE.toLocaleString() })}
        </span>
      </header>

      <div className="flex min-h-0 flex-1 flex-col justify-end gap-6">
        {!result || result.players.length === 0 ? (
          <p style={{ fontSize: `max(1rem, ${du(24)})`, color: TEXT.secondary }}>{t('results.empty')}</p>
        ) : (
          <>
            <div data-testid="medley-podium" className="flex w-full items-end justify-center" style={{ gap: du(24) }}>
              {columns.map(({ player, rank, bar, color }) => (
                <PodiumColumn
                  key={player.playerId}
                  player={player}
                  rank={rank}
                  bar={bar}
                  color={color}
                  songTitles={result.songs.map((song) => song.title)}
                  risen={risen}
                  animate={!reduceMotion}
                />
              ))}
            </div>
            <ol className="flex flex-wrap justify-center" style={{ gap: du(8) }} data-testid="medley-results-songs">
              {result.songs.map((song, index) => (
                <li key={index} title={`${song.artist} - ${song.title}`} style={neutralChipStyle()}>
                  {index + 1}. {song.title}
                </li>
              ))}
            </ol>
          </>
        )}
      </div>

      <footer className="flex shrink-0 items-center justify-end gap-4">
        <SessionButton type="button" onClick={endSession}>
          {t('results.actions.leave')}
        </SessionButton>
        <SessionButton tone="primary" type="button" sfx="confirm" data-testid="medley-results-again" onClick={medleyAgain}>
          {t('medley.results.again')}
        </SessionButton>
      </footer>
    </div>
  )
}
