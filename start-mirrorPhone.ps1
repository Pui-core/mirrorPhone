$ErrorActionPreference = "Stop"

function Stop-WithMessage {
    param([string]$Message)

    Write-Host $Message -ForegroundColor Red
    Read-Host "Press Enter to close"
    exit 1
}

Set-Location -LiteralPath $PSScriptRoot
$ElectronExe = Join-Path $PSScriptRoot "node_modules\electron\dist\electron.exe"

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Stop-WithMessage "Node.js was not found. Install Node.js LTS, then run this file again."
}

if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    Stop-WithMessage "npm was not found. Reinstall Node.js LTS, then run this file again."
}

if (-not (Test-Path -LiteralPath $ElectronExe)) {
    Write-Host "Installing dependencies..."
    npm install

    if ($LASTEXITCODE -ne 0) {
        Stop-WithMessage "npm install failed."
    }
}

if (-not (Test-Path -LiteralPath $ElectronExe)) {
    Write-Host "Rebuilding Electron for Windows..."
    npm rebuild electron

    if ($LASTEXITCODE -ne 0) {
        Stop-WithMessage "npm rebuild electron failed."
    }
}

if (-not (Test-Path -LiteralPath $ElectronExe)) {
    Stop-WithMessage "Electron executable was not found: $ElectronExe. Delete node_modules and run this file again, or run npm install from Windows."
}

Write-Host "Starting mirrorPhone..."
& $ElectronExe $PSScriptRoot

if ($LASTEXITCODE -ne 0) {
    Stop-WithMessage "mirrorPhone exited with an error."
}
