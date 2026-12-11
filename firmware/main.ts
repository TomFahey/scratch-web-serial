// Scratch / TurboWarp Web Serial Companion Firmware (Protocol v1)
// Compiles as a MakeCode Universal Hex supporting both micro:bit V1 and V2.

const PROTOCOL_VERSION = 1
const HW_VER = control.hardwareVersion()
const IS_V2 = HW_VER.length > 0 && HW_VER.charAt(0) != "1"
const HW_TAG = IS_V2 ? "V2" : "V1"

// Configure USB Serial at 115200 baud
serial.redirectToUSB()
serial.setBaudRate(BaudRate.BaudRate115200)
serial.setRxBufferSize(128)
serial.setTxBufferSize(128)

// Gesture latch bitmask: 1 = moved, 2 = shaken, 4 = jumped (freefall)
let gestureMask = 0
let lastAx = 0
let lastAy = 0
let lastAz = 0
let accelInitialized = false

// Cache slow sensors (temperature & light) and refresh every ~500 ms so CODAL's
// idle fiber always has headroom to service the LSM303 I2C accelerometer on V2.
let cachedTemp = 0
let cachedLight = 0
let tickCount = 0

// Pending scrolling text (handled in a background loop so serial RX never blocks)
let pendingText = ""
let hasPendingText = false

// Per-pin mode for P0, P1, P2: "T" = touch (default), "A" = analog (0..1023), "D" = digital (0/1)
// Keeping touch, analog, and digital mutually exclusive per pin prevents hardware mode conflicts.
let pinModes = ["T", "T", "T"]

// Gesture listeners
input.onGesture(Gesture.Shake, function () {
    gestureMask |= 2
})

input.onGesture(Gesture.FreeFall, function () {
    gestureMask |= 4
})

function sendPong() {
    serial.writeLine("PONG:" + PROTOCOL_VERSION + ":" + HW_TAG)
}

function showMatrix(bits: string) {
    led.stopAnimation()
    hasPendingText = false
    for (let i = 0; i < 25; i++) {
        let x = i % 5
        let y = Math.idiv(i, 5)
        if (i < bits.length && bits.charAt(i) == "1") {
            led.plot(x, y)
        } else {
            led.unplot(x, y)
        }
    }
}

function playSoundExpression(name: string) {
    if (!IS_V2) {
        return
    }
    if (name == "giggle") {
        soundExpression.giggle.play()
    } else if (name == "happy") {
        soundExpression.happy.play()
    } else if (name == "hello") {
        soundExpression.hello.play()
    } else if (name == "mysterious") {
        soundExpression.mysterious.play()
    } else if (name == "sad") {
        soundExpression.sad.play()
    } else if (name == "slide") {
        soundExpression.slide.play()
    } else if (name == "soaring") {
        soundExpression.soaring.play()
    } else if (name == "spring") {
        soundExpression.spring.play()
    } else if (name == "twinkle") {
        soundExpression.twinkle.play()
    } else if (name == "yawn") {
        soundExpression.yawn.play()
    }
}

function handleCommand(raw: string) {
    let line = raw.trim()
    if (line.length == 0) {
        return
    }

    if (line == "PING") {
        sendPong()
        return
    }

    if (line == "CLR") {
        led.stopAnimation()
        hasPendingText = false
        basic.clearScreen()
        return
    }

    if (line == "STOP") {
        music.stopAllSounds()
        return
    }

    if (line.indexOf("MAT:") == 0) {
        let bits = line.substr(4)
        showMatrix(bits)
        return
    }

    if (line.indexOf("TXT:") == 0) {
        let text = line.substr(4)
        if (text.length > 64) {
            text = text.substr(0, 64)
        }
        led.stopAnimation()
        pendingText = text
        hasPendingText = true
        return
    }

    if (line.indexOf("TONE:") == 0) {
        let payload = line.substr(5)
        let comma = payload.indexOf(",")
        if (comma > 0) {
            let freq = parseInt(payload.substr(0, comma))
            let ms = parseInt(payload.substr(comma + 1))
            if (freq <= 0) {
                music.stopAllSounds()
            } else if (ms <= 0) {
                music.ringTone(freq)
            } else {
                control.inBackground(function () {
                    music.playTone(freq, ms)
                })
            }
        }
        return
    }

    if (line.indexOf("SND:") == 0) {
        let name = line.substr(4).trim()
        control.inBackground(function () {
            playSoundExpression(name)
        })
        return
    }

    if (line.indexOf("PINMODE:") == 0) {
        let payload = line.substr(8)
        let colon = payload.indexOf(":")
        if (colon > 0) {
            let pinIdx = parseInt(payload.substr(0, colon))
            let mode = payload.substr(colon + 1).trim()
            if (pinIdx >= 0 && pinIdx <= 2) {
                if (mode == "A" || mode == "D" || mode == "T") {
                    pinModes[pinIdx] = mode
                }
            }
        }
        return
    }
}

// Receive newline-delimited commands from browser
serial.onDataReceived(serial.delimiters(Delimiters.NewLine), function () {
    let line = serial.readUntil(serial.delimiters(Delimiters.NewLine))
    handleCommand(line)
})

// Background fiber for non-blocking text scrolling
basic.forever(function () {
    if (hasPendingText) {
        let textToDisplay = pendingText
        hasPendingText = false
        basic.showString(textToDisplay, 85)
    } else {
        basic.pause(20)
    }
})

// Show a brief startup icon so the user knows the Web Serial firmware is running
basic.showIcon(IconNames.SmallDiamond)
basic.pause(250)
basic.clearScreen()
sendPong()

// Telemetry loop (~25 Hz)
basic.forever(function () {
    let btnA = input.buttonIsPressed(Button.A) ? 1 : 0
    let btnB = input.buttonIsPressed(Button.B) ? 1 : 0

    let ax = input.acceleration(Dimension.X)
    let ay = input.acceleration(Dimension.Y)
    let az = input.acceleration(Dimension.Z)

    // Detect "moved" gesture via acceleration delta
    if (accelInitialized) {
        let delta = Math.abs(ax - lastAx) + Math.abs(ay - lastAy) + Math.abs(az - lastAz)
        if (delta > 300) {
            gestureMask |= 1
        }
    } else {
        accelInitialized = true
    }
    lastAx = ax
    lastAy = ay
    lastAz = az

    // Map accelerometer (-1024..1024 mg) to Scratch tilt range (-100..100)
    let tiltX = Math.clamp(-100, 100, Math.round(ax * 100 / 1024))
    let tiltY = Math.clamp(-100, 100, Math.round(ay * 100 / 1024))

    let pinState = 0
    let digitalState = 0
    let a0 = 0
    let a1 = 0
    let a2 = 0

    if (pinModes[0] == "A") {
        a0 = pins.analogReadPin(AnalogPin.P0)
    } else if (pinModes[0] == "D") {
        if (pins.digitalReadPin(DigitalPin.P0) != 0) {
            digitalState |= 1
        }
    } else if (input.pinIsPressed(TouchPin.P0)) {
        pinState |= 1
    }

    if (pinModes[1] == "A") {
        a1 = pins.analogReadPin(AnalogPin.P1)
    } else if (pinModes[1] == "D") {
        if (pins.digitalReadPin(DigitalPin.P1) != 0) {
            digitalState |= 2
        }
    } else if (input.pinIsPressed(TouchPin.P1)) {
        pinState |= 2
    }

    if (pinModes[2] == "A") {
        a2 = pins.analogReadPin(AnalogPin.P2)
    } else if (pinModes[2] == "D") {
        if (pins.digitalReadPin(DigitalPin.P2) != 0) {
            digitalState |= 4
        }
    } else if (input.pinIsPressed(TouchPin.P2)) {
        pinState |= 4
    }

    let logo = 0
    let mic = 0
    if (IS_V2) {
        logo = input.logoIsPressed() ? 1 : 0
        mic = input.soundLevel()
    }

    if (tickCount % 10 == 0) {
        cachedTemp = input.temperature()
        cachedLight = input.lightLevel()
    }
    tickCount += 1

    let gesturesToSend = gestureMask
    gestureMask = 0

    serial.writeLine(
        "S:" +
        btnA + "," +
        btnB + "," +
        tiltX + "," +
        tiltY + "," +
        gesturesToSend + "," +
        pinState + "," +
        logo + "," +
        mic + "," +
        cachedTemp + "," +
        cachedLight + "," +
        a0 + "," +
        a1 + "," +
        a2 + "," +
        digitalState
    )

    basic.pause(50)
})
