# Changelog

All notable changes to AetherStar are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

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

### Fixed

- A stray "return (" showed above the player names on the player selection screen.

### Changed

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
