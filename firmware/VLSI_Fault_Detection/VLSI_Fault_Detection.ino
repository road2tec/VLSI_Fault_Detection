/*
 * Machine Learning-Based Fault Detection in VLSI Circuits - ESP32 node
 * Core 1 (loop): 100 Hz sampling, features, on-board model, relay protection.
 * Core 0: Wi-Fi and HTTP reporting. Protection never waits for the network.
 *
 * Serial (115200): 'i' info, 'L0'..'L7' log labelled training rows, 'L-' stop.
 */
#include <WiFi.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include "config.h"
#include "features.h"
#include "model.h"
#include "protection.h"

struct Calibration { float vGain = 1, vOffset = 0, iSens = ACS_SENSITIVITY, tGain = 1, tOffset = 0; long version = 0; };
struct Record {
  uint32_t seq, uptimeMs;
  float v, i, t, ambient, features[NUM_FEATURES], confidence;
  int prediction, confirmed;
  bool relayClosed, latched, ruleBased;
};

static Calibration cal;
static portMUX_TYPE calMux = portMUX_INITIALIZER_UNLOCKED;
static Preferences prefs;
static Protection protection;
static QueueHandle_t outbox;
static uint32_t bootId;

static float bufV[WINDOW_SIZE], bufI[WINDOW_SIZE], bufT[WINDOW_SIZE];
static int head = 0, filled = 0, sinceWindow = 0;
static float zeroFraction = 0.5f;   // ACS712 quiescent output / rail
static float ambientC = 28.0f;
static uint32_t seqNo = 0;
static int logLabel = -1;
static uint32_t logSession = 0;
static bool zeroOk = false;  // current-sensor offset accepted at start-up
static int settleSamples = 0;

static void setRelay(bool closed) {
  digitalWrite(PIN_RELAY, (closed == (bool)RELAY_ACTIVE_HIGH) ? HIGH : LOW);
}

static float readMilliVolts(int pin) {
  analogReadMilliVolts(pin);  // discard after the multiplexer switch
  uint32_t sum = 0;
  for (int k = 0; k < BURST; k++) sum += analogReadMilliVolts(pin);
  return sum / (float)BURST;
}

static void sampleSet(float &v, float &i, float &t) {
  Calibration c;
  portENTER_CRITICAL(&calMux);
  c = cal;
  portEXIT_CRITICAL(&calMux);
  const float mvV = readMilliVolts(PIN_VOLTAGE);
  const float mvI = readMilliVolts(PIN_CURRENT);
  const float mvT = readMilliVolts(PIN_TEMP);
  const float rail = readMilliVolts(PIN_RAIL) / 1000.0f * RAIL_DIVIDER_RATIO;
  v = mvV / 1000.0f * V_DIVIDER_RATIO * c.vGain + c.vOffset;
  i = (mvI / 1000.0f * I_DIVIDER_RATIO - zeroFraction * rail) / c.iSens;
  t = mvT / LM35_MV_PER_C * c.tGain + c.tOffset;
  if (rail < 4.4f || rail > 5.6f) i = -99.0f;  // transducer supply fault
}

// Capture the current-sensor offset and ambient temperature with the load off.
static void commission() {
  setRelay(false);
  delay(500);
  float sumFrac = 0, sumT = 0;
  for (int k = 0; k < 100; k++) {
    const float rail = readMilliVolts(PIN_RAIL) / 1000.0f * RAIL_DIVIDER_RATIO;
    sumFrac += readMilliVolts(PIN_CURRENT) / 1000.0f * I_DIVIDER_RATIO / max(rail, 0.1f);
    sumT += readMilliVolts(PIN_TEMP) / LM35_MV_PER_C * cal.tGain + cal.tOffset;
    delay(10);
  }
  const float frac = sumFrac / 100, temp = sumT / 100;
  if (temp > 12 && temp < 45) ambientC = temp;
  if (frac > 0.45f && frac < 0.55f) {
    zeroFraction = frac;
    zeroOk = true;
  } else {
    protection.trip(SENSOR_FAILURE);
    Serial.printf("Current sensor offset implausible (%.3f of rail). Check ACS712 wiring.\n", frac);
  }
  Serial.printf("Commissioned: zero=%.4f ambient=%.1f C\n", zeroFraction, ambientC);
}

static void orderedWindow(float *v, float *i, float *t) {
  for (int k = 0; k < WINDOW_SIZE; k++) {
    const int src = (head + k) % WINDOW_SIZE;
    v[k] = bufV[src];
    i[k] = bufI[src];
    t[k] = bufT[src];
  }
}

static void clearWindow() { head = filled = sinceWindow = 0; }

static void queueRecord(const Record &r) {
  if (xQueueSend(outbox, &r, 0) != pdTRUE) {  // full while offline: drop the oldest
    Record old;
    xQueueReceive(outbox, &old, 0);
    xQueueSend(outbox, &r, 0);
  }
}

static void processWindow() {
  static float v[WINDOW_SIZE], i[WINDOW_SIZE], t[WINDOW_SIZE];
  static int windows = 0, prevConfirmed = -1;
  static bool prevLatched = false;
  orderedWindow(v, i, t);

  Record r = {};
  extractFeatures(v, i, t, ambientC, r.features);
  const bool valid = windowSensorsValid(v, i, t);
  if (protection.latched) {  // load is off: report the latched fault, do not classify
    r.prediction = protection.confirmed;
    r.confidence = 1.0f;
    r.ruleBased = true;
  } else if (!valid) {
    r.prediction = SENSOR_FAILURE;
    r.confidence = 1.0f;
    r.ruleBased = true;
  } else {
    r.prediction = modelPredict(r.features, &r.confidence);
  }

  if (logLabel >= 0 && !protection.latched) {
    // Recording mode: model trips are suspended, hard limits stay active.
    Serial.printf("CSV,%lu,%s", (unsigned long)logSession, CLASS_NAME[logLabel]);
    for (int k = 0; k < NUM_FEATURES; k++) Serial.printf(",%.6f", r.features[k]);
    Serial.println();
    if (!valid && logLabel != SENSOR_FAILURE) protection.update(SENSOR_FAILURE);
  } else {
    protection.update(r.prediction);
  }
  if (!protection.latched && r.features[12] > HARD_TEMP_LIMIT_C) protection.trip(OVER_TEMPERATURE);
  setRelay(protection.relayClosed());

  r.v = r.features[0];
  r.i = r.features[6];
  r.t = r.features[12];
  r.ambient = ambientC;
  r.confirmed = protection.confirmed;
  r.relayClosed = protection.relayClosed();
  r.latched = protection.latched;
  r.uptimeMs = millis();

  const bool changed = r.confirmed != prevConfirmed || r.latched != prevLatched;
  prevConfirmed = r.confirmed;
  prevLatched = r.latched;
  if (changed || ++windows >= TELEMETRY_EVERY_WINDOWS) {
    windows = 0;
    r.seq = ++seqNo;
    queueRecord(r);
    Serial.printf("V=%.2f I=%.3f T=%.1f pred=%s conf=%.2f state=%s relay=%s wifi=%s\n",
                  r.v, r.i, r.t, CLASS_NAME[r.prediction], r.confidence, CLASS_NAME[r.confirmed],
                  r.relayClosed ? "CLOSED" : "OPEN", WiFi.status() == WL_CONNECTED ? "up" : "down");
  }
}

static void handleResetButton(float t, bool lastSampleValid) {
  static uint32_t pressedAt = 0;
  static bool consumed = false;
  if (digitalRead(PIN_RESET) == HIGH) {
    pressedAt = 0;
    consumed = false;
    return;
  }
  if (!pressedAt) pressedAt = millis();
  if (consumed || millis() - pressedAt < RESET_HOLD_MS) return;
  consumed = true;
  const bool safe = zeroOk && lastSampleValid && t < RESET_TEMP_LIMIT_C;
  if (protection.reset(safe)) {
    setRelay(true);
    settleSamples = 20;  // skip 200 ms of contact bounce without blocking
    clearWindow();
    Serial.println("Manual reset accepted: relay closed.");
  } else if (protection.latched) {
    Serial.println("Reset refused: sensor fault, bad current offset (reboot) or still hot.");
  }
}

static void handleSerial() {
  if (!Serial.available()) return;
  String cmd = Serial.readStringUntil('\n');
  cmd.trim();
  if (cmd == "i") {
    Serial.printf("device=%s ip=%s ambient=%.1f zero=%.4f vGain=%.4f vOffset=%.4f iSens=%.4f calVersion=%ld\n",
                  DEVICE_ID, WiFi.localIP().toString().c_str(), ambientC, zeroFraction,
                  cal.vGain, cal.vOffset, cal.iSens, cal.version);
  } else if (cmd == "L-") {
    logLabel = -1;
    Serial.println("Logging stopped.");
  } else if (cmd.length() == 2 && cmd[0] == 'L' && cmd[1] >= '0' && cmd[1] <= '7') {
    logLabel = cmd[1] - '0';
    logSession = esp_random() % 1000000;
    clearWindow();
    Serial.printf("Logging %s (session %lu)\n", CLASS_NAME[logLabel], (unsigned long)logSession);
  }
}

// ---------------------------------------------------------------- network task
static bool jsonLong(const String &body, const char *key, long &out) {
  const int at = body.indexOf(String("\"") + key + "\":");
  if (at < 0) return false;
  out = body.substring(at + strlen(key) + 3).toInt();
  return true;
}

static void fetchCalibration() {
  HTTPClient http;
  http.setConnectTimeout(2000);
  http.setTimeout(2000);
  if (!http.begin(String(SERVER_URL) + "/api/device/config?deviceId=" + DEVICE_ID)) return;
  http.addHeader("x-api-key", DEVICE_API_KEY);
  if (http.GET() == 200) {
    const String body = http.getString();
    Calibration next;
    int from = 0;
    while (from < (int)body.length()) {
      int end = body.indexOf('\n', from);
      if (end < 0) end = body.length();
      const String line = body.substring(from, end);
      const int eq = line.indexOf('=');
      if (eq > 0) {
        const String k = line.substring(0, eq);
        const float val = line.substring(eq + 1).toFloat();
        if (k == "version") next.version = (long)val;
        else if (k == "vGain") next.vGain = val;
        else if (k == "vOffset") next.vOffset = val;
        else if (k == "iSens") next.iSens = val;
        else if (k == "tGain") next.tGain = val;
        else if (k == "tOffset") next.tOffset = val;
      }
      from = end + 1;
    }
    // Reject values that would hide a fault.
    if (next.vGain > 0.8f && next.vGain < 1.2f && next.iSens > 0.15f && next.iSens < 0.22f &&
        next.tGain > 0.8f && next.tGain < 1.2f && fabsf(next.vOffset) < 1.0f && fabsf(next.tOffset) < 10.0f) {
      portENTER_CRITICAL(&calMux);
      cal = next;
      portEXIT_CRITICAL(&calMux);
      prefs.putBytes("cal", &next, sizeof(next));
      Serial.printf("Calibration version %ld applied.\n", next.version);
    }
  }
  http.end();
}

static bool postRecord(const Record &r) {
  static char json[1400];
  int n = snprintf(json, sizeof(json),
                   "{\"deviceId\":\"%s\",\"bootId\":%lu,\"seq\":%lu,\"uptimeMs\":%lu,\"voltage\":%.4f,"
                   "\"current\":%.4f,\"temperature\":%.2f,\"ambient\":%.2f,\"prediction\":%d,"
                   "\"confidence\":%.4f,\"confirmed\":%d,\"ruleBased\":%s,\"relayClosed\":%s,\"latched\":%s,"
                   "\"rssi\":%d,\"ip\":\"%s\",\"features\":[",
                   DEVICE_ID, (unsigned long)bootId, (unsigned long)r.seq, (unsigned long)r.uptimeMs, r.v, r.i, r.t,
                   r.ambient, r.prediction, r.confidence, r.confirmed, r.ruleBased ? "true" : "false",
                   r.relayClosed ? "true" : "false", r.latched ? "true" : "false", (int)WiFi.RSSI(),
                   WiFi.localIP().toString().c_str());
  for (int k = 0; k < NUM_FEATURES; k++)
    n += snprintf(json + n, sizeof(json) - n, "%s%.6f", k ? "," : "", r.features[k]);
  snprintf(json + n, sizeof(json) - n, "]}");

  HTTPClient http;
  http.setConnectTimeout(2000);
  http.setTimeout(2000);
  if (!http.begin(String(SERVER_URL) + "/api/device/telemetry")) return false;
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-api-key", DEVICE_API_KEY);
  const int code = http.POST(json);
  long version = 0;
  bool refresh = false;
  if (code >= 200 && code < 300 && jsonLong(http.getString(), "calibrationVersion", version))
    refresh = version != cal.version;
  http.end();
  if (refresh) fetchCalibration();
  if (code == 401) Serial.println("Server rejected DEVICE_API_KEY.");
  // Drop records the server calls malformed so they cannot block the queue.
  return (code >= 200 && code < 300) || code == 400;
}

static void networkTask(void *) {
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  uint32_t lastAttempt = millis();
  for (;;) {
    if (WiFi.status() != WL_CONNECTED) {
      if (millis() - lastAttempt > 10000) {
        Serial.println("Wi-Fi down, reconnecting...");
        WiFi.disconnect();
        WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
        lastAttempt = millis();
      }
      vTaskDelay(pdMS_TO_TICKS(500));
      continue;
    }
    Record r;
    if (xQueuePeek(outbox, &r, pdMS_TO_TICKS(200)) == pdTRUE) {
      if (postRecord(r)) xQueueReceive(outbox, &r, 0);
      else vTaskDelay(pdMS_TO_TICKS(2000));
    }
  }
}

// ---------------------------------------------------------------- main
void setup() {
  pinMode(PIN_RELAY, OUTPUT);
  setRelay(false);  // fail safe until commissioned
  Serial.setTxBufferSize(1024);  // logging must not stall the sampling loop
  Serial.begin(115200);
  Serial.setTimeout(50);
  pinMode(PIN_RESET, INPUT_PULLUP);
  analogReadResolution(12);
  analogSetPinAttenuation(PIN_VOLTAGE, ADC_11db);
  analogSetPinAttenuation(PIN_CURRENT, ADC_11db);
  analogSetPinAttenuation(PIN_RAIL, ADC_11db);
  analogSetPinAttenuation(PIN_TEMP, ADC_0db);  // LM35 stays below 1 V

  prefs.begin("vlsi", false);
  if (prefs.getBytesLength("cal") == sizeof(cal)) prefs.getBytes("cal", &cal, sizeof(cal));
  bootId = esp_random();
  protection.needed = CONFIRM_WINDOWS;
  outbox = xQueueCreate(60, sizeof(Record));
  commission();
  setRelay(protection.relayClosed());
  delay(200);
  xTaskCreatePinnedToCore(networkTask, "net", 8192, nullptr, 1, nullptr, 0);
}

void loop() {
  static TickType_t wake = xTaskGetTickCount();
  static float recentI[5];
  static int recent = 0, recentCount = 0;
  vTaskDelayUntil(&wake, pdMS_TO_TICKS(1000 / SAMPLING_HZ));

  float v, i, t;
  sampleSet(v, i, t);

  // Immediate over-current cut-out, independent of the model.
  recentI[recent] = i;
  recent = (recent + 1) % 5;
  if (recentCount < 5) recentCount++;
  const float meanI = (recentI[0] + recentI[1] + recentI[2] + recentI[3] + recentI[4]) / 5;
  if (!protection.latched && recentCount == 5 && meanI > INSTANT_TRIP_AMPS && meanI <= 3.5f) {
    protection.trip(v < 6.0f ? SHORT_CIRCUIT : OVER_CURRENT);
    setRelay(false);
    Serial.printf("Instant trip: %.2f A\n", meanI);
    sinceWindow = STRIDE_SIZE;  // report it with the next full window
  }

  if (settleSamples > 0) {
    settleSamples--;
    return;
  }

  bufV[head] = v;
  bufI[head] = i;
  bufT[head] = t;
  head = (head + 1) % WINDOW_SIZE;
  if (filled < WINDOW_SIZE) filled++;
  if (++sinceWindow >= STRIDE_SIZE && filled == WINDOW_SIZE) {
    sinceWindow = 0;
    processWindow();
  }

  handleResetButton(t, !sampleInvalid(v, i, t));
  handleSerial();
}
