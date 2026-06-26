const remoteVideo = document.getElementById("remoteVideo");
const statusText = document.getElementById("statusText");
const statsText = document.getElementById("statsText");

let socket = null;
let peerConnection = null;
let reconnectTimer = null;
let statsTimer = null;
let renderFps = null;
let decodeFps = null;
let frameCallbackToken = 0;
let messageQueue = Promise.resolve();
let pendingRemoteCandidates = [];

const urlParams = new URLSearchParams(window.location.search);
const statsEnabled = urlParams.get("stats") === "1";

if (statsText) {
  statsText.hidden = !statsEnabled;
}

function setStatus(message, connected = false) {
  statusText.textContent = message;
  statusText.dataset.connected = String(connected);
}

function createSocketUrl() {
  const params = new URLSearchParams(window.location.search);
  const explicitUrl = params.get("ws");

  if (explicitUrl) {
    return explicitUrl;
  }

  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/ws/receiver`;
}

function send(message) {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    return;
  }

  socket.send(JSON.stringify(message));
}

function closePeerConnection() {
  if (!peerConnection) {
    return;
  }

  stopConnectionStats();
  peerConnection.onicecandidate = null;
  peerConnection.ontrack = null;
  peerConnection.onconnectionstatechange = null;
  peerConnection.close();
  peerConnection = null;
  pendingRemoteCandidates = [];
}

function createPeerConnection() {
  closePeerConnection();

  peerConnection = new RTCPeerConnection({
    iceServers: [],
  });

  startConnectionStats();

  peerConnection.onicecandidate = (event) => {
    if (event.candidate) {
      send({
        type: "candidate",
        candidate: event.candidate.toJSON(),
      });
    }
  };

  peerConnection.ontrack = (event) => {
    const stream = event.streams[0] || new MediaStream([event.track]);
    remoteVideo.srcObject = stream;
    startRenderStats();
    setStatus("Receiving ReplayKit WebRTC stream", true);
  };

  peerConnection.onconnectionstatechange = () => {
    const state = peerConnection.connectionState;

    if (state === "connected") {
      setStatus("Receiving ReplayKit WebRTC stream", true);
    } else if (state === "failed" || state === "disconnected") {
      setStatus(`WebRTC ${state}. Waiting for reconnect.`);
    } else {
      setStatus(`WebRTC ${state}`);
    }
  };

  return peerConnection;
}

async function flushPendingRemoteCandidates() {
  if (!peerConnection || !peerConnection.remoteDescription) {
    return;
  }

  const candidates = pendingRemoteCandidates;
  pendingRemoteCandidates = [];

  for (const candidate of candidates) {
    await peerConnection.addIceCandidate(candidate);
  }
}

function formatFps(value) {
  return Number.isFinite(value) ? value.toFixed(1).padStart(4, " ") : " -- ";
}

function updateStatsText() {
  if (!statsEnabled || !statsText) {
    return;
  }

  const width = remoteVideo.videoWidth || 0;
  const height = remoteVideo.videoHeight || 0;
  const size = width && height ? `${width}x${height}` : "waiting";
  const bestFps = Math.max(renderFps || 0, decodeFps || 0);

  statsText.dataset.rate = bestFps >= 55 ? "good" : "low";
  statsText.textContent = `render ${formatFps(renderFps)} fps\n` +
    `decode ${formatFps(decodeFps)} fps\n` +
    size;
}

function startRenderStats() {
  if (!statsEnabled || typeof remoteVideo.requestVideoFrameCallback !== "function") {
    updateStatsText();
    return;
  }

  frameCallbackToken += 1;
  const token = frameCallbackToken;
  let count = 0;
  let lastTime = performance.now();

  const handleFrame = (now) => {
    if (token !== frameCallbackToken) {
      return;
    }

    count += 1;

    if (now - lastTime >= 1000) {
      renderFps = (count * 1000) / (now - lastTime);
      count = 0;
      lastTime = now;
      updateStatsText();
    }

    remoteVideo.requestVideoFrameCallback(handleFrame);
  };

  remoteVideo.requestVideoFrameCallback(handleFrame);
}

function startConnectionStats() {
  if (!statsEnabled || statsTimer) {
    return;
  }

  let lastDecodedFrames = null;
  let lastStatsTime = performance.now();

  statsTimer = setInterval(async () => {
    if (!peerConnection) {
      return;
    }

    const reports = await peerConnection.getStats();
    const now = performance.now();

    for (const report of reports.values()) {
      const isInboundVideo = report.type === "inbound-rtp" &&
        (report.kind === "video" || report.mediaType === "video") &&
        !report.isRemote;

      if (!isInboundVideo) {
        continue;
      }

      if (Number.isFinite(report.framesPerSecond)) {
        decodeFps = report.framesPerSecond;
      } else if (Number.isFinite(report.framesDecoded)) {
        if (lastDecodedFrames !== null) {
          decodeFps = ((report.framesDecoded - lastDecodedFrames) * 1000) / (now - lastStatsTime);
        }

        lastDecodedFrames = report.framesDecoded;
        lastStatsTime = now;
      }

      updateStatsText();
      return;
    }

    updateStatsText();
  }, 1000);

  updateStatsText();
}

function stopConnectionStats() {
  frameCallbackToken += 1;

  if (statsTimer) {
    clearInterval(statsTimer);
    statsTimer = null;
  }

  renderFps = null;
  decodeFps = null;
  updateStatsText();
}

async function handleOffer(message) {
  const peer = createPeerConnection();
  await peer.setRemoteDescription({
    type: "offer",
    sdp: message.sdp,
  });

  const answer = await peer.createAnswer();
  await peer.setLocalDescription(answer);
  await flushPendingRemoteCandidates();

  send({
    type: "answer",
    sdp: answer.sdp,
  });
}

async function handleCandidate(message) {
  if (!message.candidate) {
    return;
  }

  if (!peerConnection || !peerConnection.remoteDescription) {
    pendingRemoteCandidates.push(message.candidate);
    pendingRemoteCandidates = pendingRemoteCandidates.slice(-64);
    return;
  }

  await peerConnection.addIceCandidate(message.candidate);
}

async function handleMessage(event) {
  const message = JSON.parse(event.data);

  if (message.type === "offer") {
    await handleOffer(message);
  } else if (message.type === "candidate") {
    await handleCandidate(message);
  }
}

function scheduleReconnect() {
  if (reconnectTimer) {
    return;
  }

  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, 1200);
}

function connect() {
  const socketUrl = createSocketUrl();
  setStatus(`Connecting to ${socketUrl}`);

  socket = new WebSocket(socketUrl);

  socket.addEventListener("open", () => {
    setStatus("Waiting for ReplayKit sender");
  });

  socket.addEventListener("message", (event) => {
    messageQueue = messageQueue.then(() => handleMessage(event)).catch((error) => {
      setStatus(error.message);
    });
  });

  socket.addEventListener("close", () => {
    closePeerConnection();
    setStatus("Signaling disconnected. Reconnecting.");
    scheduleReconnect();
  });

  socket.addEventListener("error", () => {
    setStatus("Signaling error. Reconnecting.");
  });
}

connect();
