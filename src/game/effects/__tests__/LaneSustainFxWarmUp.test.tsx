import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import { createRef } from 'react'
import { LaneSustainFx, type SustainHandle } from '../LaneSustainFx'

function renderSustain() {
  const handle = createRef<SustainHandle | null>() as { current: SustainHandle | null }
  render(<LaneSustainFx handle={handle} color="oklch(0.78 0.19 195)" />)
  return { handle, root: screen.getByTestId('lane-sustain-fx') }
}

/** When a lane's warm-up is due depends on how many mounted before it, so step until it is lit. */
function advanceUntilWarm(root: HTMLElement) {
  for (let elapsed = 0; elapsed < 3_000 && root.dataset.warm !== 'true'; elapsed += 20) {
    act(() => {
      vi.advanceTimersByTime(20)
    })
  }
}

describe('LaneSustainFx warm-up', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('lights once, invisibly, in the lead-in and is out again afterwards', () => {
    const { root } = renderSustain()
    expect(root).toHaveAttribute('data-on', 'false')

    advanceUntilWarm(root)
    // Lit for the browser's sake only: as far as the lane is concerned nobody is on a note.
    expect(root).toHaveAttribute('data-warm', 'true')
    expect(root).toHaveAttribute('data-on', 'false')

    act(() => {
      vi.advanceTimersByTime(1_000)
    })
    expect(root).toHaveAttribute('data-on', 'false')
    expect(root).not.toHaveAttribute('data-warm')
  })

  it('leaves a spark the singer lit during the warm-up alone', () => {
    const { handle, root } = renderSustain()
    advanceUntilWarm(root)
    expect(root).toHaveAttribute('data-warm', 'true')

    act(() => handle.current?.set(40))
    // The real spark takes over at once, not when the warm-up's hold runs out.
    expect(root).not.toHaveAttribute('data-warm')
    act(() => {
      vi.advanceTimersByTime(1_000)
    })
    expect(root).toHaveAttribute('data-on', 'true')
  })

  it('does not light at all when the singer was already on a note before it was due', () => {
    const { handle, root } = renderSustain()
    act(() => handle.current?.set(40))
    act(() => {
      vi.advanceTimersByTime(2_000)
    })
    expect(root).not.toHaveAttribute('data-warm')
    expect(root).toHaveAttribute('data-on', 'true')
  })
})
