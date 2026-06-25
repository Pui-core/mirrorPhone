const fs = require("node:fs");
const path = require("node:path");
const { buildStreamArgs, normalizePort } = require("../src/main/go-ios");

const root = path.resolve(__dirname, "..");
const requiredFiles = [
  "src/main/main.js",
  "src/main/go-ios.js",
  "src/preload/preload.js",
  "src/renderer/index.html",
  "src/renderer/renderer.js",
  "src/renderer/styles.css",
];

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

console.log("mirrorPhone smoke check passed");

