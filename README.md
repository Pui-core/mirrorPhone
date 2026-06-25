# mirrorPhone

Windows desktop MVP for mirroring an iPhone screen over USB.

This MVP launches `go-ios screenshot --stream` as a local child process and
renders the MJPEG stream inside an Electron app.

## What Works

- Start and stop a local `go-ios` screenshot stream.
- Render the stream from `http://127.0.0.1:<port>/`.
- Check whether the `ios` command can list devices.
- Show process output and errors in the app.

## Requirements

- Windows 10 or 11.
- Apple Devices app or iTunes installed so Apple Mobile Device Support is present.
- A USB-connected iPhone that has trusted the PC.
- `go-ios` installed and available as `ios` or `ios.exe` on PATH.

If `ios` is not on PATH, paste the full executable path into the app's command
field before starting.

## Run

```bash
npm install
npm start
```

On Windows, double-click `start-mirrorPhone.bat`. If PowerShell is preferred,
run `start-mirrorPhone.ps1` from PowerShell. Both launchers start Electron by
absolute path at `node_modules\electron\dist\electron.exe`, and install or
repair dependencies first when that Windows executable is missing.

If `node_modules` was created from WSL, it may contain a Linux Electron binary.
The launchers handle this by deleting `node_modules\electron\dist` and running
Electron's installer for `win32` before starting the app.

## Validate

```bash
npm test
npm run check
```

## Current MVP Limits

- Single-device happy path.
- No iPhone control input.
- No audio capture.
- No bundled `go-ios` binary yet.
- Stream quality and frame rate depend on `go-ios screenshot --stream`.

## Troubleshooting

- If the app cannot find `ios`, install `go-ios` and add it to PATH.
- If the device does not appear, open Apple Devices or iTunes once, connect the
  iPhone by USB, unlock it, and tap Trust.
- If the stream starts but the preview is blank, open the stream URL in a
  browser and check the diagnostics panel for `go-ios` output.
