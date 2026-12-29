import { GlassSlider } from '../design/primitives/GlassSlider'
import { GlassToggle } from '../design/primitives/GlassToggle'
import { SettingsPanel } from './SettingsGroup'
import { SettingsRow } from './SettingsRow'
import {
  MIC_LINK_CONFIDENCE_MAX,
  MIC_LINK_CONFIDENCE_MIN,
  MIC_LINK_CONFIDENCE_STEP,
  MIC_LINK_HOLD_MAX_SECONDS,
  MIC_LINK_HOLD_MIN_SECONDS,
  MIC_LINK_HOLD_STEP_SECONDS,
  useAppPreferencesStore,
} from './appPreferencesStore'
import { useT } from '../i18n'

/**
 * Linking a microphone by sound on the Player Selection screen, in two knobs.
 *
 * - How long the note is held. Shorter is quicker but easier to trigger by
 *   accident (a cough next to the wrong mic); longer is steadier.
 * - How sure the pitch detector has to be of each frame for it to count.
 *   Lower forgives a breathy or quiet voice; higher insists on a clean note,
 *   and above about 0.85 starts to reject ordinary singing. Exposed so the best
 *   value for a given room and microphones can be found by trying.
 */
export function SettingsMicLinkPanel() {
  const t = useT()
  const seconds = useAppPreferencesStore((state) => state.micLinkHoldSeconds)
  const setSeconds = useAppPreferencesStore((state) => state.setMicLinkHoldSeconds)
  const confidence = useAppPreferencesStore((state) => state.micLinkConfidence)
  const setConfidence = useAppPreferencesStore((state) => state.setMicLinkConfidence)
  const tapToIdentify = useAppPreferencesStore((state) => state.micTapToIdentify)
  const setTapToIdentify = useAppPreferencesStore((state) => state.setMicTapToIdentify)
  const tapLabel = t('settings.micLink.tap.label')
  const holdLabel = t('settings.micLink.hold.label')
  const confidenceLabel = t('settings.micLink.confidence.label')

  return (
    <SettingsPanel title={t('settings.micLink.title')} testId="settings-mic-link-panel">
      <SettingsRow label={tapLabel} description={t('settings.micLink.tap.description')}>
        <GlassToggle label={tapLabel} data-testid="settings-mic-link-tap" checked={tapToIdentify} onChange={setTapToIdentify} />
      </SettingsRow>
      {/* A held note's knobs: tap to identify uses neither. */}
      {!tapToIdentify && (
        <>
          <SettingsRow label={holdLabel} description={t('settings.micLink.hold.description')}>
            <GlassSlider
              label={holdLabel}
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
          <SettingsRow label={confidenceLabel} description={t('settings.micLink.confidence.description')}>
            <GlassSlider
              label={confidenceLabel}
              data-testid="settings-mic-link-confidence"
              className="w-48"
              value={confidence}
              min={MIC_LINK_CONFIDENCE_MIN}
              max={MIC_LINK_CONFIDENCE_MAX}
              step={MIC_LINK_CONFIDENCE_STEP}
              valueText={t('settings.micLink.confidence.value', { value: confidence.toFixed(2) })}
              onChange={setConfidence}
            />
          </SettingsRow>
        </>
      )}
    </SettingsPanel>
  )
}
