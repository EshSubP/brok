const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mascot', {
  log: (m) => ipcRenderer.send('log', String(m).slice(0, 300)),
  onTopOffset: (fn) => ipcRenderer.on('top-offset', (_e, px) => fn(px)),
  onPttToggle: (fn) => ipcRenderer.on('ptt-toggle', fn),
  onPttStart: (fn) => ipcRenderer.on('ptt-start', fn),
  onPttStop: (fn) => ipcRenderer.on('ptt-stop', fn),
  onDictateStart: (fn) => ipcRenderer.on('dictate-start', (_e, o) => fn(o || {})),
  onCommandStart: (fn) => ipcRenderer.on('command-start', (_e, o) => fn(o || {})),
  onDictateStop: (fn) => ipcRenderer.on('dictate-stop', fn),
  onDictateToggle: (fn) => ipcRenderer.on('dictate-toggle', fn),
  insertText: (text) => ipcRenderer.send('insert-text', text),
  replaceTyped: (from, to, target) => ipcRenderer.invoke('replace-typed', { from, to, target }),
  polish: (text) => ipcRenderer.invoke('polish', text),
  command: (text) => ipcRenderer.invoke('command', text),
  liveType: (back, text) => ipcRenderer.send('live-type', { back, text }),
  setInteractive: (yes) => ipcRenderer.send('interactive', yes),
  openApp: (t) => ipcRenderer.send('open-app', t || null),
  onTranslate: (fn) => ipcRenderer.on('translate', (_e, t) => fn(t)),
  setTranslate: (on) => ipcRenderer.send('translate-set', !!on),
  setLanguage: (name) => ipcRenderer.send('dictation-language', name || ''),
  quit: () => ipcRenderer.send('quit'),
});
