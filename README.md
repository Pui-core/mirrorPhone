# mirrorPhone

Windows desktop MVP for mirroring an iPhone screen over USB.

This MVP has two paths:

- USB/MJPEG compatibility mode using `go-ios screenshot --stream`.
- Experimental ReplayKit/WebRTC mode for higher frame rate screen video.

## What Works

- Start and stop a local `go-ios` screenshot stream.
- Start a `go-ios tunnel start --userspace` process before streaming for iOS
  17+ devices.
- List connected iPhones and target the selected device by UDID.
- Render the stream from `http://127.0.0.1:<port>/`.
- Copy the local MJPEG URL for OBS Browser Source.
- Open a clean black OBS capture window without app controls or diagnostics.
- Start a local WebRTC signaling server for a ReplayKit sender.
- Serve a clean WebRTC receiver page for OBS Browser Source.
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

For OBS, click OBS after the stream status becomes Streaming, then add a Window
Capture source for the `mirrorPhone OBS Capture` window. You can also click
Copy URL and use the copied `http://127.0.0.1:<port>/` URL as an OBS Browser
Source. For the best frame rate, turn off In-app preview when OBS is the only
viewer you need.

## ReplayKit WebRTC Mode

The MJPEG path is limited by screenshot capture. For higher FPS, use the
ReplayKit/WebRTC experiment:

1. In mirrorPhone, click `Start RTC`.
2. The main mirrorPhone preview connects to the WebRTC receiver automatically.
3. Click `Copy OBS` and add that URL as an OBS Browser Source when OBS capture
   is needed.
4. Click `Copy iPhone` and paste that `ws://.../ws/sender` URL into the iOS
   ReplayMirror app.
5. Open `ReplayMirror`, tap `Open Broadcast List`, and start
   `ReplayMirrorBroadcast` on the iPhone.

The receiver URL is usually:

```text
http://127.0.0.1:8787/receiver
```

`RTC View` opens the same receiver with `?stats=1`, so you can check measured
render/decode FPS without putting the overlay in OBS.

The iPhone sender URL uses the Windows LAN IP:

```text
ws://<windows-lan-ip>:8787/ws/sender
```

If the iPhone cannot connect, the copied URL is probably using a VPN or virtual
adapter address. `Start RTC` logs all iPhone URL candidates and marks virtual
adapters. On the iPhone, open `http://<windows-lan-ip>:8787/health` in Safari;
if it does not load, use another candidate such as the Wi-Fi/Ethernet
`192.168.x.x` address or allow the Windows firewall prompt for mirrorPhone.

iOS prototype sources live in `ios/ReplayMirror`. They require an Xcode iOS app
target plus a Broadcast Upload Extension target with a WebRTC package.

## Validate

```bash
npm test
npm run check
```

## Current MVP Limits

- One active mirror stream at a time.
- No iPhone control input.
- No audio capture.
- MJPEG stream quality and frame rate still depend on `go-ios screenshot --stream`;
  go-ios 1.2.0 does not expose an FPS option for that command.
- ReplayKit/WebRTC requests 720x1280 at 60 fps with a higher video bitrate, but
  the actual result still depends on ReplayKit, the iPhone encoder, LAN quality,
  Chromium/WebRTC decode, and OBS Browser Source settings.
- ReplayKit/WebRTC mode is an experimental prototype and needs the iOS
  ReplayMirror app/extension installed before it can send frames.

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
- If OBS lowers the frame rate, avoid using both the app preview and an OBS
  Browser Source at the same time. Turn off In-app preview or capture the app
  window directly so go-ios has fewer MJPEG clients to serve.
- If ReplayKit/WebRTC cannot connect, make sure `Copy iPhone` uses the normal
  Windows LAN address, not Tailscale, WSL, Hyper-V, VirtualBox, Bluetooth, or
  `169.254.x.x`. In the iOS ReplayMirror app, tap `Test Receiver` after saving
  the `ws://.../ws/sender` URL. It checks `http://<that-ip>:8787/health` and
  triggers the iOS local network permission before you start the broadcast.
- If WebRTC still stays blank, open `RTC View` before or after starting the
  iPhone broadcast, or check that `RTC Peers` shows at least `1 receiver`.
  The main preview connects as a receiver automatically after `Start RTC`.
  The signaling server replays the latest sender offer to late receivers, so the
  order no longer has to be exact.
- If `ReplayMirrorBroadcast` does not appear in the iPhone Broadcast list,
  reinstall the latest ReplayMirror build. The Broadcast Upload Extension must
  declare `RPBroadcastProcessModeSampleBuffer` in its appex Info.plist and must
  include its `WebRTC.framework` dependency inside the appex bundle before iOS
  can reliably list it as a broadcast target. If over-installing does not
  refresh the Broadcast list, uninstall ReplayMirror once and install it again,
  then save the `ws://.../ws/sender` URL again.
- If the device does not appear, open Apple Devices or iTunes once, connect the
  iPhone by USB, unlock it, and tap Trust.
- If the stream starts but the preview is blank, open the stream URL in a
  browser and check the diagnostics panel for `go-ios` output.
