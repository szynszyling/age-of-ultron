'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desk', {
  onCommand: handle => ipcRenderer.on('command', (_, command) => handle(command)),
  drag: (dx, dy) => ipcRenderer.send('drag', dx, dy),
  dragged: () => ipcRenderer.send('dragged'),
  speaking: on => ipcRenderer.send('speaking', on),
  rate: fps => ipcRenderer.send('rate', fps),
  gone: () => ipcRenderer.send('gone'),
  fit: who => ipcRenderer.send('fit', who),
});
