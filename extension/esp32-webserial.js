// Name: ESP32 (Web Serial)
// ID: esp32webserial
// Description: Connect to an ESP32, ESP32-S3, or ESP32-C3 over USB using Web Serial.
// License: MIT

(function (Scratch) {
    'use strict';

    if (!Scratch.extensions.unsandboxed) {
        throw new Error('The ESP32 (Web Serial) extension must run unsandboxed to access navigator.serial.');
    }

    const BAUD_RATE = 115200;
    const ESP32_USB_FILTERS = [
        { usbVendorId: 0x303a }, // Espressif native USB (ESP32-S2 / S3 / C3 / C6)
        { usbVendorId: 0x10c4 }, // Silicon Labs CP210x
        { usbVendorId: 0x1a86 }, // WCH CH340 / CH9102
        { usbVendorId: 0x0403 }  // FTDI
    ];
    const HANDSHAKE_TIMEOUT_MS = 2500;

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
                if (trimmed.length > 0) controller.enqueue(trimmed);
            }
        }
        flush(controller) {
            const trimmed = this.buffer.replace(/\r$/, '').trim();
            if (trimmed.length > 0) controller.enqueue(trimmed);
        }
    }

    class Esp32SerialTransport {
        constructor({ onTelemetry }) {
            this.onTelemetry = onTelemetry;
            this.port = null;
            this.reader = null;
            this.readableClosed = null;
            this.writer = null;
            this.writableClosed = null;

            this.connected = false;
            this.boardTag = '';
            this.statusMessage = 'disconnected';
            this._writeQueue = Promise.resolve();
            this._pongResolver = null;
            this._disconnectHandler = (e) => {
                if (this.port && e.target === this.port) this.disconnect();
            };
        }

        async connect(useFilters = true) {
            if (!('serial' in navigator)) {
                const msg = 'Web Serial is not supported in this browser. Use Chrome, Edge, or Opera.';
                this.statusMessage = msg;
                alert(msg);
                return false;
            }

            if (this.connected || this.port) {
                await this.disconnect();
            }

            try {
                this.statusMessage = 'selecting device...';
                this.port = await navigator.serial.requestPort(
                    useFilters ? { filters: ESP32_USB_FILTERS } : {}
                );
            } catch (err) {
                this.statusMessage = err && err.name === 'NotFoundError'
                    ? 'disconnected'
                    : `Selection failed: ${err.message || err}`;
                return false;
            }

            try {
                this.statusMessage = 'opening port...';
                await this.port.open({ baudRate: BAUD_RATE });
            } catch (err) {
                this.port = null;
                const msg = (err && (err.name === 'NetworkError' || err.name === 'InvalidStateError'))
                    ? 'Port busy: ESP32 is already open in another tab or app (e.g. Arduino Serial Monitor).'
                    : `Failed to open port: ${err.message || err}`;
                this.statusMessage = msg;
                alert(msg);
                return false;
            }

            navigator.serial.addEventListener('disconnect', this._disconnectHandler);

            const encoder = new TextEncoderStream();
            this.writableClosed = encoder.readable.pipeTo(this.port.writable);
            this.writer = encoder.writable.getWriter();

            const decoder = new TextDecoderStream();
            this.readableClosed = this.port.readable.pipeTo(decoder.writable);
            this.reader = decoder.readable
                .pipeThrough(new TransformStream(new LineBreakTransformer()))
                .getReader();

            this._startReadLoop();

            this.statusMessage = 'handshaking...';
            const ok = await this._performHandshake();
            if (!ok) {
                await this.disconnect();
                const msg = 'FIRMWARE_MISMATCH: ESP32 did not respond to PING. Flash firmware/esp32/esp32_webserial.ino first.';
                this.statusMessage = msg;
                alert(msg);
                return false;
            }

            this.connected = true;
            this.statusMessage = `connected (${this.boardTag})`;
            return true;
        }

        _performHandshake() {
            return new Promise((resolve) => {
                let settled = false;
                const finish = (ok) => {
                    if (!settled) {
                        settled = true;
                        clearInterval(retryTimer);
                        clearTimeout(timeoutTimer);
                        this._pongResolver = null;
                        resolve(ok);
                    }
                };
                this._pongResolver = (tag) => {
                    this.boardTag = tag;
                    finish(true);
                };
                const sendPing = () => this.sendCommand('PING').catch(() => {});
                // Brief delay lets classic ESP32 boards finish auto-reset on port open
                setTimeout(sendPing, 200);
                const retryTimer = setInterval(sendPing, 500);
                const timeoutTimer = setTimeout(() => finish(false), HANDSHAKE_TIMEOUT_MS);
            });
        }

        async _startReadLoop() {
            try {
                while (this.reader) {
                    const { value, done } = await this.reader.read();
                    if (done) break;
                    if (value) this._handleLine(value);
                }
            } catch (_) {}
        }

        _handleLine(line) {
            if (line.startsWith('PONG:')) {
                const parts = line.split(':');
                const tag = parts[2] || 'ESP32';
                if (this._pongResolver) this._pongResolver(tag);
                return;
            }
            if (line.startsWith('S:')) {
                const parts = line.slice(2).split(':');
                if (parts.length >= 3 && this.onTelemetry) {
                    const dmask = parseInt(parts[0], 16) >>> 0;
                    const adc = parts[1].split(',').map((v) => parseInt(v, 10) || 0);
                    const tempC = parseFloat(parts[2]) || 0;
                    this.onTelemetry({ dmask, adc, tempC });
                }
            }
        }

        sendCommand(line) {
            if (!this.writer) return Promise.resolve();
            const clean = String(line).replace(/[\r\n]+/g, ' ');
            this._writeQueue = this._writeQueue
                .then(() => {
                    if (this.writer) return this.writer.write(clean + '\n');
                })
                .catch(() => {});
            return this._writeQueue;
        }

        async disconnect() {
            navigator.serial.removeEventListener('disconnect', this._disconnectHandler);
            this.connected = false;
            this.boardTag = '';
            if (this.reader) {
                try { await this.reader.cancel(); } catch (_) {}
                this.reader = null;
            }
            if (this.readableClosed) {
                await this.readableClosed.catch(() => {});
                this.readableClosed = null;
            }
            if (this.writer) {
                try { await this.writer.close(); } catch (_) {}
                this.writer = null;
            }
            if (this.writableClosed) {
                await this.writableClosed.catch(() => {});
                this.writableClosed = null;
            }
            if (this.port) {
                try { await this.port.close(); } catch (_) {}
                this.port = null;
            }
            this.statusMessage = 'disconnected';
        }
    }

    class Esp32WebSerialExtension {
        constructor() {
            this._resetState();
            this.transport = new Esp32SerialTransport({
                onTelemetry: (t) => {
                    this.state.dmask = t.dmask;
                    this.state.adc = t.adc;
                    this.state.tempC = t.tempC;
                }
            });
        }

        _resetState() {
            this.state = {
                dmask: 0,
                adc: [0, 0, 0, 0, 0, 0],
                tempC: 0
            };
        }

        getInfo() {
            return {
                id: 'esp32webserial',
                name: 'ESP32 (USB)',
                color1: '#E74C3C',
                color2: '#C0392B',
                color3: '#A93226',
                blocks: [
                    {
                        blockType: Scratch.BlockType.BUTTON,
                        text: 'Connect ESP32 (USB)',
                        func: 'connect'
                    },
                    {
                        blockType: Scratch.BlockType.BUTTON,
                        text: 'Connect (Any USB Port)',
                        func: 'connectAny'
                    },
                    {
                        blockType: Scratch.BlockType.BUTTON,
                        text: 'Disconnect ESP32',
                        func: 'disconnect'
                    },
                    {
                        opcode: 'isConnected',
                        blockType: Scratch.BlockType.BOOLEAN,
                        text: 'ESP32 connected?'
                    },
                    {
                        opcode: 'getStatus',
                        blockType: Scratch.BlockType.REPORTER,
                        text: 'ESP32 status'
                    },

                    '---',

                    {
                        opcode: 'setLed',
                        blockType: Scratch.BlockType.COMMAND,
                        text: 'set built-in LED [STATE]',
                        arguments: {
                            STATE: {
                                type: Scratch.ArgumentType.STRING,
                                menu: 'onOff',
                                defaultValue: 'on'
                            }
                        }
                    },
                    {
                        opcode: 'setPinMode',
                        blockType: Scratch.BlockType.COMMAND,
                        text: 'set GPIO [PIN] mode to [MODE]',
                        arguments: {
                            PIN: {
                                type: Scratch.ArgumentType.NUMBER,
                                defaultValue: 4
                            },
                            MODE: {
                                type: Scratch.ArgumentType.STRING,
                                menu: 'pinModes',
                                defaultValue: 'input pullup'
                            }
                        }
                    },
                    {
                        opcode: 'digitalWrite',
                        blockType: Scratch.BlockType.COMMAND,
                        text: 'set GPIO [PIN] to [LEVEL]',
                        arguments: {
                            PIN: {
                                type: Scratch.ArgumentType.NUMBER,
                                defaultValue: 2
                            },
                            LEVEL: {
                                type: Scratch.ArgumentType.STRING,
                                menu: 'highLow',
                                defaultValue: 'HIGH'
                            }
                        }
                    },
                    {
                        opcode: 'digitalRead',
                        blockType: Scratch.BlockType.BOOLEAN,
                        text: 'GPIO [PIN] is HIGH?',
                        arguments: {
                            PIN: {
                                type: Scratch.ArgumentType.NUMBER,
                                defaultValue: 4
                            }
                        }
                    },
                    {
                        opcode: 'whenPinLevel',
                        blockType: Scratch.BlockType.HAT,
                        text: 'when GPIO [PIN] is [LEVEL]',
                        arguments: {
                            PIN: {
                                type: Scratch.ArgumentType.NUMBER,
                                defaultValue: 4
                            },
                            LEVEL: {
                                type: Scratch.ArgumentType.STRING,
                                menu: 'highLow',
                                defaultValue: 'LOW'
                            }
                        }
                    },

                    '---',

                    {
                        opcode: 'analogRead',
                        blockType: Scratch.BlockType.REPORTER,
                        text: 'analog reading [CH] (0–4095)',
                        arguments: {
                            CH: {
                                type: Scratch.ArgumentType.STRING,
                                menu: 'adcChannels',
                                defaultValue: '0'
                            }
                        }
                    },
                    {
                        opcode: 'pwmWrite',
                        blockType: Scratch.BlockType.COMMAND,
                        text: 'set PWM on GPIO [PIN] to [DUTY] (0–255)',
                        arguments: {
                            PIN: {
                                type: Scratch.ArgumentType.NUMBER,
                                defaultValue: 2
                            },
                            DUTY: {
                                type: Scratch.ArgumentType.NUMBER,
                                defaultValue: 128
                            }
                        }
                    },
                    {
                        opcode: 'setServo',
                        blockType: Scratch.BlockType.COMMAND,
                        text: 'set servo on GPIO [PIN] to [ANGLE]°',
                        arguments: {
                            PIN: {
                                type: Scratch.ArgumentType.NUMBER,
                                defaultValue: 13
                            },
                            ANGLE: {
                                type: Scratch.ArgumentType.NUMBER,
                                defaultValue: 90
                            }
                        }
                    },
                    {
                        opcode: 'playTone',
                        blockType: Scratch.BlockType.COMMAND,
                        text: 'play tone [FREQ] Hz on GPIO [PIN] for [MS] ms',
                        arguments: {
                            FREQ: {
                                type: Scratch.ArgumentType.NUMBER,
                                defaultValue: 440
                            },
                            PIN: {
                                type: Scratch.ArgumentType.NUMBER,
                                defaultValue: 15
                            },
                            MS: {
                                type: Scratch.ArgumentType.NUMBER,
                                defaultValue: 500
                            }
                        }
                    },
                    {
                        opcode: 'stopTone',
                        blockType: Scratch.BlockType.COMMAND,
                        text: 'stop tone on GPIO [PIN]',
                        arguments: {
                            PIN: {
                                type: Scratch.ArgumentType.NUMBER,
                                defaultValue: 15
                            }
                        }
                    },
                    {
                        opcode: 'getTemperature',
                        blockType: Scratch.BlockType.REPORTER,
                        text: 'chip temperature (°C)'
                    },
                    {
                        opcode: 'resetOutputs',
                        blockType: Scratch.BlockType.COMMAND,
                        text: 'reset all outputs'
                    }
                ],
                menus: {
                    onOff: {
                        acceptReporters: true,
                        items: ['on', 'off']
                    },
                    highLow: {
                        acceptReporters: true,
                        items: ['HIGH', 'LOW']
                    },
                    pinModes: {
                        acceptReporters: false,
                        items: ['input', 'input pullup', 'input pulldown', 'output']
                    },
                    adcChannels: {
                        acceptReporters: true,
                        items: [
                            { text: 'ADC0 (G32 / S3:G1)', value: '0' },
                            { text: 'ADC1 (G33 / S3:G2)', value: '1' },
                            { text: 'ADC2 (G34 / S3:G3)', value: '2' },
                            { text: 'ADC3 (G35 / S3:G4)', value: '3' },
                            { text: 'ADC4 (G36 / S3:G5)', value: '4' },
                            { text: 'ADC5 (G39 / S3:G6)', value: '5' }
                        ]
                    }
                }
            };
        }

        async connect() {
            await this.transport.connect(true);
        }

        async connectAny() {
            await this.transport.connect(false);
        }

        async disconnect() {
            await this.transport.disconnect();
            this._resetState();
        }

        isConnected() {
            return this.transport.connected;
        }

        getStatus() {
            return this.transport.statusMessage;
        }

        setLed(args) {
            if (!this.transport.connected) return;
            const on = String(args.STATE).toLowerCase() === 'on' ? 1 : 0;
            this.transport.sendCommand(`LED:${on}`);
        }

        setPinMode(args) {
            if (!this.transport.connected) return;
            const pin = Math.max(0, Math.min(39, Math.round(Number(args.PIN) || 0)));
            const modeMap = {
                'input': 'IN',
                'input pullup': 'IN_UP',
                'input pulldown': 'IN_DOWN',
                'output': 'OUT'
            };
            const code = modeMap[String(args.MODE).toLowerCase()] || 'IN';
            this.transport.sendCommand(`MODE:${pin}:${code}`);
        }

        digitalWrite(args) {
            if (!this.transport.connected) return;
            const pin = Math.max(0, Math.min(39, Math.round(Number(args.PIN) || 0)));
            const high = String(args.LEVEL).toUpperCase() === 'HIGH' ? 1 : 0;
            this.transport.sendCommand(`SET:${pin}:${high}`);
        }

        digitalRead(args) {
            if (!this.transport.connected) return false;
            const pin = Math.round(Number(args.PIN) || 0);
            if (pin < 0 || pin > 31) return false;
            return Boolean((this.state.dmask >>> pin) & 1);
        }

        whenPinLevel(args) {
            if (!this.transport.connected) return false;
            const isHigh = this.digitalRead(args);
            return String(args.LEVEL).toUpperCase() === 'HIGH' ? isHigh : !isHigh;
        }

        analogRead(args) {
            if (!this.transport.connected) return 0;
            const ch = Math.max(0, Math.min(5, parseInt(args.CH, 10) || 0));
            return this.state.adc[ch] || 0;
        }

        pwmWrite(args) {
            if (!this.transport.connected) return;
            const pin = Math.max(0, Math.min(39, Math.round(Number(args.PIN) || 0)));
            const duty = Math.max(0, Math.min(255, Math.round(Number(args.DUTY) || 0)));
            this.transport.sendCommand(`PWM:${pin}:${duty}`);
        }

        setServo(args) {
            if (!this.transport.connected) return;
            const pin = Math.max(0, Math.min(39, Math.round(Number(args.PIN) || 0)));
            const angle = Math.max(0, Math.min(180, Math.round(Number(args.ANGLE) || 0)));
            this.transport.sendCommand(`SERVO:${pin}:${angle}`);
        }

        playTone(args) {
            if (!this.transport.connected) return;
            const pin = Math.max(0, Math.min(39, Math.round(Number(args.PIN) || 0)));
            const freq = Math.max(0, Math.min(20000, Math.round(Number(args.FREQ) || 0)));
            const ms = Math.max(0, Math.min(10000, Math.round(Number(args.MS) || 0)));
            this.transport.sendCommand(`TONE:${pin}:${freq},${ms}`);
        }

        stopTone(args) {
            if (!this.transport.connected) return;
            const pin = Math.max(0, Math.min(39, Math.round(Number(args.PIN) || 0)));
            this.transport.sendCommand(`TONE:${pin}:0,0`);
        }

        getTemperature() {
            return this.transport.connected ? this.state.tempC : 0;
        }

        resetOutputs() {
            if (!this.transport.connected) return;
            this.transport.sendCommand('RST');
        }
    }

    const ext = new Esp32WebSerialExtension();
    if (typeof window !== 'undefined') {
        window.__esp32WebSerial = ext;
    }
    Scratch.extensions.register(ext);
})(Scratch);
