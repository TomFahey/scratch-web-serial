import {
    flashHexViaWebUSB,
    flashEsp32ViaWebSerial,
    flashPicoUf2ToDrive,
    downloadBinaryFile,
    isWebUSBSupported,
    isWebSerialSupported
} from '/dist/flasher.bundle.js';

const MANIFEST_URL = '/firmware/dist/manifest.json';
const FALLBACK_HEX_URL = '/firmware/scratch-webserial.hex';
const DAPLINK_FILTERS = [{ usbVendorId: 0x0d28, usbProductId: 0x0204 }];

// --- DOM Elements ---
const browserWarning = document.getElementById('browserWarning');
const firmwareSelect = document.getElementById('firmwareSelect');
const btnFlashDefault = document.getElementById('btnFlashDefault');
const btnDownloadFirmware = document.getElementById('btnDownloadFirmware');
const hexFileInput = document.getElementById('hexFileInput');
const flashProgressWrap = document.getElementById('flashProgressWrap');
const flashProgressFill = document.getElementById('flashProgressFill');
const flashStatus = document.getElementById('flashStatus');

const boardSelect = document.getElementById('boardSelect');
const extUrlInput = document.getElementById('extUrlInput');
const btnLaunchTurboWarp = document.getElementById('btnLaunchTurboWarp');
const btnCopyUrl = document.getElementById('btnCopyUrl');

const btnSerialConnect = document.getElementById('btnSerialConnect');
const btnSerialDisconnect = document.getElementById('btnSerialDisconnect');
const serialStatus = document.getElementById('serialStatus');
const valButtons = document.getElementById('valButtons');
const valTilt = document.getElementById('valTilt');
const valPins = document.getElementById('valPins');
const valGesture = document.getElementById('valGesture');
const valV2 = document.getElementById('valV2');
const valEnv = document.getElementById('valEnv');
const ledMatrixEl = document.getElementById('ledMatrix');
const txtDisplay = document.getElementById('txtDisplay');
const btnSendText = document.getElementById('btnSendText');
const btnClearLed = document.getElementById('btnClearLed');
const btnPlayTone = document.getElementById('btnPlayTone');
const btnPlayHappy = document.getElementById('btnPlayHappy');
const btnStopSound = document.getElementById('btnStopSound');

// --- Browser Capability Check ---
const hasSerial = 'serial' in navigator;
const hasUSB = isWebUSBSupported();
if (!hasSerial || !hasUSB) {
    const missing = [];
    if (!hasSerial) missing.push('Web Serial');
    if (!hasUSB) missing.push('WebUSB');
    browserWarning.textContent = `Your browser does not support ${missing.join(' and ')}. Please open this page in Chrome, Edge, or Opera on desktop/Chromebook.`;
}

// --- TurboWarp Launcher Setup ---
const BOARD_EXTENSIONS = {
    microbit: '/extension/microbit-webserial.js',
    esp32: '/extension/esp32-webserial.js',
    pico: '/extension/pico-webserial.js'
};

function updateSelectedExtensionUrl() {
    const path = BOARD_EXTENSIONS[boardSelect.value] || BOARD_EXTENSIONS.microbit;
    extUrlInput.value = `${window.location.origin}${path}`;
}

boardSelect.addEventListener('change', updateSelectedExtensionUrl);
updateSelectedExtensionUrl();
btnLaunchTurboWarp.href = 'https://turbowarp.org/editor';

btnCopyUrl.addEventListener('click', async () => {
    await navigator.clipboard.writeText(extUrlInput.value);
    btnCopyUrl.textContent = 'Copied!';
    setTimeout(() => {
        btnCopyUrl.textContent = 'Copy Extension URL';
    }, 1500);
});

// --- Multi-Board Firmware Flasher ---
let firmwareCatalog = [];

function setFlashStatus(msg, cls = '') {
    flashStatus.textContent = msg;
    flashStatus.className = `status-text ${cls}`.trim();
}

function getSelectedFirmware() {
    return firmwareCatalog.find((f) => f.id === firmwareSelect.value) || null;
}

function updateFlashButtons() {
    const fw = getSelectedFirmware();
    if (!fw) {
        btnFlashDefault.disabled = true;
        btnDownloadFirmware.disabled = true;
        return;
    }
    btnDownloadFirmware.disabled = false;
    if (fw.method === 'webusb') {
        btnFlashDefault.disabled = !hasUSB;
        btnFlashDefault.textContent = 'Flash micro:bit (WebUSB)';
    } else if (fw.method === 'esptool') {
        btnFlashDefault.disabled = !isWebSerialSupported();
        btnFlashDefault.textContent = 'Flash ESP32 (Web Serial)';
    } else if (fw.method === 'uf2') {
        btnFlashDefault.disabled = false;
        btnFlashDefault.textContent = 'Flash Pico (Copy UF2 to Drive)';
    }
}

async function loadFirmwareCatalog() {
    firmwareCatalog = [];
    try {
        const resp = await fetch(MANIFEST_URL);
        if (resp.ok) {
            const manifest = await resp.json();
            if (Array.isArray(manifest.firmwares)) {
                firmwareCatalog = manifest.firmwares;
            }
        }
    } catch (_) {}

    // Fallback to raw micro:bit hex if manifest hasn't been generated yet
    if (firmwareCatalog.length === 0) {
        try {
            const head = await fetch(FALLBACK_HEX_URL, { method: 'HEAD' });
            if (head.ok) {
                firmwareCatalog.push({
                    id: 'microbit',
                    name: 'BBC micro:bit (V1 & V2)',
                    file: 'scratch-webserial.hex',
                    url: FALLBACK_HEX_URL,
                    method: 'webusb'
                });
            }
        } catch (_) {}
    }

    firmwareSelect.innerHTML = '';
    for (const fw of firmwareCatalog) {
        const opt = document.createElement('option');
        opt.value = fw.id;
        const kb = fw.size ? ` (${Math.round(fw.size / 1024)} KB)` : '';
        opt.textContent = `${fw.name}${kb}`;
        firmwareSelect.appendChild(opt);
    }

    updateFlashButtons();
    if (firmwareCatalog.length > 0) {
        setFlashStatus(`Ready: ${firmwareCatalog.length} firmware binary(s) available.`, 'ok');
    } else {
        setFlashStatus('No compiled firmware binaries found yet. Run scripts/build-firmware.ps1 or choose a local .hex below.');
    }
}

firmwareSelect.addEventListener('change', updateFlashButtons);

async function runFlashTask(taskFn) {
    if (serialPort) {
        await disconnectSerial();
    }
    flashProgressWrap.style.display = 'block';
    flashProgressFill.style.width = '0%';
    btnFlashDefault.disabled = true;
    btnDownloadFirmware.disabled = true;
    hexFileInput.disabled = true;

    try {
        await taskFn((pct, stage) => {
            flashProgressFill.style.width = `${pct}%`;
            setFlashStatus(stage, pct === 100 ? 'ok' : '');
        });
    } catch (err) {
        setFlashStatus(err.message || String(err), 'error');
    } finally {
        hexFileInput.disabled = false;
        updateFlashButtons();
    }
}

btnFlashDefault.addEventListener('click', async () => {
    const fw = getSelectedFirmware();
    if (!fw) return;
    await runFlashTask(async (onProgress) => {
        onProgress(2, `Fetching ${fw.file}...`);
        const resp = await fetch(fw.url);
        if (!resp.ok) throw new Error(`Could not load ${fw.url}`);

        if (fw.method === 'webusb') {
            const hex = await resp.text();
            await flashHexViaWebUSB(hex, onProgress);
        } else if (fw.method === 'esptool') {
            const bytes = new Uint8Array(await resp.arrayBuffer());
            await flashEsp32ViaWebSerial(bytes, fw.offset || 0, onProgress);
        } else if (fw.method === 'uf2') {
            const bytes = new Uint8Array(await resp.arrayBuffer());
            await flashPicoUf2ToDrive(bytes, fw.file, onProgress);
        }
    });
});

btnDownloadFirmware.addEventListener('click', async () => {
    const fw = getSelectedFirmware();
    if (!fw) return;
    try {
        const resp = await fetch(fw.url);
        if (!resp.ok) throw new Error(`Could not load ${fw.url}`);
        const bytes = new Uint8Array(await resp.arrayBuffer());
        downloadBinaryFile(bytes, fw.file);
        setFlashStatus(`Downloaded ${fw.file}.`, 'ok');
    } catch (err) {
        setFlashStatus(err.message || String(err), 'error');
    }
});

hexFileInput.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const hex = await file.text();
    await runFlashTask((onProgress) => flashHexViaWebUSB(hex, onProgress));
    hexFileInput.value = '';
});

loadFirmwareCatalog();

// --- Live Web Serial Hardware Tester ---
let serialPort = null;
let serialReader = null;
let readableClosed = null;
let serialWriter = null;
let writableClosed = null;
let matrixBits = new Array(25).fill(0);

// Build 5x5 interactive LED grid
for (let i = 0; i < 25; i++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'led-cell';
    btn.title = `LED (${i % 5}, ${Math.floor(i / 5)})`;
    btn.addEventListener('click', () => {
        matrixBits[i] = matrixBits[i] ? 0 : 1;
        btn.classList.toggle('on', Boolean(matrixBits[i]));
        sendSerialLine(`MAT:${matrixBits.join('')}`);
    });
    ledMatrixEl.appendChild(btn);
}

function setTesterControlsEnabled(enabled) {
    btnSerialConnect.disabled = enabled;
    btnSerialDisconnect.disabled = !enabled;
    btnSendText.disabled = !enabled;
    btnClearLed.disabled = !enabled;
    btnPlayTone.disabled = !enabled;
    btnPlayHappy.disabled = !enabled;
    btnStopSound.disabled = !enabled;
}

class LineBreakTransformer {
    constructor() {
        this.buffer = '';
    }
    transform(chunk, controller) {
        this.buffer += chunk;
        const lines = this.buffer.split('\n');
        this.buffer = lines.pop() || '';
        for (const line of lines) {
            const trimmed = line.replace(/\r$/, '').trim();
            if (trimmed) controller.enqueue(trimmed);
        }
    }
}

async function sendSerialLine(line) {
    if (!serialWriter) return;
    try {
        await serialWriter.write(line + '\n');
    } catch (_) {}
}

function handleSerialLine(line) {
    if (line.startsWith('PONG:')) {
        serialStatus.textContent = `Connected (${line})`;
        serialStatus.className = 'status-text ok';
        return;
    }

    if (line.startsWith('S:')) {
        const f = line.slice(2).split(',');
        if (f.length >= 10) {
            valButtons.textContent = `A: ${f[0]} · B: ${f[1]}`;
            valTilt.textContent = `${f[2]} / ${f[3]}`;
            const g = parseInt(f[4], 10) || 0;
            if (g & 4) valGesture.textContent = 'jumped';
            else if (g & 2) valGesture.textContent = 'shaken';
            else if (g & 1) valGesture.textContent = 'moved';
            const pins = parseInt(f[5], 10) || 0;
            valPins.textContent = `${pins & 1 ? 1 : 0} · ${pins & 2 ? 1 : 0} · ${pins & 4 ? 1 : 0}`;
            valV2.textContent = `Logo: ${f[6]} · Mic: ${f[7]}`;
            valEnv.textContent = `${f[8]}°C · ${f[9]}`;
        }
    }
}

async function disconnectSerial() {
    if (serialReader) {
        try { await serialReader.cancel(); } catch (_) {}
        serialReader = null;
    }
    if (readableClosed) {
        await readableClosed.catch(() => {});
        readableClosed = null;
    }
    if (serialWriter) {
        try { await serialWriter.close(); } catch (_) {}
        serialWriter = null;
    }
    if (writableClosed) {
        await writableClosed.catch(() => {});
        writableClosed = null;
    }
    if (serialPort) {
        try { await serialPort.close(); } catch (_) {}
        serialPort = null;
    }
    setTesterControlsEnabled(false);
    serialStatus.textContent = 'Disconnected';
    serialStatus.className = 'status-text';
}

btnSerialConnect.addEventListener('click', async () => {
    if (!hasSerial) return;
    try {
        serialPort = await navigator.serial.requestPort({ filters: DAPLINK_FILTERS });
        await serialPort.open({ baudRate: 115200 });

        const encoder = new TextEncoderStream();
        writableClosed = encoder.readable.pipeTo(serialPort.writable);
        serialWriter = encoder.writable.getWriter();

        const decoder = new TextDecoderStream();
        readableClosed = serialPort.readable.pipeTo(decoder.writable);
        serialReader = decoder.readable
            .pipeThrough(new TransformStream(new LineBreakTransformer()))
            .getReader();

        setTesterControlsEnabled(true);
        serialStatus.textContent = 'Connected — sending PING...';
        serialStatus.className = 'status-text';

        sendSerialLine('PING');

        (async () => {
            try {
                while (serialReader) {
                    const { value, done } = await serialReader.read();
                    if (done) break;
                    if (value) handleSerialLine(value);
                }
            } catch (_) {
                // Disconnected
            }
        })();
    } catch (err) {
        serialPort = null;
        if (err && err.name !== 'NotFoundError') {
            serialStatus.textContent = `Error: ${err.message || err}`;
            serialStatus.className = 'status-text error';
        }
    }
});

btnSerialDisconnect.addEventListener('click', disconnectSerial);

btnSendText.addEventListener('click', () => {
    sendSerialLine(`TXT:${txtDisplay.value}`);
});

btnClearLed.addEventListener('click', () => {
    matrixBits.fill(0);
    ledMatrixEl.querySelectorAll('.led-cell').forEach((el) => el.classList.remove('on'));
    sendSerialLine('CLR');
});

btnPlayTone.addEventListener('click', () => sendSerialLine('TONE:440,300'));
btnPlayHappy.addEventListener('click', () => sendSerialLine('SND:happy'));
btnStopSound.addEventListener('click', () => sendSerialLine('STOP'));
