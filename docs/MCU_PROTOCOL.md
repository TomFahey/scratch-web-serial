# Generic Microcontroller Web Serial Protocol (v1 — ESP32 & Raspberry Pi Pico)

This protocol is shared by the **ESP32** (`firmware/esp32/`) and **Raspberry Pi Pico** (`firmware/pico/`) companion firmwares and their respective TurboWarp extensions (`extension/esp32-webserial.js`, `extension/pico-webserial.js`).

## Serial Link Parameters

- **Baud Rate**: `115200`, 8N1 (for native USB CDC boards like ESP32-S3/C3 and RP2040/RP2350, USB runs at full USB speed regardless of nominal baud)
- **Line Delimiter**: `\n` (`0x0A`), stripping trailing `\r` (`0x0D`)
- **Encoding**: UTF-8 / ASCII text lines

---

## Handshake

| Direction | Frame | Description |
| :--- | :--- | :--- |
| Browser → Device | `PING` | Request board & protocol identification |
| Device → Browser | `PONG:1:ESP32` / `PONG:1:ESP32S3` / `PONG:1:PICO` | Protocol version (`1`) and board identifier |

---

## Device → Browser (Telemetry, ~50 Hz)

```text
S:<digitalHex>:<adcCsv>:<tempC>
```

| Field | Format | Description |
| :--- | :--- | :--- |
| `digitalHex` | Hex uint32 (e.g. `00000014`) | Bitmask of GPIO digital states (bit `N` = GPIO `N`, `1` = HIGH, `0` = LOW) |
| `adcCsv` | Comma-separated integers (`0..4095`) | 12-bit ADC readings for the board's analog pins (`A0,A1,A2` on Pico; `ADC0..ADC5` on ESP32) |
| `tempC` | Number (e.g. `24.5`) | On-chip die temperature in °C |

---

## Browser → Device (Commands)

| Command | Format | Description |
| :--- | :--- | :--- |
| Handshake | `PING` | Replies with `PONG:1:<BOARD>` |
| Built-in LED | `LED:<0\|1>` | Turns the on-board LED off (`0`) or on (`1`) |
| Pin Mode | `MODE:<pin>:<IN\|IN_UP\|IN_DOWN\|OUT>` | Configures GPIO `<pin>` as input, input with pull-up/pull-down, or output |
| Digital Write | `SET:<pin>:<0\|1>` | Sets GPIO `<pin>` LOW (`0`) or HIGH (`1`) (auto-configures `OUT`) |
| PWM Output | `PWM:<pin>:<0..255>` | Sets 8-bit PWM duty cycle on `<pin>` (`0` = off, `255` = 100%) |
| Servo Angle | `SERVO:<pin>:<0..180>` | Drives a 50 Hz hobby servo on `<pin>` to `<0..180>` degrees (500–2500 µs pulse) |
| Play Tone | `TONE:<pin>:<freq>,<ms>` | Plays square-wave tone on `<pin>` (`freq=0` stops tone, `ms=0` plays continuously) |
| Reset Outputs | `RST` | Turns off LED, stops tones/PWM, and resets outputs safely |
