/**
 * Finding the microphone someone is singing into: which input holds one steady
 * note for long enough that it can only be a person on purpose. (How long, and
 * how sure the detector has to be of each frame, are settings; the defaults
 * here are the app's, from micLinkDefaults.ts.)
 *
 * Pure, with no audio, no timers and no store -- it is fed pitch samples and
 * asked who has won, so every rule that decides *which* mic is picked is
 * asserted directly. The listening itself (starting the captures, polling,
 * the timeout) is micBinding.ts.
 */

import { MIC_LINK_CONFIDENCE_DEFAULT, MIC_LINK_HOLD_DEFAULT_SECONDS } from './micLinkDefaults'

export interface SteadyToneConfig {
  /** How long one note has to hold, ms. */
  holdMs: number
  /**
   * The longest silence a held note may have in it, ms. A breath, a consonant
   * or one dropped analysis frame must not restart the count, but a pause that
   * is really a stop must.
   */
  maxGapMs: number
  /**
   * How far the pitch may wander from the note's running average, in semitones.
   * Vibrato and ordinary drift on a sustained note stay well inside this; a
   * different note does not, and starts a new run.
   */
  toleranceSemitones: number
  /**
   * Frames the pitch detector is less sure of than this are not counted. A
   * setting (Settings > Audio & Mics > Microphone selection): lower forgives a
   * breathy or quiet voice, higher insists on a cleaner note.
   */
  minConfidence: number
  /**
   * Frames quieter than this (RMS amplitude, 0..1) are not counted: room tone
   * and a distant voice are not someone singing into this mic. About -40 dBFS.
   */
  minRms: number
  /**
   * When one input reaches `holdMs`, any other that has held for at least this
   * share of it is still in the running, and the louder wins. One voice reaches
   * every mic in a room; the mic it is being sung *into* is the loudest.
   */
  contenderShare: number
}

export const DEFAULT_STEADY_TONE: SteadyToneConfig = {
  holdMs: MIC_LINK_HOLD_DEFAULT_SECONDS * 1000,
  maxGapMs: 350,
  toleranceSemitones: 0.8,
  minConfidence: MIC_LINK_CONFIDENCE_DEFAULT,
  minRms: 0.01,
  contenderShare: 0.6,
}

/** One analysis frame from one input. */
export interface ToneSample {
  /** When the frame was taken, ms. */
  t: number
  hz: number
  confidence: number
  /** Level of the frame, 0..1. Left out by sources that do not report it; those frames are not filtered on level. */
  rms?: number
}

export function hzToMidi(hz: number): number {
  return 69 + 12 * Math.log2(hz / 440)
}

interface Run {
  startT: number
  lastT: number
  meanMidi: number
  frames: number
  rmsSum: number
}

export interface SteadyToneDetector {
  /** Offer one frame from the input called `key`. Frames that do not qualify are ignored (and do not extend a run). */
  feed: (key: string, sample: ToneSample) => void
  /** The input that has won as of `now`, or null if none has held a note for long enough yet. */
  winner: (now: number) => string | null
  /** How long `key` has been holding its current note, ms (0 if it is not). */
  heldMs: (key: string, now: number) => number
  reset: () => void
}

export function createSteadyToneDetector(overrides: Partial<SteadyToneConfig> = {}): SteadyToneDetector {
  const config = { ...DEFAULT_STEADY_TONE, ...overrides }
  const runs = new Map<string, Run>()

  const alive = (run: Run, now: number) => now - run.lastT <= config.maxGapMs
  const span = (run: Run) => run.lastT - run.startT

  return {
    feed(key, sample) {
      if (!Number.isFinite(sample.hz) || sample.hz <= 0) return
      if (!(sample.confidence >= config.minConfidence)) return
      if (sample.rms !== undefined && !(sample.rms >= config.minRms)) return

      const midi = hzToMidi(sample.hz)
      const run = runs.get(key)
      const continues =
        run !== undefined &&
        sample.t >= run.lastT &&
        sample.t - run.lastT <= config.maxGapMs &&
        Math.abs(midi - run.meanMidi) <= config.toleranceSemitones

      if (run && continues) {
        run.frames += 1
        run.meanMidi += (midi - run.meanMidi) / run.frames
        run.rmsSum += sample.rms ?? 0
        run.lastT = sample.t
        return
      }
      runs.set(key, { startT: sample.t, lastT: sample.t, meanMidi: midi, frames: 1, rmsSum: sample.rms ?? 0 })
    },

    winner(now) {
      const live = [...runs.entries()].filter(([, run]) => alive(run, now))
      if (!live.some(([, run]) => span(run) >= config.holdMs)) return null

      const contenders = live.filter(([, run]) => span(run) >= config.holdMs * config.contenderShare)
      let best: [string, Run] | null = null
      const meanLevel = (run: Run) => run.rmsSum / run.frames
      for (const entry of contenders) {
        if (best === null) {
          best = entry
          continue
        }
        const louder = meanLevel(entry[1]) - meanLevel(best[1])
        // Equal levels (sources without one report 0 for all): the longer hold wins.
        if (louder > 1e-9 || (Math.abs(louder) <= 1e-9 && span(entry[1]) > span(best[1]))) best = entry
      }
      return best ? best[0] : null
    },

    heldMs(key, now) {
      const run = runs.get(key)
      return run && alive(run, now) ? span(run) : 0
    },

    reset() {
      runs.clear()
    },
  }
}
