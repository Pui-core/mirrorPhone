const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  DEFAULT_COMMAND,
  DEFAULT_PORT,
  buildDeviceNameArgs,
  buildDeviceListArgs,
  buildStreamArgs,
  buildTunnelListArgs,
  buildTunnelStartArgs,
  createStreamUrl,
  findBundledGoIosCommand,
  normalizeUdid,
  normalizeCommand,
  normalizePort,
  parseDeviceList,
  parseDeviceName,
  parseUsbIpdList,
} = require("../src/main/go-ios");

test("normalizes go-ios command", () => {
  assert.equal(normalizeCommand(""), DEFAULT_COMMAND);
  assert.equal(normalizeCommand("ios"), DEFAULT_COMMAND);
  assert.equal(normalizeCommand("  C:/tools/ios.exe  "), "C:/tools/ios.exe");
});

test("finds bundled go-ios command", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mirrorphone-go-ios-"));
  const goIosDir = path.join(tmp, "vendor", "go-ios");
  const goIosPath = path.join(goIosDir, "ios.exe");

  fs.mkdirSync(goIosDir, { recursive: true });
  fs.writeFileSync(goIosPath, "");

  try {
    assert.equal(findBundledGoIosCommand(tmp), goIosPath);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("normalizes stream ports", () => {
  assert.equal(normalizePort("3344"), 3344);
  assert.equal(normalizePort("80"), DEFAULT_PORT);
  assert.equal(normalizePort("70000"), DEFAULT_PORT);
  assert.equal(normalizePort("not-a-port"), DEFAULT_PORT);
});

test("normalizes device udid", () => {
  assert.equal(normalizeUdid(" 00008020-000A052014F1002E "), "00008020-000A052014F1002E");
  assert.equal(normalizeUdid(""), "");
});

test("builds go-ios screenshot stream arguments", () => {
  assert.deepEqual(buildStreamArgs("5555"), ["screenshot", "--stream", "--port=5555"]);
  assert.deepEqual(buildStreamArgs("5555", "device-1"), [
    "--udid=device-1",
    "screenshot",
    "--stream",
    "--port=5555",
  ]);
});

test("builds device check arguments", () => {
  assert.deepEqual(buildDeviceListArgs(), ["list"]);
  assert.deepEqual(buildDeviceListArgs({ details: true }), ["list", "--details"]);
  assert.deepEqual(buildDeviceNameArgs("device-1"), ["--udid=device-1", "devicename"]);
});

test("builds userspace tunnel arguments", () => {
  assert.deepEqual(buildTunnelStartArgs("C:/pair-records"), [
    "tunnel",
    "start",
    "--userspace",
    "--pair-record-path=C:/pair-records",
  ]);
  assert.deepEqual(buildTunnelStartArgs("C:/pair-records", "device-1"), [
    "--udid=device-1",
    "tunnel",
    "start",
    "--userspace",
    "--pair-record-path=C:/pair-records",
  ]);
});

test("builds tunnel list arguments", () => {
  assert.deepEqual(buildTunnelListArgs(), ["tunnel", "ls", "--nojson"]);
  assert.deepEqual(buildTunnelListArgs("device-1"), [
    "--udid=device-1",
    "tunnel",
    "ls",
    "--nojson",
  ]);
});

test("creates local stream URL", () => {
  assert.equal(createStreamUrl("4444"), "http://127.0.0.1:4444/");
});

test("parses go-ios device list output", () => {
  assert.deepEqual(parseDeviceList('{"deviceList":["device-1"]}'), [
    {
      udid: "device-1",
      name: "",
      productName: "",
      productType: "",
      productVersion: "",
      connectionType: "",
      label: "iPhone / device-1",
    },
  ]);

  assert.deepEqual(
    parseDeviceList(
      '{"deviceList":[{"Udid":"device-2","ProductType":"iPhone11,6","ProductVersion":"18.4.1","ConnectionType":"USB"}]}',
    ),
    [
      {
        udid: "device-2",
        name: "",
        productName: "",
        productType: "iPhone11,6",
        productVersion: "18.4.1",
        connectionType: "USB",
        label: "iPhone11,6 / iOS 18.4.1 / device-2",
      },
    ],
  );
});

test("parses go-ios device name output", () => {
  assert.equal(parseDeviceName('{"devicename":"My iPhone"}'), "My iPhone");
});

test("parses usbipd apple device sharing state", () => {
  const output = [
    "Connected:",
    "BUSID  VID:PID    DEVICE                                                        STATE",
    "1-1    05ac:12a8  Apple Mobile Device USB Composite Device                      Not shared",
    "4-2    05ac:12a8  Apple Mobile Device USB Composite Device                      Shared (forced)",
    "5-1    0499:170d  AG06/AG03, Line (5- AG06/AG03)                                Not shared",
  ].join("\n");

  assert.deepEqual(parseUsbIpdList(output), [
    {
      busid: "1-1",
      vidpid: "05ac:12a8",
      device: "Apple Mobile Device USB Composite Device",
      state: "Not shared",
    },
    {
      busid: "4-2",
      vidpid: "05ac:12a8",
      device: "Apple Mobile Device USB Composite Device",
      state: "Shared (forced)",
    },
  ]);
});
