import { describe, expect, it } from 'vitest'
import { PerfRecorder, type DurationEntry, type RecorderEnv, type VideoLike, type VideoQualityLike } from '../PerfRecorder'

/** A world the test drives by hand: a clock, a frame queue, timers, observers and videos. */
function fakeWorld(options: { observers?: boolean } = {}) {
  const { observers = true } = options
  let clock = 1000
  let nextHandle = 1
  const frames = new Map<number, (t: number) => void>()
  const timers = new Map<number, { callback: () => void; ms: number }>()
  const observerCallbacks = new Map<string, (entries: DurationEntry[]) => void>()
  const stoppedObservers: string[] = []
  let heap: number | null = 50
  let videos: VideoLike[] = []
  let environment: Record<string, unknown> = { gpu: 'test' }
  const cancelled: number[] = []

  const env: RecorderEnv = {
    now: () => clock,
    epochMs: () => 1_700_000_000_000 + clock,
    requestFrame: (callback) => {
      const handle = nextHandle++
      frames.set(handle, callback)
      return handle
    },
    cancelFrame: (handle) => {
      cancelled.push(handle)
      frames.delete(handle)
    },
    setInterval: (callback, ms) => {
      const handle = nextHandle++
      timers.set(handle, { callback, ms })
      return handle
    },
    clearInterval: (handle) => {
      timers.delete(handle as number)
    },
    heapMb: () => heap,
    observe: (type, callback) => {
      if (!observers) return null
      observerCallbacks.set(type, callback)
      return () => {
        stoppedObservers.push(type)
        observerCallbacks.delete(type)
      }
    },
    videos: () => videos,
    environment: () => environment,
  }

  return {
    env,
    cancelled,
    stoppedObservers,
    pendingFrames: () => frames.size,
    pendingTimers: () => timers.size,
    setHeap: (mb: number | null) => {
      heap = mb
    },
    setVideos: (next: VideoLike[]) => {
      videos = next
    },
    setEnvironment: (next: Record<string, unknown>) => {
      environment = next
    },
    emit: (type: string, entries: DurationEntry[]) => observerCallbacks.get(type)?.(entries),
    /** Advance `ms` and deliver one animation frame at the new time. */
    frame(ms: number) {
      clock += ms
      const queued = [...frames.entries()]
      frames.clear()
      for (const [, callback] of queued) callback(clock)
    },
    tickHeap() {
      for (const { callback } of [...timers.values()]) callback()
    },
    advance(ms: number) {
      clock += ms
    },
  }
}

const video = (src: string, quality: VideoQualityLike, size = [1920, 1080]): VideoLike & { quality: VideoQualityLike } => {
  const element = {
    currentSrc: src,
    videoWidth: size[0],
    videoHeight: size[1],
    quality,
    getVideoPlaybackQuality: () => ({ ...element.quality }),
  }
  return element
}

describe('PerfRecorder', () => {
  it('is idle until started, and stop() then returns nothing', () => {
    const world = fakeWorld()
    const recorder = new PerfRecorder(world.env)

    expect(recorder.isRecording).toBe(false)
    expect(recorder.stop()).toBeNull()
  })

  it('refuses to start twice', () => {
    const recorder = new PerfRecorder(fakeWorld().env)
    expect(recorder.start()).toBe(true)
    expect(recorder.start()).toBe(false)
  })

  it('times the gap between frames', () => {
    const world = fakeWorld()
    const recorder = new PerfRecorder(world.env)
    recorder.start()

    world.frame(0) // the first frame only sets the reference
    for (let i = 0; i < 10; i += 1) world.frame(16.7)
    world.frame(120) // a stall
    const report = recorder.stop()!

    expect(report.frames.frames).toBe(11)
    expect(report.frames.maxMs).toBeCloseTo(120, 6)
    expect(report.frames.over100Ms).toBe(1)
    expect(report.frames.p50Ms).toBeCloseTo(16.7, 6)
  })

  it('keeps asking for frames while recording, and exactly one at a time', () => {
    const world = fakeWorld()
    const recorder = new PerfRecorder(world.env)
    recorder.start()
    for (let i = 0; i < 5; i += 1) {
      expect(world.pendingFrames()).toBe(1)
      world.frame(16.7)
    }
    expect(recorder.isRecording).toBe(true)
  })

  it('stops asking for frames and clears its timer and observers when stopped', () => {
    const world = fakeWorld()
    const recorder = new PerfRecorder(world.env)
    recorder.start()
    expect(world.pendingTimers()).toBe(1)

    recorder.stop()

    expect(world.pendingFrames()).toBe(0)
    expect(world.pendingTimers()).toBe(0)
    expect(world.stoppedObservers.sort()).toEqual(['long-animation-frame', 'longtask'])
    expect(recorder.isRecording).toBe(false)
  })

  it('ignores a frame that arrives after it was stopped', () => {
    const world = fakeWorld()
    const recorder = new PerfRecorder(world.env)
    recorder.start()
    world.frame(0)
    const report = recorder.stop()!
    expect(report.frames.frames).toBe(0)
    // A stale callback fires anyway: nothing happens, nothing is requested.
    world.frame(16)
    expect(world.pendingFrames()).toBe(0)
  })

  it('starts a clean recording each time', () => {
    const world = fakeWorld()
    const recorder = new PerfRecorder(world.env)
    recorder.start()
    world.frame(0)
    world.frame(200)
    recorder.stop()

    recorder.start()
    world.frame(0)
    world.frame(10)
    const second = recorder.stop()!

    expect(second.frames.frames).toBe(1)
    expect(second.frames.maxMs).toBeCloseTo(10, 6)
  })

  it('stops filling past its capacity and says so, rather than growing', () => {
    const world = fakeWorld()
    const recorder = new PerfRecorder(world.env, 8)
    recorder.start()
    world.frame(0)
    for (let i = 0; i < 20; i += 1) world.frame(16)
    const report = recorder.stop()!

    expect(report.frames.frames).toBe(8)
    expect(report.truncated).toBe(true)
  })

  it('is not truncated when it fits', () => {
    const world = fakeWorld()
    const recorder = new PerfRecorder(world.env, 8)
    recorder.start()
    world.frame(0)
    world.frame(16)
    expect(recorder.stop()!.truncated).toBe(false)
  })

  it('reports how long it ran, from the clock', () => {
    const world = fakeWorld()
    const recorder = new PerfRecorder(world.env)
    recorder.start()
    world.advance(2500)
    expect(recorder.elapsedMs).toBe(2500)
    const report = recorder.stop()!
    expect(report.durationMs).toBe(2500)
    expect(report.endedAtEpochMs - report.startedAtEpochMs).toBe(2500)
    expect(recorder.elapsedMs).toBe(0)
  })

  describe('long tasks', () => {
    it('adds up what the browser reports', () => {
      const world = fakeWorld()
      const recorder = new PerfRecorder(world.env)
      recorder.start()

      world.emit('longtask', [{ duration: 60 }, { duration: 120 }])
      world.emit('longtask', [{ duration: 80 }])
      world.emit('long-animation-frame', [{ duration: 90, blockingDuration: 40 }, { duration: 70, blockingDuration: 10 }])
      const report = recorder.stop()!

      expect(report.longTasks).toEqual({ count: 3, totalMs: 260, maxMs: 120 })
      expect(report.longAnimationFrames).toEqual({ count: 2, totalMs: 160, maxMs: 90, blockingMs: 50 })
    })

    it('says where the slowest long frames spent their time, and keeps only the worst few', () => {
      const world = fakeWorld()
      const recorder = new PerfRecorder(world.env)
      recorder.start()
      const started = world.env.now()

      world.emit('long-animation-frame', [
        {
          duration: 100,
          blockingDuration: 0,
          startTime: started + 2000,
          renderStart: started + 2030,
          styleAndLayoutStart: started + 2080,
          scripts: [
            { duration: 4, invokerType: 'user-callback', sourceURL: 'file:///C:/Users/someone/app/assets/index-abc.js', sourceFunctionName: 'tick', forcedStyleAndLayoutDuration: 0 },
            { duration: 25, invokerType: 'event-listener', sourceURL: 'app://x/assets/index-abc.js?v=1', sourceFunctionName: 'onPitch', forcedStyleAndLayoutDuration: 12.34 },
          ],
        },
      ])
      // Six more, so the cap has to drop the fastest.
      for (let i = 0; i < 6; i += 1) {
        world.emit('long-animation-frame', [{ duration: 60 + i, startTime: started + 3000 + i * 100 }])
      }
      const report = recorder.stop()!

      expect(report.longAnimationFrames?.count).toBe(7)
      const details = report.longFrameDetails!
      expect(details).toHaveLength(5)
      expect(details.map((frame) => frame.durationMs)).toEqual([100, 65, 64, 63, 62])
      expect(details[0]).toMatchObject({ atMs: 2000, durationMs: 100, beforeRenderMs: 30, renderMs: 70, styleAndLayoutMs: 20 })
      // The slowest script first; file names only, never a path or a query.
      expect(details[0].scripts).toEqual([
        { invoker: 'event-listener', source: 'index-abc.js', fn: 'onPitch', ms: 25, forcedLayoutMs: 12.3 },
        { invoker: 'user-callback', source: 'index-abc.js', fn: 'tick', ms: 4, forcedLayoutMs: 0 },
      ])
    })

    it('lists what the app marked around each slow frame, and the timeline itself', () => {
      const world = fakeWorld()
      const marks: Array<{ t: number; name: string }> = []
      let marking = false
      world.env.marks = {
        enable: (on) => {
          marking = on
          if (on) marks.length = 0
        },
        read: () => marks.slice(),
      }
      const recorder = new PerfRecorder(world.env)
      recorder.start()
      expect(marking).toBe(true)
      const started = world.env.now()

      marks.push({ t: started + 1000, name: 'early' }) // far outside any slow frame
      marks.push({ t: started + 1700, name: 'pitch:onset' }) // 300 ms before the frame
      marks.push({ t: started + 2040, name: 'hit:epic' }) // during it
      marks.push({ t: started + 2200, name: 'late' }) // after it ended
      world.emit('long-animation-frame', [{ duration: 100, startTime: started + 2000, renderStart: started + 2090 }])
      const report = recorder.stop()!

      expect(marking).toBe(false)
      expect(report.longFrameDetails![0].events).toEqual(['pitch:onset -300ms', 'hit:epic +40ms'])
      expect(report.marks).toEqual([
        { atMs: 1000, name: 'early' },
        { atMs: 1700, name: 'pitch:onset' },
        { atMs: 2040, name: 'hit:epic' },
        { atMs: 2200, name: 'late' },
      ])
    })

    it('has no marks and no events when the app gives none', () => {
      const world = fakeWorld()
      const recorder = new PerfRecorder(world.env)
      recorder.start()
      world.emit('long-animation-frame', [{ duration: 90, startTime: world.env.now() + 10 }])
      const report = recorder.stop()!
      expect(report.marks).toBeUndefined()
      expect(report.longFrameDetails![0].events).toEqual([])
    })

    it('reports every frame of 50 ms or more, with when it began and ended, so a trace can mark it', () => {
      const world = fakeWorld()
      const severe: Array<{ startMs: number; endMs: number; epochMs: number }> = []
      world.env.onSevereFrame = (frame) => severe.push(frame)
      const recorder = new PerfRecorder(world.env)
      recorder.start()
      world.frame(16.7) // the first frame has nothing before it
      world.frame(16.7)
      world.frame(49.9) // just under
      world.frame(50) // exactly at the limit
      world.frame(83.3)
      world.frame(16.7)
      recorder.stop()

      expect(severe).toHaveLength(2)
      expect(severe[1].endMs - severe[1].startMs).toBeCloseTo(83.3, 5)
      // Wall-clock time of the frame's end, from the recorder's own clock.
      expect(severe[1].epochMs).toBe(1_700_000_000_000 + severe[1].endMs)
      expect(severe[0].endMs - severe[0].startMs).toBe(50)
    })

    it('does nothing about slow frames when nobody listens', () => {
      const world = fakeWorld()
      const recorder = new PerfRecorder(world.env)
      recorder.start()
      world.frame(16)
      world.frame(120)
      expect(recorder.stop()!.frames.over100Ms).toBe(1)
    })

    it('leaves the detail out when the browser gives none', () => {
      const world = fakeWorld()
      const recorder = new PerfRecorder(world.env)
      recorder.start()
      world.emit('long-animation-frame', [{ duration: 90, blockingDuration: 40 }])
      expect(recorder.stop()!.longFrameDetails).toBeUndefined()
    })

    it('is zero, not missing, when the browser can report them and there were none', () => {
      const world = fakeWorld()
      const recorder = new PerfRecorder(world.env)
      recorder.start()
      const report = recorder.stop()!
      expect(report.longTasks).toEqual({ count: 0, totalMs: 0, maxMs: 0 })
    })

    it('is null where the browser cannot report them', () => {
      const world = fakeWorld({ observers: false })
      const recorder = new PerfRecorder(world.env)
      recorder.start()
      const report = recorder.stop()!
      expect(report.longTasks).toBeNull()
      expect(report.longAnimationFrames).toBeNull()
    })
  })

  describe('the JS heap', () => {
    it('is sampled at the start, on a timer and at the end', () => {
      const world = fakeWorld()
      const recorder = new PerfRecorder(world.env)
      recorder.start()
      world.advance(250)
      world.setHeap(70)
      world.tickHeap()
      world.advance(250)
      world.setHeap(55)
      world.tickHeap()
      const report = recorder.stop()!

      expect(report.heap!.samples).toBe(4)
      expect(report.heap!.maxMb).toBe(70)
      expect(report.heap!.estimatedCollections).toBe(1)
    })

    it('is null where the browser does not expose it', () => {
      const world = fakeWorld()
      world.setHeap(null)
      const recorder = new PerfRecorder(world.env)
      recorder.start()
      world.tickHeap()
      expect(recorder.stop()!.heap).toBeNull()
    })
  })

  describe('video', () => {
    it('reports the frames dropped during the recording, not since the video began', () => {
      const world = fakeWorld()
      const clip = video('app-media://library/Queen/Bohemian%20Rhapsody.mp4', { totalVideoFrames: 5000, droppedVideoFrames: 40, totalFrameDelay: 2 })
      world.setVideos([clip])
      const recorder = new PerfRecorder(world.env)
      recorder.start()

      clip.quality = { totalVideoFrames: 5600, droppedVideoFrames: 46, corruptedVideoFrames: 0, totalFrameDelay: 2.6 }
      const report = recorder.stop()!

      expect(report.video).toHaveLength(1)
      expect(report.video[0]).toMatchObject({ totalFrames: 600, droppedFrames: 6, resolution: '1920x1080', corruptedFrames: 0 })
      expect(report.video[0].droppedPercent).toBeCloseTo(1, 6)
      expect(report.video[0].meanFrameDelayMs).toBeCloseTo(1, 6)
    })

    it('names only the file, so a pasted report does not carry a library path', () => {
      const world = fakeWorld()
      world.setVideos([video('app-media://media/C%3A/Users/Robin/Songs/Queen/Bohemian%20Rhapsody.mp4?x=1', { totalVideoFrames: 1, droppedVideoFrames: 0 })])
      const recorder = new PerfRecorder(world.env)
      recorder.start()
      expect(recorder.stop()!.video[0].source).toBe('Bohemian Rhapsody.mp4')
    })

    it('counts a video that appeared after the recording began from zero', () => {
      const world = fakeWorld()
      const recorder = new PerfRecorder(world.env)
      recorder.start()
      world.setVideos([video('clip.mp4', { totalVideoFrames: 300, droppedVideoFrames: 3 })])
      expect(recorder.stop()!.video[0]).toMatchObject({ totalFrames: 300, droppedFrames: 3 })
    })

    it('skips an element that cannot report quality, and a video with no frames has no drop percentage', () => {
      const world = fakeWorld()
      world.setVideos([{ currentSrc: 'a.mp4' }, video('b.mp4', { totalVideoFrames: 0, droppedVideoFrames: 0 })])
      const recorder = new PerfRecorder(world.env)
      recorder.start()
      const report = recorder.stop()!
      expect(report.video).toHaveLength(1)
      expect(report.video[0].droppedPercent).toBe(0)
      expect(report.video[0].meanFrameDelayMs).toBeNull()
    })
  })

  it('carries the environment it was given', () => {
    const world = fakeWorld()
    world.setEnvironment({ singers: 4, captures: 4 })
    const recorder = new PerfRecorder(world.env)
    recorder.start()
    expect(recorder.stop()!.environment).toEqual({ singers: 4, captures: 4 })
  })
})
