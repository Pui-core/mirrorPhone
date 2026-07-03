const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("mirrorPhone", {
  getState: () => ipcRenderer.invoke("mirror:get-state"),
  start: (options) => ipcRenderer.invoke("mirror:start", options),
  stop: () => ipcRenderer.invoke("mirror:stop"),
  checkDevice: (options) => ipcRenderer.invoke("mirror:check-device", options),
  listDevices: (options) => ipcRenderer.invoke("mirror:list-devices", options),
  openStream: (url) => ipcRenderer.invoke("mirror:open-stream", url),
  copyStreamUrl: (url) => ipcRenderer.invoke("mirror:copy-stream-url", url),
  openObsWindow: (url) => ipcRenderer.invoke("mirror:open-obs-window", url),
  startWebRtc: (options) => ipcRenderer.invoke("mirror:start-webrtc", options),
  stopWebRtc: () => ipcRenderer.invoke("mirror:stop-webrtc"),
  openWebRtcWindow: () => ipcRenderer.invoke("mirror:open-webrtc-window"),
  copyWebRtcReceiverUrl: () => ipcRenderer.invoke("mirror:copy-webrtc-receiver-url"),
  copyWebRtcSenderUrl: () => ipcRenderer.invoke("mirror:copy-webrtc-sender-url"),
  startAirPlay: (options) => ipcRenderer.invoke("mirror:start-airplay", options),
  stopAirPlay: () => ipcRenderer.invoke("mirror:stop-airplay"),
  checkAirPlay: () => ipcRenderer.invoke("mirror:check-airplay"),
  setupAirPlay: () => ipcRenderer.invoke("mirror:setup-airplay"),
  startAll: () => ipcRenderer.invoke("mirror:start-all"),
  stopAll: () => ipcRenderer.invoke("mirror:stop-all"),
  onState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("mirror:state", listener);
    return () => ipcRenderer.removeListener("mirror:state", listener);
  },
});
