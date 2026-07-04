# mirrorPhone

Free, high-quality iPhone screen mirroring receiver for 64-bit Windows —
a LonelyScreen replacement without the license fee.

## AirPlay mode (recommended, no iPhone app)

mirrorPhone can receive native **AirPlay Screen Mirroring**, so the iPhone
needs no extra app and the video is H.264 high quality. The UI is a single
start button plus instructions:

1. Click `スタート` (the first click auto-downloads the free engine,
   about 110 MB).
2. On the iPhone: Control Center > Screen Mirroring > pick the receiver.
3. The mirror opens in its own video window at up to 1080p/60fps.

The same button also starts the ReplayKit LAN receiver in the background, so
the OBS Browser Source at `http://127.0.0.1:8787/receiver` keeps working.

The engine is the open-source GPLv3 [UxPlay](https://github.com/FDH2/UxPlay)
via the prebuilt [uxplay-windows](https://github.com/leapbtw/uxplay-windows)
bundle (uxplay-windows.exe + GStreamer + bundled mDNSResponder, so Apple
Bonjour does not need to be installed separately). It is downloaded into
`vendor/uxplay/` at setup time, runs as a separate process, and is not part
of this repository. You can reinstall it any time with:

```bash
npm run setup:airplay
```

## ReplayKit LAN mode (OBS Browser Source)

The original LonelyScreen-inspired receiver flow (no AirPlay internals) is
still available for OBS capture through ReplayKit + WebRTC:

1. Windows starts a named receiver profile.
2. `/health` exposes that receiver name, LAN/WebRTC transport, and endpoints.
3. ReplayMirror on iPhone scans the local LAN for that profile.
4. The Broadcast Upload Extension sends ReplayKit frames to the saved WebRTC
   sender endpoint.
5. mirrorPhone shows the feed in the main black receiver stage and serves a
   clean OBS Browser Source page.

## What Works

- Start and stop a named LAN receiver from Electron.
- Show a LonelyScreen-style waiting screen with the receiver name and state.
- Expose a receiver profile through `/health` for iPhone auto-discovery.
- Show the iPhone feed in the main mirrorPhone preview automatically.
- Serve a clean receiver page for OBS Browser Source.
- Copy the OBS receiver URL and the manual iPhone sender URL.
- Show LAN sender URL candidates and peer counts for troubleshooting.
- iOS ReplayMirror auto-detects `http://<windows-lan-ip>:8787/health` and saves
  `ws://<windows-lan-ip>:8787/ws/sender`.

## Requirements

- Windows 10 or 11 on a 64-bit PC.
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
2. Set the receiver name if needed.
3. Click `Start Receiver`.
4. Open ReplayMirror on the iPhone. It searches the LAN for the named receiver
   profile and saves the sender URL automatically.
5. Tap `Open Broadcast List`.
6. Select `ReplayMirrorBroadcast`.
7. The mirrorPhone preview should show the iPhone feed.

For OBS, click `Copy OBS` and add the copied URL as a Browser Source:

```text
http://127.0.0.1:8787/receiver
```

`Stats` opens the same receiver with `?stats=1`, so you can check measured
render/decode FPS without putting the overlay in OBS.

## Receiver Profile

The local receiver service answers `/health` with a JSON profile. This is the
discovery contract that replaces manual IP guessing:

```json
{
  "receiverName": "mirrorPhone",
  "receiverProfile": {
    "kind": "mirrorphone-replaykit",
    "transport": "lan-webrtc",
    "status": "waiting",
    "capabilities": {
      "video": true,
      "audio": false,
      "remoteControl": false,
      "obsBrowserSource": true,
      "replayKitBroadcast": true
    }
  }
}
```

This is intentionally not an AirPlay receiver implementation. AirPlay protocol
compatibility, DRM, audio, and iPhone control input are outside the current
scope.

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
- If the preview stays blank, confirm `Peers` shows at least
  `1 sender / 1 receiver`. The main preview connects as a receiver
  automatically after `Start Receiver`.
- If `ReplayMirrorBroadcast` does not appear in the iPhone Broadcast list,
  reinstall the latest ReplayMirror build. The extension must declare
  `RPBroadcastProcessModeSampleBuffer` and include its `WebRTC.framework`
  dependency inside the appex bundle.
