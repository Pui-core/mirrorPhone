const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { WebSocket, WebSocketServer } = require("ws");

const DEFAULT_WEBRTC_SIGNAL_PORT = 8787;
const MIN_PORT = 1024;
const MAX_PORT = 65535;

function normalizeSignalPort(value, { allowZero = false } = {}) {
  const port = Number.parseInt(String(value || ""), 10);

  if (allowZero && port === 0) {
    return 0;
  }

  if (!Number.isInteger(port) || port < MIN_PORT || port > MAX_PORT) {
    return DEFAULT_WEBRTC_SIGNAL_PORT;
  }

  return port;
}

function getLocalIPv4Addresses() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((entry) => entry && entry.family === "IPv4" && !entry.internal)
    .map((entry) => entry.address)
    .filter(Boolean)
    .sort();
}

function createSignalUrls(port, addresses = getLocalIPv4Addresses()) {
  const normalizedPort = normalizeSignalPort(port, { allowZero: true });
  const receiverUrls = [`http://127.0.0.1:${normalizedPort}/receiver`];
  const receiverStatsUrls = receiverUrls.map((url) => `${url}?stats=1`);
  const senderUrls = addresses.map((address) => `ws://${address}:${normalizedPort}/ws/sender`);

  senderUrls.push(`ws://127.0.0.1:${normalizedPort}/ws/sender`);

  return {
    receiverUrl: receiverUrls[0],
    receiverUrls,
    receiverStatsUrl: receiverStatsUrls[0],
    receiverStatsUrls,
    senderUrls,
  };
}

class WebRtcSignalingServer {
  constructor({ rootDir = path.resolve(__dirname, "../webrtc"), onEvent = () => {} } = {}) {
    this.rootDir = rootDir;
    this.onEvent = onEvent;
    this.httpServer = null;
    this.wsServer = null;
    this.clients = new Map();
    this.nextClientId = 1;
    this.port = DEFAULT_WEBRTC_SIGNAL_PORT;
  }

  async start(port = DEFAULT_WEBRTC_SIGNAL_PORT) {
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

    return {
      running: Boolean(this.httpServer),
      port: this.port,
      clients,
      receiverUrl: urls.receiverUrl,
      receiverUrls: urls.receiverUrls,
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
    this.emit("log", `${role}#${id} connected.`);
    this.emit("status", this.status());

    websocket.on("message", (payload) => {
      this.relayMessage(websocket, payload);
    });

    websocket.on("close", () => {
      const client = this.clients.get(websocket);
      this.clients.delete(websocket);

      if (client) {
        this.emit("log", `${client.role}#${client.id} disconnected.`);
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
  DEFAULT_WEBRTC_SIGNAL_PORT,
  WebRtcSignalingServer,
  createSignalUrls,
  getLocalIPv4Addresses,
  normalizeSignalPort,
};
