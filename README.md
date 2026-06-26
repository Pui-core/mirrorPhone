# mirrorPhone

Windows LAN receiver for iPhone screen mirroring through ReplayKit + WebRTC.

The Windows app starts a local WebRTC signaling/receiver service. The iOS
ReplayMirror app finds the receiver on the same LAN, saves the sender URL, and
the Broadcast Upload Extension sends ReplayKit frames as a video track.

## What Works

- Start and stop the LAN WebRTC receiver from Electron.
- Show the iPhone feed in the main mirrorPhone preview automatically.
- Serve a clean receiver page for OBS Browser Source.
- Copy the OBS receiver URL.
- Show LAN sender URL candidates and peer counts for troubleshooting.
- iOS ReplayMirror auto-detects `http://<windows-lan-ip>:8787/health` and saves
  `ws://<windows-lan-ip>:8787/ws/sender`.

## Requirements

- Windows 10 or 11.
- Node.js LTS.
- iPhone and Windows PC on the same trusted LAN/Wi-Fi.
- ReplayMirror installed on the iPhone.
- Windows Firewall must allow mirrorPhone/Electron on private networks.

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

## Mirror Flow

1. Start mirrorPhone on Windows.
2. Click `Start` in the LAN Receiver panel.
3. Open ReplayMirror on the iPhone. It searches the LAN and saves the receiver
   URL automatically.
4. Tap `Open Broadcast List`.
5. Select `ReplayMirrorBroadcast`.
6. The mirrorPhone preview should show the iPhone feed.

For OBS, click `Copy OBS` and add the copied URL as a Browser Source:

```text
http://127.0.0.1:8787/receiver
```

`Stats` opens the same receiver with `?stats=1`, so you can check measured
render/decode FPS without putting the overlay in OBS.

## iOS App

iOS prototype sources live in `ios/ReplayMirror`. The app contains:

- `ReplayMirror`: Host app with LAN receiver discovery.
- `ReplayMirrorBroadcast`: Broadcast Upload Extension.
- Shared App Group settings for the sender URL.

The iOS app scans the current IPv4 /24 LAN for `/health` on port `8787`. It
prioritizes common gateway/host addresses and nearby addresses, then scans the
rest in small batches. If auto-detection fails, use `Copy Manual iPhone URL` in
mirrorPhone and paste it into the iOS app's manual fallback field.

## Validate

```bash
npm test
npm run check
```

## Current Limits

- One active WebRTC sender is expected.
- No iPhone control input.
- No audio capture.
- ReplayKit/WebRTC requests 720x1280 at 60 fps with higher video bitrate, but
  the actual result still depends on ReplayKit, the iPhone encoder, LAN quality,
  Chromium/WebRTC decode, and OBS Browser Source settings.
- The LAN signaling server has no authentication. Use it only on a trusted
  local network.

## Troubleshooting

- If ReplayMirror does not find the receiver, confirm mirrorPhone is running
  and Windows Firewall allowed private network access.
- From iPhone Safari, open `http://<windows-lan-ip>:8787/health`. If it does
  not load, the iPhone is on another network, VPN is interfering, or the router
  blocks client-to-client traffic.
- If Safari can open `/health` but ReplayMirror cannot, check iOS Settings for
  ReplayMirror local network permission or reinstall ReplayMirror to trigger the
  permission prompt again.
- If the preview stays blank, confirm `RTC Peers` shows at least
  `1 sender / 1 receiver`. The main preview connects as a receiver
  automatically after `Start`.
- If `ReplayMirrorBroadcast` does not appear in the iPhone Broadcast list,
  reinstall the latest ReplayMirror build. The extension must declare
  `RPBroadcastProcessModeSampleBuffer` and include its `WebRTC.framework`
  dependency inside the appex bundle.
