// Faithful C port of native/src/pitch.rs::detect (f32, same loops), compiled WITHOUT -ffast-math
// so float reductions are not reassociated -- the same constraint Rust's iter().sum::<f32>() has.
// Variants:  0 = as shipped (fresh buffers per frame, sequential reductions)
//            1 = scratch reuse only (no per-frame allocation)
//            2 = multi-accumulator reductions only (per-frame allocation kept)
//            3 = both
#include <stdio.h>
#include <stdlib.h>
#include <math.h>
#include <string.h>
#include <time.h>

#define MIN_FREQ 70.0f
#define MAX_FREQ 1500.0f
#define MAX_TOL 1.03f
#define ABS_THRESH 0.15f
#define TARGET_RATE 16000.0f
#define TAPS_PER_FACTOR 8
#define CUTOFF_FRAC 0.8f
#define PIf 3.14159265358979f

static int g_variant;

// ---- reductions ----
static float sqdiff_seq(const float *s, size_t lag, size_t w) {
  float sum = 0; for (size_t i = 0; i < w; i++) { float d = s[i] - s[lag + i]; sum += d * d; } return sum;
}
static float sqdiff_acc8(const float *s, size_t lag, size_t w) {
  float acc[8] = {0}; size_t i = 0;
  for (; i + 8 <= w; i += 8) for (int k = 0; k < 8; k++) { float d = s[i + k] - s[lag + i + k]; acc[k] += d * d; }
  float tail = 0; for (; i < w; i++) { float d = s[i] - s[lag + i]; tail += d * d; }
  float t = 0; for (int k = 0; k < 8; k++) t += acc[k]; return t + tail;
}
static float dot_seq(const float *a, const float *b, size_t n) { float s = 0; for (size_t i = 0; i < n; i++) s += a[i] * b[i]; return s; }
static float dot_acc8(const float *a, const float *b, size_t n) {
  float acc[8] = {0}; size_t i = 0;
  for (; i + 8 <= n; i += 8) for (int k = 0; k < 8; k++) acc[k] += a[i + k] * b[i + k];
  float tail = 0; for (; i < n; i++) tail += a[i] * b[i];
  float t = 0; for (int k = 0; k < 8; k++) t += acc[k]; return t + tail;
}
static float sumsq_seq(const float *a, size_t n) { float s = 0; for (size_t i = 0; i < n; i++) s += a[i] * a[i]; return s; }
static float sumsq_acc8(const float *a, size_t n) {
  float acc[8] = {0}; size_t i = 0;
  for (; i + 8 <= n; i += 8) for (int k = 0; k < 8; k++) acc[k] += a[i + k] * a[i + k];
  float tail = 0; for (; i < n; i++) tail += a[i] * a[i];
  float t = 0; for (int k = 0; k < 8; k++) t += acc[k]; return t + tail;
}
#define ACC (g_variant == 2 || g_variant == 3)
#define SCRATCH (g_variant == 1 || g_variant == 3)
static float sqdiff(const float *s, size_t lag, size_t w) { return ACC ? sqdiff_acc8(s, lag, w) : sqdiff_seq(s, lag, w); }
static float dot(const float *a, const float *b, size_t n) { return ACC ? dot_acc8(a, b, n) : dot_seq(a, b, n); }
static float rms(const float *a, size_t n) { if (!n) return 0; float s = ACC ? sumsq_acc8(a, n) : sumsq_seq(a, n); return sqrtf(s / (float)n); }

// ---- detector state ----
typedef struct { float history[12]; int hlen; int hstart; float *filter; size_t taps; size_t factor;
                 float *dec, *diff, *cm, *diffs; size_t dec_cap, diff_cap, diffs_cap; } Det;

static size_t decim_factor(unsigned sr) { size_t f = (size_t)roundf((float)sr / TARGET_RATE); return f < 1 ? 1 : f; }
static size_t filter_taps(size_t f) { return f <= 1 ? 1 : TAPS_PER_FACTOR * f + 1; }
static float *design_lowpass(size_t f, size_t *n) {
  size_t taps = filter_taps(f); *n = taps; float *c = malloc(taps * sizeof(float));
  float cutoff = CUTOFF_FRAC * 0.5f / (float)f, span = (float)(taps - 1), sum = 0;
  for (size_t i = 0; i < taps; i++) { float nn = (float)i - span / 2; float sinc = nn == 0 ? 2 * cutoff : sinf(2 * PIf * cutoff * nn) / (PIf * nn);
    float w = 0.54f - 0.46f * cosf(2 * PIf * (float)i / span); c[i] = sinc * w; sum += c[i]; }
  for (size_t i = 0; i < taps; i++) c[i] /= sum; return c;
}
static void *buf(float **slot, size_t *cap, size_t n) {   // variant-dependent allocation strategy
  if (SCRATCH) { if (*cap < n) { free(*slot); *slot = malloc(n * sizeof(float)); *cap = n; } return *slot; }
  return malloc(n * sizeof(float));
}
static void release(void *p) { if (!SCRATCH) free(p); }

static int detect(Det *d, const float *samples, size_t len, unsigned sr, float *hz_out, float *conf_out) {
  float level = rms(samples, len); if (level < 0.01f) return 0;
  size_t factor = decim_factor(sr); float rate = (float)sr / (float)factor;
  if (!d->filter || d->factor != factor) { free(d->filter); d->filter = design_lowpass(factor, &d->taps); d->factor = factor; }
  const float *analysis = samples; size_t alen = len; float *dec = NULL;
  if (factor != 1) {
    size_t count = (len - d->taps) / factor + 1; dec = buf(&d->dec, &d->dec_cap, count);
    for (size_t k = 0; k < count; k++) dec[k] = dot(samples + k * factor, d->filter, d->taps);
    analysis = dec; alen = count;
  }
  size_t tau_max = (size_t)ceilf(rate / MIN_FREQ); if (tau_max > alen / 2) tau_max = alen / 2; if (tau_max < 8) { if (dec) release(dec); return 0; }
  size_t window = tau_max;
  float *diff = buf(&d->diff, &d->diff_cap, tau_max + 1); diff[0] = 0; for (size_t t = 1; t <= tau_max; t++) diff[t] = sqdiff(analysis, t, window);
  float *cm = malloc((tau_max + 1) * sizeof(float)); if (SCRATCH) { if (!d->cm) d->cm = malloc(1024 * sizeof(float)); free(cm); cm = d->cm; }
  cm[0] = 1; float run = 0; for (size_t t = 1; t <= tau_max; t++) { run += diff[t]; cm[t] = run == 0 ? 1 : diff[t] * (float)t / run; }
  size_t tau = 2, primary = 0; int found = 0;
  while (tau + 1 <= tau_max) { if (cm[tau] < ABS_THRESH) { while (tau + 1 <= tau_max && cm[tau + 1] < cm[tau]) tau++; primary = tau; found = 1; break; } tau++; }
  int ok = 0;
  if (found) {
    float min_tau = rate / (MAX_FREQ * MAX_TOL);
    if ((float)primary >= min_tau) {
      size_t chosen = primary;   // (octave history logic omitted: identical across variants, negligible cost)
      size_t centre = chosen * factor, reach = factor + 1, lo = centre > reach ? centre - reach : 1; if (lo < 1) lo = 1; size_t hi = centre + reach;
      float period;
      if (hi < len && hi >= lo + 2 && len - hi >= 8) {
        size_t w2 = len - hi, n = hi - lo + 1; float *ds = buf(&d->diffs, &d->diffs_cap, n);
        for (size_t i = 0; i < n; i++) ds[i] = sqdiff(samples, lo + i, w2);
        size_t best = 1; for (size_t i = 2; i + 1 < n; i++) if (ds[i] < ds[best]) best = i;
        float y0 = ds[best - 1], y1 = ds[best], y2 = ds[best + 1], den = y0 - 2 * y1 + y2;
        float shift = (den > 0) ? fminf(0.5f, fmaxf(-0.5f, 0.5f * (y0 - y2) / den)) : 0; period = (float)(lo + best) + shift; release(ds);
      } else period = (float)chosen * (float)factor;
      *hz_out = (float)sr / period; *conf_out = 1 - cm[chosen]; ok = 1;
    }
  }
  release(diff); if (!SCRATCH) free(cm); if (dec) release(dec);
  return ok;
}

static double now_us(void) { struct timespec ts; clock_gettime(CLOCK_MONOTONIC, &ts); return ts.tv_sec * 1e6 + ts.tv_nsec / 1e3; }

int main(void) {
  unsigned rates[] = {48000, 44100};
  for (int r = 0; r < 2; r++) {
    unsigned sr = rates[r]; size_t factor = decim_factor(sr);
    size_t tau_max = (size_t)ceilf((float)sr / factor / MIN_FREQ);
    size_t need = 2 * tau_max * factor + filter_taps(factor) - 1 + factor;
    float *sig = malloc(need * sizeof(float));
    printf("sample rate %u Hz, decimation x%zu, window %zu samples\n", sr, factor, need);
    // equivalence: all variants must agree on the detected pitch across a sweep
    double max_dhz = 0; int n_cmp = 0;
    for (float f = 110; f <= 1000; f *= 1.05f) {
      for (size_t i = 0; i < need; i++) { float t = (float)i / (float)sr; sig[i] = 0.4f * sinf(2 * PIf * f * t) + 0.15f * sinf(2 * PIf * 2 * f * t) + 0.05f * sinf(2 * PIf * 3 * f * t); }
      float ref_hz = 0, ref_c = 0; Det d0 = {0}; g_variant = 0; int ok0 = detect(&d0, sig, need, sr, &ref_hz, &ref_c);
      for (int v = 1; v <= 3; v++) { g_variant = v; Det dv = {0}; float hz = 0, c = 0; int ok = detect(&dv, sig, need, sr, &hz, &c);
        if (ok != ok0) { printf("MISMATCH voicing at %.1f Hz variant %d\n", f, v); return 1; }
        if (ok0) { double dh = fabs(hz - ref_hz); if (dh > max_dhz) max_dhz = dh; n_cmp++;
          double cents = fabs(1200.0 * log2((double)hz / ref_hz)); if (cents > 0.5) { printf("pitch differs by %.3f cents at %.1f Hz variant %d\n", cents, f, v); return 1; } } }
    }
    printf("  equivalence: %d comparisons, largest pitch difference between variants %.5f Hz (all < 0.5 cent)\n", n_cmp, max_dhz);
    const char *names[] = {"as shipped (alloc + sequential sums)", "scratch buffers only", "multi-accumulator sums only", "both"};
    for (size_t i = 0; i < need; i++) { float t = (float)i / (float)sr; sig[i] = 0.4f * sinf(2 * PIf * 220 * t) + 0.15f * sinf(2 * PIf * 440 * t); }
    double base = 0;
    for (int v = 0; v < 4; v++) {
      g_variant = v; Det d = {0}; float hz, c;
      for (int w = 0; w < 2000; w++) detect(&d, sig, need, sr, &hz, &c);
      double best = 1e18;
      for (int rep = 0; rep < 7; rep++) { int iters = 20000; double t0 = now_us(); for (int i = 0; i < iters; i++) detect(&d, sig, need, sr, &hz, &c); double us = (now_us() - t0) / iters; if (us < best) best = us; }
      if (v == 0) base = best;
      printf("  %-40s %8.2f us/frame   x%.2f   -> %.2f%% of one core per channel at 100 frames/s, %.1f%% for 8 channels\n", names[v], best, base / best, best / 100.0, best * 8 / 100.0);
    }
    free(sig);
  }
  return 0;
}
