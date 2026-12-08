# Scratch / TurboWarp Web Serial Companion Firmware for Raspberry Pi Pico (MicroPython)
# Save this file as main.py on your Pico (works on Pico, Pico W, Pico 2, and Pico 2 W).

import sys
import time
import uselect
from machine import Pin, PWM, ADC

PROTOCOL_VERSION = 1
BOARD_TAG = "PICO"
TELEMETRY_INTERVAL_MS = 20  # ~50 Hz

VALID_PINS = list(range(0, 23)) + [26, 27, 28]

# Built-in LED ("LED" works on both Pico and Pico W in MicroPython)
led = Pin("LED", Pin.OUT)
led.value(0)

# ADC channels: A0 (GP26), A1 (GP27), A2 (GP28), and internal temp sensor (ADC 4)
adc0 = ADC(26)
adc1 = ADC(27)
adc2 = ADC(28)
adc_temp = ADC(4)

pins = {}
pwms = {}
tone_stop_at = {}

for p in range(0, 23):
    pins[p] = Pin(p, Pin.IN)

poll = uselect.poll()
poll.register(sys.stdin, uselect.POLLIN)


def send_pong():
    sys.stdout.write("PONG:%d:%s\n" % (PROTOCOL_VERSION, BOARD_TAG))


def deinit_pwm(pin_num):
    if pin_num in pwms:
        try:
            pwms[pin_num].deinit()
        except Exception:
            pass
        del pwms[pin_num]
    if pin_num in tone_stop_at:
        del tone_stop_at[pin_num]


def reset_outputs():
    led.value(0)
    for p in list(pwms.keys()):
        deinit_pwm(p)
    for p, obj in pins.items():
        try:
            obj.init(Pin.IN)
        except Exception:
            pass


def handle_command(raw):
    line = raw.strip()
    if not line:
        return

    if line == "PING":
        send_pong()
        return

    if line == "RST":
        reset_outputs()
        return

    if line.startswith("LED:"):
        val = int(line[4:])
        led.value(1 if val else 0)
        return

    if line.startswith("MODE:"):
        parts = line.split(":")
        if len(parts) >= 3:
            p = int(parts[1])
            mode = parts[2].strip()
            if p not in VALID_PINS:
                return
            deinit_pwm(p)
            if mode == "IN":
                pins[p] = Pin(p, Pin.IN)
            elif mode == "IN_UP":
                pins[p] = Pin(p, Pin.IN, Pin.PULL_UP)
            elif mode == "IN_DOWN":
                pins[p] = Pin(p, Pin.IN, Pin.PULL_DOWN)
            elif mode == "OUT":
                pins[p] = Pin(p, Pin.OUT)
        return

    if line.startswith("SET:"):
        parts = line.split(":")
        if len(parts) >= 3:
            p = int(parts[1])
            val = int(parts[2])
            if p not in VALID_PINS:
                return
            deinit_pwm(p)
            pins[p] = Pin(p, Pin.OUT)
            pins[p].value(1 if val else 0)
        return

    if line.startswith("PWM:"):
        parts = line.split(":")
        if len(parts) >= 3:
            p = int(parts[1])
            duty = max(0, min(255, int(parts[2])))
            if p not in VALID_PINS:
                return
            pwm = pwms.get(p) or PWM(Pin(p))
            pwms[p] = pwm
            pwm.freq(1000)
            pwm.duty_u16(int(duty * 65535 // 255))
        return

    if line.startswith("SERVO:"):
        parts = line.split(":")
        if len(parts) >= 3:
            p = int(parts[1])
            angle = max(0, min(180, int(parts[2])))
            if p not in VALID_PINS:
                return
            pwm = pwms.get(p) or PWM(Pin(p))
            pwms[p] = pwm
            pwm.freq(50)
            # 500..2500 us out of 20000 us period
            pulse_us = 500 + (angle * 2000) // 180
            pwm.duty_ns(pulse_us * 1000)
        return

    if line.startswith("TONE:"):
        parts = line.split(":")
        if len(parts) >= 3 and "," in parts[2]:
            p = int(parts[1])
            freq_s, ms_s = parts[2].split(",", 1)
            freq = int(freq_s)
            ms = int(ms_s)
            if p not in VALID_PINS:
                return
            if freq <= 0:
                deinit_pwm(p)
            else:
                pwm = pwms.get(p) or PWM(Pin(p))
                pwms[p] = pwm
                pwm.freq(max(10, min(20000, freq)))
                pwm.duty_u16(32768)
                if ms > 0:
                    tone_stop_at[p] = time.ticks_add(time.ticks_ms(), ms)
                elif p in tone_stop_at:
                    del tone_stop_at[p]
        return


def read_temp_c():
    reading = adc_temp.read_u16() * (3.3 / 65535.0)
    return 27.0 - (reading - 0.706) / 0.001721


def send_telemetry():
    dmask = 0
    for p, obj in pins.items():
        if obj.value():
            dmask |= (1 << p)

    # Scale 16-bit read_u16() down to 12-bit (0..4095) to match protocol
    a0 = adc0.read_u16() >> 4
    a1 = adc1.read_u16() >> 4
    a2 = adc2.read_u16() >> 4
    temp_c = read_temp_c()

    sys.stdout.write("S:%08X:%d,%d,%d:%.1f\n" % (dmask, a0, a1, a2, temp_c))


send_pong()
rx_buf = ""
last_tx = time.ticks_ms()

while True:
    # Non-blocking serial read
    while poll.poll(0):
        ch = sys.stdin.read(1)
        if not ch:
            break
        if ch == "\n":
            try:
                handle_command(rx_buf)
            except Exception:
                pass
            rx_buf = ""
        elif ch != "\r" and len(rx_buf) < 96:
            rx_buf += ch

    now = time.ticks_ms()

    # Stop timed tones cleanly
    for p in list(tone_stop_at.keys()):
        if time.ticks_diff(now, tone_stop_at[p]) >= 0:
            deinit_pwm(p)

    # Stream telemetry at ~50 Hz
    if time.ticks_diff(now, last_tx) >= TELEMETRY_INTERVAL_MS:
        last_tx = now
        send_telemetry()

    time.sleep_ms(2)
