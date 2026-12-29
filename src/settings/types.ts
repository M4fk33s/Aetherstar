/**
 * Whether the main window is running in a window rather than full screen, and
 * the platform whose escape hatch the Settings copy has to name.
 *
 * The platform travels with the value because the *way out* of full screen is
 * platform-specific and has to be said on screen: macOS has the green button
 * and Control-Command-F; Windows has only this toggle. Read from
 * `process.platform` in the main process rather than sniffed from the user
 * agent, so it is the real one.
 */
export interface WindowDisplayMode {
  windowed: boolean
  platform: string
}

/** The volume mixer's channels. See src/audio/mixer.ts for what each one feeds. */
export type MixerChannel = 'master' | 'music' | 'guideVocals' | 'effects' | 'menuMusic'

/** Slider positions, 0..1 each. Not gains: src/audio/mixer.ts maps a position to a gain. */
export type MixerVolumes = Record<MixerChannel, number>

/**
 * What plays behind the menus: random songs from the user's library (the
 * default), the bundled loop (menu_music/menu_loop.wav), or nothing.
 * src/audio/menuMusic.ts plays it; App.tsx decides when.
 */
export type MenuMusicMode = 'library' | 'builtin' | 'off'

/**
 * Where the live ranking sits while singing.
 *
 * `topRight` is a column of score cards down the right edge, beside the lanes;
 * `bottom` is one row along the bottom of the screen, and the width the column
 * used to take goes to the lanes. See stage/layout.ts.
 */
export type RankingPlacement = 'topRight' | 'bottom'

export interface AppPreferences {
  /**
   * Developer frame-time overlay. A diagnostic, not a preference, so Settings
   * has no switch for it; App.tsx reads it and the Dev Lab sets it.
   */
  perfOverlayVisible: boolean
  /**
   * The Settings pane last looked at.
   *
   * People adjust related settings more than once, so reopening on the pane they
   * were last using saves them re-finding it.
   */
  settingsTabId: string | null
  /** The volume mixer (Settings > Audio). Applied live; loudness normalisation sits underneath it. */
  mixer: MixerVolumes
  /**
   * The language picked in Settings > Graphics > Language, as a language code
   * (`de`, `pt-BR`), or null for "Automatic" -- follow the system language.
   * src/i18n applies it; a code whose file has since disappeared falls back to
   * the system language rather than leaving the app untranslatable.
   */
  language: string | null
  /** Settings > Audio & Mics > Menu music. See MenuMusicMode. */
  menuMusicMode: MenuMusicMode
  /** Settings > Graphics > Live ranking. See RankingPlacement. */
  rankingPlacement: RankingPlacement
  /**
   * Settings > Graphics > Live ranking: how much a card grows while overtaking,
   * 0..1. 0 is no growth, 0.5 the default (10 %), 1 twice that (20 %).
   */
  rankCardGrowth: number
  /** Settings > Display: whether the second screen plays the song's video (the cover shows otherwise). */
  audienceVideo: boolean
  /** Settings > Display: whether the second screen shows the note lanes and the singing on them. */
  audienceNoteLanes: boolean
  /** Settings > Graphics > Note bars: a judged note is filled only where it was hit. */
  noteHitSegments: boolean
  /** ...and already while it is being sung. Only counts with `noteHitSegments` on. */
  noteHitSegmentsLive: boolean
  /** ...gaps up to this many milliseconds are filled in (10..100). */
  noteHitGapMs: number
  /** Settings > Graphics > Note bars: how long one detected tone counts, 10..100 ms. Affects the score. */
  noteSampleHoldMs: number
  /**
   * Settings > Audio & Mics > Volume, under the Effects slider: keep the sounds
   * that play *during* a song (the hit sounds, the duel lead-change chime)
   * silent. Everything outside singing -- menus, countdown, results -- still
   * plays. Read when a sound is about to start, so flipping it applies to the
   * very next one.
   */
  muteEffectsWhileSinging: boolean
  /**
   * The "Group by artist" box on the song-selection page: songs are clustered
   * under a heading per artist. A way of looking at the list rather than a
   * filter, so it is remembered and a finished song does not reset it.
   */
  groupSongsByArtist: boolean
  /** Player Selection links a mic on the first sound (tap to identify) instead of a held note. */
  micTapToIdentify: boolean
  /**
   * Settings > Audio & Mics > Microphone selection: how long, in seconds, a
   * steady note has to be held when a singer links a microphone by sound on
   * the Player Selection screen. Between MIC_LINK_HOLD_MIN_SECONDS and
   * MIC_LINK_HOLD_MAX_SECONDS (see multiplayer/micLinkDefaults.ts).
   */
  micLinkHoldSeconds: number
  /**
   * Settings > Audio & Mics > Microphone selection: how sure the pitch detector
   * has to be of a frame (0.5 to 1) for it to count towards that note.
   */
  micLinkConfidence: number
}
