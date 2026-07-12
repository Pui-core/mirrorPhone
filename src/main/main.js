const { app, BrowserWindow, clipboard, ipcMain, shell } = require("electron");
const path = require("node:path");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const {
  DEFAULT_COMMAND,
  DEFAULT_PORT,
  buildDeviceNameArgs,
  buildDeviceListArgs,
  buildStreamArgs,
  buildTunnelListArgs,
  buildTunnelStartArgs,
  createDeviceLabel,
  createStreamUrl,
  normalizeCommand,
  normalizePort,
  normalizeUdid,
  parseDeviceList,
  parseDeviceName,
  parseUsbIpdList,
} = require("./go-ios");
const {
  DEFAULT_RECEIVER_NAME,
  DEFAULT_WEBRTC_SIGNAL_PORT,
  WebRtcSignalingServer,
  createPortInUseMessage,
  createSignalUrls,
  normalizeReceiverName,
  normalizeSignalPort,
} = require("./webrtc-signaling");
const { UxPlayManager, checkBonjourService } = require("./airplay");

const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.exit(0);
}

app.on("second-instance", () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }

    mainWindow.focus();
  }
});

let mainWindow;
let obsWindow;
let obsWindowUrl = "";
let webRtcWindow;
let webRtcServer = null;
let mirrorProcess = null;
let tunnelProcess = null;
let startToken = 0;
let airPlayManager = null;
let airPlaySetupProcess = null;
let airPlaySetupPromise = null;

app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("disable-background-timer-throttling");
app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
app.commandLine.appendSwitch("disable-frame-rate-limit");

const state = {
  running: false,
  command: DEFAULT_COMMAND,
  port: DEFAULT_PORT,
  streamUrl: createStreamUrl(DEFAULT_PORT),
  streamReady: false,
  selectedUdid: "",
  devices: [],
  deviceWarnings: [],
  startedAt: null,
  tunnelRunning: false,
  tunnelReady: false,
  tunnelStartedAt: null,
  exitCode: null,
  error: "",
  webRtc: {
    running: false,
    port: DEFAULT_WEBRTC_SIGNAL_PORT,
    receiverName: DEFAULT_RECEIVER_NAME,
    receiverProfile: null,
    clients: { senders: 0, receivers: 0 },
    receiverUrl: createSignalUrls(DEFAULT_WEBRTC_SIGNAL_PORT).receiverUrl,
    receiverUrls: createSignalUrls(DEFAULT_WEBRTC_SIGNAL_PORT).receiverUrls,
    receiverStatsUrl: createSignalUrls(DEFAULT_WEBRTC_SIGNAL_PORT).receiverStatsUrl,
    receiverStatsUrls: createSignalUrls(DEFAULT_WEBRTC_SIGNAL_PORT).receiverStatsUrls,
    senderCandidates: createSignalUrls(DEFAULT_WEBRTC_SIGNAL_PORT).senderCandidates,
    senderUrls: createSignalUrls(DEFAULT_WEBRTC_SIGNAL_PORT).senderUrls,
    startedAt: null,
    error: "",
  },
  airPlay: {
    running: false,
    installed: false,
    installing: false,
    status: "stopped",
    name: DEFAULT_RECEIVER_NAME,
    executablePath: "",
    bonjour: null,
    startedAt: null,
    error: "",
  },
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

function normalizeLocalStreamTarget(url) {
  const target = String(url || "").trim();

  if (!target.startsWith("http://127.0.0.1:")) {
    throw new Error("Only local mirror stream URLs can be used.");
  }

  return target;
}

function loadObsWindowUrl(targetUrl) {
  if (!obsWindow || obsWindow.isDestroyed()) {
    return;
  }

  obsWindowUrl = targetUrl || "";
  obsWindow.loadFile(path.join(__dirname, "../renderer/obs.html"), {
    query: obsWindowUrl ? { streamUrl: obsWindowUrl } : {},
  });
}

function syncObsWindow() {
  if (!obsWindow || obsWindow.isDestroyed()) {
    return;
  }

  const nextUrl = state.running && state.streamReady && state.streamUrl ? state.streamUrl : "";

  if (nextUrl !== obsWindowUrl) {
    loadObsWindowUrl(nextUrl);
  }
}

function createObsWindow(url) {
  const target = normalizeLocalStreamTarget(url || state.streamUrl);

  if (!obsWindow || obsWindow.isDestroyed()) {
    obsWindow = new BrowserWindow({
      width: 430,
      height: 900,
      minWidth: 240,
      minHeight: 320,
      title: "mirrorPhone OBS Capture",
      backgroundColor: "#000000",
      autoHideMenuBar: true,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false,
      },
    });

    obsWindow.setMenuBarVisibility(false);
    obsWindow.on("closed", () => {
      obsWindow = null;
      obsWindowUrl = "";
    });
  }

  loadObsWindowUrl(target);
  obsWindow.focus();

  return target;
}

function updateWebRtcState(partialState) {
  state.webRtc = {
    ...state.webRtc,
    ...partialState,
    clients: {
      ...state.webRtc.clients,
      ...(partialState.clients || {}),
    },
  };
  broadcastState();
}

function getPreferredWebRtcSenderUrl() {
  const candidates = Array.isArray(state.webRtc.senderCandidates) ? state.webRtc.senderCandidates : [];
  const candidate = candidates.find((item) => !item.warning) || candidates.find((item) => item.address !== "127.0.0.1");

  if (candidate?.url) {
    return candidate.url;
  }

  const urls = Array.isArray(state.webRtc.senderUrls) ? state.webRtc.senderUrls : [];
  return urls.find((url) => !url.includes("127.0.0.1")) || urls[0] || "";
}

function logWebRtcSenderCandidates(status) {
  const candidates = Array.isArray(status.senderCandidates) ? status.senderCandidates : [];

  if (!candidates.length) {
    appendOutput("webrtc", "No LAN sender URL candidate was found. Check Windows network adapters.");
    return;
  }

  for (const candidate of candidates) {
    if (candidate.address === "127.0.0.1") {
      continue;
    }

    const suffix = candidate.warning
      ? ` - ${candidate.warning}`
      : ` - preferred if the iPhone is on the same LAN. Test: ${candidate.healthUrl}`;
    appendOutput("webrtc", `iPhone URL candidate: ${candidate.url} (${candidate.label})${suffix}`);
  }
}

function createWebRtcServer() {
  if (webRtcServer) {
    return webRtcServer;
  }

  webRtcServer = new WebRtcSignalingServer({
    rootDir: path.join(__dirname, "../webrtc"),
    receiverName: state.webRtc.receiverName,
    onEvent: (event) => {
      if (event.type === "status") {
        updateWebRtcState(event.payload);
      } else if (event.type === "signal") {
        const { type, from, to, delivered } = event.payload;
        appendOutput("webrtc", `${from} -> ${to}: ${type} (${delivered} delivered)`);
      } else if (event.type === "log") {
        appendOutput("webrtc", event.payload);
      }
    },
  });

  return webRtcServer;
}

async function startWebRtcReceiver(options = {}) {
  const port = normalizeSignalPort(options.port);
  const receiverName = normalizeReceiverName(options.receiverName);
  const server = createWebRtcServer();

  try {
    const status = await server.start(port, { receiverName });
    updateWebRtcState({
      ...status,
      startedAt: state.webRtc.startedAt || new Date().toISOString(),
      error: "",
    });
    appendOutput("webrtc", `Receiver name: ${status.receiverName}`);
    appendOutput("webrtc", `Receiver page: ${status.receiverUrl}`);
    appendOutput("webrtc", `iPhone sender URL: ${getPreferredWebRtcSenderUrl()}`);
    logWebRtcSenderCandidates(status);
  } catch (error) {
    let message = error.message;

    if (error.code === "EADDRINUSE") {
      const health = await fetchLocalReceiverHealth(port);
      message = createPortInUseMessage(port, health);
    }

    updateWebRtcState({
      running: false,
      port,
      startedAt: null,
      error: message,
    });
    appendOutput("webrtc:error", message);
  }

  return snapshot();
}

function fetchLocalReceiverHealth(port, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const request = http.get(
      { host: "127.0.0.1", port, path: "/health", timeout: timeoutMs },
      (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => {
          body += chunk;
        });
        response.on("end", () => {
          try {
            resolve(JSON.parse(body));
          } catch {
            resolve(null);
          }
        });
      }
    );

    request.on("error", () => resolve(null));
    request.on("timeout", () => {
      request.destroy();
      resolve(null);
    });
  });
}

async function stopWebRtcReceiver() {
  if (!webRtcServer) {
    updateWebRtcState({
      running: false,
      clients: { senders: 0, receivers: 0 },
      startedAt: null,
    });
    return snapshot();
  }

  await webRtcServer.stop();
  webRtcServer = null;
  updateWebRtcState({
    running: false,
    clients: { senders: 0, receivers: 0 },
    startedAt: null,
  });

  return snapshot();
}

function updateAirPlayState(partialState) {
  state.airPlay = {
    ...state.airPlay,
    ...partialState,
  };
  broadcastState();
}

function createAirPlayManager() {
  if (airPlayManager) {
    return airPlayManager;
  }

  airPlayManager = new UxPlayManager({
    onEvent: (event) => {
      if (event.type === "status") {
        updateAirPlayState({
          ...event.payload,
          startedAt: event.payload.running ? state.airPlay.startedAt : null,
        });
      } else if (event.type === "log") {
        appendOutput("airplay", event.payload);
      }
    },
  });

  return airPlayManager;
}

async function startAirPlayReceiver(options = {}) {
  const manager = createAirPlayManager();

  try {
    const status = await manager.start({ name: options.name || state.webRtc.receiverName });
    updateAirPlayState({
      ...status,
      installing: false,
      startedAt: state.airPlay.startedAt || new Date().toISOString(),
      error: "",
    });
    appendOutput("airplay", `AirPlay receiver "${status.name}" is starting.`);
    appendOutput("airplay", "On the iPhone: Control Center > Screen Mirroring > pick this receiver.");
  } catch (error) {
    updateAirPlayState({
      running: false,
      status: "stopped",
      startedAt: null,
      error: error.message,
    });
    appendOutput("airplay:error", error.message);
  }

  return snapshot();
}

async function stopAirPlayReceiver() {
  if (!airPlayManager) {
    updateAirPlayState({ running: false, status: "stopped", startedAt: null });
    return snapshot();
  }

  const status = await airPlayManager.stop();
  updateAirPlayState({ ...status, startedAt: null });
  appendOutput("airplay", "AirPlay receiver stopped.");
  return snapshot();
}

function checkAirPlayStatus() {
  const manager = createAirPlayManager();
  const status = manager.status();
  const bonjour =
    status.engineKind === "tray"
      ? { installed: true, running: true, skipped: false, bundled: true }
      : checkBonjourService();
  updateAirPlayState({ ...status, bonjour });
  return snapshot();
}

function runAirPlaySetup() {
  if (airPlaySetupProcess) {
    appendOutput("airplay-setup", "AirPlay engine setup is already running.");
    return airPlaySetupPromise || Promise.resolve(false);
  }

  const scriptPath = path.join(__dirname, "../../scripts/setup-airplay.js");
  airPlaySetupProcess = spawn(process.execPath, [scriptPath], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    windowsHide: true,
  });

  updateAirPlayState({ installing: true, error: "" });
  appendOutput("airplay-setup", "Downloading the AirPlay engine (UxPlay + GStreamer, about 110 MB)...");

  const forward = (chunk) => appendOutput("airplay-setup", chunk);
  airPlaySetupProcess.stdout?.on("data", forward);
  airPlaySetupProcess.stderr?.on("data", forward);

  airPlaySetupPromise = new Promise((resolve) => {
    airPlaySetupProcess.on("error", (error) => {
      airPlaySetupProcess = null;
      updateAirPlayState({ installing: false, error: `Setup failed: ${error.message}` });
      appendOutput("airplay-setup", `Setup failed: ${error.message}`);
      resolve(false);
    });

    airPlaySetupProcess.on("exit", (code) => {
      airPlaySetupProcess = null;

      if (code === 0) {
        const status = createAirPlayManager().status();
        updateAirPlayState({ ...status, installing: false, running: state.airPlay.running, error: "" });
        appendOutput("airplay-setup", "AirPlay engine is ready.");
      } else {
        updateAirPlayState({ installing: false, error: "AirPlay engine setup failed. Check the log." });
      }

      resolve(code === 0);
    });
  });

  return airPlaySetupPromise;
}

function setupAirPlayEngine() {
  runAirPlaySetup();
  return snapshot();
}

async function startAllReceivers() {
  const status = createAirPlayManager().status();

  if (!status.installed) {
    const installed = await runAirPlaySetup();

    if (!installed) {
      return snapshot();
    }
  }

  await startAirPlayReceiver({ name: state.webRtc.receiverName });
  await startWebRtcReceiver({ port: state.webRtc.port, receiverName: state.webRtc.receiverName });
  return snapshot();
}

async function stopAllReceivers() {
  await stopAirPlayReceiver();
  await stopWebRtcReceiver();
  return snapshot();
}

function createWebRtcWindow() {
  if (!state.webRtc.running || !state.webRtc.receiverUrl) {
    throw new Error("Start the WebRTC receiver before opening the capture window.");
  }

  if (!webRtcWindow || webRtcWindow.isDestroyed()) {
    webRtcWindow = new BrowserWindow({
      width: 430,
      height: 900,
      minWidth: 240,
      minHeight: 320,
      title: "mirrorPhone WebRTC Capture",
      backgroundColor: "#000000",
      autoHideMenuBar: true,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false,
      },
    });

    webRtcWindow.setMenuBarVisibility(false);
    webRtcWindow.on("closed", () => {
      webRtcWindow = null;
    });
  }

  const targetUrl = state.webRtc.receiverStatsUrl || `${state.webRtc.receiverUrl}?stats=1`;
  webRtcWindow.loadURL(targetUrl);
  webRtcWindow.focus();

  return targetUrl;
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
  syncObsWindow();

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

function runCommand(command, args, timeoutMs = 5000) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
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

function createUsbIpdWarning(device) {
  const stateText = device.state ? ` (${device.state})` : "";
  const command = device.state.toLowerCase().includes("attached")
    ? `usbipd detach --busid ${device.busid}`
    : `usbipd unbind --busid ${device.busid}`;

  return `Apple USB device at busid ${device.busid}${stateText} is controlled by usbipd, so Windows go-ios cannot see it. Run an elevated terminal: ${command}`;
}

async function collectDeviceWarnings() {
  const result = await runCommand("usbipd.exe", ["list"], 3000);

  if (!result.ok || !result.stdout.trim()) {
    return [];
  }

  return parseUsbIpdList(result.stdout)
    .filter((device) => !/^not shared$/i.test(device.state))
    .map(createUsbIpdWarning);
}

async function hydrateDeviceNames(command, devices) {
  const hydratedDevices = [];

  for (const device of devices) {
    let name = device.name;

    if (!name) {
      const result = await runGoIos(command, buildDeviceNameArgs(device.udid), 3000);

      if (result.ok && result.stdout.trim()) {
        try {
          name = parseDeviceName(result.stdout);
        } catch {
          name = "";
        }
      }
    }

    const hydratedDevice = {
      ...device,
      name,
    };

    hydratedDevices.push({
      ...hydratedDevice,
      label: createDeviceLabel(hydratedDevice),
    });
  }

  return hydratedDevices;
}

async function listDevices(options = {}) {
  const command = normalizeCommand(options.command);

  state.command = command;
  state.deviceWarnings = await collectDeviceWarnings();

  const result = await runGoIos(command, buildDeviceListArgs({ details: true }), 6000);
  const output = [result.stdout.trim(), result.stderr.trim()].filter(Boolean).join("\n");

  if (!result.ok) {
    const commandMissing = result.message.includes("ENOENT");
    let message = `go-ios exited while listing devices: ${result.message}`;

    if (commandMissing) {
      message = `Could not find "${command}". Install go-ios and add ios.exe to PATH.`;
    } else if (result.message === "Timed out") {
      message = "Timed out while listing devices.";
    }

    return {
      ok: false,
      devices: state.devices,
      warnings: state.deviceWarnings,
      message,
      output,
    };
  }

  try {
    state.devices = await hydrateDeviceNames(command, parseDeviceList(result.stdout));
  } catch (error) {
    return {
      ok: false,
      devices: state.devices,
      warnings: state.deviceWarnings,
      message: `Could not parse go-ios device list: ${error.message}`,
      output,
    };
  }

  if (!state.devices.some((device) => device.udid === state.selectedUdid)) {
    state.selectedUdid = state.devices[0]?.udid || "";
  }

  broadcastState();

  return {
    ok: true,
    devices: state.devices,
    warnings: state.deviceWarnings,
    selectedUdid: state.selectedUdid,
    message:
      state.devices.length === 1
        ? "1 connected device found."
        : `${state.devices.length} connected devices found.`,
    output,
  };
}

async function waitForTunnelReady(command, selectedUdid) {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const result = await runGoIos(command, buildTunnelListArgs(selectedUdid), 3000);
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

async function startTunnel(command, selectedUdid) {
  if (tunnelProcess) {
    return;
  }

  const pairRecordPath = getPairRecordPath();
  const args = buildTunnelStartArgs(pairRecordPath, selectedUdid);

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
  await waitForTunnelReady(command, selectedUdid);
}

async function startMirror(options = {}) {
  if (mirrorProcess) {
    stopMirror();
  }

  const currentStartToken = (startToken += 1);

  const command = normalizeCommand(options.command);
  const port = normalizePort(options.port);
  const selectedDeviceOption = Object.prototype.hasOwnProperty.call(options, "selectedUdid")
    ? options.selectedUdid
    : state.selectedUdid;
  const selectedUdid = normalizeUdid(selectedDeviceOption);
  const args = buildStreamArgs(port, selectedUdid);

  state.command = command;
  state.port = port;
  state.streamUrl = createStreamUrl(port);
  state.streamReady = false;
  state.selectedUdid = selectedUdid;
  state.running = true;
  state.startedAt = new Date().toISOString();
  state.exitCode = null;
  state.error = "";
  state.output = [`[app] Starting: ${command} ${args.join(" ")}`];

  if (selectedUdid) {
    state.output.push(`[app] Selected device: ${selectedUdid}`);
  }

  broadcastState();

  if (options.autoTunnel !== false) {
    await startTunnel(command, selectedUdid);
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

async function checkDevice(options = {}) {
  const command = normalizeCommand(options.command);

  if (!command) {
    return {
      ok: false,
      message: "go-ios command is empty.",
      output: "",
    };
  }

  const result = await listDevices(options);

  if (!result.ok && result.output === "") {
    return {
      ...result,
      message: result.message || `Could not find "${command}". Install go-ios and add ios.exe to PATH.`,
    };
  }

  return result;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 320,
    height: 180,
    minWidth: 280,
    minHeight: 150,
    title: "mirrorPhone",
    backgroundColor: "#f6f7f9",
    autoHideMenuBar: true,
    resizable: false,
    maximizable: false,
    webPreferences: {
      preload: path.join(__dirname, "../preload/preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, "../renderer/index.html"));
}

app.whenReady().then(() => {
  ipcMain.handle("mirror:get-state", () => snapshot());
  ipcMain.handle("mirror:start", (_event, options) => startMirror(options));
  ipcMain.handle("mirror:stop", () => stopMirror());
  ipcMain.handle("mirror:check-device", (_event, options) => checkDevice(options));
  ipcMain.handle("mirror:list-devices", (_event, options) => listDevices(options));
  ipcMain.handle("mirror:open-stream", (_event, url) => {
    const target = normalizeLocalStreamTarget(url || state.streamUrl);
    return shell.openExternal(target);
  });
  ipcMain.handle("mirror:copy-stream-url", (_event, url) => {
    const target = normalizeLocalStreamTarget(url || state.streamUrl);
    clipboard.writeText(target);
    return { ok: true, url: target };
  });
  ipcMain.handle("mirror:open-obs-window", (_event, url) => {
    const target = createObsWindow(url || state.streamUrl);
    return { ok: true, url: target };
  });
  ipcMain.handle("mirror:start-webrtc", (_event, options) => startWebRtcReceiver(options));
  ipcMain.handle("mirror:stop-webrtc", () => stopWebRtcReceiver());
  ipcMain.handle("mirror:open-webrtc-window", () => {
    const target = createWebRtcWindow();
    return { ok: true, url: target };
  });
  ipcMain.handle("mirror:copy-webrtc-receiver-url", () => {
    const target = state.webRtc.receiverUrl || "";
    clipboard.writeText(target);
    return { ok: true, url: target };
  });
  ipcMain.handle("mirror:copy-webrtc-sender-url", () => {
    const target = getPreferredWebRtcSenderUrl();
    clipboard.writeText(target);
    return { ok: true, url: target };
  });
  ipcMain.handle("mirror:start-airplay", (_event, options) => startAirPlayReceiver(options));
  ipcMain.handle("mirror:stop-airplay", () => stopAirPlayReceiver());
  ipcMain.handle("mirror:check-airplay", () => checkAirPlayStatus());
  ipcMain.handle("mirror:setup-airplay", () => setupAirPlayEngine());
  ipcMain.handle("mirror:start-all", () => startAllReceivers());
  ipcMain.handle("mirror:stop-all", () => stopAllReceivers());

  createWindow();
  checkAirPlayStatus();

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

  if (webRtcServer) {
    webRtcServer.stop();
    webRtcServer = null;
  }

  if (airPlaySetupProcess) {
    airPlaySetupProcess.kill();
    airPlaySetupProcess = null;
  }

  if (airPlayManager) {
    airPlayManager.stop();
    airPlayManager = null;
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
