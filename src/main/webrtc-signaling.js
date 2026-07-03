const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { WebSocket, WebSocketServer } = require("ws");

const DEFAULT_WEBRTC_SIGNAL_PORT = 8787;
const DEFAULT_RECEIVER_NAME = "mirrorPhone";
const MIN_PORT = 1024;
const MAX_PORT = 65535;

function normalizeReceiverName(value) {
  const receiverName = String(value || "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 32);

  return receiverName || DEFAULT_RECEIVER_NAME;
}

function normalizeSignalPort(value, { allowZero = false } = {}) {
  const port = Number.parseInt(String(value ?? ""), 10);

  if (allowZero && port === 0) {
    return 0;
  }

  if (!Number.isInteger(port) || port < MIN_PORT || port > MAX_PORT) {
    return DEFAULT_WEBRTC_SIGNAL_PORT;
  }

  return port;
}

function getLocalIPv4Addresses() {
  return getLocalIPv4Candidates().map((candidate) => candidate.address);
}

function parseIPv4(address) {
  const parts = String(address || "")
    .split(".")
    .map((part) => Number.parseInt(part, 10));

  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return null;
  }

  return parts;
}

function isPrivateLanAddress(address) {
  const parts = parseIPv4(address);

  if (!parts) {
    return false;
  }

  return parts[0] === 10 || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) || (parts[0] === 192 && parts[1] === 168);
}

function isLinkLocalAddress(address) {
  const parts = parseIPv4(address);
  return Boolean(parts && parts[0] === 169 && parts[1] === 254);
}

function isCarrierGradeNatAddress(address) {
  const parts = parseIPv4(address);
  return Boolean(parts && parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127);
}

function isVirtualInterfaceName(name) {
  return /(bluetooth|docker|hyper-v|tailscale|utun|virtualbox|vmware|vethernet|wsl|zerotier)/i.test(String(name || ""));
}

function scoreIPv4Candidate(address, name = "") {
  let score = 0;

  if (isPrivateLanAddress(address)) {
    score += 100;
  }

  if (String(address).startsWith("192.168.")) {
    score += 20;
  }

  if (isCarrierGradeNatAddress(address)) {
    score -= 60;
  }

  if (isLinkLocalAddress(address)) {
    score -= 100;
  }

  if (isVirtualInterfaceName(name)) {
    score -= 80;
  }

  return score;
}

function createCandidateWarning(address, name = "") {
  if (isLinkLocalAddress(address)) {
    return "169.254 link-local address. iPhone usually cannot reach this.";
  }

  if (isCarrierGradeNatAddress(address) || /tailscale/i.test(String(name || ""))) {
    return "VPN/Tailscale-style address. Use only if the iPhone is on that network.";
  }

  if (isVirtualInterfaceName(name)) {
    return "Virtual adapter address. It is usually not reachable from the iPhone Wi-Fi.";
  }

  return "";
}

function normalizeIPv4Candidate(value) {
  const address = typeof value === "string" ? value : value?.address;
  const name = typeof value === "string" ? "" : value?.name || "";

  if (!address || !parseIPv4(address)) {
    return null;
  }

  const warning = createCandidateWarning(address, name);

  return {
    address,
    name,
    label: name ? `${address} (${name})` : address,
    priority: scoreIPv4Candidate(address, name),
    warning,
  };
}

function getLocalIPv4Candidates(networkInterfaces = os.networkInterfaces()) {
  const candidates = [];

  for (const [name, entries] of Object.entries(networkInterfaces)) {
    for (const entry of entries || []) {
      if (!entry || entry.internal || (entry.family !== "IPv4" && entry.family !== 4)) {
        continue;
      }

      const candidate = normalizeIPv4Candidate({ address: entry.address, name });

      if (candidate) {
        candidates.push(candidate);
      }
    }
  }

  return candidates.sort((left, right) => {
    if (right.priority !== left.priority) {
      return right.priority - left.priority;
    }

    return left.address.localeCompare(right.address);
  });
}

function createSignalUrls(port, addresses = getLocalIPv4Candidates()) {
  const normalizedPort = normalizeSignalPort(port, { allowZero: true });
  const receiverUrls = [`http://127.0.0.1:${normalizedPort}/receiver`];
  const receiverStatsUrls = receiverUrls.map((url) => `${url}?stats=1`);
  const senderCandidates = addresses
    .map((address) => normalizeIPv4Candidate(address))
    .filter(Boolean)
    .sort((left, right) => {
      if (right.priority !== left.priority) {
        return right.priority - left.priority;
      }

      return left.address.localeCompare(right.address);
    })
    .map((candidate) => ({
      ...candidate,
      url: `ws://${candidate.address}:${normalizedPort}/ws/sender`,
      healthUrl: `http://${candidate.address}:${normalizedPort}/health`,
    }));
  const senderUrls = senderCandidates.map((candidate) => candidate.url);

  senderUrls.push(`ws://127.0.0.1:${normalizedPort}/ws/sender`);
  senderCandidates.push({
    address: "127.0.0.1",
    name: "localhost",
    label: "127.0.0.1 (same PC only)",
    priority: -200,
    warning: "Only works on the Windows PC, not from the iPhone.",
    url: `ws://127.0.0.1:${normalizedPort}/ws/sender`,
    healthUrl: `http://127.0.0.1:${normalizedPort}/health`,
  });

  return {
    receiverUrl: receiverUrls[0],
    receiverUrls,
    receiverStatsUrl: receiverStatsUrls[0],
    receiverStatsUrls,
    senderCandidates,
    senderUrls,
  };
}

function createPortInUseMessage(port, healthStatus = null) {
  const normalizedPort = normalizeSignalPort(port, { allowZero: true });
  const profile = healthStatus?.receiverProfile;
  const receiverName = profile?.name || healthStatus?.receiverName || "";
  const isMirrorPhone = profile?.kind === "mirrorphone-replaykit" || Boolean(healthStatus?.receiverName);

  if (isMirrorPhone) {
    const label = receiverName ? ` ("${receiverName}")` : "";
    return (
      `Port ${normalizedPort} is already used by another mirrorPhone receiver${label} on this PC. ` +
      "Close the duplicate mirrorPhone window and use the instance that is already running."
    );
  }

  return (
    `Port ${normalizedPort} is already used by another application. ` +
    "Close that application or choose a different signal port."
  );
}

function createReceiverProfile({
  receiverName = DEFAULT_RECEIVER_NAME,
  port = DEFAULT_WEBRTC_SIGNAL_PORT,
  running = false,
  clients = { senders: 0, receivers: 0 },
  urls = createSignalUrls(port),
} = {}) {
  const normalizedName = normalizeReceiverName(receiverName);
  const hasSender = Number(clients.senders || 0) > 0;
  const hasReceiver = Number(clients.receivers || 0) > 0;
  const status = !running ? "stopped" : hasSender ? "receiving" : "waiting";

  return {
    name: normalizedName,
    kind: "mirrorphone-replaykit",
    transport: "lan-webrtc",
    status,
    platform: process.platform,
    arch: process.arch,
    endpoints: {
      health: `http://127.0.0.1:${normalizeSignalPort(port, { allowZero: true })}/health`,
      receiver: urls.receiverUrl,
      receiverStats: urls.receiverStatsUrl,
      sender: urls.senderUrls[0] || "",
    },
    capabilities: {
      video: true,
      audio: false,
      remoteControl: false,
      obsBrowserSource: true,
      replayKitBroadcast: true,
    },
    clients: {
      senders: clients.senders || 0,
      receivers: clients.receivers || 0,
      hasSender,
      hasReceiver,
    },
  };
}

class WebRtcSignalingServer {
  constructor({
    rootDir = path.resolve(__dirname, "../webrtc"),
    receiverName = DEFAULT_RECEIVER_NAME,
    onEvent = () => {},
  } = {}) {
    this.rootDir = rootDir;
    this.onEvent = onEvent;
    this.httpServer = null;
    this.wsServer = null;
    this.clients = new Map();
    this.senderBacklog = [];
    this.nextClientId = 1;
    this.port = DEFAULT_WEBRTC_SIGNAL_PORT;
    this.receiverName = normalizeReceiverName(receiverName);
  }

  async start(port = DEFAULT_WEBRTC_SIGNAL_PORT, options = {}) {
    this.receiverName = normalizeReceiverName(options.receiverName || this.receiverName);

    if (this.httpServer) {
      return this.status();
    }

    this.port = normalizeSignalPort(port, { allowZero: true });
    this.wsServer = new WebSocketServer({ noServer: true });
    this.httpServer = http.createServer((request, response) => this.handleHttpRequest(request, response));
    this.httpServer.on("upgrade", (request, socket, head) => this.handleUpgrade(request, socket, head));

    await new Promise((resolve, reject) => {
      const handleError = (error) => {
        this.httpServer = null;
        this.wsServer = null;
        reject(error);
      };

      this.httpServer.once("error", handleError);
      this.httpServer.listen(this.port, "0.0.0.0", () => {
        this.httpServer.off("error", handleError);
        const address = this.httpServer.address();
        this.port = typeof address === "object" && address ? address.port : this.port;
        this.emit("log", `WebRTC signaling server listening on port ${this.port}.`);
        resolve();
      });
    });

    this.emit("status", this.status());
    return this.status();
  }

  async stop() {
    if (!this.httpServer) {
      return this.status();
    }

    for (const client of this.clients.keys()) {
      client.close();
    }

    this.clients.clear();
    this.senderBacklog = [];

    await new Promise((resolve) => {
      this.wsServer.close(() => {
        this.httpServer.close(() => resolve());
      });
    });

    this.httpServer = null;
    this.wsServer = null;
    this.emit("log", "WebRTC signaling server stopped.");
    this.emit("status", this.status());
    return this.status();
  }

  status() {
    const urls = createSignalUrls(this.port);
    const clients = this.clientCounts();
    const receiverProfile = createReceiverProfile({
      receiverName: this.receiverName,
      port: this.port,
      running: Boolean(this.httpServer),
      clients,
      urls,
    });

    return {
      running: Boolean(this.httpServer),
      port: this.port,
      clients,
      receiverName: this.receiverName,
      receiverProfile,
      receiverUrl: urls.receiverUrl,
      receiverUrls: urls.receiverUrls,
      receiverStatsUrl: urls.receiverStatsUrl,
      receiverStatsUrls: urls.receiverStatsUrls,
      senderCandidates: urls.senderCandidates,
      senderUrls: urls.senderUrls,
    };
  }

  clientCounts() {
    let senders = 0;
    let receivers = 0;

    for (const client of this.clients.values()) {
      if (client.role === "sender") {
        senders += 1;
      } else if (client.role === "receiver") {
        receivers += 1;
      }
    }

    return { senders, receivers };
  }

  handleHttpRequest(request, response) {
    const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);

    if (url.pathname === "/" || url.pathname === "/receiver") {
      this.serveFile(response, "receiver.html", "text/html; charset=utf-8");
      return;
    }

    if (url.pathname === "/receiver.js") {
      this.serveFile(response, "receiver.js", "text/javascript; charset=utf-8");
      return;
    }

    if (url.pathname === "/receiver.css") {
      this.serveFile(response, "receiver.css", "text/css; charset=utf-8");
      return;
    }

    if (url.pathname === "/health") {
      this.sendJson(response, this.status());
      return;
    }

    response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
    response.end("Not found");
  }

  handleUpgrade(request, socket, head) {
    const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
    const role = url.pathname === "/ws/sender" ? "sender" : url.pathname === "/ws/receiver" ? "receiver" : "";

    if (!role) {
      socket.destroy();
      return;
    }

    this.wsServer.handleUpgrade(request, socket, head, (websocket) => {
      this.registerClient(websocket, role);
    });
  }

  registerClient(websocket, role) {
    const id = this.nextClientId;
    this.nextClientId += 1;
    this.clients.set(websocket, { id, role });

    if (role === "sender") {
      this.senderBacklog = [];
    }

    this.emit("log", `${role}#${id} connected.`);
    this.emit("status", this.status());
    this.replayBacklog(websocket, role, id);

    websocket.on("message", (payload) => {
      this.relayMessage(websocket, payload);
    });

    websocket.on("close", () => {
      const client = this.clients.get(websocket);
      this.clients.delete(websocket);

      if (client) {
        this.emit("log", `${client.role}#${client.id} disconnected.`);
      }

      if (client?.role === "sender" && this.clientCounts().senders === 0) {
        this.senderBacklog = [];
      }

      this.emit("status", this.status());
    });
  }

  relayMessage(senderSocket, payload) {
    const sender = this.clients.get(senderSocket);

    if (!sender) {
      return;
    }

    let message;

    try {
      message = JSON.parse(String(payload));
    } catch {
      this.emit("log", `Ignored invalid signaling payload from ${sender.role}#${sender.id}.`);
      return;
    }

    this.cacheSignalingMessage(sender, message);

    const targetRole = sender.role === "sender" ? "receiver" : "sender";
    const data = JSON.stringify({
      ...message,
      fromRole: sender.role,
      fromId: sender.id,
    });

    let delivered = 0;

    for (const [clientSocket, client] of this.clients.entries()) {
      if (client.role !== targetRole || clientSocket.readyState !== WebSocket.OPEN) {
        continue;
      }

      clientSocket.send(data);
      delivered += 1;
    }

    this.emit("signal", {
      type: String(message.type || "unknown"),
      from: `${sender.role}#${sender.id}`,
      to: targetRole,
      delivered,
    });
  }

  cacheSignalingMessage(sender, message) {
    if (sender.role !== "sender") {
      return;
    }

    const type = String(message.type || "");

    if (type === "offer") {
      this.senderBacklog = [];
    }

    if (type !== "offer" && type !== "candidate") {
      return;
    }

    this.senderBacklog.push({
      ...message,
      fromRole: sender.role,
      fromId: sender.id,
    });
    this.senderBacklog = this.senderBacklog.slice(-32);
  }

  replayBacklog(websocket, role, id) {
    if (role !== "receiver" || !this.senderBacklog.length || websocket.readyState !== WebSocket.OPEN) {
      return;
    }

    for (const message of this.senderBacklog) {
      websocket.send(JSON.stringify(message));
    }

    this.emit("log", `Replayed ${this.senderBacklog.length} sender signaling message(s) to receiver#${id}.`);
  }

  serveFile(response, fileName, contentType) {
    const filePath = path.join(this.rootDir, fileName);

    try {
      response.writeHead(200, {
        "cache-control": "no-store",
        "content-type": contentType,
      });
      response.end(fs.readFileSync(filePath));
    } catch (error) {
      response.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      response.end(error.message);
    }
  }

  sendJson(response, value) {
    response.writeHead(200, {
      "cache-control": "no-store",
      "content-type": "application/json; charset=utf-8",
    });
    response.end(JSON.stringify(value));
  }

  emit(type, payload) {
    this.onEvent({ type, payload });
  }
}

module.exports = {
  DEFAULT_RECEIVER_NAME,
  DEFAULT_WEBRTC_SIGNAL_PORT,
  WebRtcSignalingServer,
  createPortInUseMessage,
  createReceiverProfile,
  createSignalUrls,
  getLocalIPv4Candidates,
  getLocalIPv4Addresses,
  normalizeReceiverName,
  normalizeSignalPort,
};
