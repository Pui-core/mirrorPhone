const fs = require("node:fs");
const path = require("node:path");
const { buildStreamArgs, buildTunnelStartArgs, normalizePort } = require("../src/main/go-ios");

const root = path.resolve(__dirname, "..");
const requiredFiles = [
  "src/main/main.js",
  "src/main/go-ios.js",
  "src/preload/preload.js",
  "src/renderer/index.html",
  "src/renderer/obs.css",
  "src/renderer/obs.html",
  "src/renderer/obs.js",
  "src/renderer/renderer.js",
  "src/renderer/styles.css",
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
const goIosInstaller = fs.readFileSync(path.join(root, "scripts/install-go-ios.ps1"), "utf8");
const goIosJs = fs.readFileSync(path.join(root, "src/main/go-ios.js"), "utf8");
const mainJs = fs.readFileSync(path.join(root, "src/main/main.js"), "utf8");
const preloadJs = fs.readFileSync(path.join(root, "src/preload/preload.js"), "utf8");
const rendererHtml = fs.readFileSync(path.join(root, "src/renderer/index.html"), "utf8");
const rendererJs = fs.readFileSync(path.join(root, "src/renderer/renderer.js"), "utf8");
const obsHtml = fs.readFileSync(path.join(root, "src/renderer/obs.html"), "utf8");
const obsJs = fs.readFileSync(path.join(root, "src/renderer/obs.js"), "utf8");

if (!batchLauncher.includes("node \"%ELECTRON_INSTALL_JS%\"")) {
  throw new Error("Batch launcher must call Electron install.js directly");
}

if (!powershellLauncher.includes("node $ElectronInstallScript")) {
  throw new Error("PowerShell launcher must call Electron install.js directly");
}

if (!batchLauncher.includes("MIRRORPHONE_IOS_COMMAND")) {
  throw new Error("Batch launcher must pass bundled go-ios path to the app");
}

if (!powershellLauncher.includes("MIRRORPHONE_IOS_COMMAND")) {
  throw new Error("PowerShell launcher must pass bundled go-ios path to the app");
}

if (!goIosInstaller.includes("go-ios-win.zip")) {
  throw new Error("go-ios installer must target the Windows go-ios archive");
}

if (!mainJs.includes("normalizeCommand(options.command)") || !goIosJs.includes("findBundledGoIosCommand")) {
  throw new Error("App must auto-detect bundled go-ios before falling back to PATH");
}

if (!gitignore.includes("selfIdentity.plist")) {
  throw new Error("Pairing identity file must be gitignored");
}

if (rendererJs.includes("Date.now()")) {
  throw new Error("Renderer must not refresh the MJPEG image URL on every state render");
}

if (!rendererJs.includes("currentStreamUrl") || !rendererJs.includes("setStreamSource(state.streamUrl)")) {
  throw new Error("Renderer must keep a stable MJPEG image source while streaming");
}

if (!mainJs.includes("streamReady = true") || !rendererJs.includes("state.streamReady")) {
  throw new Error("Preview must wait for go-ios to report that the MJPEG server is ready");
}

if (!preloadJs.includes("listDevices") || !mainJs.includes("mirror:list-devices")) {
  throw new Error("Device list IPC must be exposed to the renderer");
}

if (!rendererHtml.includes("deviceSelect") || !rendererJs.includes("selectedUdid")) {
  throw new Error("Renderer must expose selected iPhone device controls");
}

if (!goIosJs.includes("parseUsbIpdList") || !mainJs.includes("usbipd.exe")) {
  throw new Error("App must diagnose iPhones captured by usbipd");
}

if (
  !mainJs.includes("app.disableHardwareAcceleration()") ||
  !mainJs.includes("disable-frame-rate-limit") ||
  !mainJs.includes("backgroundThrottling: false")
) {
  throw new Error("Electron rendering throttling must be disabled for smoother capture");
}

if (
  !mainJs.includes("mirror:open-obs-window") ||
  !preloadJs.includes("openObsWindow") ||
  !rendererHtml.includes("obsButton") ||
  !obsHtml.includes("mirrorPhone OBS Capture") ||
  !obsJs.includes("obsStream")
) {
  throw new Error("OBS capture window support must be wired through main, preload, and renderer");
}

if (
  !mainJs.includes("mirror:copy-stream-url") ||
  !preloadJs.includes("copyStreamUrl") ||
  !rendererHtml.includes("copyUrlButton")
) {
  throw new Error("Renderer must expose stream URL copy support for OBS Browser Source");
}

if (!rendererHtml.includes("previewEnabledInput") || !rendererJs.includes("previewEnabledInput")) {
  throw new Error("Renderer must allow pausing the in-app preview while OBS captures");
}

console.log("mirrorPhone smoke check passed");
