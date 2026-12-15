'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cyantransCapture', {
  platform: process.platform,
  onCommand: (callback) => {
    const listener = (_event, message) => callback(message);
    ipcRenderer.on('capture:command', listener);
    return () => ipcRenderer.removeListener('capture:command', listener);
  },
  respond: (payload) => ipcRenderer.send('capture:result', payload),
  sendAudio: (payload) => ipcRenderer.send('capture:audio', payload),
  sendState: (payload) => ipcRenderer.send('capture:event', payload),
});
