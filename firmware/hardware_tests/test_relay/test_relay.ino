// Relay on GPIO25. Run with the LOAD SUPPLY OFF and listen for the click.
// If the relay is on while the monitor says OFF, set RELAY_ACTIVE_HIGH 0.
#define RELAY_ACTIVE_HIGH 1
void drive(bool on) { digitalWrite(25, (on == (bool)RELAY_ACTIVE_HIGH) ? HIGH : LOW); }
void setup() {
  Serial.begin(115200);
  pinMode(25, OUTPUT);
  drive(false);
}
void loop() {
  drive(true);
  Serial.println("Relay ON (contact closed)");
  delay(2000);
  drive(false);
  Serial.println("Relay OFF (contact open)");
  delay(2000);
}
