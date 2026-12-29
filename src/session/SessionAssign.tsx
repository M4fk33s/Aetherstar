// `assign` phase: pick who sings this song. Picking also hands out the mics
// set up in Settings, lowest number first, in the order singers are picked. The
// line-up is picked again for the next song until the program is closed (see
// lineupMemory.ts).
import { useEffect, useMemo, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { usePlayersStore } from '../players/store'
import { useSessionStore } from './sessionStore'
import { useScene } from '../scenes/useScene'
import { useSfx } from '../audio/useSfx'
import { useEnterToStart } from '../input/useEnterToStart'
import { isTextEntryElement } from '../input/spatialNavigation'
import { usePitchStore } from '../audio/pitchStore'
import { SelectablePlayerBadge } from './SelectablePlayerBadge'
import { PlayerForm } from '../players/PlayerForm'
import { BackButton } from '../scenes/SceneHeader'
import { FOCUS_RING_EXTENT, MAX_SELECTED_SCALE, assignGridFor, columnsFor } from './assignLayout'
import { claimableMicNumbers, micNumberFor, toggleMicAssignment } from '../multiplayer/slots'
import { isConfigured } from '../multiplayer/types'
import { useMicSlotStore } from '../multiplayer/store'
import { MicBindNotice } from './MicBindNotice'
import { useMicBinding } from './useMicBinding'
import { recallLineup, rememberLineup } from './lineupMemory'
import { setAudienceAssignSelection } from '../audience/audienceBroadcast'
import { tokens } from '../design/tokens'
import { useT, type TFunction } from '../i18n'
import { du } from '../scenes/designUnits'
import { SingerDifficultyChip } from './SingerDifficultyPicker'
import { SessionButton } from './SessionButton'
import { VERSUS_SINGER_COUNT, canStartWith, clampLineupForMode, maxSingersFor } from './singerLimits'
import { CARD_STYLE, TEXT, difficultyRowHeightFor, displayType, sessionScreenStyle } from './sessionTheme'
import { MedleyScoreboardPanel } from './medley/MedleyScoreboardPanel'
import { MedleySetupPanel } from './medley/MedleySetupPanel'
import { medleyPanelsWidthPx } from './medley/medleyLayout'
import { SongInfoPanel } from './SongInfoPanel'
import { SongRankingPanel } from './SongRankingPanel'
import { filterMedleyPool, useMedleyStore } from './medley/medleyStore'

/**
 * Name the mics on offer without reciting eight numbers: a contiguous rig reads
 * as a range, a rig with a gap is listed so it never promises a missing mic.
 */
function micRunSentence(t: TFunction, claimable: number[]): string {
  if (claimable.length === 0) return t('assign.mics.none')
  if (claimable.length === 1) return t('assign.mics.single', { number: claimable[0] })
  const isContiguous = claimable.every((micNumber, index) => micNumber === claimable[0] + index)
  return isContiguous
    ? t('assign.mics.range', { first: claimable[0], last: claimable[claimable.length - 1] })
    : t('assign.mics.list', { list: claimable.join(', ') })
}

const CONTAINER_VARIANTS = {
  hidden: {},
  visible: { transition: { staggerChildren: 0.06, delayChildren: 0.05 } },
}

const ITEM_VARIANTS = {
  hidden: { opacity: 0, y: 16 },
  visible: { opacity: 1, y: 0, transition: tokens.spring.panelEnter },
}

/** The badge size is solved from the viewport, which changes when the window moves to the TV. */
function useViewportSize() {
  const [size, setSize] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }))

  useEffect(() => {
    const onResize = () => setSize({ width: window.innerWidth, height: window.innerHeight })
    onResize()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  return size
}

export function SessionAssign() {
  const t = useT()
  const players = usePlayersStore((state) => state.players)
  const assignPlayers = useSessionStore((state) => state.assignPlayers)
  const mode = useSessionStore((state) => state.mode)
  const isVersus = mode === 'battle'
  const isMedley = mode === 'medley'
  // Solo/Duet and Versus show the picked song left of the players and its ranking right.
  const selectedSong = useSessionStore((state) => state.selectedSong)
  const shownSong = mode === 'classic' || isVersus ? selectedSong : null
  // The same two side columns as a medley has.
  const hasSidePanels = isMedley || shownSong !== null
  // A medley is drawn from what its filters leave: with nothing left there is nothing to sing.
  const medleySongs = useMedleyStore((state) => state.songs)
  const medleyQuery = useMedleyStore((state) => state.query)
  const medleyLanguages = useMedleyStore((state) => state.languages)
  const medleyPoolSize = useMemo(
    () => (isMedley ? filterMedleyPool(medleySongs, medleyQuery, medleyLanguages).length : 0),
    [isMedley, medleySongs, medleyQuery, medleyLanguages],
  )
  const { navigate } = useScene()
  const playSfx = useSfx((state) => state.play)
  // Order matters and *is* the mic assignment: index 0 holds mic 1.
  const [pickedIds, setSelectedIds] = useState<string[]>(recallLineup)
  useEffect(() => {
    rememberLineup(pickedIds)
  }, [pickedIds])
  // Versus is a duel. Derived rather than trimmed in an effect, so a switch to
  // Versus with three already picked never renders a three-way line-up even
  // for a frame: the first two picks (mics 1 and 2) stay, the rest drop out.
  // A remembered singer who has since been removed from the roster drops out, so
  // they cannot hold a mic unseen. (An empty roster is one still loading.)
  const knownIds = useMemo(
    () => (players.length === 0 ? pickedIds : pickedIds.filter((id) => players.some((player) => player.id === id))),
    [pickedIds, players],
  )
  const selectedIds = useMemo(() => clampLineupForMode(knownIds, mode), [knownIds, mode])
  /** Whether the inline "Add player" form is open. */
  const [isCreating, setIsCreating] = useState(false)

  // The audience display shows the line-up while it forms, before anything is
  // committed to the session store; null on unmount hands back to its fallback.
  useEffect(() => {
    setAudienceAssignSelection(selectedIds)
    return () => setAudienceAssignSelection(null)
  }, [selectedIds])
  const slots = useMicSlotStore((state) => state.slots)
  // Mics whose input was taken by someone else's link while a singer still holds them (see claimableMicNumbers).
  const pinnedSlots = useMicSlotStore((state) => state.pinnedSlots)
  const reduceMotion = useReducedMotion()
  const viewport = useViewportSize()

  // Song select never loads the roster, and which mics exist decides how many
  // singers can be claimed, so both load here.
  useEffect(() => {
    usePlayersStore.getState().load()
    useMicSlotStore.getState().load()
  }, [])

  // A picked player's rim thickens with their microphone, so the configured
  // mics have to be capturing while this screen is up. Held under a name (see
  // useMicSlotStore.acquireCaptures) and released on leaving, so nothing keeps
  // streaming into a song or the menus; the shared pitch listener is what
  // delivers the levels, and is safe next to the app's other subscribers.
  useEffect(() => {
    const unsubscribe = usePitchStore.getState().subscribeToEvents()
    const mics = useMicSlotStore.getState()
    void mics.acquireCaptures('player-select')
    return () => {
      unsubscribe()
      void mics.releaseCaptures('player-select')
    }
  }, [])

  // assignLayout budgets the badge, its caption and the title/footer chrome;
  // every row here also carries a difficulty chip, so its height comes off the
  // viewport first. Solved twice because the chip scales with the badge.
  const rows = Math.max(1, Math.ceil(Math.max(players.length, 1) / columnsFor(players.length)))
  const gridFor = (chipRowHeight: number) =>
    assignGridFor({
      playerCount: players.length,
      // A medley's filters and ranking take the two sides; the roster gets what is left.
      viewportWidth: viewport.width - (hasSidePanels ? medleyPanelsWidthPx(viewport.width, viewport.height) : 0),
      viewportHeight: viewport.height - rows * chipRowHeight,
    })
  const grid = gridFor(difficultyRowHeightFor(gridFor(difficultyRowHeightFor(0)).badgeSize))
  const chipRowHeight = difficultyRowHeightFor(grid.badgeSize)
  // The band below scrolls, so it clips: keep a picked-and-hovered badge's
  // growth and the couch focus outline clear of its edges.
  const edgeClearance = Math.ceil((grid.badgeSize * (MAX_SELECTED_SCALE - 1)) / 2) + FOCUS_RING_EXTENT + 2
  // Only mics with hardware behind them; all eight on a never-configured rig (slots.ts).
  const claimable = claimableMicNumbers(slots, pinnedSlots)
  const micsFull = selectedIds.length >= claimable.length
  // The mic number each picked singer holds, and which of those have lost their
  // input to another singer's link: those cannot be scored until relinked.
  const heldSlots = selectedIds.flatMap((id) => {
    const held = micNumberFor(selectedIds, id, claimable)
    return held === null ? [] : [held]
  })
  const unlinkedSlots = heldSlots.filter((held) => pinnedSlots.includes(held) && !isConfigured(slots[held - 1]))
  const binding = useMicBinding(heldSlots)
  const heldKey = heldSlots.join(',')
  const { listeningFor, cancel: cancelBinding } = binding

  // A pin only lasts while someone holds that mic: on arriving (nobody picked
  // yet, so nothing from an earlier song survives) and whenever the line-up changes.
  useEffect(() => {
    useMicSlotStore.getState().prunePinnedSlots(heldKey === '' ? [] : heldKey.split(',').map(Number))
  }, [heldKey])

  // Un-picking a singer ends the search for their microphone.
  useEffect(() => {
    if (listeningFor !== null && !heldSlots.includes(listeningFor)) cancelBinding()
    // heldSlots is read through its key: it is a new array on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listeningFor, heldKey, cancelBinding])
  // Solo/Duet: one per claimable mic. Versus: two, and no fewer to start.
  const maxSingers = maxSingersFor(mode, claimable.length)
  const lineupFull = selectedIds.length >= maxSingers
  const canStart =
    canStartWith(mode, selectedIds.length) && unlinkedSlots.length === 0 && (!isMedley || medleyPoolSize > 0)
  const footerHint = (() => {
    if (unlinkedSlots.length > 0) {
      const players = unlinkedSlots.map((held) => t('assign.player', { number: held })).join(', ')
      return { id: 'session-assign-unlinked', text: t('assign.bind.needsLink', { players }) }
    }
    if (isMedley && medleyPoolSize === 0) return { id: 'session-assign-medley-empty', text: t('medley.setup.none') }
    if (!isVersus) return micsFull ? { id: 'session-assign-full', text: t('assign.full', { count: claimable.length }) } : null
    if (claimable.length < VERSUS_SINGER_COUNT) {
      return { id: 'session-assign-versus-mics', text: t('assign.versus.needsTwoMics') }
    }
    return lineupFull
      ? { id: 'session-assign-versus-full', text: t('assign.versus.full') }
      : { id: 'session-assign-versus-pick', text: t('assign.versus.pickTwo') }
  })()

  // Enter starts the song once the line-up is complete; until then it picks as before (as does Space).
  useEnterToStart((target, keyboardFocus) => {
    if (!canStart || isCreating || isTextEntryElement(target)) return null
    // Back, "Add player" and the like keep their Enter when steered to with the keys.
    const button = target?.closest('button, a')
    if (keyboardFocus && button && !button.matches('[data-testid="selectable-player-badge"]')) return null
    // Through the button itself, so it sounds and behaves exactly like a click.
    return () => document.querySelector<HTMLButtonElement>('[data-testid="session-assign-start"]')?.click()
  })

  function toggle(playerId: string) {
    playSfx(selectedIds.includes(playerId) ? 'back' : 'click')
    setSelectedIds((prev) =>
      toggleMicAssignment(
        // From what is on screen: a remembered singer past the mics there are now is not picked.
        clampLineupForMode(prev.filter((id) => selectedIds.includes(id)), mode).slice(0, maxSingers),
        playerId,
        claimable.slice(0, maxSingers),
      ),
    )
  }

  return (
    <motion.div
      // Exactly one window tall, not `min-h-screen` or flex-1: the roster scrolls in the
      // middle band below, so the footer -- and Start with it -- can never be
      // pushed off the bottom or covered, whatever the window size or roster.
      className="flex w-full flex-none flex-col gap-3 overflow-hidden p-8"
      style={sessionScreenStyle({ height: '100vh' })}
      data-testid="session-assign"
      variants={CONTAINER_VARIANTS}
      initial="hidden"
      animate="visible"
    >
      {/* Leading-aligned so Back shares the heading's row; the grid below stays centred. */}
      <motion.header
        variants={reduceMotion ? undefined : ITEM_VARIANTS}
        className="flex shrink-0 items-center gap-5"
      >
        <BackButton />
        <div className="flex flex-col" style={{ gap: du(6) }}>
          <h1 style={displayType(44)}>{t('assign.title')}</h1>
          {/* Said once, so the numbered badges are not a puzzle. */}
          <p style={{ fontSize: `max(0.875rem, ${du(18)})`, fontWeight: 600, color: TEXT.secondary }}>
            {micRunSentence(t, claimable)}
          </p>
        </div>
      </motion.header>

      {/* The scrolling band: centred while it fits, scrollable when an eight-
          strong roster meets a small window. A motion.div so the container's
          stagger still reaches the badges through it. */}
      {/* `contents` without side panels: the body sits in the screen's column exactly as it always did. */}
      <div className={hasSidePanels ? 'flex min-h-0 flex-1 gap-6' : 'contents'}>
      {isMedley && <MedleySetupPanel />}
      {shownSong && <SongInfoPanel song={shownSong} />}
      <motion.div
        className={`flex min-h-0 flex-1 flex-col overflow-y-auto${hasSidePanels ? ' min-w-0' : ''}`}
        data-testid="session-assign-body"
      >
        <div className="m-auto flex flex-col items-center gap-6" style={{ padding: edgeClearance }}>
          {players.length === 0 ? (
            <motion.div variants={reduceMotion ? undefined : ITEM_VARIANTS}>
              <div
                className="flex max-w-md flex-col text-center"
                style={{ ...CARD_STYLE, padding: du(40), gap: du(16) }}
                data-testid="session-assign-empty"
              >
                <h2 style={displayType(30)}>{t('assign.empty.title')}</h2>
                <p style={{ fontSize: `max(0.875rem, ${du(18)})`, color: TEXT.secondary }}>
                  {t('assign.empty.description')}
                </p>
                <SessionButton tone="primary" type="button" className="self-center" onClick={() => navigate('players')}>
                  {t('assign.empty.action')}
                </SessionButton>
              </div>
            </motion.div>
          ) : (
            <>
              {/* One column track per badge, with a gutter assignLayout sizes for the
                  selected growth and focus outlines of both neighbours. Each cell
                  is the badge plus its difficulty band: DOM order is badge, then
                  its chip, so Tab and the pad go singer -> difficulty -> next. */}
              <div
                data-testid="session-assign-grid"
                style={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(${grid.columns}, ${grid.badgeSize}px)`,
                  // Rows sit closer than the badges in a row: a row's gap has only one
                  // badge's growth to absorb (see rowGapFor).
                  columnGap: grid.gap,
                  rowGap: grid.rowGap,
                  justifyContent: 'center',
                  justifyItems: 'center',
                  alignItems: 'start',
                }}
              >
                {players.map((player) => {
                  const micNumber = micNumberFor(selectedIds, player.id, claimable)
                  return (
                    <motion.div
                      key={player.id}
                      variants={reduceMotion ? undefined : ITEM_VARIANTS}
                      className="flex flex-col items-center"
                      data-testid="session-assign-cell"
                    >
                      <SelectablePlayerBadge
                        name={player.name}
                        avatarUrl={player.avatarUrl}
                        micNumber={micNumber}
                        micDeviceId={micNumber === null ? null : (slots[micNumber - 1]?.deviceId ?? null)}
                        micChannelIndex={micNumber === null ? 0 : (slots[micNumber - 1]?.channelIndex ?? 0)}
                        micBound={micNumber === null ? true : isConfigured(slots[micNumber - 1])}
                        bindListening={micNumber !== null && binding.listeningFor === micNumber}
                        bindSecondsLeft={binding.secondsLeft}
                        onBindMic={
                          micNumber === null
                            ? undefined
                            : () => {
                                playSfx('click')
                                binding.toggle(micNumber)
                              }
                        }
                        size={grid.badgeSize}
                        disabled={lineupFull && !selectedIds.includes(player.id)}
                        onClick={() => toggle(player.id)}
                      />
                      {/* Reserved whether picked or not, so picking never reflows the grid. */}
                      {micNumber !== null ? (
                        <SingerDifficultyChip
                          playerId={player.id}
                          name={player.name}
                          micNumber={micNumber}
                          badgeSize={grid.badgeSize}
                        />
                      ) : (
                        <span aria-hidden="true" style={{ height: chipRowHeight }} />
                      )}
                    </motion.div>
                  )
                })}
              </div>

              {/* Adding someone who just walked in without leaving the screen (and
                  losing every pick). The full roster form, so they get a real
                  profile; they appear unpicked, because who sings is still a choice. */}
              {isCreating && (
                <motion.div variants={reduceMotion ? undefined : ITEM_VARIANTS}>
                  <div style={{ ...CARD_STYLE, padding: du(32) }} data-testid="session-assign-create">
                    <PlayerForm
                      onCancel={() => setIsCreating(false)}
                      onSubmit={async (input) => {
                        await usePlayersStore.getState().create(input)
                        setIsCreating(false)
                      }}
                    />
                  </div>
                </motion.div>
              )}
            </>
          )}
        </div>
      </motion.div>
      {isMedley && <MedleyScoreboardPanel />}
      {shownSong && <SongRankingPanel songPath={shownSong.path} />}
      </div>

      {players.length > 0 && (
        // Never scrolls and never shrinks: whatever the band above does, Start
        // stays on screen and is the last stop going down.
        <motion.footer
          variants={reduceMotion ? undefined : ITEM_VARIANTS}
          className="flex shrink-0 flex-wrap items-center justify-between gap-4"
          data-testid="session-assign-footer"
        >
          <div className="flex items-center gap-4">
            {!isCreating && (
              <SessionButton type="button" data-testid="session-assign-add-player" onClick={() => setIsCreating(true)}>
                {t('assign.addPlayer')}
              </SessionButton>
            )}
          </div>
          <div className="ml-auto flex items-center gap-4">
            {footerHint && (
              <p
                role="status"
                data-testid={footerHint.id}
                style={{ fontSize: `max(0.8125rem, ${du(15)})`, color: TEXT.secondary }}
              >
                {footerHint.text}
              </p>
            )}
            <SessionButton
              tone="primary"
              type="button"
              sfx="confirm"
              data-testid="session-assign-start"
              disabled={!canStart}
              onClick={() => canStart && assignPlayers(selectedIds.slice(0, maxSingers))}
            >
              {t('assign.start')}
            </SessionButton>
          </div>
        </motion.footer>
      )}

      {/* Which microphone just went to which player: a few seconds, mid-screen. */}
      <MicBindNotice notice={binding.notice} />
    </motion.div>
  )
}
