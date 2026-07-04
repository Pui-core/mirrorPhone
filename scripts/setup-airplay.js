// Downloads the prebuilt UxPlay Windows bundle (uxplay.exe + GStreamer runtime)
// into vendor/uxplay so mirrorPhone can receive native AirPlay screen mirroring.
// The bundle is GPLv3 open source and is run as a separate process; it is not
// committed to this repository.
const fs = require("node:fs");
const https = require("node:https");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { DEFAULT_VENDOR_DIR, findUxPlayExecutable } = require("../src/main/airplay");

const BUNDLE_URL =
  "https://github.com/leapbtw/uxplay-windows/releases/download/2.0.0.1736/uxplay-windows.zip";
const MAX_REDIRECTS = 5;
const PROGRESS_STEP_BYTES = 20 * 1024 * 1024;

function download(url, destination, redirectsLeft = MAX_REDIRECTS) {
  return new Promise((resolve, reject) => {
    https
      .get(url, (response) => {
        if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
          response.resume();

          if (!response.headers.location || redirectsLeft <= 0) {
            reject(new Error(`Too many redirects while downloading ${url}`));
            return;
          }

          resolve(download(new URL(response.headers.location, url).toString(), destination, redirectsLeft - 1));
          return;
        }

        if (response.statusCode !== 200) {
          response.resume();
          reject(new Error(`Download failed with HTTP ${response.statusCode}: ${url}`));
          return;
        }

        const total = Number.parseInt(response.headers["content-length"] || "0", 10);
        const file = fs.createWriteStream(destination);
        let received = 0;
        let nextProgress = PROGRESS_STEP_BYTES;

        response.on("data", (chunk) => {
          received += chunk.length;

          if (received >= nextProgress) {
            nextProgress += PROGRESS_STEP_BYTES;
            const percent = total ? ` (${Math.round((received / total) * 100)}%)` : "";
            console.log(`Downloaded ${Math.round(received / 1024 / 1024)} MB${percent}`);
          }
        });

        response.pipe(file);
        file.on("finish", () => file.close(() => resolve(destination)));
        file.on("error", reject);
        response.on("error", reject);
      })
      .on("error", reject);
  });
}

function extractZip(zipPath, targetDir) {
  if (process.platform === "win32") {
    const result = spawnSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        `Expand-Archive -LiteralPath '${zipPath}' -DestinationPath '${targetDir}' -Force`,
      ],
      { stdio: "inherit", windowsHide: true }
    );

    if (result.status !== 0) {
      throw new Error("Expand-Archive failed. Extract the zip manually into vendor/uxplay.");
    }

    return;
  }

  const result = spawnSync("unzip", ["-oq", zipPath, "-d", targetDir], { stdio: "inherit" });

  if (result.status !== 0) {
    throw new Error("unzip failed. Install unzip or extract the archive manually into vendor/uxplay.");
  }
}

async function main() {
  const force = process.argv.includes("--force");
  const vendorDir = DEFAULT_VENDOR_DIR;
  const existing = findUxPlayExecutable(vendorDir);

  if (existing && !force) {
    console.log(`AirPlay engine already installed: ${existing}`);
    return;
  }

  fs.mkdirSync(vendorDir, { recursive: true });
  const zipPath = path.join(vendorDir, "uxplay-windows.zip");

  console.log(`Downloading UxPlay bundle (about 110 MB): ${BUNDLE_URL}`);
  await download(BUNDLE_URL, zipPath);
  console.log("Extracting bundle...");
  extractZip(zipPath, vendorDir);
  fs.rmSync(zipPath, { force: true });

  const executablePath = findUxPlayExecutable(vendorDir);

  if (!executablePath) {
    throw new Error("uxplay.exe was not found after extraction. Check vendor/uxplay manually.");
  }

  console.log(`AirPlay engine installed: ${executablePath}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
