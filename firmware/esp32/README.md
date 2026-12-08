# ESP32 Companion Firmware (Web Serial)

Arduino C++ firmware implementing [MCU_PROTOCOL.md](../../docs/MCU_PROTOCOL.md) for **ESP32**, **ESP32-S3**, and **ESP32-C3**.

## Flashing via Arduino IDE

1. Install **Arduino IDE 2.x** and add the **esp32** board package (by Espressif Systems) via Boards Manager.
2. Open [esp32_webserial.ino](./esp32_webserial/esp32_webserial.ino).
3. Select your board (e.g., **ESP32 Dev Module**, **ESP32S3 Dev Module**, or **ESP32C3 Dev Module**).
   - *ESP32-S3 / C3 native USB tip:* Enable **Tools → USB CDC On Boot → Enabled** so `Serial` routes over the USB-C port.
4. Click **Upload**.

## Analog Pin Mapping (`ADC0`–`ADC5`)

| Channel | Classic ESP32 | ESP32-S3 | ESP32-C3 |
| :--- | :--- | :--- | :--- |
| `ADC0` | GPIO 32 | GPIO 1 | GPIO 0 |
| `ADC1` | GPIO 33 | GPIO 2 | GPIO 1 |
| `ADC2` | GPIO 34 | GPIO 3 | GPIO 2 |
| `ADC3` | GPIO 35 | GPIO 4 | GPIO 3 |
| `ADC4` | GPIO 36 (VP) | GPIO 5 | GPIO 4 |
| `ADC5` | GPIO 39 (VN) | GPIO 6 | *(unused)* |

> **Classroom Tip:** ESP32-S3 and ESP32-C3 use native USB CDC ACM and are **plug-and-play** on Windows 10/11, macOS, and ChromeOS with no driver installation required. Classic ESP32 boards with CP2102/CH340 chips may require a USB-serial driver on Windows.
