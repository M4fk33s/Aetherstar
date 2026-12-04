import { act, render, screen, fireEvent } from '@testing-library/react'
import { afterEach, describe, it, expect, vi } from 'vitest'
import { SelectablePlayerBadge, micRowHeightFor } from '../SelectablePlayerBadge'
import { MIC_RIM_COLORS } from '../../design/tokens'
import { BORDER_RADIUS_PERCENT } from '../../players/PlayerBadge'
import { usePitchStore } from '../../audio/pitchStore'
import type { DeviceCaptureState } from '../../audio/types'
import { maxRingExtraFor } from '../micRing'

function renderBadge(props: Partial<React.ComponentProps<typeof SelectablePlayerBadge>> = {}) {
  return render(
    <SelectablePlayerBadge name="Alex" avatarUrl="" micNumber={null} size={190} onClick={() => {}} {...props} />,
  )
}

describe('SelectablePlayerBadge', () => {
  it('renders the roster avatar', () => {
    renderBadge()
    expect(screen.getByTestId('player-badge')).toBeInTheDocument()
  })

  it('names the player in text rather than leaving initials to do the work', () => {
    renderBadge()
    expect(screen.getByText('Alex')).toBeInTheDocument()
  })

  it('is unselected when it holds no mic', () => {
    renderBadge()
    expect(screen.getByTestId('selectable-player-badge')).toHaveAttribute('data-selected', 'false')
  })

  it('is selected when it holds a mic', () => {
    renderBadge({ micNumber: 3 })
    expect(screen.getByTestId('selectable-player-badge')).toHaveAttribute('data-selected', 'true')
  })

  // data-selected is a test hook; assistive technology needs the pressed state.
  it('exposes the selection to assistive technology as a pressed toggle', () => {
    renderBadge({ micNumber: 1 })
    expect(screen.getByRole('button', { pressed: true })).toBeInTheDocument()
  })

  it('exposes the unpressed state too, so the control reads as a toggle even when off', () => {
    renderBadge()
    expect(screen.getByRole('button', { pressed: false })).toBeInTheDocument()
  })

  it('fires onClick when clicked', () => {
    const onClick = vi.fn()
    renderBadge({ onClick })
    fireEvent.click(screen.getByTestId('selectable-player-badge'))
    expect(onClick).toHaveBeenCalled()
  })
})

/**
 * The mic number is the identifier; the rim colour only reinforces it.
 */
describe('SelectablePlayerBadge mic identity', () => {
  it('names the mic in readable text, not colour alone', () => {
    renderBadge({ micNumber: 3 })

    expect(screen.getByTestId('mic-number-badge')).toHaveTextContent(/^player 3\s*\u{1F3A4}$/iu)
  })

  it('reads the mic number out as part of the accessible name', () => {
    renderBadge({ micNumber: 3 })

    expect(screen.getByRole('button', { name: /alex.*player 3/i })).toBeInTheDocument()
  })

  it('shows no mic badge until the player is picked', () => {
    renderBadge()

    expect(screen.queryByTestId('mic-number-badge')).not.toBeInTheDocument()
  })

  it('takes the rim colour from the mic slot', () => {
    renderBadge({ micNumber: 2 })

    expect(screen.getByTestId('badge-rim')).toHaveStyle({ borderColor: MIC_RIM_COLORS[1] })
  })

  it('draws no rim colour at all when the player holds no mic, so no profile owns a colour', () => {
    renderBadge()

    expect(screen.getByTestId('badge-rim').style.borderColor).toBe('transparent')
  })

  // The mic number is what the numbered input on the mixer says; wrapping past
  // eight would be a lie, and the caller caps selection long before here.
  it('reuses the palette by slot index, so mic 1 is always the same colour', () => {
    const { unmount } = renderBadge({ micNumber: 1, name: 'Alex' })
    const first = screen.getByTestId('badge-rim').style.borderColor
    unmount()

    renderBadge({ micNumber: 1, name: 'Bea' })
    expect(screen.getByTestId('badge-rim').style.borderColor).toBe(first)
  })
})

/**
 * The overlap regression. `scale` is a transform: it paints outside the box and
 * reserves no layout space, so if the button's own footprint changed with
 * selection *as well*, the grid would reflow under the pointer. The footprint
 * is fixed; the growth is transform-only and lives in the gutter.
 */
describe('SelectablePlayerBadge footprint stability', () => {
  it('occupies exactly the size it was given, selected or not', () => {
    const { unmount } = renderBadge({ size: 190 })
    const unselected = screen.getByTestId('selectable-player-badge').style.width
    unmount()

    renderBadge({ size: 190, micNumber: 1 })
    expect(screen.getByTestId('selectable-player-badge').style.width).toBe(unselected)
    expect(unselected).toBe('190px')
  })

  it('reserves the mic badge row even when empty, so picking someone shifts nothing', () => {
    const { unmount } = renderBadge()
    const unselected = screen.getByTestId('mic-badge-row').style.minHeight
    unmount()

    renderBadge({ micNumber: 1 })
    expect(screen.getByTestId('mic-badge-row').style.minHeight).toBe(unselected)
    expect(unselected).not.toBe('')
  })

  // Drawn inside the badge's own box: an outset ring would sit in the focus
  // outline's band (and mic 1's rim is the same cyan as the focus ring).
  it('draws the rim inside its own box so nothing sits in the focus outline band', () => {
    renderBadge({ micNumber: 1, size: 190 })

    const rim = screen.getByTestId('badge-rim')
    expect(rim.style.boxShadow).toBe('')
    expect(rim.style.outline).toBe('')
    expect(Number.parseInt(rim.style.borderWidth, 10)).toBeGreaterThan(0)
  })

  // The rim's corners follow the avatar's corners at a constant distance, so the
  // coloured band is equally wide along the sides and around the corners.
  it('rounds the rim concentrically with the avatar inside it', () => {
    renderBadge({ micNumber: 1, size: 190 })

    const rim = screen.getByTestId('badge-rim')
    const avatar = screen.getByTestId('player-badge')
    const rimRadius = Number.parseFloat(rim.style.borderRadius)
    const avatarSize = Number.parseFloat(avatar.style.width)
    const avatarRadius = (avatarSize * BORDER_RADIUS_PERCENT) / 100
    const gap = (190 - avatarSize) / 2

    expect(rim.style.borderRadius).toMatch(/px$/)
    expect(rimRadius).toBeCloseTo(avatarRadius + gap, 5)
  })

  it('never clips: no ancestor of the avatar hides overflow', () => {
    renderBadge({ micNumber: 1 })

    expect(screen.getByTestId('selectable-player-badge').style.overflow).not.toBe('hidden')
    expect(screen.getByTestId('badge-rim').style.overflow).not.toBe('hidden')
  })
})

describe('SelectablePlayerBadge when every mic is taken', () => {
  it('says it cannot be picked instead of just ignoring the press', () => {
    renderBadge({ disabled: true })

    expect(screen.getByTestId('selectable-player-badge')).toHaveAttribute('aria-disabled', 'true')
  })

  it('stays reachable by the couch focus system rather than dropping out of the focus order', () => {
    renderBadge({ disabled: true })

    expect(screen.getByTestId('selectable-player-badge')).not.toBeDisabled()
  })

  it('does not fire onClick', () => {
    const onClick = vi.fn()
    renderBadge({ disabled: true, onClick })

    fireEvent.click(screen.getByTestId('selectable-player-badge'))

    expect(onClick).not.toHaveBeenCalled()
  })
})

/**
 * The rim thickens with the picked player's microphone, so a singer can see
 * their mic is live before the song starts. Which mic is the one the badge was
 * given -- the level of any other input must not move it.
 */
describe('SelectablePlayerBadge mic level rim', () => {
  function capture(level: number): DeviceCaptureState {
    return { latest: null, samples: [], latencyMs: null, level, levelAt: Date.now() }
  }

  function setCaptures(captures: Record<string, DeviceCaptureState>) {
    act(() => {
      usePitchStore.setState({ activeCaptures: captures })
    })
  }

  function extraPx(): number {
    return Number(screen.getByTestId('mic-level-ring').getAttribute('data-extra-px'))
  }

  afterEach(() => {
    act(() => {
      usePitchStore.setState({ activeCaptures: {} })
    })
  })

  it('has no level ring on a player nobody has picked', () => {
    renderBadge({ micNumber: null, micDeviceId: 'mic-a' })
    expect(screen.queryByTestId('mic-level-ring')).not.toBeInTheDocument()
  })

  it('has one on a picked player, resting at nothing extra while their mic is silent', () => {
    renderBadge({ micNumber: 2, micDeviceId: 'mic-a' })
    expect(screen.getByTestId('mic-level-ring')).toBeInTheDocument()
    expect(extraPx()).toBe(0)
  })

  it('thickens as the picked player\'s mic gets louder', () => {
    renderBadge({ micNumber: 2, micDeviceId: 'mic-a' })

    setCaptures({ 'mic-a': capture(0.03) })
    const quiet = extraPx()
    setCaptures({ 'mic-a': capture(0.3) })
    const loud = extraPx()

    expect(quiet).toBeGreaterThan(0)
    expect(loud).toBeGreaterThan(quiet)
  })

  it('never thickens past its allowance, however hot the input', () => {
    renderBadge({ micNumber: 2, micDeviceId: 'mic-a', size: 190 })
    setCaptures({ 'mic-a': capture(1) })
    expect(extraPx()).toBe(maxRingExtraFor(190))
  })

  it('follows the right channel of the right device, and ignores every other input', () => {
    renderBadge({ micNumber: 2, micDeviceId: 'mic-a', micChannelIndex: 1 })

    // Another device, and channel 0 of this one: not this singer's mic.
    setCaptures({ 'mic-b': capture(0.5), 'mic-a': capture(0.5) })
    expect(extraPx()).toBe(0)

    setCaptures({ 'mic-a#1': capture(0.5) })
    expect(extraPx()).toBeGreaterThan(0)
  })

  it('stays at rest for a mic with no input configured', () => {
    renderBadge({ micNumber: 2, micDeviceId: null })
    setCaptures({ 'mic-a': capture(0.5) })
    expect(extraPx()).toBe(0)
  })

  it('draws as an inset band as thick as the level says, so it reads as the rim itself growing inwards', () => {
    renderBadge({ micNumber: 1, micDeviceId: 'mic-a' })
    setCaptures({ 'mic-a': capture(0.3) })
    const band = screen.getByTestId('mic-level-ring').style.boxShadow
    expect(band).toContain('inset')
    expect(band).toContain(`${extraPx()}px`)
  })

  it('does not change the badge\'s footprint when it thickens: it is an overlay, not a border', () => {
    renderBadge({ micNumber: 2, micDeviceId: 'mic-a', size: 190 })
    const before = screen.getByTestId('badge-rim').style.borderWidth
    setCaptures({ 'mic-a': capture(0.5) })
    expect(screen.getByTestId('badge-rim').style.borderWidth).toBe(before)
    expect(screen.getByTestId('selectable-player-badge').style.width).toBe('190px')
  })
})

/**
 * The label above a picked player is a button: press it and sing, and the app
 * links the microphone you sing into to this player (useMicBinding).
 */
describe('SelectablePlayerBadge mic linking', () => {
  it('says "Player N" followed by a microphone, as a button, once picked', () => {
    renderBadge({ micNumber: 2, onBindMic: () => {} })

    const button = screen.getByRole('button', { name: /link a microphone to player 2/i })
    expect(button).toHaveTextContent(/^Player 2\s*\u{1F3A4}$/u)
    expect(button).toBe(screen.getByTestId('mic-number-badge'))
  })

  it('is plain text, not a button, when nothing is listening for presses', () => {
    renderBadge({ micNumber: 2 })

    expect(screen.getByTestId('mic-number-badge').tagName).not.toBe('BUTTON')
    expect(screen.queryByRole('button', { name: /link a microphone/i })).not.toBeInTheDocument()
  })

  it('has no button on a player nobody has picked', () => {
    renderBadge({ micNumber: null, onBindMic: () => {} })

    expect(screen.queryByRole('button', { name: /link a microphone/i })).not.toBeInTheDocument()
  })

  it('links the mic when pressed, without also toggling the player', () => {
    const onBindMic = vi.fn()
    const onClick = vi.fn()
    renderBadge({ micNumber: 2, onBindMic, onClick })

    fireEvent.click(screen.getByRole('button', { name: /link a microphone to player 2/i }))

    expect(onBindMic).toHaveBeenCalledTimes(1)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('does not nest one button in another: the card and the mic button are siblings', () => {
    renderBadge({ micNumber: 2, onBindMic: () => {} })

    const card = screen.getByTestId('selectable-player-badge')
    expect(card.querySelector('button')).toBeNull()
    expect(card.closest('button')).toBe(card)
  })

  it('shows the time left to sing while it listens, and reads out what to do', () => {
    renderBadge({ micNumber: 2, onBindMic: () => {}, bindListening: true, bindSecondsLeft: 7 })

    const button = screen.getByTestId('mic-number-badge')
    expect(button).toHaveTextContent('Sing\u2026 7')
    expect(button).toHaveAttribute('data-listening', 'true')
    expect(button).toHaveAttribute('aria-busy', 'true')
    expect(button).toHaveAccessibleName(/sing a steady note/i)
  })

  it('says it is listening before the inputs have opened, when there is no countdown yet', () => {
    renderBadge({ micNumber: 2, onBindMic: () => {}, bindListening: true, bindSecondsLeft: null })

    expect(screen.getByTestId('mic-number-badge')).toHaveTextContent('Listening\u2026')
  })

  it('is hollow when the mic has no input, so "no microphone" is visible', () => {
    renderBadge({ micNumber: 2, onBindMic: () => {}, micBound: false })

    const button = screen.getByTestId('mic-number-badge')
    expect(button).toHaveAttribute('data-bound', 'false')
    expect(button.style.background).toBe('transparent')
    expect(button.style.border).toContain('dashed')
  })

  it('is filled when the mic has an input', () => {
    renderBadge({ micNumber: 2, onBindMic: () => {}, micBound: true })

    const button = screen.getByTestId('mic-number-badge')
    expect(button).toHaveAttribute('data-bound', 'true')
    expect(button.style.background).not.toBe('transparent')
  })

  it('is a comfortable press target: as wide as the avatar and at least 34px tall', () => {
    renderBadge({ micNumber: 2, onBindMic: () => {}, size: 190 })

    const button = screen.getByTestId('mic-number-badge')
    expect(button.style.width).toBe('100%')
    expect(Number.parseFloat(button.style.minHeight)).toBeGreaterThanOrEqual(34)
  })

  it('keeps the badge\'s footprint when picked: the row above the avatar is reserved either way', () => {
    const { rerender } = renderBadge({ micNumber: null, size: 190 })
    const rowBefore = screen.getByTestId('mic-badge-row').style.minHeight
    const cellBefore = screen.getByTestId('selectable-player-cell').style.width

    rerender(<SelectablePlayerBadge name="Alex" avatarUrl="" micNumber={2} size={190} onClick={() => {}} onBindMic={() => {}} />)

    expect(screen.getByTestId('mic-badge-row').style.minHeight).toBe(rowBefore)
    expect(screen.getByTestId('selectable-player-cell').style.width).toBe(cellBefore)
    expect(cellBefore).toBe('190px')
  })

  it('grows its row with the badge, never below the label it replaced', () => {
    expect(micRowHeightFor(96)).toBeGreaterThanOrEqual(34)
    expect(micRowHeightFor(380)).toBeGreaterThan(micRowHeightFor(190))
  })

  /**
   * Reported from a real party: the text "return (" showed above a player's name.
   * It was a stray line of code left in the markup, which React draws as text.
   * Whatever the badge shows must be exactly its label, its initials and the
   * name -- nothing else.
   */
  it('shows nothing but the label, the initials and the name', () => {
    renderBadge({ micNumber: 2, onBindMic: () => {} })

    expect(screen.getByTestId('selectable-player-cell').textContent).toBe('Player 2 \u{1F3A4}ALAlex')
  })

  it('shows nothing but the initials and the name when nobody has picked the player', () => {
    renderBadge({ micNumber: null, onBindMic: () => {} })

    expect(screen.getByTestId('selectable-player-cell').textContent).toBe('ALAlex')
  })

  it('shows nothing stray beside the plain label either', () => {
    renderBadge({ micNumber: 2 })

    expect(screen.getByTestId('selectable-player-cell').textContent).toBe('Player 2 \u{1F3A4}ALAlex')
  })
})
