# Measuring performance

Performance has to be judged on the machine and the build it matters on: a
packaged build, on the target Windows hardware, with real songs and a real
number of singers. This page explains how to take that measurement, how to read
it, and how to decide whether a change (including a graphics flag) is worth
keeping. Nothing here needs a developer tool installed.

## What to look at first

Do not judge by average FPS. A game that averages 59 fps and drops to 20 for a
tenth of a second every few seconds feels worse than one that holds 50.
Frame-to-frame **consistency** is what is felt, so the recorder reports the
distribution of frame times:

| Number | Means | Smooth looks like |
| --- | --- | --- |
| p50 / p95 / p99 ms | the typical frame, and the slow ones | p99 close to p50 (about 16.7 ms at 60 Hz) |
| 1% low fps | the average of the slowest 1% of frames | close to the average |
| over33Ms | frames that missed at least one refresh | a handful in a whole song, not dozens |
| over50Ms / over100Ms | two or more refreshes missed, five or more | 0 |
| longTasks | main-thread tasks over 50 ms | 0, or few and short |
| video droppedFrames | video frames the browser skipped | 0, or well under 1% |
| heap trendMbPerMinute | is the JS heap climbing | about 0 over a long recording |

A frame is a whole number of display refreshes (at 60 Hz: 16.7, 33.3, 50, 100
ms), which is why the long-frame counts sit a millisecond under those values.

## Taking a measurement

1. **Start the app with the process log on** (optional, but it is the only way
   to see the GPU process and the main process):

   PowerShell:

       $env:AETHERSTAR_PERF_LOG = '1'
       & "$env:LOCALAPPDATA\Programs\AetherStar\AetherStar.exe"

   Any platform: start the app with `--perf-log`. The console prints the folder
   it logs to, a `perf` folder inside the app's user-data folder.

2. **Set up the scenario** (below) and start the song.
3. **Press `Ctrl+Shift+F9`** when the singing starts. A small `REC` label with a
   timer appears in the bottom-right corner.
4. **Press `Ctrl+Shift+F9` again** at the end. The label becomes a one-line
   summary, and the full report is **copied to the clipboard** as JSON (also
   logged to the console as `[perf-report]`). Paste it into a file or a message.
5. **Repeat three times** and compare medians. One run proves nothing: the first
   run after starting is slower (shader compilation, cold caches).

From DevTools the same thing is `__aetherstarPerf.start()` and
`__aetherstarPerf.stop()`; the last report is `__aetherstarPerf.last`.

### Scenarios

Always the same song, with video, at the same window size and display.

| | Singers | What to also note |
| --- | --- | --- |
| A | 1 | Background video playing, normal note rendering and hit effects |
| B | 4 | Four mics, all scoring |
| C | 8 | Eight mics, all scoring, with the audience window open |

Each report states how many singers and captures were active, but write the
scenario down as well.

### What each file contains

- **The clipboard report** (renderer): frame-time percentiles, long tasks and
  long animation frames, the JS heap's trend and an estimate of how many
  garbage collections ran, dropped and delayed video frames per video, and
  the environment (screen, pixel ratio, core count, singers, captures).
- **`*-processes.csv`** (needs `AETHERSTAR_PERF_LOG`): one row per second with
  CPU % and memory (MB) for the main, renderer, GPU and utility processes.
  `epochMs` lines up with the report's `startedAtEpochMs`, so the rows of a run
  can be cut out. CPU % is percent of one core, so a busy multi-threaded
  process can read above 100.
- **`*-gpu.json`** (needs `AETHERSTAR_PERF_LOG`): what Chromium decided about
  this machine's graphics, and each display's refresh rate.

## Reading `gpu.json`

`featureStatus` is the first thing to check:

- `video_decode: "enabled"` means video is decoded by the GPU.
  `"disabled_software"` means it is decoded on the CPU: expect high renderer or
  GPU-process CPU and dropped frames on high-resolution video.
- `gpu_compositing`, `webgl`, `webgl2`, `rasterization` should also say
  `enabled`. Anything else is a fallback worth explaining before anything else is
  tuned.
- `gpuInfo` names the adapter and the ANGLE backend actually in use (look for
  `Direct3D11`).
- `displays[].displayFrequency` is the refresh rate frames are judged against. A
  144 Hz screen makes a 16.7 ms frame a miss.

## Windows tools for what the report cannot see

- **Task Manager > Performance > GPU**: the *Video Decode*, *3D*, *Copy* and
  *Video Processing* engines separately. Video decode sitting at 0% while a
  video plays means software decoding.
- **PresentMon** (or CapFrameX, which wraps it): true present-to-present frame
  times and the presentation mode, independent of the app's own clock.
- **Windows Performance Recorder / Analyzer**, GPU activity profile: when the
  frame time is bad and neither the report nor the CPU explains it.
- **DevTools Performance panel** on a run: where a long task spent its time.

## Deciding whether a change is worth keeping

A change, and above all a **graphics flag**, is kept only if it improves p99
and the long-frame and dropped-frame counts **repeatably** (three runs, medians)
and does not make any scenario worse. Never ship a flag because it improved the
average.

Candidate flags to try one at a time, as command-line arguments, against an
unchanged baseline (these are experiments, none is on by default, and none
should be turned on without a measured win on more than one GPU vendor):

| Flag | Try it when |
| --- | --- |
| `--use-angle=d3d11` / `--use-angle=d3d11on12` | `gpuInfo` shows a different backend than expected, or WebGL is the slow part |
| `--disable-features=CalculateNativeWinOcclusion` | frame times spike when another window covers or leaves the screen |
| `--ignore-gpu-blocklist` | and only if `featureStatus` shows a hardware path refused on a GPU that should support it |

Do not use `--disable-gpu`, `--disable-gpu-vsync` or `--disable-frame-rate-limit`
for anything but a one-off diagnostic.

## What the recorder itself costs

While recording, one extra frame callback and a heap read four times a second.
Measured in headless Chromium on a page that was animating every frame, that is
about +0.45% of one core (27 ms per 6 s). Idle, the recorder is one key
listener. It is accurate enough to compare builds; it is not free, so compare
recording against recording.
