const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const {
  DEFAULT_WEBRTC_SIGNAL_PORT,
  WebRtcSignalingServer,
  createSignalUrls,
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
  const urls = createSignalUrls(8787, ["192.168.1.10"]);

  assert.equal(urls.receiverUrl, "http://127.0.0.1:8787/receiver");
  assert.deepEqual(urls.receiverUrls, ["http://127.0.0.1:8787/receiver"]);
  assert.equal(urls.receiverStatsUrl, "http://127.0.0.1:8787/receiver?stats=1");
  assert.deepEqual(urls.receiverStatsUrls, ["http://127.0.0.1:8787/receiver?stats=1"]);
  assert.deepEqual(urls.senderUrls, [
    "ws://192.168.1.10:8787/ws/sender",
    "ws://127.0.0.1:8787/ws/sender",
  ]);
});

test("serves the WebRTC receiver page", async () => {
  const server = new WebRtcSignalingServer({
    rootDir: path.resolve(__dirname, "../src/webrtc"),
  });

  const status = await server.start(0);
  assert.equal(status.running, true);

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
