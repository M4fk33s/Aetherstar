// @vitest-environment node
// describe/expect/it come from Vitest's globals (vite.config.ts test.globals: true)
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const {
  readWindowPlacement,
  writeWindowPlacement,
  boundsOnSomeDisplay,
  capturePlacement,
  createPlacementSaver,
  sanitizeBounds,
} = require('../window-placement.cjs')

function tempSettingsPath() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'window-placement-')), 'window-placement.json')
}

const BOUNDS = { x: 120, y: 80, width: 1400, height: 900 }

function fakeWindow(overrides = {}) {
  return {
    isDestroyed: () => false,
    isFullScreen: () => false,
    isMinimized: () => false,
    isMaximized: () => false,
    getNormalBounds: () => BOUNDS,
    ...overrides,
  }
}

describe('readWindowPlacement / writeWindowPlacement', () => {
  it('defaults to "not maximized, no remembered position" when nothing has been written', () => {
    expect(readWindowPlacement(tempSettingsPath())).toEqual({ maximized: false, bounds: null })
  })

  it('round-trips a maximized window and its restore bounds', () => {
    const settingsPath = tempSettingsPath()
    writeWindowPlacement(settingsPath, { maximized: true, bounds: BOUNDS })
    expect(readWindowPlacement(settingsPath)).toEqual({ maximized: true, bounds: BOUNDS })
  })

  it('falls back to the defaults on a corrupt file rather than throwing at startup', () => {
    const settingsPath = tempSettingsPath()
    fs.writeFileSync(settingsPath, '{ not valid json')
    expect(() => readWindowPlacement(settingsPath)).not.toThrow()
    expect(readWindowPlacement(settingsPath)).toEqual({ maximized: false, bounds: null })
  })

  it('treats any non-true maximized value as not maximized', () => {
    const settingsPath = tempSettingsPath()
    fs.writeFileSync(settingsPath, JSON.stringify({ maximized: 'yes', bounds: BOUNDS }))
    expect(readWindowPlacement(settingsPath).maximized).toBe(false)
  })
})

describe('sanitizeBounds', () => {
  it('accepts a normal window and rounds it to whole pixels', () => {
    expect(sanitizeBounds({ x: 10.4, y: 20.6, width: 1000.2, height: 700.7 })).toEqual({ x: 10, y: 21, width: 1000, height: 701 })
  })

  it('rejects anything that is not four finite numbers', () => {
    expect(sanitizeBounds(null)).toBeNull()
    expect(sanitizeBounds({ x: 0, y: 0, width: NaN, height: 600 })).toBeNull()
    expect(sanitizeBounds({ x: '0', y: 0, width: 800, height: 600 })).toBeNull()
    expect(sanitizeBounds({ x: 0, y: 0, width: Infinity, height: 600 })).toBeNull()
  })

  it('rejects a size below the window\'s own minimum -- that file is corrupt, not a preference', () => {
    expect(sanitizeBounds({ x: 0, y: 0, width: 100, height: 100 })).toBeNull()
  })

  it('keeps a window that sits at negative coordinates (a monitor to the left of the primary)', () => {
    expect(sanitizeBounds({ x: -1920, y: 0, width: 1280, height: 720 })).toEqual({ x: -1920, y: 0, width: 1280, height: 720 })
  })
})

describe('boundsOnSomeDisplay', () => {
  const primary = { workArea: { x: 0, y: 0, width: 1920, height: 1040 } }
  const left = { workArea: { x: -1920, y: 0, width: 1920, height: 1040 } }

  it('is true for a window on a screen', () => {
    expect(boundsOnSomeDisplay(BOUNDS, [primary])).toBe(true)
  })

  it('is true for a window on a second screen', () => {
    expect(boundsOnSomeDisplay({ x: -1500, y: 100, width: 1200, height: 800 }, [primary, left])).toBe(true)
  })

  it('is false when the screen the window was on has been unplugged', () => {
    expect(boundsOnSomeDisplay({ x: -1500, y: 100, width: 1200, height: 800 }, [primary])).toBe(false)
  })

  it('is false when only a sliver is left on screen -- too little to grab', () => {
    expect(boundsOnSomeDisplay({ x: 1880, y: 100, width: 1200, height: 800 }, [primary])).toBe(false)
  })

  it('is false for no displays or no bounds', () => {
    expect(boundsOnSomeDisplay(BOUNDS, [])).toBe(false)
    expect(boundsOnSomeDisplay(null, [primary])).toBe(false)
  })
})

describe('capturePlacement', () => {
  const previous = { maximized: true, bounds: { x: 1, y: 2, width: 900, height: 600 } }

  it('reads the maximized flag and the restore bounds from a normal window', () => {
    expect(capturePlacement(fakeWindow({ isMaximized: () => true }), previous)).toEqual({ maximized: true, bounds: BOUNDS })
    expect(capturePlacement(fakeWindow({ isMaximized: () => false }), previous)).toEqual({ maximized: false, bounds: BOUNDS })
  })

  it('keeps the previous maximized answer while full screen -- that state says nothing about what the user chose', () => {
    const result = capturePlacement(fakeWindow({ isFullScreen: () => true, isMaximized: () => false }), previous)
    expect(result.maximized).toBe(true)
  })

  it('keeps the previous maximized answer while minimized', () => {
    const result = capturePlacement(fakeWindow({ isMinimized: () => true, isMaximized: () => false }), previous)
    expect(result.maximized).toBe(true)
  })

  it('still records the restore bounds while full screen, so leaving it returns to the last size', () => {
    expect(capturePlacement(fakeWindow({ isFullScreen: () => true }), previous).bounds).toEqual(BOUNDS)
  })

  it('keeps the previous placement for a window that is already gone', () => {
    expect(capturePlacement(fakeWindow({ isDestroyed: () => true }), previous)).toBe(previous)
    expect(capturePlacement(null, previous)).toBe(previous)
  })

  it('keeps the previous bounds if the window reports nonsense', () => {
    expect(capturePlacement(fakeWindow({ getNormalBounds: () => ({ x: 0, y: 0, width: 0, height: 0 }) }), previous).bounds).toEqual(previous.bounds)
  })
})

describe('createPlacementSaver', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('writes once after a burst of resize events, not once per event', () => {
    const write = vi.fn()
    const saver = createPlacementSaver({ capture: () => ({ maximized: false, bounds: BOUNDS }), write, delayMs: 500 })
    for (let i = 0; i < 50; i += 1) {
      saver.schedule()
      vi.advanceTimersByTime(10)
    }
    expect(write).not.toHaveBeenCalled()
    vi.advanceTimersByTime(500)
    expect(write).toHaveBeenCalledTimes(1)
  })

  it('flush() writes at once and leaves nothing pending', () => {
    const write = vi.fn()
    const saver = createPlacementSaver({ capture: () => ({ maximized: true, bounds: BOUNDS }), write })
    saver.schedule()
    saver.flush()
    expect(write).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(5000)
    expect(write).toHaveBeenCalledTimes(1)
  })

  it('cancel() drops a pending write', () => {
    const write = vi.fn()
    const saver = createPlacementSaver({ capture: () => ({ maximized: false, bounds: BOUNDS }), write })
    saver.schedule()
    saver.cancel()
    vi.advanceTimersByTime(5000)
    expect(write).not.toHaveBeenCalled()
  })

  it('survives a failing write -- a full disk must not take the window down', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const saver = createPlacementSaver({
      capture: () => ({ maximized: false, bounds: BOUNDS }),
      write: () => {
        throw new Error('ENOSPC')
      },
    })
    expect(() => saver.flush()).not.toThrow()
    error.mockRestore()
  })
})
