// Remembers where the main window was and whether it was maximized, so a
// windowed or maximized session comes back the way it was left.
//
// This is the companion to window-mode.cjs, which remembers the one thing that
// file is about: full screen vs. windowed. It does not cover the rest of the
// windowed state -- a window maximized with the title bar's button, or dragged
// to a size and a screen -- and without this, every launch came up as a
// 1200x800 window in the middle of the primary display. Main-process JSON for
// the same reason as window-mode.json: it is needed before any renderer exists.
const fs = require('node:fs')

// The window's own minimums (see createWindow). A stored size below them is corrupt.
const MIN_WIDTH = 640
const MIN_HEIGHT = 480

// How much of the window has to be on a screen for it to count as reachable:
// enough to grab the title bar. A monitor that was unplugged since the last
// run must not leave the window somewhere nothing can reach it.
const MIN_VISIBLE_WIDTH = 120
const MIN_VISIBLE_HEIGHT = 60

const DEFAULT_PLACEMENT = Object.freeze({ maximized: false, bounds: null })

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value)
}

/** Returns the bounds if they are four finite numbers of a plausible size, otherwise null. */
function sanitizeBounds(bounds) {
  if (!bounds || typeof bounds !== 'object') return null
  const { x, y, width, height } = bounds
  if (![x, y, width, height].every(isFiniteNumber)) return null
  if (width < MIN_WIDTH || height < MIN_HEIGHT) return null
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) }
}

function readWindowPlacement(settingsPath) {
  try {
    const parsed = JSON.parse(fs.readFileSync(settingsPath, 'utf-8'))
    return { maximized: parsed.maximized === true, bounds: sanitizeBounds(parsed.bounds) }
  } catch {
    return { ...DEFAULT_PLACEMENT }
  }
}

function writeWindowPlacement(settingsPath, placement) {
  const bounds = sanitizeBounds(placement.bounds)
  fs.writeFileSync(settingsPath, JSON.stringify({ maximized: placement.maximized === true, bounds }))
}

/**
 * Whether enough of `bounds` lies on one of `displays` (Electron Display
 * objects) for the window to be grabbed and moved.
 */
function boundsOnSomeDisplay(bounds, displays) {
  if (!bounds || !Array.isArray(displays)) return false
  return displays.some((display) => {
    const area = display.workArea ?? display.bounds
    if (!area) return false
    const overlapWidth = Math.min(bounds.x + bounds.width, area.x + area.width) - Math.max(bounds.x, area.x)
    const overlapHeight = Math.min(bounds.y + bounds.height, area.y + area.height) - Math.max(bounds.y, area.y)
    return overlapWidth >= MIN_VISIBLE_WIDTH && overlapHeight >= MIN_VISIBLE_HEIGHT
  })
}

/**
 * The placement to store for `win` right now.
 *
 * `getNormalBounds()` is the size and position the window has when neither
 * maximized nor full screen, whatever it is at this moment -- so dragging the
 * window around while maximized, or being in full screen, never overwrites the
 * size it will come back to. The maximized flag is the one thing a transient
 * state can corrupt: a minimized or full-screen window can report itself as
 * maximized, or not, for reasons that say nothing about what the user chose --
 * so in those states the previous answer stands.
 */
function capturePlacement(win, previous = DEFAULT_PLACEMENT) {
  if (!win || win.isDestroyed()) return previous
  const transient = win.isFullScreen() || win.isMinimized()
  return {
    maximized: transient ? previous.maximized : win.isMaximized(),
    bounds: sanitizeBounds(win.getNormalBounds()) ?? previous.bounds,
  }
}

/**
 * Debounced saving. Resizing and dragging fire an event per pixel; writing the
 * file for each would be a disk write per frame. `flush()` writes at once (the
 * window is about to close), `cancel()` drops a pending write.
 *
 * @param {{ capture: () => object, write: (placement: object) => void, delayMs?: number }} options
 */
function createPlacementSaver({ capture, write, delayMs = 500 }) {
  let timer = null
  const run = () => {
    timer = null
    try {
      write(capture())
    } catch (error) {
      // A full disk must not take the window down with it.
      console.error('[main] could not save the window placement:', error)
    }
  }
  return {
    schedule() {
      if (timer !== null) clearTimeout(timer)
      timer = setTimeout(run, delayMs)
    },
    flush() {
      if (timer !== null) clearTimeout(timer)
      run()
    },
    cancel() {
      if (timer !== null) clearTimeout(timer)
      timer = null
    },
  }
}

module.exports = {
  readWindowPlacement,
  writeWindowPlacement,
  boundsOnSomeDisplay,
  capturePlacement,
  createPlacementSaver,
  sanitizeBounds,
  DEFAULT_PLACEMENT,
  MIN_WIDTH,
  MIN_HEIGHT,
}
