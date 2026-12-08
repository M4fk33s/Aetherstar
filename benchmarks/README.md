# Benchmarks behind the performance report

These are proxies, run on a Linux sandbox without a GPU, a Rust toolchain or Windows.
They measure *relative* cost of an approach, not Aetherstar's absolute numbers on your PC.

- `pitch_bench.c` - a C port of `native/src/pitch.rs::detect` (same loops, f32, built WITHOUT
  fast-math so float sums are not reassociated, which is the rule Rust's `iter().sum::<f32>()`
  follows). Compares the shipped approach against scratch-buffer reuse and against multi-lane
  sums. Build and run: `gcc -O2 -march=x86-64 -o pitch_bench pitch_bench.c -lm && ./pitch_bench`
- `ipc_bench.cjs` - cost of decoding a pitch batch and cloning it for IPC (`node ipc_bench.cjs`
  from the repository root after fixing the require path if you move it).

Results from the run used for the report are in `*.results.txt`.
