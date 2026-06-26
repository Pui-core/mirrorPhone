const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const {
  DEFAULT_WEBRTC_SIGNAL_PORT,
  WebRtcSignalingServer,
  createSignalUrls,
  getLocalIPv4Candidates,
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

  const status = await server.start(0);
  assert.equal(status.running, true);
  assert.equal(status.receiverStatsUrl, `${status.receiverUrl}?stats=1`);
  assert.ok(status.senderCandidates.some((candidate) => candidate.address === "127.0.0.1"));

  try {
    const response = await fetch(status.receiverUrl);
    const body = await response.text();

    assert.equal(response.status, 200);
    assert.match(body, /remoteVideo/);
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
