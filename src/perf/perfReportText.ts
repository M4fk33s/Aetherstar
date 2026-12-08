import type { PerfReport } from './PerfRecorder'

const fixed = (value: number, digits = 1): string => (Number.isFinite(value) ? value.toFixed(digits) : '-')

/** The one line a recording ends with on screen: enough to tell at a glance whether it was smooth. */
export function summarizeReportLine(report: PerfReport): string {
  const { frames } = report
  if (frames.frames === 0) return 'No frames recorded'
  const dropped = report.video.reduce((sum, clip) => sum + clip.droppedFrames, 0)
  const parts = [
    `${frames.frames} frames`,
    `avg ${fixed(frames.avgFps)} fps`,
    `1% low ${fixed(frames.onePercentLowFps)}`,
    `p99 ${fixed(frames.p99Ms)} ms`,
    `max ${fixed(frames.maxMs, 0)} ms`,
  ]
  if (report.video.length > 0) parts.push(`${dropped} video frames dropped`)
  return parts.join(' \u00b7 ')
}

/** The report as the text that is copied: indented, so it reads in a chat or an issue as well as in a parser. */
export function formatReportJson(report: PerfReport): string {
  return JSON.stringify(report, null, 2)
}

/** m:ss for the running timer. */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}
