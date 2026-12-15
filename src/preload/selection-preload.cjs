'use strict';
function cleanIpcErrorMessage(error) {
  let message = String(error?.message || error || '');
  message = message
    .replace(/^Error invoking remote method '[^']+':\s*/u, '')
    .replace(/^Error:\s*/u, '')
    .split(/\r?\n\s*at\s+/u)[0]
    .trim();
  if (
    !message ||
    /^(Error|TypeError|ReferenceError|RangeError|SyntaxError)\b/u.test(message) ||
    /^(ENOENT|EPERM|EACCES|EIO|UNKNOWN)\b/u.test(message) ||
    /invoking remote method|stack trace|\bat\s+\S+\s*\(/iu.test(message) ||
    /[A-Za-z]{6,}\s+[A-Za-z]{6,}\s+[A-Za-z]{6,}/u.test(message.replace(/[\u4e00-\u9fff]/gu, '')) &&
      !/[\u4e00-\u9fff]/u.test(message)
  ) {
    return '操作失败，请稍后重试。';
  }
  return message;
}

function invoke(channel, ...args) {
  return ipcRenderer.invoke(channel, ...args).catch((error) => {
    const wrapped = new Error(cleanIpcErrorMessage(error));
    if (error?.code) wrapped.code = error.code;
    wrapped.isUserFacing = true;
    throw wrapped;
  });
}


const { contextBridge, ipcRenderer } = require('electron');

function on(channel, callback) {
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('selection', {
  translate: () => invoke('selection:translate'),
  close: () => invoke('selection:close'),
  hover: (hovering) => invoke('selection:hover', Boolean(hovering)),
  resize: (height) => invoke('selection:resize', Number(height) || 180),
  size: (width, height) => invoke('selection:size', Number(width) || 320, Number(height) || 120),
  expand: () => invoke('selection:expand'),
  onLoading: (callback) => on('selection:loading', callback),
  onResult: (callback) => on('selection:result', callback),
  onError: (callback) => on('selection:error', callback),
  onReset: (callback) => on('selection:reset', callback),
  onDirect: (callback) => on('selection:direct', callback),
});
