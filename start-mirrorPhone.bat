@echo off
setlocal

cd /d "%~dp0"
set "APP_DIR=%CD%"
set "ELECTRON_DIR=%APP_DIR%\node_modules\electron"
set "ELECTRON_DIST=%ELECTRON_DIR%\dist"
set "ELECTRON_EXE=%ELECTRON_DIST%\electron.exe"
set "ELECTRON_INSTALL_JS=%ELECTRON_DIR%\install.js"
set "GO_IOS_EXE=%APP_DIR%\vendor\go-ios\ios.exe"
set "GO_IOS_INSTALL_PS1=%APP_DIR%\scripts\install-go-ios.ps1"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install Node.js LTS, then run this file again.
  pause
  exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
  echo npm was not found. Reinstall Node.js LTS, then run this file again.
  pause
  exit /b 1
)

where powershell >nul 2>nul
if errorlevel 1 (
  echo PowerShell was not found. It is required to install go-ios automatically.
  pause
  exit /b 1
)

if not exist "%ELECTRON_INSTALL_JS%" (
  echo Installing dependencies...
  call npm install
  if errorlevel 1 (
    echo npm install failed.
    pause
    exit /b 1
  )
)

if not exist "%GO_IOS_EXE%" (
  echo Installing go-ios for Windows...
  powershell -NoProfile -ExecutionPolicy Bypass -File "%GO_IOS_INSTALL_PS1%"
  if errorlevel 1 (
    echo go-ios install failed.
    pause
    exit /b 1
  )
)

if not exist "%ELECTRON_EXE%" (
  echo Preparing Windows Electron binary...
  if exist "%ELECTRON_DIST%" rmdir /s /q "%ELECTRON_DIST%"
  if exist "%ELECTRON_DIR%\path.txt" del /q "%ELECTRON_DIR%\path.txt"
  set "ELECTRON_INSTALL_PLATFORM=win32"
  call node "%ELECTRON_INSTALL_JS%"
  set "ELECTRON_INSTALL_RC=%ERRORLEVEL%"
  set "ELECTRON_INSTALL_PLATFORM="
  if not "%ELECTRON_INSTALL_RC%"=="0" (
    echo Electron binary download failed.
    pause
    exit /b 1
  )
)

if not exist "%ELECTRON_EXE%" (
  echo Electron executable was not found:
  echo %ELECTRON_EXE%
  echo Delete node_modules and run this file again, or run npm install from Windows.
  pause
  exit /b 1
)

set "MIRRORPHONE_IOS_COMMAND=%GO_IOS_EXE%"
echo Starting mirrorPhone...
"%ELECTRON_EXE%" "%APP_DIR%"
if errorlevel 1 (
  echo mirrorPhone exited with an error.
  pause
  exit /b 1
)

endlocal
