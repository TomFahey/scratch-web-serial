# Builds all companion microcontroller firmware binaries into firmware/dist/
# Requires: arduino-cli (installed via winget install ArduinoSA.CLI)

param(
    [switch]$SkipCoreInstall
)

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$DistDir = Join-Path $RepoRoot "firmware\dist"
$BuildTmp = Join-Path $env:TEMP "webserial-scratch-fw-build"

# Ensure arduino-cli is reachable even if winget just added it to PATH
$ArduinoCli = Get-Command arduino-cli -ErrorAction SilentlyContinue
if (-not $ArduinoCli) {
    $candidates = @(
        "C:\Program Files\Arduino CLI\arduino-cli.exe",
        "$env:LOCALAPPDATA\Programs\Arduino CLI\arduino-cli.exe"
    )
    foreach ($c in $candidates) {
        if (Test-Path $c) {
            $ArduinoCli = $c
            break
        }
    }
} else {
    $ArduinoCli = $ArduinoCli.Source
}

if (-not $ArduinoCli) {
    throw "arduino-cli not found. Install it with: winget install ArduinoSA.CLI"
}

Write-Host "Using arduino-cli: $ArduinoCli" -ForegroundColor Cyan

New-Item -ItemType Directory -Force -Path $DistDir | Out-Null
New-Item -ItemType Directory -Force -Path $BuildTmp | Out-Null

$BoardUrls = @(
    "https://espressif.github.io/arduino-esp32/package_esp32_index.json",
    "https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json"
) -join ","

if (-not $SkipCoreInstall) {
    Write-Host "`n[1/4] Updating Arduino core index..." -ForegroundColor Cyan
    & $ArduinoCli core update-index --additional-urls $BoardUrls

    Write-Host "`n[2/4] Installing esp32:esp32 and rp2040:rp2040 cores (first run downloads toolchains)..." -ForegroundColor Cyan
    & $ArduinoCli core install esp32:esp32 --additional-urls $BoardUrls
    & $ArduinoCli core install rp2040:rp2040 --additional-urls $BoardUrls
}

# --- Compile micro:bit Universal Hex via makecode (mkc) CLI ---
Write-Host "`n[2.5/4] Compiling micro:bit Universal Hex via mkc..." -ForegroundColor Cyan
$FirmwareDir = Join-Path $RepoRoot "firmware"
Push-Location $FirmwareDir
try {
    & npx mkc build
    if ($LASTEXITCODE -ne 0) { throw "Failed to compile micro:bit Universal Hex via mkc" }
} finally {
    Pop-Location
}
$BuiltHex = Join-Path $FirmwareDir "built\binary.hex"
if (Test-Path $BuiltHex) {
    Copy-Item $BuiltHex (Join-Path $FirmwareDir "scratch-webserial.hex") -Force
    Copy-Item $BuiltHex (Join-Path $DistDir "microbit-universal.hex") -Force
    Write-Host "  -> firmware/dist/microbit-universal.hex" -ForegroundColor Green
} else {
    throw "Expected micro:bit binary.hex not found at $BuiltHex"
}

# --- Compile ESP32 Targets (merged single-file .bin for esptool-js at offset 0x0) ---
Write-Host "`n[3/4] Compiling ESP32 targets..." -ForegroundColor Cyan
$EspSketch = Join-Path $RepoRoot "firmware\esp32\esp32_webserial"
$EspTargets = @(
    @{ Name = "esp32";   Fqbn = "esp32:esp32:esp32" },
    @{ Name = "esp32s3"; Fqbn = "esp32:esp32:esp32s3:CDCOnBoot=cdc" },
    @{ Name = "esp32c3"; Fqbn = "esp32:esp32:esp32c3:CDCOnBoot=cdc" }
)

foreach ($t in $EspTargets) {
    $outDir = Join-Path $BuildTmp $t.Name
    if (Test-Path $outDir) { Remove-Item -Recurse -Force $outDir }
    Write-Host "  Building $($t.Name) ($($t.Fqbn))..." -ForegroundColor Yellow
    & $ArduinoCli compile --fqbn $t.Fqbn --output-dir $outDir $EspSketch
    if ($LASTEXITCODE -ne 0) { throw "Failed to compile $($t.Name)" }

    $merged = Join-Path $outDir "esp32_webserial.ino.merged.bin"
    if (-not (Test-Path $merged)) {
        throw "Expected merged binary not found at $merged"
    }
    Copy-Item $merged (Join-Path $DistDir "$($t.Name).bin") -Force
    Write-Host "  -> firmware/dist/$($t.Name).bin" -ForegroundColor Green
}

# --- Compile Raspberry Pi Pico Targets (.uf2) ---
Write-Host "`n[4/4] Compiling Raspberry Pi Pico targets..." -ForegroundColor Cyan
$PicoSketch = Join-Path $RepoRoot "firmware\pico\pico_webserial"
$PicoTargets = @(
    @{ Name = "pico";  Fqbn = "rp2040:rp2040:rpipico" },
    @{ Name = "picow"; Fqbn = "rp2040:rp2040:rpipicow" },
    @{ Name = "pico2"; Fqbn = "rp2040:rp2040:rpipico2" }
)

foreach ($t in $PicoTargets) {
    $outDir = Join-Path $BuildTmp $t.Name
    if (Test-Path $outDir) { Remove-Item -Recurse -Force $outDir }
    Write-Host "  Building $($t.Name) ($($t.Fqbn))..." -ForegroundColor Yellow
    & $ArduinoCli compile --fqbn $t.Fqbn --output-dir $outDir $PicoSketch
    if ($LASTEXITCODE -ne 0) { throw "Failed to compile $($t.Name)" }

    $uf2 = Join-Path $outDir "pico_webserial.ino.uf2"
    if (-not (Test-Path $uf2)) {
        throw "Expected UF2 binary not found at $uf2"
    }
    Copy-Item $uf2 (Join-Path $DistDir "$($t.Name).uf2") -Force
    Write-Host "  -> firmware/dist/$($t.Name).uf2" -ForegroundColor Green
}

# --- Write manifest.json for the web flasher / TurboWarp fork ---
$manifestEntries = @()
$catalog = @(
    @{ id = "microbit"; name = "BBC micro:bit (V1 & V2)"; file = "microbit-universal.hex"; method = "webusb" },
    @{ id = "esp32";    name = "ESP32 (Classic)";         file = "esp32.bin";              method = "esptool"; offset = 0 },
    @{ id = "esp32s3";  name = "ESP32-S3 (USB CDC)";      file = "esp32s3.bin";            method = "esptool"; offset = 0 },
    @{ id = "esp32c3";  name = "ESP32-C3 (USB CDC)";      file = "esp32c3.bin";            method = "esptool"; offset = 0 },
    @{ id = "pico";     name = "Raspberry Pi Pico";       file = "pico.uf2";               method = "uf2" },
    @{ id = "picow";    name = "Raspberry Pi Pico W";     file = "picow.uf2";              method = "uf2" },
    @{ id = "pico2";    name = "Raspberry Pi Pico 2";     file = "pico2.uf2";              method = "uf2" }
)

foreach ($item in $catalog) {
    $full = Join-Path $DistDir $item.file
    if (Test-Path $full) {
        $entry = [ordered]@{
            id     = $item.id
            name   = $item.name
            file   = $item.file
            url    = "/firmware/dist/$($item.file)"
            method = $item.method
            size   = (Get-Item $full).Length
        }
        if ($null -ne $item.offset) { $entry.offset = $item.offset }
        $manifestEntries += $entry
    }
}

$manifest = [ordered]@{
    version   = 1
    builtAt   = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    firmwares = $manifestEntries
}

$manifestPath = Join-Path $DistDir "manifest.json"
$manifest | ConvertTo-Json -Depth 4 | Set-Content -Path $manifestPath -Encoding UTF8

Write-Host "`nAll firmware binaries built successfully!" -ForegroundColor Green
Write-Host "Manifest written to: firmware/dist/manifest.json" -ForegroundColor Green
Get-ChildItem $DistDir | Select-Object Name, Length
