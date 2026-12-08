const ArgumentType = require('../../extension-support/argument-type');
const BlockType = require('../../extension-support/block-type');
const cast = require('../../util/cast');
const WebSerial = require('../../io/webSerial');

const ESP32_USB_FILTERS = [
    {usbVendorId: 0x303a}, // Espressif native USB (S2 / S3 / C3 / C6)
    {usbVendorId: 0x10c4}, // CP210x
    {usbVendorId: 0x1a86}, // CH340 / CH9102
    {usbVendorId: 0x0403} // FTDI
];

class Esp32Peripheral {
    constructor (runtime, extensionId) {
        this._runtime = runtime;
        this._extensionId = extensionId;
        this._resetState();

        this._serial = new WebSerial(runtime, extensionId, {
            filters: ESP32_USB_FILTERS,
            initialPingDelayMs: 200,
            onLine: line => this._handleLine(line),
            onDisconnect: () => this._resetState()
        });

        this._runtime.registerPeripheralExtension(extensionId, this);
    }

    _resetState () {
        this._state = {
            dmask: 0,
            adc: [0, 0, 0, 0, 0, 0],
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

class Scratch3Esp32Blocks {
    static get EXTENSION_ID () {
        return 'esp32';
    }

    constructor (runtime) {
        this.runtime = runtime;
        this._peripheral = new Esp32Peripheral(runtime, Scratch3Esp32Blocks.EXTENSION_ID);
    }

    getInfo () {
        return {
            id: Scratch3Esp32Blocks.EXTENSION_ID,
            name: 'ESP32 (USB)',
            color1: '#E74C3C',
            color2: '#C0392B',
            color3: '#A93226',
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
                    text: 'set GPIO [PIN] mode to [MODE]',
                    arguments: {
                        PIN: {type: ArgumentType.NUMBER, defaultValue: 4},
                        MODE: {type: ArgumentType.STRING, menu: 'pinModes', defaultValue: 'input pullup'}
                    }
                },
                {
                    opcode: 'digitalWrite',
                    blockType: BlockType.COMMAND,
                    text: 'set GPIO [PIN] to [LEVEL]',
                    arguments: {
                        PIN: {type: ArgumentType.NUMBER, defaultValue: 2},
                        LEVEL: {type: ArgumentType.STRING, menu: 'highLow', defaultValue: 'HIGH'}
                    }
                },
                {
                    opcode: 'digitalRead',
                    blockType: BlockType.BOOLEAN,
                    text: 'GPIO [PIN] is HIGH?',
                    arguments: {
                        PIN: {type: ArgumentType.NUMBER, defaultValue: 4}
                    }
                },
                {
                    opcode: 'whenPinLevel',
                    blockType: BlockType.HAT,
                    text: 'when GPIO [PIN] is [LEVEL]',
                    arguments: {
                        PIN: {type: ArgumentType.NUMBER, defaultValue: 4},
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
                    text: 'set PWM on GPIO [PIN] to [DUTY] (0–255)',
                    arguments: {
                        PIN: {type: ArgumentType.NUMBER, defaultValue: 2},
                        DUTY: {type: ArgumentType.NUMBER, defaultValue: 128}
                    }
                },
                {
                    opcode: 'setServo',
                    blockType: BlockType.COMMAND,
                    text: 'set servo on GPIO [PIN] to [ANGLE]°',
                    arguments: {
                        PIN: {type: ArgumentType.NUMBER, defaultValue: 13},
                        ANGLE: {type: ArgumentType.NUMBER, defaultValue: 90}
                    }
                },
                {
                    opcode: 'playTone',
                    blockType: BlockType.COMMAND,
                    text: 'play tone [FREQ] Hz on GPIO [PIN] for [MS] ms',
                    arguments: {
                        FREQ: {type: ArgumentType.NUMBER, defaultValue: 440},
                        PIN: {type: ArgumentType.NUMBER, defaultValue: 15},
                        MS: {type: ArgumentType.NUMBER, defaultValue: 500}
                    }
                },
                {
                    opcode: 'stopTone',
                    blockType: BlockType.COMMAND,
                    text: 'stop tone on GPIO [PIN]',
                    arguments: {
                        PIN: {type: ArgumentType.NUMBER, defaultValue: 15}
                    }
                },
                {
                    opcode: 'getTemperature',
                    blockType: BlockType.REPORTER,
                    text: 'chip temperature (°C)'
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
                adcChannels: {
                    acceptReporters: true,
                    items: [
                        {text: 'ADC0 (G32 / S3:G1)', value: '0'},
                        {text: 'ADC1 (G33 / S3:G2)', value: '1'},
                        {text: 'ADC2 (G34 / S3:G3)', value: '2'},
                        {text: 'ADC3 (G35 / S3:G4)', value: '3'},
                        {text: 'ADC4 (G36 / S3:G5)', value: '4'},
                        {text: 'ADC5 (G39 / S3:G6)', value: '5'}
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
        const pin = Math.max(0, Math.min(39, Math.round(cast.toNumber(args.PIN) || 0)));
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
        const pin = Math.max(0, Math.min(39, Math.round(cast.toNumber(args.PIN) || 0)));
        const high = cast.toString(args.LEVEL).toUpperCase() === 'HIGH' ? 1 : 0;
        this._peripheral.sendCommand(`SET:${pin}:${high}`);
    }

    digitalRead (args) {
        if (!this._peripheral.isConnected()) return false;
        const pin = Math.round(cast.toNumber(args.PIN) || 0);
        if (pin < 0 || pin > 31) return false;
        return Boolean((this._peripheral._state.dmask >>> pin) & 1);
    }

    whenPinLevel (args) {
        if (!this._peripheral.isConnected()) return false;
        const isHigh = this.digitalRead(args);
        return cast.toString(args.LEVEL).toUpperCase() === 'HIGH' ? isHigh : !isHigh;
    }

    analogRead (args) {
        if (!this._peripheral.isConnected()) return 0;
        const ch = Math.max(0, Math.min(5, parseInt(args.CH, 10) || 0));
        return this._peripheral._state.adc[ch] || 0;
    }

    pwmWrite (args) {
        const pin = Math.max(0, Math.min(39, Math.round(cast.toNumber(args.PIN) || 0)));
        const duty = Math.max(0, Math.min(255, Math.round(cast.toNumber(args.DUTY) || 0)));
        this._peripheral.sendCommand(`PWM:${pin}:${duty}`);
    }

    setServo (args) {
        const pin = Math.max(0, Math.min(39, Math.round(cast.toNumber(args.PIN) || 0)));
        const angle = Math.max(0, Math.min(180, Math.round(cast.toNumber(args.ANGLE) || 0)));
        this._peripheral.sendCommand(`SERVO:${pin}:${angle}`);
    }

    playTone (args) {
        const pin = Math.max(0, Math.min(39, Math.round(cast.toNumber(args.PIN) || 0)));
        const freq = Math.max(0, Math.min(20000, Math.round(cast.toNumber(args.FREQ) || 0)));
        const ms = Math.max(0, Math.min(10000, Math.round(cast.toNumber(args.MS) || 0)));
        this._peripheral.sendCommand(`TONE:${pin}:${freq},${ms}`);
    }

    stopTone (args) {
        const pin = Math.max(0, Math.min(39, Math.round(cast.toNumber(args.PIN) || 0)));
        this._peripheral.sendCommand(`TONE:${pin}:0,0`);
    }

    getTemperature () {
        return this._peripheral.isConnected() ? this._peripheral._state.tempC : 0;
    }

    resetOutputs () {
        this._peripheral.sendCommand('RST');
    }
}

module.exports = Scratch3Esp32Blocks;
