/**
 * What the renderer's WebGL really is, for the performance report.
 *
 * "Is the hit-burst layer on the GPU?" depends on WebGL2 existing and being
 * hardware: a software renderer (SwiftShader, "Microsoft Basic Render Driver")
 * answers `getContext('webgl2')` too, just slowly. The unmasked renderer string
 * tells them apart. Asked once and kept, so it is never a per-frame cost.
 */
export interface WebglInfo {
  webgl2: boolean
  /** The unmasked renderer string (the GPU model, or the software rasteriser), when the browser reveals it. */
  renderer: string | null
}

let cached: WebglInfo | null = null

export function describeWebgl(): WebglInfo {
  if (cached) return cached
  let info: WebglInfo = { webgl2: false, renderer: null }
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2')
    if (gl) {
      const debug = gl.getExtension('WEBGL_debug_renderer_info')
      const renderer = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : null
      info = { webgl2: true, renderer: typeof renderer === 'string' ? renderer : null }
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
  } catch {
    // Reported as unavailable.
  }
  cached = info
  return info
}
