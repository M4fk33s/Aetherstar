import { summarizeFrameTimes, type FrameSummary } from './frameStats'
import { analyzeHeap, type HeapPoint, type HeapSummary } from './heapAnalysis'
import { readHeapSampleMb } from './heapSample'

/**
 * Records what a stretch of play felt like, in numbers: the distribution of
 * frame times (not just an average), long main-thread tasks, the JS heap's
 * trend, and how many video frames the browser dropped.
 *
 * Built to be used on a packaged build on the real target machine, which is
 * where performance has to be judged -- unlike the dev-only PerfOverlay -- and
 * to cost almost nothing while it runs: one preallocated buffer of frame
 * times, one callback created once, no allocation per frame. Measuring a
 * stutter must not add one.
 */

/** Frames kept: about 36 minutes at 60 fps, 1 MiB. A longer recording is marked truncated. */
export const FRAME_CAPACITY = 1 << 17
export const HEAP_SAMPLE_INTERVAL_MS = 250
const MAX_HEAP_SAMPLES = 20_000

export interface VideoQualityLike {
  totalVideoFrames: number
  droppedVideoFrames: number
  corruptedVideoFrames?: number
  /** Sum over all frames of the delay between a frame's intended and actual presentation, in seconds. */
  totalFrameDelay?: number
}

export interface VideoLike {
  currentSrc?: string
  videoWidth?: number
  videoHeight?: number
  getVideoPlaybackQuality?: () => VideoQualityLike
}

export interface DurationEntry {
  duration: number
  /** Only `long-animation-frame` entries have it: time the frame spent blocked on scripts and layout. */
  blockingDuration?: number
}

export interface DurationSummary {
  count: number
  totalMs: number
  maxMs: number
}

export interface VideoSummary {
  /** The file name only: a recording is pasted into chats and issues, and a library path is personal. */
  source: string
  resolution: string
  totalFrames: number
  droppedFrames: number
  droppedPercent: number
  corruptedFrames: number
  /** Mean lateness of a presented frame, ms; null when the browser does not report it. */
  meanFrameDelayMs: number | null
}

export interface PerfReport {
  schema: 1
  startedAtEpochMs: number
  endedAtEpochMs: number
  durationMs: number
  /** True if the recording outran the frame buffer: the summary covers its first stretch only. */
  truncated: boolean
  frames: FrameSummary
  /** Main-thread tasks over 50 ms; null where the browser cannot report them. */
  longTasks: DurationSummary | null
  /** Frames the renderer took over 50 ms to produce, with the time they were blocked; null where unsupported. */
  longAnimationFrames: (DurationSummary & { blockingMs: number }) | null
  heap: HeapSummary | null
  video: VideoSummary[]
  environment: Record<string, unknown>
}

/** Everything the recorder takes from the outside world, so it can be run against a fake clock and fake frames. */
export interface RecorderEnv {
  now: () => number
  epochMs: () => number
  requestFrame: (callback: (timestamp: number) => void) => number
  cancelFrame: (handle: number) => void
  setInterval: (callback: () => void, ms: number) => unknown
  clearInterval: (handle: unknown) => void
  heapMb: () => number | null
  /** Observe a performance entry type; returns a function that stops it, or null if the type is unsupported. */
  observe: (entryType: string, callback: (entries: DurationEntry[]) => void) => (() => void) | null
  videos: () => VideoLike[]
  environment: () => Record<string, unknown>
}

interface PerformanceWithMemory extends Performance {
  memory?: { usedJSHeapSize: number }
}

/** The real browser, with `extra` merged into the report's environment (the app's own state: singers, captures...). */
export function createLiveRecorderEnv(extra: () => Record<string, unknown> = () => ({})): RecorderEnv {
  return {
    now: () => performance.now(),
    epochMs: () => Date.now(),
    requestFrame: (callback) => requestAnimationFrame(callback),
    cancelFrame: (handle) => cancelAnimationFrame(handle),
    setInterval: (callback, ms) => window.setInterval(callback, ms),
    clearInterval: (handle) => window.clearInterval(handle as number),
    heapMb: () => readHeapSampleMb((performance as PerformanceWithMemory).memory),
    observe: (entryType, callback) => {
      try {
        if (typeof PerformanceObserver === 'undefined' || !PerformanceObserver.supportedEntryTypes?.includes(entryType)) return null
        const observer = new PerformanceObserver((list) => callback(list.getEntries() as unknown as DurationEntry[]))
        observer.observe({ type: entryType, buffered: false })
        return () => observer.disconnect()
      } catch {
        return null
      }
    },
    videos: () => Array.from(document.querySelectorAll('video')),
    environment: () => {
      const nav = navigator as Navigator & { deviceMemory?: number }
      return {
        userAgent: nav.userAgent,
        devicePixelRatio: window.devicePixelRatio,
        screen: { width: window.screen.width, height: window.screen.height },
        viewport: { width: window.innerWidth, height: window.innerHeight },
        hardwareConcurrency: nav.hardwareConcurrency,
        deviceMemoryGb: nav.deviceMemory ?? null,
        ...extra(),
      }
    },
  }
}

function fileName(path: string | undefined): string {
  if (!path) return ''
  const clean = path.split('?')[0].split('#')[0]
  const last = clean.split(/[\\/]/).pop() ?? ''
  try {
    return decodeURIComponent(last)
  } catch {
    return last
  }
}

function summarizeDurations(): DurationSummary & { blockingMs: number } {
  return { count: 0, totalMs: 0, maxMs: 0, blockingMs: 0 }
}

export class PerfRecorder {
  private readonly frames: Float64Array
  private count = 0
  private truncated = false
  private lastTimestamp = -1
  private frameHandle = 0
  private recording = false
  private startedAtEpochMs = 0
  private startedAtNow = 0
  private heapPoints: HeapPoint[] = []
  private heapTimer: unknown = null
  private longTasks: (DurationSummary & { blockingMs: number }) | null = null
  private animationFrames: (DurationSummary & { blockingMs: number }) | null = null
  private stopObservers: Array<() => void> = []
  private videoBaseline = new Map<VideoLike, VideoQualityLike>()

  constructor(
    private readonly env: RecorderEnv,
    capacity: number = FRAME_CAPACITY,
  ) {
    this.frames = new Float64Array(capacity)
  }

  get isRecording(): boolean {
    return this.recording
  }

  /** Milliseconds since the recording started; 0 when idle. */
  get elapsedMs(): number {
    return this.recording ? this.env.now() - this.startedAtNow : 0
  }

  /** Created once: a per-frame arrow would be a per-frame allocation. */
  private readonly onFrame = (timestamp: number): void => {
    if (!this.recording) return
    if (this.lastTimestamp >= 0) {
      if (this.count < this.frames.length) this.frames[this.count++] = timestamp - this.lastTimestamp
      else this.truncated = true
    }
    this.lastTimestamp = timestamp
    this.frameHandle = this.env.requestFrame(this.onFrame)
  }

  private sampleHeap(): void {
    const usedMb = this.env.heapMb()
    if (usedMb === null || this.heapPoints.length >= MAX_HEAP_SAMPLES) return
    this.heapPoints.push({ tMs: this.env.now() - this.startedAtNow, usedMb })
  }

  /** Begin recording. Returns false (and changes nothing) if one is already running. */
  start(): boolean {
    if (this.recording) return false
    this.recording = true
    this.count = 0
    this.truncated = false
    this.lastTimestamp = -1
    this.heapPoints = []
    this.longTasks = null
    this.animationFrames = null
    this.startedAtNow = this.env.now()
    this.startedAtEpochMs = this.env.epochMs()

    this.videoBaseline = new Map()
    for (const video of this.env.videos()) {
      const quality = video.getVideoPlaybackQuality?.()
      if (quality) this.videoBaseline.set(video, { ...quality })
    }

    const stopLong = this.env.observe('longtask', (entries) => {
      const into = (this.longTasks ??= summarizeDurations())
      for (const entry of entries) {
        into.count += 1
        into.totalMs += entry.duration
        if (entry.duration > into.maxMs) into.maxMs = entry.duration
      }
    })
    if (stopLong) {
      this.longTasks = summarizeDurations()
      this.stopObservers.push(stopLong)
    }
    const stopFrames = this.env.observe('long-animation-frame', (entries) => {
      const into = (this.animationFrames ??= summarizeDurations())
      for (const entry of entries) {
        into.count += 1
        into.totalMs += entry.duration
        into.blockingMs += entry.blockingDuration ?? 0
        if (entry.duration > into.maxMs) into.maxMs = entry.duration
      }
    })
    if (stopFrames) {
      this.animationFrames = summarizeDurations()
      this.stopObservers.push(stopFrames)
    }

    this.sampleHeap()
    this.heapTimer = this.env.setInterval(() => this.sampleHeap(), HEAP_SAMPLE_INTERVAL_MS)
    this.frameHandle = this.env.requestFrame(this.onFrame)
    return true
  }

  /** End the recording and return its report, or null if none was running. */
  stop(): PerfReport | null {
    if (!this.recording) return null
    this.sampleHeap()
    this.recording = false
    this.env.cancelFrame(this.frameHandle)
    this.env.clearInterval(this.heapTimer)
    this.heapTimer = null
    for (const stopObserving of this.stopObservers) stopObserving()
    this.stopObservers = []

    const endedAtNow = this.env.now()
    const video: VideoSummary[] = []
    for (const element of this.env.videos()) {
      const quality = element.getVideoPlaybackQuality?.()
      if (!quality) continue
      const before = this.videoBaseline.get(element)
      const total = quality.totalVideoFrames - (before?.totalVideoFrames ?? 0)
      const dropped = quality.droppedVideoFrames - (before?.droppedVideoFrames ?? 0)
      const delay = quality.totalFrameDelay !== undefined ? quality.totalFrameDelay - (before?.totalFrameDelay ?? 0) : null
      video.push({
        source: fileName(element.currentSrc),
        resolution: `${element.videoWidth ?? 0}x${element.videoHeight ?? 0}`,
        totalFrames: total,
        droppedFrames: dropped,
        droppedPercent: total > 0 ? (dropped / total) * 100 : 0,
        corruptedFrames: quality.corruptedVideoFrames ?? 0,
        meanFrameDelayMs: delay !== null && total > 0 ? (delay * 1000) / total : null,
      })
    }
    this.videoBaseline = new Map()

    const longTasks = this.longTasks
    const animationFrames = this.animationFrames
    return {
      schema: 1,
      startedAtEpochMs: this.startedAtEpochMs,
      endedAtEpochMs: this.env.epochMs(),
      durationMs: endedAtNow - this.startedAtNow,
      truncated: this.truncated,
      frames: summarizeFrameTimes(this.frames.subarray(0, this.count)),
      longTasks: longTasks ? { count: longTasks.count, totalMs: longTasks.totalMs, maxMs: longTasks.maxMs } : null,
      longAnimationFrames: animationFrames,
      heap: analyzeHeap(this.heapPoints),
      video,
      environment: this.env.environment(),
    }
  }
}
