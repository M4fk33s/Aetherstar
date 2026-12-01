import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import type { HitEvent } from '../../../contracts/types'
import type { SfxName } from '../../../audio/sfxContract'
import { LaneHitFx } from '../LaneHitFx'
import { burstBloomPx, burstDurationMs, burstParticleCountFor } from '../hitFx'
import { resetNoteKinds } from '../noteKindRegistry'
import { hitSfxGate } from '../hitSfxGate'
import { useHitStore } from '../../state/useHitStore'
import { useScoreStore } from '../../state/useScoreStore'
import { useSfx } from '../../../audio/useSfx'

const mocks = vi.hoisted(() => ({ reducedMotion: false, gpu: true, spawn: vi.fn((..._args: unknown[]) => true) }))

vi.mock('framer-motion', async (importOriginal) => {
  const actual = await importOriginal<typeof import('framer-motion')>()
  return { ...actual, useReducedMotion: () => mocks.reducedMotion }
})

vi.mock('../burst/burstRenderer', () => ({
  useBurstGpuReady: () => mocks.gpu,
  registerBurstAnchor: (element: HTMLElement) => ({ anchor: { element }, release: () => {} }),
  spawnBurst: (...args: unknown[]) => mocks.spawn(...args),
}))

function hit(overrides: Partial<HitEvent> = {}): HitEvent {
  return { playerId: 'p1', tier: 'epic', noteId: 'n1', deviationCents: 4, t: 1_000, ...overrides }
}

function record(event: HitEvent) {
  act(() => {
    useHitStore.getState().recordHit(event)
  })
}

function renderLane() {
  return render(<LaneHitFx playerId="p1" color="#0ff" laneHeightPx={64} resolveNoteY={() => 32} />)
}

describe('LaneHitFx with the GPU burst layer up', () => {
  beforeEach(() => {
    mocks.reducedMotion = false
    mocks.gpu = true
    mocks.spawn.mockClear()
    mocks.spawn.mockReturnValue(true)
    useSfx.setState({ play: vi.fn<(name: SfxName) => void>() })
    useHitStore.getState().reset()
    useScoreStore.getState().reset({ players: [{ playerId: 'p1', name: 'Alex', score: 0, combo: 0, rank: 1 }], combo: 0, rank: ['p1'] })
    hitSfxGate.reset()
    resetNoteKinds()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    resetNoteKinds()
  })

  it('renders the word only -- no ring and no sparks in the DOM', () => {
    renderLane()
    expect(screen.getByTestId('lane-hit-fx').dataset.gl).toBe('true')
    expect(screen.queryAllByTestId('hit-fx-particle')).toHaveLength(0)
    expect(screen.getAllByTestId('hit-fx-word').length).toBeGreaterThan(0)
  })

  it('hands the burst to the GPU layer, sized for the hit and the lane', () => {
    renderLane()
    record(hit({ tier: 'epic' }))
    expect(mocks.spawn).toHaveBeenCalledTimes(1)
    expect(mocks.spawn.mock.calls[0][0]).toMatchObject({
      yPx: 32,
      golden: false,
      emphasis: 1,
      particleCount: burstParticleCountFor('epic', false),
      durationMs: burstDurationMs('epic', false),
      bloomPx: burstBloomPx(64, 'epic', false),
    })
  })

  it('still pops the word in the DOM', () => {
    renderLane()
    record(hit({ tier: 'epic' }))
    const firing = screen.getAllByTestId('hit-fx-slot').filter((slot) => slot.dataset.firing === 'true')
    expect(firing).toHaveLength(1)
    expect(firing[0].querySelector('[data-testid="hit-fx-word"]')?.textContent).not.toBe('')
  })

  it('draws no burst at all for a player who asked for reduced motion', () => {
    mocks.reducedMotion = true
    renderLane()
    record(hit())
    expect(mocks.spawn).not.toHaveBeenCalled()
  })

  it('does not throw if the layer disappears between render and hit', () => {
    mocks.spawn.mockReturnValue(false)
    renderLane()
    expect(() => record(hit())).not.toThrow()
  })

  it('draws nothing for another player\'s hit', () => {
    renderLane()
    record(hit({ playerId: 'p2' }))
    expect(mocks.spawn).not.toHaveBeenCalled()
  })
})
