$ErrorActionPreference = "Stop"

function Stop-WithMessage {
    param([string]$Message)

    Write-Host $Message -ForegroundColor Red
    Read-Host "Press Enter to close"
    exit 1
}

Set-Location -LiteralPath $PSScriptRoot

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Stop-WithMessage "Node.js was not found. Install Node.js LTS, then run this file again."
}

if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
    Stop-WithMessage "npm was not found. Reinstall Node.js LTS, then run this file again."
}

if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot "node_modules"))) {
    Write-Host "Installing dependencies..."
    npm install

    if ($LASTEXITCODE -ne 0) {
        Stop-WithMessage "npm install failed."
    }
}

Write-Host "Starting mirrorPhone..."
npm start

if ($LASTEXITCODE -ne 0) {
    Stop-WithMessage "mirrorPhone exited with an error."
}

