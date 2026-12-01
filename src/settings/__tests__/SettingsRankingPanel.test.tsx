import { afterEach, describe, expect, it } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { SettingsRankingPanel } from '../SettingsRankingPanel'
import { useAppPreferencesStore } from '../appPreferencesStore'
import { t } from '../../i18n'

afterEach(() => {
  useAppPreferencesStore.setState({ rankingPlacement: 'topRight' })
})

describe('SettingsRankingPanel', () => {
  it('offers top right (selected by default) and bottom', () => {
    render(<SettingsRankingPanel />)

    const group = screen.getByRole('radiogroup', { name: t('settings.ranking.placement.label') })
    const options = Array.from(group.querySelectorAll('[role="radio"]'))
    expect(options.map((option) => option.textContent)).toEqual(['Top right', 'Bottom'])
    expect(screen.getByTestId('settings-ranking-topRight')).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByTestId('settings-ranking-bottom')).toHaveAttribute('aria-checked', 'false')
  })

  it('stores the choice and moves the selection to it', () => {
    render(<SettingsRankingPanel />)

    fireEvent.click(screen.getByTestId('settings-ranking-bottom'))

    expect(useAppPreferencesStore.getState().rankingPlacement).toBe('bottom')
    expect(screen.getByTestId('settings-ranking-bottom')).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByTestId('settings-ranking-topRight')).toHaveAttribute('aria-checked', 'false')
  })

  it('reflects a placement that was stored earlier', () => {
    useAppPreferencesStore.setState({ rankingPlacement: 'bottom' })
    render(<SettingsRankingPanel />)

    expect(screen.getByTestId('settings-ranking-bottom')).toHaveAttribute('aria-checked', 'true')
  })

  it('has every string it shows translated', () => {
    for (const key of [
      'settings.ranking.title',
      'settings.ranking.placement.label',
      'settings.ranking.placement.description',
      'settings.ranking.placement.topRight',
      'settings.ranking.placement.bottom',
    ]) {
      // A missing key would come back as the key itself.
      expect(t(key)).not.toBe(key)
    }
  })
})
