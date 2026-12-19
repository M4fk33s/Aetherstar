import { act, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MedleyResults } from '../MedleyResults'
import { useSessionStore } from '../../sessionStore'
import { usePlayersStore } from '../../../players/store'
import type { MedleyResult } from '../../types'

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

describe('MedleyResults', () => {
  beforeEach(() => {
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
    for (const segment of screen.getAllByTestId('medley-results-segment')) expect(segment.style.height).toBe('0%')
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
    expect(segments.map((segment) => segment.style.height)).toEqual(['45%', '40%'])
    expect(segments.map((segment) => segment.getAttribute('data-delay-ms'))).toEqual(['0', '3150'])
    expect(segments.map((segment) => segment.getAttribute('data-duration-ms'))).toEqual(['3150', '2800'])

    const last = columns.find((column) => column.getAttribute('data-rank') === '4')!
    const lastSegments = within(last).getAllByTestId('medley-results-segment')
    expect(lastSegments.map((segment) => segment.style.height)).toEqual(['15%', '10%'])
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
    expect(labels.map((label) => label.textContent)).toEqual(['9,000', '8,000'])
    // The first part is 45 % of the rise: 3150 ms; the second finishes with the bar: 5950 ms.
    expect(labels[0]).toHaveAttribute('data-reveal-ms', '3150')
    expect(labels[1]).toHaveAttribute('data-reveal-ms', '5950')
  })

  it('names the songs and offers another medley or leaving', () => {
    render(<MedleyResults />)
    expect(screen.getByTestId('medley-results-songs')).toHaveTextContent('1. Song A')
    expect(screen.getByTestId('medley-results-again')).toBeInTheDocument()
  })
})
