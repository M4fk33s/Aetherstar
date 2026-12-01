import { describe, expect, it } from 'vitest'
import {
  BURST_ELEMENTS,
  BURST_FLOATS,
  ELEMENT_SUN,
  GOLDEN_EMPHASIS,
  KEYS,
  MAX_PARTICLES,
  burstLifetimeMs,
  ease,
  keyframe,
  packBurst,
  particleState,
  type ParticleGeometry,
} from '../burstCurves'
import { BURST_FRAGMENT_SHADER, BURST_VERTEX_SHADER, VERTICES_PER_BURST } from '../burstShaders'

const SPARK: ParticleGeometry = { dxPx: 40, dyPx: 12, sizePx: 5, stretch: 2, delayMs: 20, angleDeg: 16, spinDeg: 60, gravityPx: 5 }

describe('burst easing', () => {
  it('runs from 0 to 1', () => {
    expect(ease(0)).toBe(0)
    expect(ease(1)).toBe(1)
    expect(ease(-3)).toBe(0)
    expect(ease(7)).toBe(1)
  })

  it('follows the CSS cubic-bezier(0.16, 1, 0.3, 1) the keyframes used', () => {
    // Sampled from the real bezier; the shader's one-`pow` fit stays within 0.02 of it.
    const samples: [number, number][] = [[0.05, 0.281], [0.1, 0.494], [0.2, 0.752], [0.4, 0.94], [0.7, 0.996]]
    for (const [x, y] of samples) expect(Math.abs(ease(x) - y)).toBeLessThan(0.03)
  })
})

describe('keyframe', () => {
  it('lands exactly on each stop', () => {
    const { t, scale } = KEYS.particle
    expect(keyframe(0, t, scale)).toBeCloseTo(0.3, 6)
    expect(keyframe(0.14, t, scale)).toBeCloseTo(1.3, 6)
    expect(keyframe(0.58, t, scale)).toBeCloseTo(0.86, 6)
    expect(keyframe(1, t, scale)).toBeCloseTo(0.34, 6)
  })

  it('handles an animation with only a start and an end', () => {
    const { t, opacity, scale } = KEYS.ringInner
    expect(keyframe(0, t, opacity)).toBeCloseTo(0.9, 6)
    expect(keyframe(1, t, opacity)).toBeCloseTo(0, 6)
    expect(keyframe(1, t, scale)).toBeCloseTo(1.5, 6)
  })

  it('is monotone through the ring\'s fade-out (no flicker)', () => {
    const { t, opacity } = KEYS.ring
    let last = Infinity
    for (let p = 0.12; p <= 1; p += 0.02) {
      const v = keyframe(p, t, opacity)
      expect(v).toBeLessThan(last + 1e-9)
      last = v
    }
  })
})

describe('particleState', () => {
  it('is invisible before its delay and gone after its flight', () => {
    expect(particleState(SPARK, SPARK.delayMs - 1, 620, 1)).toBeNull()
    expect(particleState(SPARK, SPARK.delayMs + 620, 620, 1)).toBeNull()
    expect(particleState(SPARK, SPARK.delayMs + 1, 620, 1)).not.toBeNull()
  })

  it('reproduces the CSS keyframe stops (14% / 58% / 100%)', () => {
    const d = 620
    const at14 = particleState(SPARK, SPARK.delayMs + 0.14 * d, d, 1)!
    expect(at14.x).toBeCloseTo(SPARK.dxPx * 0.34, 4)
    expect(at14.y).toBeCloseTo(SPARK.dyPx * 0.34, 4)
    expect(at14.scale).toBeCloseTo(1.3, 4)
    expect(at14.opacity).toBeCloseTo(1, 4)

    const at58 = particleState(SPARK, SPARK.delayMs + 0.58 * d, d, 1)!
    expect(at58.x).toBeCloseTo(SPARK.dxPx * 0.82, 4)
    expect(at58.y).toBeCloseTo(SPARK.dyPx * 0.82 + SPARK.gravityPx * 0.3, 4)
    expect(at58.rotateDeg).toBeCloseTo(SPARK.angleDeg + SPARK.spinDeg * 0.65, 4)
    expect(at58.opacity).toBeCloseTo(0.92, 4)
  })

  it('spreads a golden burst sideways only -- the lane is eight players tall, so vertical reach must not grow', () => {
    const d = 740
    const plain = particleState(SPARK, SPARK.delayMs + 0.58 * d, d, 1)!
    const golden = particleState(SPARK, SPARK.delayMs + 0.58 * d, d, GOLDEN_EMPHASIS)!
    expect(golden.x).toBeCloseTo(plain.x * GOLDEN_EMPHASIS, 6)
    expect(golden.y).toBeCloseTo(plain.y, 6)
  })
})

describe('packBurst', () => {
  const burst = {
    originX: 210,
    originY: 94,
    startMs: 1234,
    durationMs: 620,
    hit: [1, 0.8, 0.2] as const,
    spark: [0, 0.9, 1] as const,
    bloomPx: 58,
    emphasis: 1,
    golden: true,
    particleCount: 99,
    clip: [20, 62, 700, 126] as const,
  }

  it('writes the record the vertex shader\'s attributes read, at the right offset', () => {
    const out = new Float32Array(BURST_FLOATS * 3)
    packBurst(out, 2, burst)
    const o = 2 * BURST_FLOATS
    expect(Array.from(out.slice(o, o + 4))).toEqual([210, 94, 1234, 620])
    expect(out[o + 7]).toBe(58)
    expect(out[o + 12]).toBe(1)
    expect(Array.from(out.slice(o + 16, o + 20))).toEqual([20, 62, 700, 126])
    expect(Array.from(out.slice(0, BURST_FLOATS))).toEqual(new Array(BURST_FLOATS).fill(0))
  })

  it('never lets a burst ask for more sparks than the shader has geometry for', () => {
    const out = new Float32Array(BURST_FLOATS)
    packBurst(out, 0, burst)
    expect(out[13]).toBe(MAX_PARTICLES)
    packBurst(out, 0, { ...burst, particleCount: -4 })
    expect(out[13]).toBe(0)
  })

  it('keeps a burst alive for its last spark\'s delayed flight', () => {
    expect(burstLifetimeMs(620)).toBeGreaterThan(620 + 55)
  })
})

describe('burst shaders', () => {
  it('draws every element of a burst in one instance', () => {
    expect(VERTICES_PER_BURST).toBe(BURST_ELEMENTS * 6)
    expect(ELEMENT_SUN).toBe(BURST_ELEMENTS - 1)
  })

  it('is GLSL ES 3.00 built from the keyframe table, with no unformatted values', () => {
    for (const source of [BURST_VERTEX_SHADER, BURST_FRAGMENT_SHADER]) {
      expect(source.startsWith('#version 300 es')).toBe(true)
      expect(source).not.toContain('undefined')
      expect(source).not.toContain('NaN')
      expect(source.split('{').length).toBe(source.split('}').length)
    }
    // The spark's stops, exactly as the CSS keyframe has them.
    expect(BURST_VERTEX_SHADER).toContain('vec4(0.0, 0.14, 0.58, 1.0)')
    expect(BURST_VERTEX_SHADER).toContain('vec4(0.3, 1.3, 0.86, 0.34)')
  })

  it('sizes its geometry uniform arrays to the particle pool', () => {
    expect(BURST_VERTEX_SHADER).toContain(`uGeomA[${MAX_PARTICLES}]`)
    expect(BURST_VERTEX_SHADER).toContain(`uGeomB[${MAX_PARTICLES}]`)
  })
})
