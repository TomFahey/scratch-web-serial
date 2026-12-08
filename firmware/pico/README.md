# Raspberry Pi Pico Companion Firmware (Web Serial)

Two ready-to-use firmware options implementing [MCU_PROTOCOL.md](../../docs/MCU_PROTOCOL.md) for **Raspberry Pi Pico, Pico W, Pico 2, and Pico 2 W**.

## Option A: MicroPython (`main.py` — Fastest, Zero Compile)
1. Flash official MicroPython onto your Pico (hold **BOOTSEL**, plug in USB, drag-and-drop the MicroPython `.uf2`).
2. Copy [main.py](./main.py) onto the Pico using **Thonny** (File → Save As → Raspberry Pi Pico → `main.py`) or `mpremote cp main.py :main.py`.
3. Close Thonny (so it releases the serial port) and connect in TurboWarp!

## Option B: C++ / Arduino-Pico (`.uf2` — Highest Performance)
1. In **Arduino IDE 2.x**, install the **Raspberry Pi Pico/RP2040/RP2350** board package by Earle Philhower.
2. Open [pico_webserial.ino](./pico_webserial/pico_webserial.ino), select your Pico board, and click **Upload** (or **Sketch → Export Compiled Binary** to produce a drag-and-drop `.uf2` file for classrooms!).

> **Plug-and-Play Note:** Raspberry Pi Pico uses native USB CDC ACM (`VID 0x2E8A`) and requires **no drivers** on Windows 10/11, macOS, or ChromeOS.
