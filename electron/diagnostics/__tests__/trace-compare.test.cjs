// @vitest-environment node
// describe/expect/it come from Vitest's globals (vite.config.ts test.globals: true)
const { compareTraces, formatComparison } = require('../trace-compare.cjs')

const GPU = { pid: 200, tid: 2 }
const meta = [{ ph: 'M', name: 'thread_name', ...GPU, args: { name: 'CrGpuMain' } }]
const ev = (name, dur, cat = 'gpu.angle', ts = 1000) => ({ ph: 'X', ...GPU, ts, dur, name, cat })
const many = (name, n, dur, cat) => Array.from({ length: n }, (_, i) => ev(name, dur, cat, 1000 + i * 100))

const cold = [
  ...meta,
  ...many('ShaderTranslateTask::run', 24, 400),
  ...many('shader_compile', 14, 10_000, 'disabled-by-default-skia.shaders'),
  ...many('cache_miss', 14, 3_000, 'disabled-by-default-skia.shaders'),
  ev('ThreadControllerImpl::RunTask', 70_000, 'toplevel'),
  { ph: 'b', ...GPU, ts: 5, name: 'aetherstar:severe-frame', id: '1' },
]
const warm = [
  ...meta,
  ...many('ShaderTranslateTask::run', 2, 300),
  ...many('shader_compile', 14, 8_000, 'disabled-by-default-skia.shaders'),
  ...many('cache_miss', 14, 1_500, 'disabled-by-default-skia.shaders'),
  ev('ThreadControllerImpl::RunTask', 40_000, 'toplevel'),
]

describe('compareTraces', () => {
  it('says the on-disk cache is used when the translations nearly vanish, and that Skia still rebuilds its programs', () => {
    const result = compareTraces({ traceEvents: cold }, { traceEvents: warm })
    expect(result.verdicts[0]).toMatch(/on-disk cache is used after a restart: ShaderTranslateTask::run ran 24x cold, 2x warm \(92% fewer\)/)
    expect(result.verdicts.join(' ')).toMatch(/cache_miss 14 -> 14/)
    expect(result.verdicts.join(' ')).toMatch(/Programs Skia built: 14 cold \(140 ms\), 14 warm \(112 ms\)/)
    expect(result.verdicts.join(' ')).toMatch(/longest task: 70 ms cold, 40 ms warm. Severe frames the page saw: 1 cold, 0 warm/)
  })

  it('says so when the translations are not served from disk', () => {
    const result = compareTraces({ traceEvents: cold }, { traceEvents: [...meta, ...many('ShaderTranslateTask::run', 23, 400)] })
    expect(result.verdicts[0]).toMatch(/does NOT seem to be used after a restart: ShaderTranslateTask::run ran 24x cold and 23x warm/)
  })

  it('does not claim anything without translate events to judge by', () => {
    const result = compareTraces({ traceEvents: meta }, { traceEvents: meta })
    expect(result.verdicts[0]).toMatch(/No ANGLE translate events/)
  })

  it('sorts the table by the biggest cost and prints both sides', () => {
    const result = compareTraces({ traceEvents: cold }, { traceEvents: warm })
    expect(result.rows[0].name).toBe('shader_compile')
    expect(result.rows[0]).toMatchObject({ coldCount: 14, coldMs: 140, warmCount: 14, warmMs: 112 })
    const text = formatComparison(result)
    expect(text).toMatch(/^Shader cache, cold launch vs next launch/)
    expect(text).toMatch(/shader_compile\s+14 \/ 140\s+14 \/ 112/)
  })

  it('ignores events that are not shader work, and tolerates empty or odd input', () => {
    const noise = [...meta, ev('Upload image data on host', 5_000), ev('CommandQueue::submitCommands', 1_000)]
    expect(compareTraces(noise, noise).rows).toEqual([])
    expect(compareTraces({}, []).rows).toEqual([])
  })
})
