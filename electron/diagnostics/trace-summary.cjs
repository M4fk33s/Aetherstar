// Reads a Chromium trace (Chrome JSON format, as trace-recorder.cjs writes it) and
// answers the question the recorder exists for: what was every thread doing while
// the page saw a slow frame?
//
// A 50-70 MB trace is not something to read by hand or paste into a message.
// This turns it into a screenful per severe frame (`aetherstar:severe-frame`):
// what the renderer main thread was doing (or that it was doing nothing), the
// longest task of the GPU process and how much of it was waiting on shader
// program links, shader compiles that Skia logged, garbage collection, and the
// display compositor and video decoder -- plus a plain-words hint at the likeliest
// cause. The hint is a hint: it is derived from the numbers printed under it, and
// those are the evidence.
//
// Besides the threads it lists what was *painted* shortly before each slow frame (Blink's `Paint` events
// carry the on-screen rectangle and the compositor layer) and which regions had not been painted earlier in the
// trace -- a first-time effect shows up there as a rectangle where something new appeared -- and the page's own
// marks (`aetherstar:hit:good`, `aetherstar:sfx:hitGood`, ...) around the frame.
//
//   node scripts/summarize-trace.cjs <trace.json> [--before 100] [--after 50] [--paint 400] [--json]
'use strict'

const SEVERE_FRAME = 'aetherstar:severe-frame'
const SHADER_NAMES = new Set(['shader_compile', 'driver_compile_shader', 'driver_link_program', 'cache_miss'])
const PROGRAM_WAIT = /MainLinkLoadEvent|MainLinkLoad|LinkLoad/
const GC_NAME = /^(MajorGC|MinorGC|V8\.GC|CppGC|BlinkGC|V8\.GCScavenger|V8\.GCCompactor)/

const round1 = (n) => Math.round(n * 10) / 10
const ms = (us) => round1(us / 1000)

/** Complete slices ('X', and B/E pairs) with their thread, from a flat event list. */
function collectSlices(events) {
  const threadNames = new Map()
  const processNames = new Map()
  const open = new Map() // "pid:tid" -> stack of B events
  const slices = []
  const async = []
  for (const e of events) {
    if (!e || typeof e !== 'object') continue
    if (e.ph === 'M') {
      if (e.name === 'thread_name') threadNames.set(`${e.pid}:${e.tid}`, e.args && e.args.name)
      else if (e.name === 'process_name') processNames.set(e.pid, e.args && e.args.name)
      continue
    }
    if (e.ph === 'X' && typeof e.ts === 'number') {
      slices.push({ pid: e.pid, tid: e.tid, ts: e.ts, dur: e.dur || 0, name: e.name || '', cat: e.cat || '', args: e.args })
    } else if (e.ph === 'B') {
      const key = `${e.pid}:${e.tid}`
      if (!open.has(key)) open.set(key, [])
      open.get(key).push(e)
    } else if (e.ph === 'E') {
      const stack = open.get(`${e.pid}:${e.tid}`)
      const begin = stack && stack.pop()
      if (begin) slices.push({ pid: begin.pid, tid: begin.tid, ts: begin.ts, dur: Math.max(0, e.ts - begin.ts), name: begin.name || '', cat: begin.cat || '', args: begin.args })
    } else if (e.ph === 'b' || e.ph === 'e' || e.ph === 'n' || e.ph === 'S' || e.ph === 'F') {
      async.push(e)
    }
  }
  return { slices, async, threadNames, processNames }
}

/** The severe-frame spans: async begin/end pairs (what performance.measure becomes), or a lone instant. */
function severeFrames(events, async) {
  const begins = new Map()
  const frames = []
  for (const e of async) {
    if (e.name !== SEVERE_FRAME) continue
    const id = JSON.stringify([e.id, e.id2, e.pid])
    if (e.ph === 'b' || e.ph === 'S') begins.set(id, e)
    else if ((e.ph === 'e' || e.ph === 'F') && begins.has(id)) {
      const begin = begins.get(id)
      begins.delete(id)
      frames.push({ pid: begin.pid, tid: begin.tid, start: begin.ts, end: e.ts })
    }
  }
  // A begin whose end fell off the ring buffer: keep what is known.
  for (const begin of begins.values()) frames.push({ pid: begin.pid, tid: begin.tid, start: begin.ts, end: begin.ts, open: true })
  return frames.sort((a, b) => a.start - b.start)
}

/** Marks the page put in the trace (trace-start/stop), in order. */
function pageMarks(events) {
  return events.filter((e) => e && typeof e.name === 'string' && e.name.startsWith('aetherstar:') && e.name !== SEVERE_FRAME && e.ph !== 'e').map((e) => ({ name: e.name, ts: e.ts }))
}

/** Per thread: top-level slices, and for each slice what is nested in it, by sorting and sweeping once. */
function indexThreads(slices) {
  const byThread = new Map()
  for (const s of slices) {
    const key = `${s.pid}:${s.tid}`
    if (!byThread.has(key)) byThread.set(key, [])
    byThread.get(key).push(s)
  }
  for (const list of byThread.values()) {
    list.sort((a, b) => a.ts - b.ts || b.dur - a.dur)
    const stack = []
    for (const s of list) {
      while (stack.length && stack[stack.length - 1].ts + stack[stack.length - 1].dur <= s.ts) stack.pop()
      s.depth = stack.length
      stack.push(s)
    }
  }
  return byThread
}

function overlaps(s, from, to) {
  return s.ts < to && s.ts + s.dur > from
}

/** Union length of intervals clipped to [from, to]. */
function busyWithin(list, from, to) {
  let busy = 0
  let cursor = from
  for (const s of list) {
    if (s.depth !== 0 || !overlaps(s, from, to)) continue
    const a = Math.max(cursor, s.ts, from)
    const b = Math.min(to, s.ts + s.dur)
    if (b > a) {
      busy += b - a
      cursor = b
    }
  }
  return busy
}

/** The chain of nested slices under `slice` that carry most of its time. */
function heavyChain(list, slice) {
  const chain = []
  let current = slice
  for (let depth = 0; depth < 12; depth += 1) {
    const children = list.filter((c) => c.depth === current.depth + 1 && c.ts >= current.ts && c.ts + c.dur <= current.ts + current.dur + 1)
    if (children.length === 0) break
    const heaviest = children.reduce((a, b) => (b.dur > a.dur ? b : a))
    if (heaviest.dur < slice.dur * 0.4) break
    chain.push(`${heaviest.name} ${ms(heaviest.dur)}ms`)
    current = heaviest
  }
  return chain
}

/** The on-screen rectangle of a Paint event's clip quad, or null. */
function clipRect(args) {
  const clip = args && args.data && args.data.clip
  if (!Array.isArray(clip) || clip.length < 8) return null
  const xs = [clip[0], clip[2], clip[4], clip[6]]
  const ys = [clip[1], clip[3], clip[5], clip[7]]
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x: Math.round(x), y: Math.round(y), w: Math.round(Math.max(...xs) - x), h: Math.round(Math.max(...ys) - y) }
}

/** Paint events with a rectangle, and when each region (layer + rectangle) was first painted in the trace. */
function indexPaints(slices) {
  const paints = []
  const firstSeen = new Map()
  for (const s of slices) {
    if (s.name !== 'Paint') continue
    const rect = clipRect(s.args)
    if (!rect) continue
    const layerId = s.args.data.layerId
    const key = `${layerId}|${rect.x},${rect.y},${rect.w},${rect.h}`
    paints.push({ ts: s.ts, dur: s.dur, key, layerId, rect, nodeName: s.args.data.nodeName })
    if (!firstSeen.has(key) || s.ts < firstSeen.get(key)) firstSeen.set(key, s.ts)
  }
  return { paints, firstSeen }
}

function summarizeTrace(trace, { before = 100, after = 50, top = 5, paintBefore = 400 } = {}) {
  const events = Array.isArray(trace) ? trace : trace.traceEvents || []
  const { slices, async, threadNames, processNames } = collectSlices(events)
  const byThread = indexThreads(slices)
  const timed = events.filter((e) => e && typeof e.ts === 'number' && e.ph !== 'M')
  const traceStart = timed.reduce((m, e) => Math.min(m, e.ts), Infinity)
  const traceEnd = timed.reduce((m, e) => Math.max(m, e.ts + (e.dur || 0)), -Infinity)

  const threadsNamed = (name, pid = null) =>
    [...byThread.entries()].filter(([key, list]) => threadNames.get(key) === name && (pid === null || list[0].pid === pid)).map(([key, list]) => ({ key, list }))
  const gpuThreads = threadsNamed('CrGpuMain')
  const vizThreads = threadsNamed('VizCompositorThread')
  const shaderSlices = slices.filter((s) => SHADER_NAMES.has(s.name) || (s.cat && s.cat.includes('skia.shaders')))
  const gcSlices = slices.filter((s) => GC_NAME.test(s.name) && s.dur > 0)

  const frames = severeFrames(events, async)
  const marks = pageMarks(events)
  const { paints, firstSeen } = indexPaints(slices)
  const rasterTasks = slices.filter((s) => s.name === 'RasterTask' && s.args && s.args.tileData)

  const out = {
    trace: {
      events: events.length,
      spanMs: traceEnd > traceStart ? ms(traceEnd - traceStart) : 0,
      processes: [...new Set(processNames.values())].filter(Boolean).sort(),
      categories: trace && trace.metadata && trace.metadata['trace-config'] ? undefined : undefined,
    },
    marks: marks.map((m) => ({ name: m.name, atMs: ms(m.ts - traceStart) })),
    shaders: {
      events: shaderSlices.length,
      compiles: shaderSlices.filter((s) => s.name === 'shader_compile').length,
      cacheMisses: shaderSlices.filter((s) => s.name === 'cache_miss').length,
      // Each compile, when it ran and how long it took: the list to compare with the slow frames.
      timeline: shaderSlices
        .filter((s) => s.name === 'shader_compile')
        .sort((a, b) => a.ts - b.ts)
        .slice(0, 60)
        .map((s) => ({ atMs: ms(s.ts - traceStart), ms: ms(s.dur) })),
    },
    gc: {
      events: gcSlices.length,
      totalMs: ms(gcSlices.filter((s) => s.name === 'MajorGC' || s.name === 'MinorGC').reduce((n, s) => n + s.dur, 0)),
      longest: gcSlices
        .slice()
        .sort((a, b) => b.dur - a.dur)
        .slice(0, top)
        .map((s) => ({ name: s.name, ms: ms(s.dur), atMs: ms(s.ts - traceStart) })),
    },
    severeFrames: [],
    note: frames.length === 0 ? `No ${SEVERE_FRAME} in the trace (it was not recording when the slow frame happened, or the ring buffer no longer holds it).` : undefined,
  }

  for (const frame of frames) {
    const from = frame.start - before * 1000
    const to = Math.max(frame.end, frame.start) + after * 1000
    const span = Math.max(1, frame.end - frame.start)

    const rendererMain = threadsNamed('CrRendererMain', frame.pid)[0] || threadsNamed('CrRendererMain')[0]
    const renderer = { found: Boolean(rendererMain) }
    if (rendererMain) {
      const inFrame = rendererMain.list.filter((s) => overlaps(s, frame.start, frame.end))
      const busy = busyWithin(rendererMain.list, frame.start, frame.end)
      const tasks = inFrame.filter((s) => s.depth === 0).sort((a, b) => b.dur - a.dur)
      Object.assign(renderer, {
        busyMs: ms(busy),
        idleMs: ms(span - busy),
        idlePercent: Math.round(((span - busy) / span) * 100),
        longestTasks: tasks.slice(0, top).map((s) => ({ name: s.name, ms: ms(s.dur), atMs: ms(s.ts - traceStart), chain: heavyChain(rendererMain.list, s) })),
      })
    }

    const gpu = { found: gpuThreads.length > 0 }
    if (gpuThreads.length) {
      let best = null
      for (const { list } of gpuThreads) {
        for (const s of list) {
          if (s.depth !== 0 || !overlaps(s, from, to)) continue
          if (!best || s.dur > best.slice.dur) best = { slice: s, list }
        }
      }
      if (best) {
        const { slice, list } = best
        const inside = list.filter((s) => s.ts >= slice.ts && s.ts + s.dur <= slice.ts + slice.dur + 1)
        const programWait = inside.filter((s) => PROGRAM_WAIT.test(s.name) && s.name.includes('wait')).reduce((n, s) => n + s.dur, 0)
        const names = inside.filter((s) => SHADER_NAMES.has(s.name) || s.name === 'shader_compile')
        Object.assign(gpu, {
          longestTask: { ms: ms(slice.dur), atMs: ms(slice.ts - traceStart), startsBeforeFrameMs: ms(frame.start - slice.ts), chain: heavyChain(list, slice) },
          programLinkWaitMs: ms(programWait),
          shaderCompilesInside: inside.filter((s) => s.name === 'shader_compile').length,
          shaderCompileMsInside: ms(inside.filter((s) => s.name === 'shader_compile').reduce((n, s) => n + s.dur, 0)),
          cacheMissesInside: names.filter((s) => s.name === 'cache_miss').length,
        })
      }
    }

    const shadersNear = shaderSlices.filter((s) => s.name === 'shader_compile' && overlaps(s, from, to))
    const gcNear = gcSlices.filter((s) => overlaps(s, from, to) && s.dur >= 500).sort((a, b) => b.dur - a.dur)
    const drawAndSwap = vizThreads.flatMap(({ list }) => list.filter((s) => /DrawAndSwap/.test(s.name) && overlaps(s, from, to)))
    const decode = slices.filter((s) => /VideoDecoderStream::Decode|VideoDecoder.*Decode/.test(s.name) && overlaps(s, from, to))

    const detail = {
      atMs: ms(frame.start - traceStart),
      durationMs: ms(frame.end - frame.start),
      open: frame.open || undefined,
      rendererMain: renderer,
      gpuMain: gpu,
      shaderCompiles: { count: shadersNear.length, totalMs: ms(shadersNear.reduce((n, s) => n + s.dur, 0)) },
      gc: gcNear.slice(0, top).map((s) => ({ name: s.name, ms: ms(s.dur) })),
      displayCompositor: { drawAndSwapMaxMs: drawAndSwap.length ? ms(Math.max(...drawAndSwap.map((s) => s.dur))) : 0 },
      video: { decodeMaxMs: decode.length ? ms(Math.max(...decode.map((s) => s.dur))) : 0 },
    }
    // What was painted just before and during the frame, new regions first.
    const paintFrom = frame.start - paintBefore * 1000
    const inWindow = paints.filter((p) => p.ts >= paintFrom && p.ts <= frame.end)
    const groups = new Map()
    for (const p of inWindow) {
      const group = groups.get(p.key) || { layerId: p.layerId, rect: p.rect, nodeName: p.nodeName, count: 0, ms: 0, firstAtMs: ms(firstSeen.get(p.key) - traceStart) }
      group.count += 1
      group.ms += p.dur
      groups.set(p.key, group)
    }
    const regions = [...groups.values()].map((g) => ({
      layer: g.layerId,
      ...g.rect,
      node: g.nodeName,
      count: g.count,
      ms: ms(g.ms),
      firstPaintedAtMs: g.firstAtMs,
      // Not painted before the window opened: something appeared here.
      newInWindow: firstSeen.get(`${g.layerId}|${g.rect.x},${g.rect.y},${g.rect.w},${g.rect.h}`) >= paintFrom,
    }))
    // New first; then the bigger ones. An unbounded clip (a root layer painted "everywhere") must not outrank real regions.
    const area = (r) => Math.min(r.w * r.h, 4_000_000)
    regions.sort((a, b) => Number(b.newInWindow) - Number(a.newInWindow) || area(b) - area(a))
    detail.painted = { windowMs: paintBefore, paints: inWindow.length, regions: regions.slice(0, 8), newRegions: regions.filter((r) => r.newInWindow).length }

    const rasterByLayer = new Map()
    for (const t of rasterTasks) {
      if (t.ts < paintFrom || t.ts > frame.end) continue
      const layer = t.args.tileData.layerId
      const entry = rasterByLayer.get(layer) || { layer, tasks: 0, ms: 0 }
      entry.tasks += 1
      entry.ms += t.dur
      rasterByLayer.set(layer, entry)
    }
    detail.rasterLayers = [...rasterByLayer.values()].sort((a, b) => b.tasks - a.tasks).slice(0, 6).map((e) => ({ layer: e.layer, tasks: e.tasks, ms: ms(e.ms) }))

    // The page's own marks around it (hit, sound, note start...), offsets from the frame's start.
    detail.pageMarks = marks
      .filter((m) => m.ts >= paintFrom && m.ts <= frame.end + 100_000)
      .map((m) => `${m.name.slice('aetherstar:'.length)} ${m.ts >= frame.start ? '+' : ''}${Math.round((m.ts - frame.start) / 1000)}ms`)

    detail.hints = hintsFor(detail, span / 1000)
    out.severeFrames.push(detail)
  }
  return out
}

/** Plain-words readings of the numbers, most specific first. */
function hintsFor(frame, spanMs) {
  const hints = []
  const gpu = frame.gpuMain
  const renderer = frame.rendererMain
  const gpuTask = gpu && gpu.longestTask
  // Either the driver link wait (ANGLE) or Skia's own compile events, whichever the trace has: they overlap, so not their sum.
  const compileMs = gpu && gpuTask ? Math.max(gpu.programLinkWaitMs, gpu.shaderCompileMsInside) : 0
  if (gpuTask && gpuTask.ms >= Math.max(30, spanMs * 0.5) && compileMs >= gpuTask.ms * 0.3) {
    hints.push(
      `The GPU process sat in one ${gpuTask.ms} ms task, ${compileMs} ms of it compiling or linking shader programs ` +
        `(waiting on program links ${gpu.programLinkWaitMs} ms; ${gpu.shaderCompilesInside} Skia compile(s), ${gpu.cacheMissesInside} cache miss(es)): ` +
        'something was painted for the first time and the GPU built its shaders. Compare the "shader compiles" timeline with what was on screen.',
    )
  } else if (gpuTask && gpuTask.ms >= Math.max(30, spanMs * 0.5)) {
    hints.push(`The GPU process was inside one ${gpuTask.ms} ms task (${gpuTask.chain.join(' > ') || 'no detail recorded'}).`)
  }
  if (frame.gc.length && frame.gc[0].ms >= Math.max(10, spanMs * 0.25)) {
    hints.push(`Garbage collection ran ${frame.gc[0].ms} ms (${frame.gc[0].name}).`)
  }
  if (renderer && renderer.found && renderer.idlePercent !== undefined) {
    if (renderer.idlePercent >= 70) {
      hints.push(
        `The renderer main thread was idle ${renderer.idlePercent}% of the frame: it was not busy, it had nothing to do or was not given the chance` +
          (gpuTask && gpuTask.ms >= 30 ? ' (it waits for the compositor, which waits for the GPU).' : ' (look at the compositor and at the OS: power mode, other programs).'),
      )
    } else if (renderer.longestTasks && renderer.longestTasks[0] && renderer.longestTasks[0].ms >= spanMs * 0.5) {
      const task = renderer.longestTasks[0]
      hints.push(`The renderer main thread was busy: one ${task.ms} ms task (${task.chain.join(' > ') || task.name}).`)
    }
  }
  if (frame.painted && frame.painted.newRegions > 0 && (compileMs > 0 || (gpuTask && gpuTask.ms >= 30))) {
    const first = frame.painted.regions.filter((r) => r.newInWindow).slice(0, 3)
    hints.push(
      `Regions painted for the first time in this trace in the ${frame.painted.windowMs} ms before: ` +
        first.map((r) => `${r.w}x${r.h} at (${r.x}, ${r.y}) on layer ${r.layer}`).join('; ') +
        '. Compare with where the lane, the hit word, the spark and the score cards are on screen.',
    )
  }
  if (frame.video.decodeMaxMs >= 30) hints.push(`A video decode took ${frame.video.decodeMaxMs} ms.`)
  if (hints.length === 0) hints.push('No single cause stands out in the numbers; send the trace.')
  return hints
}

function formatSummary(summary) {
  const lines = []
  lines.push(`Trace: ${summary.trace.events} events, ${summary.trace.spanMs} ms`)
  lines.push(`Shaders: ${summary.shaders.compiles} compile(s), ${summary.shaders.cacheMisses} cache miss(es); GC: ${summary.gc.events} event(s), ${summary.gc.totalMs} ms in Major/MinorGC`)
  if (summary.shaders.timeline.length) lines.push(`  shader compiles at: ${summary.shaders.timeline.map((s) => `${s.atMs}ms(${s.ms}ms)`).join(' ')}`)
  if (summary.note) lines.push(summary.note)
  for (const [index, frame] of summary.severeFrames.entries()) {
    lines.push('')
    lines.push(`Severe frame ${index + 1}: ${frame.durationMs} ms at ${frame.atMs} ms into the trace${frame.open ? ' (end not in the trace)' : ''}`)
    const r = frame.rendererMain
    if (r.found) {
      lines.push(`  renderer main: busy ${r.busyMs} ms, idle ${r.idleMs} ms (${r.idlePercent}%)`)
      for (const task of r.longestTasks.slice(0, 3)) lines.push(`    task ${task.ms} ms @${task.atMs}: ${task.chain.join(' > ') || task.name}`)
    } else lines.push('  renderer main: thread not found in the trace')
    const g = frame.gpuMain
    if (g.longestTask) {
      const began =
        g.longestTask.startsBeforeFrameMs >= 0 ? `${g.longestTask.startsBeforeFrameMs} ms before the frame` : `${-g.longestTask.startsBeforeFrameMs} ms into the frame`
      lines.push(`  gpu main: longest task ${g.longestTask.ms} ms (began ${began}): ${g.longestTask.chain.join(' > ')}`)
      lines.push(`    program link wait ${g.programLinkWaitMs} ms; shader compiles inside ${g.shaderCompilesInside} (${g.shaderCompileMsInside} ms), cache misses ${g.cacheMissesInside}`)
    } else lines.push('  gpu main: no task near the frame')
    lines.push(`  shader compiles near the frame: ${frame.shaderCompiles.count} (${frame.shaderCompiles.totalMs} ms)`)
    lines.push(`  gc near the frame: ${frame.gc.length ? frame.gc.map((g2) => `${g2.name} ${g2.ms}ms`).join(', ') : 'none'}`)
    lines.push(`  display compositor DrawAndSwap max ${frame.displayCompositor.drawAndSwapMaxMs} ms; video decode max ${frame.video.decodeMaxMs} ms`)
    if (frame.pageMarks.length) lines.push(`  page marks: ${frame.pageMarks.join(', ')}`)
    const painted = frame.painted
    lines.push(`  painted in the ${painted.windowMs} ms before/during: ${painted.paints} paint(s), ${painted.newRegions} region(s) new to the trace`)
    for (const r of painted.regions.slice(0, 5)) {
      lines.push(`    ${r.newInWindow ? 'NEW ' : '    '}layer ${r.layer} ${r.w}x${r.h} at (${r.x}, ${r.y}) x${r.count}, ${r.ms} ms${r.node ? ` <${String(r.node).toLowerCase()}>` : ''}`)
    }
    if (frame.rasterLayers.length) lines.push(`  raster tasks by layer: ${frame.rasterLayers.map((l) => `${l.layer} x${l.tasks}`).join(', ')}`)
    for (const hint of frame.hints) lines.push(`  => ${hint}`)
  }
  return lines.join('\n')
}

module.exports = { summarizeTrace, formatSummary, collectSlices, severeFrames, SEVERE_FRAME }
