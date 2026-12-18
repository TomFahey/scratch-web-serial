const ArgumentType = require('../../extension-support/argument-type');
const BlockType = require('../../extension-support/block-type');
const cast = require('../../util/cast');
const formatMessage = require('format-message');
const WebSerial = require('../../io/webSerial');

// eslint-disable-next-line max-len
const blockIconURI = 'data:image/png;base64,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';

const DAPLINK_FILTERS = [{usbVendorId: 0x0d28, usbProductId: 0x0204}];
const TILT_THRESHOLD = 15;
const GESTURE_HOLD_MS = 180;

// 5x5 LED bitmasks briefly flashed on connect so students can tell micro:bit #1 from #2
const CONNECT_BADGE_MATRICES = {
    '1': '0010001100001000010001110',
    '2': '0111000010011100100001110'
};

const MicroBitButtons = {
    A: 'A',
    B: 'B',
    ANY: 'any'
};

const MicroBitGestures = {
    MOVED: 'moved',
    SHAKEN: 'shaken',
    JUMPED: 'jumped'
};

const MicroBitTiltDirection = {
    FRONT: 'front',
    BACK: 'back',
    LEFT: 'left',
    RIGHT: 'right',
    ANY: 'any'
};

/**
 * Manage communication with a micro:bit over USB Web Serial (no Scratch Link required).
 */
class MicroBit {
    constructor (runtime, extensionId, connectBadge = null) {
        this._runtime = runtime;
        this._extensionId = extensionId;
        this._connectBadge = connectBadge;
        this._resetState();

        this._serial = new WebSerial(runtime, extensionId, {
            filters: DAPLINK_FILTERS,
            onLine: line => this._handleLine(line),
            onDisconnect: () => this._resetState()
        });

        this._runtime.registerPeripheralExtension(extensionId, this);
    }

    _resetState () {
        this._pinModes = ['T', 'T', 'T'];
        this._state = {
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

    _handleLine (line) {
        if (!line.startsWith('S:')) return;
        const fields = line.slice(2).split(',');
        if (fields.length < 10) return;

        this._state.btnA = fields[0] === '1';
        this._state.btnB = fields[1] === '1';
        this._state.tiltX = parseInt(fields[2], 10) || 0;
        this._state.tiltY = parseInt(fields[3], 10) || 0;
        const gestures = parseInt(fields[4], 10) || 0;
        this._state.pins = parseInt(fields[5], 10) || 0;
        this._state.logo = fields[6] === '1';
        this._state.mic = parseInt(fields[7], 10) || 0;
        this._state.temp = parseInt(fields[8], 10) || 0;
        this._state.light = parseInt(fields[9], 10) || 0;
        this._state.analog = [
            parseInt(fields[10], 10) || 0,
            parseInt(fields[11], 10) || 0,
            parseInt(fields[12], 10) || 0
        ];
        this._state.digitalPins = parseInt(fields[13], 10) || 0;

        const now = Date.now();
        if (gestures & 1) this._state.gestureAt.moved = now;
        if (gestures & 2) this._state.gestureAt.shaken = now;
        if (gestures & 4) this._state.gestureAt.jumped = now;
    }

    _flashConnectBadge () {
        const mat = this._connectBadge && CONNECT_BADGE_MATRICES[this._connectBadge];
        if (!mat || !this.isConnected()) return;
        this._serial.sendCommand(`MAT:${mat}`);
        setTimeout(() => {
            if (this.isConnected()) {
                this._serial.sendCommand('CLR');
            }
        }, 650);
    }

    async scan () {
        const ok = await this._serial.requestAndConnect(true);
        if (ok) this._flashConnectBadge();
        return ok;
    }

    async connect (id) {
        const ok = await this._serial.requestAndConnect(id !== 'any');
        if (ok) this._flashConnectBadge();
        return ok;
    }

    disconnect () {
        return this._serial.disconnect(true);
    }

    isConnected () {
        return this._serial.isConnected();
    }

    reset () {
        if (this.isConnected()) {
            this._serial.sendCommand('STOP');
        }
    }

    displayText (text) {
        if (!this.isConnected()) return;
        const clean = cast.toString(text).replace(/[\r\n]+/g, ' ').slice(0, 64);
        this._serial.sendThrottledDisplay(`TXT:${clean}`);
    }

    displayMatrix (matrixStr) {
        if (!this.isConnected()) return;
        const raw = cast.toString(matrixStr).replace(/[^01]/g, '');
        const padded = raw.padEnd(25, '0').slice(0, 25);
        this._serial.sendThrottledDisplay(`MAT:${padded}`);
    }

    displayClear () {
        if (!this.isConnected()) return;
        this._serial.sendThrottledDisplay('CLR');
    }

    readAnalogPin (pin) {
        if (!this.isConnected()) return 0;
        if (pin < 0 || pin > 2 || Number.isNaN(pin)) return 0;
        if (this._pinModes[pin] !== 'A') {
            this._pinModes[pin] = 'A';
            this._serial.sendCommand(`PINMODE:${pin}:A`);
        }
        return this._state.analog[pin] || 0;
    }

    isDigitalPinHigh (pin) {
        if (!this.isConnected()) return false;
        if (pin < 0 || pin > 2 || Number.isNaN(pin)) return false;
        if (this._pinModes[pin] !== 'D') {
            this._pinModes[pin] = 'D';
            this._serial.sendCommand(`PINMODE:${pin}:D`);
        }
        return Boolean((this._state.digitalPins >>> pin) & 1);
    }

    setPinMode (pin, modeCode) {
        if (pin < 0 || pin > 2 || Number.isNaN(pin)) return;
        this._pinModes[pin] = modeCode;
        if (this.isConnected()) {
            this._serial.sendCommand(`PINMODE:${pin}:${modeCode}`);
        }
    }

    playTone (freq, ms) {
        if (!this.isConnected()) return;
        const f = Math.max(0, Math.min(20000, Math.round(cast.toNumber(freq) || 0)));
        const d = Math.max(0, Math.min(10000, Math.round(cast.toNumber(ms) || 0)));
        this._serial.sendCommand(`TONE:${f},${d}`);
    }

    playSoundExpression (sound) {
        if (!this.isConnected()) return;
        const clean = cast.toString(sound).toLowerCase().replace(/[^a-z]/g, '');
        this._serial.sendCommand(`SND:${clean}`);
    }

    stopSound () {
        if (!this.isConnected()) return;
        this._serial.sendCommand('STOP');
    }
}

class Scratch3MicroBitBlocks {
    static get EXTENSION_ID () {
        return 'microbit';
    }

    static get EXTENSION_NAME () {
        return 'micro:bit';
    }

    static get CONNECT_BADGE () {
        return '1';
    }

    constructor (runtime) {
        this.runtime = runtime;
        this._peripheral = new MicroBit(
            this.runtime,
            this.constructor.EXTENSION_ID,
            this.constructor.CONNECT_BADGE
        );
    }

    getInfo () {
        const info = {
            id: this.constructor.EXTENSION_ID,
            name: this.constructor.EXTENSION_NAME,
            blockIconURI: blockIconURI,
            showStatusButton: true,
            blocks: [
                {
                    opcode: 'whenButtonPressed',
                    text: formatMessage({
                        id: 'microbit.whenButtonPressed',
                        default: 'when [BTN] button pressed',
                        description: 'when the selected button on the micro:bit is pressed'
                    }),
                    blockType: BlockType.HAT,
                    arguments: {
                        BTN: {
                            type: ArgumentType.STRING,
                            menu: 'buttons',
                            defaultValue: MicroBitButtons.A
                        }
                    }
                },
                {
                    opcode: 'isButtonPressed',
                    text: formatMessage({
                        id: 'microbit.isButtonPressed',
                        default: '[BTN] button pressed?',
                        description: 'is the selected button on the micro:bit pressed?'
                    }),
                    blockType: BlockType.BOOLEAN,
                    arguments: {
                        BTN: {
                            type: ArgumentType.STRING,
                            menu: 'buttons',
                            defaultValue: MicroBitButtons.A
                        }
                    }
                },
                '---',
                {
                    opcode: 'whenGesture',
                    text: formatMessage({
                        id: 'microbit.whenGesture',
                        default: 'when [GESTURE]',
                        description: 'when the selected gesture is detected by the micro:bit'
                    }),
                    blockType: BlockType.HAT,
                    arguments: {
                        GESTURE: {
                            type: ArgumentType.STRING,
                            menu: 'gestures',
                            defaultValue: MicroBitGestures.MOVED
                        }
                    }
                },
                '---',
                {
                    opcode: 'displaySymbol',
                    text: formatMessage({
                        id: 'microbit.displaySymbol',
                        default: 'display [MATRIX]',
                        description: 'display a pattern on the micro:bit display'
                    }),
                    blockType: BlockType.COMMAND,
                    arguments: {
                        MATRIX: {
                            type: ArgumentType.MATRIX,
                            defaultValue: '0101010101100010101000100'
                        }
                    }
                },
                {
                    opcode: 'displayText',
                    text: formatMessage({
                        id: 'microbit.displayText',
                        default: 'display text [TEXT]',
                        description: 'display text on the micro:bit display'
                    }),
                    blockType: BlockType.COMMAND,
                    arguments: {
                        TEXT: {
                            type: ArgumentType.STRING,
                            defaultValue: 'Hello!'
                        }
                    }
                },
                {
                    opcode: 'displayClear',
                    text: formatMessage({
                        id: 'microbit.clearDisplay',
                        default: 'clear display',
                        description: 'display nothing on the micro:bit display'
                    }),
                    blockType: BlockType.COMMAND
                },
                '---',
                {
                    opcode: 'whenTilted',
                    text: formatMessage({
                        id: 'microbit.whenTilted',
                        default: 'when tilted [DIRECTION]',
                        description: 'when the micro:bit is tilted in a direction'
                    }),
                    blockType: BlockType.HAT,
                    arguments: {
                        DIRECTION: {
                            type: ArgumentType.STRING,
                            menu: 'tiltDirectionAny',
                            defaultValue: MicroBitTiltDirection.ANY
                        }
                    }
                },
                {
                    opcode: 'isTilted',
                    text: formatMessage({
                        id: 'microbit.isTilted',
                        default: 'tilted [DIRECTION]?',
                        description: 'is the micro:bit tilted in a direction?'
                    }),
                    blockType: BlockType.BOOLEAN,
                    arguments: {
                        DIRECTION: {
                            type: ArgumentType.STRING,
                            menu: 'tiltDirectionAny',
                            defaultValue: MicroBitTiltDirection.ANY
                        }
                    }
                },
                {
                    opcode: 'getTiltAngle',
                    text: formatMessage({
                        id: 'microbit.tiltAngle',
                        default: 'tilt angle [DIRECTION]',
                        description: 'how much the micro:bit is tilted in a direction'
                    }),
                    blockType: BlockType.REPORTER,
                    arguments: {
                        DIRECTION: {
                            type: ArgumentType.STRING,
                            menu: 'tiltDirection',
                            defaultValue: MicroBitTiltDirection.FRONT
                        }
                    }
                },
                '---',
                {
                    opcode: 'whenPinConnected',
                    text: formatMessage({
                        id: 'microbit.whenPinConnected',
                        default: 'when pin [PIN] connected',
                        description: 'when the pin detects a connection to Earth/Ground'
                    }),
                    blockType: BlockType.HAT,
                    arguments: {
                        PIN: {
                            type: ArgumentType.STRING,
                            menu: 'touchPins',
                            defaultValue: '0'
                        }
                    }
                },
                '---',
                {
                    opcode: 'whenLogoTouched',
                    text: 'when logo touched (V2)',
                    blockType: BlockType.HAT
                },
                {
                    opcode: 'isLogoTouched',
                    text: 'logo touched? (V2)',
                    blockType: BlockType.BOOLEAN
                },
                {
                    opcode: 'getSoundLevel',
                    text: 'sound level (V2)',
                    blockType: BlockType.REPORTER
                },
                {
                    opcode: 'getTemperature',
                    text: 'temperature (°C)',
                    blockType: BlockType.REPORTER
                },
                {
                    opcode: 'getLightLevel',
                    text: 'light level',
                    blockType: BlockType.REPORTER
                },
                {
                    opcode: 'readAnalogPin',
                    text: 'analog reading on pin [PIN]',
                    blockType: BlockType.REPORTER,
                    arguments: {
                        PIN: {
                            type: ArgumentType.STRING,
                            menu: 'touchPins',
                            defaultValue: '0'
                        }
                    }
                },
                {
                    opcode: 'readDigitalPin',
                    text: 'digital reading on pin [PIN]',
                    blockType: BlockType.REPORTER,
                    arguments: {
                        PIN: {
                            type: ArgumentType.STRING,
                            menu: 'touchPins',
                            defaultValue: '0'
                        }
                    }
                },
                {
                    opcode: 'isDigitalPinHigh',
                    text: 'pin [PIN] is HIGH?',
                    blockType: BlockType.BOOLEAN,
                    arguments: {
                        PIN: {
                            type: ArgumentType.STRING,
                            menu: 'touchPins',
                            defaultValue: '0'
                        }
                    }
                },
                {
                    opcode: 'setPinMode',
                    text: 'set pin [PIN] mode to [MODE]',
                    blockType: BlockType.COMMAND,
                    arguments: {
                        PIN: {
                            type: ArgumentType.STRING,
                            menu: 'touchPins',
                            defaultValue: '0'
                        },
                        MODE: {
                            type: ArgumentType.STRING,
                            menu: 'pinModes',
                            defaultValue: 'analog'
                        }
                    }
                },
                {
                    opcode: 'playTone',
                    text: 'play tone [FREQ] Hz for [MS] ms',
                    blockType: BlockType.COMMAND,
                    arguments: {
                        FREQ: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 440
                        },
                        MS: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 500
                        }
                    }
                },
                {
                    opcode: 'playSoundExpression',
                    text: 'play sound [SOUND] (V2)',
                    blockType: BlockType.COMMAND,
                    arguments: {
                        SOUND: {
                            type: ArgumentType.STRING,
                            menu: 'soundExpressions',
                            defaultValue: 'happy'
                        }
                    }
                },
                {
                    opcode: 'stopSound',
                    text: 'stop all sounds',
                    blockType: BlockType.COMMAND
                }
            ],
            menus: {
                buttons: {
                    acceptReporters: true,
                    items: [MicroBitButtons.A, MicroBitButtons.B, MicroBitButtons.ANY]
                },
                gestures: {
                    acceptReporters: false,
                    items: [MicroBitGestures.MOVED, MicroBitGestures.SHAKEN, MicroBitGestures.JUMPED]
                },
                tiltDirectionAny: {
                    acceptReporters: true,
                    items: [
                        MicroBitTiltDirection.FRONT,
                        MicroBitTiltDirection.BACK,
                        MicroBitTiltDirection.LEFT,
                        MicroBitTiltDirection.RIGHT,
                        MicroBitTiltDirection.ANY
                    ]
                },
                tiltDirection: {
                    acceptReporters: true,
                    items: [
                        MicroBitTiltDirection.FRONT,
                        MicroBitTiltDirection.BACK,
                        MicroBitTiltDirection.LEFT,
                        MicroBitTiltDirection.RIGHT
                    ]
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
                        'giggle', 'happy', 'hello', 'mysterious', 'sad',
                        'slide', 'soaring', 'spring', 'twinkle', 'yawn'
                    ]
                }
            }
        };
        if (this.constructor.COLORS) {
            info.color1 = this.constructor.COLORS.color1;
            info.color2 = this.constructor.COLORS.color2;
            info.color3 = this.constructor.COLORS.color3;
        }
        return info;
    }

    whenButtonPressed (args) {
        return this.isButtonPressed(args);
    }

    isButtonPressed (args) {
        if (!this._peripheral.isConnected()) return false;
        const btn = cast.toString(args.BTN).toUpperCase();
        if (btn === 'A') return this._peripheral._state.btnA;
        if (btn === 'B') return this._peripheral._state.btnB;
        return this._peripheral._state.btnA || this._peripheral._state.btnB;
    }

    whenGesture (args) {
        if (!this._peripheral.isConnected()) return false;
        const gesture = cast.toString(args.GESTURE).toLowerCase();
        const ts = this._peripheral._state.gestureAt[gesture] || 0;
        return Date.now() - ts < GESTURE_HOLD_MS;
    }

    displaySymbol (args) {
        this._peripheral.displayMatrix(args.MATRIX);
    }

    displayText (args) {
        this._peripheral.displayText(args.TEXT);
    }

    displayClear () {
        this._peripheral.displayClear();
    }

    whenTilted (args) {
        return this.isTilted(args);
    }

    isTilted (args) {
        if (!this._peripheral.isConnected()) return false;
        const dir = cast.toString(args.DIRECTION).toLowerCase();
        if (dir === MicroBitTiltDirection.ANY) {
            return (
                Math.abs(this._peripheral._state.tiltX) >= TILT_THRESHOLD ||
                Math.abs(this._peripheral._state.tiltY) >= TILT_THRESHOLD
            );
        }
        return this.getTiltAngle({DIRECTION: dir}) >= TILT_THRESHOLD;
    }

    getTiltAngle (args) {
        if (!this._peripheral.isConnected()) return 0;
        const dir = cast.toString(args.DIRECTION).toLowerCase();
        switch (dir) {
        case MicroBitTiltDirection.FRONT:
            return Math.round(this._peripheral._state.tiltY);
        case MicroBitTiltDirection.BACK:
            return Math.round(-this._peripheral._state.tiltY);
        case MicroBitTiltDirection.RIGHT:
            return Math.round(this._peripheral._state.tiltX);
        case MicroBitTiltDirection.LEFT:
            return Math.round(-this._peripheral._state.tiltX);
        default:
            return 0;
        }
    }

    whenPinConnected (args) {
        if (!this._peripheral.isConnected()) return false;
        const pin = parseInt(args.PIN, 10);
        if (pin === 0) return Boolean(this._peripheral._state.pins & 1);
        if (pin === 1) return Boolean(this._peripheral._state.pins & 2);
        if (pin === 2) return Boolean(this._peripheral._state.pins & 4);
        return false;
    }

    whenLogoTouched () {
        return this.isLogoTouched();
    }

    isLogoTouched () {
        return this._peripheral.isConnected() && this._peripheral._state.logo;
    }

    getSoundLevel () {
        return this._peripheral.isConnected() ? this._peripheral._state.mic : 0;
    }

    getTemperature () {
        return this._peripheral.isConnected() ? this._peripheral._state.temp : 0;
    }

    getLightLevel () {
        return this._peripheral.isConnected() ? this._peripheral._state.light : 0;
    }

    readAnalogPin (args) {
        return this._peripheral.readAnalogPin(parseInt(args.PIN, 10));
    }

    readDigitalPin (args) {
        return this._peripheral.isDigitalPinHigh(parseInt(args.PIN, 10)) ? 1 : 0;
    }

    isDigitalPinHigh (args) {
        return this._peripheral.isDigitalPinHigh(parseInt(args.PIN, 10));
    }

    setPinMode (args) {
        const pin = parseInt(args.PIN, 10);
        const modeStr = cast.toString(args.MODE).toLowerCase();
        const code = modeStr === 'analog' ? 'A' : (modeStr === 'digital' ? 'D' : 'T');
        this._peripheral.setPinMode(pin, code);
    }

    playTone (args) {
        this._peripheral.playTone(args.FREQ, args.MS);
    }

    playSoundExpression (args) {
        this._peripheral.playSoundExpression(args.SOUND);
    }

    stopSound () {
        this._peripheral.stopSound();
    }
}

module.exports = Scratch3MicroBitBlocks;
