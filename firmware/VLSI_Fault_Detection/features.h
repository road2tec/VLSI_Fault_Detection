// Mirror of ml-service/feature_extraction.py (portable C++).
#pragma once
#include <math.h>

#define SAMPLING_HZ 100
#define WINDOW_SIZE 50
#define STRIDE_SIZE 25
#define NUM_FEATURES 18
#define I_LEAK 0.02
#define R_EQ_SENTINEL 10000.0

static inline bool sampleInvalid(float v, float i, float t) {
  return v < -0.2f || v > 15.8f || i < -0.4f || i > 3.5f || t < 12.0f || t > 105.0f ||
         (v < 0.3f && i > 0.08f && i < 0.8f);
}

static inline bool windowSensorsValid(const float *v, const float *i, const float *t) {
  int bad = 0;
  for (int k = 0; k < WINDOW_SIZE; k++)
    if (sampleInvalid(v[k], i[k], t[k])) bad++;
  return bad < 5;
}

struct ChannelStats { double mean, std, lo, hi, slope; };

static inline ChannelStats channelStats(const float *x) {
  ChannelStats s = {0, 0, x[0], x[0], 0};
  for (int k = 0; k < WINDOW_SIZE; k++) {
    s.mean += x[k];
    if (x[k] < s.lo) s.lo = x[k];
    if (x[k] > s.hi) s.hi = x[k];
  }
  s.mean /= WINDOW_SIZE;
  const double tMean = (WINDOW_SIZE - 1) / 2.0 / SAMPLING_HZ;
  double ss = 0, num = 0, den = 0;
  for (int k = 0; k < WINDOW_SIZE; k++) {
    const double d = x[k] - s.mean;
    const double tc = (double)k / SAMPLING_HZ - tMean;
    ss += d * d;
    num += tc * d;
    den += tc * tc;
  }
  s.std = sqrt(ss / (WINDOW_SIZE - 1));
  s.slope = num / den;
  return s;
}

// Arrays are ordered oldest sample first.
static inline void extractFeatures(const float *v, const float *i, const float *t,
                                   float tAmbient, float *f) {
  const ChannelStats a = channelStats(v), b = channelStats(i), c = channelStats(t);
  double rEq = R_EQ_SENTINEL;
  if (b.mean > I_LEAK) {
    rEq = a.mean / b.mean;
    if (rEq < 0) rEq = 0;
    if (rEq > R_EQ_SENTINEL) rEq = R_EQ_SENTINEL;
  }
  const double out[NUM_FEATURES] = {
      a.mean, a.std, a.lo, a.hi, a.hi - a.lo, a.slope,
      b.mean, b.std, b.lo, b.hi, b.hi - b.lo, b.slope,
      c.mean, c.std, c.slope, rEq, a.mean * b.mean, c.mean - tAmbient};
  for (int k = 0; k < NUM_FEATURES; k++) f[k] = (float)out[k];
}
