import { GlassButton } from '../design/primitives/GlassButton'
import { GlassSlider } from '../design/primitives/GlassSlider'
import { SettingsPanel } from './SettingsGroup'
import { SettingsRow } from './SettingsRow'
import { RANKING_PLACEMENTS, useAppPreferencesStore } from './appPreferencesStore'
import { ROW_BUTTON_CLASS } from './settingsStyles'
import type { RankingPlacement } from './types'
import { useT } from '../i18n'

const PLACEMENT_LABEL_KEYS: Record<RankingPlacement, string> = {
  topRight: 'settings.ranking.placement.topRight',
  bottom: 'settings.ranking.placement.bottom',
}

/**
 * Where the live ranking shows while singing: down the right edge (the
 * default), or along the bottom with the lanes stretched across the width the
 * column used to take. Plain buttons rather than a dropdown, as in the menu
 * music row, so the sofa's spatial focus can reach both choices.
 */
export function SettingsRankingPanel() {
  const t = useT()
  const placement = useAppPreferencesStore((state) => state.rankingPlacement)
  const setPlacement = useAppPreferencesStore((state) => state.setRankingPlacement)
  const label = t('settings.ranking.placement.label')
  const growth = useAppPreferencesStore((state) => state.rankCardGrowth)
  const setGrowth = useAppPreferencesStore((state) => state.setRankCardGrowth)
  const growthLabel = t('settings.ranking.growth.label')

  return (
    <SettingsPanel title={t('settings.ranking.title')} testId="settings-ranking-panel">
      <SettingsRow label={label} description={t('settings.ranking.placement.description')}>
        <div role="radiogroup" aria-label={label} className="flex shrink-0 flex-wrap justify-end gap-2" data-testid="settings-ranking-placement">
          {RANKING_PLACEMENTS.map((option) => {
            const selected = option === placement
            return (
              <GlassButton
                key={option}
                type="button"
                role="radio"
                aria-checked={selected}
                variant={selected ? 'primary' : 'solid'}
                className={ROW_BUTTON_CLASS}
                data-testid={`settings-ranking-${option}`}
                onClick={() => setPlacement(option)}
              >
                {t(PLACEMENT_LABEL_KEYS[option])}
              </GlassButton>
            )
          })}
        </div>
      </SettingsRow>
      <SettingsRow label={growthLabel} description={t('settings.ranking.growth.description')}>
        <GlassSlider
          label={growthLabel}
          data-testid="settings-ranking-growth"
          className="w-48"
          value={growth}
          min={0}
          max={1}
          step={0.05}
          valueText={t('common.percent', { value: Math.round(growth * 100) })}
          onChange={setGrowth}
        />
      </SettingsRow>
    </SettingsPanel>
  )
}
