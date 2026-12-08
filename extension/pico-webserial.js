// Name: Raspberry Pi Pico (Web Serial)
// ID: picowebserial
// Description: Connect to a Raspberry Pi Pico, Pico W, Pico 2, or Pico 2 W over USB using Web Serial.
// License: MIT

(function (Scratch) {
    'use strict';

    if (!Scratch.extensions.unsandboxed) {
        throw new Error('The Raspberry Pi Pico (Web Serial) extension must run unsandboxed to access navigator.serial.');
    }

    const BAUD_RATE = 115200;
    const PICO_USB_FILTERS = [
        { usbVendorId: 0x2e8a } // Raspberry Pi (RP2040 / RP2350 — Pico, Pico W, Pico 2, Pico 2 W)
    ];
    const HANDSHAKE_TIMEOUT_MS = 2000;

    const PICO_GPIO_ITEMS = [
        ...Array.from({ length: 23 }, (_, i) => ({ text: `GP${i}`, value: String(i) })),
        { text: 'GP26 (A0)', value: '26' },
        { text: 'GP27 (A1)', value: '27' },
        { text: 'GP28 (A2)', value: '28' }
    ];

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

    class PicoSerialTransport {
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

        async connect() {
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
                this.port = await navigator.serial.requestPort({ filters: PICO_USB_FILTERS });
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
                    ? 'Port busy: Pico is already open in another tab or app (e.g. Thonny or Arduino IDE).'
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
                const msg = 'FIRMWARE_MISMATCH: Pico did not respond to PING. Copy firmware/pico/main.py or flash pico_webserial.ino first.';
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
                sendPing();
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
                const tag = parts[2] || 'PICO';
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

    class PicoWebSerialExtension {
        constructor() {
            this._resetState();
            this.transport = new PicoSerialTransport({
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
                adc: [0, 0, 0],
                tempC: 0
            };
        }

        getInfo() {
            return {
                id: 'picowebserial',
                name: 'Raspberry Pi Pico (USB)',
                color1: '#C51A4A',
                color2: '#A5143D',
                color3: '#871031',
                blocks: [
                    {
                        blockType: Scratch.BlockType.BUTTON,
                        text: 'Connect Pico (USB)',
                        func: 'connect'
                    },
                    {
                        blockType: Scratch.BlockType.BUTTON,
                        text: 'Disconnect Pico',
                        func: 'disconnect'
                    },
                    {
                        opcode: 'isConnected',
                        blockType: Scratch.BlockType.BOOLEAN,
                        text: 'Pico connected?'
                    },
                    {
                        opcode: 'getStatus',
                        blockType: Scratch.BlockType.REPORTER,
                        text: 'Pico status'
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
                        text: 'set [PIN] mode to [MODE]',
                        arguments: {
                            PIN: {
                                type: Scratch.ArgumentType.STRING,
                                menu: 'gpioPins',
                                defaultValue: '15'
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
                        text: 'set [PIN] to [LEVEL]',
                        arguments: {
                            PIN: {
                                type: Scratch.ArgumentType.STRING,
                                menu: 'gpioPins',
                                defaultValue: '15'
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
                        text: '[PIN] is HIGH?',
                        arguments: {
                            PIN: {
                                type: Scratch.ArgumentType.STRING,
                                menu: 'gpioPins',
                                defaultValue: '15'
                            }
                        }
                    },
                    {
                        opcode: 'whenPinLevel',
                        blockType: Scratch.BlockType.HAT,
                        text: 'when [PIN] is [LEVEL]',
                        arguments: {
                            PIN: {
                                type: Scratch.ArgumentType.STRING,
                                menu: 'gpioPins',
                                defaultValue: '15'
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
                        text: 'set PWM on [PIN] to [DUTY] (0–255)',
                        arguments: {
                            PIN: {
                                type: Scratch.ArgumentType.STRING,
                                menu: 'gpioPins',
                                defaultValue: '15'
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
                        text: 'set servo on [PIN] to [ANGLE]°',
                        arguments: {
                            PIN: {
                                type: Scratch.ArgumentType.STRING,
                                menu: 'gpioPins',
                                defaultValue: '16'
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
                        text: 'play tone [FREQ] Hz on [PIN] for [MS] ms',
                        arguments: {
                            FREQ: {
                                type: Scratch.ArgumentType.NUMBER,
                                defaultValue: 440
                            },
                            PIN: {
                                type: Scratch.ArgumentType.STRING,
                                menu: 'gpioPins',
                                defaultValue: '14'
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
                        text: 'stop tone on [PIN]',
                        arguments: {
                            PIN: {
                                type: Scratch.ArgumentType.STRING,
                                menu: 'gpioPins',
                                defaultValue: '14'
                            }
                        }
                    },
                    {
                        opcode: 'getTemperature',
                        blockType: Scratch.BlockType.REPORTER,
                        text: 'Pico temperature (°C)'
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
                    gpioPins: {
                        acceptReporters: true,
                        items: PICO_GPIO_ITEMS
                    },
                    adcChannels: {
                        acceptReporters: true,
                        items: [
                            { text: 'A0 (GP26)', value: '0' },
                            { text: 'A1 (GP27)', value: '1' },
                            { text: 'A2 (GP28)', value: '2' }
                        ]
                    }
                }
            };
        }

        async connect() {
            await this.transport.connect();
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
            const pin = Math.max(0, Math.min(28, parseInt(args.PIN, 10) || 0));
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
            const pin = Math.max(0, Math.min(28, parseInt(args.PIN, 10) || 0));
            const high = String(args.LEVEL).toUpperCase() === 'HIGH' ? 1 : 0;
            this.transport.sendCommand(`SET:${pin}:${high}`);
        }

        digitalRead(args) {
            if (!this.transport.connected) return false;
            const pin = parseInt(args.PIN, 10);
            if (Number.isNaN(pin) || pin < 0 || pin > 28) return false;
            return Boolean((this.state.dmask >>> pin) & 1);
        }

        whenPinLevel(args) {
            if (!this.transport.connected) return false;
            const isHigh = this.digitalRead(args);
            return String(args.LEVEL).toUpperCase() === 'HIGH' ? isHigh : !isHigh;
        }

        analogRead(args) {
            if (!this.transport.connected) return 0;
            const ch = Math.max(0, Math.min(2, parseInt(args.CH, 10) || 0));
            return this.state.adc[ch] || 0;
        }

        pwmWrite(args) {
            if (!this.transport.connected) return;
            const pin = Math.max(0, Math.min(28, parseInt(args.PIN, 10) || 0));
            const duty = Math.max(0, Math.min(255, Math.round(Number(args.DUTY) || 0)));
            this.transport.sendCommand(`PWM:${pin}:${duty}`);
        }

        setServo(args) {
            if (!this.transport.connected) return;
            const pin = Math.max(0, Math.min(28, parseInt(args.PIN, 10) || 0));
            const angle = Math.max(0, Math.min(180, Math.round(Number(args.ANGLE) || 0)));
            this.transport.sendCommand(`SERVO:${pin}:${angle}`);
        }

        playTone(args) {
            if (!this.transport.connected) return;
            const pin = Math.max(0, Math.min(28, parseInt(args.PIN, 10) || 0));
            const freq = Math.max(0, Math.min(20000, Math.round(Number(args.FREQ) || 0)));
            const ms = Math.max(0, Math.min(10000, Math.round(Number(args.MS) || 0)));
            this.transport.sendCommand(`TONE:${pin}:${freq},${ms}`);
        }

        stopTone(args) {
            if (!this.transport.connected) return;
            const pin = Math.max(0, Math.min(28, parseInt(args.PIN, 10) || 0));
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

    const ext = new PicoWebSerialExtension();
    if (typeof window !== 'undefined') {
        window.__picoWebSerial = ext;
    }
    Scratch.extensions.register(ext);
})(Scratch);
