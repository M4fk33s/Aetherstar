import { describe, expect, it, afterEach } from 'vitest'
import { perfMark, readPerfMarks, setPerfMarksRecording } from '../perfMarks'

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
})
