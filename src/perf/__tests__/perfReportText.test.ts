import { describe, expect, it } from 'vitest'
import type { PerfReport } from '../PerfRecorder'
import { EMPTY_FRAME_SUMMARY } from '../frameStats'
import { formatElapsed, formatReportJson, summarizeReportLine } from '../perfReportText'

const report = (overrides: Partial<PerfReport> = {}): PerfReport => ({
  schema: 1,
  startedAtEpochMs: 0,
  endedAtEpochMs: 10_000,
  durationMs: 10_000,
  truncated: false,
  frames: {
    ...EMPTY_FRAME_SUMMARY,
    frames: 600,
    durationMs: 10_000,
    avgFps: 59.94,
    p99Ms: 21.34,
    maxMs: 48.6,
    onePercentLowFps: 41.27,
  },
  longTasks: null,
  longAnimationFrames: null,
  heap: null,
  video: [],
  environment: {},
  ...overrides,
})

describe('summarizeReportLine', () => {
  it('says how smooth it was in one line', () => {
    expect(summarizeReportLine(report())).toBe('600 frames \u00b7 avg 59.9 fps \u00b7 1% low 41.3 \u00b7 p99 21.3 ms \u00b7 max 49 ms')
  })

  it('adds the dropped video frames when there was a video', () => {
    const line = summarizeReportLine(
      report({
        video: [
          { source: 'a.mp4', resolution: '1920x1080', totalFrames: 600, droppedFrames: 4, droppedPercent: 0.7, corruptedFrames: 0, meanFrameDelayMs: 1 },
          { source: 'b.mp4', resolution: '1280x720', totalFrames: 600, droppedFrames: 3, droppedPercent: 0.5, corruptedFrames: 0, meanFrameDelayMs: null },
        ],
      }),
    )
    expect(line).toContain('7 video frames dropped')
  })

  it('says so when nothing was recorded', () => {
    expect(summarizeReportLine(report({ frames: EMPTY_FRAME_SUMMARY }))).toBe('No frames recorded')
  })

  it('does not print NaN for a number that is not finite', () => {
    const line = summarizeReportLine(report({ frames: { ...report().frames, p99Ms: Number.NaN } }))
    expect(line).not.toContain('NaN')
  })
})

describe('formatReportJson', () => {
  it('is JSON that round-trips', () => {
    const original = report({ environment: { singers: 4 } })
    expect(JSON.parse(formatReportJson(original))).toEqual(original)
  })

  it('is indented, so it reads in a chat message', () => {
    expect(formatReportJson(report())).toContain('\n  \"schema\": 1')
  })
})

describe('formatElapsed', () => {
  it('is minutes and zero-padded seconds', () => {
    expect(formatElapsed(0)).toBe('0:00')
    expect(formatElapsed(9_999)).toBe('0:09')
    expect(formatElapsed(65_000)).toBe('1:05')
    expect(formatElapsed(3_725_000)).toBe('62:05')
  })

  it('never goes negative', () => {
    expect(formatElapsed(-500)).toBe('0:00')
  })
})
