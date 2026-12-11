// Checks Wi-Fi and that the dashboard PC is reachable.
#include <WiFi.h>
#include <HTTPClient.h>
const char *SSID = "YOUR_WIFI_NAME";
const char *PASS = "YOUR_WIFI_PASSWORD";
const char *URL = "http://192.168.1.100:5000/api/health";
void setup() {
  Serial.begin(115200);
  WiFi.begin(SSID, PASS);
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print(".");
  }
  Serial.printf("\nConnected, IP %s\n", WiFi.localIP().toString().c_str());
}
void loop() {
  HTTPClient http;
  http.begin(URL);
  int code = http.GET();
  Serial.printf("HTTP %d %s\n", code, code > 0 ? http.getString().c_str() : "(check IP and Windows Firewall)");
  http.end();
  delay(5000);
}
