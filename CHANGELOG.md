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
