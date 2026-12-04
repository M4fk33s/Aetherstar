import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useMicSlotStore } from '../store'
import { usePitchStore } from '../../audio/pitchStore'
import { toMicSlotArray, type MicSlot } from '../types'
import * as api from '../api'

vi.mock('../api')
vi.mock('../../audio/pitchStore', () => ({
  usePitchStore: { getState: vi.fn() },
}))

const MIC_1: MicSlot = { slotNumber: 1, deviceId: 'dev-1', channelIndex: 0 }

describe('useMicSlotStore', () => {
  let startCapture: ReturnType<typeof vi.fn>
  let stopCapture: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.clearAllMocks()
    useMicSlotStore.setState({
      slots: toMicSlotArray([]),
      bindings: [],
      runningCaptureKeys: [],
      captureHolders: [],
      pinnedSlots: [],
    })
    vi.mocked(api.listMicSlots).mockResolvedValue([MIC_1])
    vi.mocked(api.saveMicSlot).mockResolvedValue(undefined)
    vi.mocked(api.clearMicSlot).mockResolvedValue(undefined)

    startCapture = vi.fn()
    stopCapture = vi.fn()
    vi.mocked(usePitchStore.getState).mockReturnValue({
      startCapture,
      stopCapture,
    } as unknown as ReturnType<typeof usePitchStore.getState>)
  })

  describe('loading', () => {
    it('always exposes eight slots, configured or not', async () => {
      await useMicSlotStore.getState().load()

      const { slots } = useMicSlotStore.getState()
      expect(slots).toHaveLength(8)
      expect(slots.map((slot) => slot.slotNumber)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
      expect(slots[3]).toEqual({ slotNumber: 4, deviceId: null, channelIndex: 0 })
    })

    it('exposes the configured subset as `bindings` for cross-domain readers', async () => {
      await useMicSlotStore.getState().load()
      expect(useMicSlotStore.getState().bindings).toEqual([MIC_1])
    })

    it('restores all eight configured slots with no truncation', async () => {
      const eight = Array.from({ length: 8 }, (_, index) => ({
        slotNumber: index + 1,
        deviceId: `dev-${index + 1}`,
        channelIndex: 0,
      }))
      vi.mocked(api.listMicSlots).mockResolvedValue(eight)

      await useMicSlotStore.getState().load()

      expect(useMicSlotStore.getState().bindings).toEqual(eight)
    })
  })

  describe('editing a mic', () => {
    it('setSlotDevice persists the slot and reflects it in state', async () => {
      await useMicSlotStore.getState().setSlotDevice(2, 'dev-2', 1)

      expect(api.saveMicSlot).toHaveBeenCalledWith({ slotNumber: 2, deviceId: 'dev-2', channelIndex: 0 })
      expect(useMicSlotStore.getState().slots[1]).toEqual({ slotNumber: 2, deviceId: 'dev-2', channelIndex: 0 })
    })

    it('setSlotDevice(null) clears the stored slot rather than storing a null device', async () => {
      await useMicSlotStore.getState().setSlotDevice(2, 'dev-2', 1)
      await useMicSlotStore.getState().setSlotDevice(2, null)

      expect(api.clearMicSlot).toHaveBeenCalledWith(2)
      expect(useMicSlotStore.getState().slots[1]).toEqual({ slotNumber: 2, deviceId: null, channelIndex: 0 })
    })

    it('keeps the channel when the same device is re-picked', async () => {
      await useMicSlotStore.getState().setSlotDevice(1, 'iface', 4)
      await useMicSlotStore.getState().setSlotChannel(1, 3)

      await useMicSlotStore.getState().setSlotDevice(1, 'iface', 4)

      expect(useMicSlotStore.getState().slots[0].channelIndex).toBe(3)
    })

    // The regression: pointing a mic that was on In 4 of an interface at a mono
    // USB mic must not leave it asking for a channel that device does not have.
    it('clamps the channel to what the newly chosen device actually has', async () => {
      await useMicSlotStore.getState().setSlotDevice(1, 'iface', 4)
      await useMicSlotStore.getState().setSlotChannel(1, 3)

      await useMicSlotStore.getState().setSlotDevice(1, 'mono-mic', 1)

      expect(useMicSlotStore.getState().slots[0]).toEqual({ slotNumber: 1, deviceId: 'mono-mic', channelIndex: 0 })
    })

    it('ignores a channel change on a mic with no device', async () => {
      await useMicSlotStore.getState().setSlotChannel(5, 2)

      expect(api.saveMicSlot).not.toHaveBeenCalled()
      expect(useMicSlotStore.getState().slots[4].channelIndex).toBe(0)
    })

    it('clearSlot empties just that mic', async () => {
      await useMicSlotStore.getState().load()

      await useMicSlotStore.getState().clearSlot(1)

      expect(api.clearMicSlot).toHaveBeenCalledWith(1)
      expect(useMicSlotStore.getState().bindings).toEqual([])
    })
  })

  /**
   * The contract the gameplay side relies on. These pin the behaviour that
   * replaced "captures start as a side effect of saving a binding" -- the bug
   * where a rig that was never edited this session captured nothing at all, and
   * where visiting the setup screen left eight native streams open forever.
   */
  describe('capture claims', () => {
    it('runs no captures at all until something acquires them', async () => {
      await useMicSlotStore.getState().load()

      expect(startCapture).not.toHaveBeenCalled()
    })

    it('acquireCaptures starts one capture per configured mic', async () => {
      await useMicSlotStore.getState().load()

      await useMicSlotStore.getState().acquireCaptures('session-play')

      expect(startCapture).toHaveBeenCalledWith('dev-1')
      expect(startCapture).toHaveBeenCalledTimes(1)
    })

    it('starts nothing for mics with no input configured', async () => {
      vi.mocked(api.listMicSlots).mockResolvedValue([])
      await useMicSlotStore.getState().load()

      await useMicSlotStore.getState().acquireCaptures('session-play')

      expect(startCapture).not.toHaveBeenCalled()
    })

    it('is idempotent under the same owner (StrictMode re-runs every effect)', async () => {
      await useMicSlotStore.getState().load()

      await useMicSlotStore.getState().acquireCaptures('mic-matrix')
      await useMicSlotStore.getState().acquireCaptures('mic-matrix')

      expect(startCapture).toHaveBeenCalledTimes(1)
    })

    it('releaseCaptures stops every capture once the last holder leaves', async () => {
      await useMicSlotStore.getState().load()
      await useMicSlotStore.getState().acquireCaptures('mic-matrix')

      await useMicSlotStore.getState().releaseCaptures('mic-matrix')

      expect(stopCapture).toHaveBeenCalledWith('dev-1')
      expect(useMicSlotStore.getState().runningCaptureKeys).toEqual([])
    })

    // Settings' matrix and a running song can both want the mics live. One
    // closing must not silence the other.
    it('keeps captures running while another holder still needs them', async () => {
      await useMicSlotStore.getState().load()
      await useMicSlotStore.getState().acquireCaptures('mic-matrix')
      await useMicSlotStore.getState().acquireCaptures('session-play')

      await useMicSlotStore.getState().releaseCaptures('mic-matrix')

      expect(stopCapture).not.toHaveBeenCalled()
      expect(useMicSlotStore.getState().runningCaptureKeys).toEqual(['dev-1'])
    })

    it('ignores a release from an owner that never acquired', async () => {
      await useMicSlotStore.getState().load()
      await useMicSlotStore.getState().acquireCaptures('mic-matrix')

      await useMicSlotStore.getState().releaseCaptures('somebody-else')

      expect(stopCapture).not.toHaveBeenCalled()
    })

    it('re-points a live capture when the mic is edited while held', async () => {
      await useMicSlotStore.getState().load()
      await useMicSlotStore.getState().acquireCaptures('mic-matrix')

      await useMicSlotStore.getState().setSlotDevice(1, 'dev-2', 1)

      expect(stopCapture).toHaveBeenCalledWith('dev-1')
      expect(startCapture).toHaveBeenCalledWith('dev-2')
    })

    it('does not restart a capture that two mics share when only one of them moves', async () => {
      vi.mocked(api.listMicSlots).mockResolvedValue([
        { slotNumber: 1, deviceId: 'dev-1', channelIndex: 0 },
        { slotNumber: 2, deviceId: 'dev-1', channelIndex: 0 },
      ])
      await useMicSlotStore.getState().load()
      await useMicSlotStore.getState().acquireCaptures('mic-matrix')
      startCapture.mockClear()

      await useMicSlotStore.getState().setSlotDevice(2, 'dev-2', 1)

      expect(stopCapture).not.toHaveBeenCalledWith('dev-1')
      expect(startCapture).toHaveBeenCalledWith('dev-2')
    })

    it('starts nothing on edit while nothing holds a claim', async () => {
      await useMicSlotStore.getState().load()

      await useMicSlotStore.getState().setSlotDevice(2, 'dev-2', 1)

      expect(startCapture).not.toHaveBeenCalled()
    })
  })
  /**
   * Linking a microphone from the Player Selection screen: a singer sings, the
   * app works out which input it was, and the mic they hold is pointed at it --
   * through the same saved configuration Settings edits.
   */
  describe('linking a mic to an input', () => {
    function configure(...slots: [number, string, number?][]) {
      const all = toMicSlotArray(slots.map(([slotNumber, deviceId, channelIndex = 0]) => ({ slotNumber, deviceId, channelIndex })))
      useMicSlotStore.setState({ slots: all, bindings: all.filter((slot) => slot.deviceId !== null) })
    }

    it('points the mic at the input and saves it', async () => {
      configure([1, 'dev-1'])

      const result = await useMicSlotStore.getState().bindSlotToInput(2, 'dev-2', 1)

      expect(useMicSlotStore.getState().slots[1]).toEqual({ slotNumber: 2, deviceId: 'dev-2', channelIndex: 1 })
      expect(api.saveMicSlot).toHaveBeenCalledWith({ slotNumber: 2, deviceId: 'dev-2', channelIndex: 1 })
      expect(result.clearedSlots).toEqual([])
    })

    it('takes the input away from the mic that had it, saving that one as cleared', async () => {
      configure([1, 'dev-1'], [2, 'dev-2'])

      const result = await useMicSlotStore.getState().bindSlotToInput(2, 'dev-1', 0)

      expect(result.clearedSlots).toEqual([1])
      expect(useMicSlotStore.getState().slots[0]).toEqual({ slotNumber: 1, deviceId: null, channelIndex: 0 })
      expect(api.clearMicSlot).toHaveBeenCalledWith(1)
      expect(useMicSlotStore.getState().bindings.map((slot) => slot.slotNumber)).toEqual([2])
    })

    it('treats another channel of the same device as a different input', async () => {
      configure([1, 'iface', 0], [2, 'iface', 1])

      const result = await useMicSlotStore.getState().bindSlotToInput(2, 'iface', 0)

      expect(result.clearedSlots).toEqual([1])
      expect(useMicSlotStore.getState().slots[1]).toEqual({ slotNumber: 2, deviceId: 'iface', channelIndex: 0 })
    })

    it('changes nothing else when the mic is linked to the input it already has', async () => {
      configure([1, 'dev-1'], [2, 'dev-2'])

      const result = await useMicSlotStore.getState().bindSlotToInput(1, 'dev-1', 0)

      expect(result.clearedSlots).toEqual([])
      expect(api.clearMicSlot).not.toHaveBeenCalled()
    })

    it('ignores a mic number that does not exist', async () => {
      configure([1, 'dev-1'])
      const result = await useMicSlotStore.getState().bindSlotToInput(99, 'dev-9', 0)
      expect(result.clearedSlots).toEqual([])
      expect(api.saveMicSlot).not.toHaveBeenCalled()
    })

    it('adopts the new input\'s capture and lets go of the old one while captures are held', async () => {
      configure([1, 'dev-1'])
      await useMicSlotStore.getState().acquireCaptures('player-select')
      startCapture.mockClear()
      stopCapture.mockClear()

      await useMicSlotStore.getState().bindSlotToInput(1, 'dev-9', 0)

      expect(startCapture).toHaveBeenCalledWith('dev-9')
      expect(stopCapture).toHaveBeenCalledWith('dev-1')
    })

    describe('a singer whose mic was taken away', () => {
      it('keeps their number: the cleared mic is pinned while someone is holding it', async () => {
        configure([1, 'dev-1'], [2, 'dev-2'])

        await useMicSlotStore.getState().bindSlotToInput(2, 'dev-1', 0, [1, 2])

        expect(useMicSlotStore.getState().pinnedSlots).toEqual([1])
      })

      it('does not pin a cleared mic nobody is holding', async () => {
        configure([1, 'dev-1'], [2, 'dev-2'], [3, 'dev-3'])

        await useMicSlotStore.getState().bindSlotToInput(1, 'dev-3', 0, [1])

        expect(useMicSlotStore.getState().pinnedSlots).toEqual([])
      })

      it('drops the pin once that mic has an input again', async () => {
        configure([1, 'dev-1'], [2, 'dev-2'])
        await useMicSlotStore.getState().bindSlotToInput(2, 'dev-1', 0, [1, 2])
        expect(useMicSlotStore.getState().pinnedSlots).toEqual([1])

        await useMicSlotStore.getState().bindSlotToInput(1, 'dev-2', 0, [1, 2])

        expect(useMicSlotStore.getState().pinnedSlots).toEqual([])
        // The two singers have swapped microphones.
        expect(useMicSlotStore.getState().slots.slice(0, 2).map((slot) => slot.deviceId)).toEqual(['dev-2', 'dev-1'])
      })

      it('can be pruned to the mics people are still holding', () => {
        useMicSlotStore.setState({ pinnedSlots: [2, 3] })
        useMicSlotStore.getState().prunePinnedSlots([3])
        expect(useMicSlotStore.getState().pinnedSlots).toEqual([3])
      })
    })
  })
})
