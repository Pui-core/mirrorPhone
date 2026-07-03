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
const receiverNameInput = document.getElementById("receiverNameInput");
const previewEnabledInput = document.getElementById("previewEnabledInput");
const webRtcPortInput = document.getElementById("webRtcPortInput");
const startWebRtcButton = document.getElementById("startWebRtcButton");
const stopWebRtcButton = document.getElementById("stopWebRtcButton");
const openWebRtcButton = document.getElementById("openWebRtcButton");
const copyWebRtcReceiverButton = document.getElementById("copyWebRtcReceiverButton");
const copyWebRtcSenderButton = document.getElementById("copyWebRtcSenderButton");
const mirrorToggleButton = document.getElementById("mirrorToggleButton");
const instructionReceiverName = document.getElementById("instructionReceiverName");
const mirrorHint = document.getElementById("mirrorHint");
const startAirPlayButton = document.getElementById("startAirPlayButton");
const stopAirPlayButton = document.getElementById("stopAirPlayButton");
const setupAirPlayButton = document.getElementById("setupAirPlayButton");
const airPlayStatus = document.getElementById("airPlayStatus");
const airPlayEngine = document.getElementById("airPlayEngine");
const airPlayBonjour = document.getElementById("airPlayBonjour");
const clearLogButton = document.getElementById("clearLogButton");
const statusPill = document.getElementById("statusPill");
const statusText = document.getElementById("statusText");
const streamUrl = document.getElementById("streamUrl");
const receiverProfileName = document.getElementById("receiverProfileName");
const webRtcReceiverUrl = document.getElementById("webRtcReceiverUrl");
const webRtcSenderUrl = document.getElementById("webRtcSenderUrl");
const webRtcSenderCandidates = document.getElementById("webRtcSenderCandidates");
const webRtcPeers = document.getElementById("webRtcPeers");
const selectedDevice = document.getElementById("selectedDevice");
const tunnelStatus = document.getElementById("tunnelStatus");
const startedAt = document.getElementById("startedAt");
const diagnosticsLog = document.getElementById("diagnosticsLog");
const streamImage = document.getElementById("streamImage");
const webRtcPreview = document.getElementById("webRtcPreview");
const emptyState = document.getElementById("emptyState");
const emptyMessage = document.getElementById("emptyMessage");
const stageReceiverName = document.getElementById("stageReceiverName");
const stageStatus = document.getElementById("stageStatus");
const stageHint = document.getElementById("stageHint");

let localLog = [];
let currentState = null;
let lastError = "";
let currentStreamUrl = "";
let currentWebRtcPreviewUrl = "";
let deviceSelectionTouched = false;
let userSelectedUdid = "";

function normalizeReceiverName(value) {
  const receiverName = String(value || "").trim().slice(0, 32);
  return receiverName || "mirrorPhone";
}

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

function setWebRtcPreviewSource(nextUrl) {
  const normalizedUrl = String(nextUrl || "").trim();

  if (!normalizedUrl) {
    clearWebRtcPreviewSource();
    return;
  }

  if (currentWebRtcPreviewUrl === normalizedUrl && webRtcPreview.getAttribute("src")) {
    return;
  }

  currentWebRtcPreviewUrl = normalizedUrl;
  webRtcPreview.src = normalizedUrl;
}

function clearWebRtcPreviewSource() {
  currentWebRtcPreviewUrl = "";
  webRtcPreview.removeAttribute("src");
}

function describeAirPlayStatus(airPlay) {
  if (!airPlay.running) {
    return airPlay.installing ? "Installing engine..." : "Stopped";
  }

  if (airPlay.status === "mirroring") {
    return "Mirroring iPhone screen";
  }

  if (airPlay.status === "connecting") {
    return "iPhone connecting...";
  }

  if (airPlay.status === "error") {
    return "Error";
  }

  return "Waiting for Screen Mirroring";
}

function renderAirPlay(state) {
  const airPlay = state.airPlay || {};
  const bonjour = airPlay.bonjour;

  airPlayStatus.textContent = airPlay.error || describeAirPlayStatus(airPlay);
  airPlayEngine.textContent = airPlay.installing
    ? "Downloading..."
    : airPlay.installed
      ? "Installed"
      : "Not installed";
  airPlayBonjour.textContent = !bonjour
    ? "Unknown"
    : bonjour.bundled
      ? "Bundled with engine"
    : bonjour.skipped
      ? "Not needed"
    : bonjour.running
      ? "Running"
    : bonjour.installed
      ? "Installed (stopped)"
      : "Missing - install Bonjour";

  startAirPlayButton.disabled = Boolean(airPlay.running || airPlay.installing || !airPlay.installed);
  stopAirPlayButton.disabled = !airPlay.running;
  setupAirPlayButton.disabled = Boolean(airPlay.installing || airPlay.installed);
  setupAirPlayButton.textContent = airPlay.installing
    ? "Installing..."
    : airPlay.installed
      ? "AirPlay engine installed"
      : "Install AirPlay engine";
}

function renderState(state) {
  currentState = state;
  const canUseStream = Boolean(state.streamReady && state.streamUrl);
  const previewEnabled = Boolean(previewEnabledInput.checked);
  const webRtc = state.webRtc || {};
  const airPlay = state.airPlay || {};
  const airPlayRunning = Boolean(airPlay.running);
  const airPlayMirroring = airPlay.status === "mirroring";
  const webRtcRunning = Boolean(webRtc.running);
  const receiverName = normalizeReceiverName(webRtc.receiverName || receiverNameInput.value);
  const webRtcSenderUrls = Array.isArray(webRtc.senderUrls) ? webRtc.senderUrls : [];
  const senderCandidates = Array.isArray(webRtc.senderCandidates) ? webRtc.senderCandidates : [];
  const preferredSender =
    senderCandidates.find((candidate) => !candidate.warning) ||
    senderCandidates.find((candidate) => candidate.address !== "127.0.0.1");
  const preferredSenderUrl =
    preferredSender?.url || webRtcSenderUrls.find((url) => !url.includes("127.0.0.1")) || webRtcSenderUrls[0] || "";
  const candidateText = senderCandidates.length
    ? senderCandidates
        .filter((candidate) => candidate.address !== "127.0.0.1")
        .slice(0, 4)
        .map((candidate) => `${candidate.warning ? "check " : "use "}${candidate.url}`)
        .join("\n")
    : "Start to list LAN URLs";
  const webRtcClientText = webRtcRunning
    ? `${webRtc.clients?.senders || 0} sender / ${webRtc.clients?.receivers || 0} receiver`
    : "Stopped";
  const hasWebRtcSender = Number(webRtc.clients?.senders || 0) > 0;
  const activeError = state.error || webRtc.error || airPlay.error || "";
  const webRtcPreviewUrl = webRtc.receiverStatsUrl || (webRtc.receiverUrl ? `${webRtc.receiverUrl}?stats=1` : "");
  const canUseWebRtcPreview = Boolean(webRtcRunning && webRtcPreviewUrl);

  commandInput.value = state.command || commandInput.value;
  portInput.value = state.port || portInput.value;
  streamUrl.textContent = state.streamUrl;
  webRtcPortInput.value = webRtc.port || webRtcPortInput.value;
  if (document.activeElement !== receiverNameInput) {
    receiverNameInput.value = receiverName;
  }
  receiverProfileName.textContent = webRtc.receiverProfile?.name || receiverName;
  webRtcReceiverUrl.textContent = webRtc.receiverUrl || "-";
  webRtcSenderUrl.textContent = preferredSenderUrl || "-";
  webRtcSenderCandidates.textContent = candidateText || "-";
  webRtcPeers.textContent = webRtc.error || webRtcClientText;
  renderDeviceOptions(state);
  tunnelStatus.textContent = state.tunnelReady
    ? "Ready"
    : state.tunnelRunning
      ? "Starting"
      : "Stopped";
  startedAt.textContent = formatDate(state.startedAt);

  statusPill.dataset.running = String(Boolean(state.running || webRtcRunning || airPlayRunning));
  statusPill.dataset.error = String(Boolean(activeError));
  statusText.textContent = activeError
    ? "Error"
    : state.running
      ? state.streamReady
        ? "Streaming"
        : "Starting"
    : airPlayMirroring
      ? "Mirroring"
    : webRtcRunning
      ? hasWebRtcSender
        ? "Receiving"
        : "Waiting"
    : airPlayRunning
      ? "Waiting"
      : "Idle";
  stageReceiverName.textContent = receiverName;
  stageStatus.textContent = activeError
    ? "Receiver error"
    : airPlayMirroring
      ? "Mirroring iPhone screen over AirPlay"
    : webRtcRunning
      ? hasWebRtcSender
        ? "Receiving iPhone screen"
        : "Waiting for ReplayMirror"
    : airPlayRunning
      ? "Waiting for iPhone Screen Mirroring"
      : "Receiver stopped";
  stageHint.textContent = airPlayMirroring
    ? "AirPlay mirroring is live in the UxPlay window"
    : webRtcRunning
      ? hasWebRtcSender
        ? "Live preview is active"
        : `${receiverName} is visible on the LAN`
    : airPlayRunning
      ? `Control Center > Screen Mirroring > ${receiverName}`
      : "Receiver offline";

  stopButton.disabled = !state.running;
  startButton.disabled = Boolean(state.running);
  openButton.disabled = !canUseStream;
  copyUrlButton.disabled = !canUseStream;
  obsButton.disabled = !canUseStream;
  startWebRtcButton.disabled = webRtcRunning;
  stopWebRtcButton.disabled = !webRtcRunning;
  openWebRtcButton.disabled = !webRtcRunning;
  copyWebRtcReceiverButton.disabled = !webRtcRunning;
  copyWebRtcSenderButton.disabled = !webRtcRunning;
  receiverNameInput.disabled = webRtcRunning || airPlayRunning;
  renderAirPlay(state);

  const anyReceiverRunning = airPlayRunning || webRtcRunning;
  const busy = Boolean(airPlay.installing);
  mirrorToggleButton.textContent = busy ? "準備中..." : anyReceiverRunning ? "停止" : "スタート";
  mirrorToggleButton.disabled = busy;
  mirrorToggleButton.classList.toggle("running", anyReceiverRunning);
  instructionReceiverName.textContent = receiverName;
  mirrorHint.textContent = activeError
    ? activeError
    : busy
      ? "エンジンをダウンロードしています(約110MB)..."
      : airPlayMirroring
        ? "ミラーリング中です。映像は専用ウィンドウに表示されます。"
        : anyReceiverRunning
          ? "受信待機中。iPhoneから接続してください。"
          : "";

  if (canUseWebRtcPreview && previewEnabled) {
    emptyState.hidden = true;
    streamImage.hidden = true;
    clearStreamSource();
    webRtcPreview.hidden = false;
    setWebRtcPreviewSource(webRtcPreviewUrl);
  } else if (state.running && canUseStream && previewEnabled) {
    emptyState.hidden = true;
    streamImage.hidden = false;
    webRtcPreview.hidden = true;
    clearWebRtcPreviewSource();
    setStreamSource(state.streamUrl);
  } else {
    streamImage.hidden = true;
    clearStreamSource();
    webRtcPreview.hidden = true;
    clearWebRtcPreviewSource();
    emptyState.hidden = false;
    emptyMessage.textContent =
      (canUseWebRtcPreview || (state.running && canUseStream)) && !previewEnabled
        ? "In-app preview is paused."
        : webRtcRunning
          ? `Waiting for video on ${receiverName}.`
        : airPlayMirroring
          ? "AirPlay video is playing in its own window."
        : airPlayRunning
          ? `On the iPhone: Control Center > Screen Mirroring > ${receiverName}.`
          : "No iPhone broadcast connected.";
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

startWebRtcButton.addEventListener("click", async () => {
  const receiverName = normalizeReceiverName(receiverNameInput.value);
  appendLocalLog(`Starting LAN receiver: ${receiverName}.`);
  renderState(
    await window.mirrorPhone.startWebRtc({
      port: webRtcPortInput.value,
      receiverName: receiverName,
    }),
  );
  appendLocalLog(`Receiver profile is active for ${receiverName}.`);
});

stopWebRtcButton.addEventListener("click", async () => {
  appendLocalLog("Stopping LAN receiver.");
  renderState(await window.mirrorPhone.stopWebRtc());
});

openWebRtcButton.addEventListener("click", async () => {
  const result = await window.mirrorPhone.openWebRtcWindow();
  appendLocalLog(`Opened WebRTC capture window: ${result.url}`);
});

copyWebRtcReceiverButton.addEventListener("click", async () => {
  const result = await window.mirrorPhone.copyWebRtcReceiverUrl();
  appendLocalLog(`Copied OBS receiver URL: ${result.url}`);
});

copyWebRtcSenderButton.addEventListener("click", async () => {
  const result = await window.mirrorPhone.copyWebRtcSenderUrl();
  appendLocalLog(`Copied manual iPhone URL: ${result.url}`);
});

mirrorToggleButton.addEventListener("click", async () => {
  const airPlay = currentState?.airPlay || {};
  const webRtc = currentState?.webRtc || {};

  if (airPlay.running || webRtc.running) {
    appendLocalLog("Stopping all receivers.");
    renderState(await window.mirrorPhone.stopAll());
    return;
  }

  appendLocalLog("Starting mirror receivers.");
  renderState(await window.mirrorPhone.startAll());
});

startAirPlayButton.addEventListener("click", async () => {
  const receiverName = normalizeReceiverName(receiverNameInput.value);
  appendLocalLog(`Starting AirPlay receiver: ${receiverName}.`);
  renderState(await window.mirrorPhone.startAirPlay({ name: receiverName }));
});

stopAirPlayButton.addEventListener("click", async () => {
  appendLocalLog("Stopping AirPlay receiver.");
  renderState(await window.mirrorPhone.stopAirPlay());
});

setupAirPlayButton.addEventListener("click", async () => {
  appendLocalLog("Installing the AirPlay engine (UxPlay + GStreamer).");
  renderState(await window.mirrorPhone.setupAirPlay());
});

clearLogButton.addEventListener("click", () => {
  localLog = [];
  renderLog();
});

window.mirrorPhone.onState(renderState);
window.mirrorPhone.getState().then((state) => {
  renderState(state);
});
