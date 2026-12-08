const log = require('../util/log');

const DEFAULT_BAUD_RATE = 115200;
const DISPLAY_THROTTLE_MS = 30;
const HANDSHAKE_TIMEOUT_MS = 2500;

/**
 * TransformStream that splits arbitrary UTF-8 serial chunks into newline-delimited frames.
 */
class LineBreakTransformer {
    constructor () {
        this.buffer = '';
    }

    transform (chunk, controller) {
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

    flush (controller) {
        const trimmed = this.buffer.replace(/\r$/, '').trim();
        if (trimmed.length > 0) {
            controller.enqueue(trimmed);
        }
    }
}

/**
 * Reusable Web Serial peripheral transport for Scratch VM extensions.
 * Mirrors the lifecycle contract of src/io/ble.js.
 */
class WebSerial {
    /**
     * @param {Runtime} runtime - Scratch VM runtime
     * @param {string} extensionId - Extension ID
     * @param {object} options
     * @param {Array<object>} [options.filters] - navigator.serial.requestPort filters
     * @param {number} [options.baudRate=115200]
     * @param {function(string): void} [options.onLine] - Called for each non-PONG telemetry line
     * @param {function(): void} [options.onDisconnect] - Called on disconnect
     * @param {number} [options.initialPingDelayMs=0] - Delay before first PING (useful for ESP32 auto-reset)
     */
    constructor (runtime, extensionId, options = {}) {
        this._runtime = runtime;
        this._extensionId = extensionId;
        this._filters = options.filters || null;
        this._baudRate = options.baudRate || DEFAULT_BAUD_RATE;
        this._onLine = options.onLine || null;
        this._onDisconnect = options.onDisconnect || null;
        this._initialPingDelayMs = options.initialPingDelayMs || 0;

        this._port = null;
        this._reader = null;
        this._readableClosed = null;
        this._writer = null;
        this._writableClosed = null;

        this._connected = false;
        this._boardTag = '';
        this._protocolVersion = 0;
        this._lastError = null;
        this._writeQueue = Promise.resolve();
        this._pongResolver = null;

        this._lastDisplaySentAt = 0;
        this._pendingDisplayCmd = null;
        this._displayTimer = null;

        this._handleSerialDisconnect = this._handleSerialDisconnect.bind(this);
    }

    isConnected () {
        return this._connected;
    }

    getBoardTag () {
        return this._boardTag;
    }

    getLastError () {
        return this._lastError;
    }

    /**
     * Prompt the user for a USB serial port and run PING/PONG handshake.
     * MUST be called synchronously from a user click gesture.
     * @param {boolean} [useFilters=true]
     * @returns {Promise<boolean>}
     */
    async requestAndConnect (useFilters = true) {
        this._lastError = null;

        if (typeof navigator === 'undefined' || !('serial' in navigator)) {
            this._emitError('UNSUPPORTED', 'Web Serial is not supported in this browser. Use Chrome, Edge, or Opera.');
            return false;
        }

        if (this._connected || this._port) {
            await this.disconnect(false);
        }

        try {
            const reqOpts = (useFilters && this._filters && this._filters.length > 0) ?
                {filters: this._filters} :
                {};
            this._port = await navigator.serial.requestPort(reqOpts);
        } catch (err) {
            if (err && err.name === 'NotFoundError') {
                this._emitError('CANCELLED', 'No USB device selected.');
            } else {
                this._emitError('SELECT_ERROR', err.message || String(err));
            }
            return false;
        }

        try {
            await this._port.open({baudRate: this._baudRate});
        } catch (err) {
            this._port = null;
            if (err && (err.name === 'NetworkError' || err.name === 'InvalidStateError')) {
                this._emitError(
                    'PORT_BUSY',
                    'Device port is already open in another tab or app (e.g. MakeCode, Thonny, or Arduino IDE).'
                );
            } else {
                this._emitError('OPEN_ERROR', err.message || String(err));
            }
            return false;
        }

        navigator.serial.addEventListener('disconnect', this._handleSerialDisconnect);

        const encoder = new TextEncoderStream();
        this._writableClosed = encoder.readable.pipeTo(this._port.writable);
        this._writer = encoder.writable.getWriter();

        const decoder = new TextDecoderStream();
        this._readableClosed = this._port.readable.pipeTo(decoder.writable);
        this._reader = decoder.readable
            .pipeThrough(new TransformStream(new LineBreakTransformer()))
            .getReader();

        this._startReadLoop();

        const ok = await this._performHandshake();
        if (!ok) {
            await this.disconnect(false);
            this._emitError(
                'FIRMWARE_MISMATCH',
                'Device did not respond to PING. Flash the companion firmware first.'
            );
            return false;
        }

        this._connected = true;
        this._runtime.emit(this._runtime.constructor.PERIPHERAL_CONNECTED);
        return true;
    }

    _emitError (code, message) {
        this._lastError = {code, message};
        log.warn(`[WebSerial:${this._extensionId}] ${code}: ${message}`);
        this._runtime.emit(this._runtime.constructor.PERIPHERAL_REQUEST_ERROR, {
            code,
            message,
            extensionId: this._extensionId
        });
    }

    _performHandshake () {
        return new Promise(resolve => {
            let settled = false;
            const finish = result => {
                if (!settled) {
                    settled = true;
                    clearInterval(retryTimer);
                    clearTimeout(timeoutTimer);
                    this._pongResolver = null;
                    resolve(result);
                }
            };

            this._pongResolver = (version, tag) => {
                this._protocolVersion = version;
                this._boardTag = tag;
                finish(true);
            };

            const sendPing = () => {
                this.sendCommand('PING').catch(() => {});
            };

            if (this._initialPingDelayMs > 0) {
                setTimeout(sendPing, this._initialPingDelayMs);
            } else {
                sendPing();
            }
            const retryTimer = setInterval(sendPing, 500);
            const timeoutTimer = setTimeout(() => finish(false), HANDSHAKE_TIMEOUT_MS);
        });
    }

    async _startReadLoop () {
        try {
            while (this._reader) {
                const {value, done} = await this._reader.read();
                if (done) break;
                if (value) this._handleLine(value);
            }
        } catch (_) {
            // Expected on cancel or physical disconnect
        }
    }

    _handleLine (line) {
        if (line.startsWith('PONG:')) {
            const parts = line.split(':');
            const version = parseInt(parts[1], 10) || 1;
            const tag = parts[2] || '';
            if (this._pongResolver) {
                this._pongResolver(version, tag);
            }
            return;
        }
        if (this._onLine) {
            this._onLine(line);
        }
    }

    sendCommand (line) {
        if (!this._writer) return Promise.resolve();
        const clean = String(line).replace(/[\r\n]+/g, ' ');
        this._writeQueue = this._writeQueue
            .then(() => {
                if (this._writer) {
                    return this._writer.write(`${clean}\n`);
                }
            })
            .catch(() => {});
        return this._writeQueue;
    }

    sendThrottledDisplay (line) {
        if (!this._connected) return;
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
                    if (this._pendingDisplayCmd && this._connected) {
                        this._lastDisplaySentAt = Date.now();
                        const cmd = this._pendingDisplayCmd;
                        this._pendingDisplayCmd = null;
                        this.sendCommand(cmd);
                    }
                }, DISPLAY_THROTTLE_MS - elapsed);
            }
        }
    }

    _handleSerialDisconnect (event) {
        if (this._port && event.target === this._port) {
            this.disconnect(true);
        }
    }

    async disconnect (emitEvent = true) {
        if (typeof navigator !== 'undefined' && navigator.serial) {
            navigator.serial.removeEventListener('disconnect', this._handleSerialDisconnect);
        }

        if (this._displayTimer) {
            clearTimeout(this._displayTimer);
            this._displayTimer = null;
        }
        this._pendingDisplayCmd = null;
        const wasConnected = this._connected;
        this._connected = false;
        this._boardTag = '';

        if (this._reader) {
            try {
                await this._reader.cancel();
            } catch (_) {}
            this._reader = null;
        }
        if (this._readableClosed) {
            await this._readableClosed.catch(() => {});
            this._readableClosed = null;
        }
        if (this._writer) {
            try {
                await this._writer.close();
            } catch (_) {}
            this._writer = null;
        }
        if (this._writableClosed) {
            await this._writableClosed.catch(() => {});
            this._writableClosed = null;
        }
        if (this._port) {
            try {
                await this._port.close();
            } catch (_) {}
            this._port = null;
        }

        if (this._onDisconnect) {
            this._onDisconnect();
        }
        if (emitEvent && wasConnected) {
            this._runtime.emit(this._runtime.constructor.PERIPHERAL_DISCONNECTED);
        }
    }
}

module.exports = WebSerial;
