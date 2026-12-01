import { describe, expect, it } from 'vitest'
import { getBurstGpuStatus, mountBurstRenderer, parseCssColor, spawnBurst, registerBurstAnchor } from '../burstRenderer'

describe('burst renderer without WebGL2', () => {
  it('reports failed and leaves every lane on its DOM bursts', () => {
    // jsdom has no WebGL2RenderingContext: the layer must degrade, not throw.
    const unmount = mountBurstRenderer(document.createElement('canvas'))
    expect(getBurstGpuStatus()).toBe('failed')
    expect(() => unmount()).not.toThrow()
  })

  it('refuses a spawn so the caller can draw it itself', () => {
    const { anchor, release } = registerBurstAnchor(document.createElement('div'))
    expect(
      spawnBurst({
        anchor,
        xPercent: 25,
        yPx: 10,
        hitColor: '#fff',
        sparkColor: '#0ff',
        bloomPx: 40,
        durationMs: 620,
        emphasis: 1,
        golden: false,
        particleCount: 10,
      }),
    ).toBe(false)
    release()
  })
})

describe('parseCssColor', () => {
  it('reads hex colours without touching a canvas', () => {
    expect(parseCssColor('#0ff')).toEqual([0, 1, 1])
    const gold = parseCssColor('#ffd700')
    expect(gold[0]).toBe(1)
    expect(gold[1]).toBeCloseTo(215 / 255, 6)
    expect(gold[2]).toBe(0)
  })

  it('returns the same array for the same colour (resolved once, then cached)', () => {
    expect(parseCssColor('#123456')).toBe(parseCssColor('#123456'))
  })
})
