// ACS712-05B through 10k/18k on GPIO35, 5 V rail monitor on GPIO33.
// Start with NO load current: the offset is captured in setup().
float zeroFrac = 0.5f;
float avg(int pin) {
  uint32_t s = 0;
  for (int k = 0; k < 256; k++) s += analogReadMilliVolts(pin);
  return s / 256.0f;
}
float sensorVolts() { return avg(35) / 1000.0f * (28.0f / 18.0f); }
float railVolts() { return avg(33) / 1000.0f * 2.0f; }
void setup() {
  Serial.begin(115200);
  analogSetPinAttenuation(35, ADC_11db);
  analogSetPinAttenuation(33, ADC_11db);
  delay(1000);
  zeroFrac = sensorVolts() / railVolts();
  Serial.printf("Zero offset = %.4f of rail (expect about 0.50)\n", zeroFrac);
}
void loop() {
  float rail = railVolts(), out = sensorVolts();
  Serial.printf("rail=%.3f V  out=%.3f V  I=%.3f A\n", rail, out, (out - zeroFrac * rail) / 0.185f);
  delay(500);
}
