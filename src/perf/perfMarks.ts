/**
 * A tiny timeline of what the app was doing, for the performance recorder.
 *
 * A slow frame on its own says *when* but not *what*. The recorder switches
 * this on for the length of a recording; the app drops a mark at the moments
 * that matter (a pitched note starting, a hit judged, a verdict shown, a sound
 * played), and the report then lists the marks around each slow frame.
 *
 * Off -- which is nearly always -- `perfMark` is one boolean test.
 */
import { isTracing } from './traceClient'

export interface PerfMark {
  /** `performance.now()` when it happened. */
  t: number
  name: string
}

const MAX_MARKS = 400

let recording = false
let marks: PerfMark[] = []

export function setPerfMarksRecording(on: boolean): void {
  recording = on
  if (on) marks = []
}

export function perfMark(name: string): void {
  if (!recording) return
  marks.push({ t: performance.now(), name })
  if (marks.length > MAX_MARKS) marks.splice(0, marks.length - MAX_MARKS)
  // While a Chromium trace runs the same moments go into it, so a slow frame in the trace can be
  // read against what the game had just done (`aetherstar:hit:good`, `aetherstar:sfx:hitGood`, ...).
  if (isTracing()) {
    try {
      performance.mark(`aetherstar:${name}`)
    } catch {
      // A mark is never a reason to fail.
    }
  }
}

export function readPerfMarks(): PerfMark[] {
  return marks.slice()
}
