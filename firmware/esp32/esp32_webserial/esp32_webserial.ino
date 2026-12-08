// Scratch / TurboWarp Web Serial Companion Firmware for ESP32 (Protocol v1)
// Supports classic ESP32, ESP32-S3, and ESP32-C3 in Arduino IDE (esp32 core 2.x & 3.x).
// Zero external libraries required.

#include <Arduino.h>

#define PROTOCOL_VERSION 1
#define TELEMETRY_INTERVAL_MS 20 // ~50 Hz

#if defined(CONFIG_IDF_TARGET_ESP32S3)
  #define BOARD_TAG "ESP32S3"
  #ifndef LED_BUILTIN
    #define LED_BUILTIN 2
  #endif
  static const int ADC_PINS[6] = {1, 2, 3, 4, 5, 6};
  // Safe GPIOs 0..31 (excluding USB/JTAG/strapping/flash pins)
  static const uint32_t SAFE_READ_MASK = 0x003FFFFEUL;
#elif defined(CONFIG_IDF_TARGET_ESP32C3)
  #define BOARD_TAG "ESP32C3"
  #ifndef LED_BUILTIN
    #define LED_BUILTIN 8
  #endif
  static const int ADC_PINS[6] = {0, 1, 2, 3, 4, -1};
  static const uint32_t SAFE_READ_MASK = 0x000007FFUL;
#else
  #define BOARD_TAG "ESP32"
  #ifndef LED_BUILTIN
    #define LED_BUILTIN 2
  #endif
  // ADC1 pins on classic ESP32 (safe even if Wi-Fi is used)
  static const int ADC_PINS[6] = {32, 33, 34, 35, 36, 39};
  // Exclude SPI flash pins (GPIO 6..11) and non-existent pins (20, 24, 28..31)
  static const uint32_t SAFE_READ_MASK = 0x0EEFF03FUL;
#endif

static String rxBuffer = "";
static unsigned long lastTelemetryMs = 0;

// Track which pins have been set to output/PWM/servo so RST can clean them up
static uint32_t activeOutputMask = 0;

static bool isSafePin(int pin) {
  if (pin < 0 || pin > 39) return false;
#if !defined(CONFIG_IDF_TARGET_ESP32S3) && !defined(CONFIG_IDF_TARGET_ESP32C3)
  // Classic ESP32: GPIO 6..11 are connected to internal SPI flash
  if (pin >= 6 && pin <= 11) return false;
#endif
  return true;
}

static bool isOutputCapable(int pin) {
  if (!isSafePin(pin)) return false;
#if !defined(CONFIG_IDF_TARGET_ESP32S3) && !defined(CONFIG_IDF_TARGET_ESP32C3)
  // Classic ESP32: GPIO 34..39 are input-only
  if (pin >= 34) return false;
#endif
  return true;
}

static void sendPong() {
  Serial.print("PONG:");
  Serial.print(PROTOCOL_VERSION);
  Serial.print(":");
  Serial.println(BOARD_TAG);
}

static void writeServoAngle(int pin, int angle) {
  if (!isOutputCapable(pin)) return;
  angle = constrain(angle, 0, 180);
  // 50 Hz period = 20,000 us. Map 0..180 deg -> 500..2500 us in 12-bit duty (0..4095)
  uint32_t pulseUs = 500 + ((uint32_t)angle * 2000UL) / 180UL;
  uint32_t duty12 = (pulseUs * 4095UL) / 20000UL;

#if defined(ESP_ARDUINO_VERSION_MAJOR) && (ESP_ARDUINO_VERSION_MAJOR >= 3)
  ledcAttach(pin, 50, 12);
  ledcWrite(pin, duty12);
#else
  // Arduino-ESP32 2.x fallback using channel derived from pin
  int ch = pin % 16;
  ledcSetup(ch, 50, 12);
  ledcAttachPin(pin, ch);
  ledcWrite(ch, duty12);
#endif
  if (pin < 32) activeOutputMask |= (1UL << pin);
}

static void resetOutputs() {
  digitalWrite(LED_BUILTIN, LOW);
  for (int p = 0; p < 32; p++) {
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
      if (!isSafePin(pin)) return;
      if (mode == "IN") {
        pinMode(pin, INPUT);
      } else if (mode == "IN_UP") {
        pinMode(pin, INPUT_PULLUP);
      } else if (mode == "IN_DOWN") {
        pinMode(pin, INPUT_PULLDOWN);
      } else if (mode == "OUT" && isOutputCapable(pin)) {
        pinMode(pin, OUTPUT);
        if (pin < 32) activeOutputMask |= (1UL << pin);
      }
    }
    return;
  }

  if (line.startsWith("SET:")) {
    int c1 = line.indexOf(':', 4);
    if (c1 > 4) {
      int pin = line.substring(4, c1).toInt();
      int val = line.substring(c1 + 1).toInt();
      if (!isOutputCapable(pin)) return;
      pinMode(pin, OUTPUT);
      digitalWrite(pin, val ? HIGH : LOW);
      if (pin < 32) activeOutputMask |= (1UL << pin);
    }
    return;
  }

  if (line.startsWith("PWM:")) {
    int c1 = line.indexOf(':', 4);
    if (c1 > 4) {
      int pin = line.substring(4, c1).toInt();
      int duty = constrain(line.substring(c1 + 1).toInt(), 0, 255);
      if (!isOutputCapable(pin)) return;
      analogWrite(pin, duty);
      if (pin < 32) activeOutputMask |= (1UL << pin);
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
      if (!isOutputCapable(pin)) return;
      if (freq <= 0) {
        noTone(pin);
      } else if (ms <= 0) {
        tone(pin, freq);
      } else {
        tone(pin, freq, ms);
      }
      if (pin < 32) activeOutputMask |= (1UL << pin);
    }
    return;
  }
}

static void sendTelemetry() {
  uint32_t dmask = 0;
  for (int p = 0; p < 32; p++) {
    if (SAFE_READ_MASK & (1UL << p)) {
      if (digitalRead(p) == HIGH) {
        dmask |= (1UL << p);
      }
    }
  }

  float tempC = 0.0f;
#if defined(SOC_TEMP_SENSOR_SUPPORTED)
  tempC = temperatureRead();
#endif

  char hexBuf[12];
  snprintf(hexBuf, sizeof(hexBuf), "%08lX", (unsigned long)dmask);

  Serial.print("S:");
  Serial.print(hexBuf);
  Serial.print(":");
  for (int i = 0; i < 6; i++) {
    if (i > 0) Serial.print(",");
    int val = (ADC_PINS[i] >= 0) ? analogRead(ADC_PINS[i]) : 0;
    Serial.print(val);
  }
  Serial.print(":");
  Serial.println(tempC, 1);
}

void setup() {
  Serial.begin(115200);
  analogReadResolution(12); // 0..4095
  pinMode(LED_BUILTIN, OUTPUT);
  digitalWrite(LED_BUILTIN, LOW);

  // Brief wait for native USB CDC enumeration on S3/C3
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
