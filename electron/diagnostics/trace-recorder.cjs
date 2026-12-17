// Opt-in Chromium trace recording, for the odd slow frame that nothing in the
// page can explain (see src/perf/PerfRecorder.ts: a 60-80 ms frame with no
// script, almost no rendering and no CPU spike is time spent somewhere the
// page cannot see -- garbage collection, the scheduler, the GPU, the video
// pipeline).
//
// This is only a thin wrapper around Electron's own `contentTracing`: it picks
// the categories, keeps the size under control, refuses to run twice at once,
// and writes the trace -- plus a small sidecar -- into a folder the player can
// find. The trace itself is Chrome's JSON trace format, which Perfetto
// (https://ui.perfetto.dev), chrome://tracing and DevTools' Performance panel
// all open.
//
//   <userData>/traces/aetherstar-trace-<stamp>.json        the trace
//   <userData>/traces/aetherstar-trace-<stamp>.meta.json   when it ran, with what, and the slow frames the page saw
//
// Everything below was checked against Electron 37 (Chromium 138) on Linux with
// the real `contentTracing`; see the notes next to each choice.
'use strict'

const fs = require('node:fs')
const path = require('node:path')

const FILE_PREFIX = 'aetherstar-trace-'
const TRACE_EXTENSION = '.json'
const META_EXTENSION = '.meta.json'

/**
 * Environment overrides, read once when the recorder is created.
 *   AETHERSTAR_TRACE_PRESET      standard | deep           (default standard)
 *   AETHERSTAR_TRACE_BUFFER_MB   ring buffer, 2..128       (default 16)
 *   AETHERSTAR_TRACE_MAX_SECONDS forgotten-trace limit     (default 300)
 *   AETHERSTAR_TRACE_KEEP        traces kept on disk       (default 8)
 */
const ENV = {
  preset: 'AETHERSTAR_TRACE_PRESET',
  bufferMb: 'AETHERSTAR_TRACE_BUFFER_MB',
  maxSeconds: 'AETHERSTAR_TRACE_MAX_SECONDS',
  keep: 'AETHERSTAR_TRACE_KEEP',
}

/**
 * Categories, every one of them present in `contentTracing.getCategories()` of
 * Electron 37.10.3 (288 categories; listing them is how this list was made, and
 * `start()` checks again against the running build so a name that a later
 * Electron drops is left out and reported instead of silently doing nothing --
 * Chromium accepts unknown category names without complaint).
 *
 * Size, measured on a 1080p VP9 video + WebGL/canvas page: `toplevel` (every
 * task of every thread) is the biggest honest cost at ~1.3 MB/s of JSON;
 * `cc`, `viz`, `gpu` and `graphics.pipeline` are a few hundred KB/s each; the
 * rest is small (`disabled-by-default-skia.shaders` was 156 events for 14 compiles). `disabled-by-default-v8.gc` was 14 MB in 3 seconds on an
 * allocation-heavy test page and `disabled-by-default-devtools.timeline.frame`
 * 16 MB, so neither is in the standard preset.
 */
const PRESETS = {
  standard: {
    description: 'GC, scheduler, main thread, Blink, compositor, GPU, video and audio',
    categories: [
      // Every task on every thread, i.e. what the renderer main thread was busy with when a frame was late.
      'toplevel',
      // Scheduler: which tasks ran when, and the long ones.
      'scheduler',
      'scheduler.long_tasks',
      'renderer.scheduler',
      // V8 and Oilpan garbage collection (MinorGC, MajorGC and the V8.GC_* / CppGC.* phases), and script execution.
      'v8',
      'v8.execute',
      'cppgc',
      // Blink (style, layout, paint), the DevTools timeline events (frames, FunctionCall, GC), and our own marks.
      'blink',
      'blink.user_timing',
      'devtools.timeline',
      // Compositor, display compositor, GPU process and its ANGLE layer, and the frame pipeline.
      'cc',
      'viz',
      'gpu',
      'gpu.angle',
      'graphics.pipeline',
      // Skia's shader compiles (shader_compile, cache_miss, driver_link_program): tiny, and the answer to "the GPU
      // process was stuck for 60 ms in raster" -- a new effect painted for the first time compiles its program then.
      'disabled-by-default-skia.shaders',
      // Video decoding and presentation, and audio.
      'media',
      'audio',
      'webaudio',
    ],
  },
  deep: {
    description: 'standard + detailed GC phases, sequence manager, IPC, input and latency (several times larger)',
    categories: null, // standard + the extras below
    extras: ['disabled-by-default-v8.gc', 'sequence_manager', 'ipc', 'latency', 'input'],
  },
}
PRESETS.deep.categories = [...PRESETS.standard.categories, ...PRESETS.deep.extras]

const DEFAULTS = {
  preset: 'standard',
  // Chromium's buffer, not the file: the JSON came out at 3-4.5 times the buffer in measurements
  // (4 MB -> 18 MB, 12 MB -> 40 MB), so 16 MB gives a file of roughly 50-70 MB.
  bufferMb: 16,
  minBufferMb: 2,
  maxBufferMb: 128,
  // A trace nobody stopped must not run (and cost CPU) forever.
  maxSeconds: 300,
  keep: 8,
}

/** Markers the page may report (slow frames); more than this are not kept. */
const MAX_MARKERS = 100
/** The context a page may attach; anything larger is dropped rather than written to disk. */
const MAX_CONTEXT_BYTES = 4096

function clampInt(value, min, max, fallback) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

/** The recorder's settings, from the environment, with every value sanitised. */
function traceSettingsFromEnv(env = process.env) {
  const preset = Object.prototype.hasOwnProperty.call(PRESETS, env[ENV.preset]) ? env[ENV.preset] : DEFAULTS.preset
  return {
    preset,
    bufferKb: clampInt(env[ENV.bufferMb], DEFAULTS.minBufferMb, DEFAULTS.maxBufferMb, DEFAULTS.bufferMb) * 1024,
    maxDurationMs: clampInt(env[ENV.maxSeconds], 10, 3600, DEFAULTS.maxSeconds) * 1000,
    keep: clampInt(env[ENV.keep], 1, 100, DEFAULTS.keep),
  }
}

/**
 * The `contentTracing.startRecording` config. `record-continuously` is a ring
 * buffer: the memory stays bounded and what is kept is the *latest* stretch,
 * which is what a stutter that has just happened needs.
 */
function buildTraceConfig({ categories, bufferKb }) {
  return {
    recording_mode: 'record-continuously',
    trace_buffer_size_in_kb: bufferKb,
    included_categories: categories,
    excluded_categories: [],
  }
}

/** `2026-12-15T12-19-28`, UTC, so names sort by time and carry no characters Windows rejects. */
function stampOf(epochMs) {
  return new Date(epochMs).toISOString().slice(0, 19).replace(/:/g, '-')
}

function safeContext(context) {
  if (!context || typeof context !== 'object' || Array.isArray(context)) return null
  try {
    const json = JSON.stringify(context)
    return json.length <= MAX_CONTEXT_BYTES ? JSON.parse(json) : null
  } catch {
    return null
  }
}

/** Deletes the oldest traces (and their sidecars) beyond `keep`. Only files this module names are touched. */
function pruneOldTraces(dir, keep, fsImpl = fs, log = console) {
  let names
  try {
    names = fsImpl.readdirSync(dir)
  } catch {
    return []
  }
  const traces = names
    .filter((name) => name.startsWith(FILE_PREFIX) && name.endsWith(TRACE_EXTENSION) && !name.endsWith(META_EXTENSION))
    .sort()
    .reverse()
  const removed = []
  for (const name of traces.slice(keep)) {
    for (const file of [name, name.slice(0, -TRACE_EXTENSION.length) + META_EXTENSION]) {
      try {
        fsImpl.rmSync(path.join(dir, file), { force: true })
        removed.push(file)
      } catch (error) {
        log.warn?.('[trace] could not remove old trace file', file, error)
      }
    }
  }
  return removed
}

/**
 * One recorder per app. States: idle -> starting -> recording -> stopping -> idle.
 * Only `idle` accepts a start, because Chromium itself does not refuse: a second
 * `startRecording` while one is running resolves quietly, and an unknown
 * category is accepted without an error.
 */
function createTraceRecorder({
  contentTracing,
  dir,
  settings = traceSettingsFromEnv(),
  versions = process.versions,
  platform = process.platform,
  appVersion = null,
  fsImpl = fs,
  now = Date.now,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  onAutoStop = null,
  log = console,
}) {
  let state = 'idle'
  let session = null // the running recording
  let stopPromise = null
  let autoStopTimer = null
  let lastResult = null

  const preset = PRESETS[settings.preset] ?? PRESETS[DEFAULTS.preset]

  function statusOf() {
    return {
      state,
      id: session ? session.id : null,
      preset: settings.preset,
      bufferKb: settings.bufferKb,
      maxDurationMs: settings.maxDurationMs,
      startedAtEpochMs: session ? session.startedAtEpochMs : null,
      elapsedMs: session ? now() - session.startedAtEpochMs : 0,
      dir,
      last: lastResult,
    }
  }

  function uniqueId(epochMs) {
    const base = stampOf(epochMs)
    let id = base
    for (let n = 2; fsImpl.existsSync(path.join(dir, FILE_PREFIX + id + TRACE_EXTENSION)); n += 1) id = `${base}-${n}`
    return id
  }

  async function start(context = null) {
    if (state !== 'idle') {
      return { ok: false, reason: state === 'recording' ? 'already-recording' : 'busy', message: `A trace is already ${state}.` }
    }
    state = 'starting'
    try {
      // Names this Chromium really has. If it cannot tell us, trust the list, which was made from it.
      let available = null
      try {
        const listed = await contentTracing.getCategories()
        if (Array.isArray(listed) && listed.length > 0) available = new Set(listed)
      } catch {
        // Fall through with the list as is.
      }
      const included = available ? preset.categories.filter((category) => available.has(category)) : [...preset.categories]
      const dropped = available ? preset.categories.filter((category) => !available.has(category)) : []
      if (included.length === 0) {
        state = 'idle'
        return { ok: false, reason: 'no-categories', message: 'None of the trace categories exist in this Chromium.' }
      }

      fsImpl.mkdirSync(dir, { recursive: true })
      const requestedAtEpochMs = now()
      const id = uniqueId(requestedAtEpochMs)
      const config = buildTraceConfig({ categories: included, bufferKb: settings.bufferKb })

      await contentTracing.startRecording(config)

      session = {
        id,
        file: path.join(dir, FILE_PREFIX + id + TRACE_EXTENSION),
        metaFile: path.join(dir, FILE_PREFIX + id + META_EXTENSION),
        requestedAtEpochMs,
        startedAtEpochMs: now(),
        config,
        categories: included,
        categoriesDropped: dropped,
        contextAtStart: safeContext(context),
        markers: [],
        markersDropped: 0,
      }
      state = 'recording'
      autoStopTimer = setTimer(() => {
        autoStopTimer = null
        stop({ reason: 'max-duration' })
          .then((result) => onAutoStop?.(result))
          .catch((error) => log.error?.('[trace] automatic stop failed:', error))
      }, settings.maxDurationMs)
      if (autoStopTimer && typeof autoStopTimer.unref === 'function') autoStopTimer.unref()
      log.info?.(`[trace] recording (${settings.preset}, ${included.length} categories, ${settings.bufferKb / 1024} MB buffer) -> ${session.file}`)
      return { ok: true, status: statusOf(), droppedCategories: dropped }
    } catch (error) {
      session = null
      state = 'idle'
      log.error?.('[trace] could not start:', error)
      return { ok: false, reason: 'start-failed', message: String(error && error.message ? error.message : error) }
    }
  }

  /** A slow frame (or similar) the page saw while the trace ran, so it can be found in it. */
  function noteMarker(marker) {
    if (state !== 'recording' || !session || !marker || typeof marker !== 'object') return false
    const epochMs = Number(marker.epochMs)
    if (!Number.isFinite(epochMs)) return false
    if (session.markers.length >= MAX_MARKERS) {
      session.markersDropped += 1
      return false
    }
    const kind = typeof marker.kind === 'string' ? marker.kind.slice(0, 40) : 'marker'
    const ms = Number.isFinite(Number(marker.ms)) ? Math.round(Number(marker.ms) * 10) / 10 : null
    session.markers.push({ kind, epochMs: Math.round(epochMs), ms, atMs: Math.round(epochMs - session.startedAtEpochMs) })
    return true
  }

  function stop({ reason = 'user', context = null } = {}) {
    // Asking twice (the key pressed twice, the timer and the key) shares one stop.
    if (state === 'stopping' && stopPromise) return stopPromise
    if (state !== 'recording' || !session) {
      return Promise.resolve({ ok: false, reason: 'not-recording', message: 'No trace is recording.' })
    }
    state = 'stopping'
    if (autoStopTimer !== null) clearTimer(autoStopTimer)
    autoStopTimer = null
    const finished = session
    const stoppedAtEpochMs = now()

    stopPromise = (async () => {
      try {
        // Chromium resolves with the path even when it could not write it, so the file is checked.
        await contentTracing.stopRecording(finished.file)
        let sizeBytes = 0
        try {
          sizeBytes = fsImpl.statSync(finished.file).size
        } catch {
          sizeBytes = 0
        }
        if (sizeBytes <= 0) {
          try {
            fsImpl.rmSync(finished.file, { force: true })
          } catch {
            // Nothing to clean.
          }
          throw new Error(`The trace file was not written (${finished.file}).`)
        }

        const result = {
          ok: true,
          result: {
            id: finished.id,
            file: finished.file,
            metaFile: null,
            dir,
            sizeBytes,
            startedAtEpochMs: finished.startedAtEpochMs,
            stoppedAtEpochMs,
            durationMs: stoppedAtEpochMs - finished.startedAtEpochMs,
            preset: settings.preset,
            bufferKb: settings.bufferKb,
            categories: finished.categories,
            categoriesDropped: finished.categoriesDropped,
            markers: finished.markers.length,
            stopReason: reason,
          },
        }
        try {
          fsImpl.writeFileSync(
            finished.metaFile,
            JSON.stringify(
              {
                schema: 1,
                note:
                  'Open the .json next to this file in https://ui.perfetto.dev (or chrome://tracing). Timestamps inside the trace are on the ' +
                  "browser's monotonic clock; the slow frames the page saw are in `markers` (wall-clock) and are in the trace as user-timing events " +
                  'named aetherstar:severe-frame, next to aetherstar:trace-start / aetherstar:trace-stop.',
                ...result.result,
                // Known by now whether or not the write below succeeds, and it should say so in the file itself.
                metaFile: finished.metaFile,
                requestedAtEpochMs: finished.requestedAtEpochMs,
                traceConfig: finished.config,
                contextAtStart: finished.contextAtStart,
                contextAtStop: safeContext(context),
                markers: finished.markers,
                markersDropped: finished.markersDropped,
                app: { version: appVersion, platform, electron: versions.electron, chrome: versions.chrome, node: versions.node },
              },
              null,
              2,
            ),
          )
          result.result.metaFile = finished.metaFile
        } catch (error) {
          log.warn?.('[trace] could not write the sidecar:', error)
        }

        lastResult = result.result
        pruneOldTraces(dir, settings.keep, fsImpl, log)
        log.info?.(`[trace] saved ${result.result.file} (${(sizeBytes / 1048576).toFixed(1)} MB)`)
        return result
      } catch (error) {
        log.error?.('[trace] could not stop/save:', error)
        return { ok: false, reason: 'stop-failed', message: String(error && error.message ? error.message : error) }
      } finally {
        session = null
        state = 'idle'
        stopPromise = null
      }
    })()
    return stopPromise
  }

  /** Quit-time cleanup: a recording still running is saved rather than lost, an idle recorder costs nothing. */
  async function dispose() {
    if (autoStopTimer !== null) clearTimer(autoStopTimer)
    autoStopTimer = null
    if (state === 'recording') await stop({ reason: 'app-quit' })
    else if (stopPromise) await stopPromise
  }

  return {
    start,
    stop,
    status: statusOf,
    noteMarker,
    dispose,
    isActive: () => state !== 'idle',
  }
}

module.exports = {
  PRESETS,
  DEFAULTS,
  ENV,
  FILE_PREFIX,
  MAX_MARKERS,
  traceSettingsFromEnv,
  buildTraceConfig,
  stampOf,
  pruneOldTraces,
  createTraceRecorder,
}
