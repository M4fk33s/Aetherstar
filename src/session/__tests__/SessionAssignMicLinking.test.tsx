import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { SessionAssign } from '../SessionAssign'
import { usePlayersStore } from '../../players/store'
import { useSessionStore } from '../sessionStore'
import { useSceneStore } from '../../scenes/sceneStore'
import * as playersApi from '../../players/api'
import * as micApi from '../../multiplayer/api'
import { useMicSlotStore } from '../../multiplayer/store'
import { toMicSlotArray, type MicSlot } from '../../multiplayer/types'
import { usePitchStore } from '../../audio/pitchStore'
import { listenForSteadyTone, type InputCandidate, type ListenOptions, type ListenResult } from '../../multiplayer/micBinding'

vi.mock('../../audience/audienceBroadcast', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../audience/audienceBroadcast')>()),
  setAudienceAssignSelection: vi.fn(),
}))
vi.mock('../../players/api')
vi.mock('../../multiplayer/api')
vi.mock('../../multiplayer/micBinding', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../multiplayer/micBinding')>()),
  listenForSteadyTone: vi.fn(),
}))

const listen = vi.mocked(listenForSteadyTone)

const MIC_ONE: MicSlot = { slotNumber: 1, deviceId: 'dev-1', channelIndex: 0 }
const MIC_TWO: MicSlot = { slotNumber: 2, deviceId: 'dev-2', channelIndex: 0 }
const input = (deviceId: string, deviceName: string): InputCandidate => ({ key: deviceId, deviceId, channelIndex: 0, deviceName, channelCount: 1 })

/** The rig as Settings would have left it: two mics, Mic 1 on dev-1 and Mic 2 on dev-2. */
function seedRig() {
  const stored = [MIC_ONE, MIC_TWO]
  vi.mocked(micApi.listMicSlots).mockResolvedValue(stored)
  useMicSlotStore.setState({ slots: toMicSlotArray(stored), bindings: stored, pinnedSlots: [] })
}

async function pick(...names: string[]) {
  for (const name of names) {
    const badge = screen.getAllByTestId('selectable-player-badge').find((candidate) => candidate.textContent?.includes(name))
    fireEvent.click(badge!)
  }
}

const playerButton = (number: number) => screen.getByRole('button', { name: new RegExp(`link a microphone to player ${number}`, 'i') })

describe('SessionAssign: linking a microphone by sound', () => {
  beforeEach(() => {
    listen.mockReset()
    vi.mocked(playersApi.list).mockResolvedValue([])
    vi.mocked(micApi.saveMicSlot).mockResolvedValue(undefined)
    vi.mocked(micApi.clearMicSlot).mockResolvedValue(undefined)
    useSceneStore.setState({ current: 'session-assign', history: [] })
    usePlayersStore.setState({
      players: [
        { id: 'p1', name: 'Alex', color: 'coral', avatarUrl: '' },
        { id: 'p2', name: 'Sam', color: 'gold', avatarUrl: '' },
      ],
    })
    useSessionStore.setState({ phase: 'assign', selectedSong: null, assignedPlayerIds: [], lastResult: null, songsPlayedThisSession: 0 })
    usePitchStore.setState({
      devices: [
        { id: 'dev-1', name: 'Mic One', channelCount: 1, sampleRate: 48000 },
        { id: 'dev-2', name: 'Mic Two', channelCount: 1, sampleRate: 48000 },
      ],
      refreshDevices: vi.fn(async () => {}),
    })
    seedRig()
  })

  it('labels each picked player "Player N" with a microphone, as a button', async () => {
    render(<SessionAssign />)
    await pick('Alex', 'Sam')

    expect(playerButton(1)).toHaveTextContent(/^Player 1\s*\u{1F3A4}$/u)
    expect(playerButton(2)).toHaveTextContent(/^Player 2\s*\u{1F3A4}$/u)
  })

  it('has no such button for a player who has not been picked', () => {
    render(<SessionAssign />)

    expect(screen.queryByRole('button', { name: /link a microphone/i })).not.toBeInTheDocument()
  })

  it('links the microphone that was sung into to that player, the way Settings stores it', async () => {
    listen.mockResolvedValue({ status: 'found', input: input('dev-2', 'Mic Two') })
    render(<SessionAssign />)
    await pick('Alex')

    fireEvent.click(playerButton(1))

    await waitFor(() => expect(useMicSlotStore.getState().slots[0]).toEqual({ slotNumber: 1, deviceId: 'dev-2', channelIndex: 0 }))
    expect(micApi.saveMicSlot).toHaveBeenCalledWith({ slotNumber: 1, deviceId: 'dev-2', channelIndex: 0 })
  })

  it('says in the middle of the screen which microphone went to which player', async () => {
    listen.mockResolvedValue({ status: 'found', input: input('dev-2', 'Mic Two') })
    render(<SessionAssign />)
    await pick('Alex')

    fireEvent.click(playerButton(1))

    expect(await screen.findByTestId('mic-bind-notice')).toHaveTextContent('Player 1 now uses Mic Two')
  })

  it('listens while it waits, and shows it on the button', async () => {
    listen.mockImplementation(
      (options: ListenOptions) =>
        new Promise<ListenResult>((resolve) => {
          options.onListening?.(Date.now(), 10_000)
          options.signal?.addEventListener('abort', () => resolve({ status: 'aborted' }))
        }),
    )
    render(<SessionAssign />)
    await pick('Alex')

    fireEvent.click(playerButton(1))

    const button = await screen.findByTestId('mic-number-badge')
    await waitFor(() => expect(button).toHaveAttribute('data-listening', 'true'))
    await waitFor(() => expect(button).toHaveTextContent(/^Sing\u2026 \d+$/))
  })

  describe('taking a microphone that another picked player was using', () => {
    async function takeTheOthersMic() {
      listen.mockResolvedValueOnce({ status: 'found', input: input('dev-2', 'Mic Two') })
      render(<SessionAssign />)
      await pick('Alex', 'Sam')
      fireEvent.click(playerButton(1))
      await screen.findByTestId('mic-bind-notice')
    }

    it('clears the other player\'s microphone: they have none until they link one', async () => {
      await takeTheOthersMic()

      expect(useMicSlotStore.getState().slots[1]).toEqual({ slotNumber: 2, deviceId: null, channelIndex: 0 })
      expect(micApi.clearMicSlot).toHaveBeenCalledWith(2)
    })

    it('tells who lost theirs', async () => {
      await takeTheOthersMic()

      expect(screen.getByTestId('mic-bind-notice')).toHaveTextContent('Link a new microphone for Player 2.')
    })

    it('keeps everyone\'s number where it was while they sort it out', async () => {
      await takeTheOthersMic()

      // Without the pin, Player 2 would have been renumbered and handed Player 1's microphone.
      expect(playerButton(1)).toBeInTheDocument()
      expect(playerButton(2)).toBeInTheDocument()
      expect(screen.getAllByTestId('selectable-player-badge').map((badge) => badge.getAttribute('data-mic-number'))).toEqual(['1', '2'])
    })

    it('draws the player without a microphone hollow, and the other filled', async () => {
      await takeTheOthersMic()

      expect(playerButton(2)).toHaveAttribute('data-bound', 'false')
      expect(playerButton(1)).toHaveAttribute('data-bound', 'true')
    })

    it('will not start the song until they have linked one, and says why', async () => {
      await takeTheOthersMic()

      expect(screen.getByTestId('session-assign-start')).toBeDisabled()
      expect(screen.getByTestId('session-assign-unlinked')).toHaveTextContent('Link a microphone first: Player 2')
    })

    it('can start once the other player has linked a microphone of their own', async () => {
      await takeTheOthersMic()
      listen.mockResolvedValueOnce({ status: 'found', input: input('dev-1', 'Mic One') })

      fireEvent.click(playerButton(2))

      await waitFor(() => expect(screen.getByTestId('session-assign-start')).toBeEnabled())
      expect(screen.queryByTestId('session-assign-unlinked')).not.toBeInTheDocument()
      // The two have swapped microphones.
      expect(useMicSlotStore.getState().slots.slice(0, 2).map((slot) => slot.deviceId)).toEqual(['dev-2', 'dev-1'])
    })

    it('stops pinning the number once that player is un-picked', async () => {
      await takeTheOthersMic()
      expect(useMicSlotStore.getState().pinnedSlots).toEqual([2])

      const samBadge = screen.getAllByTestId('selectable-player-badge').find((badge) => badge.textContent?.includes('Sam'))!
      fireEvent.click(samBadge)

      await waitFor(() => expect(useMicSlotStore.getState().pinnedSlots).toEqual([]))
      expect(screen.getByTestId('session-assign-start')).toBeEnabled()
    })
  })

  it('does not hold up the start for a microphone nobody is holding', async () => {
    listen.mockResolvedValueOnce({ status: 'found', input: input('dev-2', 'Mic Two') })
    render(<SessionAssign />)
    await pick('Alex')

    fireEvent.click(playerButton(1))
    await screen.findByTestId('mic-bind-notice')

    // Mic 2 lost its input, but Sam was never picked.
    expect(screen.getByTestId('session-assign-start')).toBeEnabled()
    expect(screen.queryByTestId('session-assign-unlinked')).not.toBeInTheDocument()
  })

  it('says so when no steady note is heard, and changes nothing', async () => {
    listen.mockResolvedValue({ status: 'timeout' })
    render(<SessionAssign />)
    await pick('Alex')

    fireEvent.click(playerButton(1))

    expect(await screen.findByTestId('mic-bind-notice')).toHaveTextContent('No steady note heard')
    expect(useMicSlotStore.getState().slots[0]).toEqual(MIC_ONE)
    expect(micApi.saveMicSlot).not.toHaveBeenCalled()
  })

  it('stops listening when the player it was listening for is un-picked', async () => {
    let signal: AbortSignal | undefined
    listen.mockImplementation(
      (options: ListenOptions) =>
        new Promise<ListenResult>((resolve) => {
          signal = options.signal
          options.signal?.addEventListener('abort', () => resolve({ status: 'aborted' }))
        }),
    )
    render(<SessionAssign />)
    await pick('Alex')
    fireEvent.click(playerButton(1))
    await waitFor(() => expect(signal).toBeDefined())

    const alexBadge = screen.getAllByTestId('selectable-player-badge').find((badge) => badge.textContent?.includes('Alex'))!
    fireEvent.click(alexBadge)

    await waitFor(() => expect(signal?.aborted).toBe(true))
  })

  it('keeps the first-letter-only avatar a thing of the past: two letters on the badge', async () => {
    render(<SessionAssign />)

    const cells = screen.getAllByTestId('session-assign-cell')
    expect(within(cells[0]).getByText('AL')).toBeInTheDocument()
    expect(within(cells[1]).getByText('SA')).toBeInTheDocument()
  })
})
