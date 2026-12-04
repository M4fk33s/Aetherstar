import { create } from 'zustand'
import type { AppPreferences, MenuMusicMode, MixerChannel, MixerVolumes, RankingPlacement } from './types'

// Same shape as src/fx/quality/fxSettingsStore.ts: localStorage, no IPC, for
// the preferences with no other home.
const STORAGE_KEY = 'aetherstar:app-preferences'
/** Exported so src/i18n can follow a language change made in another window (the `storage` event). */
export const APP_PREFERENCES_STORAGE_KEY = STORAGE_KEY

export const MIXER_CHANNELS: readonly MixerChannel[] = ['master', 'music', 'guideVocals', 'effects', 'menuMusic']

export const DEFAULT_MIXER_VOLUMES: MixerVolumes = {
  master: 1,
  music: 1,
  guideVocals: 1,
  effects: 1,
  menuMusic: 1,
}

export const MENU_MUSIC_MODES: readonly MenuMusicMode[] = ['library', 'builtin', 'off']

export const RANKING_PLACEMENTS: readonly RankingPlacement[] = ['topRight', 'bottom']

/** The shortest and longest note a singer can be asked to hold to link a microphone, and the slider's step. */
export const MIC_LINK_HOLD_MIN_SECONDS = 1
export const MIC_LINK_HOLD_MAX_SECONDS = 5
export const MIC_LINK_HOLD_STEP_SECONDS = 0.5
export const MIC_LINK_HOLD_DEFAULT_SECONDS = 3

/**
 * A usable hold time for whatever was stored or asked for: finite, within the
 * range, and on the slider's step. Anything else is the default, so a damaged
 * file can never make a note take zero seconds (every mic would "win" at once)
 * or a minute (nobody could link anything).
 */
export function sanitizeMicLinkHoldSeconds(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return MIC_LINK_HOLD_DEFAULT_SECONDS
  const clamped = Math.min(MIC_LINK_HOLD_MAX_SECONDS, Math.max(MIC_LINK_HOLD_MIN_SECONDS, value))
  return Math.round(clamped / MIC_LINK_HOLD_STEP_SECONDS) * MIC_LINK_HOLD_STEP_SECONDS
}

const DEFAULT_PREFERENCES: AppPreferences = {
  perfOverlayVisible: false,
  settingsTabId: null,
  mixer: { ...DEFAULT_MIXER_VOLUMES },
  language: null,
  menuMusicMode: 'library',
  rankingPlacement: 'topRight',
  groupSongsByArtist: false,
  micLinkHoldSeconds: MIC_LINK_HOLD_DEFAULT_SECONDS,
}

/** Same shape as src/i18n's language codes; anything else stored is treated as "Automatic". */
const LANGUAGE_CODE_PATTERN = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/

function sanitizeLanguage(value: unknown): string | null {
  return typeof value === 'string' && LANGUAGE_CODE_PATTERN.test(value) ? value : null
}

function sanitizeMenuMusicMode(value: unknown): MenuMusicMode {
  return MENU_MUSIC_MODES.includes(value as MenuMusicMode) ? (value as MenuMusicMode) : DEFAULT_PREFERENCES.menuMusicMode
}

function sanitizeRankingPlacement(value: unknown): RankingPlacement {
  return RANKING_PLACEMENTS.includes(value as RankingPlacement) ? (value as RankingPlacement) : DEFAULT_PREFERENCES.rankingPlacement
}

interface AppPreferencesState extends AppPreferences {
  setPerfOverlayVisible: (visible: boolean) => void
  setSettingsTabId: (id: string) => void
  /** One mixer slider. Clamped to 0..1; a non-number is ignored. */
  setMixerVolume: (channel: MixerChannel, value: number) => void
  /** A language code, or null for "Automatic" (system language). An invalid code is stored as null. */
  setLanguage: (code: string | null) => void
  /** What plays behind the menus. An unknown value is ignored. */
  setMenuMusicMode: (mode: MenuMusicMode) => void
  /** Where the live ranking shows while singing. An unknown value is ignored. */
  setRankingPlacement: (placement: RankingPlacement) => void
  /** The song-selection "Group by artist" box. */
  setGroupSongsByArtist: (grouped: boolean) => void
  /** How long a note has to be held to link a microphone, in seconds. Clamped to the allowed range. */
  setMicLinkHoldSeconds: (seconds: number) => void
}

function clampUnit(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(1, Math.max(0, value))
}

/** A stored mixer is trusted per channel, never whole: one bad value must not reset the other four. */
function sanitizeMixer(stored: unknown): MixerVolumes {
  const source = stored && typeof stored === 'object' ? (stored as Partial<Record<MixerChannel, unknown>>) : {}
  const mixer = { ...DEFAULT_MIXER_VOLUMES }
  for (const channel of MIXER_CHANNELS) mixer[channel] = clampUnit(source[channel], DEFAULT_MIXER_VOLUMES[channel])
  return mixer
}

function readPersisted(): AppPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_PREFERENCES, mixer: { ...DEFAULT_MIXER_VOLUMES } }
    const parsed = JSON.parse(raw) as Partial<AppPreferences> & Record<string, unknown>
    // Spread over the defaults rather than trusting the parsed object whole: a
    // value stored before a preference existed is missing that key entirely.
    // Only known keys are kept, so a retired preference (defaultAudioDeviceId)
    // drops out of storage on the next write.
    return {
      perfOverlayVisible: typeof parsed.perfOverlayVisible === 'boolean' ? parsed.perfOverlayVisible : DEFAULT_PREFERENCES.perfOverlayVisible,
      settingsTabId: typeof parsed.settingsTabId === 'string' ? parsed.settingsTabId : DEFAULT_PREFERENCES.settingsTabId,
      mixer: sanitizeMixer(parsed.mixer),
      language: sanitizeLanguage(parsed.language),
      menuMusicMode: sanitizeMenuMusicMode(parsed.menuMusicMode),
      rankingPlacement: sanitizeRankingPlacement(parsed.rankingPlacement),
      groupSongsByArtist:
        typeof parsed.groupSongsByArtist === 'boolean' ? parsed.groupSongsByArtist : DEFAULT_PREFERENCES.groupSongsByArtist,
      micLinkHoldSeconds: sanitizeMicLinkHoldSeconds(parsed.micLinkHoldSeconds),
    }
  } catch {
    return { ...DEFAULT_PREFERENCES, mixer: { ...DEFAULT_MIXER_VOLUMES } }
  }
}

function writePersisted(preferences: AppPreferences): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences))
  } catch {
    // Storage full or blocked: the preference still applies for this session.
  }
}

export const useAppPreferencesStore = create<AppPreferencesState>((set, get) => {
  /** Persist and publish one changed preference, leaving the rest exactly as they are. */
  function update(patch: Partial<AppPreferences>): void {
    const { perfOverlayVisible, settingsTabId, mixer, language, menuMusicMode, rankingPlacement, groupSongsByArtist, micLinkHoldSeconds } =
      get()
    const next: AppPreferences = {
      perfOverlayVisible,
      settingsTabId,
      mixer,
      language,
      menuMusicMode,
      rankingPlacement,
      groupSongsByArtist,
      micLinkHoldSeconds,
      ...patch,
    }
    writePersisted(next)
    set(next)
  }

  return {
    ...readPersisted(),
    setPerfOverlayVisible: (visible) => update({ perfOverlayVisible: visible }),
    setSettingsTabId: (id) => update({ settingsTabId: id }),
    setMixerVolume: (channel, value) => {
      if (typeof value !== 'number' || !Number.isFinite(value)) return
      const current = get().mixer
      const clamped = Math.min(1, Math.max(0, value))
      if (current[channel] === clamped) return
      update({ mixer: { ...current, [channel]: clamped } })
    },
    setLanguage: (code) => {
      const next = sanitizeLanguage(code)
      if (get().language === next) return
      update({ language: next })
    },
    setMenuMusicMode: (mode) => {
      if (!MENU_MUSIC_MODES.includes(mode) || get().menuMusicMode === mode) return
      update({ menuMusicMode: mode })
    },
    setRankingPlacement: (placement) => {
      if (!RANKING_PLACEMENTS.includes(placement) || get().rankingPlacement === placement) return
      update({ rankingPlacement: placement })
    },
    setGroupSongsByArtist: (grouped) => {
      if (typeof grouped !== 'boolean' || get().groupSongsByArtist === grouped) return
      update({ groupSongsByArtist: grouped })
    },
    setMicLinkHoldSeconds: (seconds) => {
      const next = sanitizeMicLinkHoldSeconds(seconds)
      // Not finite: the sanitiser says "default", but a bad call should change nothing rather than reset the setting.
      if (typeof seconds !== 'number' || !Number.isFinite(seconds) || get().micLinkHoldSeconds === next) return
      update({ micLinkHoldSeconds: next })
    },
  }
})
