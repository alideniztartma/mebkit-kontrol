# MEBKİT Uno firmware 2.0 — test candidate

The firmware communicates on hardware UART D0/D1, 9600 baud. Disconnect the HM-10 while uploading the sketch. Keep wheels lifted before testing on the real robot. Use the known-good 1.4 sketch if hardware testing reveals incompatibility; this candidate has not been physically validated.

| Hardware | Pins |
|---|---|
| Left motor | D5/D6 |
| Right motor | D9/D10 |
| HC-SR04 | TRIG D8, ECHO D7 |
| Line sensors | A0/A1/A2 |
| Stop button | D12 active low |
| Buzzer | D13 |
| Bluetooth | D0/D1, 9600 baud |

The wheel flags retain the 1.4 defaults (6); verify direction with wheels lifted. No servo is present; D11 remains unused. TRIG is 12 **microseconds**, not milliseconds. Echo capture uses an Uno pin-change interrupt; no blocking pulseIn or search of reversed pins. The fixed pin direction prevents contention with the sensor's output. No valid echo within 30 ms returns distance zero, not a measured clear path. Avoid/follow stop on unknown distance; line mode stops on close valid distance. Manual control remains possible with no echo (no assurance of clearance; always supervise). Close valid distance <=12 cm inhibits forward manual motion until a valid reading >=15 cm clears it (a missing echo cannot release a known close obstruction). Reverse/pivot still work, and no rear sensor exists. No odometry sensor is present.

Protocol is newline-terminated 1.4 compatible. New response: `I,MEBKIT,2.0`.
- `M l r` refreshes manual motor lease only; `P n` refreshes autonomous lease only. Watchdog W 200–5000 ms defaults to 700 ms. App sends autonomous P <=150 ms. Expiration stops motors, exits autonomous and cancels buzzer; ping cannot restart the robot. S/I/K/D/Q stop motion immediately. Reconnect must send S then I; D0/D1 has no independent BLE link-status input, so a disconnected robot can only detect missing commands via lease expiry. A synchronized app must never replay stale movement.
- `A 0` stops, A 1 line follows, A 2 avoids, A 3 follows at a distance. No automatic reverse without rear visibility. D12 held inhibits all motor commands; release does not resume old motion.
- `K flags trim`: legacy bits 0/1 motor reversals, 2 swap left/right, 4 line inversion; 3/5 ignored, 6 explicitly no sonar. Trim -40..40. Configuration stops motion.
- U requests next sample; C responds with one center sample and C,E. V accepted without driving a pin. D rechecks the configured pin pair. Q reports same diagnosis prefix, reversed pulse always 0 (not probed).
- T telemetry period 0 or 100–1000 ms; average speeds are command estimates, not measured wheel speeds. Missing echo is 0. Invalid, non-ASCII, truncated or overflow lines do not renew lease or execute a partial command. At 9600 baud, telemetry is skipped if UART transmit buffer lacks space rather than blocking motion.

## Validation

Host functional simulation (fake clock, GPIO, serial, and echo edges):

```sh
g++ -std=c++17 -Ifirmware/tests firmware/tests/firmware_test.cpp -o /tmp/mebkit-fw-test
/tmp/mebkit-fw-test
```

This covers manual/auto watchdogs, malformed and overflow commands, reconnect stop, button press, sonar-close forward stop vs retreat, nonblocking diagnostic, explicit no-sonar, and manual stop. It does not validate electrical behavior, real BLE latency, motor polarity, line sensor polarity, current draw, or braking distance. Separately, official Arduino AVR core 1.8.8 and AVR-GCC 7.3.0 compiled and linked the sketch for ATmega328P at 16 MHz with warnings enabled: 11,710 bytes program and 376 bytes static RAM, no warnings. Physical wheel-lift tests and low-speed supervised ground tests are required before relying on this version.
