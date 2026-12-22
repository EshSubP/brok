const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('brokWindow', {
  pathOf: (file) => webUtils.getPathForFile(file),
  pickFolders: () => ipcRenderer.invoke('pick-folders'),
});
