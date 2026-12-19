import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { RASTER_WARM_UP_START_MS, RASTER_WARM_UP_STEP_MS, RasterWarmUp, resetRasterWarmUpForTests } from '../RasterWarmUp'
import { AppRasterWarmUp } from '../AppRasterWarmUp'

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

describe('AppRasterWarmUp', () => {
  beforeEach(() => {
    resetRasterWarmUpForTests()
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders nothing at first, then runs the warm-up from the app root, and renders nothing again when done', () => {
    render(<AppRasterWarmUp />)
    expect(screen.queryByTestId('raster-warm-up')).toBeNull()
    advance(RASTER_WARM_UP_START_MS + 10)
    expect(screen.getByTestId('raster-warm-up')).toHaveAttribute('aria-hidden', 'true')
    advance(RASTER_WARM_UP_STEP_MS * 60)
    expect(screen.queryByTestId('raster-warm-up')).toBeNull()
  })

  it('leaves nothing for a lane to do: a lane that mounts afterwards starts no second warm-up', () => {
    render(<AppRasterWarmUp />)
    advance(RASTER_WARM_UP_START_MS + RASTER_WARM_UP_STEP_MS * 60)
    expect(screen.queryByTestId('raster-warm-up')).toBeNull()

    render(<RasterWarmUp accentColor="oklch(0.78 0.19 195)" />)
    advance(RASTER_WARM_UP_START_MS + RASTER_WARM_UP_STEP_MS * 60)
    expect(screen.queryByTestId('raster-warm-up')).toBeNull()
  })

  it('does not collide with a lane that mounts while it is still running: only one runs', () => {
    render(<AppRasterWarmUp />)
    advance(RASTER_WARM_UP_START_MS + 10)
    expect(screen.getAllByTestId('raster-warm-up')).toHaveLength(1)

    // A lane mounts mid-run: its own copy must not start a second one, now or after the first has ended.
    render(<RasterWarmUp accentColor="oklch(0.78 0.19 195)" />)
    advance(RASTER_WARM_UP_STEP_MS)
    expect(screen.getAllByTestId('raster-warm-up')).toHaveLength(1)
    advance(RASTER_WARM_UP_START_MS + RASTER_WARM_UP_STEP_MS * 60)
    expect(screen.queryByTestId('raster-warm-up')).toBeNull()
  })
})
