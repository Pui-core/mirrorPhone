# mirrorPhone

Windows desktop MVP for mirroring an iPhone screen over USB.

This MVP launches `go-ios screenshot --stream` as a local child process and
renders the MJPEG stream inside an Electron app.

## What Works

- Start and stop a local `go-ios` screenshot stream.
- Start a `go-ios tunnel start --userspace` process before streaming for iOS
  17+ devices.
- List connected iPhones and target the selected device by UDID.
- Render the stream from `http://127.0.0.1:<port>/`.
- Check whether the `ios` command can list devices.
- Show process output and errors in the app.

## Requirements

- Windows 10 or 11.
- Apple Devices app or iTunes installed so Apple Mobile Device Support is present.
- A USB-connected iPhone that has trusted the PC.
- Node.js LTS.

The Windows launchers automatically download `go-ios` into
`vendor\go-ios\ios.exe` and pass that absolute path to the app. If you launch
with `npm start` directly instead, the app also checks `vendor\go-ios\ios.exe`
before falling back to `ios` on PATH. You can still paste a different full path
into the app's command field.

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

The launchers also install `vendor\go-ios\ios.exe` when it is missing.

Use Refresh in the iPhone device field to list connected devices. Pick the
device to mirror, then Start. The app passes the selected UDID to both
`go-ios tunnel start` and `go-ios screenshot --stream`.

## Validate

```bash
npm test
npm run check
```

## Current MVP Limits

- One active mirror stream at a time.
- No iPhone control input.
- No audio capture.
- No bundled `go-ios` binary yet.
- Stream quality and frame rate depend on `go-ios screenshot --stream`.

## Troubleshooting

- If the app cannot find `ios`, start from `start-mirrorPhone.bat` so it can
  install and pass `vendor\go-ios\ios.exe` automatically.
- If a connected iPhone appears as `USBIP Shared Device` or Diagnostics reports
  an Apple USB device controlled by `usbipd`, Windows `go-ios` cannot use it.
  Open an elevated terminal and run `usbipd unbind --busid <BUSID>`, then
  reconnect the iPhone, unlock it, tap Trust, and press Refresh again.
- If an iOS 17+ device reports `needs an active tunnel`, leave Auto tunnel
  enabled and start again. The app starts a userspace tunnel first, then starts
  the MJPEG stream.
- If go-ios starts MJPEG on a different port than requested, the app reads the
  actual `starting server` log and switches the preview URL automatically.
- If the diagnostics log rapidly repeats `starting mjpeg stream for new client`
  and `client disconnected`, restart the app with the latest build. The preview
  keeps one stable MJPEG image connection and only reconnects when go-ios reports
  a different stream URL.
- If the device does not appear, open Apple Devices or iTunes once, connect the
  iPhone by USB, unlock it, and tap Trust.
- If the stream starts but the preview is blank, open the stream URL in a
  browser and check the diagnostics panel for `go-ios` output.
