# Medley mode

A medley is a few random songs sung back to back, a slice of each, with one score out of 10,000.

## Using it

1. On the song selection page choose **Medley** in the mode switch. It goes straight to the
   "Who's singing?" screen.
2. Left: how many songs match the filters (text, and any number of languages: a button per
   language that lights up while it is on, none on meaning all), and a slider for the time per song
   (20, 30 or 40 seconds). Right: the medley ranking. Middle: pick the singers as usual.
3. A medley is **9 songs at 20 s, 6 at 30 s, 4 at 40 s**. Fewer matching songs than that: some are
   used more than once (as evenly as possible, never twice in a row). Enough songs: none repeats.

## How a medley is cut

Planning lives in `src/session/medley/medleyPlan.ts` (pure; tested in `__tests__/medleyPlan.test.ts`).

| Song | Starts | Ends |
| --- | --- | --- |
| first | at 0, with the usual 3-2-1 | at the finished line nearest the time **after the first sung note**, within 5 s either way |
| middle | 3 s before a random line | at the finished line nearest `start + time`, within 5 s either way |
| last | 3 s before the line that leaves about the time of singing, up to the last sung note | where the song ends, outro and all |

- The time counts singing: from the first note for the first song (a long intro does not use it up),
  up to the last note for the last song (a long outro does not).
- A cut that interrupts nobody (no other line, in a duet, running across it) beats a nearer one that does.
- The picture and sound fade out over 3 s from the cut (the song plays on while it fades, but
  nothing in that stretch is scored) and the next song fades in over 3 s from its start. The last song does
  not fade out; the first does not fade in.
- The songs overlap: half way through the outgoing fade (1.5 s after the cut) the next song is
  started, so for the last 1.5 s of the fade-out both are heard. The sound follows an equal-power curve
  (`audioGainAt`), so the loudness stays level through the overlap; the picture fades linearly
  (`fadeGainAt`), the incoming one tied to its own sound. This is `MedleyPlay`: for that moment two
  stages are mounted, so the outgoing song's lanes (and with them the microphone claim) are taken
  down 300 ms before the next one is mounted, its lyrics are hidden as the next one starts, and its
  score is read before the next song's lanes reset the score store. A song that cannot be cut (too
  short) or that ends on its own simply hands over to the next one without an overlap.
- A song too short for its slot is sung from where it can to where it ends. A song that cannot
  be loaded is skipped and counts for nobody.

## Scoring

Each song's lane is given only the lines of its slice, so the existing scoring plan makes that
slice worth exactly 10,000 (`buildScoringPlan`). A singer's medley score is the mean of their
songs' scores (`medleyScore`), so the maximum is always 10,000 however many songs there are.
Song highscores, play counts and the song results screen are not touched; the medley's scores
go to `medleyScoreboard.ts` (the renderer's local storage): each singer's best score per kind of
medley (9 x 20 s, 6 x 30 s, 4 x 40 s), so a singer is on the ranking at most three times.

## The results

One bar per singer, side by side, all rising at the same speed (500 medley points per second) from the
same moment: song 1's part first, then song 2's on top of it, and so on, so a bar's final height is its
medley score over 10,000 and the winner's bar rises longest. The bars are wider the fewer singers
there are (up to 3x the old width for one or two, 2x for three or four, 1.25x for more), and each time
a song's part of a bar has finished rising the whole bar hops a few pixels. The winner stands in the middle, second on their left, third on
their right, and so on outward (8 6 4 2 1 3 5 7 with eight singers). A singer's initials and total
appear above their bars once every bar has risen, all at once; what each song adds to the score (its score over the number of
songs, so the parts add up to the total above the bar) appears in its part of the bar once that part has. The numbers are in `medleyBars.ts` (`podiumOrder`, `playerInitials`, `buildPlayerBar`, `medleyBarMaxWidthUnits`, `namesRevealMs`, `pulseScale`).

## Where it hooks into the rest

- `SessionMode` has a `medley` member; `setMode('medley')` and `startSession('medley')` go to the
  `assign` phase, and `assignPlayers` draws the songs (`drawMedley` in `sessionStore.ts`) and goes
  to `starting`: the usual start screen and 3-2-1 (with their sounds), headed "Medley" with what it
  was drawn from beneath it (`medleyStartText.ts`), while the first song is warmed. When that is
  done `beginSong` goes to `play`, as for any song.
- `SessionPlay` renders `MedleyPlay` in that mode, so the pause menu, Back and the background-work
  pause behave as for any song. Restart in the pause menu restarts the song being sung.
- `Sing` takes five optional props (`transformChart`, `skipLeadIn`, `controlRef`, `fadeGainRef`,
  `loadingFallback`) and `Stage` / `StageMedia` / `useStemAudio` one (`fadeGainRef`). Without them
  nothing runs and nothing changes; the fade is a multiplier on the volume those already set.
- The `session-results` scene shows `MedleyResults` after a medley (`SessionResultsEntry`).
