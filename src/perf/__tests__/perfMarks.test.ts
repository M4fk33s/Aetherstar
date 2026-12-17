import { describe, expect, it, afterEach, vi } from 'vitest'
import { perfMark, readPerfMarks, setPerfMarksRecording } from '../perfMarks'
import * as traceClient from '../traceClient'

describe('perfMarks', () => {
  afterEach(() => setPerfMarksRecording(false))

  it('records nothing unless a recording switched it on', () => {
    perfMark('ignored')
    expect(readPerfMarks()).toEqual([])
  })

  it('records in order while on, and starts clean each time it is switched on', () => {
    setPerfMarksRecording(true)
    perfMark('a')
    perfMark('b')
    expect(readPerfMarks().map((mark) => mark.name)).toEqual(['a', 'b'])
    expect(readPerfMarks()[1].t).toBeGreaterThanOrEqual(readPerfMarks()[0].t)

    setPerfMarksRecording(false)
    perfMark('after')
    expect(readPerfMarks().map((mark) => mark.name)).toEqual(['a', 'b'])

    setPerfMarksRecording(true)
    expect(readPerfMarks()).toEqual([])
  })

  it('keeps only the most recent few hundred', () => {
    setPerfMarksRecording(true)
    for (let i = 0; i < 500; i += 1) perfMark(`m${i}`)
    const marks = readPerfMarks()
    expect(marks).toHaveLength(400)
    expect(marks[0].name).toBe('m100')
    expect(marks[399].name).toBe('m499')
  })

  it('also puts each mark into a Chromium trace while one is recording, and only then', () => {
    const marked: string[] = []
    vi.spyOn(performance, 'mark').mockImplementation((name) => {
      marked.push(name)
      return {} as PerformanceMark
    })
    const tracing = vi.spyOn(traceClient, 'isTracing')

    setPerfMarksRecording(true)
    tracing.mockReturnValue(false)
    perfMark('hit:good')
    expect(marked).toEqual([])

    tracing.mockReturnValue(true)
    perfMark('sfx:hitGood')
    expect(marked).toEqual(['aetherstar:sfx:hitGood'])
    expect(readPerfMarks().map((mark) => mark.name)).toEqual(['hit:good', 'sfx:hitGood'])

    // A recording off means nothing at all, trace or not.
    setPerfMarksRecording(false)
    perfMark('hit:epic')
    expect(marked).toEqual(['aetherstar:sfx:hitGood'])
    vi.restoreAllMocks()
  })
})
