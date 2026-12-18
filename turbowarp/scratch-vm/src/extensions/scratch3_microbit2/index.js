const Scratch3MicroBitBlocks = require('../scratch3_microbit');

/**
 * Second independent micro:bit (USB Web Serial) extension for 2-player / multi-board projects.
 * Shares the exact block set and transport of scratch3_microbit with a distinct ID, color, and #2 connect badge.
 */
class Scratch3MicroBit2Blocks extends Scratch3MicroBitBlocks {
    static get EXTENSION_ID () {
        return 'microbit2';
    }

    static get EXTENSION_NAME () {
        return 'micro:bit #2';
    }

    static get CONNECT_BADGE () {
        return '2';
    }

    static get COLORS () {
        return {
            color1: '#3B82F6',
            color2: '#2563EB',
            color3: '#1D4ED8'
        };
    }
}

module.exports = Scratch3MicroBit2Blocks;
