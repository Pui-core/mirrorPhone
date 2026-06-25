const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_PORT = 3344;
const MIN_PORT = 1024;
const MAX_PORT = 65535;

function findBundledGoIosCommand(appRoot = path.resolve(__dirname, "../..")) {
  const candidates = [
    path.join(appRoot, "vendor", "go-ios", "ios.exe"),
    path.join(appRoot, "vendor", "go-ios", "ios"),
  ];

  return candidates.find((candidate) => fs.existsSync(candidate)) || "";
}

const DEFAULT_COMMAND = process.env.MIRRORPHONE_IOS_COMMAND || findBundledGoIosCommand() || "ios";

function normalizeCommand(value) {
  const command = String(value || "").trim();

  if (!command || (command === "ios" && DEFAULT_COMMAND !== "ios")) {
    return DEFAULT_COMMAND;
  }

  return command;
}

function normalizePort(value) {
  const port = Number.parseInt(String(value || ""), 10);

  if (!Number.isInteger(port) || port < MIN_PORT || port > MAX_PORT) {
    return DEFAULT_PORT;
  }

  return port;
}

function normalizeUdid(value) {
  return String(value || "").trim();
}

function withUdid(args, udid) {
  const normalizedUdid = normalizeUdid(udid);

  if (!normalizedUdid) {
    return args;
  }

  return [`--udid=${normalizedUdid}`, ...args];
}

function buildStreamArgs(port, udid = "") {
  return withUdid(["screenshot", "--stream", `--port=${normalizePort(port)}`], udid);
}

function buildTunnelStartArgs(pairRecordPath, udid = "") {
  const args = ["tunnel", "start", "--userspace"];

  if (pairRecordPath) {
    args.push(`--pair-record-path=${pairRecordPath}`);
  }

  return withUdid(args, udid);
}

function buildTunnelListArgs(udid = "") {
  return withUdid(["tunnel", "ls", "--nojson"], udid);
}

function buildDeviceListArgs({ details = false } = {}) {
  return details ? ["list", "--details"] : ["list"];
}

function buildDeviceNameArgs(udid) {
  return withUdid(["devicename"], udid);
}

function createStreamUrl(port) {
  return `http://127.0.0.1:${normalizePort(port)}/`;
}

function createDeviceLabel(device) {
  const name = device.name || device.productType || "iPhone";
  const version = device.productVersion ? `iOS ${device.productVersion}` : "";
  const shortUdid =
    device.udid && device.udid.length > 18
      ? `${device.udid.slice(0, 8)}...${device.udid.slice(-6)}`
      : device.udid;

  return [name, version, shortUdid].filter(Boolean).join(" / ");
}

function parseDeviceList(output) {
  const parsed = JSON.parse(String(output || "{}"));
  const rawDevices = Array.isArray(parsed.deviceList) ? parsed.deviceList : [];

  return rawDevices
    .map((entry) => {
      if (typeof entry === "string") {
        return {
          udid: entry,
          name: "",
          productName: "",
          productType: "",
          productVersion: "",
          connectionType: "",
        };
      }

      if (!entry || typeof entry !== "object") {
        return null;
      }

      return {
        udid: String(entry.Udid || entry.udid || entry.SerialNumber || "").trim(),
        name: String(entry.DeviceName || entry.Name || entry.deviceName || "").trim(),
        productName: String(entry.ProductName || "").trim(),
        productType: String(entry.ProductType || "").trim(),
        productVersion: String(entry.ProductVersion || "").trim(),
        connectionType: String(entry.ConnectionType || "").trim(),
      };
    })
    .filter((device) => device?.udid)
    .map((device) => ({
      ...device,
      label: createDeviceLabel(device),
    }));
}

function parseDeviceName(output) {
  const parsed = JSON.parse(String(output || "{}"));
  return String(parsed.devicename || parsed.deviceName || "").trim();
}

function parseUsbIpdList(output) {
  return String(output || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .map((line) => {
      const match = line.match(/^(\S+)\s+(05ac:[0-9a-f]{4})\s+(.+?)\s{2,}(.+)$/i);

      if (!match) {
        return null;
      }

      return {
        busid: match[1],
        vidpid: match[2].toLowerCase(),
        device: match[3].trim(),
        state: match[4].trim(),
      };
    })
    .filter(Boolean);
}

module.exports = {
  DEFAULT_COMMAND,
  DEFAULT_PORT,
  buildDeviceNameArgs,
  buildDeviceListArgs,
  buildStreamArgs,
  buildTunnelListArgs,
  buildTunnelStartArgs,
  createDeviceLabel,
  createStreamUrl,
  findBundledGoIosCommand,
  normalizeUdid,
  normalizeCommand,
  normalizePort,
  parseDeviceList,
  parseDeviceName,
  parseUsbIpdList,
};
