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

## A slow frame nothing in the report explains: the Chromium trace

Sometimes the report shows a frame of 60-80 ms with **no script of 5 ms or more,
almost no rendering, little style/layout and no CPU spike** (`longFrameDetails`:
`scripts: []`, `renderMs` and `styleAndLayoutMs` small, the time all in
`beforeRenderMs`). That time went somewhere the page cannot see: garbage
collection, the scheduler, the GPU or the video pipeline. A Chromium trace shows
what every thread of every process was doing.

### Making one

1. Start the game and get to the song. Press **Ctrl+Shift+F10**. A red
   `TRACE` label shows (the Electron window only; in a browser it says so).
   This also starts a normal performance recording (`REC`) unless one is
   already running, so the report can say which frames were slow.
2. Play until the stutter happens, **then stop right away** with
   **Ctrl+Shift+F10** again. The trace is a ring buffer that keeps the **latest
   stretch** (about 10-25 s at the standard preset), so stopping within a few
   seconds of the stutter is what keeps it in.
3. `Saving trace...` shows for a few seconds: serialising a trace is slow
   (1.7 s for a 15 MB trace here) and the game may judder meanwhile. That is
   expected, which is why the recording is stopped *before* the trace is
   saved: it does not end up in the numbers.
4. The label then shows the file and the path is copied to the clipboard. The
   recording's report (also copied) has a `trace` block with the same file.

Files, in `<userData>/traces/` (on Windows `%APPDATA%\aetherstar\traces\`):

- `aetherstar-trace-<UTC stamp>.json`: the trace (Chrome JSON trace format).
- `aetherstar-trace-<UTC stamp>.meta.json`: when it ran (wall clock), the
  settings, the categories, the page context at start and stop (scene,
  singers, `burstLayer`, `webgl`), and every severe frame the page saw.

The eight newest traces are kept; older ones are deleted. A trace nobody stopped
is stopped and saved by itself after five minutes, and one still running at quit
is saved first.

### Summarising it (recommended first)

A trace is tens of MB. Run the summary instead of reading it by hand, and send
its output (a screenful per slow frame) rather than the file:

```
node scripts/summarize-trace.cjs "%APPDATA%\\aetherstar\\traces\\aetherstar-trace-<stamp>.json"
```

(`--json` for machine-readable output; `--before`/`--after` widen the window
around each frame, in ms.) For every `aetherstar:severe-frame` it prints what
the renderer main thread was doing (or that it was idle, and for how much of the
frame), the GPU process's longest task and how much of it was compiling or
linking shader programs, Skia's shader compiles and cache misses, garbage
collection, the display compositor and video decoding, and a plain-words
reading of those numbers. The reading is a hint derived from the numbers printed
beside it.

Under each slow frame it also lists **what was painted** in the 400 ms before
(`--paint <ms>` changes that): Blink's `Paint` events carry the node (tag, id,
class) and the rectangle, and a region that had not been painted earlier in the
trace is marked `NEW` -- the place where something appeared for the first time.
While a trace runs, the game's own marks go into it too (`aetherstar:hit:good`,
`aetherstar:sfx:hitGood`, `aetherstar:pitch:onset`, `aetherstar:line-rating:*`),
so the summary also prints `page marks: hit:awful -119ms, ... hit:good +72ms`
around each frame, and you can search for them in Perfetto.

A pattern worth knowing, from a real trace of this game: the renderer main
thread shows a **gap** of the frame's length (nothing running), while
`CrGpuMain` sits in **one** task of the same length --
`...CommandBufferService::PutChanged > RasterDecoderImpl::DoEndRasterCHROMIUM`
-- with `Program::MainLinkLoadEvent::wait` slices under it. The page did nothing
wrong: something was painted for the first time, the GPU process compiled its
shader programs while rasterising it, and the compositor (and so the main
thread, which waits for it) stood still. In the summary that is the "compiling
or linking shader programs" hint, and `shader_compile` / `cache_miss` events
at the same moment confirm it; the list of compile times beside the
`aetherstar:severe-frame` times shows *which moment* of the song it was.

### Reading it

Open the `.json` in <https://ui.perfetto.dev> (Open trace file), or in
`chrome://tracing`, or DevTools > Performance > Load profile.

- Search for **`aetherstar:severe-frame`**: one span per frame of 50 ms or
  more, on the renderer main thread, placed exactly where the slow frame was.
  `aetherstar:trace-start` / `aetherstar:trace-stop` mark the ends. The same
  frames are in the sidecar's `markers` with wall-clock times, and the report's
  `longFrameDetails[].atMs` is relative to the recording's start, so the three
  line up.
- On the **`CrRendererMain`** track under the span: `ThreadControllerImpl::RunTask`
  is each task and what it contains. A long task with `MajorGC`, `MinorGC`,
  `V8.GC_*` or `CppGC.*` inside is garbage collection; a long task with nothing
  inside, or a gap, points at the thread not running (the OS) or waiting.
- **GPU**: `CrGpuMain` (GPU process), `VizCompositorThread`,
  `DisplayScheduler::DrawAndSwap`, `GpuChannel::Flush`, `Graphics.Pipeline.*`;
  the renderer's `Compositor` thread for `cc` work.
- **Video**: `VideoDecoderStream::Decode`, `VideoFrameSubmitter::OnBeginFrame`,
  and the `Media` and `VideoFrameCompositor` threads.

Perfetto may list a `json_parser_failure` under *Info and stats*. It is
Chromium's legacy "step" events (`ph: "T"`, from `Graphics.Pipeline.DrawAndSwap`),
which Perfetto does not read; everything else loads. The "overlapping complete
event" notice is harmless as well.

### What is recorded

Every category below exists in Electron 37.10.3 (`contentTracing.getCategories()`
lists 288; `start()` re-checks against the running build and reports any it
had to leave out, because Chromium accepts a misspelt name without complaint).

| Area | Categories (standard preset) |
| --- | --- |
| Main thread, all tasks | `toplevel` |
| Scheduler | `scheduler`, `scheduler.long_tasks`, `renderer.scheduler` |
| V8 / garbage collection / JS | `v8`, `v8.execute`, `cppgc` |
| Blink and rendering | `blink`, `blink.user_timing` (our marks), `devtools.timeline` |
| Compositor and GPU | `cc`, `viz`, `gpu`, `gpu.angle`, `graphics.pipeline` |
| GPU shader compiles | `disabled-by-default-skia.shaders` (`shader_compile`, `cache_miss`, `driver_link_program`; a few hundred events) |
| Video and audio | `media`, `audio`, `webaudio` |

Measured on a 1080p VP9 video plus WebGL/canvas page, `toplevel` is the largest
(about 1.3 MB/s); `cc`, `viz`, `gpu` and `graphics.pipeline` a few hundred KB/s
each. `scheduler` produced no events there, and `audio`/`webaudio` only produce
events while sound plays. Left out on purpose because they are huge on their
own: `disabled-by-default-v8.gc` (14 MB in 3 s on an allocation-heavy page) and
`disabled-by-default-devtools.timeline.frame` (16 MB in 3 s).

Environment variables for a launch (all optional):

| Variable | Meaning | Default |
| --- | --- | --- |
| `AETHERSTAR_TRACE_PRESET` | `standard`, or `deep` (adds the detailed GC phases, `sequence_manager`, `ipc`, `latency`, `input`; several times larger) | `standard` |
| `AETHERSTAR_TRACE_BUFFER_MB` | Chromium's ring buffer, 2-128. The JSON came out at 3-4.5 times this (4 MB gave 18 MB, 12 MB gave 40 MB) | 16 (a file of roughly 50-70 MB) |
| `AETHERSTAR_TRACE_MAX_SECONDS` | Automatic stop of a forgotten trace, 10-3600 | 300 |
| `AETHERSTAR_TRACE_KEEP` | Traces kept in the folder, 1-100 | 8 |

### After a restart: what the GPU cache does and does not cover

Observed on a real machine: a song restarted from the pause menu plays the same
stretch with a worst frame of 17 ms instead of 50+, but after restarting the
*program* the stalls are back, although the `GPUCache` folder fills up. Both are
the same fact: the GPU process keeps every shader program it has built for as
long as it lives, and Chromium's on-disk cache only covers part of building one.

Checked with the Electron this app ships (37.10.3), launching the same
test page four times with one user-data folder and tracing `gpu.angle` and
`disabled-by-default-skia.shaders`:

- ANGLE's disk cache **is** read after a restart: its translations (`ShaderTranslateTask::run`)
  went from 24 on the first launch to 2 on every later one, and `driver_compile_shader`
  from 22 ms to 3 ms.
- Skia's own cache is **not** served from disk: `cache_miss` was 14 on every launch,
  and the 14 `shader_compile`s (and their `driver_link_program`) ran each time.
- What remains is the backend's own work: on that machine's Vulkan backend, pipeline
  creation (`ProgramExecutableVk::warmUpGraphicsPipelineCache`, ~80-100 ms for 15 programs).
  On Windows/Direct3D 11 the equivalent is the driver turning ANGLE's shader into GPU code
  when the program is created, which Chromium's cache does not hold (Windows' own D3D
  shader cache and the graphics driver's may, or may not).

So the cost is **per launch**, and it has to be paid before the song:
`AppRasterWarmUp` (mounted in `App.tsx`) runs the raster warm-up when the app starts,
on the boot and menu screens, and the lanes' own copy becomes a no-op. The other
warm-ups (the hit words and sparks per lane, the GPU burst canvas) still run when a
song opens, in the lead-in.

To see it on your machine, trace a song twice from a fresh launch each time (Ctrl+Shift+F10
before the first note, stop after the first lines) and compare:

```
node scripts/compare-traces.cjs <first-launch.json> <second-launch.json>
```

It prints the shader-related events of both side by side and says whether the
translations were served from disk (the number of `ShaderTranslateTask::run`-style
events falling), whether Skia's `cache_miss` count fell, how many programs were built
each time, and the GPU process's longest task. Event names differ by backend, so the
table lists whatever shader events your trace has: that is where to look for the
Direct3D equivalent of what is left.

### The glow budget

The first-note stalls turned out to be the GPU compiling a shader program per
blur radius it meets for the first time (36-61 ms each). The game's glows used
fourteen different radii (2, 3, 6, 8, 9, 10, 12, 14, 16, 18, 22, 26, 34 and 44 px),
so each was a place for a first note to hitch and each had to be warmed up. They
now use three, from one table, `src/design/glow.ts`:

| Name | px | Used for |
| --- | --- | --- |
| `tight` | 4 | dark legibility halos (hit word, combo, lyrics), the note pill's own shadow, the CSS fallback sparks |
| `glow` | 14 | a cleared note (an Excellent is the same radius with a 3 px spread, a Good the same at 65 % strength), the pitch rule, the hit word's colour |
| `wide` | 32 | a golden note, the pitch rule locked on a note, a golden hit word, the active lyric syllable |

Where a glow could be a gradient it is one, which adds no blur program at all:
the sustain spark's halo and its trailing sparks, and the pitch tip (which was a
`filter: drop-shadow()` on the one element that moves every frame). Tried and
rejected: the hit word's colour as a radial-gradient aura behind it. Rendered
beside the old glow it reads as a visible ellipse instead of a glow that hugs
the letters, so the word keeps a text-shadow at the shared `glow` radius.

`src/design/__tests__/glowBudget.test.ts` enforces it: a new radius in the
gameplay stylesheet or in the game/lyrics code, a `filter: blur()` or
`drop-shadow()` there, or the stylesheet and the table disagreeing, fails the
build. Add a radius to the table only as a design decision, and add it to the
warm-up (`src/game/warmup/RasterWarmUp.tsx`). The one exception is the lyric
box's static 90 px drop shadow, painted once when the song opens, listed in the
test with its reason; it is the next candidate if a trace ever shows it.

Changes you can see, all on purpose: the active lyric syllable's glow is 32 px
instead of 44; a golden note's glow 32 instead of 26; an Excellent's 14 px
(3 px spread) instead of 22; the sustain spark and the pitch tip glow with a
gradient falloff instead of a blur.

### Limits

- **Overhead.** Tracing is not free: on a CPU-bound software-rendered test page
  the frame time was 3-4% higher while tracing (three runs). Not measured on
  real Windows hardware, so compare a traced run only with another traced run,
  and treat it as a way to find *what* happened, not as a measurement of how
  smooth the game is.
- **Size.** The standard preset writes about 4 MB of JSON per second of buffer
  contents; the ring buffer bounds it, so a trace is tens of MB, not more.
  Events older than the buffer are gone: a ring buffer is per-thread chunks, so
  the oldest edge of the trace is ragged and an old marker can be missing (the
  sidecar still has every severe frame).
- **Not visible.** Our own native threads (the pitch detector) are not Chromium
  threads and do not appear. The in-app report's `marks` and the CPU log cover them.
- **Stopping stalls.** Writing the trace takes seconds and the game may stutter
  meanwhile; never measure anything in that window.
- Nothing is traced until the key is pressed, and the recorder is only loaded
  then: an app that never traces pays for five IPC handlers.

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
