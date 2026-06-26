# ReplayMirror iOS Prototype

This is the iPhone-side prototype for the ReplayKit + WebRTC path.

The goal is to stop using `go-ios screenshot --stream` as a JPEG screenshot
loop. ReplayKit provides screen `CMSampleBuffer` frames, and WebRTC sends them
as a real video track to the Windows receiver.

## Windows Receiver

1. Start mirrorPhone on Windows.
2. In `ReplayKit WebRTC`, click `Start RTC`.
3. Use `Copy OBS` for OBS Browser Source:

```text
http://127.0.0.1:8787/receiver
```

4. Use `Copy iPhone` for the iPhone app/extension setting:

```text
ws://<windows-lan-ip>:8787/ws/sender
```

## Xcode Setup

Create an iOS app with a Broadcast Upload Extension, or use `project.yml` with
XcodeGen if available.

Required package:

```text
https://github.com/stasel/WebRTC.git
```

Add the WebRTC product to the Broadcast Upload Extension target.

Required targets:

- `ReplayMirror`: iOS host app.
- `ReplayMirrorBroadcast`: Broadcast Upload Extension.

Required App Group entitlement on both targets:

```text
group.com.pui-core.mirrorphone
```

Use these source folders:

```text
HostApp/              -> ReplayMirror app target
BroadcastExtension/   -> ReplayMirrorBroadcast extension target
Shared/               -> both targets
```

## Run

1. Build and install the host app to the iPhone.
2. Open the app and paste the `ws://.../ws/sender` URL shown by mirrorPhone.
3. Tap `Test Receiver` and confirm the Windows receiver is reachable.
4. Tap `Open Broadcast List`.
5. Select `ReplayMirrorBroadcast` from the iOS broadcast picker.
6. Open `http://127.0.0.1:8787/receiver` in OBS Browser Source or click
   `RTC View` in mirrorPhone.

## Notes

- The Broadcast Upload Extension should keep memory low. The prototype asks
  WebRTC to adapt to 720x1280 at 60 fps and sets a higher sender bitrate.
- `ReplayMirrorBroadcast` must include
  `NSExtension.NSExtensionAttributes.RPBroadcastProcessMode =
  RPBroadcastProcessModeSampleBuffer`; otherwise iOS may not show it in the
  Broadcast picker.
- The extension bundle must include the dynamic `WebRTC.framework` dependency.
  An appex with an unresolved framework can build successfully but fail to
  register as an available broadcast target on the device.
- The host app and Broadcast Upload Extension both allow local `ws://` and
  `http://` receiver access through App Transport Security settings. The
  prototype is intended for trusted LAN testing only.
- The WebRTC signaling server is LAN-only and has no authentication. Use it on
  a trusted local network.
- USB-only transport is not implemented in this prototype. First validate the
  video path over LAN, then test USB tethering or usbmux transport separately.

## References

- Apple ReplayKit: https://developer.apple.com/documentation/replaykit
- `RPBroadcastSampleHandler`: https://developer.apple.com/documentation/replaykit/rpbroadcastsamplehandler
- WebRTC Swift package distribution: https://github.com/stasel/WebRTC
