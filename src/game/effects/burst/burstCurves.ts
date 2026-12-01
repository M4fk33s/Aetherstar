/**
 * The shape of a hit burst, as data -- the single source both the GPU shader
 * (burstShaders.ts) and the tests are built from.
 *
 * Every number here is lifted from the keyframes in styles/gameplay-fx.css
 * (aeHitParticle*, aeHitRing*, aeHitBloom*, aeHitSun*). The CSS bursts were
 * closed-form functions of time already -- position, rotation, scale and
 * opacity read off a handful of stops -- which is exactly what makes them
 * expressible as a vertex shader: one instanced draw then animates every burst
 * of every lane, with no JavaScript per particle and no DOM node per spark.
 *
 * Pure on purpose (no imports): it is evaluated in Node by the unit tests, and
 * its TypeScript `keyframe` is the reference the GLSL `kf` is written against.
 */

/** Four keyframe stops. Shorter animations repeat their last stop; see `keyframe`. */
export type Stops = readonly [number, number, number, number]

/** Quads per burst: bloom, 3 rings, 12 particles, golden starburst. */
export const BURST_ELEMENTS = 17
export const ELEMENT_BLOOM = 0
export const ELEMENT_RING_OUTER = 1
export const ELEMENT_RING_INNER = 2
export const ELEMENT_RING_GOLDEN = 3
export const ELEMENT_FIRST_PARTICLE = 4
export const ELEMENT_SUN = 16
export const MAX_PARTICLES = ELEMENT_SUN - ELEMENT_FIRST_PARTICLE

/** Floats per burst instance: five vec4 attributes. */
export const BURST_FLOATS = 20
/** Bursts alive at once. Eight lanes x a pool of three is 24; this is generous. */
export const MAX_BURSTS = 48

/**
 * The CSS timing function on every burst keyframe is cubic-bezier(0.16, 1, 0.3, 1).
 * `1 - (1 - x)^k` with this exponent follows it to within 0.02 everywhere, and
 * is one `pow` in a shader instead of a bezier solve.
 */
export const EASE_POWER = 6.15

/** Longest `animation-delay` of any particle (hitFx.createBurstParticles: 0..55ms), plus a safety frame. */
export const MAX_PARTICLE_DELAY_MS = 55 + 17

/** Length of the streak trailing a spark, in px (`.ae-hit-particle::after`). */
export const TAIL_LENGTH_PX = 20
/** How far past a spark's body its glow is drawn, in px (`box-shadow: 0 0 9px`). */
export const GLOW_PAD_PX = 12

export const KEYS = {
  bloom: {
    durationScale: 0.55,
    t: [0, 0.14, 1, 1],
    opacity: [0, 0.95, 0, 0],
    scale: [0.25, 0.72, 1.7, 1.7],
  },
  ring: {
    durationScale: 0.55,
    t: [0, 0.12, 1, 1],
    opacity: [0, 0.95, 0, 0],
    scale: [0.12, 0.42, 1.25, 1.25],
  },
  // The inner wave is a child of the ring: it runs its own, shorter animation
  // *on top of* the ring's, so its opacity and scale multiply with the ring's.
  ringInner: {
    durationScale: 0.36,
    t: [0, 1, 1, 1],
    opacity: [0.9, 0, 0, 0],
    scale: [0.1, 1.5, 1.5, 1.5],
  },
  sun: {
    durationScale: 1,
    t: [0, 0.16, 1, 1],
    opacity: [0, 0.9, 0, 0],
    scale: [0.2, 0.75, 1.35, 1.35],
    rotateDeg: [-24, -6, 26, 26],
  },
  particle: {
    t: [0, 0.14, 0.58, 1],
    opacity: [0, 1, 0.92, 0],
    scale: [0.3, 1.3, 0.86, 0.34],
    /** Fraction of (dx, dy) covered at each stop: the outward flight. */
    travel: [0, 0.34, 0.82, 1],
    /** Fraction of the sag below the ballistic end point: the arc. */
    gravity: [0, 0, 0.3, 1],
    /** Fraction of the spin turned: the tumble. */
    spin: [0, 0.2, 0.65, 1],
  },
} as const satisfies Record<string, { t: Stops } & Record<string, number | Stops>>

/**
 * Ring geometry in px, measured from the box model in gameplay-fx.css
 * (34px ring, 2px border; ::before inset 5px; ::after inset -9px).
 * `radius` is the centre line of the stroke.
 */
export const RINGS = {
  outer: { radius: 16, halfWidth: 1, hairline: 0.4, extent: 20 },
  inner: { radius: 9.5, halfWidth: 0.5, hairline: 0, extent: 12 },
  golden: { radius: 23.5, halfWidth: 0.5, hairline: 0.35, extent: 27 },
} as const

/** The impact bloom's gradient stops, as fractions of its *diameter* (CSS gives them as fractions of the half-diagonal). */
export const BLOOM_STOPS = { white: 0.184, colour: 0.339, clear: 0.509 } as const
/** The golden starburst's radial mask stops, as fractions of its diameter. */
export const SUN_MASK_STOPS = { solid: 0.085, mid: 0.318, clear: 0.5515, midAlpha: 0.55 } as const
/** Starburst spokes: one every `period` degrees, `width` wide, the first starting at `phase`. */
export const SUN_SPOKES = { phase: 10, width: 2, period: 45 } as const
export const SUN_SIZE_OF_BLOOM = 1.7

/** The golden burst's horizontal spread multiplier (`--ae-hit-golden-mul`). */
export const GOLDEN_EMPHASIS = 1.3

export function ease(x: number): number {
  const c = Math.min(1, Math.max(0, x))
  return 1 - Math.pow(1 - c, EASE_POWER)
}

/**
 * Value of a keyframed property at progress `p` (0..1). Each segment between
 * two stops is eased on its own, exactly as CSS applies `animation-timing-function`
 * per keyframe interval. The GLSL `kf` is this function, line for line.
 */
export function keyframe(p: number, t: Stops, v: Stops): number {
  const c = Math.min(1, Math.max(0, p))
  if (c <= t[1]) return mix(v[0], v[1], ease((c - t[0]) / (t[1] - t[0])))
  if (c <= t[2]) return mix(v[1], v[2], ease((c - t[1]) / (t[2] - t[1])))
  return mix(v[2], v[3], ease((c - t[2]) / (t[3] - t[2])))
}

function mix(a: number, b: number, x: number): number {
  return a + (b - a) * x
}

export interface ParticleGeometry {
  dxPx: number
  dyPx: number
  sizePx: number
  stretch: number
  delayMs: number
  angleDeg: number
  spinDeg: number
  gravityPx: number
}

export interface ParticleState {
  x: number
  y: number
  rotateDeg: number
  scale: number
  opacity: number
}

/**
 * Where one spark is, `ageMs` after its burst started. The reference the vertex
 * shader reproduces; tests pin it to the CSS keyframe stops.
 */
export function particleState(
  particle: ParticleGeometry,
  ageMs: number,
  durationMs: number,
  emphasis: number,
): ParticleState | null {
  const p = (ageMs - particle.delayMs) / durationMs
  if (p < 0 || p >= 1) return null
  const k = KEYS.particle
  const travel = keyframe(p, k.t, k.travel)
  const sag = keyframe(p, k.t, k.gravity)
  return {
    x: particle.dxPx * emphasis * travel,
    y: particle.dyPx * travel + particle.gravityPx * sag,
    rotateDeg: particle.angleDeg + particle.spinDeg * keyframe(p, k.t, k.spin),
    scale: keyframe(p, k.t, k.scale),
    opacity: keyframe(p, k.t, k.opacity),
  }
}

/** How long, in ms, a burst of this duration occupies a slot in the instance buffer. */
export function burstLifetimeMs(durationMs: number): number {
  return durationMs + MAX_PARTICLE_DELAY_MS
}

export interface BurstInstance {
  /** Centre of the burst, in CSS px relative to the canvas. */
  originX: number
  originY: number
  /** Effect-clock time the burst started, in ms. */
  startMs: number
  durationMs: number
  /** Ring/bloom colour, 0..1 sRGB. */
  hit: readonly [number, number, number]
  /** Spark colour, 0..1 sRGB. */
  spark: readonly [number, number, number]
  /** Impact bloom diameter in px; 0 draws no bloom (and no starburst). */
  bloomPx: number
  /** Horizontal spread multiplier for the sparks. */
  emphasis: number
  golden: boolean
  particleCount: number
  /** The lane's box in CSS px relative to the canvas: left, top, right, bottom. Fragments outside it are not drawn. */
  clip: readonly [number, number, number, number]
}

/** Writes one burst into the instance buffer at `index`. Layout matches the `a*` attributes in the vertex shader. */
export function packBurst(out: Float32Array, index: number, burst: BurstInstance): void {
  const o = index * BURST_FLOATS
  out[o + 0] = burst.originX
  out[o + 1] = burst.originY
  out[o + 2] = burst.startMs
  out[o + 3] = burst.durationMs
  out[o + 4] = burst.hit[0]
  out[o + 5] = burst.hit[1]
  out[o + 6] = burst.hit[2]
  out[o + 7] = burst.bloomPx
  out[o + 8] = burst.spark[0]
  out[o + 9] = burst.spark[1]
  out[o + 10] = burst.spark[2]
  out[o + 11] = burst.emphasis
  out[o + 12] = burst.golden ? 1 : 0
  out[o + 13] = Math.min(MAX_PARTICLES, Math.max(0, burst.particleCount))
  out[o + 14] = 0
  out[o + 15] = 0
  out[o + 16] = burst.clip[0]
  out[o + 17] = burst.clip[1]
  out[o + 18] = burst.clip[2]
  out[o + 19] = burst.clip[3]
}
