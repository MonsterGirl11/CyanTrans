'use strict';

const { EventEmitter } = require('node:events');
const path = require('node:path');
const crypto = require('node:crypto');
const { NativeWASAPILoopback } = require('./native-loopback.cjs');

const CAPTURE_HTML = path.join(
  __dirname,
  '..',
  'renderer',
  'capture',
  'capture.html',
);
const CAPTURE_PRELOAD = path.join(__dirname, '..', 'preload', 'capture-bridge.cjs');

/**
 * Hidden renderer that owns the microphone / display-capture MediaStream and
 * converts it to 24 kHz mono PCM16. Audio never touches disk.
 */
class AudioCaptureController extends EventEmitter {
  constructor({ BrowserWindow, ipcMain, desktopCapturer, screen, logger = console }) {
    super();
    this.BrowserWindow = BrowserWindow;
    this.ipcMain = ipcMain;
    this.desktopCapturer = desktopCapturer;
    this.screen = screen;
    this.logger = logger;
    this.window = null;
    this.loadPromise = null;
    this.pending = new Map();
    this.desiredSource = null;
    this.audioHandler = null;
    this.nativeLoopback = null;
    this.metrics = this.emptyMetrics();
    this._bindIpc();
  }

  emptyMetrics() {
    return {
      active: false,
      source: null,
      backend: null,
      frames: 0,
      bytes: 0,
      lastRms: 0,
      maxRms: 0,
      sampleRate: null,
      channelCount: null,
      trackLabel: null,
      startedAt: null,
      lastFrameAt: null,
      firstFrameAt: null,
    };
  }

  _bindIpc() {
    this.ipcMain.on('capture:result', (event, message) => {
      if (!this._isCaptureSender(event)) return;
      const pending = this.pending.get(message?.requestId);
      if (!pending) return;
      this.pending.delete(message.requestId);
      clearTimeout(pending.timer);
      if (message.ok) pending.resolve(message);
      else pending.reject(new Error(message.error || '音频捕获失败'));
    });

    this.ipcMain.on('capture:audio', (event, message) => {
      if (!this._isCaptureSender(event)) return;
      this._handleAudio(message);
    });

    this.ipcMain.on('capture:event', (event, message) => {
      if (!this._isCaptureSender(event)) return;
      if (!message || typeof message.state !== 'string') return;
      if (message.state === 'ended' || message.state === 'error') {
        this.metrics.active = false;
      }
      this.emit('state', message);
    });
  }

  _isCaptureSender(event) {
    return Boolean(this.window && !this.window.isDestroyed() && event.sender === this.window.webContents);
  }

  setAudioHandler(handler) {
    this.audioHandler = handler;
  }

  _handleAudio(message) {
    if (!message || !message.pcm) return;
    let buffer;
    try {
      if (Buffer.isBuffer(message.pcm)) buffer = message.pcm;
      else if (message.pcm instanceof ArrayBuffer) buffer = Buffer.from(message.pcm);
      else if (ArrayBuffer.isView(message.pcm)) {
        buffer = Buffer.from(message.pcm.buffer, message.pcm.byteOffset, message.pcm.byteLength);
      } else if (message.pcm?.type === 'Buffer' && Array.isArray(message.pcm.data)) {
        buffer = Buffer.from(message.pcm.data);
      } else {
        buffer = Buffer.from(message.pcm);
      }
    } catch {
      return;
    }
    if (buffer.length === 0) return;

    const rms = Number(message.rms) || 0;
    const frameSamples = Number(message.frameSamples) || 2400;
    const sampleRate = Number(message.sampleRate) || 24000;
    const durationMs = (frameSamples / sampleRate) * 1000;
    this.metrics.backend = 'chromium';
    this.metrics.sampleRate = sampleRate;
    this._deliverAudio(buffer, rms, durationMs);
  }

  _deliverAudio(buffer, rms, durationMs) {
    const now = Date.now();
    this.metrics.active = true;
    this.metrics.frames += 1;
    this.metrics.bytes += buffer.length;
    this.metrics.lastRms = rms;
    this.metrics.maxRms = Math.max(this.metrics.maxRms, rms);
    this.metrics.lastFrameAt = now;
    this.metrics.firstFrameAt ||= now;

    try {
      this.audioHandler?.(buffer, rms, durationMs);
    } catch (error) {
      this.logger?.error?.(`[cyantrans] audio handler failed: ${error.message}`);
    }
  }

  async ensureWindow() {
    if (this.window && !this.window.isDestroyed() && this.loadPromise) {
      await this.loadPromise;
      return this.window;
    }

    const win = new this.BrowserWindow({
      width: 2,
      height: 2,
      show: false,
      frame: false,
      skipTaskbar: true,
      resizable: false,
      focusable: false,
      webPreferences: {
        preload: CAPTURE_PRELOAD,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
        offscreen: false,
      },
    });
    win.setMenuBarVisibility(false);
    this.window = win;
    win.loadFile(CAPTURE_HTML);
    this.loadPromise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('音频捕获窗口加载超时。')), 10000);
      win.webContents.once('did-finish-load', () => {
        clearTimeout(timer);
        resolve();
      });
      win.webContents.once('did-fail-load', (_event, code, description) => {
        clearTimeout(timer);
        reject(new Error(`音频捕获窗口加载失败：${description} (${code})`));
      });
    });

    win.webContents.on('console-message', (_event, ...args) => {
      const details = args[0];
      const message = details && typeof details === 'object' ? details.message : args[1];
      if (message) this.logger?.log?.(`[cyantrans capture] ${message}`);
    });

    win.webContents.on('render-process-gone', (_event, details) => {
      this.logger?.warn?.(`[cyantrans] capture renderer gone: ${details.reason}`);
      this._rejectAll(new Error('音频捕获进程意外退出。'));
      this.window = null;
      this.loadPromise = null;
      this.metrics.active = false;
      this.emit('state', { state: 'error', detail: '音频捕获进程意外退出，请重新开始。' });
    });

    win.on('closed', () => {
      this._rejectAll(new Error('音频捕获窗口已关闭。'));
      this.window = null;
      this.loadPromise = null;
      this.metrics.active = false;
    });

    await this.loadPromise;
    return win;
  }

  _request(command, payload = {}, timeoutMs = 20000) {
    if (!this.window || this.window.isDestroyed()) {
      return Promise.reject(new Error('音频捕获窗口未就绪。'));
    }
    const requestId = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error(`音频捕获请求超时：${command}`));
      }, timeoutMs);
      this.pending.set(requestId, { resolve, reject, timer });
      this.window.webContents.send('capture:command', {
        requestId,
        command,
        ...payload,
      });
    });
  }

  async _startNativeSystemAudio() {
    const native = new NativeWASAPILoopback({ logger: this.logger });
    this.nativeLoopback = native;
    let info;
    try {
      info = await native.start({
        onAudio: (buffer, rms, durationMs) => {
          if (this.nativeLoopback !== native) return;
          this._deliverAudio(buffer, rms, durationMs);
        },
        onError: (error) => {
          if (this.nativeLoopback !== native) return;
          this.metrics.active = false;
          this.emit('state', {
            state: 'error',
            source: 'system',
            backend: 'wasapi-native',
            detail: error.message || 'WASAPI 系统音频捕获已中断。',
          });
        },
      });
    } catch (error) {
      this.nativeLoopback = null;
      try {
        native.stop();
      } catch {
        // Startup failed; nothing to release.
      }
      throw error;
    }

    this.metrics.active = true;
    this.metrics.source = 'system';
    this.metrics.backend = 'wasapi-native';
    this.metrics.sampleRate = info.sampleRate;
    this.metrics.channelCount = info.channelCount;
    this.metrics.trackLabel = info.trackLabel;
    this.emit('state', {
      state: 'capturing',
      source: 'system',
      backend: 'wasapi-native',
      detail: '系统声音捕获中（WASAPI 回环）',
    });
    return {
      source: 'system',
      backend: 'wasapi-native',
      sampleRate: info.sampleRate,
      channelCount: info.channelCount,
      trackLabel: info.trackLabel,
    };
  }

  async start({ source, microphoneId = 'default' }) {
    if (this.metrics.active) {
      await this.stop().catch(() => {});
    }
    this.metrics = this.emptyMetrics();
    this.metrics.source = source;
    this.metrics.startedAt = Date.now();
    this.desiredSource = source;

    if (source === 'system' && NativeWASAPILoopback.isSupported()) {
      try {
        return await this._startNativeSystemAudio();
      } catch (error) {
        this.logger?.warn?.(
          `[cyantrans] native WASAPI unavailable, falling back to Chromium loopback: ${error.message}`,
        );
        this.nativeLoopback = null;
      }
    }

    await this.ensureWindow();
    const result = await this._request(
      'start',
      { source, microphoneId },
      source === 'system' ? 25000 : 15000,
    );
    this.metrics.active = true;
    this.metrics.source = result.source || source;
    this.metrics.backend = 'chromium';
    this.metrics.sampleRate = result.sampleRate || null;
    this.metrics.channelCount = result.channelCount || null;
    this.metrics.trackLabel = result.trackLabel || '';
    this.emit('state', {
      state: 'capturing',
      source: this.metrics.source,
      backend: 'chromium',
      detail: source === 'system' ? '系统声音捕获中' : '麦克风捕获中',
    });
    return result;
  }

  async stop() {
    this.desiredSource = null;
    const native = this.nativeLoopback;
    this.nativeLoopback = null;
    if (native) {
      try {
        native.stop();
      } catch (error) {
        this.logger?.warn?.(`[cyantrans] native capture stop warning: ${error.message}`);
      }
      this.metrics.active = false;
    }

    if (!this.window || this.window.isDestroyed()) {
      this.metrics.active = false;
      return;
    }
    try {
      await this._request('stop', {}, 5000);
    } catch (error) {
      this.logger?.warn?.(`[cyantrans] capture stop warning: ${error.message}`);
    } finally {
      this.metrics.active = false;
    }
  }

  async listDevices() {
    await this.ensureWindow();
    const result = await this._request('list-devices', {}, 5000);
    return result.devices || [];
  }

  async installDisplayMediaHandler(electronSession) {
    electronSession.setDisplayMediaRequestHandler(
      async (request, callback) => {
        let answered = false;
        const respond = (options) => {
          if (answered) return;
          answered = true;
          try {
            callback(options);
          } catch (error) {
            this.logger?.warn?.(`[cyantrans] display media callback warning: ${error.message}`);
          }
        };

        try {
          const requestContentsId = request.frame?.webContents?.id;
          const expectedContentsId = this.window?.webContents?.id;
          if (
            !this.window ||
            this.desiredSource !== 'system' ||
            (requestContentsId && requestContentsId !== expectedContentsId)
          ) {
            respond({});
            return;
          }

          const sources = await this.desktopCapturer.getSources({
            types: ['screen'],
            thumbnailSize: { width: 0, height: 0 },
          });
          if (!sources.length) {
            respond({});
            return;
          }
          const primary = this.screen.getPrimaryDisplay();
          const source =
            sources.find((candidate) => String(candidate.display_id) === String(primary.id)) ||
            sources[0];
          respond({ video: source, audio: 'loopback' });
        } catch (error) {
          this.logger?.error?.(`[cyantrans] display media handler failed: ${error.message}`);
          respond({});
        }
      },
      { useSystemPicker: false },
    );
  }

  getMetrics() {
    return { ...this.metrics };
  }

  _rejectAll(error) {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }

  destroy() {
    this._rejectAll(new Error('应用正在关闭。'));
    if (this.window && !this.window.isDestroyed()) this.window.destroy();
    this.window = null;
    this.loadPromise = null;
  }
}

module.exports = { AudioCaptureController };
