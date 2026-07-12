const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const {
  DEFAULT_RECEIVER_NAME,
  DEFAULT_WEBRTC_SIGNAL_PORT,
  WebRtcSignalingServer,
  createPortInUseMessage,
  createReceiverProfile,
  createSignalUrls,
  getLocalIPv4Candidates,
  normalizeReceiverName,
  normalizeSignalPort,
} = require("../src/main/webrtc-signaling");
const { WebSocket } = require("ws");

test("normalizes WebRTC signaling ports", () => {
  assert.equal(normalizeSignalPort("8787"), 8787);
  assert.equal(normalizeSignalPort("bad"), DEFAULT_WEBRTC_SIGNAL_PORT);
  assert.equal(normalizeSignalPort("80"), DEFAULT_WEBRTC_SIGNAL_PORT);
  assert.equal(normalizeSignalPort("0"), DEFAULT_WEBRTC_SIGNAL_PORT);
  assert.equal(normalizeSignalPort("0", { allowZero: true }), 0);
});

test("normalizes receiver names for the LAN profile", () => {
  assert.equal(normalizeReceiverName(" Living Room Mirror "), "Living Room Mirror");
  assert.equal(normalizeReceiverName(""), DEFAULT_RECEIVER_NAME);
  assert.equal(normalizeReceiverName("x".repeat(40)).length, 32);
});

test("creates WebRTC receiver and sender URLs", () => {
  const urls = createSignalUrls(8787, ["100.117.96.28", "172.27.208.1", "192.168.1.10"]);

  assert.equal(urls.receiverUrl, "http://127.0.0.1:8787/receiver");
  assert.deepEqual(urls.receiverUrls, ["http://127.0.0.1:8787/receiver"]);
  assert.equal(urls.receiverStatsUrl, "http://127.0.0.1:8787/receiver?stats=1");
  assert.deepEqual(urls.receiverStatsUrls, ["http://127.0.0.1:8787/receiver?stats=1"]);
  assert.deepEqual(urls.senderUrls, [
    "ws://192.168.1.10:8787/ws/sender",
    "ws://172.27.208.1:8787/ws/sender",
    "ws://100.117.96.28:8787/ws/sender",
    "ws://127.0.0.1:8787/ws/sender",
  ]);
  assert.equal(urls.senderCandidates[0].address, "192.168.1.10");
  assert.equal(urls.senderCandidates.at(-1).address, "127.0.0.1");
});

test("creates a LonelyScreen-style receiver profile", () => {
  const urls = createSignalUrls(8787, ["192.168.1.10"]);
  const profile = createReceiverProfile({
    receiverName: "Studio Receiver",
    port: 8787,
    running: true,
    clients: { senders: 1, receivers: 1 },
    urls,
  });

  assert.equal(profile.name, "Studio Receiver");
  assert.equal(profile.kind, "mirrorphone-replaykit");
  assert.equal(profile.transport, "lan-webrtc");
  assert.equal(profile.status, "receiving");
  assert.equal(profile.capabilities.obsBrowserSource, true);
  assert.equal(profile.capabilities.remoteControl, false);
  assert.equal(profile.endpoints.sender, "ws://192.168.1.10:8787/ws/sender");
});

test("explains EADDRINUSE conflicts in receiver terms", () => {
  const duplicate = createPortInUseMessage(8787, {
    receiverProfile: { kind: "mirrorphone-replaykit", name: "mirrorPhone" },
  });
  assert.match(duplicate, /another mirrorPhone receiver \("mirrorPhone"\)/);
  assert.match(duplicate, /Close the duplicate mirrorPhone window/);

  const legacy = createPortInUseMessage("8787", { receiverName: "Studio" });
  assert.match(legacy, /another mirrorPhone receiver \("Studio"\)/);

  const foreign = createPortInUseMessage(8787, null);
  assert.match(foreign, /Port 8787 is already used by another application/);
  assert.match(foreign, /different signal port/);
});

test("prioritizes physical LAN IPv4 candidates over virtual adapters", () => {
  const candidates = getLocalIPv4Candidates({
    "vEthernet (WSL)": [{ family: "IPv4", internal: false, address: "172.27.208.1" }],
    Tailscale: [{ family: "IPv4", internal: false, address: "100.117.96.28" }],
    Ethernet: [{ family: "IPv4", internal: false, address: "192.168.11.2" }],
    "VirtualBox Host-Only": [{ family: "IPv4", internal: false, address: "169.254.151.105" }],
    Loopback: [{ family: "IPv4", internal: true, address: "127.0.0.1" }],
  });

  assert.deepEqual(
    candidates.map((candidate) => candidate.address),
    ["192.168.11.2", "172.27.208.1", "100.117.96.28", "169.254.151.105"],
  );
  assert.equal(candidates[0].warning, "");
  assert.match(candidates[1].warning, /Virtual adapter/);
  assert.match(candidates[2].warning, /VPN/);
});

test("serves the WebRTC receiver page", async () => {
  const server = new WebRtcSignalingServer({
    rootDir: path.resolve(__dirname, "../src/webrtc"),
  });

  const status = await server.start(0, { receiverName: "Desk Mirror" });
  assert.equal(status.running, true);
  assert.equal(status.receiverName, "Desk Mirror");
  assert.equal(status.receiverProfile.name, "Desk Mirror");
  assert.equal(status.receiverStatsUrl, `${status.receiverUrl}?stats=1`);
  assert.ok(status.senderCandidates.some((candidate) => candidate.address === "127.0.0.1"));

  try {
    const response = await fetch(status.receiverUrl);
    const body = await response.text();

    assert.equal(response.status, 200);
    assert.match(body, /remoteVideo/);

    const health = await fetch(`http://127.0.0.1:${status.port}/health`);
    const healthBody = await health.json();
    assert.equal(healthBody.receiverName, "Desk Mirror");
    assert.equal(healthBody.receiverProfile.kind, "mirrorphone-replaykit");
  } finally {
    await server.stop();
  }
});

test("relays signaling messages between sender and receiver", async () => {
  const server = new WebRtcSignalingServer({
    rootDir: path.resolve(__dirname, "../src/webrtc"),
  });

  const status = await server.start(0);
  const senderUrl = `ws://127.0.0.1:${status.port}/ws/sender`;
  const receiverUrl = `ws://127.0.0.1:${status.port}/ws/receiver`;
  const sender = new WebSocket(senderUrl);
  const receiver = new WebSocket(receiverUrl);

  try {
    await Promise.all([waitForOpen(sender), waitForOpen(receiver)]);

    const received = waitForMessage(receiver);
    sender.send(JSON.stringify({ type: "offer", sdp: "fake-sdp" }));

    const message = await received;
    assert.equal(message.type, "offer");
    assert.equal(message.sdp, "fake-sdp");
    assert.equal(message.fromRole, "sender");
  } finally {
    sender.close();
    receiver.close();
    await server.stop();
  }
});

test("replays sender offer when receiver connects after broadcast starts", async () => {
  const server = new WebRtcSignalingServer({
    rootDir: path.resolve(__dirname, "../src/webrtc"),
  });

  const status = await server.start(0);
  const senderUrl = `ws://127.0.0.1:${status.port}/ws/sender`;
  const receiverUrl = `ws://127.0.0.1:${status.port}/ws/receiver`;
  const sender = new WebSocket(senderUrl);
  let receiver;

  try {
    await waitForOpen(sender);
    sender.send(JSON.stringify({ type: "offer", sdp: "late-receiver-offer" }));

    receiver = new WebSocket(receiverUrl);
    const replayedMessage = waitForMessage(receiver);
    await waitForOpen(receiver);

    const message = await replayedMessage;
    assert.equal(message.type, "offer");
    assert.equal(message.sdp, "late-receiver-offer");
    assert.equal(message.fromRole, "sender");
  } finally {
    sender.close();
    receiver?.close();
    await server.stop();
  }
});

function waitForOpen(socket) {
  return new Promise((resolve, reject) => {
    socket.once("open", resolve);
    socket.once("error", reject);
  });
}

function waitForMessage(socket) {
  return new Promise((resolve, reject) => {
    socket.once("message", (payload) => {
      try {
        resolve(JSON.parse(String(payload)));
      } catch (error) {
        reject(error);
      }
    });
    socket.once("error", reject);
  });
}
