import type { TraceResult, TraceStartResult, TraceStopResult } from '../types/electron-api'

/**
 * The page's side of the opt-in Chromium trace (Ctrl+Shift+F10; the recorder
 * itself lives in the main process, electron/diagnostics/trace-recorder.cjs).
 *
 * Its job beyond starting and stopping is to make the trace and the performance
 * recorder line up: while a trace runs it puts three kinds of user-timing marks
 * *into the trace* (they are tiny, and `blink.user_timing` is one of its
 * categories) -- `aetherstar:trace-start`, `aetherstar:trace-stop`, and an
 * `aetherstar:severe-frame` span for every frame the recorder sees that took
 * 50 ms or more -- so in Perfetto a slow frame can be searched for by name and
 * the trace's own threads read from there.
 *
 * Off, every function here is a flag test or a missing-API check.
 */

/** A frame at least this long is a "severe" one worth finding in the trace. */
export const SEVERE_FRAME_MS = 50

export interface SevereFrame {
  /** `performance.now()` at the start and end of the frame. */
  startMs: number
  endMs: number
  /** Wall-clock time the frame ended. */
  epochMs: number
}

let tracing = false

function traceApi() {
  return typeof window === 'undefined' ? undefined : window.api?.trace
}

/** Whether this host can trace at all (the Electron app; not a browser tab or a test). */
export function isTraceAvailable(): boolean {
  return traceApi() !== undefined
}

/** Whether a trace is recording right now, as far as this page knows. */
export function isTracing(): boolean {
  return tracing
}

function unavailable(): { ok: false; reason: string; message: string } {
  return { ok: false, reason: 'unavailable', message: 'Tracing is only available in the desktop app.' }
}

function mark(name: string, detail?: Record<string, unknown>): void {
  try {
    performance.mark(name, detail ? { detail } : undefined)
  } catch {
    // A mark is a convenience, never a reason to fail.
  }
}

/** Reads the main process's state, for a page that reloaded while a trace was running. */
export async function syncTraceState(): Promise<boolean> {
  const api = traceApi()
  if (!api) return false
  try {
    tracing = (await api.status()).state === 'recording'
  } catch {
    tracing = false
  }
  return tracing
}

export async function startTrace(context: Record<string, unknown> = {}): Promise<TraceStartResult> {
  const api = traceApi()
  if (!api) return unavailable()
  try {
    const result = await api.start(context)
    if (result.ok) {
      tracing = true
      mark('aetherstar:trace-start', { id: result.status.id, startedAtEpochMs: result.status.startedAtEpochMs })
    }
    return result
  } catch (error) {
    return { ok: false, reason: 'start-failed', message: error instanceof Error ? error.message : String(error) }
  }
}

export async function stopTrace(context: Record<string, unknown> = {}): Promise<TraceStopResult> {
  const api = traceApi()
  if (!api) return unavailable()
  // Before the call, so it is inside the trace that is about to be written.
  mark('aetherstar:trace-stop')
  try {
    const result = await api.stop(context)
    tracing = false
    return result
  } catch (error) {
    tracing = false
    return { ok: false, reason: 'stop-failed', message: error instanceof Error ? error.message : String(error) }
  }
}

/** The main process stopped the trace by itself (its time limit). @returns unsubscribe */
export function onTraceStoppedByMain(callback: (result: TraceStopResult) => void): () => void {
  const api = traceApi()
  if (!api) return () => {}
  return api.onStopped((result) => {
    tracing = false
    callback(result)
  })
}

/** Called for every frame the performance recorder sees at or over SEVERE_FRAME_MS; does nothing unless a trace runs. */
export function markSevereFrame(frame: SevereFrame): void {
  if (!tracing) return
  const ms = frame.endMs - frame.startMs
  try {
    performance.measure('aetherstar:severe-frame', { start: frame.startMs, end: frame.endMs, detail: { ms: Math.round(ms * 10) / 10 } })
  } catch {
    // Nothing to do: the sidecar still has it.
  }
  traceApi()?.mark({ kind: 'severe-frame', epochMs: frame.epochMs, ms })
}

export type { TraceResult }
