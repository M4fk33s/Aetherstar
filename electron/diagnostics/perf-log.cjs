// Opt-in measurement of the whole app from the one process that can see all of
// it: CPU and memory per Electron process (main, renderer, GPU, utility), what
// the GPU stack actually is on this machine, and what each display refreshes at.
//
// A renderer can time its own frames (src/perf/PerfRecorder.ts) but cannot see
// the GPU process, which is where video decoding, WebGL and compositing run, nor
// the main process, which runs live pitch judging and serves the media. This
// does, and it is how "is the GPU process the busy one?" and "is video decoded
// in hardware?" get answered with evidence rather than guesses.
//
// Off unless asked for, and free when off: nothing here runs, and the module is
// only required when the flag is present.
//
//   Windows (PowerShell):   $env:AETHERSTAR_PERF_LOG = '1'; .\Aetherstar.exe
//   any platform:           aetherstar --perf-log
//
// Writes, to <userData>/perf/:
//   <stamp>-processes.csv   one row a second: CPU % and memory per process type
//   <stamp>-gpu.json        GPU feature status, GPU info, displays, versions
//                           (taken GPU_REPORT_DELAY_MS after start: asked at launch, the GPU
//                           process has not initialised yet and everything reads as "disabled")
'use strict'

const fs = require('node:fs')
const path = require('node:path')

const ENV_FLAG = 'AETHERSTAR_PERF_LOG'
const ARG_FLAG = '--perf-log'
const DEFAULT_INTERVAL_MS = 1000
/**
 * How long after launch the GPU report is taken.
 *
 * At launch the GPU process has not finished initialising, and Electron answers
 * from what it knows so far: every feature "disabled_software", no GL, no ANGLE,
 * `initializationTime: 0`. That reads exactly like a machine with no GPU
 * acceleration and is simply an early snapshot. By the time the first window is
 * up and a song is loading, the answer is the real one.
 */
const GPU_REPORT_DELAY_MS = 15_000

/** Whether this launch asked for the log. */
function perfLogRequested(argv = process.argv, env = process.env) {
  return (Array.isArray(argv) && argv.includes(ARG_FLAG)) || env[ENV_FLAG] === '1'
}

// The process types Electron reports, folded into the handful that matter. Anything
// else (Zygote, Sandbox helper, Pepper...) is one bucket so the columns never change.
const COLUMNS = ['Browser', 'Tab', 'GPU', 'Utility', 'Other']

function bucketOf(type) {
  return COLUMNS.includes(type) ? type : 'Other'
}

const kbToMb = (kb) => (typeof kb === 'number' ? kb / 1024 : 0)

/**
 * `app.getAppMetrics()` as one row of numbers: summed CPU % and working-set MB
 * for each process type. CPU is per the metric's own definition: percent of one
 * core since the previous call, so 100 is one core fully busy and a busy
 * multi-threaded process can read over 100.
 */
function summarizeMetrics(metrics) {
  const cpu = Object.fromEntries(COLUMNS.map((column) => [column, 0]))
  const memory = Object.fromEntries(COLUMNS.map((column) => [column, 0]))
  for (const metric of Array.isArray(metrics) ? metrics : []) {
    const bucket = bucketOf(metric && metric.type)
    cpu[bucket] += metric && metric.cpu && typeof metric.cpu.percentCPUUsage === 'number' ? metric.cpu.percentCPUUsage : 0
    memory[bucket] += kbToMb(metric && metric.memory && metric.memory.workingSetSize)
  }
  return { cpu, memory }
}

const round = (value, digits = 2) => Number(value.toFixed(digits))

function csvHeader() {
  return ['epochMs', 'elapsedS', ...COLUMNS.map((c) => `cpu${c}`), ...COLUMNS.map((c) => `memMb${c}`), 'memMbTotal'].join(',') + '\n'
}

function csvRow(epochMs, elapsedS, summary) {
  const memTotal = COLUMNS.reduce((sum, column) => sum + summary.memory[column], 0)
  return (
    [
      epochMs,
      round(elapsedS, 1),
      ...COLUMNS.map((c) => round(summary.cpu[c])),
      ...COLUMNS.map((c) => round(summary.memory[c], 1)),
      round(memTotal, 1),
    ].join(',') + '\n'
  )
}

/** A filesystem-safe local-ish timestamp: 2026-12-04T20-42-11. */
function stamp(now) {
  return new Date(now).toISOString().slice(0, 19).replace(/:/g, '-')
}

/** What the machine's graphics stack is. Each lookup can fail on its own without losing the rest. */
async function collectGpuReport({ app, screen, versions = process.versions, platform = process.platform, arch = process.arch }) {
  const report = { platform, arch, versions: { electron: versions.electron, chrome: versions.chrome, node: versions.node } }
  try {
    // The one to read first: 'enabled' means hardware, 'disabled_software' means
    // the GPU path was refused and it is running on the CPU. Look at video_decode,
    // gpu_compositing, webgl, webgl2 and rasterization.
    report.featureStatus = app.getGPUFeatureStatus()
  } catch (error) {
    report.featureStatusError = String(error && error.message ? error.message : error)
  }
  try {
    report.gpuInfo = await app.getGPUInfo('complete')
  } catch (error) {
    report.gpuInfoError = String(error && error.message ? error.message : error)
  }
  try {
    report.displays = screen.getAllDisplays().map((display) => ({
      bounds: display.bounds,
      scaleFactor: display.scaleFactor,
      // The refresh rate frame pacing is judged against.
      displayFrequency: display.displayFrequency,
      colorDepth: display.colorDepth,
      internal: display.internal,
    }))
  } catch (error) {
    report.displaysError = String(error && error.message ? error.message : error)
  }
  return report
}

/**
 * Start logging. Returns `{ stop, files }`; `stop()` ends the sampling.
 *
 * Everything the outside world supplies (the app, the clock, the file system,
 * the timer) is a parameter so it can be run against fakes.
 */
function startPerfLog({
  app,
  screen,
  dir,
  intervalMs = DEFAULT_INTERVAL_MS,
  now = Date.now,
  fsImpl = fs,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  gpuDelayMs = GPU_REPORT_DELAY_MS,
  log = console,
}) {
  const base = path.join(dir, stamp(now()))
  const files = { processes: `${base}-processes.csv`, gpu: `${base}-gpu.json` }
  const startedAt = now()
  let timer = null
  let stopped = false

  try {
    fsImpl.mkdirSync(dir, { recursive: true })
    fsImpl.writeFileSync(files.processes, csvHeader())
  } catch (error) {
    log.error('[perf-log] cannot write the log, so it is off:', error)
    return { stop() {}, files }
  }

  // One slow GPU query must not delay the first samples, so it runs on its own,
  // and late enough that the GPU process has actually started (see GPU_REPORT_DELAY_MS).
  let gpuTimer = null
  const writeGpuReport = () => {
    gpuTimer = null
    if (stopped) return
    collectGpuReport({ app, screen })
      .then((report) => {
        report.takenAfterMs = now() - startedAt
        fsImpl.writeFileSync(files.gpu, JSON.stringify(report, null, 2))
      })
      .catch((error) => log.error('[perf-log] could not write the GPU report:', error))
  }
  if (gpuDelayMs > 0) {
    gpuTimer = setTimer(writeGpuReport, gpuDelayMs)
    if (gpuTimer && typeof gpuTimer.unref === 'function') gpuTimer.unref()
  } else {
    writeGpuReport()
  }

  const sample = () => {
    if (stopped) return
    try {
      const at = now()
      fsImpl.appendFileSync(files.processes, csvRow(at, (at - startedAt) / 1000, summarizeMetrics(app.getAppMetrics())))
    } catch (error) {
      log.error('[perf-log] sample failed:', error)
    }
    timer = setTimer(sample, intervalMs)
    // A sampler must never be the reason the process stays alive.
    if (timer && typeof timer.unref === 'function') timer.unref()
  }
  // The first reading after a call is the CPU since app start; a throwaway read
  // makes the first row a real interval.
  try {
    app.getAppMetrics()
  } catch {
    // Not fatal: the first row is just coarser.
  }
  timer = setTimer(sample, intervalMs)
  if (timer && typeof timer.unref === 'function') timer.unref()
  log.info(`[perf-log] logging to ${dir}`)

  return {
    files,
    stop() {
      stopped = true
      if (timer !== null) clearTimer(timer)
      timer = null
      if (gpuTimer !== null) clearTimer(gpuTimer)
      gpuTimer = null
    },
  }
}

module.exports = {
  GPU_REPORT_DELAY_MS,
  ENV_FLAG,
  ARG_FLAG,
  COLUMNS,
  perfLogRequested,
  summarizeMetrics,
  csvHeader,
  csvRow,
  stamp,
  collectGpuReport,
  startPerfLog,
}
