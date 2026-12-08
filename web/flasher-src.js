import { createUSBConnection } from '@microbit/microbit-connection/usb';
import { createUniversalHexFlashDataSource } from '@microbit/microbit-connection/universal-hex';
import { ESPLoader, Transport } from 'esptool-js';

export function isWebUSBSupported() {
    return typeof navigator !== 'undefined' && 'usb' in navigator;
}

export function isWebSerialSupported() {
    return typeof navigator !== 'undefined' && 'serial' in navigator;
}

export function isDirectoryPickerSupported() {
    return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
}

/**
 * 1. BBC micro:bit (V1 & V2) — WebUSB Universal Hex Flasher
 */
export async function flashHexViaWebUSB(hexString, onProgress) {
    if (!isWebUSBSupported()) {
        throw new Error('WebUSB is not supported in this browser. Please use Chrome, Edge, or Opera.');
    }

    const usb = createUSBConnection();
    try {
        if (onProgress) onProgress(0, 'Connecting to micro:bit via WebUSB...');
        await usb.initialize();
        await usb.connect();

        if (onProgress) onProgress(5, 'Preparing Universal Hex...');
        const dataSource = createUniversalHexFlashDataSource(hexString);

        await usb.flash(dataSource, {
            partial: true,
            progress: (value) => {
                const ratio = typeof value === 'number'
                    ? value
                    : (value && typeof value.progress === 'number' ? value.progress : 0);
                const pct = Math.max(5, Math.min(100, Math.round(ratio * 100)));
                if (onProgress) onProgress(pct, `Flashing micro:bit... ${pct}%`);
            }
        });

        if (onProgress) onProgress(100, 'Flash complete! micro:bit is rebooting...');
    } catch (err) {
        const code = err && err.code;
        if (code === 'no-device-selected') throw new Error('No micro:bit selected.');
        if (code === 'device-in-use') {
            throw new Error('micro:bit USB interface is in use by another tab or app (e.g. MakeCode). Close it and try again.');
        }
        if (code === 'device-disconnected') {
            throw new Error('micro:bit disconnected during flashing. Reconnect the USB cable and try again.');
        }
        throw err;
    } finally {
        try { await usb.disconnect(); } catch (_) {}
        try { usb.dispose(); } catch (_) {}
    }
}

/**
 * 2. ESP32 / ESP32-S3 / ESP32-C3 — Web Serial Flasher via esptool-js
 */
export async function flashEsp32ViaWebSerial(binaryData, offset = 0, onProgress) {
    if (!isWebSerialSupported()) {
        throw new Error('Web Serial is not supported in this browser. Please use Chrome, Edge, or Opera.');
    }

    const filters = [
        { usbVendorId: 0x303a }, // Espressif native USB
        { usbVendorId: 0x10c4 }, // CP210x
        { usbVendorId: 0x1a86 }, // CH340 / CH9102
        { usbVendorId: 0x0403 }  // FTDI
    ];

    let port;
    try {
        if (onProgress) onProgress(0, 'Select your ESP32 serial port...');
        port = await navigator.serial.requestPort({ filters });
    } catch (err) {
        if (err && err.name === 'NotFoundError') throw new Error('No ESP32 selected.');
        throw err;
    }

    const transport = new Transport(port, false);
    try {
        if (onProgress) onProgress(5, 'Connecting to ESP32 bootloader...');
        const loader = new ESPLoader({
            transport,
            baudrate: 460800,
            romBaudrate: 115200
        });

        const chipName = await loader.main();
        if (onProgress) onProgress(12, `Detected ${chipName}. Writing firmware...`);

        const dataBytes = binaryData instanceof Uint8Array ? binaryData : new Uint8Array(binaryData);
        await loader.writeFlash({
            fileArray: [{ data: dataBytes, address: offset }],
            flashMode: 'keep',
            flashFreq: 'keep',
            flashSize: 'keep',
            eraseAll: false,
            compress: true,
            reportProgress: (_fileIndex, written, total) => {
                const pct = Math.max(12, Math.min(99, Math.round(12 + (written / total) * 86)));
                if (onProgress) onProgress(pct, `Flashing ${chipName}... ${pct}%`);
            }
        });

        await loader.after('hard_reset');
        if (onProgress) onProgress(100, `Flash complete! ${chipName} is rebooting...`);
    } finally {
        try { await transport.disconnect(); } catch (_) {}
    }
}

/**
 * 3. Raspberry Pi Pico / Pico W / Pico 2 — UF2 Flash via File System Access API (RPI-RP2 drive)
 */
export async function flashPicoUf2ToDrive(uf2Bytes, filename, onProgress) {
    if (!isDirectoryPickerSupported()) {
        downloadBinaryFile(uf2Bytes, filename);
        if (onProgress) {
            onProgress(100, `Downloaded ${filename}. Hold BOOTSEL on your Pico, plug it in, and drag ${filename} onto the RPI-RP2 drive.`);
        }
        return;
    }

    if (onProgress) onProgress(10, 'Hold BOOTSEL while plugging in Pico, then pick the RPI-RP2 / RP2350 drive...');
    let dirHandle;
    try {
        dirHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
    } catch (err) {
        if (err && err.name === 'AbortError') throw new Error('Drive selection cancelled.');
        throw err;
    }

    if (onProgress) onProgress(50, `Copying ${filename} to ${dirHandle.name}...`);
    const fileHandle = await dirHandle.getFileHandle(filename, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(uf2Bytes);
    await writable.close();

    if (onProgress) onProgress(100, `Copied ${filename} to ${dirHandle.name}! Pico will reboot automatically.`);
}

export function downloadBinaryFile(bytes, filename) {
    const blob = new Blob([bytes], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
