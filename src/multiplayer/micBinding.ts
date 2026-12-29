/**
 * "Which microphone is this?": listen to every input at once and see which one
 * is being sung into.
 *
 * The decision itself -- a steady note held long enough, the loudest mic when
 * one voice reaches several -- is steadyTone.ts. This is the part that touches
 * the world: open a capture on every input that is not already open, watch
 * them for a few seconds, and put back the ones it opened. The audio side
 * (`ListenEnv`) is a parameter so the whole listen can be run against a fake
 * clock and fake captures.
 */
import { freshLatestPitch, getCaptureStream, usePitchStore } from '../audio/pitchStore'
import type { AudioDevice } from '../audio/types'
import { formatCaptureKey } from './captureKey'
import { createSteadyToneDetector, DEFAULT_STEADY_TONE, type SteadyToneConfig } from './steadyTone'
import { CONFIDENCE_THRESHOLD } from './useTapToIdentify'
import { MIC_SLOT_COUNT } from './types'

/** The longest a listen lasts, start to finish. */
export const BIND_TIMEOUT_MS = 10_000
/** How often the inputs are looked at. Fine enough for a 3s note; coarse enough to be free. */
export const BIND_POLL_MS = 40
/** Tap to identify ignores this long at the start, so the button's own click sound cannot win. */
export const TAP_SETTLE_MS = 400

/** A rig has eight physical inputs, so no device is asked about more channels than that. */
const MAX_CHANNELS_PER_DEVICE = MIC_SLOT_COUNT
/** Opening a capture per channel is real work; a hall of sixty-four channels is not what this is for. */
const MAX_CANDIDATES = 16

/** One physical input that might be the one being sung into. */
export interface InputCandidate {
  /** The capture key: what the audio layer opens, and what a mic slot stores. */
  key: string
  deviceId: string
  channelIndex: number
  deviceName: string
  /** The device's channel count, for naming the channel. */
  channelCount: number
}

/** Every channel of every device, capped, as the inputs to listen to. */
export function candidateInputs(devices: readonly AudioDevice[]): InputCandidate[] {
  const candidates: InputCandidate[] = []
  for (const device of devices) {
    const channels = Math.min(Math.max(1, Math.floor(device.channelCount) || 1), MAX_CHANNELS_PER_DEVICE)
    for (let channelIndex = 0; channelIndex < channels; channelIndex += 1) {
      if (candidates.length >= MAX_CANDIDATES) return candidates
      candidates.push({
        key: formatCaptureKey(device.id, channelIndex),
        deviceId: device.id,
        channelIndex,
        deviceName: device.name,
        channelCount: device.channelCount,
      })
    }
  }
  return candidates
}

/** The latest pitched frame of an input, as far as listening needs it. */
export interface HeardPitch {
  hz: number
  confidence: number
  rms?: number
}

/** Everything a listen needs from the outside world. */
export interface ListenEnv {
  now: () => number
  isCapturing: (key: string) => boolean
  startCapture: (key: string) => Promise<void>
  stopCapture: (key: string) => Promise<void>
  /** The most recent pitched frame of `key` if it is fresh, else null. The same object until a newer frame arrives. */
  latestPitch: (key: string, now: number) => HeardPitch | null
}

export const liveListenEnv: ListenEnv = {
  now: () => Date.now(),
  isCapturing: (key) => key in usePitchStore.getState().activeCaptures,
  startCapture: (key) => Promise.resolve(usePitchStore.getState().startCapture(key)),
  stopCapture: (key) => Promise.resolve(usePitchStore.getState().stopCapture(key)),
  latestPitch: (key, now) => {
    const stream = getCaptureStream(key)
    return stream ? freshLatestPitch(stream, now) : null
  },
}

export interface ListenOptions {
  candidates: readonly InputCandidate[]
  timeoutMs?: number
  /** Aborting ends the listen at once and puts everything back. */
  signal?: AbortSignal
  tone?: Partial<SteadyToneConfig>
  /** Tap to identify: the first input to hear a sound wins, with no note to hold (`tone` is not used). */
  tap?: boolean
  /** Called once the inputs are open and the clock is running: the moment the countdown starts. */
  onListening?: (startedAt: number, timeoutMs: number) => void
}

export type ListenResult =
  | { status: 'found'; input: InputCandidate }
  | { status: 'timeout' }
  | { status: 'aborted' }

/**
 * Listen to `candidates` until one holds a steady note, `timeoutMs` passes, or
 * the signal aborts.
 *
 * Captures that were already running (the configured mics, held by the screen)
 * are left alone. Captures this opened are closed again -- except the winner's:
 * the caller is about to point a mic slot at it, and the mic-slot store will
 * adopt a running capture rather than churn it (see `releaseListenedInput` for
 * the failure case).
 */
export async function listenForSteadyTone(options: ListenOptions, env: ListenEnv = liveListenEnv): Promise<ListenResult> {
  const { candidates, timeoutMs = BIND_TIMEOUT_MS, signal, tone, tap, onListening } = options
  if (signal?.aborted) return { status: 'aborted' }

  const opened = candidates.filter((candidate) => !env.isCapturing(candidate.key))
  await Promise.all(opened.map((candidate) => env.startCapture(candidate.key).catch(() => {})))

  const putBack = async (except: string | null) => {
    await Promise.all(
      opened.filter((candidate) => candidate.key !== except).map((candidate) => env.stopCapture(candidate.key).catch(() => {})),
    )
  }

  if (signal?.aborted) {
    await putBack(null)
    return { status: 'aborted' }
  }

  const detector = createSteadyToneDetector(tone)
  const lastHeard = new Map<string, HeardPitch>()
  const startedAt = env.now()
  onListening?.(startedAt, timeoutMs)

  return new Promise<ListenResult>((resolve) => {
    let timer: ReturnType<typeof setTimeout> | null = null
    let settled = false

    const settle = (result: ListenResult) => {
      if (settled) return
      settled = true
      if (timer !== null) clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      void putBack(result.status === 'found' ? result.input.key : null).then(() => resolve(result))
    }
    const onAbort = () => settle({ status: 'aborted' })
    signal?.addEventListener('abort', onAbort)

    const poll = () => {
      if (settled) return
      const now = env.now()
      // Tap to identify: the loudest input that hears something in this pass.
      let tapped: InputCandidate | undefined
      let tappedLevel = -1
      for (const candidate of candidates) {
        const heard = env.latestPitch(candidate.key, now)
        // A frame is only news once: the stream keeps handing back the last one until a newer arrives.
        if (!heard || lastHeard.get(candidate.key) === heard) continue
        lastHeard.set(candidate.key, heard)
        if (tap) {
          if (now - startedAt < TAP_SETTLE_MS) continue
          // The same certainty as Settings' tap to identify, plus a level floor against room noise.
          if (heard.confidence < CONFIDENCE_THRESHOLD) continue
          if (heard.rms !== undefined && heard.rms < DEFAULT_STEADY_TONE.minRms) continue
          if ((heard.rms ?? 0) > tappedLevel) {
            tapped = candidate
            tappedLevel = heard.rms ?? 0
          }
          continue
        }
        // Stamped with this clock, not the frame's own: the run is timed against `now` below.
        detector.feed(candidate.key, { t: now, hz: heard.hz, confidence: heard.confidence, rms: heard.rms })
      }

      const winnerKey = detector.winner(now)
      const input = tap ? tapped : candidates.find((candidate) => candidate.key === winnerKey)
      if (input) return settle({ status: 'found', input })
      if (now - startedAt >= timeoutMs) return settle({ status: 'timeout' })
      timer = setTimeout(poll, BIND_POLL_MS)
    }
    poll()
  })
}

/**
 * Close the capture of a winner that was never put to use (the slot write
 * failed), unless a configured mic is running on it.
 */
export async function releaseListenedInput(
  input: InputCandidate,
  stillUsedKeys: readonly string[],
  env: Pick<ListenEnv, 'stopCapture'> = liveListenEnv,
): Promise<void> {
  if (stillUsedKeys.includes(input.key)) return
  await env.stopCapture(input.key).catch(() => {})
}
