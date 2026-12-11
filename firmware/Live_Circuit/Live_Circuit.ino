/*
 * Live circuit test: real faults on a small low-voltage circuit, detected by fixed
 * rules (not by the ML model). Nothing here is simulated.
 *
 *   Test line  : D26 -> toggle -> D27      open = OPEN CIRCUIT, chattering = LOOSE CONNECTION
 *   Short      : button between D13 - GND  pressed = SHORT CIRCUIT (line pulled to ground)
 *   Sensor     : ACS712 OUT -> 10k -> D32  missing signal = SENSOR FAILURE
 *   Relay      : IN D25, opens on short circuit and sensor failure (latched)
 *   Reset      : BOOT button on the ESP32 board
 */
#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiUdp.h>
#include "secrets.h"

#define PIN_OUT    26
#define PIN_LINE   27
#define PIN_SHORT  13
#define PIN_SENSOR 32
#define PIN_RELAY  25
#define PIN_RESET  0

const char *state = "HEALTHY";
const char *latchedFault = nullptr;
uint32_t changes[4] = {0, 0, 0, 0};   // times of the last line changes
int sensorMv = 0;
bool lineOk = false, shorted = false;

// This relay board triggers on LOW and does not release with a 3.3 V HIGH,
// so "off" leaves the pin disconnected (input) instead of driving it high.
void setRelay(bool closed) {
  if (closed) {
    pinMode(PIN_RELAY, OUTPUT);
    digitalWrite(PIN_RELAY, LOW);
  } else {
    pinMode(PIN_RELAY, INPUT);
  }
}

int readSensor() {
  pinMode(PIN_SENSOR, INPUT_PULLDOWN);  // discharge, so an unplugged wire reads low
  delay(2);
  pinMode(PIN_SENSOR, INPUT);
  delay(3);
  return analogReadMilliVolts(PIN_SENSOR);
}

void evaluate() {
  static bool raw = false;
  static uint32_t rawSince = 0;
  static int badSensor = 0;
  const uint32_t now = millis();

  const bool level = digitalRead(PIN_LINE) == HIGH;
  if (level != raw) { raw = level; rawSince = now; }
  if (raw != lineOk && now - rawSince >= 15) {
    lineOk = raw;
    for (int k = 3; k > 0; k--) changes[k] = changes[k - 1];
    changes[0] = now ? now : 1;
  }
  shorted = digitalRead(PIN_SHORT) == LOW;
  sensorMv = readSensor();
  const bool sensorOk = sensorMv > 1900 && sensorMv < 2900;  // idle ACS712 is about 2.5 V
  badSensor = sensorOk ? 0 : badSensor + 1;

  if (shorted) latchedFault = "SHORT_CIRCUIT";
  else if (badSensor > 20 && !latchedFault) latchedFault = "SENSOR_FAILURE";
  if (digitalRead(PIN_RESET) == LOW && !shorted && sensorOk) latchedFault = nullptr;

  const bool chattering = changes[3] && now - changes[3] < 4000;
  state = latchedFault ? latchedFault
          : chattering ? "LOOSE_CONNECTION"
          : lineOk     ? "HEALTHY"
                       : "OPEN_CIRCUIT";
  setRelay(!latchedFault);
}

String serverUrl;      // found on the network, not written into the code
int failures = 0;

// Ask everyone on this Wi-Fi where the project laptop is.
void findServer() {
  WiFiUDP udp;
  udp.begin(41235);
  udp.beginPacket(WiFi.broadcastIP(), 41234);
  udp.print("VLSI-DISCOVER");
  udp.endPacket();
  const uint32_t from = millis();
  while (millis() - from < 600) {
    if (udp.parsePacket()) {
      char reply[32] = {0};
      udp.read(reply, sizeof(reply) - 1);
      if (strncmp(reply, "VLSI-SERVER:", 12) == 0) {
        serverUrl = "http://" + udp.remoteIP().toString() + ":" + String(atoi(reply + 12));
        failures = 0;
        Serial.println("Server found: " + serverUrl);
        break;
      }
    }
    delay(10);
  }
  if (!serverUrl.length()) Serial.println("Looking for the laptop...");
  udp.stop();
}

void report() {
  if (!serverUrl.length()) { findServer(); return; }
  HTTPClient http;
  http.setConnectTimeout(800);
  http.setTimeout(1000);
  if (!http.begin(serverUrl + "/api/device/lines")) return;
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-api-key", DEVICE_API_KEY);
  char body[200];
  snprintf(body, sizeof(body),
           "{\"state\":\"%s\",\"lineOk\":%s,\"shorted\":%s,\"sensorMv\":%d,\"relayClosed\":%s}",
           state, lineOk ? "true" : "false", shorted ? "true" : "false", sensorMv,
           latchedFault ? "false" : "true");
  const int code = http.POST(body);
  Serial.printf("state=%s line=%d short=%d sensor=%dmV server=%d\n", state, lineOk, shorted, sensorMv, code);
  http.end();
  failures = code == 200 ? 0 : failures + 1;
  if (failures >= 5) serverUrl = "";   // laptop moved: search again
}

void setup() {
  setRelay(false);
  pinMode(PIN_OUT, OUTPUT);
  digitalWrite(PIN_OUT, HIGH);
  pinMode(PIN_LINE, INPUT_PULLDOWN);
  pinMode(PIN_SHORT, INPUT_PULLUP);
  pinMode(PIN_RESET, INPUT_PULLUP);
  Serial.begin(115200);
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
}

void loop() {
  static uint32_t lastReport = 0, lastRetry = 0;
  static const char *sent = "";
  evaluate();
  if (WiFi.status() != WL_CONNECTED) {
    if (millis() - lastRetry > 10000) {
      lastRetry = millis();
      Serial.println("Connecting to Wi-Fi...");
      WiFi.disconnect();
      WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    }
  } else if (state != sent || millis() - lastReport >= 700) {
    sent = state;
    lastReport = millis();
    report();
  }
  delay(5);
}
