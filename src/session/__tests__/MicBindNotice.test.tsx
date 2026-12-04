import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MicBindNotice } from '../MicBindNotice'

describe('MicBindNotice', () => {
  it('shows nothing when there is nothing to say', () => {
    render(<MicBindNotice notice={null} />)
    expect(screen.queryByTestId('mic-bind-notice')).not.toBeInTheDocument()
  })

  it('says which player now uses which microphone', () => {
    render(<MicBindNotice notice={{ id: 1, kind: 'linked', playerNumber: 2, micName: 'Blue Yeti', lostPlayers: [] }} />)

    expect(screen.getByTestId('mic-bind-notice')).toHaveTextContent('Player 2 now uses Blue Yeti')
  })

  it('says who lost their microphone to it', () => {
    render(<MicBindNotice notice={{ id: 1, kind: 'linked', playerNumber: 2, micName: 'Blue Yeti', lostPlayers: [1, 3] }} />)

    expect(screen.getByTestId('mic-bind-notice')).toHaveTextContent('Link a new microphone for Player 1, Player 3.')
  })

  it('adds nothing about lost microphones when nobody lost one', () => {
    render(<MicBindNotice notice={{ id: 1, kind: 'linked', playerNumber: 2, micName: 'Blue Yeti', lostPlayers: [] }} />)

    expect(screen.getByTestId('mic-bind-notice')).not.toHaveTextContent(/link a new microphone/i)
  })

  it('says when no steady note was heard, and what to do', () => {
    render(<MicBindNotice notice={{ id: 1, kind: 'none', playerNumber: 2, holdSeconds: 3 }} />)

    expect(screen.getByTestId('mic-bind-notice')).toHaveTextContent('No steady note heard')
    expect(screen.getByTestId('mic-bind-notice')).toHaveTextContent(/hold one steady note for 3 s/i)
  })

  it('says how long to hold the note according to Settings', () => {
    render(<MicBindNotice notice={{ id: 1, kind: 'none', playerNumber: 2, holdSeconds: 4.5 }} />)

    expect(screen.getByTestId('mic-bind-notice')).toHaveTextContent(/hold one steady note for 4\.5 s/i)
  })

  it('is announced politely and takes no input, so it never gets in the way of a microphone in the other hand', () => {
    render(<MicBindNotice notice={{ id: 1, kind: 'none', playerNumber: 2, holdSeconds: 3 }} />)

    expect(screen.getByRole('status')).toBeInTheDocument()
    expect(screen.getByTestId('mic-bind-notice-layer').className).toContain('pointer-events-none')
  })

  it('sits in the middle of the screen', () => {
    render(<MicBindNotice notice={null} />)

    const layer = screen.getByTestId('mic-bind-notice-layer').className
    expect(layer).toContain('fixed')
    expect(layer).toContain('items-center')
    expect(layer).toContain('justify-center')
  })
})
