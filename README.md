# Web Serial Scratch (Custom TurboWarp Fork & Firmware Suite)

Plug-and-play **USB Web Serial** hardware support for **Scratch / TurboWarp** directly in the browser — **no Scratch Link or desktop software installation required**.

Designed for classrooms, Code Clubs, and locked-down public computer labs where installing companion apps is restricted or impossible.

Try it out at [Web Serial Scratch](https://tomfahey.github.io/scratch-web-serial/).

---

## Key Features

- **Zero-Install Classroom Editor (`turbowarp/`)**: A self-hosted fork of TurboWarp (`scratch-vm` + `scratch-gui`) with **micro:bit (USB)**, **ESP32 (USB)**, and **Raspberry Pi Pico (USB)** built directly into the Extensions Library.
- **Official `.sb3` Compatibility for micro:bit**: Replaces the BLE/Scratch Link transport underneath the official `microbit` extension ID and opcodes so existing Scratch micro:bit lessons work unchanged, while adding **micro:bit V2** blocks (capacitive logo, sound level, expressive sounds, speaker tones) and **10-bit analog pin readings** (`P0–P2`).
- **In-Browser Firmware Flashing**: Students can flash companion firmware straight from the editor's connection modal — no external tools required:
  - **BBC micro:bit (V1 & V2)**: One-click **WebUSB** Universal Hex flashing via `@microbit/microbit-connection`.
  - **ESP32 / ESP32-S3 / ESP32-C3**: One-click **Web Serial** flashing via `esptool-js`.
  - **Raspberry Pi Pico / Pico W / Pico 2**: One-click **UF2** copy to the `RPI-RP2` / `RP2350` drive via the File System Access API (with direct download fallback).
- **Standalone Extensions & Local Hardware Tester (`extension/`, `web/`)**: Also includes standalone unsandboxed TurboWarp extensions and a local companion page with a live sensor/LED serial tester.

---

Try it out at [Scratch Web Serial](https://tomfahey.github.io/scratch-web-serial/).

## Supported Boards

| Board | Built-in Editor Extension | Standalone Extension | Companion Firmware | Protocol |
| :--- | :--- | :--- | :--- | :--- |
| **BBC micro:bit (V1 & V2)** | `microbit` | `extension/microbit-webserial.js` | `firmware/main.ts` (MakeCode Universal Hex) | [docs/PROTOCOL.md](docs/PROTOCOL.md) |
| **ESP32 / S3 / C3** | `esp32` | `extension/esp32-webserial.js` | `firmware/esp32/esp32_webserial/esp32_webserial.ino` | [docs/MCU_PROTOCOL.md](docs/MCU_PROTOCOL.md) |
| **Raspberry Pi Pico / W / 2** | `pico` | `extension/pico-webserial.js` | `firmware/pico/pico_webserial/pico_webserial.ino` & `firmware/pico/main.py` | [docs/MCU_PROTOCOL.md](docs/MCU_PROTOCOL.md) |

---

## Browser & OS Requirements

- **Browser**: Desktop or Chromebook **Google Chrome**, **Microsoft Edge**, or **Opera** (Web Serial & WebUSB are not supported in Firefox or Safari).
- **HTTPS**: Required in production (`localhost` works for local development).
- **OS Drivers**:
  - **micro:bit V1/V2, ESP32-S3/C3 (native USB), Raspberry Pi Pico**: Plug-and-play on Windows 10/11, macOS, and ChromeOS (no drivers needed).
  - **Classic ESP32 (CP2102 / CH340)**: May require USB-serial drivers on Windows.
  - **Linux**: Add the user to the `dialout` group or configure udev rules.

---

## Project Structure

```text
├── docs/
│   ├── PROTOCOL.md              # micro:bit Web Serial wire protocol
│   └── MCU_PROTOCOL.md          # Shared ESP32 & Pico Web Serial wire protocol
├── firmware/
│   ├── main.ts                  # MakeCode TypeScript firmware for micro:bit V1 & V2
│   ├── esp32/                   # Arduino C++ firmware for ESP32 / S3 / C3
│   ├── pico/                    # Arduino-Pico (.uf2) and MicroPython (main.py) firmware
│   └── dist/                    # Compiled binaries + manifest.json
├── extension/                   # Standalone unsandboxed TurboWarp extensions
├── web/                         # Local companion UI, multi-board flasher, and static servers
├── scripts/
│   └── build-firmware.ps1       # Automated firmware compiler (mkc + arduino-cli)
├── turbowarp/
│   ├── scratch-vm/              # Custom VM with src/io/webSerial.js & built-in extensions
│   └── scratch-gui/             # Custom GUI with WebSerialStep modal & embedded firmwares
└── .github/workflows/
    └── deploy-pages.yml         # Automated GitHub Pages build & deploy workflow
```

---

## Local Development

### 1. Run the Custom TurboWarp Editor Locally
```powershell
npm install
npm run build:editor
npm run serve:editor
```
Open the printed URL (e.g. `http://localhost:4174/editor.html`) in Chrome or Edge, click **Add Extension**, and choose **micro:bit (USB)**, **ESP32 (USB)**, or **Raspberry Pi Pico (USB)**.

### 2. Run the Standalone Hardware Tester & Flasher
```powershell
npm run dev
```
Open the printed URL (e.g. `http://localhost:4173`) to flash boards, test sensors/LEDs directly, or copy standalone extension URLs for [turbowarp.org](https://turbowarp.org/editor) (*Add Extension → Custom Extension → check "Run without sandbox"*).

### 3. Rebuild Companion Firmware Binaries
```powershell
npm run build:microbit   # Rebuilds micro:bit Universal Hex via MakeCode CLI (mkc)
npm run build:firmware   # Rebuilds all 7 binaries (micro:bit + ESP32 + Pico) via mkc & arduino-cli
```
After rebuilding firmware, copy `firmware/dist/*` into `turbowarp/scratch-gui/static/firmware/` and run `npm run build:editor`.

---

## Deploying to GitHub Pages

This repository includes [.github/workflows/deploy-pages.yml](.github/workflows/deploy-pages.yml) to build and deploy `turbowarp/scratch-gui/build/` automatically over HTTPS:

1. Push the repository to GitHub on branch `main`.
2. Go to **Settings → Pages → Build and deployment → Source** and select **GitHub Actions**.
3. Once the workflow finishes, open `https://<your-username>.github.io/<your-repo-name>/editor.html`.

---

## Licenses

- Custom extensions, firmware, and tooling in this repository are MIT-licensed.
- `turbowarp/scratch-vm` and `turbowarp/scratch-gui` retain their upstream open-source licenses (BSD-3-Clause / GPL-3.0); see the `LICENSE` files inside each folder.
