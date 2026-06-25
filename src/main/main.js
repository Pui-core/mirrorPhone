const { app, BrowserWindow, ipcMain, shell } = require("electron");
const path = require("node:path");
const { spawn } = require("node:child_process");
const {
  DEFAULT_COMMAND,
  DEFAULT_PORT,
  buildDeviceListArgs,
  buildStreamArgs,
  createStreamUrl,
  normalizeCommand,
  normalizePort,
} = require("./go-ios");

let mainWindow;
let mirrorProcess = null;

const state = {
  running: false,
  command: DEFAULT_COMMAND,
  port: DEFAULT_PORT,
  streamUrl: createStreamUrl(DEFAULT_PORT),
  startedAt: null,
  exitCode: null,
  error: "",
  output: [],
};

function appendOutput(source, data) {
  const lines = String(data)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `[${source}] ${line}`);

  state.output.push(...lines);
  state.output = state.output.slice(-80);
  broadcastState();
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
  if (!mirrorProcess) {
    state.running = false;
    state.startedAt = null;
    broadcastState();
    return snapshot();
  }

  const processToStop = mirrorProcess;
  mirrorProcess = null;
  processToStop.kill();

  state.running = false;
  state.startedAt = null;
  appendOutput("app", "Stopped go-ios stream process.");

  return snapshot();
}

function startMirror(options = {}) {
  if (mirrorProcess) {
    stopMirror();
  }

  const command = normalizeCommand(options.command);
  const port = normalizePort(options.port);
  const args = buildStreamArgs(port);

  state.command = command;
  state.port = port;
  state.streamUrl = createStreamUrl(port);
  state.running = true;
  state.startedAt = new Date().toISOString();
  state.exitCode = null;
  state.error = "";
  state.output = [`[app] Starting: ${command} ${args.join(" ")}`];
  broadcastState();

  mirrorProcess = spawn(command, args, {
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });

  mirrorProcess.stdout.on("data", (data) => appendOutput("stdout", data));
  mirrorProcess.stderr.on("data", (data) => appendOutput("stderr", data));

  mirrorProcess.on("error", (error) => {
    state.running = false;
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
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
