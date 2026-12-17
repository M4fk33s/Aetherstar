// @vitest-environment node
// describe/expect/it/beforeEach come from Vitest's globals (vite.config.ts test.globals: true)
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const {
  PRESETS,
  DEFAULTS,
  FILE_PREFIX,
  MAX_MARKERS,
  traceSettingsFromEnv,
  buildTraceConfig,
  stampOf,
  pruneOldTraces,
  createTraceRecorder,
} = require('../trace-recorder.cjs')

const quiet = { info() {}, warn() {}, error() {} }

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'aetherstar-trace-test-'))
}

/**
 * A stand-in for Electron's contentTracing that behaves the way the real one
 * was measured to: a second start resolves quietly, an unknown category is
 * accepted, stopping with nothing running rejects, and stopRecording resolves
 * with the path whether or not it could write it.
 */
function fakeTracing({ categories = null, writes = true, failStart = false, failStop = false } = {}) {
  const tracing = {
    running: false,
    startCalls: [],
    stopCalls: [],
    getCategories: async () => categories ?? [...PRESETS.deep.categories, 'benchmark', 'mojom'],
    startRecording: async (config) => {
      tracing.startCalls.push(config)
      if (failStart) throw new Error('start refused')
      tracing.running = true
    },
    stopRecording: async (file) => {
      tracing.stopCalls.push(file)
      if (!tracing.running) throw new Error('Failed to stop tracing - no trace in progress')
      tracing.running = false
      if (failStop) throw new Error('stop refused')
      if (writes) fs.writeFileSync(file, JSON.stringify({ traceEvents: [{ name: 'x', ph: 'i', ts: 1 }], metadata: {} }))
      return file
    },
  }
  return tracing
}

function fakeTimers() {
  const timers = []
  return {
    timers,
    setTimer: (fn, ms) => {
      const handle = { fn, ms, cancelled: false, unref() {} }
      timers.push(handle)
      return handle
    },
    clearTimer: (handle) => {
      if (handle) handle.cancelled = true
    },
    fireLast() {
      const live = timers.filter((t) => !t.cancelled)
      const handle = live[live.length - 1]
      if (handle) handle.fn()
      return Boolean(handle)
    },
  }
}

function make(overrides = {}) {
  const dir = path.join(tempDir(), 'traces') // does not exist yet: start() creates it
  const tracing = overrides.tracing ?? fakeTracing()
  const timers = fakeTimers()
  let clock = 1_800_000_000_000
  const recorder = createTraceRecorder({
    contentTracing: tracing,
    dir,
    settings: overrides.settings ?? traceSettingsFromEnv({}),
    versions: { electron: '37.10.3', chrome: '138', node: '22' },
    platform: 'win32',
    appVersion: '1.2.3',
    now: () => (clock += 10),
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    onAutoStop: overrides.onAutoStop,
    log: quiet,
  })
  return { recorder, tracing, timers, dir, advance: (ms) => (clock += ms) }
}

describe('trace settings and config', () => {
  it('defaults to the standard preset, a 16 MB ring buffer, a five-minute limit and eight kept traces', () => {
    expect(traceSettingsFromEnv({})).toEqual({ preset: 'standard', bufferKb: 16 * 1024, maxDurationMs: 300_000, keep: 8 })
  })

  it('takes overrides from the environment and clamps or ignores nonsense', () => {
    expect(
      traceSettingsFromEnv({
        AETHERSTAR_TRACE_PRESET: 'deep',
        AETHERSTAR_TRACE_BUFFER_MB: '64',
        AETHERSTAR_TRACE_MAX_SECONDS: '60',
        AETHERSTAR_TRACE_KEEP: '3',
      }),
    ).toEqual({ preset: 'deep', bufferKb: 64 * 1024, maxDurationMs: 60_000, keep: 3 })
    expect(traceSettingsFromEnv({ AETHERSTAR_TRACE_PRESET: 'nope', AETHERSTAR_TRACE_BUFFER_MB: '100000', AETHERSTAR_TRACE_MAX_SECONDS: 'x' })).toEqual({
      preset: 'standard',
      bufferKb: DEFAULTS.maxBufferMb * 1024,
      maxDurationMs: 300_000,
      keep: 8,
    })
    expect(traceSettingsFromEnv({ AETHERSTAR_TRACE_BUFFER_MB: '0' }).bufferKb).toBe(DEFAULTS.minBufferMb * 1024)
    // Not a preset name, even though objects have such keys.
    expect(traceSettingsFromEnv({ AETHERSTAR_TRACE_PRESET: 'constructor' }).preset).toBe('standard')
  })

  it('records into a ring buffer, so what is kept is the latest stretch and memory stays bounded', () => {
    expect(buildTraceConfig({ categories: ['toplevel'], bufferKb: 4096 })).toEqual({
      recording_mode: 'record-continuously',
      trace_buffer_size_in_kb: 4096,
      included_categories: ['toplevel'],
      excluded_categories: [],
    })
  })

  it('covers GC, scheduler, main thread, Blink, compositor, GPU and video, with no duplicates, and deep is a superset', () => {
    const standard = PRESETS.standard.categories
    expect(new Set(standard).size).toBe(standard.length)
    // And the shader compiles, which is what a "GPU stuck in raster" stall turns out to be.
    for (const needed of ['v8', 'cppgc', 'toplevel', 'renderer.scheduler', 'scheduler.long_tasks', 'blink', 'blink.user_timing', 'devtools.timeline', 'cc', 'viz', 'gpu', 'media', 'disabled-by-default-skia.shaders']) {
      expect(standard).toContain(needed)
    }
    // The two measured to be huge on their own stay out of the standard set.
    expect(standard).not.toContain('disabled-by-default-v8.gc')
    expect(standard).not.toContain('disabled-by-default-devtools.timeline.frame')
    for (const category of standard) expect(PRESETS.deep.categories).toContain(category)
    expect(PRESETS.deep.categories.length).toBeGreaterThan(standard.length)
  })

  it('names files so they sort by time and carry nothing Windows rejects', () => {
    expect(stampOf(Date.UTC(2026, 11, 15, 12, 19, 28, 999))).toBe('2026-12-15T12-19-28')
    expect(stampOf(Date.UTC(2026, 0, 2, 3, 4, 5))).not.toMatch(/[:<>"/\\|?*]/)
  })
})

describe('createTraceRecorder lifecycle', () => {
  it('starts, stops and writes the trace and a sidecar into the traces folder', async () => {
    const { recorder, tracing, dir } = make()
    expect(recorder.status().state).toBe('idle')
    expect(fs.existsSync(dir)).toBe(false)

    const started = await recorder.start({ scene: 'session-play', singers: 1 })
    expect(started.ok).toBe(true)
    expect(recorder.status().state).toBe('recording')
    expect(recorder.isActive()).toBe(true)
    expect(tracing.startCalls).toHaveLength(1)
    expect(tracing.startCalls[0].recording_mode).toBe('record-continuously')
    expect(tracing.startCalls[0].included_categories).toEqual(PRESETS.standard.categories)

    const stopped = await recorder.stop({ context: { scene: 'session-play' } })
    expect(stopped.ok).toBe(true)
    const { result } = stopped
    expect(path.dirname(result.file)).toBe(dir)
    expect(path.basename(result.file)).toMatch(new RegExp(`^${FILE_PREFIX}\\d{4}-\\d\\d-\\d\\dT\\d\\d-\\d\\d-\\d\\d\\.json$`))
    expect(tracing.stopCalls).toEqual([result.file])
    expect(result.sizeBytes).toBeGreaterThan(0)
    expect(result.durationMs).toBeGreaterThan(0)
    expect(result.stopReason).toBe('user')
    expect(JSON.parse(fs.readFileSync(result.file, 'utf8')).traceEvents).toHaveLength(1)
    expect(recorder.status().state).toBe('idle')
    expect(recorder.isActive()).toBe(false)
    expect(recorder.status().last.file).toBe(result.file)

    const meta = JSON.parse(fs.readFileSync(result.metaFile, 'utf8'))
    expect(path.basename(result.metaFile)).toBe(path.basename(result.file).replace(/\.json$/, '.meta.json'))
    expect(meta).toMatchObject({
      schema: 1,
      id: result.id,
      preset: 'standard',
      startedAtEpochMs: result.startedAtEpochMs,
      stoppedAtEpochMs: result.stoppedAtEpochMs,
      contextAtStart: { scene: 'session-play', singers: 1 },
      contextAtStop: { scene: 'session-play' },
      app: { version: '1.2.3', platform: 'win32', electron: '37.10.3', chrome: '138' },
    })
    expect(meta.traceConfig.trace_buffer_size_in_kb).toBe(16 * 1024)
    expect(meta.categories).toEqual(PRESETS.standard.categories)
    expect(meta.note).toMatch(/perfetto/i)
  })

  it('refuses a second start while one is running (the real contentTracing would not)', async () => {
    const { recorder, tracing } = make()
    await recorder.start()
    const second = await recorder.start()
    expect(second).toMatchObject({ ok: false, reason: 'already-recording' })
    expect(tracing.startCalls).toHaveLength(1)
    await recorder.stop()
  })

  it('refuses a start while a stop is still writing, and shares one stop between two requests', async () => {
    const { recorder, tracing } = make()
    await recorder.start()
    const first = recorder.stop()
    const second = recorder.stop()
    expect(await recorder.start()).toMatchObject({ ok: false, reason: 'busy' })
    const [a, b] = await Promise.all([first, second])
    expect(a).toBe(b)
    expect(a.ok).toBe(true)
    expect(tracing.stopCalls).toHaveLength(1)
  })

  it('says so when asked to stop with nothing recording, without touching contentTracing', async () => {
    const { recorder, tracing } = make()
    expect(await recorder.stop()).toMatchObject({ ok: false, reason: 'not-recording' })
    expect(tracing.stopCalls).toEqual([])
  })

  it('starts and stops repeatedly, each trace its own file, each start clean', async () => {
    const { recorder, advance } = make()
    const files = []
    for (let i = 0; i < 4; i += 1) {
      advance(1500)
      expect((await recorder.start()).ok).toBe(true)
      recorder.noteMarker({ kind: 'severe-frame', epochMs: Date.now(), ms: 60 + i })
      const stopped = await recorder.stop()
      expect(stopped.ok).toBe(true)
      expect(stopped.result.markers).toBe(1)
      files.push(stopped.result.file)
    }
    expect(new Set(files).size).toBe(4)
    for (const file of files) expect(fs.existsSync(file)).toBe(true)
  })

  it('never reuses a name, even for two traces in the same second', async () => {
    const { recorder, dir } = make()
    const a = await recorder.start()
    expect(a.ok).toBe(true)
    // Same stamp as the running one, as the second would be if the clock had not moved.
    const stoppedA = await recorder.stop()
    fs.writeFileSync(path.join(dir, path.basename(stoppedA.result.file)), '{}')
    const again = await recorder.start()
    expect(again.ok).toBe(true)
    const stoppedB = await recorder.stop()
    expect(stoppedB.result.file).not.toBe(stoppedA.result.file)
  })

  it('only asks for categories this Chromium has, and reports the ones it dropped', async () => {
    const tracing = fakeTracing({ categories: ['toplevel', 'v8', 'gpu', 'media'] })
    const { recorder } = make({ tracing })
    const started = await recorder.start()
    expect(started.ok).toBe(true)
    expect(tracing.startCalls[0].included_categories).toEqual(['toplevel', 'v8', 'gpu', 'media'])
    expect(started.droppedCategories).toEqual(expect.arrayContaining(['cppgc', 'viz', 'cc']))
    const stopped = await recorder.stop()
    expect(stopped.result.categoriesDropped).toEqual(started.droppedCategories)
    expect(JSON.parse(fs.readFileSync(stopped.result.metaFile, 'utf8')).categoriesDropped).toEqual(started.droppedCategories)
  })

  it('fails cleanly, and stays usable, when none of the categories exist', async () => {
    const { recorder, tracing } = make({ tracing: fakeTracing({ categories: ['something-else'] }) })
    expect(await recorder.start()).toMatchObject({ ok: false, reason: 'no-categories' })
    expect(tracing.startCalls).toEqual([])
    expect(recorder.status().state).toBe('idle')
  })

  it('falls back to its own list when Chromium cannot list categories', async () => {
    const tracing = fakeTracing()
    tracing.getCategories = async () => {
      throw new Error('no')
    }
    const { recorder } = make({ tracing })
    expect((await recorder.start()).ok).toBe(true)
    expect(tracing.startCalls[0].included_categories).toEqual(PRESETS.standard.categories)
    await recorder.stop()
  })

  it('goes back to idle, and can try again, when Chromium refuses to start', async () => {
    const tracing = fakeTracing({ failStart: true })
    const { recorder } = make({ tracing })
    const failed = await recorder.start()
    expect(failed).toMatchObject({ ok: false, reason: 'start-failed' })
    expect(failed.message).toMatch(/start refused/)
    expect(recorder.status().state).toBe('idle')
    expect(recorder.isActive()).toBe(false)

    tracing.startRecording = async () => {
      tracing.running = true
    }
    expect((await recorder.start()).ok).toBe(true)
    await recorder.stop()
  })

  it('goes back to idle and reports it when stopping fails', async () => {
    const tracing = fakeTracing({ failStop: true })
    const { recorder } = make({ tracing })
    await recorder.start()
    const stopped = await recorder.stop()
    expect(stopped).toMatchObject({ ok: false, reason: 'stop-failed' })
    expect(recorder.status().state).toBe('idle')
    expect((await recorder.start()).ok).toBe(true)
    await recorder.stop()
  })

  it('does not call an unwritten file a trace: Chromium resolves with the path even when it wrote nothing', async () => {
    const { recorder, dir } = make({ tracing: fakeTracing({ writes: false }) })
    await recorder.start()
    const stopped = await recorder.stop()
    expect(stopped).toMatchObject({ ok: false, reason: 'stop-failed' })
    expect(stopped.message).toMatch(/not written/)
    expect(fs.readdirSync(dir)).toEqual([])
    expect(recorder.status().last).toBeNull()
    expect(recorder.status().state).toBe('idle')
  })

  it('removes an empty file left behind rather than leaving it to look like a trace', async () => {
    const tracing = fakeTracing({ writes: false })
    tracing.stopRecording = async (file) => {
      tracing.running = false
      fs.writeFileSync(file, '')
      return file
    }
    const { recorder, dir } = make({ tracing })
    await recorder.start()
    expect((await recorder.stop()).ok).toBe(false)
    expect(fs.readdirSync(dir)).toEqual([])
  })

  it('still reports the trace when only its sidecar cannot be written', async () => {
    const { recorder } = make()
    await recorder.start()
    const realWrite = fs.writeFileSync
    fs.writeFileSync = (file, ...rest) => {
      if (String(file).endsWith('.meta.json')) throw new Error('disk full')
      return realWrite(file, ...rest)
    }
    try {
      const stopped = await recorder.stop()
      expect(stopped.ok).toBe(true)
      expect(stopped.result.metaFile).toBeNull()
      expect(fs.existsSync(stopped.result.file)).toBe(true)
    } finally {
      fs.writeFileSync = realWrite
    }
  })
})

describe('time limit, markers, context, quit', () => {
  it('stops a forgotten trace by itself at the limit, saves it, and tells the caller', async () => {
    const heard = []
    const { recorder, timers } = make({ settings: { ...traceSettingsFromEnv({}), maxDurationMs: 45_000 }, onAutoStop: (result) => heard.push(result) })
    await recorder.start()
    const timer = timers.timers.find((t) => t.ms === 45_000)
    expect(timer).toBeDefined()
    timer.fn()
    await new Promise((resolve) => setImmediate(resolve))
    await new Promise((resolve) => setImmediate(resolve))
    expect(heard).toHaveLength(1)
    expect(heard[0].ok).toBe(true)
    expect(heard[0].result.stopReason).toBe('max-duration')
    expect(recorder.status().state).toBe('idle')
  })

  it('does not fire the limit after the user already stopped', async () => {
    const heard = []
    const { recorder, timers } = make({ onAutoStop: (result) => heard.push(result) })
    await recorder.start()
    await recorder.stop()
    expect(timers.timers.every((t) => t.cancelled)).toBe(true)
    expect(heard).toEqual([])
  })

  it('keeps the slow frames the page reports, relative to the start, and caps them', async () => {
    const { recorder, advance } = make()
    await recorder.start()
    expect(recorder.noteMarker({ kind: 'severe-frame', epochMs: 1_800_000_000_500, ms: 81.234 })).toBe(true)
    expect(recorder.noteMarker({ kind: 'x'.repeat(100), epochMs: 1_800_000_000_900 })).toBe(true)
    expect(recorder.noteMarker({ kind: 'severe-frame', epochMs: 'soon' })).toBe(false)
    expect(recorder.noteMarker(null)).toBe(false)
    for (let i = 0; i < MAX_MARKERS + 20; i += 1) recorder.noteMarker({ kind: 'severe-frame', epochMs: 1_800_000_001_000 + i, ms: 60 })
    advance(10)
    const stopped = await recorder.stop()
    const meta = JSON.parse(fs.readFileSync(stopped.result.metaFile, 'utf8'))
    expect(meta.markers).toHaveLength(MAX_MARKERS)
    // Two valid notes plus MAX_MARKERS + 20 more were reported: everything past the cap is counted, not kept.
    expect(meta.markersDropped).toBe(2 + MAX_MARKERS + 20 - MAX_MARKERS)
  })

  it('ignores markers when nothing is recording', async () => {
    const { recorder } = make()
    expect(recorder.noteMarker({ kind: 'severe-frame', epochMs: 1 })).toBe(false)
  })

  it('writes only a small plain-JSON context, never something it cannot serialise or that is huge', async () => {
    const { recorder } = make()
    const circular = {}
    circular.self = circular
    await recorder.start(circular)
    let stopped = await recorder.stop({ context: { blob: 'x'.repeat(10_000) } })
    let meta = JSON.parse(fs.readFileSync(stopped.result.metaFile, 'utf8'))
    expect(meta.contextAtStart).toBeNull()
    expect(meta.contextAtStop).toBeNull()

    await recorder.start(['not', 'an', 'object'])
    stopped = await recorder.stop()
    meta = JSON.parse(fs.readFileSync(stopped.result.metaFile, 'utf8'))
    expect(meta.contextAtStart).toBeNull()
  })

  it('saves a trace still recording at quit, and does nothing when idle', async () => {
    const { recorder } = make()
    await recorder.dispose() // idle: nothing to do, nothing to throw
    await recorder.start()
    await recorder.dispose()
    expect(recorder.status().state).toBe('idle')
    expect(recorder.status().last.stopReason).toBe('app-quit')
    expect(fs.existsSync(recorder.status().last.file)).toBe(true)
  })
})

describe('keeping the traces folder small', () => {
  function seed(dir, stamps) {
    fs.mkdirSync(dir, { recursive: true })
    for (const stamp of stamps) {
      fs.writeFileSync(path.join(dir, `${FILE_PREFIX}${stamp}.json`), '{}')
      fs.writeFileSync(path.join(dir, `${FILE_PREFIX}${stamp}.meta.json`), '{}')
    }
  }

  it('removes the oldest traces and their sidecars beyond the limit, and nothing else', () => {
    const dir = path.join(tempDir(), 'traces')
    seed(dir, ['2026-12-10T10-00-00', '2026-12-11T10-00-00', '2026-12-12T10-00-00', '2026-12-13T10-00-00'])
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'mine')
    fs.writeFileSync(path.join(dir, 'other-2020.json'), '{}')

    const removed = pruneOldTraces(dir, 2, fs, quiet)
    expect(removed.sort()).toEqual(
      [
        `${FILE_PREFIX}2026-12-10T10-00-00.json`,
        `${FILE_PREFIX}2026-12-10T10-00-00.meta.json`,
        `${FILE_PREFIX}2026-12-11T10-00-00.json`,
        `${FILE_PREFIX}2026-12-11T10-00-00.meta.json`,
      ].sort(),
    )
    expect(fs.readdirSync(dir).sort()).toEqual(
      [
        'notes.txt',
        'other-2020.json',
        `${FILE_PREFIX}2026-12-12T10-00-00.json`,
        `${FILE_PREFIX}2026-12-12T10-00-00.meta.json`,
        `${FILE_PREFIX}2026-12-13T10-00-00.json`,
        `${FILE_PREFIX}2026-12-13T10-00-00.meta.json`,
      ].sort(),
    )
  })

  it('does nothing for a missing folder', () => {
    expect(pruneOldTraces(path.join(tempDir(), 'nope'), 2, fs, quiet)).toEqual([])
  })

  it('prunes after saving a new trace, so the limit holds', async () => {
    const { recorder, dir } = make({ settings: { ...traceSettingsFromEnv({}), keep: 2 } })
    fs.mkdirSync(dir, { recursive: true })
    for (const stamp of ['2020-01-01T00-00-00', '2020-01-02T00-00-00', '2020-01-03T00-00-00']) {
      fs.writeFileSync(path.join(dir, `${FILE_PREFIX}${stamp}.json`), '{}')
    }
    await recorder.start()
    await recorder.stop()
    const traces = fs.readdirSync(dir).filter((n) => n.endsWith('.json') && !n.endsWith('.meta.json'))
    expect(traces).toHaveLength(2)
    expect(traces).not.toContain(`${FILE_PREFIX}2020-01-01T00-00-00.json`)
  })
})
