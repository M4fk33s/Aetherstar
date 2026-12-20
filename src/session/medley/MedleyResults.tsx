// The `results` phase of a medley: a bar per singer, all rising together, song by
// song. The winner stands in the middle, second on their left, third on their
// right and so on outward; a bar's height at the end is the medley score, so the
// bars show the standings. A singer's initials (and total) appear above their bar
// once it has risen, and what each song adds to the score shows in its part of the bar
// once that part has (its score over the number of songs, so the parts add up to the
// total above the bar). Every time such a part has finished rising the whole bar hops a little.
// The bars are wider the fewer singers there are, and the initials only fade in once every bar
// is up. When they appear the crown lands on the winner's and the confetti bursts, as on the
// other results screens.
//
// This screen animates whatever the reduced-motion setting says: the rising bars
// are what it is for, and the crown and confetti belong to the moment they end.
import { useEffect, useMemo, useRef, useState, type TransitionEvent } from 'react'
import type { MedleyPlayerResult } from '../types'
import { useT } from '../../i18n'
import { BackButton } from '../../scenes/SceneHeader'
import { du, useDesignScale } from '../../scenes/designUnits'
import { usePlayersStore } from '../../players/store'
import { useSessionStore } from '../sessionStore'
import { SessionButton } from '../SessionButton'
import { SESSION_COLORS, TEXT, displayType, neutralChipStyle, sessionScreenStyle } from '../sessionTheme'
import { ResultsConfetti } from '../ResultsConfetti'
import { Crown } from '../results/Crown'
import { CROWN_BOX_UNITS } from '../resultsAssets'
import { buildPlayerBar, medleyBarMaxWidthUnits, namesRevealMs, playerInitials, podiumOrder, pulseScale, type PlayerBar } from './medleyBars'
import { MEDLEY_MAX_SCORE } from './medleyPlan'

/** A pause before anything rises, so the screen is seen before it moves. */
const START_DELAY_MS = 500
const REVEAL_FADE_MS = 300
/** How tall the tallest possible bar stands. */
const TRACK_HEIGHT = `min(50vh, ${du(500)})`
const FALLBACK_COLOR = 'oklch(0.78 0.19 195)'
/** How round a bar's top corners are: a little, not a pill. */
const BAR_CORNER_RADIUS = du(8)
/** How much a bar grows, in design units, in the hop it makes each time a song's part has risen. */
const PULSE_GROW_UNITS = 10
const PULSE_MS = 320
/** The crown sits just above the initials: its own height and a small gap, in design units. */
const CROWN_ABOVE_INITIALS_UNITS = -(CROWN_BOX_UNITS.height + 4)

interface PodiumColumnProps {
  player: MedleyPlayerResult
  rank: number
  bar: PlayerBar
  color: string
  songTitles: string[]
  risen: boolean
  /** How wide the column may be, in design units (it depends on the number of singers). */
  maxWidthUnits: number
  /** When the initials and total fade in: once every bar is up, in ms from the start of the rise. */
  revealNamesMs: number
  /** One design unit in px, for the size of the hop. */
  unitPx: number
  /** The winner wears the crown once it is time (see MedleyResults). */
  crowned: boolean
}

/** A segment's height as a share of the full track. Not a percentage: the bar's rounded wrapper has no height of its own to take a share of. */
function shareOfTrack(percent: number): string {
  return `calc(${TRACK_HEIGHT} * ${percent / 100})`
}

function PodiumColumn({ player, rank, bar, color, songTitles, risen, maxWidthUnits, revealNamesMs, unitPx, crowned }: PodiumColumnProps) {
  const barRef = useRef<HTMLDivElement>(null)

  // A short hop of the whole bar, from its foot: it grows a few pixels and settles back. Run when a
  // part of it has finished rising; measured then, as the bar has grown since the last one.
  const hop = (event: TransitionEvent<HTMLDivElement>) => {
    // Only the part's own rise, not the fade of the score inside it.
    if (event.target !== event.currentTarget) return
    const element = barRef.current
    if (!element || typeof element.animate !== 'function') return
    const { x, y } = pulseScale(element.offsetWidth, element.offsetHeight, PULSE_GROW_UNITS * unitPx)
    element.animate(
      [
        { transform: 'scale(1, 1)', easing: 'ease-out' },
        { transform: `scale(${x}, ${y})`, easing: 'ease-in-out', offset: 0.35 },
        { transform: 'scale(1, 1)' },
      ],
      { duration: PULSE_MS },
    )
  }

  const reveal = (afterMs: number) => ({
    opacity: risen ? 1 : 0,
    transition: `opacity ${REVEAL_FADE_MS}ms ease ${afterMs}ms`,
  })

  return (
    <div
      data-testid="medley-results-column"
      data-rank={rank}
      data-player-id={player.playerId}
      className="flex min-w-0 flex-1 flex-col items-center justify-end"
      style={{ maxWidth: du(maxWidthUnits) }}
    >
      {/* Not there until every bar is up: who it is, and what it came to. `relative` because the crown lands on it. */}
      <div
        data-testid="medley-results-initials"
        data-reveal-ms={revealNamesMs}
        className="relative flex flex-col items-center"
        style={{ ...reveal(revealNamesMs), marginBottom: du(10), gap: du(2) }}
        title={player.name}
      >
        {crowned && <Crown reduceMotion={false} topUnits={CROWN_ABOVE_INITIALS_UNITS} />}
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
        {/* The bar is as tall as its segments and rounded at the top, so the corners follow the rising edge. */}
        <div
          ref={barRef}
          data-testid="medley-results-bar"
          className="absolute inset-x-0 bottom-0 flex flex-col-reverse overflow-hidden"
          style={{ borderTopLeftRadius: BAR_CORNER_RADIUS, borderTopRightRadius: BAR_CORNER_RADIUS, transformOrigin: '50% 100%' }}
        >
          {bar.segments.map((segment) => (
            <div
              key={segment.songIndex}
              data-testid="medley-results-segment"
              data-song-index={segment.songIndex}
              data-delay-ms={segment.delayMs}
              data-duration-ms={segment.durationMs}
              data-height-percent={segment.heightPercent}
              // The tooltip gives the song's own score; the part of the bar shows what it adds to the total.
              title={`${songTitles[segment.songIndex] ?? ''}: ${segment.score.toLocaleString()}`}
              className="flex w-full items-center justify-center overflow-hidden"
              onTransitionEnd={hop}
              style={{
                height: shareOfTrack(risen ? segment.heightPercent : 0),
                // Alternate shades, so the songs of a bar can be told apart.
                background: `color-mix(in oklab, ${color}, black ${segment.songIndex % 2 === 0 ? 0 : 24}%)`,
                color: SESSION_COLORS.ink,
                transition: `height ${segment.durationMs}ms linear ${segment.delayMs}ms`,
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
                {segment.shownScore.toLocaleString()}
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
  // One design unit in px, for the confetti's travel.
  const scale = useDesignScale()

  // Everything starts at rest and rises a moment after the screen appears -- whatever the
  // reduced-motion setting says.
  const [risen, setRisen] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setRisen(true), START_DELAY_MS)
    return () => clearTimeout(timer)
  }, [])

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

  // The initials wait for the slowest bar (the winner's, the tallest), so they all appear together once every
  // bar is up: that is also the moment of the celebration.
  const allRisenMs = useMemo(() => namesRevealMs(columns.map((column) => column.bar)), [columns])
  const celebrateAfterMs = columns.length === 0 ? null : START_DELAY_MS + allRisenMs
  const [celebrating, setCelebrating] = useState(false)
  useEffect(() => {
    if (celebrateAfterMs === null) return
    const timer = setTimeout(() => setCelebrating(true), celebrateAfterMs)
    return () => clearTimeout(timer)
  }, [celebrateAfterMs])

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

      {/* `relative` because the confetti anchors to the top of this area and falls across the podium. */}
      <div className="relative flex min-h-0 flex-1 flex-col justify-end gap-6">
        <ResultsConfetti active={celebrating} scale={scale} ignoreReducedMotion />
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
                  maxWidthUnits={medleyBarMaxWidthUnits(columns.length)}
                  revealNamesMs={allRisenMs}
                  unitPx={scale}
                  crowned={celebrating && rank === 1}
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
