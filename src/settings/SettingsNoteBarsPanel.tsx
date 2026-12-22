import { HIT_GAP_MAX_MS, HIT_GAP_MIN_MS } from '../game/lane/hitSegments'
import { GlassSlider } from '../design/primitives/GlassSlider'
import { GlassToggle } from '../design/primitives/GlassToggle'
import { useT } from '../i18n'
import { useAppPreferencesStore } from './appPreferencesStore'
import { SettingsPanel } from './SettingsGroup'
import { SettingsRow } from './SettingsRow'

/** Whether the note bars are filled where the note was hit, whether that shows while singing too, and which gaps are filled in. */
export function SettingsNoteBarsPanel() {
  const t = useT()
  const segments = useAppPreferencesStore((state) => state.noteHitSegments)
  const setSegments = useAppPreferencesStore((state) => state.setNoteHitSegments)
  const live = useAppPreferencesStore((state) => state.noteHitSegmentsLive)
  const setLive = useAppPreferencesStore((state) => state.setNoteHitSegmentsLive)
  const gapMs = useAppPreferencesStore((state) => state.noteHitGapMs)
  const setGapMs = useAppPreferencesStore((state) => state.setNoteHitGapMs)
  const gapLabel = t('settings.noteBars.gap.label')

  return (
    <SettingsPanel title={t('settings.noteBars.title')} testId="settings-note-bars-panel">
      <SettingsRow label={t('settings.noteBars.hits.label')} description={t('settings.noteBars.hits.description')}>
        <GlassToggle
          label={t('settings.noteBars.hits.label')}
          data-testid="settings-note-bars-hits-toggle"
          checked={segments}
          onChange={setSegments}
        />
      </SettingsRow>
      {segments && (
        <SettingsRow label={t('settings.noteBars.live.label')} description={t('settings.noteBars.live.description')}>
          <GlassToggle
            label={t('settings.noteBars.live.label')}
            data-testid="settings-note-bars-live-toggle"
            checked={live}
            onChange={setLive}
          />
        </SettingsRow>
      )}
      {segments && (
        <SettingsRow label={gapLabel} description={t('settings.noteBars.gap.description')}>
          <GlassSlider
            label={gapLabel}
            data-testid="settings-note-bars-gap"
            className="w-48"
            value={gapMs}
            min={HIT_GAP_MIN_MS}
            max={HIT_GAP_MAX_MS}
            step={5}
            valueText={`${gapMs}ms`}
            onChange={setGapMs}
          />
        </SettingsRow>
      )}
    </SettingsPanel>
  )
}
