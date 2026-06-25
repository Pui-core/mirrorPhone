const DEFAULT_COMMAND = process.env.MIRRORPHONE_IOS_COMMAND || "ios";
const DEFAULT_PORT = 3344;
const MIN_PORT = 1024;
const MAX_PORT = 65535;

function normalizeCommand(value) {
  const command = String(value || "").trim();
  return command || DEFAULT_COMMAND;
}

function normalizePort(value) {
  const port = Number.parseInt(String(value || ""), 10);

  if (!Number.isInteger(port) || port < MIN_PORT || port > MAX_PORT) {
    return DEFAULT_PORT;
  }

  return port;
}

function buildStreamArgs(port) {
  return ["screenshot", "--stream", `--port=${normalizePort(port)}`];
}

function buildTunnelStartArgs(pairRecordPath) {
  const args = ["tunnel", "start", "--userspace"];

  if (pairRecordPath) {
    args.push(`--pair-record-path=${pairRecordPath}`);
  }

  return args;
}

function buildTunnelListArgs() {
  return ["tunnel", "ls", "--nojson"];
}

function buildDeviceListArgs() {
  return ["list"];
}

function createStreamUrl(port) {
  return `http://127.0.0.1:${normalizePort(port)}/`;
}

module.exports = {
  DEFAULT_COMMAND,
  DEFAULT_PORT,
  buildDeviceListArgs,
  buildStreamArgs,
  buildTunnelListArgs,
  buildTunnelStartArgs,
  createStreamUrl,
  normalizeCommand,
  normalizePort,
};
