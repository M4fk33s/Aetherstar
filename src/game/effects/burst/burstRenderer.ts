import { useSyncExternalStore } from 'react'
import { cancelFrame, frame } from 'framer-motion'
import { isSongPaused } from '../../../stage/pause/pauseStore'
import { createBurstParticles } from '../hitFx'
import { GOLDEN_COLOR, TIER_COLOR } from '../../hud/tierColor'
import {
  BURST_FLOATS,
  GOLDEN_EMPHASIS,
  MAX_BURSTS,
  MAX_PARTICLES,
  burstLifetimeMs,
  packBurst,
  type BurstInstance,
} from './burstCurves'
import { BURST_FRAGMENT_SHADER, BURST_VERTEX_SHADER, VERTICES_PER_BURST } from './burstShaders'

/**
 * The GPU hit-burst layer.
 *
 * Bursts used to be ~17 DOM nodes each (a ring, twelve sparks, pseudo-element
 * bloom and starburst), every one a compositor layer with its own animation.
 * Eight singers, three bursts each, is a few hundred layers created and torn
 * down per second on top of a playing video -- the cost that made frames sag.
 * This draws every burst of every lane into ONE canvas with ONE instanced draw
 * call: the CPU packs a burst into a 20-float record when it is spawned and
 * never touches it again; the vertex shader animates it from `uTime`.
 *
 * Nothing here runs unless a burst is alive: the frame callbacks are registered
 * on the first spawn and cancelled when the last burst ends (after clearing the
 * canvas once), so an idle stage pays nothing.
 *
 * It is an *enhancement*: if WebGL2 is missing, the context is lost, or the
 * shaders fail to build, `useBurstGpuReady()` is false and LaneHitFx falls back
 * to the CSS bursts it always had.
 */

type GpuStatus = 'idle' | 'ready' | 'failed'

let status: GpuStatus = 'idle'
const statusListeners = new Set<() => void>()

function setStatus(next: GpuStatus): void {
  if (status === next) return
  status = next
  statusListeners.forEach((listener) => listener())
}

function subscribeStatus(listener: () => void): () => void {
  statusListeners.add(listener)
  return () => {
    statusListeners.delete(listener)
  }
}

export function getBurstGpuStatus(): GpuStatus {
  return status
}

/** True while the GPU layer is up, so a lane draws its bursts there instead of in the DOM. */
export function useBurstGpuReady(): boolean {
  return useSyncExternalStore(
    subscribeStatus,
    () => status === 'ready',
    () => false,
  )
}

// ---------------------------------------------------------------------------
// Lane anchors
// ---------------------------------------------------------------------------

/**
 * A lane's hit layer, registered so bursts can be placed in canvas space.
 *
 * Its rectangle is *cached*, not read per hit: a hit lands in the middle of the
 * frame's update step, after other subscribers have already dirtied styles, and
 * a `getBoundingClientRect` there would be a forced synchronous layout on the
 * very frame the burst has to be cheap. The cache is refreshed at the start of
 * the frame, when layout is clean (see `onRead`), and on resize.
 */
export interface BurstAnchor {
  readonly element: HTMLElement
}

interface AnchorRecord extends BurstAnchor {
  left: number
  top: number
  width: number
  height: number
  readAt: number
}

const anchors = new Set<AnchorRecord>()

function readAnchor(anchor: AnchorRecord, now: number): void {
  const rect = anchor.element.getBoundingClientRect()
  anchor.left = rect.left
  anchor.top = rect.top
  anchor.width = rect.width
  anchor.height = rect.height
  anchor.readAt = now
}

export function registerBurstAnchor(element: HTMLElement): { anchor: BurstAnchor; release: () => void } {
  const record: AnchorRecord = { element, left: 0, top: 0, width: 0, height: 0, readAt: -Infinity }
  anchors.add(record)
  return {
    anchor: record,
    release: () => {
      anchors.delete(record)
    },
  }
}

// ---------------------------------------------------------------------------
// Colours
// ---------------------------------------------------------------------------

const colorCache = new Map<string, readonly [number, number, number]>()
let colorContext: CanvasRenderingContext2D | null | undefined

/** Any CSS colour (the lane colours are `oklch()`) to 0..1 sRGB, resolved by the browser itself and cached. */
export function parseCssColor(css: string): readonly [number, number, number] {
  const cached = colorCache.get(css)
  if (cached) return cached

  let rgb: readonly [number, number, number] = [1, 1, 1]
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(css.trim())
  if (hex) {
    const digits = hex[1].length === 3 ? [...hex[1]].map((d) => d + d).join('') : hex[1]
    rgb = [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16) / 255) as unknown as [number, number, number]
  } else if (typeof document !== 'undefined') {
    if (colorContext === undefined) {
      colorContext = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
      if (colorContext) {
        colorContext.canvas.width = 1
        colorContext.canvas.height = 1
      }
    }
    if (colorContext) {
      colorContext.clearRect(0, 0, 1, 1)
      colorContext.fillStyle = '#ffffff'
      colorContext.fillStyle = css
      colorContext.fillRect(0, 0, 1, 1)
      const data = colorContext.getImageData(0, 0, 1, 1).data
      rgb = [data[0] / 255, data[1] / 255, data[2] / 255]
    }
  }
  colorCache.set(css, rgb)
  return rgb
}

// ---------------------------------------------------------------------------
// Spawning
// ---------------------------------------------------------------------------

export interface BurstSpawn {
  anchor: BurstAnchor
  /** Where across the lane, in percent of its width. */
  xPercent: number
  /** Where down the lane, in px. */
  yPx: number
  hitColor: string
  sparkColor: string
  bloomPx: number
  durationMs: number
  emphasis: number
  golden: boolean
  particleCount: number
}

/** The mounted renderer's entry point, or null when the GPU layer is not up. */
let activeSpawn: ((spawn: BurstSpawn) => void) | null = null

/** Draws a burst on the GPU layer. Returns false (and draws nothing) when it is not up, so the caller can use the DOM. */
export function spawnBurst(spawn: BurstSpawn): boolean {
  if (status !== 'ready' || !activeSpawn) return false
  activeSpawn(spawn)
  return true
}

// ---------------------------------------------------------------------------
// The renderer
// ---------------------------------------------------------------------------

/** Rectangles are re-read every this many frames while bursts are alive. */
const RECT_REFRESH_FRAMES = 8
/** An idle layer's cached rectangles are trusted for this long. */
const RECT_STALE_MS = 4000
/** The effect clock never advances more than this per frame, so a stalled tab cannot fast-forward every burst to its end. */
const MAX_FRAME_DT_MS = 64
/** Backing-store resolution cap. Sparks are soft, so a 4K display does not need 4K of them. */
const MAX_PIXEL_RATIO = 1.5
/**
 * How long after the layer comes up it is exercised once (see `warm` below):
 * late enough that the stage's own mount work -- the video, the lanes -- is
 * done, early enough that it is over long before the first note of any song.
 */
const WARM_UP_DELAY_MS = 350

interface GpuResources {
  program: WebGLProgram
  vao: WebGLVertexArrayObject
  buffer: WebGLBuffer
  uTime: WebGLUniformLocation
  uCanvas: WebGLUniformLocation
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)
  if (!shader) throw new Error('could not create a shader')
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader)
    gl.deleteShader(shader)
    throw new Error(`burst shader failed to compile: ${log}`)
  }
  return shader
}

function buildResources(gl: WebGL2RenderingContext): GpuResources {
  const vertex = compile(gl, gl.VERTEX_SHADER, BURST_VERTEX_SHADER)
  const fragment = compile(gl, gl.FRAGMENT_SHADER, BURST_FRAGMENT_SHADER)
  const program = gl.createProgram()
  if (!program) throw new Error('could not create a program')
  gl.attachShader(program, vertex)
  gl.attachShader(program, fragment)
  gl.linkProgram(program)
  gl.deleteShader(vertex)
  gl.deleteShader(fragment)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program)
    gl.deleteProgram(program)
    throw new Error(`burst program failed to link: ${log}`)
  }

  const vao = gl.createVertexArray()
  const buffer = gl.createBuffer()
  const uTime = gl.getUniformLocation(program, 'uTime')
  const uCanvas = gl.getUniformLocation(program, 'uCanvas')
  if (!vao || !buffer || !uTime || !uCanvas) throw new Error('burst program is missing a resource')

  gl.bindVertexArray(vao)
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, MAX_BURSTS * BURST_FLOATS * 4, gl.DYNAMIC_DRAW)
  const attributes = ['aTiming', 'aHit', 'aSpark', 'aFlags', 'aClip']
  attributes.forEach((name, slot) => {
    const location = gl.getAttribLocation(program, name)
    if (location < 0) throw new Error(`burst program lost attribute ${name}`)
    gl.enableVertexAttribArray(location)
    gl.vertexAttribPointer(location, 4, gl.FLOAT, false, BURST_FLOATS * 4, slot * 16)
    gl.vertexAttribDivisor(location, 1)
  })
  gl.bindVertexArray(null)

  // The spray every slot shares: uploaded once, never again.
  const geometry = createBurstParticles(MAX_PARTICLES)
  const geomA = new Float32Array(MAX_PARTICLES * 4)
  const geomB = new Float32Array(MAX_PARTICLES * 4)
  geometry.forEach((particle, i) => {
    geomA.set([particle.dxPx, particle.dyPx, particle.sizePx, particle.stretch], i * 4)
    geomB.set([particle.delayMs, particle.angleDeg, particle.spinDeg, particle.gravityPx], i * 4)
  })
  gl.useProgram(program)
  gl.uniform4fv(gl.getUniformLocation(program, 'uGeomA'), geomA)
  gl.uniform4fv(gl.getUniformLocation(program, 'uGeomB'), geomB)

  return { program, vao, buffer, uTime, uCanvas }
}

/**
 * Brings the GPU layer up on `canvas` (which must cover the stage). Returns the
 * teardown. Never throws: any failure leaves the status at 'failed' and the
 * lanes on their DOM bursts.
 */
export function mountBurstRenderer(canvas: HTMLCanvasElement): () => void {
  if (typeof WebGL2RenderingContext === 'undefined') {
    setStatus('failed')
    return () => {}
  }

  const gl = canvas.getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: false,
  })
  if (!gl) {
    setStatus('failed')
    return () => {}
  }

  let resources: GpuResources | null = null
  const data = new Float32Array(MAX_BURSTS * BURST_FLOATS)
  const endsAt = new Float64Array(MAX_BURSTS)
  let count = 0
  let uploadPending = false

  let cssWidth = 1
  let cssHeight = 1
  let canvasLeft = 0
  let canvasTop = 0
  let canvasReadAt = -Infinity
  let rectsDirty = true

  /** The effect clock. It stops while the song is paused, so a held burst holds its frame. */
  let effectTime = 0
  let lastWallMs = 0
  let framesSinceRectRead = 0
  let running = false
  let warmTimer: ReturnType<typeof setTimeout> | null = null

  const readCanvasRect = (now: number) => {
    const rect = canvas.getBoundingClientRect()
    canvasLeft = rect.left
    canvasTop = rect.top
    canvasReadAt = now
  }

  const refreshRects = (now: number) => {
    readCanvasRect(now)
    anchors.forEach((anchor) => readAnchor(anchor, now))
    rectsDirty = false
    framesSinceRectRead = 0
  }

  // Start of the frame: the DOM is clean, so measuring is free, and the clock advances.
  const onRead = () => {
    const wall = performance.now()
    const dt = Math.min(MAX_FRAME_DT_MS, wall - lastWallMs)
    lastWallMs = wall
    if (!isSongPaused()) effectTime += dt
    framesSinceRectRead += 1
    if (rectsDirty || framesSinceRectRead >= RECT_REFRESH_FRAMES) refreshRects(wall)
  }

  const stopLoop = () => {
    if (!running) return
    running = false
    cancelFrame(onRead)
    cancelFrame(onDraw)
  }

  // After the render step: this frame's spawns (made in the update step) are drawn this frame.
  const onDraw = () => {
    if (!resources) return

    let kept = 0
    for (let i = 0; i < count; i += 1) {
      if (endsAt[i] > effectTime) {
        if (kept !== i) {
          data.copyWithin(kept * BURST_FLOATS, i * BURST_FLOATS, (i + 1) * BURST_FLOATS)
          endsAt[kept] = endsAt[i]
        }
        kept += 1
      }
    }
    if (kept !== count) {
      count = kept
      uploadPending = true
    }

    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)

    if (count === 0) {
      stopLoop()
      return
    }

    gl.useProgram(resources.program)
    gl.bindVertexArray(resources.vao)
    if (uploadPending) {
      gl.bindBuffer(gl.ARRAY_BUFFER, resources.buffer)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, count * BURST_FLOATS)
      uploadPending = false
    }
    gl.uniform1f(resources.uTime, effectTime)
    gl.uniform2f(resources.uCanvas, cssWidth, cssHeight)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.drawArraysInstanced(gl.TRIANGLES, 0, VERTICES_PER_BURST, count)
    gl.bindVertexArray(null)
  }

  /**
   * Pays the first-hit costs up front, while nobody is watching.
   *
   * WebGL defers real work to the first draw: on Windows the browser's GL
   * layer (ANGLE) translates and compiles the shaders then, not at
   * `linkProgram`, and the canvas's backing store and compositor layer are
   * only created once something is drawn into it. Left alone, all of that
   * lands on the frame of the singer's first hit -- the one that measured as a
   * 70-130 ms frame in the first seconds of a song and never again. So the
   * pipeline is run once now: one full golden burst (every code path of the
   * shader), then cleared in the same task so nothing is ever presented. The
   * colours the burst will use are parsed here too, which creates the 2D
   * canvas `parseCssColor` needs the first time it sees an `oklch()` value.
   *
   * Best effort, and a no-op once a real burst has been spawned.
   */
  const warm = () => {
    warmTimer = null
    if (!resources || running || count > 0) return
    try {
      Object.values(TIER_COLOR).forEach(parseCssColor)
      parseCssColor(GOLDEN_COLOR)

      const record = new Float32Array(BURST_FLOATS)
      packBurst(record, 0, {
        originX: cssWidth / 2,
        originY: cssHeight / 2,
        startMs: 0,
        durationMs: 600,
        hit: [1, 1, 1],
        spark: [1, 1, 1],
        bloomPx: 48,
        emphasis: GOLDEN_EMPHASIS,
        golden: true,
        particleCount: MAX_PARTICLES,
        clip: [0, 0, cssWidth, cssHeight],
      })
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.useProgram(resources.program)
      gl.bindVertexArray(resources.vao)
      gl.bindBuffer(gl.ARRAY_BUFFER, resources.buffer)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, record, 0, BURST_FLOATS)
      gl.uniform1f(resources.uTime, 150)
      gl.uniform2f(resources.uCanvas, cssWidth, cssHeight)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      gl.drawArraysInstanced(gl.TRIANGLES, 0, VERTICES_PER_BURST, 1)
      gl.bindVertexArray(null)
      gl.clear(gl.COLOR_BUFFER_BIT)
      // The buffer now holds the warm-up record, not the live bursts.
      uploadPending = true
    } catch {
      // Nothing here is needed for correctness; the first real hit just pays for itself.
    }
  }

  const startLoop = () => {
    if (running) return
    running = true
    lastWallMs = performance.now()
    framesSinceRectRead = 0
    frame.read(onRead, true)
    frame.postRender(onDraw, true)
  }

  const spawn = (input: BurstSpawn) => {
    const anchor = input.anchor as AnchorRecord
    const now = performance.now()
    // Normally the frame loop keeps these fresh; a layer that has been idle
    // for a while re-reads once rather than trust a stale rectangle.
    if (now - anchor.readAt > RECT_STALE_MS || now - canvasReadAt > RECT_STALE_MS) refreshRects(now)

    const left = anchor.left - canvasLeft
    const top = anchor.top - canvasTop
    const burst: BurstInstance = {
      originX: left + (input.xPercent / 100) * anchor.width,
      originY: top + input.yPx,
      startMs: effectTime,
      durationMs: input.durationMs,
      hit: parseCssColor(input.hitColor),
      spark: parseCssColor(input.sparkColor),
      bloomPx: input.bloomPx,
      emphasis: input.emphasis,
      golden: input.golden,
      particleCount: input.particleCount,
      clip: [left, top, left + anchor.width, top + anchor.height],
    }

    // A full buffer drops its oldest burst: the newest hit is the one being looked at.
    if (count === MAX_BURSTS) {
      data.copyWithin(0, BURST_FLOATS, MAX_BURSTS * BURST_FLOATS)
      endsAt.copyWithin(0, 1, MAX_BURSTS)
      count -= 1
    }
    packBurst(data, count, burst)
    endsAt[count] = effectTime + burstLifetimeMs(input.durationMs)
    count += 1
    uploadPending = true
    startLoop()
  }

  const resize = () => {
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO)
    cssWidth = Math.max(1, canvas.clientWidth)
    cssHeight = Math.max(1, canvas.clientHeight)
    canvas.width = Math.max(1, Math.round(cssWidth * ratio))
    canvas.height = Math.max(1, Math.round(cssHeight * ratio))
    rectsDirty = true
  }

  const bringUp = (): boolean => {
    try {
      resources = buildResources(gl)
      resize()
      activeSpawn = spawn
      setStatus('ready')
      if (warmTimer !== null) clearTimeout(warmTimer)
      warmTimer = setTimeout(warm, WARM_UP_DELAY_MS)
      return true
    } catch (error) {
      console.warn('[burst] GPU burst layer unavailable, using DOM bursts:', error)
      resources = null
      activeSpawn = null
      setStatus('failed')
      return false
    }
  }

  const onContextLost = (event: Event) => {
    event.preventDefault()
    stopLoop()
    if (warmTimer !== null) clearTimeout(warmTimer)
    warmTimer = null
    count = 0
    resources = null
    activeSpawn = null
    setStatus('failed')
  }
  const onContextRestored = () => {
    bringUp()
  }
  const markRectsDirty = () => {
    rectsDirty = true
  }

  canvas.addEventListener('webglcontextlost', onContextLost)
  canvas.addEventListener('webglcontextrestored', onContextRestored)
  window.addEventListener('resize', markRectsDirty)
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize)
  observer?.observe(canvas)

  bringUp()

  return () => {
    stopLoop()
    if (warmTimer !== null) clearTimeout(warmTimer)
    warmTimer = null
    observer?.disconnect()
    window.removeEventListener('resize', markRectsDirty)
    canvas.removeEventListener('webglcontextlost', onContextLost)
    canvas.removeEventListener('webglcontextrestored', onContextRestored)
    if (resources) {
      gl.deleteProgram(resources.program)
      gl.deleteBuffer(resources.buffer)
      gl.deleteVertexArray(resources.vao)
      resources = null
    }
    // A medley has two stages for a moment, and the newer layer is the one in
    // use: the older one leaving must not report the GPU layer as gone, or
    // every later burst of that song falls back to the DOM.
    if (activeSpawn === spawn || activeSpawn === null) {
      activeSpawn = null
      setStatus('idle')
    }
  }
}
