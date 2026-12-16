import { describe, expect, it } from 'vitest'
import { describeWebgl } from '../webglInfo'

describe('describeWebgl', () => {
  it('reports WebGL2 as unavailable where the browser has none (jsdom), and does not throw', () => {
    const info = describeWebgl()
    expect(info).toEqual({ webgl2: false, renderer: null })
    // Asked once, then kept.
    expect(describeWebgl()).toBe(info)
  })
})
