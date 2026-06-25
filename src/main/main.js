const { app, BrowserWindow, ipcMain, shell } = require("electron");
const path = require("node:path");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const {
  DEFAULT_COMMAND,
  DEFAULT_PORT,
  buildDeviceListArgs,
  buildStreamArgs,
  buildTunnelListArgs,
  buildTunnelStartArgs,
  createStreamUrl,
  normalizeCommand,
  normalizePort,
} = require("./go-ios");

let mainWindow;
let mirrorProcess = null;
let tunnelProcess = null;
let startToken = 0;

const state = {
  running: false,
  command: DEFAULT_COMMAND,
  port: DEFAULT_PORT,
  streamUrl: createStreamUrl(DEFAULT_PORT),
  streamReady: false,
  startedAt: null,
  tunnelRunning: false,
  tunnelReady: false,
  tunnelStartedAt: null,
  exitCode: null,
  error: "",
  output: [],
};

function appendOutput(source, data) {
  updateStreamUrlFromGoIosLog(data);

  const lines = String(data)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `[${source}] ${line}`);

  state.output.push(...lines);
  state.output = state.output.slice(-80);
  broadcastState();
}

function normalizeGoIosStreamUrl(url) {
  if (!url) {
    return "";
  }

  return String(url).replace("http://0.0.0.0:", "http://127.0.0.1:");
}

function updateStreamUrlFromGoIosLog(data) {
  const raw = String(data || "");
  const lines = raw.split(/\r?\n/).filter(Boolean);

  for (const line of lines) {
    try {
      const event = JSON.parse(line);
      const message = String(event.msg || "");

      if (message !== "starting server, open your browser here") {
        continue;
      }

      const detectedUrl =
        normalizeGoIosStreamUrl(event.url) ||
        (event.port ? `http://127.0.0.1:${event.port}/` : "");

      if (!detectedUrl) {
        continue;
      }

      state.streamReady = true;

      if (detectedUrl !== state.streamUrl) {
        state.streamUrl = detectedUrl;
        state.port = Number.parseInt(String(event.port || ""), 10) || state.port;
        state.output.push(`[app] Using go-ios stream URL: ${detectedUrl}`);
      } else {
        state.output.push(`[app] go-ios stream is ready: ${detectedUrl}`);
      }
    } catch {
      // go-ios emits JSON logs, but keep plain-text log lines harmless.
    }
  }
}

function snapshot() {
  return {
    ...state,
    output: [...state.output],
  };
}

function broadcastState() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }

  mainWindow.webContents.send("mirror:state", snapshot());
}

function stopMirror() {
  startToken += 1;

  if (!mirrorProcess && !tunnelProcess) {
    state.running = false;
    state.streamReady = false;
    state.startedAt = null;
    state.tunnelRunning = false;
    state.tunnelReady = false;
    state.tunnelStartedAt = null;
    broadcastState();
    return snapshot();
  }

  if (mirrorProcess) {
    const processToStop = mirrorProcess;
    mirrorProcess = null;
    processToStop.kill();
  }

  if (tunnelProcess) {
    const tunnelToStop = tunnelProcess;
    tunnelProcess = null;
    tunnelToStop.kill();
  }

  state.running = false;
  state.streamReady = false;
  state.startedAt = null;
  state.tunnelRunning = false;
  state.tunnelReady = false;
  state.tunnelStartedAt = null;
  appendOutput("app", "Stopped go-ios stream and tunnel processes.");

  return snapshot();
}

function delay(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function getPairRecordPath() {
  const pairRecordPath = path.join(app.getPath("userData"), "go-ios-pair-records");
  fs.mkdirSync(pairRecordPath, { recursive: true });
  return pairRecordPath;
}

function runGoIos(command, args, timeoutMs = 5000) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        ENABLE_GO_IOS_AGENT: "user",
      },
    });

    let stdout = "";
    let stderr = "";
    const timeout = setTimeout(() => {
      child.kill();
      resolve({ ok: false, stdout, stderr, message: "Timed out" });
    }, timeoutMs);

    child.stdout.on("data", (data) => {
      stdout += String(data);
    });

    child.stderr.on("data", (data) => {
      stderr += String(data);
    });

    child.on("error", (error) => {
      clearTimeout(timeout);
      resolve({ ok: false, stdout, stderr, message: error.message });
    });

    child.on("exit", (code) => {
      clearTimeout(timeout);
      resolve({ ok: code === 0, stdout, stderr, message: `Exited with code ${code}` });
    });
  });
}

async function waitForTunnelReady(command) {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const result = await runGoIos(command, buildTunnelListArgs(), 3000);
    const output = `${result.stdout}\n${result.stderr}`;

    if (result.ok && output.includes("UserspaceTUN")) {
      state.tunnelReady = true;
      appendOutput("tunnel", "Userspace tunnel is ready.");
      return true;
    }

    await delay(1000);
  }

  appendOutput("tunnel", "Tunnel readiness check timed out. Starting stream anyway.");
  return false;
}

async function startTunnel(command) {
  if (tunnelProcess) {
    return;
  }

  const pairRecordPath = getPairRecordPath();
  const args = buildTunnelStartArgs(pairRecordPath);

  state.tunnelRunning = true;
  state.tunnelReady = false;
  state.tunnelStartedAt = new Date().toISOString();
  appendOutput("app", `Starting tunnel: ${command} ${args.join(" ")}`);

  tunnelProcess = spawn(command, args, {
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      ENABLE_GO_IOS_AGENT: "user",
    },
  });

  tunnelProcess.stdout.on("data", (data) => appendOutput("tunnel:stdout", data));
  tunnelProcess.stderr.on("data", (data) => appendOutput("tunnel:stderr", data));

  tunnelProcess.on("error", (error) => {
    state.tunnelRunning = false;
    state.tunnelReady = false;
    state.tunnelStartedAt = null;
    state.error = error.message;
    appendOutput("tunnel:error", error.message);
    tunnelProcess = null;
    broadcastState();
  });

  tunnelProcess.on("exit", (code, signal) => {
    state.tunnelRunning = false;
    state.tunnelReady = false;
    state.tunnelStartedAt = null;
    appendOutput("tunnel:exit", signal ? `Exited by signal ${signal}` : `Exited with code ${code}`);
    tunnelProcess = null;
    broadcastState();
  });

  await delay(1200);
  await waitForTunnelReady(command);
}

async function startMirror(options = {}) {
  if (mirrorProcess) {
    stopMirror();
  }

  const currentStartToken = (startToken += 1);

  const command = normalizeCommand(options.command);
  const port = normalizePort(options.port);
  const args = buildStreamArgs(port);

  state.command = command;
  state.port = port;
  state.streamUrl = createStreamUrl(port);
  state.streamReady = false;
  state.running = true;
  state.startedAt = new Date().toISOString();
  state.exitCode = null;
  state.error = "";
  state.output = [`[app] Starting: ${command} ${args.join(" ")}`];
  broadcastState();

  if (options.autoTunnel !== false) {
    await startTunnel(command);
  }

  if (currentStartToken !== startToken) {
    appendOutput("app", "Start was cancelled before stream launch.");
    return snapshot();
  }

  mirrorProcess = spawn(command, args, {
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      ENABLE_GO_IOS_AGENT: "user",
    },
  });

  mirrorProcess.stdout.on("data", (data) => appendOutput("stdout", data));
  mirrorProcess.stderr.on("data", (data) => appendOutput("stderr", data));

  mirrorProcess.on("error", (error) => {
    state.running = false;
    state.streamReady = false;
    state.startedAt = null;
    state.error =
      error.code === "ENOENT"
        ? `Could not find "${command}". Install go-ios and add ios.exe to PATH, or set the full path.`
        : error.message;
    appendOutput("error", state.error);
    mirrorProcess = null;
    broadcastState();
  });

  mirrorProcess.on("exit", (code, signal) => {
    state.running = false;
    state.streamReady = false;
    state.startedAt = null;
    state.exitCode = code;
    appendOutput("exit", signal ? `Exited by signal ${signal}` : `Exited with code ${code}`);
    mirrorProcess = null;
    broadcastState();
  });

  return snapshot();
}

function checkDevice(options = {}) {
  const command = normalizeCommand(options.command);

  return new Promise((resolve) => {
    const check = spawn(command, buildDeviceListArgs(), {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";

    check.stdout.on("data", (data) => {
      stdout += String(data);
    });

    check.stderr.on("data", (data) => {
      stderr += String(data);
    });

    check.on("error", (error) => {
      resolve({
        ok: false,
        message:
          error.code === "ENOENT"
            ? `Could not find "${command}". Install go-ios and add ios.exe to PATH.`
            : error.message,
        output: "",
      });
    });

    check.on("exit", (code) => {
      const output = [stdout.trim(), stderr.trim()].filter(Boolean).join("\n");
      resolve({
        ok: code === 0,
        message: code === 0 ? "go-ios command is available." : `go-ios exited with code ${code}.`,
        output,
      });
    });
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 980,
    minHeight: 680,
    title: "mirrorPhone",
    backgroundColor: "#f4f6f8",
    webPreferences: {
      preload: path.join(__dirname, "../preload/preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, "../renderer/index.html"));
}

app.whenReady().then(() => {
  ipcMain.handle("mirror:get-state", () => snapshot());
  ipcMain.handle("mirror:start", (_event, options) => startMirror(options));
  ipcMain.handle("mirror:stop", () => stopMirror());
  ipcMain.handle("mirror:check-device", (_event, options) => checkDevice(options));
  ipcMain.handle("mirror:open-stream", (_event, url) => {
    const target = String(url || state.streamUrl || "");

    if (!target.startsWith("http://127.0.0.1:")) {
      throw new Error("Only local mirror stream URLs can be opened.");
    }

    return shell.openExternal(target);
  });

  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("before-quit", () => {
  if (mirrorProcess) {
    mirrorProcess.kill();
    mirrorProcess = null;
  }

  if (tunnelProcess) {
    tunnelProcess.kill();
    tunnelProcess = null;
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
