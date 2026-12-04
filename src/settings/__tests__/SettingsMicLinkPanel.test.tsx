import { afterEach, describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { SettingsMicLinkPanel } from '../SettingsMicLinkPanel'
import { useAppPreferencesStore } from '../appPreferencesStore'
import { t } from '../../i18n'

afterEach(() => {
  useAppPreferencesStore.setState({ micLinkHoldSeconds: 3 })
})

describe('SettingsMicLinkPanel', () => {
  it('offers a slider for how long the note is held, from one to five seconds, at three by default', () => {
    render(<SettingsMicLinkPanel />)

    const slider = screen.getByRole('slider', { name: t('settings.micLink.hold.label') })
    expect(slider).toHaveAttribute('min', '1')
    expect(slider).toHaveAttribute('max', '5')
    expect(slider).toHaveValue('3')
  })

  it('shows the value in seconds', () => {
    render(<SettingsMicLinkPanel />)
    expect(screen.getByTestId('settings-mic-link-panel')).toHaveTextContent('3 s')
  })

  it('stores what the slider is moved to', () => {
    render(<SettingsMicLinkPanel />)

    fireEvent.change(screen.getByRole('slider', { name: t('settings.micLink.hold.label') }), { target: { value: '4.5' } })

    expect(useAppPreferencesStore.getState().micLinkHoldSeconds).toBe(4.5)
    expect(screen.getByTestId('settings-mic-link-panel')).toHaveTextContent('4.5 s')
  })

  it('reflects a value that was stored earlier', () => {
    useAppPreferencesStore.setState({ micLinkHoldSeconds: 1.5 })
    render(<SettingsMicLinkPanel />)

    expect(screen.getByRole('slider', { name: t('settings.micLink.hold.label') })).toHaveValue('1.5')
  })

  it('has every string it shows translated', () => {
    for (const key of ['settings.micLink.title', 'settings.micLink.hold.label', 'settings.micLink.hold.description', 'settings.micLink.hold.value']) {
      expect(t(key, { seconds: '3' })).not.toBe(key)
    }
  })
})
