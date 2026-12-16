import { useCallback, useEffect, useRef, useState } from 'react'
import { usePitchStore } from '../audio/pitchStore'
import { useScoreStore } from '../game/state/useScoreStore'
import { useSceneStore } from '../scenes/sceneStore'
import { getBurstGpuStatus } from '../game/effects/burst/burstRenderer'
import type { TraceStopResult } from '../types/electron-api'
import { copyText } from './copyText'
import { PerfRecorder, createLiveRecorderEnv, type PerfReport, type TraceLink } from './PerfRecorder'
import { formatElapsed, formatReportJson, summarizeReportLine } from './perfReportText'
import { isTraceAvailable, isTracing, onTraceStoppedByMain, startTrace, stopTrace, syncTraceState } from './traceClient'
import { describeWebgl } from './webglInfo'

/** Ctrl+Shift+F9 starts and stops a recording. */
export function isRecorderHotkey(event: Pick<KeyboardEvent, 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey' | 'key'>): boolean {
  return event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey && event.key === 'F9'
}

/** Ctrl+Shift+F10 starts and stops a Chromium trace (with a performance recording alongside, unless one is already running). */
export function isTraceHotkey(event: Pick<KeyboardEvent, 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey' | 'key'>): boolean {
  return event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey && event.key === 'F10'
}

/** How long the result stays on screen. */
const RESULT_MS = 8000
/** A trace's result carries a file path to read and copy, so it stays longer. */
const TRACE_RESULT_MS = 15000

type HostState = { kind: 'idle' } | { kind: 'recording'; elapsedMs: number } | { kind: 'done'; line: string; copied: boolean }

type TraceHostState =
  | { kind: 'idle' }
  | { kind: 'tracing'; elapsedMs: number }
  | { kind: 'saving' }
  | { kind: 'done'; file: string; copied: boolean }
  | { kind: 'error'; message: string }

declare global {
  interface Window {
    /** Start/stop a performance recording from DevTools, and read the last report. */
    __aetherstarPerf?: { start: () => boolean; stop: () => PerfReport | null; last: PerfReport | null }
  }
}

/** What was going on, so a report (and a trace's sidecar) says which scenario it measured. */
function describeSession(): Record<string, unknown> {
  return {
    scene: useSceneStore.getState().current,
    singers: useScoreStore.getState().players.length,
    activeCaptures: Object.keys(usePitchStore.getState().activeCaptures).length,
    // Whether the hit bursts are on the GPU ('ready') or the CSS fallback ('failed'), and what
    // WebGL really is here: a software renderer answers WebGL2 too, only slowly.
    burstLayer: getBurstGpuStatus(),
    webgl: describeWebgl(),
  }
}

/**
 * Records a stretch of play on a packaged build, on request.
 *
 * Press Ctrl+Shift+F9 to start, again to stop: the report (frame-time
 * percentiles, long tasks, heap trend, dropped video frames) is copied to the
 * clipboard as JSON and logged to the console, and a one-line summary shows for
 * a few seconds. Idle, it is a single key listener and renders nothing, so it
 * is safe to ship in every build; a recording is opt-in, and while it runs the
 * only thing it draws is a small label that updates once a second.
 *
 * Ctrl+Shift+F10 does the same with a Chromium trace on top (the desktop app
 * only): for a slow frame the report cannot explain -- garbage collection, the
 * scheduler, the GPU, the video pipeline -- the trace shows what every thread
 * was doing. It starts a performance recording too (unless one is already
 * running), so the report can say which frames were slow and the trace can mark
 * them; stopping the trace stops that recording and the report names the trace
 * file. Opt-in like the rest: nothing is traced until the key is pressed.
 *
 * The dev-only PerfOverlay shows a live readout but does not exist in a
 * production build, which is where the numbers matter.
 */
export function PerfRecorderHost() {
  const recorderRef = useRef<PerfRecorder | null>(null)
  const lastReportRef = useRef<PerfReport | null>(null)
  const traceLinkRef = useRef<TraceLink | null>(null)
  /** True when the trace started the recording, so stopping the trace stops it too. */
  const traceOwnsRecorderRef = useRef(false)
  const traceBusyRef = useRef(false)
  const traceStartedAtRef = useRef(0)
  const [state, setState] = useState<HostState>({ kind: 'idle' })
  const [traceState, setTraceState] = useState<TraceHostState>({ kind: 'idle' })

  const recorder = useCallback((): PerfRecorder => {
    recorderRef.current ??= new PerfRecorder(createLiveRecorderEnv(describeSession))
    return recorderRef.current
  }, [])

  const start = useCallback((): boolean => {
    const started = recorder().start()
    if (started) setState({ kind: 'recording', elapsedMs: 0 })
    return started
  }, [recorder])

  /** Names the trace that ran alongside, if one overlapped this recording, then shows and copies the report. */
  const publish = useCallback((report: PerfReport): PerfReport => {
    const link = traceLinkRef.current
    if (link && (link.active || (link.stoppedAtEpochMs ?? 0) >= report.startedAtEpochMs)) report.trace = { ...link }
    lastReportRef.current = report
    if (typeof window !== 'undefined' && window.__aetherstarPerf) window.__aetherstarPerf.last = report
    const json = formatReportJson(report)
    console.info('[perf-report]', json)
    const line = summarizeReportLine(report)
    setState({ kind: 'done', line, copied: false })
    void copyText(json).then((copied) => {
      setState((current) => (current.kind === 'done' && current.line === line ? { kind: 'done', line, copied } : current))
    })
    return report
  }, [])

  const stop = useCallback((): PerfReport | null => {
    const report = recorder().stop()
    return report ? publish(report) : null
  }, [recorder, publish])

  const toggle = useCallback(() => {
    if (recorder().isRecording) stop()
    else start()
  }, [recorder, start, stop])

  /** Shows where a finished trace went, and ends the recording the trace started. */
  const finishTrace = useCallback(
    (result: TraceStopResult, report: PerfReport | null) => {
      const link = traceLinkRef.current
      if (result.ok) {
        const saved = result.result
        traceLinkRef.current = {
          id: saved.id,
          active: false,
          preset: saved.preset,
          startedAtEpochMs: saved.startedAtEpochMs,
          stoppedAtEpochMs: saved.stoppedAtEpochMs,
          file: saved.file,
          sizeBytes: saved.sizeBytes,
        }
        console.info('[perf-trace] saved', saved.file, `(${(saved.sizeBytes / 1048576).toFixed(1)} MB)`)
        setTraceState({ kind: 'done', file: saved.file, copied: false })
        void copyText(saved.file).then((copied) => {
          setTraceState((current) => (current.kind === 'done' && current.file === saved.file ? { kind: 'done', file: saved.file, copied } : current))
        })
      } else {
        traceLinkRef.current = link ? { ...link, active: false } : null
        console.warn('[perf-trace] not saved:', result.message)
        setTraceState({ kind: 'error', message: result.message })
      }
      // The recording the trace started ends with it, and its report now names the file.
      if (traceOwnsRecorderRef.current) {
        traceOwnsRecorderRef.current = false
        const pending = report ?? recorder().stop()
        if (pending) publish(pending)
      }
    },
    [recorder, publish],
  )

  const toggleTrace = useCallback(async () => {
    if (traceBusyRef.current) return
    traceBusyRef.current = true
    try {
      if (isTracing()) {
        setTraceState({ kind: 'saving' })
        // The recording stops first: saving a trace takes seconds and would otherwise end up in its numbers.
        const report = traceOwnsRecorderRef.current ? recorder().stop() : null
        finishTrace(await stopTrace(describeSession()), report)
        return
      }
      if (!isTraceAvailable()) {
        setTraceState({ kind: 'error', message: 'Tracing is only available in the desktop app.' })
        return
      }
      const result = await startTrace(describeSession())
      if (!result.ok) {
        setTraceState({ kind: 'error', message: result.message })
        return
      }
      traceLinkRef.current = {
        id: result.status.id ?? '',
        active: true,
        preset: result.status.preset,
        startedAtEpochMs: result.status.startedAtEpochMs ?? Date.now(),
      }
      traceOwnsRecorderRef.current = !recorder().isRecording
      if (traceOwnsRecorderRef.current) start()
      traceStartedAtRef.current = Date.now()
      setTraceState({ kind: 'tracing', elapsedMs: 0 })
    } finally {
      traceBusyRef.current = false
    }
  }, [recorder, start, finishTrace])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isRecorderHotkey(event)) {
        event.preventDefault()
        toggle()
      } else if (isTraceHotkey(event)) {
        event.preventDefault()
        void toggleTrace()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    window.__aetherstarPerf = { start, stop, last: lastReportRef.current }
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      delete window.__aetherstarPerf
      // Leaving mid-recording must not leave a frame loop running.
      recorderRef.current?.stop()
    }
  }, [toggle, toggleTrace, start, stop])

  // The main process stops a forgotten trace by itself at its time limit; the page just shows where it went.
  useEffect(
    () =>
      onTraceStoppedByMain((result) => {
        if (traceBusyRef.current) return
        finishTrace(result, null)
      }),
    [finishTrace],
  )

  // A page that reloaded while the main process was still tracing picks the label up again.
  useEffect(() => {
    let cancelled = false
    void syncTraceState().then((on) => {
      if (on && !cancelled) {
        traceStartedAtRef.current = Date.now()
        setTraceState((current) => (current.kind === 'idle' ? { kind: 'tracing', elapsedMs: 0 } : current))
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  // The timer on the label: once a second, only while recording.
  const recording = state.kind === 'recording'
  useEffect(() => {
    if (!recording) return
    const interval = window.setInterval(() => {
      setState((current) => (current.kind === 'recording' ? { kind: 'recording', elapsedMs: recorderRef.current?.elapsedMs ?? 0 } : current))
    }, 1000)
    return () => window.clearInterval(interval)
  }, [recording])

  const tracingNow = traceState.kind === 'tracing'
  useEffect(() => {
    if (!tracingNow) return
    const interval = window.setInterval(() => {
      setTraceState((current) => (current.kind === 'tracing' ? { kind: 'tracing', elapsedMs: Date.now() - traceStartedAtRef.current } : current))
    }, 1000)
    return () => window.clearInterval(interval)
  }, [tracingNow])

  // The results go away by themselves.
  useEffect(() => {
    if (state.kind !== 'done') return
    const timer = window.setTimeout(() => setState({ kind: 'idle' }), RESULT_MS)
    return () => window.clearTimeout(timer)
  }, [state])

  useEffect(() => {
    if (traceState.kind !== 'done' && traceState.kind !== 'error') return
    const timer = window.setTimeout(() => setTraceState({ kind: 'idle' }), TRACE_RESULT_MS)
    return () => window.clearTimeout(timer)
  }, [traceState])

  if (state.kind === 'idle' && traceState.kind === 'idle') return null

  return (
    <div className="pointer-events-none fixed bottom-2 right-2 z-[9999] flex max-w-[90vw] flex-col items-end gap-1 font-mono text-xs text-white">
      {traceState.kind !== 'idle' && (
        <div role="status" data-testid="perf-trace" data-state={traceState.kind} className="rounded bg-black/75 px-2 py-1">
          {traceState.kind === 'tracing' && (
            <>
              <span className="text-red-400">{'\u25cf'} TRACE</span> {formatElapsed(traceState.elapsedMs)} (Ctrl+Shift+F10 to stop and save)
            </>
          )}
          {traceState.kind === 'saving' && <>Saving trace… (can take a few seconds)</>}
          {traceState.kind === 'done' && (
            <>
              Trace saved: {traceState.file}
              {traceState.copied ? ' \u00b7 path copied' : ''}
            </>
          )}
          {traceState.kind === 'error' && <>Trace failed: {traceState.message}</>}
        </div>
      )}
      {state.kind !== 'idle' && (
        <div role="status" data-testid="perf-recorder" data-state={state.kind} className="rounded bg-black/75 px-2 py-1">
          {state.kind === 'recording' ? (
            <>
              <span className="text-red-400">{'\u25cf'} REC</span> {formatElapsed(state.elapsedMs)} (Ctrl+Shift+F9 to stop)
            </>
          ) : (
            <>
              {state.line}
              {state.copied ? ' \u00b7 report copied' : ''}
            </>
          )}
        </div>
      )}
    </div>
  )
}
