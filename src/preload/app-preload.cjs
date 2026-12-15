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

const EVENT_CHANNELS = new Map([
  ['caption', 'caption:update'],
  ['state', 'state:update'],
  ['level', 'level:update'],
  ['settings', 'settings:update'],
  ['notice', 'notice:update'],
  ['capture', 'capture:update'],
  ['menuClose', 'menu:close'],
  ['overlayResize', 'overlay:resize'],
  ['windowMaximized', 'window:maximized'],
  ['tts', 'tts:update'],
  ['historyOpen', 'history:open'],
  ['imageResult', 'tools:image-result'],
  ['imageError', 'tools:image-error'],
  ['agentStatus', 'agent:status'],
  ['agentModelProgress', 'agent:model-progress'],
  ['agentFinal', 'agent:final'],
  ['agentNotice', 'agent:notice'],
  ['translateStream', 'tools:translate-stream'],
  ['textToolShortcut', 'tools:toggle-text'],
  ['fullscreenChange', 'overlay:fullscreen'],
  ['updateStatus', 'update:status'],
  ['updateProgress', 'update:progress'],
  ['updateDownloaded', 'update:downloaded'],
  ['windowMinimized', 'window:minimized'],
  ['textToolOpen', 'tools:open-text'],
  ['usageUpdate', 'usage:update'],
  ['lanClients', 'lan:clients'],
  ['activityUpdate', 'activity:update'],
  ['cinemaToggle', 'cinema:toggle'],
  ['openImageTool', 'tools:open-image'],
  ['overlayReset', 'overlay:reset'],
  ['whisperProgress', 'whisper:progress'],
  ['sessionModelMissing', 'session:model-missing'],
  ['consoleVisible', 'console:visible'],
  ['agentOpenModelModal', 'agent:open-model-modal'],
  ['openLocalPanel', 'settings:open-local-panel'],
]);

function subscribe(eventName, callback) {
  const channel = EVENT_CHANNELS.get(eventName);
  if (!channel || typeof callback !== 'function') return () => {};
  const listener = (_event, payload) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('cyantrans', {
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
  },
  bootstrap: () => invoke('app:bootstrap'),
  getState: () => invoke('app:get-state'),
  getSettings: () => invoke('settings:get'),
  saveSettings: (patch) => invoke('settings:save', patch),
  resetSettings: () => invoke('settings:reset'),
  startSession: (options) => invoke('session:start', options),
  stopSession: () => invoke('session:stop'),
  toggleSession: () => invoke('session:toggle'),
  openSettings: () => invoke('window:open-settings'),
  closeSettings: () => invoke('window:close-settings'),
  minimizeSettings: () => invoke('window:minimize-settings'),
  toggleMaximizeSettings: () => invoke('window:toggle-maximize-settings'),
  setLongTextMode: (mode) => invoke('overlay:set-long-text', mode),
  quit: () => invoke('app:quit'),
  openAgentModelPage: (tier) => invoke('agent:open-model-page', { tier }),
  agentModelStatus: () => invoke('agent:model-status'),
  setAgentModelTier: (tier) => invoke('agent:model-set-tier', { tier }),
  downloadAgentModel: (tier) => invoke('agent:download-model', { tier }),
  cancelAgentModelDownload: () => invoke('agent:cancel-model-download'),
  importAgentModel: (tier) => invoke('agent:import-model', { tier }),
  warmAgentModel: () => invoke('agent:warm'),
  openAgentModelSettings: () => invoke('agent:open-model-settings'),
  selectionDebugShow: (text) => invoke('selection:debug-show', text),
  selectionDebugStatus: () => invoke('selection:debug-status'),
  overlayDebug: () => invoke('overlay:debug'),
  listMicrophones: () => invoke('audio:list-microphones'),
  toggleClickThrough: () => invoke('overlay:toggle-click-through'),
  listHistory: (filters) => invoke('history:list', filters),
  copyText: (text) => invoke('history:copy', text),
  translateHistory: (id) => invoke('history:translate', id),
  exportSrt: (filters) => invoke('history:export-srt', filters),
  weeklyReport: () => invoke('history:weekly-report'),
  exportVocabulary: (reportText) => invoke('history:export-vocabulary', { report: reportText }),
  importGlossary: () => invoke('settings:import-glossary'),

  // Text and image tools. OCR/vision stays in the main process so the
  // sandboxed renderer never needs filesystem or Python access.
  translateText: (text, requestId) =>
    invoke('tools:translate-text', { text, requestId }),
  explainText: (payload) => invoke('tools:explain-text', payload),
  chatText: (payload) => invoke('tools:chat', payload),
  replySuggestions: (payload) => invoke('tools:reply', payload),
  reRecognizeImage: () => invoke('tools:re-recognize'),
  exportOcrWord: (payload) => invoke('tools:export-ocr-word', payload),
  exportConfig: () => invoke('settings:export-config'),
  importConfig: () => invoke('settings:import-config'),
  webdavUpload: () => invoke('settings:webdav-upload'),
  webdavDownload: () => invoke('settings:webdav-download'),
  webdavClear: () => invoke('settings:webdav-clear'),
  checkUpdate: () => invoke('update:check'),
  downloadUpdate: () => invoke('update:download'),
  installUpdate: (path) => invoke('update:install', { path }),
  openRelease: (url) => invoke('update:open-release', { url }),
  getMemoryUsage: () => invoke('memory:usage'),
  releaseAgent: () => invoke('agent:release'),
  getUsage: () => invoke('usage:get'),
  saveShareImage: (dataUrl) => invoke('share:save-image', { dataUrl }),
  lanStatus: () => invoke('lan:status'),
  lanStart: () => invoke('lan:start'),
  lanStop: () => invoke('lan:stop'),
  openTool: (mode) => invoke('overlay:open-tool', { mode }),
  triggerScreenshot: () => invoke('screenshot:trigger'),
  toggleCinema: () => invoke('cinema:toggle'),
  reportActivity: (payload) => invoke('activity:report', payload),
  openRepair: () => invoke('env:open-repair'),
  openExternal: (url) => invoke('app:open-external', url),
  whisperStatus: () => invoke('whisper:status'),
  modelsPreflight: () => invoke('models:preflight'),
  downloadWhisperModel: () => invoke('whisper:download'),
  ocrStatus: () => invoke('tools:ocr-status'),
  pickImage: () => invoke('tools:pick-image'),
  readClipboardImage: () => invoke('tools:clipboard-image'),
  setImagePasteCapture: (enabled) =>
    invoke('tools:enable-paste', { enabled: Boolean(enabled) }),
  setOverlayFocusable: (focusable) =>
    invoke('overlay:set-focusable', { focusable: Boolean(focusable) }),

  // Local/offline mode. The renderer only ever names a language pair; the main
  // process validates it and the Python worker performs the download/install.

  // The overlay is one transparent, non-focusable window. Pointer pass-through
  // is decided by the renderer's hit testing and applied by the main process.
  setMenuOpen: (open) => ipcRenderer.send('overlay:menu-state', Boolean(open)),
  setInteractiveRegions: (regions) => ipcRenderer.send('overlay:regions', regions),
  beginDrag: () => ipcRenderer.send('overlay:drag', { phase: 'start' }),
  moveDrag: () => ipcRenderer.send('overlay:drag', { phase: 'move' }),
  endDrag: () => ipcRenderer.send('overlay:drag', { phase: 'end' }),
  beginPanelInteraction: () =>
    ipcRenderer.send('overlay:panel-interaction', { active: true }),
  endPanelInteraction: () =>
    ipcRenderer.send('overlay:panel-interaction', { active: false }),
  logUiEvent: (event, detail) => ipcRenderer.send('ui:log', { event, detail }),
  on: subscribe,
});


