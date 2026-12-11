// Name: micro:bit (Web Serial)
// ID: microbitwebserial
// Description: Connect to a BBC micro:bit V1 or V2 directly over USB using Web Serial — no Scratch Link required.
// License: MIT

(function (Scratch) {
    'use strict';

    if (!Scratch.extensions.unsandboxed) {
        throw new Error('The micro:bit (Web Serial) extension must run unsandboxed to access navigator.serial.');
    }

    const BAUD_RATE = 115200;
    const DAPLINK_FILTERS = [{ usbVendorId: 0x0d28, usbProductId: 0x0204 }];
    const TILT_THRESHOLD = 15;
    const GESTURE_HOLD_MS = 180;
    const DISPLAY_THROTTLE_MS = 30;
    const HANDSHAKE_TIMEOUT_MS = 2000;

    /**
     * TransformStream that splits arbitrary UTF-8 serial chunks into newline-delimited frames.
     */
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
                if (trimmed.length > 0) {
                    controller.enqueue(trimmed);
                }
            }
        }

        flush(controller) {
            const trimmed = this.buffer.replace(/\r$/, '').trim();
            if (trimmed.length > 0) {
                controller.enqueue(trimmed);
            }
        }
    }

    /**
     * Reusable Web Serial transport layer (designed to map cleanly to scratch-vm/src/io/webSerial.js).
     */
    class MicrobitSerialTransport {
        constructor({ onTelemetry, onStatusChange }) {
            this.onTelemetry = onTelemetry;
            this.onStatusChange = onStatusChange;

            this.port = null;
            this.reader = null;
            this.readableClosed = null;
            this.writer = null;
            this.writableClosed = null;

            this.connected = false;
            this.hardwareVersion = '';
            this.protocolVersion = 0;
            this.statusMessage = 'disconnected';

            this._writeQueue = Promise.resolve();
            this._pongResolver = null;
            this._disconnectHandler = this._handleSerialDisconnect.bind(this);

            // Latest-wins throttle for display commands
            this._lastDisplaySentAt = 0;
            this._pendingDisplayCmd = null;
            this._displayTimer = null;
        }

        _setStatus(msg) {
            this.statusMessage = msg;
            if (this.onStatusChange) {
                this.onStatusChange(msg, this.connected, this.hardwareVersion);
            }
        }

        async connect() {
            if (!('serial' in navigator)) {
                const msg = 'Web Serial is not supported in this browser. Please use Chrome, Edge, or Opera.';
                this._setStatus(msg);
                alert(msg);
                return false;
            }

            if (this.connected || this.port) {
                await this.disconnect();
            }

            try {
                this._setStatus('selecting device...');
                this.port = await navigator.serial.requestPort({ filters: DAPLINK_FILTERS });
            } catch (err) {
                if (err && err.name === 'NotFoundError') {
                    this._setStatus('disconnected');
                } else {
                    this._setStatus(`Selection failed: ${err.message || err}`);
                }
                return false;
            }

            try {
                this._setStatus('opening port...');
                await this.port.open({ baudRate: BAUD_RATE });
            } catch (err) {
                this.port = null;
                if (err && (err.name === 'NetworkError' || err.name === 'InvalidStateError')) {
                    const msg = 'Port busy: micro:bit is already open in another tab or app (e.g. MakeCode).';
                    this._setStatus(msg);
                    alert(msg);
                } else {
                    const msg = `Failed to open serial port: ${err.message || err}`;
                    this._setStatus(msg);
                    alert(msg);
                }
                return false;
            }

            navigator.serial.addEventListener('disconnect', this._disconnectHandler);

            // Set up text encoder for outbound commands
            const textEncoder = new TextEncoderStream();
            this.writableClosed = textEncoder.readable.pipeTo(this.port.writable);
            this.writer = textEncoder.writable.getWriter();

            // Set up line-framed text decoder for inbound telemetry
            const textDecoder = new TextDecoderStream();
            this.readableClosed = this.port.readable.pipeTo(textDecoder.writable);
            this.reader = textDecoder.readable
                .pipeThrough(new TransformStream(new LineBreakTransformer()))
                .getReader();

            this._startReadLoop();

            // Run PING -> PONG handshake
            this._setStatus('handshaking...');
            const ok = await this._performHandshake();
            if (!ok) {
                await this.disconnect();
                const msg = 'FIRMWARE_MISMATCH: micro:bit did not respond to PING. Flash the companion firmware (.hex) first.';
                this._setStatus(msg);
                alert(msg);
                return false;
            }

            this.connected = true;
            this._setStatus(`connected (${this.hardwareVersion})`);
            return true;
        }

        async _performHandshake() {
            return new Promise((resolve) => {
                let settled = false;
                const finish = (result) => {
                    if (!settled) {
                        settled = true;
                        clearInterval(retryTimer);
                        clearTimeout(timeoutTimer);
                        this._pongResolver = null;
                        resolve(result);
                    }
                };

                this._pongResolver = (version, hw) => {
                    this.protocolVersion = version;
                    this.hardwareVersion = hw;
                    finish(true);
                };

                const sendPing = () => {
                    this.sendCommand('PING').catch(() => {});
                };

                sendPing();
                const retryTimer = setInterval(sendPing, 500);
                const timeoutTimer = setTimeout(() => finish(false), HANDSHAKE_TIMEOUT_MS);
            });
        }

        async _startReadLoop() {
            try {
                while (this.reader) {
                    const { value, done } = await this.reader.read();
                    if (done) {
                        break;
                    }
                    if (value) {
                        this._handleLine(value);
                    }
                }
            } catch (err) {
                // Expected when port disconnects or reader.cancel() is called
            }
        }

        _handleLine(line) {
            if (line.startsWith('PONG:')) {
                const parts = line.split(':');
                const version = parseInt(parts[1], 10) || 1;
                const hw = parts[2] || 'V2';
                if (this._pongResolver) {
                    this._pongResolver(version, hw);
                }
                return;
            }

            if (line.startsWith('S:')) {
                const fields = line.slice(2).split(',');
                if (fields.length >= 10) {
                    const telemetry = {
                        btnA: fields[0] === '1',
                        btnB: fields[1] === '1',
                        tiltX: parseInt(fields[2], 10) || 0,
                        tiltY: parseInt(fields[3], 10) || 0,
                        gestures: parseInt(fields[4], 10) || 0,
                        pins: parseInt(fields[5], 10) || 0,
                        logo: fields[6] === '1',
                        mic: parseInt(fields[7], 10) || 0,
                        temp: parseInt(fields[8], 10) || 0,
                        light: parseInt(fields[9], 10) || 0,
                        analog: [
                            parseInt(fields[10], 10) || 0,
                            parseInt(fields[11], 10) || 0,
                            parseInt(fields[12], 10) || 0
                        ],
                        digitalPins: parseInt(fields[13], 10) || 0
                    };
                    if (this.onTelemetry) {
                        this.onTelemetry(telemetry);
                    }
                }
            }
        }

        sendCommand(line) {
            if (!this.writer) {
                return Promise.resolve();
            }
            const clean = String(line).replace(/[\r\n]+/g, ' ');
            this._writeQueue = this._writeQueue
                .then(() => {
                    if (this.writer) {
                        return this.writer.write(clean + '\n');
                    }
                })
                .catch(() => {});
            return this._writeQueue;
        }

        sendThrottledDisplay(line) {
            if (!this.connected) {
                return;
            }
            const now = Date.now();
            const elapsed = now - this._lastDisplaySentAt;

            if (elapsed >= DISPLAY_THROTTLE_MS) {
                this._lastDisplaySentAt = now;
                this._pendingDisplayCmd = null;
                if (this._displayTimer) {
                    clearTimeout(this._displayTimer);
                    this._displayTimer = null;
                }
                this.sendCommand(line);
            } else {
                this._pendingDisplayCmd = line;
                if (!this._displayTimer) {
                    this._displayTimer = setTimeout(() => {
                        this._displayTimer = null;
                        if (this._pendingDisplayCmd && this.connected) {
                            this._lastDisplaySentAt = Date.now();
                            const cmd = this._pendingDisplayCmd;
                            this._pendingDisplayCmd = null;
                            this.sendCommand(cmd);
                        }
                    }, DISPLAY_THROTTLE_MS - elapsed);
                }
            }
        }

        _handleSerialDisconnect(event) {
            if (this.port && event.target === this.port) {
                this.disconnect();
            }
        }

        async disconnect() {
            navigator.serial.removeEventListener('disconnect', this._disconnectHandler);

            if (this._displayTimer) {
                clearTimeout(this._displayTimer);
                this._displayTimer = null;
            }
            this._pendingDisplayCmd = null;
            this.connected = false;
            this.hardwareVersion = '';

            if (this.reader) {
                try {
                    await this.reader.cancel();
                } catch (_) {}
                this.reader = null;
            }
            if (this.readableClosed) {
                await this.readableClosed.catch(() => {});
                this.readableClosed = null;
            }

            if (this.writer) {
                try {
                    await this.writer.close();
                } catch (_) {}
                this.writer = null;
            }
            if (this.writableClosed) {
                await this.writableClosed.catch(() => {});
                this.writableClosed = null;
            }

            if (this.port) {
                try {
                    await this.port.close();
                } catch (_) {}
                this.port = null;
            }

            this._setStatus('disconnected');
        }
    }

    /**
     * Unsandboxed TurboWarp Extension: micro:bit over Web Serial
     * Implements official Scratch micro:bit blocks + V2 sensor/audio extensions.
     */
    class MicrobitWebSerialExtension {
        constructor() {
            this._resetState();

            this.transport = new MicrobitSerialTransport({
                onTelemetry: (t) => this._updateTelemetry(t),
                onStatusChange: () => {}
            });
        }

        _resetState() {
            this._pinModes = ['T', 'T', 'T'];
            this.state = {
                btnA: false,
                btnB: false,
                tiltX: 0,
                tiltY: 0,
                pins: 0,
                digitalPins: 0,
                analog: [0, 0, 0],
                logo: false,
                mic: 0,
                temp: 0,
                light: 0,
                gestureAt: {
                    moved: 0,
                    shaken: 0,
                    jumped: 0
                }
            };
        }

        _updateTelemetry(t) {
            this.state.btnA = t.btnA;
            this.state.btnB = t.btnB;
            this.state.tiltX = t.tiltX;
            this.state.tiltY = t.tiltY;
            this.state.pins = t.pins;
            this.state.digitalPins = t.digitalPins || 0;
            this.state.analog = t.analog || [0, 0, 0];
            this.state.logo = t.logo;
            this.state.mic = t.mic;
            this.state.temp = t.temp;
            this.state.light = t.light;

            const now = Date.now();
            if (t.gestures & 1) this.state.gestureAt.moved = now;
            if (t.gestures & 2) this.state.gestureAt.shaken = now;
            if (t.gestures & 4) this.state.gestureAt.jumped = now;
        }

        getInfo() {
            return {
                id: 'microbitwebserial',
                name: 'micro:bit (USB)',
                color1: '#0FBD8C',
                color2: '#0DA57A',
                color3: '#0B8E69',
                blocks: [
                    // --- Connection Controls ---
                    {
                        blockType: Scratch.BlockType.BUTTON,
                        text: 'Connect micro:bit (USB)',
                        func: 'connect'
                    },
                    {
                        blockType: Scratch.BlockType.BUTTON,
                        text: 'Disconnect micro:bit',
                        func: 'disconnect'
                    },
                    {
                        opcode: 'isConnected',
                        blockType: Scratch.BlockType.BOOLEAN,
                        text: 'micro:bit connected?'
                    },
                    {
                        opcode: 'getConnectionStatus',
                        blockType: Scratch.BlockType.REPORTER,
                        text: 'connection status'
                    },

                    '---',

                    // --- Official Scratch micro:bit Blocks ---
                    {
                        opcode: 'whenButtonPressed',
                        blockType: Scratch.BlockType.HAT,
                        text: 'when [BTN] button pressed',
                        arguments: {
                            BTN: {
                                type: Scratch.ArgumentType.STRING,
                                menu: 'buttons',
                                defaultValue: 'A'
                            }
                        }
                    },
                    {
                        opcode: 'isButtonPressed',
                        blockType: Scratch.BlockType.BOOLEAN,
                        text: '[BTN] button pressed?',
                        arguments: {
                            BTN: {
                                type: Scratch.ArgumentType.STRING,
                                menu: 'buttons',
                                defaultValue: 'A'
                            }
                        }
                    },
                    {
                        opcode: 'whenGesture',
                        blockType: Scratch.BlockType.HAT,
                        text: 'when [GESTURE]',
                        arguments: {
                            GESTURE: {
                                type: Scratch.ArgumentType.STRING,
                                menu: 'gestures',
                                defaultValue: 'moved'
                            }
                        }
                    },

                    '---',

                    {
                        opcode: 'displaySymbol',
                        blockType: Scratch.BlockType.COMMAND,
                        text: 'display [MATRIX]',
                        arguments: {
                            MATRIX: {
                                type: Scratch.ArgumentType.MATRIX,
                                defaultValue: '0101010101100010101000100'
                            }
                        }
                    },
                    {
                        opcode: 'displayText',
                        blockType: Scratch.BlockType.COMMAND,
                        text: 'display text [TEXT]',
                        arguments: {
                            TEXT: {
                                type: Scratch.ArgumentType.STRING,
                                defaultValue: 'Hello!'
                            }
                        }
                    },
                    {
                        opcode: 'displayClear',
                        blockType: Scratch.BlockType.COMMAND,
                        text: 'clear display'
                    },

                    '---',

                    {
                        opcode: 'whenTilted',
                        blockType: Scratch.BlockType.HAT,
                        text: 'when tilted [DIRECTION]',
                        arguments: {
                            DIRECTION: {
                                type: Scratch.ArgumentType.STRING,
                                menu: 'tiltDirectionAny',
                                defaultValue: 'any'
                            }
                        }
                    },
                    {
                        opcode: 'isTilted',
                        blockType: Scratch.BlockType.BOOLEAN,
                        text: 'tilted [DIRECTION]?',
                        arguments: {
                            DIRECTION: {
                                type: Scratch.ArgumentType.STRING,
                                menu: 'tiltDirectionAny',
                                defaultValue: 'any'
                            }
                        }
                    },
                    {
                        opcode: 'getTiltAngle',
                        blockType: Scratch.BlockType.REPORTER,
                        text: 'tilt angle [DIRECTION]',
                        arguments: {
                            DIRECTION: {
                                type: Scratch.ArgumentType.STRING,
                                menu: 'tiltDirection',
                                defaultValue: 'front'
                            }
                        }
                    },
                    {
                        opcode: 'whenPinConnected',
                        blockType: Scratch.BlockType.HAT,
                        text: 'when pin [PIN] connected',
                        arguments: {
                            PIN: {
                                type: Scratch.ArgumentType.STRING,
                                menu: 'touchPins',
                                defaultValue: '0'
                            }
                        }
                    },

                    '---',

                    // --- Extra micro:bit V2 & Sensor Blocks ---
                    {
                        opcode: 'whenLogoTouched',
                        blockType: Scratch.BlockType.HAT,
                        text: 'when logo touched (V2)'
                    },
                    {
                        opcode: 'isLogoTouched',
                        blockType: Scratch.BlockType.BOOLEAN,
                        text: 'logo touched? (V2)'
                    },
                    {
                        opcode: 'getSoundLevel',
                        blockType: Scratch.BlockType.REPORTER,
                        text: 'sound level (V2)'
                    },
                    {
                        opcode: 'getTemperature',
                        blockType: Scratch.BlockType.REPORTER,
                        text: 'temperature (°C)'
                    },
                    {
                        opcode: 'getLightLevel',
                        blockType: Scratch.BlockType.REPORTER,
                        text: 'light level'
                    },
                    {
                        opcode: 'readAnalogPin',
                        blockType: Scratch.BlockType.REPORTER,
                        text: 'analog reading on pin [PIN]',
                        arguments: {
                            PIN: {
                                type: Scratch.ArgumentType.STRING,
                                menu: 'touchPins',
                                defaultValue: '0'
                            }
                        }
                    },
                    {
                        opcode: 'readDigitalPin',
                        blockType: Scratch.BlockType.REPORTER,
                        text: 'digital reading on pin [PIN]',
                        arguments: {
                            PIN: {
                                type: Scratch.ArgumentType.STRING,
                                menu: 'touchPins',
                                defaultValue: '0'
                            }
                        }
                    },
                    {
                        opcode: 'isDigitalPinHigh',
                        blockType: Scratch.BlockType.BOOLEAN,
                        text: 'pin [PIN] is HIGH?',
                        arguments: {
                            PIN: {
                                type: Scratch.ArgumentType.STRING,
                                menu: 'touchPins',
                                defaultValue: '0'
                            }
                        }
                    },
                    {
                        opcode: 'setPinMode',
                        blockType: Scratch.BlockType.COMMAND,
                        text: 'set pin [PIN] mode to [MODE]',
                        arguments: {
                            PIN: {
                                type: Scratch.ArgumentType.STRING,
                                menu: 'touchPins',
                                defaultValue: '0'
                            },
                            MODE: {
                                type: Scratch.ArgumentType.STRING,
                                menu: 'pinModes',
                                defaultValue: 'analog'
                            }
                        }
                    },
                    {
                        opcode: 'playTone',
                        blockType: Scratch.BlockType.COMMAND,
                        text: 'play tone [FREQ] Hz for [MS] ms',
                        arguments: {
                            FREQ: {
                                type: Scratch.ArgumentType.NUMBER,
                                defaultValue: 440
                            },
                            MS: {
                                type: Scratch.ArgumentType.NUMBER,
                                defaultValue: 500
                            }
                        }
                    },
                    {
                        opcode: 'playSoundExpression',
                        blockType: Scratch.BlockType.COMMAND,
                        text: 'play sound [SOUND] (V2)',
                        arguments: {
                            SOUND: {
                                type: Scratch.ArgumentType.STRING,
                                menu: 'soundExpressions',
                                defaultValue: 'happy'
                            }
                        }
                    },
                    {
                        opcode: 'stopSound',
                        blockType: Scratch.BlockType.COMMAND,
                        text: 'stop all sounds'
                    }
                ],
                menus: {
                    buttons: {
                        acceptReporters: true,
                        items: ['A', 'B', 'any']
                    },
                    gestures: {
                        acceptReporters: false,
                        items: ['moved', 'shaken', 'jumped']
                    },
                    tiltDirectionAny: {
                        acceptReporters: true,
                        items: ['any', 'front', 'back', 'left', 'right']
                    },
                    tiltDirection: {
                        acceptReporters: true,
                        items: ['front', 'back', 'left', 'right']
                    },
                    touchPins: {
                        acceptReporters: false,
                        items: ['0', '1', '2']
                    },
                    pinModes: {
                        acceptReporters: false,
                        items: ['touch', 'analog', 'digital']
                    },
                    soundExpressions: {
                        acceptReporters: true,
                        items: [
                            'giggle',
                            'happy',
                            'hello',
                            'mysterious',
                            'sad',
                            'slide',
                            'soaring',
                            'spring',
                            'twinkle',
                            'yawn'
                        ]
                    }
                }
            };
        }

        // --- Connection Methods ---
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

        getConnectionStatus() {
            return this.transport.statusMessage;
        }

        // --- Official micro:bit Block Implementations ---
        whenButtonPressed(args) {
            return this.isButtonPressed(args);
        }

        isButtonPressed(args) {
            if (!this.transport.connected) return false;
            const btn = String(args.BTN).toUpperCase();
            if (btn === 'A') return this.state.btnA;
            if (btn === 'B') return this.state.btnB;
            return this.state.btnA || this.state.btnB;
        }

        whenGesture(args) {
            if (!this.transport.connected) return false;
            const gesture = String(args.GESTURE).toLowerCase();
            const ts = this.state.gestureAt[gesture] || 0;
            return Date.now() - ts < GESTURE_HOLD_MS;
        }

        displaySymbol(args) {
            const raw = String(args.MATRIX || '').replace(/[^01]/g, '');
            const padded = raw.padEnd(25, '0').slice(0, 25);
            this.transport.sendThrottledDisplay(`MAT:${padded}`);
        }

        displayText(args) {
            const text = String(args.TEXT ?? '').replace(/[\r\n]+/g, ' ').slice(0, 64);
            this.transport.sendThrottledDisplay(`TXT:${text}`);
        }

        displayClear() {
            this.transport.sendThrottledDisplay('CLR');
        }

        whenTilted(args) {
            return this.isTilted(args);
        }

        isTilted(args) {
            if (!this.transport.connected) return false;
            const dir = String(args.DIRECTION).toLowerCase();
            if (dir === 'any') {
                return (
                    Math.abs(this.state.tiltX) >= TILT_THRESHOLD ||
                    Math.abs(this.state.tiltY) >= TILT_THRESHOLD
                );
            }
            return this.getTiltAngle({ DIRECTION: dir }) >= TILT_THRESHOLD;
        }

        getTiltAngle(args) {
            if (!this.transport.connected) return 0;
            const dir = String(args.DIRECTION).toLowerCase();
            switch (dir) {
                case 'front':
                    return Math.round(this.state.tiltY);
                case 'back':
                    return Math.round(-this.state.tiltY);
                case 'right':
                    return Math.round(this.state.tiltX);
                case 'left':
                    return Math.round(-this.state.tiltX);
                default:
                    return 0;
            }
        }

        whenPinConnected(args) {
            if (!this.transport.connected) return false;
            const pin = parseInt(args.PIN, 10);
            if (pin === 0) return Boolean(this.state.pins & 1);
            if (pin === 1) return Boolean(this.state.pins & 2);
            if (pin === 2) return Boolean(this.state.pins & 4);
            return false;
        }

        // --- Extra V2 & Sensor Block Implementations ---
        whenLogoTouched() {
            return this.isLogoTouched();
        }

        isLogoTouched() {
            return this.transport.connected && this.state.logo;
        }

        getSoundLevel() {
            return this.transport.connected ? this.state.mic : 0;
        }

        getTemperature() {
            return this.transport.connected ? this.state.temp : 0;
        }

        getLightLevel() {
            return this.transport.connected ? this.state.light : 0;
        }

        readAnalogPin(args) {
            if (!this.transport.connected) return 0;
            const pin = parseInt(args.PIN, 10);
            if (pin < 0 || pin > 2 || Number.isNaN(pin)) return 0;
            if (this._pinModes[pin] !== 'A') {
                this._pinModes[pin] = 'A';
                this.transport.sendCommand(`PINMODE:${pin}:A`);
            }
            return this.state.analog[pin] || 0;
        }

        readDigitalPin(args) {
            return this.isDigitalPinHigh(args) ? 1 : 0;
        }

        isDigitalPinHigh(args) {
            if (!this.transport.connected) return false;
            const pin = parseInt(args.PIN, 10);
            if (pin < 0 || pin > 2 || Number.isNaN(pin)) return false;
            if (this._pinModes[pin] !== 'D') {
                this._pinModes[pin] = 'D';
                this.transport.sendCommand(`PINMODE:${pin}:D`);
            }
            return Boolean((this.state.digitalPins >>> pin) & 1);
        }

        setPinMode(args) {
            const pin = parseInt(args.PIN, 10);
            if (pin < 0 || pin > 2 || Number.isNaN(pin)) return;
            const modeStr = String(args.MODE).toLowerCase();
            const code = modeStr === 'analog' ? 'A' : (modeStr === 'digital' ? 'D' : 'T');
            this._pinModes[pin] = code;
            if (this.transport.connected) {
                this.transport.sendCommand(`PINMODE:${pin}:${code}`);
            }
        }

        playTone(args) {
            if (!this.transport.connected) return;
            const freq = Math.max(0, Math.min(20000, Math.round(Number(args.FREQ) || 0)));
            const ms = Math.max(0, Math.min(10000, Math.round(Number(args.MS) || 0)));
            this.transport.sendCommand(`TONE:${freq},${ms}`);
        }

        playSoundExpression(args) {
            if (!this.transport.connected) return;
            const sound = String(args.SOUND || 'happy').toLowerCase().replace(/[^a-z]/g, '');
            this.transport.sendCommand(`SND:${sound}`);
        }

        stopSound() {
            if (!this.transport.connected) return;
            this.transport.sendCommand('STOP');
        }
    }

    const ext = new MicrobitWebSerialExtension();
    if (typeof window !== 'undefined') {
        window.__microbitWebSerial = ext;
    }
    Scratch.extensions.register(ext);
})(Scratch);
