import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { MedleySetupPanel } from '../MedleySetupPanel'
import { useMedleyStore } from '../medleyStore'
import type { LibrarySong } from '../../../library/types'

function song(index: number, language: string, isPlayable = true): LibrarySong {
  return {
    path: `/library/${index}`,
    artist: `Artist ${index}`,
    title: `Title ${index}`,
    language,
    durationMs: 1,
    thumbnailPath: null,
    mp3Path: null,
    videoPath: null,
    bpm: 1,
    gap: 0,
    hasVideo: false,
    hasCover: false,
    isDuet: false,
    isPlayable,
    addedAt: index,
  }
}

const SONGS = [
  ...Array.from({ length: 5 }, (_, index) => song(index, 'English')),
  song(10, 'German'),
  song(11, 'German'),
  song(12, 'German', false),
]

describe('MedleySetupPanel', () => {
  beforeEach(() => {
    useMedleyStore.setState({
      songs: SONGS,
      loaded: true,
      query: '',
      languages: [],
      seconds: 30,
      // The library is not read here: the songs above are the library.
      load: async () => {},
    })
  })

  it('counts the playable songs that match, above the filters', () => {
    render(<MedleySetupPanel />)
    expect(screen.getByTestId('medley-match-count')).toHaveTextContent('7 songs match')
  })

  it('has a button per language, all of them off to begin with', () => {
    render(<MedleySetupPanel />)
    const buttons = screen.getAllByTestId('medley-language')
    expect(buttons.map((button) => button.textContent)).toEqual(['English', 'German'])
    for (const button of buttons) expect(button).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByTestId('medley-language-all')).toHaveAttribute('aria-pressed', 'true')
  })

  it('lights a language up when it is chosen and narrows the count to it', () => {
    render(<MedleySetupPanel />)
    fireEvent.click(screen.getByRole('button', { name: 'English' }))
    expect(useMedleyStore.getState().languages).toEqual(['English'])
    expect(screen.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'German' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByTestId('medley-language-all')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByTestId('medley-match-count')).toHaveTextContent('5 songs match')
  })

  it('takes several languages at once, and switches one off again', () => {
    render(<MedleySetupPanel />)
    fireEvent.click(screen.getByRole('button', { name: 'English' }))
    fireEvent.click(screen.getByRole('button', { name: 'German' }))
    expect(useMedleyStore.getState().languages).toEqual(['English', 'German'])
    expect(screen.getByTestId('medley-match-count')).toHaveTextContent('7 songs match')

    fireEvent.click(screen.getByRole('button', { name: 'English' }))
    expect(useMedleyStore.getState().languages).toEqual(['German'])
    expect(screen.getByTestId('medley-match-count')).toHaveTextContent('2 songs match')
  })

  it('goes back to every language with the All button', () => {
    useMedleyStore.setState({ languages: ['German'] })
    render(<MedleySetupPanel />)
    fireEvent.click(screen.getByTestId('medley-language-all'))
    expect(useMedleyStore.getState().languages).toEqual([])
    expect(screen.getByTestId('medley-match-count')).toHaveTextContent('7 songs match')
  })

  it('narrows the count by the text filter', () => {
    render(<MedleySetupPanel />)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Title 10' } })
    expect(useMedleyStore.getState().query).toBe('Title 10')
    expect(screen.getByTestId('medley-match-count')).toHaveTextContent('1 song matches')
  })

  it('offers 20, 30 and 40 seconds on a slider, and says how many songs that is', () => {
    render(<MedleySetupPanel />)
    const slider = screen.getByTestId('medley-seconds')
    expect(slider).toHaveAttribute('type', 'range')
    expect(screen.getByTestId('medley-seconds-value')).toHaveTextContent('30 seconds')

    fireEvent.change(slider, { target: { value: '0' } })
    expect(useMedleyStore.getState().seconds).toBe(20)
    expect(screen.getByTestId('medley-seconds-value')).toHaveTextContent('20 seconds')
    expect(screen.getByText('9 random songs per medley')).toBeInTheDocument()

    fireEvent.change(slider, { target: { value: '2' } })
    expect(useMedleyStore.getState().seconds).toBe(40)
    expect(screen.getByText('4 random songs per medley')).toBeInTheDocument()
  })

  it('warns that songs will repeat only when there are fewer than the medley needs', () => {
    render(<MedleySetupPanel />)
    // 7 songs, a 30 s medley needs 6.
    expect(screen.getByTestId('medley-pool-hint')).toHaveTextContent('none of the 6 will repeat')
    fireEvent.change(screen.getByTestId('medley-seconds'), { target: { value: '0' } })
    expect(screen.getByTestId('medley-pool-hint')).toHaveTextContent('some will come up more than once')
  })

  it('drops a chosen language the library has no song in any more, so it is not left on unseen', () => {
    useMedleyStore.setState({ languages: ['French'] })
    render(<MedleySetupPanel />)
    expect(useMedleyStore.getState().languages).toEqual([])
    expect(screen.queryByRole('button', { name: 'French' })).toBeNull()
    expect(screen.getByTestId('medley-match-count')).toHaveTextContent('7 songs match')
  })

  it('keeps the languages that are still there when another has gone', () => {
    useMedleyStore.setState({ languages: ['German', 'French'] })
    render(<MedleySetupPanel />)
    expect(useMedleyStore.getState().languages).toEqual(['German'])
    expect(screen.getByTestId('medley-match-count')).toHaveTextContent('2 songs match')
  })

  it('says so when nothing matches', () => {
    useMedleyStore.setState({ query: 'qqqqqq' })
    render(<MedleySetupPanel />)
    expect(screen.getByTestId('medley-match-count')).toHaveTextContent('0 songs match')
    expect(screen.getByTestId('medley-pool-hint')).toHaveTextContent('nothing to sing')
  })
})
