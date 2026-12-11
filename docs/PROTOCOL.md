# Micro:bit Web Serial Wire Protocol (v1)

This document defines the bidirectional serial protocol used between the companion micro:bit firmware (`firmware/main.ts`) and the browser Web Serial transport (`extension/microbit-webserial.js`, and later `scratch-vm/src/io/webSerial.js`).

## Serial Link Parameters

- **Interface**: USB CDC ACM (DAPLink Virtual COM Port)
- **USB Filter**: `usbVendorId: 0x0d28`, `usbProductId: 0x0204` (ARM mbed / DAPLink — micro:bit V1 & V2)
- **Baud Rate**: `115200`
- **Framing**: 8N1 (8 data bits, no parity, 1 stop bit)
- **Line Delimiter**: `\n` (`0x0A`). Receivers MUST strip trailing `\r` (`0x0D`) if present.
- **Encoding**: UTF-8 / ASCII text lines (easy to inspect in any serial monitor and trivial to frame with a `TransformStream`).

---

## Handshake

When the browser opens the serial port, it sends `PING\n` (retrying up to 3 times over ~1.5s to allow the micro:bit UART to settle after port open).

| Direction | Frame | Description |
| :--- | :--- | :--- |
| Browser → Device | `PING` | Request firmware identification |
| Device → Browser | `PONG:1:V2` or `PONG:1:V1` | Protocol version (`1`) and hardware revision (`V1` or `V2`) |

If no valid `PONG:` response is received before timeout, the browser closes the port and reports a `FIRMWARE_MISMATCH` error so the user can flash the companion `.hex` via WebUSB.

---

## Device → Browser (Telemetry)

The micro:bit streams a compact state frame at **~25 Hz** (every 40 ms):

```text
S:<btnA>,<btnB>,<tiltX>,<tiltY>,<gestures>,<pins>,<logo>,<mic>,<temp>,<light>,<a0>,<a1>,<a2>,<dmask>
```

| Field | Type / Range | Description |
| :--- | :--- | :--- |
| `btnA` | `0` or `1` | Button A pressed |
| `btnB` | `0` or `1` | Button B pressed |
| `tiltX` | integer (`-100..100`) | Scratch-compatible X tilt (left negative, right positive; mapped from accelerometer X) |
| `tiltY` | integer (`-100..100`) | Scratch-compatible Y tilt (front/back; mapped from accelerometer Y) |
| `gestures` | bitmask (`0..7`) | Latched gesture flags since last frame: `1` = moved, `2` = shaken, `4` = jumped (freefall) |
| `pins` | bitmask (`0..7`) | Pin touch / ground connection (for pins in touch mode): `1` = P0, `2` = P1, `4` = P2 |
| `logo` | `0` or `1` | Capacitive touch logo (V2 only; always `0` on V1) |
| `mic` | `0..255` | Microphone sound level (V2 only; `0` on V1) |
| `temp` | integer | On-board temperature in °C |
| `light` | `0..255` | LED matrix light level sensor |
| `a0`, `a1`, `a2` | `0..1023` | 10-bit analog readings for P0, P1, P2 (active when pin is set to analog mode `A`; `0` otherwise) |
| `dmask` | bitmask (`0..7`) | Digital pin HIGH states (active when pin is set to digital mode `D`): `1` = P0, `2` = P1, `4` = P2 |

### Gesture Latching
Because Scratch hat blocks (`when shaken`, `when moved`, `when jumped`) poll at ~30 FPS, the firmware latches gesture events for at least one telemetry interval (or ~200 ms) and clears the latch after transmitting so short shakes/jumps are never missed.

---

## Browser → Device (Commands)

Commands are single ASCII lines terminated with `\n`. Unknown commands are safely ignored.

| Command | Format | Description |
| :--- | :--- | :--- |
| Handshake | `PING` | Replies with `PONG:1:<hw>` |
| Display Text | `TXT:<text>` | Scrolls `<text>` on the 5×5 LED matrix (newlines stripped, truncated to 64 chars) |
| Display Matrix | `MAT:<25 chars of 0/1>` | Sets the 5×5 LED matrix in row-major order (index `y * 5 + x`, `0` = off, `1` = on) |
| Clear Display | `CLR` | Turns off all 25 LEDs |
| Play Tone | `TONE:<freq>,<ms>` | Plays a tone at `<freq>` Hz for `<ms>` ms (`0` ms = continuous until `STOP`, `freq=0` = stop) |
| Stop Sound | `STOP` | Stops any currently playing tone or sound |
| Play Sound (V2) | `SND:<name>` | Plays a built-in V2 expressive sound: `giggle`, `happy`, `hello`, `mysterious`, `sad`, `slide`, `soaring`, `spring`, `twinkle`, `yawn` |
| Pin Mode | `PINMODE:<0\|1\|2>:<T\|A\|D>` | Sets P0, P1, or P2 to `T` (touch, default), `A` (analog ADC `0..1023`), or `D` (digital input `0/1`) |

### Outbound Throttling
To prevent a Scratch `forever` loop from flooding the 115200-baud UART buffer, the browser transport coalesces / rate-limits display commands (`MAT`, `TXT`, `CLR`) with a ~30 ms minimum interval (latest-wins).
