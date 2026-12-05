import { afterEach, describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { SettingsMicLinkPanel } from '../SettingsMicLinkPanel'
import { useAppPreferencesStore } from '../appPreferencesStore'
import { t } from '../../i18n'

afterEach(() => {
  useAppPreferencesStore.setState({ micLinkHoldSeconds: 1.5, micLinkConfidence: 0.6 })
})

describe('SettingsMicLinkPanel', () => {
  describe('how long the note is held', () => {
    const name = () => t('settings.micLink.hold.label')

    it('is a slider from half a second to three, at a second and a half by default', () => {
      render(<SettingsMicLinkPanel />)

      const slider = screen.getByRole('slider', { name: name() })
      expect(slider).toHaveAttribute('min', '0.5')
      expect(slider).toHaveAttribute('max', '3')
      expect(slider).toHaveValue('1.5')
    })

    it('shows the value in seconds', () => {
      render(<SettingsMicLinkPanel />)
      expect(screen.getByTestId('settings-mic-link-panel')).toHaveTextContent('1.5 s')
    })

    it('stores what the slider is moved to', () => {
      render(<SettingsMicLinkPanel />)

      fireEvent.change(screen.getByRole('slider', { name: name() }), { target: { value: '2.5' } })

      expect(useAppPreferencesStore.getState().micLinkHoldSeconds).toBe(2.5)
      expect(screen.getByTestId('settings-mic-link-panel')).toHaveTextContent('2.5 s')
    })

    it('reflects a value that was stored earlier', () => {
      useAppPreferencesStore.setState({ micLinkHoldSeconds: 0.5 })
      render(<SettingsMicLinkPanel />)

      expect(screen.getByRole('slider', { name: name() })).toHaveValue('0.5')
    })
  })

  describe('how sure the detection has to be', () => {
    const name = () => t('settings.micLink.confidence.label')

    it('is a slider from 0.5 to 1 in steps of 0.05, at 0.6 by default', () => {
      render(<SettingsMicLinkPanel />)

      const slider = screen.getByRole('slider', { name: name() })
      expect(slider).toHaveAttribute('min', '0.5')
      expect(slider).toHaveAttribute('max', '1')
      expect(slider).toHaveAttribute('step', '0.05')
      expect(slider).toHaveValue('0.6')
    })

    it('sits under the note length, as the second setting of the panel', () => {
      render(<SettingsMicLinkPanel />)

      const sliders = screen.getAllByRole('slider')
      expect(sliders.map((slider) => slider.getAttribute('data-testid'))).toEqual(['settings-mic-link-hold', 'settings-mic-link-confidence'])
    })

    it('shows the value to two decimals', () => {
      render(<SettingsMicLinkPanel />)
      expect(screen.getByTestId('settings-mic-link-panel')).toHaveTextContent('0.60')
    })

    it('stores what the slider is moved to', () => {
      render(<SettingsMicLinkPanel />)

      fireEvent.change(screen.getByRole('slider', { name: name() }), { target: { value: '0.85' } })

      expect(useAppPreferencesStore.getState().micLinkConfidence).toBe(0.85)
      expect(screen.getByTestId('settings-mic-link-panel')).toHaveTextContent('0.85')
    })

    it('does not touch the note length', () => {
      render(<SettingsMicLinkPanel />)

      fireEvent.change(screen.getByRole('slider', { name: name() }), { target: { value: '0.95' } })

      expect(useAppPreferencesStore.getState().micLinkHoldSeconds).toBe(1.5)
    })

    it('reflects a value that was stored earlier', () => {
      useAppPreferencesStore.setState({ micLinkConfidence: 0.9 })
      render(<SettingsMicLinkPanel />)

      expect(screen.getByRole('slider', { name: name() })).toHaveValue('0.9')
    })
  })

  it('has every string it shows translated', () => {
    for (const key of [
      'settings.micLink.title',
      'settings.micLink.hold.label',
      'settings.micLink.hold.description',
      'settings.micLink.hold.value',
      'settings.micLink.confidence.label',
      'settings.micLink.confidence.description',
      'settings.micLink.confidence.value',
    ]) {
      expect(t(key, { seconds: '1.5', value: '0.60' })).not.toBe(key)
    }
  })
})
