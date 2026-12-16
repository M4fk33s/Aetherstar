// @vitest-environment node
// describe/expect/it/beforeEach come from Vitest's globals (vite.config.ts test.globals: true)
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { IPC_CHANNELS } = require('../../ipc-registry.cjs')
const { registerTraceIpc } = require('../trace-ipc.cjs')
const recorderModule = require('../trace-recorder.cjs')

const quiet = { info() {}, warn() {}, error() {} }

function fakeIpcMain() {
  const handlers = new Map()
  const listeners = new Map()
  return {
    handle: (channel, fn) => handlers.set(channel, fn),
    on: (channel, fn) => listeners.set(channel, fn),
    invoke: (channel, event, ...args) => handlers.get(channel)(event, ...args),
    send: (channel, event, ...args) => listeners.get(channel)(event, ...args),
    channels: () => [...handlers.keys(), ...listeners.keys()],
  }
}

function fakeWindow() {
  const sent = []
  return { sent, destroyed: false, isDestroyed() { return this.destroyed }, webContents: { send: (...args) => sent.push(args) } }
}

function fakeTracing() {
  const tracing = { running: false, loads: 0 }
  tracing.getCategories = async () => recorderModule.PRESETS.standard.categories
  tracing.startRecording = async () => { tracing.running = true }
  tracing.stopRecording = async (file) => {
    tracing.running = false
    fs.writeFileSync(file, '{"traceEvents":[]}')
    return file
  }
  return tracing
}

function setup() {
  const ipcMain = fakeIpcMain()
  const main = fakeWindow()
  const audience = fakeWindow()
  const tracing = fakeTracing()
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'trace-ipc-')), 'traces')
  let moduleLoads = 0
  const ipc = registerTraceIpc({
    ipcMain,
    channels: IPC_CHANNELS,
    dir,
    appVersion: '1.2.3',
    getMainWindow: () => main,
    getAllWindows: () => [main, audience],
    loadRecorderModule: () => (moduleLoads += 1, recorderModule),
    getContentTracing: () => tracing,
    log: quiet,
  })
  return { ipcMain, main, audience, tracing, dir, ipc, moduleLoads: () => moduleLoads, mainEvent: { sender: main.webContents }, otherEvent: { sender: audience.webContents } }
}

describe('registerTraceIpc', () => {
  it('registers exactly the trace channels, and loads nothing until a trace is asked for', async () => {
    const t = setup()
    expect(t.ipcMain.channels().sort()).toEqual(
      [IPC_CHANNELS.TRACE_START.channel, IPC_CHANNELS.TRACE_STOP.channel, IPC_CHANNELS.TRACE_STATUS.channel, IPC_CHANNELS.TRACE_MARKER.channel].sort(),
    )
    expect(t.moduleLoads()).toBe(0)
    expect(t.ipc.isActive()).toBe(false)
    expect(await t.ipcMain.invoke(IPC_CHANNELS.TRACE_STATUS.channel, t.mainEvent)).toMatchObject({ state: 'idle', dir: t.dir })
    expect(await t.ipcMain.invoke(IPC_CHANNELS.TRACE_STOP.channel, t.mainEvent)).toMatchObject({ ok: false, reason: 'not-recording' })
    t.ipcMain.send(IPC_CHANNELS.TRACE_MARKER.channel, t.mainEvent, { kind: 'severe-frame', epochMs: 1 })
    expect(t.moduleLoads()).toBe(0)
    expect(t.tracing.running).toBe(false)
  })

  it('records and saves on request from the main window, with the page context in the sidecar', async () => {
    const t = setup()
    const started = await t.ipcMain.invoke(IPC_CHANNELS.TRACE_START.channel, t.mainEvent, { scene: 'session-play' })
    expect(started.ok).toBe(true)
    expect(t.moduleLoads()).toBe(1)
    expect(t.ipc.isActive()).toBe(true)
    expect(await t.ipcMain.invoke(IPC_CHANNELS.TRACE_STATUS.channel, t.mainEvent)).toMatchObject({ state: 'recording' })
    expect(await t.ipcMain.invoke(IPC_CHANNELS.TRACE_START.channel, t.mainEvent)).toMatchObject({ ok: false, reason: 'already-recording' })

    t.ipcMain.send(IPC_CHANNELS.TRACE_MARKER.channel, t.mainEvent, { kind: 'severe-frame', epochMs: Date.now(), ms: 70 })
    const stopped = await t.ipcMain.invoke(IPC_CHANNELS.TRACE_STOP.channel, t.mainEvent, { scene: 'session-play' })
    expect(stopped.ok).toBe(true)
    expect(stopped.result.markers).toBe(1)
    expect(path.dirname(stopped.result.file)).toBe(t.dir)
    expect(JSON.parse(fs.readFileSync(stopped.result.metaFile, 'utf8')).contextAtStart).toEqual({ scene: 'session-play' })
    expect(t.ipc.isActive()).toBe(false)
  })

  it('refuses everything from any window but the main one', async () => {
    const t = setup()
    expect(await t.ipcMain.invoke(IPC_CHANNELS.TRACE_START.channel, t.otherEvent)).toMatchObject({ ok: false, reason: 'untrusted' })
    expect(await t.ipcMain.invoke(IPC_CHANNELS.TRACE_STOP.channel, t.otherEvent)).toMatchObject({ ok: false, reason: 'untrusted' })
    expect(await t.ipcMain.invoke(IPC_CHANNELS.TRACE_STATUS.channel, t.otherEvent)).toMatchObject({ untrusted: true })
    expect(await t.ipcMain.invoke(IPC_CHANNELS.TRACE_START.channel, { sender: { not: 'a window' } })).toMatchObject({ ok: false, reason: 'untrusted' })
    expect(t.moduleLoads()).toBe(0)
    expect(t.tracing.running).toBe(false)

    await t.ipcMain.invoke(IPC_CHANNELS.TRACE_START.channel, t.mainEvent)
    t.ipcMain.send(IPC_CHANNELS.TRACE_MARKER.channel, t.otherEvent, { kind: 'severe-frame', epochMs: Date.now() })
    const stopped = await t.ipcMain.invoke(IPC_CHANNELS.TRACE_STOP.channel, t.mainEvent)
    expect(stopped.result.markers).toBe(0)
  })

  it('refuses when there is no main window (yet, or any more)', async () => {
    const ipcMain = fakeIpcMain()
    registerTraceIpc({ ipcMain, channels: IPC_CHANNELS, dir: 'x', getMainWindow: () => null, log: quiet })
    expect(await ipcMain.invoke(IPC_CHANNELS.TRACE_START.channel, { sender: {} })).toMatchObject({ ok: false, reason: 'untrusted' })
  })

  it('tells every open window when the recorder stopped by itself', async () => {
    const t = setup()
    const originalCreate = recorderModule.createTraceRecorder
    let captured = null
    recorderModule.createTraceRecorder = (options) => {
      captured = options
      return originalCreate(options)
    }
    try {
      await t.ipcMain.invoke(IPC_CHANNELS.TRACE_START.channel, t.mainEvent)
    } finally {
      recorderModule.createTraceRecorder = originalCreate
    }
    captured.onAutoStop({ ok: true, result: { file: 'x' } })
    expect(t.main.sent).toEqual([[IPC_CHANNELS.TRACE_STOPPED.channel, { ok: true, result: { file: 'x' } }]])
    expect(t.audience.sent).toEqual(t.main.sent)
    await t.ipc.dispose()
  })

  it('saves a trace still recording when asked to dispose (quit), and is a no-op when none was ever started', async () => {
    const idle = setup()
    await idle.ipc.dispose()
    expect(idle.moduleLoads()).toBe(0)

    const t = setup()
    await t.ipcMain.invoke(IPC_CHANNELS.TRACE_START.channel, t.mainEvent)
    expect(t.ipc.isActive()).toBe(true)
    await t.ipc.dispose()
    expect(t.ipc.isActive()).toBe(false)
    expect(fs.readdirSync(t.dir).some((name) => name.endsWith('.json') && !name.endsWith('.meta.json'))).toBe(true)
  })
})
