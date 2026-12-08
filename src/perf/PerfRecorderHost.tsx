import { useCallback, useEffect, useRef, useState } from 'react'
import { usePitchStore } from '../audio/pitchStore'
import { useScoreStore } from '../game/state/useScoreStore'
import { useSceneStore } from '../scenes/sceneStore'
import { copyText } from './copyText'
import { PerfRecorder, createLiveRecorderEnv, type PerfReport } from './PerfRecorder'
import { formatElapsed, formatReportJson, summarizeReportLine } from './perfReportText'

/** Ctrl+Shift+F9 starts and stops a recording. */
export function isRecorderHotkey(event: Pick<KeyboardEvent, 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey' | 'key'>): boolean {
  return event.ctrlKey && event.shiftKey && !event.altKey && !event.metaKey && event.key === 'F9'
}

/** How long the result stays on screen. */
const RESULT_MS = 8000

type HostState = { kind: 'idle' } | { kind: 'recording'; elapsedMs: number } | { kind: 'done'; line: string; copied: boolean }

declare global {
  interface Window {
    /** Start/stop a performance recording from DevTools, and read the last report. */
    __aetherstarPerf?: { start: () => boolean; stop: () => PerfReport | null; last: PerfReport | null }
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
 * The dev-only PerfOverlay shows a live readout but does not exist in a
 * production build, which is where the numbers matter.
 */
export function PerfRecorderHost() {
  const recorderRef = useRef<PerfRecorder | null>(null)
  const lastReportRef = useRef<PerfReport | null>(null)
  const [state, setState] = useState<HostState>({ kind: 'idle' })

  const recorder = useCallback((): PerfRecorder => {
    recorderRef.current ??= new PerfRecorder(
      createLiveRecorderEnv(() => ({
        // What was going on, so a report says which scenario it measured.
        scene: useSceneStore.getState().current,
        singers: useScoreStore.getState().players.length,
        activeCaptures: Object.keys(usePitchStore.getState().activeCaptures).length,
      })),
    )
    return recorderRef.current
  }, [])

  const start = useCallback((): boolean => {
    const started = recorder().start()
    if (started) setState({ kind: 'recording', elapsedMs: 0 })
    return started
  }, [recorder])

  const stop = useCallback((): PerfReport | null => {
    const report = recorder().stop()
    if (!report) return null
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
  }, [recorder])

  const toggle = useCallback(() => {
    if (recorder().isRecording) stop()
    else start()
  }, [recorder, start, stop])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isRecorderHotkey(event)) return
      event.preventDefault()
      toggle()
    }
    window.addEventListener('keydown', onKeyDown)
    window.__aetherstarPerf = { start, stop, last: lastReportRef.current }
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      delete window.__aetherstarPerf
      // Leaving mid-recording must not leave a frame loop running.
      recorderRef.current?.stop()
    }
  }, [toggle, start, stop])

  // The timer on the label: once a second, only while recording.
  const recording = state.kind === 'recording'
  useEffect(() => {
    if (!recording) return
    const interval = window.setInterval(() => {
      setState((current) => (current.kind === 'recording' ? { kind: 'recording', elapsedMs: recorderRef.current?.elapsedMs ?? 0 } : current))
    }, 1000)
    return () => window.clearInterval(interval)
  }, [recording])

  // The result goes away by itself.
  useEffect(() => {
    if (state.kind !== 'done') return
    const timer = window.setTimeout(() => setState({ kind: 'idle' }), RESULT_MS)
    return () => window.clearTimeout(timer)
  }, [state])

  if (state.kind === 'idle') return null

  return (
    <div
      role="status"
      data-testid="perf-recorder"
      data-state={state.kind}
      className="pointer-events-none fixed bottom-2 right-2 z-[9999] rounded bg-black/75 px-2 py-1 font-mono text-xs text-white"
    >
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
  )
}
