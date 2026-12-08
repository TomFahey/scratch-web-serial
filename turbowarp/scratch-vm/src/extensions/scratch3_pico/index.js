const ArgumentType = require('../../extension-support/argument-type');
const BlockType = require('../../extension-support/block-type');
const cast = require('../../util/cast');
const WebSerial = require('../../io/webSerial');

const PICO_USB_FILTERS = [{usbVendorId: 0x2e8a}];

const PICO_GPIO_ITEMS = [
    ...Array.from({length: 23}, (_, i) => ({text: `GP${i}`, value: String(i)})),
    {text: 'GP26 (A0)', value: '26'},
    {text: 'GP27 (A1)', value: '27'},
    {text: 'GP28 (A2)', value: '28'}
];

class PicoPeripheral {
    constructor (runtime, extensionId) {
        this._runtime = runtime;
        this._extensionId = extensionId;
        this._resetState();

        this._serial = new WebSerial(runtime, extensionId, {
            filters: PICO_USB_FILTERS,
            onLine: line => this._handleLine(line),
            onDisconnect: () => this._resetState()
        });

        this._runtime.registerPeripheralExtension(extensionId, this);
    }

    _resetState () {
        this._state = {
            dmask: 0,
            adc: [0, 0, 0],
            tempC: 0
        };
    }

    _handleLine (line) {
        if (!line.startsWith('S:')) return;
        const parts = line.slice(2).split(':');
        if (parts.length < 3) return;
        this._state.dmask = parseInt(parts[0], 16) >>> 0;
        this._state.adc = parts[1].split(',').map(v => parseInt(v, 10) || 0);
        this._state.tempC = parseFloat(parts[2]) || 0;
    }

    scan () {
        return this._serial.requestAndConnect(true);
    }

    connect (id) {
        return this._serial.requestAndConnect(id !== 'any');
    }

    disconnect () {
        return this._serial.disconnect(true);
    }

    isConnected () {
        return this._serial.isConnected();
    }

    reset () {
        if (this.isConnected()) {
            this._serial.sendCommand('RST');
        }
    }

    sendCommand (cmd) {
        if (this.isConnected()) {
            this._serial.sendCommand(cmd);
        }
    }
}

class Scratch3PicoBlocks {
    static get EXTENSION_ID () {
        return 'pico';
    }

    constructor (runtime) {
        this.runtime = runtime;
        this._peripheral = new PicoPeripheral(runtime, Scratch3PicoBlocks.EXTENSION_ID);
    }

    getInfo () {
        return {
            id: Scratch3PicoBlocks.EXTENSION_ID,
            name: 'Raspberry Pi Pico (USB)',
            color1: '#C51A4A',
            color2: '#A5143D',
            color3: '#871031',
            showStatusButton: true,
            blocks: [
                {
                    opcode: 'setLed',
                    blockType: BlockType.COMMAND,
                    text: 'set built-in LED [STATE]',
                    arguments: {
                        STATE: {type: ArgumentType.STRING, menu: 'onOff', defaultValue: 'on'}
                    }
                },
                {
                    opcode: 'setPinMode',
                    blockType: BlockType.COMMAND,
                    text: 'set [PIN] mode to [MODE]',
                    arguments: {
                        PIN: {type: ArgumentType.STRING, menu: 'gpioPins', defaultValue: '15'},
                        MODE: {type: ArgumentType.STRING, menu: 'pinModes', defaultValue: 'input pullup'}
                    }
                },
                {
                    opcode: 'digitalWrite',
                    blockType: BlockType.COMMAND,
                    text: 'set [PIN] to [LEVEL]',
                    arguments: {
                        PIN: {type: ArgumentType.STRING, menu: 'gpioPins', defaultValue: '15'},
                        LEVEL: {type: ArgumentType.STRING, menu: 'highLow', defaultValue: 'HIGH'}
                    }
                },
                {
                    opcode: 'digitalRead',
                    blockType: BlockType.BOOLEAN,
                    text: '[PIN] is HIGH?',
                    arguments: {
                        PIN: {type: ArgumentType.STRING, menu: 'gpioPins', defaultValue: '15'}
                    }
                },
                {
                    opcode: 'whenPinLevel',
                    blockType: BlockType.HAT,
                    text: 'when [PIN] is [LEVEL]',
                    arguments: {
                        PIN: {type: ArgumentType.STRING, menu: 'gpioPins', defaultValue: '15'},
                        LEVEL: {type: ArgumentType.STRING, menu: 'highLow', defaultValue: 'LOW'}
                    }
                },
                '---',
                {
                    opcode: 'analogRead',
                    blockType: BlockType.REPORTER,
                    text: 'analog reading [CH] (0–4095)',
                    arguments: {
                        CH: {type: ArgumentType.STRING, menu: 'adcChannels', defaultValue: '0'}
                    }
                },
                {
                    opcode: 'pwmWrite',
                    blockType: BlockType.COMMAND,
                    text: 'set PWM on [PIN] to [DUTY] (0–255)',
                    arguments: {
                        PIN: {type: ArgumentType.STRING, menu: 'gpioPins', defaultValue: '15'},
                        DUTY: {type: ArgumentType.NUMBER, defaultValue: 128}
                    }
                },
                {
                    opcode: 'setServo',
                    blockType: BlockType.COMMAND,
                    text: 'set servo on [PIN] to [ANGLE]°',
                    arguments: {
                        PIN: {type: ArgumentType.STRING, menu: 'gpioPins', defaultValue: '16'},
                        ANGLE: {type: ArgumentType.NUMBER, defaultValue: 90}
                    }
                },
                {
                    opcode: 'playTone',
                    blockType: BlockType.COMMAND,
                    text: 'play tone [FREQ] Hz on [PIN] for [MS] ms',
                    arguments: {
                        FREQ: {type: ArgumentType.NUMBER, defaultValue: 440},
                        PIN: {type: ArgumentType.STRING, menu: 'gpioPins', defaultValue: '14'},
                        MS: {type: ArgumentType.NUMBER, defaultValue: 500}
                    }
                },
                {
                    opcode: 'stopTone',
                    blockType: BlockType.COMMAND,
                    text: 'stop tone on [PIN]',
                    arguments: {
                        PIN: {type: ArgumentType.STRING, menu: 'gpioPins', defaultValue: '14'}
                    }
                },
                {
                    opcode: 'getTemperature',
                    blockType: BlockType.REPORTER,
                    text: 'Pico temperature (°C)'
                },
                {
                    opcode: 'resetOutputs',
                    blockType: BlockType.COMMAND,
                    text: 'reset all outputs'
                }
            ],
            menus: {
                onOff: {acceptReporters: true, items: ['on', 'off']},
                highLow: {acceptReporters: true, items: ['HIGH', 'LOW']},
                pinModes: {acceptReporters: false, items: ['input', 'input pullup', 'input pulldown', 'output']},
                gpioPins: {acceptReporters: true, items: PICO_GPIO_ITEMS},
                adcChannels: {
                    acceptReporters: true,
                    items: [
                        {text: 'A0 (GP26)', value: '0'},
                        {text: 'A1 (GP27)', value: '1'},
                        {text: 'A2 (GP28)', value: '2'}
                    ]
                }
            }
        };
    }

    setLed (args) {
        const on = cast.toString(args.STATE).toLowerCase() === 'on' ? 1 : 0;
        this._peripheral.sendCommand(`LED:${on}`);
    }

    setPinMode (args) {
        const pin = Math.max(0, Math.min(28, parseInt(args.PIN, 10) || 0));
        const modeMap = {
            'input': 'IN',
            'input pullup': 'IN_UP',
            'input pulldown': 'IN_DOWN',
            'output': 'OUT'
        };
        const code = modeMap[cast.toString(args.MODE).toLowerCase()] || 'IN';
        this._peripheral.sendCommand(`MODE:${pin}:${code}`);
    }

    digitalWrite (args) {
        const pin = Math.max(0, Math.min(28, parseInt(args.PIN, 10) || 0));
        const high = cast.toString(args.LEVEL).toUpperCase() === 'HIGH' ? 1 : 0;
        this._peripheral.sendCommand(`SET:${pin}:${high}`);
    }

    digitalRead (args) {
        if (!this._peripheral.isConnected()) return false;
        const pin = parseInt(args.PIN, 10);
        if (Number.isNaN(pin) || pin < 0 || pin > 28) return false;
        return Boolean((this._peripheral._state.dmask >>> pin) & 1);
    }

    whenPinLevel (args) {
        if (!this._peripheral.isConnected()) return false;
        const isHigh = this.digitalRead(args);
        return cast.toString(args.LEVEL).toUpperCase() === 'HIGH' ? isHigh : !isHigh;
    }

    analogRead (args) {
        if (!this._peripheral.isConnected()) return 0;
        const ch = Math.max(0, Math.min(2, parseInt(args.CH, 10) || 0));
        return this._peripheral._state.adc[ch] || 0;
    }

    pwmWrite (args) {
        const pin = Math.max(0, Math.min(28, parseInt(args.PIN, 10) || 0));
        const duty = Math.max(0, Math.min(255, Math.round(cast.toNumber(args.DUTY) || 0)));
        this._peripheral.sendCommand(`PWM:${pin}:${duty}`);
    }

    setServo (args) {
        const pin = Math.max(0, Math.min(28, parseInt(args.PIN, 10) || 0));
        const angle = Math.max(0, Math.min(180, Math.round(cast.toNumber(args.ANGLE) || 0)));
        this._peripheral.sendCommand(`SERVO:${pin}:${angle}`);
    }

    playTone (args) {
        const pin = Math.max(0, Math.min(28, parseInt(args.PIN, 10) || 0));
        const freq = Math.max(0, Math.min(20000, Math.round(cast.toNumber(args.FREQ) || 0)));
        const ms = Math.max(0, Math.min(10000, Math.round(cast.toNumber(args.MS) || 0)));
        this._peripheral.sendCommand(`TONE:${pin}:${freq},${ms}`);
    }

    stopTone (args) {
        const pin = Math.max(0, Math.min(28, parseInt(args.PIN, 10) || 0));
        this._peripheral.sendCommand(`TONE:${pin}:0,0`);
    }

    getTemperature () {
        return this._peripheral.isConnected() ? this._peripheral._state.tempC : 0;
    }

    resetOutputs () {
        this._peripheral.sendCommand('RST');
    }
}

module.exports = Scratch3PicoBlocks;
