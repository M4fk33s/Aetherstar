import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ElectronApi, TraceResult, TraceStatus } from '../../types/electron-api'
import { isTraceAvailable, isTracing, markSevereFrame, onTraceStoppedByMain, startTrace, stopTrace, syncTraceState } from '../traceClient'

type TraceApi = NonNullable<ElectronApi['trace']>

const saved: TraceResult = {
  id: 'a',
  file: '/data/traces/aetherstar-trace-a.json',
  metaFile: '/data/traces/aetherstar-trace-a.meta.json',
  dir: '/data/traces',
  sizeBytes: 1024,
  startedAtEpochMs: 1,
  stoppedAtEpochMs: 2,
  durationMs: 1,
  preset: 'standard',
  bufferKb: 16384,
  categories: ['toplevel'],
  categoriesDropped: [],
  markers: 0,
  stopReason: 'user',
}

function status(state: TraceStatus['state']): TraceStatus {
  return { state, id: 'a', preset: 'standard', startedAtEpochMs: 1, dir: '/data/traces', last: null }
}

function installApi(overrides: Partial<TraceApi> = {}): TraceApi {
  const api: TraceApi = {
    start: vi.fn(async () => ({ ok: true as const, status: status('recording'), droppedCategories: [] })),
    stop: vi.fn(async () => ({ ok: true as const, result: saved })),
    status: vi.fn(async () => status('idle')),
    mark: vi.fn(),
    onStopped: vi.fn(() => () => {}),
    ...overrides,
  }
  window.api = { trace: api } as unknown as ElectronApi
  return api
}

describe('traceClient', () => {
  let marks: Array<{ name: string; options?: PerformanceMarkOptions }>
  let measures: Array<{ name: string; options?: PerformanceMeasureOptions }>

  beforeEach(async () => {
    marks = []
    measures = []
    vi.spyOn(performance, 'mark').mockImplementation((name, options) => {
      marks.push({ name, options })
      return {} as PerformanceMark
    })
    vi.spyOn(performance, 'measure').mockImplementation((name, options) => {
      measures.push({ name, options: options as PerformanceMeasureOptions })
      return {} as PerformanceMeasure
    })
    installApi()
    // Back to "not tracing" whatever the previous test left behind.
    await stopTrace()
    marks.length = 0
  })

  afterEach(() => {
    delete window.api
    vi.restoreAllMocks()
  })

  it('is unavailable outside the desktop app, and says so instead of throwing', async () => {
    delete window.api
    expect(isTraceAvailable()).toBe(false)
    expect(await startTrace()).toMatchObject({ ok: false, reason: 'unavailable' })
    expect(await stopTrace()).toMatchObject({ ok: false, reason: 'unavailable' })
    expect(await syncTraceState()).toBe(false)
    expect(isTracing()).toBe(false)
    markSevereFrame({ startMs: 0, endMs: 90, epochMs: 1 }) // no api, not tracing: nothing
    expect(measures).toEqual([])
    expect(onTraceStoppedByMain(() => {})).toBeTypeOf('function')
  })

  it('starts through the main process, passes the context, and marks the start inside the trace', async () => {
    const api = installApi()
    expect(isTraceAvailable()).toBe(true)
    const result = await startTrace({ scene: 'session-play' })
    expect(result.ok).toBe(true)
    expect(api.start).toHaveBeenCalledWith({ scene: 'session-play' })
    expect(isTracing()).toBe(true)
    expect(marks.map((mark) => mark.name)).toEqual(['aetherstar:trace-start'])
    expect(marks[0].options).toEqual({ detail: { id: 'a', startedAtEpochMs: 1 } })
  })

  it('does not think it is tracing when the main process refused or threw', async () => {
    installApi({ start: vi.fn(async () => ({ ok: false as const, reason: 'already-recording', message: 'busy' })) })
    expect(await startTrace()).toMatchObject({ ok: false, reason: 'already-recording' })
    expect(isTracing()).toBe(false)
    expect(marks).toEqual([])

    installApi({
      start: vi.fn(async () => {
        throw new Error('ipc closed')
      }),
    })
    expect(await startTrace()).toMatchObject({ ok: false, reason: 'start-failed', message: 'ipc closed' })
    expect(isTracing()).toBe(false)
  })

  it('marks the stop before asking for it, so the mark is in the written trace, and stops being "tracing" whatever happens', async () => {
    const order: string[] = []
    installApi({
      stop: vi.fn(async () => {
        order.push('stop-call')
        return { ok: true as const, result: saved }
      }),
    })
    vi.mocked(performance.mark).mockImplementation((name) => {
      order.push(`mark:${name}`)
      return {} as PerformanceMark
    })
    await startTrace()
    order.length = 0
    const stopped = await stopTrace({ scene: 'x' })
    expect(stopped).toEqual({ ok: true, result: saved })
    expect(order).toEqual(['mark:aetherstar:trace-stop', 'stop-call'])
    expect(isTracing()).toBe(false)

    await startTrace()
    installApi({
      stop: vi.fn(async () => {
        throw new Error('gone')
      }),
    })
    expect(await stopTrace()).toMatchObject({ ok: false, reason: 'stop-failed', message: 'gone' })
    expect(isTracing()).toBe(false)
  })

  it('marks a severe frame as a user-timing span in the trace, and tells the main process, only while tracing', async () => {
    const api = installApi()
    markSevereFrame({ startMs: 100, endMs: 181.26, epochMs: 5000 })
    expect(measures).toEqual([])
    expect(api.mark).not.toHaveBeenCalled()

    await startTrace()
    markSevereFrame({ startMs: 100, endMs: 181.26, epochMs: 5000 })
    expect(measures).toEqual([{ name: 'aetherstar:severe-frame', options: { start: 100, end: 181.26, detail: { ms: 81.3 } } }])
    expect(api.mark).toHaveBeenCalledWith({ kind: 'severe-frame', epochMs: 5000, ms: expect.closeTo(81.26, 5) })
  })

  it('survives a performance.measure that throws', async () => {
    const api = installApi()
    await startTrace()
    vi.mocked(performance.measure).mockImplementation(() => {
      throw new Error('bad mark')
    })
    expect(() => markSevereFrame({ startMs: 1, endMs: 80, epochMs: 1 })).not.toThrow()
    expect(api.mark).toHaveBeenCalledTimes(1)
  })

  it('picks the state up from the main process after a reload, and drops it when the main process stops by itself', async () => {
    let stoppedBy: ((result: { ok: boolean }) => void) | null = null
    installApi({
      status: vi.fn(async () => status('recording')),
      onStopped: vi.fn((callback) => {
        stoppedBy = callback as typeof stoppedBy
        return () => {}
      }),
    })
    expect(await syncTraceState()).toBe(true)
    expect(isTracing()).toBe(true)

    const heard: unknown[] = []
    onTraceStoppedByMain((result) => heard.push(result))
    stoppedBy!({ ok: true })
    expect(heard).toEqual([{ ok: true }])
    expect(isTracing()).toBe(false)

    installApi({
      status: vi.fn(async () => {
        throw new Error('no')
      }),
    })
    expect(await syncTraceState()).toBe(false)
  })
})
