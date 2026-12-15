'use strict';

const {
  LOCAL_LANGUAGE_CODES,
  LOCAL_WHISPER_MODELS,
  localLanguageLabel,
  normalizeLocalLanguage,
  normalizeWhisperModel,
} = require('../local/languages.cjs');
const { PcmSpeechSegmenter } = require('../local/audio-segmenter.cjs');
const { LocalWorkerClient } = require('../local/worker-client.cjs');
const {
  NativeWhisperASR,
  nativeWhisperAvailable,
  whisperModelStatus,
} = require('../local/whisper-native.cjs');
const {
  buildLocalPaths,
  ensureLocalDirectories,
  resolveLocalDataDir,
} = require('../local/paths.cjs');
const { SpeechTranslator } = require('./speech-translator.cjs');

const DEFAULT_TRANSCRIBE_TIMEOUT_MS = 180000;
const DEFAULT_STOP_GRACE_MS = 1200;
const MAX_QUEUED_SEGMENTS = 6;
const CJK_LANGUAGES = new Set(['zh', 'zt', 'ja', 'ko']);

class LocalTranslatorError extends Error {
  constructor(message, { code = 'local_error', details, cause, remediation } = {}) {
    super(message);
    this.name = 'LocalTranslatorError';
    this.code = code;
    this.details = details || {};
    this.retryable = true;
    this.remediation = remediation || null;
    if (cause) this.cause = cause;
  }
}

function needsSpace(language) {
  return !CJK_LANGUAGES.has(language);
}

/**
 * Fully local speech-to-subtitles provider.
 *
 * Audio arrives as 24 kHz mono PCM16, is segmented on silence, transcribed by a
 * workspace-local Whisper checkpoint and translated by Qwen packs. There is no
 * network path and no API fallback: missing Python/Whisper/packs produce a
 * recoverable `providerError` and leave the session in the error state.
 */
class LocalSpeechTranslator extends SpeechTranslator {
  constructor({
    sourceLanguage = 'auto',
    targetLanguage = 'zh',
    whisperModel = 'tiny',
    skipTranslation = false,
    includeSource = true,
    silenceMs = 900,
    dataDir,
    pythonPath,
    scriptPath,
    workerFactory,
    translateText,
    logger = console,
    transcribeTimeoutMs = DEFAULT_TRANSCRIBE_TIMEOUT_MS,
    stopGraceMs = DEFAULT_STOP_GRACE_MS,
    segmenterOptions = {},
  } = {}) {
    super();
    this.sourceLanguage = sourceLanguage;
    this.targetLanguage = targetLanguage;
    this.whisperModel = whisperModel;
    this.skipTranslation = Boolean(skipTranslation);
    this.includeSource = Boolean(includeSource);
    this.silenceMs = Math.max(400, Number(silenceMs) || 900);
    this.dataDir = resolveLocalDataDir(dataDir);
    this.pythonPath = pythonPath;
    this.scriptPath = scriptPath;
    this.workerFactory = workerFactory;
    this.translateText = typeof translateText === 'function' ? translateText : null;
    this.logger = logger;
    this.transcribeTimeoutMs = Math.max(
      5000,
      Number(transcribeTimeoutMs) || DEFAULT_TRANSCRIBE_TIMEOUT_MS,
    );
    this.stopGraceMs = Math.max(200, Number(stopGraceMs) || DEFAULT_STOP_GRACE_MS);

    this.worker = null;
    this.workerInfo = null;
    this.native = null;
    this.ready = false;
    this.stopping = false;
    this.failed = false;
    this.queue = [];
    this.draining = false;
    this.drainTask = null;
    this.emittedSegments = 0;
    this.pivotUsed = false;
    this.pivotPath = null;
    this.generation = 0;
    this.paths = buildLocalPaths(this.dataDir);
    this.segmenter = new PcmSpeechSegmenter({
      sampleRate: 24000,
      silenceMs: this.silenceMs,
      ...segmenterOptions,
    });
  }

  get engineName() {
    return 'local';
  }

  _createWorker() {
    if (this.workerFactory) {
      return this.workerFactory({
        dataDir: this.dataDir,
        pythonPath: this.pythonPath,
        scriptPath: this.scriptPath,
        logger: this.logger,
      });
    }
    return new LocalWorkerClient({
      pythonPath: this.pythonPath,
      scriptPath: this.scriptPath,
      dataDir: this.dataDir,
      logger: this.logger,
      label: 'local-translator',
    });
  }

  async start() {
    if (this.ready) return;
    if (this.failed) {
      throw new LocalTranslatorError('本地翻译已失败，请重试。', { code: 'local_failed' });
    }

    const source = String(this.sourceLanguage || 'auto').trim().toLowerCase();
    const target = String(this.targetLanguage || 'zh').trim().toLowerCase();
    const sourceAuto = source === 'auto';
    if ((!sourceAuto && !LOCAL_LANGUAGE_CODES.has(source)) || !LOCAL_LANGUAGE_CODES.has(target)) {
      throw this._raise(
        new LocalTranslatorError('本地模式不支持所选语言组合。', {
          code: 'unsupported_language',
          details: { source, target },
        }),
      );
    }
    if (!sourceAuto && source === target) {
      throw this._raise(
        new LocalTranslatorError('本地模式下原文语言与译文语言不能相同。', {
          code: 'invalid_direction',
          details: { source, target },
        }),
      );
    }
    const model = String(this.whisperModel || '').trim().toLowerCase();
    if (!LOCAL_WHISPER_MODELS.includes(model)) {
      throw this._raise(
        new LocalTranslatorError(`不支持的 Cyan 语音核心：${model}。`, {
          code: 'unsupported_model',
          details: { supported: LOCAL_WHISPER_MODELS },
        }),
      );
    }
    this.sourceLanguage = source;
    this.targetLanguage = target;
    this.whisperModel = model;
    this._emitStatus('connecting', 'Cyan 正在启动…');

    try {
      ensureLocalDirectories(this.dataDir);
    } catch (error) {
      throw this._raise(
        new LocalTranslatorError(`无法创建本地数据目录：${error.message}`, {
          code: 'local_data_dir_failed',
          cause: error,
        }),
      );
    }

    // Prefer the bundled whisper.cpp addon: it works on machines without
    // Python/torch and needs no Visual C++ runtime.
    if (nativeWhisperAvailable() && whisperModelStatus(this.dataDir).installed) {
      this._emitStatus('connecting', 'Cyan 正在加载语音核心…');
      const native = new NativeWhisperASR({ dataDir: this.dataDir, logger: this.logger });
      try {
        await native.load();
      } catch (error) {
        throw this._raise(
          new LocalTranslatorError(`本地语音核心加载失败：${error.message}`, {
            code: 'native_whisper_failed',
            remediation: 'whisper_missing',
            cause: error,
          }),
        );
      }
      if (!this.skipTranslation && !this.translateText) {
        await native.release().catch(() => {});
        throw this._raise(
          new LocalTranslatorError('Cyan 智能引擎尚未就绪。请先在设置中下载或导入核心组件。', {
            code: 'agent_model_missing',
          }),
        );
      }
      this.native = native;
      this.ready = true;
      this.stopping = false;
      this._emitStatus(
        'ready',
        `Cyan 本地模式已就绪：whisper.cpp ${model} + Cyan 智能引擎 ${
          source === 'auto' ? '自动检测' : localLanguageLabel(source)
        } → ${localLanguageLabel(target)}。`,
      );
      return;
    }

    const worker = this._createWorker();
    this.worker = worker;
    worker.on?.('stderr', (line) => {
      if (process.env.FUYI_LOCAL_DEBUG === '1') this.logger?.warn?.(`[cyantrans local] ${line}`);
    });
    worker.on?.('exit', (info) => {
      if (this.stopping || this.failed) return;
      const tail = Array.isArray(info?.stderr) ? info.stderr.slice(-3).join(' | ') : '';
      this._fail(
        new LocalTranslatorError(
          `本地引擎进程已退出（code ${info?.code ?? '?'}）${tail ? `：${tail}` : ''}`,
          {
            code: 'worker_exited',
            remediation: info?.remediation || null,
            details: info,
          },
        ),
      );
    });

    let status;
    try {
      this.workerInfo = await worker.start();
      status = await worker.request(
        'asr_status',
        { model },
        { timeoutMs: 30000 },
      );
    } catch (error) {
      throw this._raise(error);
    }

    const whisper = status?.whisper;
    if (whisper && whisper.installed === false) {
      throw this._raise(
        new LocalTranslatorError(
          '当前安装包缺少离线语音识别组件（Whisper），本地实时字幕暂不可用。' +
            '已切换至轻量级文本模式：文本翻译与图片识别仍可正常使用。',
          {
            code: 'whisper_not_installed',
            remediation: 'whisper_missing',
            details: { paths: status.paths },
          },
        ),
      );
    }
    if (whisper && whisper.modelPresent === false) {
      throw this._raise(
        new LocalTranslatorError(
          `未找到 Cyan 语音核心 ${model}.pt。请把核心文件放到 ${whisper.modelsDir || this.paths.modelsDir}。`,
          {
            code: 'whisper_model_missing',
            remediation: 'model',
            details: { model, modelPath: whisper.modelPath, modelsDir: whisper.modelsDir },
          },
        ),
      );
    }
    if (!this.skipTranslation && !this.translateText) {
      throw this._raise(
        new LocalTranslatorError('Cyan 智能引擎尚未就绪。请先在设置中下载或导入核心组件。', {
          code: 'agent_model_missing',
        }),
      );
    }

    try {
      if (typeof worker.request === 'function') {
        this._emitStatus('connecting', `Cyan 正在加载语音核心…`);
        await worker.request('warmup_asr', { model }, { timeoutMs: 180000 });
        if (this.stopping || this.failed) return;
        this._emitStatus('connecting', 'Cyan 语音核心已加载，正在启动音频捕获…');
      }
    } catch (error) {
      throw this._raise(
        new LocalTranslatorError('Cyan 语音核心加载失败。请检查核心文件是否完整。', {
          code: 'local_warmup_failed',
          cause: error,
          details: { model, from: source, to: target },
        }),
      );
    }
    this.ready = true;
    this.stopping = false;
    this._emitStatus(
      'ready',
      `Cyan 本地模式已就绪：Cyan 语音核心 ${model} + Cyan 智能引擎 ${source === 'auto' ? '自动检测' : localLanguageLabel(source)} → ${localLanguageLabel(target)}。`,
    );
  }

  _raise(error) {
    const normalized = this._normalizeError(error);
    if (!this.failed && !this.stopping) {
      this.failed = true;
      this.ready = false;
      this.queue = [];
      this.emit('providerError', normalized);
      void this._closeWorker();
    }
    return normalized;
  }

  _normalizeError(error) {
    if (error instanceof LocalTranslatorError) return error;
    if (error && typeof error.message === 'string') {
      return new LocalTranslatorError(error.message, {
        code: error.code || 'local_error',
        details: error.details,
        remediation: error.remediation || null,
        cause: error,
      });
    }
    return new LocalTranslatorError(`本地翻译失败：${String(error)}`, { code: 'local_error' });
  }

  pushAudio(buffer) {
    if (!this.ready || this.stopping || this.failed) return false;
    if (!buffer || !buffer.length) return false;
    const segments = this.segmenter.push(buffer);
    for (const segment of segments) {
      if (!segment || !segment.length) continue;
      if (this.queue.length >= MAX_QUEUED_SEGMENTS) {
        this.queue.shift();
        this.logger?.warn?.(
          `[cyantrans local] ASR backlog exceeded ${MAX_QUEUED_SEGMENTS} segments; dropped oldest.`,
        );
      }
      this.queue.push(segment);
    }
    if (this.queue.length && !this.draining) {
      void this._drain();
    }
    return true;
  }

  async _drain() {
    if (this.draining) return this.drainTask;
    this.draining = true;
    this.drainTask = (async () => {
      while (this.queue.length && !this.stopping && !this.failed) {
        const segment = this.queue.shift();
        await this._processSegment(segment);
      }
    })().finally(() => {
      this.draining = false;
      this.drainTask = null;
    });
    return this.drainTask;
  }

  async _processSegment(pcm) {
    if (!this.worker && !this.native) return;
    const generation = this.generation;
    const payload = {
      pcmBase64: pcm.toString('base64'),
      from: this.sourceLanguage,
      model: this.whisperModel,
      sampleRate: 24000,
    };

    let result;
    try {
      if (this.native) {
        const nativeResult = await this.native.transcribe(pcm, {
          language: this.sourceLanguage,
          sampleRate: 24000,
        });
        result = {
          source: nativeResult.text,
          language: nativeResult.language,
        };
      } else {
        result = await this.worker.request('transcribe', payload, {
          timeoutMs: this.transcribeTimeoutMs,
        });
      }
    } catch (error) {
      if (this.stopping || this.failed) return;
      this._fail(error);
      return;
    }
    if (this.stopping || this.failed) return;
    if (generation !== this.generation) return;

    const source = typeof result?.source === 'string' ? result.source.trim() : '';
    if (!source) return;
    const detectedLanguage =
      typeof result?.language === 'string' && LOCAL_LANGUAGE_CODES.has(result.language)
        ? result.language
        : this.sourceLanguage === 'auto'
          ? 'auto'
          : this.sourceLanguage;
    let translation = '';
    if (!this.skipTranslation && detectedLanguage === this.targetLanguage) {
      translation = source;
    } else if (!this.skipTranslation) {
      try {
        translation = String(
          await this.translateText(source, this.targetLanguage, detectedLanguage),
        ).trim();
      } catch (error) {
        this._fail(
          new LocalTranslatorError(
            `Cyan 暂时无法回答，请检查网络或本地组件：${error.message || error}`,
            { code: 'agent_translate_failed', cause: error },
          ),
        );
        return;
      }
    }
    if (this.stopping || this.failed) return;

    const sourceSeparator =
      this.emittedSegments > 0 && needsSpace(detectedLanguage) ? ' ' : '';
    const targetSeparator =
      this.emittedSegments > 0 && needsSpace(this.targetLanguage) ? ' ' : '';

    if (this.includeSource && source) {
      this.emit('sourceDelta', `${sourceSeparator}${source}`);
    }
    if (translation) {
      this.emit('translationDelta', `${targetSeparator}${translation}`);
    }
    this.emittedSegments += 1;
    this.emit('segment', {
      source,
      translation,
      pivotUsed: false,
      sourceLanguage: detectedLanguage,
      path: [detectedLanguage, this.targetLanguage],
      durationMs: result?.durationMs,
      asrMs: result?.asrMs,
      translateMs: result?.translateMs,
    });
  }

  _fail(error) {
    if (this.stopping || this.failed) return;
    const normalized = this._normalizeError(error);
    this.failed = true;
    this.ready = false;
    this.queue = [];
    this.emit('providerError', normalized);
    void this._closeWorker();
  }

  updateSourceLanguage(language) {
    const next = String(language || 'auto').trim().toLowerCase();
    if (next !== 'auto' && !LOCAL_LANGUAGE_CODES.has(next)) return;
    if (next === this.sourceLanguage) return;
    this.sourceLanguage = next;
    this.generation += 1;
    this.segmenter.reset();
    this.queue = [];
    this.emittedSegments = 0;
  }

  updateTargetLanguage(language) {
    const target = String(language || '').trim().toLowerCase();
    if (!LOCAL_LANGUAGE_CODES.has(target)) return;
    if (target === this.targetLanguage) return;
    this.targetLanguage = target;
    this.generation += 1;
    this.segmenter.reset();
    this.queue = [];
    this.emittedSegments = 0;
    this.pivotUsed = false;
    this.pivotPath = null;
  }

  setIncludeSource(includeSource) {
    this.includeSource = Boolean(includeSource);
  }

  setSkipTranslation(skipTranslation) {
    this.skipTranslation = Boolean(skipTranslation);
  }

  setSilenceMs(silenceMs) {
    this.silenceMs = Math.max(400, Number(silenceMs) || 900);
    this.segmenter.setSilenceMs(this.silenceMs);
  }

  async stop() {
    if (this.stopping) return;
    this.stopping = true;
    this.ready = false;
    this.queue = [];
    this.segmenter.reset();

    if (this.draining && this.drainTask) {
      await Promise.race([
        this.drainTask.catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, this.stopGraceMs)),
      ]);
    }
    await this._closeWorker();
    const native = this.native;
    this.native = null;
    await native?.release().catch?.(() => {});
    this._emitStatus('closed', '本地翻译已停止');
  }

  async _closeWorker() {
    const worker = this.worker;
    this.worker = null;
    if (!worker) return;
    try {
      await worker.close({ timeoutMs: 800 });
    } catch {
      try {
        worker.kill?.();
      } catch {
        // Already gone.
      }
    }
  }
}

module.exports = {
  DEFAULT_STOP_GRACE_MS,
  DEFAULT_TRANSCRIBE_TIMEOUT_MS,
  MAX_QUEUED_SEGMENTS,
  LocalSpeechTranslator,
  LocalTranslatorError,
  normalizeLocalLanguage,
  normalizeWhisperModel,
};

