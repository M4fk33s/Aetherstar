import { useCallback, useEffect, useRef, useState } from 'react'
import { usePitchStore } from '../audio/pitchStore'
import { logCrash } from '../diagnostics/log'
import { channelLabel } from '../multiplayer/channelLabels'
import { candidateInputs, listenForSteadyTone, releaseListenedInput, type InputCandidate } from '../multiplayer/micBinding'
import { captureKeyOfSlot } from '../multiplayer/captureKey'
import { useMicSlotStore } from '../multiplayer/store'
import { useAppPreferencesStore } from '../settings/appPreferencesStore'

/** How long the "linked" / "not heard" message stays in the middle of the screen. */
export const NOTICE_MS = 3500

/** What just happened, for the message in the middle of the screen. */
export type BindNotice =
  | {
      id: number
      kind: 'linked'
      /** The mic number the singer holds: "Player N". */
      playerNumber: number
      /** The microphone that was found: its device, and which channel of it if there are several. */
      micName: string
      /** Other singers' mic numbers that were on that input and have lost it. */
      lostPlayers: number[]
    }
  | {
      id: number
      kind: 'none'
      playerNumber: number
      /** How long a note has to be held (Settings), so the message can say how long to try. */
      holdSeconds: number
      /** Listened in tap-to-identify mode, so the hint asks for a tap instead of a note. */
      tap: boolean
    }

/** `Omit` that keeps each member of a union whole, so `micName` survives on the "linked" one. */
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

export interface MicBinding {
  /** The mic number being linked right now, or null. */
  listeningFor: number | null
  /** Seconds left to sing, or null while the inputs are still being opened. */
  secondsLeft: number | null
  notice: BindNotice | null
  /** Start linking `micNumber`; pressing the same one again cancels it, another one switches to it. */
  toggle: (micNumber: number) => void
  cancel: () => void
}

/** "Blue Yeti", or "Interface \u00b7 In 2" when the device has several channels to tell apart. */
export function micDisplayName(input: Pick<InputCandidate, 'deviceName' | 'channelCount' | 'channelIndex'>): string {
  return input.channelCount > 1
    ? `${input.deviceName} \u00b7 ${channelLabel(input.channelCount, input.channelIndex)}`
    : input.deviceName
}

/**
 * Linking a microphone to a picked singer by sound.
 *
 * Press a singer's "Player N" button and sing: the app listens to every input
 * for up to ten seconds, and the first one to hold a steady note for three
 * seconds becomes that mic's input -- written through the same store Settings
 * edits, so the configuration is exactly what Settings would show. If another
 * mic was on that input it is cleared (see `bindSlotToInput`).
 *
 * One listen at a time: starting another cancels the one running. `heldSlots`
 * are the mic numbers the picked singers hold, so a mic taken away from one of
 * them keeps its number while they link a new one.
 */
export function useMicBinding(heldSlots: readonly number[]): MicBinding {
  const [listeningFor, setListeningFor] = useState<number | null>(null)
  const [deadline, setDeadline] = useState<number | null>(null)
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null)
  const [notice, setNotice] = useState<BindNotice | null>(null)

  const controllerRef = useRef<AbortController | null>(null)
  const listeningForRef = useRef<number | null>(null)
  /** The listen in flight, so a new one waits for its captures to be put back before opening its own. */
  const runRef = useRef<Promise<void>>(Promise.resolve())
  const noticeIdRef = useRef(0)
  const heldRef = useRef(heldSlots)
  useEffect(() => {
    heldRef.current = heldSlots
  })

  const idle = useCallback(() => {
    controllerRef.current = null
    listeningForRef.current = null
    setListeningFor(null)
    setDeadline(null)
    setSecondsLeft(null)
  }, [])

  const cancel = useCallback(() => {
    controllerRef.current?.abort()
    idle()
  }, [idle])

  const start = useCallback(
    (micNumber: number) => {
      const previous = runRef.current
      controllerRef.current?.abort()
      const controller = new AbortController()
      controllerRef.current = controller
      listeningForRef.current = micNumber
      setListeningFor(micNumber)
      setDeadline(null)
      setSecondsLeft(null)
      setNotice(null)

      const current = () => controllerRef.current === controller
      // Read as the listen starts: changing a setting never disturbs one that is already running.
      const {
        micTapToIdentify: tap,
        micLinkHoldSeconds: holdSeconds,
        micLinkConfidence: minConfidence,
      } = useAppPreferencesStore.getState()
      const finish = (next: DistributiveOmit<BindNotice, 'id'>) => {
        if (!current()) return
        idle()
        setNotice({ ...next, id: (noticeIdRef.current += 1) } as BindNotice)
      }

      runRef.current = (async () => {
        // The listen this replaces puts its captures back first; otherwise it
        // would close the ones this one has just opened.
        await previous
        if (!current()) return
        try {
          try {
            await usePitchStore.getState().refreshDevices()
          } catch {
            // A device list that cannot be refreshed is still a device list.
          }
          if (!current()) return

          const candidates = candidateInputs(usePitchStore.getState().devices)
          if (candidates.length === 0) return finish({ kind: 'none', playerNumber: micNumber, holdSeconds, tap })

          const result = await listenForSteadyTone({
            candidates,
            tap,
            signal: controller.signal,
            tone: { holdMs: holdSeconds * 1000, minConfidence },
            onListening: (startedAt, timeoutMs) => {
              if (current()) setDeadline(startedAt + timeoutMs)
            },
          })
          if (!current() || result.status === 'aborted') return
          if (result.status === 'timeout') return finish({ kind: 'none', playerNumber: micNumber, holdSeconds, tap })

          const { input } = result
          try {
            const { clearedSlots } = await useMicSlotStore
              .getState()
              .bindSlotToInput(micNumber, input.deviceId, input.channelIndex, heldRef.current)
            finish({
              kind: 'linked',
              playerNumber: micNumber,
              micName: micDisplayName(input),
              // Only the ones someone is holding: an empty mic losing its input is not news.
              lostPlayers: clearedSlots.filter((slot) => slot !== micNumber && heldRef.current.includes(slot)),
            })
          } catch (error) {
            logCrash('assign:bind-mic', error, { micNumber, input: input.key })
            const usedKeys = useMicSlotStore
              .getState()
              .slots.map((slot) => captureKeyOfSlot(slot))
              .filter((key): key is string => key !== null)
            await releaseListenedInput(input, usedKeys)
            finish({ kind: 'none', playerNumber: micNumber, holdSeconds, tap })
          }
        } catch (error) {
          logCrash('assign:listen-for-mic', error, { micNumber })
          finish({ kind: 'none', playerNumber: micNumber, holdSeconds, tap })
        }
      })()
    },
    [idle],
  )

  const toggle = useCallback(
    (micNumber: number) => {
      if (listeningForRef.current === micNumber) cancel()
      else start(micNumber)
    },
    [cancel, start],
  )

  // The countdown the button shows: whole seconds, set only when they change.
  useEffect(() => {
    if (deadline === null) return
    const tick = () => {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
      setSecondsLeft((previous) => (previous === left ? previous : left))
    }
    tick()
    const interval = setInterval(tick, 250)
    return () => clearInterval(interval)
  }, [deadline])

  // The message goes away by itself.
  useEffect(() => {
    if (notice === null) return
    const id = notice.id
    const timer = setTimeout(() => setNotice((shown) => (shown?.id === id ? null : shown)), NOTICE_MS)
    return () => clearTimeout(timer)
  }, [notice])

  // Leaving the screen ends the listen and puts the inputs back.
  useEffect(() => {
    return () => controllerRef.current?.abort()
  }, [])

  return { listeningFor, secondsLeft, notice, toggle, cancel }
}
