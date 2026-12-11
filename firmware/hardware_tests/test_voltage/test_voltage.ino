// Voltage divider on GPIO34. Compare the reading with a multimeter.
void setup() {
  Serial.begin(115200);
  analogSetPinAttenuation(34, ADC_11db);
}
void loop() {
  uint32_t mv = 0;
  for (int k = 0; k < 64; k++) mv += analogReadMilliVolts(34);
  mv /= 64;
  Serial.printf("pin=%lu mV  bus=%.3f V\n", (unsigned long)mv, mv / 1000.0f * 5.0f);
  delay(500);
}
