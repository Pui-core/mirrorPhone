const commandInput = document.getElementById("commandInput");
const deviceSelect = document.getElementById("deviceSelect");
const refreshDevicesButton = document.getElementById("refreshDevicesButton");
const portInput = document.getElementById("portInput");
const checkButton = document.getElementById("checkButton");
const startButton = document.getElementById("startButton");
const stopButton = document.getElementById("stopButton");
const openButton = document.getElementById("openButton");
const copyUrlButton = document.getElementById("copyUrlButton");
const obsButton = document.getElementById("obsButton");
const autoTunnelInput = document.getElementById("autoTunnelInput");
const previewEnabledInput = document.getElementById("previewEnabledInput");
const clearLogButton = document.getElementById("clearLogButton");
const statusPill = document.getElementById("statusPill");
const statusText = document.getElementById("statusText");
const streamUrl = document.getElementById("streamUrl");
const selectedDevice = document.getElementById("selectedDevice");
const tunnelStatus = document.getElementById("tunnelStatus");
const startedAt = document.getElementById("startedAt");
const diagnosticsLog = document.getElementById("diagnosticsLog");
const streamImage = document.getElementById("streamImage");
const emptyState = document.getElementById("emptyState");
const emptyMessage = document.getElementById("emptyMessage");

let localLog = [];
let currentState = null;
let lastError = "";
let currentStreamUrl = "";
let deviceSelectionTouched = false;
let userSelectedUdid = "";

function appendLocalLog(line) {
  localLog.push(`[ui] ${line}`);
  localLog = localLog.slice(-80);
  renderLog();
}

function formatDate(value) {
  if (!value) {
    return "-";
  }

  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(value));
}

function renderLog() {
  const processLog = currentState?.output || [];
  diagnosticsLog.textContent = [...processLog, ...localLog].slice(-100).join("\n");
  diagnosticsLog.scrollTop = diagnosticsLog.scrollHeight;
}

function renderDeviceOptions(state) {
  const devices = Array.isArray(state.devices) ? state.devices : [];
  const preferredUdid = deviceSelectionTouched ? userSelectedUdid : state.selectedUdid || "";

  deviceSelect.replaceChildren();

  const autoOption = document.createElement("option");
  autoOption.value = "";
  autoOption.textContent = devices.length ? "Auto detect first device" : "No devices found";
  deviceSelect.append(autoOption);

  for (const device of devices) {
    const option = document.createElement("option");
    option.value = device.udid;
    option.textContent = device.label || device.udid;
    deviceSelect.append(option);
  }

  const selected = devices.find((device) => device.udid === preferredUdid);
  deviceSelect.value = selected ? selected.udid : "";
  selectedDevice.textContent = selected ? selected.label || selected.udid : "Auto";
  deviceSelect.disabled = Boolean(state.running);
  refreshDevicesButton.disabled = Boolean(state.running);
}

function setStreamSource(nextUrl) {
  const normalizedUrl = String(nextUrl || "").trim();

  if (!normalizedUrl) {
    clearStreamSource();
    return;
  }

  if (currentStreamUrl === normalizedUrl && streamImage.getAttribute("src")) {
    return;
  }

  currentStreamUrl = normalizedUrl;
  streamImage.src = normalizedUrl;
}

function clearStreamSource() {
  currentStreamUrl = "";
  streamImage.removeAttribute("src");
}

function renderState(state) {
  currentState = state;
  const canUseStream = Boolean(state.streamReady && state.streamUrl);
  const previewEnabled = Boolean(previewEnabledInput.checked);

  commandInput.value = state.command || commandInput.value;
  portInput.value = state.port || portInput.value;
  streamUrl.textContent = state.streamUrl;
  renderDeviceOptions(state);
  tunnelStatus.textContent = state.tunnelReady
    ? "Ready"
    : state.tunnelRunning
      ? "Starting"
      : "Stopped";
  startedAt.textContent = formatDate(state.startedAt);

  statusPill.dataset.running = String(Boolean(state.running));
  statusPill.dataset.error = String(Boolean(state.error));
  statusText.textContent = state.error
    ? "Error"
    : state.running
      ? state.streamReady
        ? "Streaming"
        : "Starting"
      : "Idle";

  stopButton.disabled = !state.running;
  startButton.disabled = Boolean(state.running);
  openButton.disabled = !canUseStream;
  copyUrlButton.disabled = !canUseStream;
  obsButton.disabled = !canUseStream;

  if (state.running && canUseStream && previewEnabled) {
    emptyState.hidden = true;
    streamImage.hidden = false;
    setStreamSource(state.streamUrl);
  } else {
    streamImage.hidden = true;
    clearStreamSource();
    emptyState.hidden = false;
    emptyMessage.textContent =
      state.running && canUseStream && !previewEnabled
        ? "In-app preview is paused."
        : "Connect an iPhone, trust this PC, then start the stream.";
  }

  if (state.error && state.error !== lastError) {
    lastError = state.error;
    appendLocalLog(state.error);
  } else if (!state.error) {
    lastError = "";
  }

  renderLog();
}

function getOptions() {
  return {
    command: commandInput.value,
    port: portInput.value,
    autoTunnel: autoTunnelInput.checked,
    selectedUdid: deviceSelectionTouched ? userSelectedUdid : deviceSelect.value,
  };
}

function appendCommandResult(result, { includeOutput = true } = {}) {
  for (const warning of result.warnings || []) {
    localLog.push(`[diag] ${warning}`);
  }

  if (result.output && includeOutput) {
    localLog.push(result.output);
  }

  renderLog();
}

async function refreshDevices({ silent = false } = {}) {
  if (!silent) {
    appendLocalLog("Refreshing connected devices.");
  }

  const result = await window.mirrorPhone.listDevices(getOptions());

  if (!silent) {
    appendLocalLog(result.message);
  }

  if (!silent) {
    appendCommandResult(result);
  }

  return result;
}

checkButton.addEventListener("click", async () => {
  appendLocalLog("Checking go-ios command.");
  const result = await window.mirrorPhone.checkDevice(getOptions());
  appendLocalLog(result.message);
  appendCommandResult(result);
});

refreshDevicesButton.addEventListener("click", () => {
  refreshDevices();
});

deviceSelect.addEventListener("change", () => {
  deviceSelectionTouched = true;
  userSelectedUdid = deviceSelect.value;
  renderDeviceOptions(currentState || {});
});

startButton.addEventListener("click", async () => {
  appendLocalLog("Starting USB stream.");
  renderState(await window.mirrorPhone.start(getOptions()));
});

stopButton.addEventListener("click", async () => {
  appendLocalLog("Stopping USB stream.");
  renderState(await window.mirrorPhone.stop());
});

openButton.addEventListener("click", async () => {
  if (!currentState?.streamUrl) {
    return;
  }

  await window.mirrorPhone.openStream(currentState.streamUrl);
});

copyUrlButton.addEventListener("click", async () => {
  if (!currentState?.streamUrl) {
    return;
  }

  const result = await window.mirrorPhone.copyStreamUrl(currentState.streamUrl);
  appendLocalLog(`Copied stream URL: ${result.url}`);
});

obsButton.addEventListener("click", async () => {
  if (!currentState?.streamUrl) {
    return;
  }

  const result = await window.mirrorPhone.openObsWindow(currentState.streamUrl);
  appendLocalLog(`Opened OBS capture window: ${result.url}`);
});

previewEnabledInput.addEventListener("change", () => {
  appendLocalLog(previewEnabledInput.checked ? "In-app preview enabled." : "In-app preview paused.");
  renderState(currentState || {});
});

clearLogButton.addEventListener("click", () => {
  localLog = [];
  renderLog();
});

window.mirrorPhone.onState(renderState);
window.mirrorPhone.getState().then((state) => {
  renderState(state);
  refreshDevices({ silent: true });
});
