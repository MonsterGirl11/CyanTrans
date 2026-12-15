'use strict';

const { SpeechTranslator } = require('./speech-translator.cjs');
const WebSocket = require('ws');

const AUDIO_CHUNK_BYTES = 9600; // 200 ms of 24 kHz, mono PCM16
const DEFAULT_BASE_URL = 'https://api.openai.com/v1';
const DEFAULT_MODEL = 'gpt-realtime-translate';
const CONNECT_TIMEOUT_MS = 15000;

class TranslationProviderError extends Error {
  constructor(message, { code = 'unknown', cause } = {}) {
    super(message);
    this.name = 'TranslationProviderError';
    this.code = code;
    if (cause) this.cause = cause;
  }
}

function buildTranslationUrl(baseUrl, model) {
  if (typeof baseUrl !== 'string' || !baseUrl.trim()) {
    throw new Error('OpenAI base URL is required.');
  }
  if (typeof model !== 'string' || !model.trim()) {
    throw new Error('A translation model is required.');
  }

  const url = new URL(baseUrl.trim());
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('The OpenAI base URL must use HTTPS.');
  }
  if (url.protocol === 'http:') {
    const localHosts = new Set(['127.0.0.1', 'localhost', '[::1]']);
    if (!localHosts.has(url.hostname)) {
      throw new Error('Insecure HTTP endpoints are only allowed for localhost testing.');
    }
  }

  const basePath = url.pathname.replace(/\/+$/u, '');
  url.pathname = `${basePath}/realtime/translations`.replace(/\/{2,}/gu, '/');
  url.search = '';
  url.searchParams.set('model', model.trim());
  url.hash = '';
  url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:';
  return url;
}

function humanizeTransportError(error) {
  const message = String(error?.message || error || '');
  if (/401|unauthorized/iu.test(message)) {
    return new TranslationProviderError(
      'OpenAI 鉴权失败（401）。请检查 API Key 是否有效，以及账户是否已开通 Realtime API。',
      { code: 'unauthorized', cause: error },
    );
  }
  if (/403|forbidden/iu.test(message)) {
    return new TranslationProviderError(
      'OpenAI 拒绝访问（403）。请确认该 API Key 有 gpt-realtime-translate 权限。',
      { code: 'forbidden', cause: error },
    );
  }
  if (/429|rate limit/iu.test(message)) {
    return new TranslationProviderError(
      'OpenAI 请求过于频繁或额度不足（429）。请检查余额和速率限制。',
      { code: 'rate_limited', cause: error },
    );
  }
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|network|fetch failed/iu.test(message)) {
    return new TranslationProviderError(
      '无法连接 OpenAI Realtime API。请检查网络或代理设置。',
      { code: 'network', cause: error },
    );
  }
  return new TranslationProviderError(`OpenAI Realtime 连接失败：${message}`, {
    code: 'transport',
    cause: error,
  });
}

class OpenAIRealtimeTranslator extends SpeechTranslator {
  /**
   * @param {{
   *   apiKey: string,
   *   model?: string,
   *   transcriptionModel?: string,
   *   targetLanguage?: string,
   *   includeSource?: boolean,
   *   baseUrl?: string,
   *   logger?: Pick<Console, 'warn'|'error'>,
   * }} options
   */
  constructor({
    apiKey,
    model = DEFAULT_MODEL,
    transcriptionModel = 'gpt-4o-transcribe',
    targetLanguage = 'zh',
    includeSource = true,
    baseUrl = DEFAULT_BASE_URL,
    logger = console,
  }) {
    super();
    if (!apiKey) throw new Error('An OpenAI API key is required.');
    this.apiKey = apiKey;
    this.model = model;
    this.transcriptionModel = transcriptionModel;
    this.targetLanguage = targetLanguage;
    this.includeSource = includeSource;
    this.baseUrl = baseUrl;
    this.logger = logger;

    this.ws = null;
    this.ready = false;
    this.stopping = false;
    this.failed = false;
    this.audioTail = Buffer.alloc(0);
    this.bytesSent = 0;
    this._startPromise = null;
    this._resolveStart = null;
    this._rejectStart = null;
    this._connectTimer = null;
    this._closeWaiters = new Set();
  }

  get engineName() {
    return 'openai';
  }

  start() {
    if (this._startPromise) return this._startPromise;

    this._startPromise = new Promise((resolve, reject) => {
      this._resolveStart = resolve;
      this._rejectStart = reject;
    });

    let url;
    try {
      url = buildTranslationUrl(this.baseUrl, this.model);
    } catch (error) {
      this._rejectStart?.(error);
      return this._startPromise;
    }

    this.emit('status', { state: 'connecting', detail: '正在连接 OpenAI Realtime…' });

    try {
      this.ws = new WebSocket(url, {
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
        },
        maxPayload: 16 * 1024 * 1024,
        perMessageDeflate: false,
      });
    } catch (error) {
      this._fail(humanizeTransportError(error));
      return this._startPromise;
    }

    this._connectTimer = setTimeout(() => {
      this._fail(
        new TranslationProviderError('连接 OpenAI Realtime 超时，请检查网络。', {
          code: 'timeout',
        }),
      );
    }, CONNECT_TIMEOUT_MS);

    this.ws.on('open', () => {
      this.emit('status', { state: 'configuring', detail: '正在配置翻译会话…' });
    });

    this.ws.on('message', (data) => this._handleMessage(data));

    this.ws.on('unexpected-response', (_request, response) => {
      let body = '';
      response.on('data', (chunk) => {
        body += chunk.toString();
        if (body.length > 4000) body = body.slice(0, 4000);
      });
      response.on('end', () => {
        let detail = `HTTP ${response.statusCode}`;
        try {
          const parsed = JSON.parse(body);
          if (parsed?.error?.message) detail = `${detail}: ${parsed.error.message}`;
        } catch {
          // Keep the status line only.
        }
        this._fail(humanizeTransportError(new Error(detail)));
      });
    });

    this.ws.on('error', (error) => {
      if (this.stopping || this.failed) return;
      this._fail(humanizeTransportError(error));
    });

    this.ws.on('close', (code, reasonBuffer) => {
      clearTimeout(this._connectTimer);
      const reason = reasonBuffer?.toString?.() || '';
      const wasReady = this.ready;
      this.ready = false;
      this._settleClose();

      if (!this.stopping && !this.failed) {
        const message = `OpenAI Realtime 连接已断开（${code}${reason ? `: ${reason}` : ''}）。`;
        if (wasReady) {
          this.emit('status', { state: 'disconnected', detail: message });
          this.emit('providerError', new TranslationProviderError(message, { code: 'closed' }));
        } else if (this._rejectStart) {
          this._rejectStart(new TranslationProviderError(message, { code: 'closed' }));
          this._clearStartHandlers();
        }
      }
    });

    return this._startPromise;
  }

  _handleMessage(raw) {
    let event;
    try {
      event = JSON.parse(raw.toString());
    } catch {
      this.logger?.warn?.('[cyantrans] ignored malformed Realtime event');
      return;
    }
    if (!event || typeof event.type !== 'string') return;

    switch (event.type) {
      case 'session.created': {
        this._send({
          type: 'session.update',
          session: {
            audio: {
              input: {
                transcription: this.includeSource
                  ? { model: this.transcriptionModel }
                  : null,
              },
              output: {
                language: this.targetLanguage,
              },
            },
          },
        });
        break;
      }
      case 'session.updated': {
        clearTimeout(this._connectTimer);
        this.ready = true;
        this.emit('status', { state: 'ready', detail: 'OpenAI Realtime 已连接' });
        if (this._resolveStart) {
          this._resolveStart();
          this._clearStartHandlers();
        }
        this._flushAudioTail();
        break;
      }
      case 'session.input_transcript.delta': {
        if (typeof event.delta === 'string' && event.delta) {
          this.emit('sourceDelta', event.delta);
        }
        break;
      }
      case 'session.output_transcript.delta': {
        if (typeof event.delta === 'string' && event.delta) {
          this.emit('translationDelta', event.delta);
        }
        break;
      }
      case 'session.output_audio.delta': {
        // Text subtitles only: translated audio is intentionally not played.
        break;
      }
      case 'session.closed': {
        this.ready = false;
        this._settleClose();
        this.emit('status', { state: 'closed', detail: '翻译会话已结束' });
        break;
      }
      case 'error': {
        const message = event?.error?.message || 'OpenAI Realtime 返回了未知错误。';
        const code = event?.error?.code || event?.error?.type || 'api_error';
        this._fail(new TranslationProviderError(message, { code }));
        break;
      }
      default:
        break;
    }
  }

  pushAudio(buffer) {
    if (!this.ready || !this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    if (!buffer || buffer.length === 0) return false;
    this.audioTail = Buffer.concat([this.audioTail, Buffer.from(buffer)]);

    let offset = 0;
    while (this.audioTail.length - offset >= AUDIO_CHUNK_BYTES) {
      const chunk = this.audioTail.subarray(offset, offset + AUDIO_CHUNK_BYTES);
      this._sendAudioChunk(chunk);
      offset += AUDIO_CHUNK_BYTES;
    }
    if (offset > 0) this.audioTail = this.audioTail.subarray(offset);
    return true;
  }

  _flushAudioTail() {
    if (this.audioTail.length === 0) return;
    this._sendAudioChunk(this.audioTail);
    this.audioTail = Buffer.alloc(0);
  }

  _sendAudioChunk(chunk) {
    if (!this.ready || this.ws?.readyState !== WebSocket.OPEN) return;
    this._send({
      type: 'session.input_audio_buffer.append',
      audio: Buffer.from(chunk).toString('base64'),
    });
    this.bytesSent += chunk.length;
  }

  updateTargetLanguage(language) {
    if (typeof language !== 'string' || !language) return;
    this.targetLanguage = language;
    if (this.ready) {
      this._send({
        type: 'session.update',
        session: { audio: { output: { language } } },
      });
    }
  }

  setIncludeSource(includeSource) {
    this.includeSource = Boolean(includeSource);
    if (this.ready) {
      this._send({
        type: 'session.update',
        session: {
          audio: {
            input: {
              transcription: this.includeSource
                ? { model: this.transcriptionModel }
                : null,
            },
          },
        },
      });
    }
  }

  _send(payload) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(JSON.stringify(payload));
      return true;
    } catch (error) {
      this._fail(humanizeTransportError(error));
      return false;
    }
  }

  _fail(error) {
    if (this.failed || this.stopping) return;
    this.failed = true;
    this.ready = false;
    clearTimeout(this._connectTimer);
    const normalized =
      error instanceof TranslationProviderError ? error : humanizeTransportError(error);
    if (this._rejectStart) {
      this._rejectStart(normalized);
      this._clearStartHandlers();
    }
    this.emit('providerError', normalized);
    try {
      this.ws?.terminate();
    } catch {
      // Already closed.
    }
  }

  _clearStartHandlers() {
    this._resolveStart = null;
    this._rejectStart = null;
  }

  _settleClose() {
    for (const resolve of this._closeWaiters) resolve();
    this._closeWaiters.clear();
  }

  async stop({ timeoutMs = 2200 } = {}) {
    this.stopping = true;
    clearTimeout(this._connectTimer);
    this.ready = false;
    if (this._rejectStart) {
      this._rejectStart(new TranslationProviderError('翻译会话已停止。', { code: 'stopped' }));
      this._clearStartHandlers();
    }
    if (!this.ws) return;

    const state = this.ws.readyState;
    if (state === WebSocket.CLOSED) return;

    if (state === WebSocket.OPEN) {
      const closed = new Promise((resolve) => this._closeWaiters.add(resolve));
      try {
        this.ws.send(JSON.stringify({ type: 'session.close' }));
      } catch {
        // Fall through to transport close.
      }
      await Promise.race([closed, new Promise((resolve) => setTimeout(resolve, timeoutMs))]);
    }

    if (this.ws.readyState !== WebSocket.CLOSED) {
      try {
        this.ws.close(1000, 'client stopping');
      } catch {
        // Already closing.
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
      if (this.ws.readyState !== WebSocket.CLOSED) {
        try {
          this.ws.terminate();
        } catch {
          // Already closed.
        }
      }
    }
    this._settleClose();
  }
}

module.exports = {
  AUDIO_CHUNK_BYTES,
  DEFAULT_BASE_URL,
  DEFAULT_MODEL,
  OpenAIRealtimeTranslator,
  TranslationProviderError,
  buildTranslationUrl,
  humanizeTransportError,
};

