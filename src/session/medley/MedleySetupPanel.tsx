// The medley's filters, on the left of the "Who's singing?" screen: how many
// songs match, a text filter, the languages (any number, each its own button),
// and how long each song is sung.
import { useEffect, useMemo, type CSSProperties } from 'react'
import { SearchBar } from '../../library/SearchBar'
import { useT } from '../../i18n'
import { du } from '../../scenes/designUnits'
import { useSfx } from '../../audio/useSfx'
import { distinctLanguages } from '../songSelect/filters'
import { CARD_STYLE, SESSION_COLORS, TEXT, colorChipStyle, displayType, neutralChipStyle } from '../sessionTheme'
import { MEDLEY_SECONDS_OPTIONS, medleySongCount, type MedleySeconds } from './medleyPlan'
import { MEDLEY_SETUP_WIDTH_UNITS } from './medleyLayout'
import { filterMedleyPool, languagesInLibrary, useMedleyStore } from './medleyStore'

const LANGUAGE_ON = 'oklch(0.78 0.19 195)'

function languageChipStyle(on: boolean): CSSProperties {
  return {
    ...(on ? colorChipStyle(LANGUAGE_ON) : neutralChipStyle()),
    fontSize: `max(0.9375rem, ${du(18)})`,
    padding: `${du(9)} ${du(20)}`,
    cursor: 'pointer',
    // Lit buttons glow, so what is on can be told from what is off at a glance.
    boxShadow: on ? `0 0 ${du(18)} ${LANGUAGE_ON}` : 'none',
    transition: 'background 0.15s, box-shadow 0.15s, color 0.15s',
  }
}

const LABEL_STYLE = { fontSize: `max(0.8125rem, ${du(15)})`, fontWeight: 700, color: TEXT.secondary } as const

export function MedleySetupPanel() {
  const t = useT()
  const playSfx = useSfx((state) => state.play)
  const songs = useMedleyStore((state) => state.songs)
  const loaded = useMedleyStore((state) => state.loaded)
  const query = useMedleyStore((state) => state.query)
  const chosenLanguages = useMedleyStore((state) => state.languages)
  const seconds = useMedleyStore((state) => state.seconds)
  const load = useMedleyStore((state) => state.load)
  const setQuery = useMedleyStore((state) => state.setQuery)
  const toggleLanguage = useMedleyStore((state) => state.toggleLanguage)
  const clearLanguages = useMedleyStore((state) => state.clearLanguages)
  const setSeconds = useMedleyStore((state) => state.setSeconds)

  // Read when the screen opens, so a library scanned since the last medley is in it.
  useEffect(() => {
    void load()
  }, [load])

  // A chosen language the library has no song in (any more) is dropped from the choice: it
  // has no button here to switch it off, so it would otherwise stay on, unseen.
  useEffect(() => {
    if (!loaded) return
    const stillThere = languagesInLibrary(songs, chosenLanguages)
    if (stillThere.length !== chosenLanguages.length) useMedleyStore.setState({ languages: stillThere })
  }, [loaded, songs, chosenLanguages])

  const pool = useMemo(() => filterMedleyPool(songs, query, chosenLanguages), [songs, query, chosenLanguages])
  const languages = useMemo(() => distinctLanguages(songs.filter((song) => song.isPlayable)), [songs])
  const needed = medleySongCount(seconds)
  const sliderIndex = MEDLEY_SECONDS_OPTIONS.indexOf(seconds)

  return (
    <aside
      data-testid="medley-setup"
      className="flex shrink-0 flex-col overflow-y-auto"
      style={{ ...CARD_STYLE, width: du(MEDLEY_SETUP_WIDTH_UNITS), padding: du(24), gap: du(20) }}
    >
      <div className="flex flex-col" style={{ gap: du(6) }}>
        <h2 style={displayType(30)}>{t('medley.setup.title')}</h2>
        {/* Above the filters: what they leave to draw from. */}
        <p data-testid="medley-match-count" style={{ fontSize: `max(1rem, ${du(22)})`, fontWeight: 800 }}>
          {loaded ? t('medley.setup.matching', { count: pool.length }) : t('medley.setup.loading')}
        </p>
        {loaded && (
          <p
            data-testid="medley-pool-hint"
            style={{ fontSize: `max(0.8125rem, ${du(15)})`, color: pool.length < needed ? SESSION_COLORS.gold : TEXT.secondary }}
          >
            {pool.length === 0
              ? t('medley.setup.none')
              : pool.length < needed
                ? t('medley.setup.repeats', { needed })
                : t('medley.setup.enough', { needed })}
          </p>
        )}
      </div>

      <div className="flex flex-col" style={{ gap: du(10) }}>
        <span style={LABEL_STYLE}>{t('medley.setup.search')}</span>
        <SearchBar onQueryChange={setQuery} resultCount={pool.length} />
      </div>

      {languages.length > 1 && (
        <div className="flex flex-col" style={{ gap: du(10) }}>
          <span style={LABEL_STYLE}>{t('medley.setup.language')}</span>
          {/* One button per language, lit while it is on; none on means every language. */}
          <div className="flex flex-wrap" data-testid="medley-languages" style={{ gap: du(8) }}>
            <button
              type="button"
              data-testid="medley-language-all"
              aria-pressed={chosenLanguages.length === 0}
              onClick={() => {
                playSfx('click')
                clearLanguages()
              }}
              style={languageChipStyle(chosenLanguages.length === 0)}
            >
              {t('medley.setup.languageAll')}
            </button>
            {languages.map((language) => {
              const on = chosenLanguages.includes(language)
              return (
                <button
                  key={language}
                  type="button"
                  data-testid="medley-language"
                  data-language={language}
                  aria-pressed={on}
                  onClick={() => {
                    playSfx('click')
                    toggleLanguage(language)
                  }}
                  style={languageChipStyle(on)}
                >
                  {language}
                </button>
              )
            })}
          </div>
        </div>
      )}

      <div className="flex flex-col" style={{ gap: du(10) }}>
        <div className="flex items-baseline justify-between">
          <label htmlFor="medley-seconds" style={LABEL_STYLE}>
            {t('medley.setup.seconds')}
          </label>
          <span data-testid="medley-seconds-value" style={{ fontSize: `max(1rem, ${du(20)})`, fontWeight: 800 }}>
            {t('medley.setup.secondsValue', { seconds })}
          </span>
        </div>
        <input
          id="medley-seconds"
          data-testid="medley-seconds"
          type="range"
          min={0}
          max={MEDLEY_SECONDS_OPTIONS.length - 1}
          step={1}
          value={sliderIndex}
          aria-valuetext={t('medley.setup.secondsValue', { seconds })}
          onChange={(event) => {
            const next = MEDLEY_SECONDS_OPTIONS[Number(event.target.value)] as MedleySeconds | undefined
            if (next !== undefined && next !== seconds) {
              playSfx('click')
              setSeconds(next)
            }
          }}
          style={{ width: '100%', accentColor: 'oklch(0.78 0.19 195)' }}
        />
        <div className="flex justify-between" style={{ fontSize: `max(0.75rem, ${du(14)})`, color: TEXT.tertiary }}>
          {MEDLEY_SECONDS_OPTIONS.map((option) => (
            <span key={option}>{option}</span>
          ))}
        </div>
        <p style={{ fontSize: `max(0.8125rem, ${du(15)})`, color: TEXT.secondary }}>
          {t('medley.setup.songCount', { count: needed })}
        </p>
      </div>
    </aside>
  )
}
