# Changelog

All notable changes to AetherStar are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- A Medley mode next to Solo/Duet, Versus and Party (a fourth tab on the song selection page). It
  opens straight on the "Who's singing?" screen, with the medley's filters on the left (a text
  filter like the song list's, and a button per song language that lights up when chosen, any number
  at once), a slider for the time per song (20, 30 or
  40 seconds) under them, and above them a count of the songs that match. A medley is 9, 6 or 4
  random songs for 20, 30 or 40 seconds; with fewer matching songs than that some are used more
  than once, with enough none ever is. The first song starts at the beginning; each later one
  starts at a random line (three seconds before it, so the fade-in is over when the singing
  starts) and every song but the last is cut at a finished line within 5 seconds of its time. The
  picture and the sound fade out over 3 seconds and the next song fades in over 3 seconds; the
  last song runs to the end of its song, which is the end of the medley. Each song is scored out
  of 10,000 on the lines that were sung, and the medley is their mean, so the most a singer can
  score is always 10,000. The results show a bar per singer, all rising together song by song (the winner
  in the middle, 2nd on the left, 3rd on the right, and so on outward), with each singer's initials above
  their bar once it has risen and each song's score in its part of the bar. Medley scores are kept in their own ranking, shown to the right of the
  players on that screen, and not on the songs. See `docs/medley-mode.md`.
- A performance recorder for measuring a packaged build on the machine it matters on. Press
  Ctrl+Shift+F9 to start and stop; the report (frame-time percentiles and 1% lows, long tasks,
  heap trend, dropped video frames) is copied to the clipboard. Start the app with `--perf-log`
  (or `AETHERSTAR_PERF_LOG=1`) to also write CPU and memory per process, including the GPU
  process, and the GPU status. See `docs/performance-measurement.md`.
- The score cards during a song are now a live ranking: the highest score is on top, and when
  someone is overtaken they slide down while the singer who passed them grows slightly and
  slides up over them.
- A setting (Settings > Graphics > Live ranking) to show the ranking along the bottom of the
  screen instead of the right-hand side. At the bottom, the lanes stretch across the width the
  ranking used to take.
- A switch under the Effects slider (Settings > Audio & Mics > Volume), "Mute effects while singing",
  that silences the hit sounds (and the duel lead-change chime) during a song. Menus, the countdown
  and the results keep their sounds. Off by default; useful for telling whether the sound effects
  are the cause of a stutter.
- A "Group by artist" checkbox on the song selection page: songs are clustered under a heading
  per artist. The choice is remembered.
- On the player selection screen, the label above a picked player now reads "Player 1" (and so
  on) followed by a microphone, and is a button. Press it and sing one steady note into the
  microphone you want to use: the app listens to all inputs for up to 10 seconds, and the first
  one to hold a note for 3 seconds is linked to that player, saved the same way as in Settings.
  A short message in the middle of the screen says which microphone went to which player. If
  another player was using that microphone, they lose it and have to link a new one; Start
  waits until they have.
- Settings > Audio & Mics > Microphone selection has two sliders for that: how long the note has
  to be held (0.5 to 3 seconds, 1.5 by default) and how sure the pitch detection has to be of a
  sound for it to count (0.5 to 1, 0.6 by default).
- A medley now opens with the same start screen and 3-2-1 as a single song, with its sounds, headed
  "Medley" with the filters it was drawn from (languages, text, songs x seconds) in smaller type beneath.
- The title screen shows the app's version (from `package.json`) in a quiet, dimmed line in the bottom
  right corner.

### Fixed

- A stray "return (" showed above the player names on the player selection screen.
- Leaving a medley and starting it again straight away no longer leaves the menu music playing
  under the 3-2-1. A medley has no song preview to stop the music before its start screen, so the
  start screen now fades it out itself when it is playing.

### Changed

- Song Select with the keyboard or a pad: moving the focus to another song now selects it, so its preview starts
  straight away instead of waiting for Enter or a click (a mouse click still selects on its own click, with its
  sound). And Up/Down in the grid go to the card in the next row: the grid is virtualised and the generic
  arrow-key search picked the nearest focusable thing, which on the bottom row was often a filter chip under the
  grid -- the focus jumped to the filters and the next press went back to a song. The grid now answers Up/Down
  from its rows (skipping group headings, keeping the column across a short last row) and only a press with no
  further row leaves it. A screen can claim this for a region with `registerFocusGroup` (`input/spatialNavigation.ts`).
- The medley results screen got a pass: the bars are wider the fewer singers there are (3x the old width for one or
  two singers, 2x for three or four, 1.25x for more; `medleyBarMaxWidthUnits`), they rise slower, at a fixed 500
  medley points per second for everyone (`MEDLEY_BAR_POINTS_PER_SECOND`; a bar with fewer points is simply done
  sooner), the initials and totals fade in only once every bar is up, and each time a song's part of a bar has
  finished rising the whole bar hops: it grows about 10 design units and settles back (`pulseScale`).
- The medley results screen now always animates, whatever the reduced-motion setting says: the bars rise, the
  initials fade in as they finish and the winner's celebration plays. The bars are slightly rounded at the top.
  When the winner's initials appear the crown lands on them and the confetti bursts, as on the other results
  screens (`ResultsConfetti` takes `ignoreReducedMotion` for this; the other screens keep following the setting).
  The crown's image no longer shrinks over a narrow element (`max-width: none`).
- The raster warm-up now also runs when the app starts (`AppRasterWarmUp`, mounted in `App.tsx`), not only
  when the first song opens: the GPU keeps the shader programs it has built for as long as it lives, but
  Chromium's on-disk cache only covers part of building them (measured: ANGLE's translations are served
  from disk after a restart, Skia's own cache is not), so the rest is paid once per launch and now lands on
  the boot and menu screens. `node scripts/compare-traces.cjs <first-launch.json> <second-launch.json>`
  compares two launches' shader events.
- The game's glows now use three blur radii (4, 14 and 32 px, `src/design/glow.ts`) instead of fourteen,
  because the first-note stalls were the GPU compiling a shader program per radius it met for the first
  time. The sustain spark's halo and sparks and the pitch tip are radial gradients instead of blurs
  (the tip was a `filter: drop-shadow()` on the one element that moves every frame), the Excellent and
  Good note glows share one radius (the tier is spread and strength), and `glowBudget.test.ts` fails
  on a new radius. Visible differences: the active lyric syllable's glow is 32 px, not 44; a golden
  note's 32 px, not 26.
- Fewer long frames at the first notes of a song. A trace showed each slow frame to be the GPU process
  compiling shader programs (36-61 ms) for something painted for the first time, with the main thread
  idle. A new one-off warm-up (`src/game/warmup/RasterWarmUp.tsx`) now lights, invisibly and one state
  per step in the lead-in, what the other warm-ups did not cover: an Excellent, Good, Miss, partial and
  golden note clear, the live fill, the pitch rule locked on a note, and the active lyric syllable's glow.
  It runs once per app launch.
- The trace summary (`node scripts/summarize-trace.cjs`) now also lists what was painted in the 400 ms
  before each slow frame, with the node and rectangle and a `NEW` flag for regions not painted earlier
  in the trace, and which layers were rastered. While a trace runs, the game's own marks (hit, sound,
  note start, line verdict) go into it as `aetherstar:*` user-timing marks, and the summary prints
  those around each frame.
- The trace now also records Skia's shader compiles (`disabled-by-default-skia.shaders`, tiny), and
  `node scripts/summarize-trace.cjs <trace.json>` turns a trace into a screenful per slow frame:
  what the renderer main thread was doing (or that it was idle), the GPU process's longest task and
  how much of it was compiling or linking shader programs, shader compiles and cache misses,
  garbage collection, compositor and video, with a plain-words hint at the likeliest cause.
- **Chromium trace for slow frames the report cannot explain.** Ctrl+Shift+F10 (desktop app only)
  starts a Chromium trace -- garbage collection, scheduler and main-thread tasks, Blink, compositor,
  GPU, video and audio -- together with a performance recording, and stops both on the next press.
  The trace is a ring buffer (the latest stretch is kept) saved as Chrome JSON, which Perfetto opens,
  in `<userData>/traces/` with a sidecar of when it ran and the severe frames the page saw; the
  path is shown and copied, and the recording's report links to it. Frames of 50 ms or more are
  marked inside the trace as `aetherstar:severe-frame`. Only one trace can run at a time, a forgotten
  one stops itself after five minutes, one still running at quit is saved, and the eight newest are
  kept. Nothing is traced, and nothing is loaded, until the key is pressed. See
  `docs/performance-measurement.md`.
- The performance log's GPU report (`--perf-log`) is now taken 15 seconds after launch instead of at
  launch. Asked at launch, the GPU process has not finished starting and every feature reads
  "disabled_software", which looks like a machine with no GPU acceleration but is just an early
  snapshot.
- A performance recording (Ctrl+Shift+F9) now also reports whether the hit bursts are on the GPU or on
  the CSS fallback and what WebGL really is (`burstLayer`, `webgl`), and carries a timeline of what the
  app was doing (`marks`: pitched note starts, hits, line verdicts, sounds). Each slow frame in
  `longFrameDetails` lists the marks from 500 ms before it until it ended.
- The start-of-song warm-up now also covers the line verdicts ("Perfect!", "Great!", ...) and the
  score cards (each is nudged once by half a pixel and put back exactly), and it runs for players
  with reduced motion too -- the static hit word they get is warmed the same way. Players on slower
  hardware are the likeliest to have reduced motion on, and the most likely to feel a first-time
  paint.
- A performance recording now says where its slowest long frames spent their time: before rendering
  (scripts, timers), in style and layout, in rendering, and which scripts ran longest (file and
  function names only). It appears as `longFrameDetails` in the copied report.
- The first note of a song no longer causes a long frame. The first time the browser paints a hit
  burst, the golden spark under a note you are landing, or the tier words, it has to compile GPU
  programs and build layers, and that used to happen on the singer's first note. These effects are
  now drawn once, invisibly, during the lead-in (the GPU burst layer once, each lane's hit words
  and spark one lane at a time), so the first real hit costs the same as the hundredth.
- Pitch analysis does less work per frame without changing what it reports: the detector only
  computes the difference function as far as it needs to (a high note stops after a fraction of the
  lags), reuses its buffers between frames, and the capture thread reads the audio ring in bulk
  and no longer shifts its window buffer on every hop. Pitch and confidence are bit-for-bit what
  they were. In the renderer, a batch of pitch frames no longer allocates temporary arrays or
  the list of evicted samples.
- Pitch detection is about four times faster per frame in a benchmark of the algorithm (a C port
  of the detector, since the Rust build was not available): the sums in the hot loops no longer
  wait on each other. The result is the same to well under a thousandth of a cent.
- Player avatars without a photo show the first two letters of a one-word name (for example
  "AL" and "SA" instead of "A" and "S"), so players are easier to tell apart.
- During a song the "N mics live" label at the bottom is gone, and the lyrics sit lower, just
  above the live ranking (or at the bottom of the screen when the ranking is on the right).
  The lanes get the space that frees up.
- On the player selection screen a picked player's coloured rim gets thicker with the level of
  their microphone, so you can see a mic is live before the song starts.
- The rows of players on the player selection screen sit closer together, so the bottom row no
  longer falls off a low-resolution screen.
- The window remembers its size, position and whether it was maximized between launches.
- Song selection starts from the full library again after a song has been sung, instead of
  keeping the previous search and filters.

## [1.1.1] - 2026-10-29
- The change from one medley song to the next is now a crossfade: the next song starts half way
  through the outgoing song's fade-out, so the two overlap for the last 1.5 s instead of leaving a
  silence, and the sound follows an equal-power curve so the loudness stays level. The picture still
  fades out and in as before.

### Changed

- Smoother audio handover between the menu music and song previews in song selection.
- Switching between songs in song selection starts the new preview instantly.
- The results screen music plays louder, and the countdown sounds match the countdown more
  closely.
- The countdown is drawn in front of the note lanes.
- The player badge shows a concentric ring.
- Redesigned README with screenshots, a screen tour and a download guide.

## [1.1.0] - 2026-10-13

First public release.

### Added

- Party-karaoke-style scoring: 0 to 10,000 points per singer and song, split between notes, golden
  notes and a line bonus, with a final rank from Tone Deaf to Superstar.
- Line ratings: a Perfect, Great or Good verdict when each line ends, and a per-rating count on the
  results screen.
- Semitone tolerance per difficulty (Easy 2, Normal 1, Hard 0 semitones); singing in any octave
  counts.
- Line-paged note lanes: one line at a time with a sweeping playhead, and notes that fill in live
  as they are sung.
- Duets: `P1`/`P2` charts with each part assigned to its own singer, lyrics for both parts on
  screen.
- Pause menu during a song: resume, restart or quit to song selection.
- Jukebox mode with a transport bar (play/pause, previous/next, shuffle, repeat) and an editable
  "Up next" queue.
- Favourites, "recently sung" and "most sung" sorting, and per-song highscores shown in song
  selection and party mode.
- Difficulty chosen per singer on the singer-assignment screen and remembered for next time.
- Loudness normalization so songs play at a similar volume (measured with ffmpeg when available,
  otherwise on first preview), and a volume mixer for master, music, guide vocals, effects and menu
  music.
- Language packs as plain text files, with English and German included and user-added languages
  loaded from the user-data folder.
- Party mode: singers drawn fairly (least sung first) and a gallery of mystery songs to choose
  from, with each song's best score.
- An original demo song (*First Light*), sound effects and menu music, all generated from scripts
  in the repository.

### Changed

- Performance work in the native pitch engine, so several microphones at once run with lower CPU
  use.
- The menu music loops seamlessly; the anti-click edge fade now applies only to song previews.

### Security

- All windows run sandboxed with context isolation; the UI talks to the main process only through
  named preload functions.
- Song media is served through dedicated protocols limited to library folders and bundled assets.
- A strict Content-Security-Policy in release builds, and navigation away from the app is blocked;
  external links open in the system browser.

[Unreleased]: https://github.com/D3FXgit/AetherStar/compare/v1.1.1...HEAD
[1.1.1]: https://github.com/D3FXgit/AetherStar/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/D3FXgit/AetherStar/releases/tag/v1.1.0
