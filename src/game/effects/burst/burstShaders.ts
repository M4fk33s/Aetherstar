import {
  BLOOM_STOPS,
  BURST_ELEMENTS,
  EASE_POWER,
  ELEMENT_FIRST_PARTICLE,
  ELEMENT_RING_GOLDEN,
  ELEMENT_RING_INNER,
  ELEMENT_RING_OUTER,
  ELEMENT_SUN,
  GLOW_PAD_PX,
  KEYS,
  MAX_PARTICLES,
  RINGS,
  SUN_MASK_STOPS,
  SUN_SIZE_OF_BLOOM,
  SUN_SPOKES,
  TAIL_LENGTH_PX,
  type Stops,
} from './burstCurves'

/** Vertices drawn per burst instance: two triangles for every element. */
export const VERTICES_PER_BURST = BURST_ELEMENTS * 6

const f = (n: number): string => (Number.isInteger(n) ? `${n}.0` : String(n))
const v4 = (s: Stops): string => `vec4(${s.map(f).join(', ')})`

/**
 * Vertex shader: one instance is one burst, and `gl_VertexID` picks which of its
 * seventeen quads (and which corner) this vertex is. Everything that moves is a
 * closed-form function of `uTime - start`, so the CPU uploads a burst once, when
 * it is spawned, and never touches it again.
 */
export const BURST_VERTEX_SHADER = /* glsl */ `#version 300 es
precision highp float;
precision highp int;

uniform vec2 uCanvas;       // canvas size, CSS px
uniform float uTime;        // effect clock, ms
uniform vec4 uGeomA[${MAX_PARTICLES}];   // dx, dy, size, stretch
uniform vec4 uGeomB[${MAX_PARTICLES}];   // delay ms, angle deg, spin deg, gravity px

in vec4 aTiming;   // origin x, origin y, start ms, duration ms
in vec4 aHit;      // ring colour rgb, bloom diameter
in vec4 aSpark;    // spark colour rgb, emphasis
in vec4 aFlags;    // golden, particle count
in vec4 aClip;     // lane box: left, top, right, bottom

flat out float vKind;
flat out vec4 vParam;
flat out float vAlpha;
flat out vec3 vColor;
flat out vec3 vSpark;
flat out float vScale;
flat out vec4 vClip;
out vec2 vLocal;
out vec2 vWorld;

const vec2 CORNERS[6] = vec2[6](
  vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0),
  vec2(-1.0, 1.0), vec2(1.0, -1.0), vec2(1.0, 1.0)
);

float ease(float x) {
  return 1.0 - pow(1.0 - clamp(x, 0.0, 1.0), ${f(EASE_POWER)});
}

// burstCurves.keyframe, line for line.
float kf(float p, vec4 t, vec4 v) {
  p = clamp(p, 0.0, 1.0);
  if (p <= t.y) return mix(v.x, v.y, ease((p - t.x) / (t.y - t.x)));
  if (p <= t.z) return mix(v.y, v.z, ease((p - t.y) / (t.z - t.y)));
  return mix(v.z, v.w, ease((p - t.z) / (t.w - t.z)));
}

void main() {
  int element = gl_VertexID / 6;
  vec2 corner = CORNERS[gl_VertexID - element * 6];

  float age = uTime - aTiming.z;
  float dur = aTiming.w;
  bool golden = aFlags.x > 0.5;
  float bloom = aHit.w;

  float kind = -1.0;      // -1 = not drawn
  float alpha = 0.0;
  float scale = 1.0;
  float rot = 0.0;        // radians
  vec2 offset = vec2(0.0);
  float xmin = 0.0;
  float xmax = 0.0;
  float yhalf = 0.0;
  vec4 param = vec4(0.0);
  vec3 color = aHit.rgb;

  if (element == 0) {
    // Impact bloom.
    float p = age / (dur * ${f(KEYS.bloom.durationScale)});
    if (bloom > 0.5 && p >= 0.0 && p < 1.0) {
      kind = 0.0;
      alpha = kf(p, ${v4(KEYS.bloom.t)}, ${v4(KEYS.bloom.opacity)});
      scale = kf(p, ${v4(KEYS.bloom.t)}, ${v4(KEYS.bloom.scale)});
      xmax = bloom * 0.52;
      xmin = -xmax;
      yhalf = xmax;
      param.x = bloom;
    }
  } else if (element <= ${ELEMENT_RING_GOLDEN}) {
    // Shockwaves: outer, inner (a child of the outer), golden extra.
    float p = age / (dur * ${f(KEYS.ring.durationScale)});
    if (p >= 0.0 && p < 1.0 && (element != ${ELEMENT_RING_GOLDEN} || golden)) {
      float ringAlpha = kf(p, ${v4(KEYS.ring.t)}, ${v4(KEYS.ring.opacity)});
      float ringScale = kf(p, ${v4(KEYS.ring.t)}, ${v4(KEYS.ring.scale)});
      if (element == ${ELEMENT_RING_OUTER}) {
        kind = 1.0;
        alpha = ringAlpha;
        scale = ringScale;
        param = vec4(${f(RINGS.outer.radius)}, ${f(RINGS.outer.halfWidth)}, ${f(RINGS.outer.hairline)}, 0.0);
        xmax = ${f(RINGS.outer.extent)};
      } else if (element == ${ELEMENT_RING_INNER}) {
        float pi = age / (dur * ${f(KEYS.ringInner.durationScale)});
        if (pi < 1.0) {
          kind = 1.0;
          alpha = ringAlpha * kf(pi, ${v4(KEYS.ringInner.t)}, ${v4(KEYS.ringInner.opacity)});
          scale = ringScale * kf(pi, ${v4(KEYS.ringInner.t)}, ${v4(KEYS.ringInner.scale)});
          param = vec4(${f(RINGS.inner.radius)}, ${f(RINGS.inner.halfWidth)}, ${f(RINGS.inner.hairline)}, 0.0);
          color = vec3(1.0);
          xmax = ${f(RINGS.inner.extent)};
        }
      } else {
        kind = 1.0;
        alpha = ringAlpha;
        scale = ringScale;
        param = vec4(${f(RINGS.golden.radius)}, ${f(RINGS.golden.halfWidth)}, ${f(RINGS.golden.hairline)}, 0.0);
        xmax = ${f(RINGS.golden.extent)};
      }
      xmin = -xmax;
      yhalf = xmax;
    }
  } else if (element < ${ELEMENT_SUN}) {
    // Sparks: a capsule with a streak behind it, thrown along an arc.
    int i = element - ${ELEMENT_FIRST_PARTICLE};
    if (float(i) < aFlags.y) {
      vec4 ga = uGeomA[i];
      vec4 gb = uGeomB[i];
      float p = (age - gb.x) / dur;
      if (p >= 0.0 && p < 1.0) {
        kind = 4.0;
        alpha = kf(p, ${v4(KEYS.particle.t)}, ${v4(KEYS.particle.opacity)});
        scale = kf(p, ${v4(KEYS.particle.t)}, ${v4(KEYS.particle.scale)});
        float travel = kf(p, ${v4(KEYS.particle.t)}, ${v4(KEYS.particle.travel)});
        float sag = kf(p, ${v4(KEYS.particle.t)}, ${v4(KEYS.particle.gravity)});
        offset = vec2(ga.x * aSpark.w * travel, ga.y * travel + gb.w * sag);
        rot = radians(gb.y + gb.z * kf(p, ${v4(KEYS.particle.t)}, ${v4(KEYS.particle.spin)}));
        float hl = ga.z * ga.w * 0.5;
        float hh = ga.z * 0.5;
        param = vec4(hl, hh, 0.0, 0.0);
        color = aSpark.rgb;
        xmin = -(hl + ${f(TAIL_LENGTH_PX)} + 2.0);
        xmax = hl + ${f(GLOW_PAD_PX)};
        yhalf = hh + ${f(GLOW_PAD_PX)};
      }
    }
  } else {
    // Golden starburst.
    float p = age / (dur * ${f(KEYS.sun.durationScale)});
    if (golden && bloom > 0.5 && p >= 0.0 && p < 1.0) {
      float size = bloom * ${f(SUN_SIZE_OF_BLOOM)};
      kind = 5.0;
      alpha = kf(p, ${v4(KEYS.sun.t)}, ${v4(KEYS.sun.opacity)});
      scale = kf(p, ${v4(KEYS.sun.t)}, ${v4(KEYS.sun.scale)});
      rot = radians(kf(p, ${v4(KEYS.sun.t)}, ${v4(KEYS.sun.rotateDeg)}));
      xmax = size * 0.52;
      xmin = -xmax;
      yhalf = xmax;
      param.x = size;
    }
  }

  if (kind < 0.0 || alpha <= 0.002) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vKind = -1.0;
    vParam = vec4(0.0);
    vAlpha = 0.0;
    vColor = vec3(0.0);
    vSpark = vec3(0.0);
    vScale = 1.0;
    vClip = vec4(0.0);
    vLocal = vec2(0.0);
    vWorld = vec2(0.0);
    return;
  }

  vec2 local = vec2(mix(xmin, xmax, corner.x * 0.5 + 0.5), corner.y * yhalf);
  float cs = cos(rot);
  float sn = sin(rot);
  vec2 rotated = vec2(local.x * cs - local.y * sn, local.x * sn + local.y * cs);
  vec2 world = aTiming.xy + offset + rotated * scale;

  gl_Position = vec4(world.x / uCanvas.x * 2.0 - 1.0, 1.0 - world.y / uCanvas.y * 2.0, 0.0, 1.0);
  vLocal = local;
  vWorld = world;
  vKind = kind;
  vParam = param;
  vAlpha = alpha;
  vColor = color;
  vSpark = aSpark.rgb;
  vScale = scale;
  vClip = aClip;
}
`

/**
 * Fragment shader: each element is a distance field, antialiased by its own
 * screen-space derivative, written as premultiplied alpha so the canvas
 * composites over the video exactly as the CSS layers did. The lane's box is
 * applied as a multiplier rather than a `discard`, so derivatives stay defined.
 */
export const BURST_FRAGMENT_SHADER = /* glsl */ `#version 300 es
precision highp float;

flat in float vKind;
flat in vec4 vParam;
flat in float vAlpha;
flat in vec3 vColor;
flat in vec3 vSpark;
flat in float vScale;
flat in vec4 vClip;
in vec2 vLocal;
in vec2 vWorld;

out vec4 outColor;

float cover(float d) {
  float w = max(fwidth(d), 0.0001);
  return 1.0 - smoothstep(-w, w, d);
}

vec4 over(vec4 top, vec4 bottom) {
  return top + bottom * (1.0 - top.a);
}

void main() {
  int kind = int(vKind + 0.5);
  vec4 c = vec4(0.0);

  if (kind == 0) {
    // Impact bloom: white-hot core into the colour, then away.
    float u = length(vLocal) / vParam.x;
    vec3 rgb = mix(vec3(1.0), vColor, clamp(u / ${f(BLOOM_STOPS.white)}, 0.0, 1.0));
    float a = u < ${f(BLOOM_STOPS.colour)}
      ? mix(1.0, 0.45, clamp((u - ${f(BLOOM_STOPS.white)}) / ${f(BLOOM_STOPS.colour - BLOOM_STOPS.white)}, 0.0, 1.0))
      : mix(0.45, 0.0, clamp((u - ${f(BLOOM_STOPS.colour)}) / ${f(BLOOM_STOPS.clear - BLOOM_STOPS.colour)}, 0.0, 1.0));
    a *= 1.0 - smoothstep(0.47, 0.5, u);
    c = vec4(rgb * a, a);
  } else if (kind == 1) {
    // Shockwave: a coloured stroke with a dark hairline just outside it.
    float r = length(vLocal);
    float radius = vParam.x;
    float halfWidth = vParam.y;
    float stroke = cover(abs(r - radius) - halfWidth);
    float hair = cover(abs(r - (radius + halfWidth + 0.5)) - 0.5) * vParam.z;
    c = over(vec4(vColor * stroke, stroke), vec4(0.0, 0.0, 0.0, hair));
  } else if (kind == 4) {
    // Spark: a capsule that runs from the lane colour to white-hot, a glow, a streak behind it.
    float hl = vParam.x;
    float hh = vParam.y;
    vec2 q = vLocal;
    vec2 a = vec2(-(hl - hh), 0.0);
    vec2 b = vec2(hl - hh, 0.0);
    vec2 pa = q - a;
    vec2 ba = b - a;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 0.0001), 0.0, 1.0);
    float d = length(pa - ba * h) - hh;

    float body = cover(d);
    float t = clamp((q.x + hl) / (2.0 * hl), 0.0, 1.0);
    vec3 bodyColor = mix(vSpark, vec3(1.0), smoothstep(0.0, 0.55, t));

    float peak = mix(0.12, 0.24, clamp((hh * 2.0 - 3.0) / 4.0, 0.0, 1.0));
    float glow = peak * exp(-(max(d, 0.0) * max(d, 0.0)) / (2.0 * 3.2 * 3.2)) * (1.0 - body);
    float hair = cover(abs(d - 0.5) - 0.5) * 0.45 * (1.0 - body);

    float tx = (-hl - q.x) / ${f(TAIL_LENGTH_PX)};
    float tail = (tx > 0.0 && tx < 1.0) ? (1.0 - tx) * 0.9 * cover(abs(q.y) - 0.75) : 0.0;

    c = vec4(0.0, 0.0, 0.0, hair);
    c = over(vec4(vSpark * glow, glow), c);
    c = over(vec4(vSpark * tail, tail), c);
    c = over(vec4(bodyColor * body, body), c);
  } else if (kind == 5) {
    // Golden starburst: thin spokes under a radial fade.
    float r = length(vLocal);
    float u = r / vParam.x;
    float theta = degrees(atan(vLocal.x, -vLocal.y));
    float m = mod(theta - ${f(SUN_SPOKES.phase)}, ${f(SUN_SPOKES.period)});
    float aa = degrees(1.0 / max(r * vScale, 1.0));
    float spoke = 1.0 - smoothstep(${f(SUN_SPOKES.width)} - aa, ${f(SUN_SPOKES.width)} + aa, m);
    float mask = u < ${f(SUN_MASK_STOPS.mid)}
      ? mix(1.0, ${f(SUN_MASK_STOPS.midAlpha)}, clamp((u - ${f(SUN_MASK_STOPS.solid)}) / ${f(SUN_MASK_STOPS.mid - SUN_MASK_STOPS.solid)}, 0.0, 1.0))
      : mix(${f(SUN_MASK_STOPS.midAlpha)}, 0.0, clamp((u - ${f(SUN_MASK_STOPS.mid)}) / ${f(SUN_MASK_STOPS.clear - SUN_MASK_STOPS.mid)}, 0.0, 1.0));
    mask *= 1.0 - smoothstep(0.48, 0.5, u);
    float a = spoke * mask;
    c = vec4(vColor * a, a);
  }

  float inside = step(vClip.x, vWorld.x) * step(vWorld.x, vClip.z) * step(vClip.y, vWorld.y) * step(vWorld.y, vClip.w);
  outColor = c * (vAlpha * inside);
}
`
