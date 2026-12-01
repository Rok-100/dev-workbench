const { contextBridge, ipcRenderer } = require("electron");
const call = (method, ...args) =>
  ipcRenderer.invoke("workbench:" + method, ...args);
contextBridge.exposeInMainWorld("desktop", {
  state: () => call("state"),
  importZip: () => call("import"),
  installBundled: (id) => call("installBundled", id),
  setEnabled: (id, enabled) => call("setEnabled", id, enabled),
  rollback: (id) => call("rollback", id),
  extension: (id, method, args) => call("extension", id, method, args),
  onProgress(callback) {
    const listener = (_event, update) => callback(update);
    ipcRenderer.on("workbench:progress", listener);
    return () => ipcRenderer.removeListener("workbench:progress", listener);
  },
});
