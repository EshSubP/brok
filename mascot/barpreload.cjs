const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bar', {
  send: (text) => ipcRenderer.send('bar-send', String(text).slice(0, 4000)),
  close: () => ipcRenderer.send('bar-close'),
  onOpen: (fn) => ipcRenderer.on('bar-open', (_e, about) => fn(about)),
});
