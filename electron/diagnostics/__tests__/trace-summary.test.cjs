// @vitest-environment node
// describe/expect/it come from Vitest's globals (vite.config.ts test.globals: true)
const { summarizeTrace, formatSummary, SEVERE_FRAME } = require('../trace-summary.cjs')

const RENDERER = { pid: 100, tid: 1 }
const GPU = { pid: 200, tid: 2 }
const VIZ = { pid: 200, tid: 3 }

const meta = [
  { ph: 'M', name: 'process_name', pid: 100, args: { name: 'Renderer' } },
  { ph: 'M', name: 'process_name', pid: 200, args: { name: 'GPU Process' } },
  { ph: 'M', name: 'thread_name', ...RENDERER, args: { name: 'CrRendererMain' } },
  { ph: 'M', name: 'thread_name', ...GPU, args: { name: 'CrGpuMain' } },
  { ph: 'M', name: 'thread_name', ...VIZ, args: { name: 'VizCompositorThread' } },
]

const x = (thread, ts, dur, name, cat = 'toplevel') => ({ ph: 'X', ...thread, ts, dur, name, cat })
/** A severe frame as performance.measure becomes it in a trace: an async begin and end. */
const severe = (start, end, id = '0x1') => [
  { ph: 'b', ...RENDERER, ts: start, name: SEVERE_FRAME, cat: 'blink.user_timing', id },
  { ph: 'e', ...RENDERER, ts: end, name: SEVERE_FRAME, cat: 'blink.user_timing', id },
]

// All times in microseconds; the frame is 1,000,000 .. 1,066,700 (66.7 ms).
const FRAME = [1_000_000, 1_066_700]

describe('summarizeTrace', () => {
  it('reads the stall in the screenshot: GPU stuck waiting on shader program links, renderer main idle', () => {
    const events = [
      ...meta,
      // The renderer main thread: regular tasks, then nothing for the length of the frame.
      x(RENDERER, 960_000, 2_000, 'ThreadControllerImpl::RunTask'),
      x(RENDERER, 1_068_000, 2_000, 'ThreadControllerImpl::RunTask'),
      // The GPU main thread: one task from before the frame to after it.
      x(GPU, 985_000, 90_000, 'ThreadControllerImpl::RunTask'),
      x(GPU, 985_000, 90_000, 'Scheduler::RunTask'),
      x(GPU, 985_000, 90_000, 'RasterDecoderImpl::DoEndRasterCHROMIUM::Flush'),
      x(GPU, 1_010_000, 37_000, 'Program::MainLinkLoadEvent::wait', 'gpu.angle'),
      x(GPU, 1_050_000, 22_000, 'Program::MainLinkLoadEvent::wait', 'gpu.angle'),
      x(GPU, 1_012_000, 30_000, 'shader_compile', 'disabled-by-default-skia.shaders'),
      x(GPU, 1_012_000, 1_000, 'cache_miss', 'disabled-by-default-skia.shaders'),
      ...severe(...FRAME),
    ]
    const summary = summarizeTrace({ traceEvents: events })

    expect(summary.severeFrames).toHaveLength(1)
    const frame = summary.severeFrames[0]
    expect(frame.durationMs).toBe(66.7)
    expect(frame.rendererMain.idlePercent).toBe(100)
    expect(frame.gpuMain.longestTask.ms).toBe(90)
    expect(frame.gpuMain.longestTask.startsBeforeFrameMs).toBe(15)
    expect(frame.gpuMain.longestTask.chain[0]).toMatch(/^Scheduler::RunTask/)
    expect(frame.gpuMain.programLinkWaitMs).toBe(59)
    expect(frame.gpuMain.shaderCompilesInside).toBe(1)
    expect(frame.gpuMain.cacheMissesInside).toBe(1)
    expect(frame.shaderCompiles.count).toBe(1)
    expect(frame.hints[0]).toMatch(/compiling or linking shader programs/)
    expect(frame.hints[0]).toMatch(/59 ms of it/)
    expect(frame.hints.join(' ')).toMatch(/renderer main thread was idle 100%/)
    expect(frame.hints.join(' ')).toMatch(/waits for the compositor, which waits for the GPU/)
    expect(summary.shaders).toMatchObject({ compiles: 1, cacheMisses: 1 })
  })

  it('also reads a stall from Skia compile events alone, and says when the task began inside the frame', () => {
    const events = [
      ...meta,
      x(GPU, 1_010_000, 70_000, 'ThreadControllerImpl::RunTask'),
      x(GPU, 1_012_000, 50_000, 'shader_compile', 'disabled-by-default-skia.shaders'),
      ...severe(...FRAME),
    ]
    const summary = summarizeTrace(events)
    expect(summary.severeFrames[0].gpuMain.longestTask.startsBeforeFrameMs).toBe(-10)
    expect(summary.severeFrames[0].hints[0]).toMatch(/50 ms of it compiling or linking/)
    expect(formatSummary(summary)).toMatch(/began 10 ms into the frame/)
  })

  it('names a busy renderer main thread and the script inside it', () => {
    const events = [
      ...meta,
      x(RENDERER, 1_000_000, 90_000, 'ThreadControllerImpl::RunTask'),
      x(RENDERER, 1_000_000, 90_000, 'FunctionCall', 'devtools.timeline'),
      x(RENDERER, 1_000_000, 89_000, 'v8.run', 'v8'),
      ...severe(...FRAME),
    ]
    const frame = summarizeTrace(events).severeFrames[0]
    expect(frame.rendererMain.idlePercent).toBe(0)
    expect(frame.rendererMain.longestTasks[0].ms).toBe(90)
    expect(frame.hints.join(' ')).toMatch(/busy: one 90 ms task \(.*FunctionCall.*v8\.run/)
    expect(frame.hints.join(' ')).not.toMatch(/shader/)
  })

  it('names garbage collection when it fills the frame', () => {
    const events = [
      ...meta,
      x(RENDERER, 1_000_000, 4_000, 'ThreadControllerImpl::RunTask'),
      x(RENDERER, 1_010_000, 40_000, 'MajorGC', 'devtools.timeline,v8'),
      x(RENDERER, 1_052_000, 2_000, 'ThreadControllerImpl::RunTask'),
      ...severe(...FRAME),
    ]
    const summary = summarizeTrace(events)
    expect(summary.gc.totalMs).toBe(40)
    expect(summary.severeFrames[0].gc).toEqual([{ name: 'MajorGC', ms: 40 }])
    expect(summary.severeFrames[0].hints.join(' ')).toMatch(/Garbage collection ran 40 ms \(MajorGC\)/)
  })

  it('points at the OS when nothing at all was running', () => {
    const events = [...meta, x(RENDERER, 900_000, 2_000, 'ThreadControllerImpl::RunTask'), x(GPU, 900_000, 1_000, 'ThreadControllerImpl::RunTask'), ...severe(...FRAME)]
    const text = summarizeTrace(events).severeFrames[0].hints.join(' ')
    expect(text).toMatch(/idle 100%/)
    expect(text).toMatch(/power mode, other programs/)
  })

  it('pairs begin/end slices as well as complete ones', () => {
    const events = [
      ...meta,
      { ph: 'B', ...RENDERER, ts: 1_000_000, name: 'ThreadControllerImpl::RunTask' },
      { ph: 'E', ...RENDERER, ts: 1_060_000 },
      ...severe(...FRAME),
    ]
    expect(summarizeTrace(events).severeFrames[0].rendererMain.busyMs).toBe(60)
  })

  it('handles several slow frames, each with its own id, and a frame whose end is gone', () => {
    const events = [
      ...meta,
      ...severe(1_000_000, 1_060_000, '0xa'),
      ...severe(2_000_000, 2_070_000, '0xb'),
      { ph: 'b', ...RENDERER, ts: 3_000_000, name: SEVERE_FRAME, id: '0xc' },
    ]
    const frames = summarizeTrace(events).severeFrames
    expect(frames.map((f) => f.durationMs)).toEqual([60, 70, 0])
    expect(frames[2].open).toBe(true)
    expect(formatSummary(summarizeTrace(events))).toMatch(/end not in the trace/)
  })

  it('says so when the trace holds no slow frame, instead of printing nothing', () => {
    const summary = summarizeTrace({ traceEvents: [...meta, x(RENDERER, 1, 10, 'ThreadControllerImpl::RunTask')] })
    expect(summary.severeFrames).toEqual([])
    expect(summary.note).toMatch(/No aetherstar:severe-frame/)
    expect(formatSummary(summary)).toMatch(/No aetherstar:severe-frame/)
  })

  it('does not fail on an empty or odd trace', () => {
    expect(summarizeTrace([]).severeFrames).toEqual([])
    expect(summarizeTrace({}).trace.events).toBe(0)
    expect(summarizeTrace({ traceEvents: [null, 3, { ph: 'X' }] }).severeFrames).toEqual([])
  })

  it('prints one readable report', () => {
    const events = [
      ...meta,
      x(GPU, 985_000, 90_000, 'ThreadControllerImpl::RunTask'),
      x(GPU, 1_010_000, 60_000, 'Program::MainLinkLoadEvent::wait', 'gpu.angle'),
      ...severe(...FRAME),
    ]
    const text = formatSummary(summarizeTrace(events))
    expect(text).toMatch(/^Trace: \d+ events/)
    expect(text).toMatch(/Severe frame 1: 66\.7 ms/)
    expect(text).toMatch(/gpu main: longest task 90 ms/)
    expect(text).toMatch(/=> The GPU process sat in one 90 ms task, 60 ms of it compiling or linking shader programs/)
  })
})

describe('what was painted, and the page marks, around a slow frame', () => {
  const paint = (ts, rect, layerId = 13, nodeName = 'DIV') => ({
    ph: 'X',
    ...RENDERER,
    ts,
    dur: 300,
    name: 'Paint',
    cat: 'devtools.timeline',
    args: { data: { clip: [rect.x, rect.y, rect.x + rect.w, rect.y, rect.x + rect.w, rect.y + rect.h, rect.x, rect.y + rect.h], layerId, nodeId: 7, nodeName } },
  })
  const mark = (ts, name) => ({ ph: 'R', ...RENDERER, ts, name, cat: 'blink.user_timing' })

  it('flags a rectangle that had not been painted earlier in the trace, and lists it first', () => {
    const lane = { x: 0, y: 600, w: 1200, h: 200 }
    const spark = { x: 480, y: 640, w: 96, h: 96 }
    const events = [
      ...meta,
      paint(100_000, lane), // painted long before, again just before the frame
      paint(700_000, lane),
      paint(900_000, spark, 21), // first appearance, inside the 400 ms before the frame
      paint(1_000_500, lane),
      x(GPU, 985_000, 90_000, 'ThreadControllerImpl::RunTask'),
      x(GPU, 1_010_000, 60_000, 'shader_compile', 'disabled-by-default-skia.shaders'),
      ...severe(...FRAME),
    ]
    const frame = summarizeTrace(events).severeFrames[0]
    expect(frame.painted.paints).toBe(3)
    expect(frame.painted.newRegions).toBe(1)
    expect(frame.painted.regions[0]).toMatchObject({ layer: 21, x: 480, y: 640, w: 96, h: 96, newInWindow: true, count: 1 })
    expect(frame.painted.regions[1]).toMatchObject({ layer: 13, w: 1200, h: 200, newInWindow: false, count: 2 })
    expect(frame.hints.join(' ')).toMatch(/painted for the first time in this trace in the 400 ms before: 96x96 at \(480, 640\) on layer 21/)
    const text = formatSummary(summarizeTrace(events))
    expect(text).toMatch(/NEW layer 21 96x96 at \(480, 640\)/)
  })

  it('widens or narrows the look-back with paintBefore', () => {
    const events = [...meta, paint(900_000, { x: 1, y: 2, w: 3, h: 4 }), ...severe(...FRAME)]
    expect(summarizeTrace(events, { paintBefore: 400 }).severeFrames[0].painted.paints).toBe(1)
    expect(summarizeTrace(events, { paintBefore: 50 }).severeFrames[0].painted.paints).toBe(0)
  })

  it('lists the page marks around the frame with their offsets, and which layers were rastered', () => {
    const events = [
      ...meta,
      mark(681_000, 'aetherstar:hit:awful'),
      mark(900_000, 'aetherstar:sfx:hitBad'),
      mark(1_072_000, 'aetherstar:hit:good'),
      mark(5_000_000, 'aetherstar:hit:epic'), // far away
      { ph: 'X', ...RENDERER, ts: 950_000, dur: 400, name: 'RasterTask', cat: 'cc', args: { tileData: { layerId: 13 } } },
      { ph: 'X', ...RENDERER, ts: 960_000, dur: 600, name: 'RasterTask', cat: 'cc', args: { tileData: { layerId: 13 } } },
      { ph: 'X', ...RENDERER, ts: 970_000, dur: 100, name: 'RasterTask', cat: 'cc', args: { tileData: { layerId: 4 } } },
      ...severe(...FRAME),
    ]
    const frame = summarizeTrace(events).severeFrames[0]
    expect(frame.pageMarks).toEqual(['hit:awful -319ms', 'sfx:hitBad -100ms', 'hit:good +72ms'])
    expect(frame.rasterLayers).toEqual([
      { layer: 13, tasks: 2, ms: 1 },
      { layer: 4, tasks: 1, ms: 0.1 },
    ])
    expect(formatSummary(summarizeTrace(events))).toMatch(/page marks: hit:awful -319ms, sfx:hitBad -100ms, hit:good \+72ms/)
  })

  it('copes with paints that have no rectangle', () => {
    const events = [...meta, { ph: 'X', ...RENDERER, ts: 950_000, dur: 10, name: 'Paint', args: { data: {} } }, ...severe(...FRAME)]
    expect(summarizeTrace(events).severeFrames[0].painted).toMatchObject({ paints: 0, newRegions: 0, regions: [] })
  })
})
