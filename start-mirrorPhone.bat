@echo off
setlocal

cd /d "%~dp0"
set "APP_DIR=%CD%"
set "ELECTRON_EXE=%APP_DIR%\node_modules\electron\dist\electron.exe"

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

if not exist "%ELECTRON_EXE%" (
  echo Installing dependencies...
  call npm install
  if errorlevel 1 (
    echo npm install failed.
    pause
    exit /b 1
  )
)

if not exist "%ELECTRON_EXE%" (
  echo Rebuilding Electron for Windows...
  call npm rebuild electron
  if errorlevel 1 (
    echo npm rebuild electron failed.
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

echo Starting mirrorPhone...
"%ELECTRON_EXE%" "%APP_DIR%"
if errorlevel 1 (
  echo mirrorPhone exited with an error.
  pause
  exit /b 1
)

endlocal
