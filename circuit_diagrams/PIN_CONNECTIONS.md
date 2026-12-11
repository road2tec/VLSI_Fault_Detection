# ESP32 pin connections

| ESP32 pin | Signal | Wiring | Pin voltage at 12 V / worst case |
|---|---|---|---|
| GPIO34 (ADC1_CH6) | Load node voltage | 30 kΩ from LOAD NODE; 7.5 kΩ and 100 nF to GND | 2.40 V / 3.0 V at 15 V |
| GPIO35 (ADC1_CH7) | ACS712 OUT | 10 kΩ series; 18 kΩ and 100 nF to GND | 1.61 V idle / 3.21 V if OUT reaches 5 V |
| GPIO33 (ADC1_CH5) | 5 V rail monitor | 10 kΩ from 5 V; 10 kΩ to GND | 2.50 V |
| GPIO32 (ADC1_CH4) | LM35 OUT | 1 kΩ series; 100 nF and 100 kΩ to GND | 0.25 V at 25 °C / 1.0 V at 100 °C |
| GPIO25 | Relay IN | Direct; 10 kΩ to GND (active-high module) | 3.3 V logic |
| GPIO13 | Reset button | Button to GND, internal pull-up | 3.3 V |
| VIN | 5 V out (from USB) | ACS712 VCC, LM35 +VS, relay VCC | |
| GND | Ground | Single star point with the load supply negative | |

All analogue inputs use ADC1 because ADC2 is unavailable while Wi-Fi is on.
**Never connect more than 3.3 V to any ESP32 pin. Do not raise the load supply above 15 V.**

## Changes from the dissertation, and why

| Dissertation | This build | Reason |
|---|---|---|
| LEDs on GPIO27/14/12, buzzer on GPIO26 | Removed | Required: all indication is on the website |
| ACS712 OUT to GPIO35 through 1 kΩ | 10 kΩ / 18 kΩ divider | OUT can reach 5 V, above the ESP32 limit |
| LM35 on default attenuation | 0 dB attenuation | The 11 dB range cannot read the LM35's low output accurately |
| ESP32 fed from the load supply through 7805 | ESP32 powered by USB | A short circuit pulls the load supply down and would reset the controller |
| ULN2003 relay driver | Relay module's own driver | The module already has a driver and flyback diode |
| 1 A fuse | 2 A fuse, supply limit 1.5 A | Over-current testing draws about 1 A and would blow a 1 A fuse |
| 5 W load resistors | See component list | At 12 V a 22 Ω load dissipates 6.5 W and a 15 Ω load 9.6 W |
| Over-current by replacing 47 Ω with 10 Ω | 15 Ω switched in parallel (S5) | 12 V on 10 Ω is 14.4 W |
| Three supply voltages | Fixed 12 V ±3% | A lower supply cannot be told apart from a voltage drop |
| Sensor failure does not open the relay | Opens the relay | Fail safe: protection cannot work with a blind sensor |
