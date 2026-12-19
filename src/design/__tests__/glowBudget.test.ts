import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ALLOWED_GAMEPLAY_BLUR_PX, GLOW_BLUR_PX } from '../glow'

/**
 * The glow budget: the game's glows use three blur radii, and no `filter` blur,
 * enforced statically (see design/glow.ts for why).
 *
 * Every distinct blur radius is a shader program the GPU process compiles the
 * first time something with it is painted -- 36-61 ms each in a real trace,
 * with the page's main thread idle -- so the number of radii is the number of
 * places the first notes of a song can hitch. This fails when a new radius
 * appears (add it to design/glow.ts only as a design decision, and warm it up),
 * when a coloured glow goes back to `filter: blur()` / `drop-shadow()`, and when
 * the stylesheet and the TypeScript table disagree.
 */

const SRC = join(process.cwd(), 'src')

/** Where the game's glows live: the gameplay stylesheet, the lane/hit/HUD code and the lyrics. */
const CSS_FILES = [join(SRC, 'styles', 'gameplay-fx.css')]
const TS_DIRS = [join(SRC, 'game'), join(SRC, 'stage', 'lyrics')]

/**
 * Radii allowed outside the table, with the reason. Keep it short.
 *  - The lyric box's drop shadow is one static 90px shadow, painted once when the song opens, long before the
 *    first note. It is the next candidate if a trace ever shows it.
 */
const EXCEPTIONS: Record<string, number[]> = {
  'src/stage/lyrics/LyricBox.tsx': [90],
}

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry.startsWith('._')) continue
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      if (entry !== '__tests__') sourceFiles(full, out)
    } else if (/\.(ts|tsx)$/.test(entry) && !/\.test\.tsx?$/.test(entry)) {
      out.push(full)
    }
  }
  return out
}

/** Splits at top-level commas (not inside parentheses). */
function splitTopLevel(value: string, separator: string): string[] {
  const parts: string[] = []
  let depth = 0
  let current = ''
  for (const char of value) {
    if (char === '(') depth += 1
    if (char === ')') depth -= 1
    if (char === separator && depth === 0) {
      parts.push(current)
      current = ''
    } else current += char
  }
  parts.push(current)
  return parts.map((part) => part.trim()).filter(Boolean)
}

/** Whitespace-separated tokens at top level. */
function tokens(layer: string): string[] {
  const out: string[] = []
  let depth = 0
  let current = ''
  for (const char of layer) {
    if (char === '(') depth += 1
    if (char === ')') depth -= 1
    if (/\s/.test(char) && depth === 0) {
      if (current) out.push(current)
      current = ''
    } else current += char
  }
  if (current) out.push(current)
  return out
}

const LENGTH = /^-?(\d+\.?\d*|\.\d+)(px)?$/

/** The blur radius of every layer of a shadow list (box-shadow / text-shadow), in px. */
export function shadowBlurs(value: string): number[] {
  const blurs: number[] = []
  for (const layer of splitTopLevel(value, ',')) {
    const lengths = tokens(layer).filter((token) => LENGTH.test(token))
    if (lengths.length >= 3) blurs.push(parseFloat(lengths[2]))
  }
  return blurs
}

/** Every `property: value;` of a stylesheet (comments removed), for the given properties. */
export function cssDeclarations(css: string, properties: string[]): Array<{ property: string; value: string }> {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const found: Array<{ property: string; value: string }> = []
  for (const property of properties) {
    const pattern = new RegExp(`(?:^|[\\s;{])${property}\\s*:\\s*([^;}]+)`, 'g')
    for (const match of bare.matchAll(pattern)) found.push({ property, value: match[1].trim() })
  }
  return found
}

describe('shadow parsing (the helpers this test stands on)', () => {
  it('reads the blur of each layer, through spreads, insets, colours and functions', () => {
    expect(shadowBlurs('0 0 14px 3px var(--c), inset 0 1px 0 rgba(255,255,255,.5)')).toEqual([14, 0])
    expect(shadowBlurs('0 0 14px color-mix(in srgb, var(--c) 65%, transparent)')).toEqual([14])
    expect(shadowBlurs('0 0 0 1px rgba(0, 0, 0, 0.35)')).toEqual([0])
    expect(shadowBlurs('none')).toEqual([])
    expect(shadowBlurs('0 1px 2.5px red')).toEqual([2.5])
  })

  it('finds declarations and ignores commented-out ones', () => {
    const css = '.a { box-shadow: 0 0 9px red; }\n/* box-shadow: 0 0 77px red; */\n.b { text-shadow: 0 0 5px red, 0 1px 2px blue }'
    expect(cssDeclarations(css, ['box-shadow', 'text-shadow'])).toEqual([
      { property: 'box-shadow', value: '0 0 9px red' },
      { property: 'text-shadow', value: '0 0 5px red, 0 1px 2px blue' },
    ])
  })
})

describe('the budget scan does not mistake a ring for a blur', () => {
  const triple = /(?<=['"`,]\s?)-?\d*\.?\d+(?:px)?\s+-?\d*\.?\d+(?:px)?\s+(\d*\.?\d+)px\b/g
  const blurs = (text: string) => [...text.matchAll(triple)].map((match) => parseFloat(match[1]))

  it('finds the blur of real layers and skips a ring', () => {
    expect(blurs("'0 0 0 1px rgba(0,0,0,0.45), 0 2px 6px rgba(0,0,0,0.35)'")).toEqual([6])
    expect(blurs('`0 0 0 1px red, 0 0 14px ${c}`')).toEqual([14])
    expect(blurs("'0 0 0 1px rgba(0,0,0,0.28)'")).toEqual([])
  })
})

describe('the glow budget', () => {
  it('is three radii, smallest to largest', () => {
    expect(ALLOWED_GAMEPLAY_BLUR_PX).toEqual([4, 14, 32])
    expect(GLOW_BLUR_PX.tight).toBeLessThan(GLOW_BLUR_PX.glow)
    expect(GLOW_BLUR_PX.glow).toBeLessThan(GLOW_BLUR_PX.wide)
  })

  it('has every box-shadow and text-shadow in the gameplay stylesheet on one of them (or on none)', () => {
    const offenders: string[] = []
    const used = new Set<number>()
    for (const file of CSS_FILES) {
      const css = readFileSync(file, 'utf8')
      for (const { property, value } of cssDeclarations(css, ['box-shadow', 'text-shadow'])) {
        for (const blur of shadowBlurs(value)) {
          if (blur === 0) continue
          used.add(blur)
          if (!ALLOWED_GAMEPLAY_BLUR_PX.includes(blur)) offenders.push(`${relative(process.cwd(), file)}: ${property}: ${value}  (${blur}px)`)
        }
      }
    }
    expect(offenders).toEqual([])
    // The table is what the stylesheet really uses, not a wish list.
    expect([...used].sort((a, b) => a - b)).toEqual([...ALLOWED_GAMEPLAY_BLUR_PX])
  })

  it('has no filter blur or drop-shadow in the gameplay stylesheet: a glow is a shadow of one of the three radii, or a gradient', () => {
    const offenders: string[] = []
    for (const file of CSS_FILES) {
      const css = readFileSync(file, 'utf8')
      for (const { property, value } of cssDeclarations(css, ['filter', 'backdrop-filter'])) {
        if (/(?:^|[^-])(blur|drop-shadow)\(/.test(value)) offenders.push(`${relative(process.cwd(), file)}: ${property}: ${value}`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('has no numeric blur radius outside the table in the game and lyrics code (named constants from design/glow are fine)', () => {
    const offenders: string[] = []
    // "x y blur" with a numeric blur, at the start of a shadow layer (after a quote, or a comma), in a plain
    // string or an inline style. Anchored there so `0 0 0 1px` (a ring: its third length is a plain 0) is not
    // read as a layer that starts at its second zero.
    const shadowTriple = /(?<=['"`,]\s?)-?\d*\.?\d+(?:px)?\s+-?\d*\.?\d+(?:px)?\s+(\d*\.?\d+)px\b/g
    // Tailwind's arbitrary shadows: `shadow-[0_30px_90px_rgba(...)]`.
    const tailwindShadow = /shadow-\[([^\]]+)\]/g
    for (const dir of TS_DIRS) {
      for (const file of sourceFiles(dir)) {
        const rel = relative(process.cwd(), file).replace(/\\/g, '/')
        const text = readFileSync(file, 'utf8')
        const allowed = new Set([...ALLOWED_GAMEPLAY_BLUR_PX, ...(EXCEPTIONS[rel] ?? [])])
        const radii = new Set<number>()
        // Comments carry examples ("0 0 44px") that are not styles.
        const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
        for (const match of code.matchAll(shadowTriple)) radii.add(parseFloat(match[1]))
        for (const match of code.matchAll(tailwindShadow)) for (const blur of shadowBlurs(match[1].replace(/_/g, ' '))) radii.add(blur)
        for (const radius of radii) if (radius > 0 && !allowed.has(radius)) offenders.push(`${rel}: ${radius}px`)
        if (/\bdrop-shadow\(|filter:\s*['"`]?blur\(|\bblur\(\d/.test(code)) offenders.push(`${rel}: a filter blur / drop-shadow`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('writes the shared radii in the stylesheet exactly as the table has them (literals, so this test can see them)', () => {
    const css = readFileSync(CSS_FILES[0], 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    for (const radius of ALLOWED_GAMEPLAY_BLUR_PX) expect(css).toMatch(new RegExp(`\\b0 \\d+(?:px)? ${radius}px\\b|\\b0 0 ${radius}px\\b`))
  })
})
