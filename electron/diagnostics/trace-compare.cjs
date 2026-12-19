// Compares two Chromium traces of the same song -- typically the first launch after a change (cold)
// and the next launch (warm) -- to answer "is the GPU shader cache actually used after a restart,
// and what does the first note still pay for?"
//
// The shader work shows up in a trace as a handful of event names that differ by graphics backend
// (Direct3D 11 on Windows, Vulkan elsewhere), so this does not hard-code a list: it takes every
// event that looks like shader work (translate, compile, link, program, pipeline, blob, cache)
// in the ANGLE and Skia categories, adds them up by name for each trace, and prints them side by
// side. The few that mean something specific get a plain-words line above the table.
//
//   node scripts/compare-traces.cjs <cold.json> <warm.json>
'use strict'

const { collectSlices } = require('./trace-summary.cjs')

const ms = (us) => Math.round(us / 100) / 10
const SHADERISH = /shader|program|compile|link|translate|pipeline|blob|cache|hlsl|d3d|dxbc|spirv/i

function shaderEvents(trace) {
  const events = Array.isArray(trace) ? trace : trace.traceEvents || []
  const { slices, threadNames } = collectSlices(events)
  const byName = new Map()
  for (const s of slices) {
    const cat = String(s.cat || '')
    const wanted = cat.includes('angle') || cat.includes('skia.shaders') || (cat.includes('gpu') && SHADERISH.test(s.name))
    if (!wanted || !SHADERISH.test(s.name)) continue
    const entry = byName.get(s.name) || { name: s.name, count: 0, totalUs: 0, maxUs: 0 }
    entry.count += 1
    entry.totalUs += s.dur
    entry.maxUs = Math.max(entry.maxUs, s.dur)
    byName.set(s.name, entry)
  }
  let gpuLongest = 0
  for (const s of slices) {
    if (s.name === 'ThreadControllerImpl::RunTask' && /CrGpuMain/.test(String(threadNames.get(`${s.pid}:${s.tid}`)))) gpuLongest = Math.max(gpuLongest, s.dur)
  }
  const severe = events.filter((e) => e && e.name === 'aetherstar:severe-frame' && (e.ph === 'b' || e.ph === 'S')).length
  return { byName, gpuLongestMs: ms(gpuLongest), severeFrames: severe }
}

function compareTraces(cold, warm) {
  const a = shaderEvents(cold)
  const b = shaderEvents(warm)
  const names = [...new Set([...a.byName.keys(), ...b.byName.keys()])]
  const rows = names
    .map((name) => {
      const x = a.byName.get(name) || { count: 0, totalUs: 0, maxUs: 0 }
      const y = b.byName.get(name) || { count: 0, totalUs: 0, maxUs: 0 }
      return { name, coldCount: x.count, coldMs: ms(x.totalUs), coldMaxMs: ms(x.maxUs), warmCount: y.count, warmMs: ms(y.totalUs), warmMaxMs: ms(y.maxUs) }
    })
    .sort((p, q) => Math.max(q.coldMs, q.warmMs) - Math.max(p.coldMs, p.warmMs))
  const verdicts = []

  // ANGLE translates GLSL to the backend's language (HLSL, SPIR-V) per program, and caches the result on disk.
  const translate = rows.find((r) => /ShaderTranslateTask::run|TranslateTask|Translator/i.test(r.name))
  if (translate && translate.coldCount >= 5) {
    const drop = 1 - translate.warmCount / translate.coldCount
    verdicts.push(
      drop >= 0.5
        ? `ANGLE's on-disk cache is used after a restart: ${translate.name} ran ${translate.coldCount}x cold, ${translate.warmCount}x warm (${Math.round(drop * 100)}% fewer).`
        : `ANGLE's on-disk cache does NOT seem to be used after a restart: ${translate.name} ran ${translate.coldCount}x cold and ${translate.warmCount}x warm.`,
    )
  } else {
    verdicts.push('No ANGLE translate events in the cold trace to judge the on-disk cache by (record with gpu.angle, from before the first note).')
  }
  const miss = rows.find((r) => r.name === 'cache_miss')
  if (miss && miss.coldCount) {
    verdicts.push(
      miss.warmCount >= miss.coldCount * 0.8
        ? `Skia's own cache misses as often warm as cold (cache_miss ${miss.coldCount} -> ${miss.warmCount}): it is not served from disk, and the programs are built again on every launch.`
        : `Skia's cache misses fell from ${miss.coldCount} to ${miss.warmCount}.`,
    )
  }
  const built = rows.find((r) => r.name === 'shader_compile')
  if (built) verdicts.push(`Programs Skia built: ${built.coldCount} cold (${built.coldMs} ms), ${built.warmCount} warm (${built.warmMs} ms). What is left warm is what no on-disk cache covers; it is paid once per launch, so it has to be paid before the song.`)
  verdicts.push(`GPU process's longest task: ${a.gpuLongestMs} ms cold, ${b.gpuLongestMs} ms warm. Severe frames the page saw: ${a.severeFrames} cold, ${b.severeFrames} warm.`)
  return { cold: { gpuLongestMs: a.gpuLongestMs, severeFrames: a.severeFrames }, warm: { gpuLongestMs: b.gpuLongestMs, severeFrames: b.severeFrames }, rows, verdicts }
}

function formatComparison(result, top = 18) {
  const lines = ['Shader cache, cold launch vs next launch', '']
  for (const v of result.verdicts) lines.push(`* ${v}`)
  lines.push('', `${'event'.padEnd(52)} ${'cold n / ms'.padStart(16)} ${'warm n / ms'.padStart(16)}`)
  for (const r of result.rows.slice(0, top)) {
    lines.push(`${r.name.slice(0, 52).padEnd(52)} ${`${r.coldCount} / ${r.coldMs}`.padStart(16)} ${`${r.warmCount} / ${r.warmMs}`.padStart(16)}`)
  }
  return lines.join('\n')
}

module.exports = { compareTraces, formatComparison, shaderEvents }
