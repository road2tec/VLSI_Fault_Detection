// LM35 on GPIO32 (0 dB attenuation, valid about 10 to 95 C).
void setup() {
  Serial.begin(115200);
  analogSetPinAttenuation(32, ADC_0db);
}
void loop() {
  uint32_t mv = 0;
  for (int k = 0; k < 64; k++) mv += analogReadMilliVolts(32);
  mv /= 64;
  Serial.printf("pin=%lu mV  temperature=%.1f C\n", (unsigned long)mv, mv / 10.0f);
  delay(500);
}
