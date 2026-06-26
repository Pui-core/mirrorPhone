$ErrorActionPreference = "Stop"

function Stop-WithMessage {
    param([string]$Message)

    Write-Host $Message -ForegroundColor Red
    Read-Host "Press Enter to close"
    exit 1
}

Set-Location -LiteralPath $PSScriptRoot
$ElectronDir = Join-Path $PSScriptRoot "node_modules\electron"
$ElectronDist = Join-Path $ElectronDir "dist"
$ElectronExe = Join-Path $ElectronDist "electron.exe"
$ElectronInstallScript = Join-Path $ElectronDir "install.js"
$GoIosExe = Join-Path $PSScriptRoot "vendor\go-ios\ios.exe"
$GoIosInstallScript = Join-Path $PSScriptRoot "scripts\install-go-ios.ps1"

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Stop-WithMessage "Node.js was not found. Install Node.js LTS, then run this file again."
}

if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    Stop-WithMessage "npm was not found. Reinstall Node.js LTS, then run this file again."
}

if (-not (Test-Path -LiteralPath $GoIosExe)) {
    Write-Host "Installing go-ios for Windows..."

    try {
        & $GoIosInstallScript
    } catch {
        Stop-WithMessage $_.Exception.Message
    }

    if (-not (Test-Path -LiteralPath $GoIosExe)) {
        Stop-WithMessage "go-ios install finished, but ios.exe was not found: $GoIosExe"
    }
}

if (-not (Test-Path -LiteralPath $ElectronInstallScript)) {
    Write-Host "Installing dependencies..."
    npm install

    if ($LASTEXITCODE -ne 0) {
        Stop-WithMessage "npm install failed."
    }
}

if (-not (Test-Path -LiteralPath $ElectronExe)) {
    Write-Host "Preparing Windows Electron binary..."

    if (Test-Path -LiteralPath $ElectronDist) {
        Remove-Item -LiteralPath $ElectronDist -Recurse -Force
    }

    $ElectronPathFile = Join-Path $ElectronDir "path.txt"
    if (Test-Path -LiteralPath $ElectronPathFile) {
        Remove-Item -LiteralPath $ElectronPathFile -Force
    }

    $previousPlatform = $env:ELECTRON_INSTALL_PLATFORM
    $env:ELECTRON_INSTALL_PLATFORM = "win32"

    try {
        node $ElectronInstallScript
    } finally {
        if ($null -eq $previousPlatform) {
            Remove-Item Env:ELECTRON_INSTALL_PLATFORM -ErrorAction SilentlyContinue
        } else {
            $env:ELECTRON_INSTALL_PLATFORM = $previousPlatform
        }
    }

    if ($LASTEXITCODE -ne 0) {
        Stop-WithMessage "Electron binary download failed."
    }
}

if (-not (Test-Path -LiteralPath $ElectronExe)) {
    Stop-WithMessage "Electron executable was not found: $ElectronExe. Delete node_modules and run this file again, or run npm install from Windows."
}

Write-Host "Starting mirrorPhone..."
$env:MIRRORPHONE_IOS_COMMAND = $GoIosExe
& $ElectronExe $PSScriptRoot

if ($LASTEXITCODE -ne 0) {
    Stop-WithMessage "mirrorPhone exited with an error."
}
