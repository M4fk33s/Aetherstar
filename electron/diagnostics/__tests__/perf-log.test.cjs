// @vitest-environment node
// describe/expect/it come from Vitest's globals (vite.config.ts test.globals: true)
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {
  COLUMNS,
  csvHeader,
  csvRow,
  perfLogRequested,
  stamp,
  startPerfLog,
  summarizeMetrics,
  collectGpuReport,
} = require('../perf-log.cjs')

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'perf-log-'))

/** What app.getAppMetrics() returns, in the shape Electron documents (memory in KB). */
const metrics = [
  { pid: 1, type: 'Browser', cpu: { percentCPUUsage: 3.5 }, memory: { workingSetSize: 102400 } },
  { pid: 2, type: 'Tab', cpu: { percentCPUUsage: 40.25 }, memory: { workingSetSize: 512000 } },
  { pid: 3, type: 'GPU', cpu: { percentCPUUsage: 12 }, memory: { workingSetSize: 256000 } },
  { pid: 4, type: 'Utility', cpu: { percentCPUUsage: 0.5 }, memory: { workingSetSize: 51200 } },
  { pid: 5, type: 'Utility', cpu: { percentCPUUsage: 0.25 }, memory: { workingSetSize: 25600 } },
  { pid: 6, type: 'Zygote', cpu: { percentCPUUsage: 1 }, memory: { workingSetSize: 10240 } },
]

describe('perfLogRequested', () => {
  it('is off by default', () => {
    expect(perfLogRequested(['electron', '.'], {})).toBe(false)
  })

  it('is on with the environment variable set to 1', () => {
    expect(perfLogRequested(['electron', '.'], { AETHERSTAR_PERF_LOG: '1' })).toBe(true)
  })

  it('is on with the command-line flag', () => {
    expect(perfLogRequested(['Aetherstar.exe', '--perf-log'], {})).toBe(true)
  })

  it('is not on for any other value of the variable', () => {
    expect(perfLogRequested([], { AETHERSTAR_PERF_LOG: '0' })).toBe(false)
    expect(perfLogRequested([], { AETHERSTAR_PERF_LOG: 'true' })).toBe(false)
  })
})

describe('summarizeMetrics', () => {
  it('sums CPU and memory by process type, memory in MB', () => {
    const { cpu, memory } = summarizeMetrics(metrics)

    expect(cpu.Browser).toBe(3.5)
    expect(cpu.Tab).toBe(40.25)
    expect(cpu.GPU).toBe(12)
    expect(cpu.Utility).toBe(0.75)
    expect(memory.Browser).toBe(100)
    expect(memory.GPU).toBe(250)
    expect(memory.Utility).toBe(75)
  })

  it('folds every other process type into one bucket, so the columns never change', () => {
    const { cpu, memory } = summarizeMetrics(metrics)
    expect(cpu.Other).toBe(1)
    expect(memory.Other).toBe(10)
  })

  it('treats a process with no CPU or memory figure as zero', () => {
    const { cpu, memory } = summarizeMetrics([{ pid: 1, type: 'Tab' }, { pid: 2, type: 'GPU', cpu: {}, memory: {} }])
    expect(cpu.Tab + cpu.GPU).toBe(0)
    expect(memory.Tab + memory.GPU).toBe(0)
  })

  it('copes with nothing at all', () => {
    expect(summarizeMetrics(undefined).cpu.Browser).toBe(0)
    expect(summarizeMetrics([]).memory.GPU).toBe(0)
  })
})

describe('csv', () => {
  it('has one column per process type for CPU and for memory, plus a total', () => {
    const header = csvHeader().trim().split(',')
    expect(header).toEqual([
      'epochMs',
      'elapsedS',
      ...COLUMNS.map((c) => `cpu${c}`),
      ...COLUMNS.map((c) => `memMb${c}`),
      'memMbTotal',
    ])
  })

  it('writes a row with the same number of fields as the header, ending in a newline', () => {
    const row = csvRow(1_700_000_000_000, 12.34, summarizeMetrics(metrics))
    expect(row.endsWith('\n')).toBe(true)
    expect(row.trim().split(',')).toHaveLength(csvHeader().trim().split(',').length)
  })

  it('writes the numbers rounded, with the total memory last', () => {
    const fields = csvRow(1_700_000_000_000, 12.34, summarizeMetrics(metrics)).trim().split(',')
    expect(fields[0]).toBe('1700000000000')
    expect(fields[1]).toBe('12.3')
    expect(fields[2]).toBe('3.5')
    // 100 + 500 + 250 + 75 + 10 MB.
    expect(fields[fields.length - 1]).toBe('935')
  })
})

describe('stamp', () => {
  it('is safe in a file name on every platform', () => {
    expect(stamp(Date.UTC(2026, 11, 4, 20, 42, 11))).toBe('2026-12-04T20-42-11')
  })
})

describe('collectGpuReport', () => {
  const screen = {
    getAllDisplays: () => [{ bounds: { x: 0, y: 0, width: 2560, height: 1440 }, scaleFactor: 1.25, displayFrequency: 144, colorDepth: 24, internal: false }],
  }

  it('gathers the GPU status, the GPU info and each display\'s refresh rate', async () => {
    const app = {
      getGPUFeatureStatus: () => ({ video_decode: 'enabled', webgl2: 'enabled', gpu_compositing: 'enabled' }),
      getGPUInfo: async () => ({ auxAttributes: { glRenderer: 'ANGLE (NVIDIA, Direct3D11)' } }),
    }
    const report = await collectGpuReport({ app, screen, versions: { electron: '37.2.6', chrome: '138', node: '22' }, platform: 'win32', arch: 'x64' })

    expect(report.platform).toBe('win32')
    expect(report.versions.electron).toBe('37.2.6')
    expect(report.featureStatus.video_decode).toBe('enabled')
    expect(report.gpuInfo.auxAttributes.glRenderer).toContain('Direct3D11')
    expect(report.displays[0].displayFrequency).toBe(144)
  })

  it('keeps what it could get when one lookup fails', async () => {
    const app = {
      getGPUFeatureStatus: () => {
        throw new Error('not ready')
      },
      getGPUInfo: async () => ({ ok: true }),
    }
    const report = await collectGpuReport({ app, screen, versions: {}, platform: 'linux', arch: 'x64' })

    expect(report.featureStatusError).toBe('not ready')
    expect(report.gpuInfo).toEqual({ ok: true })
    expect(report.displays).toHaveLength(1)
  })

  it('reports a failed GPU info lookup rather than throwing', async () => {
    const app = {
      getGPUFeatureStatus: () => ({}),
      getGPUInfo: async () => {
        throw new Error('gpu process gone')
      },
    }
    const report = await collectGpuReport({ app, screen, versions: {}, platform: 'linux', arch: 'x64' })
    expect(report.gpuInfoError).toBe('gpu process gone')
  })
})

describe('startPerfLog', () => {
  /** A fake clock and timer queue the test drives. */
  function fakeClock() {
    let t = 1_700_000_000_000
    let pending = null
    return {
      now: () => t,
      setTimer: (fn) => {
        pending = fn
        return { unref() {} }
      },
      clearTimer: () => {
        pending = null
      },
      hasPending: () => pending !== null,
      tick(ms = 1000) {
        t += ms
        const fn = pending
        pending = null
        if (fn) fn()
      },
    }
  }

  const fakeApp = () => ({
    calls: 0,
    getAppMetrics() {
      this.calls += 1
      return metrics
    },
    getGPUFeatureStatus: () => ({ video_decode: 'enabled' }),
    getGPUInfo: async () => ({}),
  })
  const screen = { getAllDisplays: () => [] }
  const quiet = { info() {}, error() {} }

  it('writes a header and then a row each time the timer fires', () => {
    const dir = tempDir()
    const clock = fakeClock()
    const log = startPerfLog({ app: fakeApp(), screen, dir, now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, log: quiet })

    clock.tick()
    clock.tick()
    clock.tick()
    log.stop()

    const lines = fs.readFileSync(log.files.processes, 'utf8').trim().split('\n')
    expect(lines).toHaveLength(1 + 3)
    expect(lines[0].startsWith('epochMs,elapsedS,cpuBrowser')).toBe(true)
    expect(lines[3].split(',')[1]).toBe('3')
  })

  it('creates the directory, and names the files by start time', () => {
    const dir = path.join(tempDir(), 'nested', 'perf')
    const clock = fakeClock()
    const log = startPerfLog({ app: fakeApp(), screen, dir, now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, log: quiet })
    log.stop()

    expect(fs.existsSync(dir)).toBe(true)
    expect(path.basename(log.files.processes)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-processes\.csv$/)
  })

  it('stops sampling when stopped', () => {
    const dir = tempDir()
    const clock = fakeClock()
    const app = fakeApp()
    const log = startPerfLog({ app, screen, dir, now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, log: quiet })
    clock.tick()
    log.stop()

    expect(clock.hasPending()).toBe(false)
    const callsAfterStop = app.calls
    clock.tick()
    expect(app.calls).toBe(callsAfterStop)
  })

  it('does a throwaway read first, so the first row is a real interval', () => {
    const clock = fakeClock()
    const app = fakeApp()
    const log = startPerfLog({ app, screen, dir: tempDir(), now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, log: quiet })
    expect(app.calls).toBe(1)
    log.stop()
  })

  it('writes the GPU report alongside', async () => {
    const dir = tempDir()
    const clock = fakeClock()
    const log = startPerfLog({ app: fakeApp(), screen, dir, now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, gpuDelayMs: 0, log: quiet })

    await new Promise((resolve) => setImmediate(resolve))
    log.stop()

    const report = JSON.parse(fs.readFileSync(log.files.gpu, 'utf8'))
    expect(report.featureStatus.video_decode).toBe('enabled')
  })

  describe('the GPU report is taken once the GPU process is up, not at launch', () => {
    /** Two timers, because the sampler and the GPU report each have their own. */
    function twoTimers() {
      const queue = []
      return {
        setTimer: (fn, ms) => {
          const handle = { fn, ms, cancelled: false, unref() {} }
          queue.push(handle)
          return handle
        },
        clearTimer: (handle) => {
          if (handle) handle.cancelled = true
        },
        fireGpu() {
          const handle = queue.find((entry) => entry.ms === 15_000 && !entry.cancelled)
          if (handle) handle.fn()
          return Boolean(handle)
        },
      }
    }

    it('does not ask at launch, and asks for the complete info when it does', async () => {
      const dir = tempDir()
      const timers = twoTimers()
      const asked = []
      const app = { ...fakeApp(), getGPUInfo: async (kind) => (asked.push(kind), { kind }) }
      const log = startPerfLog({ app, screen, dir, now: () => 1_700_000_000_000, setTimer: timers.setTimer, clearTimer: timers.clearTimer, log: quiet })

      await new Promise((resolve) => setImmediate(resolve))
      expect(asked).toEqual([])
      expect(fs.existsSync(log.files.gpu)).toBe(false)

      expect(timers.fireGpu()).toBe(true)
      await new Promise((resolve) => setImmediate(resolve))
      log.stop()

      expect(asked).toEqual(['complete'])
      const report = JSON.parse(fs.readFileSync(log.files.gpu, 'utf8'))
      expect(report.gpuInfo).toEqual({ kind: 'complete' })
      expect(report.takenAfterMs).toBe(0)
    })

    it('never writes it if the log was stopped first', async () => {
      const dir = tempDir()
      const timers = twoTimers()
      const log = startPerfLog({ app: fakeApp(), screen, dir, now: () => 1_700_000_000_000, setTimer: timers.setTimer, clearTimer: timers.clearTimer, log: quiet })
      log.stop()

      expect(timers.fireGpu()).toBe(false)
      await new Promise((resolve) => setImmediate(resolve))
      expect(fs.existsSync(log.files.gpu)).toBe(false)
    })
  })

  it('turns itself off, rather than throwing, if it cannot write', () => {
    const clock = fakeClock()
    const errors = []
    const log = startPerfLog({
      app: fakeApp(),
      screen,
      dir: path.join(tempDir(), 'x'),
      now: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      fsImpl: {
        mkdirSync: () => {
          throw new Error('read-only')
        },
      },
      log: { info() {}, error: (...a) => errors.push(a) },
    })

    expect(() => log.stop()).not.toThrow()
    expect(errors).toHaveLength(1)
    expect(clock.hasPending()).toBe(false)
  })

  it('survives a failing sample and keeps going', () => {
    const clock = fakeClock()
    let fail = true
    const app = {
      getAppMetrics: () => {
        if (fail) {
          fail = false
          throw new Error('transient')
        }
        return metrics
      },
      getGPUFeatureStatus: () => ({}),
      getGPUInfo: async () => ({}),
    }
    const log = startPerfLog({ app, screen, dir: tempDir(), now: clock.now, setTimer: clock.setTimer, clearTimer: clock.clearTimer, log: quiet })

    clock.tick()
    clock.tick()
    log.stop()

    expect(fs.readFileSync(log.files.processes, 'utf8').trim().split('\n').length).toBeGreaterThanOrEqual(2)
  })
})
