// Compile-time constants. Keep in step with circuit_diagrams/PIN_CONNECTIONS.md
#pragma once
#if __has_include("secrets.h")
#include "secrets.h"
#else
#include "secrets.example.h"
#endif

// Pin map (dissertation Table 3.1; indicator and buzzer pins removed)
#define PIN_VOLTAGE 34   // ADC1_CH6  30k/7.5k divider
#define PIN_CURRENT 35   // ADC1_CH7  ACS712 OUT through 10k/18k divider
#define PIN_TEMP    32   // ADC1_CH4  LM35 OUT
#define PIN_RAIL    33   // ADC1_CH5  5 V rail through 10k/10k divider
#define PIN_RELAY   25
#define PIN_RESET   13   // push-button to GND

// 1 = module energises on HIGH. Many opto-isolated modules are active LOW: set 0.
// Verify with hardware_tests/test_relay before connecting the load.
#define RELAY_ACTIVE_HIGH 1

#define V_DIVIDER_RATIO 5.0f             // (30k+7.5k)/7.5k
#define I_DIVIDER_RATIO (28.0f / 18.0f)  // (10k+18k)/18k
#define RAIL_DIVIDER_RATIO 2.0f
#define ACS_SENSITIVITY 0.185f           // V/A, ACS712-05B
#define LM35_MV_PER_C 10.0f

#define BURST 8                  // conversions averaged after one discarded
#define CONFIRM_WINDOWS 3
#define INSTANT_TRIP_AMPS 1.35f  // mean of 5 samples (50 ms)
#define HARD_TEMP_LIMIT_C 85.0f
#define RESET_TEMP_LIMIT_C 50.0f
#define RESET_HOLD_MS 1000
#define TELEMETRY_EVERY_WINDOWS 4  // about once a second
