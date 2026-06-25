const test = require("node:test");
const assert = require("node:assert/strict");
const {
  DEFAULT_COMMAND,
  DEFAULT_PORT,
  buildDeviceListArgs,
  buildStreamArgs,
  createStreamUrl,
  normalizeCommand,
  normalizePort,
} = require("../src/main/go-ios");

test("normalizes go-ios command", () => {
  assert.equal(normalizeCommand(""), DEFAULT_COMMAND);
  assert.equal(normalizeCommand("  C:/tools/ios.exe  "), "C:/tools/ios.exe");
});

test("normalizes stream ports", () => {
  assert.equal(normalizePort("3344"), 3344);
  assert.equal(normalizePort("80"), DEFAULT_PORT);
  assert.equal(normalizePort("70000"), DEFAULT_PORT);
  assert.equal(normalizePort("not-a-port"), DEFAULT_PORT);
});

test("builds go-ios screenshot stream arguments", () => {
  assert.deepEqual(buildStreamArgs("5555"), ["screenshot", "--stream", "--port=5555"]);
});

test("builds device check arguments", () => {
  assert.deepEqual(buildDeviceListArgs(), ["list"]);
});

test("creates local stream URL", () => {
  assert.equal(createStreamUrl("4444"), "http://127.0.0.1:4444/");
});

