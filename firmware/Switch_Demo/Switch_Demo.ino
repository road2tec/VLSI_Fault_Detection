/*
 * Switch demo for a build without sensors or load.
 * The sensor data is SIMULATED on the PC; the ESP32, switches, relay and Wi-Fi are real.
 *
 *   Toggle OFF            healthy circuit
 *   Toggle ON             the selected fault
 *   Button short press    select the next fault (toggle ON)
 *   Button held 1 s       reset a tripped relay
 *
 * Wiring: button D13-GND, toggle D27-GND, relay IN D25 (VCC to VIN, GND to GND).
 */
#include <WiFi.h>
#include <HTTPClient.h>
#include "secrets.h"

#define PIN_BUTTON 13
#define PIN_TOGGLE 27
#define PIN_RELAY  25
#define RELAY_ACTIVE_HIGH 1   // set 0 if the relay works the other way round

// Server class numbers. Warnings first, then the faults that open the relay.
const int FAULTS[] = {1, 3, 4, 2, 5, 6, 7};
const char *NAMES[] = {"OPEN CIRCUIT", "VOLTAGE DROP", "LOOSE CONNECTION", "SHORT CIRCUIT",
                       "OVER-CURRENT", "OVER-TEMPERATURE", "SENSOR FAILURE"};
const int FAULT_COUNT = 7;

int selected = 0;
bool resetWanted = false;

void setRelay(bool closed) {
  digitalWrite(PIN_RELAY, (closed == (bool)RELAY_ACTIVE_HIGH) ? HIGH : LOW);
}

void readButton() {
  static bool down = false, held = false;
  static uint32_t since = 0;
  const bool now = digitalRead(PIN_BUTTON) == LOW;
  if (now && !down) { down = true; held = false; since = millis(); }
  if (down && now && !held && millis() - since >= 1000) {
    held = true;
    resetWanted = true;
    Serial.println("Reset requested");
  }
  if (!now && down) {
    down = false;
    if (!held && millis() - since > 30 && digitalRead(PIN_TOGGLE) == LOW) {
      selected = (selected + 1) % FAULT_COUNT;
      Serial.printf("Selected: %s\n", NAMES[selected]);
    }
  }
}

void report() {
  const bool faultOn = digitalRead(PIN_TOGGLE) == LOW;
  HTTPClient http;
  http.setConnectTimeout(1000);
  http.setTimeout(2000);
  if (!http.begin(String(SERVER_URL) + "/api/device/switch")) return;
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-api-key", DEVICE_API_KEY);
  const String body = String("{\"condition\":") + (faultOn ? FAULTS[selected] : 0) +
                      ",\"reset\":" + (resetWanted ? "true" : "false") + "}";
  const int code = http.POST(body);
  if (code == 200) {
    const bool closed = http.getString().indexOf("\"relayClosed\":true") >= 0;
    setRelay(closed);
    resetWanted = false;
    Serial.printf("scenario=%s relay=%s (simulated data)\n",
                  faultOn ? NAMES[selected] : "HEALTHY", closed ? "CLOSED" : "OPEN");
  } else {
    Serial.printf("Server not reached (code %d)\n", code);
  }
  http.end();
}

void setup() {
  pinMode(PIN_RELAY, OUTPUT);
  setRelay(false);
  pinMode(PIN_BUTTON, INPUT_PULLUP);
  pinMode(PIN_TOGGLE, INPUT_PULLUP);
  Serial.begin(115200);
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
}

void loop() {
  static uint32_t lastReport = 0, lastRetry = 0;
  readButton();
  if (WiFi.status() != WL_CONNECTED) {
    setRelay(false);
    if (millis() - lastRetry > 10000) {
      lastRetry = millis();
      Serial.println("Connecting to Wi-Fi...");
      WiFi.disconnect();
      WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
    }
  } else if (millis() - lastReport >= 1000) {
    lastReport = millis();
    report();
  }
  delay(10);
}
