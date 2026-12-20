import { act, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MedleyResults } from '../MedleyResults'
import { useSessionStore } from '../../sessionStore'
import { usePlayersStore } from '../../../players/store'
import type { MedleyResult } from '../../types'
import { BEAT_DURATIONS } from '../../resultsChoreography'

const mocks = vi.hoisted(() => ({ reducedMotion: false }))

vi.mock('framer-motion', async (importOriginal) => {
  const actual = await importOriginal<typeof import('framer-motion')>()
  return { ...actual, useReducedMotion: () => mocks.reducedMotion }
})

function player(id: string, name: string, songScores: (number | null)[]) {
  const played = songScores.filter((s): s is number => s !== null)
  const total = Math.round(played.reduce((a, b) => a + b, 0) / (played.length || 1))
  return { playerId: id, name, total, songScores }
}

// Best first, as the store hands them over.
const RESULT: MedleyResult = {
  seconds: 30,
  songs: [
    { title: 'Song A', artist: 'X' },
    { title: 'Song B', artist: 'X' },
  ],
  players: [
    player('p1', 'Alex Smith', [9000, 8000]),
    player('p2', 'Sam', [7000, 6000]),
    player('p3', 'Robin Vos', [5000, 4000]),
    player('p4', 'Kim', [3000, 2000]),
  ],
}

/** A segment's height as a percentage of the full track (it is `calc(<track height> * <share>)`). */
function trackShare(segment: HTMLElement): number {
  const match = /\*\s*([\d.e+-]+)\)\s*$/.exec(segment.style.height)
  if (!match) throw new Error(`not a share of the track: "${segment.style.height}"`)
  return Math.round(parseFloat(match[1]) * 10000) / 100
}

describe('MedleyResults', () => {
  beforeEach(() => {
    mocks.reducedMotion = false
    vi.useFakeTimers()
    usePlayersStore.setState({
      players: [{ id: 'p1', name: 'Alex Smith', avatarUrl: '', color: 'rgb(255, 0, 0)' }],
    } as never)
    useSessionStore.setState({ medleyResult: RESULT, mode: 'medley', phase: 'results' } as never)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('stands the singers side by side with the winner in the middle, then 2 on the left, 3 on the right', () => {
    render(<MedleyResults />)
    const ranks = screen.getAllByTestId('medley-results-column').map((column) => column.getAttribute('data-rank'))
    expect(ranks).toEqual(['4', '2', '1', '3'])
  })

  it('has every bar at rest, and nothing shown above or in it, until it starts', () => {
    render(<MedleyResults />)
    for (const segment of screen.getAllByTestId('medley-results-segment')) expect(trackShare(segment)).toBe(0)
    for (const initials of screen.getAllByTestId('medley-results-initials')) expect(initials.style.opacity).toBe('0')
  })

  it('lets every bar rise at once to a height that is its score over 10,000', () => {
    render(<MedleyResults />)
    act(() => {
      vi.advanceTimersByTime(600)
    })
    const columns = screen.getAllByTestId('medley-results-column')
    const winner = columns.find((column) => column.getAttribute('data-rank') === '1')!
    const segments = within(winner).getAllByTestId('medley-results-segment')
    // (9000 + 8000) / 2 over 10,000 = 85 %, as two segments of 45 % and 40 %.
    expect(segments.map(trackShare)).toEqual([45, 40])
    expect(segments.map((segment) => segment.getAttribute('data-delay-ms'))).toEqual(['0', '3150'])
    expect(segments.map((segment) => segment.getAttribute('data-duration-ms'))).toEqual(['3150', '2800'])

    const last = columns.find((column) => column.getAttribute('data-rank') === '4')!
    const lastSegments = within(last).getAllByTestId('medley-results-segment')
    expect(lastSegments.map(trackShare)).toEqual([15, 10])
  })

  it('shows the initials above the bar, appearing only when that bar has risen', () => {
    render(<MedleyResults />)
    act(() => {
      vi.advanceTimersByTime(600)
    })
    const winner = screen.getAllByTestId('medley-results-column').find((column) => column.getAttribute('data-rank') === '1')!
    const initials = within(winner).getByTestId('medley-results-initials')
    expect(initials).toHaveTextContent('AS')
    // 85 % of the full rise time (7 s) after the start: after the bar is up.
    expect(initials).toHaveAttribute('data-reveal-ms', '5950')
    const slowest = screen.getAllByTestId('medley-results-column').find((column) => column.getAttribute('data-rank') === '4')!
    expect(within(slowest).getByTestId('medley-results-initials')).toHaveAttribute('data-reveal-ms', '1750')
  })

  it('shows each song\'s score in its part of the bar, after that part has risen', () => {
    render(<MedleyResults />)
    act(() => {
      vi.advanceTimersByTime(600)
    })
    const winner = screen.getAllByTestId('medley-results-column').find((column) => column.getAttribute('data-rank') === '1')!
    const labels = within(winner).getAllByTestId('medley-results-segment-score')
    // Each part shows what the song adds to the total: its score over the two songs (9,000 and 8,000
    // are 4,500 and 4,000, which make the 8,500 above the bar).
    expect(labels.map((label) => label.textContent)).toEqual(['4,500', '4,000'])
    // The first part is 45 % of the rise: 3150 ms; the second finishes with the bar: 5950 ms.
    expect(labels[0]).toHaveAttribute('data-reveal-ms', '3150')
    expect(labels[1]).toHaveAttribute('data-reveal-ms', '5950')
  })

  it('names the songs and offers another medley or leaving', () => {
    render(<MedleyResults />)
    expect(screen.getByTestId('medley-results-songs')).toHaveTextContent('1. Song A')
    expect(screen.getByTestId('medley-results-again')).toBeInTheDocument()
  })

  it('rounds the top of every bar a little, and leaves the bottom square on the baseline', () => {
    render(<MedleyResults />)
    const bars = screen.getAllByTestId('medley-results-bar')
    expect(bars).toHaveLength(4)
    for (const bar of bars) {
      expect(bar.style.borderTopLeftRadius).not.toBe('')
      expect(bar.style.borderTopRightRadius).toBe(bar.style.borderTopLeftRadius)
      expect(bar.style.borderBottomLeftRadius).toBe('')
      expect(bar.style.borderBottomRightRadius).toBe('')
      // It clips the segments to the rounded shape.
      expect(bar.className).toContain('overflow-hidden')
    }
  })

  describe('with reduced motion on', () => {
    beforeEach(() => {
      mocks.reducedMotion = true
    })

    it('still starts at rest and rises, with every transition in place: the setting does not apply here', () => {
      render(<MedleyResults />)
      for (const segment of screen.getAllByTestId('medley-results-segment')) expect(trackShare(segment)).toBe(0)
      for (const initials of screen.getAllByTestId('medley-results-initials')) expect(initials.style.opacity).toBe('0')

      act(() => {
        vi.advanceTimersByTime(600)
      })
      const winner = screen.getAllByTestId('medley-results-column').find((column) => column.getAttribute('data-rank') === '1')!
      const segments = within(winner).getAllByTestId('medley-results-segment')
      expect(segments.map(trackShare)).toEqual([45, 40])
      expect(segments[0].style.transition).toBe('height 3150ms linear 0ms')
      expect(segments[1].style.transition).toBe('height 2800ms linear 3150ms')
      expect(within(winner).getByTestId('medley-results-initials').style.transition).toBe('opacity 300ms ease 5950ms')
    })

    it('still celebrates the winner', () => {
      render(<MedleyResults />)
      act(() => {
        vi.advanceTimersByTime(500 + 5950)
      })
      expect(screen.getByTestId('results-confetti')).toBeInTheDocument()
      expect(screen.getByTestId('results-crown')).toBeInTheDocument()
    })
  })

  describe('the winner\'s celebration', () => {
    const winnerColumn = () => screen.getAllByTestId('medley-results-column').find((column) => column.getAttribute('data-rank') === '1')!

    it('waits for the winner\'s initials: no crown and no confetti before then', () => {
      render(<MedleyResults />)
      expect(screen.queryByTestId('results-crown')).toBeNull()
      expect(screen.queryByTestId('results-confetti')).toBeNull()

      // The winner\'s bar is the tallest, so it is the last to finish: 500 ms of delay + 5950 ms of rise.
      act(() => {
        vi.advanceTimersByTime(500 + 5950 - 1)
      })
      expect(screen.queryByTestId('results-crown')).toBeNull()
      expect(screen.queryByTestId('results-confetti')).toBeNull()
    })

    it('lands the crown on the winner\'s initials, and on nobody else\'s, as the confetti bursts', () => {
      render(<MedleyResults />)
      act(() => {
        vi.advanceTimersByTime(500 + 5950)
      })
      expect(screen.getAllByTestId('results-crown')).toHaveLength(1)
      expect(within(within(winnerColumn()).getByTestId('medley-results-initials')).getByTestId('results-crown')).toBeInTheDocument()
      for (const column of screen.getAllByTestId('medley-results-column')) {
        if (column !== winnerColumn()) expect(within(column).queryByTestId('results-crown')).toBeNull()
      }
      expect(screen.getByTestId('results-confetti')).toBeInTheDocument()
    })

    it('keeps the crown at its full size over the narrow initials (an img would otherwise be capped to a share of them)', () => {
      render(<MedleyResults />)
      act(() => {
        vi.advanceTimersByTime(500 + 5950)
      })
      const image = screen.getByTestId('results-crown-image')
      expect(image.style.maxWidth).toBe('none')
      expect(image.style.width).toContain('86')
    })

    it('holds the crown, and clears the confetti once it has fallen', () => {
      render(<MedleyResults />)
      act(() => {
        vi.advanceTimersByTime(500 + 5950)
      })
      expect(screen.getByTestId('results-confetti')).toBeInTheDocument()
      act(() => {
        vi.advanceTimersByTime(BEAT_DURATIONS.confettiLifetimeMs + 1)
      })
      expect(screen.queryByTestId('results-confetti')).toBeNull()
      expect(screen.getByTestId('results-crown')).toBeInTheDocument()
    })

    it('crowns a lone singer too, when their bar is up', () => {
      useSessionStore.setState({ medleyResult: { ...RESULT, players: [RESULT.players[0]] } } as never)
      render(<MedleyResults />)
      act(() => {
        vi.advanceTimersByTime(500 + 5950)
      })
      expect(screen.getAllByTestId('results-crown')).toHaveLength(1)
    })

    it('has nothing to celebrate on an empty result', () => {
      useSessionStore.setState({ medleyResult: { ...RESULT, players: [] } } as never)
      render(<MedleyResults />)
      act(() => {
        vi.advanceTimersByTime(20_000)
      })
      expect(screen.queryByTestId('results-crown')).toBeNull()
      expect(screen.queryByTestId('results-confetti')).toBeNull()
    })
  })
})
