const remoteVideo = document.getElementById("remoteVideo");
const statusText = document.getElementById("statusText");

let socket = null;
let peerConnection = null;
let reconnectTimer = null;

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

  peerConnection.onicecandidate = null;
  peerConnection.ontrack = null;
  peerConnection.onconnectionstatechange = null;
  peerConnection.close();
  peerConnection = null;
}

function createPeerConnection() {
  closePeerConnection();

  peerConnection = new RTCPeerConnection({
    iceServers: [],
  });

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

async function handleOffer(message) {
  const peer = createPeerConnection();
  await peer.setRemoteDescription({
    type: "offer",
    sdp: message.sdp,
  });

  const answer = await peer.createAnswer();
  await peer.setLocalDescription(answer);

  send({
    type: "answer",
    sdp: answer.sdp,
  });
}

async function handleCandidate(message) {
  if (!peerConnection || !message.candidate) {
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
    handleMessage(event).catch((error) => {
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
