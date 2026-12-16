// IPC for the opt-in Chromium trace recorder (see trace-recorder.cjs).
//
// Registering this costs five handlers. The recorder itself -- and Electron's
// `contentTracing` -- are only loaded the first time a trace is asked for, so a
// run that never traces pays nothing. Only the main window may start or stop
// one: the audience window shares the preload but has no business tracing.
'use strict'

function registerTraceIpc({
  ipcMain,
  channels,
  dir,
  appVersion = null,
  getMainWindow,
  getAllWindows = () => [],
  loadRecorderModule = () => require('./trace-recorder.cjs'),
  getContentTracing = () => require('electron').contentTracing,
  log = console,
}) {
  let recorder = null

  const trusted = (event) => {
    const win = getMainWindow()
    return Boolean(win && !win.isDestroyed?.() && event && event.sender === win.webContents)
  }

  function broadcastStopped(result) {
    for (const win of getAllWindows()) {
      try {
        if (!win.isDestroyed()) win.webContents.send(channels.TRACE_STOPPED.channel, result)
      } catch (error) {
        log.warn?.('[trace] could not tell a window the trace stopped:', error)
      }
    }
  }

  function ensureRecorder() {
    if (recorder) return recorder
    const mod = loadRecorderModule()
    recorder = mod.createTraceRecorder({
      contentTracing: getContentTracing(),
      dir,
      appVersion,
      settings: mod.traceSettingsFromEnv(),
      onAutoStop: broadcastStopped,
      log,
    })
    return recorder
  }

  const refuse = { ok: false, reason: 'untrusted', message: 'Only the main window can record a trace.' }

  ipcMain.handle(channels.TRACE_START.channel, async (event, context) => {
    if (!trusted(event)) return refuse
    return ensureRecorder().start(context)
  })

  ipcMain.handle(channels.TRACE_STOP.channel, async (event, context) => {
    if (!trusted(event)) return refuse
    if (!recorder) return { ok: false, reason: 'not-recording', message: 'No trace is recording.' }
    return recorder.stop({ reason: 'user', context })
  })

  ipcMain.handle(channels.TRACE_STATUS.channel, (event) => {
    if (!trusted(event)) return { state: 'idle', untrusted: true }
    return recorder ? recorder.status() : { state: 'idle', id: null, dir, last: null }
  })

  ipcMain.on(channels.TRACE_MARKER.channel, (event, marker) => {
    if (recorder && trusted(event)) recorder.noteMarker(marker)
  })

  return {
    isActive: () => Boolean(recorder && recorder.isActive()),
    dispose: async () => {
      if (recorder) await recorder.dispose()
    },
  }
}

module.exports = { registerTraceIpc }
