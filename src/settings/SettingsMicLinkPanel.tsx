import { GlassSlider } from '../design/primitives/GlassSlider'
import { SettingsPanel } from './SettingsGroup'
import { SettingsRow } from './SettingsRow'
import {
  MIC_LINK_HOLD_MAX_SECONDS,
  MIC_LINK_HOLD_MIN_SECONDS,
  MIC_LINK_HOLD_STEP_SECONDS,
  useAppPreferencesStore,
} from './appPreferencesStore'
import { useT } from '../i18n'

/**
 * How long a singer has to hold one note to link a microphone on the Player
 * Selection screen. Shorter is quicker but easier to trigger by accident (a
 * cough next to the wrong mic); longer is steadier but a long time to hold a
 * note. Three seconds is the default.
 */
export function SettingsMicLinkPanel() {
  const t = useT()
  const seconds = useAppPreferencesStore((state) => state.micLinkHoldSeconds)
  const setSeconds = useAppPreferencesStore((state) => state.setMicLinkHoldSeconds)
  const label = t('settings.micLink.hold.label')

  return (
    <SettingsPanel title={t('settings.micLink.title')} testId="settings-mic-link-panel">
      <SettingsRow label={label} description={t('settings.micLink.hold.description')}>
        <GlassSlider
          label={label}
          data-testid="settings-mic-link-hold"
          className="w-48"
          value={seconds}
          min={MIC_LINK_HOLD_MIN_SECONDS}
          max={MIC_LINK_HOLD_MAX_SECONDS}
          step={MIC_LINK_HOLD_STEP_SECONDS}
          valueText={t('settings.micLink.hold.value', { seconds: String(seconds) })}
          onChange={setSeconds}
        />
      </SettingsRow>
    </SettingsPanel>
  )
}
