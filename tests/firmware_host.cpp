// Host build of the firmware headers.  "parity": read windows on stdin and print
// validity, features and model output.  "protection": run relay logic tests.
#include <cstdio>
#include <cstring>
#include "../firmware/VLSI_Fault_Detection/features.h"
#include "../firmware/VLSI_Fault_Detection/model.h"
#include "../firmware/VLSI_Fault_Detection/protection.h"

static int failures = 0;
static void check(bool ok, const char *name) {
  printf("%s  %s\n", ok ? "PASS" : "FAIL", name);
  if (!ok) failures++;
}

static int protectionTests() {
  for (int c = 0; c < 8; c++) {
    Protection p;
    p.update(c);
    p.update(c);
    check(p.relayClosed() && p.confirmed == HEALTHY, "no action before 3 agreeing windows");
    p.update(c);
    char name[96];
    snprintf(name, sizeof name, "%s confirmed, relay %s", CLASS_NAME[c], isCritical(c) ? "opens" : "stays closed");
    check(p.confirmed == c && p.relayClosed() == !isCritical(c), name);
  }
  Protection p;
  p.update(OVER_CURRENT); p.update(HEALTHY); p.update(OVER_CURRENT); p.update(OVER_CURRENT);
  check(p.relayClosed(), "interrupted fault run does not trip");
  p.update(OVER_CURRENT);
  check(!p.relayClosed(), "third consecutive window trips");
  for (int k = 0; k < 10; k++) p.update(HEALTHY);
  check(!p.relayClosed() && p.confirmed == OVER_CURRENT, "latch survives healthy windows (manual reset needed)");
  check(!p.reset(false) && !p.relayClosed(), "reset refused while conditions unsafe");
  check(p.reset(true) && p.relayClosed() && p.confirmed == HEALTHY, "reset accepted when safe");
  check(!p.reset(true), "reset ignored when not latched");
  p.trip(SHORT_CIRCUIT);
  check(!p.relayClosed() && p.confirmed == SHORT_CIRCUIT, "instant trip opens relay");
  printf("%d failure(s)\n", failures);
  return failures ? 1 : 0;
}

int main(int argc, char **argv) {
  if (argc > 1 && !strcmp(argv[1], "protection")) return protectionTests();
  float amb, v[WINDOW_SIZE], i[WINDOW_SIZE], t[WINDOW_SIZE], f[NUM_FEATURES];
  while (scanf("%f", &amb) == 1) {
    float *arrays[3] = {v, i, t};
    for (int a = 0; a < 3; a++)
      for (int k = 0; k < WINDOW_SIZE; k++)
        if (scanf("%f", &arrays[a][k]) != 1) return 2;
    extractFeatures(v, i, t, amb, f);
    float conf = 0;
    const int cls = modelPredict(f, &conf);
    printf("%d %d %.6f", windowSensorsValid(v, i, t) ? 1 : 0, cls, conf);
    for (int k = 0; k < NUM_FEATURES; k++) printf(" %.9g", f[k]);
    printf("\n");
  }
  return 0;
}
