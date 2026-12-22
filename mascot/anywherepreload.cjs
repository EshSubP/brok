const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('anywhere', {
  on: (fn) => ipcRenderer.on('anywhere', (_e, m) => fn(m)),
  send: (what, data) => ipcRenderer.send('anywhere', { what, data }),
});
