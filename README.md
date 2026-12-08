# Web Serial Hardware Extensions for Scratch / TurboWarp

Plug-and-play USB Web Serial support for microcontrollers in the browser — **no Scratch Link required**.

Try it out at [Scratch Web Serial](https://tomfahey.github.io/scratch-web-serial/).

## Supported Boards

| Board | TurboWarp Extension | Companion Firmware | Protocol |
| :--- | :--- | :--- | :--- |
| **BBC micro:bit (V1 & V2)** | `extension/microbit-webserial.js` | `firmware/main.ts` (MakeCode Universal Hex + WebUSB flasher) | [docs/PROTOCOL.md](docs/PROTOCOL.md) |
| **ESP32 / S3 / C3** | `extension/esp32-webserial.js` | `firmware/esp32/esp32_webserial/esp32_webserial.ino` (Arduino C++) | [docs/MCU_PROTOCOL.md](docs/MCU_PROTOCOL.md) |
| **Raspberry Pi Pico / W / 2** | `extension/pico-webserial.js` | `firmware/pico/main.py` (MicroPython) & `firmware/pico/pico_webserial/pico_webserial.ino` (Arduino-Pico `.uf2`) | [docs/MCU_PROTOCOL.md](docs/MCU_PROTOCOL.md) |

---

## Quickstart

### 1. Install & Build
```bash
npm install
npm run build:flasher
npm start
```
Then open **http://localhost:3000** (or the URL printed in the terminal) in **Chrome** or **Edge**.

### 2. Compile & Flash the Companion Firmware
1. Open [https://makecode.microbit.org/](https://makecode.microbit.org/), create a new project, switch to **JavaScript**, and paste [firmware/main.ts](firmware/main.ts).
2. Click **Download** to save the compiled **Universal Hex** file.
3. Either:
   - Save it as `firmware/scratch-webserial.hex` and click **Flash Companion Firmware (USB)** on `http://localhost:3000`, **or**
   - Pick the downloaded `.hex` directly using the file picker on `http://localhost:3000` to flash over WebUSB.

### 3. Test & Launch in TurboWarp
- Verify buttons, tilt, LEDs, and V2 sensors in the **Live Web Serial Hardware Tester** on `http://localhost:3000` (then click **Disconnect** so the serial port is free).
- Click **Launch TurboWarp Editor** (or load `http://localhost:3000/extension/microbit-webserial.js` as a Custom Extension in TurboWarp with **Run without sandbox** checked).
- Click the **Connect micro:bit (USB)** button block in the micro:bit (USB) palette!

---

## Next Step: Folding into a Hosted TurboWarp / Scratch Fork

The `MicrobitSerialTransport` class in [extension/microbit-webserial.js](extension/microbit-webserial.js) and the wire protocol in [docs/PROTOCOL.md](docs/PROTOCOL.md) are structured to drop cleanly into `scratch-vm/src/io/webSerial.js` and `scratch-vm/src/extensions/scratch3_microbit/index.js` when you are ready to build a self-hosted classroom fork.
