const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("bridge", {
  onPage: (cb) => {
    const handler = (_, page) => cb(page);
    ipcRenderer.on("navigate", handler);
    return () => {
      ipcRenderer.off("navigate", handler);
    };
  },
  call: (op, data) => ipcRenderer.invoke("bridge", op, data),
});
