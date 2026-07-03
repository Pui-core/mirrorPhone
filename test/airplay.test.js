const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const {
  DEFAULT_AIRPLAY_FPS,
  buildUxPlayArgs,
  checkBonjourService,
  findUxPlayExecutable,
  getTrayEngineArgumentsPath,
  getUxPlayEngineKind,
  normalizeAirPlayFps,
  normalizeAirPlayResolution,
  parseBonjourServiceQuery,
  parseUxPlayLog,
  writeTrayEngineArguments,
} = require("../src/main/airplay");

test("builds high quality UxPlay arguments by default", () => {
  const args = buildUxPlayArgs({ name: " Studio Mirror " });
  assert.deepEqual(args, ["-n", "Studio Mirror", "-nh", "-s", "1920x1080", "-fps", "60"]);
});

test("normalizes AirPlay resolution and fps options", () => {
  assert.deepEqual(normalizeAirPlayResolution("1280x720"), { width: 1280, height: 720 });
  assert.deepEqual(normalizeAirPlayResolution("garbage"), { width: 1920, height: 1080 });
  assert.equal(normalizeAirPlayFps("30"), 30);
  assert.equal(normalizeAirPlayFps("500"), DEFAULT_AIRPLAY_FPS);
  assert.equal(normalizeAirPlayFps(""), DEFAULT_AIRPLAY_FPS);

  const args = buildUxPlayArgs({ name: "mirrorPhone", resolution: "1280x720", fps: 30 });
  assert.deepEqual(args, ["-n", "mirrorPhone", "-nh", "-s", "1280x720", "-fps", "30"]);
});

test("parses UxPlay log lines into receiver events", () => {
  assert.equal(parseUxPlayLog("Initialized server socket(s)").event, "ready");
  assert.equal(parseUxPlayLog("Accepted IPv4 client on socket 21").event, "connecting");
  assert.equal(parseUxPlayLog("raop_rtp_mirror starting mirroring").event, "mirroring");
  assert.equal(parseUxPlayLog("Connection closed for socket 21").event, "disconnected");
  assert.equal(parseUxPlayLog("ERROR: Failed to start DNSSD").event, "bonjour-missing");
  assert.equal(parseUxPlayLog("fatal: something failed to initialize").event, "error");
  assert.equal(parseUxPlayLog("plain progress line"), null);
  assert.equal(parseUxPlayLog(""), null);
});

test("parses Bonjour service state from sc query output", () => {
  const running = "SERVICE_NAME: Bonjour Service\n        STATE              : 4  RUNNING";
  assert.deepEqual(parseBonjourServiceQuery(running), { installed: true, running: true });

  const stopped = "SERVICE_NAME: Bonjour Service\n        STATE              : 1  STOPPED";
  assert.deepEqual(parseBonjourServiceQuery(stopped), { installed: true, running: false });

  const missing = "[SC] EnumQueryServicesStatus:OpenService FAILED 1060:";
  assert.deepEqual(parseBonjourServiceQuery(missing), { installed: false, running: false });
});

test("skips the Bonjour check outside Windows", () => {
  const result = checkBonjourService({ platform: "linux" });
  assert.equal(result.installed, true);
  assert.equal(result.skipped, true);
});

test("finds the uxplay executable inside the vendor bundle", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "uxplay-test-"));

  try {
    assert.equal(findUxPlayExecutable(path.join(root, "missing")), "");

    const binDir = path.join(root, "bundle", "bin");
    fs.mkdirSync(binDir, { recursive: true });
    const trayPath = path.join(root, "uxplay-windows.exe");
    fs.writeFileSync(trayPath, "");

    assert.equal(findUxPlayExecutable(root), trayPath);

    const cliPath = path.join(binDir, "uxplay.exe");
    fs.writeFileSync(cliPath, "");

    assert.equal(findUxPlayExecutable(root), cliPath, "prefers the classic CLI over the tray engine");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("classifies engine kind from the executable name", () => {
  assert.equal(getUxPlayEngineKind("C:\\vendor\\uxplay\\uxplay-windows.exe".replace(/\\/g, path.sep)), "tray");
  assert.equal(getUxPlayEngineKind(path.join("vendor", "uxplay.exe")), "cli");
  assert.equal(getUxPlayEngineKind(""), "");
});

test("writes the tray engine arguments file under AppData", () => {
  const appDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "uxplay-appdata-"));

  try {
    const args = ["-n", "mirrorPhone", "-nh", "-s", "1920x1080", "-fps", "60"];
    const argumentsPath = writeTrayEngineArguments(args, { appDataDir });

    assert.equal(argumentsPath, path.join(appDataDir, "leapbtw", "uxplay-windows", "arguments.txt"));
    assert.equal(fs.readFileSync(argumentsPath, "utf8"), "-n mirrorPhone -nh -s 1920x1080 -fps 60");
    assert.equal(getTrayEngineArgumentsPath({ appDataDir: "" }), "");
  } finally {
    fs.rmSync(appDataDir, { recursive: true, force: true });
  }
});
