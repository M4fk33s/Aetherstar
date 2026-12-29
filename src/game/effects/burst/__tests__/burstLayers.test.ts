import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountBurstRenderer, spawnBurst, type BurstSpawn } from '../burstRenderer'

// Any GL call answers with something that can be called again.
const gl: any = new Proxy(function () {}, {
  get: (_target, key) => (key === Symbol.toPrimitive ? () => 1 : gl),
  apply: () => gl,
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('two burst layers, as in a medley change-over', () => {
  it('keeps drawing on the newer one after the older one leaves', () => {
    vi.stubGlobal('WebGL2RenderingContext', class {})
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(gl)
    const leaveOld = mountBurstRenderer(document.createElement('canvas'))
    const leaveNew = mountBurstRenderer(document.createElement('canvas'))
    leaveOld()
    const anchor = { left: 0, top: 0, width: 1, height: 1, readAt: performance.now() + 1e9 }
    const burst = { anchor, xPercent: 0, yPx: 0, durationMs: 1, hitColor: '#fff', sparkColor: '#fff', bloomPx: 1, emphasis: 1, golden: false, particleCount: 1 }
    expect(spawnBurst(burst as unknown as BurstSpawn)).toBe(true)
    leaveNew()
    expect(spawnBurst(burst as unknown as BurstSpawn)).toBe(false)
  })
})
