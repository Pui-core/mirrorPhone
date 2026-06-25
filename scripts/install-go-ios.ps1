$ErrorActionPreference = "Stop"

[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$InstallDir = Join-Path $ProjectRoot "vendor\go-ios"
$GoIosExe = Join-Path $InstallDir "ios.exe"

if (Test-Path -LiteralPath $GoIosExe) {
    Write-Host "go-ios already installed: $GoIosExe"
    return
}

New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null

$TempDir = Join-Path ([System.IO.Path]::GetTempPath()) "mirrorPhone-go-ios-$PID"
$ZipPath = Join-Path $TempDir "go-ios-win.zip"
$ExtractDir = Join-Path $TempDir "extract"
$DownloadUrl = "https://github.com/danielpaulus/go-ios/releases/download/v1.2.0/go-ios-win.zip"

try {
    New-Item -ItemType Directory -Force -Path $TempDir, $ExtractDir | Out-Null

    try {
        Write-Host "Looking up latest go-ios Windows release..."
        $release = Invoke-RestMethod `
            -Headers @{ "User-Agent" = "mirrorPhone" } `
            -Uri "https://api.github.com/repos/danielpaulus/go-ios/releases/latest"
        $asset = $release.assets | Where-Object { $_.name -eq "go-ios-win.zip" } | Select-Object -First 1

        if ($asset -and $asset.browser_download_url) {
            $DownloadUrl = $asset.browser_download_url
        }
    } catch {
        Write-Host "Latest release lookup failed. Falling back to go-ios v1.2.0."
    }

    Write-Host "Downloading go-ios from $DownloadUrl"
    Invoke-WebRequest -Uri $DownloadUrl -OutFile $ZipPath -UseBasicParsing

    Write-Host "Extracting go-ios..."
    Expand-Archive -Path $ZipPath -DestinationPath $ExtractDir -Force

    $DownloadedExe = Get-ChildItem -Path $ExtractDir -Filter "ios.exe" -Recurse | Select-Object -First 1
    if (-not $DownloadedExe) {
        throw "ios.exe was not found in go-ios archive."
    }

    Copy-Item -LiteralPath $DownloadedExe.FullName -Destination $GoIosExe -Force
    Write-Host "go-ios installed: $GoIosExe"
    return
} catch {
    throw "go-ios install failed: $($_.Exception.Message)"
} finally {
    if (Test-Path -LiteralPath $TempDir) {
        Remove-Item -LiteralPath $TempDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}
