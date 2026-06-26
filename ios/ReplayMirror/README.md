# ReplayMirror iOS Prototype

This is the iPhone-side prototype for the ReplayKit + WebRTC LAN mirroring
path.

ReplayKit provides screen `CMSampleBuffer` frames. The Broadcast Upload
Extension sends them as a WebRTC video track to the Windows mirrorPhone
receiver.

## Windows Receiver

1. Start mirrorPhone on Windows.
2. In `LAN Receiver`, click `Start`.
3. Use `Copy OBS` for OBS Browser Source when needed:

```text
http://127.0.0.1:8787/receiver
```

The iOS host app normally discovers the sender URL automatically by scanning
the current LAN for:

```text
http://<windows-lan-ip>:8787/health
```

When it finds the receiver, it saves:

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
2. Start the LAN receiver in mirrorPhone on Windows.
3. Open ReplayMirror. It searches the LAN and saves the receiver URL.
4. Tap `Open Broadcast List`.
5. Select `ReplayMirrorBroadcast` from the iOS broadcast picker.
6. Use the main mirrorPhone preview or OBS Browser Source to view the stream.

If discovery fails, use `Copy Manual iPhone URL` in mirrorPhone, paste it into
the Manual fallback field, and tap `Save Manual URL`.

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

## References

- Apple ReplayKit: https://developer.apple.com/documentation/replaykit
- `RPBroadcastSampleHandler`: https://developer.apple.com/documentation/replaykit/rpbroadcastsamplehandler
- WebRTC Swift package distribution: https://github.com/stasel/WebRTC
