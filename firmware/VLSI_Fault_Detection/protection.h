// Confirmation counter and trip latch (portable C++, tested on the host).
#pragma once

enum FaultClass {
  HEALTHY = 0, OPEN_CIRCUIT, SHORT_CIRCUIT, VOLTAGE_DROP,
  LOOSE_CONNECTION, OVER_CURRENT, OVER_TEMPERATURE, SENSOR_FAILURE
};

static const char *const CLASS_NAME[8] = {
    "HEALTHY", "OPEN_CIRCUIT", "SHORT_CIRCUIT", "VOLTAGE_DROP",
    "LOOSE_CONNECTION", "OVER_CURRENT", "OVER_TEMPERATURE", "SENSOR_FAILURE"};

// Sensor failure also trips: a blind protection system must fail safe.
static inline bool isCritical(int c) {
  return c == SHORT_CIRCUIT || c == OVER_CURRENT || c == OVER_TEMPERATURE || c == SENSOR_FAILURE;
}

struct Protection {
  int last = -1;
  int run = 0;
  int confirmed = HEALTHY;
  bool latched = false;
  int needed = 3;

  bool relayClosed() const { return !latched; }

  void update(int pred) {
    if (latched) return;
    run = (pred == last) ? run + 1 : 1;
    last = pred;
    if (run < needed) return;
    confirmed = pred;
    if (isCritical(pred)) latched = true;
  }

  void trip(int reason) {
    if (latched) return;
    latched = true;
    confirmed = reason;
  }

  // Manual reset only; `conditionsSafe` blocks reset while still hot or blind.
  bool reset(bool conditionsSafe) {
    if (!latched || !conditionsSafe) return false;
    latched = false;
    confirmed = HEALTHY;
    last = -1;
    run = 0;
    return true;
  }
};
