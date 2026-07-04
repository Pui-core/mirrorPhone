const fs = require("node:fs");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const { normalizeReceiverName } = require("./webrtc-signaling");

const DEFAULT_AIRPLAY_FPS = 60;
const DEFAULT_AIRPLAY_WIDTH = 1920;
const DEFAULT_AIRPLAY_HEIGHT = 1080;
const DEFAULT_VENDOR_DIR = path.resolve(__dirname, "../../vendor/uxplay");
const UXPLAY_EXECUTABLE_NAMES = ["uxplay.exe", "uxplay", "uxplay-windows.exe"];
const MAX_SEARCH_DEPTH = 6;
const TRAY_ENGINE_NAME = "uxplay-windows.exe";

const BONJOUR_SERVICE_NAME = "Bonjour Service";
const BONJOUR_DOWNLOAD_HINT =
  "Install Apple Bonjour (bundled with iTunes, or Bonjour Print Services from apple.com) and retry.";

function normalizeAirPlayFps(value) {
  const fps = Number.parseInt(String(value ?? ""), 10);

  if (!Number.isInteger(fps) || fps < 10 || fps > 60) {
    return DEFAULT_AIRPLAY_FPS;
  }

  return fps;
}

function normalizeAirPlayResolution(value) {
  const match = /^(\d{3,4})x(\d{3,4})$/.exec(String(value ?? "").trim());

  if (!match) {
    return { width: DEFAULT_AIRPLAY_WIDTH, height: DEFAULT_AIRPLAY_HEIGHT };
  }

  return { width: Number.parseInt(match[1], 10), height: Number.parseInt(match[2], 10) };
}

function buildUxPlayArgs({ name, resolution, fps } = {}) {
  const receiverName = normalizeReceiverName(name);
  const { width, height } = normalizeAirPlayResolution(resolution);
  const framesPerSecond = normalizeAirPlayFps(fps);

  return ["-n", receiverName, "-nh", "-s", `${width}x${height}`, "-fps", String(framesPerSecond)];
}

function parseUxPlayLog(line) {
  const text = String(line || "").trim();

  if (!text) {
    return null;
  }

  if (/initialized server socket/i.test(text)) {
    return { event: "ready", detail: text };
  }

  if (/raop_rtp_mirror starting|begin streaming/i.test(text)) {
    return { event: "mirroring", detail: text };
  }

  if (/accepted ipv[46] client|connection request/i.test(text)) {
    return { event: "connecting", detail: text };
  }

  if (/connection closed|tearing down|client disconnected|reset: client/i.test(text)) {
    return { event: "disconnected", detail: text };
  }

  if (/no such name service|dnssd|bonjour/i.test(text) && /error|fail|not/i.test(text)) {
    return { event: "bonjour-missing", detail: text };
  }

  if (/error|fatal|failed to/i.test(text)) {
    return { event: "error", detail: text };
  }

  return null;
}

function parseBonjourServiceQuery(output) {
  const text = String(output || "");

  if (/1060|does not exist|指定されたサービスは/i.test(text)) {
    return { installed: false, running: false };
  }

  if (/STATE\s*:\s*\d+\s+RUNNING/i.test(text)) {
    return { installed: true, running: true };
  }

  if (/SERVICE_NAME|STATE/i.test(text)) {
    return { installed: true, running: false };
  }

  return { installed: false, running: false };
}

function checkBonjourService({ platform = process.platform, runner = spawnSync } = {}) {
  if (platform !== "win32") {
    return { installed: true, running: true, skipped: true };
  }

  const result = runner("sc", ["query", BONJOUR_SERVICE_NAME], { encoding: "utf8", windowsHide: true });
  const output = `${result.stdout || ""}\n${result.stderr || ""}`;
  return { ...parseBonjourServiceQuery(output), skipped: false };
}

function findUxPlayExecutable(rootDir = DEFAULT_VENDOR_DIR, { fsModule = fs } = {}) {
  if (!rootDir || !fsModule.existsSync(rootDir)) {
    return "";
  }

  const found = new Map();
  const queue = [{ dir: rootDir, depth: 0 }];

  while (queue.length) {
    const { dir, depth } = queue.shift();
    let entries;

    try {
      entries = fsModule.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      const lowerName = entry.name.toLowerCase();

      if (entry.isFile() && UXPLAY_EXECUTABLE_NAMES.includes(lowerName) && !found.has(lowerName)) {
        found.set(lowerName, fullPath);
      }

      if (entry.isDirectory() && depth < MAX_SEARCH_DEPTH) {
        queue.push({ dir: fullPath, depth: depth + 1 });
      }
    }
  }

  for (const name of UXPLAY_EXECUTABLE_NAMES) {
    if (found.has(name)) {
      return found.get(name);
    }
  }

  return "";
}

function getUxPlayEngineKind(executablePath) {
  if (!executablePath) {
    return "";
  }

  return path.basename(executablePath).toLowerCase() === TRAY_ENGINE_NAME ? "tray" : "cli";
}

function getTrayEngineArgumentsPath({ appDataDir = process.env.APPDATA || "" } = {}) {
  if (!appDataDir) {
    return "";
  }

  return path.join(appDataDir, "leapbtw", "uxplay-windows", "arguments.txt");
}

// The tray engine splits arguments.txt on single spaces, so the receiver name
// must not contain whitespace there.
function writeTrayEngineArguments(args, { appDataDir, fsModule = fs } = {}) {
  const argumentsPath = getTrayEngineArgumentsPath({ appDataDir });

  if (!argumentsPath) {
    return "";
  }

  fsModule.mkdirSync(path.dirname(argumentsPath), { recursive: true });
  fsModule.writeFileSync(argumentsPath, args.join(" "));
  return argumentsPath;
}

function createAirPlayStatus({
  installed = false,
  running = false,
  status = "stopped",
  name = normalizeReceiverName(""),
  executablePath = "",
  engineKind = "",
  bonjour = null,
  error = "",
} = {}) {
  return { installed, running, status, name, executablePath, engineKind, bonjour, error };
}

class UxPlayManager {
  constructor({ vendorDir = DEFAULT_VENDOR_DIR, onEvent = () => {} } = {}) {
    this.vendorDir = vendorDir;
    this.onEvent = onEvent;
    this.process = null;
    this.name = normalizeReceiverName("");
    this.statusValue = "stopped";
    this.executablePath = "";
    this.lastError = "";
  }

  emit(type, payload) {
    this.onEvent({ type, payload });
  }

  setStatus(status) {
    this.statusValue = status;
    this.emit("status", this.status());
  }

  status() {
    const executablePath = this.executablePath || findUxPlayExecutable(this.vendorDir);

    return createAirPlayStatus({
      installed: Boolean(executablePath),
      running: Boolean(this.process),
      status: this.process ? this.statusValue : "stopped",
      name: this.name,
      executablePath,
      engineKind: getUxPlayEngineKind(executablePath),
      error: this.lastError,
    });
  }

  async start(options = {}) {
    if (this.process) {
      return this.status();
    }

    const executablePath = findUxPlayExecutable(this.vendorDir);

    if (!executablePath) {
      const error = new Error(
        "AirPlay engine (UxPlay) is not installed yet. Click \"Install AirPlay engine\" first."
      );
      error.code = "UXPLAY_MISSING";
      throw error;
    }

    const engineKind = getUxPlayEngineKind(executablePath);

    if (engineKind === "cli") {
      // The tray engine bundles its own mDNSResponder; only the classic CLI
      // build depends on an installed Bonjour service.
      const bonjour = checkBonjourService();

      if (!bonjour.installed) {
        const error = new Error(`Bonjour service is not installed. ${BONJOUR_DOWNLOAD_HINT}`);
        error.code = "BONJOUR_MISSING";
        throw error;
      }
    }

    this.name = normalizeReceiverName(options.name);

    if (engineKind === "tray") {
      this.name = this.name.replace(/\s+/g, "-");
    }

    this.executablePath = executablePath;
    this.lastError = "";

    const args = buildUxPlayArgs({ name: this.name, resolution: options.resolution, fps: options.fps });
    const executableDir = path.dirname(executablePath);
    let spawnArgs = args;

    if (engineKind === "tray") {
      spawnArgs = [];

      try {
        const argumentsPath = writeTrayEngineArguments(args);

        if (argumentsPath) {
          this.emit("log", `AirPlay engine arguments written to ${argumentsPath}: ${args.join(" ")}`);
        }
      } catch (error) {
        this.emit("log", `Could not write engine arguments (using engine defaults): ${error.message}`);
      }
    }

    const child = spawn(executablePath, spawnArgs, {
      cwd: executableDir,
      env: { ...process.env, PATH: `${executableDir}${path.delimiter}${process.env.PATH || ""}` },
      windowsHide: false,
    });

    this.process = child;
    this.setStatus(engineKind === "tray" ? "waiting" : "starting");
    this.emit("log", `UxPlay starting: ${executablePath} ${spawnArgs.join(" ")}`);

    const handleChunk = (chunk) => {
      for (const line of String(chunk).split(/\r?\n/)) {
        const trimmed = line.trim();

        if (!trimmed) {
          continue;
        }

        this.emit("log", trimmed);
        const parsed = parseUxPlayLog(trimmed);

        if (!parsed) {
          continue;
        }

        if (parsed.event === "ready") {
          this.setStatus("waiting");
        } else if (parsed.event === "connecting") {
          this.setStatus("connecting");
        } else if (parsed.event === "mirroring") {
          this.setStatus("mirroring");
        } else if (parsed.event === "disconnected") {
          this.setStatus("waiting");
        } else if (parsed.event === "bonjour-missing") {
          this.lastError = `Bonjour problem detected. ${BONJOUR_DOWNLOAD_HINT}`;
          this.setStatus("error");
        } else if (parsed.event === "error") {
          this.lastError = parsed.detail;
          this.setStatus("error");
        }
      }
    };

    child.stdout?.on("data", handleChunk);
    child.stderr?.on("data", handleChunk);

    child.on("error", (error) => {
      this.lastError = `Could not run UxPlay: ${error.message}`;
      this.process = null;
      this.setStatus("stopped");
    });

    child.on("exit", (code, signal) => {
      this.process = null;
      this.emit("log", signal ? `UxPlay exited by signal ${signal}.` : `UxPlay exited with code ${code}.`);

      if (code && !this.lastError) {
        this.lastError = `UxPlay exited unexpectedly with code ${code}.`;
      }

      this.setStatus("stopped");
    });

    return this.status();
  }

  async stop() {
    const child = this.process;

    if (!child) {
      return this.status();
    }

    await new Promise((resolve) => {
      const finish = () => resolve();
      const timer = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // already gone
        }

        finish();
      }, 3000);

      child.once("exit", () => {
        clearTimeout(timer);
        finish();
      });

      try {
        child.kill();
      } catch {
        clearTimeout(timer);
        finish();
      }
    });

    this.process = null;
    this.setStatus("stopped");
    return this.status();
  }
}

module.exports = {
  BONJOUR_DOWNLOAD_HINT,
  BONJOUR_SERVICE_NAME,
  DEFAULT_AIRPLAY_FPS,
  DEFAULT_AIRPLAY_HEIGHT,
  DEFAULT_AIRPLAY_WIDTH,
  DEFAULT_VENDOR_DIR,
  UxPlayManager,
  buildUxPlayArgs,
  checkBonjourService,
  createAirPlayStatus,
  findUxPlayExecutable,
  getTrayEngineArgumentsPath,
  getUxPlayEngineKind,
  writeTrayEngineArguments,
  normalizeAirPlayFps,
  normalizeAirPlayResolution,
  parseBonjourServiceQuery,
  parseUxPlayLog,
};
