import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ElectronApi, TraceResult, TraceStatus } from '../../types/electron-api'

const mocks = vi.hoisted(() => ({ copied: [] as string[] }))

vi.mock('../copyText', () => ({
  copyText: async (text: string) => {
    mocks.copied.push(text)
    return true
  },
}))

import { PerfRecorderHost } from '../PerfRecorderHost'
import { syncTraceState } from '../traceClient'

type TraceApi = NonNullable<ElectronApi['trace']>

const FILE = '/data/aetherstar/traces/aetherstar-trace-2026-12-15T12-19-28.json'

function savedResult(overrides: Partial<TraceResult> = {}): TraceResult {
  // Real wall-clock times: a trace is only linked to a recording it overlapped.
  const now = Date.now()
  return {
    id: '2026-12-15T12-19-28',
    file: FILE,
    metaFile: FILE.replace('.json', '.meta.json'),
    dir: '/data/aetherstar/traces',
    sizeBytes: 52_428_800,
    startedAtEpochMs: now - 8_000,
    stoppedAtEpochMs: now + 1_000,
    durationMs: 9_000,
    preset: 'standard',
    bufferKb: 16384,
    categories: ['toplevel'],
    categoriesDropped: [],
    markers: 2,
    stopReason: 'user',
    ...overrides,
  }
}

function recordingStatus(): TraceStatus {
  return { state: 'recording', id: '2026-12-15T12-19-28', preset: 'standard', startedAtEpochMs: Date.now(), dir: '/data/aetherstar/traces', last: null }
}

function installApi(overrides: Partial<TraceApi> = {}) {
  let onStopped: ((result: never) => void) | null = null
  const api = {
    start: vi.fn<TraceApi['start']>(async () => ({ ok: true, status: recordingStatus(), droppedCategories: [] })),
    stop: vi.fn<TraceApi['stop']>(async () => ({ ok: true, result: savedResult() })),
    status: vi.fn<TraceApi['status']>(async () => ({ state: 'idle', id: null, dir: '/data/aetherstar/traces', last: null })),
    mark: vi.fn<TraceApi['mark']>(),
    onStopped: vi.fn<TraceApi['onStopped']>((callback) => {
      onStopped = callback as never
      return () => {}
    }),
  }
  Object.assign(api, overrides)
  window.api = { trace: api } as unknown as ElectronApi
  return { api, stoppedByMain: (result: unknown) => onStopped?.(result as never) }
}

const pressTrace = () => fireEvent.keyDown(window, { key: 'F10', ctrlKey: true, shiftKey: true })
const pressRecorder = () => fireEvent.keyDown(window, { key: 'F9', ctrlKey: true, shiftKey: true })

/** The JSON the recorder copied to the clipboard: the one that starts with `{`. */
const lastReport = () => JSON.parse([...mocks.copied].reverse().find((text) => text.startsWith('{')) ?? 'null')

describe('PerfRecorderHost: Ctrl+Shift+F10 trace', () => {
  beforeEach(async () => {
    // The trace client remembers whether a trace is running between tests; start each from "not".
    installApi()
    await syncTraceState()
    mocks.copied.length = 0
    vi.spyOn(console, 'info').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    delete window.api
    vi.restoreAllMocks()
  })

  it('renders nothing and starts nothing until a key is pressed', () => {
    const { api } = installApi()
    const { container } = render(<PerfRecorderHost />)
    expect(container).toBeEmptyDOMElement()
    expect(api.start).not.toHaveBeenCalled()
  })

  it('starts a trace and a performance recording together, and shows that both run', async () => {
    const { api } = installApi()
    render(<PerfRecorderHost />)
    pressTrace()

    expect(await screen.findByTestId('perf-trace')).toHaveAttribute('data-state', 'tracing')
    expect(screen.getByTestId('perf-trace')).toHaveTextContent('TRACE')
    expect(screen.getByTestId('perf-trace')).toHaveTextContent('Ctrl+Shift+F10')
    expect(screen.getByTestId('perf-recorder')).toHaveAttribute('data-state', 'recording')
    expect(api.start).toHaveBeenCalledTimes(1)
    // What was going on goes along with it, for the sidecar.
    expect(api.start.mock.calls[0][0]).toHaveProperty('scene')
    expect(api.start.mock.calls[0][0]).toHaveProperty('singers')
    expect(api.start.mock.calls[0][0]).toHaveProperty('burstLayer')
  })

  it('stops both on the next press, shows where the file is, copies the path, and names the trace in the report', async () => {
    const { api } = installApi()
    render(<PerfRecorderHost />)
    pressTrace()
    await screen.findByTestId('perf-trace')
    expect(window.__aetherstarPerf).toBeDefined()

    pressTrace()
    await waitFor(() => expect(screen.getByTestId('perf-trace')).toHaveAttribute('data-state', 'done'))
    expect(api.stop).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('perf-trace')).toHaveTextContent(`Trace saved: ${FILE}`)
    await waitFor(() => expect(screen.getByTestId('perf-trace')).toHaveTextContent('path copied'))
    expect(mocks.copied).toContain(FILE)

    // The recording the trace started ended with it, and its report says where the trace is.
    await waitFor(() => expect(screen.getByTestId('perf-recorder')).toHaveAttribute('data-state', 'done'))
    const report = lastReport()
    expect(report.trace).toMatchObject({
      id: '2026-12-15T12-19-28',
      active: false,
      preset: 'standard',
      file: FILE,
      sizeBytes: 52_428_800,
    })
    expect(report.trace.startedAtEpochMs).toBeLessThan(report.trace.stoppedAtEpochMs)
  })

  it('leaves a recording the user started himself running when the trace stops, and still links the trace in its report', async () => {
    installApi()
    render(<PerfRecorderHost />)
    pressRecorder()
    await screen.findByTestId('perf-recorder')
    pressTrace()
    await screen.findByTestId('perf-trace')
    pressTrace()
    await waitFor(() => expect(screen.getByTestId('perf-trace')).toHaveAttribute('data-state', 'done'))
    // The recording was his, not the trace's: it is still going.
    expect(screen.getByTestId('perf-recorder')).toHaveAttribute('data-state', 'recording')

    pressRecorder()
    await waitFor(() => expect(screen.getByTestId('perf-recorder')).toHaveAttribute('data-state', 'done'))
    expect(lastReport().trace).toMatchObject({ file: FILE, active: false })
  })

  it('says a trace is still running in a report made while it runs', async () => {
    installApi()
    render(<PerfRecorderHost />)
    pressRecorder()
    await screen.findByTestId('perf-recorder')
    pressTrace()
    await screen.findByTestId('perf-trace')
    pressRecorder()
    await waitFor(() => expect(screen.getByTestId('perf-recorder')).toHaveAttribute('data-state', 'done'))
    expect(lastReport().trace).toMatchObject({ active: true, id: '2026-12-15T12-19-28' })
    expect(lastReport().trace.file).toBeUndefined()
  })

  it('does not link a trace that ended before the recording began', async () => {
    installApi({ stop: vi.fn<TraceApi['stop']>(async () => ({ ok: true, result: savedResult({ startedAtEpochMs: 1, stoppedAtEpochMs: 2 }) })) })
    render(<PerfRecorderHost />)
    pressTrace()
    await screen.findByTestId('perf-trace')
    pressTrace()
    await waitFor(() => expect(screen.getByTestId('perf-trace')).toHaveAttribute('data-state', 'done'))
    await waitFor(() => expect(screen.getByTestId('perf-recorder')).toHaveAttribute('data-state', 'done'))
    // A later, unrelated recording has no trace in it.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
    })
    pressRecorder()
    await waitFor(() => expect(screen.getByTestId('perf-recorder')).toHaveAttribute('data-state', 'recording'))
    pressRecorder()
    await waitFor(() => expect(screen.getByTestId('perf-recorder')).toHaveAttribute('data-state', 'done'))
    expect(lastReport().trace).toBeUndefined()
  })

  it('shows why a trace could not start, starts nothing, and can be tried again', async () => {
    const { api } = installApi({ start: vi.fn<TraceApi['start']>(async () => ({ ok: false, reason: 'start-failed', message: 'Chromium said no' })) })
    render(<PerfRecorderHost />)
    pressTrace()
    await waitFor(() => expect(screen.getByTestId('perf-trace')).toHaveAttribute('data-state', 'error'))
    expect(screen.getByTestId('perf-trace')).toHaveTextContent('Trace failed: Chromium said no')
    expect(screen.queryByTestId('perf-recorder')).toBeNull()

    api.start.mockResolvedValueOnce({ ok: true, status: recordingStatus(), droppedCategories: [] })
    pressTrace()
    await waitFor(() => expect(screen.getByTestId('perf-trace')).toHaveAttribute('data-state', 'tracing'))
  })

  it('shows the failure when the trace could not be saved, and still ends the recording it started', async () => {
    installApi({ stop: vi.fn<TraceApi['stop']>(async () => ({ ok: false, reason: 'stop-failed', message: 'The trace file was not written' })) })
    render(<PerfRecorderHost />)
    pressTrace()
    await screen.findByTestId('perf-trace')
    pressTrace()
    await waitFor(() => expect(screen.getByTestId('perf-trace')).toHaveAttribute('data-state', 'error'))
    expect(screen.getByTestId('perf-trace')).toHaveTextContent('The trace file was not written')
    await waitFor(() => expect(screen.getByTestId('perf-recorder')).toHaveAttribute('data-state', 'done'))
  })

  it('says tracing needs the desktop app, instead of doing nothing, when there is no api', async () => {
    delete window.api
    render(<PerfRecorderHost />)
    pressTrace()
    await waitFor(() => expect(screen.getByTestId('perf-trace')).toHaveAttribute('data-state', 'error'))
    expect(screen.getByTestId('perf-trace')).toHaveTextContent('desktop app')
    expect(screen.queryByTestId('perf-recorder')).toBeNull()
  })

  it('ignores a second press while the first is still being handled', async () => {
    let release: (() => void) | null = null
    const { api } = installApi({
      start: vi.fn<TraceApi['start']>(
        () =>
          new Promise((resolve) => {
            release = () => resolve({ ok: true, status: recordingStatus(), droppedCategories: [] })
          }),
      ),
    })
    render(<PerfRecorderHost />)
    pressTrace()
    pressTrace()
    pressTrace()
    expect(api.start).toHaveBeenCalledTimes(1)
    await act(async () => {
      release?.()
    })
    await waitFor(() => expect(screen.getByTestId('perf-trace')).toHaveAttribute('data-state', 'tracing'))
  })

  it('shows where the trace went when the main process stopped it by itself, and ends the recording it started', async () => {
    const { stoppedByMain } = installApi()
    render(<PerfRecorderHost />)
    pressTrace()
    await screen.findByTestId('perf-trace')
    await act(async () => {
      stoppedByMain({ ok: true, result: savedResult({ stopReason: 'max-duration' }) })
    })
    await waitFor(() => expect(screen.getByTestId('perf-trace')).toHaveAttribute('data-state', 'done'))
    expect(screen.getByTestId('perf-trace')).toHaveTextContent(FILE)
    await waitFor(() => expect(screen.getByTestId('perf-recorder')).toHaveAttribute('data-state', 'done'))
  })

  it('picks a trace that is still running in the main process back up after a reload', async () => {
    installApi({ status: vi.fn<TraceApi['status']>(async () => recordingStatus()) })
    render(<PerfRecorderHost />)
    await waitFor(() => expect(screen.getByTestId('perf-trace')).toHaveAttribute('data-state', 'tracing'))
  })

  it('keeps F9 working exactly as before', async () => {
    installApi()
    render(<PerfRecorderHost />)
    pressRecorder()
    await screen.findByTestId('perf-recorder')
    expect(screen.queryByTestId('perf-trace')).toBeNull()
    pressRecorder()
    await waitFor(() => expect(screen.getByTestId('perf-recorder')).toHaveAttribute('data-state', 'done'))
    expect(lastReport().trace).toBeUndefined()
  })
})
