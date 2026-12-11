# Hardware guide

Diagrams: `circuit_diagram.svg`, `system_architecture.svg` (open in a browser). Pins: `PIN_CONNECTIONS.md`.

> **Status: this hardware design has NOT been built or tested.** The firmware compiles and its
> feature, model and relay logic pass tests on a PC. Check every rating against the datasheet of the
> part you actually buy, and have your lab supervisor review the circuit before powering it.
> Low-voltage DC only. Never connect mains AC.

## Component list

| Qty | Component | Rating / note |
|---|---|---|
| 1 | ESP32 DevKit (ESP32-WROOM-32) + USB cable | |
| 1 | ACS712-05B module | ±5 A, 185 mV/A |
| 1 | LM35DZ | TO-92 |
| 1 | 1-channel 5 V relay module | Contacts ≥ 5 A at 30 V DC; prefer **high-level trigger** |
| 1 | Push-button (momentary) | reset |
| 1 | Regulated bench supply | 12 V, adjustable current limit |
| 1 | Fuse holder + 2 A fast fuse | |
| 1 | Resistor 100 Ω | 5 W (dissipates 1.4 W) |
| 1 | Resistor 47 Ω | 25 W aluminium-clad (3.1 W) |
| 1 | Resistor 22 Ω | 25 W aluminium-clad (6.5 W) |
| 1 | Resistor 15 Ω | 25 W aluminium-clad (9.6 W), over-current |
| 1 | Resistor 0.5 Ω | 5 W, short-circuit element |
| 1 | Resistor 4.7 Ω | 10 W, voltage-drop element |
| 1 | Wire-wound rheostat 50 Ω | ≥ 10 W, loose-connection element |
| 1 | Heatsink | for the load resistors |
| 5 | SPST switches S1 to S5 | ≥ 3 A DC |
| 1 + 1 | 30 kΩ, 7.5 kΩ | 1% |
| 4 | 10 kΩ | |
| 1 each | 18 kΩ, 1 kΩ, 100 kΩ | |
| 3 | 100 nF ceramic | |
| 1 | 10 µF electrolytic | ≥ 16 V |
| | Breadboard, jumpers, screw terminals, ≥ 0.5 mm² wire | |

**Do not run load current through the breadboard or thin jumpers.** Use screw terminals and thick wire for
everything drawn in red; the breadboard is for the sensing circuits only. The resistors get hot.

## Assembly (verify each step before the next)

1. **Supply:** set 12.0 V and a 1.5 A current limit with nothing connected. Check the limit by briefly
   connecting the supply through the 0.5 Ω resistor: the supply must show about 1.5 A. Switch off.
2. **ESP32 alone:** power by USB, upload `firmware/hardware_tests/test_reset_button` after wiring the button.
3. **Relay:** wire VCC, GND, IN and the 10 kΩ. Upload `test_relay` (load supply OFF). The module must be
   released when the sketch prints OFF. For an active-low module set `RELAY_ACTIVE_HIGH 0` in both the test
   sketch and `config.h`, and replace the pull-down with a 10 kΩ pull-up to 3V3. If an active-low module
   will not release with 3.3 V logic, use a high-level-trigger module.
4. **Load path:** supply + → fuse → ACS712 IP+/IP− → relay COM/NO → 4.7 Ω (S3 across) → rheostat (S4
   across) → LOAD NODE → S1 → load resistor → supply −. Add the S2 and S5 branches. Check continuity with
   the supply off.
5. **Voltage divider:** build it, confirm with a multimeter that its output is about 2.4 V **before**
   connecting GPIO34. Run `test_voltage`.
6. **Current sensor:** build the 10 k/18 k divider and the rail monitor. Run `test_current` with no load:
   the zero offset must be close to 0.50. If current reads negative under load, swap IP+ and IP−.
7. **Temperature:** fix the LM35 to the load heatsink. Run `test_temperature`.
8. **Ground:** take each sensor return separately to the star point at the supply negative.
9. **Wi-Fi:** edit and run `test_wifi`.
10. **Main firmware:** copy `secrets.example.h` to `secrets.h`, fill it in (the Hardware Connection page shows
    the values), and upload `firmware/VLSI_Fault_Detection`. Board: *ESP32 Dev Module*. Boot with the heatsink
    cool: ambient temperature and current zero are captured at start-up.

## Calibration (Sensor Calibration page)

The ESP32 must be connected. For each channel enter *dashboard reading* and *reference meter reading*,
then **Compute and save**. Voltage: 9 V and 12 V (then return the supply to 12.0 V). Current: 100 Ω, 47 Ω,
22 Ω with a series ammeter. Temperature: cool and warm, against a thermometer on the heatsink.
Save one channel at a time and wait for the readings to update before the next calibration.

## Fault switches (normal state: S1, S3, S4 closed; S2, S5 open)

| Condition | Action | Load to use | Relay |
|---|---|---|---|
| Healthy | normal state | 100, 47 or 22 Ω | stays closed |
| Open circuit | open S1 | any | stays closed |
| Short circuit | close S2 for at most 2 s | 47 Ω | trips |
| Voltage drop | open S3 | 22 or 47 Ω | stays closed |
| Loose connection | open S4 and move the rheostat / tap the terminal | 47 or 100 Ω | stays closed |
| Over-current | close S5 | 47 Ω | trips |
| Over-temperature | warm the heatsink with a hair dryer | any | trips above about 60 °C |
| Sensor failure | unplug one sense wire at its source | 47 or 100 Ω | trips |

After a trip, remove the cause and **hold the reset button for 1 second**. There is no remote reset.

## Protection layers

1. Supply current limit (1.5 A): independent of any software. Never skip it.
2. Fuse (2 A): backup if the limit is set wrongly.
3. Firmware instant cut-out: above 1.35 A for 50 ms.
4. Model verdict confirmed over 3 windows (about 1 s), sensor validity rule, 85 °C hard limit.

The relay uses the normally-open contact, so an unpowered or resetting ESP32 leaves the load disconnected.

## Test results and retraining on real data (strongly recommended)

The shipped model learned from **simulated** signals. Expect errors on real hardware until it is retrained.

1. Hardware Connection page → *Record a hardware test* gives the real accuracy per condition.
2. To build a real dataset, open the Serial Monitor (115200) and send `L0` to `L7` (the class number:
   0 healthy, 1 open, 2 short, 3 drop, 4 loose, 5 over-current, 6 over-temperature, 7 sensor), and `L-` to
   stop. In this mode model-based trips are paused, but the instant over-current cut-out and the 85 °C limit
   stay active, so short-circuit runs record very little: classes 2 may need many repeats.
3. Record **at least 10 separate sessions per class** at different loads, and save the whole serial log.
4. On the PC: `ml-service\.venv\Scripts\python ml-service\train.py --csv serial_log.txt`
   (this overwrites the shipped models and `model.h`; keep a copy first). Then re-upload the firmware.
