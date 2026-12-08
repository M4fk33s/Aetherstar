// Cost of moving pitch frames main -> renderer, per second of audio, for N channels at 100 frames/s,
// batched ~5 frames per batch (as the app does). v8.serialize/deserialize == structured clone used by IPC.
const v8 = require('node:v8')
const { decodeBatch } = require('../../electron/audio/native-bridge.cjs')

function makeBatch(frames) {
  const times = new Float64Array(frames), values = new Float32Array(frames * 3)
  for (let i = 0; i < frames; i++) { times[i] = 1.7e12 + i * 10; values[i*3] = 220 + i; values[i*3+1] = 0.9; values[i*3+2] = 0.1 }
  return { times, values }
}

function run(label, channels, fn, seconds = 3) {
  const batchFrames = 5, batchesPerSecond = 100 / batchFrames   // per channel
  const calls = channels * batchesPerSecond
  const b = makeBatch(batchFrames)
  for (let w = 0; w < 2000; w++) fn(b)                          // warm up
  const t0 = process.hrtime.bigint(); let n = 0
  const end = t0 + BigInt(seconds * 1e9)
  while (process.hrtime.bigint() < end) { for (let i = 0; i < 200; i++) fn(b); n += 200 }
  const perCallUs = Number(process.hrtime.bigint() - t0) / 1e3 / n
  const msPerSecondOfAudio = perCallUs * calls / 1000
  console.log(`${label.padEnd(44)} ${channels}ch  ${perCallUs.toFixed(2).padStart(7)} us/batch  -> ${msPerSecondOfAudio.toFixed(3).padStart(7)} ms of CPU per second (${(msPerSecondOfAudio/10).toFixed(3)}% of one core)`)
}

for (const ch of [1, 4, 8]) {
  run('main: decodeBatch (objects) + clone', ch, (b) => v8.deserialize(v8.serialize(decodeBatch('iface#3', b.times, b.values))))
}
for (const ch of [1, 4, 8]) {
  run('alt:  typed arrays only + clone',    ch, (b) => v8.deserialize(v8.serialize({ deviceId: 'iface#3', times: b.times, values: b.values })))
}
for (const ch of [8]) {
  run('main-side only: decodeBatch', ch, (b) => decodeBatch('iface#3', b.times, b.values))
  run('main-side only: serialize objects', ch, (() => { const s = decodeBatch('iface#3', makeBatch(5).times, makeBatch(5).values); return () => v8.serialize(s) })())
}
