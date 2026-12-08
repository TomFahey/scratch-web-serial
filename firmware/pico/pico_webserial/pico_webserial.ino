// Scratch / TurboWarp Web Serial Companion Firmware for Raspberry Pi Pico (Protocol v1)
// Supports Pico, Pico W, Pico 2, and Pico 2 W using Arduino-Pico (Earle Philhower rp2040 core).
// Compiles to a drag-and-drop .uf2 file. Zero external libraries required.

#include <Arduino.h>

#define PROTOCOL_VERSION 1
#define TELEMETRY_INTERVAL_MS 20 // ~50 Hz
#define BOARD_TAG "PICO"

// Exposed user GPIOs on Pico header: GP0..GP22 and GP26..GP28
static const uint32_t SAFE_GPIO_MASK = 0x1C7FFFFFUL;

static String rxBuffer = "";
static unsigned long lastTelemetryMs = 0;
static uint32_t activeOutputMask = 0;

static bool isValidPin(int pin) {
  return (pin >= 0 && pin <= 28) && ((SAFE_GPIO_MASK & (1UL << pin)) != 0);
}

static void sendPong() {
  Serial.print("PONG:");
  Serial.print(PROTOCOL_VERSION);
  Serial.print(":");
  Serial.println(BOARD_TAG);
}

static void writeServoAngle(int pin, int angle) {
  if (!isValidPin(pin)) return;
  angle = constrain(angle, 0, 180);
  // 50 Hz servo PWM (20,000 us period) with 16-bit resolution (0..65535)
  analogWriteFreq(50);
  analogWriteRange(20000); // 1 count = 1 microsecond!
  uint32_t pulseUs = 500 + ((uint32_t)angle * 2000UL) / 180UL;
  analogWrite(pin, pulseUs);
  activeOutputMask |= (1UL << pin);
}

static void resetOutputs() {
  digitalWrite(LED_BUILTIN, LOW);
  for (int p = 0; p <= 28; p++) {
    if (activeOutputMask & (1UL << p)) {
      noTone(p);
      analogWrite(p, 0);
      digitalWrite(p, LOW);
    }
  }
  activeOutputMask = 0;
}

static void handleCommand(String line) {
  line.trim();
  if (line.length() == 0) return;

  if (line == "PING") {
    sendPong();
    return;
  }

  if (line == "RST") {
    resetOutputs();
    return;
  }

  if (line.startsWith("LED:")) {
    int val = line.substring(4).toInt();
    pinMode(LED_BUILTIN, OUTPUT);
    digitalWrite(LED_BUILTIN, val ? HIGH : LOW);
    return;
  }

  if (line.startsWith("MODE:")) {
    int c1 = line.indexOf(':', 5);
    if (c1 > 5) {
      int pin = line.substring(5, c1).toInt();
      String mode = line.substring(c1 + 1);
      mode.trim();
      if (!isValidPin(pin)) return;
      if (mode == "IN") {
        pinMode(pin, INPUT);
      } else if (mode == "IN_UP") {
        pinMode(pin, INPUT_PULLUP);
      } else if (mode == "IN_DOWN") {
        pinMode(pin, INPUT_PULLDOWN);
      } else if (mode == "OUT") {
        pinMode(pin, OUTPUT);
        activeOutputMask |= (1UL << pin);
      }
    }
    return;
  }

  if (line.startsWith("SET:")) {
    int c1 = line.indexOf(':', 4);
    if (c1 > 4) {
      int pin = line.substring(4, c1).toInt();
      int val = line.substring(c1 + 1).toInt();
      if (!isValidPin(pin)) return;
      pinMode(pin, OUTPUT);
      digitalWrite(pin, val ? HIGH : LOW);
      activeOutputMask |= (1UL << pin);
    }
    return;
  }

  if (line.startsWith("PWM:")) {
    int c1 = line.indexOf(':', 4);
    if (c1 > 4) {
      int pin = line.substring(4, c1).toInt();
      int duty = constrain(line.substring(c1 + 1).toInt(), 0, 255);
      if (!isValidPin(pin)) return;
      analogWriteFreq(1000);
      analogWriteRange(255);
      analogWrite(pin, duty);
      activeOutputMask |= (1UL << pin);
    }
    return;
  }

  if (line.startsWith("SERVO:")) {
    int c1 = line.indexOf(':', 6);
    if (c1 > 6) {
      int pin = line.substring(6, c1).toInt();
      int angle = line.substring(c1 + 1).toInt();
      writeServoAngle(pin, angle);
    }
    return;
  }

  if (line.startsWith("TONE:")) {
    int c1 = line.indexOf(':', 5);
    int comma = line.indexOf(',', c1 + 1);
    if (c1 > 5 && comma > c1) {
      int pin = line.substring(5, c1).toInt();
      int freq = line.substring(c1 + 1, comma).toInt();
      int ms = line.substring(comma + 1).toInt();
      if (!isValidPin(pin)) return;
      if (freq <= 0) {
        noTone(pin);
      } else if (ms <= 0) {
        tone(pin, freq);
      } else {
        tone(pin, freq, ms);
      }
      activeOutputMask |= (1UL << pin);
    }
    return;
  }
}

static void sendTelemetry() {
  uint32_t dmask = 0;
  for (int p = 0; p <= 28; p++) {
    if (SAFE_GPIO_MASK & (1UL << p)) {
      if (digitalRead(p) == HIGH) {
        dmask |= (1UL << p);
      }
    }
  }

  int a0 = analogRead(A0); // GP26
  int a1 = analogRead(A1); // GP27
  int a2 = analogRead(A2); // GP28
  float tempC = analogReadTemp();

  char hexBuf[12];
  snprintf(hexBuf, sizeof(hexBuf), "%08lX", (unsigned long)dmask);

  Serial.print("S:");
  Serial.print(hexBuf);
  Serial.print(":");
  Serial.print(a0);
  Serial.print(",");
  Serial.print(a1);
  Serial.print(",");
  Serial.print(a2);
  Serial.print(":");
  Serial.println(tempC, 1);
}

void setup() {
  Serial.begin(115200);
  analogReadResolution(12); // 0..4095
  pinMode(LED_BUILTIN, OUTPUT);
  digitalWrite(LED_BUILTIN, LOW);

  unsigned long start = millis();
  while (!Serial && (millis() - start < 1500)) {
    delay(10);
  }
  sendPong();
}

void loop() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\n') {
      handleCommand(rxBuffer);
      rxBuffer = "";
    } else if (c != '\r' && rxBuffer.length() < 96) {
      rxBuffer += c;
    }
  }

  unsigned long now = millis();
  if (now - lastTelemetryMs >= TELEMETRY_INTERVAL_MS) {
    lastTelemetryMs = now;
    sendTelemetry();
  }
}
