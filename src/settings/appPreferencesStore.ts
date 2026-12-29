import { HIT_GAP_DEFAULT_MS, HIT_GAP_MAX_MS, HIT_GAP_MIN_MS } from '../game/lane/hitSegments'
import { SAMPLE_HOLD_MAX_MS, SAMPLE_HOLD_MIN_MS, SAMPLE_HOLD_MS } from '../game/matching/noteCoverage'
import { create } from 'zustand'
import {
  MIC_LINK_CONFIDENCE_DEFAULT,
  MIC_LINK_HOLD_DEFAULT_SECONDS,
  sanitizeMicLinkConfidence,
  sanitizeMicLinkHoldSeconds,
} from '../multiplayer/micLinkDefaults'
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

// The linking ranges live in micLinkDefaults.ts (shared with the tone detector);
// re-exported so Settings keeps importing them from here, with the other preferences.
export {
  MIC_LINK_CONFIDENCE_DEFAULT,
  MIC_LINK_CONFIDENCE_MAX,
  MIC_LINK_CONFIDENCE_MIN,
  MIC_LINK_CONFIDENCE_STEP,
  MIC_LINK_HOLD_DEFAULT_SECONDS,
  MIC_LINK_HOLD_MAX_SECONDS,
  MIC_LINK_HOLD_MIN_SECONDS,
  MIC_LINK_HOLD_STEP_SECONDS,
  sanitizeMicLinkConfidence,
  sanitizeMicLinkHoldSeconds,
} from '../multiplayer/micLinkDefaults'

const DEFAULT_PREFERENCES: AppPreferences = {
  perfOverlayVisible: false,
  settingsTabId: null,
  mixer: { ...DEFAULT_MIXER_VOLUMES },
  language: null,
  menuMusicMode: 'library',
  rankingPlacement: 'topRight',
  rankCardGrowth: 0.5,
  audienceVideo: true,
  audienceNoteLanes: true,
  noteHitSegments: false,
  noteHitSegmentsLive: false,
  noteHitGapMs: HIT_GAP_DEFAULT_MS,
  noteSampleHoldMs: SAMPLE_HOLD_MS,
  muteEffectsWhileSinging: false,
  groupSongsByArtist: false,
  micTapToIdentify: false,
  micLinkHoldSeconds: MIC_LINK_HOLD_DEFAULT_SECONDS,
  micLinkConfidence: MIC_LINK_CONFIDENCE_DEFAULT,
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
  /** How much an overtaking card grows. Clamped to 0..1; a non-number is ignored. */
  setRankCardGrowth: (growth: number) => void
  setAudienceVideo: (shown: boolean) => void
  setAudienceNoteLanes: (shown: boolean) => void
  setNoteHitSegments: (on: boolean) => void
  setNoteHitSegmentsLive: (on: boolean) => void
  /** Clamped to the allowed range; a non-number is ignored. */
  setNoteHitGapMs: (ms: number) => void
  /** Clamped to the allowed range; a non-number is ignored. */
  setNoteSampleHoldMs: (ms: number) => void
  /** Silence the hit sounds and other effects that play while singing. Anything but a boolean is ignored. */
  setMuteEffectsWhileSinging: (muted: boolean) => void
  /** The song-selection "Group by artist" box. */
  setGroupSongsByArtist: (grouped: boolean) => void
  setMicTapToIdentify: (enabled: boolean) => void
  /** How long a note has to be held to link a microphone, in seconds. Clamped to the allowed range. */
  setMicLinkHoldSeconds: (seconds: number) => void
  /** How sure the pitch detector must be of a frame for it to count towards a linking note. Clamped to the allowed range. */
  setMicLinkConfidence: (confidence: number) => void
}

function clampUnit(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(1, Math.max(0, value))
}

function sanitizeHitGapMs(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return HIT_GAP_DEFAULT_MS
  return Math.round(Math.min(HIT_GAP_MAX_MS, Math.max(HIT_GAP_MIN_MS, value)))
}

function sanitizeSampleHoldMs(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return SAMPLE_HOLD_MS
  return Math.round(Math.min(SAMPLE_HOLD_MAX_MS, Math.max(SAMPLE_HOLD_MIN_MS, value)))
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
      rankCardGrowth: clampUnit(parsed.rankCardGrowth, DEFAULT_PREFERENCES.rankCardGrowth),
      // Only an explicit `false` switches these off.
      audienceVideo: parsed.audienceVideo !== false,
      audienceNoteLanes: parsed.audienceNoteLanes !== false,
      noteHitSegments: parsed.noteHitSegments === true,
      noteHitSegmentsLive: parsed.noteHitSegmentsLive === true,
      noteHitGapMs: sanitizeHitGapMs(parsed.noteHitGapMs),
      noteSampleHoldMs: sanitizeSampleHoldMs(parsed.noteSampleHoldMs),
      muteEffectsWhileSinging:
        typeof parsed.muteEffectsWhileSinging === 'boolean'
          ? parsed.muteEffectsWhileSinging
          : DEFAULT_PREFERENCES.muteEffectsWhileSinging,
      groupSongsByArtist:
        typeof parsed.groupSongsByArtist === 'boolean' ? parsed.groupSongsByArtist : DEFAULT_PREFERENCES.groupSongsByArtist,
      micTapToIdentify: parsed.micTapToIdentify === true,
      micLinkHoldSeconds: sanitizeMicLinkHoldSeconds(parsed.micLinkHoldSeconds),
      micLinkConfidence: sanitizeMicLinkConfidence(parsed.micLinkConfidence),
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
    const {
      perfOverlayVisible,
      settingsTabId,
      mixer,
      language,
      menuMusicMode,
      rankingPlacement,
      rankCardGrowth,
      audienceVideo,
      audienceNoteLanes,
      noteHitSegments,
      noteHitSegmentsLive,
      noteHitGapMs,
      noteSampleHoldMs,
      muteEffectsWhileSinging,
      groupSongsByArtist,
      micTapToIdentify,
      micLinkHoldSeconds,
      micLinkConfidence,
    } = get()
    const next: AppPreferences = {
      perfOverlayVisible,
      settingsTabId,
      mixer,
      language,
      menuMusicMode,
      rankingPlacement,
      rankCardGrowth,
      audienceVideo,
      audienceNoteLanes,
      noteHitSegments,
      noteHitSegmentsLive,
      noteHitGapMs,
      noteSampleHoldMs,
      muteEffectsWhileSinging,
      groupSongsByArtist,
      micTapToIdentify,
      micLinkHoldSeconds,
      micLinkConfidence,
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
    setAudienceVideo: (shown) => update({ audienceVideo: shown }),
    setAudienceNoteLanes: (shown) => update({ audienceNoteLanes: shown }),
    setNoteHitSegments: (on) => update({ noteHitSegments: on }),
    setNoteHitSegmentsLive: (on) => update({ noteHitSegmentsLive: on }),
    setNoteHitGapMs: (ms) => {
      if (typeof ms !== 'number' || !Number.isFinite(ms)) return
      const next = sanitizeHitGapMs(ms)
      if (get().noteHitGapMs !== next) update({ noteHitGapMs: next })
    },
    setNoteSampleHoldMs: (ms) => {
      if (typeof ms !== 'number' || !Number.isFinite(ms)) return
      const next = sanitizeSampleHoldMs(ms)
      if (get().noteSampleHoldMs !== next) update({ noteSampleHoldMs: next })
    },
    setRankCardGrowth: (growth) => {
      if (typeof growth !== 'number' || !Number.isFinite(growth)) return
      const clamped = Math.min(1, Math.max(0, growth))
      if (get().rankCardGrowth === clamped) return
      update({ rankCardGrowth: clamped })
    },
    setMuteEffectsWhileSinging: (muted) => {
      if (typeof muted !== 'boolean' || get().muteEffectsWhileSinging === muted) return
      update({ muteEffectsWhileSinging: muted })
    },
    setMicTapToIdentify: (enabled) => {
      if (typeof enabled !== 'boolean' || get().micTapToIdentify === enabled) return
      update({ micTapToIdentify: enabled })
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
    setMicLinkConfidence: (confidence) => {
      const next = sanitizeMicLinkConfidence(confidence)
      // As for the hold time: a bad call changes nothing, rather than resetting the setting.
      if (typeof confidence !== 'number' || !Number.isFinite(confidence) || get().micLinkConfidence === next) return
      update({ micLinkConfidence: next })
    },
  }
})

// The second screen is its own window with its own copy of this store: follow
// what the host's Settings write, so a switch takes effect there at once.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== APP_PREFERENCES_STORAGE_KEY || event.newValue === null) return
    try {
      const stored = JSON.parse(event.newValue) as Partial<AppPreferences>
      useAppPreferencesStore.setState({
        audienceVideo: stored.audienceVideo !== false,
        audienceNoteLanes: stored.audienceNoteLanes !== false,
        noteHitSegments: stored.noteHitSegments === true,
      })
    } catch {
      // Unreadable: keep what this window has.
    }
  })
}
