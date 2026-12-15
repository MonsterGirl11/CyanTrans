'use strict';

const path = require('node:path');
const { EventEmitter } = require('node:events');
const { BrowserWindow, clipboard, ipcMain, screen, systemPreferences } = require('electron');
const { uIOhook, UiohookKey } = require('uiohook-napi');

const BUTTON_SIZE = 38;
const BUTTON_OFFSET = 15;
const AUTO_HIDE_MS = 3000;
const RESULT_HIDE_MS = 12000;
const COPY_SETTLE_MS = 180;
const MAX_SELECTION_CHARS = 600;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function detectSelectionLanguage(text) {
  const value = String(text || '');
  const cjk = (value.match(/[\u3400-\u9fff\uf900-\ufaff]/gu) || []).length;
  const latin = (value.match(/[A-Za-z]/gu) || []).length;
  if (cjk > 0 && cjk >= latin * 0.35) return 'zh';
  return 'en';
}

function isTranslatableSelection(text) {
  const value = String(text || '').replace(/\u0000/gu, '').trim();
  if (value.length < 2 || value.length > MAX_SELECTION_CHARS) return false;
  if (!/[\p{L}\p{N}]/u.test(value)) return false;
  const lines = value.split(/\r?\n/u);
  if (lines.length > 8) return false;
  if (/^\s*(?:https?:\/\/|www\.)\S+\s*$/iu.test(value)) return false;
  // Reject obvious source code blocks while keeping normal punctuation.
  if (/(?:^|\n)\s*(?:function|const|let|var|class|import|export|def|public\s+class)\b/u.test(value)) {
    return false;
  }
  if (/[{}<>`]/u.test(value) && (value.match(/[{}<>`]/gu) || []).length > 2) return false;
  const symbolCount = (value.match(/[{}[\]();=+*/\\|<>_`~^]/gu) || []).length;
  if (symbolCount / value.length > 0.18) return false;
  return true;
}

function captureClipboard() {
  // Electron 45 removed the legacy readImage() helper; keep forward/backward
  // compatibility instead of letting a missing API reject the whole hook.
  let image = null;
  try {
    if (typeof clipboard.readImage === 'function') {
      const read = clipboard.readImage();
      if (read && typeof read.isEmpty === 'function' && !read.isEmpty()) image = read;
    }
  } catch {
    image = null;
  }
  const read = (name) => {
    try {
      return typeof clipboard[name] === 'function' ? clipboard[name]() : '';
    } catch {
      return '';
    }
  };
  return {
    text: read('readText'),
    html: read('readHTML'),
    rtf: read('readRTF'),
    image,
  };
}

function restoreClipboard(saved) {
  if (!saved) return;
  try {
    clipboard.clear();
    const payload = {};
    if (saved.text) payload.text = saved.text;
    if (saved.html) payload.html = saved.html;
    if (saved.rtf) payload.rtf = saved.rtf;
    if (saved.image) payload.image = saved.image;
    if (Object.keys(payload).length) clipboard.write(payload);
    else if (saved.text) clipboard.writeText(saved.text);
  } catch {
    // Clipboard restore is best effort; never break selection handling.
  }
}

class SelectionService extends EventEmitter {
  constructor({
    dataDir,
    preloadPath,
    htmlPath,
    getSettings,
    getToolsService,
    logger = console,
    reportActivity = null,
    isSmoke = false,
  } = {}) {
    super();
    this.dataDir = dataDir;
    this.preloadPath = preloadPath;
    this.htmlPath = htmlPath;
    this.getSettings = typeof getSettings === 'function' ? getSettings : () => ({});
    this.getToolsService = getToolsService;
    this.logger = logger;
    this.reportActivity = typeof reportActivity === 'function' ? reportActivity : null;
    this.isSmoke = isSmoke;
    this.started = false;
    this.window = null;
    this.selectionText = '';
    this.hideTimer = null;
    this.blurTimer = null;
    this.drag = null;
    this.capturing = false;
    this.translating = false;
    this.lastText = '';
    this.lastResult = null;
    this.lastShownAt = 0;
    this.anchorPoint = { x: 0, y: 0 };
    this.debug = { down: 0, up: 0, moves: 0, lastButton: null, lastMoved: false, lastCapture: '' };
    this.handlers = {
      mousedown: (event) => this._onMouseDown(event),
      mousemove: (event) => this._onMouseMove(event),
      mouseup: (event) => this._onMouseUp(event),
      keydown: (event) => this._onKeyDown(event),
      keyup: (event) => this._onKeyUp(event),
    };
    this.hoverMode = false;
    this.hoverBubble = false;
    this.hoverBusy = false;
    this.lastHoverText = '';
    this.lastHoverQueryAt = 0;
    this.hoverTimer = null;
    try {
      this.queryTextAtPoint = require('../hover-text.cjs').queryTextAtPoint;
    } catch {
      this.queryTextAtPoint = null;
    }
  }

  _isEnabled() {
    return Boolean(this.getSettings().selectionTranslate);
  }

  async start() {
    if (this.started || this.isSmoke) return false;
    if (!this._isEnabled()) return false;
    if (process.platform === 'darwin') {
      try {
        const trusted = systemPreferences.isTrustedAccessibilityClient(false);
        if (!trusted) {
          this.emit('permission', {
            platform: 'darwin',
            detail: 'macOS 需要在“系统设置 → 隐私与安全性 → 辅助功能”中勾选青译。',
          });
        }
      } catch {
        // The permission check is best effort.
      }
    }
    try {
      uIOhook.on('mousedown', this.handlers.mousedown);
      uIOhook.on('mousemove', this.handlers.mousemove);
      uIOhook.on('mouseup', this.handlers.mouseup);
      uIOhook.on('keydown', this.handlers.keydown);
      uIOhook.on('keyup', this.handlers.keyup);
      uIOhook.start();
      this.started = true;
      this.emit('status', { enabled: true, platform: process.platform });
      return true;
    } catch (error) {
      this.logger?.warn?.(`[cyantrans selection] global mouse hook failed: ${error.message}`);
      this.emit('error', {
        message:
          process.platform === 'darwin'
            ? '无法启用划词翻译。请在“系统设置 → 隐私与安全性 → 辅助功能”中允许青译。'
            : '无法启用划词翻译，可能是系统权限或安全软件限制。',
      });
      return false;
    }
  }

  stop() {
    this._closeWindow();
    this.drag = null;
    this.selectionText = '';
    if (!this.started) return;
    try {
      uIOhook.off('mousedown', this.handlers.mousedown);
      uIOhook.off('mousemove', this.handlers.mousemove);
      uIOhook.off('mouseup', this.handlers.mouseup);
      uIOhook.off('keydown', this.handlers.keydown);
      uIOhook.off('keyup', this.handlers.keyup);
      uIOhook.stop();
    } catch {
      // Already stopped.
    }
    this.started = false;
    this.emit('status', { enabled: false, platform: process.platform });
  }

  getStatus() {
    return {
      enabled: this.started,
      capturing: this.capturing,
      windowOpen: Boolean(this.window && !this.window.isDestroyed()),
      platform: process.platform,
      setting: Boolean(this.getSettings().selectionTranslate),
      debug: this.debug,
    };
  }

  async setEnabled(enabled) {
    if (enabled) return this.start();
    this.stop();
    return false;
  }

  _pointInOwnWindow(point) {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win || win.isDestroyed() || !win.isVisible()) continue;
      // The overlay canvas now covers the whole work area for independent orb
      // movement; it must not make every desktop selection look like our own.
      if (win.webContents.getURL().includes('/overlay/overlay.html')) continue;
      const bounds = win.getBounds();
      if (
        point.x >= bounds.x &&
        point.x <= bounds.x + bounds.width &&
        point.y >= bounds.y &&
        point.y <= bounds.y + bounds.height
      ) {
        return true;
      }
    }
    return false;
  }

  _onMouseDown(event) {
    this.debug.down += 1;
    this.debug.lastButton = event.button;
    if (!this._isEnabled() || event.button !== 1) return;
    if (event.ctrlKey || event.metaKey || event.altKey) {
      this.drag = null;
      return;
    }
    this.drag = {
      x: event.x,
      y: event.y,
      moved: false,
      at: Date.now(),
    };
  }

  _onMouseMove(event) {
    this.debug.moves += 1;
    if (!this.drag && this.hoverMode) this._scheduleHoverQuery(event.x, event.y);
    if (!this.drag) return;
    const distance = Math.hypot(event.x - this.drag.x, event.y - this.drag.y);
    if (distance >= 5) this.drag.moved = true;
  }

  _onMouseUp(event) {
    this.debug.up += 1;
    this.debug.lastMoved = Boolean(this.drag?.moved);
    const drag = this.drag;
    this.drag = null;
    if (!drag || event.button !== 1 || !drag.moved) return;
    if (Date.now() - drag.at < 60) return;
    const point = screen.getCursorScreenPoint();
    if (this._pointInOwnWindow(point)) return;
    void this._captureSelection(point);
  }

  _onKeyDown(event) {
    if (!event || event.altKey !== true) return;
    this.hoverMode = true;
  }

  _onKeyUp(event) {
    if (!event || event.altKey !== false) return;
    this.hoverMode = false;
    this.lastHoverText = '';
    if (this.hoverBubble) {
      this.hoverBubble = false;
      this._closeWindow();
    }
  }

  _scheduleHoverQuery(x, y) {
    const now = Date.now();
    if (now - this.lastHoverQueryAt < 350) return;
    this.lastHoverQueryAt = now;
    if (this.hoverTimer) clearTimeout(this.hoverTimer);
    this.hoverTimer = setTimeout(() => {
      this.hoverTimer = null;
      void this._runHoverQuery(x, y).catch(() => {});
    }, 160);
    this.hoverTimer.unref?.();
  }

  async _runHoverQuery(x, y) {
    if (!this.hoverMode || this.hoverBusy || !this.queryTextAtPoint) return;
    const point = { x, y };
    if (this._pointInOwnWindow(point)) return;
    this.hoverBusy = true;
    try {
      const text = await this.queryTextAtPoint(x, y);
      if (!text || text === this.lastHoverText) return;
      if (!isTranslatableSelection(text)) return;
      this.lastHoverText = text;
      if (this.translating) return;
      this.translating = true;
      try {
        const tools = this.getToolsService?.();
        if (!tools) return;
        const result = await tools.translateSelection(text);
        this.lastResult = result || null;
        this.hoverBubble = true;
        this.showResult({ source: text, translation: result?.translation || '' }, { x, y });
      } finally {
        this.translating = false;
      }
    } finally {
      this.hoverBusy = false;
    }
  }

  async _captureSelection(point) {
    if (this.capturing || this._isEnabled() === false) return;
    this.capturing = true;
    this.selectionText = '';
    const saved = captureClipboard();
    try {
      const modifier = process.platform === 'darwin' ? UiohookKey.Meta : UiohookKey.Ctrl;
      uIOhook.keyTap(UiohookKey.C, [modifier]);
      await delay(COPY_SETTLE_MS);
      const text = clipboard.readText().replace(/\u0000/gu, '').trim();
      if (!isTranslatableSelection(text)) return;
      if (text === saved.text?.trim()) return;
      if (text === this.lastText && Date.now() - this.lastShownAt < 800) return;
      this.debug.lastCapture = text.slice(0, 80);
      this.showForText(text, point);
    } catch (error) {
      this.logger?.warn?.(`[cyantrans selection] copy failed: ${error.message}`);
    } finally {
      restoreClipboard(saved);
      this.capturing = false;
    }
  }

  _createWindow() {
    if (this.window && !this.window.isDestroyed()) return this.window;
    const win = new BrowserWindow({
      width: BUTTON_SIZE,
      height: BUTTON_SIZE,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      show: false,
      focusable: true,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
      },
    });
    win.setAlwaysOnTop(true, 'screen-saver');
    try {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    } catch {
      // Not supported on every platform.
    }
    win.loadFile(this.htmlPath).catch(() => {});
    win.on('closed', () => {
      this.window = null;
      this.translating = false;
      this._clearHideTimer();
    });
    win.on('blur', () => {
      if (this.translating) return;
      this.blurTimer = setTimeout(() => {
        if (this.window && !this.window.isDestroyed() && !this.translating) {
          this._closeWindow();
        }
      }, 500);
    });
    win.on('focus', () => {
      clearTimeout(this.blurTimer);
      this.blurTimer = null;
    });
    this.window = win;
    this._registerIpc();
    return win;
  }

  _registerIpc() {
    if (this._ipcRegistered) return;
    this._ipcRegistered = true;
    const trusted = (event) =>
      this.window && !this.window.isDestroyed() && event.sender === this.window.webContents;

    ipcMain.handle('selection:translate', async (event) => {
      if (!trusted(event)) return { ok: false, error: '无效的划词窗口。' };
      return this._translateCurrent();
    });
    ipcMain.handle('selection:close', (event) => {
      if (trusted(event)) this._closeWindow();
      return true;
    });
    ipcMain.handle('selection:hover', (event, hovering) => {
      if (!trusted(event)) return false;
      if (hovering) {
        this._clearHideTimer();
      } else if (!this.translating) {
        this._armHide(AUTO_HIDE_MS);
      }
      return true;
    });
    ipcMain.handle('selection:resize', (event, height) => {
      if (!trusted(event)) return false;
      const raw = Number(height) || 180;
      const value = raw <= 42 ? 38 : Math.max(110, Math.min(460, raw));
      this._resizeWindow(value);
      return true;
    });
    ipcMain.handle('selection:size', (event, width, height) => {
      if (!trusted(event)) return false;
      const w = Math.max(44, Math.min(420, Number(width) || 320));
      const h = Math.max(44, Math.min(460, Number(height) || 120));
      this._applyBounds(w, h);
      return true;
    });
    ipcMain.handle('selection:expand', (event) => {
      if (!trusted(event)) return false;
      this._expandCurrent();
      return true;
    });
  }

  _clearHideTimer() {
    if (this.hideTimer) clearTimeout(this.hideTimer);
    this.hideTimer = null;
  }

  _armHide(ms) {
    this._clearHideTimer();
    this.hideTimer = setTimeout(() => {
      if (!this.translating) this._closeWindow();
    }, ms);
    this.hideTimer.unref?.();
  }

  _positionFor(point, width, height) {
    const display = screen.getDisplayNearestPoint(point);
    const area = display.workArea;
    let x = point.x + BUTTON_OFFSET;
    let y = point.y + BUTTON_OFFSET;
    if (x + width > area.x + area.width) x = point.x - width - BUTTON_OFFSET;
    if (y + height > area.y + area.height) y = point.y - height - BUTTON_OFFSET;
    x = Math.max(area.x + 4, Math.min(x, area.x + area.width - width - 4));
    y = Math.max(area.y + 4, Math.min(y, area.y + area.height - height - 4));
    return { x: Math.round(x), y: Math.round(y) };
  }

  _applyBounds(width, height) {
    if (!this.window || this.window.isDestroyed()) return;
    const pos = this._positionFor(this.anchorPoint, width, height);
    this.window.setBounds({ x: pos.x, y: pos.y, width, height });
  }

  _resizeWindow(height) {
    if (!this.window || this.window.isDestroyed()) return;
    const isButton = height <= 42;
    this._applyBounds(isButton ? BUTTON_SIZE : 360, isButton ? BUTTON_SIZE : height);
  }

  _expandCurrent() {
    if (!this.selectionText) return false;
    this.emit('expand', {
      source: this.selectionText,
      translation: this.lastResult?.translation || '',
      targetLanguage: this.lastResult?.targetLanguage || null,
    });
    this._closeWindow();
    return true;
  }

  showResult(result, point) {
    const source = String(result?.source || '').trim();
    const translation = String(result?.translation || '').trim();
    if (!source && !translation) return;
    this.selectionText = source || this.selectionText || '';
    this.lastText = this.selectionText;
    this.lastResult = { source: this.selectionText, translation, targetLanguage: result?.targetLanguage || null };
    this.lastShownAt = Date.now();
    this.anchorPoint = { x: point.x, y: point.y };
    this.translating = false;
    const win = this._createWindow();
    win.setBounds({ x: point.x + BUTTON_OFFSET, y: point.y + BUTTON_OFFSET, width: 320, height: 84 });
    const payload = { source: this.selectionText, translation };
    const send = () => win.webContents.send('selection:direct', payload);
    if (win.webContents.isLoading()) win.webContents.once('did-finish-load', send);
    else send();
    if (win.isVisible()) win.showInactive();
    else win.once('ready-to-show', () => win.showInactive());
    this._armHide(RESULT_HIDE_MS);
  }

  showForText(text, point) {
    if (!text) return;
    this.selectionText = text;
    this.lastText = text;
    this.lastShownAt = Date.now();
    this.anchorPoint = { x: point.x, y: point.y };
    this.translating = false;
    this.hoverBubble = false;
    const win = this._createWindow();
    const pos = this._positionFor(point, BUTTON_SIZE, BUTTON_SIZE);
    win.setBounds({ x: pos.x, y: pos.y, width: BUTTON_SIZE, height: BUTTON_SIZE });
    const reset = () => win.webContents.send('selection:reset', { source: text });
    if (win.webContents.isLoading()) win.webContents.once('did-finish-load', reset);
    else reset();
    if (win.isVisible()) {
      win.showInactive();
    } else {
      win.once('ready-to-show', () => win.showInactive());
    }
    this._armHide(AUTO_HIDE_MS);
  }

  async _translateCurrent() {
    if (this.translating) return { ok: false, error: '正在翻译中。' };
    const text = this.selectionText;
    if (!text) return { ok: false, error: '没有可翻译的文本。' };
    this.translating = true;
    this.reportActivity?.('识别中', '划词翻译');
    this._clearHideTimer();
    this._resizeWindow(132);
    this.window?.webContents.send('selection:loading', { source: text });
    try {
      const tools = this.getToolsService?.();
      const result = await tools.translateSelection(text);
      this.translating = false;
      this.reportActivity?.(null, null);
      this.lastResult = result || null;
      this.window?.webContents.send('selection:result', result);
      this._resizeWindow(220);
      this._armHide(RESULT_HIDE_MS);
      return { ok: true, result };
    } catch (error) {
      this.translating = false;
      const message = error?.message || '翻译失败，请重试。';
      this.reportActivity?.(null, null);
      this.window?.webContents.send('selection:error', { message });
      this._resizeWindow(180);
      this._armHide(RESULT_HIDE_MS);
      return { ok: false, error: message };
    }
  }

  _closeWindow() {
    this._clearHideTimer();
    clearTimeout(this.blurTimer);
    this.blurTimer = null;
    if (this.window && !this.window.isDestroyed()) {
      this.window.close();
    }
    this.window = null;
    this.translating = false;
  }

  async destroy() {
    this.stop();
    if (this._ipcRegistered) {
      for (const channel of [
        'selection:translate',
        'selection:close',
        'selection:hover',
        'selection:resize',
        'selection:size',
        'selection:expand',
      ]) {
        ipcMain.removeHandler(channel);
      }
      this._ipcRegistered = false;
    }
  }
}

module.exports = {
  SelectionService,
  isTranslatableSelection,
  detectSelectionLanguage,
  captureClipboard,
  restoreClipboard,
  BUTTON_SIZE,
  AUTO_HIDE_MS,
};
