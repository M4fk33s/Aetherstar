import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import {
  RASTER_WARM_UP_START_MS,
  RASTER_WARM_UP_STEP_MS,
  RasterWarmUp,
  resetRasterWarmUpForTests,
} from '../RasterWarmUp'

const ACCENT = 'oklch(0.78 0.19 195)'

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

function note(index: number): HTMLElement {
  const element = document.querySelector<HTMLElement>(`[data-note-id="warm-${index}"]`)
  if (!element) throw new Error(`warm-${index} is not mounted`)
  return element
}

describe('RasterWarmUp', () => {
  beforeEach(() => {
    resetRasterWarmUpForTests()
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders nothing until its first step is due', () => {
    render(<RasterWarmUp accentColor={ACCENT} />)
    advance(RASTER_WARM_UP_START_MS - 50)
    expect(screen.queryByTestId('raster-warm-up')).toBeNull()
    advance(100)
    expect(screen.getByTestId('raster-warm-up')).toHaveAttribute('aria-hidden', 'true')
  })

  it('lights each kind of clear the way a real clear does, one state per step', () => {
    render(<RasterWarmUp accentColor={ACCENT} />)
    advance(RASTER_WARM_UP_START_MS + 10)
    // Step 0: the live fill only; nothing is cleared yet.
    expect(note(6).style.getPropertyValue('--ae-note-live')).toBe('0.6')
    expect(note(0)).not.toHaveAttribute('data-cleared')

    advance(RASTER_WARM_UP_STEP_MS)
    expect(note(0)).toHaveAttribute('data-cleared', 'epic')
    expect(note(1)).not.toHaveAttribute('data-cleared')

    advance(RASTER_WARM_UP_STEP_MS * 5)
    expect(note(1)).toHaveAttribute('data-cleared', 'good')
    expect(note(2)).toHaveAttribute('data-cleared', 'awful')
    expect(note(3)).toHaveAttribute('data-partial', 'true')
    expect(note(4)).toHaveAttribute('data-cleared', 'good')
    expect(note(4)).toHaveAttribute('data-partial', 'true')
    expect(note(5)).toHaveAttribute('data-cleared-golden', 'true')
    expect(note(1)).toHaveAttribute('data-partial', 'false')
  })

  it('then shows the pitch rule locked on, and the active lyric syllable', () => {
    render(<RasterWarmUp accentColor={ACCENT} />)
    advance(RASTER_WARM_UP_START_MS + RASTER_WARM_UP_STEP_MS * 8 + 10)
    expect(screen.getByTestId('pitch-line')).toHaveAttribute('data-on-pitch', 'false')
    advance(RASTER_WARM_UP_STEP_MS)
    expect(screen.getByTestId('pitch-line')).toHaveAttribute('data-on-pitch', 'true')
    expect(screen.queryByTestId('lyric-active-glow')).toBeNull()
    advance(RASTER_WARM_UP_STEP_MS)
    expect(screen.getByTestId('lyric-active-glow')).toBeInTheDocument()
  })

  it('takes itself out of the DOM when it is done, and does not run again in this process', () => {
    const first = render(<RasterWarmUp accentColor={ACCENT} />)
    advance(RASTER_WARM_UP_START_MS + RASTER_WARM_UP_STEP_MS * 12)
    expect(screen.queryByTestId('raster-warm-up')).toBeNull()
    first.unmount()

    render(<RasterWarmUp accentColor={ACCENT} />)
    advance(RASTER_WARM_UP_START_MS + RASTER_WARM_UP_STEP_MS * 3)
    expect(screen.queryByTestId('raster-warm-up')).toBeNull()
  })

  it('is run by the first lane only', () => {
    render(
      <>
        <RasterWarmUp accentColor={ACCENT} />
        <RasterWarmUp accentColor={ACCENT} />
      </>,
    )
    advance(RASTER_WARM_UP_START_MS + 10)
    expect(screen.getAllByTestId('raster-warm-up')).toHaveLength(1)
  })

  it('hands the job to the next lane when it is unmounted before it finished', () => {
    const first = render(<RasterWarmUp accentColor={ACCENT} />)
    advance(RASTER_WARM_UP_START_MS + RASTER_WARM_UP_STEP_MS)
    first.unmount()

    render(<RasterWarmUp accentColor={ACCENT} />)
    advance(RASTER_WARM_UP_START_MS + 10)
    expect(screen.getByTestId('raster-warm-up')).toBeInTheDocument()
  })
})
