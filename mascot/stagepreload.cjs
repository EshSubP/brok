const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mascot', {
  standalone: true,
  onTopOffset: (fn) => ipcRenderer.on('top-offset', (_e, px) => fn(px)),
  onPointer: (fn) => ipcRenderer.on('pointer', (_e, p) => fn(p)),
  onMarks: (fn) => ipcRenderer.on('marks', (_e, m) => fn(m)),
  onMarksShift: (fn) => ipcRenderer.on('marks-shift', (_e, d) => fn(d)),
  onSelection: (fn) => ipcRenderer.on('selection', (_e, b) => fn(b)),
  onGlow: (fn) => ipcRenderer.on('glow', (_e, on) => fn(on)),
  onCard: (fn) => ipcRenderer.on('card', (_e, c) => fn(c)),
  copyText: (text) => ipcRenderer.send('card-copy', text),
  cardState: () => {},
  cardSend: (text) => ipcRenderer.send('card-send', String(text || '').slice(0, 3000)),
  saveCard: (o) => ipcRenderer.invoke('card-save', o),
  setInteractive: (yes) => ipcRenderer.send('stage-interactive', yes),
});
