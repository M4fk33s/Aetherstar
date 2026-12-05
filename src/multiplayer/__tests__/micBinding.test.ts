import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BIND_TIMEOUT_MS,
  candidateInputs,
  listenForSteadyTone,
  releaseListenedInput,
  type HeardPitch,
  type InputCandidate,
  type ListenEnv,
} from '../micBinding'

/** These cases are about a three-second note; the app's default is shorter (see the last case of the listen tests). */
const THREE_SECONDS = { holdMs: 3000 }

const MIC_A: InputCandidate = { key: 'dev-a', deviceId: 'dev-a', channelIndex: 0, deviceName: 'Mic A', channelCount: 1 }
const MIC_B: InputCandidate = { key: 'dev-b', deviceId: 'dev-b', channelIndex: 0, deviceName: 'Mic B', channelCount: 1 }
const MIC_C: InputCandidate = { key: 'dev-c', deviceId: 'dev-c', channelIndex: 0, deviceName: 'Mic C', channelCount: 1 }

/** A fake audio side: a clock the test drives, captures it can count, and per-input "voices". */
function fakeEnv(alreadyCapturing: string[] = []) {
  let clock = 1_000
  const capturing = new Set(alreadyCapturing)
  const started: string[] = []
  const stopped: string[] = []
  /** What each input is currently hearing. A new object each time the test calls `sing`, like a new frame. */
  const heard = new Map<string, HeardPitch | null>()
  const failToStart = new Set<string>()

  const env: ListenEnv = {
    now: () => clock,
    isCapturing: (key) => capturing.has(key),
    startCapture: async (key) => {
      if (failToStart.has(key)) throw new Error('device busy')
      capturing.add(key)
      started.push(key)
    },
    stopCapture: async (key) => {
      capturing.delete(key)
      stopped.push(key)
    },
    latestPitch: (key) => heard.get(key) ?? null,
  }

  return {
    env,
    started,
    stopped,
    capturing,
    failToStart,
    /** Input `key` hears a (new) frame of a steady 440Hz note. */
    sing(key: string, rms = 0.1) {
      heard.set(key, { hz: 440, confidence: 0.9, rms })
    },
    silence(key: string) {
      heard.set(key, null)
    },
    /** Let `ms` pass in 10ms steps; `each` runs every step (to keep singing). */
    async advance(ms: number, each?: () => void) {
      for (let spent = 0; spent < ms; spent += 10) {
        clock += 10
        each?.()
        vi.advanceTimersByTime(10)
        await Promise.resolve()
      }
    },
  }
}

async function flush() {
  for (let i = 0; i < 5; i += 1) await Promise.resolve()
}

describe('candidateInputs', () => {
  it('lists every channel of every device, with the capture key a mic slot would store', () => {
    const inputs = candidateInputs([
      { id: 'usb-mic', name: 'USB Mic', channelCount: 1, sampleRate: 48000 },
      { id: 'iface', name: 'Interface', channelCount: 4, sampleRate: 48000 },
    ])
    expect(inputs.map((input) => input.key)).toEqual(['usb-mic', 'iface', 'iface#1', 'iface#2', 'iface#3'])
    expect(inputs[2]).toMatchObject({ deviceId: 'iface', channelIndex: 1, deviceName: 'Interface', channelCount: 4 })
  })

  it('never asks a device about more channels than the rig has inputs', () => {
    const inputs = candidateInputs([{ id: 'desk', name: 'Mixing desk', channelCount: 32, sampleRate: 48000 }])
    expect(inputs).toHaveLength(8)
  })

  it('caps the total, so a room full of interfaces does not open sixty captures', () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ id: `d${i}`, name: `D${i}`, channelCount: 8, sampleRate: 48000 }))
    expect(candidateInputs(many)).toHaveLength(16)
  })

  it('treats a device that reports no channels as one input', () => {
    expect(candidateInputs([{ id: 'odd', name: 'Odd', channelCount: 0, sampleRate: 48000 }])).toHaveLength(1)
  })

  it('handles no devices', () => {
    expect(candidateInputs([])).toEqual([])
  })
})

describe('listenForSteadyTone', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('finds the input that holds a note for three seconds', async () => {
    const world = fakeEnv()
    const result = listenForSteadyTone({ tone: THREE_SECONDS, candidates: [MIC_A, MIC_B] }, world.env)
    await flush()

    await world.advance(3200, () => world.sing('dev-b'))

    expect(await result).toEqual({ status: 'found', input: MIC_B })
  })

  it('does not call a note found before it has held for three seconds', async () => {
    const world = fakeEnv()
    let settled = false
    void listenForSteadyTone({ tone: THREE_SECONDS, candidates: [MIC_A] }, world.env).then(() => {
      settled = true
    })
    await flush()

    await world.advance(2500, () => world.sing('dev-a'))
    expect(settled).toBe(false)
  })

  it('opens the inputs that are not open yet, and leaves the ones that already are', async () => {
    const world = fakeEnv(['dev-a'])
    const result = listenForSteadyTone({ tone: THREE_SECONDS, candidates: [MIC_A, MIC_B] }, world.env)
    await flush()
    expect(world.started).toEqual(['dev-b'])

    await world.advance(3200, () => world.sing('dev-a'))
    await result
    // dev-a was running before this started and is not this's to stop.
    expect(world.stopped).not.toContain('dev-a')
  })

  it('closes what it opened when it is done -- except the winner, which the mic slot is about to adopt', async () => {
    const world = fakeEnv()
    const result = listenForSteadyTone({ tone: THREE_SECONDS, candidates: [MIC_A, MIC_B, MIC_C] }, world.env)
    await flush()

    await world.advance(3200, () => world.sing('dev-b'))
    await result

    expect(world.stopped.sort()).toEqual(['dev-a', 'dev-c'])
    expect(world.capturing.has('dev-b')).toBe(true)
  })

  it('picks the louder input when one voice reaches several', async () => {
    const world = fakeEnv()
    const result = listenForSteadyTone({ tone: THREE_SECONDS, candidates: [MIC_A, MIC_B] }, world.env)
    await flush()

    await world.advance(3200, () => {
      world.sing('dev-a', 0.03)
      world.sing('dev-b', 0.25)
    })

    expect(await result).toEqual({ status: 'found', input: MIC_B })
  })

  it('gives up after ten seconds of nothing, and closes everything it opened', async () => {
    const world = fakeEnv()
    const result = listenForSteadyTone({ tone: THREE_SECONDS, candidates: [MIC_A, MIC_B] }, world.env)
    await flush()

    await world.advance(BIND_TIMEOUT_MS + 100)

    expect(await result).toEqual({ status: 'timeout' })
    expect(world.stopped.sort()).toEqual(['dev-a', 'dev-b'])
  })

  it('gives up after ten seconds of notes that never hold', async () => {
    const world = fakeEnv()
    const result = listenForSteadyTone({ tone: THREE_SECONDS, candidates: [MIC_A] }, world.env)
    await flush()

    // A sound that comes and goes every half second never adds up to three.
    let step = 0
    await world.advance(BIND_TIMEOUT_MS + 100, () => {
      step += 1
      if (Math.floor(step / 50) % 2 === 0) world.sing('dev-a')
      else world.silence('dev-a')
    })

    expect(await result).toEqual({ status: 'timeout' })
  })

  it('hears a frame once: a stalled input that keeps returning the same frame is not a held note', async () => {
    const world = fakeEnv()
    const result = listenForSteadyTone({ tone: THREE_SECONDS, candidates: [MIC_A] }, world.env)
    await flush()

    world.sing('dev-a') // one frame, and then the stream never updates
    await world.advance(BIND_TIMEOUT_MS + 100)

    expect(await result).toEqual({ status: 'timeout' })
  })

  it('stops at once when aborted, and closes everything it opened', async () => {
    const world = fakeEnv()
    const controller = new AbortController()
    const result = listenForSteadyTone({ tone: THREE_SECONDS, candidates: [MIC_A, MIC_B], signal: controller.signal }, world.env)
    await flush()
    await world.advance(1000, () => world.sing('dev-a'))

    controller.abort()

    expect(await result).toEqual({ status: 'aborted' })
    expect(world.stopped.sort()).toEqual(['dev-a', 'dev-b'])
  })

  it('does not even open an input if it was aborted before it began', async () => {
    const world = fakeEnv()
    const controller = new AbortController()
    controller.abort()

    expect(await listenForSteadyTone({ tone: THREE_SECONDS, candidates: [MIC_A], signal: controller.signal }, world.env)).toEqual({ status: 'aborted' })
    expect(world.started).toEqual([])
  })

  it('carries on without an input that would not open', async () => {
    const world = fakeEnv()
    world.failToStart.add('dev-a')
    const result = listenForSteadyTone({ tone: THREE_SECONDS, candidates: [MIC_A, MIC_B] }, world.env)
    await flush()

    await world.advance(3200, () => world.sing('dev-b'))

    expect(await result).toEqual({ status: 'found', input: MIC_B })
  })

  it('says when the clock starts, once the inputs are open', async () => {
    const world = fakeEnv()
    const onListening = vi.fn()
    const result = listenForSteadyTone({ tone: THREE_SECONDS, candidates: [MIC_A], onListening, timeoutMs: 4000 }, world.env)
    expect(onListening).not.toHaveBeenCalled()
    await flush()

    expect(onListening).toHaveBeenCalledTimes(1)
    expect(onListening).toHaveBeenCalledWith(1000, 4000)

    await world.advance(4200)
    await result
  })

  it('uses the app\'s own default hold of a second and a half when none is given', async () => {
    const world = fakeEnv()
    const result = listenForSteadyTone({ candidates: [MIC_A] }, world.env)
    await flush()

    await world.advance(1700, () => world.sing('dev-a'))

    expect(await result).toEqual({ status: 'found', input: MIC_A })
  })

  it('does not hear a frame the detector is less sure of than the configured confidence', async () => {
    const world = fakeEnv()
    const result = listenForSteadyTone({ candidates: [MIC_A], tone: { holdMs: 1000, minConfidence: 0.95 }, timeoutMs: 3000 }, world.env)
    await flush()

    // fakeEnv's frames carry a confidence of 0.9.
    await world.advance(3100, () => world.sing('dev-a'))

    expect(await result).toEqual({ status: 'timeout' })
  })

  it('honours a shorter timeout', async () => {
    const world = fakeEnv()
    const result = listenForSteadyTone({ tone: THREE_SECONDS, candidates: [MIC_A], timeoutMs: 2000 }, world.env)
    await flush()
    await world.advance(2100)
    expect(await result).toEqual({ status: 'timeout' })
  })
})

describe('releaseListenedInput', () => {
  it('closes a capture nothing is using', async () => {
    const stopCapture = vi.fn(async () => {})
    await releaseListenedInput(MIC_A, [], { stopCapture })
    expect(stopCapture).toHaveBeenCalledWith('dev-a')
  })

  it('leaves a capture a configured mic is running on', async () => {
    const stopCapture = vi.fn(async () => {})
    await releaseListenedInput(MIC_A, ['dev-a'], { stopCapture })
    expect(stopCapture).not.toHaveBeenCalled()
  })
})
