'use strict';

const { EventEmitter } = require('node:events');
const { CaptionSegmenter } = require('./caption-segmenter.cjs');
const { VoiceActivityDetector } = require('./vad.cjs');
const { createTranslator } = require('./providers/provider-factory.cjs');
const { languageLabel } = require('./languages.cjs');
const {
  DEFAULT_LOCAL_SOURCE_LANGUAGE,
  DEFAULT_LOCAL_WHISPER_MODEL,
  LOCAL_LANGUAGE_CODES,
  localLanguageLabel,
} = require('./local/languages.cjs');

function resolveEngine(requestedEngine, hasApiKey) {
  if (requestedEngine === 'local') {
    // Local mode is independent of OpenAI credentials by design.
    return 'local';
  }
  if (['openai', 'deepseek', 'custom'].includes(requestedEngine)) {
    if (!hasApiKey) {
      throw new Error('未配置 API Key。请在设置中填写对应服务商的 API Key，或改用本地离线。');
    }
    return requestedEngine;
  }
  if (requestedEngine === 'demo') return 'demo';
  // 'auto' and unknown legacy values must never silently start a paid API
  // session. They resolve to the local offline engine instead.
  return 'local';
}

/**
 * Owns the live translation session: audio in, provider events, VAD, and
 * subtitle segmentation. UI windows only receive small IPC events.
 */
class TranslationService extends EventEmitter {
  constructor({ logger = console, providerFactory = createTranslator } = {}) {
    super();
    this.logger = logger;
    this.providerFactory = providerFactory;
    this.state = 'idle';
    this.engine = null;
    this.targetLanguage = 'zh';
    this.localSourceLanguage = DEFAULT_LOCAL_SOURCE_LANGUAGE;
    this.localWhisperModel = DEFAULT_LOCAL_WHISPER_MODEL;
    this.displayMode = 'both';
    this.skipTranslationInSourceMode = false;
    this.skipTranslationActive = false;
    this.pivotUsed = false;
    this.pivotPath = null;
    this.includeSource = true;
    this.silenceMs = 900;
    this.source = null;
    this.startedAt = null;
    this.lastError = null;
    this.level = 0;
    this.provider = null;
    this.vad = new VoiceActivityDetector({ silenceMs: this.silenceMs });
    this.segmenter = this._createSegmenter();
    this.ticker = null;
  }

  _createSegmenter() {
    return new CaptionSegmenter({
      maxChars: 96,
      finalizeAfterMs: this.silenceMs + 350,
      onFinalized: (entry) => {
        this.emit('captionFinalized', {
          timestamp: Number(entry.finalizedAt) || Date.now(),
          source: entry.source || '',
          translation: entry.translation || '',
          sourceLanguage: this.engine === 'local' ? this.localSourceLanguage : 'auto',
          targetLanguage: this.targetLanguage,
          audioSource: this.source || 'unknown',
          engine: this.engine || 'unknown',
        });
      },
    });
  }

  get isActive() {
    return this.state === 'connecting' || this.state === 'live';
  }

  getStatus() {
    return {
      state: this.state,
      engine: this.engine,
      demo: this.engine === 'demo',
      local: this.engine === 'local',
      targetLanguage: this.targetLanguage,
      targetLanguageLabel:
        this.engine === 'local'
          ? localLanguageLabel(this.targetLanguage)
          : languageLabel(this.targetLanguage),
      sourceLanguage: this.engine === 'local' ? this.localSourceLanguage : null,
      localWhisperModel: this.engine === 'local' ? this.localWhisperModel : null,
      displayMode: this.displayMode,
      skipTranslationInSourceMode: this.skipTranslationInSourceMode,
      skipTranslationActive: this.engine === 'local' && this.skipTranslationActive,
      pivotUsed: this.engine === 'local' ? this.pivotUsed : false,
      pivotPath: this.engine === 'local' ? this.pivotPath : null,
      includeSource: this.includeSource,
      source: this.source,
      startedAt: this.startedAt,
      level: this.level,
      detail: this._detail || '',
      error: this.lastError,
    };
  }

  _emitStatus(state = this.state, detail = this._detail) {
    this.state = state;
    this._detail = detail;
    this.emit('status', this.getStatus());
  }

  async start({
    engine = 'auto',
    apiKey = null,
    source = 'mic',
    targetLanguage = 'zh',
    localSourceLanguage = DEFAULT_LOCAL_SOURCE_LANGUAGE,
    localWhisperModel = DEFAULT_LOCAL_WHISPER_MODEL,
    displayMode = 'both',
    skipTranslationInSourceMode = false,
    includeSource = true,
    silenceMs = 900,
    baseUrl,
    model,
    transcriptionModel = 'gpt-4o-transcribe',
    localDataDir,
    pythonPath,
    localScriptPath,
    workerFactory,
    translateText,
    segmenterOptions,
  } = {}) {
    if (this.isActive) throw new Error('已有翻译会话正在运行。');

    const resolvedEngine = resolveEngine(engine, Boolean(apiKey));
    this.engine = resolvedEngine;
    this.targetLanguage = targetLanguage;
    this.localSourceLanguage = localSourceLanguage;
    this.localWhisperModel = localWhisperModel;
    this.displayMode = ['source', 'both', 'translation'].includes(displayMode)
      ? displayMode
      : 'both';
    this.skipTranslationInSourceMode = Boolean(skipTranslationInSourceMode);
    this.skipTranslationActive = false;
    this.pivotUsed = false;
    this.pivotPath = null;
    this.includeSource = Boolean(includeSource);
    this.silenceMs = Math.max(400, Number(silenceMs) || 900);
    this.source = source;
    this.startedAt = null;
    this.lastError = null;
    this.level = 0;
    this.vad = new VoiceActivityDetector({ silenceMs: this.silenceMs });
    this.segmenter = this._createSegmenter();
    this.segmenter.reset(Date.now());

    const provider = this.providerFactory({
      engine: resolvedEngine,
      apiKey,
      targetLanguage,
      includeSource,
      transcriptionModel,
      model,
      baseUrl,
      sourceLanguage: localSourceLanguage,
      whisperModel: localWhisperModel,
      skipTranslation: this._shouldSkipTranslation(),
      silenceMs: this.silenceMs,
      localDataDir,
      pythonPath,
      localScriptPath,
      workerFactory,
      translateText,
      segmenterOptions,
      logger: this.logger,
    });
    this.provider = provider;
    this._updateSkipTranslation();

    const guard = (callback) => (...args) => {
      if (this.provider !== provider) return;
      callback(...args);
    };

    provider.on(
      'status',
      guard((status) => {
        if (status.state === 'ready') {
          this.startedAt = this.startedAt || Date.now();
          this._emitStatus('live', status.detail || '实时翻译已连接');
          this._startTicker();
          this.emit('caption', this.segmenter.snapshot());
        } else if (status.state === 'connecting' || status.state === 'configuring') {
          this._detail = status.detail;
          if (this.state === 'connecting') this._emitStatus('connecting', status.detail);
        } else if (status.state === 'disconnected') {
          if (this.state === 'live') this._detail = status.detail;
        }
      }),
    );

    provider.on(
      'sourceDelta',
      guard((delta) => {
        if (this.state !== 'live') return;
        const snapshot = this.segmenter.addSourceDelta(delta, Date.now());
        if (snapshot) this.emit('caption', snapshot);
      }),
    );

    provider.on(
      'translationDelta',
      guard((delta) => {
        if (this.state !== 'live') return;
        const snapshot = this.segmenter.addTranslationDelta(delta, Date.now());
        if (snapshot) this.emit('caption', snapshot);
      }),
    );

    provider.on(
      'providerError',
      guard((error) => this._handleProviderError(error)),
    );

    provider.on(
      'pivot',
      guard((info) => {
        if (this.engine !== 'local') return;
        const next = Boolean(info?.pivotUsed);
        const changed = next !== this.pivotUsed;
        this.pivotUsed = next;
        this.pivotPath = Array.isArray(info?.path) ? info.path : null;
        if (changed) this._emitStatus(this.state, this._detail);
      }),
    );

    this._emitStatus(
      'connecting',
      resolvedEngine === 'demo'
        ? '正在准备演示字幕…'
        : resolvedEngine === 'local'
          ? 'Cyan 正在准备智能引擎…'
          : '正在连接 OpenAI Realtime…',
    );
    this.emit('caption', this.segmenter.snapshot());

    try {
      await provider.start();
    } catch (error) {
      if (this.provider !== provider) return;
      if (this.state !== 'error') this._handleProviderError(error);
      throw error;
    }

    if (this.provider !== provider) return;
    if (this.state === 'connecting') {
      // Providers normally emit ready before start() resolves. This is a safe
      // fallback for compatible endpoints.
      this.startedAt = this.startedAt || Date.now();
      this._emitStatus('live', '实时翻译已连接');
      this._startTicker();
    }
  }

  _startTicker() {
    if (this.ticker) return;
    this.ticker = setInterval(() => {
      if (this.state !== 'live') return;
      const snapshot = this.segmenter.tick(Date.now());
      if (snapshot) this.emit('caption', snapshot);
    }, 250);
    this.ticker.unref?.();
  }

  _stopTicker() {
    if (this.ticker) {
      clearInterval(this.ticker);
      this.ticker = null;
    }
  }

  handleAudio(buffer, rms, durationMs = 100) {
    if (this.state !== 'live' || !this.provider) return;
    const now = Date.now();
    const result = this.vad.push(rms, durationMs);

    this.level = Math.min(1, this.level * 0.45 + result.rms * 0.55);
    this.segmenter.setSpeaking(result.speaking, now);
    this.emit('level', { level: this.level, speaking: result.speaking, threshold: result.threshold });
    this.provider.pushAudio(buffer);
  }

  _shouldSkipTranslation() {
    // Kept as a compatibility hook, but translation is never skipped: the
    // local engine is free and history must always contain both languages.
    return false;
  }

  _updateSkipTranslation() {
    const providerSupportsSkip =
      typeof this.provider?.setSkipTranslation === 'function';
    this.skipTranslationActive = Boolean(
      providerSupportsSkip && this._shouldSkipTranslation(),
    );
    this.provider?.setSkipTranslation?.(this.skipTranslationActive);
  }

  setDisplayMode(mode) {
    const next = ['source', 'both', 'translation'].includes(mode) ? mode : 'both';
    if (next === this.displayMode) return;
    this.displayMode = next;
    this._updateSkipTranslation();
    this._emitStatus(this.state, this._detail);
  }

  setSkipTranslationInSourceMode(enabled) {
    const next = Boolean(enabled);
    if (next === this.skipTranslationInSourceMode) return;
    this.skipTranslationInSourceMode = next;
    this._updateSkipTranslation();
    this._emitStatus(this.state, this._detail);
  }

  setSourceLanguage(language) {
    const next = String(language || 'auto').trim().toLowerCase();
    if (next !== 'auto' && !LOCAL_LANGUAGE_CODES.has(next)) return;
    this.localSourceLanguage = next;
    this.provider?.updateSourceLanguage?.(next);
    this.pivotUsed = false;
    this.pivotPath = null;
  }

  setTargetLanguage(language) {
    this.targetLanguage = language;
    this.provider?.updateTargetLanguage?.(language);
    if (this.engine === 'local') {
      this.pivotUsed = false;
      this.pivotPath = null;
    }
    this.segmenter.reset(Date.now());
    this.emit('caption', this.segmenter.snapshot());
    this._emitStatus(this.state, `目标语言已切换为 ${languageLabel(language)}`);
  }

  setIncludeSource(includeSource) {
    this.includeSource = Boolean(includeSource);
    this.provider?.setIncludeSource?.(this.includeSource);
    this.segmenter.reset(Date.now());
    this.emit('caption', this.segmenter.snapshot());
  }

  setSilenceMs(silenceMs) {
    this.silenceMs = Math.max(400, Number(silenceMs) || 900);
    this.vad.setSilenceMs(this.silenceMs);
    this.segmenter.setFinalizeDelay(this.silenceMs + 350);
    this.provider?.setSilenceMs?.(this.silenceMs);
  }

  _handleProviderError(error) {
    if (this.state === 'stopping' || this.state === 'idle' || this.state === 'error') return;
    this.lastError = error?.message || String(error);
    this._stopTicker();
    const finalCaption = this.segmenter.finalize(Date.now());
    if (finalCaption) this.emit('caption', finalCaption);
    this.level = 0;
    this._emitStatus('error', this.lastError);
    this.emit('fatal', error);
  }

  async stop() {
    if (this.state === 'idle' && !this.provider) return;
    const provider = this.provider;
    this.provider = null;
    this._stopTicker();
    this._emitStatus('stopping', '正在结束会话…');

    const finalCaption = this.segmenter.finalize(Date.now());
    if (finalCaption) this.emit('caption', finalCaption);

    if (provider) {
      try {
        await provider.stop();
      } catch (error) {
        this.logger?.warn?.(`[cyantrans] provider stop failed: ${error.message}`);
      }
    }

    this.engine = null;
    this.source = null;
    this.startedAt = null;
    this.level = 0;
    this.pivotUsed = false;
    this.pivotPath = null;
    this.vad.reset();
    this._emitStatus('idle', '待机');
    this.emit('level', { level: 0, speaking: false, threshold: this.vad.threshold() });
  }
}

module.exports = { TranslationService, resolveEngine };

