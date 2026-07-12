const fs = require("node:fs");
const path = require("node:path");
const { buildStreamArgs, buildTunnelStartArgs, normalizePort } = require("../src/main/go-ios");
const {
  createReceiverProfile,
  createSignalUrls,
  normalizeReceiverName,
  normalizeSignalPort,
} = require("../src/main/webrtc-signaling");

const root = path.resolve(__dirname, "..");
const requiredFiles = [
  "src/main/main.js",
  "src/main/airplay.js",
  "scripts/setup-airplay.js",
  "test/airplay.test.js",
  "src/main/go-ios.js",
  "src/preload/preload.js",
  "src/main/webrtc-signaling.js",
  "src/renderer/index.html",
  "src/renderer/obs.css",
  "src/renderer/obs.html",
  "src/renderer/obs.js",
  "src/renderer/renderer.js",
  "src/renderer/styles.css",
  "src/webrtc/receiver.css",
  "src/webrtc/receiver.html",
  "src/webrtc/receiver.js",
  "ios/ReplayMirror/README.md",
  "ios/ReplayMirror/project.yml",
  "ios/ReplayMirror/HostApp/ContentView.swift",
  "ios/ReplayMirror/HostApp/LanReceiverDiscovery.swift",
  "ios/ReplayMirror/BroadcastExtension/Info.plist",
  "ios/ReplayMirror/BroadcastExtension/BroadcastWebRTCClient.swift",
  "ios/ReplayMirror/BroadcastExtension/SampleHandler.swift",
  "ios/ReplayMirror/Shared/MirrorSettings.swift",
  "scripts/install-go-ios.ps1",
  "start-mirrorPhone.bat",
  "start-mirrorPhone.ps1",
];

const gitignore = fs.readFileSync(path.join(root, ".gitignore"), "utf8");

for (const file of requiredFiles) {
  const fullPath = path.join(root, file);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Missing required file: ${file}`);
  }
}

const port = normalizePort("3344");
const args = buildStreamArgs(port);

if (port !== 3344) {
  throw new Error("Port normalization failed");
}

if (args.join(" ") !== "screenshot --stream --port=3344") {
  throw new Error(`Unexpected go-ios args: ${args.join(" ")}`);
}

const tunnelArgs = buildTunnelStartArgs("C:/pair-records");
if (tunnelArgs.join(" ") !== "tunnel start --userspace --pair-record-path=C:/pair-records") {
  throw new Error(`Unexpected go-ios tunnel args: ${tunnelArgs.join(" ")}`);
}

const batchLauncher = fs.readFileSync(path.join(root, "start-mirrorPhone.bat"), "utf8");
const powershellLauncher = fs.readFileSync(path.join(root, "start-mirrorPhone.ps1"), "utf8");
const goIosJs = fs.readFileSync(path.join(root, "src/main/go-ios.js"), "utf8");
const mainJs = fs.readFileSync(path.join(root, "src/main/main.js"), "utf8");
const preloadJs = fs.readFileSync(path.join(root, "src/preload/preload.js"), "utf8");
const rendererHtml = fs.readFileSync(path.join(root, "src/renderer/index.html"), "utf8");
const rendererJs = fs.readFileSync(path.join(root, "src/renderer/renderer.js"), "utf8");
const rendererCss = fs.readFileSync(path.join(root, "src/renderer/styles.css"), "utf8");
const obsHtml = fs.readFileSync(path.join(root, "src/renderer/obs.html"), "utf8");
const obsJs = fs.readFileSync(path.join(root, "src/renderer/obs.js"), "utf8");
const receiverHtml = fs.readFileSync(path.join(root, "src/webrtc/receiver.html"), "utf8");
const receiverJs = fs.readFileSync(path.join(root, "src/webrtc/receiver.js"), "utf8");
const iosBroadcastInfoPlist = fs.readFileSync(
  path.join(root, "ios/ReplayMirror/BroadcastExtension/Info.plist"),
  "utf8"
);
const iosProject = fs.readFileSync(path.join(root, "ios/ReplayMirror/project.yml"), "utf8");
const iosHostApp = fs.readFileSync(path.join(root, "ios/ReplayMirror/HostApp/ContentView.swift"), "utf8");
const iosLanDiscovery = fs.readFileSync(
  path.join(root, "ios/ReplayMirror/HostApp/LanReceiverDiscovery.swift"),
  "utf8"
);
const iosHostAppInfoPlist = fs.readFileSync(path.join(root, "ios/ReplayMirror/HostApp/Info.plist"), "utf8");
const iosBroadcastClient = fs.readFileSync(
  path.join(root, "ios/ReplayMirror/BroadcastExtension/BroadcastWebRTCClient.swift"),
  "utf8"
);
const iosSampleHandler = fs.readFileSync(
  path.join(root, "ios/ReplayMirror/BroadcastExtension/SampleHandler.swift"),
  "utf8"
);

if (!batchLauncher.includes("node \"%ELECTRON_INSTALL_JS%\"")) {
  throw new Error("Batch launcher must call Electron install.js directly");
}

if (!powershellLauncher.includes("node $ElectronInstallScript")) {
  throw new Error("PowerShell launcher must call Electron install.js directly");
}

if (
  batchLauncher.includes("install-go-ios") ||
  batchLauncher.includes("MIRRORPHONE_IOS_COMMAND") ||
  powershellLauncher.includes("install-go-ios") ||
  powershellLauncher.includes("MIRRORPHONE_IOS_COMMAND")
) {
  throw new Error("LAN-only launchers must not install or require go-ios");
}

if (!mainJs.includes("normalizeCommand(options.command)") || !goIosJs.includes("findBundledGoIosCommand")) {
  throw new Error("App must auto-detect bundled go-ios before falling back to PATH");
}

if (!gitignore.includes("selfIdentity.plist")) {
  throw new Error("Pairing identity file must be gitignored");
}

if (
  rendererJs.includes("Date.now()") ||
  rendererJs.includes("setStreamSource") ||
  rendererHtml.includes("streamImage")
) {
  throw new Error("Renderer must not keep in-app preview code in the one-button UI");
}

if (!mainJs.includes("streamReady = true")) {
  throw new Error("Main process must still track go-ios stream readiness");
}

if (!preloadJs.includes("listDevices") || !mainJs.includes("mirror:list-devices")) {
  throw new Error("Device list IPC must remain available for backend diagnostics");
}

if (rendererHtml.includes("deviceSelect") || rendererJs.includes("selectedUdid")) {
  throw new Error("Renderer must not expose USB device controls in the one-button UI");
}

if (!goIosJs.includes("parseUsbIpdList") || !mainJs.includes("usbipd.exe")) {
  throw new Error("App must diagnose iPhones captured by usbipd");
}

if (!mainJs.includes("disable-frame-rate-limit") || !mainJs.includes("backgroundThrottling: false")) {
  throw new Error("Electron rendering throttling must be disabled for smoother capture");
}

if (mainJs.includes("app.disableHardwareAcceleration()")) {
  throw new Error("Electron must keep hardware acceleration available for WebRTC 60fps preview");
}

if (
  !mainJs.includes("mirror:open-obs-window") ||
  !preloadJs.includes("openObsWindow") ||
  !obsHtml.includes("mirrorPhone OBS Capture") ||
  !obsJs.includes("obsStream")
) {
  throw new Error("OBS capture window support must remain wired outside the main GUI");
}

if (
  !mainJs.includes("mirror:copy-stream-url") ||
  !preloadJs.includes("copyStreamUrl")
) {
  throw new Error("Stream URL copy support must remain available outside the main GUI");
}

if (
  rendererHtml.includes("obsButton") ||
  rendererHtml.includes("copyUrlButton") ||
  rendererHtml.includes("previewEnabledInput")
) {
  throw new Error("Renderer must not expose OBS, URL copy, or preview controls in the one-button UI");
}

if (
  rendererHtml.includes("Receiver name") ||
  rendererHtml.includes("No iPhone broadcast connected.") ||
  rendererHtml.includes("USB iPhone Mirroring MVP") ||
  rendererHtml.includes("go-ios command")
) {
  throw new Error("Renderer should not present receiver setup or old USB controls");
}

if (rendererJs.includes("refreshDevices({ silent: true })")) {
  throw new Error("LAN-only UI should not probe USB devices on startup");
}

const signalUrls = createSignalUrls(normalizeSignalPort("8787"), ["100.117.96.28", "172.27.208.1", "192.168.1.10"]);
if (
  signalUrls.receiverUrl !== "http://127.0.0.1:8787/receiver" ||
  signalUrls.senderUrls[0] !== "ws://192.168.1.10:8787/ws/sender"
) {
  throw new Error("WebRTC signaling URLs must be stable for OBS and iPhone setup");
}

const receiverProfile = createReceiverProfile({
  receiverName: normalizeReceiverName(" Studio Mirror "),
  port: 8787,
  running: true,
  clients: { senders: 0, receivers: 1 },
  urls: signalUrls,
});

if (
  receiverProfile.name !== "Studio Mirror" ||
  receiverProfile.kind !== "mirrorphone-replaykit" ||
  receiverProfile.transport !== "lan-webrtc" ||
  receiverProfile.status !== "waiting" ||
  receiverProfile.endpoints.sender !== "ws://192.168.1.10:8787/ws/sender"
) {
  throw new Error("Receiver profile must expose the named LAN/WebRTC receiver contract");
}

if (rendererHtml.includes("webRtcSenderCandidates") || rendererJs.includes("senderCandidates")) {
  throw new Error("Renderer must not show LAN URL diagnostics in the one-button UI");
}

if (
  rendererHtml.includes("receiverNameInput") ||
  rendererHtml.includes("stageReceiverName") ||
  rendererHtml.includes("receiver-stage") ||
  rendererJs.includes("receiverName: receiverName") ||
  rendererJs.includes("stageStatus") ||
  rendererCss.includes("monitor-icon")
) {
  throw new Error("Renderer must not expose the old receiver waiting screen");
}

if (
  !mainJs.includes("mirror:start-webrtc") ||
  !mainJs.includes("WebRtcSignalingServer") ||
  !mainJs.includes("normalizeReceiverName") ||
  !preloadJs.includes("startWebRtc") ||
  !mainJs.includes("senderCandidates")
) {
  throw new Error("WebRTC signaling backend must remain wired through main and preload");
}

if (
  rendererHtml.includes("startWebRtcButton") ||
  rendererHtml.includes("webRtcPreview") ||
  rendererJs.includes("setWebRtcPreviewSource")
) {
  throw new Error("Renderer must not expose WebRTC controls or preview in the one-button UI");
}

const airplayJs = fs.readFileSync(path.join(root, "src/main/airplay.js"), "utf8");
const airplaySetupJs = fs.readFileSync(path.join(root, "scripts/setup-airplay.js"), "utf8");

if (
  !airplayJs.includes("buildUxPlayArgs") ||
  !airplayJs.includes("UxPlayManager") ||
  !airplayJs.includes("Bonjour") ||
  !airplaySetupJs.includes("uxplay-windows.zip") ||
  !mainJs.includes("mirror:start-airplay") ||
  !mainJs.includes("ELECTRON_RUN_AS_NODE") ||
  !preloadJs.includes("startAirPlay")
) {
  throw new Error("AirPlay receiver backend must remain wired through airplay.js, setup script, main, and preload");
}

if (rendererHtml.includes("startAirPlayButton") || rendererJs.includes("startAirPlay(")) {
  throw new Error("Renderer must not expose separate AirPlay controls in the one-button UI");
}

if (
  !mainJs.includes("mirror:start-all") ||
  !mainJs.includes("startAllReceivers") ||
  !preloadJs.includes("startAll") ||
  !rendererHtml.includes("mirrorToggleButton") ||
  !rendererJs.includes("startAll") ||
  !rendererJs.includes("stopAll") ||
  !rendererCss.includes("main-toggle")
) {
  throw new Error("Simplified UI must expose one start/stop button");
}

const forbiddenGuiFragments = [
  "diagnosticsLog",
  "webRtcPreview",
  "streamImage",
  "receiver-stage",
  "instructions",
  "statusPill",
  "deviceSelect",
  "obsButton",
  "copyUrlButton",
  "startAirPlayButton",
  "startWebRtcButton",
  "previewEnabledInput",
  "画面ミラーリング",
  "使い方",
  "Diagnostics",
  "Receiver name",
];

for (const fragment of forbiddenGuiFragments) {
  if (rendererHtml.includes(fragment)) {
    throw new Error(`Renderer must not include extra GUI fragment: ${fragment}`);
  }
}

if ((rendererHtml.match(/<button/g) || []).length !== 1) {
  throw new Error("Renderer must contain exactly one visible button");
}

if (
  !mainJs.includes("requestSingleInstanceLock") ||
  !mainJs.includes("second-instance") ||
  !mainJs.includes("createPortInUseMessage")
) {
  throw new Error("Main process must block duplicate instances and explain port conflicts");
}

if (
  !receiverHtml.includes("remoteVideo") ||
  !receiverJs.includes("RTCPeerConnection") ||
  !receiverJs.includes("/ws/receiver") ||
  !receiverJs.includes("messageQueue") ||
  !receiverJs.includes("pendingRemoteCandidates")
) {
  throw new Error("WebRTC receiver page must create a browser RTCPeerConnection");
}

if (
  !iosSampleHandler.includes("RPBroadcastSampleHandler") ||
  !iosBroadcastClient.includes("RTCPeerConnectionFactory") ||
  !iosBroadcastClient.includes("CMSampleBufferGetImageBuffer") ||
  !iosBroadcastClient.includes("RTCVideoFrame") ||
  !iosBroadcastClient.includes("URLSessionWebSocketDelegate") ||
  !iosBroadcastClient.includes("createOfferIfNeeded") ||
  !iosBroadcastClient.includes("pendingRemoteCandidates")
) {
  throw new Error("iOS ReplayKit prototype must feed CMSampleBuffer video into WebRTC");
}

if (
  !iosBroadcastInfoPlist.includes("com.apple.broadcast-services-upload") ||
  !iosBroadcastInfoPlist.includes("NSExtensionAttributes") ||
  !iosBroadcastInfoPlist.includes("RPBroadcastProcessModeSampleBuffer")
) {
  throw new Error("ReplayMirrorBroadcast must declare RPBroadcastProcessModeSampleBuffer to appear in iOS Broadcast");
}

if (!iosHostApp.includes("picker.preferredExtension = nil") || !iosHostApp.includes("Open Broadcast List")) {
  throw new Error("Host app must open the unfiltered iOS broadcast picker");
}

if (
  !iosHostApp.includes("Find Receiver on LAN") ||
  !iosHostApp.includes("LanReceiverDiscovery.discover") ||
  !iosHostApp.includes("Save Manual URL") ||
  !iosLanDiscovery.includes("getifaddrs") ||
  !iosLanDiscovery.includes("/health") ||
  !iosLanDiscovery.includes("ReceiverHealth") ||
  !iosLanDiscovery.includes("receiverProfile") ||
  !iosHostApp.includes("Receiver found: \\(receiver.name)") ||
  !iosLanDiscovery.includes("ws://\\(host):\\(LanReceiverDiscovery.port)/ws/sender")
) {
  throw new Error("Host app must auto-detect named LAN receiver candidates and keep a manual fallback");
}

for (const [name, plist] of [
  ["ReplayMirror", iosHostAppInfoPlist],
  ["ReplayMirrorBroadcast", iosBroadcastInfoPlist],
]) {
  if (
    !plist.includes("NSAppTransportSecurity") ||
    !plist.includes("NSAllowsArbitraryLoads") ||
    !plist.includes("NSAllowsLocalNetworking") ||
    !plist.includes("NSLocalNetworkUsageDescription")
  ) {
    throw new Error(`${name} must allow local ws/http signaling for ReplayKit WebRTC`);
  }
}

if (
  !iosProject.includes("Embed WebRTC framework") ||
  !iosProject.includes("LD_RUNPATH_SEARCH_PATHS") ||
  !iosProject.includes("WebRTC.xcframework/ios-arm64/WebRTC.framework") ||
  !iosProject.includes("FRAMEWORKS_FOLDER_PATH")
) {
  throw new Error("ReplayMirrorBroadcast must embed WebRTC.framework into the appex bundle");
}

console.log("mirrorPhone smoke check passed");
