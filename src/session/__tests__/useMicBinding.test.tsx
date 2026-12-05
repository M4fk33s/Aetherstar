import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NOTICE_MS, micDisplayName, useMicBinding } from '../useMicBinding'
import { usePitchStore } from '../../audio/pitchStore'
import { useMicSlotStore } from '../../multiplayer/store'
import { useAppPreferencesStore } from '../../settings/appPreferencesStore'
import { listenForSteadyTone, releaseListenedInput, type InputCandidate, type ListenOptions, type ListenResult } from '../../multiplayer/micBinding'

vi.mock('../../multiplayer/micBinding', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../multiplayer/micBinding')>()
  return { ...actual, listenForSteadyTone: vi.fn(), releaseListenedInput: vi.fn(async () => {}) }
})

const USB: InputCandidate = { key: 'usb', deviceId: 'usb', channelIndex: 0, deviceName: 'Blue Yeti', channelCount: 1 }
const IFACE_2: InputCandidate = { key: 'iface#1', deviceId: 'iface', channelIndex: 1, deviceName: 'Interface', channelCount: 4 }

/** A promise the test settles by hand, so a listen can be left running. */
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

/** A listen that runs until it is aborted, as the real one does. */
const untilAborted = (options: ListenOptions) =>
  new Promise<ListenResult>((resolve) => {
    options.signal?.addEventListener('abort', () => resolve({ status: 'aborted' }))
  })

async function flush() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0)
  })
}

const listen = vi.mocked(listenForSteadyTone)
const bind = vi.fn()

beforeEach(() => {
  vi.useFakeTimers()
  listen.mockReset()
  bind.mockReset()
  bind.mockResolvedValue({ clearedSlots: [] })
  vi.mocked(releaseListenedInput).mockClear()
  usePitchStore.setState({
    devices: [
      { id: 'usb', name: 'Blue Yeti', channelCount: 1, sampleRate: 48000 },
      { id: 'iface', name: 'Interface', channelCount: 4, sampleRate: 48000 },
    ],
    refreshDevices: vi.fn(async () => {}),
  })
  useMicSlotStore.setState({ bindSlotToInput: bind })
  useAppPreferencesStore.setState({ micLinkHoldSeconds: 1.5, micLinkConfidence: 0.6 })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('micDisplayName', () => {
  it('is just the device for a single-input device', () => {
    expect(micDisplayName(USB)).toBe('Blue Yeti')
  })

  it('names the channel too when the device has several to tell apart', () => {
    expect(micDisplayName(IFACE_2)).toBe('Interface \u00b7 In 2')
  })
})

describe('useMicBinding', () => {
  it('listens to every input once a singer\'s button is pressed', async () => {
    listen.mockReturnValue(new Promise(() => {}))
    const { result } = renderHook(() => useMicBinding([1, 2]))

    act(() => result.current.toggle(2))
    await flush()

    expect(result.current.listeningFor).toBe(2)
    const options = listen.mock.calls[0][0] as ListenOptions
    expect(options.candidates.map((candidate) => candidate.key)).toEqual(['usb', 'iface', 'iface#1', 'iface#2', 'iface#3'])
    expect(options.signal?.aborted).toBe(false)
  })

  describe('what the note has to be (Settings)', () => {
    const toneOfFirstListen = () => (listen.mock.calls[0][0] as ListenOptions).tone

    it('asks for the defaults: a second and a half, and a detection 0.6 sure', async () => {
      listen.mockReturnValue(new Promise(() => {}))
      const { result } = renderHook(() => useMicBinding([1]))

      act(() => result.current.toggle(1))
      await flush()

      expect(toneOfFirstListen()).toEqual({ holdMs: 1500, minConfidence: 0.6 })
    })

    it('asks for whatever Settings says', async () => {
      useAppPreferencesStore.setState({ micLinkHoldSeconds: 3, micLinkConfidence: 0.9 })
      listen.mockReturnValue(new Promise(() => {}))
      const { result } = renderHook(() => useMicBinding([1]))

      act(() => result.current.toggle(1))
      await flush()

      expect(toneOfFirstListen()).toEqual({ holdMs: 3000, minConfidence: 0.9 })
    })

    it('reads both afresh every time a listen starts', async () => {
      listen.mockImplementation(untilAborted)
      const { result } = renderHook(() => useMicBinding([1]))
      act(() => result.current.toggle(1))
      await flush()

      useAppPreferencesStore.setState({ micLinkHoldSeconds: 0.5, micLinkConfidence: 0.75 })
      act(() => result.current.cancel())
      act(() => result.current.toggle(1))
      await flush()

      expect((listen.mock.calls[1][0] as ListenOptions).tone).toEqual({ holdMs: 500, minConfidence: 0.75 })
    })

    it('puts the hold time in the \"not heard\" message, so the singer knows how long to try', async () => {
      useAppPreferencesStore.setState({ micLinkHoldSeconds: 2.5 })
      listen.mockResolvedValue({ status: 'timeout' })
      const { result } = renderHook(() => useMicBinding([1]))

      act(() => result.current.toggle(1))
      await flush()

      expect(result.current.notice).toMatchObject({ kind: 'none', holdSeconds: 2.5 })
    })
  })

  it('counts down the seconds left once the inputs are open', async () => {
    listen.mockImplementation(async (options: ListenOptions) => {
      options.onListening?.(Date.now(), 10_000)
      return new Promise<ListenResult>(() => {})
    })
    const { result } = renderHook(() => useMicBinding([1]))

    act(() => result.current.toggle(1))
    await flush()
    expect(result.current.secondsLeft).toBe(10)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000)
    })
    expect(result.current.secondsLeft).toBe(7)
  })

  it('has no countdown until the inputs are open', async () => {
    listen.mockReturnValue(new Promise(() => {}))
    const { result } = renderHook(() => useMicBinding([1]))

    act(() => result.current.toggle(1))
    await flush()

    expect(result.current.secondsLeft).toBeNull()
  })

  describe('when a note is heard', () => {
    it('links the mic to that input, through the store Settings uses, and says so', async () => {
      listen.mockResolvedValue({ status: 'found', input: IFACE_2 })
      const { result } = renderHook(() => useMicBinding([1, 2]))

      act(() => result.current.toggle(2))
      await flush()

      expect(bind).toHaveBeenCalledWith(2, 'iface', 1, [1, 2])
      expect(result.current.listeningFor).toBeNull()
      expect(result.current.notice).toMatchObject({ kind: 'linked', playerNumber: 2, micName: 'Interface \u00b7 In 2', lostPlayers: [] })
    })

    it('names the singers who lost their microphone to it -- only the ones actually picked', async () => {
      listen.mockResolvedValue({ status: 'found', input: USB })
      // Mic 1 and Mic 5 were on that input; only Mic 1 is held by a picked singer.
      bind.mockResolvedValue({ clearedSlots: [1, 5] })
      const { result } = renderHook(() => useMicBinding([1, 2]))

      act(() => result.current.toggle(2))
      await flush()

      expect(result.current.notice).toMatchObject({ kind: 'linked', lostPlayers: [1] })
    })

    it('never counts the singer being linked as having lost anything', async () => {
      listen.mockResolvedValue({ status: 'found', input: USB })
      bind.mockResolvedValue({ clearedSlots: [2] })
      const { result } = renderHook(() => useMicBinding([1, 2]))

      act(() => result.current.toggle(2))
      await flush()

      expect(result.current.notice).toMatchObject({ lostPlayers: [] })
    })

    it('says it could not link it if saving failed, and closes the capture it opened', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      listen.mockResolvedValue({ status: 'found', input: USB })
      bind.mockRejectedValue(new Error('disk full'))
      const { result } = renderHook(() => useMicBinding([1]))

      act(() => result.current.toggle(1))
      await flush()

      expect(result.current.notice).toMatchObject({ kind: 'none', playerNumber: 1 })
      expect(releaseListenedInput).toHaveBeenCalledWith(USB, expect.any(Array))
      expect(result.current.listeningFor).toBeNull()
    })
  })

  describe('when no note is heard', () => {
    it('says so after the time is up', async () => {
      listen.mockResolvedValue({ status: 'timeout' })
      const { result } = renderHook(() => useMicBinding([1]))

      act(() => result.current.toggle(1))
      await flush()

      expect(bind).not.toHaveBeenCalled()
      expect(result.current.listeningFor).toBeNull()
      expect(result.current.notice).toMatchObject({ kind: 'none', playerNumber: 1 })
    })

    it('says so at once when there is no input to listen to', async () => {
      usePitchStore.setState({ devices: [] })
      const { result } = renderHook(() => useMicBinding([1]))

      act(() => result.current.toggle(1))
      await flush()

      expect(listen).not.toHaveBeenCalled()
      expect(result.current.notice).toMatchObject({ kind: 'none' })
    })
  })

  describe('pressing a button again', () => {
    it('cancels the listen, and says nothing', async () => {
      listen.mockImplementation(untilAborted)
      const { result } = renderHook(() => useMicBinding([1]))
      act(() => result.current.toggle(1))
      await flush()
      const signal = (listen.mock.calls[0][0] as ListenOptions).signal

      act(() => result.current.toggle(1))

      expect(signal?.aborted).toBe(true)
      expect(result.current.listeningFor).toBeNull()
      expect(result.current.notice).toBeNull()
    })

    it('switches to another singer\'s mic if that one is pressed instead', async () => {
      listen.mockImplementation(untilAborted)
      const { result } = renderHook(() => useMicBinding([1, 2]))
      act(() => result.current.toggle(1))
      await flush()
      const first = (listen.mock.calls[0][0] as ListenOptions).signal

      act(() => result.current.toggle(2))
      await flush()

      expect(first?.aborted).toBe(true)
      expect(result.current.listeningFor).toBe(2)
      expect(listen).toHaveBeenCalledTimes(2)
    })

    it('does not let the listen it replaced report back', async () => {
      const first = deferred<ListenResult>()
      listen.mockReturnValueOnce(first.promise).mockImplementation(untilAborted)
      const { result } = renderHook(() => useMicBinding([1, 2]))
      act(() => result.current.toggle(1))
      await flush()
      act(() => result.current.toggle(2))
      await flush()

      // The first one finishes late, with a result nobody wants any more.
      first.resolve({ status: 'found', input: USB })
      await flush()

      expect(bind).not.toHaveBeenCalled()
      expect(result.current.listeningFor).toBe(2)
    })
  })

  it('stops listening when the screen goes away', async () => {
    listen.mockReturnValue(new Promise(() => {}))
    const { result, unmount } = renderHook(() => useMicBinding([1]))
    act(() => result.current.toggle(1))
    await flush()
    const signal = (listen.mock.calls[0][0] as ListenOptions).signal

    unmount()

    expect(signal?.aborted).toBe(true)
  })

  it('lets the message go away by itself', async () => {
    listen.mockResolvedValue({ status: 'timeout' })
    const { result } = renderHook(() => useMicBinding([1]))
    act(() => result.current.toggle(1))
    await flush()
    expect(result.current.notice).not.toBeNull()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(NOTICE_MS + 50)
    })

    expect(result.current.notice).toBeNull()
  })

  it('clears an old message when a new listen starts', async () => {
    listen.mockResolvedValueOnce({ status: 'timeout' }).mockImplementation(untilAborted)
    const { result } = renderHook(() => useMicBinding([1]))
    act(() => result.current.toggle(1))
    await flush()
    expect(result.current.notice).not.toBeNull()

    act(() => result.current.toggle(1))

    expect(result.current.notice).toBeNull()
  })
})
