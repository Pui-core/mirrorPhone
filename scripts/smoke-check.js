const fs = require("node:fs");
const path = require("node:path");
const { buildStreamArgs, buildTunnelStartArgs, normalizePort } = require("../src/main/go-ios");

const root = path.resolve(__dirname, "..");
const requiredFiles = [
  "src/main/main.js",
  "src/main/go-ios.js",
  "src/preload/preload.js",
  "src/renderer/index.html",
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

if (!gitignore.includes("selfIdentity.plist")) {
  throw new Error("Pairing identity file must be gitignored");
}

console.log("mirrorPhone smoke check passed");
