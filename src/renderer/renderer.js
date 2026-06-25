const commandInput = document.getElementById("commandInput");
const portInput = document.getElementById("portInput");
const checkButton = document.getElementById("checkButton");
const startButton = document.getElementById("startButton");
const stopButton = document.getElementById("stopButton");
const openButton = document.getElementById("openButton");
const autoTunnelInput = document.getElementById("autoTunnelInput");
const clearLogButton = document.getElementById("clearLogButton");
const statusPill = document.getElementById("statusPill");
const statusText = document.getElementById("statusText");
const streamUrl = document.getElementById("streamUrl");
const tunnelStatus = document.getElementById("tunnelStatus");
const startedAt = document.getElementById("startedAt");
const diagnosticsLog = document.getElementById("diagnosticsLog");
const streamImage = document.getElementById("streamImage");
const emptyState = document.getElementById("emptyState");

let localLog = [];
let currentState = null;
let lastError = "";
let currentStreamUrl = "";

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

  commandInput.value = state.command || commandInput.value;
  portInput.value = state.port || portInput.value;
  streamUrl.textContent = state.streamUrl;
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
  openButton.disabled = !state.streamUrl;

  if (state.running && state.streamReady && state.streamUrl) {
    emptyState.hidden = true;
    streamImage.hidden = false;
    setStreamSource(state.streamUrl);
  } else {
    streamImage.hidden = true;
    clearStreamSource();
    emptyState.hidden = false;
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
  };
}

checkButton.addEventListener("click", async () => {
  appendLocalLog("Checking go-ios command.");
  const result = await window.mirrorPhone.checkDevice(getOptions());
  appendLocalLog(result.message);

  if (result.output) {
    localLog.push(result.output);
    renderLog();
  }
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

clearLogButton.addEventListener("click", () => {
  localLog = [];
  renderLog();
});

window.mirrorPhone.onState(renderState);
window.mirrorPhone.getState().then(renderState);
