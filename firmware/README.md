# Companion micro:bit Firmware (Universal Hex)

This folder contains the MakeCode TypeScript source (`main.ts` + `pxt.json`) for the companion firmware that bridges micro:bit V1 & V2 hardware to USB Serial (`115200` baud).

## Building the `.hex` File (No Local Toolchain Required)

1. Open [https://makecode.microbit.org/](https://makecode.microbit.org/) in your browser.
2. Click **New Project**, name it `scratch-webserial-firmware`, and switch the editor toggle at the top from **Blocks** to **JavaScript**.
3. Replace the contents of `main.ts` with [main.ts](./main.ts).
4. Click **Download** (or the `...` menu next to Download → **Download as File**) to save the compiled **Universal Hex** file.
5. Rename the downloaded file to `scratch-webserial.hex` and copy it into `firmware/scratch-webserial.hex`.

Once `firmware/scratch-webserial.hex` is in place, the built-in **WebUSB Flasher** on the local companion page (`http://localhost:8080`) will automatically detect and flash it to any connected micro:bit V1 or V2 with a single click!
