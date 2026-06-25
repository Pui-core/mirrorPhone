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
  onState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("mirror:state", listener);
    return () => ipcRenderer.removeListener("mirror:state", listener);
  },
});
