// Push-button between GPIO13 and GND (internal pull-up).
void setup() {
  Serial.begin(115200);
  pinMode(13, INPUT_PULLUP);
}
void loop() {
  static int last = -1;
  int now = digitalRead(13);
  if (now != last) {
    Serial.println(now == LOW ? "Button PRESSED" : "Button released");
    last = now;
  }
  delay(30);
}
